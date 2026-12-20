/**
 * Dual-runtime detection for Vercel/Node and Cloudflare Workers.
 * Vercel remains the default production runtime until cutover.
 */

export function isCloudflareWorkersRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if ((env.APPROVEFY_RUNTIME || "").trim().toLowerCase() === "cloudflare") {
    return true;
  }
  const userAgent =
    typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  return userAgent === "Cloudflare-Workers";
}

export function isServerlessRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    env.VERCEL ||
      env.AWS_LAMBDA_FUNCTION_NAME ||
      isCloudflareWorkersRuntime(env),
  );
}
