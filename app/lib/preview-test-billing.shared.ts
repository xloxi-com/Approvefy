import type { PricingTierId } from "./pricing-tiers";
import { ISOLATED_PREVIEW_BILLING_HOST, isIsolatedPreviewBillingHost } from "./billing-lifecycle";

export const PREVIEW_TEST_BILLING_WORKER = "approvefy-preview";
export const PREVIEW_TEST_BILLING_CLIENT_ID = "d45d785991a477fcd9ce2bdca1d1d691";
export const PREVIEW_TEST_BILLING_SHOP = "test-kqnmlfaz.myshopify.com";
export const PREVIEW_TEST_BILLING_SUPABASE_REF = "ipuvtyqtrlilycehinab";
export const PREVIEW_TEST_BILLING_BUILD_TARGET = "preview";
export const PREVIEW_TEST_BILLING_FLAG = "APPROVEFY_PREVIEW_TEST_BILLING";

export type PreviewTestBillingStatus = "active" | "expired" | "cancelled";

export type PreviewTestBillingState = {
  shop: string;
  plan: PricingTierId | null;
  status: PreviewTestBillingStatus;
  trialEndsAt: string | null;
  activatedBy: string;
  version: number;
};

export type PreviewRuntimeIdentity = {
  previewBuild: boolean;
  previewBuildTarget: string;
  previewTestBillingFlag: string;
  runtime: string;
  workerName: string;
  appUrl: string;
  shopifyApiKey: string;
  supabaseUrl: string;
  shop: string;
};

export type PreviewMutationIdentity = PreviewRuntimeIdentity & {
  developerUserId: string | null;
  allowedDeveloperIds: string[];
};

function normalize(value: string | null | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase();
}

export function supabaseProjectRef(supabaseUrl: string | null | undefined): string {
  const raw = String(supabaseUrl || "").trim();
  if (!raw) return "";
  try {
    const host = new URL(raw).hostname.toLowerCase();
    const match = host.match(/^([a-z0-9]+)\.supabase\.co$/);
    return match?.[1] || "";
  } catch {
    return "";
  }
}

export function parseDeveloperAllowlist(raw: string | null | undefined): string[] {
  return String(raw || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function isPreviewTestPlan(value: unknown): value is PricingTierId {
  return value === "basic" || value === "standard" || value === "premium";
}

export type IsolatedLocalPreviewBillingIdentity = {
  devEnv: string;
  previewTestBillingFlag: string;
  shopifyApiKey: string;
  shop: string;
  databaseUrl: string;
};

export function evaluateIsolatedLocalPreviewBillingEligibility(
  input: IsolatedLocalPreviewBillingIdentity,
): { ok: true } | { ok: false; reason: string } {
  if (normalize(input.devEnv) !== "local") return { ok: false, reason: "dev-env" };
  const flag = normalize(input.previewTestBillingFlag);
  if (flag !== "1" && flag !== "true" && flag !== "yes") {
    return { ok: false, reason: "flag" };
  }
  if (normalize(input.shopifyApiKey) !== PREVIEW_TEST_BILLING_CLIENT_ID) {
    return { ok: false, reason: "client" };
  }
  if (normalize(input.shop) !== PREVIEW_TEST_BILLING_SHOP) {
    return { ok: false, reason: "shop" };
  }
  const db = String(input.databaseUrl || "").trim().toLowerCase();
  if (!db.includes("127.0.0.1:55433/approvefy_v2_staging") && !db.includes("localhost:55433/approvefy_v2_staging")) {
    return { ok: false, reason: "database" };
  }
  return { ok: true };
}

export function evaluatePreviewRuntimeEligibility(
  input: PreviewRuntimeIdentity,
): { ok: true } | { ok: false; reason: string } {
  if (!input.previewBuild) return { ok: false, reason: "preview-build" };
  if (normalize(input.previewBuildTarget) !== PREVIEW_TEST_BILLING_BUILD_TARGET) {
    return { ok: false, reason: "build-target" };
  }
  const flag = normalize(input.previewTestBillingFlag);
  if (flag !== "1" && flag !== "true" && flag !== "yes") {
    return { ok: false, reason: "flag" };
  }
  if (normalize(input.runtime) !== "cloudflare") return { ok: false, reason: "runtime" };
  if (normalize(input.workerName) !== PREVIEW_TEST_BILLING_WORKER) {
    return { ok: false, reason: "worker" };
  }
  if (!isIsolatedPreviewBillingHost(input.appUrl)) return { ok: false, reason: "host" };
  if (normalize(input.shopifyApiKey) !== PREVIEW_TEST_BILLING_CLIENT_ID) {
    return { ok: false, reason: "client" };
  }
  if (supabaseProjectRef(input.supabaseUrl) !== PREVIEW_TEST_BILLING_SUPABASE_REF) {
    return { ok: false, reason: "supabase" };
  }
  if (normalize(input.shop) !== PREVIEW_TEST_BILLING_SHOP) {
    return { ok: false, reason: "shop" };
  }
  return { ok: true };
}

export function evaluatePreviewMutationEligibility(
  input: PreviewMutationIdentity,
): { ok: true } | { ok: false; reason: string } {
  const runtime = evaluatePreviewRuntimeEligibility(input);
  if (!runtime.ok) return runtime;
  const developerUserId = String(input.developerUserId || "").trim();
  if (!developerUserId) return { ok: false, reason: "developer" };
  if (!input.allowedDeveloperIds.includes(developerUserId)) {
    return { ok: false, reason: "developer" };
  }
  return { ok: true };
}

export function simulatedPlanFromState(
  state: PreviewTestBillingState | null | undefined,
  nowMs = Date.now(),
): PricingTierId | null {
  if (!state || state.status !== "active" || !isPreviewTestPlan(state.plan)) return null;
  if (state.trialEndsAt) {
    const ends = Date.parse(state.trialEndsAt);
    if (Number.isFinite(ends) && ends <= nowMs) return null;
  }
  return state.plan;
}

export function readPreviewRuntimeFromEnv(
  shop: string,
  env: NodeJS.ProcessEnv = process.env,
  previewBuild = env.APPROVEFY_PREVIEW_BUILD === "1",
): PreviewRuntimeIdentity {
  return {
    previewBuild,
    previewBuildTarget: env.APPROVEFY_PREVIEW_BUILD_TARGET || "",
    previewTestBillingFlag: env[PREVIEW_TEST_BILLING_FLAG] || "",
    runtime: env.APPROVEFY_RUNTIME || "",
    workerName: env.APPROVEFY_WORKER_NAME || "",
    appUrl: env.SHOPIFY_APP_URL || env.HOST || "",
    shopifyApiKey: env.SHOPIFY_API_KEY || "",
    supabaseUrl: env.SUPABASE_URL || "",
    shop,
  };
}

export { ISOLATED_PREVIEW_BILLING_HOST };
