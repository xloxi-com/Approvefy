/**
 * Phase 05: Shared pure configuration, grant-record, and status-descriptor helpers
 * for the Native Shopify Cart & Checkout Validation Function (`extensions/checkout-validation`).
 *
 * Safe to import on both server and client (no `.server` dependencies).
 */

export const CHECKOUT_VALIDATION_SCHEMA_VERSION = 1;
export const CHECKOUT_GRANTS_SCHEMA_VERSION = 1;

export const APPROVEFY_VALIDATION_FUNCTION_HANDLE = "approvefy-checkout-validation";
export const APPROVEFY_VALIDATION_TITLE = "Approvefy Checkout Protection";

export const CHECKOUT_VALIDATION_METAFIELD_NAMESPACE = "$app:approvefy";
export const CHECKOUT_VALIDATION_CONFIG_KEY = "checkout_validation_config";
export const B2B_CHECKOUT_GRANTS_KEY = "b2b_checkout_grants";

export const REQUIRED_VALIDATION_SCOPES = ["read_validations", "write_validations"] as const;

export type CheckoutProtectionMode = "off" | "legacy_tag" | "strict_b2b";

export type CheckoutValidationActivationStatus =
  | "not_configured"
  | "missing_permission"
  | "unsupported_merchant_config"
  | "pending_activation"
  | "active_verified"
  | "configuration_mismatch"
  | "activation_failed";

export interface CheckoutValidationConfigPayload {
  schemaVersion: number;
  mode: CheckoutProtectionMode;
  requireAuthentication: boolean;
  approvedTags: string[];
  requireCompanyApproval: boolean;
  requireCompanyContact: boolean;
  blockedGuestMessage: string;
  blockedUnapprovedMessage: string;
  blockedStrictB2bMessage: string;
  enabled: boolean;
  configRevision: number;
}

export interface CheckoutApprovalGrantRecord {
  /** Shopify Customer GID */
  cust: string;
  /** Shopify Company GID */
  c: string;
  /** Shopify CompanyLocation GID */
  l: string;
  /** Shopify CompanyContact GID */
  ct: string;
  /** Grant state */
  s: "approved" | "revoked";
  /** Monotonic revision counter */
  rev: number;
}

export interface CheckoutApprovalTombstoneRecord {
  /** Shopify Customer GID */
  cust: string;
  /** Shopify Company GID (or "*" for customer-wide revocation floor) */
  c: string;
  /** Shopify CompanyLocation GID (or "*") */
  l: string;
  /** Shopify CompanyContact GID (or "*") */
  ct?: string;
  /** Monotonic revocation revision floor — blocks stale publishes with rev <= this value */
  rev: number;
}

export interface CheckoutApprovalGrantsPayload {
  v: number;
  grants: CheckoutApprovalGrantRecord[];
  /** Phase 07: Monotonic revocation tombstones to block stale/delayed workers from resurrecting revoked grants. */
  tombstones?: CheckoutApprovalTombstoneRecord[];
}

export interface CheckoutValidationRemoteSnapshot {
  shopifyValidationId: string | null;
  functionId: string | null;
  functionInstalled: boolean;
  duplicateValidationIds: string[];
  remoteEnabled: boolean;
  remoteBlockOnFailure: boolean;
  remoteMode: CheckoutProtectionMode | null;
  remoteConfigRevision: number | null;
  remoteConfigValid: boolean;
  hasRequiredScopes: boolean;
  missingScopes: string[];
  activationStatus: CheckoutValidationActivationStatus;
  lastVerifiedAt: string | null;
  lastError: string | null;
  /**
   * Set when Shopify could not be read (revoked permission or failed lookup)
   * and the last confirmed rule was on. Never counts as active.
   */
  unverifiedRemoteRule?: boolean;
}

export type ShopifyFunctionDistribution = "public" | "custom";

export type NativeValidationCompatibility =
  | "supported"
  | "requires_shopify_plus"
  | "unknown";

/**
 * Whether the merchant's Shopify plan can run native checkout validation.
 * Public App Store apps work on any plan; custom apps need Shopify Plus.
 * https://shopify.dev/docs/apps/build/functions
 * Approvefy subscription tiers play no part here.
 */
export function evaluateNativeValidationCompatibility(input: {
  distribution: ShopifyFunctionDistribution;
  shopifyPlus: boolean;
  planDisplayName: string | null;
}): NativeValidationCompatibility {
  if (!input.planDisplayName && !input.shopifyPlus) return "unknown";
  if (input.distribution === "public" || input.shopifyPlus) {
    return "supported";
  }
  return "requires_shopify_plus";
}

