/**
 * Phase 04: Deterministic B2B Approval State Machine, Error Classification & Admin UI Status Model.
 *
 * Pure module (safe for both server orchestration and client React/Polaris rendering).
 *
 * Invariants:
 * - Preserves public `Registration.status` values: `"pending" | "approved" | "denied"`.
 * - Tracks detailed workflow progress in `Registration.approvalState`.
 * - Never exposes raw GraphQL stack traces, access tokens, credentials, or passwords in safe messages.
 */

export const WORKFLOW_META_CUSTOM_DATA_KEY = "_approvefyV2Workflow";

/**
 * Shopify Company.externalId rejects characters outside letters, numbers, and a
 * documented punctuation set. Spaces are a common merchant Company ID value and
 * must be normalized before companyCreate / companyUpdate.
 */
const SHOPIFY_COMPANY_EXTERNAL_ID_ALLOWED = /^[A-Za-z0-9!@#$%^&*()[\]{}\\/?<>_~,.;:'`"-]$/;

export function toShopifyCompanyExternalId(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const chars = [...trimmed];
  // Preserve already-valid legacy External IDs exactly, including repeated or edge hyphens.
  if (chars.every((ch) => SHOPIFY_COMPANY_EXTERNAL_ID_ALLOWED.test(ch))) {
    return trimmed;
  }
  let out = "";
  for (const ch of chars) {
    if (SHOPIFY_COMPANY_EXTERNAL_ID_ALLOWED.test(ch)) {
      out += ch;
      continue;
    }
    if (!out.endsWith("-")) out += "-";
  }
  out = out.replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  return out || null;
}

export function shopifyCompanyExternalIdsEqual(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = String(left ?? "").trim();
  const b = String(right ?? "").trim();
  return Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();
}

/** Canonical Phase 04 internal approval workflow states persisted in `Registration.approvalState`. */
export type ApprovalState =
  | "pending"
  | "approval_in_progress"
  | "verification_in_progress"
  | "grant_sync_pending"
  | "verified_approved"
  | "recoverable_failure"
  | "permanent_failure"
  | "manual_review_required"
  | "revocation_in_progress"
  | "revocation_failed"
  | "revocation_completed";

/** Backward-compatible union including Phase 03C early aliases. */
export type PersistedApprovalState =
  | ApprovalState
  | "not_started"
  | "in_progress"
  | "completed"
  | "partial_failure"
  | "failed";

export function normalizeApprovalState(
  raw: string | null | undefined,
  publicStatus?: string | null,
): ApprovalState {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  switch (s) {
    case "pending":
    case "not_started":
      return "pending";
    case "approval_in_progress":
    case "in_progress":
      return "approval_in_progress";
    case "verification_in_progress":
      return "verification_in_progress";
    case "grant_sync_pending":
      return "grant_sync_pending";
    case "verified_approved":
    case "completed":
      return "verified_approved";
    case "recoverable_failure":
    case "partial_failure":
      return "recoverable_failure";
    case "permanent_failure":
    case "failed":
      return "permanent_failure";
    case "manual_review_required":
      return "manual_review_required";
    case "revocation_in_progress":
      return "revocation_in_progress";
    case "revocation_failed":
      return "revocation_failed";
    case "revocation_completed":
      return "revocation_completed";
    default: {
      const pub = (publicStatus || "").trim().toLowerCase();
      if (pub === "approved") return "verified_approved";
      if (pub === "denied") return "revocation_completed";
      return "pending";
    }
  }
}

/** Deterministic allowed state transition graph for Phase 04. */
export const ALLOWED_APPROVAL_STATE_TRANSITIONS: Readonly<
  Record<ApprovalState, readonly ApprovalState[]>
> = Object.freeze({
  pending: ["approval_in_progress", "revocation_in_progress", "revocation_completed"],
  approval_in_progress: [
    "verification_in_progress",
    "recoverable_failure",
    "permanent_failure",
    "manual_review_required",
  ],
  verification_in_progress: [
    "grant_sync_pending",
    "verified_approved",
    "recoverable_failure",
    "permanent_failure",
    "manual_review_required",
  ],
  grant_sync_pending: [
    "verified_approved",
    "approval_in_progress",
    "recoverable_failure",
    "permanent_failure",
    "manual_review_required",
    "revocation_in_progress",
  ],
  verified_approved: [
    "revocation_in_progress",
    "recoverable_failure",
    "manual_review_required",
  ],
  recoverable_failure: [
    "approval_in_progress",
    "revocation_in_progress",
    "revocation_completed",
    "manual_review_required",
  ],
  permanent_failure: [
    "manual_review_required",
    "revocation_in_progress",
    "revocation_completed",
  ],
  manual_review_required: [
    "approval_in_progress",
    "revocation_in_progress",
    "revocation_completed",
  ],
  revocation_in_progress: [
    "revocation_completed",
    "revocation_failed",
    "manual_review_required",
  ],
  revocation_failed: [
    "revocation_in_progress",
    "revocation_completed",
    "manual_review_required",
  ],
  revocation_completed: ["pending"],
});

export function isValidApprovalStateTransition(
  from: ApprovalState,
  to: ApprovalState,
): boolean {
  if (from === to) return true;
  return ALLOWED_APPROVAL_STATE_TRANSITIONS[from].includes(to);
}

export type ApprovalErrorCode =
  | "UNSUPPORTED_B2B_PLAN"
  | "MISSING_PERMISSION_SCOPE"
  | "PROTECTED_CUSTOMER_DATA"
  | "TEMPORARY_API_ERROR"
  | "AMBIGUOUS_REMOTE_CREATE"
  | "EXTERNAL_ID_CONFLICT"
  | "COMPANY_OWNERSHIP_AMBIGUOUS"
  | "MULTIPLE_COMPANIES_AMBIGUOUS"
  | "MULTIPLE_LOCATIONS_AMBIGUOUS"
  | "ORDERING_ROLE_NOT_FOUND"
  | "VERIFICATION_FAILED"
  | "LOCATION_SETTINGS_FAILED"
  | "CHECKOUT_GRANT_SYNC_FAILED"
  | "CHECKOUT_GRANT_REVOCATION_FAILED"
  | "REVOCATION_FAILED"
  | "REVOCATION_VERIFICATION_FAILED"
  | "VALIDATION_ERROR"
  | "LEASE_ACTIVE"
  | "STALE_WORKER_FENCED"
  | "INELIGIBLE_STATE"
  | "CROSS_TENANT_OR_NOT_FOUND"
  | "UNKNOWN_ERROR";

export interface ClassifiedApprovalError {
  code: ApprovalErrorCode;
  retryable: boolean;
  targetState: "recoverable_failure" | "permanent_failure" | "manual_review_required";
  safeMessage: string;
}

const SECRET_PATTERNS: RegExp[] = [
  /\bshpat_[A-Za-z0-9_-]{8,}\b/gi,
  /\bshpca_[A-Za-z0-9_-]{8,}\b/gi,
  /\bshpss_[A-Za-z0-9_-]{8,}\b/gi,
  /\bsb_secret_[A-Za-z0-9_-]{8,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
  /\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /(password|secret|token|authorization)\s*[:=]\s*[^\s,;]+/gi,
];

/** Scrubs sensitive tokens, passwords, and connection strings from any diagnostic message. */
export function sanitizeDiagnosticMessage(raw: string | null | undefined, maxLen = 280): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  for (const pattern of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }
  // Remove raw GraphQL/stack frames if accidentally included
  cleaned = cleaned.replace(/\s+at\s+\S+\s+\([^)]+\)/g, "").trim();
  if (cleaned.length > maxLen) {
    cleaned = `${cleaned.slice(0, maxLen - 3)}...`;
  }
  return cleaned;
}

