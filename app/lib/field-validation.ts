/**
 * Phase 07 — Advanced field validation (FormConfig.fields JSON).
 * Shared pure engine for Admin tester, live preview, storefront contract, and registration API.
 *
 * Custom regex: NOT unrestricted RegExp. Safe structured patterns only (linear-time charset matcher).
 * Feature-gap #5 remains PARTIAL until a separately approved linear regex runtime exists.
 */

import { normalizeFieldTypeKey, resolveFieldKey } from "./conditional-logic";
import { normalizeTextFormat, validateTextFormatValue } from "./text-format";

export const FIELD_VALIDATION_VERSION = 1 as const;
export const FIELD_VALIDATION_MAX_RULES = 12;
export const FIELD_VALIDATION_MAX_ERROR_CHARS = 200;
export const FIELD_VALIDATION_MAX_STRING_PARAM = 120;
export const FIELD_VALIDATION_MAX_DOMAINS = 50;
export const FIELD_VALIDATION_MAX_DOMAIN_CHARS = 253;
export const FIELD_VALIDATION_MAX_INPUT_CHARS = 10_000;
export const FIELD_VALIDATION_MAX_CUSTOM_CHARS = 96;

export type FieldValidationRuleType =
  | "minLength"
  | "maxLength"
  | "format"
  | "startsWith"
  | "endsWith"
  | "contains"
  | "minValue"
  | "maxValue"
  | "integerOnly"
  | "decimalPlaces"
  | "nonNegative"
  | "positive"
  | "minDate"
  | "maxDate"
  | "pastOnly"
  | "futureOnly"
  | "urlHttpsOnly"
  | "allowedProtocols"
  | "emailAllowDomains"
  | "emailBlockDomains"
  | "emailAllowSubdomains"
  | "minSelections"
  | "maxSelections"
  | "allowedOptions"
  | "safeCharset"
  | "safePattern";

export type FieldValidationFormatPreset =
  | "text"
  | "digits"
  | "letters"
  | "letters_spaces"
  | "alphanumeric"
  | "alphanumeric_spaces"
  | "alphanumeric_hyphen_underscore"
  | "postal_code"
  | "vat_like"
  | "company_id_like";

export type FieldValidationRule =
  | { type: "minLength"; value: number }
  | { type: "maxLength"; value: number }
  | { type: "format"; value: FieldValidationFormatPreset }
  | { type: "startsWith"; value: string }
  | { type: "endsWith"; value: string }
  | { type: "contains"; value: string }
  | { type: "minValue"; value: number }
  | { type: "maxValue"; value: number }
  | { type: "integerOnly" }
  | { type: "decimalPlaces"; value: number }
  | { type: "nonNegative" }
  | { type: "positive" }
  | { type: "minDate"; value: string }
  | { type: "maxDate"; value: string }
  | { type: "pastOnly" }
  | { type: "futureOnly" }
  | { type: "urlHttpsOnly" }
  | { type: "allowedProtocols"; value: string[] }
  | { type: "emailAllowDomains"; value: string[] }
  | { type: "emailBlockDomains"; value: string[] }
  | { type: "emailAllowSubdomains"; value: boolean }
  | { type: "minSelections"; value: number }
  | { type: "maxSelections"; value: number }
  | { type: "allowedOptions" }
  | {
      type: "safeCharset";
      charset: "digits" | "letters" | "alnum" | "custom";
      customChars?: string;
      minLength?: number;
      maxLength?: number;
    }
  | {
      /** Restricted token pattern — NOT JavaScript RegExp. */
      type: "safePattern";
      /** Tokens: #=digit @=unicode letter *=alnum .=any ? =optional previous once. Literals otherwise. */
      pattern: string;
    };

export type FieldValidationConfig = {
  version: typeof FIELD_VALIDATION_VERSION;
  rules: FieldValidationRule[];
  errorMessage?: string;
};

export type ValidationIssue = {
  ruleType: string;
  message: string;
  /** "required" = missing value / field minimum selections; "advanced" = merchant validation rule. */
  category: "required" | "advanced";
  /** Stable message id for localized display: the rule type, or a built-in check id. */
  code: string;
  /** True when `message` is the merchant's own error text rather than a built-in message. */
  custom: boolean;
};

