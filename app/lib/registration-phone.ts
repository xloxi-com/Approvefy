/**
 * Shared international phone normalization + basic format validation.
 * Not a reachability / carrier verification service — format only.
 */

export const PHONE_MAX_DIGITS = 15;

export type PhoneValidationCode = "required" | "invalid" | "too_long";

export type PhoneValidationResult = {
  ok: boolean;
  /** Present when ok is false. */
  code?: PhoneValidationCode;
  /** English default message (callers may map `code` to i18n). */
  message?: string;
  /** Canonical +digits form when ok (or best-effort when composing). */
  e164?: string;
  /** Digits only, including country calling code, no plus. */
  digits?: string;
  /** National subscriber digits after dial code (no trunk 0, no dial duplicate). */
  nationalDigits?: string;
  /** Normalized dial like "+1". */
  dialCode?: string;
};

const MSG = {
  required: "Phone number is required.",
  invalid: "Enter a valid phone number.",
  too_long: "Phone number cannot exceed 15 digits.",
} as const;

function fail(code: PhoneValidationCode): PhoneValidationResult {
  return { ok: false, code, message: MSG[code] };
}

/** Digits only from an arbitrary phone fragment. */
export function phoneDigitsOnly(raw: unknown): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/**
 * Normalize dial code to `+` + digits (empty string if no digits).
 * Accepts "+1", "1", "  +44 ".
 */
export function normalizeDialCode(raw: unknown): string {
  const digits = phoneDigitsOnly(raw);
  return digits ? `+${digits}` : "";
}

/**
 * Compact for storage / lookup: trim, drop whitespace, keep leading + and digits.
 * Does not invent a country code.
 */
export function normalizeRegistrationPhone(phoneRaw: string): string {
  const raw = String(phoneRaw ?? "").trim();
  if (!raw) return "";
  const hasPlus = raw.includes("+");
  const digits = phoneDigitsOnly(raw);
  if (!digits) return "";
  if (hasPlus || raw.trim().startsWith("+")) return `+${digits}`;
  return digits;
}

/** Ensure E.164-style value for Shopify (+ prefix when digits are present). */
export function ensureE164RegistrationPhone(phoneRaw: string): string {
  const compact = normalizeRegistrationPhone(phoneRaw);
  if (!compact) return "";
  if (compact.startsWith("+")) return compact;
  const digits = phoneDigitsOnly(compact);
  return digits ? `+${digits}` : "";
}

/**
 * True when the string contains letters or a malformed plus (plus not first, or multiple).
 * Formatting characters (spaces, hyphens, parentheses, dots) are allowed.
 */
export function phoneHasInvalidCharacters(raw: string): boolean {
  const s = String(raw ?? "");
  if (!s.trim()) return false;
  if (/[A-Za-z]/.test(s)) return true;
  const plusCount = (s.match(/\+/g) || []).length;
  if (plusCount > 1) return true;
  if (plusCount === 1 && s.trim()[0] !== "+") return true;
  // Disallow other symbols except common phone formatting.
  if (/[^0-9+\s().\-/]/.test(s)) return true;
  return false;
}

/**
 * Strip a leading duplicate of the dial digits from a national number
 * (e.g. dial +1 and national "15551234567" → "5551234567").
 */
export function stripDuplicateDialPrefix(nationalDigits: string, dialDigits: string): string {
  let national = String(nationalDigits || "");
  const dial = String(dialDigits || "");
  if (!national || !dial) return national;
  // Also strip a single trunk 0 before comparing.
  national = national.replace(/^0+/, "");
  if (national.startsWith(dial) && national.length > dial.length) {
    return national.slice(dial.length).replace(/^0+/, "");
  }
  return national;
}

/**
 * Compose dial + national into a validated international phone.
 */
