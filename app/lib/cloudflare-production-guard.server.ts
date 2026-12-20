/**
 * Fail-closed Cloudflare runtime isolation.
 *
 * Preview Workers stay locked to the isolated preview identity.
 * Any other Cloudflare Worker must not inherit preview billing, preview
 * allowlists, preview Storage, or the preview Hyperdrive database.
 */

export const PRODUCTION_SUPABASE_REF = "yxdupqvjaubmqrolppkx";
export const PREVIEW_SUPABASE_REF = "ipuvtyqtrlilycehinab";
export const PREVIEW_WORKER_NAME = "approvefy-preview";
export const PRODUCTION_WORKER_NAME = "approvefy-production";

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
    return null;
  }

  if (envFlagTrue(env.APPROVEFY_PREVIEW_TEST_BILLING)) {
    return "production-preview-billing";
  }
  if (normalize(env.APPROVEFY_PREVIEW_ALLOWED_SHOP)) {
    return "production-preview-allowlist";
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
