/**
 * Phase 03C: Backward-compatible persistence helpers for V2 B2B fields on
 * `Registration` and `AppSettings`.
 *
 * Design guarantees:
 * - Dual-read: reads structured V2 columns first, falling back safely to legacy `customData` JSON keys.
 * - Dual-write: writes both structured V2 columns and legacy `customData` keys without overwriting unrelated keys.
 * - Strict tenant scoping: every read and mutation requires a non-empty verified `shop`.
 * - Strict B2B Mode is ALWAYS disabled (`false`) by default for existing and new merchants unless explicitly enabled.
 * - Optimistic concurrency (`approvalVersion`) and lease timestamps (`approvalLeaseExpiresAt`) for safe Phase 04 retries.
 */

import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  readB2bCompanyAdminSettings,
  writeB2bCompanyAdminSettings,
} from "./b2b-company-admin-settings";
import {
  extractFormTypeFromCustomData,
  FORM_TYPE_CUSTOM_DATA_KEY,
} from "./form-customer-tags.server";
import {
  normalizeApprovalState,
  type ApprovalState,
  type PersistedApprovalState,
} from "./b2b-approval-state";
import { dedupeRequestInflight } from "./request-inflight.server";

export type RegistrationApprovalState = PersistedApprovalState;

import {
  DEFAULT_CHECKOUT_MESSAGES,
  normalizeApprovedTagsList,
  normalizeCheckoutProtectionMode,
  type CheckoutProtectionMode,
  type CheckoutValidationRemoteSnapshot,
} from "./checkout-validation-config";
import {
  parseShopCatalogAssignmentDefault,
  type ShopCatalogAssignmentDefault,
} from "./b2b-catalog-assignment";

export type CustomerAccountsVersion = "classic" | "new" | "unknown";

export interface B2bAccessSettings {
  strictB2bMode: boolean;
  requireCompanyAssociation: boolean;
  requireOrderingPermission: boolean;
  defaultCompanyOrderingRole: "ORDERING_ONLY" | "LOCATION_ADMIN";
  /** Phase 05 desired local Checkout Protection mode (always defaults to "off"). */
  checkoutProtectionMode?: CheckoutProtectionMode;
  checkoutRequireAuthentication?: boolean;
  checkoutApprovedTags?: string[];
  checkoutRequireCompanyContact?: boolean;
  checkoutBlockedGuestMessage?: string;
  checkoutBlockedUnapprovedMessage?: string;
  checkoutBlockedStrictB2bMessage?: string;
  checkoutConfigRevision?: number;
  /** Separate verified remote Shopify Validation activation snapshot (never conflated with desired state). */
  checkoutValidationRemote?: CheckoutValidationRemoteSnapshot | null;
  /** Shop-level default B2B catalog or market assignment for future company approvals. */
  catalogAssignmentDefault?: ShopCatalogAssignmentDefault;
}

export const DEFAULT_B2B_ACCESS_SETTINGS: Readonly<B2bAccessSettings> = Object.freeze({
  strictB2bMode: false,
  requireCompanyAssociation: false,
  requireOrderingPermission: false,
  defaultCompanyOrderingRole: "ORDERING_ONLY",
  checkoutProtectionMode: "off",
  checkoutRequireAuthentication: true,
  checkoutApprovedTags: ["status:approved"],
  checkoutRequireCompanyContact: true,
  checkoutBlockedGuestMessage: DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
  checkoutBlockedUnapprovedMessage: DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
  checkoutBlockedStrictB2bMessage: DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
  checkoutConfigRevision: 0,
  checkoutValidationRemote: null,
  catalogAssignmentDefault: { method: "none" as const, marketId: "", catalogId: "" },
});

export interface StructuredCompanyIds {
  shopifyCompanyId: string | null;
  shopifyCompanyLocationId: string | null;
  shopifyCompanyContactId: string | null;
}

export function normalizeTenantShop(shop: string | null | undefined): string {
  const normalized = typeof shop === "string" ? shop.trim().toLowerCase() : "";
  if (!normalized) {
    throw new Error("Tenant shop identifier is required.");
  }
  return normalized;
}

/**
 * Supports both numeric Shopify Customer IDs ("12345") and GIDs ("gid://shopify/Customer/12345").
 */
