/**
 * Phase 13J.6 — Checkout enforcement contract fixtures (mocked / static only).
 * Documents storefront vs Function vs platform fail-open distinctions for legacy_tag.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const {
  deriveStorefrontInterceptFromPolicy,
  applyCheckoutExperienceToCas,
} = await loadTsModule("app/lib/checkout-experience-policy.ts");

const {
  checkoutGuardPayloadFromSettings,
  CHECKOUT_GUARD_NAMESPACE,
  CHECKOUT_GUARD_SHOP_NAMESPACE,
  CHECKOUT_GUARD_KEY,
} = await loadTsModule("app/lib/checkout-guard-metafield.server.ts", {
  keepServerModules: ["customer-approval-settings.server"],
});

/** Authoritative merchant policy mirrored from live legacy_tag / revision 8 store. */
const LIVE_POLICY = {
  protectionMode: "legacy_tag",
  requireAuthentication: true,
  experienceMode: "popup",
  approvedTag: "status:approved",
};

test("1. legacy_tag + popup derives storefront intercept for guests and unapproved", () => {
  const flags = deriveStorefrontInterceptFromPolicy({
    experienceMode: "popup",
    protectionMode: "legacy_tag",
    requireAuthentication: true,
  });
  assert.equal(flags.redirectGuestsFromCheckout, true);
  assert.equal(flags.blockLoggedInWithoutApprovedTag, true);
  assert.equal(flags.showCheckoutApprovalPopup, true);

  const cas = applyCheckoutExperienceToCas(
    { approvedTag: LIVE_POLICY.approvedTag },
    {
      protectionMode: "legacy_tag",
      requireAuthentication: true,
      experienceMode: "popup",
    },
  );
  const payload = checkoutGuardPayloadFromSettings(cas);
  assert.equal(payload.redirectGuestsFromCheckout, true);
  assert.equal(payload.blockLoggedInWithoutApprovedTag, true);
  assert.equal(payload.showCheckoutApprovalPopup, true);
  assert.equal(payload.approvedTag, "status:approved");
});

test("2. native_only disables storefront intercept while Function policy can remain active", () => {
  const flags = deriveStorefrontInterceptFromPolicy({
    experienceMode: "native_only",
    protectionMode: "legacy_tag",
    requireAuthentication: true,
  });
  assert.equal(flags.redirectGuestsFromCheckout, false);
  assert.equal(flags.blockLoggedInWithoutApprovedTag, false);
  assert.equal(flags.showCheckoutApprovalPopup, false);
});

test("3. protection off keeps legacy storefront-only intercept for popup/redirect", () => {
  const flags = deriveStorefrontInterceptFromPolicy({
    experienceMode: "popup",
    protectionMode: "off",
    requireAuthentication: true,
  });
  assert.equal(flags.redirectGuestsFromCheckout, true);
  assert.equal(flags.blockLoggedInWithoutApprovedTag, true);
});

test("4. metafield contract namespaces match Liquid consumers", () => {
  assert.equal(CHECKOUT_GUARD_NAMESPACE, "$app:approvefy");
  assert.equal(CHECKOUT_GUARD_SHOP_NAMESPACE, "approvefy");
  assert.equal(CHECKOUT_GUARD_KEY, "checkout_guard");
  const early =
    read("extensions/registration-form/snippets/checkout-guard-early.liquid") +
    read("extensions-src/registration-form/checkout-guard-early.js");
  assert.match(early, /shop\.metafields\.approvefy\.checkout_guard/);
  assert.match(early, /app\.metafields\["\$app:approvefy"\]\.checkout_guard/);
  assert.match(early, /Shopify\.designMode/);
});

test("5. Theme Editor exclusion present in early Liquid and deferred guest guard", () => {
  const early =
    read("extensions/registration-form/snippets/checkout-guard-early.liquid") +
    read("extensions-src/registration-form/checkout-guard-early.js");
  const deferred = read("extensions-src/registration-form/guest-checkout-guard.js");
  const themeSnippet = read("app/lib/checkout-guard-theme.server.ts");
  assert.match(early, /Shopify\.designMode/);
  assert.match(deferred, /Shopify\.designMode/);
  assert.match(themeSnippet, /Shopify\.designMode/);
  assert.match(deferred, /__APPROVEFY_APP_EMBED_ENABLED/);
});