const BUILTIN_ISSUE_MESSAGES = {
  required: "This field is required.",
  inputTooLong: "Value exceeds maximum allowed size.",
  invalidNumber: "Enter a valid number.",
  invalidDate: "Enter a valid date (YYYY-MM-DD).",
  invalidEmail: "Enter a valid email address.",
} as const;

export type ValidateFieldResult =
  | { ok: true }
  | { ok: false; issues: ValidationIssue[] };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const TEXTISH = new Set([
  "text",
  "textarea",
  "company",
  "company_id",
  "tax_id",
  "address",
  "address2",
  "city",
  "state",
  "zip_code",
  "first_name",
  "last_name",
]);

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function cleanStr(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/** Unicode length in code points (not UTF-16 code units). */
export function codePointLength(s: string): number {
  let n = 0;
  for (const ch of s) {
    void ch;
    n += 1;
  }
  return n;
}

export function isUnicodeLetter(ch: string): boolean {
  if (!ch) return false;
  try {
    return /^\p{L}$/u.test(ch);
  } catch {
    return /^[A-Za-z]$/.test(ch);
  }
}

export function isDigitChar(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

export function escapeValidationMessage(raw: string): string {
  return String(raw || "")
    .replace(/[<>&"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FIELD_VALIDATION_MAX_ERROR_CHARS);
}

function defaultMessage(ruleType: string): string {
  switch (ruleType) {
    case "minLength":
      return "Value is too short.";
    case "maxLength":
      return "Value is too long.";
    case "format":
    case "safeCharset":
    case "safePattern":
      return "Please enter a value in the correct format.";
    case "startsWith":
      return "Value has an invalid prefix.";
    case "endsWith":
      return "Value has an invalid suffix.";
    case "contains":
      return "Value is missing required text.";
    case "minValue":
      return "Value is below the minimum.";
    case "maxValue":
      return "Value is above the maximum.";
    case "integerOnly":
      return "Enter a whole number.";
    case "decimalPlaces":
      return "Too many decimal places.";
    case "nonNegative":
      return "Value cannot be negative.";
    case "positive":
      return "Value must be greater than zero.";
    case "minDate":
    case "maxDate":
    case "pastOnly":
    case "futureOnly":
      return "Date is outside the allowed range.";
    case "urlHttpsOnly":
    case "allowedProtocols":
      return "Enter a valid URL with an allowed protocol.";
    case "emailAllowDomains":
    case "emailBlockDomains":
      return "Email domain is not allowed.";
    case "minSelections":
      return "Select more options.";
    case "maxSelections":
      return "Too many options selected.";
    case "allowedOptions":
      return "Invalid option selected.";
    default:
      return "Please enter a valid value.";
  }
}

function normalizeDomainList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const d = cleanStr(item, FIELD_VALIDATION_MAX_DOMAIN_CHARS).toLowerCase().replace(/^\.+/, "");
    if (!d || !DOMAIN_RE.test(d)) continue;
    if (seen.has(d)) continue;
    seen.add(d);
    out.push(d);
    if (out.length >= FIELD_VALIDATION_MAX_DOMAINS) break;
  }
  return out;
}

function normalizeFormatPreset(raw: unknown): FieldValidationFormatPreset | null {
  const s = cleanStr(raw, 64).toLowerCase();
  // Bridge legacy textFormat keys
  const bridge: Record<string, FieldValidationFormatPreset> = {
    text: "text",
    digits: "digits",
    numbers: "digits",
    letters: "letters",
    alphabets_no_spaces: "letters",
    letters_spaces: "letters_spaces",
    alphabets_with_spaces: "letters_spaces",
    alphanumeric: "alphanumeric",
    alphanumeric_no_spaces: "alphanumeric",
    alphanumeric_spaces: "alphanumeric_spaces",
    alphanumeric_with_spaces: "alphanumeric_spaces",
    alphanumeric_hyphen_underscore: "alphanumeric_hyphen_underscore",
    postal_code: "postal_code",
    vat_like: "vat_like",
    company_id_like: "company_id_like",
  };
  return bridge[s] ?? null;
}

function sanitizeRule(raw: unknown): FieldValidationRule | null {
  const o = asRecord(raw);
  if (!o) return null;
  const type = cleanStr(o.type, 40);
  switch (type) {
    case "minLength":
    case "maxLength": {
      const n = Number(o.value);
      if (!Number.isFinite(n) || n < 0) return null;
      return { type, value: clampInt(n, 0, FIELD_VALIDATION_MAX_INPUT_CHARS) };
    }
    case "format": {
      const preset = normalizeFormatPreset(o.value);
      if (!preset || preset === "text") return null;
      return { type: "format", value: preset };
    }
    case "startsWith":
    case "endsWith":
    case "contains": {
      const value = cleanStr(o.value, FIELD_VALIDATION_MAX_STRING_PARAM);
      if (!value) return null;
      return { type, value };
    }
    case "minValue":
    case "maxValue": {
      const n = Number(o.value);
      if (!Number.isFinite(n) || Number.isNaN(n)) return null;
      return { type, value: n };
    }
    case "integerOnly":
    case "nonNegative":
    case "positive":
    case "pastOnly":
    case "futureOnly":
    case "urlHttpsOnly":
    case "allowedOptions":
      return { type };
    case "decimalPlaces": {
      const n = Number(o.value);
      if (!Number.isFinite(n) || n < 0 || n > 10) return null;
      return { type: "decimalPlaces", value: clampInt(n, 0, 10) };
    }
    case "minDate":
    case "maxDate": {
      const value = cleanStr(o.value, 16);
      if (!ISO_DATE_RE.test(value)) return null;
      return { type, value };
    }
    case "allowedProtocols": {
      const list = Array.isArray(o.value)
        ? o.value
            .map((x) => cleanStr(x, 16).toLowerCase().replace(/:$/, ""))
            .filter((p) => p === "http" || p === "https")
        : [];
      const uniq = [...new Set(list)];
      if (uniq.length === 0) return null;
      return { type: "allowedProtocols", value: uniq };
    }
    case "emailAllowDomains":
    case "emailBlockDomains": {
      const value = normalizeDomainList(o.value);
      if (value.length === 0) return null;
      return { type, value };
    }
    case "emailAllowSubdomains":
      return { type: "emailAllowSubdomains", value: o.value === true };
    case "minSelections":
    case "maxSelections": {
      const n = Number(o.value);
      if (!Number.isFinite(n) || n < 0) return null;
      return { type, value: clampInt(n, 0, 50) };
    }
    case "safeCharset": {
      const charsetRaw = cleanStr(o.charset, 16);
      const charset =
        charsetRaw === "digits" ||
        charsetRaw === "letters" ||
        charsetRaw === "alnum" ||
        charsetRaw === "custom"
          ? charsetRaw
          : null;
      if (!charset) return null;
      const customChars =
        charset === "custom"
          ? [...String(o.customChars ?? "")]
              .filter((ch) => {
                const code = ch.codePointAt(0) ?? 0;
                return code >= 32;
              })
              .join("")
              .slice(0, FIELD_VALIDATION_MAX_CUSTOM_CHARS)
          : undefined;
      if (charset === "custom" && !customChars) return null;
      const minLength =
        o.minLength == null ? undefined : clampInt(Number(o.minLength), 0, FIELD_VALIDATION_MAX_INPUT_CHARS);
      const maxLength =
        o.maxLength == null ? undefined : clampInt(Number(o.maxLength), 0, FIELD_VALIDATION_MAX_INPUT_CHARS);
      if (minLength != null && maxLength != null && minLength > maxLength) return null;
      return {
        type: "safeCharset",
        charset,
        customChars,
        minLength,
        maxLength,
      };
    }
    case "safePattern": {
      const pattern = String(o.pattern ?? "").slice(0, 64);
      if (!pattern || !isSafePatternSyntax(pattern)) return null;
      return { type: "safePattern", pattern };
    }
    default:
      return null;
  }
}

/**
 * Restricted pattern syntax (linear matcher, no backtracking):
 * - `#` digit, `@` unicode letter, `*` alnum (letter|digit), `.` any one char
 * - `?` makes the previous token optional (single optional only; no nested quantifiers)
 * - `\` escapes the next character as literal
 * - all other characters are literals
 * Rejects: (), [], {}, +, *, |, ^, $, and raw RegExp constructs.
 */
export function isSafePatternSyntax(pattern: string): boolean {
  if (!pattern || pattern.length > 64) return false;
  if (/[()[\]{}+|^$]/.test(pattern.replace(/\\./g, ""))) return false;
  let i = 0;
  let tokens = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "\\") {
      if (i + 1 >= pattern.length) return false;
      i += 2;
      tokens += 1;
      continue;
    }
    if (ch === "?") {
      if (tokens === 0) return false;
      i += 1;
      continue;
    }
    i += 1;
    tokens += 1;
  }
  return tokens > 0 && tokens <= 64;
}

