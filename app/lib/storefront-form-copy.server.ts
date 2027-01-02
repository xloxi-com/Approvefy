/**
 * Locale-aware storefront heading / description / submit resolution.
 * Treats built-in copy in ANY language (and Form Translations overrides) as
 * translatable — so French saved defaults still become English on /en/.
 */

import {
    STOREFRONT_COMPANY_FORM_DEFAULTS_EN,
    STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN,
    STOREFRONT_FORM_DEFAULTS_EN,
} from "./storefront-form-defaults";
import {
    DEFAULT_TRANSLATIONS_BY_LANG,
    DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";
import { formScopedTranslationKey } from "./translation-keys";
import { resolveFieldPresentationText } from "./field-presentation";

const HEADING_KEYS = ["create_your_account", "b2b_company_heading"] as const;
const DESCRIPTION_KEYS = ["form_description", "b2b_company_description"] as const;

type FormTranslations = Record<string, Record<string, string>>;

function norm(value: string | null | undefined): string {
    return String(value ?? "").trim();
}

function allPacks(formTranslations?: FormTranslations | null): Record<string, string>[] {
    const packs: Record<string, string>[] = [DEFAULT_TRANSLATIONS_EN];
    for (const pack of Object.values(DEFAULT_TRANSLATIONS_BY_LANG)) {
        if (pack) packs.push(pack);
    }
    if (formTranslations) {
        for (const pack of Object.values(formTranslations)) {
            if (pack && typeof pack === "object") packs.push(pack);
        }
    }
    return packs;
}

function matchKey(
    text: string,
    keys: readonly string[],
    formTranslations?: FormTranslations | null,
): string | null {
    const trimmed = norm(text);
    if (!trimmed) return null;
    for (const pack of allPacks(formTranslations)) {
        for (const key of keys) {
            if (norm(pack[key]) === trimmed) return key;
        }
    }
    return null;
}

/** Public for Liquid snapshot publication — returns translation key or null for custom copy. */
export function detectStorefrontHeadingKey(
    text: string,
    formType: string | null | undefined,
    formTranslations?: FormTranslations | null,
): string | null {
    return matchHeadingKey(text, formType, formTranslations);
}

export function detectStorefrontDescriptionKey(
    text: string,
    formType: string | null | undefined,
    formTranslations?: FormTranslations | null,
): string | null {
    return matchDescriptionKey(text, formType, formTranslations);
}

export function isBuiltinStorefrontSubmit(
    text: string,
    formTranslations?: FormTranslations | null,
): boolean {
    return matchSubmitKey(text, formTranslations);
}

function matchHeadingKey(
    text: string,
    formType: string | null | undefined,
    formTranslations?: FormTranslations | null,
): string | null {
    const trimmed = norm(text);
    if (!trimmed) {
        return (formType || "").trim().toLowerCase() === "company"
            ? "b2b_company_heading"
            : "create_your_account";
    }
    const hit = matchKey(trimmed, HEADING_KEYS, formTranslations);
    if (hit) return hit;
    return null;
}

function matchDescriptionKey(
    text: string,
    formType: string | null | undefined,
    formTranslations?: FormTranslations | null,
): string | null {
    const trimmed = norm(text);
    if (!trimmed) {
        return (formType || "").trim().toLowerCase() === "company"
            ? "b2b_company_description"
            : "form_description";
    }
    if (STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN.some((a) => a.trim() === trimmed)) {
        return "b2b_company_description";
    }
    const hit = matchKey(trimmed, DESCRIPTION_KEYS, formTranslations);
    if (hit) return hit;
    return null;
}

function matchSubmitKey(
    text: string,
    formTranslations?: FormTranslations | null,
): boolean {
    const trimmed = norm(text);
    if (!trimmed) return true;
    if (trimmed === STOREFRONT_FORM_DEFAULTS_EN.submit_button_text.trim()) return true;
    for (const pack of allPacks(formTranslations)) {
        if (norm(pack.submit) === trimmed) return true;
    }
    return false;
}

function localizedOrNull(translations: Record<string, string>, key: string): string | null {
    if (translations && Object.prototype.hasOwnProperty.call(translations, key)) {
        return String(translations[key] ?? "");
    }
    const loc = norm(translations[key]);
    return loc || null;
}

/** Explicit form-scoped or legacy merchant chrome override, including intentional empty. */
export function readMerchantChromeOverride(
    formTranslations: FormTranslations | null | undefined,
    lang: string | null | undefined,
    formId: string | null | undefined,
    identity: string,
): string | null {
    const pack = lang && formTranslations ? formTranslations[lang] : null;
    if (!pack || typeof pack !== "object") return null;
    const scoped = formId ? formScopedTranslationKey(formId, identity) : "";
    if (scoped && Object.prototype.hasOwnProperty.call(pack, scoped) && typeof pack[scoped] === "string") {
        return pack[scoped];
    }
    if (Object.prototype.hasOwnProperty.call(pack, identity) && typeof pack[identity] === "string") {
        return pack[identity];
    }
    return null;
}

/**
 * Resolve storefront heading for the active locale.
 * Built-in copy in any language → current locale translation (or null for storefront `t()`).
 */
export function resolveLocalizedStorefrontHeading(
    formType: string | null | undefined,
    heading: string | null | undefined,
    translations: Record<string, string>,
    formTranslations?: FormTranslations | null,
    formId?: string | null,
    lang?: string | null,
    sourceLang?: string | null,
): string | null {
    if (typeof heading === "string" && !heading.trim()) return "";
    const trimmed = typeof heading === "string" ? heading.trim() : "";
    const identity =
        matchHeadingKey(trimmed, formType, formTranslations) ||
        ((formType || "").trim().toLowerCase() === "company"
            ? "b2b_company_heading"
            : "create_your_account");
    if (formTranslations && lang) {
        return resolveFieldPresentationText({
            identity,
            sourceText: trimmed || DEFAULT_TRANSLATIONS_EN[identity] || "",
            lang,
            sourceLang: sourceLang || "en",
            formId,
            merchantPacks: formTranslations,
            resolvedPack: translations,
            catalogEn: DEFAULT_TRANSLATIONS_EN,
            catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
        });
    }
    const key = matchHeadingKey(trimmed, formType, formTranslations);
    if (!key) {
        return trimmed || null;
    }
    return localizedOrNull(translations, key);
}

/**
 * Resolve storefront description for the active locale.
 */
export function resolveLocalizedStorefrontDescription(
    formType: string | null | undefined,
    description: string | null | undefined,
    translations: Record<string, string>,
    formTranslations?: FormTranslations | null,
    formId?: string | null,
    lang?: string | null,
    sourceLang?: string | null,
): string | null {
    if (typeof description === "string" && !description.trim()) return "";
    const trimmed = typeof description === "string" ? description.trim() : "";
    const identity =
        matchDescriptionKey(trimmed, formType, formTranslations) ||
        ((formType || "").trim().toLowerCase() === "company"
            ? "b2b_company_description"
            : "form_description");
    if (formTranslations && lang) {
        return resolveFieldPresentationText({
            identity,
            sourceText: trimmed || DEFAULT_TRANSLATIONS_EN[identity] || "",
            lang,
            sourceLang: sourceLang || "en",
            formId,
            merchantPacks: formTranslations,
            resolvedPack: translations,
            catalogEn: DEFAULT_TRANSLATIONS_EN,
            catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
        });
    }
    const key = matchDescriptionKey(trimmed, formType, formTranslations);
    if (!key) {
        return trimmed || null;
    }
    return localizedOrNull(translations, key);
}

/**
 * Resolve submit button for the active locale.
 */
export function resolveLocalizedStorefrontSubmitButton(
    submitButtonText: string | null | undefined,
    translations: Record<string, string>,
    formTranslations?: FormTranslations | null,
    formId?: string | null,
    lang?: string | null,
    sourceLang?: string | null,
): string | null {
    const trimmed = typeof submitButtonText === "string" ? submitButtonText.trim() : "";
    if (formTranslations && lang) {
        return resolveFieldPresentationText({
            identity: "submit",
            sourceText: trimmed || DEFAULT_TRANSLATIONS_EN.submit || "Submit",
            lang,
            sourceLang: sourceLang || "en",
            formId,
            merchantPacks: formTranslations,
            resolvedPack: translations,
            catalogEn: DEFAULT_TRANSLATIONS_EN,
            catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
        });
    }
    if (trimmed && !matchSubmitKey(trimmed, formTranslations)) {
        return trimmed;
    }
    return localizedOrNull(translations, "submit");
}

/** Persist null when copy matches a built-in in any language (use locale translations on storefront). */
export function normalizeStorefrontCopyForDb(
    value: string,
    formType: string | null | undefined,
    kind: "heading" | "description",
    formTranslations?: FormTranslations | null,
): string | null {
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (kind === "heading") {
        return matchHeadingKey(trimmed, formType, formTranslations) ? null : trimmed;
    }
    return matchDescriptionKey(trimmed, formType, formTranslations) ? null : trimmed;
}

/** Persist null when submit matches a built-in label in any language. */
export function normalizeStorefrontSubmitButtonForDb(
    value: string,
    formTranslations?: FormTranslations | null,
): string | null {
    const trimmed = value.trim();
    if (!trimmed || matchSubmitKey(trimmed, formTranslations)) return null;
    return trimmed;
}

/** True when heading matches a known built-in (any language). */
export function isBuiltinStorefrontHeading(
    value: string | null | undefined,
    formType?: string | null,
    formTranslations?: FormTranslations | null,
): boolean {
    const v = norm(value);
    if (!v) return false;
    return matchHeadingKey(v, formType, formTranslations) != null;
}

/** True when description matches a known built-in (any language). */
export function isBuiltinStorefrontDescription(
    value: string | null | undefined,
    formType?: string | null,
    formTranslations?: FormTranslations | null,
): boolean {
    const v = norm(value);
    if (!v) return false;
    return matchDescriptionKey(v, formType, formTranslations) != null;
}

/** @deprecated Keep English-only helpers working for older callers. */
export function isBuiltinEnglishStorefrontHeading(
    value: string | null | undefined,
    formType?: string | null,
): boolean {
    return isBuiltinStorefrontHeading(value, formType);
}

export function isBuiltinEnglishStorefrontDescription(
    value: string | null | undefined,
    formType?: string | null,
): boolean {
    return isBuiltinStorefrontDescription(value, formType);
}

export {
    STOREFRONT_COMPANY_FORM_DEFAULTS_EN,
    STOREFRONT_FORM_DEFAULTS_EN,
};