export class B2bApprovalEngineError extends Error {
  readonly code: ApprovalErrorCode;
  readonly targetState: "recoverable_failure" | "permanent_failure" | "manual_review_required";
  readonly retryable: boolean;
  readonly safeMessage: string;

  constructor(params: {
    code: ApprovalErrorCode;
    safeMessage: string;
    targetState?: "recoverable_failure" | "permanent_failure" | "manual_review_required";
    retryable?: boolean;
  }) {
    super(params.safeMessage);
    this.name = "B2bApprovalEngineError";
    this.code = params.code;
    this.targetState =
      params.targetState ??
      (params.code === "UNSUPPORTED_B2B_PLAN" ||
      params.code === "MISSING_PERMISSION_SCOPE" ||
      params.code === "VALIDATION_ERROR"
        ? "permanent_failure"
        : params.code === "COMPANY_OWNERSHIP_AMBIGUOUS" ||
            params.code === "MULTIPLE_COMPANIES_AMBIGUOUS" ||
            params.code === "MULTIPLE_LOCATIONS_AMBIGUOUS" ||
            params.code === "EXTERNAL_ID_CONFLICT" ||
            params.code === "AMBIGUOUS_REMOTE_CREATE"
          ? "manual_review_required"
          : // PROTECTED_CUSTOMER_DATA is recoverable: merchant can grant PCD in Dev Dashboard
            // and retry without creating duplicates (engine reuses email search + pending create fences).
            "recoverable_failure");
    this.retryable =
      params.retryable !== undefined
        ? params.retryable
        : this.targetState === "recoverable_failure";
    this.safeMessage = sanitizeDiagnosticMessage(params.safeMessage);
  }
}