/** Linear-time matcher for safePattern DSL. */
export function matchSafePattern(pattern: string, input: string): boolean {
  if (!isSafePatternSyntax(pattern)) return false;
  if (codePointLength(input) > FIELD_VALIDATION_MAX_INPUT_CHARS) return false;

  type Tok = { kind: "lit" | "digit" | "letter" | "alnum" | "any"; lit?: string; optional: boolean };
  const tokens: Tok[] = [];
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "\\") {
      tokens.push({ kind: "lit", lit: pattern[i + 1], optional: false });
      i += 2;
      continue;
    }
    if (ch === "?") {
      if (tokens.length) tokens[tokens.length - 1].optional = true;
      i += 1;
      continue;
    }
    if (ch === "#") tokens.push({ kind: "digit", optional: false });
    else if (ch === "@") tokens.push({ kind: "letter", optional: false });
    else if (ch === "*") tokens.push({ kind: "alnum", optional: false });
    else if (ch === ".") tokens.push({ kind: "any", optional: false });
    else tokens.push({ kind: "lit", lit: ch, optional: false });
    i += 1;
  }

  const chars = [...input];
  let pos = 0;
  for (const tok of tokens) {
    const atEnd = pos >= chars.length;
    const matchOne = (): boolean => {
      if (pos >= chars.length) return false;
      const c = chars[pos];
      switch (tok.kind) {
        case "lit":
          return c === tok.lit;
        case "digit":
          return isDigitChar(c);
        case "letter":
          return isUnicodeLetter(c);
        case "alnum":
          return isDigitChar(c) || isUnicodeLetter(c);
        case "any":
          return true;
        default:
          return false;
      }
    };
    if (matchOne()) {
      pos += 1;
    } else if (!tok.optional) {
      return false;
    }
    void atEnd;
  }
  return pos === chars.length;
}