export type MerchantProtectionStatus =
  | "active"
  | "pending"
  | "inactive"
  | "permission"
  | "unsupported"
  | "error";

/** Merchant-facing status. Active requires a live, confirmed Shopify rule. */
export function resolveCheckoutProtectionView(input: {
  desiredMode: CheckoutProtectionMode;
  selectedMode: CheckoutProtectionMode;
  remote: Pick<
    CheckoutValidationRemoteSnapshot,
    "activationStatus" | "remoteEnabled" | "unverifiedRemoteRule"
  >;
  hasRequiredScopes: boolean;
  /** False when `remote` is a stored snapshot rather than a live Shopify read. */
  verifiedLive: boolean;
}): { status: MerchantProtectionStatus; showPermissionRequest: boolean } {
  const { activationStatus, remoteEnabled } = input.remote;
  const ruleMayBeOn = remoteEnabled === true || input.remote.unverifiedRemoteRule === true;
  const showPermissionRequest =
    input.verifiedLive &&
    !input.hasRequiredScopes &&
    (input.selectedMode !== "off" || input.desiredMode !== "off" || ruleMayBeOn);

  let status: MerchantProtectionStatus;
  if (input.desiredMode === "off" && !ruleMayBeOn) {
    status = "inactive";
  } else if (!input.verifiedLive) {
    status = "error";
  } else if (activationStatus === "active_verified" && remoteEnabled === true) {
    status = "active";
  } else if (activationStatus === "pending_activation") {
    status = "pending";
  } else if (activationStatus === "missing_permission") {
    status = "permission";
  } else if (activationStatus === "unsupported_merchant_config") {
    status = "unsupported";
  } else {
    status = "error";
  }
  return { status, showPermissionRequest };
}

export const DEFAULT_CHECKOUT_MESSAGES = Object.freeze({
  blockedGuestMessage: "Please sign in with an approved customer account before checking out.",
  blockedUnapprovedMessage: "Your account must be approved before you can complete checkout.",
  blockedStrictB2bMessage:
    "B2B checkout requires an approved company account and verified purchasing location.",
});

export function normalizeCheckoutProtectionMode(raw: unknown): CheckoutProtectionMode {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "legacy_tag") return "legacy_tag";
  if (s === "strict_b2b") return "strict_b2b";
  return "off";
}

export function normalizeApprovedTagsList(raw: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const t = String(item ?? "").trim();
      if (t) list.push(t);
    }
  } else if (typeof raw === "string") {
    for (const part of raw.split(",")) {
      const t = part.trim();
      if (t) list.push(t);
    }
  }
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const tag of list) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(tag);
  }
  return deduped;
}

export function buildCheckoutValidationConfigPayload(input: {
  mode: CheckoutProtectionMode;
  requireAuthentication?: boolean;
  approvedTags?: string[] | string;
  requireCompanyApproval?: boolean;
  requireCompanyContact?: boolean;
  blockedGuestMessage?: string | null;
  blockedUnapprovedMessage?: string | null;
  blockedStrictB2bMessage?: string | null;
  configRevision: number;
}): CheckoutValidationConfigPayload {
  const mode = normalizeCheckoutProtectionMode(input.mode);
  const enabled = mode !== "off";
  const approvedTags = normalizeApprovedTagsList(input.approvedTags);
  const effectiveTags =
    mode === "legacy_tag" && approvedTags.length === 0 ? ["status:approved"] : approvedTags;

  const cleanMsg = (raw: string | null | undefined, fallback: string) => {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    return (trimmed || fallback).slice(0, 240);
  };

  return {
    schemaVersion: CHECKOUT_VALIDATION_SCHEMA_VERSION,
    mode,
    requireAuthentication: input.requireAuthentication !== false,
    approvedTags: effectiveTags,
    requireCompanyApproval: mode === "strict_b2b" ? input.requireCompanyApproval !== false : false,
    requireCompanyContact: mode === "strict_b2b" ? input.requireCompanyContact !== false : false,
    blockedGuestMessage: cleanMsg(
      input.blockedGuestMessage,
      DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
    ),
    blockedUnapprovedMessage: cleanMsg(
      input.blockedUnapprovedMessage,
      DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
    ),
    blockedStrictB2bMessage: cleanMsg(
      input.blockedStrictB2bMessage,
      DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
    ),
    enabled,
    configRevision: Math.max(1, Math.floor(Number(input.configRevision) || 1)),
  };
}

