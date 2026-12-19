/**
 * Render approvefy-storefront-form.liquid with the published snapshot via liquidjs.
 * Proves initial HTML contains fields + submit without JS / config API.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Liquid } from "liquidjs";

const root = process.cwd();
const evidence = JSON.parse(
  readFileSync(join(root, "tmp/storefront-snapshot-publish-evidence.json"), "utf8"),
);
const snap = evidence.snapshot;
if (!snap?.fields?.length) {
  console.error("No snapshot fields in evidence file — run publish script first");
  process.exit(1);
}

const engine = new Liquid({
  root: join(root, "extensions/registration-form/snippets"),
  extname: ".liquid",
  ownPropertyOnly: false,
});

// Register Shopify-like filters used by the snippet
engine.registerFilter("escape", (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;"),
);
engine.registerFilter("json", (v) => JSON.stringify(v ?? null));
engine.registerFilter("downcase", (v) => String(v ?? "").toLowerCase());
engine.registerFilter("upcase", (v) => String(v ?? "").toUpperCase());
engine.registerFilter("default", (v, d) => (v == null || v === "" ? d : v));
engine.registerFilter("append", (v, s) => String(v ?? "") + String(s ?? ""));
engine.registerFilter("split", (v, sep) => String(v ?? "").split(sep));
engine.registerFilter("first", (v) => (Array.isArray(v) ? v[0] : String(v ?? "")[0]));

const snippet = readFileSync(
  join(root, "extensions/registration-form/snippets/approvefy-storefront-form.liquid"),
  "utf8",
);

async function renderForLocale(locale) {
  return engine.parseAndRender(snippet, {
    shop: {
      metafields: {
        approvefy: {
          storefront_form: { value: snap },
        },
      },
      address: { country_code: "US" },
    },
    app: { metafields: {} },
    request: { locale: { iso_code: locale } },
    localization: { language: { iso_code: locale } },
    block_id: "evidence-block",
    block_heading: "",
    block_description: "",
  });
}

const html = await renderForLocale("en");
const htmlFr = await renderForLocale("fr");

const checks = {
  hasLiquidRenderedAttr: html.includes('data-approvefy-liquid-rendered="1"'),
  hasFormId: html.includes('id="custom-registration-form"'),
  hasSubmitBtn: html.includes("custom-submit-btn"),
  hasFieldW100: /class="custom-form-field field-w-100"/.test(html),
  noWidth100Class: !/class="custom-form-field width-100"/.test(html),
  hasCompanyField: /name="company"/i.test(html),
  hasEmailField: /name="email"/i.test(html),
  hasPhoneField: /name="phone"|data-field-type="phone"/i.test(html),
  hasPhoneNativeSelect: /data-approvefy-phone-country|custom-phone-country-select/.test(html),
  hasPhoneDialCode: /name="phoneCountryCode"[^>]*value="\+\d+"|data-dial="\+\d+"/.test(html),
  hasPhoneIsoOptions: /value="[A-Z]{2}" data-dial="\+\d+"/.test(html),
  hasNoCustomPhonePanel: !/custom-phone-country-panel|custom-phone-country-trigger/.test(html),
  hasFirstName: /name="firstName"/i.test(html),
  noPreparingText: !/Preparing registration form/i.test(html),
  noLoadingFormText: !/Loading form/i.test(html),
  noAwaitingConfig: !html.includes("data-approvefy-awaiting-config"),
  fieldLabelCount: (html.match(/class="custom-form-field[\s"]/g) || []).length,
  singleCardContainer: (html.match(/id="custom-registration-container"/g) || []).length === 1,
  frHasFrenchCompanyLabel: /Nom de l'entreprise|Nom de l&apos;entreprise|Nom de l&#39;entreprise/.test(htmlFr),
  frHasFrenchSubmit: /Soumettre|Envoyer/.test(htmlFr),
  frHasFrenchHeading: /Entreprise B2B|Créez votre compte|Cr&eacute;ez/.test(htmlFr),
  frHasFrenchFirstName: /Prénom|Pr&eacute;nom/.test(htmlFr),
  enHasEnglishCompanyLabel: /Company Name/.test(html),
  enHasEnglishHeading: /Create Your Account|B2B Company/.test(html),
  hasCompanyPlaceholder: /name="company"[\s\S]*?placeholder="(?!\s*")[^"]+"/i.test(html),
  hasEmailPlaceholder: /name="email"[\s\S]*?placeholder="(?!\s*")[^"]+"/i.test(html),
  hasPhonePlaceholder: /name="phone"[\s\S]*?placeholder="(?!\s*")[^"]+"/i.test(html),
  frHasFrenchCompanyPlaceholder:
    /name="company"[\s\S]*?placeholder="[^"]*entreprise[^"]*"/i.test(htmlFr),
  htmlBytes: Buffer.byteLength(html, "utf8"),
};

const outPath = join(root, "tmp/liquid-form-html-evidence.html");
writeFileSync(outPath, html);
writeFileSync(join(root, "tmp/liquid-form-html-evidence-fr.html"), htmlFr);
writeFileSync(
  join(root, "tmp/liquid-form-html-evidence.json"),
  JSON.stringify({ checks, sampleLabels: evidence.sampleLabels, revision: evidence.revision }, null, 2),
);

console.log(JSON.stringify(checks, null, 2));
console.log("HTML", outPath);

const failed = Object.entries(checks).filter(([k, v]) => {
  if (k === "htmlBytes" || k === "fieldLabelCount") return false;
  return v !== true;
});
if (failed.length || checks.fieldLabelCount < 5) {
  console.error("EVIDENCE_FAILED", failed, "fieldLabelCount", checks.fieldLabelCount);
  process.exit(1);
}
console.log("EVIDENCE_PASS");
