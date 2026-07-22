/**
 * Client-safe defaults for form builder preview / placeholders.
 * Keep in sync with `DEFAULT_TRANSLATIONS_EN` keys: create_your_account, form_description, submit.
 */
export const STOREFRONT_FORM_DEFAULTS_EN = {
    create_your_account: "Create Your Account",
    form_description:
        "Please fill out the information below to create your account. Your registration will be reviewed by our team.",
    /** Default submit button label on the storefront registration form. */
    submit_button_text: "Submit",
} as const;

/** Default storefront title + subtitle for Shopify B2B company forms. */
export const STOREFRONT_COMPANY_FORM_DEFAULTS_EN = {
    heading: "B2B Company",
    description:
        "Please fill out the information below to register your company. Your application will be reviewed by our team.",
} as const;

/**
 * Legacy / short company description seen on some merchant forms.
 * Treat as built-in so locale translations still apply.
 */
export const STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN = [
    "Complete the form below to register your company.",
] as const;

/** All known English built-in headings (any form type). */
export const BUILTIN_EN_STOREFRONT_HEADINGS = new Set<string>([
    STOREFRONT_FORM_DEFAULTS_EN.create_your_account.trim(),
    STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading.trim(),
]);

/** All known English built-in descriptions (any form type + aliases). */
export const BUILTIN_EN_STOREFRONT_DESCRIPTIONS = new Set<string>([
    STOREFRONT_FORM_DEFAULTS_EN.form_description.trim(),
    STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description.trim(),
    ...STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN.map((s) => s.trim()),
]);

function normalizedFormType(formType: string | null | undefined): string {
    return (formType || "").trim().toLowerCase();
}

/** True when the value is a built-in English placeholder (not merchant-customized copy). */
export function isBuiltinEnglishStorefrontHeading(
    value: string | null | undefined,
    _formType?: string | null | undefined,
): boolean {
    const v = (value || "").trim();
    if (!v) return false;
    return BUILTIN_EN_STOREFRONT_HEADINGS.has(v);
}

/** True when the value is a built-in English placeholder (not merchant-customized copy). */
export function isBuiltinEnglishStorefrontDescription(
    value: string | null | undefined,
    _formType?: string | null | undefined,
): boolean {
    const v = (value || "").trim();
    if (!v) return false;
    return BUILTIN_EN_STOREFRONT_DESCRIPTIONS.has(v);
}

/**
 * Resolve storefront heading for the active locale.
 * - `""` (explicit empty) → `""` so the storefront hides the heading
 * - custom text → that text
 * - null / builtin English → localized string from `translations` (or null for storefront `t()`)
 */
export function resolveLocalizedStorefrontHeading(
    formType: string | null | undefined,
    heading: string | null | undefined,
    translations: Record<string, string>,
): string | null {
    const type = normalizedFormType(formType);
    if (typeof heading === "string" && !heading.trim()) {
        return "";
    }
    const trimmed = typeof heading === "string" ? heading.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontHeading(trimmed, type)) {
        return trimmed;
    }
    let key = type === "company" ? "b2b_company_heading" : "create_your_account";
    if (trimmed === STOREFRONT_FORM_DEFAULTS_EN.create_your_account.trim()) {
        key = "create_your_account";
    } else if (trimmed === STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading.trim()) {
        key = "b2b_company_heading";
    }
    const loc = (translations[key] || "").trim();
    if (loc && loc !== STOREFRONT_FORM_DEFAULTS_EN.create_your_account.trim() && loc !== STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading.trim()) {
        return loc;
    }
    return null;
}

/**
 * Resolve storefront description for the active locale.
 * - `""` (explicit empty) → `""` so the storefront hides the description
 * - custom text → that text
 * - null / builtin English → localized string from `translations` (or null for storefront `t()`)
 */
export function resolveLocalizedStorefrontDescription(
    formType: string | null | undefined,
    description: string | null | undefined,
    translations: Record<string, string>,
): string | null {
    const type = normalizedFormType(formType);
    if (typeof description === "string" && !description.trim()) {
        return "";
    }
    const trimmed = typeof description === "string" ? description.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontDescription(trimmed, type)) {
        return trimmed;
    }
    let key = type === "company" ? "b2b_company_description" : "form_description";
    if (trimmed === STOREFRONT_FORM_DEFAULTS_EN.form_description.trim()) {
        key = "form_description";
    } else if (
        trimmed === STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description.trim() ||
        STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN.some((a) => a.trim() === trimmed)
    ) {
        key = "b2b_company_description";
    }
    const loc = (translations[key] || "").trim();
    if (
        loc &&
        loc !== STOREFRONT_FORM_DEFAULTS_EN.form_description.trim() &&
        loc !== STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description.trim() &&
        !STOREFRONT_COMPANY_FORM_DESC_ALIASES_EN.some((a) => a.trim() === loc)
    ) {
        return loc;
    }
    return null;
}

