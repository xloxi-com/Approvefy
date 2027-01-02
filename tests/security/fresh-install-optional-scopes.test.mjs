/**
 * Fresh-install authorization and on-demand scopes for Checkout Protection
 * and the customer account menu. Shopify and the database are mocked.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const SHOP = "fresh-store.myshopify.com";

function readTomlScopes(rel) {
  const toml = read(rel);
  return {
    required: toml.match(/^scopes\s*=\s*"([^"]*)"/m)[1].split(","),
    optional: [...(toml.match(/^optional_scopes\s*=\s*\[([^\]]*)\]/m)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]),
  };
}
const PROD = readTomlScopes("shopify.app.toml");
const HOSTED = readTomlScopes("tests/fixtures/shopify-preview/shopify.app.toml");
const LOCAL = readTomlScopes("shopify.app.staging-dev.toml");
const [PREVIEW_ENV, PROD_ENV] = [...read("wrangler.jsonc").matchAll(/"SCOPES": "([^"]*)"/g)].map((m) => m[1]);

const scopes = await loadTsModule("app/lib/optional-feature-scopes.ts");
const appScopes = await loadTsModule("app/lib/app-scopes.server.ts");
const config = await loadTsModule("app/lib/checkout-validation-config.ts");
const plans = await loadTsModule("app/lib/plan-limits.ts");
const menu = await loadTsModule("app/lib/customer-account-menu-integration.ts");
const i18n = await loadTsModule("app/lib/feature-permissions-ui-i18n.ts");
const checkoutI18n = await loadTsModule("app/lib/settings-checkout-ui-i18n.ts");
const sync = await loadTsModule("app/lib/session-scope-sync.server.ts");
const lifecycle = await loadTsModule("app/lib/checkout-validation-lifecycle.server.ts", {
  keepServerModules: ["b2b-persistence.server", "shopify-b2b-capabilities.server", "form-customer-tags.server"],
});
const menuServer = await loadTsModule("app/lib/customer-account-menu-integration.server.ts", {
  stubs: {
    "registration-page.server": "export async function findRegistrationPage() { return globalThis.__page; }",
  },
});

const json = (body) => new Response(JSON.stringify(body));

function createDb(initial) {
  const rows = new Map(initial ? [[SHOP, { shop: SHOP, b2bAccessSettings: initial }]] : []);
  return {
    rows,
    appSettings: {
      findUnique: async ({ where }) => rows.get(where.shop) ?? null,
      upsert: async ({ where, create, update }) => {
        const next = rows.has(where.shop) ? { ...rows.get(where.shop), ...update } : { ...create };
        rows.set(where.shop, structuredClone(next));
        return next;
      },
    },
  };
}

function createShopify(overrides = {}) {
  const fn = { id: "fn-1", title: "Approvefy Checkout Validation", apiType: "cart_checkout_validation", apiVersion: "2026-10" };
  const state = {
    granted: [...PROD.required],
    plus: false,
    accounts: "NEW_CUSTOMER_ACCOUNTS",
    validations: [],
    mutations: 0,
    menus: [{
      id: "menu-1", handle: "customer-account-main-menu", title: "Customer account main menu", isDefault: true,
      items: [
        { id: "i1", title: "Orders", type: "CUSTOMER_ACCOUNT_PAGE", url: "https://shopify.com/1/account/orders", resourceId: "r1", tags: [], items: [] },
        { id: "i2", title: "Sale", type: "COLLECTION", url: "/collections/sale", resourceId: "r2", tags: ["summer"], items: [] },
      ],
    }],
    ...overrides,
  };
  const apply = (v, input) => Object.assign(v, {
    title: input.title ?? v.title,
    enabled: input.enable ?? v.enabled,
    blockOnFailure: input.blockOnFailure ?? v.blockOnFailure,
    metafield: input.metafields ? { id: "mf", value: input.metafields[0].value } : v.metafield,
  });
  const admin = {
    async graphql(q, { variables = {} } = {}) {
      const op = q.match(/(?:query|mutation)\s+(\w+)/)[1];
      if (state.fail?.[op]) return state.fail[op]();
      if (/mutation/.test(q)) state.mutations += 1;
      switch (op) {
        case "ApprovefyCurrentAppScopes":
        case "ApprovefyNavigationAccessScopes":
          return json({ data: { currentAppInstallation: { accessScopes: state.granted.map((handle) => ({ handle })) } } });
        case "ShopB2bCapabilities":
          return json({ data: { shop: { plan: { shopifyPlus: state.plus, publicDisplayName: state.plus ? "Plus" : "Basic" }, customerAccountsV2: { customerAccountsVersion: state.accounts } } } });
        case "ProbeShopB2bCompaniesAccess":
          return json({ data: { companies: { nodes: [] } } });
        case "ApprovefyListValidationFunctions":
          return json({ data: { shopifyFunctions: { nodes: [fn] } } });
        case "ApprovefyListValidations":
          return json({ data: { validations: { nodes: state.validations } } });
        case "ApprovefyValidationCreate": {
          const v = apply({ id: "v1", shopifyFunction: fn }, variables.validation);
          state.validations.push(v);
          return json({ data: { validationCreate: { validation: v, userErrors: [] } } });
        }
        case "ApprovefyValidationUpdate": {
          const v = apply(state.validations.find((x) => x.id === variables.id), variables.validation);
          return json({ data: { validationUpdate: { validation: v, userErrors: [] } } });
        }
        case "ApprovefyCustomerAccountMenus":
          return json({ data: { menus: { nodes: state.menus } } });
        default: {
          const target = state.menus.find((m) => m.id === variables.id);
          target.items = variables.items.map((item, i) => ({ id: `new-${i}`, ...item }));
          return json({ data: { menuUpdate: { menu: target, userErrors: [] } } });
        }
      }
    },
  };
  return { admin, state };
}

function createBridge(state, { declared = PROD, answer = "granted-all" } = {}) {
  const bridge = {
    requests: [],
    query: async () => ({ granted: [...state.granted], required: declared.required, optional: declared.optional }),
    request: async (list) => {
      bridge.requests.push(list);
      if (answer === "throw") throw new Error("modal failed");
      if (answer === "granted-all") state.granted.push(...list);
      return { result: answer };
    },
  };
  return bridge;
}

const view = (r, selectedMode = r.desiredSettings.checkoutProtectionMode) =>
  config.resolveCheckoutProtectionView({
    desiredMode: r.desiredSettings.checkoutProtectionMode,
    selectedMode,
    remote: r.remote,
    hasRequiredScopes: r.scopes.hasRequiredScopes,
    verifiedLive: true,
  });

test("production declares feature scopes as optional and keeps install scopes unchanged", () => {
  assert.deepEqual(PROD.optional, ["write_validations", "write_online_store_navigation"]);
  assert.deepEqual([...PROD.required].sort(), [...appScopes.APP_OAUTH_SCOPES, "unauthenticated_write_customers"].sort());
  assert.deepEqual([...PROD.required].sort(), PROD_ENV.split(",").sort());
  assert.deepEqual([...HOSTED.required].sort(), PREVIEW_ENV.split(",").sort());
  for (const declared of [PROD, HOSTED, LOCAL]) {
    for (const { request } of Object.values(scopes.OPTIONAL_FEATURE_SCOPES)) {
      const all = [...declared.required, ...declared.optional];
      assert.deepEqual(scopes.findMissingScopes(all, request), []);
      // Shopify rejects an optional scope that a required scope already grants.
      for (const s of declared.optional) assert.equal(scopes.hasGrantedScope(declared.required, s), false);
    }
  }
});

test("install setup completes for a fresh store without optional scopes", async () => {
  globalThis.__install = [];
  const rec = (name, ret = "undefined") => `export async function ${name}() { globalThis.__install.push("${name}"); return ${ret}; }`;
  const install = await loadTsModule("app/lib/app-install.server.ts", {
    keepServerModules: ["app-scopes.server"],
    stubs: {
      "default-form-config.server": rec("ensureDefaultCustomerB2BForm"),
      "customer-approval-settings.server": rec("ensureDefaultStorefrontRedirectSettings"),
      "checkout-guard-metafield.server": rec("syncCheckoutGuardMetafield", "{ ok: true }") + "export function checkoutGuardPayloadFromSettings() { return {}; }",
      "checkout-guard-theme.server": rec("syncCheckoutGuardThemeFiles"),
      "theme-app-embed.server": rec("syncAppEmbedCheckoutGuardSettings"),
      "storefront-form-snapshot.server": rec("publishStorefrontFormSnapshotSafe", "{ ok: true }"),
      "db.server": "export default { appSettings: { findUnique: async () => null } };",
      "registration-page.server": rec("ensureRegistrationStorefrontPage", "{}") + "export function invalidateRegistrationPageCache() {}",
      "cache.server": "export const CACHE_TTL = {}; export const getCache = () => undefined; export const setCache = () => {}; export const invalidateCache = () => {}; export const shopKey = (a, b) => a + b;",
      "shop-default-language.server": rec("ensureDefaultLanguageFromShopifyStore"),
    },
  });
  const { admin, state } = createShopify();
  const info = console.info;
  console.info = () => {};
  try {
    await install.runAppInstallSetup(admin, SHOP, "token", PROD.required.join(","));
  } finally {
    console.info = info;
  }
  assert.ok(globalThis.__install.includes("ensureRegistrationStorefrontPage"));
  assert.equal(state.mutations, 0);
  assert.doesNotMatch(read("app/lib/app-install.server.ts") + read("app/shopify.server.ts") + read("app/routes/app.tsx"), /scopes\.request|requestFeatureScopes/);
});

test("grant flow handles missing, declined, stale, required and undeclared scopes", async () => {
  const ctx = { shop: SHOP, clientId: "abc123" };
  const state = { granted: [...PROD.required] };

  assert.deepEqual(await scopes.requestFeatureScopes(createBridge(state, { answer: "declined-all" }), "checkout_validation", ctx), { status: "declined" });
  assert.deepEqual(state.granted, PROD.required);

  assert.deepEqual(await scopes.requestFeatureScopes(createBridge(state, { answer: "throw" }), "checkout_validation", ctx), {
    status: "redirect",
    url: "https://admin.shopify.com/store/fresh-store/oauth/install?client_id=abc123&optional_scopes=write_validations",
  });
  assert.deepEqual(await scopes.requestFeatureScopes(createBridge(state, { declared: { required: PROD.required, optional: [] } }), "checkout_validation", ctx), { status: "unavailable" });
  assert.deepEqual(await scopes.requestFeatureScopes(createBridge(state, { declared: HOSTED }), "checkout_validation", ctx), {
    status: "redirect",
    url: "https://admin.shopify.com/store/fresh-store/oauth/install?client_id=abc123",
  });
  assert.deepEqual(await scopes.requestFeatureScopes(null, "checkout_validation", ctx), { status: "unavailable" });

  const bridge = createBridge(state);
  assert.deepEqual(await scopes.requestFeatureScopes(bridge, "checkout_validation", ctx), { status: "granted" });
  // A stale screen asking again does not prompt twice.
  assert.deepEqual(await scopes.requestFeatureScopes(bridge, "checkout_validation", ctx), { status: "granted" });
  assert.deepEqual(bridge.requests, [["write_validations"]]);
  assert.equal(scopes.buildScopeAuthorizationUrl("evil.com/x", "abc"), null);
});

test("stored session scopes follow live grants and revocations only for feature scopes", async () => {
  const writes = [];
  const db = { session: { updateMany: async (args) => (writes.push(args), { count: 1 }) } };
  const session = { id: `offline_${SHOP}`, shop: SHOP, scope: "write_customers,unauthenticated_write_customers" };
  assert.equal(await sync.syncSessionFeatureScopes(session, ["write_customers"], db), false);
  assert.equal(await sync.syncSessionFeatureScopes(session, [], db), false);
  assert.equal(await sync.syncSessionFeatureScopes(session, ["write_customers", "read_validations", "write_validations"], db), true);
  assert.equal(writes[0].data.scope, "write_customers,unauthenticated_write_customers,read_validations,write_validations");
  assert.deepEqual(writes[0].where, { id: session.id, shop: SHOP });
  assert.equal(scopes.reconcileSessionFeatureScopes(writes[0].data.scope, ["write_validations"]), null);
  assert.equal(scopes.reconcileSessionFeatureScopes(writes[0].data.scope, ["write_customers"]), session.scope);
});

test("fresh store sees a neutral Off status and is asked for permission only on use", async () => {
  const db = createDb({ checkoutProtectionMode: "off", checkoutValidationRemote: { activationStatus: "missing_permission", remoteEnabled: false, lastError: "Missing required Shopify scopes" } });
  assert.deepEqual(
    config.resolveCheckoutProtectionView({ desiredMode: "off", selectedMode: "off", remote: db.rows.get(SHOP).b2bAccessSettings.checkoutValidationRemote, hasRequiredScopes: false, verifiedLive: false }),
    { status: "inactive", showPermissionRequest: false },
  );
  const { admin, state } = createShopify();
  const fresh = await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db });
  assert.equal(fresh.remote.activationStatus, "not_configured");
  assert.equal(fresh.remote.lastError, null);
  assert.deepEqual(view(fresh), { status: "inactive", showPermissionRequest: false });
  assert.deepEqual(view(fresh, "legacy_tag"), { status: "inactive", showPermissionRequest: true });
  assert.equal(fresh.eligibility.nativeValidationCompatibility, "supported");
  assert.equal(fresh.eligibility.legacyTagAvailableWithScopes, true);
  assert.equal(fresh.eligibility.strictB2bAvailableWithScopes, false);
  assert.ok(fresh.eligibility.strictB2bCapabilityBlockers.every((b) => !b.includes("validations")));

  const clean = createDb();
  const refused = await lifecycle.syncCheckoutValidationConfiguration(admin, SHOP, { mode: "legacy_tag" }, { db: clean });
  assert.equal(refused.errorCode, "MISSING_VALIDATION_SCOPES");
  assert.equal(clean.rows.get(SHOP).b2bAccessSettings.checkoutValidationRemote, null);
  assert.equal(state.mutations, 0);
});

test("granted, revoked and re-granted checkout permissions", async () => {
  const db = createDb();
  const { admin, state } = createShopify();
  await scopes.requestFeatureScopes(createBridge(state), "checkout_validation");
  const on = await lifecycle.syncCheckoutValidationConfiguration(admin, SHOP, { mode: "legacy_tag" }, { db });
  assert.equal(on.activationStatus, "active_verified");
  const before = state.mutations;
  assert.equal(view(await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db, persistSnapshot: true })).status, "active");
  assert.equal(state.mutations, before);

  state.granted = [...PROD.required];
  for (let i = 0; i < 2; i++) {
    const revoked = await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db, persistSnapshot: true });
    assert.equal(revoked.remote.activationStatus, "missing_permission");
    assert.equal(revoked.remote.unverifiedRemoteRule, true);
    assert.deepEqual(view(revoked), { status: "permission", showPermissionRequest: true });
  }
  const off = await lifecycle.disableCheckoutValidation(admin, SHOP, { db });
  assert.equal(off.ok, false);
  assert.equal(off.desiredSettings.checkoutProtectionMode, "legacy_tag");

  state.granted.push("write_validations");
  assert.equal(view(await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db })).status, "active");
  assert.equal(state.mutations, before);
  assert.equal((await lifecycle.disableCheckoutValidation(admin, SHOP, { db })).ok, true);
  assert.equal(state.validations[0].enabled, false);
});

test("failed lookups and Shopify plan rejections never report active", async () => {
  const db = createDb();
  const { admin, state } = createShopify({ granted: [...PROD.required, "write_validations"] });
  state.fail = { ApprovefyValidationCreate: () => json({ data: { validationCreate: { validation: null, userErrors: [{ message: "Shop must be on a Shopify Plus plan", code: "CUSTOM_APP_FUNCTION_NOT_ELIGIBLE" }] } } }) };
  const rejected = await lifecycle.syncCheckoutValidationConfiguration(admin, SHOP, { mode: "legacy_tag" }, { db });
  assert.equal(rejected.activationStatus, "unsupported_merchant_config");
  assert.equal(rejected.errorCode, "SHOPIFY_PLAN_NOT_ELIGIBLE");

  state.fail = {};
  const on = await lifecycle.syncCheckoutValidationConfiguration(admin, SHOP, { mode: "legacy_tag" }, { db });
  assert.equal(config.resolveCheckoutProtectionView({ desiredMode: "legacy_tag", selectedMode: "legacy_tag", remote: on.remote, hasRequiredScopes: true, verifiedLive: false }).status, "error");

  state.fail = { ApprovefyCurrentAppScopes: () => { throw new Error("503 unavailable"); } };
  const down = await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db });
  assert.equal(down.scopes.checkFailed, true);
  assert.equal(down.remote.activationStatus, "activation_failed");
  assert.equal((await lifecycle.syncCheckoutValidationConfiguration(admin, SHOP, { mode: "legacy_tag" }, { db })).errorCode, "SCOPE_CHECK_FAILED");

  state.fail = { ApprovefyListValidations: () => { throw new Error("Access denied for validations field. Required access: `read_validations` access scope."); } };
  assert.equal((await lifecycle.inspectCheckoutValidationReadiness(admin, SHOP, { db })).remote.activationStatus, "missing_permission");
});

test("Shopify plan compatibility and Approvefy entitlements are evaluated separately", () => {
  const compat = config.evaluateNativeValidationCompatibility;
  assert.equal(compat({ distribution: "public", shopifyPlus: false, planDisplayName: "Basic" }), "supported");
  assert.equal(compat({ distribution: "custom", shopifyPlus: false, planDisplayName: "Basic" }), "requires_shopify_plus");
  assert.equal(compat({ distribution: "custom", shopifyPlus: true, planDisplayName: "Plus" }), "supported");
  assert.equal(compat({ distribution: "public", shopifyPlus: false, planDisplayName: null }), "unknown");
  for (const plan of ["basic", "standard", "premium"]) {
    for (const mode of ["off", "legacy_tag", "strict_b2b"]) assert.equal(plans.planAllowsCheckoutProtection(plan, mode), true);
  }
  assert.equal(plans.planAllowsCheckoutProtection("none", "legacy_tag"), false);
  assert.equal(plans.planAllowsCheckoutProtection("none", "off"), true);
  assert.match(read("app/routes/app.settings.tsx"), /planAllowsCheckoutProtection\(merchantPlan, mode\)/);
});

test("navigation: grant, add once, preserve items, remove", async () => {
  globalThis.__page = { id: "gid://shopify/Page/9", isPublished: true };
  const { admin, state } = createShopify();
  const opts = { shop: SHOP, customerAccountsVersion: "new", registrationPath: "/pages/customer-registration" };
  const add = { ...opts, confirmed: true, registerLabel: "Register" };

  assert.equal((await menuServer.inspectCustomerAccountMenuIntegration(admin, opts)).status, "missing_scopes");
  assert.equal((await menuServer.addRegisterLinkToCustomerAccountMenu(admin, add)).status, "missing_scopes");
  assert.equal(state.mutations, 0);

  await scopes.requestFeatureScopes(createBridge(state), "online_store_navigation");
  const ready = await menuServer.inspectCustomerAccountMenuIntegration(admin, opts);
  assert.equal(ready.status, "register_link_missing");
  assert.equal(ready.hasNavigationScopes, true);

  const first = await menuServer.addRegisterLinkToCustomerAccountMenu(admin, { ...add, expectedFingerprint: ready.selectedMenu.fingerprint });
  assert.equal(first.status, "added");
  assert.equal((await menuServer.addRegisterLinkToCustomerAccountMenu(admin, add)).status, "already_present");
  assert.equal(state.mutations, 1);
  assert.deepEqual(state.menus[0].items.map((i) => i.title), ["Orders", "Sale", "Register"]);
  assert.deepEqual(state.menus[0].items[1].tags, ["summer"]);

  // Removal stays possible when the page is unpublished.
  globalThis.__page.isPublished = false;
  const unpublished = await menuServer.inspectCustomerAccountMenuIntegration(admin, opts);
  assert.equal(unpublished.selectedMenu.hasRegisterLink, true);
  assert.equal((await menuServer.removeRegisterLinkFromCustomerAccountMenu(admin, add)).status, "removed");
  assert.deepEqual(state.menus[0].items.map((i) => i.id), ["i1", "i2"]);

  state.fail = { ApprovefyCustomerAccountMenus: () => { throw new Error("Access denied for menus field."); } };
  globalThis.__page.isPublished = true;
  assert.equal((await menuServer.inspectCustomerAccountMenuIntegration(admin, opts)).status, "missing_scopes");
  state.fail = { ApprovefyNavigationAccessScopes: () => { throw new Error("timeout"); } };
  const down = await menuServer.inspectCustomerAccountMenuIntegration(admin, opts);
  assert.equal(down.status, "error");
  assert.deepEqual(down.missingScopes, []);
});

test("navigation: Classic accounts are not asked for permission", async () => {
  globalThis.__page = { id: "gid://shopify/Page/9", isPublished: true };
  const { admin, state } = createShopify();
  const opts = { shop: SHOP, customerAccountsVersion: "classic" };
  const res = await menuServer.inspectCustomerAccountMenuIntegration(admin, opts);
  assert.equal(res.status, "unsupported_accounts");
  assert.deepEqual(res.missingScopes, []);
  assert.ok(res.manualSetupSteps.length > 0);
  state.granted.push("write_online_store_navigation");
  const add = await menuServer.addRegisterLinkToCustomerAccountMenu(admin, { ...opts, confirmed: true, registerLabel: "Register" });
  assert.equal(add.status, "unsupported_accounts");
  assert.equal(state.mutations, 0);
});

test("navigation helpers never match or drop unrelated links", () => {
  assert.equal(menu.pathsMatchRegistration("/", "/pages/customer-registration"), false);
  assert.equal(menu.pathsMatchRegistration("/pages/customer-registration?ref=1", "/pages/customer-registration"), true);
  const out = menu.removeRegisterLinksFromItems(
    [{ id: "a", title: "Register", type: "HTTP", url: "/pages/r", items: [{ id: "b", title: "Help", type: "HTTP", url: "/pages/help" }] }],
    "/pages/r",
  );
  assert.deepEqual(out.items.map((i) => i.id), ["b"]);
});

test("new copy is translated and permissions are requested only on click", () => {
  const en = i18n.getFeaturePermissionsUiStrings("en");
  assert.equal(checkoutI18n.getSettingsCheckoutUiStrings("en").statusInactive, "Not enabled");
  for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const pack = i18n.getFeaturePermissionsUiStrings(lang);
    for (const key of Object.keys(en)) assert.ok(pack[key] && pack[key] !== en[key], `${lang}.${key}`);
  }
  const grant = read("app/components/GrantFeaturePermissions.tsx");
  assert.doesNotMatch(grant, /useEffect/);
  assert.match(grant, /onClick=\{handleGrant\}/);
  for (const file of ["CheckoutProtectionSection", "StoreSettingsPanel"]) {
    assert.match(read(`app/components/${file}.tsx`), /<GrantFeaturePermissions/);
  }
});
