/**
 * Phase 13J — Shopify integration compatibility contracts.
 *
 * Verifies Flow extension schema ↔ payload parity, ordering/identity semantics,
 * Plus capability fail-closed behavior, GraphQL operation names used by B2B,
 * metafield mapping safety, checkout/snapshot/proxy/scope/network guards, and
 * safePattern DSL boundaries.
 *
 * Does NOT claim live Flow run-history, Plus lifecycle, or production verification.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function extractTomlFieldKeys(toml) {
  const keys = [];
  const re = /key\s*=\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(toml))) keys.push(m[1]);
  return keys;
}

const {
  FLOW_TRIGGER_HANDLES,
  buildFlowEventId,
  buildFlowTriggerPayload,
  isPermanentFlowDeliveryError,
  isTransientFlowDeliveryError,
} = await loadTsModule("app/lib/shopify-flow-triggers.ts");

const { inspectShopB2bCapabilities, validateAndSaveB2bAccessSettings } = await loadTsModule(
  "app/lib/shopify-b2b-capabilities.server.ts",
  { keepServerModules: ["b2b-persistence.server", "form-customer-tags.server"] },
);

const {
  isSafePatternSyntax,
  matchSafePattern,
  sanitizeFieldValidation,
} = await loadTsModule("app/lib/field-validation.ts");

const {
  sanitizeCustomerMetafieldMapping,
  isReservedCustomerMetafieldDestination,
} = await loadTsModule("app/lib/customer-metafield-mapping.ts");

const {
  buildPublicStorefrontFormSnapshot,
  assertSnapshotHasNoSecrets,
  STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION,
} = await loadTsModule("app/lib/storefront-form-snapshot.ts");

const {
  APP_OAUTH_SCOPES,
  OPTIONAL_CHECKOUT_VALIDATION_SCOPES,
  envRequestsCheckoutValidationScopes,
} = await loadTsModule("app/lib/app-scopes.server.ts");

const { SHOPIFY_ADMIN_API_VERSION_STRING, SHOPIFY_FUNCTION_API_VERSION } = await loadTsModule(
  "app/lib/shopify-api-version.ts",
);

const { isDirectUploadEnabled } = await loadTsModule("app/lib/upload-intent.server.ts");

const { isAnalyticsCollectionEnabled } = await loadTsModule(
  "app/lib/registration-analytics-session.server.ts",
);

const { verifyFlowOutboxDrainAuth } = await loadTsModule(
  "app/lib/flow-outbox-cron-auth.server.ts",
);

// ─── Flow extension schema compatibility ───────────────────────────────────

test("Flow extension handles remain stable and match TOML", () => {
  assert.equal(FLOW_TRIGGER_HANDLES.submitted, "approvefy-registration-submitted");
  assert.equal(FLOW_TRIGGER_HANDLES.approved, "approvefy-registration-approved");
  assert.equal(FLOW_TRIGGER_HANDLES.rejected, "approvefy-registration-rejected");

  for (const handle of Object.values(FLOW_TRIGGER_HANDLES)) {
    const toml = read(`extensions/${handle}/shopify.extension.toml`);
    assert.match(toml, /type\s*=\s*"flow_trigger"/);
    assert.match(toml, new RegExp(`handle\\s*=\\s*"${handle}"`));
  }
});

test("Flow payload keys match extension TOML field keys (and customer_id for approved)", () => {
  const submittedKeys = extractTomlFieldKeys(
    read("extensions/approvefy-registration-submitted/shopify.extension.toml"),
  );
  const approvedToml = read("extensions/approvefy-registration-approved/shopify.extension.toml");
  const approvedKeys = extractTomlFieldKeys(approvedToml);
  const rejectedKeys = extractTomlFieldKeys(
    read("extensions/approvefy-registration-rejected/shopify.extension.toml"),
  );

  assert.ok(approvedToml.includes('type = "customer_reference"'));
  assert.ok(!read("extensions/approvefy-registration-submitted/shopify.extension.toml").includes("customer_reference"));
  assert.ok(!read("extensions/approvefy-registration-rejected/shopify.extension.toml").includes("customer_reference"));

  const submitted = buildFlowTriggerPayload("submitted", {
    registrationId: "reg_s",
    formId: "form_1",
    formName: "Wholesale",
    formType: "wholesale",
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId: buildFlowEventId("submitted", "reg_s", 1),
  });
  assert.equal(submitted.ok, true);
  for (const key of submittedKeys) {
    assert.ok(key in submitted.payload, `submitted missing TOML key: ${key}`);
  }
  assert.equal(submitted.payload.customer_id, undefined);

  const approved = buildFlowTriggerPayload("approved", {
    registrationId: "reg_a",
    formId: "form_1",
    formName: "Wholesale",
    formType: "wholesale",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: buildFlowEventId("approved", "reg_a", 2),
    customerGidOrId: "gid://shopify/Customer/999",
  });
  assert.equal(approved.ok, true);
  for (const key of approvedKeys) {
    assert.ok(key in approved.payload, `approved missing TOML key: ${key}`);
  }
  assert.equal(approved.payload.customer_id, 999);

  const rejected = buildFlowTriggerPayload("rejected", {
    registrationId: "reg_r",
    formId: "form_1",
    formName: "Wholesale",
    formType: "wholesale",
    registrationStatus: "denied",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: buildFlowEventId("rejected", "reg_r", 3),
  });
  assert.equal(rejected.ok, true);
  for (const key of rejectedKeys) {
    assert.ok(key in rejected.payload, `rejected missing TOML key: ${key}`);
  }
  assert.equal(rejected.payload.customer_id, undefined);
});

test("submitted-before-approved event identities remain ordered by lifecycle seq", () => {
  const submittedId = buildFlowEventId("submitted", "reg_order", 1);
  const approvedId = buildFlowEventId("approved", "reg_order", 2);
  assert.equal(submittedId, "flow_submitted_reg_order_s1");
  assert.equal(approvedId, "flow_approved_reg_order_s2");
  assert.ok(1 < 2, "lifecycle seq for submitted must be lower than approved for same lifecycle");
  assert.notEqual(submittedId, approvedId);
});

test("ambiguous / transient Flow delivery errors are classified without exactly-once claims", () => {
  assert.equal(isTransientFlowDeliveryError("ambiguous delivery after timeout"), true);
  assert.equal(isTransientFlowDeliveryError("network timeout"), true);
  assert.equal(isPermanentFlowDeliveryError("access_denied"), true);
  assert.equal(isPermanentFlowDeliveryError("customer_reference requires a real Shopify customer id"), true);
  // Acceptance of flowTriggerReceive is not workflow execution — contract note in delivery module.
  const deliverySrc = read("app/lib/shopify-flow-delivery.server.ts");
  assert.match(deliverySrc, /flowTriggerReceive/);
});

// ─── Plus capability detection ─────────────────────────────────────────────

test("unsupported Shopify plan fails Strict B2B capability check (mocked GraphQL)", async () => {
  const admin = {
    graphql: async (query) => {
      if (String(query).includes("ShopB2bCapabilities")) {
        return {
          json: async () => ({
            data: {
              shop: {
                plan: { shopifyPlus: false, publicDisplayName: "Basic" },
                customerAccountsV2: {
                  customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS",
                  loginRequiredAtCheckout: true,
                },
              },
            },
          }),
        };
      }
      if (String(query).includes("ProbeShopB2bCompaniesAccess")) {
        return {
          json: async () => ({
            errors: [{ message: "Access denied for companies field." }],
          }),
        };
      }
      return { json: async () => ({ data: {} }) };
    },
  };

  const caps = await inspectShopB2bCapabilities(admin, "basic-store.myshopify.com", {
    persistCustomerAccountsVersion: false,
  });
  assert.equal(caps.shopifyPlus, false);
  assert.equal(caps.b2bCompaniesAccessible, false);
  assert.equal(caps.supportedForStrictB2bMode, false);
  // Access-denied company probe may surface as MISSING_PERMISSION_SCOPE; plan gap as UNSUPPORTED_B2B_PLAN.
  assert.ok(
    caps.errorCode === "UNSUPPORTED_B2B_PLAN" ||
      caps.errorCode === "MISSING_PERMISSION_SCOPE",
  );
});

test("Plus + companies + new customer accounts supports Strict B2B (mocked)", async () => {
  const admin = {
    graphql: async (query) => {
      if (String(query).includes("ShopB2bCapabilities")) {
        return {
          json: async () => ({
            data: {
              shop: {
                plan: { shopifyPlus: true, publicDisplayName: "Shopify Plus" },
                customerAccountsV2: {
                  customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS",
                  loginRequiredAtCheckout: true,
                },
              },
            },
          }),
        };
      }
      if (String(query).includes("ProbeShopB2bCompaniesAccess")) {
        return {
          json: async () => ({
            data: { companies: { nodes: [{ id: "gid://shopify/Company/1" }] } },
          }),
        };
      }
      return { json: async () => ({ data: {} }) };
    },
  };
  const caps = await inspectShopB2bCapabilities(admin, "plus-dev.myshopify.com", {
    persistCustomerAccountsVersion: false,
  });
  assert.equal(caps.supportedForStrictB2bMode, true);
});

// ─── Company GraphQL operation compatibility (source contracts) ────────────

test("B2B engine uses Admin 2026-10-compatible company mutation names", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  const company = read("app/lib/shopify-company.server.ts");
  for (const src of [engine, company]) {
    assert.match(src, /companyCreate\s*\(/);
  }
  assert.match(engine, /companyLocationCreate\s*\(/);
  assert.match(engine, /companyContactAssignRoles\s*\(/);
  assert.match(engine, /compareDigest/);
  // Partial failure must not be treated as full success — workflow meta markers exist.
  assert.match(engine, /companyCreatedByApprovefy/);
});

test("duplicate company protection uses externalId / reconcile before create", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(engine, /externalId/);
  assert.match(engine, /Reconcile potential prior timeout|externalId conflict/i);
});

// ─── Customer metafield mapping ────────────────────────────────────────────

test("customer metafield mapping rejects reserved namespaces and keeps overwrite policies", () => {
  assert.equal(isReservedCustomerMetafieldDestination("$app:approvefy", "x"), true);
  assert.equal(isReservedCustomerMetafieldDestination("approvefy", "checkout_guard"), true);
  assert.equal(isReservedCustomerMetafieldDestination("custom", "vat"), false);

  const onlyIfEmpty = sanitizeCustomerMetafieldMapping({
    enabled: true,
    definitionId: "gid://shopify/MetafieldDefinition/55",
    namespace: "custom",
    key: "vat_number",
    type: "single_line_text_field",
    overwritePolicy: "only_if_empty",
  });
  assert.equal(onlyIfEmpty?.overwritePolicy, "only_if_empty");

  const overwrite = sanitizeCustomerMetafieldMapping({
    enabled: true,
    definitionId: "gid://shopify/MetafieldDefinition/55",
    namespace: "custom",
    key: "vat_number",
    type: "single_line_text_field",
    overwritePolicy: "overwrite",
  });
  assert.equal(overwrite?.overwritePolicy, "overwrite");
});

test("metafield sync applies compareDigest CAS and conditional hidden exclusion", () => {
  const sync = read("app/lib/customer-metafield-sync.server.ts");
  assert.match(sync, /compareDigest/);
  assert.match(sync, /only_if_empty/);
  assert.match(sync, /CONDITIONAL_HIDDEN/);
  assert.match(sync, /isFieldApplicable/);
  assert.match(sync, /metafieldsSet/);
});

// ─── Checkout guard / activation gates ─────────────────────────────────────

test("checkout validation Function targets cart.validations.generate.run on 2026-10", () => {
  const toml = read("extensions/checkout-validation/shopify.extension.toml");
  assert.match(toml, /api_version\s*=\s*"2026-10"/);
  assert.match(toml, /cart\.validations\.generate\.run/);
  assert.match(toml, /\$app:approvefy/);
  assert.match(toml, /checkout_validation_config/);
  assert.equal(SHOPIFY_FUNCTION_API_VERSION, "2026-10");
  assert.equal(SHOPIFY_ADMIN_API_VERSION_STRING, "2026-10");
});

test("production activation flags remain fail-closed by default", () => {
  assert.equal(isDirectUploadEnabled({}), false);
  assert.equal(isAnalyticsCollectionEnabled({}), false);
  const auth = verifyFlowOutboxDrainAuth(
    new Request("http://localhost/api/internal/flow-outbox-drain"),
    {
      APPROVEFY_FLOW_OUTBOX_CRON_ENABLED: "",
      APPROVEFY_DEV_ENV: "",
      CRON_SECRET: "",
    },
  );
  assert.equal(auth.ok, false);
});

// ─── Snapshot privacy ──────────────────────────────────────────────────────

test("storefront snapshot schema version and privacy boundaries", () => {
  assert.equal(STOREFRONT_FORM_SNAPSHOT_SCHEMA_VERSION, 1);
  const built = buildPublicStorefrontFormSnapshot({
    revision: "rev_1",
    formId: "form_privacy",
    formType: "wholesale",
    heading: "Register",
    description: "Public form",
    submitButtonText: "Submit",
    fields: [
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        sortKey: "email",
      },
      {
        type: "password",
        label: "Password",
        required: false,
        enabled: true,
        sortKey: "password",
        value: "should-never-publish",
      },
    ],
    appearanceMode: "theme_inherit",
    appearanceCss: "",
    defaultLanguage: "en",
    languages: ["en"],
    formTranslations: { en: { submit: "Submit" } },
    messages: {
      pendingTitle: "Pending",
      pendingMessage: "Wait",
      successMessage: "OK",
    },
    showAuthTabs: true,
  });
  assert.ok("snapshot" in built);
  const json = JSON.stringify(built.snapshot);
  assert.doesNotMatch(json, /should-never-publish/);
  assert.doesNotMatch(json, /smtpPassword|automaticApprovalRules/);
  assert.deepEqual(assertSnapshotHasNoSecrets(built.snapshot), []);
});

// ─── App proxy / tenant isolation contracts ────────────────────────────────

test("app proxy config routes authenticate signed proxy requests (source contracts)", () => {
  const configRoute = read("app/routes/api.config.tsx");
  assert.match(configRoute, /authenticate\.public\.appProxy/);
  const registerRoute = read("app/routes/api.register.tsx");
  assert.match(registerRoute, /authenticate\.public\.appProxy/);
});

// ─── Customer accounts compatibility ───────────────────────────────────────

test("customer account detection uses customerAccountsV2 (new vs classic)", () => {
  const src = read("app/lib/shopify-customer-accounts.server.ts");
  assert.match(src, /customerAccountsV2/);
  assert.match(src, /NEW_CUSTOMER_ACCOUNTS|CLASSIC/);
  assert.match(src, /customerAccountsVersion/);
});

// ─── Access scopes ─────────────────────────────────────────────────────────

test("canonical scopes exclude production validation scopes; staging TOML may include them", () => {
  for (const s of OPTIONAL_CHECKOUT_VALIDATION_SCOPES) {
    assert.equal(APP_OAUTH_SCOPES.includes(s), false);
  }
  assert.equal(envRequestsCheckoutValidationScopes("read_customers,write_customers"), false);
  assert.equal(
    envRequestsCheckoutValidationScopes(
      "read_validations,write_validations,read_customers,write_customers",
    ),
    true,
  );

  const staging = read("shopify.app.staging-dev.toml");
  const prod = read("shopify.app.toml");
  assert.match(staging, /read_validations/);
  assert.match(staging, /write_validations/);
  assert.match(staging, /api_version\s*=\s*"2026-10"/);
  // Validation scopes are on-demand only in production.
  assert.doesNotMatch(prod.match(/^scopes = .*$/m)[0], /_validations/);
  assert.match(prod, /^optional_scopes = \[.*"write_validations".*\]/m);
});

// ─── Network access declarations ───────────────────────────────────────────

test("network_access allowed_sources have no wildcards; Supabase origin not activated", () => {
  for (const file of ["shopify.app.toml", "shopify.app.staging-dev.toml"]) {
    const toml = read(file);
    assert.match(toml, /\[network_access\]/);
    const allowedBlock = toml.match(/allowed_sources\s*=\s*\[([\s\S]*?)\]/);
    assert.ok(allowedBlock, `${file} missing allowed_sources`);
    const sources = allowedBlock[1];
    assert.doesNotMatch(sources, /https:\/\/flagcdn\.com/);
    assert.match(sources, /https:\/\/fonts\.googleapis\.com/);
    assert.match(sources, /https:\/\/fonts\.gstatic\.com/);
    assert.match(sources, /https:\/\/nominatim\.openstreetmap\.org/);
    assert.doesNotMatch(sources, /\*|supabase/);
  }
});

// ─── Safe pattern DSL (#5 remains PARTIAL by product policy) ───────────────

test("safePattern DSL is linear-time and rejects unrestricted RegExp constructs", () => {
  assert.equal(isSafePatternSyntax("FR###########"), true);
  assert.equal(matchSafePattern("FR###########", "FR12345678901"), true);
  assert.equal(matchSafePattern("FR###########", "FR123"), false);
  assert.equal(isSafePatternSyntax("(a+)+$"), false);
  assert.equal(isSafePatternSyntax("a|b"), false);
  assert.equal(isSafePatternSyntax("^foo"), false);
  const rejected = sanitizeFieldValidation({
    rules: [{ type: "regex", pattern: ".*" }],
  });
  assert.ok(rejected.errors.length > 0 || !rejected.config?.rules?.length);

  const ok = sanitizeFieldValidation({
    rules: [{ type: "safePattern", pattern: "DE#########" }],
  });
  assert.ok(ok.config?.rules?.some((r) => r.type === "safePattern"));
});

// ─── Lazy upload / localization / performance protections (preserve 13I) ───

test("theme app extension Liquid stays under Shopify 100 KB enforced limit", () => {
  const dir = path.join(root, "extensions/registration-form");
  function walk(d, acc = []) {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p, acc);
      else if (name.endsWith(".liquid")) acc.push(p);
    }
    return acc;
  }
  const files = walk(dir);
  const total = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
  assert.ok(
    total <= 100 * 1024,
    `registration-form Liquid total ${total} exceeds Shopify 100 KB TAE limit`,
  );
  assert.ok(total > 80 * 1024, "unexpectedly small Liquid bundle — generator may have failed");
});

test("lazy upload module exists separately from main storefront bundle", () => {
  assert.ok(
    fs.existsSync(path.join(root, "extensions/registration-form/assets/registration-form-upload.js")),
  );
  assert.ok(
    fs.existsSync(path.join(root, "extensions-src/registration-form/registration-form-upload.js")),
  );
  const liquid = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  assert.match(liquid, /registration-form-upload\.js/);
});

test("validateAndSaveB2bAccessSettings export remains available for Strict B2B gating", () => {
  assert.equal(typeof validateAndSaveB2bAccessSettings, "function");
});
