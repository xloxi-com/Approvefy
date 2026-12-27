import { approvefyFormEl, approvefyFormRoot } from "./appearance-selectors";

export type TextAlignOption = "left" | "center" | "right";
export type AppearanceMode = "theme_inherit" | "custom";
export type SpacingDensity = "compact" | "comfortable";
export type CardLayout = "card" | "borderless";
export type CardShadowOption = "none" | "soft" | "medium";
export type InputBorderStyle = "solid" | "underline";
export type ButtonWidthOption = "full" | "auto";
export type ButtonStyleOption = "solid" | "outline";

export type ThemeSettings = {
  appearanceMode: AppearanceMode;
  formAlign: TextAlignOption;
  spacingDensity: SpacingDensity;
  cardLayout: CardLayout;
  cardBorder: string;
  cardShadow: CardShadowOption;
  cardRadius: string;
  cardPadding: string;
  labelColor: string;
  inputText: string;
  inputHeight: string;
  inputBorderWidth: string;
  inputBorderStyle: InputBorderStyle;
  buttonHeight: string;
  buttonWidth: ButtonWidthOption;
  buttonStyle: ButtonStyleOption;
  successColor: string;
  /** When true (default in theme inherit), storefront uses theme fonts instead of fontFamily. */
  inheritThemeFont: boolean;
  fontFamily: string;
  cardBg: string;
  cardText: string;
  headingColor: string;
  /** Muted subtitle under the storefront heading (`.approvefy-form-description`). */
  formDescriptionColor: string;
  /** Text alignment for the storefront form title (`.approvefy-form-title`). */
  formTitleTextAlign: TextAlignOption;
  /** Mobile text alignment for the storefront form title (`.approvefy-form-title`). */
  formTitleTextAlignMobile: TextAlignOption;
  /** Text alignment for the storefront form description paragraph. */
  formDescriptionTextAlign: TextAlignOption;
  /** Mobile text alignment for the storefront form description paragraph. */
  formDescriptionTextAlignMobile: TextAlignOption;
  baseFontSize: string;
  formTitleFontSize: string;
  formDescriptionFontSize: string;
  labelFontSize: string;
  inputFontSize: string;
  buttonFontSize: string;
  primaryButtonBg: string;
  primaryButtonText: string;
  inputBg: string;
  inputBorder: string;
  inputRadius: string;
  buttonRadius: string;
  containerMaxWidth: string;
  /** Focus, checkbox/radio checked, links */
  accentColor: string;
  /** Required asterisk and validation error messages */
  errorColor: string;
};

const SYSTEM_FONT_STACK =
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * Authoritative professional defaults for new forms, templates (via spread),
 * Reset to theme defaults, Live Preview, and storefront CSS fallbacks.
 * Existing saved merchant themeSettings are never silently rewritten.
 */
