import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, "scripts", "i18n-cache");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

const PACK_FILES = fs
  .readdirSync(cacheDir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.replace(/\.(fr|de|es|it|nl|pl|pt)\.json$/, ""))
  .filter((v, i, a) => a.indexOf(v) === i);

function formatLangBlock(lang, obj) {
  const body = JSON.stringify(obj, null, 2)
    .split("\n")
    .map((line, idx) => (idx === 0 ? line : "  " + line))
    .join("\n");
  return `  ${lang}: ${body}`;
}

function replaceByLang(code, lang, obj) {
  const re = new RegExp(`^  ${lang}:\\s*\\{`, "m");
  const m = code.match(re);
  if (!m) return null;
  const start = code.indexOf(m[0]);
  let depth = 0;
  let i = start + needle.length - 1;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  let end = i;
  if (code[end] === ",") end++;
  const block = formatLangBlock(lang, obj) + ",";
  return code.slice(0, start) + block + code.slice(end);
}

for (const slug of PACK_FILES) {
  const candidates = [
    `app/lib/${slug}.ts`,
  ];
  const fp = candidates.map((c) => path.join(root, c)).find((p) => fs.existsSync(p));
  if (!fp) {
    console.warn("No ts file for", slug);
    continue;
  }
  let code = fs.readFileSync(fp, "utf8");
  for (const lang of LANGS) {
    const cachePath = path.join(cacheDir, `${slug}.${lang}.json`);
    if (!fs.existsSync(cachePath)) continue;
    const obj = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    const next = replaceByLang(code, lang, obj);
    if (next == null) {
      console.warn(`skip ${slug} ${lang} — block not found`);
      continue;
    }
    code = next;
  }
  fs.writeFileSync(fp, code, "utf8");
  console.log("applied", slug);
}