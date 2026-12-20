import { assertSafePublicHttpUrl } from "../security.server";
import { isCloudflareWorkersRuntime } from "../runtime.server";

const LOGO_FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; Shopify-App/1.0; +https://shopify.com)",
  Accept: "image/svg+xml,image/*,*/*",
} as const;

/** If logo is SVG, fetch and convert to PNG data URL so email clients display it. */
export async function resolveLogoUrlForEmail(
  logoUrl: string | null | undefined,
  maxWidthPx: number = 400,
  logPrefix = "[Email]",
): Promise<string> {
  const url = logoUrl?.trim();
  if (!url) return "";

  const safeCheck = await assertSafePublicHttpUrl(url);
  if (!safeCheck.ok) {
    console.warn(`${logPrefix} Blocked unsafe logo URL:`, safeCheck.error);
    return "";
  }

  const isSvgByUrl = /\.svg(\?|#|$)/i.test(url);

  try {
    const res = await fetch(safeCheck.url.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(10000),
      headers: LOGO_FETCH_HEADERS,
      redirect: "error",
    });
    if (!res.ok) {
      console.warn(`${logPrefix} Logo fetch failed:`, res.status);
      return safeCheck.url.toString();
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 2 * 1024 * 1024) return safeCheck.url.toString();
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    const isSvg = isSvgByUrl || ct.includes("svg");
    if (!isSvg) return url;

    const w = Math.min(400, Math.max(80, maxWidthPx));
    if (isCloudflareWorkersRuntime()) {
      // Sharp is a native Node binary and cannot run on Workers. Merchant logos
      // are PNG/JPG/WebP; SVG is already rejected at save. Do not emit an SVG
      // URL into email HTML if a remote host still returns SVG content.
      console.warn(`${logPrefix} SVG logo conversion is unavailable on Cloudflare Workers.`);
      return "";
    }
    const { default: sharp } = await import("sharp");
    const pngBuf = await sharp(buf, { density: 200 })
      .resize(w, Math.ceil(w / 2), { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    return `data:image/png;base64,${pngBuf.toString("base64")}`;
  } catch (err) {
    console.warn(
      `${logPrefix} SVG→PNG conversion failed:`,
      err instanceof Error ? err.message : String(err),
      url,
    );
    return url;
  }
}