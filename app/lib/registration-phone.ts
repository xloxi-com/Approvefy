/** NANP: country code 1 + 10 digits (US/CA and other +1 regions). */
const NANP_DIGITS = /^1[2-9]\d{2}[2-9]\d{6}$/;

/** Strip all whitespace (spaces, tabs, etc.) for storage and comparison. */
export function normalizeRegistrationPhone(phoneRaw: string): string {
  return String(phoneRaw ?? "").replace(/\s/g, "");
}

/** Ensure E.164-style value for Shopify (+ prefix when digits are present). */
export function ensureE164RegistrationPhone(phoneRaw: string): string {
  const compact = normalizeRegistrationPhone(phoneRaw);
  if (!compact) return "";
  if (compact.startsWith("+")) return compact;
  const digits = compact.replace(/\D/g, "");
  return digits ? `+${digits}` : "";
}

/**
 * Validate a stored / admin-edited phone (typically E.164-style).
 * Empty is allowed. Rejects formats Shopify commonly rejects on approve/sync.
 */
export function validateStoredRegistrationPhone(phoneRaw: string): string | null {
  const compact = normalizeRegistrationPhone(phoneRaw);
  if (!compact) return null;
  const digits = compact.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return "Phone number must be between 8 and 15 digits.";
  }
  if (digits[0] === "1") {
    if (!NANP_DIGITS.test(digits)) {
      return "Enter a valid US or Canadian number (10 digits after +1).";
    }
    return null;
  }
  if (digits.startsWith("91")) {
    if (digits.length !== 12 || !/^91[6-9]\d{9}$/.test(digits)) {
      return "Enter a valid Indian mobile number (+91 and 10 digits).";
    }
    return null;
  }
  if (digits.startsWith("94")) {
    if (digits.length !== 11 || !/^94[7]\d{8}$/.test(digits)) {
      return "Enter a valid Sri Lanka mobile number (+94 and 9 digits, e.g. +94763798551).";
    }
    return null;
  }
  return null;
}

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
