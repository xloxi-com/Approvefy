const HEX_COLOR = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

const DEFAULT_HEX = "#334155";

const FONT_FAMILY_ALLOW =
  /^[\w\s,'"-]+$/;

export function safeHex(value: string | null | undefined, fallback: string = DEFAULT_HEX): string {
  const t = (value ?? "").trim();
  if (HEX_COLOR.test(t)) return t;
  return HEX_COLOR.test(fallback) ? fallback : DEFAULT_HEX;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ON_ATTR = /\s(on\w+)\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi;
const SCRIPT_BLOCK = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi;
const STYLE_BLOCK = /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi;
const FORM_BLOCK = /<form\b[^<]*(?:(?!<\/form>)<[^<]*)*<\/form>/gi;
const IFRAME_BLOCK = /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi;
const OBJECT_BLOCK = /<object\b[^>]*>[\s\S]*?<\/object>/gi;
const EMBED_BLOCK = /<embed\b[^>]*\/?>/gi;
const LINK_TAG = /<link\b[^>]*>/gi;
const META_REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi;
const JAVASCRIPT_URI = /\s(href|src)\s*=\s*["']?\s*javascript:/gi;

/** Tags merchants may author in notification Message (Tiptap + legacy). */
const ALLOWED_RICH_TAGS =
  /^(a|b|br|del|em|h1|h2|h3|i|img|li|ol|p|s|span|strike|strong|table|tbody|td|th|thead|tr|u|ul)$/i;

const SIMPLE_RICH_TAG_STRIP =
  /<\s*\/?\s*(p|br|strong|em|b|i|u|s|strike|del|a|span|div|ul|ol|li|h1|h2|h3|table|thead|tbody|tr|th|td|img)\b[^>]*>/gi;

/**
 * Safe href for merchant email HTML: http(s), mailto, site paths, Liquid placeholders.
 * Rejects javascript:/data:/vbscript:/file: and other schemes.
 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeMerchantHref(href: string): boolean {
  const t = (href ?? "").trim();
  if (!t) return false;
  if (hasControlChars(t)) return false;
  if (/^(javascript|data|vbscript|file)\s*:/i.test(t)) return false;
  if (/\{\{|\(\(|\[\[/.test(t)) {
    const stripped = t
      .replace(/\{\{[^}]*\}\}/g, "")
      .replace(/\(\([^)]*\)\)/g, "")
      .replace(/\[\[[^\]]*\]\]/g, "")
      .trim();
    if (!stripped || (stripped.startsWith("/") && !stripped.startsWith("//"))) return true;
    if (/^https?:\/\//i.test(stripped) || /^mailto:/i.test(stripped)) return true;
    return false;
  }
  if (t.startsWith("/") && !t.startsWith("//")) return true;
  if (/^mailto:/i.test(t)) return true;
  if (/^https?:\/\//i.test(t)) return true;
  return false;
}

/** HTTPS-only image URLs (no data: / relative schemes). */
export function isSafeMerchantImageSrc(src: string): boolean {
  const t = (src ?? "").trim();
  if (!t || hasControlChars(t)) return false;
  if (!/^https:\/\//i.test(t)) return false;
  if (/^(javascript|data|vbscript|file)\s*:/i.test(t)) return false;
  try {
    const parsed = new URL(t);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const TEXT_ALIGN_ALLOW = /^(left|center|right|justify)$/i;

/** Allowlist only color + text-align in inline styles. */
export function sanitizeInlineStyle(style: string): string {
  const parts: string[] = [];
  for (const decl of String(style || "").split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim();
    if (!prop || !value) continue;
    if (/expression|url\s*\(|javascript:/i.test(value)) continue;
    if (prop === "color" && HEX_COLOR.test(value)) {
      parts.push(`color: ${value}`);
      continue;
    }
    if (prop === "text-align" && TEXT_ALIGN_ALLOW.test(value)) {
      parts.push(`text-align: ${value.toLowerCase()}`);
      continue;
    }
    // Narrow email-table layout helpers
    if (
      (prop === "width" || prop === "max-width" || prop === "border" || prop === "border-collapse" || prop === "padding") &&
      /^[\w\s.%#-]+$/i.test(value) &&
      value.length < 40
    ) {
      parts.push(`${prop}: ${value}`);
    }
  }
  return parts.join("; ");
}

function attr(name: string, value: string): string {
  return ` ${name}="${value.replace(/"/g, "&quot;")}"`;
}

function readAttr(full: string, name: string): string {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = full.match(re);
  return m?.[1] ?? m?.[2] ?? m?.[3] ?? "";
}

function scrubHrefAttributes(html: string): string {
  return html.replace(
    /\s(href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_full, _attr: string, dq?: string, sq?: string, bare?: string) => {
      const value = dq ?? sq ?? bare ?? "";
      if (!isSafeMerchantHref(value)) return "";
      return attr("href", value);
    },
  );
}

function scrubSrcAttributes(html: string): string {
  return html.replace(
    /\s(src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_full, _attr: string, dq?: string, sq?: string, bare?: string) => {
      const value = dq ?? sq ?? bare ?? "";
      if (!isSafeMerchantImageSrc(value)) return "";
      return attr("src", value);
    },
  );
}

function stripDisallowedTags(html: string): string {
  return html.replace(/<\/?([a-z0-9:-]+)(\s[^>]*)?>/gi, (full, tag: string) => {
    const lower = tag.toLowerCase();
    if (!ALLOWED_RICH_TAGS.test(lower)) return "";
    if (full.startsWith("</")) return `</${lower}>`;
    if (lower === "br") return "<br/>";

    if (lower === "a") {
      const href = readAttr(full, "href");
      if (!href || !isSafeMerchantHref(href)) return "";
      return `<a href="${href.replace(/"/g, "&quot;")}" rel="noopener noreferrer">`;
    }

    if (lower === "img") {
      const src = readAttr(full, "src");
      if (!src || !isSafeMerchantImageSrc(src)) return "";
      const alt = readAttr(full, "alt").slice(0, 200);
      let out = `<img src="${src.replace(/"/g, "&quot;")}" alt="${alt.replace(/"/g, "&quot;")}"`;
      const style = sanitizeInlineStyle(readAttr(full, "style"));
      if (style) out += attr("style", style);
      const width = readAttr(full, "width");
      if (/^\d{1,4}%?$/.test(width)) out += attr("width", width);
      return `${out} />`;
    }

    const style = sanitizeInlineStyle(readAttr(full, "style"));
    let out = `<${lower}`;
    if (style) out += attr("style", style);

    if (lower === "td" || lower === "th") {
      const colspan = readAttr(full, "colspan");
      const rowspan = readAttr(full, "rowspan");
      if (/^\d{1,2}$/.test(colspan)) out += attr("colspan", colspan);
      if (/^\d{1,2}$/.test(rowspan)) out += attr("rowspan", rowspan);
    }

    if (lower === "table") {
      const border = readAttr(full, "border");
      const cellpadding = readAttr(full, "cellpadding");
      const cellspacing = readAttr(full, "cellspacing");
      const width = readAttr(full, "width");
      if (/^\d{1,2}$/.test(border)) out += attr("border", border);
      if (/^\d{1,3}$/.test(cellpadding)) out += attr("cellpadding", cellpadding);
      if (/^\d{1,3}$/.test(cellspacing)) out += attr("cellspacing", cellspacing);
      if (/^\d{1,4}%?$/.test(width)) out += attr("width", width);
    }

    return `${out}>`;
  });
}

/**
 * Allow merchant-authored rich text while stripping active content and unsafe links/images.
 */
export function sanitizeMerchantHtml(html: string): string {
  if (!html) return "";
  let out = html;
  out = out.replace(SCRIPT_BLOCK, "");
  out = out.replace(STYLE_BLOCK, "");
  out = out.replace(FORM_BLOCK, "");
  out = out.replace(IFRAME_BLOCK, "");
  out = out.replace(OBJECT_BLOCK, "");
  out = out.replace(EMBED_BLOCK, "");
  out = out.replace(LINK_TAG, "");
  out = out.replace(META_REFRESH, "");
  out = out.replace(JAVASCRIPT_URI, ' $1="');
  out = out.replace(ON_ATTR, "");
  out = scrubHrefAttributes(out);
  out = scrubSrcAttributes(out);
  out = stripDisallowedTags(out);
  return out;
}

/**
 * Validate HTML source before returning to the visual editor.
 * Rejects switches that would wipe meaningful content via unsupported markup.
 */
export function validateMerchantHtmlSource(
  source: string,
  previousHtml: string,
): { ok: true; html: string } | { ok: false; error: string } {
  const trimmed = (source ?? "").trim();
  if (!trimmed) return { ok: true, html: "" };

  const sanitized = sanitizeMerchantHtml(trimmed);
  const textIn = htmlToPlainText(trimmed);
  const textOut = htmlToPlainText(sanitized);

  if (textIn && !textOut) {
    // Purely hostile or empty-after-strip markup — reject instead of wiping the draft.
    const prevText = htmlToPlainText(previousHtml);
    if (prevText) {
      return {
        ok: false,
        error: "Unsupported or unsafe HTML was blocked. Fix the source and try again.",
      };
    }
  }

  // If sanitizer destroyed most of the author's visible text, keep previous content.
  if (textIn.length > 20 && textOut.length < Math.floor(textIn.length * 0.25)) {
    return {
      ok: false,
      error: "Some HTML is not supported in notification emails. Adjust the source and try again.",
    };
  }

  return { ok: true, html: sanitized };
}

export function htmlToPlainText(html: string): string {
  if (!html) return "";
  let text = html;
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/p>/gi, "\n\n");
  text = text.replace(/<\/div>/gi, "\n");
  text = text.replace(/<\/h[1-6]>/gi, "\n\n");
  text = text.replace(/<\/li>/gi, "\n");
  text = text.replace(/<\/tr>/gi, "\n");
  text = text.replace(/<[^>]+>/g, "");
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** True when HTML uses only the notification RTE / simple legacy tags. */
export function isSimpleEmailRichHtml(html: string): boolean {
  if (!html || !/<\s*[a-z]/i.test(html)) return true;
  const stripped = html.replace(SIMPLE_RICH_TAG_STRIP, "");
  return !/<\s*[a-z]/i.test(stripped);
}

export function isComplexEmailHtml(html: string): boolean {
  if (!/<\s*[a-z]/i.test(html)) return false;
  return !isSimpleEmailRichHtml(html);
}

export function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return Number.isFinite(fallback) ? fallback : min;
  return Math.min(max, Math.max(min, n));
}

const SYSTEM_FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Helvetica,Arial,sans-serif";

export function safeFontFamily(value: string | null | undefined): string {
  const t = (value ?? "").trim();
  if (!t) return SYSTEM_FONT_STACK;
  if (t.length > 120) return SYSTEM_FONT_STACK;
  if (!FONT_FAMILY_ALLOW.test(t)) return SYSTEM_FONT_STACK;
  const lower = t.toLowerCase();
  if (lower.includes("expression") || lower.includes("url(")) return SYSTEM_FONT_STACK;
  return t;
}