export const THEME_DEFAULTS: ThemeSettings = {
  appearanceMode: "theme_inherit",
  formAlign: "center",
  spacingDensity: "comfortable",
  cardLayout: "card",
  cardBorder: "#e2e8f0",
  cardShadow: "soft",
  cardRadius: "12px",
  cardPadding: "32px",
  labelColor: "#0f172a",
  inputText: "#0f172a",
  inputHeight: "44px",
  inputBorderWidth: "1px",
  inputBorderStyle: "solid",
  buttonHeight: "44px",
  buttonWidth: "full",
  buttonStyle: "solid",
  successColor: "#16a34a",
  inheritThemeFont: true,
  fontFamily: SYSTEM_FONT_STACK,
  cardBg: "#ffffff",
  cardText: "#111827",
  headingColor: "#111827",
  formDescriptionColor: "#6b7280",
  formTitleTextAlign: "left",
  formTitleTextAlignMobile: "center",
  formDescriptionTextAlign: "left",
  formDescriptionTextAlignMobile: "center",
  baseFontSize: "14px",
  formTitleFontSize: "28px",
  formDescriptionFontSize: "14px",
  labelFontSize: "14px",
  inputFontSize: "14px",
  buttonFontSize: "14px",
  primaryButtonBg: "#111827",
  primaryButtonText: "#ffffff",
  inputBg: "#ffffff",
  inputBorder: "#d1d5db",
  inputRadius: "8px",
  buttonRadius: "8px",
  containerMaxWidth: "700px",
  accentColor: "#003128",
  errorColor: "#dc2626",
};

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Return "r, g, b" for box-shadow alpha or null if invalid. */
function hexToRgb(hex: string): string | null {
  if (!hex || !HEX_RE.test(hex)) return null;
  const h = hex.slice(1);
  const r =
    h.length === 3
      ? parseInt(h[0] + h[0], 16)
      : parseInt(h.slice(0, 2), 16);
  const g =
    h.length === 3
      ? parseInt(h[1] + h[1], 16)
      : parseInt(h.slice(2, 4), 16);
  const b =
    h.length === 3
      ? parseInt(h[2] + h[2], 16)
      : parseInt(h.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const v = raw.trim();
  return HEX_RE.test(v) ? v : fallback;
}

function normalizePx(
  raw: unknown,
  fallbackPx: string,
  opts?: { min?: number; max?: number }
): string {
  const fallback = Number.parseInt(fallbackPx, 10);
  const min = opts?.min ?? Number.NEGATIVE_INFINITY;
  const max = opts?.max ?? Number.POSITIVE_INFINITY;

  const num =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number.parseInt(raw, 10)
        : NaN;

  const safe = Number.isFinite(num) ? Math.round(num) : fallback;
  const clamped = Math.min(max, Math.max(min, safe));
  return `${clamped}px`;
}

/** Checkbox / radio control size derived from Input size (reference: 15px input → 16px control). */
export function choiceControlSizeFromInputFontSize(inputFontSize: string): string {
  const n = Number.parseInt(inputFontSize, 10);
  const base = Number.isFinite(n) ? n : Number.parseInt(THEME_DEFAULTS.inputFontSize, 10);
  return `${Math.min(24, Math.max(14, Math.round(base * 1.067)))}px`;
}

/** Gap between choice control and label text, scaled with Input size. */
export function choiceGapFromInputFontSize(inputFontSize: string): string {
  const n = Number.parseInt(inputFontSize, 10);
  const base = Number.isFinite(n) ? n : Number.parseInt(THEME_DEFAULTS.inputFontSize, 10);
  return `${Math.max(6, Math.round(base * 0.533))}px`;
}

/**
 * Continuous controls (colors, px sizes) — debounce live preview CSS rebuilds.
 * Discrete selects (alignment, mode, layout, fonts) are omitted so they apply immediately.
 */
const THEME_PREVIEW_DEBOUNCED_KEYS: (keyof ThemeSettings)[] = [
  "cardBorder",
  "cardRadius",
  "cardPadding",
  "labelColor",
  "inputText",
  "inputHeight",
  "inputBorderWidth",
  "buttonHeight",
  "successColor",
  "cardBg",
  "cardText",
  "headingColor",
  "formDescriptionColor",
  "baseFontSize",
  "formTitleFontSize",
  "formDescriptionFontSize",
  "labelFontSize",
  "inputFontSize",
  "buttonFontSize",
  "primaryButtonBg",
  "primaryButtonText",
  "inputBg",
  "inputBorder",
  "inputRadius",
  "buttonRadius",
  "containerMaxWidth",
  "accentColor",
  "errorColor",
];

export function themePreviewNeedsDebounce(prev: ThemeSettings, next: ThemeSettings): boolean {
  return THEME_PREVIEW_DEBOUNCED_KEYS.some((key) => prev[key] !== next[key]);
}

export function themeSettingsEqual(a: ThemeSettings, b: ThemeSettings): boolean {
  return (
    a.appearanceMode === b.appearanceMode &&
    a.formAlign === b.formAlign &&
    a.spacingDensity === b.spacingDensity &&
    a.cardLayout === b.cardLayout &&
    a.cardBorder === b.cardBorder &&
    a.cardShadow === b.cardShadow &&
    a.cardRadius === b.cardRadius &&
    a.cardPadding === b.cardPadding &&
    a.labelColor === b.labelColor &&
    a.inputText === b.inputText &&
    a.inputHeight === b.inputHeight &&
    a.inputBorderWidth === b.inputBorderWidth &&
    a.inputBorderStyle === b.inputBorderStyle &&
    a.buttonHeight === b.buttonHeight &&
    a.buttonWidth === b.buttonWidth &&
    a.buttonStyle === b.buttonStyle &&
    a.successColor === b.successColor &&
    a.inheritThemeFont === b.inheritThemeFont &&
    a.fontFamily === b.fontFamily &&
    a.cardBg === b.cardBg &&
    a.cardText === b.cardText &&
    a.headingColor === b.headingColor &&
    a.formDescriptionColor === b.formDescriptionColor &&
    a.formTitleTextAlign === b.formTitleTextAlign &&
    a.formTitleTextAlignMobile === b.formTitleTextAlignMobile &&
    a.formDescriptionTextAlign === b.formDescriptionTextAlign &&
    a.formDescriptionTextAlignMobile === b.formDescriptionTextAlignMobile &&
    a.baseFontSize === b.baseFontSize &&
    a.formTitleFontSize === b.formTitleFontSize &&
    a.formDescriptionFontSize === b.formDescriptionFontSize &&
    a.labelFontSize === b.labelFontSize &&
    a.inputFontSize === b.inputFontSize &&
    a.buttonFontSize === b.buttonFontSize &&
    a.primaryButtonBg === b.primaryButtonBg &&
    a.primaryButtonText === b.primaryButtonText &&
    a.inputBg === b.inputBg &&
    a.inputBorder === b.inputBorder &&
    a.inputRadius === b.inputRadius &&
    a.buttonRadius === b.buttonRadius &&
    a.containerMaxWidth === b.containerMaxWidth &&
    a.accentColor === b.accentColor &&
    a.errorColor === b.errorColor
  );
}

/** True when CSS was produced by buildThemeCss (possibly plus a template suffix), not hand-written Custom CSS. */
export function isAutoGeneratedThemeCss(css: string, theme?: ThemeSettings): boolean {
  const trimmed = typeof css === "string" ? css.trim() : "";
  if (!trimmed) return false;
  if (trimmed.includes("Auto-generated from Settings")) return true;
  if (theme && trimmed === buildThemeCss(theme)) return true;
  // Marker check covers older builds and "theme CSS + appearance template" blobs saved to DB.
  return (
    trimmed.includes("/* Apply selected font to all text in the form") &&
    trimmed.includes("--approvefy-input-font-size") &&
    trimmed.includes("--approvefy-choice-control-size")
  );
}

function normalizeFontFamily(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const v = raw.trim();
  return v.length > 0 ? v : fallback;
}

function normalizeTextAlign(raw: unknown, fallback: TextAlignOption): TextAlignOption {
  if (raw === "left" || raw === "center" || raw === "right") return raw;
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if (v === "left" || v === "center" || v === "right") return v as TextAlignOption;
  }
  return fallback;
}

function normalizeEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof raw === "string") {
    const v = raw.trim() as T;
    if ((allowed as readonly string[]).includes(v)) return v;
  }
  return fallback;
}

function normalizeBoolean(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === "boolean") return raw;
  if (raw === "true" || raw === 1 || raw === "1") return true;
  if (raw === "false" || raw === 0 || raw === "0") return false;
  return fallback;
}

/** Legacy rows saved before appearanceMode existed should keep custom CSS behavior. */
function normalizeAppearanceMode(raw: unknown, o: Record<string, unknown>): AppearanceMode {
  if (o.appearanceMode === "theme_inherit" || o.appearanceMode === "custom") {
    return o.appearanceMode;
  }
  if (raw === null || raw === undefined) return THEME_DEFAULTS.appearanceMode;
  if (typeof raw === "object" && !Array.isArray(raw) && Object.keys(raw).length === 0) {
    return THEME_DEFAULTS.appearanceMode;
  }
  return "custom";
}

function cardShadowCss(shadow: CardShadowOption): string {
  if (shadow === "none") return "none";
  if (shadow === "medium") {
    return "0 4px 6px rgba(15, 23, 42, 0.06), 0 16px 40px -16px rgba(15, 23, 42, 0.18)";
  }
  return "0 1px 3px rgba(0, 0, 0, 0.06), 0 8px 24px -12px rgba(0, 0, 0, 0.08)";
}

function formAlignMargins(align: TextAlignOption): { marginInline: string; textAlign: string } {
  // margin-inline accepts 1–2 values (start/end). Four-value shorthands are invalid CSS.
  if (align === "left") return { marginInline: "0 auto", textAlign: "left" };
  if (align === "right") return { marginInline: "auto 0", textAlign: "right" };
  return { marginInline: "auto", textAlign: "left" };
}

/**
 * Compact vs comfortable must be clearly visible on storefront.
 * Values feed both legacy (--approvefy-grid-gap) and current (--approvefy-field-stack-gap) tokens.
 */
