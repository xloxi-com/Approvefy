/**
 * Phase 15b — Multi-owner metafield mapping + URL field regressions (STATIC).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const mapping = await loadTsModule("app/lib/customer-metafield-mapping.ts");

test("sanitize mapping defaults missing owner to CUSTOMER (backward compatible)", () => {
  const m = mapping.sanitizeCustomerMetafieldMapping({
    enabled: true,
    definitionId: "gid://shopify/MetafieldDefinition/123",
    namespace: "custom",
    key: "industry",
    type: "single_line_text_field",
    overwritePolicy: "only_if_empty",
    syncTiming: "on_approval",
  });
  assert.ok(m);
  assert.equal(m.owner, "CUSTOMER");
});

test("sanitize mapping accepts COMPANY and COMPANY_LOCATION owners", () => {
  for (const owner of ["COMPANY", "COMPANY_LOCATION"]) {
    const m = mapping.sanitizeCustomerMetafieldMapping({
      enabled: true,
      owner,
      definitionId: "gid://shopify/MetafieldDefinition/99",
      namespace: "custom",
      key: "vat_note",
      type: "single_line_text_field",
      overwritePolicy: "only_if_empty",
      syncTiming: "on_approval",
    });
    assert.equal(m.owner, owner);
  }
});

test("duplicate destinations are owner-scoped", () => {
  const fields = [
    {
      type: "text",
      sortKey: "a",
      enabled: true,
      customerMetafieldMapping: {
        enabled: true,
        owner: "CUSTOMER",
        definitionId: "gid://shopify/MetafieldDefinition/1",
        namespace: "custom",
        key: "x",
        type: "single_line_text_field",
        overwritePolicy: "only_if_empty",
        syncTiming: "on_approval",
      },
    },
    {
      type: "text",
      sortKey: "b",
      enabled: true,
      customerMetafieldMapping: {
        enabled: true,
        owner: "COMPANY",
        definitionId: "gid://shopify/MetafieldDefinition/2",
        namespace: "custom",
        key: "x",
        type: "single_line_text_field",
        overwritePolicy: "only_if_empty",
        syncTiming: "on_approval",
      },
    },
  ];
  const dups = mapping.findDuplicateCustomerMetafieldDestinations(fields);
  assert.equal(dups.length, 0, "same ns.key on different owners is allowed");

  fields.push({
    type: "text",
    sortKey: "c",
    enabled: true,
    customerMetafieldMapping: {
      enabled: true,
      owner: "CUSTOMER",
      definitionId: "gid://shopify/MetafieldDefinition/3",
      namespace: "custom",
      key: "x",
      type: "single_line_text_field",
      overwritePolicy: "only_if_empty",
      syncTiming: "on_approval",
    },
  });
  const dups2 = mapping.findDuplicateCustomerMetafieldDestinations(fields);
  assert.equal(dups2.length, 1);
  assert.equal(dups2[0].owner, "CUSTOMER");
});

test("URL metafield serialization rejects unsafe protocols", () => {
  const bad = mapping.serializeValueForMetafieldType("url", "url", "javascript:alert(1)");
  assert.equal(bad.ok, false);
  const ok = mapping.serializeValueForMetafieldType("url", "url", "https://example.com/path");
  assert.equal(ok.ok, true);
  assert.match(ok.value, /^https:\/\//);
});

test("URL is registered in Form Builder palette + category", () => {
  const i18n = read("app/lib/form-builder-admin-ui-i18n.ts");
  assert.match(i18n, /"url":\s*"URL"/);
  const cats = read("app/lib/form-builder-field-categories.ts");
  assert.match(cats, /url:\s*"custom"/);
});

test("URL wired in Liquid, JS, live preview, templates", () => {
  assert.match(
    readFormFieldsLiquid(root),
    /ftype == 'url'/,
  );
  assert.match(read("extensions-src/registration-form/registration-form.js"), /url:\s*'url'/);
  assert.match(read("app/components/FormBuilderLivePreviewField.tsx"), /url:\s*"url"/);
  assert.match(read("app/lib/registration-form-templates.ts"), /type:\s*"url"/);
});

test("definitions API and sync support multi-owner", () => {
  const api = read("app/routes/app.api.customer-metafield-definitions.tsx");
  assert.match(api, /ownerType/);
  assert.match(api, /COMPANY_LOCATION/);
  const defs = read("app/lib/customer-metafield-definitions.server.ts");
  assert.match(defs, /\$ownerType:\s*MetafieldOwnerType!/);
  const sync = read("app/lib/customer-metafield-sync.server.ts");
  assert.match(sync, /toCompanyGid|COMPANY_LOCATION/);
  assert.match(sync, /rootField|companyLocation/);
  assert.match(sync, /readExistingOwnerMetafields/);
  const editor = read("app/components/CustomerMetafieldMappingEditor.tsx");
  assert.match(editor, /Approvefy only/);
  assert.match(editor, /b2bCompaniesAccessible/);
});

test("B2B approval passes company GIDs into metafield sync", () => {
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(engine, /companyGidOrId:\s*companySnapshot/);
  assert.match(engine, /companyLocationGidOrId:\s*locationGid/);
});
