/** Defaults for the storefront checkout approval popup (Theme App Extension). */

export const CHECKOUT_APPROVAL_POPUP_DEFAULTS = {
  showCheckoutApprovalPopup: true,
  checkoutApprovalPopupTitle: "Account approval required",
  checkoutApprovalPopupMessage:
    "Your account must be approved before you can check out. Register or sign in to continue.",
  checkoutApprovalPopupPendingMessage:
    "Your account is pending approval. You can check out once a merchant approves your registration.",
  checkoutApprovalPopupRegisterLabel: "Register now",
  checkoutApprovalPopupSignInLabel: "Sign in",
} as const;

export type CheckoutApprovalPopupSettings = {
  showCheckoutApprovalPopup: boolean;
  checkoutApprovalPopupTitle: string;
  checkoutApprovalPopupMessage: string;
  checkoutApprovalPopupPendingMessage: string;
  checkoutApprovalPopupRegisterLabel: string;
  checkoutApprovalPopupSignInLabel: string;
};

export function readCheckoutApprovalPopupSettings(
  input: Record<string, unknown> | null | undefined,
): CheckoutApprovalPopupSettings {
  const o = input && typeof input === "object" ? input : {};
  const str = (key: keyof typeof CHECKOUT_APPROVAL_POPUP_DEFAULTS, fallback: string) => {
    const v = o[key];
    return typeof v === "string" && v.trim() ? v.trim() : fallback;
  };
  return {
    showCheckoutApprovalPopup:
      typeof o.showCheckoutApprovalPopup === "boolean"
        ? o.showCheckoutApprovalPopup
        : CHECKOUT_APPROVAL_POPUP_DEFAULTS.showCheckoutApprovalPopup,
    checkoutApprovalPopupTitle: str(
      "checkoutApprovalPopupTitle",
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupTitle,
    ),
    checkoutApprovalPopupMessage: str(
      "checkoutApprovalPopupMessage",
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupMessage,
    ),
    checkoutApprovalPopupPendingMessage: str(
      "checkoutApprovalPopupPendingMessage",
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupPendingMessage,
    ),
    checkoutApprovalPopupRegisterLabel: str(
      "checkoutApprovalPopupRegisterLabel",
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupRegisterLabel,
    ),
    checkoutApprovalPopupSignInLabel: str(
      "checkoutApprovalPopupSignInLabel",
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupSignInLabel,
    ),
  };
}

/** Overlay catalog/merchant translations when the merchant still uses English builtin copy. */
export function localizeCheckoutApprovalPopupCopy(
  settings: CheckoutApprovalPopupSettings,
  translations: Record<string, string> | null | undefined,
): CheckoutApprovalPopupSettings {
  const pack = translations && typeof translations === "object" ? translations : {};
  const overlay = (
    current: string,
    builtin: string,
    key: string,
  ): string => {
    if (current.trim() !== builtin.trim()) return current;
    const translated = typeof pack[key] === "string" ? pack[key].trim() : "";
    return translated || current;
  };
  return {
    ...settings,
    checkoutApprovalPopupTitle: overlay(
      settings.checkoutApprovalPopupTitle,
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupTitle,
      "checkout_approval_popup_title",
    ),
    checkoutApprovalPopupMessage: overlay(
      settings.checkoutApprovalPopupMessage,
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupMessage,
      "checkout_approval_popup_message",
    ),
    checkoutApprovalPopupPendingMessage: overlay(
      settings.checkoutApprovalPopupPendingMessage,
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupPendingMessage,
      "checkout_approval_popup_pending_message",
    ),
    checkoutApprovalPopupRegisterLabel: overlay(
      settings.checkoutApprovalPopupRegisterLabel,
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupRegisterLabel,
      "checkout_approval_popup_register_label",
    ),
    checkoutApprovalPopupSignInLabel: overlay(
      settings.checkoutApprovalPopupSignInLabel,
      CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupSignInLabel,
      "checkout_approval_popup_sign_in_label",
    ),
  };
}