export function matchSafeCharset(
  input: string,
  charset: "digits" | "letters" | "alnum" | "custom",
  customChars?: string,
): boolean {
  if (!input) return false;
  const customSet = new Set([...(customChars || "")]);
  for (const ch of input) {
    switch (charset) {
      case "digits":
        if (!isDigitChar(ch)) return false;
        break;
      case "letters":
        if (!isUnicodeLetter(ch)) return false;
        break;
      case "alnum":
        if (!(isDigitChar(ch) || isUnicodeLetter(ch))) return false;
        break;
      case "custom":
        if (!customSet.has(ch)) return false;
        break;
      default:
        return false;
    }
  }
  return true;
}

function matchFormatPreset(input: string, preset: FieldValidationFormatPreset): boolean {
  switch (preset) {
    case "text":
      return true;
    case "digits":
      return matchSafeCharset(input, "digits");
    case "letters":
      return matchSafeCharset(input, "letters");
    case "letters_spaces":
      for (const ch of input) {
        if (ch !== " " && !isUnicodeLetter(ch)) return false;
      }
      return codePointLength(input.replace(/ /g, "")) > 0 || input.length > 0;
    case "alphanumeric":
      return matchSafeCharset(input, "alnum");
    case "alphanumeric_spaces":
      for (const ch of input) {
        if (ch !== " " && !(isDigitChar(ch) || isUnicodeLetter(ch))) return false;
      }
      return true;
    case "alphanumeric_hyphen_underscore":
      for (const ch of input) {
        if (ch === " " || ch === "-" || ch === "_") continue;
        if (!(isDigitChar(ch) || isUnicodeLetter(ch))) return false;
      }
      return true;
    case "postal_code":
      // Letters, digits, spaces, hyphens — preserve leading zeros (string)
      for (const ch of input) {
        if (ch === " " || ch === "-") continue;
        if (!(isDigitChar(ch) || isUnicodeLetter(ch))) return false;
      }
      return codePointLength(input) >= 2 && codePointLength(input) <= 16;
    case "vat_like":
      // Country-ish prefix + alnum, 4–20 chars — format only, not official VAT verify
      if (codePointLength(input) < 4 || codePointLength(input) > 20) return false;
      return matchSafeCharset(input.replace(/[\s.-]/g, ""), "alnum");
    case "company_id_like":
      if (codePointLength(input) < 2 || codePointLength(input) > 32) return false;
      for (const ch of input) {
        if (ch === " " || ch === "-" || ch === "/" || ch === ".") continue;
        if (!(isDigitChar(ch) || isUnicodeLetter(ch))) return false;
      }
      return true;
    default:
      return false;
  }
}

