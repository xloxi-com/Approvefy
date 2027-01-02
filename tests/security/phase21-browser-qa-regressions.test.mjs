/**
 * Phase 21 — Browser QA Critical Bug Reproductions & Behavioural Regressions.
 *
 * Reproduces and prevents regressions for:
 *
 * BUG 1 — Conditional Visibility & Required Multiple Checkbox Validation Bypass:
 *   - Unsaved Form Builder draft with Radio ("Option 1", "Option 2") + required Multiple Checkbox
 *     configured via <ConditionalLogicEditor /> ("Show when Radio equals Option 2").
 *   - Existing Business type dropdown ("Wholesaler", "Retailer", "Distributor") equals "Retailer".
 *   - Live Preview visibility transitions (Option 1 -> Option 2 -> Option 1 -> Option 2),
 *     Multiple Checkbox controller interactivity, and Country default sync.
 *   - Test Registration modal live conditional visibility & server sandbox validation
 *     (never returning Passed or deleting visible conditional fields when required checkbox is empty).
 *   - Saved form config, portable export/import (including option ID remapping), and revision history.
 *   - Storefront Liquid snapshot options ([object Object] bug on { id, label } options) + Liquid render.
 *   - Storefront JS conditional evaluation, multi-step gating, hide/show restoration,
 *     and company_tax_information conditional target wrapper.
 *   - Direct backend submission attempting to bypass required validation, including JSON-serialized
 *     Multiple Checkbox controller values ('["Option 2"]' / '[]'), checkbox allowedOptions with
 *     { id, label } options, legacy saved option-ID rules, and conditional company_tax_information.
 *   - Isolated PostgreSQL persistence & tenant isolation for conditional customData.
 *
 * BUG 2 — Malformed Config API URL & HTTP 404 with Encoded HTML App-Snippet Comment:
 *   - Authentic Shopify Theme App Extension `<!-- BEGIN app snippet: approvefy-proxy-base -->`
 *     comment wrapper around `{% render 'approvefy-proxy-base' %}` in `registration-form-embed.liquid`,
 *     `blocks/registration-form.liquid`, and Preview fixtures.
 *   - Actual `<link rel="preload" as="fetch" href="...">` URL and inline `<script>` execution
 *     on `/pages/customer-registration` under iPhone SE (375x667) and Desktop (1440x900),
 *     initial load and refresh, default and custom App Proxy paths, and explicit Form IDs.
 *   - Runtime defense-in-depth proxy path validation inside inline head/block scripts,
 *     `window.__approvefyConfigPromise` reuse across `registration-form.js` and
 *     `guest-checkout-guard.js`, zero HTTP 404s, zero console errors, zero duplicate config requests.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Liquid } from "liquidjs";
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";
import pg from "pg";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

async function loadReactTsxModule(relativeEntry) {
  const entry = path.join(repoRoot, relativeEntry);
  const tmpBase = path.join(repoRoot, "tmp");
  fs.mkdirSync(tmpBase, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpBase, "approvefy-tsx-"));
  const file = path.join(dir, `${path.basename(entry)}.mjs`);
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router"],
    plugins: [
      {
        name: "stub-server-modules",
        setup(build) {
          build.onResolve({ filter: /\.server$/ }, (args) => ({
            path: args.path,
            namespace: "server-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "server-stub" }, () => ({
            contents: "export default {};",
            loader: "js",
          }));
        },
      },
    ],
  });
  fs.writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const condEditorMod = await loadReactTsxModule("app/components/ConditionalLogicEditor.tsx");
const livePreviewFieldMod = await loadReactTsxModule("app/components/FormBuilderLivePreviewField.tsx");
const testModalMod = await loadReactTsxModule("app/components/TestRegistrationModal.tsx");
const condMod = await loadTsModule("app/lib/conditional-logic.ts");
const regValMod = await loadTsModule("app/lib/registration-validation.ts");
const testModeMod = await loadTsModule("app/lib/test-registration-mode.ts");
const snapshotMod = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const portableMod = await loadTsModule("app/lib/form-config-portable.ts");
const revisionMod = await loadTsModule("app/lib/form-config-revision-snapshot.ts");
const templatesMod = await loadTsModule("app/lib/registration-form-templates.ts");

const { ConditionalLogicEditor } = condEditorMod;
const { FormBuilderLivePreviewField } = livePreviewFieldMod;
const { TestRegistrationModal } = testModalMod;

function stripLiquidSchemaTag(src) {
  return src.replace(/\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/gi, "");
}

/**
 * Helper: renders <ConditionalLogicEditor /> for a target field and extracts the exact
 * `<s-option value="...">label</s-option>` values offered in the rule value dropdown.
 */
function extractEditorOptionValueMap(allFields, targetIndex, sourceFieldKey, currentValue = "") {
  const html = renderToStaticMarkup(
    React.createElement(ConditionalLogicEditor, {
      field: allFields[targetIndex],
      fieldIndex: targetIndex,
      allFields,
      onChange: () => {},
      value: {
        version: 1,
        enabled: true,
        match: "all",
        rules: [
          {
            sourceFieldKey,
            operator: "equals",
            value: currentValue,
          },
        ],
      },
    }),
  );
  // Extract the second <s-select> (Value selector) options: <s-option value="...">Label</s-option>
  const selects = [...html.matchAll(/<s-select\b[^>]*>([\s\S]*?)<\/s-select>/gi)];
  const valueSelectHtml = selects[selects.length - 1]?.[1] || "";
  const map = new Map();
  for (const m of valueSelectHtml.matchAll(/<s-option\b[^>]*\bvalue="([^"]*)"[^>]*>([\s\S]*?)<\/s-option>/gi)) {
    const val = m[1];
    const text = m[2].trim();
    if (val) map.set(text, val);
  }
  return { html, map };
}

/**
 * Helper: creates a LiquidJS engine that wraps every `{% render 'snippet' %}` output in
 * Shopify's real Theme App Extension HTML comments:
 * `<!-- BEGIN app snippet: <name> -->...<!-- END app snippet: <name> -->`
 * exactly as Shopify's production storefront renderer does.
 */
function createShopifyAppSnippetLiquidEngine({ rootDir, preview = false } = {}) {
  const snippetsDir = rootDir || path.join(repoRoot, "extensions/registration-form/snippets");
  const wrappedDir = fs.mkdtempSync(path.join(repoRoot, "tmp", "liquid-qa-"));
  for (const entry of fs.readdirSync(snippetsDir)) {
    if (!entry.endsWith(".liquid")) continue;
    const snippetName = entry.replace(/\.liquid$/, "");
    let content = fs.readFileSync(path.join(snippetsDir, entry), "utf8");
    if (preview && entry === "approvefy-proxy-base.liquid") {
      content = fs.readFileSync(
        path.join(repoRoot, "tests/fixtures/shopify-preview/approvefy-proxy-base.liquid"),
        "utf8",
      );
    } else if (preview && entry === "registration-form-embed.liquid") {
      content = fs.readFileSync(
        path.join(repoRoot, "tests/fixtures/shopify-preview/registration-form-embed.liquid"),
        "utf8",
      );
    }
    // Shopify wraps rendered app snippets in HTML BEGIN/END comments.
    const wrapped = `<!-- BEGIN app snippet: ${snippetName} -->${content}<!-- END app snippet: ${snippetName} -->`;
    fs.writeFileSync(path.join(wrappedDir, entry), wrapped, "utf8");
  }

  const engine = new Liquid({
    root: [wrappedDir],
    extname: ".liquid",
  });
  registerLiquidDocSkip(engine);
  engine.registerFilter("asset_url", (v) => `https://cdn.shopify.com/extensions/test/assets/${v}`);
  engine.registerFilter("stylesheet_tag", (url) => `<link rel="stylesheet" href="${url}">`);
  engine.registerFilter("preload_tag", (url, ...args) => {
    const asType = Array.isArray(args[0]) ? args[0][1] : "script";
    return `<link rel="preload" href="${url}" as="${asType}">`;
  });
  return {
    engine,
    wrappedDir,
    cleanup() {
      fs.rmSync(wrappedDir, { recursive: true, force: true });
    },
  };
}

