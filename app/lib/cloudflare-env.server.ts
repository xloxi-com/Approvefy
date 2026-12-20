/**
 * Copy Worker string bindings into process.env so existing Vercel-oriented
 * server modules keep working. Hyperdrive objects are not copied as env strings.
 * Never log binding values.
 */

const BLOCKED_ENV_KEYS = new Set(["HYPERDRIVE"]);

export type CloudflareWorkerEnv = {
  HYPERDRIVE?: { connectionString?: string };
  [key: string]: unknown;
};

export function applyCloudflareEnv(env: CloudflareWorkerEnv): void {
  process.env.APPROVEFY_RUNTIME = "cloudflare";

  for (const [key, value] of Object.entries(env)) {
    if (BLOCKED_ENV_KEYS.has(key)) continue;
    if (typeof value === "string") {
      process.env[key] = value;
    }
  }

  const hyperdriveUrl = env.HYPERDRIVE?.connectionString?.trim();
  if (hyperdriveUrl) {
    // Hyperdrive already pools. Do not reuse the Supabase transaction pooler URL.
    process.env.DATABASE_URL = hyperdriveUrl;
  }
}

export function resolveWorkersDatabaseUrl(
  env: CloudflareWorkerEnv,
  processEnv: NodeJS.ProcessEnv = process.env,
): string {
  return (
    env.HYPERDRIVE?.connectionString?.trim() ||
    processEnv.DATABASE_URL?.trim() ||
    ""
  );
}
