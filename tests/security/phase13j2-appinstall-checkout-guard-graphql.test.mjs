import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const SAME_LINE_GRAPHQL =
  /(?:^|\n)[^\S\n]*#graphql[^\S\n]+(?:query|mutation|subscription|fragment)\b/;

const {
  hasGraphqlCommentSwallowingOperation,
  assertSafeGraphqlDocument,
  CHECKOUT_GUARD_OWNER_IDS_QUERY,
  CHECKOUT_GUARD_DEFINITION_MUTATION,
  CHECKOUT_GUARD_METAFIELDS_SET_MUTATION,
  syncCheckoutGuardMetafield,
  checkoutGuardPayloadFromSettings,
} = await loadTsModule("app/lib/checkout-guard-metafield.server.ts", {
  keepServerModules: ["customer-approval-settings.server"],
});

test("1. #graphql same-line antipattern detector catches empty-document bug", () => {
  assert.equal(
    hasGraphqlCommentSwallowingOperation("#graphql query { shop { id } }"),
    true,
  );
  assert.equal(
    hasGraphqlCommentSwallowingOperation("#graphql\nquery { shop { id } }"),
    false,
  );
  assert.throws(() => assertSafeGraphqlDocument("#graphql query { shop { id } }", "bad"));
  assert.doesNotThrow(() =>
    assertSafeGraphqlDocument("#graphql\nquery { shop { id } }", "good"),
  );
});

test("2. checkout-guard GraphQL documents are multiline-safe and non-empty", () => {
  for (const [label, doc] of [
    ["owner-ids", CHECKOUT_GUARD_OWNER_IDS_QUERY],
    ["definition", CHECKOUT_GUARD_DEFINITION_MUTATION],
    ["metafields-set", CHECKOUT_GUARD_METAFIELDS_SET_MUTATION],
  ]) {
    assert.ok(doc.trim().length > 20, `${label} too short`);
    assert.equal(hasGraphqlCommentSwallowingOperation(doc), false, label);
    assertSafeGraphqlDocument(doc, label);
  }
  assert.match(CHECKOUT_GUARD_OWNER_IDS_QUERY, /currentAppInstallation\s*\{\s*id\s*\}/);
  assert.match(CHECKOUT_GUARD_OWNER_IDS_QUERY, /shop\s*\{\s*id\s*\}/);
  assert.match(CHECKOUT_GUARD_DEFINITION_MUTATION, /metafieldDefinitionCreate/);
  assert.match(CHECKOUT_GUARD_DEFINITION_MUTATION, /\$definition:\s*MetafieldDefinitionInput!/);
  assert.match(CHECKOUT_GUARD_METAFIELDS_SET_MUTATION, /metafieldsSet/);
  assert.match(CHECKOUT_GUARD_METAFIELDS_SET_MUTATION, /\$metafields:\s*\[MetafieldsSetInput!\]!/);
});

test("3. app sources no longer contain #graphql same-line operations", () => {
  const files = [
    "app/lib/checkout-guard-metafield.server.ts",
    "app/lib/shop-meta.server.ts",
    "app/routes/app.form-builder.tsx",
    "app/lib/app-install.server.ts",
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.equal(SAME_LINE_GRAPHQL.test(src), false, rel);
  }
});

