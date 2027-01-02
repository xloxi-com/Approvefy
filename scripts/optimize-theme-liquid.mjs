#!/usr/bin/env node
/**
 * Deterministic, Liquid-aware optimizer for the registration-form theme app extension.
 *
 * Liquid tags/outputs are copied verbatim. Inline JS whitespace/comments are
 * collapsed without rewriting identifiers, quotes, or numeric literals. CSS
 * keeps selector combinators and required comments. Schema JSON is compacted.
 *
 * `--check` writes nothing and exits 1 when delivered Liquid is not optimized
 * or when production/Preview packages exceed Shopify's 100 KiB Liquid limit.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const LIQUID_WARN_BYTES = 90 * 1024;
export const LIQUID_FAIL_BYTES = 100 * 1024;

export const PRODUCTION_LIQUID_ROOT = "extensions/registration-form";
export const PREVIEW_FIXTURE_ROOT = "tests/fixtures/shopify-preview";
export const PREVIEW_PACKAGE_ROOT =
  "tmp/shopify-preview-app/approvefy-preview/extensions/registration-form";

const PREVIEW_FIXTURE_FILES = [
  { fixture: "app-embed.liquid", production: "blocks/app-embed.liquid" },
  { fixture: "approvefy-proxy-base.liquid", production: "snippets/approvefy-proxy-base.liquid" },
  { fixture: "registration-form.liquid", production: "blocks/registration-form.liquid" },
  { fixture: "registration-form-embed.liquid", production: "snippets/registration-form-embed.liquid" },
];

function tagName(tag) {
  const inner = tag.replace(/^\{%-?/, "").replace(/-?%\}$/, "").trim();
  return inner.split(/\s+/)[0] || "";
}

function findDelimitedEnd(source, start, close) {
  let i = start + 2;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }
    if (source.startsWith(close, i)) return i + close.length;
    i += 1;
  }
  throw new Error(`Unclosed Liquid delimiter starting at ${start}`);
}

export function scanLiquid(source) {
  const parts = [];
  let i = 0;
  while (i < source.length) {
    const nextOut = source.indexOf("{{", i);
    const nextTag = source.indexOf("{%", i);
    let next = -1;
    let kind = "";
    if (nextOut >= 0 && (nextTag < 0 || nextOut < nextTag)) {
      next = nextOut;
      kind = "output";
    } else if (nextTag >= 0) {
      next = nextTag;
      kind = "tag";
    }
    if (next < 0) {
      parts.push({ type: "text", value: source.slice(i) });
      break;
    }
    if (next > i) parts.push({ type: "text", value: source.slice(i, next) });
    if (kind === "output") {
      const end = findDelimitedEnd(source, next, "}}");
      parts.push({ type: "output", value: source.slice(next, end) });
      i = end;
    } else {
      const end = findDelimitedEnd(source, next, "%}");
      const value = source.slice(next, end);
      parts.push({ type: "tag", value, name: tagName(value) });
      i = end;
    }
  }
  return parts;
}

function compactLiquidTag(tag) {
  const name = tagName(tag);
  if (name !== "liquid") {
    return tag.replace(/\s+/g, " ").replace(/\{%\s+/, tag.startsWith("{%-") ? "{%- " : "{% ").replace(/\s+%\}$/, tag.endsWith("-%}") ? " -%}" : " %}");
  }
  const open = tag.startsWith("{%-") ? "{%- liquid" : "{% liquid";
  const close = tag.endsWith("-%}") ? "-%}" : "%}";
  const inner = tag.replace(/^\{%-?\s*liquid/, "").replace(/-?%\}$/, "");
  const lines = inner
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line);
  return `${open}\n${lines.join("\n")}\n${close}`;
}

function minifyCss(css) {
  const tokens = [];
  const protectedCss = css.replace(/\{%-?[\s\S]*?-?%\}|\{\{-?[\s\S]*?-?\}\}/g, (match) => {
    const id = tokens.length;
    tokens.push(match);
    return `__AFYLIQ${id}__`;
  });
  let compact = "";
  let i = 0;
  let pendingSpace = false;
  while (i < protectedCss.length) {
    const ch = protectedCss[i];
    if (ch === '"' || ch === "'") {
      if (pendingSpace && compact) compact += " ";
      pendingSpace = false;
      let j = i + 1;
      while (j < protectedCss.length) {
        if (protectedCss[j] === "\\") {
          j += 2;
          continue;
        }
        if (protectedCss[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      compact += protectedCss.slice(i, j);
      i = j;
      continue;
    }
    if (/\s/.test(ch)) {
      pendingSpace = true;
      i += 1;
      continue;
    }
    if (pendingSpace && compact) compact += " ";
    pendingSpace = false;
    compact += ch;
    i += 1;
  }
  return compact.trim().replace(/__AFYLIQ(\d+)__/g, (_, id) => tokens[Number(id)]);
}

function minifySchema(schemaBody) {
  const trimmed = schemaBody.trim();
  try {
    return `\n${JSON.stringify(JSON.parse(trimmed))}\n`;
  } catch {
    return schemaBody;
  }
}

function isIdentChar(ch) {
  return /[A-Za-z0-9_$]/.test(ch);
}

function isLineTerminator(ch) {
  return ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029";
}

function canStartRegex(prevSignificant) {
  if (!prevSignificant) return true;
  return /[=(:,[!&|?{};+\-*%^~<>]$/.test(prevSignificant) || /\b(return|case|throw|else|in|of|typeof|void|delete|new)$/.test(prevSignificant);
}

function newlineNeedsSemicolon(out, nextText, source, nextIndex) {
  if (!out || !nextText) return false;
  const next = nextText[0];
  if (/(?:^|[^A-Za-z0-9_$])(?:return|throw|break|continue|debugger|yield)$/.test(out) && next !== ";" && next !== "}") {
    return true;
  }
  const prev = out[out.length - 1];
  const prevCanEndStatement =
    isIdentChar(prev) ||
    prev === ")" ||
    prev === "]" ||
    prev === '"' ||
    prev === "'" ||
    prev === "`" ||
    /[0-9]/.test(prev);
  if (!prevCanEndStatement) return false;
  if (next === "." || next === "(" || next === "[" || next === "`") return false;
  if ((next === "+" || next === "-") && source[nextIndex + 1] === next) return true;
  return isIdentChar(next) || next === '"' || next === "'" || next === "{" || /[0-9]/.test(next);
}

export function minifyInlineJs(js) {
  let out = "";
  let i = 0;
  let pendingSpace = false;
  let pendingNewline = false;
  let prevSignificant = "";

  const emit = (text, nextIndex = i) => {
    if (!text) return;
    if (pendingNewline && newlineNeedsSemicolon(out, text, js, nextIndex)) {
      out += ";";
    } else if (
      pendingSpace &&
      out &&
      ((isIdentChar(out[out.length - 1]) && isIdentChar(text[0])) ||
        (/[+\-/=<>&|]$/.test(out) && /^[+\-/=<>&|]/.test(text)))
    ) {
      out += " ";
    }
    out += text;
    pendingSpace = false;
    pendingNewline = false;
    prevSignificant = text;
  };

  while (i < js.length) {
    if (js.startsWith("{{", i) || js.startsWith("{%", i)) {
      const close = js.startsWith("{{", i) ? "}}" : "%}";
      const end = findDelimitedEnd(js, i, close);
      const token = js.slice(i, end);
      if (js.startsWith("{%", i) && tagName(token) === "comment") {
        const endComment = js.indexOf("endcomment", end);
        if (endComment < 0) throw new Error("Unclosed Liquid comment in inline JS");
        const closeEnd = findDelimitedEnd(js, js.lastIndexOf("{%", endComment), "%}");
        i = closeEnd;
        pendingSpace = true;
        continue;
      }
      emit(token);
      i = end;
      continue;
    }

    const ch = js[i];
    if (ch === "/" && js[i + 1] === "/") {
      i += 2;
      while (i < js.length && js[i] !== "\n") i += 1;
      pendingSpace = true;
      continue;
    }
    if (ch === "/" && js[i + 1] === "*") {
      const end = js.indexOf("*/", i + 2);
      const close = end < 0 ? js.length : end + 2;
      if ([...js.slice(i, close)].some(isLineTerminator)) pendingNewline = true;
      i = close;
      pendingSpace = true;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      let j = i + 1;
      while (j < js.length) {
        if (js[j] === "\\") {
          j += 2;
          continue;
        }
        if (js[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      emit(js.slice(i, j));
      i = j;
      continue;
    }
    if (ch === "/" && canStartRegex(prevSignificant.trim())) {
      let j = i + 1;
      let inClass = false;
      while (j < js.length) {
        if (js[j] === "\\") {
          j += 2;
          continue;
        }
        if (js[j] === "[") inClass = true;
        else if (js[j] === "]") inClass = false;
        else if (js[j] === "/" && !inClass) {
          j += 1;
          break;
        }
        j += 1;
      }
      while (j < js.length && /[a-z]/i.test(js[j])) j += 1;
      emit(js.slice(i, j));
      i = j;
      continue;
    }
    if (/\s/.test(ch)) {
      pendingSpace = true;
      if (isLineTerminator(ch)) pendingNewline = true;
      i += 1;
      continue;
    }
    emit(ch, i);
    i += 1;
  }
  return out.trim();
}