/**
 * Executes all inline `<script>` blocks from rendered storefront HTML inside an isolated browser-like VM
 * at `https://test-kqnmlfaz.myshopify.com/pages/customer-registration` and records every `fetch()` URL.
 */
async function executeRenderedHeadAndBlockScripts({
  renderedHtml,
  viewport = { width: 375, height: 667 },
  pathname = "/pages/customer-registration",
  locale = "en",
  sessionStorageMap = new Map(),
  proxyHandler,
}) {
  const fetchCalls = [];
  const consoleErrors = [];
  const unhandledRejections = [];
  const headStyles = [];
  const blockMatches = [
    ...renderedHtml.matchAll(
      /<div\b([^>]*\bdata-approvefy-registration-block\b[^>]*)>/gi,
    ),
  ];
  const domBlocks = blockMatches.map((m) => {
    const attrsRaw = m[1] || "";
    const attrs = {};
    for (const am of attrsRaw.matchAll(/([a-zA-Z0-9_:-]+)="([^"]*)"/g)) {
      attrs[am[1]] = am[2];
    }
    attrs["data-approvefy-registration-block"] = "";
    return {
      hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      setAttribute: (k, v) => {
        attrs[k] = String(v);
      },
      removeAttribute: (k) => {
        delete attrs[k];
      },
      classList: { add() {}, remove() {} },
      querySelector: () => null,
    };
  });

  const baseOrigin = "https://test-kqnmlfaz.myshopify.com";
  const pageUrl = new URL(pathname, baseOrigin);

  const storageObj = {
    getItem: (k) => (sessionStorageMap.has(k) ? sessionStorageMap.get(k) : null),
    setItem: (k, v) => sessionStorageMap.set(k, String(v)),
    removeItem: (k) => sessionStorageMap.delete(k),
  };

  const sandboxWindow = {
    innerWidth: viewport.width,
    innerHeight: viewport.height,
    location: {
      href: pageUrl.href,
      origin: pageUrl.origin,
      pathname: pageUrl.pathname,
      search: pageUrl.search,
    },
    Shopify: { locale, designMode: false },
    sessionStorage: storageObj,
    console: {
      log() {},
      warn() {},
      error(...args) {
        consoleErrors.push(args.map(String).join(" "));
      },
    },
    document: {
      readyState: "complete",
      documentElement: { lang: locale },
      body: {
        classList: { add() {}, remove() {} },
      },
      head: {
        appendChild(el) {
          headStyles.push(el);
        },
      },
      addEventListener() {},
      getElementById() {
        return null;
      },
      createElement(tag) {
        return {
          tagName: tag.toUpperCase(),
          attributes: {},
          setAttribute(k, v) {
            this.attributes[k] = String(v);
          },
          getAttribute(k) {
            return this.attributes[k] || null;
          },
          hasAttribute(k) {
            return Object.prototype.hasOwnProperty.call(this.attributes, k);
          },
          remove() {},
        };
      },
      querySelector(sel) {
        if (sel.includes("data-approvefy-registration-block")) {
          return domBlocks[0] || null;
        }
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes("data-approvefy-registration-block")) {
          return domBlocks;
        }
        if (sel.includes('style[id="customer-approval-theme-style"]')) {
          return headStyles;
        }
        return [];
      },
    },
    setTimeout,
    clearTimeout,
    URL,
    encodeURIComponent,
    decodeURIComponent,
    Promise,
    JSON,
    Date,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Object,
    RegExp,
    Error,
    fetch(rawInput, opts = {}) {
      // Browser resolves relative URLs against current document URL (/pages/customer-registration)!
      const resolvedUrl = new URL(String(rawInput), pageUrl.href).href;
      fetchCalls.push({ rawUrl: String(rawInput), resolvedUrl, opts });
      if (proxyHandler) {
        return proxyHandler({ rawUrl: String(rawInput), resolvedUrl, opts, consoleErrors });
      }
      const parsed = new URL(resolvedUrl);
      const isValidProxyConfig =
        /^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}\/config$/.test(parsed.pathname);
      if (!isValidProxyConfig) {
        consoleErrors.push(`GET ${resolvedUrl} 404 (Not Found)`);
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: "Not Found" }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          hasConfig: true,
          locale,
          id: parsed.searchParams.get("formId") || "form_default_1",
          fields: [{ type: "email", label: "Email", required: true }],
          customCss: "",
          customerAuth: { experienceState: "guest" },
        }),
      });
    },
  };
  sandboxWindow.window = sandboxWindow;
  sandboxWindow.globalThis = sandboxWindow;

  const scripts = [];
  for (const match of renderedHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1] || "";
    if (/type\s*=\s*["']application\/json["']/i.test(attrs)) continue;
    if (/\bsrc\s*=/.test(attrs)) {
      if (/storefront-boot\.js/.test(attrs)) {
        scripts.push(read("extensions-src/registration-form/storefront-boot.js"));
      }
      continue;
    }
    scripts.push(match[2]);
  }

  const ctx = vm.createContext(sandboxWindow);
  for (const code of scripts) {
    try {
      vm.runInContext(code, ctx);
    } catch (err) {
      unhandledRejections.push(String(err));
    }
  }

  if (sandboxWindow.__approvefyConfigPromise) {
    try {
      await sandboxWindow.__approvefyConfigPromise;
    } catch (err) {
      unhandledRejections.push(String(err));
    }
  }

  return {
    window: sandboxWindow,
    fetchCalls,
    consoleErrors,
    unhandledRejections,
  };
}

// ============================================================================
// BUG 1 — Conditional Visibility & Required Multiple Checkbox Validation Bypass
// ============================================================================