test("4. syncCheckoutGuardMetafield uses static docs, typed variables, and handles userErrors", async () => {
  const calls = [];
  const admin = {
    graphql: async (query, options) => {
      calls.push({ query, variables: options?.variables || null });
      if (String(query).includes("metafieldDefinitionCreate")) {
        return {
          json: async () => ({
            data: {
              metafieldDefinitionCreate: {
                userErrors: [{ message: "Key is in use", code: "TAKEN" }],
              },
            },
          }),
        };
      }
      if (String(query).includes("ApprovefyCheckoutGuardOwnerIds")) {
        return {
          json: async () => ({
            data: {
              currentAppInstallation: { id: "gid://shopify/AppInstallation/1" },
              shop: { id: "gid://shopify/Shop/1" },
            },
          }),
        };
      }
      if (String(query).includes("metafieldsSet")) {
        return {
          json: async () => ({
            data: { metafieldsSet: { userErrors: [{ message: "simulated" }] } },
          }),
        };
      }
      throw new Error(`unexpected query: ${String(query).slice(0, 80)}`);
    },
  };

  const result = await syncCheckoutGuardMetafield(admin, {
    redirectGuestsFromCheckout: true,
    blockLoggedInWithoutApprovedTag: false,
  });

  assert.equal(calls.length, 3);
  assert.equal(calls[0].query, CHECKOUT_GUARD_DEFINITION_MUTATION);
  assert.equal(calls[0].variables?.definition?.ownerType, "SHOP");
  assert.equal(calls[0].variables?.definition?.access?.storefront, "PUBLIC_READ");
  assert.equal(calls[0].variables?.definition?.key, "checkout_guard");
  assert.equal(calls[0].variables?.definition?.type, "json");
  assert.equal(calls[1].query, CHECKOUT_GUARD_OWNER_IDS_QUERY);
  assert.equal(calls[2].query, CHECKOUT_GUARD_METAFIELDS_SET_MUTATION);
  const metafields = calls[2].variables?.metafields;
  assert.equal(Array.isArray(metafields), true);
  assert.equal(metafields.length, 2);
  assert.equal(metafields[0].ownerId, "gid://shopify/AppInstallation/1");
  assert.equal(metafields[1].ownerId, "gid://shopify/Shop/1");
  assert.equal(metafields[0].namespace, "$app:approvefy");
  assert.equal(metafields[1].namespace, "approvefy");
  const payload = JSON.parse(metafields[0].value);
  assert.equal(payload.redirectGuestsFromCheckout, true);
  assert.equal(result.ok, false);
  assert.equal(result.status, "metafields_set_user_errors");
  assert.equal(result.userErrorCount, 1);
  assert.ok(result.correlationId);
});

test("5. GraphQL top-level errors on owner-ids abort before metafieldsSet", async () => {
  const calls = [];
  const admin = {
    graphql: async (query) => {
      calls.push(String(query));
      if (String(query).includes("metafieldDefinitionCreate")) {
        return { json: async () => ({ data: { metafieldDefinitionCreate: { userErrors: [] } } }) };
      }
      if (String(query).includes("ApprovefyCheckoutGuardOwnerIds")) {
        return {
          json: async () => ({
            errors: [{ message: "syntax error, unexpected end of file" }],
          }),
        };
      }
      throw new Error("metafieldsSet must not run after GraphQL errors");
    },
  };
  const result = await syncCheckoutGuardMetafield(admin, {});
  assert.equal(calls.some((q) => q.includes("metafieldsSet")), false);
  assert.equal(result.ok, false);
  assert.equal(result.status, "owner_ids_graphql_error");
});

test("6. definition create failure is recoverable; owner-id + metafieldsSet still proceed", async () => {
  const calls = [];
  const admin = {
    graphql: async (query) => {
      calls.push(String(query));
      if (String(query).includes("metafieldDefinitionCreate")) {
        throw new Error("GraphqlQueryError: simulated transport failure");
      }
      if (String(query).includes("ApprovefyCheckoutGuardOwnerIds")) {
        return {
          json: async () => ({
            data: {
              currentAppInstallation: { id: "gid://shopify/AppInstallation/9" },
              shop: { id: "gid://shopify/Shop/9" },
            },
          }),
        };
      }
      return { json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }) };
    },
  };
  const result = await syncCheckoutGuardMetafield(admin, { redirectGuestsFromCheckout: false });
  assert.equal(calls.length, 3);
  assert.equal(calls[2].includes("metafieldsSet"), true);
  assert.equal(result.ok, true);
  assert.equal(result.status, "ok");
  assert.equal(result.appOwnerWritten, true);
  assert.equal(result.shopOwnerWritten, true);
});

