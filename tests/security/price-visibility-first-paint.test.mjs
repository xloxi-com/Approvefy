/**
 * First-paint replacement, shared customer status, and checkout modal contracts.
 * Liquid renders and Mini DOM checks are executable. They are not live browser verification.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { extractFunctions, loadTsModule } from "../lib/load-ts.mjs";
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const status = await loadTsModule("app/lib/customer-status.ts");
const policy = await loadTsModule("app/lib/price-visibility.ts");
const translations = await loadTsModule("app/lib/translations.server.ts");
const liquidSrc = read("extensions/registration-form/snippets/price-visibility-early.liquid");
const css = read("extensions/registration-form/assets/price-visibility.css");
const js = read("extensions-src/registration-form/price-visibility.js");
const guard = read("extensions-src/registration-form/guest-checkout-guard.js");

const engine = new Liquid({
  root: path.join(root, "extensions/registration-form/snippets"),
  extname: ".liquid",
  strictFilters: false,
});
registerLiquidDocSkip(engine);
engine.registerFilter("asset_url", (file) => `/ext-assets/${file}`);
engine.registerFilter("stylesheet_tag", (url) => `<link href="${url}" rel="stylesheet">`);
engine.registerFilter("json", (value) => JSON.stringify(value));
engine.registerFilter("strip_html", (value) => String(value ?? "").replace(/<[^>]*>/g, ""));

async function renderPrice(customer, settings) {
  return engine.parseAndRender(liquidSrc, {
    customer,
    request: { design_mode: false, path: "/en/products/widget" },
    shop: {
      metafields: {
        approvefy: {
          price_visibility: {
            value: {
              enabled: true,
              mode: settings.mode || "logged_in",
              hidePurchaseButtons: settings.hidePurchaseButtons === true,
              loginText: "Log in to see price",
              registerText: "Register to see price",
              pendingMessage: "Pending account approval",
              rejectedMessage: "Account not approved",
              b2bMessage: "B2B access required",
              unavailableMessage: "Price unavailable",
              registrationUrl: "/pages/customer-registration",
            },
          },
        },
      },
    },
    theme: { name: "Dawn" },
    app: { metafields: {} },
  });
}

test("Liquid first paint emits restrict CSS and a login replacement without JavaScript", async () => {
  const html = await renderPrice(null, { mode: "logged_in" });
  assert.match(html, /approvefy-pv-restrict/);
  assert.match(html, /approvefy-pv-cta-login/);
  assert.match(html, /price-visibility\.css/);
  assert.ok(html.indexOf("approvefy-pv-restrict") < html.indexOf("price-visibility.css"));
  assert.match(css, /::after/);
  assert.match(css, /--approvefy-pv-login: "Log in to see price"/);
  assert.match(css, /--approvefy-pv-weight: 600/);
  assert.match(css, /#2b3791/);
  assert.match(css, /text-decoration: underline/);
  assert.match(css, /:not\(\.approvefy-price-cta\)/);
  assert.match(liquidSrc, />:not\(\.approvefy-price-cta\)/);
  assert.doesNotMatch(html, /\$10/);
});

test("approved customers do not receive first-paint restriction classes", async () => {
  const html = await renderPrice(
    {
      b2b: false,
      metafields: {
        "$app:approvefy": {
          price_access: {
            value: { src: "approvefy", st: "approved", ok: true, v: 1, rev: 1 },
          },
        },
      },
    },
    { mode: "approvefy_approved" },
  );
  assert.match(html, /showPrice:true/);
  assert.doesNotMatch(html, /approvefy-pv-cta-login/);
});

test("missing metafield stays unavailable and is not classified as unregistered", async () => {
  const html = await renderPrice({ metafields: {} }, { mode: "approvefy_approved" });
  assert.match(html, /cta:"unavailable"/);
  assert.match(html, /approvefy-pv-cta-unavailable/);
  assert.doesNotMatch(html, /cta:"register"/);
});

test("shared status keeps authentication, registration, and checkout eligibility separate", () => {
  const guest = status.resolveTrustedCustomerStatus({ loggedIn: false });
  assert.equal(guest.auth, "guest");
  const unregistered = status.resolveTrustedCustomerStatus({
    loggedIn: true,
    accessRaw: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 },
  });
  assert.equal(unregistered.auth, "authenticated");
  assert.equal(unregistered.registration, "unregistered");
  const missing = status.resolveTrustedCustomerStatus({ loggedIn: true, accessRaw: null });
  assert.equal(missing.registration, "unknown");
  const forged = status.resolveTrustedCustomerStatus({
    loggedIn: true,
    accessRaw: { src: "browser", st: "approved", ok: true },
  });
  assert.equal(forged.registration, "unknown");
});

test("checkout modal matrix never shows Sign in to authenticated customers", () => {
  const guest = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({ loggedIn: false }),
  });
  assert.deepEqual(guest, { intercept: true, kind: "guest" });

  const unregistered = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({
      loggedIn: true,
      accessRaw: { src: "approvefy", st: "unregistered", ok: false, v: 1, rev: 1 },
    }),
  });
  assert.equal(unregistered.kind, "unregistered");

  const pending = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({
      loggedIn: true,
      accessRaw: { src: "approvefy", st: "pending", ok: false, v: 1, rev: 1 },
    }),
  });
  assert.equal(pending.kind, "pending");

  const rejected = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({
      loggedIn: true,
      accessRaw: { src: "approvefy", st: "rejected", ok: false, v: 1, rev: 1 },
    }),
  });
  assert.equal(rejected.kind, "rejected");

  const unknown = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({ loggedIn: true, accessRaw: null }),
  });
  assert.equal(unknown.kind, "unknown");

  const approved = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: true,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({
      loggedIn: true,
      checkoutEligible: true,
      accessRaw: { src: "approvefy", st: "approved", ok: true, v: 1, rev: 1 },
    }),
  });
  assert.deepEqual(approved, { intercept: false, kind: "none" });

  const disabled = status.evaluateCheckoutModal({
    checkoutProtectionEnabled: false,
    interceptGuests: true,
    interceptLoggedInWithoutApproval: true,
    status: status.resolveTrustedCustomerStatus({ loggedIn: false }),
  });
  assert.deepEqual(disabled, { intercept: false, kind: "none" });
});

test("storefront checkout popup source never offers Sign in except for guests", () => {
  assert.match(guard, /kind === 'guest' && copy\.secondary/);
  assert.match(guard, /resolveCheckoutModalKind/);
  assert.match(guard, /trustedLiquidCustomerLoggedIn/);
  assert.match(guard, /Registration required/);
  assert.match(guard, /Account approval pending/);
  assert.match(guard, /Account not approved/);
  assert.match(guard, /Account verification required/);
  assert.doesNotMatch(guard, /if \(!pending\) \{\s*signInBtn/);
});

test("checkout copy helpers return status-specific actions", () => {
  const code = extractFunctions("extensions-src/registration-form/guest-checkout-guard.js", [
    "checkoutApprovalPopupTitleText",
    "checkoutApprovalPopupRegisterLabelText",
    "checkoutApprovalPopupSignInLabelText",
    "loggedInBlockedAlertMessage",
    "checkoutModalCopy",
  ]);
  const sandbox = {
    guardConfig: {},
    translateGuard(_key, fallback) {
      return fallback;
    },
  };
  vm.runInNewContext(
    `${code}
    this.guest = checkoutModalCopy('guest');
    this.unregistered = checkoutModalCopy('unregistered');
    this.pending = checkoutModalCopy('pending');
    this.rejected = checkoutModalCopy('rejected');
    this.unknown = checkoutModalCopy('unknown');`,
    sandbox,
  );
  assert.equal(sandbox.guest.secondary, "Sign in");
  assert.equal(sandbox.unregistered.title, "Registration required");
  assert.equal(sandbox.unregistered.secondary, "");
  assert.equal(sandbox.unregistered.action, "register");
  assert.equal(sandbox.pending.primary, "View application");
  assert.equal(sandbox.rejected.primary, "View account status");
  assert.equal(sandbox.unknown.primary, "Check account status");
});

test("price helper hydrates immediately and does not wait for DOMContentLoaded", () => {
  assert.doesNotMatch(js, /DOMContentLoaded/);
  assert.match(js, /approvefy-pv-hydrated/);
  assert.match(js, /approvefy-price-cta--login/);
  assert.match(css, /approvefy-price-cta--pending/);
  assert.match(css, /#a66b08/);
  assert.match(css, /#b42318/);
  assert.match(css, /max-width: 440px/);
});

test("eight language defaults cover price and checkout status copy", () => {
  const packs = translations.DEFAULT_TRANSLATIONS_BY_LANG;
  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const pack = packs[lang];
    assert.ok(pack.price_login_to_see);
    assert.ok(pack.price_register_to_see);
    assert.ok(pack.price_pending_approval);
    assert.ok(pack.price_account_not_approved);
    assert.ok(pack.price_unavailable);
    assert.ok(pack.checkout_modal_registration_title);
    assert.ok(pack.checkout_modal_pending_title);
    assert.ok(pack.checkout_modal_rejected_title);
    assert.ok(pack.checkout_modal_unknown_title);
    assert.ok(pack.checkout_modal_view_application);
  }
  assert.equal(packs.en.price_login_to_see, "Log in to see price");
  assert.equal(packs.fr.price_login_to_see, "Connectez-vous pour voir le prix");
  assert.equal(packs.en.checkout_modal_registration_title, "Registration required");
  assert.equal(packs.fr.checkout_modal_view_application, "Voir la demande");
});

test("price visibility modes stay independent of checkout eligibility", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "logged_in",
    hidePurchaseButtons: false,
  });
  const loggedIn = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(loggedIn.showPrice, true);
  assert.equal(loggedIn.hidePurchaseButtons, false);
});
