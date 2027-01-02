import { SUBSCRIPTION_AMOUNT_USD } from "./billing-plans";
import type { PricingTierId } from "./pricing-tiers";

function planFromRecurringUsd(amount: number, currencyCode: string): PricingTierId | null {
  if (currencyCode !== "USD") return null;
  const entries = Object.entries(SUBSCRIPTION_AMOUNT_USD) as [PricingTierId, string][];
  for (const [id, value] of entries) {
    if (Math.abs(amount - Number.parseFloat(value)) < 0.01) return id;
  }
  return null;
}

export const SHOPIFY_TRIAL_DAYS = 7;
export const BILLING_VERIFIED_FALLBACK_MS = 24 * 60 * 60 * 1000;
/** Refresh durable verified snapshots often enough to keep the 24h outage fallback valid. */
export const BILLING_VERIFIED_WRITE_REFRESH_MS = 15 * 60 * 1000;

export function shouldSkipVerifiedBillingWrite(input: {
  nextPlan: string | null;
  recentPlan?: string | null;
  recentAtMs?: number | null;
  nowMs?: number;
  force?: boolean;
}): boolean {
  if (input.force) return false;
  if (input.nextPlan == null) return false;
  if (input.recentAtMs == null || !Number.isFinite(input.recentAtMs)) return false;
  if (input.recentPlan !== input.nextPlan) return false;
  const nowMs = input.nowMs ?? Date.now();
  return nowMs - input.recentAtMs < BILLING_VERIFIED_WRITE_REFRESH_MS;
}

const APPROVED_HISTORY_STATUSES = new Set(["ACTIVE", "ACCEPTED", "CANCELLED", "FROZEN"]);
const ENTITLED_STATUSES = new Set(["ACTIVE", "ACCEPTED"]);

export type ShopifySubscriptionRecord = {
  id?: string | null;
  name?: string | null;
  status?: string | null;
  test?: boolean | null;
  trialDays?: number | null;
  createdAt?: string | null;
  currentPeriodEnd?: string | null;
  lineItems?: Array<{
    plan?: {
      pricingDetails?: {
        __typename?: string;
        price?: { amount?: unknown; currencyCode?: string };
      };
    };
  }>;
};

export type BillingEntitlementState =
  | "active"
  | "pending"
  | "none"
  | "unknown";

export type BillingSnapshot = {
  ok: boolean;
  state: BillingEntitlementState;
  plan: PricingTierId | null;
  subscriptionId: string | null;
  status: string | null;
  trialDays: number | null;
  createdAt: string | null;
  currentPeriodEnd: string | null;
  test: boolean | null;
  pendingPlan: PricingTierId | null;
  trialEligible: boolean | null;
  trialActive: boolean;
  trialEndsAt: string | null;
  historyComplete: boolean;
};

export function normalizeSubscriptionStatus(status: string | null | undefined): string {
  return String(status || "")
    .trim()
    .toUpperCase();
}

export function planFromSubscription(sub: ShopifySubscriptionRecord | null | undefined): PricingTierId | null {
  if (!sub) return null;
  const subName = String(sub.name || "").toLowerCase();
  if (subName.includes("premium")) return "premium";
  if (subName.includes("standard")) return "standard";
  if (subName.includes("basic")) return "basic";

  for (const li of sub.lineItems || []) {
    const details = li.plan?.pricingDetails;
    if (!details || details.__typename !== "AppRecurringPricing") continue;
    const amountRaw = details.price?.amount;
    const code = String(details.price?.currencyCode || "").toUpperCase();
    const amount =
      typeof amountRaw === "number"
        ? amountRaw
        : typeof amountRaw === "string"
          ? Number.parseFloat(amountRaw)
          : NaN;
    if (!Number.isFinite(amount)) continue;
    const plan = planFromRecurringUsd(amount, code);
    if (plan) return plan;
  }
  return null;
}

export function isEntitledSubscriptionStatus(status: string | null | undefined): boolean {
  return ENTITLED_STATUSES.has(normalizeSubscriptionStatus(status));
}

export function pickActiveSubscription(
  subs: ShopifySubscriptionRecord[],
): ShopifySubscriptionRecord | null {
  return subs.find((sub) => isEntitledSubscriptionStatus(sub.status)) ?? null;
}

export function pickPendingSubscription(
  subs: ShopifySubscriptionRecord[],
): ShopifySubscriptionRecord | null {
  return subs.find((sub) => normalizeSubscriptionStatus(sub.status) === "PENDING") ?? null;
}

/** Trial is unused until Shopify records an approved subscription for this shop. */
export function isTrialEligibleFromHistory(subs: ShopifySubscriptionRecord[]): boolean {
  return !subs.some((sub) => APPROVED_HISTORY_STATUSES.has(normalizeSubscriptionStatus(sub.status)));
}

export function trialDaysForCreate(trialEligible: boolean | null): number {
  return trialEligible === true ? SHOPIFY_TRIAL_DAYS : 0;
}

function parseIsoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Shopify exposes trialDays and currentPeriodEnd, not a dedicated trial-end field.
 * Label currentPeriodEnd as trial end only when the current period length matches the trial.
 */
