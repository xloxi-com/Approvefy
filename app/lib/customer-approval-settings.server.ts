import prisma from "../db.server";
import { getMerchantPlanForShop } from "./merchant-plan.server";
import { CACHE_TTL, getCache, setCache, shopKey } from "./cache.server";
import { getCachedAppSettings } from "./cached-settings.server";
import { toDbJson } from "./prisma-json.server";

import { STOREFRONT_REDIRECT_DEFAULTS } from "./storefront-redirect-settings";
import { DEFAULT_CHECKOUT_EXPERIENCE_MODE } from "./checkout-experience-policy";

export {
  STOREFRONT_REDIRECT_DEFAULTS,
  readStorefrontRedirectBooleanSetting,
} from "./storefront-redirect-settings";
export type { StorefrontRedirectBooleanKey } from "./storefront-redirect-settings";

/** Parse `customerApprovalSettings` from Prisma JSON (object or legacy string). */
export function parseCustomerApprovalSettings(input: unknown): Record<string, unknown> {
  if (!input) return {};
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  if (typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

export type CustomerApprovalMode = "auto" | "manual" | "conditional";

export function readApprovalModeFromParsedSettings(
  parsed: Record<string, unknown>,
  _merchantPlan?: string | null,
): CustomerApprovalMode {
  const raw = String(parsed.approvalMode ?? "")
    .trim()
    .toLowerCase();
  if (raw === "auto") return "auto";
  if (raw === "conditional") return "conditional";
  return "manual";
}

/** Shop-scoped conditional rules blob (Phase 13C) — outside form version history. */
export function readAutomaticApprovalRulesFromParsed(
  parsed: Record<string, unknown>,
): unknown {
  return parsed.automaticApprovalRules ?? null;
}

/** Seed storefront redirect toggles on install when keys are still unset in JSON. */
export async function ensureDefaultStorefrontRedirectSettings(shop: string): Promise<void> {
  if (!shop?.trim()) return;

  const row = await prisma.appSettings.findUnique({
    where: { shop },
    select: { customerApprovalSettings: true },
  });
  const parsed = parseCustomerApprovalSettings(row?.customerApprovalSettings);
  const next: Record<string, unknown> = { ...parsed };
  let changed = false;

  for (const key of [
    "redirectGuestsFromCheckout",
    "blockLoggedInWithoutApprovedTag",
    "redirectSignInLinksToFormPage",
  ] as const) {
    if (typeof parsed[key] !== "boolean") {
      next[key] = STOREFRONT_REDIRECT_DEFAULTS[key];
      changed = true;
    }
  }

  const redirectUrl = parsed.guestCheckoutRedirectUrl;
  if (typeof redirectUrl !== "string" || !redirectUrl.trim()) {
    next.guestCheckoutRedirectUrl = STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl;
    changed = true;
  }

  if (
    parsed.checkoutExperienceMode !== "popup" &&
    parsed.checkoutExperienceMode !== "redirect" &&
    parsed.checkoutExperienceMode !== "native_only"
  ) {
    // New shops: recommended popup. Existing shops without the key keep inferred mode on load;
    // only seed when installing defaults for a brand-new empty CAS.
    if (Object.keys(parsed).length === 0) {
      next.checkoutExperienceMode = DEFAULT_CHECKOUT_EXPERIENCE_MODE;
      changed = true;
    }
  }

  if (!changed) return;

  await prisma.appSettings.upsert({
    where: { shop },
    create: { shop, customerApprovalSettings: toDbJson(next) },
    update: { customerApprovalSettings: toDbJson(next) },
  });
}

export type RegistrationAfterSubmitSettings = {
  approvalMode: CustomerApprovalMode;
  afterSubmit: "redirect" | "message";
  redirectUrl: string;
  successMessage: string;
  /** Raw rules JSON for conditional mode (sanitized at evaluation time). */
  automaticApprovalRules: unknown;
};

const DEFAULT_SUCCESS_MESSAGE =
  "Registration successful! Your account is pending approval. You will receive an email once approved.";

export async function getRegistrationAfterSubmitSettings(
  shop: string,
): Promise<RegistrationAfterSubmitSettings> {
  let approvalMode: CustomerApprovalMode = "manual";
  let afterSubmit: "redirect" | "message" = "message";
  let redirectUrl = "";
  let successMessage = DEFAULT_SUCCESS_MESSAGE;
  let automaticApprovalRules: unknown = null;

  if (!shop) {
    return { approvalMode, afterSubmit, redirectUrl, successMessage, automaticApprovalRules };
  }

  const cacheKey = shopKey(shop, "registrationAfterSubmit");
  const cached = getCache<RegistrationAfterSubmitSettings>(cacheKey);
  if (cached) return cached;

  try {
    const settings = await getCachedAppSettings(shop);
    const parsed = parseCustomerApprovalSettings(settings?.customerApprovalSettings);
    const merchantPlan = await getMerchantPlanForShop(shop);
    approvalMode = readApprovalModeFromParsedSettings(parsed, merchantPlan);
    afterSubmit = parsed.afterSubmit === "redirect" ? "redirect" : "message";
    redirectUrl = typeof parsed.redirectUrl === "string" ? parsed.redirectUrl : "";
    if (typeof parsed.successMessage === "string" && parsed.successMessage.trim()) {
      successMessage = parsed.successMessage.trim();
    }
    automaticApprovalRules = readAutomaticApprovalRulesFromParsed(parsed);
  } catch {
    /* keep defaults */
  }

  const result = {
    approvalMode,
    afterSubmit,
    redirectUrl,
    successMessage,
    automaticApprovalRules,
  };
  setCache(cacheKey, result, CACHE_TTL.appSettings);
  return result;
}