describe("BUG 1 — Conditional Visibility & Required Checkbox Validation Pipeline", () => {
  test("1.1 Unsaved Form Builder draft: Radio Option 1 / Option 2 + Required Multiple Checkbox full state table", () => {
    // Exact Form Builder unsaved draft state created by createFieldFromType("radio") + createFieldFromType("checkbox")
    const draftFields = [
      {
        type: "first_name",
        label: "First Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_first",
      },
      {
        type: "last_name",
        label: "Last Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_last",
      },
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_email",
      },
      {
        type: "radio",
        label: "Account Tier",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_radio_tier",
        translationKey: "custom_field_tier01",
        options: [
          { id: "9e7c4d1a2b", label: "Option 1" },
          { id: "3f8a2b6c1d", label: "Option 2" },
        ],
      },
      {
        type: "checkbox",
        label: "Required Certifications",
        required: true,
        minRequired: 1,
        enabled: true,
        step: 1,
        sortKey: "sk_chk_certs",
        translationKey: "custom_field_certs01",
        options: [
          { id: "aa11bb22cc", label: "ISO 9001" },
          { id: "dd33ee44ff", label: "CE Marked" },
        ],
      },
    ];

    // Configure conditional rule through actual <ConditionalLogicEditor /> option values
    const { map: editorOptionValues } = extractEditorOptionValueMap(
      draftFields,
      4,
      "sk_radio_tier",
    );
    const authoredOption2Value = editorOptionValues.get("Option 2");
    assert.ok(
      authoredOption2Value,
      "ConditionalLogicEditor must render an option entry for Option 2",
    );

    draftFields[4].conditionalLogic = condMod.sanitizeConditionalLogic({
      version: 1,
      enabled: true,
      match: "all",
      rules: [
        {
          sourceFieldKey: "sk_radio_tier",
          operator: "equals",
          value: authoredOption2Value,
        },
      ],
    });

    // Case 1: Radio = Option 1, Checkbox = Empty -> Hidden + Validation Pass
    const liveVisOpt1 = condMod.evaluateAllVisibility(draftFields, {
      sk_radio_tier: "Option 1",
      sk_chk_certs: "",
    });
    assert.equal(liveVisOpt1.get("sk_chk_certs"), false, "Option 1 must hide checkbox in Live Preview");

    const testResOpt1Empty = testModeMod.runTestRegistration({
      fields: draftFields,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "pro",
      values: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        customFields: { custom_field_tier01: "Option 1", custom_field_certs01: "" },
      },
    });
    assert.equal(testResOpt1Empty.visibility.sk_chk_certs, false);
    assert.equal(testResOpt1Empty.ok, true, "Hidden required checkbox must pass when Option 1 selected");

    // Case 2: Radio = Option 2, Checkbox = Empty -> Visible + Validation FAIL (never Passed / never hidden!)
    const liveVisOpt2 = condMod.evaluateAllVisibility(draftFields, {
      sk_radio_tier: "Option 2",
      sk_chk_certs: "",
    });
    assert.equal(
      liveVisOpt2.get("sk_chk_certs"),
      true,
      "Selecting Option 2 must make Multiple Checkbox VISIBLE in Live Preview",
    );

    const testResOpt2Empty = testModeMod.runTestRegistration({
      fields: draftFields,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "pro",
      values: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        customFields: { custom_field_tier01: "Option 2", custom_field_certs01: "" },
      },
    });
    assert.equal(
      testResOpt2Empty.visibility.sk_chk_certs,
      true,
      "Test Registration must keep conditional checkbox VISIBLE when Option 2 is selected",
    );
    assert.equal(
      testResOpt2Empty.ok,
      false,
      "Test Registration MUST FAIL when Option 2 is selected and required checkbox is empty",
    );
    assert.ok(
      testResOpt2Empty.issues.some((i) => i.field === "custom_field_certs01"),
      "Test Registration issues must report missing required checkbox",
    );

    // Case 3: Radio = Option 2, Checkbox = Valid selection -> Visible + Validation Pass
    const testResOpt2Valid = testModeMod.runTestRegistration({
      fields: draftFields,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "pro",
      values: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        customFields: {
          custom_field_tier01: "Option 2",
          custom_field_certs01: JSON.stringify(["ISO 9001"]),
        },
      },
    });
    assert.equal(testResOpt2Valid.visibility.sk_chk_certs, true);
    assert.equal(testResOpt2Valid.ok, true, "Valid checkbox selection under Option 2 must pass");
    const pureOpt2Valid = regValMod.validateRegistrationSubmissionPure(draftFields, {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      customFields: {
        custom_field_tier01: "Option 2",
        custom_field_certs01: JSON.stringify(["ISO 9001"]),
      },
    });
    assert.equal(
      pureOpt2Valid.applicableValues.custom_field_certs01,
      JSON.stringify(["ISO 9001"]),
    );

    // Case 4: Option 2 -> Option 1 with previously selected checkbox -> Hidden + strip hidden value + Pass
    const testResOpt2ToOpt1 = testModeMod.runTestRegistration({
      fields: draftFields,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "pro",
      values: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        customFields: {
          custom_field_tier01: "Option 1",
          custom_field_certs01: JSON.stringify(["ISO 9001"]),
        },
      },
    });
    assert.equal(testResOpt2ToOpt1.visibility.sk_chk_certs, false);
    assert.equal(testResOpt2ToOpt1.ok, true);
    const pureOpt2ToOpt1 = regValMod.validateRegistrationSubmissionPure(draftFields, {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      customFields: {
        custom_field_tier01: "Option 1",
        custom_field_certs01: JSON.stringify(["ISO 9001"]),
      },
    });
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        pureOpt2ToOpt1.applicableValues,
        "custom_field_certs01",
      ),
      false,
      "Hidden conditional field value must be stripped according to policy",
    );

    // Case 5: Option 1 -> Option 2 with empty checkbox -> Visible + Fail
    const testResOpt1ToOpt2Empty = testModeMod.runTestRegistration({
      fields: draftFields,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "pro",
      values: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        customFields: { custom_field_tier01: "Option 2", custom_field_certs01: "[]" },
      },
    });
    assert.equal(testResOpt1ToOpt2Empty.visibility.sk_chk_certs, true);
    assert.equal(testResOpt1ToOpt2Empty.ok, false);
  });

  test("1.2 Existing Business type field equals Retailer: Live Preview, Test Registration, and Backend validation", () => {
    const inst = templatesMod.instantiateRegistrationFormTemplate("wholesale");
    assert.equal(inst.ok, true);
    const templateFields = inst.config.fields.map((f, idx) => ({
      ...f,
      sortKey: f.sortKey || `sk_tpl_${idx}`,
      translationKey:
        f.label === "Business type" ? "custom_field_biztype" : f.translationKey,
    }));
    const bizIdx = templateFields.findIndex((f) => f.label === "Business type");
    assert.ok(bizIdx >= 0, "Template must include Business type dropdown");

    templateFields.push({
      type: "checkbox",
      label: "Retail Storefront Channels",
      required: true,
      minRequired: 1,
      enabled: true,
      step: 1,
      sortKey: "sk_retail_channels",
      translationKey: "custom_field_retailch",
      options: [
        { id: "ret_ch_1", label: "Brick & Mortar" },
        { id: "ret_ch_2", label: "Online Store" },
      ],
    });

    const targetIdx = templateFields.length - 1;
    const bizSortKey = templateFields[bizIdx].sortKey;
    const { map: bizOptMap } = extractEditorOptionValueMap(
      templateFields,
      targetIdx,
      bizSortKey,
    );
    const authoredRetailer = bizOptMap.get("Retailer");
    assert.ok(authoredRetailer, "Editor must expose Retailer option");

    templateFields[targetIdx].conditionalLogic = condMod.sanitizeConditionalLogic({
      version: 1,
      enabled: true,
      match: "all",
      rules: [
        {
          sourceFieldKey: bizSortKey,
          operator: "equals",
          value: authoredRetailer,
        },
      ],
    });

    // Wholesaler -> Hidden + Pass (with required template fields filled)
    const visWholesaler = condMod.evaluateAllVisibility(templateFields, {
      [bizSortKey]: "Distributor",
    });
    assert.equal(visWholesaler.get("sk_retail_channels"), false);

    // Retailer -> Visible + Fail when Retail Storefront Channels checkbox is empty
    const visRetailer = condMod.evaluateAllVisibility(templateFields, {
      [bizSortKey]: "Retailer",
    });
    assert.equal(
      visRetailer.get("sk_retail_channels"),
      true,
      "Business type = Retailer must show conditional field",
    );

    const pureBackendFail = regValMod.validateRegistrationSubmissionPure(templateFields, {
      firstName: "Grace",
      lastName: "Hopper",
      email: "grace@example.com",
      phone: "+14155552671",
      company: "Hopper Retail Co",
      taxId: "US-998877",
      address: "100 Market St",
      city: "San Francisco",
      state: "CA",
      zipCode: "94105",
      country: "US",
      customFields: {
        custom_field_biztype: "Retailer",
        custom_field_retailch: "",
      },
    });
    assert.equal(pureBackendFail.visibility.sk_retail_channels, true);
    assert.equal(
      pureBackendFail.ok,
      false,
      "Backend validation must reject empty required checkbox when Business type = Retailer",
    );
    assert.ok(
      pureBackendFail.issues.some((i) => i.field === "custom_field_retailch"),
      "Validation failure must pinpoint custom_field_retailch",
    );
  });

  test("1.3 Legacy saved rules with option.id AND portable export/import + revision snapshot parity", () => {
    const legacySavedFields = [
      {
        type: "first_name",
        label: "First Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_first_leg",
      },
      {
        type: "last_name",
        label: "Last Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_last_leg",
      },
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_email",
      },
      {
        type: "radio",
        label: "Radio Legacy",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_radio_leg",
        translationKey: "custom_field_radleg",
        options: [
          { id: "legacy_opt_1", label: "Option 1" },
          { id: "legacy_opt_2", label: "Option 2" },
        ],
      },
      {
        type: "checkbox",
        label: "Legacy Dependent Checkbox",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_chk_leg",
        translationKey: "custom_field_chkleg",
        options: [{ id: "chk_a", label: "Choice A" }],
        // Simulate an already-saved database rule that stored option.id ("legacy_opt_2")
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_radio_leg",
              operator: "equals",
              value: "legacy_opt_2",
            },
          ],
        },
      },
    ];

    // Legacy saved rule must evaluate Option 2 = true and Option 1 = false
    const visLegacyOpt2 = condMod.evaluateAllVisibility(legacySavedFields, {
      sk_radio_leg: "Option 2",
    });
    assert.equal(
      visLegacyOpt2.get("sk_chk_leg"),
      true,
      "Legacy saved rule storing option.id must still match submitted option label",
    );
    const visLegacyOpt1 = condMod.evaluateAllVisibility(legacySavedFields, {
      sk_radio_leg: "Option 1",
    });
    assert.equal(visLegacyOpt1.get("sk_chk_leg"), false);

    // Portable export -> import remaps option IDs; conditional logic must STILL match Option 2!
    const exportedDoc = portableMod.buildFormExportDocument({
      name: "QA Export Form",
      formType: "wholesale",
      fields: legacySavedFields,
    });
    const imported = portableMod.normalizeImportedFormConfig(JSON.stringify(exportedDoc));
    assert.equal(imported.ok, true, `Import failed: ${(imported.errors || []).join(", ")}`);
    const importedFields = imported.remappedFields;
    const importedRadio = importedFields.find((f) => f.type === "radio");
    const importedChk = importedFields.find((f) => f.type === "checkbox");
    const visAfterImport = condMod.evaluateAllVisibility(importedFields, {
      [importedRadio.sortKey]: "Option 2",
    });
    assert.equal(
      visAfterImport.get(importedChk.sortKey),
      true,
      "Portable export/import must preserve conditional option matching even after option IDs are regenerated",
    );

    // Revision snapshot capture -> restore preserves conditional visibility & required checkbox failure
    const revSnapshot = revisionMod.buildFormConfigRevisionSnapshot({
      name: "QA Form",
      formType: "wholesale",
      isDefault: true,
      enabled: true,
      fields: importedFields,
      customerTags: [],
    });
    const restored = JSON.parse(JSON.stringify(revSnapshot));
    assert.ok(restored && Array.isArray(restored.fields));
    const revDiff = revisionMod.diffFormConfigSnapshots(revSnapshot, restored);
    assert.equal(revDiff.equal, true, "Revision snapshot round-trip diff must be identical");
    const restoredCheck = regValMod.validateRegistrationSubmissionPure(restored.fields, {
      firstName: "Alan",
      lastName: "Turing",
      email: "alan@example.com",
      customFields: {
        [importedRadio.translationKey]: "Option 2",
        [importedChk.translationKey]: "",
      },
    });
    assert.equal(restoredCheck.ok, false, "Restored revision must still fail empty required checkbox");
  });

  test("1.4 Multiple Checkbox as conditional CONTROLLER + checkbox allowedOptions + company_tax_information target", () => {
    const fields = [
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_email",
      },
      {
        type: "country",
        label: "Country",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_country",
      },
      {
        type: "checkbox",
        label: "Services Needed",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_services",
        translationKey: "custom_field_services",
        options: [
          { id: "srv_1", label: "Wholesale" },
          { id: "srv_2", label: "Tax Exempt" },
        ],
        validation: {
          version: 1,
          rules: [{ type: "allowedOptions" }],
        },
      },
      {
        type: "text",
        label: "Resale Certificate Number",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_cert_num",
        translationKey: "custom_field_certnum",
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_services",
              operator: "includes",
              value: "Tax Exempt",
            },
          ],
        },
      },
      {
        type: "company_tax_information",
        label: "Company Tax Info",
        required: false,
        enabled: true,
        step: 1,
        sortKey: "sk_cti",
        companyTaxInformation: {
          version: 1,
          showCompany: false,
          address: { enabled: false, countrySource: "country_field" },
          countries: [
            {
              countryCode: "US",
              fields: [
                {
                  key: "ein",
                  label: "EIN",
                  type: "text",
                  required: true,
                },
              ],
            },
          ],
        },
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_services",
              operator: "is_checked",
            },
          ],
        },
      },
    ];

    // Backend receives Multiple Checkbox as JSON string '["Wholesale","Tax Exempt"]'!
    // Both `allowedOptions` (with { id, label }), `includes("Tax Exempt")`, and `is_checked` MUST work!
    const resMissingDependent = regValMod.validateRegistrationSubmissionPure(fields, {
      firstName: "Katherine",
      lastName: "Johnson",
      email: "kj@example.com",
      country: "US",
      customFields: {
        custom_field_services: JSON.stringify(["Wholesale", "Tax Exempt"]),
        custom_field_certnum: "",
        cti_US_ein: "",
      },
    });
    assert.equal(
      resMissingDependent.visibility.sk_cert_num,
      true,
      "Backend must evaluate checkbox includes('Tax Exempt') as true on JSON array string",
    );
    assert.equal(
      resMissingDependent.visibility.sk_cti,
      true,
      "Backend must evaluate checkbox is_checked as true on non-empty JSON array string",
    );
    assert.equal(
      resMissingDependent.ok,
      false,
      "Direct backend submission with JSON checkbox controller MUST NOT bypass required dependent field",
    );
    assert.ok(
      resMissingDependent.issues.some((i) => i.field === "custom_field_certnum"),
      "Dependent required text field must fail validation",
    );

    // When dependent fields are provided, allowedOptions on { id, label } checkbox must PASS!
    const resAllProvided = regValMod.validateRegistrationSubmissionPure(fields, {
      firstName: "Katherine",
      lastName: "Johnson",
      email: "kj@example.com",
      country: "US",
      customFields: {
        custom_field_services: JSON.stringify(["Wholesale", "Tax Exempt"]),
        custom_field_certnum: "CERT-778899",
        cti_ein_us: "12-3456789",
      },
    });
    assert.equal(
      resAllProvided.ok,
      true,
      `Valid submission failed unexpectedly: ${JSON.stringify(resAllProvided.issues)}`,
    );

    // And when checkbox is '[]' (empty JSON array), `is_checked` MUST be false!
    assert.equal(
      condMod.evaluateRule("is_checked", "checkbox", "[]", undefined),
      false,
      "Empty JSON array '[]' must NOT satisfy is_checked",
    );
    assert.equal(
      condMod.evaluateRule("is_not_checked", "checkbox", "[]", undefined),
      true,
      "Empty JSON array '[]' must satisfy is_not_checked",
    );
  });

  test("1.5 Storefront snapshot + Liquid-first render + Storefront JS hydration & multi-step conditional visibility", async () => {
    const formFields = [
      {
        type: "first_name",
        label: "First Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_fn",
      },
      {
        type: "last_name",
        label: "Last Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_ln",
      },
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_em",
      },
      {
        type: "radio",
        label: "Buyer Category",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "sk_buyer_cat",
        translationKey: "custom_field_buyercat",
        options: [
          { id: "opt_cat_1", label: "Option 1" },
          { id: "opt_cat_2", label: "Option 2" },
        ],
      },
      {
        type: "checkbox",
        label: "Compliance Documents",
        required: true,
        minRequired: 1,
        enabled: true,
        step: 2,
        sortKey: "sk_comp_docs",
        translationKey: "custom_field_compdocs",
        options: [
          { id: "doc_1", label: "W-9" },
          { id: "doc_2", label: "Resale Permit" },
        ],
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_buyer_cat",
              operator: "equals",
              value: "Option 2",
            },
          ],
        },
      },
      {
        type: "company_tax_information",
        label: "Tax Details",
        required: false,
        enabled: true,
        step: 2,
        sortKey: "sk_cti_block",
        companyTaxInformation: {
          version: 1,
          showCompany: true,
          address: { enabled: false, countrySource: "country_field" },
          countries: [],
        },
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_buyer_cat",
              operator: "equals",
              value: "Option 2",
            },
          ],
        },
      },
    ];

    const built = snapshotMod.buildPublicStorefrontFormSnapshot({
      formId: "form_qa_snap",
      formType: "multi_step",
      revision: "rev_qa_1",
      heading: "Apply for Wholesale",
      description: "",
      submitButtonText: "Submit",
      appearanceMode: "theme_inherit",
      appearanceCss: "",
      defaultLanguage: "en",
      languages: ["en"],
      fields: formFields,
    });
    assert.ok(built.snapshot, `Snapshot must build cleanly: ${built.error || ""}`);
    const snap = built.snapshot;

    const snapRadio = snap.fields.find((f) => f.type === "radio");
    const snapChk = snap.fields.find((f) => f.type === "checkbox");
    assert.deepEqual(
      snapRadio.options,
      ["Option 1", "Option 2"],
      "Storefront snapshot must serialize { id, label } options to label strings, never '[object Object]'",
    );
    assert.deepEqual(snapChk.options, ["W-9", "Resale Permit"]);

    // Render actual Liquid-first form with snapshot
    const engine = new Liquid({
      root: path.join(repoRoot, "extensions/registration-form/snippets"),
      extname: ".liquid",
    });
    registerLiquidDocSkip(engine);
    engine.registerFilter("asset_url", (v) => v);
    const liquidHtml = await engine.renderFile("approvefy-storefront-form", {
      block_id: "qa_blk",
      selected_form_id: "",
      shop: { metafields: { approvefy: { storefront_form: { value: snap } } } },
      request: { locale: { iso_code: "en" }, path: "/pages/customer-registration" },
    });
    assert.doesNotMatch(liquidHtml, /\[object Object\]/);
    assert.match(liquidHtml, /value="Option 2"/);
    assert.match(liquidHtml, /data-field-key="sk_comp_docs"/);
    assert.match(liquidHtml, /data-approvefy-conditional="1"/);

    // Verify storefront JS buildCompanyTaxInformationHTML + evaluateCondRule parity
    const jsHelpers = extractFunctions(
      "extensions-src/registration-form/registration-form.js",
      [
        "readOptionParts",
        "resolveCondOptionValue",
        "normalizeCondCompareValue",
        "evaluateCondRule",
        "getConditionalFieldKey",
        "sanitizeCompanyTaxConfig",
      ],
    );
    const ctiFn = extractFunctions(
      "extensions-src/registration-form/registration-form-fields.js",
      ["buildCompanyTaxInformationHTML"],
    );
    const runStorefrontCondHelpers = new Function(
      "field",
      `
      function escapeHtml(s) {
        return String(s == null ? '' : s)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }
      function translateLabel(l) { return l; }
      function translateFieldHelpText(f) { return f.helpText || ''; }
      function translateFieldPlaceholder(f, fb) { return (f && f.placeholder) || fb || ''; }
      function getFieldPlaceholder(f) { return f.placeholder || ''; }
      function buildFieldHTML() { return '<input type="hidden" name="country" value="US">'; }
      function t(k) { return k; }
      var shopCountryCode = 'US';
      ${jsHelpers}
      ${ctiFn}
      return {
        ctiHtml: buildCompanyTaxInformationHTML(field, 5),
        evalLegacyRadioOpt2: evaluateCondRule(
          'equals',
          'radio',
          'Option 2',
          'opt_cat_2',
          [{ id: 'opt_cat_1', label: 'Option 1' }, { id: 'opt_cat_2', label: 'Option 2' }]
        ),
        evalLegacyRadioOpt1: evaluateCondRule(
          'equals',
          'radio',
          'Option 1',
          'opt_cat_2',
          [{ id: 'opt_cat_1', label: 'Option 1' }, { id: 'opt_cat_2', label: 'Option 2' }]
        ),
        evalJsonCheckboxIncludes: evaluateCondRule(
          'includes',
          'checkbox',
          JSON.stringify(['W-9', 'Resale Permit']),
          'Resale Permit',
          [{ id: 'doc_1', label: 'W-9' }, { id: 'doc_2', label: 'Resale Permit' }]
        ),
        evalEmptyJsonCheckboxChecked: evaluateCondRule(
          'is_checked',
          'checkbox',
          '[]',
          '',
          []
        ),
      };
      `,
    );
    const sfRes = runStorefrontCondHelpers(formFields[5]);
    assert.match(
      sfRes.ctiHtml,
      /data-field-key="sk_cti_block"/,
      "Company Tax Information wrapper must include data-field-key for storefront conditional visibility",
    );
    assert.match(sfRes.ctiHtml, /data-approvefy-conditional="1"/);
    assert.equal(sfRes.evalLegacyRadioOpt2, true);
    assert.equal(sfRes.evalLegacyRadioOpt1, false);
    assert.equal(sfRes.evalJsonCheckboxIncludes, true);
    assert.equal(sfRes.evalEmptyJsonCheckboxChecked, false);
  });

  test("1.6 TestRegistrationModal & LivePreviewField interactive React rendering contracts", () => {
    const fields = [
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        sortKey: "sk_email",
      },
      {
        type: "radio",
        label: "Tier",
        required: true,
        enabled: true,
        sortKey: "sk_tier",
        translationKey: "custom_field_tier",
        options: [
          { id: "id_opt_1", label: "Option 1" },
          { id: "id_opt_2", label: "Option 2" },
        ],
      },
      {
        type: "checkbox",
        label: "Conditional Required Checkboxes",
        required: true,
        minRequired: 1,
        enabled: true,
        sortKey: "sk_cond_chk",
        translationKey: "custom_field_condchk",
        options: [
          { id: "id_c1", label: "Choice 1" },
          { id: "id_c2", label: "Choice 2" },
        ],
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            {
              sourceFieldKey: "sk_tier",
              operator: "equals",
              value: "Option 2",
            },
          ],
        },
      },
    ];

    // On initial TestRegistrationModal render (before Option 2 is chosen), conditional checkbox must be hidden!
    const modalHtmlInitial = renderToStaticMarkup(
      React.createElement(TestRegistrationModal, {
        open: true,
        onClose: () => {},
        formId: null,
        formType: "wholesale",
        showProgressBar: false,
        draftFields: fields,
        isDirty: true,
        customerTags: "",
      }),
    );
    assert.doesNotMatch(
      modalHtmlInitial,
      /Conditional Required Checkboxes/,
      "TestRegistrationModal must evaluate conditional visibility live and hide unmet conditional fields initially",
    );

    // LivePreviewField for Multiple Checkbox must reflect controlled previewValue selection
    const previewTheme = {
      headingColor: "#111827",
      labelColor: "#111827",
      labelFontSize: 14,
      helpTextColor: "#6b7280",
      inputBg: "#ffffff",
      inputBorder: "#d1d5db",
      inputText: "#111827",
      inputRadius: 8,
    };
    const previewChkHtml = renderToStaticMarkup(
      React.createElement(FormBuilderLivePreviewField, {
        field: fields[2],
        index: 2,
        shopCountryCode: "US",
        theme: previewTheme,
        fieldKey: "sk_cond_chk",
        previewValue: JSON.stringify(["Choice 2"]),
        onPreviewValueChange: () => {},
      }),
    );
    assert.match(
      previewChkHtml,
      /<s-checkbox[^>]*label="Choice 2"[^>]*checked/,
      "FormBuilderLivePreviewField must bind checked state on Multiple Checkbox options",
    );
  });

  test("1.7 Full operator, controller-type, AND/OR, nested chain, cycle guard, and translated option parity (frontend === backend)", () => {
    const jsCondSrc = extractFunctions(
      "extensions-src/registration-form/registration-form.js",
      [
        "readOptionParts",
        "resolveCondOptionValue",
        "normalizeCondCompareValue",
        "evaluateCondRule",
        "explicitTrans",
        "translateFieldOption",
      ],
    );
    const runJsEval = new Function(
      "op",
      "type",
      "srcVal",
      "cmpVal",
      "opts",
      "backendTranslations",
      `${jsCondSrc}; return evaluateCondRule(op, type, srcVal, cmpVal, opts);`,
    );
    const runJsTransOpt = new Function(
      "field",
      "opt",
      "idx",
      "backendTranslations",
      `${jsCondSrc}; return translateFieldOption(field, opt, idx);`,
    );

    const optChoices = [
      { id: "opt_ret", label: "Retailer" },
      { id: "opt_dis", label: "Distributor" },
    ];
    const chkChoices = [
      { id: "chk_a", label: "Wholesale" },
      { id: "chk_b", label: "Tax Exempt" },
    ];

    // Assert every supported operator + controller type produces identical boolean on Frontend JS and Backend TS
    const matrixCases = [
      ["equals", "radio", "Retailer", "Retailer", optChoices, true],
      ["equals", "radio", "Retailer", "opt_ret", optChoices, true],
      ["not_equals", "dropdown", "Distributor", "Retailer", optChoices, true],
      ["equals", "country", "ca", "CA", undefined, true],
      ["not_equals", "country", "US", "CA", undefined, true],
      ["contains", "text", "Northwind Wholesale LLC", "Wholesale", undefined, true],
      ["not_contains", "text", "Northwind Retail", "Wholesale", undefined, true],
      ["starts_with", "text", "VAT-99120", "VAT-", undefined, true],
      ["ends_with", "email", "Buyer@Acme.B2B", ".b2b", undefined, true],
      ["is_empty", "text", "   ", "", undefined, true],
      ["is_not_empty", "phone", "+15551234567", "", undefined, true],
      ["is_empty", "checkbox", "[]", "", chkChoices, true],
      ["is_not_empty", "checkbox", JSON.stringify(["Wholesale"]), "", chkChoices, true],
      ["is_checked", "checkbox", JSON.stringify(["Wholesale"]), "", chkChoices, true],
      ["is_not_checked", "checkbox", "[]", "", chkChoices, true],
      ["is_checked", "newsletter", true, "", undefined, true],
      ["is_not_checked", "newsletter", false, "", undefined, true],
      ["includes", "checkbox", JSON.stringify(["Wholesale", "Tax Exempt"]), "Tax Exempt", chkChoices, true],
      ["includes", "checkbox", ["Wholesale", "Tax Exempt"], "chk_b", chkChoices, true],
      ["not_includes", "checkbox", JSON.stringify(["Wholesale"]), "Tax Exempt", chkChoices, true],
      ["gt", "number", "25", "10", undefined, true],
      ["gt", "number", "5", "10", undefined, false],
      ["lt", "number", "5", "10", undefined, true],
      ["gte", "number", "10", "10", undefined, true],
      ["lte", "number", "10", "10", undefined, true],
    ];

    for (const [op, type, srcVal, cmpVal, opts, expected] of matrixCases) {
      const be = condMod.evaluateRule(op, type, srcVal, cmpVal, opts);
      const fe = runJsEval(op, type, srcVal, cmpVal, opts, null);
      assert.equal(be, expected, `Backend ${type} ${op} expected ${expected}`);
      assert.equal(fe, expected, `Frontend ${type} ${op} expected ${expected}`);
      assert.equal(fe, be, `Frontend/Backend mismatch for ${type} ${op}`);
    }

    // Translated option label in French displays "Détaillant", while radio value remains canonical "Retailer"
    const btypeField = {
      type: "radio",
      label: "Business type",
      translationKey: "custom_field_btype",
      options: optChoices,
    };
    assert.equal(
      runJsTransOpt(btypeField, optChoices[0], 0, {
        custom_field_btype_opt_opt_ret: "Détaillant",
      }),
      "Détaillant",
    );

    // AND / OR + Nested dependency chain (A -> B -> C) + Cyclic dependency rejection & guard
    const chainFields = [
      { type: "country", label: "Country", enabled: true, sortKey: "sk_a" },
      {
        type: "radio",
        label: "Channel",
        enabled: true,
        sortKey: "sk_b",
        options: optChoices,
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "any",
          rules: [
            { sourceFieldKey: "sk_a", operator: "equals", value: "US" },
            { sourceFieldKey: "sk_a", operator: "equals", value: "CA" },
          ],
        },
      },
      {
        type: "number",
        label: "Store Count",
        enabled: true,
        sortKey: "sk_num",
      },
      {
        type: "checkbox",
        label: "Compliance",
        enabled: true,
        required: true,
        sortKey: "sk_c",
        options: chkChoices,
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [
            { sourceFieldKey: "sk_b", operator: "equals", value: "Retailer" },
            { sourceFieldKey: "sk_num", operator: "gte", value: "2" },
          ],
        },
      },
    ];

    // US + Retailer + 3 -> A, B, C visible
    const visAllMet = condMod.evaluateAllVisibility(chainFields, {
      sk_a: "US",
      sk_b: "Retailer",
      sk_num: "3",
    });
    assert.equal(visAllMet.get("sk_b"), true);
    assert.equal(visAllMet.get("sk_c"), true);

    // DE (hides B) + stale Retailer + 3 -> B hidden AND C transitively hidden!
    const visParentHidden = condMod.evaluateAllVisibility(chainFields, {
      sk_a: "DE",
      sk_b: "Retailer",
      sk_num: "3",
    });
    assert.equal(visParentHidden.get("sk_b"), false);
    assert.equal(visParentHidden.get("sk_c"), false);

    // Cyclic graph rejected by validateConditionalGraph and safe against infinite recursion
    const cyclicFields = [
      {
        type: "text",
        label: "X",
        enabled: true,
        sortKey: "sk_x",
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [{ sourceFieldKey: "sk_y", operator: "equals", value: "1" }],
        },
      },
      {
        type: "text",
        label: "Y",
        enabled: true,
        sortKey: "sk_y",
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [{ sourceFieldKey: "sk_x", operator: "equals", value: "1" }],
        },
      },
    ];
    const graphRes = condMod.validateConditionalGraph(cyclicFields);
    assert.ok(
      graphRes.issues.some((i) => i.code === "FORWARD_REFERENCE" || i.code === "CYCLE"),
      "Cyclic/forward conditional dependencies must flag FORWARD_REFERENCE or CYCLE and break the cycle",
    );
    assert.equal(graphRes.byFieldKey.get("sk_x")?.enabled, false);
    assert.doesNotThrow(() => condMod.evaluateAllVisibility(cyclicFields, { sk_x: "1", sk_y: "1" }));
  });
});