export function resolveTrialDisplay(input: {
  status: string | null;
  trialDays: number | null;
  createdAt: string | null;
  currentPeriodEnd: string | null;
  nowMs?: number;
}): { trialActive: boolean; trialEndsAt: string | null } {
  const nowMs = input.nowMs ?? Date.now();
  const trialDays = typeof input.trialDays === "number" ? input.trialDays : 0;
  const createdMs = parseIsoMs(input.createdAt);
  const periodEndMs = parseIsoMs(input.currentPeriodEnd);
  if (
    !isEntitledSubscriptionStatus(input.status) ||
    trialDays <= 0 ||
    createdMs == null ||
    periodEndMs == null ||
    periodEndMs <= nowMs
  ) {
    return { trialActive: false, trialEndsAt: null };
  }
  const periodMs = periodEndMs - createdMs;
  const maxTrialMs = (trialDays + 2) * 24 * 60 * 60 * 1000;
  if (periodMs > 0 && periodMs <= maxTrialMs) {
    return { trialActive: true, trialEndsAt: input.currentPeriodEnd };
  }
  return { trialActive: false, trialEndsAt: null };
}

export function defaultSelectedPlan(subscribedPlan: PricingTierId | null): PricingTierId {
  return subscribedPlan ?? "basic";
}

export function canUseVerifiedBillingFallback(input: {
  verifiedPlan: string | null | undefined;
  verifiedAt: Date | string | null | undefined;
  nowMs?: number;
}): PricingTierId | null {
  const plan = String(input.verifiedPlan || "")
    .trim()
    .toLowerCase();
  if (plan !== "basic" && plan !== "standard" && plan !== "premium") return null;
  const verifiedMs =
    input.verifiedAt instanceof Date
      ? input.verifiedAt.getTime()
      : parseIsoMs(typeof input.verifiedAt === "string" ? input.verifiedAt : null);
  if (verifiedMs == null) return null;
  const nowMs = input.nowMs ?? Date.now();
  if (nowMs - verifiedMs > BILLING_VERIFIED_FALLBACK_MS) return null;
  return plan;
}

export const ISOLATED_PREVIEW_BILLING_HOST =
  "approvefy-preview.nirojannirojan68.workers.dev";

function billingHostname(appUrl: string | null | undefined): string {
  const raw = String(appUrl || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  try {
    const parsed = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return parsed.hostname;
  } catch {
    return raw.replace(/^https?:\/\//, "").split("/")[0] || "";
  }
}

export function isIsolatedPreviewBillingHost(appUrl: string | null | undefined): boolean {
  return billingHostname(appUrl) === ISOLATED_PREVIEW_BILLING_HOST;
}

export function isLocalBillingHost(appUrl: string | null | undefined): boolean {
  const host = billingHostname(appUrl);
  return host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
}

/**
 * Production billing hosts include the current Vercel hostname and any later
 * Cloudflare production hostname. Isolated preview and localhost stay excluded.
 */
export function isProductionBillingHost(appUrl: string | null | undefined): boolean {
  const host = billingHostname(appUrl);
  if (!host) return false;
  if (isIsolatedPreviewBillingHost(appUrl) || isLocalBillingHost(appUrl)) return false;
  return true;
}

export function allowsTestBillingOverride(appUrl: string | null | undefined): boolean {
  return isIsolatedPreviewBillingHost(appUrl) || isLocalBillingHost(appUrl);
}

function thrownHttpStatus(thrown: unknown): number | null {
  if (typeof Response !== "undefined" && thrown instanceof Response) {
    return thrown.status;
  }
  if (!thrown || typeof thrown !== "object") return null;
  const responseCode = (thrown as { response?: { code?: unknown } }).response?.code;
  if (typeof responseCode === "number") return responseCode;
  const status = (thrown as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function thrownMessage(thrown: unknown): string {
  if (!thrown) return "";
  if (typeof thrown === "string") return thrown.toLowerCase();
  if (typeof thrown === "object" && "message" in thrown) {
    return String((thrown as { message?: unknown }).message || "").toLowerCase();
  }
  return String(thrown).toLowerCase();
}

function messageLooksUnauthorized(message: string): boolean {
  return /unauthorized|access denied|invalid api key|access token|not installed|revoked/.test(
    message,
  );
}

/**
 * Uninstall, revoked tokens, and other auth failures must not use the 24h
 * last-known plan. Transient Shopify outages may still use that fallback.
 */
export function isFailClosedBillingLookupFailure(input: {
  thrown?: unknown;
  httpStatus?: number | null;
  errors?: Array<{ message?: string | null }> | null;
  installationMissing?: boolean;
}): boolean {
  if (input.installationMissing) return true;
  const status = input.httpStatus ?? thrownHttpStatus(input.thrown);
  if (status === 401 || status === 402 || status === 403 || status === 404) return true;
  if (input.errors?.some((error) => messageLooksUnauthorized(String(error.message || "").toLowerCase()))) {
    return true;
  }
  return messageLooksUnauthorized(thrownMessage(input.thrown));
}