export function normalizeShopifyCustomerIdentifiers(raw: string | null | undefined): {
  numericId: string | null;
  gid: string | null;
  variants: string[];
} {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { numericId: null, gid: null, variants: [] };
  }
  const gidMatch = trimmed.match(/^gid:\/\/shopify\/Customer\/(\d+)$/);
  if (gidMatch) {
    const numericId = gidMatch[1];
    return { numericId, gid: trimmed, variants: [trimmed, numericId] };
  }
  if (/^\d{1,20}$/.test(trimmed)) {
    const gid = `gid://shopify/Customer/${trimmed}`;
    return { numericId: trimmed, gid, variants: [gid, trimmed] };
  }
  return { numericId: null, gid: null, variants: [trimmed] };
}

/** True when both values identify the same Shopify customer (numeric ID or GID). */
export function shopifyCustomerIdsMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = typeof left === "string" ? left.trim() : "";
  const b = typeof right === "string" ? right.trim() : "";
  if (!a || !b) return false;
  if (a === b) return true;
  const leftIds = normalizeShopifyCustomerIdentifiers(a);
  const rightIds = normalizeShopifyCustomerIdentifiers(b);
  return Boolean(leftIds.gid && rightIds.gid && leftIds.gid === rightIds.gid);
}

function cleanOptionalString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const t = val.trim();
  return t.length > 0 ? t : null;
}

/**
 * Dual-read: reads structured V2 columns first, falling back safely to legacy `customData` keys.
 */
export function readRegistrationCompanyIds(reg: {
  shopifyCompanyId?: string | null;
  shopifyCompanyLocationId?: string | null;
  shopifyCompanyContactId?: string | null;
  customData?: unknown;
}): StructuredCompanyIds {
  const legacy = readB2bCompanyAdminSettings(reg.customData);
  const rawObj =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : null;

  const fallbackCompany =
    cleanOptionalString(legacy.shopifyCompanyId) ??
    cleanOptionalString(rawObj?._approvefy_b2b_company_id) ??
    cleanOptionalString(rawObj?.shopifyCompanyId);
  const fallbackLocation =
    cleanOptionalString(legacy.shopifyCompanyLocationId) ??
    cleanOptionalString(rawObj?._approvefy_b2b_company_location_id) ??
    cleanOptionalString(rawObj?.shopifyCompanyLocationId);
  const fallbackContact =
    cleanOptionalString(legacy.shopifyCompanyContactId) ??
    cleanOptionalString(rawObj?._approvefy_b2b_company_contact_id) ??
    cleanOptionalString(rawObj?.shopifyCompanyContactId);

  return {
    shopifyCompanyId: cleanOptionalString(reg.shopifyCompanyId) ?? fallbackCompany,
    shopifyCompanyLocationId: cleanOptionalString(reg.shopifyCompanyLocationId) ?? fallbackLocation,
    shopifyCompanyContactId: cleanOptionalString(reg.shopifyCompanyContactId) ?? fallbackContact,
  };
}

/**
 * Dual-read for registrationType (`"wholesale" | "multi_step" | "company" | null`).
 */
export function readRegistrationType(reg: {
  registrationType?: string | null;
  customData?: unknown;
}): string | null {
  const structured = cleanOptionalString(reg.registrationType);
  if (structured) return structured;
  return extractFormTypeFromCustomData(reg.customData);
}

/**
 * Parses `AppSettings.b2bAccessSettings` JSON with `strictB2bMode` ALWAYS defaulting to `false`.
 */