/** @deprecated Use resolveLocalizedStorefrontHeading — do not inject English on the API. */
export function resolveStorefrontHeadingForFormType(
    formType: string | null | undefined,
    heading: string | null | undefined,
): string | null {
    const trimmed = typeof heading === "string" ? heading.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontHeading(trimmed, formType)) {
        return trimmed;
    }
    return null;
}

/** @deprecated Use resolveLocalizedStorefrontDescription — do not inject English on the API. */
export function resolveStorefrontDescriptionForFormType(
    formType: string | null | undefined,
    description: string | null | undefined,
): string | null {
    const trimmed = typeof description === "string" ? description.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontDescription(trimmed, formType)) {
        return trimmed;
    }
    return null;
}

/** True when the value is the built-in English submit label (not merchant-customized copy). */
export function isBuiltinEnglishStorefrontSubmitButton(value: string | null | undefined): boolean {
    const v = (value || "").trim();
    if (!v) return true;
    return v === STOREFRONT_FORM_DEFAULTS_EN.submit_button_text.trim();
}

/**
 * Resolve submit button label for the active locale.
 * Returns null when unset so the storefront script can use its translation fallback.
 */
export function resolveLocalizedStorefrontSubmitButton(
    submitButtonText: string | null | undefined,
    translations: Record<string, string>,
): string | null {
    const trimmed = typeof submitButtonText === "string" ? submitButtonText.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontSubmitButton(trimmed)) {
        return trimmed;
    }
    const loc = (translations.submit || "").trim();
    if (loc && !isBuiltinEnglishStorefrontSubmitButton(loc)) {
        return loc;
    }
    return null;
}

/** Persist null when the merchant left the built-in English placeholder unchanged. */
export function normalizeStorefrontSubmitButtonForDb(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed || isBuiltinEnglishStorefrontSubmitButton(trimmed)) return null;
    return trimmed;
}

/**
 * Persist storefront heading/description:
 * - cleared field → `""` (hide on storefront)
 * - built-in English default → `null` (use locale translations)
 * - custom text → trimmed string
 */
export function normalizeStorefrontCopyForDb(
    value: string,
    formType: string | null | undefined,
    kind: "heading" | "description",
): string | null {
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (kind === "heading" && isBuiltinEnglishStorefrontHeading(trimmed, formType)) return null;
    if (kind === "description" && isBuiltinEnglishStorefrontDescription(trimmed, formType)) return null;
    return trimmed;
}

export type StorefrontFormDefaultCopyKey = keyof typeof STOREFRONT_FORM_DEFAULTS_EN;

/** Default heading text for Form Builder fields (written in, not only as placeholder). */
export function defaultStorefrontHeadingForFormType(formType: string | null | undefined): string {
    return normalizedFormType(formType) === "company"
        ? STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading
        : STOREFRONT_FORM_DEFAULTS_EN.create_your_account;
}

/** Default description text for Form Builder fields (written in, not only as placeholder). */
export function defaultStorefrontDescriptionForFormType(formType: string | null | undefined): string {
    return normalizedFormType(formType) === "company"
        ? STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description
        : STOREFRONT_FORM_DEFAULTS_EN.form_description;
}

/**
 * Load saved copy for the form builder.
 * - `""` stays empty (merchant cleared — hide on storefront)
 * - `null` / unset → built-in default text written into the field
 */
export function readStorefrontCopyFromDb(
    value: string | null | undefined,
    formType?: string | null,
    kind: "heading" | "description" = "heading",
): string {
    if (typeof value === "string") {
        if (!value.trim()) return "";
        return value;
    }
    return kind === "description"
        ? defaultStorefrontDescriptionForFormType(formType)
        : defaultStorefrontHeadingForFormType(formType);
}

/** Submit button: empty when unset so Form Builder shows the English placeholder only. */
export function readStorefrontSubmitButtonFromDb(value: string | null | undefined): string {
    return typeof value === "string" ? value : "";
}
