import { THEME_DEFAULTS, type ThemeSettings } from "./theme-settings";

export type AppearanceTemplateId =
  | "classic-minimal"
  | "modern-slate"
  | "business-blue"
  | "soft-neutral"
  | "forest-studio";

export type AppearanceTemplate = {
  id: AppearanceTemplateId;
  label: string;
  /** A full ThemeSettings preset to apply in Admin. */
  theme: ThemeSettings;
  /**
   * Extra CSS appended after buildThemeCss().
   * Premium templates stay schema-driven — keep this empty unless a rare scoped exception is required.
   */
  extraCss: string;
};

/** Shared professional spacing / sizing contract for every premium template. */
const PREMIUM_LAYOUT: Partial<ThemeSettings> = {
  spacingDensity: "comfortable",
  cardLayout: "card",
  cardShadow: "soft",
  cardRadius: "12px",
  cardPadding: "32px",
  inputHeight: "44px",
  buttonHeight: "44px",
  inputRadius: "8px",
  buttonRadius: "8px",
  inputBorderWidth: "1px",
  inputBorderStyle: "solid",
  buttonWidth: "full",
  buttonStyle: "solid",
  baseFontSize: "14px",
  formTitleFontSize: "28px",
  formDescriptionFontSize: "14px",
  labelFontSize: "14px",
  inputFontSize: "14px",
  buttonFontSize: "14px",
  containerMaxWidth: "700px",
  errorColor: "#dc2626",
  successColor: "#16a34a",
  formTitleTextAlign: "left",
  formTitleTextAlignMobile: "center",
  formDescriptionTextAlign: "left",
  formDescriptionTextAlignMobile: "center",
  formAlign: "center",
  inheritThemeFont: false,
  fontFamily: THEME_DEFAULTS.fontFamily,
};

function t(theme: Partial<ThemeSettings>): ThemeSettings {
  return {
    ...THEME_DEFAULTS,
    ...PREMIUM_LAYOUT,
    appearanceMode: "custom",
    inheritThemeFont: false,
    ...theme,
  };
}

/**
 * Previous 10-template catalogue IDs → closest new premium template.
 * Merchants who saved an old id keep a valid select value without breaking loads.
 */
export const LEGACY_APPEARANCE_TEMPLATE_ALIASES: Readonly<Record<string, AppearanceTemplateId>> = {
  clean: "classic-minimal",
  graphite: "classic-minimal",
  aurora: "modern-slate",
  neo: "modern-slate",
  ocean: "business-blue",
  midnight: "business-blue",
  violet: "business-blue",
  sand: "soft-neutral",
  blush: "soft-neutral",
  emerald: "forest-studio",
};

export const DEFAULT_APPEARANCE_TEMPLATE_ID: AppearanceTemplateId = "classic-minimal";

export const APPEARANCE_TEMPLATES: AppearanceTemplate[] = [
  {
    id: "classic-minimal",
    label: "Classic Minimal",
    theme: t({
      cardBg: "#ffffff",
      cardText: "#374151",
      headingColor: "#111827",
      formDescriptionColor: "#6b7280",
      labelColor: "#374151",
      inputText: "#111827",
      inputBg: "#ffffff",
      inputBorder: "#e5e7eb",
      cardBorder: "#e5e7eb",
      primaryButtonBg: "#111827",
      primaryButtonText: "#ffffff",
      accentColor: "#111827",
    }),
    extraCss: "",
  },
  {
    id: "modern-slate",
    label: "Modern Slate",
    theme: t({
      cardBg: "#f8fafc",
      cardText: "#334155",
      headingColor: "#0f172a",
      formDescriptionColor: "#64748b",
      labelColor: "#334155",
      inputText: "#0f172a",
      inputBg: "#ffffff",
      inputBorder: "#cbd5e1",
      cardBorder: "#e2e8f0",
      primaryButtonBg: "#475569",
      primaryButtonText: "#ffffff",
      accentColor: "#475569",
    }),
    extraCss: "",
  },
  {
    id: "business-blue",
    label: "Business Blue",
    theme: t({
      cardBg: "#ffffff",
      cardText: "#1e3a5f",
      headingColor: "#0f172a",
      formDescriptionColor: "#64748b",
      labelColor: "#1e3a5f",
      inputText: "#0f172a",
      inputBg: "#ffffff",
      inputBorder: "#dbe3ee",
      cardBorder: "#e2e8f0",
      primaryButtonBg: "#1d4ed8",
      primaryButtonText: "#ffffff",
      accentColor: "#1d4ed8",
    }),
    extraCss: "",
  },
  {
    id: "soft-neutral",
    label: "Soft Neutral",
    theme: t({
      cardBg: "#faf8f5",
      cardText: "#44403c",
      headingColor: "#1c1917",
      formDescriptionColor: "#78716c",
      labelColor: "#57534e",
      inputText: "#1c1917",
      inputBg: "#ffffff",
      inputBorder: "#e7e5e4",
      cardBorder: "#e7e5e4",
      primaryButtonBg: "#57534e",
      primaryButtonText: "#fafaf9",
      accentColor: "#57534e",
    }),
    extraCss: "",
  },
  {
    id: "forest-studio",
    label: "Forest Studio",
    theme: t({
      cardBg: "#f4f7f4",
      cardText: "#166534",
      headingColor: "#14532d",
      formDescriptionColor: "#4d7c5a",
      labelColor: "#166534",
      inputText: "#14532d",
      inputBg: "#ffffff",
      inputBorder: "#d5e4d8",
      cardBorder: "#dce8df",
      primaryButtonBg: "#166534",
      primaryButtonText: "#ffffff",
      accentColor: "#166534",
    }),
    extraCss: "",
  },
];

export function getAppearanceTemplateId(raw: unknown): AppearanceTemplateId {
  if (typeof raw !== "string") return DEFAULT_APPEARANCE_TEMPLATE_ID;
  const v = raw.trim();
  if (!v) return DEFAULT_APPEARANCE_TEMPLATE_ID;
  if (APPEARANCE_TEMPLATES.some((tpl) => tpl.id === v)) {
    return v as AppearanceTemplateId;
  }
  const legacy = LEGACY_APPEARANCE_TEMPLATE_ALIASES[v];
  if (legacy) return legacy;
  return DEFAULT_APPEARANCE_TEMPLATE_ID;
}

export function getAppearanceTemplate(id: unknown): AppearanceTemplate {
  const safeId = getAppearanceTemplateId(id);
  return APPEARANCE_TEMPLATES.find((x) => x.id === safeId) ?? APPEARANCE_TEMPLATES[0]!;
}

export function appendAppearanceTemplateCss(baseCss: string, templateId: unknown): string {
  const tpl = getAppearanceTemplate(templateId);
  const extra = (tpl.extraCss ?? "").trim();
  if (!extra) return baseCss;
  return `${baseCss}\n\n/* Appearance template: ${tpl.id} */\n${extra}\n`;
}