export function parseB2bAccessSettings(raw: unknown): B2bAccessSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_B2B_ACCESS_SETTINGS,
      checkoutApprovedTags: [...(DEFAULT_B2B_ACCESS_SETTINGS.checkoutApprovedTags ?? ["status:approved"])],
    };
  }
  const obj = raw as Record<string, unknown>;
  const role =
    obj.defaultCompanyOrderingRole === "LOCATION_ADMIN"
      ? "LOCATION_ADMIN"
      : "ORDERING_ONLY";
  const checkoutProtectionMode = normalizeCheckoutProtectionMode(obj.checkoutProtectionMode);
  const parsedTags =
    obj.checkoutApprovedTags !== undefined
      ? normalizeApprovedTagsList(obj.checkoutApprovedTags)
      : ["status:approved"];
  const remoteRaw =
    obj.checkoutValidationRemote &&
    typeof obj.checkoutValidationRemote === "object" &&
    !Array.isArray(obj.checkoutValidationRemote)
      ? (obj.checkoutValidationRemote as CheckoutValidationRemoteSnapshot)
      : null;

  return {
    strictB2bMode: obj.strictB2bMode === true,
    requireCompanyAssociation: obj.requireCompanyAssociation === true,
    requireOrderingPermission: obj.requireOrderingPermission === true,
    defaultCompanyOrderingRole: role,
    checkoutProtectionMode,
    checkoutRequireAuthentication: obj.checkoutRequireAuthentication !== false,
    checkoutApprovedTags: parsedTags.length > 0 ? parsedTags : ["status:approved"],
    checkoutRequireCompanyContact: obj.checkoutRequireCompanyContact !== false,
    checkoutBlockedGuestMessage:
      typeof obj.checkoutBlockedGuestMessage === "string" && obj.checkoutBlockedGuestMessage.trim()
        ? obj.checkoutBlockedGuestMessage.trim()
        : DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
    checkoutBlockedUnapprovedMessage:
      typeof obj.checkoutBlockedUnapprovedMessage === "string" &&
      obj.checkoutBlockedUnapprovedMessage.trim()
        ? obj.checkoutBlockedUnapprovedMessage.trim()
        : DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
    checkoutBlockedStrictB2bMessage:
      typeof obj.checkoutBlockedStrictB2bMessage === "string" &&
      obj.checkoutBlockedStrictB2bMessage.trim()
        ? obj.checkoutBlockedStrictB2bMessage.trim()
        : DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
    checkoutConfigRevision:
      typeof obj.checkoutConfigRevision === "number" && Number.isFinite(obj.checkoutConfigRevision)
        ? Math.max(0, Math.floor(obj.checkoutConfigRevision))
        : 0,
    checkoutValidationRemote: remoteRaw,
    catalogAssignmentDefault: parseShopCatalogAssignmentDefault(obj.catalogAssignmentDefault),
  };
}

export async function getB2bAccessSettingsForShop(
  shop: string,
  db: typeof prisma = prisma
): Promise<{ settings: B2bAccessSettings; customerAccountsVersion: CustomerAccountsVersion }> {
  const normalizedShop = normalizeTenantShop(shop);
  const load = async () => {
    const row = await db.appSettings.findUnique({
      where: { shop: normalizedShop },
      select: { b2bAccessSettings: true, customerAccountsVersion: true },
    });
    const versionRaw = row?.customerAccountsVersion;
    const customerAccountsVersion: CustomerAccountsVersion =
      versionRaw === "classic" || versionRaw === "new" ? versionRaw : "unknown";
    return {
      settings: parseB2bAccessSettings(row?.b2bAccessSettings),
      customerAccountsVersion,
    };
  };
  if (db !== prisma) return load();
  return dedupeRequestInflight("b2b-access-settings", normalizedShop, load);
}

