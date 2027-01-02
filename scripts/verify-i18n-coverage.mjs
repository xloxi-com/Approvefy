/**
 * Phase 13G — Translation completeness & interpolation verification.
 *
 * Checks:
 * - Admin UI packs: every CORE locale has all EN string keys (no unintended EN fallback)
 * - Storefront DEFAULT_TRANSLATIONS_* key parity
 * - Interpolation placeholders {name} / {{name}} match EN
 *
 * Exit 0 when clean; exit 1 on gaps.
 *
 * Usage: node scripts/verify-i18n-coverage.mjs [--json]
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];
const asJson = process.argv.includes("--json");

const ALLOW_IDENTICAL = new Set([
  "OK", "CSV", "SMTP", "HTML", "DeepL", "Basic", "Standard", "Premium", "B2B", "GDPR",
  "TLS", "SSL", "URL", "API", "ID", "—", "-", "Email", "Gmail", "Shopify", "Approvefy",
  "Desktop", "Tablet", "Mobile", "Status", "Filter", "Newsletter", "Radio", "Text",
  "Number", "Format", "Label", "Password", "Port", "Plan", "Options", "Actions", "Date",
  "Error", "Details", "Total", "Name", "Copyright", "Operator", "Preheader", "Home",
  "Sync", "Remote", "Strict B2B", "Fail-closed", "E-mail SMTP", "Standard & Premium",
  "Retail", "Compliance",
  // Settings nav: short product-label cognate (EN/FR/DE/ES/IT/NL/PL/PT). Not a missing translation.
  "Legal",
  "{name} · {size}",
]);

function isAllowedIdentical(enVal) {
  if (typeof enVal !== "string") return true;
  const t = enVal.trim();
  if (t.length <= 2) return true;
  if (ALLOW_IDENTICAL.has(t)) return true;
  if (/^(Basic|Standard|Premium)(\s|$|—|,)/.test(t)) return true;
  if (/\(e\.g\.|YYYY|MM|DD|UTC|ISO|APPROVEFY_/.test(enVal)) return true;
  if (/^[A-Z0-9\s/&().,'":;!?—–-]+$/.test(t) && t.length < 12 && t === enVal) return true;
  return false;
}

function placeholders(s) {
  const out = new Set();
  String(s || "").replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (_, name) => {
    out.add(name);
    return _;
  });
  return [...out].sort();
}

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
  }
  return out;
}

const ADMIN_GETTERS = [
  { file: "app/lib/conversion-analytics-ui-i18n.ts", fn: "getConversionAnalyticsUiStrings" },
  { file: "app/lib/form-config-io-ui-i18n.ts", fn: "getFormConfigIoUiStrings" },
  { file: "app/lib/form-builder-admin-ui-i18n.ts", fn: "getFormBuilderAdminUiStrings" },
  { file: "app/lib/settings-approval-ui-i18n.ts", fn: "getSettingsApprovalUiStrings" },
  { file: "app/lib/settings-chrome-i18n.ts", fn: "getSettingsChromeUiStrings" },
  { file: "app/lib/admin-ui-i18n.ts", fn: "getAdminUiStrings" },
  { file: "app/lib/home-admin-ui-i18n.ts", fn: "getHomeAdminUiStrings" },
  { file: "app/lib/customers-admin-ui-i18n.ts", fn: "getCustomersAdminUiStrings" },
  { file: "app/lib/customer-detail-admin-ui-i18n.ts", fn: "getCustomerDetailUiStrings" },
  { file: "app/lib/b2b-catalog-ui-i18n.ts", fn: "getB2bCatalogUiStrings" },
  { file: "app/lib/customer-action-ui-i18n.ts", fn: "getCustomerActionUiStrings" },
  { file: "app/lib/form-config-ui-i18n.ts", fn: "getFormConfigUiStrings" },
  { file: "app/lib/email-customizer-ui-i18n.ts", fn: "getEmailCustomizerUiStrings" },
  { file: "app/lib/email-management-ui-i18n.ts", fn: "getEmailManagementUiStrings" },
  { file: "app/lib/pricing-ui-i18n.ts", fn: "getPricingUiStrings" },
  { file: "app/lib/preview-test-billing-ui.ts", fn: "getPreviewTestBillingUiStrings" },
  { file: "app/lib/smtp-setup-ui-i18n.ts", fn: "getSmtpSetupUiStrings" },
  { file: "app/lib/email-delivery-ui-i18n.ts", fn: "getEmailDeliveryUiStrings" },
  { file: "app/lib/settings-ui-i18n.ts", fn: "getSettingsStoreUiStrings" },
  { file: "app/lib/settings-nav-ui-i18n.ts", fn: "getSettingsNavUiStrings" },
  { file: "app/lib/settings-app-nav-ui-i18n.ts", fn: "getSettingsAppNavUiStrings" },
  { file: "app/lib/settings-checkout-ui-i18n.ts", fn: "getSettingsCheckoutUiStrings" },
  { file: "app/lib/feature-permissions-ui-i18n.ts", fn: "getFeaturePermissionsUiStrings" },
  { file: "app/lib/settings-legal-ui-i18n.ts", fn: "getSettingsLegalUiStrings" },
  { file: "app/lib/registration-form-template-ui-i18n.ts", fn: "getTemplateGalleryUiStrings" },
  { file: "app/lib/test-registration-ui-i18n.ts", fn: "getTestRegistrationUiStrings" },
];

async function loadGetter(rel, fnName) {
  const { loadTsModule } = await import("../tests/lib/load-ts.mjs");
  const mod = await loadTsModule(rel);
  if (typeof mod[fnName] !== "function") {
    throw new Error(`Missing ${fnName} in ${rel}`);
  }
  return mod[fnName];
}

function comparePack(name, enFlat, localeFlat) {
  const missing = [];
  const identical = [];
  const badPlaceholders = [];
  for (const [key, enVal] of Object.entries(enFlat)) {
    if (!(key in localeFlat)) {
      missing.push(key);
      continue;
    }
    const loc = localeFlat[key];
    if (loc === enVal && !isAllowedIdentical(enVal)) identical.push(key);
    const enPh = placeholders(enVal).join(",");
    const locPh = placeholders(loc).join(",");
    if (enPh !== locPh) badPlaceholders.push({ key, en: enPh, loc: locPh });
  }
  return { name, missing, identical, badPlaceholders, enKeys: Object.keys(enFlat).length };
}

async function auditAdmin() {
  const rows = [];
  for (const pack of ADMIN_GETTERS) {
    const fp = path.join(root, pack.file);
    if (!fs.existsSync(fp)) {
      rows.push({ name: pack.file, error: "file_missing" });
      continue;
    }
    try {
      const getter = await loadGetter(pack.file, pack.fn);
      const enFlat = flatten(getter("en"));
      for (const lang of LANGS) {
        const localeFlat = flatten(getter(lang));
        rows.push({ lang, ...comparePack(path.basename(pack.file, ".ts"), enFlat, localeFlat) });
      }
    } catch (err) {
      rows.push({ name: pack.file, error: String(err?.message || err) });
    }
  }
  return rows;
}

function auditStorefrontCatalog() {
  const src = fs.readFileSync(path.join(root, "app/lib/translations.server.ts"), "utf8");
  const packs = {};
  for (const lang of ["EN", "FR", "DE", "ES", "IT", "NL", "PL", "PT"]) {
    const marker = `DEFAULT_TRANSLATIONS_${lang}`;
    const idx = src.indexOf(`export const ${marker}`);
    if (idx < 0) {
      packs[lang] = null;
      continue;
    }
    const brace = src.indexOf("{", idx);
    let depth = 0;
    let i = brace;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
    }
    const obj = Function(`"use strict"; return (${src.slice(brace, i)});`)();
    packs[lang] = Object.keys(obj).sort();
  }
  const en = packs.EN || [];
  const report = {};
  for (const lang of ["FR", "DE", "ES", "IT", "NL", "PL", "PT"]) {
    const keys = packs[lang] || [];
    const missing = en.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !en.includes(k));
    report[lang.toLowerCase()] = { keys: keys.length, missing, extra };
  }
  return { enKeys: en.length, locales: report };
}

const adminRows = await auditAdmin();
const storefront = auditStorefrontCatalog();

let gapCount = 0;
const summary = [];
for (const row of adminRows) {
  if (row.error) {
    gapCount += 1;
    summary.push(`ERROR ${row.name || row.file}: ${row.error}`);
    continue;
  }
  const issues = row.missing.length + row.identical.length + row.badPlaceholders.length;
  if (issues > 0) {
    gapCount += issues;
    summary.push(
      `${row.name} ${row.lang}: missing=${row.missing.length} identical=${row.identical.length} placeholders=${row.badPlaceholders.length}`,
    );
  }
}
for (const [lang, info] of Object.entries(storefront.locales)) {
  if (info.missing.length || info.extra.length) {
    gapCount += info.missing.length + info.extra.length;
    summary.push(`storefront ${lang}: missing=${info.missing.length} extra=${info.extra.length}`);
  }
}

const result = {
  ok: gapCount === 0,
  gapCount,
  storefrontEnKeys: storefront.enKeys,
  summary,
  adminRows: adminRows.map((r) =>
    r.error
      ? r
      : {
          name: r.name,
          lang: r.lang,
          enKeys: r.enKeys,
          missing: r.missing.length,
          identical: r.identical.length,
          badPlaceholders: r.badPlaceholders.length,
          missingKeys: r.missing.slice(0, 20),
          identicalKeys: r.identical.slice(0, 20),
        },
  ),
  storefront,
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`Storefront EN keys: ${storefront.enKeys}`);
  for (const line of summary) console.log(line);
  console.log(gapCount === 0 ? "I18N VERIFY PASS" : `I18N VERIFY FAIL (${gapCount} issues)`);
}

process.exit(gapCount === 0 ? 0 : 1);
