/**
 * Admin “After registration” presentation for Approval settings.
 * Persists alongside legacy `afterSubmit` for backward-compatible storefront behavior.
 */
import { getAdminUiStrings } from "./admin-ui-i18n";

export type AfterRegistrationBehavior = "status" | "success" | "redirect";

const VALID = new Set<AfterRegistrationBehavior>(["status", "success", "redirect"]);

export function normalizeAfterRegistrationBehavior(
  raw: unknown,
): AfterRegistrationBehavior | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  return VALID.has(value as AfterRegistrationBehavior)
    ? (value as AfterRegistrationBehavior)
    : null;
}

/**
 * Resolve UI behavior without mutating saved data.
 * Missing `afterRegistrationBehavior` maps legacy `afterSubmit` safely:
 * - redirect → redirect
 * - message → status (recommended default for new configurations)
 */
export function resolveAfterRegistrationBehavior(input: {
  afterSubmit?: unknown;
  afterRegistrationBehavior?: unknown;
}): AfterRegistrationBehavior {
  const explicit = normalizeAfterRegistrationBehavior(input.afterRegistrationBehavior);
  if (explicit) return explicit;
  if (input.afterSubmit === "redirect") return "redirect";
  return "status";
}

/** Apply a UI choice onto the persisted CAS fields. */
export function applyAfterRegistrationBehavior(
  behavior: AfterRegistrationBehavior,
): {
  afterSubmit: "redirect" | "message";
  afterRegistrationBehavior: AfterRegistrationBehavior;
} {
  if (behavior === "redirect") {
    return { afterSubmit: "redirect", afterRegistrationBehavior: "redirect" };
  }
  return { afterSubmit: "message", afterRegistrationBehavior: behavior };
}

/** Translation keys editable from Approval → Customer Messages (default language pack). */
export const APPROVAL_CUSTOMER_MESSAGE_KEYS = [
  "success_message",
  "registration_pending_heading",
  "registration_pending_message",
  "pending_submitted_account_message",
  "processing",
  "approved_account_heading",
  "approved_account_message",
  "notice_message",
  "email_registration_rejected",
  "email_approval_removed_contact_support",
] as const;

export type ApprovalCustomerMessageKey =
  (typeof APPROVAL_CUSTOMER_MESSAGE_KEYS)[number];

export const APPROVAL_CUSTOMER_MESSAGE_META: Array<{
  key: ApprovalCustomerMessageKey;
  label: string;
  help: string;
  isTitle?: boolean;
}> = [
  {
    key: "success_message",
    label: "Registration received",
    help: "Shown right after a successful registration when using the success message behavior.",
  },
  {
    key: "registration_pending_heading",
    label: "Pending approval — title",
    help: "Title for the pending-approval status card.",
    isTitle: true,
  },
  {
    key: "registration_pending_message",
    label: "Pending approval — message",
    help: "Body for the pending-approval status card.",
  },
  {
    key: "pending_submitted_account_message",
    label: "Pending approval — logged-in message",
    help: "Shown to signed-in customers waiting for approval.",
  },
  {
    key: "processing",
    label: "Approval processing",
    help: "Short status while the registration request is submitting.",
  },
  {
    key: "approved_account_heading",
    label: "Approved — title",
    help: "Only shown after approval (and required checkout access) is verified.",
    isTitle: true,
  },
  {
    key: "approved_account_message",
    label: "Approved — message",
    help: "Never shown before approval is confirmed in Shopify.",
  },
  {
    key: "notice_message",
    label: "Manual review notice",
    help: "Optional notice on the registration form about manual review.",
  },
  {
    key: "email_registration_rejected",
    label: "Rejected",
    help: "Shown when a registration email has been rejected.",
  },
  {
    key: "email_approval_removed_contact_support",
    label: "Revocation incomplete",
    help: "Shown when approval was removed or revocation could not be confirmed.",
  },
];

/** Localized labels/help for Approval → customer message fields (admin chrome only). */
export function getApprovalCustomerMessageMeta(lang: string): Array<{
  key: ApprovalCustomerMessageKey;
  label: string;
  help: string;
  isTitle?: boolean;
}> {
  const ui = getAdminUiStrings(lang);
  return [
    {
      key: "success_message",
      label: ui.successMessageLabel,
      help: ui.successMessageHelp,
    },
    {
      key: "registration_pending_heading",
      label: ui.pendingTitleLabel,
      help: ui.pendingTitleHelp,
      isTitle: true,
    },
    {
      key: "registration_pending_message",
      label: ui.pendingMessageLabel,
      help: ui.pendingMessageHelp,
    },
    {
      key: "pending_submitted_account_message",
      label: ui.pendingLoggedInMessageLabel,
      help: ui.pendingLoggedInMessageHelp,
    },
    {
      key: "processing",
      label: ui.approvalProcessingLabel,
      help: ui.approvalProcessingHelp,
    },
    {
      key: "approved_account_heading",
      label: ui.approvedAccountHeadingLabel,
      help: ui.approvedAccountHeadingHelp,
      isTitle: true,
    },
    {
      key: "approved_account_message",
      label: ui.approvedAccountMessageLabel,
      help: ui.approvedAccountMessageHelp,
    },
    {
      key: "notice_message",
      label: ui.manualReviewNoticeLabel,
      help: ui.manualReviewNoticeHelp,
    },
    {
      key: "email_registration_rejected",
      label: ui.rejectedMessageLabel,
      help: ui.rejectedMessageHelp,
    },
    {
      key: "email_approval_removed_contact_support",
      label: ui.approvalRemovedLabel,
      help: ui.approvalRemovedHelp,
    },
  ];
}