export function spacingDensityTokens(density: SpacingDensity): {
  fieldGap: string;
  gridGap: string;
} {
  if (density === "compact") return { fieldGap: "8px", gridGap: "8px" };
  return { fieldGap: "16px", gridGap: "16px" };
}

/** Google Fonts that need to be loaded when selected (system fonts like Arial are not included). */
const GOOGLE_FONT_NAMES = ["Open Sans", "Roboto", "Lato", "Montserrat", "Poppins"];

/** If theme fontFamily uses a Google Font, return its name for loading; otherwise null. */
export function getGoogleFontName(fontFamily: string): string | null {
  if (!fontFamily || typeof fontFamily !== "string") return null;
  const normalized = fontFamily.replace(/\s+/g, " ").trim();
  for (const name of GOOGLE_FONT_NAMES) {
    if (normalized.includes('"' + name + '"') || normalized.includes("'" + name + "'")) return name;
  }
  return null;
}

export function normalizeThemeSettings(raw: unknown): ThemeSettings {
  const o = asRecord(raw);
  const appearanceMode = normalizeAppearanceMode(raw, o);
  const inheritThemeFont = normalizeBoolean(
    o.inheritThemeFont,
    appearanceMode === "theme_inherit" ? true : THEME_DEFAULTS.inheritThemeFont
  );
  const descFallback = normalizeHex(
    o.formDescriptionColor ?? o.secondaryText,
    THEME_DEFAULTS.formDescriptionColor
  );
  return {
    appearanceMode,
    formAlign: normalizeTextAlign(o.formAlign, THEME_DEFAULTS.formAlign),
    spacingDensity: normalizeEnum(
      o.spacingDensity,
      ["compact", "comfortable"] as const,
      THEME_DEFAULTS.spacingDensity
    ),
    cardLayout: normalizeEnum(
      o.cardLayout,
      ["card", "borderless"] as const,
      THEME_DEFAULTS.cardLayout
    ),
    cardBorder: normalizeHex(o.cardBorder, THEME_DEFAULTS.cardBorder),
    cardShadow: normalizeEnum(
      o.cardShadow,
      ["none", "soft", "medium"] as const,
      THEME_DEFAULTS.cardShadow
    ),
    cardRadius: normalizePx(o.cardRadius, THEME_DEFAULTS.cardRadius, { min: 0, max: 32 }),
    cardPadding: normalizePx(o.cardPadding, THEME_DEFAULTS.cardPadding, { min: 12, max: 64 }),
    labelColor: normalizeHex(o.labelColor, THEME_DEFAULTS.labelColor),
    inputText: normalizeHex(o.inputText, THEME_DEFAULTS.inputText),
    inputHeight: normalizePx(o.inputHeight, THEME_DEFAULTS.inputHeight, { min: 32, max: 56 }),
    inputBorderWidth: normalizePx(o.inputBorderWidth, THEME_DEFAULTS.inputBorderWidth, {
      min: 0,
      max: 4,
    }),
    inputBorderStyle: normalizeEnum(
      o.inputBorderStyle,
      ["solid", "underline"] as const,
      THEME_DEFAULTS.inputBorderStyle
    ),
    buttonHeight: normalizePx(o.buttonHeight, THEME_DEFAULTS.buttonHeight, { min: 32, max: 56 }),
    buttonWidth: normalizeEnum(
      o.buttonWidth,
      ["full", "auto"] as const,
      THEME_DEFAULTS.buttonWidth
    ),
    buttonStyle: normalizeEnum(
      o.buttonStyle,
      ["solid", "outline"] as const,
      THEME_DEFAULTS.buttonStyle
    ),
    successColor: normalizeHex(o.successColor, THEME_DEFAULTS.successColor),
    inheritThemeFont,
    fontFamily: normalizeFontFamily(o.fontFamily, THEME_DEFAULTS.fontFamily),
    cardBg: normalizeHex(o.cardBg, THEME_DEFAULTS.cardBg),
    cardText: normalizeHex(o.cardText, THEME_DEFAULTS.cardText),
    headingColor: normalizeHex(o.headingColor, THEME_DEFAULTS.headingColor),
    formDescriptionColor: descFallback,
    formTitleTextAlign: normalizeTextAlign(o.formTitleTextAlign, THEME_DEFAULTS.formTitleTextAlign),
    formTitleTextAlignMobile: normalizeTextAlign(
      o.formTitleTextAlignMobile,
      THEME_DEFAULTS.formTitleTextAlignMobile
    ),
    formDescriptionTextAlign: normalizeTextAlign(
      o.formDescriptionTextAlign,
      THEME_DEFAULTS.formDescriptionTextAlign
    ),
    formDescriptionTextAlignMobile: normalizeTextAlign(
      o.formDescriptionTextAlignMobile,
      THEME_DEFAULTS.formDescriptionTextAlignMobile
    ),
    baseFontSize: normalizePx(o.baseFontSize, THEME_DEFAULTS.baseFontSize, {
      min: 10,
      max: 32,
    }),
    formTitleFontSize: normalizePx(
      o.formTitleFontSize,
      THEME_DEFAULTS.formTitleFontSize,
      { min: 14, max: 48 }
    ),
    formDescriptionFontSize: normalizePx(
      o.formDescriptionFontSize,
      THEME_DEFAULTS.formDescriptionFontSize,
      { min: 12, max: 24 }
    ),
    labelFontSize: normalizePx(
      o.labelFontSize,
      THEME_DEFAULTS.labelFontSize,
      { min: 11, max: 20 }
    ),
    inputFontSize: normalizePx(
      o.inputFontSize,
      THEME_DEFAULTS.inputFontSize,
      { min: 10, max: 24 }
    ),
    buttonFontSize: normalizePx(
      o.buttonFontSize,
      THEME_DEFAULTS.buttonFontSize,
      { min: 10, max: 24 }
    ),
    primaryButtonBg: normalizeHex(
      o.primaryButtonBg,
      THEME_DEFAULTS.primaryButtonBg
    ),
    primaryButtonText: normalizeHex(
      o.primaryButtonText,
      THEME_DEFAULTS.primaryButtonText
    ),
    inputBg: normalizeHex(o.inputBg, THEME_DEFAULTS.inputBg),
    inputBorder: normalizeHex(o.inputBorder, THEME_DEFAULTS.inputBorder),
    inputRadius: normalizePx(o.inputRadius, THEME_DEFAULTS.inputRadius, {
      min: 0,
      max: 24,
    }),
    buttonRadius: normalizePx(o.buttonRadius, THEME_DEFAULTS.buttonRadius, {
      min: 0,
      max: 999,
    }),
    containerMaxWidth: normalizePx(
      o.containerMaxWidth,
      THEME_DEFAULTS.containerMaxWidth,
      { min: 320, max: 1500 }
    ),
    accentColor: normalizeHex(o.accentColor, THEME_DEFAULTS.accentColor),
    errorColor: normalizeHex(o.errorColor, THEME_DEFAULTS.errorColor),
  };
}

