/**
 * Storefront price visibility — pure policy, defaults, and customer-access evaluation.
 *
 * Security:
 * - Price hiding is storefront UX, not confidential B2B pricing.
 * - Approvefy-approved mode requires registration provenance AND verified approval.
 * - Customer login, tags, form submission, or browser storage never grant access alone.
 * - Unknown / failed verification fails closed (hide price).
 */

import { normalizeApprovalState } from "./b2b-approval-state";

export const PRICE_VISIBILITY_SCHEMA_VERSION = 1;
export const PRICE_ACCESS_SCHEMA_VERSION = 1;
export const PRICE_ACCESS_PROVENANCE = "approvefy";

export const PRICE_VISIBILITY_METAFIELD_NAMESPACE = "$app:approvefy";
export const PRICE_VISIBILITY_SHOP_NAMESPACE = "approvefy";
export const PRICE_VISIBILITY_KEY = "price_visibility";
export const PRICE_ACCESS_KEY = "price_access";

export type PriceVisibilityMode = "logged_in" | "shopify_b2b" | "approvefy_approved";

export type PriceAccessState =
  | "unregistered"
  | "pending"
  | "processing"
  | "approved"
  | "rejected"
  | "revoked"
  | "unknown";

export type PriceVisibilitySettings = {
  priceRestrictionEnabled: boolean;
  priceVisibilityMode: PriceVisibilityMode;
  hidePurchaseButtons: boolean;
  priceLoginButtonText: string;
  priceRegisterButtonText: string;
  pricePendingApprovalMessage: string;
  priceRejectedAccountMessage: string;
  priceB2bAccessMessage: string;
  priceUnavailableMessage: string;
  priceCustomPriceSelectors: string;
  priceCustomCardSelectors: string;
  priceCustomPurchaseSelectors: string;
};

export type PriceVisibilityThemeStatus = "verified" | "partial" | "unsupported";
export type PriceVisibilityThemeAdapter = "dawn" | "horizon" | "trade" | "generic";

export type PriceAccessPayload = {
  v: number;
  src: typeof PRICE_ACCESS_PROVENANCE;
  st: PriceAccessState;
  ok: boolean;
  rev: number;
};

export type PriceVisibilityCta =
  | "none"
  | "login"
  | "register"
  | "pending"
  | "rejected"
  | "b2b"
  | "unavailable"
  | "restricted"
  | "hidden";

export type PriceVisibilityDecision = {
  showPrice: boolean;
  hidePurchaseButtons: boolean;
  cta: PriceVisibilityCta;
  reason: string;
};

export const PRICE_VISIBILITY_DEFAULTS: PriceVisibilitySettings = Object.freeze({
  priceRestrictionEnabled: false,
  priceVisibilityMode: "logged_in",
  hidePurchaseButtons: false,
  priceLoginButtonText: "Log in to see price",
  priceRegisterButtonText: "Register to see price",
  pricePendingApprovalMessage: "Pending account approval",
  priceRejectedAccountMessage: "Account not approved",
  priceB2bAccessMessage: "B2B access required",
  priceUnavailableMessage: "Price unavailable",
  priceCustomPriceSelectors: "",
  priceCustomCardSelectors: "",
  priceCustomPurchaseSelectors: "",
});

const PRICE_VISIBILITY_LEGACY_DEFAULTS = Object.freeze({
  login: ["Login to see price"],
  register: ["Register to see price", "Apply for wholesale access"],
  pending: [
    "Your registration is pending approval. Prices will appear after your account is approved.",
    "Approval pending",
  ],
  rejected: ["Access restricted", "Account not approved"],
  b2b: ["B2B access required"],
  unavailable: ["Price unavailable", "Access restricted"],
});

export const SUPPORTED_PRICE_VISIBILITY_THEMES = Object.freeze([
  "Dawn",
  "Horizon",
  "Trade",
]);

const COPY_MAX = 180;
const SELECTOR_MAX = 240;
const SELECTOR_TOKEN = /^[a-zA-Z0-9_[\]="'#.:>+~*()\s:-]+$/;

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) continue;
    out += value.charAt(i);
  }
  return out;
}