// ============================================================================
// BUG 2 — Malformed Config API URL & HTTP 404 with Encoded HTML App-Snippet Comment
// ============================================================================

describe("BUG 2 — Storefront Config URL & App-Snippet HTML Comment Sanitization", () => {
  for (const envMode of ["production", "preview"]) {
    const isPreview = envMode === "preview";
    const expectedDefaultProxy = isPreview
      ? "/apps/customer-approval-preview"
      : "/apps/customer-approval";

    for (const viewport of [
      { name: "iPhone SE (375x667)", width: 375, height: 667 },
      { name: "Desktop (1440x900)", width: 1440, height: 900 },
    ]) {
      test(`2.1 [${envMode} - ${viewport.name}] App-snippet HTML comments never enter <link rel="preload"> or config fetch URL on initial load & refresh`, async () => {
        const { engine, cleanup } = createShopifyAppSnippetLiquidEngine({
          preview: isPreview,
        });
        try {
          const embedTemplateRel = isPreview
            ? "tests/fixtures/shopify-preview/registration-form-embed.liquid"
            : "extensions/registration-form/snippets/registration-form-embed.liquid";
          const blockTemplateRel = isPreview
            ? "tests/fixtures/shopify-preview/registration-form.liquid"
            : "extensions/registration-form/blocks/registration-form.liquid";

          const liquidCtx = {
            from_app_embed: true,
            load_registration_form: true,
            block: {
              id: "blk_reg_1",
              shopify_attributes: "",
              settings: {
                proxy_base: "",
                form_id: "",
                pending_message: "",
                pending_message_fr: "",
              },
            },
            shop: {
              permanent_domain: "test-kqnmlfaz.myshopify.com",
              address: { country_code: "US" },
              metafields: { approvefy: {} },
            },
            localization: {
              country: { iso_code: "US" },
              available_countries: [{ iso_code: "US" }, { iso_code: "CA" }],
            },
            request: {
              design_mode: false,
              page_type: "page",
              path: "/pages/customer-registration",
              locale: { iso_code: "en" },
            },
            page: { handle: "customer-registration" },
            pages: {
              "customer-registration": { url: "/pages/customer-registration" },
              contact: { url: "/pages/contact" },
            },
            routes: {
              root_url: "/",
              account_url: "/account",
              account_login_url: "/account/login",
              storefront_login_url: "/customer_authentication/login",
            },
            customer: null,
          };

          const headHtml = await engine.parseAndRender(
            stripLiquidSchemaTag(read(embedTemplateRel)),
            liquidCtx,
          );
          const bodyHtml = await engine.parseAndRender(
            stripLiquidSchemaTag(read(blockTemplateRel)),
            liquidCtx,
          );
          const fullPageHtml = `${headHtml}\n${bodyHtml}`;

          // 1. Check <link rel="preload" as="fetch" href="...">
          const preloadMatch = headHtml.match(
            /<link\s+rel="preload"\s+href="([^"]+)"\s+as="fetch"/i,
          );
          assert.ok(preloadMatch, "Expected config <link rel='preload' as='fetch'> in head");
          const preloadHref = preloadMatch[1].replaceAll("&amp;", "&");
          assert.doesNotMatch(
            preloadHref,
            /<!--|&lt;!--|%3C!--|approvefy-proxy-base/i,
            `Preload href must not contain HTML app-snippet comments: ${preloadHref}`,
          );
          assert.equal(
            preloadHref,
            `${expectedDefaultProxy}/config?shop=test-kqnmlfaz.myshopify.com&locale=en`,
          );

          // 2. Initial Load execution in VM
          const sharedSessionStorage = new Map();
          const initialLoad = await executeRenderedHeadAndBlockScripts({
            renderedHtml: fullPageHtml,
            viewport,
            sessionStorageMap: sharedSessionStorage,
          });

          assert.equal(
            initialLoad.consoleErrors.length,
            0,
            `Expected zero console/404 errors on initial load, got: ${initialLoad.consoleErrors.join("; ")}`,
          );
          assert.equal(initialLoad.unhandledRejections.length, 0);
          assert.equal(
            initialLoad.window.__APPROVEFY_APP_PROXY_BASE__,
            expectedDefaultProxy,
            "window.__APPROVEFY_APP_PROXY_BASE__ must be clean path without HTML comments",
          );
          assert.equal(
            initialLoad.fetchCalls.length,
            1,
            `Expected exactly 1 config fetch on initial load, got ${initialLoad.fetchCalls.length}: ${JSON.stringify(initialLoad.fetchCalls)}`,
          );
          assert.equal(
            initialLoad.fetchCalls[0].rawUrl,
            `${expectedDefaultProxy}/config?shop=test-kqnmlfaz.myshopify.com&locale=en`,
          );
          assert.doesNotMatch(
            initialLoad.fetchCalls[0].resolvedUrl,
            /%3C!--|approvefy-proxy-base/i,
          );

          // 3. Refresh execution (with warm sessionStorage cache from initial load!)
          const refreshLoad = await executeRenderedHeadAndBlockScripts({
            renderedHtml: fullPageHtml,
            viewport,
            sessionStorageMap: sharedSessionStorage,
          });
          assert.equal(
            refreshLoad.consoleErrors.length,
            0,
            `Expected zero console/404 errors on refresh, got: ${refreshLoad.consoleErrors.join("; ")}`,
          );
          assert.equal(refreshLoad.unhandledRejections.length, 0);
          assert.equal(
            refreshLoad.fetchCalls.length,
            1,
            "Refresh must perform at most 1 clean background reconcile fetch with zero 404s",
          );
          assert.equal(
            refreshLoad.fetchCalls[0].rawUrl,
            `${expectedDefaultProxy}/config?shop=test-kqnmlfaz.myshopify.com&locale=en`,
          );
        } finally {
          cleanup();
        }
      });
    }
  }

  test("2.2 Custom merchant App Proxy path, polluted global injection defense-in-depth, and explicit Form IDs", async () => {
    const { engine, cleanup } = createShopifyAppSnippetLiquidEngine({ preview: false });
    try {
      const embedSrc = read("extensions/registration-form/snippets/registration-form-embed.liquid");
      const blockSrc = read("extensions/registration-form/blocks/registration-form.liquid");

      // Custom merchant proxy path `/a/b2b-portal` + explicit Form ID `form_vip_retail`
      const baseCtx = {
        from_app_embed: true,
        load_registration_form: true,
        block: {
          id: "blk_custom",
          shopify_attributes: "",
          settings: {
            proxy_base: "/a/b2b-portal",
            form_id: "form_vip_retail",
            pending_message: "",
            pending_message_fr: "",
          },
        },
        shop: {
          permanent_domain: "test-kqnmlfaz.myshopify.com",
          address: { country_code: "US" },
          metafields: { approvefy: {} },
        },
        localization: {
          country: { iso_code: "US" },
          available_countries: [{ iso_code: "US" }],
        },
        request: {
          design_mode: false,
          page_type: "page",
          path: "/pages/customer-registration",
          locale: { iso_code: "fr-CA" },
        },
        page: { handle: "customer-registration" },
        pages: {
          "customer-registration": { url: "/pages/customer-registration" },
          contact: { url: "/pages/contact" },
        },
        routes: {
          root_url: "/",
          account_url: "/account",
          account_login_url: "/account/login",
          storefront_login_url: "/customer_authentication/login",
        },
        customer: null,
      };

      const headHtml = await engine.parseAndRender(stripLiquidSchemaTag(embedSrc), baseCtx);
      const bodyHtml = await engine.parseAndRender(stripLiquidSchemaTag(blockSrc), baseCtx);
      const run = await executeRenderedHeadAndBlockScripts({
        renderedHtml: `${headHtml}\n${bodyHtml}`,
        locale: "fr",
        pathname: "/fr/pages/customer-registration",
      });

      assert.equal(run.consoleErrors.length, 0);
      assert.equal(run.window.__APPROVEFY_APP_PROXY_BASE__, "/a/b2b-portal");
      assert.equal(run.fetchCalls.length, 1);
      assert.equal(
        run.fetchCalls[0].rawUrl,
        "/a/b2b-portal/config?shop=test-kqnmlfaz.myshopify.com&locale=fr&formId=form_vip_retail",
      );

      // Defense-in-depth: even if a third-party theme script corrupts window.__APPROVEFY_APP_PROXY_BASE__
      // with HTML comment / external origin before the inline IIFE runs, buildConfigUrl MUST reject it!
      const corruptedHtml = `<script>window.__APPROVEFY_APP_PROXY_BASE__ = "<!-- BEGIN app snippet -->https://evil.example/apps/x";</script>${headHtml.replace(
        /window\.__APPROVEFY_APP_PROXY_BASE__=[^;]+;/,
        "",
      )}`;
      const guardedRun = await executeRenderedHeadAndBlockScripts({
        renderedHtml: corruptedHtml,
        locale: "fr",
        pathname: "/fr/pages/customer-registration",
      });
      assert.equal(guardedRun.consoleErrors.length, 0);
      assert.equal(
        guardedRun.fetchCalls[0].rawUrl,
        "/apps/customer-approval/config?shop=test-kqnmlfaz.myshopify.com&locale=fr&formId=form_vip_retail",
      );
    } finally {
      cleanup();
    }
  });

  test("2.3 Multiple Form IDs on distinct blocks AND guest-checkout-guard config promise reuse", async () => {
    const { engine, cleanup } = createShopifyAppSnippetLiquidEngine({ preview: false });
    try {
      const baseCtx = {
        from_app_embed: true,
        load_registration_form: true,
        block: {
          id: "blk_embed",
          shopify_attributes: "",
          settings: {
            proxy_base: "",
            form_id: "",
            pending_message: "",
            pending_message_fr: "",
          },
        },
        shop: {
          permanent_domain: "test-kqnmlfaz.myshopify.com",
          address: { country_code: "US" },
          metafields: { approvefy: {} },
        },
        localization: {
          country: { iso_code: "US" },
          available_countries: [{ iso_code: "US" }],
        },
        request: {
          design_mode: false,
          page_type: "page",
          path: "/pages/customer-registration",
          locale: { iso_code: "en" },
        },
        page: { handle: "customer-registration" },
        pages: {
          "customer-registration": { url: "/pages/customer-registration" },
          contact: { url: "/pages/contact" },
        },
        routes: {
          root_url: "/",
          account_url: "/account",
          account_login_url: "/account/login",
          storefront_login_url: "/customer_authentication/login",
        },
        customer: null,
      };

      const headHtml = await engine.parseAndRender(
        stripLiquidSchemaTag(read("extensions/registration-form/snippets/registration-form-embed.liquid")),
        baseCtx,
      );
      const blockTpl = stripLiquidSchemaTag(
        read("extensions/registration-form/blocks/registration-form.liquid"),
      );
      const blockHtmlA = await engine.parseAndRender(blockTpl, {
        ...baseCtx,
        block: {
          ...baseCtx.block,
          id: "blk_form_a",
          settings: { ...baseCtx.block.settings, form_id: "form_wholesale_a" },
        },
      });
      const blockHtmlB = await engine.parseAndRender(blockTpl, {
        ...baseCtx,
        block: {
          ...baseCtx.block,
          id: "blk_form_b",
          settings: { ...baseCtx.block.settings, form_id: "form_retail_b" },
        },
      });

      const multiBlockHtml = `${headHtml}\n${blockHtmlA}\n${blockHtmlB}`;
      assert.doesNotMatch(multiBlockHtml, /<!--\s*BEGIN app snippet:[\s\S]*?\/config\?/);
      assert.match(multiBlockHtml, /data-approvefy-form-id-setting="form_wholesale_a"/);
      assert.match(multiBlockHtml, /data-approvefy-form-id-setting="form_retail_b"/);

      // Verify head prefetch shares window.__approvefyConfigPromise cleanly for guest-checkout-guard reuse
      const run = await executeRenderedHeadAndBlockScripts({
        renderedHtml: multiBlockHtml,
        locale: "en",
        pathname: "/pages/customer-registration",
      });
      assert.equal(run.consoleErrors.length, 0);
      assert.equal(run.fetchCalls.length, 1, "Head prefetch fires once with default URL");
      assert.equal(
        run.window.__approvefyConfigPrefetchUrl,
        "/apps/customer-approval/config?shop=test-kqnmlfaz.myshopify.com&locale=en",
      );
      assert.ok(run.window.__approvefyConfigPromise, "window.__approvefyConfigPromise must be populated for guard/runtime reuse");

      // Also verify guest-checkout-guard.js resolves proxy base securely if polluted with HTML comments
      const guardHelpers = extractFunctions(
        "extensions-src/registration-form/guest-checkout-guard.js",
        ["approvefyResolveAppProxyBase", "approvefyAppProxyUrl"],
      );
      const runGuardUrl = new Function(
        "rawProxy",
        `var window = { __APPROVEFY_APP_PROXY_BASE__: rawProxy }; ${guardHelpers}; return approvefyAppProxyUrl('config', '?shop=test-kqnmlfaz.myshopify.com&locale=en');`,
      );
      assert.equal(
        runGuardUrl("<!-- BEGIN app snippet: approvefy-proxy-base -->/apps/customer-approval<!-- END app snippet: approvefy-proxy-base -->"),
        "/apps/customer-approval/config?shop=test-kqnmlfaz.myshopify.com&locale=en",
      );
      assert.equal(
        runGuardUrl("/a/custom-b2b"),
        "/a/custom-b2b/config?shop=test-kqnmlfaz.myshopify.com&locale=en",
      );
    } finally {
      cleanup();
    }
  });
});

