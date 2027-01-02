/**
 * Explicit Registration Form ID selection (Theme Editor block setting → Liquid → JS → API).
 *
 * The shop storefront snapshot only holds the default form. A block with an explicit
 * Form ID must render that form (or a clean unavailable state), never the default.
 */
/* global globalThis */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { Liquid } from "liquidjs";
import { registerLiquidDocSkip } from "../lib/liquid-doc.mjs";
import { extractFunctions } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const DEFAULT_FORM_ID = "form_default_wholesale";
const COMPANY_FORM_ID = "form_b2b_company";

function snapshot(formId) {
  return {
    schemaVersion: 1,
    formId,
    formType: "wholesale",
    revision: "rev-1",
    heading: "Default heading",
    fields: [{ type: "email", label: "Email", name: "email", required: true }],
    translations: { en: {} },
  };
}

async function renderStorefrontForm(selectedFormId) {
  const engine = new Liquid({
    root: path.join(repoRoot, "extensions/registration-form/snippets"),
    extname: ".liquid",
  });
  registerLiquidDocSkip(engine);
  engine.registerFilter("asset_url", (v) => v);
  return engine.renderFile("approvefy-storefront-form", {
    block_id: "b1",
    selected_form_id: selectedFormId,
    shop: { metafields: { approvefy: { storefront_form: { value: snapshot(DEFAULT_FORM_ID) } } } },
    request: { locale: { iso_code: "en" }, path: "/pages/customer-registration" },
  });
}

describe("Registration block Form ID selection", () => {
  test("empty Form ID renders the default form Liquid-first", async () => {
    const html = await renderStorefrontForm("");
    assert.match(html, /data-approvefy-liquid-rendered="1"/);
    assert.match(html, new RegExp(`data-approvefy-form-id="${DEFAULT_FORM_ID}"`));
    assert.doesNotMatch(html, /data-approvefy-awaiting-config/);
  });

  test("Form ID equal to the snapshot form keeps Liquid-first rendering", async () => {
    const html = await renderStorefrontForm(` ${DEFAULT_FORM_ID} `);
    assert.match(html, /data-approvefy-liquid-rendered="1"/);
    assert.match(html, new RegExp(`data-approvefy-form-id="${DEFAULT_FORM_ID}"`));
  });

  test("a different Form ID never paints the default form", async () => {
    const html = await renderStorefrontForm(COMPANY_FORM_ID);
    assert.doesNotMatch(html, /data-approvefy-liquid-rendered/);
    assert.doesNotMatch(html, /data-approvefy-storefront-snapshot/);
    assert.doesNotMatch(html, /Default heading/);
    assert.doesNotMatch(html, new RegExp(DEFAULT_FORM_ID));
    assert.match(html, /data-approvefy-awaiting-config/);
    assert.match(html, new RegExp(`data-approvefy-selected-form-id="${COMPANY_FORM_ID}"`));
    assert.match(html, /data-approvefy-eligibility-loading/);
  });

  test("block passes its Form ID to the snippet and resets the page selection when empty", () => {
    const block = read("extensions/registration-form/blocks/registration-form.liquid");
    assert.match(block, /selected_form_id: approvefy_block_form_id/);
    assert.match(block, /data-approvefy-form-id-setting="\{\{ approvefy_block_form_id \| escape \}\}"/);
    assert.match(block, /next\.embedFormId=trimId;/);
    assert.doesNotMatch(block, /if\(trimId\)next\.embedFormId=trimId/);
  });
});

