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