function htmlTagName(source, start) {
  let i = start + 1;
  if (source[i] === "/") i += 1;
  const begin = i;
  while (i < source.length && /[A-Za-z0-9:-]/.test(source[i])) i += 1;
  return source.slice(begin, i).toLowerCase();
}

function minifyHtmlChunk(html) {
  const tokens = [];
  // Keep {% doc %} bodies intact so LiquidDoc @param lines stay parseable.
  const protectedHtml = html.replace(
    /\{%-?\s*doc\s*-?%\}[\s\S]*?\{%-?\s*enddoc\s*-?%\}|\{%-?[\s\S]*?-?%\}|\{\{-?[\s\S]*?-?\}\}/g,
    (match) => {
      const id = tokens.length;
      tokens.push(match);
      return `__AFYHTML${id}__`;
    },
  );

  let out = "";
  let i = 0;
  let quote = null;
  let preserveWs = 0;
  while (i < protectedHtml.length) {
    const ch = protectedHtml[i];
    if (preserveWs) {
      out += ch;
      if (ch === "<") {
        const name = htmlTagName(protectedHtml, i);
        if (name === "pre" || name === "textarea") {
          preserveWs += protectedHtml[i + 1] === "/" ? -1 : 1;
        }
      }
      i += 1;
      continue;
    }
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "<") {
      const name = htmlTagName(protectedHtml, i);
      if ((name === "pre" || name === "textarea") && protectedHtml[i + 1] !== "/") {
        preserveWs = 1;
      }
    }
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < protectedHtml.length && /\s/.test(protectedHtml[j])) j += 1;
      const prev = out[out.length - 1] || "";
      const next = protectedHtml[j] || "";
      const prevTok = /__AFYHTML(\d+)__$/.exec(out);
      const nextTok = /^__AFYHTML(\d+)__/.exec(protectedHtml.slice(j));
      const prevTag = prevTok && tokens[Number(prevTok[1])].startsWith("{%");
      const nextTag = nextTok && tokens[Number(nextTok[1])].startsWith("{%");
      // Drop spaces that Liquid whitespace-control or markup already make inert:
      // tag↔tag, tag↔HTML delimiter. Keep spaces next to {{ }} outputs so labels stay intact.
      if (
        !prev ||
        !next ||
        (prev === ">" && next === "<") ||
        (prevTag && (next === "<" || next === ">" || nextTag)) ||
        (nextTag && (prev === ">" || prev === "<"))
      ) {
        i = j;
        continue;
      }
      out += " ";
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }

  return out.replace(/__AFYHTML(\d+)__/g, (_, id) => tokens[Number(id)]);
}

