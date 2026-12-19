/**
 * Shared appearance selector contract for Admin live preview and storefront.
 *
 * Liquid theme blocks suffix container/form IDs with the block id
 * (`#custom-registration-container-{blockId}`). Admin preview keeps the
 * unsuffixed ids. Both surfaces always expose `[data-approvefy-registration-root]`
 * and `.custom-registration-form-el`.
 */

export const APPROVEFY_FORM_ROOT_SELECTORS = [
  "#custom-registration-container",
  '[id^="custom-registration-container-"]',
  "[data-approvefy-registration-root]",
] as const;

export const APPROVEFY_FORM_EL_SELECTORS = [
  "#custom-registration-form",
  '[id^="custom-registration-form-"]',
  ".custom-registration-form-el",
] as const;

/** Join root selectors with an optional suffix (e.g. ` .foo`, ` *`, `.bar`). */
export function approvefyFormRoot(suffix = ""): string {
  return APPROVEFY_FORM_ROOT_SELECTORS.map((sel) => `${sel}${suffix}`).join(",\n");
}

/** Join form-element selectors with an optional suffix. */
export function approvefyFormEl(suffix = ""): string {
  return APPROVEFY_FORM_EL_SELECTORS.map((sel) => `${sel}${suffix}`).join(",\n");
}

export const CARD_LAYOUT_BORDERLESS_CLASS = "approvefy-card-layout--borderless";

export function isBorderlessCardLayout(value: unknown): boolean {
  return value === "borderless";
}