export async function saveB2bAccessSettingsForShop(
  shop: string,
  input: {
    b2bAccessSettings?: Partial<B2bAccessSettings>;
    customerAccountsVersion?: CustomerAccountsVersion;
  },
  db: typeof prisma = prisma
): Promise<{ settings: B2bAccessSettings; customerAccountsVersion: CustomerAccountsVersion }> {
  const normalizedShop = normalizeTenantShop(shop);
  const current = await getB2bAccessSettingsForShop(normalizedShop, db);
  const patch = input.b2bAccessSettings ?? {};
  const mergedSettings: B2bAccessSettings = {
    strictB2bMode:
      typeof patch.strictB2bMode === "boolean"
        ? patch.strictB2bMode
        : current.settings.strictB2bMode,
    requireCompanyAssociation:
      typeof patch.requireCompanyAssociation === "boolean"
        ? patch.requireCompanyAssociation
        : current.settings.requireCompanyAssociation,
    requireOrderingPermission:
      typeof patch.requireOrderingPermission === "boolean"
        ? patch.requireOrderingPermission
        : current.settings.requireOrderingPermission,
    defaultCompanyOrderingRole:
      patch.defaultCompanyOrderingRole === "LOCATION_ADMIN"
        ? "LOCATION_ADMIN"
        : patch.defaultCompanyOrderingRole === "ORDERING_ONLY"
          ? "ORDERING_ONLY"
          : current.settings.defaultCompanyOrderingRole,
    checkoutProtectionMode:
      patch.checkoutProtectionMode !== undefined
        ? normalizeCheckoutProtectionMode(patch.checkoutProtectionMode)
        : current.settings.checkoutProtectionMode ?? "off",
    checkoutRequireAuthentication:
      typeof patch.checkoutRequireAuthentication === "boolean"
        ? patch.checkoutRequireAuthentication
        : current.settings.checkoutRequireAuthentication ?? true,
    checkoutApprovedTags:
      patch.checkoutApprovedTags !== undefined
        ? normalizeApprovedTagsList(patch.checkoutApprovedTags)
        : current.settings.checkoutApprovedTags ?? ["status:approved"],
    checkoutRequireCompanyContact:
      typeof patch.checkoutRequireCompanyContact === "boolean"
        ? patch.checkoutRequireCompanyContact
        : current.settings.checkoutRequireCompanyContact ?? true,
    checkoutBlockedGuestMessage:
      typeof patch.checkoutBlockedGuestMessage === "string" &&
      patch.checkoutBlockedGuestMessage.trim()
        ? patch.checkoutBlockedGuestMessage.trim()
        : current.settings.checkoutBlockedGuestMessage ??
          DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
    checkoutBlockedUnapprovedMessage:
      typeof patch.checkoutBlockedUnapprovedMessage === "string" &&
      patch.checkoutBlockedUnapprovedMessage.trim()
        ? patch.checkoutBlockedUnapprovedMessage.trim()
        : current.settings.checkoutBlockedUnapprovedMessage ??
          DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
    checkoutBlockedStrictB2bMessage:
      typeof patch.checkoutBlockedStrictB2bMessage === "string" &&
      patch.checkoutBlockedStrictB2bMessage.trim()
        ? patch.checkoutBlockedStrictB2bMessage.trim()
        : current.settings.checkoutBlockedStrictB2bMessage ??
          DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
    checkoutConfigRevision:
      typeof patch.checkoutConfigRevision === "number" &&
      Number.isFinite(patch.checkoutConfigRevision)
        ? Math.max(0, Math.floor(patch.checkoutConfigRevision))
        : current.settings.checkoutConfigRevision ?? 0,
    checkoutValidationRemote:
      patch.checkoutValidationRemote !== undefined
        ? patch.checkoutValidationRemote
        : current.settings.checkoutValidationRemote ?? null,
    catalogAssignmentDefault:
      patch.catalogAssignmentDefault !== undefined
        ? parseShopCatalogAssignmentDefault(patch.catalogAssignmentDefault)
        : parseShopCatalogAssignmentDefault(current.settings.catalogAssignmentDefault),
  };
  const nextVersion: CustomerAccountsVersion =
    input.customerAccountsVersion ?? current.customerAccountsVersion;

  await db.appSettings.upsert({
    where: { shop: normalizedShop },
    create: {
      shop: normalizedShop,
      b2bAccessSettings: mergedSettings as unknown as Prisma.InputJsonValue,
      customerAccountsVersion: nextVersion,
    },
    update: {
      b2bAccessSettings: mergedSettings as unknown as Prisma.InputJsonValue,
      customerAccountsVersion: nextVersion,
    },
  });

  return { settings: mergedSettings, customerAccountsVersion: nextVersion };
}

/**
 * Tenant-scoped, transactional dual-write of B2B company IDs and approval persistence state.
 * Preserves all unrelated `customData` keys while updating both structured columns and legacy JSON keys.
 */