export function sanitizePriceVisibilityCopy(raw: unknown, fallback: string): string {
  const text = stripControlChars(String(raw ?? "").replace(/<[^>]*>/g, "")).trim();
  if (!text) return fallback;
  return text.slice(0, COPY_MAX);
}

/** Store-relative path only. Absolute same-path URLs are reduced to pathname + search. */
export function sanitizeStorefrontRelativePath(
  raw: unknown,
  fallback = "/pages/customer-registration",
): string {
  const value = String(raw ?? "").trim();
  if (!value) return fallback;
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !value.includes("://")
  ) {
    return value.split("#")[0] || fallback;
  }
  try {
    if (/^https?:\/\//i.test(value)) {
      const parsed = new URL(value);
      if (parsed.pathname.startsWith("/") && !parsed.pathname.startsWith("//")) {
        return `${parsed.pathname}${parsed.search}` || fallback;
      }
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function isDefaultPriceVisibilityCopy(
  value: string,
  kind: "login" | "register" | "pending" | "rejected" | "b2b" | "unavailable",
): boolean {
  const text = String(value ?? "").trim();
  const current =
    kind === "login"
      ? PRICE_VISIBILITY_DEFAULTS.priceLoginButtonText
      : kind === "register"
        ? PRICE_VISIBILITY_DEFAULTS.priceRegisterButtonText
        : kind === "pending"
          ? PRICE_VISIBILITY_DEFAULTS.pricePendingApprovalMessage
          : kind === "rejected"
            ? PRICE_VISIBILITY_DEFAULTS.priceRejectedAccountMessage
            : kind === "b2b"
              ? PRICE_VISIBILITY_DEFAULTS.priceB2bAccessMessage
              : PRICE_VISIBILITY_DEFAULTS.priceUnavailableMessage;
  if (!text || text === current) return true;
  return (PRICE_VISIBILITY_LEGACY_DEFAULTS[kind] as readonly string[]).includes(text);
}

export function buildPriceVisibilityI18n(
  catalogByLang: Record<string, Record<string, string>> | null | undefined,
): Record<
  string,
  {
    login: string;
    register: string;
    pending: string;
    rejected: string;
    b2b: string;
    unavailable: string;
    restricted: string;
    view: string;
    viewRegister: string;
    viewPending: string;
    viewRejected: string;
    viewB2b: string;
    viewUnavailable: string;
  }
> {
  const out: Record<
    string,
    {
      login: string;
      register: string;
      pending: string;
      rejected: string;
      b2b: string;
      unavailable: string;
      restricted: string;
      view: string;
      viewRegister: string;
      viewPending: string;
      viewRejected: string;
      viewB2b: string;
      viewUnavailable: string;
    }
  > = {};
  for (const [lang, pack] of Object.entries(catalogByLang || {})) {
    const code = String(lang || "")
      .trim()
      .toLowerCase()
      .split("-")[0];
    if (!code) continue;
    out[code] = {
      login: sanitizePriceVisibilityCopy(
        pack?.price_login_to_see,
        PRICE_VISIBILITY_DEFAULTS.priceLoginButtonText,
      ),
      register: sanitizePriceVisibilityCopy(
        pack?.price_register_to_see,
        PRICE_VISIBILITY_DEFAULTS.priceRegisterButtonText,
      ),
      pending: sanitizePriceVisibilityCopy(
        pack?.price_pending_approval,
        PRICE_VISIBILITY_DEFAULTS.pricePendingApprovalMessage,
      ),
      rejected: sanitizePriceVisibilityCopy(
        pack?.price_account_not_approved,
        PRICE_VISIBILITY_DEFAULTS.priceRejectedAccountMessage,
      ),
      b2b: sanitizePriceVisibilityCopy(
        pack?.price_b2b_access_required,
        PRICE_VISIBILITY_DEFAULTS.priceB2bAccessMessage,
      ),
      unavailable: sanitizePriceVisibilityCopy(
        pack?.price_unavailable,
        PRICE_VISIBILITY_DEFAULTS.priceUnavailableMessage,
      ),
      restricted: sanitizePriceVisibilityCopy(
        pack?.price_account_not_approved || pack?.price_access_restricted,
        PRICE_VISIBILITY_DEFAULTS.priceRejectedAccountMessage,
      ),
      view: sanitizePriceVisibilityCopy(pack?.price_view_price, "View price"),
      viewRegister: sanitizePriceVisibilityCopy(pack?.price_summary_register, "Register"),
      viewPending: sanitizePriceVisibilityCopy(pack?.price_summary_pending, "Pending approval"),
      viewRejected: sanitizePriceVisibilityCopy(pack?.price_summary_rejected, "Not approved"),
      viewB2b: sanitizePriceVisibilityCopy(pack?.price_summary_b2b, "B2B access required"),
      viewUnavailable: sanitizePriceVisibilityCopy(pack?.price_summary_unavailable, "Unavailable"),
    };
  }
  return out;
}

export function normalizePriceVisibilityMode(raw: unknown): PriceVisibilityMode {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (value === "shopify_b2b") return "shopify_b2b";
  if (value === "approvefy_approved") return "approvefy_approved";
  return "logged_in";
}

export function readPriceVisibilitySettings(input: unknown): PriceVisibilitySettings {
  const o =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    priceRestrictionEnabled: o.priceRestrictionEnabled === true,
    priceVisibilityMode: normalizePriceVisibilityMode(o.priceVisibilityMode),
    hidePurchaseButtons: o.hidePurchaseButtons === true,
    priceLoginButtonText: sanitizePriceVisibilityCopy(
      o.priceLoginButtonText,
      PRICE_VISIBILITY_DEFAULTS.priceLoginButtonText,
    ),
    priceRegisterButtonText: sanitizePriceVisibilityCopy(
      o.priceRegisterButtonText,
      PRICE_VISIBILITY_DEFAULTS.priceRegisterButtonText,
    ),
    pricePendingApprovalMessage: sanitizePriceVisibilityCopy(
      o.pricePendingApprovalMessage,
      PRICE_VISIBILITY_DEFAULTS.pricePendingApprovalMessage,
    ),
    priceRejectedAccountMessage: sanitizePriceVisibilityCopy(
      o.priceRejectedAccountMessage,
      PRICE_VISIBILITY_DEFAULTS.priceRejectedAccountMessage,
    ),
    priceB2bAccessMessage: sanitizePriceVisibilityCopy(
      o.priceB2bAccessMessage,
      PRICE_VISIBILITY_DEFAULTS.priceB2bAccessMessage,
    ),
    priceUnavailableMessage: sanitizePriceVisibilityCopy(
      o.priceUnavailableMessage,
      PRICE_VISIBILITY_DEFAULTS.priceUnavailableMessage,
    ),
    priceCustomPriceSelectors: sanitizePriceVisibilitySelectorList(o.priceCustomPriceSelectors),
    priceCustomCardSelectors: sanitizePriceVisibilitySelectorList(o.priceCustomCardSelectors),
    priceCustomPurchaseSelectors: sanitizePriceVisibilitySelectorList(o.priceCustomPurchaseSelectors),
  };
}

export function parsePriceAccessPayload(raw: unknown): PriceAccessPayload | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const st = String(o.st ?? "").trim() as PriceAccessState;
  const allowed: PriceAccessState[] = [
    "unregistered",
    "pending",
    "processing",
    "approved",
    "rejected",
    "revoked",
    "unknown",
  ];
  if (!allowed.includes(st)) return null;
  const src = String(o.src ?? "").trim();
  if (src !== PRICE_ACCESS_PROVENANCE) return null;
  const rev = Number(o.rev);
  return {
    v: PRICE_ACCESS_SCHEMA_VERSION,
    src: PRICE_ACCESS_PROVENANCE,
    st,
    ok: o.ok === true && st === "approved",
    rev: Number.isFinite(rev) && rev > 0 ? Math.floor(rev) : 1,
  };
}

