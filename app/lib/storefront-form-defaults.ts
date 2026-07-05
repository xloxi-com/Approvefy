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

function normalizedFormType(formType: string | null | undefined): string {
    return (formType || "").trim().toLowerCase();
}

/** True when the value is the built-in English placeholder (not merchant-customized copy). */
export function isBuiltinEnglishStorefrontHeading(
    value: string | null | undefined,
    formType: string | null | undefined,
): boolean {
    const v = (value || "").trim();
    if (!v) return false;
    if (normalizedFormType(formType) === "company") {
        return v === STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading.trim();
    }
    return v === STOREFRONT_FORM_DEFAULTS_EN.create_your_account.trim();
}

/** True when the value is the built-in English placeholder (not merchant-customized copy). */
export function isBuiltinEnglishStorefrontDescription(
    value: string | null | undefined,
    formType: string | null | undefined,
): boolean {
    const v = (value || "").trim();
    if (!v) return false;
    if (normalizedFormType(formType) === "company") {
        return v === STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description.trim();
    }
    return v === STOREFRONT_FORM_DEFAULTS_EN.form_description.trim();
}

/**
 * Resolve storefront heading for the active locale.
 * Returns null when unset so the storefront script can use its translation fallback.
 */
export function resolveLocalizedStorefrontHeading(
    formType: string | null | undefined,
    heading: string | null | undefined,
    translations: Record<string, string>,
): string | null {
    const type = normalizedFormType(formType);
    const trimmed = typeof heading === "string" ? heading.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontHeading(trimmed, type)) {
        return trimmed;
    }
    if (type === "company") {
        const loc = (translations.b2b_company_heading || "").trim();
        return loc || null;
    }
    const loc = (translations.create_your_account || "").trim();
    return loc || null;
}

/**
 * Resolve storefront description for the active locale.
 * Returns null when unset so the storefront script can use its translation fallback.
 */
export function resolveLocalizedStorefrontDescription(
    formType: string | null | undefined,
    description: string | null | undefined,
    translations: Record<string, string>,
): string | null {
    const type = normalizedFormType(formType);
    const trimmed = typeof description === "string" ? description.trim() : "";
    if (trimmed && !isBuiltinEnglishStorefrontDescription(trimmed, type)) {
        return trimmed;
    }
    if (type === "company") {
        const loc = (translations.b2b_company_description || "").trim();
        return loc || null;
    }
    const loc = (translations.form_description || "").trim();
    return loc || null;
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
    return loc || null;
}

/** Persist null when the merchant left the built-in English placeholder unchanged. */
export function normalizeStorefrontSubmitButtonForDb(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed || isBuiltinEnglishStorefrontSubmitButton(trimmed)) return null;
    return trimmed;
}

/** Persist null when the merchant left the built-in English placeholder unchanged. */
export function normalizeStorefrontCopyForDb(
    value: string,
    formType: string | null | undefined,
    kind: "heading" | "description",
): string | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (kind === "heading" && isBuiltinEnglishStorefrontHeading(trimmed, formType)) return null;
    if (kind === "description" && isBuiltinEnglishStorefrontDescription(trimmed, formType)) return null;
    return trimmed;
}

export type StorefrontFormDefaultCopyKey = keyof typeof STOREFRONT_FORM_DEFAULTS_EN;

/** Load saved copy for the form builder — empty string stays empty (merchant cleared the field). */
export function readStorefrontCopyFromDb(value: string | null | undefined): string {
    return typeof value === "string" ? value : "";
}

/** Submit button: empty when unset so Form Builder shows the English placeholder only. */
export function readStorefrontSubmitButtonFromDb(value: string | null | undefined): string {
    return typeof value === "string" ? value : "";
}
