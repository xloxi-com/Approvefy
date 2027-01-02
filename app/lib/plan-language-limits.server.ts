import type { MerchantPlanId } from "./merchant-plan";
import {
  planAllowsCustomManualLanguages,
  planAllowsMultipleStorefrontLanguages,
} from "./plan-limits";
import {
  CORE_LANGUAGES,
  filterLanguageOptionsToCoreOnly,
  normalizeLangCode,
  type LanguageOption,
} from "./languages";

function sanitizeLanguageOptions(options: Array<{ code?: string; name?: string }>): LanguageOption[] {
  const out: LanguageOption[] = [];
  for (const o of options) {
    const code = normalizeLangCode(o?.code ?? o?.name);
    if (!code) continue;
    const name = String(o?.name ?? code).trim() || code;
    out.push({ code, name });
  }
  const seen = new Set<string>();
  return out.filter((l) => {
    const c = normalizeLangCode(l.code);
    if (!c || seen.has(c)) return false;
    seen.add(c);
    return true;
  });
}

const SOURCES_PACK = "_sources";
const REVIEW_PACK = "_review";

function sanitizeFormTranslations(input: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (k === SOURCES_PACK || k === REVIEW_PACK || normalizeLangCode(k) === SOURCES_PACK) {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        out[k === REVIEW_PACK ? REVIEW_PACK : SOURCES_PACK] = v as Record<string, string>;
      }
      continue;
    }
    const code = normalizeLangCode(k);
    if (!code || !v || typeof v !== "object" || Array.isArray(v)) continue;
    out[code] = v as Record<string, string>;
  }
  for (const core of CORE_LANGUAGES) {
    if (!out[core.code]) out[core.code] = {};
  }
  return out;
}

function preserveSourcesPack(
  original: Record<string, Record<string, string>>,
  next: Record<string, Record<string, string>>,
): Record<string, Record<string, string>> {
  const out = { ...next };
  const sources = original[SOURCES_PACK];
  if (sources && typeof sources === "object") out[SOURCES_PACK] = sources;
  const review = original[REVIEW_PACK];
  if (review && typeof review === "object") out[REVIEW_PACK] = review;
  return out;
}

/** Plan-visible translation packs for storefront resolve. Stored packs stay on disk. */
export function effectiveStorefrontTranslationPacks(
  merchantPlan: MerchantPlanId,
  formTranslations: Record<string, Record<string, string>> | null | undefined,
): Record<string, Record<string, string>> {
  const all = formTranslations && typeof formTranslations === "object" ? formTranslations : {};
  if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
    const enOnly: Record<string, Record<string, string>> = {};
    if (all.en && typeof all.en === "object") enOnly.en = all.en;
    if (all[SOURCES_PACK]) enOnly[SOURCES_PACK] = all[SOURCES_PACK];
    if (all[REVIEW_PACK]) enOnly[REVIEW_PACK] = all[REVIEW_PACK];
    return enOnly;
  }
  if (!planAllowsCustomManualLanguages(merchantPlan)) {
    const coreOnly: Record<string, Record<string, string>> = {};
    for (const [key, pack] of Object.entries(all)) {
      if (key === SOURCES_PACK || key === REVIEW_PACK || CORE_LANGUAGES.some((lang) => lang.code === normalizeLangCode(key))) {
        coreOnly[key === SOURCES_PACK || key === REVIEW_PACK ? key : normalizeLangCode(key)] = pack;
      }
    }
    return coreOnly;
  }
  return all;
}

/** Normalize language + translation settings for the shop's effective billing tier. */
export function applyPlanLanguageLimitsForShop(
  merchantPlan: MerchantPlanId,
  input: {
    defaultLanguage: string;
    languageOptions: LanguageOption[];
    formTranslations: Record<string, Record<string, string>>;
  },
): {
  defaultLanguage: string;
  languageOptions: LanguageOption[];
  formTranslations: Record<string, Record<string, string>>;
} {
  const languageOptions = sanitizeLanguageOptions(input.languageOptions);
  const formTranslations = sanitizeFormTranslations(input.formTranslations);

  if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
    // Hide extra languages in entitlements without deleting stored translation packs.
    return {
      defaultLanguage: "en",
      languageOptions: [{ code: "en", name: "English" }],
      formTranslations: preserveSourcesPack(formTranslations, formTranslations),
    };
  }

  if (!planAllowsCustomManualLanguages(merchantPlan)) {
    const coreOptions = filterLanguageOptionsToCoreOnly(languageOptions);
    const allowed = new Set(coreOptions.map((l) => normalizeLangCode(l.code)));
    const defaultNorm = normalizeLangCode(input.defaultLanguage);
    // Keep custom packs on disk so a later Premium upgrade can restore them.
    // Storefront and Settings still hide custom languages when the plan does not allow them.
    return {
      defaultLanguage: allowed.has(defaultNorm) ? defaultNorm : "en",
      languageOptions: coreOptions.length > 0 ? coreOptions : [{ code: "en", name: "English" }],
      formTranslations: preserveSourcesPack(formTranslations, formTranslations),
    };
  }

  return {
    defaultLanguage: normalizeLangCode(input.defaultLanguage) || "en",
    languageOptions,
    formTranslations: preserveSourcesPack(formTranslations, formTranslations),
  };
}
