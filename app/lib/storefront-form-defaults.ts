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

export function resolveStorefrontHeadingForFormType(
    formType: string | null | undefined,
    heading: string | null | undefined,
): string | null {
    const trimmed = typeof heading === "string" ? heading.trim() : "";
    if (trimmed) return trimmed;
    if ((formType || "").trim().toLowerCase() === "company") {
        return STOREFRONT_COMPANY_FORM_DEFAULTS_EN.heading;
    }
    return null;
}

export function resolveStorefrontDescriptionForFormType(
    formType: string | null | undefined,
    description: string | null | undefined,
): string | null {
    const trimmed = typeof description === "string" ? description.trim() : "";
    if (trimmed) return trimmed;
    if ((formType || "").trim().toLowerCase() === "company") {
        return STOREFRONT_COMPANY_FORM_DEFAULTS_EN.description;
    }
    return null;
}

export type StorefrontFormDefaultCopyKey = keyof typeof STOREFRONT_FORM_DEFAULTS_EN;

/** Load saved copy for the form builder — empty string stays empty (merchant cleared the field). */
export function readStorefrontCopyFromDb(value: string | null | undefined): string {
    return typeof value === "string" ? value : "";
}

/** Submit button: null/undefined → default "Submit"; explicit empty string stays empty. */
export function readStorefrontSubmitButtonFromDb(value: string | null | undefined): string {
    if (value === null || value === undefined) {
        return STOREFRONT_FORM_DEFAULTS_EN.submit_button_text;
    }
    return typeof value === "string" ? value : STOREFRONT_FORM_DEFAULTS_EN.submit_button_text;
}
