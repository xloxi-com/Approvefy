/**
 * P0 StorefrontFormSnapshot reliability + scope/env consistency contracts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  isPermanentSnapshotPublishError,
  isTransientSnapshotPublishError,
  sanitizeSnapshotPublishError,
} = await loadTsModule("app/lib/storefront-form-snapshot-errors.ts");

const {
  OPTIONAL_CHECKOUT_VALIDATION_SCOPES,
  APP_OAUTH_SCOPES,
  envRequestsCheckoutValidationScopes,
} = await loadTsModule("app/lib/app-scopes.server.ts");

test("shop metafield definition uses storefront PUBLIC_READ without access.admin", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /storefront:\s*"PUBLIC_READ"/);
  assert.doesNotMatch(src, /admin:\s*"MERCHANT_READ"/);
  const guard = read("app/lib/checkout-guard-metafield.server.ts");
  assert.match(guard, /storefront:\s*"PUBLIC_READ"/);
  assert.doesNotMatch(guard, /admin:\s*"MERCHANT_READ"/);
});

test("publish path uses compareDigest CAS and non-atomic shop dual-write", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /compareDigest/);
  assert.match(src, /metafieldsSetOne/);
  assert.match(src, /shopDualWriteOk/);
  assert.match(src, /shop_dual_write/);
  assert.match(src, /STOREFRONT_FORM_SNAPSHOT_NAMESPACE = "\$app:approvefy"/);
  assert.match(src, /STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE = "approvefy"/);
  assert.match(src, /isPermanentSnapshotPublishError/);
  assert.match(src, /isTransientSnapshotPublishError/);
});

test("permanent vs transient publish error classification", () => {
  assert.equal(
    isPermanentSnapshotPublishError("Setting this access control is not permitted", ["INVALID"]),
    true,
  );
  assert.equal(isPermanentSnapshotPublishError("ACCESS_DENIED", ["ACCESS_DENIED"]), true);
  assert.equal(isPermanentSnapshotPublishError("No form configuration found for shop"), true);
  assert.equal(isPermanentSnapshotPublishError("Missing shop"), true);
  assert.equal(isTransientSnapshotPublishError("Throttled: too many requests", ["THROTTLED"]), true);
  assert.equal(isTransientSnapshotPublishError("compareDigest mismatch", ["COMPARE_DIGEST"]), true);
  assert.equal(isTransientSnapshotPublishError("ACCESS_DENIED", ["ACCESS_DENIED"]), false);
  assert.match(sanitizeSnapshotPublishError("token shpat_abc123XYZ"), /\[REDACTED\]/);
});

test("Safe publisher skips retry for permanent errors (source contract)", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /if \(first\.permanent \|\| !isTransientSnapshotPublishError/);
  assert.match(src, /force: true/);
});

test("authorization userErrors must not report ok:true (source contract)", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /app metafieldsSet failed/);
  assert.match(src, /ok: false/);
  assert.match(src, /permanent: isPermanentSnapshotPublishError/);
});

test("stale snapshot protection compares remote revision before write", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /isRevisionNewerOrEqual/);
  assert.match(src, /skipped: true/);
  assert.match(src, /const remoteRev = revisionFromJsonValue\(slots\.app\?\.jsonValue\)/);
  assert.match(src, /const remoteRev = revisionFromJsonValue\(fresh\.app\?\.jsonValue\)/);
  assert.match(src, /isRevisionNewerOrEqual\(revision, revisionFromJsonValue\(slots\.shop\?\.jsonValue\)\)/);
  assert.match(src, /isRevisionNewerOrEqual\(revision, revisionFromJsonValue\(fresh\.shop\?\.jsonValue\)\)/);
});

test("concurrent CAS conflict refreshes compareDigest once", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /appWrite\.conflict/);
  assert.match(src, /fresh\.app\?\.compareDigest/);
  assert.match(src, /stale_local_after_cas/);
});

test("cross-shop formId isolation", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /Cross-shop isolation/);
  assert.match(src, /Form configuration not found for this shop/);
  assert.match(src, /where: \{ id: formIdHint, shop: shopNorm \}/);
});

test("form builder returns sync status and does not claim success on publish failure", () => {
  const src = read("app/routes/app.form-builder.tsx");
  assert.match(src, /storefrontSnapshotPublished: snapshotPublish\.ok === true/);
  assert.match(src, /storefrontSnapshotError/);
  assert.match(src, /storefront sync pending/);
  assert.match(src, /snapPublished === false/);
});

test("Liquid-first uses the current app snapshot before the legacy shop fallback", () => {
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.match(liquid, /shop\.metafields\.approvefy\.storefront_form/);
  assert.match(liquid, /app\.metafields\['\$app:approvefy'\]/);
  assert.ok(liquid.indexOf("app.metafields['$app:approvefy']") < liquid.indexOf("shop.metafields.approvefy.storefront_form"));
  assert.match(liquid, /if snap\.fields == blank and shop/);
});

test("env example lists core companies/markets scopes and optional validation scopes", () => {
  const env = read(".env.example");
  assert.match(env, /read_companies/);
  assert.match(env, /write_companies/);
  assert.match(env, /read_markets/);
  assert.match(env, /read_validations/);
  assert.match(env, /OPTIONAL|optional/i);
  assert.ok(APP_OAUTH_SCOPES.includes("read_companies"));
  assert.ok(APP_OAUTH_SCOPES.includes("read_markets"));
  assert.ok(!APP_OAUTH_SCOPES.includes("read_validations"));
  assert.deepEqual([...OPTIONAL_CHECKOUT_VALIDATION_SCOPES], [
    "read_validations",
    "write_validations",
  ]);
  assert.equal(
    envRequestsCheckoutValidationScopes(
      "read_customers,read_validations,write_validations,write_customers",
    ),
    true,
  );
  assert.equal(envRequestsCheckoutValidationScopes("read_customers,write_customers"), false);
});

test("production toml declares validation scopes as optional; staging requires them", () => {
  const prod = read("shopify.app.toml");
  const staging = read("shopify.app.staging-dev.toml");
  // Validation scopes are on-demand only in production.
  assert.doesNotMatch(prod.match(/^scopes = .*$/m)[0], /_validations/);
  assert.match(prod, /^optional_scopes = \[.*"write_validations".*\]/m);
  assert.match(staging, /read_validations/);
  assert.match(staging, /write_validations/);
});

test("checkout protection UI surfaces missing scopes without bypassing validation", () => {
  const ui = read("app/components/CheckoutProtectionSection.tsx");
  assert.match(ui, /missingScopes/);
  assert.match(ui, /hasRequiredScopes/);
  const lifecycle = read("app/lib/checkout-validation-lifecycle.server.ts");
  assert.match(lifecycle, /REQUIRED_VALIDATION_SCOPES/);
  assert.match(lifecycle, /Missing Shopify scopes|missingScopes/);
  assert.doesNotMatch(lifecycle, /bypass.*validation|skip.*permission/i);
});

test("empty GraphQL body is treated as publish failure not success", () => {
  const src = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(src, /Empty GraphQL response/);
  assert.match(src, /parseGraphqlJson/);
});