export async function dualWriteRegistrationB2bPersistence(
  shop: string,
  registrationId: string,
  update: {
    shopifyCompanyId?: string | null;
    shopifyCompanyLocationId?: string | null;
    shopifyCompanyContactId?: string | null;
    registrationType?: string | null;
    approvalState?: RegistrationApprovalState | null;
    approvalError?: string | null;
    approvalVerifiedAt?: Date | null;
    approvalOperationId?: string | null;
  },
  db: typeof prisma = prisma
): Promise<{ updated: boolean }> {
  const normalizedShop = normalizeTenantShop(shop);
  const existing = await db.registration.findFirst({
    where: { id: registrationId, shop: normalizedShop },
    select: {
      id: true,
      customData: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
      registrationType: true,
    },
  });
  if (!existing) {
    return { updated: false };
  }

  const baseCustomData: Record<string, unknown> =
    existing.customData &&
    typeof existing.customData === "object" &&
    !Array.isArray(existing.customData)
      ? { ...(existing.customData as Record<string, unknown>) }
      : {};

  const nextCompanyId =
    update.shopifyCompanyId !== undefined
      ? cleanOptionalString(update.shopifyCompanyId)
      : existing.shopifyCompanyId;
  const nextLocationId =
    update.shopifyCompanyLocationId !== undefined
      ? cleanOptionalString(update.shopifyCompanyLocationId)
      : existing.shopifyCompanyLocationId;
  const nextContactId =
    update.shopifyCompanyContactId !== undefined
      ? cleanOptionalString(update.shopifyCompanyContactId)
      : existing.shopifyCompanyContactId;

  const mergedCustomData: Record<string, unknown> = { ...baseCustomData };
  writeB2bCompanyAdminSettings(mergedCustomData, {
    ...(nextCompanyId ? { shopifyCompanyId: nextCompanyId } : {}),
    ...(nextLocationId ? { shopifyCompanyLocationId: nextLocationId } : {}),
    ...(nextContactId ? { shopifyCompanyContactId: nextContactId } : {}),
  });

  const nextRegType =
    update.registrationType !== undefined
      ? cleanOptionalString(update.registrationType)
      : existing.registrationType;
  if (nextRegType) {
    mergedCustomData[FORM_TYPE_CUSTOM_DATA_KEY] = nextRegType;
  }

  const res = await db.registration.updateMany({
    where: { id: registrationId, shop: normalizedShop },
    data: {
      shopifyCompanyId: nextCompanyId,
      shopifyCompanyLocationId: nextLocationId,
      shopifyCompanyContactId: nextContactId,
      registrationType: nextRegType,
      ...(update.approvalState !== undefined ? { approvalState: update.approvalState } : {}),
      ...(update.approvalError !== undefined ? { approvalError: update.approvalError } : {}),
      ...(update.approvalVerifiedAt !== undefined
        ? { approvalVerifiedAt: update.approvalVerifiedAt }
        : {}),
      ...(update.approvalOperationId !== undefined
        ? { approvalOperationId: update.approvalOperationId }
        : {}),
      customData: mergedCustomData as Prisma.InputJsonValue,
    },
  });

  return { updated: res.count > 0 };
}

/**
 * Optimistic concurrency & lease acquisition helper for Phase 04 idempotent approval retries.
 * Only succeeds if the registration belongs to `shop`, matches expected version (optional),
 * and either has no active lease OR the lease is expired OR already held by `operationId`.
 */
export async function acquireRegistrationApprovalLease(
  shop: string,
  registrationId: string,
  operationId: string,
  leaseDurationMs: number = 60_000,
  db: typeof prisma = prisma,
  now: Date = new Date()
): Promise<{ acquired: boolean; approvalVersion?: number; reason?: string }> {
  const normalizedShop = normalizeTenantShop(shop);
  if (!operationId.trim()) {
    throw new Error("operationId is required to acquire an approval lease.");
  }
  const expiresAt = new Date(now.getTime() + Math.max(5_000, leaseDurationMs));

  const res = await db.registration.updateMany({
    where: {
      id: registrationId,
      shop: normalizedShop,
      OR: [
        { approvalLeaseExpiresAt: null },
        { approvalLeaseExpiresAt: { lte: now } },
        { approvalOperationId: operationId },
      ],
    },
    data: {
      approvalState: "in_progress",
      approvalOperationId: operationId,
      approvalLeaseExpiresAt: expiresAt,
      approvalVersion: { increment: 1 },
    },
  });

  if (res.count === 0) {
    const exists = await db.registration.findFirst({
      where: { id: registrationId, shop: normalizedShop },
      select: { id: true },
    });
    return {
      acquired: false,
      reason: exists ? "lease_active" : "not_found_or_cross_tenant",
    };
  }

  const after = await db.registration.findFirst({
    where: { id: registrationId, shop: normalizedShop },
    select: { approvalVersion: true },
  });
  return { acquired: true, approvalVersion: after?.approvalVersion ?? 1 };
}

/**
 * Releases an approval lease held by `operationId` and records final state/error cleanly.
 */
