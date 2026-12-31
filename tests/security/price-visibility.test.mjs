/**
 * Login to see price — access policy, settings defaults, Liquid contracts, and security boundaries.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const policy = await loadTsModule("app/lib/price-visibility.ts");

test("disabled by default for existing merchants", () => {
  const settings = policy.readPriceVisibilitySettings({});
  assert.equal(settings.priceRestrictionEnabled, false);
  assert.equal(settings.hidePurchaseButtons, false);
  const decision = policy.evaluatePriceVisibility({
    settings,
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(decision.showPrice, true);
  assert.equal(decision.cta, "none");
});

test("logged-in mode hides prices from guests only", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "logged_in",
    hidePurchaseButtons: true,
  });
  const guest = policy.evaluatePriceVisibility({
    settings,
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(guest.showPrice, false);
  assert.equal(guest.cta, "login");
  assert.equal(guest.hidePurchaseButtons, true);

  const loggedIn = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(loggedIn.showPrice, true);
});

test("Shopify B2B mode requires customer.b2b, not Approvefy tags", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "shopify_b2b",
  });
  assert.equal(
    policy.evaluatePriceVisibility({
      settings,
      loggedIn: true,
      shopifyB2b: false,
      access: { src: "approvefy", st: "approved", ok: true, v: 1, rev: 1 },
    }).showPrice,
    false,
  );
  assert.equal(
    policy.evaluatePriceVisibility({
      settings,
      loggedIn: true,
      shopifyB2b: true,
      access: null,
    }).showPrice,
    true,
  );
});

test("Approvefy-approved mode requires provenance and verified approval", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "approvefy_approved",
    hidePurchaseButtons: true,
  });

  const guest = policy.evaluatePriceVisibility({
    settings,
    loggedIn: false,
    shopifyB2b: false,
    access: null,
  });
  assert.equal(guest.showPrice, false);
  assert.equal(guest.cta, "login");

  const unregistered = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: true,
    access: policy.buildPriceAccessFromRegistration({ hasRegistration: false }),
  });
  assert.equal(unregistered.showPrice, false);
  assert.equal(unregistered.cta, "register");

  const pending = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: policy.buildPriceAccessFromRegistration({
      hasRegistration: true,
      status: "pending",
      approvalState: "pending",
    }),
  });
  assert.equal(pending.showPrice, false);
  assert.equal(pending.cta, "pending");

  const processing = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: policy.buildPriceAccessFromRegistration({
      hasRegistration: true,
      status: "pending",
      approvalState: "grant_sync_pending",
    }),
  });
  assert.equal(processing.showPrice, false);
  assert.equal(processing.cta, "pending");

  const approved = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: policy.buildPriceAccessFromRegistration({
      hasRegistration: true,
      status: "approved",
      approvalState: "verified_approved",
    }),
  });
  assert.equal(approved.showPrice, true);

  const legacyApproved = policy.buildPriceAccessFromRegistration({
    hasRegistration: true,
    status: "approved",
    approvalState: null,
  });
  assert.equal(legacyApproved.ok, true);
  assert.equal(legacyApproved.src, "approvefy");

  const rejected = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: policy.buildPriceAccessFromRegistration({
      hasRegistration: true,
      status: "denied",
      approvalState: null,
    }),
  });
  assert.equal(rejected.showPrice, false);
  assert.equal(rejected.cta, "rejected");

  const revoked = policy.buildPriceAccessFromRegistration({
    hasRegistration: true,
    status: "denied",
    approvalState: "revocation_completed",
  });
  assert.equal(revoked.st, "revoked");
  const revokedDecision = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: revoked,
  });
  assert.equal(revokedDecision.showPrice, false);
  assert.equal(revokedDecision.cta, "rejected");

  const tagOnly = policy.parsePriceAccessPayload({
    v: 1,
    src: "tags",
    st: "approved",
    ok: true,
    rev: 1,
  });
  assert.equal(tagOnly, null);

  const failed = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: false,
    access: policy.buildPriceAccessFromRegistration({
      hasRegistration: true,
      status: "pending",
      approvalState: "permanent_failure",
    }),
  });
  assert.equal(failed.showPrice, false);
  assert.equal(failed.cta, "unavailable");
});

test("tags, login, and missing metafields never grant Approvefy price access", () => {
  const settings = policy.readPriceVisibilitySettings({
    priceRestrictionEnabled: true,
    priceVisibilityMode: "approvefy_approved",
  });
  const decision = policy.evaluatePriceVisibility({
    settings,
    loggedIn: true,
    shopifyB2b: true,
    access: null,
  });
  assert.equal(decision.showPrice, false);
  assert.equal(decision.reason, "unresolved_status");
  assert.equal(decision.cta, "unavailable");
});

test("Preview packaging includes Price Visibility without the production proxy path", () => {
  const previewEmbed = read("tests/fixtures/shopify-preview/app-embed.liquid");
  const packager = read("scripts/package-preview-storefront.mjs");
  assert.match(previewEmbed, /render ['"]price-visibility-early['"]/);
  assert.match(previewEmbed, /\/apps\/customer-approval-preview/);
  assert.doesNotMatch(previewEmbed, /placeholder": "\/apps\/customer-approval"/);
  assert.match(packager, /price-visibility\.js/);
  assert.match(packager, /price-visibility\.css/);
  assert.match(packager, /price-visibility-early\.liquid/);
  assert.match(packager, /price-visibility-css-selector\.liquid/);
  assert.match(packager, /price-visibility-join-selectors\.liquid/);
  assert.match(packager, /price-visibility-hide-buy\.liquid/);
  assert.match(packager, /price-visibility-messages\.liquid/);
  assert.match(packager, /approvefy-customer-status\.liquid/);
});

test("Liquid snippet is Liquid-first, fail-closed, and does not grant checkout", () => {
  const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
  const embed = read("extensions/registration-form/blocks/app-embed.liquid");
  assert.match(embed, /render ['"]price-visibility-early['"]/);
  assert.match(liquid, /price_visibility/);
  assert.match(liquid, /\$app:approvefy/);
  assert.match(liquid, /price_access/);
  assert.match(liquid, /customer\.b2b\?/);
  assert.match(liquid, /approvefy-pv-restrict/);
  assert.match(liquid, /registrationUrl|customer-registration/);
  assert.doesNotMatch(liquid, /status:approved/);
  assert.doesNotMatch(liquid, /localStorage|sessionStorage/);
  assert.doesNotMatch(liquid, /checkoutProtection|grantCheckout/);
  assert.match(liquid, /product-price/);
  assert.match(liquid, /customPriceSelectors/);
});

test("storefront helper never fetches product prices or polls", () => {
  const src = read("extensions-src/registration-form/price-visibility.js");
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|setInterval|setTimeout/);
  assert.doesNotMatch(src, /\/products\/|\.js\?/);
  assert.match(src, /shopify:section:load/);
  assert.match(src, /return_to/);
  assert.match(src, /tab: 'login'|tab=login|tab:'login'/);
  assert.match(src, /hostHasCta/);
  assert.match(src, /appendChild/);
  assert.match(src, /hasPriceAncestor/);
  assert.match(src, /product-card/);
  assert.match(src, /HOST_SELS/);
  assert.match(src, /cart-items__price/);
  assert.match(src, /cart-totals__total-value/);
  assert.match(src, /cart:update/);
  assert.match(src, /pagehide/);
});

test("settings UI and save path persist price visibility without a schema migration", () => {
  const settings = read("app/routes/app.settings.tsx");
  const panel = read("app/components/StoreSettingsPanel.tsx");
  assert.match(panel, /priceVisibilityHeading/);
  assert.match(panel, /priceThemeCompatHeading/);
  assert.match(panel, /s-choice-list/);
  assert.match(settings, /readPriceVisibilitySettings/);
  assert.match(settings, /schedulePriceVisibilityStorefrontSync/);
  assert.doesNotMatch(read("prisma/schema.prisma"), /priceRestrictionEnabled/);
});

test("supported theme helper identifies Dawn, Horizon, and Trade", () => {
  assert.equal(policy.isSupportedPriceVisibilityTheme("Dawn"), true);
  assert.equal(policy.isSupportedPriceVisibilityTheme("Horizon"), true);
  assert.equal(policy.isSupportedPriceVisibilityTheme("Trade"), true);
  assert.equal(policy.isSupportedPriceVisibilityTheme("Custom Vintage"), false);
  assert.equal(policy.classifyPriceVisibilityTheme("Horizon").status, "verified");
  assert.equal(policy.classifyPriceVisibilityTheme("Custom Vintage").status, "partial");
  assert.equal(policy.classifyPriceVisibilityTheme("").status, "partial");
});

test("custom selectors stay CSS-safe and persist with price visibility settings", () => {
  assert.equal(policy.sanitizePriceVisibilitySelectorList(".price, .my-price"), ".price, .my-price");
  assert.equal(policy.sanitizePriceVisibilitySelectorList("div{background:red}"), "");
  assert.equal(policy.sanitizePriceVisibilitySelectorList("url(javascript:alert(1))"), "");
  assert.equal(policy.sanitizePriceVisibilitySelectorList("*"), "");
  assert.equal(policy.sanitizePriceVisibilitySelectorList("html, .safe-price"), ".safe-price");
  assert.equal(
    policy.sanitizePriceVisibilitySelectorList(".price:not(.hidden), .merchant-price"),
    ".price:not(.hidden), .merchant-price",
  );
  assert.equal(policy.sanitizePriceVisibilitySelectorList(".ok, :::bad"), ".ok");
  assert.equal(policy.sanitizePriceVisibilitySelectorList(".price:not(.x"), "");
  const settings = policy.readPriceVisibilitySettings({
    priceCustomPriceSelectors: ".merchant-price, <script>",
    priceCustomCardSelectors: ".merchant-card",
    priceCustomPurchaseSelectors: ".merchant-buy",
  });
  assert.equal(settings.priceCustomPriceSelectors, ".merchant-price");
  assert.equal(settings.priceCustomCardSelectors, ".merchant-card");
  const payload = policy.priceVisibilityPayloadFromSettings(settings);
  assert.equal(payload.customPriceSelectors, ".merchant-price");
});

test("registration URLs stay store-relative and reject protocol-relative paths", () => {
  assert.equal(policy.sanitizeStorefrontRelativePath("/pages/wholesale"), "/pages/wholesale");
  assert.equal(
    policy.sanitizeStorefrontRelativePath("https://shop.example/pages/customer-registration"),
    "/pages/customer-registration",
  );
  assert.equal(policy.sanitizeStorefrontRelativePath("//evil.example/phish"), "/pages/customer-registration");
  assert.equal(policy.sanitizeStorefrontRelativePath("javascript:alert(1)"), "/pages/customer-registration");
});

test("payload includes locale copy only for builtin merchant defaults", () => {
  const payload = policy.priceVisibilityPayloadFromSettings(
    { priceRestrictionEnabled: true, priceLoginButtonText: "Login to see price" },
    {
      registrationUrl: "https://cdn.example/pages/register",
      i18n: policy.buildPriceVisibilityI18n({
        fr: {
          price_login_to_see: "Connectez-vous pour voir le prix",
          price_register_to_see: "Inscrivez-vous pour voir le prix",
          price_pending_approval: "En attente d’approbation",
          price_access_restricted: "Accès restreint",
          price_account_not_approved: "Compte non approuvé",
        },
      }),
    },
  );
  assert.equal(payload.loginBuiltin, true);
  assert.equal(payload.registrationUrl, "/pages/register");
  assert.equal(payload.i18n.fr.login, "Connectez-vous pour voir le prix");
  assert.equal(payload.i18n.fr.restricted, "Compte non approuvé");
  assert.equal(payload.i18n.fr.rejected, "Compte non approuvé");
  assert.equal(
    policy.isDefaultPriceVisibilityCopy("Register to see price", "register"),
    true,
  );
  assert.equal(
    policy.isDefaultPriceVisibilityCopy(
      "Your registration is pending approval. Prices will appear after your account is approved.",
      "pending",
    ),
    true,
  );
});

test("Liquid uses locale packs, fails closed, and skips hiding in the theme editor", () => {
  const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
  const css = read("extensions/registration-form/assets/price-visibility.css");
  assert.match(liquid, /request\.design_mode/);
  assert.match(liquid, /price_access/);
  assert.match(css, /shopify-buy-it-now-button/);
  assert.match(liquid, /pv_access_st == 'processing'/);
  assert.match(liquid, /pv_cta = 'unavailable'/);
  assert.match(liquid, /rejectedMessage/);
  assert.match(liquid, /Register to see price/);
  assert.match(liquid, /Pending account approval/);
  assert.match(liquid, /Account not approved/);
  assert.match(liquid, /Price unavailable/);
  assert.match(css, /cart-items__price/);
  assert.match(css, /cart-totals__total-value/);
  assert.match(css, /cart-item__details > \.product-option/);
  assert.match(css, /cart-items__unit-price-wrapper/);
  assert.match(liquid, /customPriceSelectors/);
  const joinLiquid = read("extensions/registration-form/snippets/price-visibility-join-selectors.liquid");
  assert.match(joinLiquid, /split: ','/);
  assert.match(liquid, /customPriceSelectors/);
  assert.match(liquid, /price-visibility-join-selectors/);
  assert.match(joinLiquid, /price-visibility-css-selector/);
  assert.match(liquid, /price-visibility\.css/);
  assert.match(css, /display: none !important/);
  assert.match(css, /::after/);
  assert.match(liquid, /approvefy-pv-restrict/);
  assert.ok(
    liquid.indexOf("approvefy-pv-restrict") < liquid.indexOf("price-visibility.css"),
  );
  assert.match(css, /#checkout/);
  assert.match(css, /cart__checkout-button/);
  assert.match(css, /button\[name="checkout"\]/);
});

test("Horizon cart hide rules cover the live 4.5.1 unit price and estimated total markup", () => {
  const liquid = read("extensions/registration-form/snippets/price-visibility-early.liquid");
  const css = read("extensions/registration-form/assets/price-visibility.css");
  const embed = read("extensions/registration-form/blocks/app-embed.liquid");
  assert.match(css, /cart-items__unit-price-wrapper/);
  assert.match(css, /cart-totals__total-value/);
  assert.match(css, /cart-items__price/);
  assert.match(liquid, /pv_hide_buy/);
  assert.match(embed, /render ['"]registration-form-embed['"]/);
  assert.equal(
    fs.existsSync(path.join(root, "extensions/registration-form/snippets/registration-form-embed.liquid")),
    true,
  );
});

test("a double-wrapped Liquid error leaves a visible arrow comment closer", () => {
  const leaked =
    "<!-- <!-- Liquid error (shopify://apps/approvefy/blocks/app-embed line 65): Could not find app snippet snippets/registration-form-embed.liquid --> -->";
  assert.equal(leaked.replace(/<!--[\s\S]*?-->/g, "").trim(), "-->");
});

test("backfill is not capped at a tiny customer sample", () => {
  const src = read("app/lib/price-visibility.server.ts");
  assert.match(src, /backfillCustomerPriceAccessForShop/);
  assert.doesNotMatch(src, /limit \?\? 40/);
  assert.match(src, /price_access_readback_mismatch/);
  assert.match(src, /customerId: \{ in: variants/);
});
