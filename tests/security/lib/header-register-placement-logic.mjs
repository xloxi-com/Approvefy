/**
 * Pure helpers mirroring guest-checkout-guard Register placement decisions.
 * Used by structural automated tests (no browser / no layout engine required).
 */

export function isFlowCompatibleDisplay(display) {
  const d = String(display || "").toLowerCase();
  return d === "flex" || d === "inline-flex" || d === "grid" || d === "inline-grid";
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

export function chooseRegisterPresentation({ viewportWidth, containerWidth }) {
  if (typeof viewportWidth === "number" && viewportWidth > 0 && viewportWidth <= 749) {
    return "icon";
  }
  if (typeof containerWidth === "number" && containerWidth > 0 && containerWidth < 220) {
    return "icon";
  }
  return "text";
}

/**
 * Fail-closed layout safety (geometry-only).
 * Matches shopifyAccountRegisterAltLayoutIsSafe intent.
 */
export function registerLayoutIsSafe({
  altRect,
  containerScrollWidth,
  containerClientWidth,
  cartRects = [],
  hostRect = null,
}) {
  if (!altRect || altRect.width < 1 || altRect.height < 1) return false;
  if (
    typeof containerScrollWidth === "number" &&
    typeof containerClientWidth === "number" &&
    containerScrollWidth > containerClientWidth + 1
  ) {
    return false;
  }
  for (const cart of cartRects) {
    if (rectsOverlap(altRect, cart, 1)) return false;
  }
  if (hostRect) {
    if (
      altRect.left < hostRect.left - 1 &&
      altRect.right > hostRect.right + 1 &&
      altRect.top < hostRect.top - 1 &&
      altRect.bottom > hostRect.bottom + 1
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Decide whether auto-injection may proceed for a host ancestor chain.
 * @param {{ displays: string[], merchantBlockPresent?: boolean, inHeader?: boolean }} input
 */
export function resolvePlacementDecision(input) {
  if (input.inHeader === false) return { inject: false, reason: "outside-header" };
  if (input.merchantBlockPresent) return { inject: false, reason: "merchant-app-block" };
  const displays = Array.isArray(input.displays) ? input.displays : [];
  for (let i = 0; i < displays.length && i < 6; i++) {
    if (isFlowCompatibleDisplay(displays[i])) {
      return { inject: true, depth: i, display: displays[i] };
    }
  }
  return { inject: false, reason: "no-flow-container" };
}

export const REPRESENTATIVE_VIEWPORTS = [320, 375, 414, 768, 1024, 1280, 1440, 1920];

export const THEME_STRUCTURE_FIXTURES = {
  dawn: {
    name: "Dawn-like header__icons flex row",
    displaysFromHost: ["flex"],
    expectInject: true,
  },
  horizon: {
    name: "Horizon shopify-account inside header actions flex",
    displaysFromHost: ["contents", "flex"],
    expectInject: true,
  },
  refresh: {
    name: "Refresh header icons inline-flex",
    displaysFromHost: ["inline-flex"],
    expectInject: true,
  },
  sense: {
    name: "Sense / Craft style grid actions",
    displaysFromHost: ["grid"],
    expectInject: true,
  },
  trade: {
    name: "Trade desktop + mobile separate headers (desktop flex)",
    displaysFromHost: ["flex"],
    expectInject: true,
  },
  premiumDense: {
    name: "Premium dense absolute-stacked icons (no flow parent)",
    displaysFromHost: ["block", "block", "block"],
    expectInject: false,
  },
  vintage: {
    name: "Vintage float header without flex/grid",
    displaysFromHost: ["block", "block"],
    expectInject: false,
  },
  customUnsupported: {
    name: "Custom header outside known patterns",
    displaysFromHost: ["block"],
    inHeader: false,
    expectInject: false,
  },
  rtlFlex: {
    name: "RTL flex action row",
    displaysFromHost: ["flex"],
    expectInject: true,
  },
  stickyReplaced: {
    name: "Sticky header clone with flex icons",
    displaysFromHost: ["flex"],
    expectInject: true,
  },
};
