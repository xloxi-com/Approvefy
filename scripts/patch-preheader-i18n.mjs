import fs from "node:fs";

function patchAdmin() {
  const file = "app/lib/admin-ui-i18n.ts";
  const lines = fs.readFileSync(file, "utf8").split(/\n/);
  const map = new Map([
    [842, "  preheader: 'Preheader-Text',"],
    [1276, "  preheader: 'Testo preheader',"],
    [1492, "  preheader: 'Preheadertekst',"],
    [1708, "  preheader: 'Tekst preheadera',"],
  ]);
  for (const [lineNo, text] of map) {
    const i = lineNo - 1;
    if (!/preheader:/.test(lines[i] || "")) {
      console.warn("admin unexpected", lineNo, lines[i]);
      continue;
    }
    lines[i] = text;
    console.log("admin", lineNo);
  }
  fs.writeFileSync(file, lines.join("\n"));
}

function patchEmail() {
  const file = "app/lib/email-customizer-ui-i18n.ts";
  let s = fs.readFileSync(file, "utf8");
  // Find BY_LANG style or inline; replace identical EN Preheader after lang markers.
  const langs = {
    de: "Preheader-Text",
    it: "Testo preheader",
    nl: "Preheadertekst",
    pl: "Tekst preheadera",
  };
  for (const [lang, val] of Object.entries(langs)) {
    const marker = `\n  ${lang}: {`;
    const start = s.indexOf(marker);
    if (start < 0) {
      // maybe quoted keys style
      const alt = s.indexOf(`\n  ${lang}:`);
      if (alt < 0) {
        console.warn("email missing", lang);
        continue;
      }
    }
    const from = start >= 0 ? start : s.indexOf(`\n  ${lang}:`);
    let end = s.length;
    for (const other of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
      if (other === lang) continue;
      const i = s.indexOf(`\n  ${other}:`, from + 1);
      if (i > from && i < end) end = i;
    }
    let block = s.slice(from, end);
    if (!/preheader:\s*['"]Preheader['"]/.test(block) && !/preheader:\s*['"][^'"]*['"]/.test(block)) {
      console.warn("email no preheader", lang);
      continue;
    }
    block = block.replace(/preheader:\s*['"][^'"]*['"]/, `preheader: "${val}"`);
    s = s.slice(0, from) + block + s.slice(end);
    console.log("email", lang);
  }
  fs.writeFileSync(file, s);
}

patchAdmin();
patchEmail();