export function parseCheckoutValidationConfigPayload(
  raw: string | null | undefined,
): { ok: true; payload: CheckoutValidationConfigPayload } | { ok: false; reason: string } {
  if (!raw || !raw.trim()) return { ok: false, reason: "missing_config" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "malformed_config" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "malformed_config" };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== CHECKOUT_VALIDATION_SCHEMA_VERSION) {
    return { ok: false, reason: "unsupported_schema_version" };
  }
  const modeStr = typeof obj.mode === "string" ? obj.mode.trim() : "";
  if (modeStr !== "off" && modeStr !== "legacy_tag" && modeStr !== "strict_b2b") {
    return { ok: false, reason: "unknown_mode" };
  }
  return {
    ok: true,
    payload: {
      schemaVersion: CHECKOUT_VALIDATION_SCHEMA_VERSION,
      mode: modeStr,
      requireAuthentication: obj.requireAuthentication !== false,
      approvedTags: normalizeApprovedTagsList(obj.approvedTags),
      requireCompanyApproval: obj.requireCompanyApproval !== false,
      requireCompanyContact: obj.requireCompanyContact !== false,
      blockedGuestMessage:
        typeof obj.blockedGuestMessage === "string" && obj.blockedGuestMessage.trim()
          ? obj.blockedGuestMessage.trim()
          : DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
      blockedUnapprovedMessage:
        typeof obj.blockedUnapprovedMessage === "string" && obj.blockedUnapprovedMessage.trim()
          ? obj.blockedUnapprovedMessage.trim()
          : DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
      blockedStrictB2bMessage:
        typeof obj.blockedStrictB2bMessage === "string" && obj.blockedStrictB2bMessage.trim()
          ? obj.blockedStrictB2bMessage.trim()
          : DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
      enabled: typeof obj.enabled === "boolean" ? obj.enabled : modeStr !== "off",
      configRevision:
        typeof obj.configRevision === "number" && Number.isFinite(obj.configRevision)
          ? Math.floor(obj.configRevision)
          : 0,
    },
  };
}

/**
 * Parses compact app-owned customer checkout approval grants JSON.
 * Returns empty grants list if missing; marks malformed/unsupported cleanly.
 */
export function parseCheckoutApprovalGrantsPayload(
  raw: string | null | undefined,
): { ok: true; payload: CheckoutApprovalGrantsPayload } | { ok: false; reason: string } {
  if (!raw || !raw.trim()) {
    return { ok: true, payload: { v: CHECKOUT_GRANTS_SCHEMA_VERSION, grants: [] } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "malformed_grants" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "malformed_grants" };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== CHECKOUT_GRANTS_SCHEMA_VERSION || !Array.isArray(obj.grants)) {
    return { ok: false, reason: "unsupported_grants_version" };
  }

  const grants: CheckoutApprovalGrantRecord[] = [];
  for (const item of obj.grants) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const cust = typeof rec.cust === "string" ? rec.cust.trim() : "";
    const c = typeof rec.c === "string" ? rec.c.trim() : "";
    const l = typeof rec.l === "string" ? rec.l.trim() : "";
    const ct = typeof rec.ct === "string" ? rec.ct.trim() : "";
    const s = rec.s === "approved" ? "approved" : rec.s === "revoked" ? "revoked" : null;
    const rev = typeof rec.rev === "number" && Number.isFinite(rec.rev) ? Math.floor(rec.rev) : 1;
    if (!cust || !c || !l || !ct || !s) continue;
    grants.push({ cust, c, l, ct, s, rev });
  }

  const tombstones: CheckoutApprovalTombstoneRecord[] = [];
  if (Array.isArray(obj.tombstones)) {
    for (const item of obj.tombstones) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const cust = typeof rec.cust === "string" ? rec.cust.trim() : "";
      const c = typeof rec.c === "string" ? rec.c.trim() : "";
      const l = typeof rec.l === "string" ? rec.l.trim() : "";
      const ct = typeof rec.ct === "string" ? rec.ct.trim() : undefined;
      const rev = typeof rec.rev === "number" && Number.isFinite(rec.rev) ? Math.floor(rec.rev) : 0;
      if (!cust || !c || !l || rev <= 0) continue;
      tombstones.push({ cust, c, l, ...(ct ? { ct } : {}), rev });
    }
  }

  return {
    ok: true,
    payload: {
      v: CHECKOUT_GRANTS_SCHEMA_VERSION,
      grants,
      ...(tombstones.length > 0 ? { tombstones } : {}),
    },
  };
}

