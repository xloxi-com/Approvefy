/**
 * Checkout Experience policy — single merchant-facing control that derives
 * storefront intercept flags from Native Checkout Protection + experience mode.
 *
 * Legacy CAS keys (`redirectGuestsFromCheckout`, `blockLoggedInWithoutApprovedTag`,
 * `showCheckoutApprovalPopup`) remain persisted for the Theme App Extension /
 * metafield consumers. They are derived, not merchant-edited in the simplified UI.
 */
import type { CheckoutProtectionMode } from "./checkout-validation-config";

export const CHECKOUT_EXPERIENCE_MODES = ["popup", "redirect", "native_only"] as const;
export type CheckoutExperienceMode = (typeof CHECKOUT_EXPERIENCE_MODES)[number];

/** Recommended default for new configurations. */
export const DEFAULT_CHECKOUT_EXPERIENCE_MODE: CheckoutExperienceMode = "popup";

export type StorefrontInterceptFlags = {
  redirectGuestsFromCheckout: boolean;
  blockLoggedInWithoutApprovedTag: boolean;
  showCheckoutApprovalPopup: boolean;
};

export type CheckoutExperiencePolicyInput = {
  experienceMode: CheckoutExperienceMode;
  protectionMode: CheckoutProtectionMode;
  requireAuthentication: boolean;
};

export function isCheckoutExperienceMode(value: unknown): value is CheckoutExperienceMode {
  return value === "popup" || value === "redirect" || value === "native_only";
}

/**
 * Infer experience mode from legacy CAS when `checkoutExperienceMode` is unset.
 * Never invent weaker protection than historical redirect defaults.
 */
export function inferCheckoutExperienceMode(
  cas: Record<string, unknown> | null | undefined,
): CheckoutExperienceMode {
  const o = cas && typeof cas === "object" ? cas : {};
  if (isCheckoutExperienceMode(o.checkoutExperienceMode)) {
    return o.checkoutExperienceMode;
  }

  // Historical defaults: missing redirect keys behaved as true (storefront intercept on).
  const guests =
    typeof o.redirectGuestsFromCheckout === "boolean" ? o.redirectGuestsFromCheckout : true;
  const block =
    typeof o.blockLoggedInWithoutApprovedTag === "boolean"
      ? o.blockLoggedInWithoutApprovedTag
      : true;

  if (!guests && !block) {
    return "native_only";
  }

  if (o.showCheckoutApprovalPopup === false) {
    return "redirect";
  }

  return "popup";
}

export function normalizeCheckoutExperienceMode(
  raw: unknown,
  casFallback?: Record<string, unknown> | null,
): CheckoutExperienceMode {
  if (isCheckoutExperienceMode(raw)) return raw;
  if (casFallback) return inferCheckoutExperienceMode(casFallback);
  return DEFAULT_CHECKOUT_EXPERIENCE_MODE;
}

/**
 * Derive storefront guest/unauthorized intercept flags.
 *
 * - `native_only` → no storefront intercept (native Validation is the UX).
 * - `popup` / `redirect` → storefront intercept mirrors active protection policy;
 *   when protection is `off`, keep legacy storefront-only intercept (compat path).
 */
export function deriveStorefrontInterceptFromPolicy(
  input: CheckoutExperiencePolicyInput,
): StorefrontInterceptFlags {
  const { experienceMode, protectionMode, requireAuthentication } = input;

  if (experienceMode === "native_only") {
    return {
      redirectGuestsFromCheckout: false,
      blockLoggedInWithoutApprovedTag: false,
      showCheckoutApprovalPopup: false,
    };
  }

  const showPopup = experienceMode === "popup";

  if (protectionMode === "off") {
    // Legacy / advanced storefront-only protection — do not silently disable.
    return {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: showPopup,
    };
  }

  if (protectionMode === "strict_b2b") {
    return {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: showPopup,
    };
  }

  // legacy_tag — mirror require-sign-in for guests; always intercept unapproved.
  return {
    redirectGuestsFromCheckout: requireAuthentication !== false,
    blockLoggedInWithoutApprovedTag: true,
    showCheckoutApprovalPopup: showPopup,
  };
}

export function applyCheckoutExperienceToCas<T extends Record<string, unknown>>(
  cas: T,
  policy: {
    protectionMode: CheckoutProtectionMode;
    requireAuthentication: boolean;
    experienceMode?: CheckoutExperienceMode | null;
  },
): T & StorefrontInterceptFlags & { checkoutExperienceMode: CheckoutExperienceMode } {
  const experienceMode = normalizeCheckoutExperienceMode(
    policy.experienceMode ?? cas.checkoutExperienceMode,
    cas,
  );
  const derived = deriveStorefrontInterceptFromPolicy({
    experienceMode,
    protectionMode: policy.protectionMode,
    requireAuthentication: policy.requireAuthentication,
  });
  return {
    ...cas,
    checkoutExperienceMode: experienceMode,
    ...derived,
  };
}

/** True when storefront intercept is on while native protection is off (compat banner). */
export function isLegacyStorefrontOnlyProtection(
  experienceMode: CheckoutExperienceMode,
  protectionMode: CheckoutProtectionMode,
): boolean {
  return experienceMode !== "native_only" && protectionMode === "off";
}

/** True when merchant should validate registration destination before save. */
export function experienceRequiresRegistrationDestination(
  experienceMode: CheckoutExperienceMode,
): boolean {
  return experienceMode === "popup" || experienceMode === "redirect";
}
