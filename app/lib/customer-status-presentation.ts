/**
 * Authoritative customer registration status presentation.
 * Heading, body, and actions must resolve from the same lifecycle state.
 * Pending / success_message copy must never appear on approved, rejected, or revoked views.
 */

export type CustomerStatusPresentationState =
  | "pending"
  | "processing"
  | "approved"
  | "rejected"
  | "guest_submitted"
  | "guest_auto_approved";

export type CustomerStatusPrimaryAction = "account" | "home" | "contact" | "login" | "none";
export type CustomerStatusSecondaryAction = "refresh" | "login" | null;

/** Former stock EN strings still present in some merchant translation packs / CAS fields. */
export const OBSOLETE_STATUS_STOCK_EN = {
  approved_account_heading: ["Account already approved"],
  approved_account_message: [
    "Your account creation was successful and already approved. You can now check your orders in My Account.",
    "Welcome! Your application has been approved.",
  ],
  my_account: ["My Account", "Go to my account"],
  registration_pending_heading: [
    "Your registration has been submitted successfully.",
  ],
  registration_pending_message: [
    "Your account is currently pending approval. Please check your email for updates and further instructions.",
    "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
    "Thank you for registering. Your application is currently under review.",
    "Your registration has been recorded. Our team is reviewing your information. You will be notified when your account is approved.",
  ],
  pending_submitted_account_message: [
    "Your account is currently pending approval. Please check your email for updates and further instructions.",
    "You have already submitted your account for approval. Please wait and check your emails.",
    "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
    "Thank you for registering. Your application is currently under review.",
    "Your registration has been recorded. Our team is reviewing your information. You will be notified when your account is approved.",
  ],
  success_message: [
    "Registration successful! Your account is pending approval. You will receive an email once approved.",
    "Thank you for registering. Your application is currently under review.",
    "Your registration has been recorded. Our team is reviewing your information. You will be notified when your account is approved.",
  ],
  application_processing_heading: ["Application processing"],
  application_processing_message: [
    "Your application is being processed. Please check back shortly.",
  ],
} as const;

export const DEFAULT_STATUS_COPY_EN = {
  approved_account_heading: "Your account is approved",
  approved_account_message:
    "Your registration has been approved. You can now access your customer account.",
  my_account: "My account",
  registration_pending_heading: "Application under review",
  registration_pending_message:
    "Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.",
  pending_submitted_account_message:
    "Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.",
  success_message:
    "Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.",
  application_processing_heading: "Application under review",
  application_processing_message:
    "Your application is still being processed. Please check back later.",
  application_rejected_heading: "Application not approved",
  email_registration_rejected:
    "We have rejected this email. Please contact us.",
  continue_shopping: "Continue shopping",
  check_application_status: "Check application status",
  contact_us: "Contact us",
  return_to_store: "Return to store",
  refresh_status: "Refresh status",
  account_logout: "Log out",
} as const;

/** True when text matches a known obsolete stock EN string for the given key. */
export function isObsoleteStatusStockEn(
  key: keyof typeof OBSOLETE_STATUS_STOCK_EN,
  value: string | null | undefined,
): boolean {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return false;
  return (OBSOLETE_STATUS_STOCK_EN[key] as readonly string[]).includes(trimmed);
}

/**
 * Prefer live translation / new default over obsolete stock EN persisted in merchant packs.
 */
export function resolveStatusCopyLine(
  key: keyof typeof DEFAULT_STATUS_COPY_EN,
  candidates: Array<string | null | undefined>,
): string {
  const fallback = DEFAULT_STATUS_COPY_EN[key];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const obsoleteKey = key as keyof typeof OBSOLETE_STATUS_STOCK_EN;
    if (
      obsoleteKey in OBSOLETE_STATUS_STOCK_EN &&
      isObsoleteStatusStockEn(obsoleteKey, trimmed)
    ) {
      continue;
    }
    // Never surface email-promise copy as a current default.
    if (/you will receive an email/i.test(trimmed)) continue;
    return trimmed;
  }
  return fallback;
}

/**
 * Pending lifecycle messages (CAS successMessage / pending screen) must not be used for approved.
 */
export function isPendingLifecycleMessage(value: string | null | undefined): boolean {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return false;
  if (/pending approval/i.test(trimmed)) return true;
  if (/under review/i.test(trimmed) && /thank you for registering/i.test(trimmed)) return true;
  if (/thank you for registering/i.test(trimmed) && /reviewing your business information/i.test(trimmed)) return true;
  if (/you will receive an email/i.test(trimmed)) return true;
  if (/has been recorded/i.test(trimmed) && /reviewing your information/i.test(trimmed)) return true;
  if (isObsoleteStatusStockEn("success_message", trimmed)) return true;
  if (isObsoleteStatusStockEn("registration_pending_message", trimmed)) return true;
  if (isObsoleteStatusStockEn("pending_submitted_account_message", trimmed)) return true;
  return false;
}

export type CustomerStatusPresentationInput = {
  state: CustomerStatusPresentationState;
  /** Localized translation bag (snake_case keys). */
  translations?: Record<string, string> | null;
  /** Merchant pending-screen overrides (CAS). */
  pendingScreenTitle?: string | null;
  pendingScreenMessage?: string | null;
  /**
   * Post-submit success_message — ONLY valid for guest_submitted / pending submit confirmation.
   * Never applied to approved / rejected / processing.
   */
  successMessage?: string | null;
  /** Optional rejection body override (already state-scoped). */
  rejectedMessage?: string | null;
  hasContactDestination?: boolean;
};

