export type TextAlignOption = "left" | "center" | "right";

export type ThemeSettings = {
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

/** Light preset – default theme. */
export const THEME_DEFAULTS: ThemeSettings = {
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
  formDescriptionFontSize: "15px",
  labelFontSize: "15px",
  inputFontSize: "15px",
  buttonFontSize: "15px",
  primaryButtonBg: "#111827",
  primaryButtonText: "#ffffff",
  inputBg: "#ffffff",
  inputBorder: "#d1d5db",
  inputRadius: "8px",
  buttonRadius: "10px",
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

/** Sliders / continuous controls — debounce live preview updates. Discrete selects (alignment) apply immediately. */
const THEME_PREVIEW_DEBOUNCED_KEYS: (keyof ThemeSettings)[] = [
  "fontFamily",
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
  return {
    fontFamily: normalizeFontFamily(o.fontFamily, THEME_DEFAULTS.fontFamily),
    cardBg: normalizeHex(o.cardBg, THEME_DEFAULTS.cardBg),
    cardText: normalizeHex(o.cardText, THEME_DEFAULTS.cardText),
    headingColor: normalizeHex(o.headingColor, THEME_DEFAULTS.headingColor),
    formDescriptionColor: normalizeHex(
      o.formDescriptionColor,
      THEME_DEFAULTS.formDescriptionColor
    ),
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

export function buildThemeCss(theme: ThemeSettings): string {
  const {
    fontFamily,
    cardBg,
    cardText,
    headingColor,
    formDescriptionColor,
    formTitleTextAlign,
    formTitleTextAlignMobile,
    formDescriptionTextAlign,
    formDescriptionTextAlignMobile,
    baseFontSize,
    formTitleFontSize,
    formDescriptionFontSize,
    labelFontSize,
    inputFontSize,
    buttonFontSize,
    primaryButtonBg,
    primaryButtonText,
    inputBg,
    inputBorder,
    inputRadius,
    buttonRadius,
    containerMaxWidth,
    accentColor,
    errorColor,
  } = theme;
  const accentRgb = hexToRgb(accentColor) ?? "0, 49, 40";
  const errorRgb = hexToRgb(errorColor) ?? "220, 38, 38";

  return `/* Apply selected font to all text in the form so it overrides base CSS */
#custom-registration-container,
#custom-registration-container * {
  font-family: ${fontFamily} !important;
}

#custom-registration-container,
#custom-registration-container input,
#custom-registration-container select,
#custom-registration-container textarea,
#custom-registration-container button {
  font-size: ${baseFontSize} !important;
}

#custom-registration-container,
[data-approvefy-registration-block] #custom-registration-container {
  --approvefy-form-max-width: ${containerMaxWidth};
  background: ${cardBg};
  color: ${cardText};
  width: min(100%, ${containerMaxWidth});
  max-width: min(100%, ${containerMaxWidth});
  border-radius: 16px;
  overflow: hidden;
  box-sizing: border-box;
  --approvefy-input-font-size: ${inputFontSize};
  --approvefy-choice-control-size: ${choiceControlSizeFromInputFontSize(inputFontSize)};
  --approvefy-choice-gap: ${choiceGapFromInputFontSize(inputFontSize)};
}

#custom-registration-container .approvefy-form-title,
#custom-registration-container h2.approvefy-form-title,
#custom-registration-container h2 {
  display: block !important;
  visibility: visible !important;
  color: ${headingColor} !important;
  font-size: ${formTitleFontSize} !important;
  line-height: 1.25 !important;
  margin: 0 0 12px 0 !important;
  padding: 0 !important;
  word-break: break-word;
  overflow-wrap: break-word;
  text-align: ${formTitleTextAlign} !important;
}

#custom-registration-container .approvefy-form-description,
#custom-registration-container .form-description {
  display: block !important;
  visibility: visible !important;
  font-size: ${formDescriptionFontSize} !important;
  color: ${formDescriptionColor} !important;
  text-align: ${formDescriptionTextAlign} !important;
}

@media (max-width: 749px) {
  #custom-registration-container .approvefy-form-title,
  #custom-registration-container h2.approvefy-form-title,
  #custom-registration-container h2 {
    text-align: ${formTitleTextAlignMobile} !important;
  }

  #custom-registration-container .approvefy-form-description,
  #custom-registration-container .form-description {
    text-align: ${formDescriptionTextAlignMobile} !important;
  }
}

#custom-registration-container .custom-form-field > label {
  font-size: ${labelFontSize} !important;
  color: ${cardText} !important;
}

#custom-registration-container .custom-form-field .custom-help-text {
  color: ${formDescriptionColor} !important;
}

#custom-registration-container .custom-radio-item,
#custom-registration-container .custom-checkbox-item {
  color: ${cardText};
  font-size: ${inputFontSize} !important;
  column-gap: var(--approvefy-choice-gap, 8px);
}

#custom-registration-container .custom-radio-item .custom-option-label-text,
#custom-registration-container .custom-checkbox-item .custom-option-label-text {
  font-size: inherit !important;
}

#custom-registration-form .custom-form-field input:not([type="radio"]):not([type="checkbox"]),
#custom-registration-form .custom-form-field textarea,
#custom-registration-form .custom-form-field select {
  font-size: ${inputFontSize} !important;
  background: ${inputBg};
  border-color: ${inputBorder};
  border-radius: ${inputRadius};
  color: ${cardText};
}

#custom-registration-container .custom-submit-btn {
  background: ${primaryButtonBg};
  color: ${primaryButtonText};
  border-radius: ${buttonRadius};
  font-size: ${buttonFontSize} !important;
}

#custom-registration-form .custom-country-select-trigger,
#custom-registration-form .custom-select-trigger {
  border-radius: ${inputRadius};
  font-size: ${inputFontSize} !important;
}

/* Date field: one rectangle - wrapper uses same radius as other inputs */
#custom-registration-form .custom-date-input-wrap {
  border-radius: ${inputRadius};
  border-color: ${inputBorder};
}

/* Phone field: one rectangle - wrapper has border/radius, dropdown + input inside (no inner radius/border) */
#custom-registration-form .custom-phone-wrapper {
  border-radius: ${inputRadius};
  border-color: ${inputBorder};
  background: ${inputBg};
}
#custom-registration-form .custom-phone-wrapper input[type="tel"] {
  border: none !important;
  border-radius: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
}
#custom-registration-form .custom-phone-country-trigger {
  border: none !important;
  border-right: 1px solid ${inputBorder} !important;
  border-radius: 0 !important;
  background: transparent !important;
}

/* Accent color: focus, checkbox, radio */
#custom-registration-form .custom-form-field input:not([type="radio"]):not([type="checkbox"]):focus,
#custom-registration-form .custom-form-field select:focus {
  border-color: ${accentColor};
  box-shadow: 0 0 0 3px rgba(${accentRgb}, 0.25);
}
#custom-registration-form .custom-date-input-wrap:focus-within {
  border-color: ${accentColor};
  box-shadow: 0 0 0 3px rgba(${accentRgb}, 0.25);
}
#custom-registration-form .custom-dropdown-search:focus,
#custom-registration-form .custom-phone-country-search:focus,
#custom-registration-form .custom-country-select-search:focus {
  border-color: ${accentColor};
  box-shadow: 0 0 0 1px ${accentColor};
}
#custom-registration-form .custom-country-select-trigger:focus,
#custom-registration-form .custom-country-select-trigger.open,
#custom-registration-form .custom-select-trigger:focus,
#custom-registration-form .custom-select-trigger.open {
  border-color: ${accentColor};
  box-shadow: 0 0 0 1px ${accentColor};
}
#custom-registration-container .custom-radio-item input[type="radio"]:hover,
#custom-registration-container .custom-checkbox-item input[type="checkbox"]:hover {
  border-color: ${accentColor};
}
#custom-registration-container .custom-radio-item input[type="radio"]:focus,
#custom-registration-container .custom-checkbox-item input[type="checkbox"]:focus {
  outline: none;
  box-shadow: 0 0 0 3px rgba(${accentRgb}, 0.25);
}
#custom-registration-container .custom-radio-item input[type="radio"]:checked {
  border-color: ${accentColor};
  background-image: radial-gradient(circle at center, ${accentColor} 35%, transparent 36%);
}
#custom-registration-container .custom-radio-item input[type="radio"]:checked:hover {
  border-color: ${accentColor};
  background-image: radial-gradient(circle at center, ${accentColor} 35%, transparent 36%);
}
#custom-registration-container .custom-checkbox-item input[type="checkbox"]:checked {
  border-color: ${accentColor};
  background: ${accentColor};
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='white' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 10l4 4 8-8'/%3E%3C/svg%3E");
}
#custom-registration-container .custom-checkbox-item input[type="checkbox"]:checked:hover {
  border-color: ${accentColor};
  background-color: ${accentColor};
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='white' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 10l4 4 8-8'/%3E%3C/svg%3E");
}

/* Error color: required asterisk and validation messages */
#custom-registration-container .custom-form-field .required {
  color: ${errorColor};
}
#custom-registration-container .custom-field-error,
#custom-registration-container .custom-checkbox-error,
#custom-registration-container .custom-phone-error,
#custom-registration-container .custom-file-upload-error {
  color: ${errorColor};
}
#custom-registration-container .custom-message.error {
  background: rgba(${errorRgb}, 0.12);
  color: ${errorColor};
  border: 1px solid rgba(${errorRgb}, 0.4);
}
`;
}

