import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Liquid } from "liquidjs";
import { registerLiquidDocSkip } from "./liquid-doc.mjs";

function registerShopifyLikeFilters(engine) {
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
}

export function liquidEvidenceChecks(html, htmlFr) {
  return {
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
    frHasFrenchCompanyPlaceholder: /name="company"[\s\S]*?placeholder="[^"]*entreprise[^"]*"/i.test(htmlFr),
    htmlBytes: Buffer.byteLength(html, "utf8"),
  };
}

export async function renderLiquidFormEvidence(root, snapshot, appSnapshot) {
  const engine = new Liquid({
    root: join(root, "extensions/registration-form/snippets"),
    extname: ".liquid",
    ownPropertyOnly: false,
  });
  registerShopifyLikeFilters(engine);
  registerLiquidDocSkip(engine);
  engine.registerFilter("asset_url", (file) => file);
  const snippet = readFileSync(
    join(root, "extensions/registration-form/snippets/approvefy-storefront-form.liquid"),
    "utf8",
  );

  async function renderForLocale(locale) {
    return engine.parseAndRender(snippet, {
      shop: {
        metafields: {
          approvefy: {
            storefront_form: { value: snapshot },
          },
        },
        address: { country_code: "US" },
      },
      app: {
        metafields: appSnapshot
          ? { "$app:approvefy": { storefront_form: { value: appSnapshot } } }
          : {},
      },
      request: { locale: { iso_code: locale } },
      localization: { language: { iso_code: locale } },
      block_id: "",
      block_heading: "",
      block_description: "",
    });
  }

  const html = await renderForLocale("en");
  const htmlFr = await renderForLocale("fr");
  return { html, htmlFr, checks: liquidEvidenceChecks(html, htmlFr) };
}
