import type { EmailLayoutId } from "./layouts";

export type { EmailLayoutId } from "./layouts";

export type EmailKind = "approval" | "rejection";

/** Gallery ids. Legacy stored ids are mapped in resolveLayoutId. */
export type EmailDesignId = EmailLayoutId;

export type EmailAudience = "customer";

export type EmailNotificationDefinition = {
  kind: EmailKind;
  audience: EmailAudience;
  name: string;
  description: string;
  enabledKey: "emailOnApprove" | "emailOnReject";
};

export const EMAIL_NOTIFICATIONS: EmailNotificationDefinition[] = [
  {
    kind: "approval",
    audience: "customer",
    name: "Account approved",
    description: "Sent to the customer when their registration is approved.",
    enabledKey: "emailOnApprove",
  },
  {
    kind: "rejection",
    audience: "customer",
    name: "Registration not approved",
    description: "Sent to the customer when their registration is not approved.",
    enabledKey: "emailOnReject",
  },
];

export type StoreBrandSnapshot = {
  shopName: string;
  contactEmail: string;
  shopUrl: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  slogan: string;
};

export type EmailBodyRenderMode = "visual" | "customHtml";

export type EmailRenderModel = {
  kind: EmailKind;
  layoutId: EmailLayoutId;
  subject: string;
  preheader: string;
  /** Visual-mode message HTML fragment (Approvefy wrapper). */
  bodyHtml: string;
  /**
   * Custom HTML mode: complete sanitized email document.
   * When set with bodyMode=customHtml, renderers must not wrap with Approvefy chrome.
   */
  fullHtmlDocument?: string;
  /** Rendering pipeline selector. */
  bodyMode?: EmailBodyRenderMode;
  footerText: string;
  logoUrl: string;
  brandName: string;
  headerTitle: string;
  buttonText: string;
  buttonUrl: string;
  buttonColor: string;
  buttonTextColor: string;
  showCta: boolean;
  showPoweredBy: boolean;
  emailBg: string;
  contentBg: string;
  textColor: string;
  headingColor: string;
  accentColor: string;
  poweredByAppName: string;
  poweredByAppUrl: string;
  /** Localized status chip. Empty when the notification has no status. */
  statusLabel: string;
  statusTone: "approved" | "rejected" | "pending" | "info" | "";
};
