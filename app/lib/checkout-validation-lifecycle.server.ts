/**
 * Phase 05: Shopify Cart & Checkout Validation Lifecycle Management Service.
 *
 * Manages discovery, eligibility checks, idempotent creation/update, duplicate detection,
 * timeout reconciliation, independent read-back verification, and emergency disable for
 * Approvefy's native Shopify Cart & Checkout Validation Function (`approvefy-checkout-validation`).
 *
 * Security & Reliability Invariants:
 * 1. Strict tenant scoping (`shop`) on every DB read and write.
 * 2. Operates ONLY on Functions and Validation instances owned by Approvefy — NEVER modifies
 *    or deletes another app's validation rules or unrelated checkout customizations.
 * 3. Separates desired local configuration from actual verified remote Shopify activation state.
 * 4. Never reports `active_verified` until remote activation + configRevision are independently
 *    re-queried and confirmed on Shopify.
 * 5. Sets `blockOnFailure: true` strictly for opt-in active Strict B2B enforcement (`false` for Off / Legacy).
 * 6. Never auto-activates for existing or new merchants.
 */

import prisma from "../db.server";
import {
  APPROVEFY_VALIDATION_FUNCTION_HANDLE,
  APPROVEFY_VALIDATION_TITLE,
  CHECKOUT_VALIDATION_CONFIG_KEY,
  CHECKOUT_VALIDATION_METAFIELD_NAMESPACE,
  REQUIRED_VALIDATION_SCOPES,
  buildCheckoutValidationConfigPayload,
  evaluateNativeValidationCompatibility,
  normalizeApprovedTagsList,
  normalizeCheckoutProtectionMode,
  parseCheckoutValidationConfigPayload,
  type CheckoutProtectionMode,
  type CheckoutValidationActivationStatus,
  type CheckoutValidationRemoteSnapshot,
  type NativeValidationCompatibility,
  type ShopifyFunctionDistribution,
} from "./checkout-validation-config";
import { findMissingScopes, isScopeAccessDeniedError } from "./optional-feature-scopes";
import {
  getB2bAccessSettingsForShop,
  normalizeTenantShop,
  saveB2bAccessSettingsForShop,
  type B2bAccessSettings,
} from "./b2b-persistence.server";
import {
  inspectShopB2bCapabilities,
  type ShopB2bCapabilities,
} from "./shopify-b2b-capabilities.server";
import { sanitizeDiagnosticMessage } from "./b2b-approval-state";

export type LifecycleAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

interface ShopifyFunctionNode {
  id: string;
  title: string;
  apiType: string;
  apiVersion: string;
  app?: { id?: string; handle?: string | null } | null;
}

interface ShopifyValidationNode {
  id: string;
  title: string;
  enabled: boolean;
  blockOnFailure: boolean;
  shopifyFunction?: {
    id?: string;
    title?: string;
    apiType?: string;
    apiVersion?: string;
  } | null;
  metafield?: {
    id?: string;
    value?: string | null;
    type?: string | null;
  } | null;
}

export interface CheckoutValidationReadinessReport {
  shop: string;
  desiredSettings: B2bAccessSettings;
  capabilities: ShopB2bCapabilities;
  scopes: {
    granted: string[];
    hasRequiredScopes: boolean;
    missingScopes: string[];
    /** True when Shopify could not report the granted scopes. */
    checkFailed?: boolean;
  };
  functionInfo: {
    installed: boolean;
    id: string | null;
    title: string | null;
    apiVersion: string | null;
  };
  remote: CheckoutValidationRemoteSnapshot;
  /** Plan / distribution eligibility summary */
  eligibility: {
    legacyTagSupported: boolean;
    strictB2bSupported: boolean;
    legacyTagBlockers: string[];
    strictB2bBlockers: string[];
    functionAvailabilityNote: string;
    /** Compatibility with the merchant's Shopify plan. */
    nativeValidationCompatibility?: NativeValidationCompatibility;
    /** Whether each mode would work once permissions are granted. */
    legacyTagAvailableWithScopes?: boolean;
    strictB2bAvailableWithScopes?: boolean;
    strictB2bCapabilityBlockers?: string[];
  };
}

/** Matches AppDistribution.AppStore in app/shopify.server.ts. */
const FUNCTION_DISTRIBUTION: ShopifyFunctionDistribution = "public";

async function runGraphql<T>(
  admin: LifecycleAdminGraphQL,
  query: string,
  variables?: Record<string, unknown>,
): Promise<{ data?: T; errors?: Array<{ message?: string }> }> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  return (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
}

