/**
 * Fail-closed Cloudflare runtime isolation.
 *
 * Preview Workers stay locked to the isolated preview identity.
 * Any other Cloudflare Worker must not inherit preview billing, preview
 * allowlists, preview Storage, preview Shopify identity, preview Hyperdrive,
 * any workers.dev hostname other than the production Worker's own origin, or
 * an unresolved production placeholder.
 */

export const PRODUCTION_SUPABASE_REF = "yxdupqvjaubmqrolppkx";
export const PREVIEW_SUPABASE_REF = "ipuvtyqtrlilycehinab";
export const PREVIEW_WORKER_NAME = "approvefy-preview";
export const PRODUCTION_WORKER_NAME = "approvefy-production";
export const PREVIEW_HYPERDRIVE_ID = "1c8fe8a2a9034ada83d59e8bad200b45";
export const PRODUCTION_HYPERDRIVE_PLACEHOLDER =
  "REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID";
export const PRODUCTION_HOSTNAME_PLACEHOLDER =
  "REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME";
export const PRODUCTION_WORKERS_DEV_ORIGIN =
  "https://approvefy-production.nirojannirojan68.workers.dev";
export const PRODUCTION_SHOPIFY_CLIENT_ID = "d915bdc3b1b08393f68636970989c5e8";
export const PREVIEW_SHOPIFY_CLIENT_ID = "d45d785991a477fcd9ce2bdca1d1d691";

function normalize(value: string | null | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function envFlagTrue(value: string | null | undefined): boolean {
  const flag = normalize(value);
  return flag === "1" || flag === "true" || flag === "yes";
}

export function supabaseProjectRefFromUrl(supabaseUrl: string | null | undefined): string {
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

export function isPreviewCloudflareWorker(env: NodeJS.ProcessEnv = process.env): boolean {
  const workerName = normalize(env.APPROVEFY_WORKER_NAME);
  const appUrl = normalize(env.SHOPIFY_APP_URL || env.HOST);
  return workerName === PREVIEW_WORKER_NAME || appUrl.includes("approvefy-preview");
}

export function productionHostnameFailure(
  appUrl: string | null | undefined,
): string | null {
  const raw = String(appUrl || "").trim();
  if (!raw) return "production-missing-hostname";
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return "production-invalid-hostname";
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !host) {
    return "production-invalid-hostname";
  }
  if (
    host.includes("replace_with") ||
    host.includes("replace-with") ||
    host.includes(PRODUCTION_HOSTNAME_PLACEHOLDER.toLowerCase())
  ) {
    return "production-placeholder-hostname";
  }
  if (
    (host === "workers.dev" || host.endsWith(".workers.dev")) &&
    parsed.origin !== PRODUCTION_WORKERS_DEV_ORIGIN
  ) {
    return "production-workers-dev-hostname";
  }
  if (host.includes("approvefy-preview") || host === "approvefy.vercel.app") {
    return "production-invalid-hostname";
  }
  return null;
}

export function productionDatabaseBindingFailure(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const databaseUrl = String(env.DATABASE_URL || env.HYPERDRIVE_CONNECTION_STRING || "")
    .trim()
    .toLowerCase();
  if (!databaseUrl) return null;
  if (
    databaseUrl.includes(PREVIEW_SUPABASE_REF) ||
    databaseUrl.includes(PREVIEW_HYPERDRIVE_ID) ||
    databaseUrl.includes("127.0.0.1:55433") ||
    databaseUrl.includes("localhost:55433") ||
    databaseUrl.includes("approvefy_v2_staging") ||
    databaseUrl.includes(":6543")
  ) {
    return "production-preview-database";
  }
  if (databaseUrl.includes(PRODUCTION_HYPERDRIVE_PLACEHOLDER.toLowerCase())) {
    return "production-placeholder-hyperdrive";
  }
  return null;
}

export function cloudflareIsolationFailure(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (normalize(env.APPROVEFY_RUNTIME) !== "cloudflare") return null;

  if (isPreviewCloudflareWorker(env)) {
    const previewStorageRef = supabaseProjectRefFromUrl(env.SUPABASE_URL);
    if (previewStorageRef === PRODUCTION_SUPABASE_REF) {
      return "preview-production-storage";
    }
    if (!previewStorageRef) {
      return "preview-missing-storage";
    }
    if (previewStorageRef !== PREVIEW_SUPABASE_REF) {
      return "preview-unknown-storage";
    }
    if (normalize(env.APPROVEFY_WORKER_NAME) && normalize(env.APPROVEFY_WORKER_NAME) !== PREVIEW_WORKER_NAME) {
      return "preview-worker-name";
    }
    if (normalize(env.SHOPIFY_API_KEY) === PRODUCTION_SHOPIFY_CLIENT_ID) {
      return "preview-production-shopify-identity";
    }
    return null;
  }

  if (envFlagTrue(env.APPROVEFY_PREVIEW_TEST_BILLING)) {
    return "production-preview-billing";
  }
  if (normalize(env.APPROVEFY_PREVIEW_ALLOWED_SHOP)) {
    return "production-preview-allowlist";
  }
  if (
    normalize(env.SKIP_APP_SUBSCRIPTION_REQUIREMENT) ||
    normalize(env.MERCHANT_PLAN_OVERRIDE) ||
    normalize(env.SHOPIFY_APP_SUBSCRIPTION_TEST)
  ) {
    return "production-billing-override";
  }
  if (envFlagTrue(env.APPROVEFY_PREVIEW_BUILD) || normalize(env.APPROVEFY_PREVIEW_BUILD_TARGET) === "preview") {
    return "production-preview-build";
  }
  if (normalize(env.APPROVEFY_WORKER_NAME) === PREVIEW_WORKER_NAME) {
    return "production-preview-worker";
  }
  if (normalize(env.APPROVEFY_WORKER_NAME) !== PRODUCTION_WORKER_NAME) {
    return "production-worker-name";
  }
  const hostnameFailure = productionHostnameFailure(env.SHOPIFY_APP_URL || env.HOST);
  if (hostnameFailure) return hostnameFailure;
  const shopifyKey = normalize(env.SHOPIFY_API_KEY);
  if (!shopifyKey) {
    return "production-missing-shopify-identity";
  }
  if (shopifyKey === PREVIEW_SHOPIFY_CLIENT_ID) {
    return "production-preview-shopify-identity";
  }
  if (shopifyKey !== PRODUCTION_SHOPIFY_CLIENT_ID) {
    return "production-unknown-shopify-identity";
  }
  const supabaseRef = supabaseProjectRefFromUrl(env.SUPABASE_URL);
  if (!supabaseRef) {
    return "production-missing-storage";
  }
  if (supabaseRef === PREVIEW_SUPABASE_REF) {
    return "production-preview-storage";
  }
  if (supabaseRef !== PRODUCTION_SUPABASE_REF) {
    return "production-unknown-storage";
  }
  const databaseFailure = productionDatabaseBindingFailure(env);
  if (databaseFailure) return databaseFailure;
  return null;
}

export function assertCloudflareRuntimeIsolation(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const failure = cloudflareIsolationFailure(env);
  if (!failure) return;
  throw new Response("Forbidden: Cloudflare runtime isolation check failed.", {
    status: 403,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