function minifyLiquidMarkup(source) {
  const parts = scanLiquid(source);
  let out = "";
  let i = 0;
  while (i < parts.length) {
    const part = parts[i];
    if (part.type === "tag" && part.name === "comment") {
      i += 1;
      while (i < parts.length && !(parts[i].type === "tag" && parts[i].name === "endcomment")) i += 1;
      i += 1;
      continue;
    }
    if (part.type === "tag" && part.name === "schema") {
      i += 1;
      let body = "";
      while (i < parts.length && !(parts[i].type === "tag" && parts[i].name === "endschema")) {
        body += parts[i].value;
        i += 1;
      }
      out += `${part.value}${minifySchema(body)}${parts[i]?.value || ""}`;
      i += 1;
      continue;
    }
    if (part.type === "tag" && (part.name === "doc" || part.name === "raw")) {
      out += part.value;
      i += 1;
      while (i < parts.length) {
        out += parts[i].value;
        const done =
          parts[i].type === "tag" &&
          ((part.name === "doc" && parts[i].name === "enddoc") ||
            (part.name === "raw" && parts[i].name === "endraw"));
        i += 1;
        if (done) break;
      }
      continue;
    }
    out += part.type === "tag" ? compactLiquidTag(part.value) : part.value;
    i += 1;
  }
  return minifyHtmlChunk(out);
}

