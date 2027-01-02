import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

const isCloudflareBuild = process.env.APPROVEFY_RUNTIME === "cloudflare";

const KNOWN_PROD_HOSTS = new Set([
  "approvefy.vercel.app",
  "approvefy-prod.vercel.app",
  "approvefy-app.vercel.app",
  "approvefy-production.nirojannirojan68.workers.dev",
]);

/**
 * In local Shopify CLI dev previews (`APPROVEFY_DEV_ENV === "local"`), the CLI proxy
 * terminates HTTPS on the active dev tunnel (`SHOPIFY_APP_URL`) and forwards requests
 * to `http://localhost:<PORT>`. React Router 7.18+ enforces `throwIfPotentialCSRFAttack`
 * on single-fetch POST actions, which rejects the forwarded tunnel-origin vs localhost
 * mismatch unless the exact active tunnel host is explicitly allowlisted.
 *
 * Security invariants:
 * - No wildcard tunnel domains (never `*.trycloudflare.com` or `*`).
 * - Production (`APPROVEFY_DEV_ENV !== "local"`) returns `undefined` so strict
 *   default same-origin CSRF protection remains active.
 * - Known production hosts are never allowlisted here.
 */
export function resolveDevAllowedActionOrigins(
  env: Record<string, string | undefined> = process.env,
): string[] | undefined {
  if ((env.APPROVEFY_DEV_ENV || "").trim().toLowerCase() !== "local") {
    return undefined;
  }

  const rawPort = (env.PORT || "8099").trim();
  const port = /^\d{2,5}$/.test(rawPort) ? rawPort : "8099";
  const origins = new Set<string>([
    `localhost:${port}`,
    `127.0.0.1:${port}`,
  ]);

  const appUrl = (env.SHOPIFY_APP_URL || "").trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      const hostname = parsed.hostname.toLowerCase();
      const host = parsed.host.toLowerCase();
      const validProtocol = parsed.protocol === "https:" || parsed.protocol === "http:";
      if (
        validProtocol &&
        host &&
        !host.includes("*") &&
        !KNOWN_PROD_HOSTS.has(hostname)
      ) {
        origins.add(host);
      }
    } catch {
      // Ignore malformed SHOPIFY_APP_URL
    }
  }

  return [...origins];
}

const allowedActionOrigins = resolveDevAllowedActionOrigins();

export default {
  ssr: true,
  // Dual-runtime: Vercel keeps vercelPreset. Cloudflare builds omit it and
  // enable the Vite Environment API required by @cloudflare/vite-plugin.
  ...(isCloudflareBuild
    ? { future: { v8_viteEnvironmentApi: true } }
    : { presets: [vercelPreset()] }),
  ...(allowedActionOrigins ? { allowedActionOrigins } : {}),
} satisfies Config;