function themeVariableBlock(theme: ThemeSettings): string {
  const align = formAlignMargins(theme.formAlign);
  const density = spacingDensityTokens(theme.spacingDensity);
  const inherit = theme.appearanceMode === "theme_inherit";
  const borderless = theme.cardLayout === "borderless";
  /* Saved cardBg / cardRadius / cardShadow stay in ThemeSettings for restore when switching back. */
  const cardBorderWidth = borderless ? "0px" : "1px";
  const cardShadow = borderless ? "none" : cardShadowCss(theme.cardShadow);
  const cardRadius = borderless ? "0px" : theme.cardRadius;
  const cardBorder = borderless ? "transparent" : theme.cardBorder;
  const accentRgb = hexToRgb(theme.accentColor) ?? "0, 49, 40";
  const focusRing = `rgba(${accentRgb}, 0.25)`;

  const fontFamily = inherit
    ? "var(--font-body-family, var(--font-body--family, inherit))"
    : theme.inheritThemeFont
      ? "inherit"
      : theme.fontFamily;

  const pick = (token: string, fallback: string) =>
    inherit ? `var(${token}, ${fallback})` : fallback;

  const resolvedCardBg = borderless
    ? "transparent"
    : inherit
      ? pick("--color-background", theme.cardBg)
      : theme.cardBg;

  const vars: Record<string, string> = inherit
    ? {
        "--approvefy-font-family": fontFamily,
        "--approvefy-card-bg": resolvedCardBg,
        "--approvefy-card-text": pick("--color-foreground", theme.cardText),
        "--approvefy-heading-color": pick("--color-foreground", theme.headingColor),
        "--approvefy-secondary-text": pick("--color-foreground-muted", theme.formDescriptionColor),
        "--approvefy-label-color": pick("--color-foreground", theme.labelColor),
        "--approvefy-input-text": pick("--color-foreground", theme.inputText),
        "--approvefy-input-bg": pick("--color-background", theme.inputBg),
        "--approvefy-input-border": pick("--color-border", theme.inputBorder),
        "--approvefy-primary-button-bg": pick("--color-button", theme.primaryButtonBg),
        "--approvefy-primary-button-text": pick("--color-button-text", theme.primaryButtonText),
        "--approvefy-accent-color": pick("--color-button", theme.accentColor),
        "--approvefy-error-color": theme.errorColor,
        "--approvefy-success-color": theme.successColor,
      }
    : {
        "--approvefy-font-family": fontFamily,
        "--approvefy-card-bg": resolvedCardBg,
        "--approvefy-card-text": theme.cardText,
        "--approvefy-heading-color": theme.headingColor,
        "--approvefy-secondary-text": theme.formDescriptionColor,
        "--approvefy-label-color": theme.labelColor,
        "--approvefy-input-text": theme.inputText,
        "--approvefy-input-bg": theme.inputBg,
        "--approvefy-input-border": theme.inputBorder,
        "--approvefy-primary-button-bg": theme.primaryButtonBg,
        "--approvefy-primary-button-text": theme.primaryButtonText,
        "--approvefy-accent-color": theme.accentColor,
        "--approvefy-error-color": theme.errorColor,
        "--approvefy-success-color": theme.successColor,
      };

  Object.assign(vars, {
    "--approvefy-form-max-width": theme.containerMaxWidth,
    "--approvefy-form-align-margin-inline": align.marginInline,
    "--approvefy-form-align-text": align.textAlign,
    "--approvefy-card-border": cardBorder,
    "--approvefy-card-border-width": cardBorderWidth,
    "--approvefy-card-shadow": cardShadow,
    "--approvefy-card-radius": cardRadius,
    "--approvefy-card-padding": theme.cardPadding,
    /* New aliases so published snapshots that only set legacy vars still get fresh fallbacks. */
    "--approvefy-card-pad": theme.cardPadding,
    "--approvefy-field-gap": density.fieldGap,
    "--approvefy-grid-gap": density.gridGap,
    "--approvefy-field-stack-gap": density.gridGap,
    "--approvefy-base-font-size": theme.baseFontSize,
    "--approvefy-title-font-size": theme.formTitleFontSize,
    "--approvefy-desc-font-size": theme.formDescriptionFontSize,
    "--approvefy-label-font-size": theme.labelFontSize,
    "--approvefy-input-font-size": theme.inputFontSize,
    "--approvefy-button-font-size": theme.buttonFontSize,
    "--approvefy-input-radius":
      theme.inputBorderStyle === "underline" ? "0px" : theme.inputRadius,
    "--approvefy-input-height": theme.inputHeight,
    "--approvefy-control-height": theme.inputHeight,
    "--approvefy-input-border-width":
      theme.inputBorderStyle === "underline" ? "0 0 1px 0" : theme.inputBorderWidth,
    "--approvefy-button-radius": theme.buttonRadius,
    /* Alias used by status CTAs / legacy base CSS — keep in sync with button radius. */
    "--approvefy-btn-radius": theme.buttonRadius,
    "--approvefy-button-height": theme.buttonHeight,
    "--approvefy-focus-ring": focusRing,
    "--approvefy-choice-control-size": choiceControlSizeFromInputFontSize(theme.inputFontSize),
    "--approvefy-choice-gap": choiceGapFromInputFontSize(theme.inputFontSize),
    "--approvefy-title-text-align": theme.formTitleTextAlign,
    "--approvefy-title-text-align-mobile": theme.formTitleTextAlignMobile,
    "--approvefy-desc-text-align": theme.formDescriptionTextAlign,
    "--approvefy-desc-text-align-mobile": theme.formDescriptionTextAlignMobile,
  });

  const lines = Object.entries(vars)
    .map(([key, value]) => `  ${key}: ${value};`)
    .join("\n");

  return `${approvefyFormRoot()} {\n${lines}\n}`;
}

