/**
 * Customer account experience values persisted on CAS / checkout_guard metafield.
 * Backward-compatible with legacy `redirectSignInLinksToFormPage` boolean.
 *
 * Admin UI no longer exposes these options. Stored values are preserved as-is
 * (no silent merchant migration):
 * - shopify_default — leave native theme account controls alone
 * - approvefy_account_menu — legacy preference; custom dropdown retired; storefront
 *   uses native Shopify account + optional Header Register / menu Register link
 * - direct_registration — patch guest traditional account links to the registration page
 *
 * Existing merchants are never silently upgraded or cleared.
 */

export const CUSTOMER_ACCOUNT_EXPERIENCES = [
  "shopify_default",
  "approvefy_account_menu",
  "direct_registration",
] as const;

export type CustomerAccountExperience = (typeof CUSTOMER_ACCOUNT_EXPERIENCES)[number];

export function isCustomerAccountExperience(value: unknown): value is CustomerAccountExperience {
  return (
    value === "shopify_default" ||
    value === "approvefy_account_menu" ||
    value === "direct_registration"
  );
}

/**
 * Resolve experience from persisted CAS / metafield / config payload.
 * Explicit `customerAccountExperience` wins; otherwise map legacy boolean.
 * Missing both → `direct_registration` (matches historical default redirect=true).
 */
export function resolveCustomerAccountExperience(
  parsed: Record<string, unknown> | null | undefined,
): CustomerAccountExperience {
  if (!parsed || typeof parsed !== "object") {
    return "direct_registration";
  }
  if (isCustomerAccountExperience(parsed.customerAccountExperience)) {
    return parsed.customerAccountExperience;
  }
  if (parsed.redirectSignInLinksToFormPage === false) {
    return "shopify_default";
  }
  if (parsed.redirectSignInLinksToFormPage === true) {
    return "direct_registration";
  }
  return "direct_registration";
}

/** Legacy boolean consumers: any non-default experience keeps destination gating active. */
export function redirectSignInLinksFromExperience(
  experience: CustomerAccountExperience,
): boolean {
  return experience !== "shopify_default";
}

/**
 * Legacy flag: custom Approvefy header dropdown was tied to `approvefy_account_menu`.
 * Dropdown rendering is retired; this still identifies the stored preference.
 */
export function experienceUsesAccountMenu(experience: CustomerAccountExperience): boolean {
  return experience === "approvefy_account_menu";
}

export function experienceUsesDirectRegistration(
  experience: CustomerAccountExperience,
): boolean {
  return experience === "direct_registration";
}

/** Persist both keys so older readers keep working. */
export function applyCustomerAccountExperienceToSettings(
  settings: Record<string, unknown>,
  experience: CustomerAccountExperience,
): Record<string, unknown> {
  return {
    ...settings,
    customerAccountExperience: experience,
    redirectSignInLinksToFormPage: redirectSignInLinksFromExperience(experience),
  };
}
