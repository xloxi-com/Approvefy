export interface LanguageOption {
    code: string;
    name: string;
}

export const CORE_LANGUAGES: LanguageOption[] = [
    { code: "en", name: "English" },
    { code: "fr", name: "French" },
    { code: "de", name: "German" },
    { code: "es", name: "Spanish" },
    { code: "it", name: "Italian" },
    { code: "nl", name: "Dutch" },
    { code: "pl", name: "Polish" },
    { code: "pt", name: "Portuguese" },
];

export const CORE_LANGUAGE_CODES = CORE_LANGUAGES.map((l) => l.code) as ReadonlyArray<string>;

export function normalizeLangCode(code: unknown): string {
    return String(code ?? "").trim().toLowerCase();
}

export function isCoreLanguageCode(code: string): boolean {
    return CORE_LANGUAGE_CODES.includes(normalizeLangCode(code));
}

export function filterLanguageOptionsToCoreOnly(options: LanguageOption[]): LanguageOption[] {
    return options.filter((l) => isCoreLanguageCode(l.code));
}

export function coreLanguageName(code: string): string | null {
    const c = normalizeLangCode(code);
    const found = CORE_LANGUAGES.find((l) => l.code === c);
    return found?.name ?? null;
}

/**
 * Map a Shopify shop locale (e.g. `fr`, `fr-CA`, `pt-BR`) to an Approvefy
 * core language code. Unsupported locales fall back to English.
 */
export function mapShopLocaleToAppLanguage(locale: unknown): string {
    const raw = normalizeLangCode(locale).replace(/_/g, "-");
    if (!raw) return "en";
    if (isCoreLanguageCode(raw)) return normalizeLangCode(raw);
    const primary = raw.split("-")[0] || "";
    if (primary && isCoreLanguageCode(primary)) return primary;
    return "en";
}