const MOBILE_TEXT_CONTROLS =
  ' .custom-form-field :is(input:not([type="radio"]):not([type="checkbox"]), select, textarea)';

export function buildThemeCss(theme: ThemeSettings): string {
  const accentRgb = hexToRgb(theme.accentColor) ?? "0, 49, 40";
  const errorRgb = hexToRgb(theme.errorColor) ?? "220, 38, 38";
  const inherit = theme.appearanceMode === "theme_inherit";
  const borderless = theme.cardLayout === "borderless";
  const cardLayoutClass = borderless
    ? `\n${approvefyFormRoot()} {\n  border: none;\n  border-color: transparent;\n  border-radius: 0;\n  box-shadow: none;\n  background: transparent;\n}\n`
    : "";

  const fontRule =
    !inherit && !theme.inheritThemeFont
      ? `/* Apply selected font to all text in the form so it overrides base CSS */
${approvefyFormRoot()},
${approvefyFormRoot(" *")} {
  font-family: ${theme.fontFamily};
}
`
      : "";

  const baseSizeRule = inherit
    ? `${approvefyFormRoot()} {
  font-size: var(--approvefy-base-font-size);
}
`
    : `${approvefyFormRoot()},
${approvefyFormRoot(" input")},
${approvefyFormRoot(" select")},
${approvefyFormRoot(" textarea")},
${approvefyFormRoot(" button")} {
  font-size: ${theme.baseFontSize};
}
`;

  const titleDescRules = `${approvefyFormRoot(" .approvefy-form-title")},
${approvefyFormRoot(" h2.approvefy-form-title")},
${approvefyFormRoot(" h2")} {
  color: var(--approvefy-heading-color);
  font-size: var(--approvefy-title-font-size);
  text-align: var(--approvefy-title-text-align);
}

${approvefyFormRoot(" .approvefy-form-description")},
${approvefyFormRoot(" .form-description")} {
  font-size: var(--approvefy-desc-font-size);
  color: var(--approvefy-secondary-text);
  text-align: var(--approvefy-desc-text-align);
}

@media (max-width: 749px) {
  ${approvefyFormRoot(" .approvefy-form-title")},
  ${approvefyFormRoot(" h2.approvefy-form-title")},
  ${approvefyFormRoot(" h2")} {
    text-align: var(--approvefy-title-text-align-mobile);
  }

  ${approvefyFormRoot(" .approvefy-form-description")},
  ${approvefyFormRoot(" .form-description")} {
    text-align: var(--approvefy-desc-text-align-mobile);
  }
}`;

  const fieldRules = `${approvefyFormRoot(" .custom-form-field > label")} {
  font-size: var(--approvefy-label-font-size);
  color: var(--approvefy-label-color);
}

${approvefyFormRoot(" .custom-form-field .custom-help-text")} {
  color: var(--approvefy-secondary-text);
}

/*
 * Field spacing tokens are CSS variables only.
 * Do NOT set gap/display/columns here — base registration-form.css owns layout
 * (margin-based stack + column-gap) so older published gap rules cannot crush spacing.
 */

${approvefyFormEl(' .custom-form-field input:not([type="radio"]):not([type="checkbox"])')},
${approvefyFormEl(" .custom-form-field select")},
${approvefyFormEl(" .custom-select-trigger")},
${approvefyFormEl(" .custom-country-select-trigger")} {
  box-sizing: border-box;
  font-size: var(--approvefy-input-font-size);
  height: var(--approvefy-control-height, var(--approvefy-input-height));
  min-height: var(--approvefy-control-height, var(--approvefy-input-height));
  padding-block: 0;
  color: var(--approvefy-input-text);
  background: var(--approvefy-input-bg);
  border-color: var(--approvefy-input-border);
  border-width: var(--approvefy-input-border-width);
  border-radius: var(--approvefy-input-radius);
}

${approvefyFormEl(" .custom-form-field textarea")} {
  box-sizing: border-box;
  font-size: var(--approvefy-input-font-size);
  min-height: 96px;
  color: var(--approvefy-input-text);
  background: var(--approvefy-input-bg);
  border-color: var(--approvefy-input-border);
  border-width: var(--approvefy-input-border-width);
  border-radius: var(--approvefy-input-radius);
}

${approvefyFormEl(" .custom-phone-wrapper")},
${approvefyFormEl(" .custom-phone-input-wrap")},
${approvefyFormEl(" .custom-phone-country-face")},
${approvefyFormEl(' .custom-phone-wrapper input[type="tel"]')},
${approvefyFormEl(' .custom-phone-input-wrap input[type="tel"]')} {
  box-sizing: border-box;
  height: var(--approvefy-control-height, var(--approvefy-input-height));
  min-height: var(--approvefy-control-height, var(--approvefy-input-height));
}

${approvefyFormRoot(" .custom-submit-btn")},
${approvefyFormRoot(" .custom-next-btn")},
${approvefyFormRoot(" .custom-prev-btn")} {
  font-size: var(--approvefy-button-font-size);
  min-height: var(--approvefy-button-height);
  border-radius: var(--approvefy-button-radius);
  width: ${theme.buttonWidth === "full" ? "100%" : "auto"};
}
${
  theme.buttonStyle === "outline"
    ? `${approvefyFormRoot(" .custom-submit-btn")},
${approvefyFormRoot(" .custom-next-btn")} {
  background: transparent;
  color: var(--approvefy-primary-button-bg);
  border: 1px solid var(--approvefy-primary-button-bg);
}
`
    : `${approvefyFormRoot(" .custom-submit-btn")},
${approvefyFormRoot(" .custom-next-btn")} {
  background: var(--approvefy-primary-button-bg);
  color: var(--approvefy-primary-button-text);
  border: 1px solid transparent;
}
`
}

${approvefyFormEl(" .custom-phone-wrapper")},
${approvefyFormEl(" .custom-phone-input-wrap")} {
  border-radius: var(--approvefy-input-radius);
  border-color: var(--approvefy-input-border);
  background: var(--approvefy-input-bg);
}

${approvefyFormEl(' .custom-form-field input:not([type="radio"]):not([type="checkbox"]):focus')},
${approvefyFormEl(" .custom-form-field select:focus")},
${approvefyFormEl(" .custom-date-input-wrap:focus-within")} {
  border-color: var(--approvefy-accent-color);
  box-shadow: 0 0 0 3px rgba(${accentRgb}, 0.25);
}

${approvefyFormRoot(' .custom-radio-item input[type="radio"]:checked')} {
  border-color: var(--approvefy-accent-color);
  background-image: radial-gradient(circle at center, var(--approvefy-accent-color) 35%, transparent 36%);
}
${approvefyFormRoot(' .custom-checkbox-item input[type="checkbox"]:checked')} {
  border-color: var(--approvefy-accent-color);
  background: var(--approvefy-accent-color);
}

${approvefyFormRoot(" .custom-form-field .required")},
${approvefyFormRoot(" .custom-field-error")},
${approvefyFormRoot(" .custom-checkbox-error")},
${approvefyFormRoot(" .custom-phone-error")},
${approvefyFormRoot(" .custom-file-upload-error")} {
  color: var(--approvefy-error-color);
}

${approvefyFormRoot(" .custom-message.error")} {
  background: rgba(${errorRgb}, 0.12);
  color: var(--approvefy-error-color);
  border: 1px solid rgba(${errorRgb}, 0.4);
}

${approvefyFormRoot(" .approvefy-approved-card__accent")},
${approvefyFormRoot(" .approvefy-success-card")} {
  --approvefy-success-accent: var(--approvefy-success-color);
}

/* iOS Safari zooms into focused controls under 16px; larger merchant sizes are kept. */
@media (max-width: 640px) {
${approvefyFormRoot(MOBILE_TEXT_CONTROLS)},
${approvefyFormEl(MOBILE_TEXT_CONTROLS)},
${approvefyFormEl(" .custom-select-trigger")},
${approvefyFormEl(" .custom-country-select-trigger")} {
  font-size: max(16px, var(--approvefy-input-font-size));
}
}`;

  const customOnlyDensity = inherit
    ? ""
    : `${approvefyFormRoot()} {
  background: var(--approvefy-card-bg);
  color: var(--approvefy-card-text);
  padding: var(--approvefy-card-padding);
  border-radius: var(--approvefy-card-radius);
  box-shadow: var(--approvefy-card-shadow);
  border: var(--approvefy-card-border-width) solid var(--approvefy-card-border);
}
`;

  return `/* Auto-generated from Settings — do not edit manually */
${fontRule}${themeVariableBlock(theme)}
${cardLayoutClass}${baseSizeRule}${customOnlyDensity}${titleDescRules}

${fieldRules}
`;
}

