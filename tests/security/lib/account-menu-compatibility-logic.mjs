/**
 * Pure capability / layout helpers for the Approvefy smart account menu.
 * Mirrors storefront guest-checkout-guard decisions without a browser.
 */

export const ACCOUNT_MENU_EXPERIENCES = Object.freeze([
  "shopify_default",
  "approvefy_account_menu",
  "direct_registration",
]);

export function resolveCustomerAccountExperience(parsed) {
  if (!parsed || typeof parsed !== "object") return "direct_registration";
  const exp = parsed.customerAccountExperience;
  if (
    exp === "shopify_default" ||
    exp === "approvefy_account_menu" ||
    exp === "direct_registration"
  ) {
    return exp;
  }
  if (parsed.redirectSignInLinksToFormPage === false) return "shopify_default";
  if (parsed.redirectSignInLinksToFormPage === true) return "direct_registration";
  return "direct_registration";
}

export function redirectSignInLinksFromExperience(experience) {
  return experience !== "shopify_default";
}

export function applyCustomerAccountExperienceToSettings(settings, experience) {
  return {
    ...settings,
    customerAccountExperience: experience,
    redirectSignInLinksToFormPage: redirectSignInLinksFromExperience(experience),
  };
}

/**
 * Capability inspection — fail closed for native shopify-account and unknown layouts.
 * @param {{
 *   hasShopifyAccount?: boolean,
 *   traditionalAccountFound?: boolean,
 *   flowCompatible?: boolean,
 *   merchantRegisterBlock?: boolean,
 *   inHeader?: boolean,
 * }} input
 */
export function resolveAccountMenuCapability(input) {
  const inHeader = input.inHeader !== false;
  if (!inHeader) {
    return { replaceable: false, reason: "outside-header", strategy: "unsupported" };
  }
  if (input.hasShopifyAccount) {
    return {
      replaceable: false,
      reason: "native-shopify-account",
      strategy: "native_shopify_account",
    };
  }
  if (input.merchantRegisterBlock && input.preferMerchantBlock) {
    return {
      replaceable: false,
      reason: "merchant-app-block",
      strategy: "merchant_block",
    };
  }
  if (!input.traditionalAccountFound) {
    return { replaceable: false, reason: "no-account-control", strategy: "unsupported" };
  }
  if (input.flowCompatible === false) {
    return { replaceable: false, reason: "unsafe-layout", strategy: "unsupported" };
  }
  return { replaceable: true, reason: "traditional-anchor", strategy: "replace_traditional" };
}

export function shouldMountAccountMenu(_opts) {
  // Custom Approvefy header dropdown retired — native Shopify menu + Header Register only.
  return false;
}

export function shouldPatchAccountHrefs({ experience, loggedIn, designMode, destinationOk }) {
  if (designMode) return false;
  if (loggedIn) return false;
  if (experience !== "direct_registration") return false;
  if (destinationOk === false) return false;
  return true;
}

export function shouldAutoInjectRegisterLink() {
  // Superseded by account menu / Theme App Block — never auto-inject Register.
  return false;
}

export function menuPresentation({ viewportWidth }) {
  if (typeof viewportWidth === "number" && viewportWidth > 0 && viewportWidth <= 749) {
    return "icon";
  }
  return "full";
}

export function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

export function accountMenuLayoutIsSafe({
  menuRect,
  containerScrollWidth,
  containerClientWidth,
  cartRects = [],
}) {
  if (!menuRect || menuRect.width < 1 || menuRect.height < 1) return false;
  if (
    typeof containerScrollWidth === "number" &&
    typeof containerClientWidth === "number" &&
    containerScrollWidth > containerClientWidth + 1
  ) {
    return false;
  }
  for (const cart of cartRects) {
    if (rectsOverlap(menuRect, cart, 1)) return false;
  }
  return true;
}

/** Legacy settings fixtures used by compatibility tests. */
export const LEGACY_SETTINGS_FIXTURES = Object.freeze({
  redirectTrueNoExperience: {
    redirectSignInLinksToFormPage: true,
    expect: "direct_registration",
  },
  redirectFalseNoExperience: {
    redirectSignInLinksToFormPage: false,
    expect: "shopify_default",
  },
  explicitMenu: {
    customerAccountExperience: "approvefy_account_menu",
    redirectSignInLinksToFormPage: true,
    expect: "approvefy_account_menu",
  },
  explicitDefault: {
    customerAccountExperience: "shopify_default",
    redirectSignInLinksToFormPage: false,
    expect: "shopify_default",
  },
});