export async function releaseRegistrationApprovalLease(
  shop: string,
  registrationId: string,
  operationId: string,
  outcome: {
    approvalState: RegistrationApprovalState;
    approvalError?: string | null;
    approvalVerifiedAt?: Date | null;
  },
  db: typeof prisma = prisma
): Promise<{ released: boolean }> {
  const normalizedShop = normalizeTenantShop(shop);
  const res = await db.registration.updateMany({
    where: {
      id: registrationId,
      shop: normalizedShop,
      approvalOperationId: operationId,
    },
    data: {
      approvalState: outcome.approvalState,
      approvalError: outcome.approvalError ?? null,
      ...(outcome.approvalVerifiedAt !== undefined
        ? { approvalVerifiedAt: outcome.approvalVerifiedAt }
        : {}),
      approvalLeaseExpiresAt: null,
      approvalVersion: { increment: 1 },
    },
  });
  return { released: res.count > 0 };
}

export interface ApprovalOperationLease {
  shop: string;
  registrationId: string;
  operationId: string;
  approvalVersion: number;
  leaseExpiresAt: Date;
  previousState: ApprovalState;
  previousStatus: string;
  recoveredExpiredLease: boolean;
}

export interface ClaimLeaseResult {
  acquired: boolean;
  lease?: ApprovalOperationLease;
  reason?:
    | "not_found_or_cross_tenant"
    | "lease_active"
    | "already_approved"
    | "already_revoked"
    | "ineligible_status";
  activeOperationId?: string | null;
  activeState?: ApprovalState;
}

/**
 * Phase 04: Atomic, tenant-scoped lease claim with fencing (`approvalVersion`) and
 * mutual exclusion across concurrent approval and rejection/revocation operations.
 *
 * Uses a single conditional `UPDATE ... WHERE` (no long-running DB transaction).
 */
export async function claimApprovalOperationLease(
  shop: string,
  registrationId: string,
  options: {
    mode: "approve" | "revoke";
    operationId: string;
    leaseDurationMs?: number;
    now?: Date;
    db?: typeof prisma;
  },
): Promise<ClaimLeaseResult> {
  const normalizedShop = normalizeTenantShop(shop);
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const opId = options.operationId.trim();
  if (!opId) {
    throw new Error("operationId is required to claim an approval operation lease.");
  }

  const existing = await db.registration.findFirst({
    where: { id: registrationId, shop: normalizedShop },
    select: {
      id: true,
      status: true,
      approvalState: true,
      approvalOperationId: true,
      approvalVersion: true,
      approvalLeaseExpiresAt: true,
    },
  });

  if (!existing) {
    return { acquired: false, reason: "not_found_or_cross_tenant" };
  }

  const prevState = normalizeApprovalState(existing.approvalState, existing.status);
  const prevStatus = (existing.status || "pending").toLowerCase();

  // Check if an unexpired lease is currently held by another operation
  if (
    existing.approvalLeaseExpiresAt &&
    existing.approvalLeaseExpiresAt.getTime() > now.getTime()
  ) {
    return {
      acquired: false,
      reason: "lease_active",
      activeOperationId: existing.approvalOperationId,
      activeState: prevState,
    };
  }

  if (options.mode === "approve") {
    if (prevStatus === "approved" && prevState === "verified_approved") {
      return {
        acquired: false,
        reason: "already_approved",
        activeOperationId: existing.approvalOperationId,
        activeState: prevState,
      };
    }
    if (prevStatus === "denied" || prevState === "revocation_completed") {
      return {
        acquired: false,
        reason: "ineligible_status",
        activeOperationId: existing.approvalOperationId,
        activeState: prevState,
      };
    }
  } else {
    if (prevStatus === "denied" && prevState === "revocation_completed") {
      return {
        acquired: false,
        reason: "already_revoked",
        activeOperationId: existing.approvalOperationId,
        activeState: prevState,
      };
    }
  }

  const recoveredExpiredLease = Boolean(
    existing.approvalLeaseExpiresAt &&
      existing.approvalLeaseExpiresAt.getTime() <= now.getTime(),
  );
  const clampedMs = Math.max(1_000, Math.min(300_000, options.leaseDurationMs ?? 45_000));
  const leaseExpiresAt = new Date(now.getTime() + clampedMs);
  const targetState: ApprovalState =
    options.mode === "approve" ? "approval_in_progress" : "revocation_in_progress";

  const claimed = await db.registration.updateMany({
    where: {
      id: registrationId,
      shop: normalizedShop,
      approvalVersion: existing.approvalVersion,
      OR: [{ approvalLeaseExpiresAt: null }, { approvalLeaseExpiresAt: { lte: now } }],
    },
    data: {
      approvalState: targetState,
      approvalOperationId: opId,
      approvalLeaseExpiresAt: leaseExpiresAt,
      approvalVersion: { increment: 1 },
    },
  });

  if (claimed.count === 0) {
    // Lost race against a concurrent worker that bumped approvalVersion or claimed the lease
    const latest = await db.registration.findFirst({
      where: { id: registrationId, shop: normalizedShop },
      select: { approvalOperationId: true, approvalState: true, status: true },
    });
    return {
      acquired: false,
      reason: "lease_active",
      activeOperationId: latest?.approvalOperationId ?? null,
      activeState: latest
        ? normalizeApprovalState(latest.approvalState, latest.status)
        : prevState,
    };
  }

  return {
    acquired: true,
    lease: {
      shop: normalizedShop,
      registrationId,
      operationId: opId,
      approvalVersion: existing.approvalVersion + 1,
      leaseExpiresAt,
      previousState: prevState,
      previousStatus: prevStatus,
      recoveredExpiredLease,
    },
  };
}