describe("Storefront runtime Form ID resolution", () => {
  const src = read("extensions-src/registration-form/registration-form.js");

  function runReadEmbedFormId({ blockAttr, globalId }) {
    const block =
      blockAttr === undefined
        ? null
        : {
            hasAttribute: (n) => n === "data-approvefy-form-id-setting",
            getAttribute: () => blockAttr,
          };
    const fn = new Function(
      "document",
      "window",
      `${extractFunctions("extensions-src/registration-form/registration-form.js", [
        "readRegistrationFormConfig",
        "readEmbedFormId",
      ])}; return readEmbedFormId();`,
    );
    return fn(
      { querySelector: () => block },
      { __REGISTRATION_FORM_CONFIG__: { embedFormId: globalId } },
    );
  }

  test("the mounted block's setting wins over the last-block-wins page global", () => {
    assert.equal(runReadEmbedFormId({ blockAttr: ` ${COMPANY_FORM_ID} `, globalId: "other" }), COMPANY_FORM_ID);
    assert.equal(runReadEmbedFormId({ blockAttr: "", globalId: "stale_previous_id" }), "");
    assert.equal(runReadEmbedFormId({ blockAttr: undefined, globalId: ` ${COMPANY_FORM_ID}` }), COMPANY_FORM_ID);
  });

  test("Liquid snapshot is only trusted when it is the selected form", () => {
    assert.match(
      src,
      /\(!selectedFormId \|\| String\(liquidSnapshot\.formId \|\| ''\) === selectedFormId\)/,
    );
  });

  test("config request is rebuilt when the selected Form ID changes (Theme Editor switch)", () => {
    assert.match(src, /var configPromiseFormId = readEmbedFormId\(\);/);
    assert.match(src, /if \(configPromiseFormId !== selectedFormId\) \{\s*rebuildConfigPromise\(\);/);
    const rebuild = extractFunctions("extensions-src/registration-form/registration-form.js", [
      "rebuildConfigPromise",
    ]);
    assert.match(rebuild, /configPromiseFormId = readEmbedFormId\(\);/);
  });

  test("submission, uploads and analytics carry the rendered Liquid form's ID", () => {
    const fn = new Function(
      "locale",
      `${extractFunctions("extensions-src/registration-form/registration-form.js", [
        "configFromLiquidSnapshot",
      ])}; return configFromLiquidSnapshot;`,
    );
    const config = fn("en")(snapshot(DEFAULT_FORM_ID));
    assert.equal(config.id, DEFAULT_FORM_ID);
    assert.equal(config.formId, DEFAULT_FORM_ID);
    assert.match(src, /var submitFormId =\s*\(config && config\.id && String\(config\.id\)\.trim\(\)\)/);
  });

  test("unknown or disabled Form IDs show an unavailable state, not the plan-lock text", () => {
    assert.match(src, /\} else if \(config\.formNotFound && embedFormId\) \{/);
    assert.match(src, /formUnavailable: 'This registration form is no longer available/);
    assert.match(src, /var isFormNotFound = rawTrim === 'form_not_found';/);
    assert.match(
      read("extensions-src/registration-form/registration-form-i18n.js"),
      /formUnavailable: "Ce formulaire d'inscription n'est plus disponible/,
    );
  });
});

describe("Backend Form ID lookup", () => {
  async function loadCachedSettings() {
    const result = await esbuild.build({
      entryPoints: [path.join(repoRoot, "app/lib/cached-settings.server.ts")],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "node22",
      logLevel: "silent",
      plugins: [
        {
          name: "db-mock",
          setup(build) {
            build.onResolve({ filter: /db\.server$/ }, () => ({ path: "db", namespace: "db-mock" }));
            build.onLoad({ filter: /.*/, namespace: "db-mock" }, () => ({
              contents: "export default { formConfig: { findFirst: (a) => globalThis.__formIdMock(a) } };",
              loader: "js",
            }));
          },
        },
      ],
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-formid-"));
    const file = path.join(dir, "cached-settings.mjs");
    fs.writeFileSync(file, result.outputFiles[0].text);
    try {
      return await import(pathToFileURL(file).href);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  test("explicit Form ID is shop-scoped and default resolution prefers enabled forms", async () => {
    const calls = [];
    globalThis.__formIdMock = async (args) => {
      calls.push(args);
      return null;
    };
    const { getCachedFormConfig } = await loadCachedSettings();

    assert.equal(await getCachedFormConfig("shop-a.myshopify.com", { formId: COMPANY_FORM_ID }), null);
    assert.deepEqual(calls[0].where, { id: COMPANY_FORM_ID, shop: "shop-a.myshopify.com" });
    assert.equal(calls.length, 1, "explicit Form ID must not fall back to the default form");

    await getCachedFormConfig("shop-b.myshopify.com", {});
    assert.deepEqual(calls[1].where, { shop: "shop-b.myshopify.com" });
    assert.deepEqual(calls[1].orderBy, [{ enabled: "desc" }, { isDefault: "desc" }, { createdAt: "asc" }]);
    delete globalThis.__formIdMock;
  });

  test("config API and registration reject missing or disabled explicit forms; admin actions invalidate caches", () => {
    assert.match(
      read("app/routes/api.config.tsx"),
      /if \(!dbConfig \|\| \(requestedFormId && dbConfig\.enabled === false\)\) \{/,
    );
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /if \(formIdEarly && \(!formConfigRow \|\| formConfigRow\.enabled === false\)\) \{/);
    assert.match(register, /error: "form_not_found"/);

    const formConfigRoute = read("app/routes/app.form-config.tsx");
    assert.match(formConfigRoute, /invalidateFormConfigCaches\(shop, rows\.map\(\(row\) => row\.id\)\);/);
    assert.match(formConfigRoute, /invalidateFormConfigCaches\(shop, formIds\);/);
  });
});