function tombstoneMatchesTuple(
  t: CheckoutApprovalTombstoneRecord,
  cust: string,
  c: string,
  l: string,
  ct: string,
): boolean {
  if (t.cust !== cust) return false;
  if (t.c !== "*" && t.c !== c) return false;
  if (t.l !== "*" && t.l !== l) return false;
  if (t.ct && t.ct !== "*" && t.ct !== ct) return false;
  return true;
}

export function upsertCheckoutApprovalGrant(
  existing: CheckoutApprovalGrantsPayload,
  grant: {
    customerGid: string;
    companyGid: string;
    locationGid: string;
    contactGid: string;
    /** Phase 07: Optional monotonic generation revision; refuses stale writes if Shopify already has rev >= expectedRevision. */
    expectedRevision?: number;
  },
): {
  payload: CheckoutApprovalGrantsPayload;
  revision: number;
  blockedByStaleRevision?: boolean;
  blockingRevision?: number;
} {
  const cust = grant.customerGid.trim();
  const c = grant.companyGid.trim();
  const l = grant.locationGid.trim();
  const ct = grant.contactGid.trim();
  const existingTombstones = existing.tombstones ?? [];

  let maxRev = 0;
  let highestTupleRev = 0;

  for (const g of existing.grants) {
    if (g.rev > maxRev) maxRev = g.rev;
    if (g.cust === cust && g.c === c && g.l === l && g.rev > highestTupleRev) {
      highestTupleRev = g.rev;
    }
  }
  for (const t of existingTombstones) {
    if (t.rev > maxRev) maxRev = t.rev;
    if (tombstoneMatchesTuple(t, cust, c, l, ct) && t.rev > highestTupleRev) {
      highestTupleRev = t.rev;
    }
  }

  if (
    typeof grant.expectedRevision === "number" &&
    Number.isFinite(grant.expectedRevision) &&
    grant.expectedRevision > 0 &&
    highestTupleRev >= Math.floor(grant.expectedRevision)
  ) {
    return {
      payload: existing,
      revision: highestTupleRev,
      blockedByStaleRevision: true,
      blockingRevision: highestTupleRev,
    };
  }

  const nextGrants: CheckoutApprovalGrantRecord[] = [];
  for (const g of existing.grants) {
    // Keep grants for other company/location/contact tuples untouched (multi-company support!)
    if (g.cust === cust && g.c === c && g.l === l) {
      continue;
    }
    if (g.s === "approved") {
      nextGrants.push(g);
    }
  }

  const revision =
    typeof grant.expectedRevision === "number" &&
    Number.isFinite(grant.expectedRevision) &&
    grant.expectedRevision > 0
      ? Math.floor(grant.expectedRevision)
      : maxRev + 1;

  nextGrants.push({ cust, c, l, ct, s: "approved", rev: revision });

  // Bound lists compactly within Shopify Function input limits
  const boundedGrants = nextGrants.slice(-50);
  const boundedTombstones = existingTombstones.slice(-50);
  return {
    payload: {
      v: CHECKOUT_GRANTS_SCHEMA_VERSION,
      grants: boundedGrants,
      ...(boundedTombstones.length > 0 ? { tombstones: boundedTombstones } : {}),
    },
    revision,
  };
}

export function removeCheckoutApprovalGrant(
  existing: CheckoutApprovalGrantsPayload,
  target: {
    customerGid: string;
    companyGid?: string | null;
    locationGid?: string | null;
    contactGid?: string | null;
    /**
     * Phase 07: Optional monotonic revocation revision.
     * - Removes ONLY matching grants with `rev <= revocationRevision` (never deletes a newer valid approval!).
     * - Persists a monotonic tombstone at `revocationRevision` so delayed approval workers with `rev <= revocationRevision` cannot resurrect it.
     */
    revocationRevision?: number;
  },
): { payload: CheckoutApprovalGrantsPayload; removedCount: number; preservedNewerCount: number } {
  const cust = target.customerGid.trim();
  const c = target.companyGid?.trim() || null;
  const l = target.locationGid?.trim() || null;
  const ct = target.contactGid?.trim() || null;
  const revFloor =
    typeof target.revocationRevision === "number" &&
    Number.isFinite(target.revocationRevision) &&
    target.revocationRevision > 0
      ? Math.floor(target.revocationRevision)
      : null;

  let removedCount = 0;
  let preservedNewerCount = 0;
  const remaining: CheckoutApprovalGrantRecord[] = [];

  for (const g of existing.grants) {
    const matchesCustomer = g.cust === cust;
    const matchesCompany = !c || g.c === c;
    const matchesLocation = !l || g.l === l;
    const matchesContact = !ct || g.ct === ct;

    if (matchesCustomer && matchesCompany && matchesLocation && matchesContact) {
      if (revFloor !== null && g.rev > revFloor) {
        // Newer valid approval exists — compensating/older revocation MUST NOT delete it!
        preservedNewerCount += 1;
        if (g.s === "approved") remaining.push(g);
        continue;
      }
      removedCount += 1;
      continue;
    }
    if (g.s === "approved") {
      remaining.push(g);
    }
  }

  const nextTombstones = [...(existing.tombstones ?? [])];
  if (revFloor !== null) {
    const tc = c || "*";
    const tl = l || "*";
    const tct = ct || undefined;
    const existingIdx = nextTombstones.findIndex(
      (t) => t.cust === cust && t.c === tc && t.l === tl && (t.ct || undefined) === tct,
    );
    if (existingIdx >= 0) {
      if (revFloor > nextTombstones[existingIdx].rev) {
        nextTombstones[existingIdx] = { ...nextTombstones[existingIdx], rev: revFloor };
      }
    } else {
      nextTombstones.push({ cust, c: tc, l: tl, ...(tct ? { ct: tct } : {}), rev: revFloor });
    }
  }

  const boundedTombstones = nextTombstones.slice(-50);
  return {
    payload: {
      v: CHECKOUT_GRANTS_SCHEMA_VERSION,
      grants: remaining,
      ...(boundedTombstones.length > 0 ? { tombstones: boundedTombstones } : {}),
    },
    removedCount,
    preservedNewerCount,
  };
}