export function composeInternationalPhone(input: {
  dialCode?: string | null;
  nationalNumber?: string | null;
  /** Full raw value (optional alternative to dial+national). */
  raw?: string | null;
  required?: boolean;
}): PhoneValidationResult {
  const required = Boolean(input.required);
  const rawFull = String(input.raw ?? "").trim();
  const dialNorm = normalizeDialCode(input.dialCode);
  const dialDigits = phoneDigitsOnly(dialNorm);
  const nationalRaw = String(input.nationalNumber ?? "");

  // Prefer explicit dial+national when dial is present; otherwise parse raw.
  if (!dialDigits && rawFull) {
    return validateInternationalPhone(rawFull, { required });
  }

  if (phoneHasInvalidCharacters(nationalRaw) || (rawFull && !dialDigits && phoneHasInvalidCharacters(rawFull))) {
    return fail("invalid");
  }

  // If national looks like a full international paste, peel dial.
  const nationalTrim = nationalRaw.trim();
  if (nationalTrim.startsWith("+")) {
    if (phoneHasInvalidCharacters(nationalTrim)) return fail("invalid");
    const allDigits = phoneDigitsOnly(nationalTrim);
    if (!allDigits) {
      return required ? fail("required") : { ok: true, e164: "", digits: "" };
    }
    if (allDigits.length > PHONE_MAX_DIGITS) return fail("too_long");
    // If pasted number starts with selected dial, treat remainder as national.
    let nationalDigits = allDigits;
    let useDial = dialDigits;
    if (dialDigits && allDigits.startsWith(dialDigits) && allDigits.length > dialDigits.length) {
      nationalDigits = allDigits.slice(dialDigits.length);
    } else if (!dialDigits) {
      useDial = "";
      // Entire number is E.164 digits
      return validateInternationalPhone(`+${allDigits}`, { required });
    } else {
      // Pasted +other-country — keep full number as authoritative E.164
      return validateInternationalPhone(`+${allDigits}`, { required });
    }
    nationalDigits = stripDuplicateDialPrefix(nationalDigits, useDial);
    return finalize(useDial, nationalDigits, required);
  }

  if (phoneHasInvalidCharacters(nationalRaw)) return fail("invalid");

  let nationalDigits = phoneDigitsOnly(nationalRaw);
  nationalDigits = stripDuplicateDialPrefix(nationalDigits, dialDigits);

  if (!dialDigits && !nationalDigits) {
    return required ? fail("required") : { ok: true, e164: "", digits: "" };
  }

  if (!dialDigits) {
    // National only without dial — treat digits as incomplete / invalid unless raw had +
    if (!nationalDigits) {
      return required ? fail("required") : { ok: true, e164: "", digits: "" };
    }
    return validateInternationalPhone(nationalDigits, { required });
  }

  return finalize(dialDigits, nationalDigits, required);
}

function finalize(
  dialDigits: string,
  nationalDigits: string,
  required: boolean,
): PhoneValidationResult {
  if (!nationalDigits) {
    if (required) return fail("required");
    return {
      ok: true,
      e164: "",
      digits: "",
      nationalDigits: "",
      dialCode: dialDigits ? `+${dialDigits}` : "",
    };
  }

  if (!/^\d+$/.test(nationalDigits)) return fail("invalid");

  const total = dialDigits + nationalDigits;
  if (total.length > PHONE_MAX_DIGITS) return fail("too_long");
  // Nonempty subscriber with dial: always at least dial + 1 digit; no country-specific floors.
  if (!dialDigits) return fail("invalid");

  const e164 = `+${total}`;
  return {
    ok: true,
    e164,
    digits: total,
    nationalDigits,
    dialCode: `+${dialDigits}`,
  };
}

/**
 * Validate a full phone string (E.164 or loose international).
 * Optional empty when not required.
 */
export function validateInternationalPhone(
  phoneRaw: string,
  opts?: { required?: boolean; dialCode?: string | null },
): PhoneValidationResult {
  const required = Boolean(opts?.required);
  const raw = String(phoneRaw ?? "").trim();
  const dialHint = normalizeDialCode(opts?.dialCode);

  if (!raw) {
    if (required) return fail("required");
    return { ok: true, e164: "", digits: "" };
  }

  if (phoneHasInvalidCharacters(raw)) return fail("invalid");

  // If dial hint provided and raw has no plus, compose.
  if (dialHint && !raw.includes("+")) {
    return composeInternationalPhone({
      dialCode: dialHint,
      nationalNumber: raw,
      required,
    });
  }

  const digits = phoneDigitsOnly(raw);
  if (!digits) {
    return required ? fail("required") : fail("invalid");
  }
  if (digits.length > PHONE_MAX_DIGITS) return fail("too_long");
  // Need at least a country code digit + one subscriber digit when a value is present.
  if (digits.length < 2) return fail("invalid");

  const e164 = `+${digits}`;
  return { ok: true, e164, digits, dialCode: dialHint || undefined };
}

/**
 * Validate a stored / admin-edited phone (typically E.164-style).
 * Empty is allowed. Returns English message or null.
 */
export function validateStoredRegistrationPhone(phoneRaw: string): string | null {
  const result = validateInternationalPhone(phoneRaw, { required: false });
  if (result.ok) return null;
  return result.message || MSG.invalid;
}

/**
 * Map validation code → English message (storefront / admin may i18n by code).
 */
export function phoneValidationMessage(code: PhoneValidationCode): string {
  return MSG[code];
}

/** Safe synthetic sample for Test Registration / fill-sample (US +1). */
export const SYNTHETIC_TEST_PHONE_E164 = "+15555550100";

export type RegistrationFormValidationInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company?: string;
  isCompanyRegistration?: boolean;
};

/** Validate core registration fields before save / approve / reject. */
export function validateRegistrationFormFields(input: RegistrationFormValidationInput): string | null {
  if (!String(input.firstName ?? "").trim()) {
    return "First name is required.";
  }
  if (!String(input.lastName ?? "").trim()) {
    return "Last name is required.";
  }
  const email = String(input.email ?? "").trim();
  if (!email) {
    return "Email is required.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Enter a valid email address.";
  }
  if (input.isCompanyRegistration && !String(input.company ?? "").trim()) {
    return "Company name is required.";
  }
  const phoneErr = validateStoredRegistrationPhone(input.phone);
  if (phoneErr) return phoneErr;
  return null;
}