/**
 * Sanitize merchant validation config. Returns undefined when empty/disabled.
 * Does not silently keep invalid rules — callers must reject configs with issues.
 */
export function sanitizeFieldValidation(
  input: unknown,
): { config?: FieldValidationConfig; errors: string[] } {
  const errors: string[] = [];
  const o = asRecord(input);
  if (!o) return { errors: [] };

  const rulesRaw = Array.isArray(o.rules) ? o.rules : [];
  if (rulesRaw.length > FIELD_VALIDATION_MAX_RULES) {
    errors.push(`Too many validation rules (max ${FIELD_VALIDATION_MAX_RULES}).`);
  }

  const rules: FieldValidationRule[] = [];
  for (const raw of rulesRaw.slice(0, FIELD_VALIDATION_MAX_RULES + 5)) {
    const rule = sanitizeRule(raw);
    if (!rule) {
      if (raw && typeof raw === "object") {
        errors.push(`Unsupported or invalid validation rule (${String((raw as { type?: string }).type || "unknown")}).`);
      }
      continue;
    }
    rules.push(rule);
  }

  const errorMessage = escapeValidationMessage(cleanStr(o.errorMessage, FIELD_VALIDATION_MAX_ERROR_CHARS));

  // Compatibility checks
  let minLen: number | undefined;
  let maxLen: number | undefined;
  let minVal: number | undefined;
  let maxVal: number | undefined;
  let minDate: string | undefined;
  let maxDate: string | undefined;
  for (const r of rules) {
    if (r.type === "minLength") minLen = r.value;
    if (r.type === "maxLength") maxLen = r.value;
    if (r.type === "minValue") minVal = r.value;
    if (r.type === "maxValue") maxVal = r.value;
    if (r.type === "minDate") minDate = r.value;
    if (r.type === "maxDate") maxDate = r.value;
  }
  if (minLen != null && maxLen != null && minLen > maxLen) {
    errors.push("Minimum length cannot be greater than maximum length.");
  }
  if (minVal != null && maxVal != null && minVal > maxVal) {
    errors.push("Minimum value cannot be greater than maximum value.");
  }
  if (minDate && maxDate && minDate > maxDate) {
    errors.push("Earliest date cannot be after latest date.");
  }

  if (rules.length === 0 && !errorMessage) {
    return { errors };
  }

  if (errors.length > 0) {
    return { errors };
  }

  return {
    config: {
      version: FIELD_VALIDATION_VERSION,
      rules,
      errorMessage: errorMessage || undefined,
    },
    errors: [],
  };
}

export function fieldValidationForPersistence(
  input: unknown,
): FieldValidationConfig | undefined {
  const { config, errors } = sanitizeFieldValidation(input);
  if (errors.length || !config || config.rules.length === 0) return undefined;
  return config;
}

export function canHaveAdvancedValidation(fieldType: string): boolean {
  const t = normalizeFieldTypeKey(fieldType);
  if (
    t === "heading" ||
    t === "password" ||
    t === "newsletter" ||
    t === "file_upload" ||
    t === "file" ||
    t === "company_tax_information"
  ) {
    return false;
  }
  return true;
}

function parseIsoDateOnly(s: string): string | null {
  const t = s.trim();
  if (ISO_DATE_RE.test(t)) return t;
  return null;
}

function todayUtcDateOnly(): string {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

function parseNumberStrict(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || Number.isNaN(raw)) return null;
    return raw;
  }
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;
  return n;
}

function extractEmailDomain(email: string): string | null {
  const s = email.trim().toLowerCase();
  const at = s.lastIndexOf("@");
  if (at < 1 || at === s.length - 1) return null;
  const domain = s.slice(at + 1).replace(/^\.+/, "");
  if (!DOMAIN_RE.test(domain)) return null;
  return domain;
}

