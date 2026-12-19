/**
 * Complete Form Builder functional & runtime audit (automated).
 * Inventories interactive controls from source, executes real handlers / state
 * transitions, and guards against the deferred currentTarget crash class.
 *
 * Browser/GUI verification is out of scope (NOT_TESTED in the report matrix).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const FORM_BUILDER = "app/routes/app.form-builder.tsx";
const APPEARANCE = "app/components/FormAppearancePanel.tsx";
const PREVIEW_CANVAS = "app/components/FormBuilderLivePreviewCanvas.tsx";
const PREVIEW_FIELD = "app/components/FormBuilderLivePreviewField.tsx";
const DEVICE_CONTROLS = "app/components/FormBuilderPreviewDeviceControls.tsx";
const RELATED = [
  "app/components/ConditionalLogicEditor.tsx",
  "app/components/CountryRequirementsEditor.tsx",
  "app/components/CustomerMetafieldMappingEditor.tsx",
  "app/components/FieldValidationEditor.tsx",
  "app/components/CompanyTaxInformationEditor.tsx",
  "app/components/FormVersionHistoryPanel.tsx",
  "app/components/FormHealthCheckPanel.tsx",
  "app/components/TestRegistrationModal.tsx",
  "app/components/SettingsCollapsibleSection.tsx",
];

const {
  readPolarisFieldValue,
  readPolarisCheckboxChecked,
} = await loadTsModule("app/lib/polaris-field-events.ts");

const {
  normalizeThemeSettings,
  THEME_DEFAULTS,
  themeSettingsEqual,
  themePreviewNeedsDebounce,
  buildThemeCss,
} = await loadTsModule("app/lib/theme-settings.ts");

const { resolveStorefrontAppearanceCss } = await loadTsModule(
  "app/lib/storefront-appearance-css.ts",
);

const {
  APPEARANCE_TEMPLATES,
  getAppearanceTemplate,
  getAppearanceTemplateId,
} = await loadTsModule("app/lib/appearance-templates.ts");

const {
  PREVIEW_DEVICE_ORDER,
  getPreviewDeviceViewport,
  resolvePreviewDevice,
  previewDeviceStacksFields,
  previewDeviceUsesMobileTitleAlign,
} = await loadTsModule("app/lib/form-builder-preview-viewport.ts");

const {
  sanitizeConditionalLogic,
  emptyConditionalLogic,
  operatorsForSourceType,
} = await loadTsModule("app/lib/conditional-logic.ts");

const {
  sanitizeCountryRequirements,
  emptyCountryRequirements,
  COUNTRY_REQUIREMENT_PRESETS,
} = await loadTsModule("app/lib/country-requirements.ts");

const {
  sanitizeFieldValidation,
  evaluateFieldValidation,
  canHaveAdvancedValidation,
} = await loadTsModule("app/lib/field-validation.ts");

const {
  sanitizeCustomerMetafieldMapping,
  canMapFieldType,
} = await loadTsModule("app/lib/customer-metafield-mapping.ts");

const { getFieldTypeOptions, FORM_BUILDER_DATE_FORMAT_VALUES } = await loadTsModule(
  "app/lib/form-builder-admin-ui-i18n.ts",
);

const { TEXT_FORMAT_OPTIONS } = await loadTsModule("app/lib/text-format.ts");

function makeSelectEvent(value) {
  return { currentTarget: { value }, target: { value } };
}
function makeCheckboxEvent(checked) {
  return { currentTarget: { checked }, target: { checked } };
}
function clearedEvent(value) {
  return { currentTarget: null, target: { value } };
}

/** Count interactive Polaris / native controls in a source file. */
function inventoryControls(src) {
  const tags = [
    "s-select",
    "s-checkbox",
    "s-text-field",
    "s-text-area",
    "s-number-field",
    "s-color-field",
    "s-button",
    "s-switch",
    "s-choice-list",
    "s-search-field",
  ];
  const counts = {};
  let total = 0;
  for (const tag of tags) {
    const open = [...src.matchAll(new RegExp(`<${tag}(?:\\s|>)`, "g"))].length;
    counts[tag] = open;
    total += open;
  }
  const onChange = [...src.matchAll(/\bonChange=\{/g)].length;
  const onInput = [...src.matchAll(/\bonInput=\{/g)].length;
  const onClick = [...src.matchAll(/\bonClick=\{/g)].length;
  return { counts, total, onChange, onInput, onClick };
}

// ─── Inventory ───────────────────────────────────────────────────────────────

test("inventory: Form Builder + Appearance + related editors expose interactive controls", () => {
  const fb = inventoryControls(read(FORM_BUILDER));
  const appearance = inventoryControls(read(APPEARANCE));
  assert.ok(fb.total >= 40, `form-builder controls expected >=40, got ${fb.total}`);
  assert.ok(appearance.total >= 18, `appearance controls expected >=18, got ${appearance.total}`);
  assert.ok(fb.onChange + fb.onInput >= 30, "form-builder must wire many change handlers");
  assert.ok(appearance.onChange + appearance.onInput >= 15, "appearance must wire many change handlers");

  for (const rel of RELATED) {
    const inv = inventoryControls(read(rel));
    assert.ok(inv.total >= 1, `${rel} should contain interactive controls`);
  }
});

test("inventory: General tab core controls present in form-builder source", () => {
  const src = read(FORM_BUILDER);
  for (const needle of [
    "setEnabled",
    "setName",
    "setStorefrontHeading",
    "setStorefrontDescription",
    "setStorefrontSubmitButtonText",
    "setCustomerTags",
    "setShowProgressBar",
    "setBuilderLeftTab",
    "addFieldWithType",
    "duplicateCustomFormField",
    "handleSaveBarSubmit",
    "handleSaveBarReset",
    "hasUnsavedChanges",
    "FormVersionHistoryPanel",
    "TestRegistrationModal",
    "ConditionalLogicEditor",
    "CountryRequirementsEditor",
    "FieldValidationEditor",
    "CustomerMetafieldMappingEditor",
    "CompanyTaxInformationEditor",
  ]) {
    assert.match(src, new RegExp(needle));
  }
});

// ─── Runtime: polaris event readers ──────────────────────────────────────────

test("runtime: polaris field readers never throw on null currentTarget", () => {
  assert.equal(readPolarisFieldValue(null), "");
  assert.equal(readPolarisFieldValue(undefined), "");
  assert.equal(readPolarisFieldValue({ currentTarget: null, target: null }), "");
  assert.equal(readPolarisFieldValue(clearedEvent("left")), "left");
  assert.equal(readPolarisFieldValue(makeSelectEvent("center")), "center");
  assert.equal(readPolarisCheckboxChecked(null), false);
  assert.equal(readPolarisCheckboxChecked({ currentTarget: null, target: { checked: true } }), true);
  assert.equal(readPolarisCheckboxChecked(makeCheckboxEvent(false)), false);
});

test("runtime: legacy unsafe reader throws; shared helper does not", () => {
  const e = { currentTarget: null, target: null };
  assert.throws(() => {
    const el = e.currentTarget;
    return el.value;
  });
  assert.doesNotThrow(() => readPolarisFieldValue(e));
});

test("runtime: Form Builder / editors import shared polaris-field-events helpers", () => {
  for (const rel of [
    FORM_BUILDER,
    APPEARANCE,
    "app/components/ConditionalLogicEditor.tsx",
    "app/components/CountryRequirementsEditor.tsx",
    "app/components/CustomerMetafieldMappingEditor.tsx",
    "app/components/FieldValidationEditor.tsx",
    "app/components/CompanyTaxInformationEditor.tsx",
  ]) {
    assert.match(read(rel), /polaris-field-events/);
  }
});

test("runtime: no deferred currentTarget reads inside setThemeSettings updaters", () => {
  const src = read(APPEARANCE);
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,160}?readSelectValue\(e\)/,
  );
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,160}?readCheckboxChecked\(e\)/,
  );
  assert.doesNotMatch(
    src,
    /setThemeSettings\(\(prev\)\s*=>\s*\(\{[\s\S]{0,160}?\.currentTarget/,
  );
});

test("runtime: form-builder General handlers read field values synchronously", () => {
  const src = read(FORM_BUILDER);
  // Direct handler pattern: setX(readFieldValue(e)) or const val = readFieldValue(e)
  assert.match(src, /setName\(readFieldValue\(e\)\)/);
  assert.match(src, /setEnabled\(readCheckboxChecked\(e\)\)/);
  assert.match(src, /setShowProgressBar\(readCheckboxChecked\(e\)\)/);
  assert.doesNotMatch(
    src,
    /setName\(\(prev\)[\s\S]{0,80}?readFieldValue\(e\)/,
  );
});

// ─── Appearance: every discrete option ───────────────────────────────────────

test("appearance: Form alignment UI intentionally removed; backend default retained", () => {
  const src = read(APPEARANCE);
  assert.doesNotMatch(src, /label="Form alignment"/);
  assert.doesNotMatch(src, /patchTheme\(setThemeSettings,\s*"formAlign"/);
  assert.equal(THEME_DEFAULTS.formAlign, "center");
  const css = buildThemeCss(THEME_DEFAULTS);
  assert.match(css, /--approvefy-form-align-margin-inline:\s*auto/);
});

test("appearance: every template id applies custom theme and builds CSS", () => {
  for (const tpl of APPEARANCE_TEMPLATES) {
    const id = getAppearanceTemplateId(tpl.id);
    assert.equal(id, tpl.id);
    const full = getAppearanceTemplate(id);
    assert.equal(full.theme.appearanceMode, "custom");
    const css = resolveStorefrontAppearanceCss(full.theme, "", id);
    assert.ok(css.length > 200, tpl.id);
    assert.match(css, /#custom-registration-container/);
  }
});

test("appearance: all discrete ThemeSettings enums round-trip via handlers", () => {
  const cases = [
    ["appearanceMode", ["theme_inherit", "custom"]],
    ["formAlign", ["left", "center", "right"]],
    ["spacingDensity", ["compact", "comfortable"]],
    ["cardLayout", ["card", "borderless"]],
    ["cardShadow", ["none", "soft", "medium"]],
    ["inputBorderStyle", ["solid", "underline"]],
    ["buttonStyle", ["solid", "outline"]],
    ["buttonWidth", ["full", "auto"]],
    ["formTitleTextAlign", ["left", "center", "right"]],
    ["formDescriptionTextAlign", ["left", "center", "right"]],
    ["formTitleTextAlignMobile", ["left", "center", "right"]],
    ["formDescriptionTextAlignMobile", ["left", "center", "right"]],
  ];
  let theme = { ...THEME_DEFAULTS };
  for (const [key, values] of cases) {
    for (const value of values) {
      const raw = readPolarisFieldValue(makeSelectEvent(value));
      assert.equal(raw, value);
      const next = normalizeThemeSettings({ ...theme, [key]: raw });
      assert.equal(next[key], value, `${key}=${value}`);
      assert.equal(themePreviewNeedsDebounce(theme, next), false, `${key} immediate`);
      const css = buildThemeCss(next);
      assert.ok(css.includes("--approvefy-"), key);
      theme = next;
    }
  }
});

test("appearance: colour + px extremes normalize and build preview CSS", () => {
  const dirty = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    cardBg: "#000000",
    cardText: "#ffffff",
    headingColor: "#ff0000",
    formDescriptionColor: "#00ff00",
    labelColor: "#0000ff",
    inputBg: "#111111",
    inputText: "#eeeeee",
    inputBorder: "#333333",
    accentColor: "#003128",
    primaryButtonBg: "#222222",
    primaryButtonText: "#fafafa",
    errorColor: "#dc2626",
    successColor: "#16a34a",
    containerMaxWidth: "320px",
    cardRadius: "0px",
    cardPadding: "64px",
    inputHeight: "32px",
    buttonHeight: "56px",
    formTitleFontSize: "48px",
    labelFontSize: "11px",
  });
  assert.equal(dirty.containerMaxWidth, "320px");
  assert.equal(dirty.cardPadding, "64px");
  const css = resolveStorefrontAppearanceCss(dirty, "", "classic-minimal");
  assert.match(css, /320px/);
  assert.match(css, /#000000/);
});

test("appearance: invalid values fall back without throwing", () => {
  const next = normalizeThemeSettings({
    appearanceMode: "nope",
    formAlign: "diagonal",
    cardShadow: "huge",
    cardBg: "red",
    containerMaxWidth: "not-a-number",
    inputHeight: "-5",
  });
  assert.equal(next.formAlign, THEME_DEFAULTS.formAlign);
  assert.equal(next.cardBg, THEME_DEFAULTS.cardBg);
  assert.doesNotThrow(() => buildThemeCss(next));
});

test("appearance: reset to THEME_DEFAULTS clears custom draft equality", () => {
  const custom = normalizeThemeSettings({
    ...THEME_DEFAULTS,
    appearanceMode: "custom",
    formAlign: "left",
    cardBg: "#abcdef",
  });
  assert.equal(themeSettingsEqual(custom, THEME_DEFAULTS), false);
  assert.equal(themeSettingsEqual(THEME_DEFAULTS, THEME_DEFAULTS), true);
});

// ─── General: field types, dates, text formats ───────────────────────────────

test("general: field type options inventory is non-empty and unique", () => {
  const opts = getFieldTypeOptions("en");
  assert.ok(opts.length >= 15, `expected many field types, got ${opts.length}`);
  const values = opts.map((o) => o.value);
  assert.equal(new Set(values).size, values.length);
  for (const required of ["email", "first_name", "last_name", "phone", "text", "dropdown"]) {
    assert.ok(values.includes(required), required);
  }
});

test("general: date format and text format option catalogs are complete", () => {
  assert.ok(FORM_BUILDER_DATE_FORMAT_VALUES.length >= 8);
  assert.ok(TEXT_FORMAT_OPTIONS.length >= 4);
  for (const fmt of FORM_BUILDER_DATE_FORMAT_VALUES) {
    assert.equal(typeof fmt, "string");
    assert.ok(fmt.length > 0);
  }
});

// ─── Live preview devices ────────────────────────────────────────────────────

test("live preview: desktop/tablet/mobile viewports resolve and stack correctly", () => {
  assert.deepEqual(PREVIEW_DEVICE_ORDER, ["desktop", "tablet", "mobile"]);
  for (const device of PREVIEW_DEVICE_ORDER) {
    assert.equal(resolvePreviewDevice(device), device);
    const vp = getPreviewDeviceViewport(device);
    assert.ok(vp.width > 0 && vp.height > 0, device);
  }
  assert.equal(previewDeviceStacksFields("mobile"), true);
  assert.equal(previewDeviceUsesMobileTitleAlign("mobile"), true);
  assert.equal(previewDeviceStacksFields("desktop"), false);
});

test("live preview: canvas wires appearance CSS + device mode attributes", () => {
  const canvas = read(PREVIEW_CANVAS);
  assert.match(canvas, /previewAppearanceCss/);
  assert.match(canvas, /data-fb-preview-device/);
  assert.match(canvas, /custom-registration-container/);
  assert.match(canvas, /dangerouslySetInnerHTML/);
  assert.match(canvas, /className="custom-registration-form-el"/);
  const field = read(PREVIEW_FIELD);
  assert.match(field, /onPreviewValueChange/);
  const devices = read(DEVICE_CONTROLS);
  assert.match(devices, /desktop/);
  assert.match(devices, /tablet/);
  assert.match(devices, /mobile/);
});

// ─── Advanced editors: sanitizers + handler safety ───────────────────────────

test("advanced: conditional logic sanitize + operators for common source types", () => {
  const empty = emptyConditionalLogic();
  assert.ok(empty);
  const sanitized = sanitizeConditionalLogic({
    enabled: true,
    match: "all",
    action: "show",
    rules: [{ sourceFieldKey: "country", operator: "equals", value: "US" }],
  });
  assert.ok(sanitized);
  for (const type of ["text", "dropdown", "checkbox", "number", "email"]) {
    const ops = operatorsForSourceType(type);
    assert.ok(Array.isArray(ops) && ops.length > 0, type);
  }
});

test("advanced: country requirements presets + enable/disable transitions", () => {
  const empty = emptyCountryRequirements();
  assert.equal(empty.enabled, false);
  assert.ok(COUNTRY_REQUIREMENT_PRESETS.length >= 1);
  const enabled = sanitizeCountryRequirements({
    enabled: true,
    countries: ["US", "CA", "xx", "US"],
    countrySourceFieldKey: "country",
    requiredWhenMatched: true,
  });
  assert.ok(enabled);
  assert.ok(enabled.countries.includes("US"));
});

test("advanced: field validation evaluate path for text fields", () => {
  assert.equal(canHaveAdvancedValidation("text"), true);
  const sanitized = sanitizeFieldValidation({
    rules: [{ type: "minLength", value: 3 }],
  });
  assert.ok(sanitized.config);
  assert.equal(sanitized.errors.length, 0);
  const fail = evaluateFieldValidation(sanitized.config, "ab", { fieldType: "text" });
  const pass = evaluateFieldValidation(sanitized.config, "abcd", { fieldType: "text" });
  assert.equal(fail.ok, false);
  assert.equal(pass.ok, true);
});

test("advanced: customer metafield mapping sanitize + eligibility", () => {
  assert.equal(canMapFieldType("text"), true);
  const mapping = sanitizeCustomerMetafieldMapping({
    enabled: true,
    definitionId: "gid://shopify/MetafieldDefinition/12345",
    namespace: "custom",
    key: "company_name",
    type: "single_line_text_field",
    overwritePolicy: "only_if_empty",
  });
  assert.ok(mapping);
  assert.equal(mapping.enabled, true);
  assert.equal(mapping.key, "company_name");
});

// ─── Save / Discard contract (source + equality) ─────────────────────────────

test("save/discard: Save Bar + dirty detection + submit preventDefault present", () => {
  const src = read(FORM_BUILDER);
  assert.match(src, /AppSaveBar/);
  assert.match(src, /useProgrammaticSaveBar/);
  assert.match(src, /hasUnsavedChanges/);
  assert.match(src, /handleSaveBarSubmit/);
  assert.match(src, /handleSaveBarReset/);
  assert.match(src, /event\.preventDefault\(\)/);
  assert.match(src, /themeSettingsEqual/);
  assert.match(src, /discardChanges|setThemeSettings\(savedState/);
});

test("save/discard: rapid discrete theme patches keep latest value", () => {
  let theme = THEME_DEFAULTS;
  for (const align of ["left", "right", "center", "left"]) {
    theme = normalizeThemeSettings({
      ...theme,
      formAlign: readPolarisFieldValue(makeSelectEvent(align)),
    });
  }
  assert.equal(theme.formAlign, "left");
  assert.equal(themeSettingsEqual(theme, normalizeThemeSettings({ ...THEME_DEFAULTS, formAlign: "left" })), true);
});

test("save/discard: tab switch markers preserve builderLeftTab state API", () => {
  const src = read(FORM_BUILDER);
  assert.match(src, /builderLeftTab === 0/);
  assert.match(src, /builderLeftTab === 1/);
  assert.match(src, /setBuilderLeftTab\(0\)/);
  assert.match(src, /setBuilderLeftTab\(1\)/);
});

// ─── Layout / Polaris constraints ────────────────────────────────────────────

test("ui: form-builder keeps centered base page + two-column responsive grid", () => {
  const src = read(FORM_BUILDER);
  assert.match(src, /inlineSize="base"/);
  assert.doesNotMatch(src, /inlineSize="large"/);
  assert.match(src, /fb-builder-col/);
  assert.match(src, /SettingsCollapsibleSection|SettingsSectionCard/);
});

test("ui: appearance panel uses collapsible native sections only", () => {
  const src = read(APPEARANCE);
  assert.match(src, /SettingsCollapsibleSection/);
  assert.doesNotMatch(src, /SettingsSectionCard/);
  assert.match(src, /heading="Form dimensions"/);
  assert.match(src, /heading="Typography"/);
  assert.match(src, /Reset to theme defaults/);
});

// ─── Aggregate inventory snapshot for the report ─────────────────────────────

test("audit snapshot: print control inventory totals", () => {
  const files = [FORM_BUILDER, APPEARANCE, PREVIEW_CANVAS, PREVIEW_FIELD, DEVICE_CONTROLS, ...RELATED];
  let grand = 0;
  const rows = [];
  for (const rel of files) {
    const inv = inventoryControls(read(rel));
    grand += inv.total;
    rows.push({ rel, total: inv.total, onChange: inv.onChange, onInput: inv.onInput, onClick: inv.onClick });
  }
  assert.ok(grand >= 100, `expected >=100 interactive tag opens across Form Builder surface, got ${grand}`);
  // Persist snapshot for the markdown report (deterministic, no secrets).
  const outDir = path.join(root, "tmp");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, "form-builder-control-inventory.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), grandTotal: grand, rows }, null, 2),
  );
});
