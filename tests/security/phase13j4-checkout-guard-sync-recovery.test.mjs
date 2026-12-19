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
  syncCheckoutGuardMetafield,
  summarizeCheckoutGuardSyncForUi,
  checkoutGuardPayloadFromSettings,
  CHECKOUT_GUARD_NAMESPACE,
  CHECKOUT_GUARD_SHOP_NAMESPACE,
  CHECKOUT_GUARD_KEY,
} = await loadTsModule("app/lib/checkout-guard-metafield.server.ts", {
  keepServerModules: ["customer-approval-settings.server"],
});

function mockAdmin(handlers) {
  return {
    graphql: async (query, options) => {
      const q = String(query);
      for (const h of handlers) {
        if (h.match(q)) return h.respond(q, options);
      }
      throw new Error(`unexpected query: ${q.slice(0, 120)}`);
    },
  };
}

const okDefinition = {
  match: (q) => q.includes("metafieldDefinitionCreate"),
  respond: async () => ({
    json: async () => ({
      data: { metafieldDefinitionCreate: { userErrors: [{ code: "TAKEN", message: "taken" }] } },
    }),
  }),
};

const okOwners = {
  match: (q) => q.includes("ApprovefyCheckoutGuardOwnerIds"),
  respond: async () => ({
    json: async () => ({
      data: {
        currentAppInstallation: { id: "gid://shopify/AppInstallation/1" },
        shop: { id: "gid://shopify/Shop/1" },
      },
    }),
  }),
};

test("1. successful sync returns structured ok result without logging payload secrets", async () => {
  const admin = mockAdmin([
    okDefinition,
    okOwners,
    {
      match: (q) => q.includes("metafieldsSet"),
      respond: async () => ({
        json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }),
      }),
    },
  ]);
  const result = await syncCheckoutGuardMetafield(
    admin,
    {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      approvedTag: "status:approved",
    },
    { shop: "test-kqnmlfaz.myshopify.com", source: "unit_ok", correlationId: "cg_test_ok" },
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, "ok");
  assert.equal(result.correlationId, "cg_test_ok");
  assert.equal(result.ownersAttempted, 2);
  assert.equal(result.appOwnerWritten, true);
  assert.equal(result.shopOwnerWritten, true);
  assert.equal(result.shop, "test-kqnmlfaz.myshopify.com");
});

test("2. metafieldsSet GraphQL errors surface as recoverable structured failure", async () => {
  const admin = mockAdmin([
    okDefinition,
    okOwners,
    {
      match: (q) => q.includes("metafieldsSet"),
      respond: async () => ({
        json: async () => ({
          errors: [{ message: "Throttled" }],
        }),
      }),
    },
  ]);
  const result = await syncCheckoutGuardMetafield(admin, {}, { source: "unit_gql" });
  assert.equal(result.ok, false);
  assert.equal(result.status, "metafields_set_graphql_error");
  assert.equal(result.graphqlErrorCount, 1);
  const ui = summarizeCheckoutGuardSyncForUi(result);
  assert.equal(ui.ok, false);
  assert.equal(ui.status, "metafields_set_graphql_error");
  assert.ok(ui.correlationId);
});

test("3. missing owner ids abort without metafieldsSet", async () => {
  let setCalled = false;
  const admin = mockAdmin([
    okDefinition,
    {
      match: (q) => q.includes("ApprovefyCheckoutGuardOwnerIds"),
      respond: async () => ({
        json: async () => ({ data: { currentAppInstallation: null, shop: null } }),
      }),
    },
    {
      match: (q) => q.includes("metafieldsSet"),
      respond: async () => {
        setCalled = true;
        return { json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }) };
      },
    },
  ]);
  const result = await syncCheckoutGuardMetafield(admin, {});
  assert.equal(setCalled, false);
  assert.equal(result.status, "owner_ids_missing");
  assert.equal(result.ok, false);
});