/**
 * Classifies Shopify Admin GraphQL / network / validation errors into deterministic
 * state machine targets with safe, non-secret merchant-facing messages.
 */
export function classifyAndSanitizeShopifyError(err: unknown): ClassifiedApprovalError {
  if (err instanceof B2bApprovalEngineError) {
    return {
      code: err.code,
      retryable: err.retryable,
      targetState: err.targetState,
      safeMessage: err.safeMessage,
    };
  }

  const rawText =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Unexpected approval error.";
  const lower = rawText.toLowerCase();

  if (
    lower.includes("shopify plus") ||
    lower.includes("must have access to b2b") ||
    lower.includes("b2b is not enabled") ||
    lower.includes("not available on this plan") ||
    lower.includes("shop does not have b2b")
  ) {
    return {
      code: "UNSUPPORTED_B2B_PLAN",
      retryable: false,
      targetState: "permanent_failure",
      safeMessage:
        "Shopify B2B Companies are not available on this store plan. Enable Shopify Plus B2B or use standard wholesale registration.",
    };
  }

  if (
    lower.includes("access denied") ||
    lower.includes("access_denied") ||
    lower.includes("missing scope") ||
    lower.includes("requires write_companies") ||
    lower.includes("requires read_companies") ||
    lower.includes("requires write_customers") ||
    lower.includes("unauthorized") ||
    lower.includes("403 forbidden")
  ) {
    return {
      code: "MISSING_PERMISSION_SCOPE",
      retryable: false,
      targetState: "permanent_failure",
      safeMessage:
        "Approvefy is missing required Shopify company or customer permissions. Re-authorize the app permissions before retrying.",
    };
  }

  if (
    lower.includes("protected customer data") ||
    lower.includes("protected-customer-data") ||
    lower.includes("not approved to use") ||
    lower.includes("not approved to access the customer object")
  ) {
    return {
      code: "PROTECTED_CUSTOMER_DATA",
      retryable: true,
      targetState: "recoverable_failure",
      safeMessage:
        "Shopify Protected Customer Data access is required for this operation. Request email/phone access in the Shopify Dev Dashboard (Apps → Settings → Access requests → Protected customer data), then retry approval.",
    };
  }

  if (
    (lower.includes("external id") || lower.includes("external_id") || lower.includes("externalid")) &&
    (lower.includes("already been taken") || lower.includes("already in use"))
  ) {
    return {
      code: "EXTERNAL_ID_CONFLICT",
      retryable: false,
      targetState: "manual_review_required",
      safeMessage:
        "This Company ID (Shopify External ID) is already assigned to another company. Review the company association or update the Company ID before retrying.",
    };
  }

  if (
    (lower.includes("external id") || lower.includes("external_id") || lower.includes("externalid")) &&
    (lower.includes("can only contain") ||
      lower.includes("is invalid") ||
      lower.includes("invalid characters"))
  ) {
    return {
      code: "VALIDATION_ERROR",
      retryable: true,
      targetState: "recoverable_failure",
      safeMessage:
        "Shopify rejected the Company ID because External ID only allows letters, numbers, and a limited set of punctuation. Retry approval to send a Shopify-safe Company ID. Existing company, location, and contact records will be reused when present.",
    };
  }

  if (
    (lower.includes("external id") || lower.includes("external_id") || lower.includes("externalid")) &&
    (lower.includes("too long") ||
      lower.includes("maximum") ||
      lower.includes("exceeds") ||
      lower.includes("at most"))
  ) {
    return {
      code: "VALIDATION_ERROR",
      retryable: false,
      targetState: "permanent_failure",
      safeMessage:
        "Shopify rejected the Company ID because External ID exceeds the allowed length. Shorten the Company ID before retrying approval.",
    };
  }

  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("etimedout") ||
    lower.includes("econnreset") ||
    lower.includes("econnrefused") ||
    lower.includes("socket hang up") ||
    lower.includes("aborterror") ||
    lower.includes("throttl") ||
    lower.includes("429") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("temporarily unavailable") ||
    lower.includes("network error") ||
    lower.includes("fetch failed")
  ) {
    return {
      code: "TEMPORARY_API_ERROR",
      retryable: true,
      targetState: "recoverable_failure",
      safeMessage:
        "Shopify temporarily timed out or rate-limited this request. Safe retry will reconcile Shopify state before continuing.",
    };
  }

  if (lower.includes("company name is required") || lower.includes("invalid email")) {
    return {
      code: "VALIDATION_ERROR",
      retryable: false,
      targetState: "permanent_failure",
      safeMessage: sanitizeDiagnosticMessage(rawText),
    };
  }

  if (
    lower.includes("phone is invalid") ||
    (lower.includes("phone") && lower.includes("invalid")) ||
    lower.includes("could not update company location") ||
    lower.includes("could not update company location tax") ||
    lower.includes("buyer experience") ||
    lower.includes("payment terms")
  ) {
    return {
      code: "LOCATION_SETTINGS_FAILED",
      retryable: true,
      targetState: "recoverable_failure",
      safeMessage:
        lower.includes("phone")
          ? "Shopify rejected the company location phone number as invalid. Update the registration phone to a valid international number (or clear it), then use Retry approval. Existing company membership will be reused."
          : "Shopify rejected company location checkout/tax settings. Review payment terms and tax settings on the registration, then use Retry approval. Existing company membership will be reused.",
    };
  }

  if (
    lower.includes("checkout grant") ||
    lower.includes("b2b_checkout_grants") ||
    lower.includes("could not publish and verify trusted checkout")
  ) {
    return {
      code: "CHECKOUT_GRANT_SYNC_FAILED",
      retryable: true,
      targetState: "recoverable_failure",
      safeMessage:
        "Company membership exists, but Approvefy could not publish verified checkout approval evidence in Shopify. Use Retry approval to finish grant sync without creating duplicates.",
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    retryable: true,
    targetState: "recoverable_failure",
    safeMessage:
      "Approval could not be completed in Shopify. Use Retry approval to safely resume — existing company, location, and contact records will be reused when present.",
  };
}