/**
 * Domain policy matching:
 * - Exact domain match always.
 * - If allowSubdomains: `mail.example.com` matches allow/block entry `example.com`
 *   (suffix match on label boundary — prevents `notexample.com` bypass).
 */
export function domainMatchesPolicy(
  emailDomain: string,
  policyDomain: string,
  allowSubdomains: boolean,
): boolean {
  const d = emailDomain.toLowerCase();
  const p = policyDomain.toLowerCase();
  if (d === p) return true;
  if (!allowSubdomains) return false;
  return d.endsWith("." + p);
}

export function asStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x));
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t) return [];
    try {
      const parsed = JSON.parse(t) as unknown;
      if (Array.isArray(parsed)) return parsed.map((x) => String(x));
    } catch {
      /* ignore */
    }
    return t.split(",").map((s) => s.trim()).filter(Boolean);
  }
  if (raw == null) return [];
  return [String(raw)];
}

export type EvaluateFieldValidationOpts = {
  fieldType: string;
  required?: boolean;
  /** Legacy textFormat on the field — still enforced when present. */
  textFormat?: string;
  /** Option ids/values configured on the field. */
  options?: Array<string | { id?: string; value?: string; label?: string; text?: string }>;
  /** Existing minRequired for checkbox. */
  minRequired?: number;
  /** When false, skip all rules (conditional hidden). */
  applicable?: boolean;
};

/**
 * Evaluate advanced validation (+ legacy textFormat / minRequired bridges).
 * Empty optional values skip advanced rules (required handled separately).
 */
