/**
 * Insert missing Form Builder chrome keys into BY_LANG packs.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, "app/lib/form-builder-admin-ui-i18n.ts");
const missing = JSON.parse(
  fs.readFileSync(path.join(root, "scripts/i18n-cache/form-builder-chrome-missing.json"), "utf8"),
);

let src = fs.readFileSync(file, "utf8");
const langs = ["fr", "de", "es", "it", "nl", "pl", "pt"];

function escapeTs(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

for (const lang of langs) {
  const pack = missing[lang];
  if (!pack) throw new Error(`Missing pack ${lang}`);
  const marker = `\n  ${lang}: {`;
  const start = src.indexOf(marker);
  if (start < 0) throw new Error(`Cannot find ${lang} block`);
  const fieldIdx = src.indexOf('\n  "fieldLabels": {', start);
  if (fieldIdx < 0) throw new Error(`Cannot find fieldLabels in ${lang}`);
  const already = Object.keys(pack).filter((k) => {
    const slice = src.slice(start, fieldIdx);
    return new RegExp(`"${k}"\\s*:`).test(slice);
  });
  const toAdd = Object.keys(pack).filter((k) => !already.includes(k));
  if (!toAdd.length) {
    console.log(`${lang}: already complete`);
    continue;
  }
  const insert = toAdd.map((k) => `  "${k}": "${escapeTs(pack[k])}",`).join("\n");
  src = src.slice(0, fieldIdx) + "\n" + insert + src.slice(fieldIdx);
  console.log(`${lang}: added ${toAdd.length} keys`);
}

// Tighten type: require full FormBuilderAdminUiStrings in BY_LANG
src = src.replace(
  /\/\*\* Localized packs may omit newer chrome keys; getFormBuilderAdminUiStrings merges EN fallbacks\. \*\/\r?\ntype FormBuilderAdminUiLocalized = Omit<[\s\S]*?\>;\r?\n\r?\nconst BY_LANG: Record<Lang, FormBuilderAdminUiLocalized> = \{/,
  "const BY_LANG: Record<Lang, FormBuilderAdminUiStrings> = {",
);

fs.writeFileSync(file, src);
console.log("Applied form-builder chrome packs");