export function buildPriceAccessFromRegistration(input: {
  hasRegistration: boolean;
  status?: string | null;
  approvalState?: string | null;
  approvalVersion?: number | null;
}): PriceAccessPayload {
  const rev =
    typeof input.approvalVersion === "number" && input.approvalVersion > 0
      ? Math.floor(input.approvalVersion)
      : 1;
  if (!input.hasRegistration) {
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: "unregistered",
      ok: false,
      rev,
    };
  }

  const status = String(input.status ?? "")
    .trim()
    .toLowerCase();
  const approval = normalizeApprovalState(input.approvalState, status);

  if (status === "denied" || approval === "revocation_completed") {
    const rawState = String(input.approvalState ?? "")
      .trim()
      .toLowerCase();
    const revoked = rawState.includes("revocation");
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: revoked ? "revoked" : "rejected",
      ok: false,
      rev,
    };
  }

  if (
    approval === "approval_in_progress" ||
    approval === "verification_in_progress" ||
    approval === "grant_sync_pending" ||
    approval === "revocation_in_progress"
  ) {
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: "processing",
      ok: false,
      rev,
    };
  }

  if (
    approval === "recoverable_failure" ||
    approval === "permanent_failure" ||
    approval === "manual_review_required" ||
    approval === "revocation_failed"
  ) {
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: "unknown",
      ok: false,
      rev,
    };
  }

  if (status === "approved" && approval === "verified_approved") {
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: "approved",
      ok: true,
      rev,
    };
  }

  if (status === "pending" || approval === "pending") {
    return {
      v: PRICE_ACCESS_SCHEMA_VERSION,
      src: PRICE_ACCESS_PROVENANCE,
      st: "pending",
      ok: false,
      rev,
    };
  }

  return {
    v: PRICE_ACCESS_SCHEMA_VERSION,
    src: PRICE_ACCESS_PROVENANCE,
    st: "unknown",
    ok: false,
    rev,
  };
}