export function evaluateFieldValidation(
  config: FieldValidationConfig | null | undefined,
  rawValue: unknown,
  opts: EvaluateFieldValidationOpts,
): ValidateFieldResult {
  if (opts.applicable === false) return { ok: true };

  const fieldType = normalizeFieldTypeKey(opts.fieldType);
  const issues: ValidationIssue[] = [];
  const customMsg = config?.errorMessage ? escapeValidationMessage(config.errorMessage) : "";

  const push = (
    ruleType: string,
    builtin?: keyof typeof BUILTIN_ISSUE_MESSAGES,
    category: ValidationIssue["category"] = "advanced",
  ) => {
    issues.push({
      ruleType,
      message: customMsg || (builtin ? BUILTIN_ISSUE_MESSAGES[builtin] : defaultMessage(ruleType)),
      category,
      code: builtin || ruleType,
      custom: Boolean(customMsg),
    });
  };

  // Checkbox / multi-select
  if (fieldType === "checkbox") {
    const selected = asStringList(rawValue).map((s) => s.trim()).filter(Boolean);
    const minReq = opts.minRequired ?? 0;
    if (opts.required && selected.length === 0) {
      push("minSelections", "required", "required");
    } else if (minReq > 0 && selected.length < minReq) {
      push("minSelections", undefined, "required");
    }
    const rules = config?.rules || [];
    for (const r of rules) {
      if (r.type === "minSelections" && selected.length < r.value) push("minSelections");
      if (r.type === "maxSelections" && selected.length > r.value) push("maxSelections");
      if (r.type === "allowedOptions" && opts.options?.length) {
        const allowed = new Set<string>();
        for (const o of opts.options) {
          if (typeof o === "string") {
            if (o.trim()) allowed.add(o.trim());
            continue;
          }
          if (o && typeof o === "object") {
            for (const candidate of [o.value, o.label, o.text, o.id]) {
              if (typeof candidate === "string" && candidate.trim()) {
                allowed.add(candidate.trim());
              }
            }
          }
        }
        if (selected.some((s) => !allowed.has(s))) push("allowedOptions");
      }
    }
    return issues.length ? { ok: false, issues } : { ok: true };
  }

  if (fieldType === "radio" || fieldType === "dropdown") {
    const s = rawValue == null ? "" : String(rawValue).trim();
    if (!s) {
      if (opts.required) push("minLength", "required", "required");
      return issues.length ? { ok: false, issues } : { ok: true };
    }
    if (config?.rules.some((r) => r.type === "allowedOptions") && opts.options?.length) {
      const allowed = new Set(
        opts.options.map((o) =>
          typeof o === "string"
            ? o.trim()
            : String(o.id ?? o.value ?? o.label ?? o.text ?? "").trim(),
        ),
      );
      // Also allow label match for older configs
      const labels = new Set(
        opts.options.map((o) =>
          typeof o === "string" ? o.trim() : String(o.label ?? o.text ?? "").trim(),
        ),
      );
      if (!allowed.has(s) && !labels.has(s)) push("allowedOptions");
    }
    return issues.length ? { ok: false, issues } : { ok: true };
  }

  // Scalar string path
  const str =
    rawValue == null
      ? ""
      : typeof rawValue === "boolean" || typeof rawValue === "number"
        ? String(rawValue)
        : String(rawValue);
  if (str.length > FIELD_VALIDATION_MAX_INPUT_CHARS) {
    push("maxLength", "inputTooLong");
    return { ok: false, issues };
  }

  // Empty optional → skip advanced (false/0 already stringified above and are non-empty)
  const trimmed = str.trim();
  if (!trimmed) {
    if (opts.required) push("minLength", "required", "required");
    return issues.length ? { ok: false, issues } : { ok: true };
  }

  // Preserve leading zeros: do not coerce identifiers to numbers for text fields.
  // Legacy textFormat
  if ((fieldType === "text" || fieldType === "textarea") && opts.textFormat) {
    const fmt = normalizeTextFormat(opts.textFormat);
    if (fmt !== "text" && !validateTextFormatValue(trimmed, fmt)) {
      // Prefer Unicode-aware letters for new engine; legacy patterns stay for old presets
      push("format");
    }
  }

  const rules = config?.rules || [];
  if (rules.length === 0) {
    return issues.length ? { ok: false, issues } : { ok: true };
  }

  let allowSubdomains = false;
  for (const r of rules) {
    if (r.type === "emailAllowSubdomains") allowSubdomains = r.value === true;
  }

  for (const r of rules) {
    switch (r.type) {
      case "minLength":
        if (codePointLength(trimmed) < r.value) push("minLength");
        break;
      case "maxLength":
        if (codePointLength(trimmed) > r.value) push("maxLength");
        break;
      case "format":
        if (!matchFormatPreset(trimmed, r.value)) push("format");
        break;
      case "startsWith":
        if (!trimmed.startsWith(r.value)) push("startsWith");
        break;
      case "endsWith":
        if (!trimmed.endsWith(r.value)) push("endsWith");
        break;
      case "contains":
        if (!trimmed.includes(r.value)) push("contains");
        break;
      case "safeCharset": {
        const len = codePointLength(trimmed);
        if (r.minLength != null && len < r.minLength) push("safeCharset");
        else if (r.maxLength != null && len > r.maxLength) push("safeCharset");
        else if (!matchSafeCharset(trimmed, r.charset, r.customChars)) push("safeCharset");
        break;
      }
      case "safePattern":
        if (!matchSafePattern(r.pattern, trimmed)) push("safePattern");
        break;
      case "minValue":
      case "maxValue":
      case "integerOnly":
      case "decimalPlaces":
      case "nonNegative":
      case "positive": {
        if (fieldType !== "number" && fieldType !== "text") break;
        const n = parseNumberStrict(trimmed);
        if (n == null) {
          push(r.type === "integerOnly" ? "integerOnly" : "minValue", "invalidNumber");
          break;
        }
        if (r.type === "minValue" && n < r.value) push("minValue");
        if (r.type === "maxValue" && n > r.value) push("maxValue");
        if (r.type === "integerOnly" && !/^-?\d+$/.test(trimmed)) push("integerOnly");
        if (r.type === "nonNegative" && n < 0) push("nonNegative");
        if (r.type === "positive" && n <= 0) push("positive");
        if (r.type === "decimalPlaces") {
          const parts = trimmed.split(".");
          const places = parts[1] ? parts[1].length : 0;
          if (places > r.value) push("decimalPlaces");
        }
        break;
      }
      case "minDate":
      case "maxDate":
      case "pastOnly":
      case "futureOnly": {
        const iso = parseIsoDateOnly(trimmed) || tryParseLooseDate(trimmed);
        if (!iso) {
          push(r.type, "invalidDate");
          break;
        }
        const today = todayUtcDateOnly();
        if (r.type === "minDate" && iso < r.value) push("minDate");
        if (r.type === "maxDate" && iso > r.value) push("maxDate");
        if (r.type === "pastOnly" && iso >= today) push("pastOnly");
        if (r.type === "futureOnly" && iso <= today) push("futureOnly");
        break;
      }
      case "urlHttpsOnly":
      case "allowedProtocols": {
        if (fieldType !== "url" && fieldType !== "text") break;
        try {
          const u = new URL(trimmed);
          const proto = u.protocol.replace(/:$/, "").toLowerCase();
          if (proto === "javascript" || proto === "data" || proto === "file" || proto === "vbscript") {
            push(r.type);
            break;
          }
          if (r.type === "urlHttpsOnly" && proto !== "https") push("urlHttpsOnly");
          if (r.type === "allowedProtocols" && !r.value.includes(proto)) push("allowedProtocols");
        } catch {
          push(r.type);
        }
        break;
      }
      case "emailAllowDomains":
      case "emailBlockDomains": {
        if (fieldType !== "email" && fieldType !== "text") break;
        const domain = extractEmailDomain(trimmed);
        if (!domain) {
          push(r.type, "invalidEmail");
          break;
        }
        if (r.type === "emailAllowDomains") {
          const ok = r.value.some((p) => domainMatchesPolicy(domain, p, allowSubdomains));
          if (!ok) push("emailAllowDomains");
        } else {
          const blocked = r.value.some((p) => domainMatchesPolicy(domain, p, allowSubdomains));
          if (blocked) push("emailBlockDomains");
        }
        break;
      }
      default:
        break;
    }
  }

  return issues.length ? { ok: false, issues } : { ok: true };
}

