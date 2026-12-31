/**
 * Form Builder compact field settings accordion — UI contracts and mapping independence.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

test("field editor uses four collapsed accordion sections and keeps children mounted", () => {
  const fb = read("app/routes/app.form-builder.tsx");
  const accordion = read("app/components/FieldSettingsAccordion.tsx");
  assert.doesNotMatch(fb, /advancedOpen/);
  assert.match(fb, /openAdvancedSection/);
  assert.match(fb, /displaySettings/);
  assert.match(fb, /conditionalLogic/);
  assert.match(fb, /validationRules/);
  assert.match(fb, /shopifyMapping/);
  assert.match(fb, /nativeShopifyMapping/);
  assert.match(fb, /optionalMetafieldSync/);
  assert.match(fb, /findFirstFieldEditorIssue/);
  assert.match(accordion, /hidden=\{!open\}/);
  assert.match(accordion, /onOpenChange\(open \? null : item.id\)/);
  assert.match(accordion, /s-popover/);
});

test("validation editor keeps min/max length side by side and existing controls", () => {
  const src = read("app/components/FieldValidationEditor.tsx");
  assert.match(src, /Minimum length/);
  assert.match(src, /Maximum length/);
  assert.match(src, /gridTemplateColumns="repeat\(auto-fit, minmax\(140px, 1fr\)\)"/);
  assert.match(src, /Format preset/);
  assert.match(src, /Must start with/);
  assert.match(src, /Must end with/);
  assert.match(src, /Must contain/);
  assert.match(src, /Safe pattern/);
  assert.match(src, /Custom error message/);
  assert.match(src, /Test validation/);
  assert.match(src, /Reset validation rules/);
  assert.match(src, /FieldSettingsInfo/);
});

test("mapping editor distinguishes optional metafield sync from native mapping", () => {
  const editor = read("app/components/CustomerMetafieldMappingEditor.tsx");
  const fb = read("app/routes/app.form-builder.tsx");
  assert.match(editor, /Approvefy only/);
  assert.match(editor, /Shopify sync destination/);
  assert.match(editor, /Optional metafield synchronization/);
  assert.match(fb, /getNativeShopifyDestinationDescription/);
  assert.match(fb, /mappingIndependenceNote/);
  assert.match(
    fb,
    /Shopify customer address → address1 \(B2B location address when company form\)/,
  );
});

test("native B2B location address mapping does not consult metafield destination", () => {
  const address = read("app/lib/company-tax-information.server.ts");
  const catalog = read("app/lib/b2b-catalog-assignment.server.ts");
  assert.match(address, /export function buildCompanyAddressInputFromCustomData/);
  assert.match(address, /assignCompanyLocationAddressFromRegistration/);
  assert.doesNotMatch(address, /customerMetafieldMapping/);
  assert.doesNotMatch(address, /approvefy_only/);
  assert.match(catalog, /assignCompanyLocationAddressFromRegistration/);
  assert.doesNotMatch(
    catalog.slice(
      catalog.indexOf("assignCompanyLocationAddressFromRegistration"),
      catalog.indexOf("assignCompanyLocationAddressFromRegistration") + 400,
    ),
    /customerMetafieldMapping/,
  );
});

test("accordion chrome is translated in all eight admin languages", async () => {
  const { loadTsModule } = await import("../lib/load-ts.mjs");
  const ui = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
  const keys = [
    "displaySettings",
    "conditionalLogic",
    "validationRules",
    "shopifyMapping",
    "nativeShopifyMapping",
    "optionalMetafieldSync",
    "mappingIndependenceNote",
    "notConfigured",
    "summaryRulesCount",
    "summaryCountriesCount",
    "moreInformation",
    "expandSection",
    "collapseSection",
  ];
  for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
    const pack = ui.getFormBuilderAdminUiStrings(lang);
    for (const key of keys) {
      assert.equal(typeof pack[key], "string", `${lang}.${key}`);
      assert.ok(String(pack[key]).trim().length > 0, `${lang}.${key} empty`);
    }
    assert.match(pack.summaryRulesCount, /\{count\}/);
    assert.match(pack.summaryCountriesCount, /\{count\}/);
  }
  assert.notEqual(
    ui.getFormBuilderAdminUiStrings("fr").displaySettings,
    ui.getFormBuilderAdminUiStrings("en").displaySettings,
  );
});

test("save-error helper flags incomplete country requirements", async () => {
  const { loadTsModule } = await import("../lib/load-ts.mjs");
  const helper = await loadTsModule("app/lib/form-builder-field-editor.ts");
  const issue = helper.findFirstFieldEditorIssue([
    {
      type: "country",
      label: "Country",
      sortKey: "country-1",
      enabled: true,
    },
    {
      type: "tax_id",
      label: "VAT",
      sortKey: "vat-1",
      enabled: true,
      countryRequirements: {
        schemaVersion: 1,
        enabled: true,
        countries: [],
        requiredWhenMatched: true,
        hideWhenUnmatched: true,
      },
    },
  ]);
  assert.equal(issue?.sortKey, "vat-1");
  assert.equal(issue?.section, "conditional");
});