export function evaluatePriceVisibility(input: {
  settings: PriceVisibilitySettings;
  loggedIn: boolean;
  shopifyB2b: boolean;
  access: PriceAccessPayload | null;
}): PriceVisibilityDecision {
  const settings = input.settings;
  if (!settings.priceRestrictionEnabled) {
    return {
      showPrice: true,
      hidePurchaseButtons: false,
      cta: "none",
      reason: "disabled",
    };
  }

  if (settings.priceVisibilityMode === "logged_in") {
    if (input.loggedIn) {
      return {
        showPrice: true,
        hidePurchaseButtons: false,
        cta: "none",
        reason: "logged_in",
      };
    }
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "login",
      reason: "guest",
    };
  }

  if (settings.priceVisibilityMode === "shopify_b2b") {
    if (input.loggedIn && input.shopifyB2b) {
      return {
        showPrice: true,
        hidePurchaseButtons: false,
        cta: "none",
        reason: "shopify_b2b",
      };
    }
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: input.loggedIn ? "b2b" : "login",
      reason: input.loggedIn ? "not_shopify_b2b" : "guest",
    };
  }

  // approvefy_approved
  if (!input.loggedIn) {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "login",
      reason: "guest",
    };
  }

  const access = input.access;
  if (!access || access.src !== PRICE_ACCESS_PROVENANCE) {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "unavailable",
      reason: "unresolved_status",
    };
  }

  if (access.ok === true && access.st === "approved") {
    return {
      showPrice: true,
      hidePurchaseButtons: false,
      cta: "none",
      reason: "verified_approved",
    };
  }

  if (access.st === "unregistered") {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "register",
      reason: "unregistered",
    };
  }

  if (access.st === "pending") {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "pending",
      reason: "pending",
    };
  }

  if (access.st === "processing") {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "pending",
      reason: "processing",
    };
  }

  if (access.st === "rejected" || access.st === "revoked") {
    return {
      showPrice: false,
      hidePurchaseButtons: settings.hidePurchaseButtons,
      cta: "rejected",
      reason: access.st,
    };
  }

  return {
    showPrice: false,
    hidePurchaseButtons: settings.hidePurchaseButtons,
    cta: "unavailable",
    reason: access.st || "unknown",
  };
}