function tryParseLooseDate(s: string): string | null {
  // Only unambiguous ISO-like; avoid MDY/DMY ambiguity
  const m = s.trim().match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : iso;
}

/** Config graph validation for form save. */
export function validateFieldValidationConfigs(
  fields: Array<{ type?: unknown; validation?: unknown; textFormat?: unknown; label?: unknown; sortKey?: unknown; translationKey?: unknown }>,
): string[] {
  const errors: string[] = [];
  for (const f of fields) {
    const type = normalizeFieldTypeKey(f.type);
    if (!f.validation) continue;
    if (!canHaveAdvancedValidation(type)) {
      errors.push(`Validation rules are not allowed on field type “${type}”.`);
      continue;
    }
    const { config, errors: ruleErrors } = sanitizeFieldValidation(f.validation);
    const key = resolveFieldKey({
      type,
      sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
      translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
      label: typeof f.label === "string" ? f.label : null,
    });
    for (const e of ruleErrors) {
      errors.push(`${key || type}: ${e}`);
    }
    if (!config && ruleErrors.length === 0 && asRecord(f.validation)?.rules) {
      // empty after sanitize — ok
    }
  }
  return errors;
}

/** Snapshot-safe public validation payload (no internal ids). */
export function publicValidationForSnapshot(
  input: unknown,
): FieldValidationConfig | undefined {
  return fieldValidationForPersistence(input);
}

/** Compatible rule types for a field type (UI). */
export function ruleTypesForFieldType(fieldType: string): FieldValidationRuleType[] {
  const t = normalizeFieldTypeKey(fieldType);
  if (t === "email") {
    return [
      "minLength",
      "maxLength",
      "emailAllowDomains",
      "emailBlockDomains",
      "emailAllowSubdomains",
    ];
  }
  if (t === "phone") return ["minLength", "maxLength"];
  if (t === "number") {
    return ["minValue", "maxValue", "integerOnly", "decimalPlaces", "nonNegative", "positive"];
  }
  if (t === "date") return ["minDate", "maxDate", "pastOnly", "futureOnly"];
  if (t === "url") return ["urlHttpsOnly", "allowedProtocols", "maxLength"];
  if (t === "checkbox") return ["minSelections", "maxSelections", "allowedOptions"];
  if (t === "radio" || t === "dropdown") return ["allowedOptions"];
  if (TEXTISH.has(t) || t === "text" || t === "textarea") {
    return [
      "minLength",
      "maxLength",
      "format",
      "startsWith",
      "endsWith",
      "contains",
      "safeCharset",
      "safePattern",
    ];
  }
  if (t === "country") return ["allowedOptions"];
  return ["minLength", "maxLength"];
}