test("6. Function input query uses validation-owned checkout_validation_config (not checkout_guard)", () => {
  const q = read("extensions/checkout-validation/src/cart_validations_generate_run.graphql");
  assert.match(q, /namespace:\s*"\$app:approvefy"/);
  assert.match(q, /key:\s*"checkout_validation_config"/);
  assert.match(q, /hasAnyTag\(tags:\s*\$approvedTags\)/);
  assert.match(q, /b2b_checkout_grants/);
  assert.doesNotMatch(q, /checkout_guard/);
});

test("7. Rust Function fails closed on missing/invalid config; revision is informational", () => {
  const rs = read("extensions/checkout-validation/src/cart_validations_generate_run.rs");
  assert.match(rs, /Fail-closed on missing, malformed, or unsupported configuration/);
  assert.match(rs, /missing_config/);
  assert.match(rs, /malformed_config/);
  assert.match(rs, /config_revision/);
  // Revision is parsed but policy does not reject solely on revision mismatch.
  assert.doesNotMatch(rs, /revision_mismatch|stale_revision|configRevision\s*!=/);
  assert.match(rs, /blockOnFailure|BuyerJourneyStep::CheckoutInteraction|CART_INTERACTION/);
  assert.match(rs, /should_enforce_checkout_policy/);
  assert.match(rs, /LegacyTag/);
});

test("8. legacy_tag evaluates tags — grants only matter for Strict B2B", () => {
  const rs = read("extensions/checkout-validation/src/cart_validations_generate_run.rs");
  const legacyBlock = rs.slice(
    rs.indexOf("// Mode B — Legacy Tag Protection"),
    rs.indexOf("// Mode C — Strict B2B"),
  );
  assert.match(legacyBlock, /has_any_approved_tag/);
  assert.doesNotMatch(legacyBlock, /parse_approval_grants|approval_grants/);
  const strictBlock = rs.slice(rs.indexOf("// Mode C — Strict B2B"));
  assert.match(strictBlock, /parse_approval_grants/);
});

test("9. Storefront bypass audit covers cart/BIN hosts but JS is not authoritative", () => {
  const early =
    read("extensions/registration-form/snippets/checkout-guard-early.liquid") +
    read("extensions-src/registration-form/checkout-guard-early.js");
  assert.match(early, /shopify-payment-button/);
  assert.match(early, /shopify-buy-it-now-button/);
  assert.match(early, /shopify-accelerated-checkout/);
  assert.match(early, /name['"]?\s*===\s*['"]checkout['"]|getAttribute\(['"]name['"]\)\s*===\s*['"]checkout['"]/);
  assert.match(early, /\/checkout/);
  // Explicit documentation contract: early intercept is UX; Function is authority at checkout steps.
  assert.match(early, /Parser-blocking checkout \/ Buy it now intercept/);
});

test("10. New Customer Accounts OTP / return_to paths remain non-intercepted for login URLs", () => {
  const deferred = read("extensions-src/registration-form/guest-checkout-guard.js");
  assert.match(deferred, /customer_authentication/);
  assert.match(deferred, /return_to/);
  assert.match(deferred, /account\/(?:login|register)/);
  // Must not hide shopify-account or rewrite login when redirectSignInLinksToFormPage=false
  assert.match(deferred, /Intentionally a no-op/);
});

test("11. blockOnFailure=false must not be equated to Function fail-open on returned errors", () => {
  const lifecycle = read("app/lib/checkout-validation-lifecycle.server.ts");
  assert.match(lifecycle, /blockOnFailure/);
  assert.match(
    lifecycle,
    /Fail-closed blockOnFailure is enabled ONLY for explicit opt-in Strict B2B/,
  );
  // Soft platform behaviour is configured false for legacy_tag.
  assert.match(lifecycle, /const blockOnFailure = desiredMode === "strict_b2b" && enableRemote/);
});

test("12. Liquid TAE remains under 100 KB after Theme Editor exclusion patch", () => {
  const root = path.join(REPO_ROOT, "extensions", "registration-form");
  let total = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(liquid|json)$/i.test(ent.name)) total += fs.statSync(p).size;
    }
  }
  walk(root);
  assert.ok(total <= 102400, `Liquid/json total ${total} exceeds 100 KB`);
});