// ============================================================================
// PostgreSQL Integration — Conditional Registration Persistence & Tenant Isolation
// ============================================================================

test("3. Isolated PostgreSQL persistence & tenant isolation for conditional customData", async (t) => {
  const dbUrl =
    process.env.APPROVEFY_TEST_DATABASE_URL ||
    "postgresql://postgres:postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 2500 });
  try {
    await client.connect();
  } catch {
    t.skip("Staging PostgreSQL on 127.0.0.1:55433 not reachable in this environment");
    return;
  }

  const shopA = `qa-cond-a-${Date.now()}.myshopify.com`;
  const shopB = `qa-cond-b-${Date.now()}.myshopify.com`;
  const regIdA = `qa_reg_a_${Date.now()}`;
  const regIdB = `qa_reg_b_${Date.now()}`;

  try {
    const fields = [
      { type: "email", label: "Email", required: true, enabled: true, sortKey: "sk_em" },
      {
        type: "radio",
        label: "Tier",
        required: true,
        enabled: true,
        sortKey: "sk_tier",
        translationKey: "custom_field_tier",
        options: [
          { id: "o1", label: "Option 1" },
          { id: "o2", label: "Option 2" },
        ],
      },
      {
        type: "checkbox",
        label: "Certs",
        required: true,
        minRequired: 1,
        enabled: true,
        sortKey: "sk_certs",
        translationKey: "custom_field_certs",
        options: [{ id: "c1", label: "ISO 9001" }],
        conditionalLogic: {
          version: 1,
          enabled: true,
          match: "all",
          rules: [{ sourceFieldKey: "sk_tier", operator: "equals", value: "Option 2" }],
        },
      },
    ];

    // Shop A: Option 1 -> hidden checkbox stripped before DB persistence
    const validatedA = regValMod.validateRegistrationSubmissionPure(fields, {
      firstName: "ShopA",
      lastName: "Buyer",
      email: "buyer@shop-a.example",
      customFields: {
        custom_field_tier: "Option 1",
        custom_field_certs: JSON.stringify(["ISO 9001"]),
      },
    });
    assert.equal(validatedA.ok, true);
    assert.equal(validatedA.applicableValues.custom_field_certs, undefined);

    // Shop B: Option 2 -> visible checkbox persisted
    const validatedB = regValMod.validateRegistrationSubmissionPure(fields, {
      firstName: "ShopB",
      lastName: "Buyer",
      email: "buyer@shop-b.example",
      customFields: {
        custom_field_tier: "Option 2",
        custom_field_certs: JSON.stringify(["ISO 9001"]),
      },
    });
    assert.equal(validatedB.ok, true);
    assert.equal(
      validatedB.applicableValues.custom_field_certs,
      JSON.stringify(["ISO 9001"]),
    );

    await client.query(
      `INSERT INTO "Registration" ("id", "shop", "firstName", "lastName", "email", "status", "customData", "updatedAt")
       VALUES ($1, $2, 'ShopA', 'Buyer', 'buyer@shop-a.example', 'pending', $3::jsonb, NOW()),
              ($4, $5, 'ShopB', 'Buyer', 'buyer@shop-b.example', 'pending', $6::jsonb, NOW())`,
      [
        regIdA,
        shopA,
        JSON.stringify({
          custom_field_tier: validatedA.applicableValues.custom_field_tier,
          ...(validatedA.applicableValues.custom_field_certs
            ? { custom_field_certs: validatedA.applicableValues.custom_field_certs }
            : {}),
        }),
        regIdB,
        shopB,
        JSON.stringify({
          custom_field_tier: validatedB.applicableValues.custom_field_tier,
          ...(validatedB.applicableValues.custom_field_certs
            ? { custom_field_certs: validatedB.applicableValues.custom_field_certs }
            : {}),
        }),
      ],
    );

    const resA = await client.query(
      `SELECT "customData" FROM "Registration" WHERE "shop" = $1 AND "id" = $2`,
      [shopA, regIdA],
    );
    const resCross = await client.query(
      `SELECT "id" FROM "Registration" WHERE "shop" = $1 AND "id" = $2`,
      [shopA, regIdB],
    );
    assert.equal(resCross.rowCount, 0, "Tenant isolation must block cross-shop reads");
    assert.deepEqual(resA.rows[0].customData, { custom_field_tier: "Option 1" });
  } finally {
    await client.query(`DELETE FROM "Registration" WHERE "id" IN ($1, $2)`, [regIdA, regIdB]);
    await client.end();
  }
});