/**
 * Phase 04: Fenced state/persistence advancement.
 * Fails closed (`ok: false, reason: "stale_worker_fenced"`) if this worker lost ownership
 * of `(approvalOperationId, approvalVersion)` — e.g. after lease expiration & takeover.
 */
export async function advanceFencedApprovalOperation(
  lease: ApprovalOperationLease,
  update: {
    status?: "pending" | "approved" | "denied";
    approvalState?: ApprovalState;
    approvalError?: string | null;
    approvalVerifiedAt?: Date | null;
    reviewedAt?: Date | null;
    passwordHash?: string | null;
    customerId?: string | null;
    shopifyCompanyId?: string | null;
    shopifyCompanyLocationId?: string | null;
    shopifyCompanyContactId?: string | null;
    registrationType?: string | null;
    customData?: Record<string, unknown>;
    releaseLease?: boolean;
    extendLeaseMs?: number;
    now?: Date;
  },
  db: typeof prisma = prisma,
): Promise<{ ok: boolean; lease?: ApprovalOperationLease; reason?: "stale_worker_fenced" }> {
  const now = update.now ?? new Date();
  let nextLeaseExpiresAt: Date | null | undefined = undefined;
  if (update.releaseLease) {
    nextLeaseExpiresAt = null;
  } else if (typeof update.extendLeaseMs === "number") {
    const clampedMs = Math.max(1_000, Math.min(300_000, update.extendLeaseMs));
    nextLeaseExpiresAt = new Date(now.getTime() + clampedMs);
  }

  const data: Record<string, unknown> = {
    approvalVersion: { increment: 1 },
  };
  if (update.status !== undefined) data.status = update.status;
  if (update.approvalState !== undefined) data.approvalState = update.approvalState;
  if (update.approvalError !== undefined) data.approvalError = update.approvalError;
  if (update.approvalVerifiedAt !== undefined) data.approvalVerifiedAt = update.approvalVerifiedAt;
  if (update.reviewedAt !== undefined) data.reviewedAt = update.reviewedAt;
  if (update.passwordHash !== undefined) data.passwordHash = update.passwordHash;
  if (update.customerId !== undefined) data.customerId = update.customerId;
  if (update.shopifyCompanyId !== undefined) data.shopifyCompanyId = update.shopifyCompanyId;
  if (update.shopifyCompanyLocationId !== undefined) {
    data.shopifyCompanyLocationId = update.shopifyCompanyLocationId;
  }
  if (update.shopifyCompanyContactId !== undefined) {
    data.shopifyCompanyContactId = update.shopifyCompanyContactId;
  }
  if (update.registrationType !== undefined) data.registrationType = update.registrationType;
  if (update.customData !== undefined) {
    data.customData = update.customData as Prisma.InputJsonValue;
  }
  if (nextLeaseExpiresAt !== undefined) {
    data.approvalLeaseExpiresAt = nextLeaseExpiresAt;
  }

  const res = await db.registration.updateMany({
    where: {
      id: lease.registrationId,
      shop: lease.shop,
      approvalOperationId: lease.operationId,
      approvalVersion: lease.approvalVersion,
    },
    data,
  });

  if (res.count === 0) {
    return { ok: false, reason: "stale_worker_fenced" };
  }

  return {
    ok: true,
    lease: {
      ...lease,
      approvalVersion: lease.approvalVersion + 1,
      leaseExpiresAt: nextLeaseExpiresAt ?? lease.leaseExpiresAt,
    },
  };
}