export function isSupportedPriceVisibilityTheme(themeName: string | null | undefined): boolean {
  return classifyPriceVisibilityTheme(themeName).status === "verified";
}

export function classifyPriceVisibilityTheme(themeName: string | null | undefined): {
  status: PriceVisibilityThemeStatus;
  adapter: PriceVisibilityThemeAdapter;
  themeName: string;
} {
  const name = String(themeName ?? "").trim();
  const lower = name.toLowerCase();
  if (!lower) {
    return { status: "partial", adapter: "generic", themeName: "" };
  }
  if (lower.includes("horizon")) {
    return { status: "verified", adapter: "horizon", themeName: name };
  }
  if (lower.includes("dawn")) {
    return { status: "verified", adapter: "dawn", themeName: name };
  }
  if (lower.includes("trade")) {
    return { status: "verified", adapter: "trade", themeName: name };
  }
  return { status: "partial", adapter: "generic", themeName: name };
}

function selectorParensBalanced(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** Comma-separated CSS selectors only. Rejects braces, at-rules, and script-like input. */
export function sanitizePriceVisibilitySelectorList(raw: unknown): string {
  const parts = String(raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const safe: string[] = [];
  for (const part of parts) {
    if (part.length > 80) continue;
    if (!SELECTOR_TOKEN.test(part)) continue;
    if (!selectorParensBalanced(part)) continue;
    if (/:{3,}|[{}<>\\]|url\(|expression\(|javascript:|@import/i.test(part)) continue;
    if (/^(\*|html|body|:root)$/i.test(part)) continue;
    if (!safe.includes(part)) safe.push(part);
    if (safe.join(", ").length > SELECTOR_MAX) {
      safe.pop();
      break;
    }
  }
  return safe.join(", ");
}

export function priceVisibilityPayloadFromSettings(
  input: unknown,
  extras?: {
    registrationUrl?: string;
    i18n?: Record<string, Record<string, string>>;
  },
): Record<string, unknown> {
  const settings = readPriceVisibilitySettings(input);
  return {
    schemaVersion: PRICE_VISIBILITY_SCHEMA_VERSION,
    enabled: settings.priceRestrictionEnabled,
    mode: settings.priceVisibilityMode,
    hidePurchaseButtons: settings.hidePurchaseButtons,
    loginText: settings.priceLoginButtonText,
    registerText: settings.priceRegisterButtonText,
    pendingMessage: settings.pricePendingApprovalMessage,
    rejectedMessage: settings.priceRejectedAccountMessage,
    b2bMessage: settings.priceB2bAccessMessage,
    unavailableMessage: settings.priceUnavailableMessage,
    loginBuiltin: isDefaultPriceVisibilityCopy(settings.priceLoginButtonText, "login"),
    registerBuiltin: isDefaultPriceVisibilityCopy(settings.priceRegisterButtonText, "register"),
    pendingBuiltin: isDefaultPriceVisibilityCopy(settings.pricePendingApprovalMessage, "pending"),
    rejectedBuiltin: isDefaultPriceVisibilityCopy(settings.priceRejectedAccountMessage, "rejected"),
    b2bBuiltin: isDefaultPriceVisibilityCopy(settings.priceB2bAccessMessage, "b2b"),
    unavailableBuiltin: isDefaultPriceVisibilityCopy(settings.priceUnavailableMessage, "unavailable"),
    registrationUrl: sanitizeStorefrontRelativePath(extras?.registrationUrl),
    customPriceSelectors: settings.priceCustomPriceSelectors,
    customCardSelectors: settings.priceCustomCardSelectors,
    customPurchaseSelectors: settings.priceCustomPurchaseSelectors,
    i18n: extras?.i18n && typeof extras.i18n === "object" ? extras.i18n : {},
  };
}