export type CustomerStatusPresentation = {
  state: CustomerStatusPresentationState;
  heading: string;
  body: string;
  primaryAction: CustomerStatusPrimaryAction;
  primaryLabel: string;
  secondaryAction: CustomerStatusSecondaryAction;
  secondaryLabel: string | null;
};

function tr(
  translations: Record<string, string> | null | undefined,
  key: string,
): string {
  if (!translations) return "";
  const v = translations[key];
  return typeof v === "string" ? v.trim() : "";
}

/**
 * Single authoritative presentation resolver for registration status UI.
 */
export function resolveCustomerStatusPresentation(
  input: CustomerStatusPresentationInput,
): CustomerStatusPresentation {
  const tmap = input.translations || null;
  const continueShopping = resolveStatusCopyLine("return_to_store", [
    tr(tmap, "return_to_store"),
  ]);
  const checkStatus = resolveStatusCopyLine("refresh_status", [
    tr(tmap, "refresh_status"),
    tr(tmap, "check_application_status"),
  ]);
  const myAccount = resolveStatusCopyLine("my_account", [tr(tmap, "my_account")]);
  const contactUs = resolveStatusCopyLine("contact_us", [tr(tmap, "contact_us")]);

  switch (input.state) {
    case "approved":
    case "guest_auto_approved": {
      // Intentionally ignore successMessage / pending screen fields.
      const heading = resolveStatusCopyLine("approved_account_heading", [
        tr(tmap, "approved_account_heading"),
      ]);
      const body = resolveStatusCopyLine("approved_account_message", [
        tr(tmap, "approved_account_message"),
        // Guard: if a caller mistakenly passes successMessage, drop pending lifecycle copy.
        isPendingLifecycleMessage(input.successMessage) ? "" : input.successMessage,
      ]);
      return {
        state: input.state,
        heading,
        body,
        primaryAction: input.state === "guest_auto_approved" ? "login" : "account",
        primaryLabel:
          input.state === "guest_auto_approved"
            ? tr(tmap, "log_in_tab") || tr(tmap, "log_in_btn") || "Log in"
            : myAccount,
        secondaryAction: null,
        secondaryLabel: null,
      };
    }
    case "rejected": {
      const heading = resolveStatusCopyLine("application_rejected_heading", [
        tr(tmap, "application_rejected_heading"),
      ]);
      const body = resolveStatusCopyLine("email_registration_rejected", [
        input.rejectedMessage,
        tr(tmap, "email_registration_rejected"),
        tr(tmap, "email_approval_removed_contact_support"),
      ]);
      void input.hasContactDestination;
      void contactUs;
      return {
        state: "rejected",
        heading,
        body,
        primaryAction: "home",
        primaryLabel: continueShopping,
        secondaryAction: "refresh",
        secondaryLabel: checkStatus,
      };
    }
    case "processing": {
      const heading = resolveStatusCopyLine("application_processing_heading", [
        tr(tmap, "application_processing_heading"),
        tr(tmap, "registration_pending_heading"),
      ]);
      const body = resolveStatusCopyLine("application_processing_message", [
        tr(tmap, "application_processing_message"),
      ]);
      return {
        state: "processing",
        heading,
        body,
        primaryAction: "home",
        primaryLabel: continueShopping,
        secondaryAction: "refresh",
        secondaryLabel: checkStatus,
      };
    }
    case "guest_submitted":
    case "pending":
    default: {
      const heading = resolveStatusCopyLine("registration_pending_heading", [
        input.pendingScreenTitle,
        tr(tmap, "registration_pending_heading"),
      ]);
      // successMessage is only valid on pending/guest_submitted — never on other states.
      const body = resolveStatusCopyLine("registration_pending_message", [
        input.successMessage,
        input.pendingScreenMessage,
        tr(tmap, "pending_submitted_account_message"),
        tr(tmap, "registration_pending_message"),
        tr(tmap, "success_message"),
      ]);
      return {
        state: input.state === "guest_submitted" ? "guest_submitted" : "pending",
        heading,
        body,
        primaryAction: "home",
        primaryLabel: continueShopping,
        secondaryAction: input.state === "guest_submitted" ? "login" : "refresh",
        secondaryLabel: checkStatus,
      };
    }
  }
}

/** Map server experienceState / gates onto presentation state. */
export function presentationStateFromExperience(
  experienceState: string | null | undefined,
  options: {
    hasApprovedTag?: boolean;
    hasPendingRegistration?: boolean;
    customerLoggedIn?: boolean;
  } = {},
): CustomerStatusPresentationState {
  const state = String(experienceState || "").trim().toLowerCase();
  if (state === "approved_wholesale" || state === "approved_b2b_verified") return "approved";
  if (state === "rejected" || state === "revoked") return "rejected";
  if (state === "approval_processing" || state === "revocation_incomplete") return "processing";
  if (state === "manual_review_required" || state === "registration_pending") return "pending";
  if (options.hasApprovedTag) return "approved";
  if (options.customerLoggedIn && options.hasPendingRegistration) return "pending";
  if (options.customerLoggedIn) return "pending";
  return "guest_submitted";
}