export interface CandidateCompanySummary {
  companyId: string;
  companyName: string;
  externalId?: string | null;
  locationId?: string | null;
  locationName?: string | null;
  contactId?: string | null;
}

export type NotificationDeliveryStatus = "not_sent" | "sent" | "failed" | "suppressed" | "disabled";

export interface ApprovefyV2WorkflowMeta {
  lastOperationId?: string | null;
  lastOutcomeCode?: string | null;
  grantedRoleAssignmentIds?: string[];
  grantedApprovalTags?: string[];
  companyCreatedByApprovefy?: boolean;
  locationCreatedByApprovefy?: boolean;
  contactCreatedByApprovefy?: boolean;
  pendingRemoteCreateStep?: "customer" | "company" | "location" | "contact" | "role" | null;
  /** Shopify customer created during this registration approval; used to resume password activation. */
  legacyPasswordCreatedCustomerId?: string | null;
  pendingRemoteCompanyName?: string | null;
  pendingRemoteExternalId?: string | null;
  selectedCompanyId?: string | null;
  selectedCompanyLocationId?: string | null;
  createSeparateCompanyConfirmed?: boolean;
  candidateCompanies?: CandidateCompanySummary[];
  approvalEmailStatus?: NotificationDeliveryStatus;
  approvalEmailOperationId?: string | null;
  approvalEmailSentAt?: string | null;
  approvalEmailError?: string | null;
  rejectionEmailStatus?: NotificationDeliveryStatus;
  rejectionEmailOperationId?: string | null;
  rejectionEmailSentAt?: string | null;
  rejectionEmailError?: string | null;
  independentPermissionsRemaining?: boolean;
  independentRoleCount?: number;
  lastReconciledAt?: string | null;
  lastReconciliationFindings?: string[];
  checkoutGrantSynced?: boolean;
  checkoutGrantRevision?: number;
  checkoutGrantVerifiedAt?: string | null;
  checkoutGrantRevocationIncomplete?: boolean;
  /** Phase 07: Durable commit-before-grant outbox record for crash-safe recovery. */
  grantSyncStatus?: "pending" | "synced" | "failed" | "revoked";
  grantOutbox?: {
    opId: string;
    action: "publish" | "revoke";
    grantRevision: number;
    customerGid: string;
    companyGid: string;
    locationGid: string;
    contactGid: string;
    tagsToApply?: string[];
    committedAt: string;
  } | null;
  /**
   * Phase 06 (feature gap #13): Customer metafield mapping sync status.
   * Independent of approval status. Stored in customData — no DB migration.
   */
  customerMetafieldSyncStatus?:
    | "not_configured"
    | "pending"
    | "synced"
    | "skipped"
    | "conflict"
    | "failed";
  customerMetafieldSync?: {
    opId: string;
    customerGid: string;
    committedAt: string;
    attempts: number;
    lastErrorCode?: string;
    lastErrorMessage?: string;
    itemResults?: Array<{
      namespace: string;
      key: string;
      fieldKey: string;
      outcome: string;
      code?: string;
    }>;
    syncedAt?: string;
  } | null;
}