export function hasMatchingCheckoutApprovalGrant(
  payload: CheckoutApprovalGrantsPayload,
  target: {
    customerGid: string;
    companyGid: string;
    locationGid: string;
    contactGid: string;
  },
): boolean {
  const cust = target.customerGid.trim();
  const c = target.companyGid.trim();
  const l = target.locationGid.trim();
  const ct = target.contactGid.trim();
  return payload.grants.some(
    (g) => g.s === "approved" && g.cust === cust && g.c === c && g.l === l && g.ct === ct,
  );
}

export interface AdminCheckoutProtectionStatusDescriptor {
  status: CheckoutValidationActivationStatus;
  badgeLabel: string;
  badgeTone: "success" | "warning" | "critical" | "info" | "neutral";
  summary: string;
  canRetrySync: boolean;
  canDisable: boolean;
}

export function describeCheckoutProtectionStatusForAdmin(input: {
  activationStatus: CheckoutValidationActivationStatus;
  desiredMode: CheckoutProtectionMode;
  remoteEnabled: boolean;
  lastError?: string | null;
}): AdminCheckoutProtectionStatusDescriptor {
  switch (input.activationStatus) {
    case "active_verified":
      return {
        status: "active_verified",
        badgeLabel: "Active",
        badgeTone: "success",
        summary:
          input.desiredMode === "strict_b2b"
            ? "Strict B2B checkout protection is on."
            : "Tag checkout protection is on.",
        canRetrySync: false,
        canDisable: true,
      };
    case "missing_permission":
      return {
        status: "missing_permission",
        badgeLabel: "Permission needed",
        badgeTone: "warning",
        summary: "Grant Approvefy permission to manage checkout protection.",
        canRetrySync: false,
        canDisable: input.remoteEnabled,
      };
    case "unsupported_merchant_config":
      return {
        status: "unsupported_merchant_config",
        badgeLabel: "Not supported",
        badgeTone: "warning",
        summary:
          input.lastError ||
          "This store cannot use the selected protection mode.",
        canRetrySync: false,
        canDisable: input.remoteEnabled,
      };
    case "pending_activation":
      return {
        status: "pending_activation",
        badgeLabel: "Pending",
        badgeTone: "info",
        summary: "Waiting for Shopify confirmation. Refresh or retry.",
        canRetrySync: true,
        canDisable: true,
      };
    case "configuration_mismatch":
      return {
        status: "configuration_mismatch",
        badgeLabel: "Needs sync",
        badgeTone: "warning",
        summary: "Settings differ from Shopify. Click Retry to sync.",
        canRetrySync: true,
        canDisable: true,
      };
    case "activation_failed":
      return {
        status: "activation_failed",
        badgeLabel: "Failed",
        badgeTone: "critical",
        summary:
          input.lastError ||
          "Could not sync with Shopify. Retry or turn off.",
        canRetrySync: true,
        canDisable: input.remoteEnabled,
      };
    case "not_configured":
    default:
      return {
        status: "not_configured",
        badgeLabel: "Off",
        badgeTone: "neutral",
        summary: "Checkout Protection is off.",
        canRetrySync: false,
        canDisable: false,
      };
  }
}
