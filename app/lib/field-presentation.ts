/**
 * Shared field presentation resolution for Form Builder, Settings, Liquid, and JS.
 * Catalog defaults apply only to unchanged built-in content.
 */

import { normalizeLangCode } from "./locale-normalize";
import {
  canonicalTranslationKey,
  formScopedCatalogIdentity,
  formScopedTranslationKey,
} from "./translation-keys";

export type FieldPresentationPacks = Record<string, Record<string, string>>;

export type FieldPresentationField = {
  type?: unknown;
  label?: unknown;
  placeholder?: unknown;
  placeholderEmpty?: unknown;
  helpText?: unknown;
  translationKey?: unknown;
  options?: unknown;
  optionIds?: unknown;
  companyTaxInformation?: unknown;
};

const BUILTIN_LABEL_KEYS: Record<string, string> = {
  first_name: "first_name",
  last_name: "last_name",
  email: "email",
  password: "password",
  phone: "phone",
  company: "company",
  company_id: "company_id",
  tax_id: "tax_id",
  address: "address",
  address1: "address",
  address2: "address_line_2",
  address_line_2: "address_line_2",
  city: "city",
  state: "state",
  zip_code: "zip_code",
  country: "country",
  newsletter: "newsletter_label",
};

function trimStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function hasOwnString(pack: Record<string, string> | undefined, key: string): boolean {
  return Boolean(
    pack &&
      key &&
      Object.prototype.hasOwnProperty.call(pack, key) &&
      typeof pack[key] === "string",
  );
}

