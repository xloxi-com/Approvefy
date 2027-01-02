/**
 * Form Builder admin preview must render Company Tax Information with the
 * storefront field/grid classes so Company, Country, and country-specific
 * tax fields (BTW/KVK) match the rest of the preview.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

async function loadReactTsxModule(relativeEntry) {
  const entry = path.join(repoRoot, relativeEntry);
  const tmpBase = path.join(repoRoot, "tmp");
  fs.mkdirSync(tmpBase, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpBase, "approvefy-cti-preview-"));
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

const { FormBuilderLivePreviewField } = await loadReactTsxModule(
  "app/components/FormBuilderLivePreviewField.tsx",
);

function renderCti(overrides = {}) {
  return renderToStaticMarkup(
    React.createElement(FormBuilderLivePreviewField, {
      field: {
        label: "Bedrijfsbelastinggegevens",
        type: "company_tax_information",
        companyTaxInformation: {
          showCompany: true,
          address: { enabled: false, countrySource: "internal", showAllCountries: false },
          countries: [
            {
              countryCode: "NL",
              fields: [
                { id: "btw", key: "btw", label: "BTW Nummer", type: "text", required: true, shopifyMapping: "none" },
                { id: "kvk", key: "kvk", label: "KVK Nummer", type: "text", required: true, shopifyMapping: "none" },
              ],
            },
          ],
        },
        ...overrides,
      },
      index: 0,
      shopCountryCode: "NL",
      countryOptions: [
        { value: "NL", label: "Nederland" },
        { value: "BE", label: "België" },
      ],
      phoneDialByCode: { NL: "+31" },
      theme: {},
    }),
  );
}

test("admin CTI preview uses storefront block classes and no section heading", () => {
  const src = read("app/components/FormBuilderLivePreviewField.tsx");
  assert.match(src, /company-tax-information-block/);
  assert.match(src, /company-tax-company-field/);
  assert.match(src, /company-tax-country-field/);
  assert.match(src, /company-tax-dynamic-fields/);
  assert.match(src, /custom-country-select/);
  assert.equal(
    [...src.matchAll(/<s-heading>\{field\.label \|\| "Company Tax Information"\}<\/s-heading>/g)].length,
    0,
    "CTI preview must not use duplicate Polaris section headings",
  );
  assert.doesNotMatch(
    src.slice(src.indexOf("function PreviewCompanyTaxInformation"), src.indexOf("function getInputType")),
    /custom-heading-h3/,
  );
});

test("admin CTI preview markup spans the form grid and styles Company/Country/BTW/KVK", () => {
  const html = renderCti();
  assert.match(html, /class="custom-form-field field-w-100 company-tax-information-block"/);
  assert.equal([...html.matchAll(/Bedrijfsbelastinggegevens/g)].length, 0);
  assert.doesNotMatch(html, /custom-heading-h3/);
  assert.doesNotMatch(html, /custom-heading-h4/);
  assert.match(html, /company-tax-company-field/);
  assert.match(html, />Company</);
  assert.match(html, /company-tax-country-field/);
  assert.match(html, /class="custom-country-select"/);
  assert.match(html, /company-tax-dynamic-fields/);
  assert.match(html, />BTW Nummer/);
  assert.match(html, />KVK Nummer/);
  assert.match(html, /data-cti-field="true"/);
  assert.doesNotMatch(html, /<s-heading>/);
  assert.doesNotMatch(html, /<s-stack/);
  assert.doesNotMatch(html, /<s-grid/);
});

test("Cloudflare and local preview CSS both include flattened CTI field rules", () => {
  const bundled = read("app/lib/workers-bundled-assets.generated.ts");
  const localCss = read("extensions/registration-form/assets/registration-form.css");
  for (const css of [bundled, localCss]) {
    assert.match(css, /company-tax-information-block/);
    assert.match(css, /company-tax-company-field/);
    assert.match(css, /company-tax-country-field/);
    assert.match(css, /company-tax-dynamic-fields/);
    assert.match(css, /\.custom-form-field :is\(input/);
    assert.match(css, /\.form-fields-grid > \.custom-form-field/);
    assert.match(css, /company-tax-information-block[\s\S]{0,220}background:\s*transparent/);
    assert.match(css, /company-tax-information-block[\s\S]{0,180}padding:\s*0/);
    assert.doesNotMatch(css, /company-tax-information-block[\s\S]{0,240}background:\s*#f8fafc/);
  }
  const loader = read("app/lib/storefront-registration-base-css.server.ts");
  assert.match(loader, /WORKERS_STOREFRONT_REGISTRATION_CSS/);
  assert.match(loader, /isCloudflareWorkersRuntime/);
});

test("storefront JS and Liquid render CTI fields without duplicate headings", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  const fieldsJs = read("extensions-src/registration-form/registration-form-fields.js");
  const liquid = readFormFieldsLiquid(repoRoot);
  const ctiFn = fieldsJs.slice(fieldsJs.indexOf("function buildCompanyTaxInformationHTML"), fieldsJs.indexOf("function buildFieldHTML"));
  assert.doesNotMatch(ctiFn, /custom-heading-h3/);
  const syncFn = js.slice(js.indexOf("function syncCompanyTaxBlock"), js.indexOf("function syncAllCompanyTaxBlocks"));
  assert.doesNotMatch(syncFn, /custom-heading-h4/);
  assert.match(syncFn, /data-cti-synced-country/);
  assert.match(liquid, /ftype == 'company_tax_information'/);
  assert.match(liquid, /company-tax-information-block/);
  assert.match(liquid, /company-tax-config-json/);
  assert.match(liquid, /data-cti-dynamic="true"/);
  assert.doesNotMatch(liquid, /name="companyTaxInformation"/);
});