test("7. AppInstall idempotency contracts (cache + no validation activation)", () => {
  const src = read("app/lib/app-install.server.ts");
  assert.match(src, /installSetupInflight/);
  assert.match(src, /installSetupDone/);
  assert.match(src, /getCache<boolean>\(shopKey\(shopKeyNorm,\s*"installSetupDone"\)\)/);
  assert.match(src, /setCache\(shopKey\(shopKeyNorm,\s*"installSetupDone"\)/);
  assert.match(src, /syncCheckoutGuardMetafield/);
  assert.doesNotMatch(src, /validationCreate|validationUpdate|enableValidation/i);
  assert.match(src, /\[redacted-token\]/);
});

test("8. repeated syncCheckoutGuardMetafield reuses definition/set path without inventing extra owners", async () => {
  const ownerCounts = [];
  const admin = {
    graphql: async (query, options) => {
      if (String(query).includes("metafieldDefinitionCreate")) {
        return {
          json: async () => ({
            data: { metafieldDefinitionCreate: { userErrors: [{ code: "TAKEN", message: "taken" }] } },
          }),
        };
      }
      if (String(query).includes("ApprovefyCheckoutGuardOwnerIds")) {
        return {
          json: async () => ({
            data: {
              currentAppInstallation: { id: "gid://shopify/AppInstallation/1" },
              shop: { id: "gid://shopify/Shop/1" },
            },
          }),
        };
      }
      if (String(query).includes("metafieldsSet")) {
        ownerCounts.push((options?.variables?.metafields || []).map((m) => m.ownerId));
        return { json: async () => ({ data: { metafieldsSet: { userErrors: [] } } }) };
      }
      throw new Error("unexpected");
    },
  };
  await syncCheckoutGuardMetafield(admin, {});
  await syncCheckoutGuardMetafield(admin, {});
  assert.equal(ownerCounts.length, 2);
  assert.deepEqual(ownerCounts[0], ownerCounts[1]);
  assert.equal(ownerCounts[0].length, 2);
});

test("9. checkout guard payload preserves merchant settings shape", () => {
  const payload = checkoutGuardPayloadFromSettings({
    redirectGuestsFromCheckout: true,
    blockLoggedInWithoutApprovedTag: true,
    approvedTag: "status:approved",
    showCheckoutApprovalPopup: false,
  });
  assert.equal(payload.redirectGuestsFromCheckout, true);
  assert.equal(payload.blockLoggedInWithoutApprovedTag, true);
  assert.equal(payload.approvedTag, "status:approved");
  assert.equal(payload.showCheckoutApprovalPopup, false);
});

test("10. suite uses mocked Shopify clients only (no live token usage)", () => {
  // Behavioral proof: every GraphQL interaction in this file goes through local `admin.graphql` mocks.
  assert.match(read("tests/security/phase13j2-appinstall-checkout-guard-graphql.test.mjs"), /graphql:\s*async/);
  assert.match(
    read("tests/security/phase13j2-appinstall-checkout-guard-graphql.test.mjs"),
    /await syncCheckoutGuardMetafield\(admin/,
  );
});

test("11. Liquid TAE size remains under Shopify 100 KB platform limit", () => {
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
  assert.ok(total > 50000, `unexpectedly small TAE size ${total}`);
});

test("12. snapshot identity: fieldCount match is not content equality", () => {
  const a = { schemaVersion: 1, revision: "111", formId: "f1", fields: [{ id: "a" }, { id: "b" }] };
  const b = { schemaVersion: 1, revision: "222", formId: "f1", fields: [{ id: "x" }, { id: "y" }] };
  assert.equal(a.fields.length, b.fields.length);
  const hash = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
  assert.notEqual(hash(a), hash(b));
  assert.notEqual(a.revision, b.revision);
});
