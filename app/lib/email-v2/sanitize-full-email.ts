/**
 * Dedicated sanitizer for full-document custom HTML email templates.
 * Preserves email-compatible structure/CSS while stripping active content.
 */
import { isSafeMerchantHref, isSafeMerchantImageSrc } from "./sanitize";

const SCRIPT_BLOCK = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi;
const IFRAME_BLOCK = /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi;
const OBJECT_BLOCK = /<object\b[^>]*>[\s\S]*?<\/object>/gi;
const EMBED_BLOCK = /<embed\b[^>]*\/?>/gi;
const FORM_BLOCK = /<form\b[^>]*>[\s\S]*?<\/form>/gi;
const LINK_IMPORT = /<link\b[^>]*>/gi;
const META_REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi;
const BASE_TAG = /<base\b[^>]*>/gi;
const ON_ATTR = /\s(on\w+)\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi;
const JS_URI = /\s(href|src|action|formaction|xlink:href)\s*=\s*["']?\s*(javascript|vbscript|data)\s*:/gi;

const DANGEROUS_CSS =
  /expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding|@import\b|url\s*\(\s*["']?\s*(?!https?:|cid:|data:image\/)/gi;

function scrubCssText(css: string): string {
  return css.replace(DANGEROUS_CSS, "/* blocked */");
}

function scrubStyleBlocks(html: string): string {
  return html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_full, attrs: string, css: string) => {
    return `<style${attrs}>${scrubCssText(css)}</style>`;
  });
}

function scrubInlineStyles(html: string): string {
  return html.replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_full, dq?: string, sq?: string) => {
    const value = scrubCssText(dq ?? sq ?? "");
    if (!value.trim()) return "";
    return ` style="${value.replace(/"/g, "&quot;")}"`;
  });
}

function scrubHrefSrc(html: string): string {
  return html
    .replace(
      /\s(href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (_full, _a: string, dq?: string, sq?: string, bare?: string) => {
        const value = dq ?? sq ?? bare ?? "";
        if (!isSafeMerchantHref(value) && !/^cid:/i.test(value.trim())) return "";
        return ` href="${value.replace(/"/g, "&quot;")}"`;
      },
    )
    .replace(
      /\s(src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (_full, _a: string, dq?: string, sq?: string, bare?: string) => {
        const value = dq ?? sq ?? bare ?? "";
        // Allow https images and cid: for email clients.
        if (isSafeMerchantImageSrc(value) || /^cid:/i.test(value.trim())) {
          return ` src="${value.replace(/"/g, "&quot;")}"`;
        }
        return "";
      },
    );
}

/**
 * Sanitize a complete merchant HTML email document for preview and outbound use.
 * Does not fetch remote resources.
 */
export function sanitizeFullEmailHtml(html: string): string {
  if (!html) return "";
  let out = html;
  out = out.replace(SCRIPT_BLOCK, "");
  out = out.replace(IFRAME_BLOCK, "");
  out = out.replace(OBJECT_BLOCK, "");
  out = out.replace(EMBED_BLOCK, "");
  out = out.replace(FORM_BLOCK, "");
  out = out.replace(LINK_IMPORT, "");
  out = out.replace(META_REFRESH, "");
  out = out.replace(BASE_TAG, "");
  out = out.replace(ON_ATTR, "");
  out = out.replace(JS_URI, ' $1="');
  out = scrubStyleBlocks(out);
  out = scrubInlineStyles(out);
  out = scrubHrefSrc(out);
  // Drop leftover active tags. Safe SVG presentation icons are allowed for email clients that support them.
  out = out.replace(/<\/?(?:script|iframe|object|embed|form|math)\b[^>]*>/gi, "");
  return out.trim();
}

/** True when sanitization removed active content that could change meaning. */
export function fullEmailHtmlLooksHostile(raw: string): boolean {
  return /<script\b|javascript:|on\w+\s*=|<iframe\b|<object\b|<embed\b|<form\b|meta[^>]+refresh/i.test(
    raw,
  );
}