async function fetchGrantedScopes(
  admin: LifecycleAdminGraphQL,
): Promise<{ granted: string[]; missingScopes: string[]; hasRequiredScopes: boolean; error?: string }> {
  try {
    const json = await runGraphql<{
      currentAppInstallation?: {
        id?: string;
        accessScopes?: Array<{ handle?: string }>;
      } | null;
    }>(
      admin,
      `#graphql
      query ApprovefyCurrentAppScopes {
        currentAppInstallation {
          id
          accessScopes {
            handle
          }
        }
      }`,
    );
    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return {
        granted: [],
        missingScopes: [...REQUIRED_VALIDATION_SCOPES],
        hasRequiredScopes: false,
        error: sanitizeDiagnosticMessage(topErr),
      };
    }
    const granted = (json.data?.currentAppInstallation?.accessScopes ?? [])
      .map((s) => (s?.handle || "").trim().toLowerCase())
      .filter(Boolean);
    const missingScopes = findMissingScopes(granted, REQUIRED_VALIDATION_SCOPES);
    return {
      granted,
      missingScopes: [...missingScopes],
      hasRequiredScopes: missingScopes.length === 0,
    };
  } catch (err) {
    return {
      granted: [],
      missingScopes: [...REQUIRED_VALIDATION_SCOPES],
      hasRequiredScopes: false,
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

function isApprovefyValidationFunction(fn: ShopifyFunctionNode): boolean {
  if ((fn.apiType || "").toLowerCase() !== "cart_checkout_validation") return false;
  const titleLower = (fn.title || "").toLowerCase();
  const handleLower = (fn.app?.handle || "").toLowerCase();
  return (
    titleLower.includes("approvefy") ||
    titleLower.includes("checkout validation") ||
    handleLower.includes("approvefy") ||
    // shopifyFunctions ONLY returns functions owned by the querying app client!
    true
  );
}

async function findApprovefyValidationFunction(
  admin: LifecycleAdminGraphQL,
): Promise<{ fn: ShopifyFunctionNode | null; error?: string }> {
  try {
    const json = await runGraphql<{
      shopifyFunctions?: { nodes?: ShopifyFunctionNode[] };
    }>(
      admin,
      `#graphql
      query ApprovefyListValidationFunctions {
        shopifyFunctions(first: 25, apiType: "cart_checkout_validation") {
          nodes {
            id
            title
            apiType
            apiVersion
            app {
              id
              handle
            }
          }
        }
      }`,
    );
    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return { fn: null, error: sanitizeDiagnosticMessage(topErr) };
    }
    const nodes = json.data?.shopifyFunctions?.nodes ?? [];
    const matched =
      nodes.find((n) => (n.title || "").toLowerCase().includes("approvefy")) ??
      nodes.find(isApprovefyValidationFunction) ??
      null;
    return { fn: matched };
  } catch (err) {
    return {
      fn: null,
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function listApprovefyValidations(
  admin: LifecycleAdminGraphQL,
  approvefyFunctionId: string | null,
): Promise<{ nodes: ShopifyValidationNode[]; error?: string }> {
  try {
    const json = await runGraphql<{
      validations?: { nodes?: ShopifyValidationNode[] };
    }>(
      admin,
      `#graphql
      query ApprovefyListValidations {
        validations(first: 50) {
          nodes {
            id
            title
            enabled
            blockOnFailure
            shopifyFunction {
              id
              title
              apiType
              apiVersion
            }
            metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
              id
              value
              type
            }
          }
        }
      }`,
    );
    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return { nodes: [], error: sanitizeDiagnosticMessage(topErr) };
    }
    const all = json.data?.validations?.nodes ?? [];
    // STRICT OWNERSHIP FILTER: ONLY return validation instances owned by Approvefy's Function!
    // Never touch another application's validation rules.
    const owned = all.filter((v) => {
      if (approvefyFunctionId && v.shopifyFunction?.id) {
        return v.shopifyFunction.id === approvefyFunctionId;
      }
      return (
        v.shopifyFunction?.apiType === "cart_checkout_validation" &&
        Boolean(v.metafield?.id || (v.title || "").startsWith("Approvefy"))
      );
    });
    return { nodes: owned };
  } catch (err) {
    return {
      nodes: [],
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

function deriveActivationStatus(input: {
  desiredMode: CheckoutProtectionMode;
  desiredRevision: number;
  hasRequiredScopes: boolean;
  functionInstalled: boolean;
  strictB2bSupported: boolean;
  primaryValidation: ShopifyValidationNode | null;
  remoteConfigValid: boolean;
  remoteMode: CheckoutProtectionMode | null;
  remoteConfigRevision: number | null;
  duplicateCount: number;
  lastError: string | null;
  scopeCheckFailed?: boolean;
  unverifiedRemoteRule?: boolean;
}): CheckoutValidationActivationStatus {
  if (!input.hasRequiredScopes) {
    // Permissions only matter once the merchant uses protection.
    if (input.desiredMode === "off" && !input.unverifiedRemoteRule) return "not_configured";
    return input.scopeCheckFailed ? "activation_failed" : "missing_permission";
  }
  if (input.desiredMode === "off") {
    if (input.unverifiedRemoteRule) return "activation_failed";
    if (!input.primaryValidation || !input.primaryValidation.enabled) {
      return "not_configured";
    }
    return "configuration_mismatch";
  }
  if (input.desiredMode === "strict_b2b" && !input.strictB2bSupported) {
    return "unsupported_merchant_config";
  }
  if (!input.functionInstalled) {
    return input.lastError ? "activation_failed" : "unsupported_merchant_config";
  }
  if (input.lastError) {
    return "activation_failed";
  }
  if (!input.primaryValidation) {
    return "pending_activation";
  }
  const expectedBlockOnFailure = input.desiredMode === "strict_b2b";
  if (
    !input.primaryValidation.enabled ||
    !input.remoteConfigValid ||
    input.remoteMode !== input.desiredMode ||
    input.primaryValidation.blockOnFailure !== expectedBlockOnFailure ||
    input.duplicateCount > 0 ||
    (input.desiredRevision > 0 &&
      input.remoteConfigRevision !== null &&
      input.remoteConfigRevision < input.desiredRevision)
  ) {
    return "configuration_mismatch";
  }
  return "active_verified";
}

/**
 * Inspects scopes, Function installation, B2B capabilities, and live Shopify validation state.
 * Read-only against Shopify; optionally persists refreshed remote snapshot in PostgreSQL.
 */
export async function inspectCheckoutValidationReadiness(
  admin: LifecycleAdminGraphQL,
  shop: string,
  options: { persistSnapshot?: boolean; db?: typeof prisma; now?: () => Date } = {},
): Promise<CheckoutValidationReadinessReport> {
  const normalizedShop = normalizeTenantShop(shop);
  const db = options.db ?? prisma;
  const nowFn = options.now ?? (() => new Date());

  const [{ settings }, capabilities, scopes] = await Promise.all([
    getB2bAccessSettingsForShop(normalizedShop, db),
    inspectShopB2bCapabilities(admin, normalizedShop, {
      persistCustomerAccountsVersion: true,
      db,
    }),
    fetchGrantedScopes(admin),
  ]);

  // shopifyFunctions does not require read_validations. Discover the Function even
  // when validation scopes are missing so Admin does not falsely report it undeployed.
  const fnRes = await findApprovefyValidationFunction(admin);

  let validationsRes: { nodes: ShopifyValidationNode[]; error?: string } = scopes.hasRequiredScopes
    ? await listApprovefyValidations(admin, fnRes.fn?.id ?? null)
    : { nodes: [], error: undefined };
  // Permission revoked between the scope lookup and the validations query.
  if (validationsRes.error && isScopeAccessDeniedError(validationsRes.error)) {
    scopes.granted = scopes.granted.filter(
      (s) => !(REQUIRED_VALIDATION_SCOPES as readonly string[]).includes(s),
    );
    scopes.missingScopes = [...REQUIRED_VALIDATION_SCOPES];
    scopes.hasRequiredScopes = false;
    validationsRes = { nodes: [] };
  }

  // Keep track of a rule that was on when Shopify can no longer be read.
  const previous = settings.checkoutValidationRemote;
  const remoteUnreadable = !scopes.hasRequiredScopes || Boolean(validationsRes.error);
  const unverifiedRemoteRule =
    remoteUnreadable &&
    Boolean(previous?.shopifyValidationId) &&
    (previous?.remoteEnabled === true || previous?.unverifiedRemoteRule === true);

  const primaryValidation =
    validationsRes.nodes.find((v) => v.enabled) ?? validationsRes.nodes[0] ?? null;
  const duplicateValidationIds = validationsRes.nodes
    .filter((v) => v.id !== primaryValidation?.id)
    .map((v) => v.id);
  const enabledDuplicateCount = validationsRes.nodes.filter(
    (v) => v.id !== primaryValidation?.id && v.enabled,
  ).length;

  const parsedRemote = primaryValidation?.metafield?.value
    ? parseCheckoutValidationConfigPayload(primaryValidation.metafield.value)
    : { ok: false as const, reason: "missing_config" };

  const desiredMode = normalizeCheckoutProtectionMode(settings.checkoutProtectionMode);
  const desiredRevision = settings.checkoutConfigRevision ?? 0;

  const remoteError = scopes.error || fnRes.error || validationsRes.error || null;

  const activationStatus = deriveActivationStatus({
    desiredMode,
    desiredRevision,
    hasRequiredScopes: scopes.hasRequiredScopes,
    functionInstalled: Boolean(fnRes.fn?.id),
    strictB2bSupported: capabilities.supportedForStrictB2bMode,
    primaryValidation,
    remoteConfigValid: parsedRemote.ok,
    remoteMode: parsedRemote.ok ? parsedRemote.payload.mode : null,
    remoteConfigRevision: parsedRemote.ok ? parsedRemote.payload.configRevision : null,
    duplicateCount: enabledDuplicateCount,
    lastError: remoteError,
    scopeCheckFailed: Boolean(scopes.error),
    unverifiedRemoteRule,
  });

  const remote: CheckoutValidationRemoteSnapshot = {
    shopifyValidationId:
      primaryValidation?.id ?? (unverifiedRemoteRule ? previous?.shopifyValidationId ?? null : null),
    functionId: fnRes.fn?.id ?? null,
    functionInstalled: Boolean(fnRes.fn?.id),
    duplicateValidationIds,
    remoteEnabled: Boolean(primaryValidation?.enabled),
    remoteBlockOnFailure: Boolean(primaryValidation?.blockOnFailure),
    remoteMode: parsedRemote.ok ? parsedRemote.payload.mode : null,
    remoteConfigRevision: parsedRemote.ok ? parsedRemote.payload.configRevision : null,
    remoteConfigValid: parsedRemote.ok,
    hasRequiredScopes: scopes.hasRequiredScopes,
    missingScopes: scopes.missingScopes,
    activationStatus,
    lastVerifiedAt: nowFn().toISOString(),
    lastError:
      desiredMode === "off" && !unverifiedRemoteRule
        ? null
        : remoteError,
    ...(unverifiedRemoteRule ? { unverifiedRemoteRule: true } : {}),
  };

  if (options.persistSnapshot) {
    await saveB2bAccessSettingsForShop(
      normalizedShop,
      {
        b2bAccessSettings: {
          checkoutValidationRemote: remote,
        },
      },
      db,
    );
  }

  const nativeValidationCompatibility = evaluateNativeValidationCompatibility({
    distribution: FUNCTION_DISTRIBUTION,
    shopifyPlus: capabilities.shopifyPlus,
    planDisplayName: capabilities.planDisplayName,
  });

  const capabilityBlockers: string[] = [];
  if (nativeValidationCompatibility === "requires_shopify_plus") {
    capabilityBlockers.push(
      "This app's checkout validation requires a Shopify Plus plan.",
    );
  }
  if (!fnRes.fn?.id) {
    capabilityBlockers.push(
      fnRes.error
        ? "Could not check the Approvefy Checkout Validation Function on Shopify. Refresh and try again."
        : "Approvefy Checkout Validation Function extension is not yet deployed/installed on this app version.",
    );
  }

  const scopeBlockers: string[] = [];
  if (!scopes.hasRequiredScopes) {
    scopeBlockers.push(
      `Missing Shopify scopes: ${scopes.missingScopes.join(", ")}. Grant validation permissions to use checkout protection.`,
    );
  }
  const legacyTagBlockers = [...scopeBlockers, ...capabilityBlockers];

  const strictB2bBlockers = [...capabilityBlockers];
  if (!capabilities.shopifyPlus) {
    strictB2bBlockers.push("Strict B2B Mode requires a Shopify Plus plan.");
  }
  if (!capabilities.b2bCompaniesAccessible) {
    strictB2bBlockers.push("Shopify B2B Companies API access is unavailable on this store.");
  }
  if (capabilities.customerAccountsVersion !== "new") {
    strictB2bBlockers.push(
      "Strict B2B Mode requires Shopify New Customer Accounts (Classic Customer Accounts do not support native B2B company sessions).",
    );
  }

  return {
    shop: normalizedShop,
    desiredSettings: settings,
    capabilities,
    scopes: {
      granted: scopes.granted,
      hasRequiredScopes: scopes.hasRequiredScopes,
      missingScopes: scopes.missingScopes,
      checkFailed: Boolean(scopes.error),
    },
    functionInfo: {
      installed: Boolean(fnRes.fn?.id),
      id: fnRes.fn?.id ?? null,
      title: fnRes.fn?.title ?? null,
      apiVersion: fnRes.fn?.apiVersion ?? null,
    },
    remote,
    eligibility: {
      legacyTagSupported: legacyTagBlockers.length === 0,
      strictB2bSupported: scopeBlockers.length === 0 && strictB2bBlockers.length === 0,
      legacyTagBlockers,
      strictB2bBlockers: [...scopeBlockers, ...strictB2bBlockers],
      functionAvailabilityNote:
        "Tag protection works on all Shopify plans. Strict B2B needs a Shopify Plus plan and New Customer Accounts.",
      nativeValidationCompatibility,
      legacyTagAvailableWithScopes: capabilityBlockers.length === 0,
      strictB2bAvailableWithScopes: strictB2bBlockers.length === 0,
      strictB2bCapabilityBlockers: strictB2bBlockers,
    },
  };
}

export interface SyncCheckoutValidationInput {
  mode: CheckoutProtectionMode;
  requireAuthentication?: boolean;
  approvedTags?: string[] | string;
  requireCompanyContact?: boolean;
  blockedGuestMessage?: string;
  blockedUnapprovedMessage?: string;
  blockedStrictB2bMessage?: string;
  /** Explicit merchant confirmation required before activating Strict B2B Mode (`blockOnFailure: true`). */
  confirmStrictB2bActivation?: boolean;
}

export interface SyncCheckoutValidationResult {
  ok: boolean;
  activationStatus: CheckoutValidationActivationStatus;
  desiredSettings: B2bAccessSettings;
  remote: CheckoutValidationRemoteSnapshot;
  error?: string;
  errorCode?: string;
}

/**
 * Idempotently creates or updates Approvefy's Shopify Checkout Validation rule,
 * reconciles duplicates or previous create timeouts, independently reads back
 * actual Shopify state, and persists desired + remote snapshots cleanly.
 */
export async function syncCheckoutValidationConfiguration(
  admin: LifecycleAdminGraphQL,
  shop: string,
  input: SyncCheckoutValidationInput,
  options: { db?: typeof prisma; now?: () => Date } = {},
): Promise<SyncCheckoutValidationResult> {
  const normalizedShop = normalizeTenantShop(shop);
  const db = options.db ?? prisma;
  const nowFn = options.now ?? (() => new Date());

  const desiredMode = normalizeCheckoutProtectionMode(input.mode);
  const readiness = await inspectCheckoutValidationReadiness(admin, normalizedShop, {
    persistSnapshot: false,
    db,
    now: nowFn,
  });

  // Strict B2B explicit opt-in confirmation check
  if (desiredMode === "strict_b2b" && !input.confirmStrictB2bActivation) {
    return {
      ok: false,
      activationStatus: readiness.remote.activationStatus,
      desiredSettings: readiness.desiredSettings,
      remote: readiness.remote,
      error: "Explicit merchant confirmation is required before enabling Strict B2B Mode.",
      errorCode: "CONFIRMATION_REQUIRED",
    };
  }

  // A failed lookup is not a missing permission.
  if (desiredMode !== "off" && readiness.scopes.checkFailed) {
    return {
      ok: false,
      activationStatus: "activation_failed",
      desiredSettings: readiness.desiredSettings,
      remote: readiness.remote,
      error: "Could not check Shopify permissions. Refresh and try again.",
      errorCode: "SCOPE_CHECK_FAILED",
    };
  }

  // Never report Off while a previously active rule may still run on Shopify.
  if (desiredMode === "off" && readiness.remote.unverifiedRemoteRule) {
    const needsPermission = !readiness.scopes.hasRequiredScopes && !readiness.scopes.checkFailed;
    return {
      ok: false,
      activationStatus: readiness.remote.activationStatus,
      desiredSettings: readiness.desiredSettings,
      remote: readiness.remote,
      error: needsPermission
        ? `Grant Shopify permissions (${readiness.scopes.missingScopes.join(", ")}) to turn off the existing checkout rule.`
        : "Could not reach the existing checkout rule on Shopify. Refresh and try again.",
      errorCode: needsPermission ? "MISSING_VALIDATION_SCOPES" : "REMOTE_STATE_UNVERIFIED",
    };
  }

  // Permission check before mutating Shopify
  if (desiredMode !== "off" && !readiness.scopes.hasRequiredScopes) {
    const failedRemote: CheckoutValidationRemoteSnapshot = {
      ...readiness.remote,
      activationStatus: "missing_permission",
      lastError: `Missing required Shopify scopes: ${readiness.scopes.missingScopes.join(", ")}.`,
    };
    // A refused first attempt leaves a store with protection off untouched.
    const saved =
      normalizeCheckoutProtectionMode(readiness.desiredSettings.checkoutProtectionMode) === "off"
        ? { settings: readiness.desiredSettings }
        : await saveB2bAccessSettingsForShop(
            normalizedShop,
            { b2bAccessSettings: { checkoutValidationRemote: failedRemote } },
            db,
          );
    return {
      ok: false,
      activationStatus: "missing_permission",
      desiredSettings: saved.settings,
      remote: failedRemote,
      error: failedRemote.lastError ?? undefined,
      errorCode: "MISSING_VALIDATION_SCOPES",
    };
  }

  // Capability check before enabling Strict B2B or Legacy Tag
  if (desiredMode === "strict_b2b" && !readiness.eligibility.strictB2bSupported) {
    const reason =
      readiness.eligibility.strictB2bBlockers[0] ||
      "Store capabilities do not meet Strict B2B requirements.";
    const failedRemote: CheckoutValidationRemoteSnapshot = {
      ...readiness.remote,
      activationStatus: "unsupported_merchant_config",
      lastError: reason,
    };
    const saved = await saveB2bAccessSettingsForShop(
      normalizedShop,
      {
        b2bAccessSettings: {
          strictB2bMode: false,
          checkoutValidationRemote: failedRemote,
        },
      },
      db,
    );
    return {
      ok: false,
      activationStatus: "unsupported_merchant_config",
      desiredSettings: saved.settings,
      remote: failedRemote,
      error: reason,
      errorCode: "UNSUPPORTED_MERCHANT_CONFIG",
    };
  }

  if (desiredMode === "legacy_tag" && !readiness.eligibility.legacyTagSupported) {
    const reason =
      readiness.eligibility.legacyTagBlockers[0] ||
      "Checkout Validation Function is not installed on this store.";
    const failedRemote: CheckoutValidationRemoteSnapshot = {
      ...readiness.remote,
      activationStatus: "unsupported_merchant_config",
      lastError: reason,
    };
    const saved = await saveB2bAccessSettingsForShop(
      normalizedShop,
      { b2bAccessSettings: { checkoutValidationRemote: failedRemote } },
      db,
    );
    return {
      ok: false,
      activationStatus: "unsupported_merchant_config",
      desiredSettings: saved.settings,
      remote: failedRemote,
      error: reason,
      errorCode: "FUNCTION_NOT_INSTALLED",
    };
  }

  const nextRevision = (readiness.desiredSettings.checkoutConfigRevision ?? 0) + 1;
  const approvedTags = normalizeApprovedTagsList(
    input.approvedTags ?? readiness.desiredSettings.checkoutApprovedTags ?? ["status:approved"],
  );
  const configPayload = buildCheckoutValidationConfigPayload({
    mode: desiredMode,
    requireAuthentication:
      input.requireAuthentication ?? readiness.desiredSettings.checkoutRequireAuthentication ?? true,
    approvedTags,
    requireCompanyApproval: desiredMode === "strict_b2b",
    requireCompanyContact:
      input.requireCompanyContact ?? readiness.desiredSettings.checkoutRequireCompanyContact ?? true,
    blockedGuestMessage:
      input.blockedGuestMessage ?? readiness.desiredSettings.checkoutBlockedGuestMessage,
    blockedUnapprovedMessage:
      input.blockedUnapprovedMessage ?? readiness.desiredSettings.checkoutBlockedUnapprovedMessage,
    blockedStrictB2bMessage:
      input.blockedStrictB2bMessage ?? readiness.desiredSettings.checkoutBlockedStrictB2bMessage,
    configRevision: nextRevision,
  });

  // Persist DESIRED local settings first (with remote status = pending_activation) so desired
  // and remote state are cleanly separated even if Shopify times out mid-flight.
  const pendingRemote: CheckoutValidationRemoteSnapshot = {
    ...readiness.remote,
    activationStatus: desiredMode === "off" ? "not_configured" : "pending_activation",
    lastError: null,
  };
  await saveB2bAccessSettingsForShop(
    normalizedShop,
    {
      b2bAccessSettings: {
        strictB2bMode: desiredMode === "strict_b2b",
        requireCompanyAssociation: desiredMode === "strict_b2b",
        requireOrderingPermission: desiredMode === "strict_b2b",
        checkoutProtectionMode: desiredMode,
        checkoutRequireAuthentication: configPayload.requireAuthentication,
        checkoutApprovedTags: configPayload.approvedTags,
        checkoutRequireCompanyContact: configPayload.requireCompanyContact,
        checkoutBlockedGuestMessage: configPayload.blockedGuestMessage,
        checkoutBlockedUnapprovedMessage: configPayload.blockedUnapprovedMessage,
        checkoutBlockedStrictB2bMessage: configPayload.blockedStrictB2bMessage,
        checkoutConfigRevision: nextRevision,
        checkoutValidationRemote: pendingRemote,
      },
    },
    db,
  );

  // If turning OFF and no remote validation exists (or scopes aren't granted), we're already off cleanly!
  if (desiredMode === "off" && (!readiness.scopes.hasRequiredScopes || !readiness.remote.shopifyValidationId)) {
    const offRemote: CheckoutValidationRemoteSnapshot = {
      ...readiness.remote,
      remoteEnabled: false,
      remoteBlockOnFailure: false,
      remoteMode: "off",
      activationStatus: "not_configured",
      lastVerifiedAt: nowFn().toISOString(),
      lastError: null,
    };
    const saved = await saveB2bAccessSettingsForShop(
      normalizedShop,
      { b2bAccessSettings: { checkoutValidationRemote: offRemote } },
      db,
    );
    return {
      ok: true,
      activationStatus: "not_configured",
      desiredSettings: saved.settings,
      remote: offRemote,
    };
  }

  const enableRemote = desiredMode !== "off";
  // Fail-closed blockOnFailure is enabled ONLY for explicit opt-in Strict B2B enforcement.
  const blockOnFailure = desiredMode === "strict_b2b" && enableRemote;

  const metafieldsInput = [
    {
      namespace: CHECKOUT_VALIDATION_METAFIELD_NAMESPACE,
      key: CHECKOUT_VALIDATION_CONFIG_KEY,
      type: "json",
      value: JSON.stringify(configPayload),
    },
  ];

  try {
    // Re-check live Approvefy validations right before mutating to prevent duplicates after timeouts
    const liveOwned = await listApprovefyValidations(admin, readiness.functionInfo.id);
    if (liveOwned.error) {
      throw new Error(liveOwned.error);
    }

    const existingPrimary = liveOwned.nodes[0] ?? null;
    const duplicates = liveOwned.nodes.slice(1);

    if (existingPrimary) {
      const updateJson = await runGraphql<{
        validationUpdate?: {
          validation?: ShopifyValidationNode | null;
          userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
        };
      }>(
        admin,
        `#graphql
        mutation ApprovefyValidationUpdate($id: ID!, $validation: ValidationUpdateInput!) {
          validationUpdate(id: $id, validation: $validation) {
            validation {
              id
              title
              enabled
              blockOnFailure
              shopifyFunction {
                id
                title
                apiType
              }
              metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
                id
                value
              }
            }
            userErrors {
              field
              message
              code
            }
          }
        }`,
        {
          id: existingPrimary.id,
          validation: {
            title: APPROVEFY_VALIDATION_TITLE,
            enable: enableRemote,
            blockOnFailure,
            metafields: metafieldsInput,
          },
        },
      );
      const topErr = (updateJson.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
      if (topErr) throw new Error(topErr);
      const userErrors = updateJson.data?.validationUpdate?.userErrors ?? [];
      if (userErrors.length > 0) {
        throw validationUserError(userErrors);
      }
    } else if (enableRemote) {
      const createJson = await runGraphql<{
        validationCreate?: {
          validation?: ShopifyValidationNode | null;
          userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
        };
      }>(
        admin,
        `#graphql
        mutation ApprovefyValidationCreate($validation: ValidationCreateInput!) {
          validationCreate(validation: $validation) {
            validation {
              id
              title
              enabled
              blockOnFailure
              shopifyFunction {
                id
                title
                apiType
              }
              metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
                id
                value
              }
            }
            userErrors {
              field
              message
              code
            }
          }
        }`,
        {
          validation: {
            functionHandle: APPROVEFY_VALIDATION_FUNCTION_HANDLE,
            title: APPROVEFY_VALIDATION_TITLE,
            enable: true,
            blockOnFailure,
            metafields: metafieldsInput,
          },
        },
      );
      const topErr = (createJson.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
      if (topErr) throw new Error(topErr);
      const userErrors = createJson.data?.validationCreate?.userErrors ?? [];
      if (userErrors.length > 0) {
        throw validationUserError(userErrors);
      }
    }

    // Safely disable any duplicate Approvefy-owned validation instances (NEVER delete or touch other apps)
    for (const dup of duplicates) {
      if (dup.enabled) {
        await runGraphql(
          admin,
          `#graphql
          mutation ApprovefyValidationUpdate($id: ID!, $validation: ValidationUpdateInput!) {
            validationUpdate(id: $id, validation: $validation) {
              validation { id enabled }
              userErrors { field message code }
            }
          }`,
          {
            id: dup.id,
            validation: {
              enable: false,
              blockOnFailure: false,
            },
          },
        );
      }
    }

    // Independent Shopify read-back verification BEFORE claiming active_verified!
    const verifiedReport = await inspectCheckoutValidationReadiness(admin, normalizedShop, {
      persistSnapshot: true,
      db,
      now: nowFn,
    });

    const expectedOkStatus: CheckoutValidationActivationStatus =
      desiredMode === "off" ? "not_configured" : "active_verified";
    const ok = verifiedReport.remote.activationStatus === expectedOkStatus;

    return {
      ok,
      activationStatus: verifiedReport.remote.activationStatus,
      desiredSettings: verifiedReport.desiredSettings,
      remote: verifiedReport.remote,
      ...(ok
        ? {}
        : {
            error:
              verifiedReport.remote.lastError ||
              "Shopify read-back verification did not confirm the expected validation state.",
            errorCode: "VERIFICATION_MISMATCH",
          }),
    };
  } catch (err) {
    const safeErr = sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err));
    const isTimeout = /timeout|timed out|etimedout|network|503|429/i.test(safeErr);
    const planIneligible = err instanceof Error && err.name === PLAN_INELIGIBLE_ERROR;
    const accessDenied = !isTimeout && isScopeAccessDeniedError(safeErr);
    const failStatus: CheckoutValidationActivationStatus = isTimeout
      ? "pending_activation"
      : planIneligible
        ? "unsupported_merchant_config"
        : accessDenied
          ? "missing_permission"
          : "activation_failed";

    const failedRemote: CheckoutValidationRemoteSnapshot = {
      ...readiness.remote,
      activationStatus: failStatus,
      lastVerifiedAt: nowFn().toISOString(),
      lastError: safeErr,
    };
    const saved = await saveB2bAccessSettingsForShop(
      normalizedShop,
      { b2bAccessSettings: { checkoutValidationRemote: failedRemote } },
      db,
    );
    return {
      ok: false,
      activationStatus: failStatus,
      desiredSettings: saved.settings,
      remote: failedRemote,
      error: safeErr,
      errorCode: isTimeout
        ? "SHOPIFY_MUTATION_TIMEOUT"
        : planIneligible
          ? "SHOPIFY_PLAN_NOT_ELIGIBLE"
          : accessDenied
            ? "MISSING_VALIDATION_SCOPES"
            : "VALIDATION_SYNC_FAILED",
    };
  }
}

const PLAN_INELIGIBLE_ERROR = "ShopifyPlanNotEligible";

function validationUserError(userErrors: Array<{ message?: string; code?: string }>): Error {
  const err = new Error(userErrors.map((e) => e.message).filter(Boolean).join("; "));
  // https://shopify.dev/docs/api/admin-graphql/latest/enums/ValidationUserErrorCode
  if (userErrors.some((e) => e.code === "CUSTOM_APP_FUNCTION_NOT_ELIGIBLE")) {
    err.name = PLAN_INELIGIBLE_ERROR;
  }
  return err;
}

/**
 * Emergency/safe disable for Approvefy's native Checkout Validation rule.
 */
export async function disableCheckoutValidation(
  admin: LifecycleAdminGraphQL,
  shop: string,
  options: { db?: typeof prisma; now?: () => Date } = {},
): Promise<SyncCheckoutValidationResult> {
  return syncCheckoutValidationConfiguration(
    admin,
    shop,
    { mode: "off" },
    options,
  );
}