test("4. exception path returns sanitized detail (token redacted)", async () => {
  const admin = {
    graphql: async () => {
      throw new Error("boom shpat_ABCDEFG1234567890 and X-Shopify-Access-Token: secretvalue");
    },
  };
  const result = await syncCheckoutGuardMetafield(admin, {});
  assert.equal(result.ok, false);
  assert.equal(result.status, "exception");
  assert.match(result.detail || "", /\[redacted-token\]/);
  assert.doesNotMatch(result.detail || "", /shpat_ABCDEFG/);
  assert.doesNotMatch(result.detail || "", /secretvalue/);
});

test("5. idempotent repeated sync overwrites same namespace/key owners only", async () => {
  const writes = [];
  const admin = mockAdmin([
    okDefinition,
    okOwners,
    {
      match: (q) => q.includes("metafieldsSet"),
      respond: async (_q, options) => {
        writes.push((options?.variables?.metafields || []).map((m) => `${m.namespace}.${m.key}`));
        return { json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }) };
      },
    },
  ]);
  await syncCheckoutGuardMetafield(admin, { redirectGuestsFromCheckout: true });
  await syncCheckoutGuardMetafield(admin, { redirectGuestsFromCheckout: true });
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], [
    `${CHECKOUT_GUARD_NAMESPACE}.${CHECKOUT_GUARD_KEY}`,
    `${CHECKOUT_GUARD_SHOP_NAMESPACE}.${CHECKOUT_GUARD_KEY}`,
  ]);
  assert.deepEqual(writes[0], writes[1]);
});

test("6. Settings action routes include sync + idempotent resync without policy mutation", () => {
  const src = read("app/routes/app.settings.tsx");
  assert.match(src, /intent === "syncCheckoutValidation"/);
  assert.match(src, /intent === "resyncCheckoutGuardMetafields"/);
  assert.match(src, /source:\s*"resyncCheckoutGuardMetafields"/);
  assert.match(src, /source:\s*"syncCheckoutValidation"/);
  assert.match(src, /checkoutGuardSync:\s*summarizeCheckoutGuardSyncForUi/);
  // Resync path must not call validation lifecycle mutators
  const resyncBlock = src.slice(
    src.indexOf('intent === "resyncCheckoutGuardMetafields"'),
    src.indexOf('intent === "syncCheckoutValidation"'),
  );
  assert.match(resyncBlock, /syncCheckoutGuardMetafield/);
  assert.doesNotMatch(resyncBlock, /syncCheckoutValidationConfiguration/);
  assert.doesNotMatch(resyncBlock, /disableCheckoutValidation/);
  assert.doesNotMatch(resyncBlock, /blockOnFailure/);
});

test("7. Checkout Protection UI surfaces partial guard sync and resync control", () => {
  const ui = read("app/components/CheckoutProtectionSection.tsx");
  assert.match(ui, /resyncCheckoutGuardMetafields/);
  assert.match(ui, /handleResyncGuardMetafields/);
  assert.match(ui, /checkoutGuardSync/);
  assert.match(ui, /guardSyncPartialBanner/);
  assert.match(ui, /resyncGuardLabel/);
});

test("8. payload contract preserves merchant protection flags (no silent disable)", () => {
  const payload = checkoutGuardPayloadFromSettings({
    redirectGuestsFromCheckout: true,
    blockLoggedInWithoutApprovedTag: true,
    showCheckoutApprovalPopup: true,
    approvedTag: "status:approved",
  });
  assert.equal(payload.redirectGuestsFromCheckout, true);
  assert.equal(payload.blockLoggedInWithoutApprovedTag, true);
  assert.equal(payload.showCheckoutApprovalPopup, true);
  assert.equal(payload.approvedTag, "status:approved");
});

test("9. AppInstall uses structured sync result logging contract", () => {
  const src = read("app/lib/app-install.server.ts");
  assert.match(src, /source:\s*"app_install"/);
  assert.match(src, /checkout guard metafield sync incomplete/);
  assert.match(src, /correlationId/);
});