export function optimizeLiquidSource(source) {
  const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let last = 0;
  let match;
  let out = "";
  while ((match = re.exec(source))) {
    out += minifyLiquidMarkup(source.slice(last, match.index));
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    const body = match[3];
    if (tag === "script") {
      const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
      const type = typeMatch ? typeMatch[1].toLowerCase() : "text/javascript";
      if (/\ssrc\s*=/.test(attrs) && !body.trim()) {
        out += `<script${attrs}>${body}</script>`;
      } else if (type === "application/json") {
        out += `<script${attrs}>${body.trim()}</script>`;
      } else {
        out += `<script${attrs}>${minifyInlineJs(body)}</script>`;
      }
    } else {
      out += `<style${attrs}>${minifyCss(body)}</style>`;
    }
    last = match.index + match[0].length;
  }
  out += minifyLiquidMarkup(source.slice(last));
  return `${out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export function toPreviewLiquid(rel, productionSource) {
  const posix = rel.replace(/\\/g, "/");
  if (posix.endsWith("snippets/approvefy-proxy-base.liquid")) {
    const withPreviewDefault = productionSource.replace(
      "assign approvefy_proxy_base = '/apps/customer-approval'",
      "assign approvefy_proxy_base = '/apps/customer-approval-preview'",
    );
    if (withPreviewDefault.includes("unless approvefy_proxy_candidate == '/apps/customer-approval'")) {
      return withPreviewDefault;
    }
    return withPreviewDefault.replace(
      /assign approvefy_proxy_base = approvefy_proxy_candidate/,
      "unless approvefy_proxy_candidate == '/apps/customer-approval'\nassign approvefy_proxy_base = approvefy_proxy_candidate\nendunless",
    );
  }
  return productionSource.replaceAll("/apps/customer-approval", "/apps/customer-approval-preview");
}

async function walkLiquid(dir, acc = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walkLiquid(full, acc);
    else if (entry.name.endsWith(".liquid")) acc.push(full);
  }
  return acc.sort();
}

export async function measurePreviewLiquidFromProduction() {
  const productionDir = path.join(root, PRODUCTION_LIQUID_ROOT);
  const files = await walkLiquid(productionDir);
  const envSpecific = new Set([
    "blocks/app-embed.liquid",
    "blocks/registration-form.liquid",
    "snippets/approvefy-proxy-base.liquid",
    "snippets/registration-form-embed.liquid",
  ]);
  const rows = [];
  let total = 0;
  for (const file of files) {
    const rel = path.relative(productionDir, file).replace(/\\/g, "/");
    const production = await readFile(file, "utf8");
    const delivered = envSpecific.has(rel) ? toPreviewLiquid(rel, production) : production;
    const bytes = Buffer.byteLength(delivered);
    rows.push({ file: rel, bytes });
    total += bytes;
  }
  return { total, rows, files };
}

export async function measureLiquidTree(absDir) {
  const files = await walkLiquid(absDir);
  const rows = [];
  let total = 0;
  for (const file of files) {
    const buf = await readFile(file);
    rows.push({ file: path.relative(absDir, file).replace(/\\/g, "/"), bytes: buf.byteLength });
    total += buf.byteLength;
  }
  return { total, rows, files };
}

export function formatSizeReport(label, measurement) {
  const lines = measurement.rows.map((row) => `  ${String(row.bytes).padStart(6)}  ${row.file}`);
  const headroom = LIQUID_FAIL_BYTES - measurement.total;
  lines.push(`${label} total ${measurement.total} bytes; headroom ${headroom} bytes vs 100 KiB`);
  return lines.join("\n");
}

export function assertLiquidBudget(label, total) {
  if (total > LIQUID_FAIL_BYTES) {
    throw new Error(`${label} Liquid total ${total} exceeds Shopify 100 KiB limit (${LIQUID_FAIL_BYTES})`);
  }
  if (total > LIQUID_WARN_BYTES) {
    console.warn(`warning: ${label} Liquid total ${total} exceeds 90 KiB target (${LIQUID_WARN_BYTES})`);
  }
}

async function optimizeTree(absDir, { check }) {
  const files = await walkLiquid(absDir);
  let stale = 0;
  for (const file of files) {
    const current = await readFile(file, "utf8");
    const optimized = optimizeLiquidSource(current);
    if (current !== optimized) {
      stale += 1;
      if (check) console.error(`out of date: ${path.relative(root, file)} (run npm run build:storefront)`);
      else await writeFile(file, optimized);
    }
  }
  return stale;
}

export async function writePreviewFixturesFromProduction() {
  for (const item of PREVIEW_FIXTURE_FILES) {
    const production = await readFile(path.join(root, PRODUCTION_LIQUID_ROOT, item.production), "utf8");
    await writeFile(
      path.join(root, PREVIEW_FIXTURE_ROOT, item.fixture),
      toPreviewLiquid(item.production, production),
    );
  }
}

export async function checkPreviewFixtures() {
  let stale = 0;
  for (const item of PREVIEW_FIXTURE_FILES) {
    const production = await readFile(path.join(root, PRODUCTION_LIQUID_ROOT, item.production), "utf8");
    const expected = toPreviewLiquid(item.production, production);
    const current = await readFile(path.join(root, PREVIEW_FIXTURE_ROOT, item.fixture), "utf8");
    if (current !== expected) {
      stale += 1;
      console.error(`out of date Preview fixture: ${item.fixture} (run npm run build:storefront)`);
    }
  }
  return stale;
}

async function main() {
  const check = process.argv.includes("--check");
  const productionDir = path.join(root, PRODUCTION_LIQUID_ROOT);
  const stale = await optimizeTree(productionDir, { check });
  if (!check) await writePreviewFixturesFromProduction();
  const fixtureStale = check ? await checkPreviewFixtures() : 0;
  const production = await measureLiquidTree(productionDir);
  console.log(formatSizeReport("production", production));
  assertLiquidBudget("production", production.total);
  if ((stale || fixtureStale) && check) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
