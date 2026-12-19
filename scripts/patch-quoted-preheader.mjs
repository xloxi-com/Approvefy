import fs from "node:fs";

function patchQuoted(file, langVals) {
  let s = fs.readFileSync(file, "utf8");
  for (const [lang, val] of Object.entries(langVals)) {
    const marker = `\n  ${lang}: {`;
    const start = s.indexOf(marker);
    if (start < 0) {
      console.warn("missing", lang, file);
      continue;
    }
    let end = s.length;
    for (const other of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
      if (other === lang) continue;
      const i = s.indexOf(`\n  ${other}: {`, start + 1);
      if (i > start && i < end) end = i;
    }
    const close = s.indexOf("\n};", start);
    if (close > start && close < end) end = close;
    let block = s.slice(start, end);
    if (!/"preheader"\s*:/.test(block)) {
      console.warn("no preheader", lang);
      continue;
    }
    block = block.replace(/"preheader"\s*:\s*"[^"]*"/, `"preheader": "${val}"`);
    s = s.slice(0, start) + block + s.slice(end);
    console.log("ok", file, lang);
  }
  fs.writeFileSync(file, s);
}

patchQuoted("app/lib/email-customizer-ui-i18n.ts", {
  de: "Preheader-Text",
  it: "Testo preheader",
  nl: "Preheadertekst",
  pl: "Tekst preheadera",
});

// Inspect template identical keys via getter
import { loadTsModule } from "../tests/lib/load-ts.mjs";
const m = await loadTsModule("app/lib/registration-form-template-ui-i18n.ts");
const en = m.getTemplateGalleryUiStrings("en");
for (const lang of ["de", "it", "nl"]) {
  const loc = m.getTemplateGalleryUiStrings(lang);
  const same = Object.keys(en).filter((k) => typeof en[k] === "string" && loc[k] === en[k] && en[k].length > 2);
  console.log(lang, same.map((k) => `${k}=${en[k]}`).join(" | "));
}
