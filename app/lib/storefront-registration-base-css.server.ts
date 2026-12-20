import { readFileSync } from "node:fs";
import path from "node:path";
import { isCloudflareWorkersRuntime } from "./runtime.server";
import { WORKERS_STOREFRONT_REGISTRATION_CSS } from "./workers-bundled-assets.generated";

let cached: string | null = null;

/** Compiled storefront extension stylesheet for Form Builder live preview. */
export function getStorefrontRegistrationBaseCss(): string {
  if (isCloudflareWorkersRuntime()) {
    return WORKERS_STOREFRONT_REGISTRATION_CSS;
  }
  const file = path.join(
    process.cwd(),
    "extensions",
    "registration-form",
    "assets",
    "registration-form.css",
  );
  // Dev: always re-read so Live preview picks up storefront CSS rebuilds.
  if (process.env.NODE_ENV !== "production") {
    return readFileSync(file, "utf8");
  }
  if (cached) return cached;
  cached = readFileSync(file, "utf8");
  return cached;
}