export function readWorkflowMeta(customData: unknown): ApprovefyV2WorkflowMeta {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
    return {};
  }
  const raw = (customData as Record<string, unknown>)[WORKFLOW_META_CUSTOM_DATA_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as ApprovefyV2WorkflowMeta) };
}

export function writeWorkflowMeta(
  customData: Record<string, unknown>,
  patch: Partial<ApprovefyV2WorkflowMeta>,
): ApprovefyV2WorkflowMeta {
  const current = readWorkflowMeta(customData);
  const next: ApprovefyV2WorkflowMeta = {
    ...current,
    ...patch,
  };
  customData[WORKFLOW_META_CUSTOM_DATA_KEY] = next;
  return next;
}

export type AdminBadgeTone = "success" | "warning" | "critical" | "info" | "neutral";

export interface AdminApprovalStatusDescriptor {
  normalizedState: ApprovalState;
  badgeLabel: string;
  badgeTone: AdminBadgeTone;
  safeErrorMessage: string | null;
  isOperationActive: boolean;
  isLeaseExpired: boolean;
  canApprove: boolean;
  canRetryApproval: boolean;
  canReviewCompanyAssociation: boolean;
  canRejectOrRevoke: boolean;
  canRetryRevocation: boolean;
  canRefreshVerification: boolean;
}