export function builtinLabelKeyForType(type: unknown): string | null {
  const raw = String(type ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return BUILTIN_LABEL_KEYS[raw] || null;
}

export function catalogTextForLang(
  key: string,
  lang: string,
  catalogEn: Record<string, string>,
  catalogByLang: Record<string, Record<string, string>>,
): string {
  const identity = canonicalTranslationKey(key) || key;
  const code = normalizeLangCode(lang) || "en";
  const lookup = (id: string): string => {
    if (code === "en") return trimStr(catalogEn[id] || "");
    return trimStr(catalogByLang[code]?.[id] || catalogEn[id] || "");
  };
  for (const id of catalogIdentitiesForMatch(identity)) {
    const hit = lookup(id) || (id === identity ? lookup(key) : "");
    if (hit) return hit;
  }
  return trimStr(catalogEn[identity] || catalogEn[key]);
}

function catalogIdentitiesForMatch(identity: string): string[] {
  const ids = [identity];
  if (identity.endsWith("_placeholder")) {
    const base = identity.slice(0, -"_placeholder".length);
    ids.push(`enter_${base}`);
    if (base === "phone") ids.push("phone_placeholder", "enter_phone");
    if (base === "address") ids.push("address_placeholder");
    if (base === "state") ids.push("state_placeholder");
    if (base === "zip_code") ids.push("zip_placeholder");
    if (base === "address_line_2" || base === "address2") ids.push("address_placeholder");
  }
  return ids;
}

/**
 * Unchanged built-in source matches the source-language catalog or the English
 * Form Builder default. A Dutch catalog word on an English source label is custom.
 */
export function matchesBuiltinCatalogText(
  identity: string,
  text: string,
  catalogEn: Record<string, string>,
  catalogByLang: Record<string, Record<string, string>>,
  sourceLang = "en",
): boolean {
  const value = trimStr(text);
  if (!value || !identity) return false;
  const langs = new Set(["en", normalizeLangCode(sourceLang) || "en"]);
  for (const id of catalogIdentitiesForMatch(identity)) {
    for (const lang of langs) {
      if (catalogTextForLang(id, lang, catalogEn, catalogByLang) === value) return true;
    }
  }
  return false;
}

export function isCustomizedFieldSource(
  identity: string,
  sourceText: string,
  catalogEn: Record<string, string>,
  catalogByLang: Record<string, Record<string, string>>,
  sourceLang = "en",
): boolean {
  const value = trimStr(sourceText);
  if (!value) return false;
  return !matchesBuiltinCatalogText(identity, value, catalogEn, catalogByLang, sourceLang);
}

export function readExplicitMerchantText(
  pack: Record<string, string> | undefined,
  keys: string[],
): string | null {
  if (!pack) return null;
  for (const key of keys) {
    if (hasOwnString(pack, key)) return pack[key];
  }
  return null;
}

function aliasMerchantKeys(identity: string): string[] {
  const keys = [identity];
  const canonical = canonicalTranslationKey(identity);
  if (canonical && canonical !== identity) keys.push(canonical);
  if (identity === "address_line_2") keys.push("address2");
  if (identity === "newsletter_label") keys.push("newsletter");
  return keys;
}

function scopedMerchantKeys(formId: string | null | undefined, identity: string): string[] {
  if (!formId) return [];
  return aliasMerchantKeys(identity).map((key) => formScopedTranslationKey(formId, key));
}

function legacyMerchantKeys(identity: string): string[] {
  return aliasMerchantKeys(identity);
}

function localeMerchantKeys(formId: string | null | undefined, identity: string): string[] {
  return [...scopedMerchantKeys(formId, identity), ...legacyMerchantKeys(identity)];
}

function isStaleCatalogScopedText(
  identity: string,
  value: string,
  lang: string,
  catalogEn: Record<string, string>,
  catalogByLang: Record<string, Record<string, string>>,
): boolean {
  const text = trimStr(value);
  if (!text) return false;
  return catalogTextForLang(identity, lang, catalogEn, catalogByLang) === text;
}

/**
 * Resolve visible field copy for one locale.
 * Form Builder is authoritative for customized source-language content.
 * Intentional form-scoped translations win in other languages, including blanks.
 * Stale legacy shared values are fallback only and never override customized source.
 */
export function resolveFieldPresentationText(opts: {
  identity: string;
  sourceText: string;
  lang: string;
  sourceLang: string;
  formId?: string | null;
  merchantPacks: FieldPresentationPacks;
  resolvedPack?: Record<string, string>;
  catalogEn: Record<string, string>;
  catalogByLang: Record<string, Record<string, string>>;
}): string {
  const lang = normalizeLangCode(opts.lang) || "en";
  const sourceLang = normalizeLangCode(opts.sourceLang) || "en";
  const identity = canonicalTranslationKey(opts.identity) || opts.identity;
  const localePack = opts.merchantPacks[lang];
  const sourceText = typeof opts.sourceText === "string" ? opts.sourceText : "";
  const customized = isCustomizedFieldSource(
    identity,
    sourceText,
    opts.catalogEn,
    opts.catalogByLang,
    sourceLang,
  );
  const scoped = readExplicitMerchantText(localePack, scopedMerchantKeys(opts.formId, identity));

  if (customized && lang === sourceLang) {
    return sourceText;
  }

  if (scoped !== null) {
    if (
      customized &&
      isStaleCatalogScopedText(identity, scoped, lang, opts.catalogEn, opts.catalogByLang)
    ) {
      return sourceText;
    }
    return scoped;
  }

  if (customized) {
    return sourceText;
  }

  const legacy = readExplicitMerchantText(localePack, legacyMerchantKeys(identity));
  if (legacy !== null) return legacy;

  if (lang !== sourceLang) {
    const sourceLegacy = readExplicitMerchantText(
      opts.merchantPacks[sourceLang],
      localeMerchantKeys(opts.formId, identity),
    );
    if (sourceLegacy !== null) return sourceLegacy;
  }

  if (opts.resolvedPack && hasOwnString(opts.resolvedPack, identity)) {
    return opts.resolvedPack[identity];
  }
  const localeCatalog = catalogTextForLang(
    identity,
    lang,
    opts.catalogEn,
    opts.catalogByLang,
  );
  if (localeCatalog) return localeCatalog;
  return sourceText;
}

function writePackValue(pack: Record<string, string>, key: string, value: string) {
  pack[key] = value;
  const canonical = canonicalTranslationKey(key);
  if (canonical && canonical !== key) pack[canonical] = value;
  if (key === "address_line_2") pack.address2 = value;
  if (key === "newsletter_label") pack.newsletter = value;
}

function overlayResolved(
  pack: Record<string, string>,
  opts: {
    identity: string;
    sourceText: string;
    lang: string;
    sourceLang: string;
    formId?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
) {
  const value = resolveFieldPresentationText({
    ...opts,
    resolvedPack: pack,
  });
  writePackValue(pack, opts.identity, value);
  if (opts.formId) {
    writePackValue(pack, formScopedTranslationKey(opts.formId, opts.identity), value);
  }
}

function optionSourceText(opt: unknown): string {
  if (typeof opt === "string") return opt;
  if (opt && typeof opt === "object") {
    const o = opt as { label?: unknown; text?: unknown; value?: unknown };
    return String(o.label ?? o.text ?? o.value ?? "");
  }
  return opt != null ? String(opt) : "";
}

function overlayFieldCopy(
  pack: Record<string, string>,
  field: FieldPresentationField,
  opts: {
    lang: string;
    sourceLang: string;
    formId?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
) {
  const typeKey = builtinLabelKeyForType(field.type);
  const translationKey = trimStr(field.translationKey);
  const identity = typeKey || translationKey;
  if (!identity) return;

  overlayResolved(pack, {
    ...opts,
    identity,
    sourceText: typeof field.label === "string" ? field.label : "",
  });

  const placeholderEmpty =
    field.placeholderEmpty === true ||
    (Object.prototype.hasOwnProperty.call(field, "placeholder") &&
      typeof field.placeholder === "string" &&
      !trimStr(field.placeholder));
  if (placeholderEmpty) {
    writePackValue(pack, `${identity}_placeholder`, "");
  } else if (typeof field.placeholder === "string") {
    overlayResolved(pack, {
      ...opts,
      identity: `${identity}_placeholder`,
      sourceText: field.placeholder,
    });
  }

  if (typeof field.helpText === "string") {
    overlayResolved(pack, {
      ...opts,
      identity: `${identity}_help`,
      sourceText: field.helpText,
    });
  }

  if (translationKey && Array.isArray(field.options)) {
    const optionIds = Array.isArray(field.optionIds) ? field.optionIds : [];
    field.options.forEach((opt, index) => {
      const sourceText = optionSourceText(opt);
      const optionId = trimStr(optionIds[index]);
      if (optionId) {
        overlayResolved(pack, {
          ...opts,
          identity: `${translationKey}_opt_${optionId}`,
          sourceText,
        });
      }
      overlayResolved(pack, {
        ...opts,
        identity: `${translationKey}_option_${index}`,
        sourceText,
      });
    });
  }
}

function overlayCtiNested(
  pack: Record<string, string>,
  field: FieldPresentationField,
  opts: {
    lang: string;
    sourceLang: string;
    formId?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
) {
  const cfg =
    field.companyTaxInformation &&
    typeof field.companyTaxInformation === "object" &&
    !Array.isArray(field.companyTaxInformation)
      ? (field.companyTaxInformation as Record<string, unknown>)
      : null;
  const countries = cfg && Array.isArray(cfg.countries) ? cfg.countries : [];
  for (const country of countries) {
    if (!country || typeof country !== "object" || Array.isArray(country)) continue;
    const nestedFields = Array.isArray((country as { fields?: unknown }).fields)
      ? ((country as { fields: unknown[] }).fields)
      : [];
    for (const nested of nestedFields) {
      if (!nested || typeof nested !== "object" || Array.isArray(nested)) continue;
      overlayFieldCopy(pack, nested as FieldPresentationField, opts);
    }
  }
}

/** Overlay Form Builder source copy onto a resolved storefront pack for one form. */
export function applyFormFieldPresentationToPack(
  pack: Record<string, string>,
  fields: unknown,
  opts: {
    lang: string;
    sourceLang: string;
    formId?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
): Record<string, string> {
  const out = { ...pack };
  if (!Array.isArray(fields)) return out;
  for (const raw of fields) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const field = raw as FieldPresentationField;
    overlayFieldCopy(out, field, opts);
    if (String(field.type || "").trim().toLowerCase() === "company_tax_information") {
      overlayCtiNested(out, field, opts);
    }
  }
  return out;
}

/** Overlay heading, description, and submit copy with the same precedence as field labels. */
export function applyFormChromePresentationToPack(
  pack: Record<string, string>,
  opts: {
    lang: string;
    sourceLang: string;
    formId?: string | null;
    formType?: string | null;
    heading: string;
    description: string;
    submitButtonText: string;
    headingKey?: string | null;
    descriptionKey?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
): Record<string, string> {
  const out = { ...pack };
  const company = String(opts.formType || "").trim().toLowerCase() === "company";
  const headingIdentity =
    trimStr(opts.headingKey) || (company ? "b2b_company_heading" : "create_your_account");
  const descriptionIdentity =
    trimStr(opts.descriptionKey) || (company ? "b2b_company_description" : "form_description");
  const chrome: Array<[string, string, string]> = [
    [headingIdentity, opts.heading, "storefront_heading"],
    [descriptionIdentity, opts.description, "storefront_description"],
    ["submit", opts.submitButtonText, "storefront_submit"],
  ];
  for (const [identity, sourceText, publicKey] of chrome) {
    const value = resolveFieldPresentationText({
      identity,
      sourceText,
      lang: opts.lang,
      sourceLang: opts.sourceLang,
      formId: opts.formId,
      merchantPacks: opts.merchantPacks,
      resolvedPack: out,
      catalogEn: opts.catalogEn,
      catalogByLang: opts.catalogByLang,
    });
    writePackValue(out, identity, value);
    const customized = isCustomizedFieldSource(
      identity,
      sourceText,
      opts.catalogEn,
      opts.catalogByLang,
      opts.sourceLang,
    );
    const scoped = opts.formId
      ? formScopedTranslationKey(opts.formId, identity)
      : "";
    const localePack = opts.merchantPacks[opts.lang];
    const hasMerchantChrome =
      Boolean(localePack) &&
      ((scoped && Object.prototype.hasOwnProperty.call(localePack, scoped)) ||
        Object.prototype.hasOwnProperty.call(localePack || {}, identity));
    if (customized || hasMerchantChrome || Object.prototype.hasOwnProperty.call(out, publicKey)) {
      out[publicKey] = value;
    }
  }
  return out;
}

/** Settings editor: customized source labels stay visible and are not treated as catalog inheritance. */
export function applyDiscoveredSourcePresentation(
  pack: Record<string, string>,
  sourceByKey: Record<string, string>,
  opts: {
    lang: string;
    sourceLang: string;
    formId?: string | null;
    merchantPacks: FieldPresentationPacks;
    catalogEn: Record<string, string>;
    catalogByLang: Record<string, Record<string, string>>;
  },
): Record<string, string> {
  const out = { ...pack };
  for (const [key, sourceText] of Object.entries(sourceByKey || {})) {
    const identity = formScopedCatalogIdentity(key) || key;
    overlayResolved(out, {
      ...opts,
      identity,
      sourceText,
    });
    if (key !== identity) out[key] = out[identity] ?? sourceText;
  }
  return out;
}