export function describeApprovalStatusForAdmin(input: {
  status: string | null | undefined;
  approvalState: string | null | undefined;
  approvalError?: string | null;
  approvalLeaseExpiresAt?: string | Date | null;
  isCompanyRegistration: boolean;
  now?: Date;
}): AdminApprovalStatusDescriptor {
  const now = input.now ?? new Date();
  const normalizedState = normalizeApprovalState(input.approvalState, input.status);
  const leaseDate = input.approvalLeaseExpiresAt
    ? input.approvalLeaseExpiresAt instanceof Date
      ? input.approvalLeaseExpiresAt
      : new Date(input.approvalLeaseExpiresAt)
    : null;
  const hasValidLeaseDate = Boolean(leaseDate && !Number.isNaN(leaseDate.getTime()));
  const leaseActive = Boolean(hasValidLeaseDate && leaseDate!.getTime() > now.getTime());
  const isLeaseExpired = Boolean(
    (normalizedState === "approval_in_progress" ||
      normalizedState === "verification_in_progress" ||
      normalizedState === "revocation_in_progress" ||
      normalizedState === "grant_sync_pending") &&
      !leaseActive,
  );
  const isOperationActive = Boolean(
    (normalizedState === "approval_in_progress" ||
      normalizedState === "verification_in_progress" ||
      normalizedState === "revocation_in_progress" ||
      normalizedState === "grant_sync_pending") &&
      leaseActive,
  );

  const safeErrorMessage = input.approvalError
    ? sanitizeDiagnosticMessage(input.approvalError)
    : null;
  const pubStatus = (input.status || "pending").toLowerCase();

  if (normalizedState === "grant_sync_pending") {
    return {
      normalizedState,
      badgeLabel: isLeaseExpired ? "Grant sync interrupted" : "Syncing checkout access",
      badgeTone: "warning",
      safeErrorMessage:
        safeErrorMessage ??
        (isLeaseExpired
          ? "Checkout grant synchronization was interrupted. Use Retry checkout grant sync to complete recovery safely."
          : "Company approval prerequisites are committed, and checkout grant synchronization is pending. Use Retry checkout grant sync to complete sync."),
      isOperationActive,
      isLeaseExpired,
      canApprove: false,
      // Dedicated outbox recovery (`retryGrantSync`) is the correct path — do not re-enter full approve.
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: !isOperationActive,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration && !isOperationActive,
    };
  }

  if (normalizedState === "approval_in_progress" || normalizedState === "verification_in_progress") {
    return {
      normalizedState,
      badgeLabel: isLeaseExpired ? "Approval interrupted" : "Processing approval",
      badgeTone: isLeaseExpired ? "warning" : "info",
      safeErrorMessage:
        safeErrorMessage ??
        (isLeaseExpired
          ? "A previous approval attempt did not finish. Use Retry approval to safely reconcile and continue."
          : null),
      isOperationActive,
      isLeaseExpired,
      canApprove: false,
      canRetryApproval: isLeaseExpired,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: isLeaseExpired,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration && !isOperationActive,
    };
  }

  if (normalizedState === "revocation_in_progress") {
    return {
      normalizedState,
      badgeLabel: isLeaseExpired ? "Revocation interrupted" : "Revocation pending",
      badgeTone: "warning",
      safeErrorMessage:
        safeErrorMessage ??
        (isLeaseExpired
          ? "A previous revocation attempt did not finish. Use Retry revocation to safely complete."
          : null),
      isOperationActive,
      isLeaseExpired,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: false,
      canRetryRevocation: isLeaseExpired,
      canRefreshVerification: input.isCompanyRegistration && !isOperationActive,
    };
  }

  if (normalizedState === "verified_approved" && pubStatus === "approved") {
    return {
      normalizedState,
      badgeLabel: input.isCompanyRegistration ? "Approved and verified" : "Approved",
      badgeTone: "success",
      safeErrorMessage: null,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: true,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration,
    };
  }

  if (normalizedState === "manual_review_required") {
    return {
      normalizedState,
      badgeLabel: "Manual review required",
      badgeTone: "warning",
      safeErrorMessage,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: true,
      canRejectOrRevoke: true,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration,
    };
  }

  if (normalizedState === "recoverable_failure") {
    return {
      normalizedState,
      badgeLabel: "Approval failed",
      badgeTone: "critical",
      safeErrorMessage,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: true,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: true,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration,
    };
  }

  if (normalizedState === "permanent_failure") {
    return {
      normalizedState,
      badgeLabel: "Approval failed",
      badgeTone: "critical",
      safeErrorMessage,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: true,
      canRetryRevocation: false,
      canRefreshVerification: input.isCompanyRegistration,
    };
  }

  if (normalizedState === "revocation_failed") {
    return {
      normalizedState,
      badgeLabel: "Revocation failed",
      badgeTone: "critical",
      safeErrorMessage,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: false,
      canRetryRevocation: true,
      canRefreshVerification: input.isCompanyRegistration,
    };
  }

  if (normalizedState === "revocation_completed" || pubStatus === "denied") {
    return {
      normalizedState: "revocation_completed",
      badgeLabel: "Rejected",
      badgeTone: "critical",
      safeErrorMessage,
      isOperationActive: false,
      isLeaseExpired: false,
      canApprove: false,
      canRetryApproval: false,
      canReviewCompanyAssociation: false,
      canRejectOrRevoke: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
    };
  }

  return {
    normalizedState: "pending",
    badgeLabel: "Pending",
    badgeTone: "warning",
    safeErrorMessage,
    isOperationActive: false,
    isLeaseExpired: false,
    canApprove: true,
    canRetryApproval: false,
    canReviewCompanyAssociation: false,
    canRejectOrRevoke: true,
    canRetryRevocation: false,
    canRefreshVerification: false,
  };
}
