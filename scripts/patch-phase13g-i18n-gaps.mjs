import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

function patchLangBlocks(rel, langPatches) {
  const fp = path.join(root, rel);
  let s = fs.readFileSync(fp, "utf8");
  for (const [lang, vals] of Object.entries(langPatches)) {
    const marker = `\n  ${lang}: {`;
    const start = s.indexOf(marker);
    if (start < 0) {
      console.warn(`skip missing lang ${lang} in ${rel}`);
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
    for (const [k, v] of Object.entries(vals)) {
      const re = new RegExp(`${k}:\\s*"[^"]*"`);
      if (!re.test(block)) {
        console.warn(`${rel} ${lang} missing ${k}`);
        continue;
      }
      block = block.replace(re, `${k}: "${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
    }
    s = s.slice(0, start) + block + s.slice(end);
  }
  fs.writeFileSync(fp, s);
  console.log("patched", rel);
}

patchLangBlocks("app/lib/settings-checkout-ui-i18n.ts", {
  fr: {
    modeStrictB2b: "B2B strict",
    strictBannerHeading: "B2B strict",
    syncLabel: "Synchronisation",
  },
  de: {
    failClosedLabel: "Geschlossen bei Fehler",
    modeStrictB2b: "Strenges B2B",
    strictBannerHeading: "Strenges B2B",
    syncLabel: "Synchronisierung",
    remoteLabel: "Remote-Status",
  },
  es: {
    modeStrictB2b: "B2B estricto",
    strictBannerHeading: "B2B estricto",
    syncLabel: "Sincronización",
  },
  it: {
    failClosedLabel: "Chiusura in caso di errore",
    modeStrictB2b: "B2B rigoroso",
    strictBannerHeading: "B2B rigoroso",
    syncLabel: "Sincronizzazione",
  },
  nl: {
    failClosedLabel: "Sluiten bij fout",
    modeStrictB2b: "Strikt B2B",
    strictBannerHeading: "Strikt B2B",
    syncLabel: "Synchronisatie",
    remoteLabel: "Extern",
  },
  pl: {
    failClosedLabel: "Zamknięcie przy błędzie",
    modeStrictB2b: "Rygorystyczny B2B",
    strictBannerHeading: "Rygorystyczny B2B",
    syncLabel: "Synchronizacja",
  },
  pt: {
    failClosedLabel: "Falhar fechado",
    modeStrictB2b: "B2B rigoroso",
    strictBannerHeading: "B2B rigoroso",
    syncLabel: "Sincronização",
  },
});

patchLangBlocks("app/lib/settings-approval-ui-i18n.ts", {
  fr: { sourceLabel: "Provenance" },
  de: { operatorLabel: "Operatorzeichen" },
  nl: { operatorLabel: "Operatorteken" },
  pl: { operatorLabel: "Operator" },
});

patchLangBlocks("app/lib/admin-ui-i18n.ts", {
  de: { preheader: "Preheader-Text" },
  it: { preheader: "Testo preheader" },
  nl: { preheader: "Preheadertekst" },
  pl: { preheader: "Tekst preheadera" },
});

patchLangBlocks("app/lib/email-customizer-ui-i18n.ts", {
  de: { preheader: "Preheader-Text" },
  it: { preheader: "Testo preheader" },
  nl: { preheader: "Preheadertekst" },
  pl: { preheader: "Tekst preheadera" },
});

patchLangBlocks("app/lib/settings-app-nav-ui-i18n.ts", {
  it: { home: "Pagina iniziale" },
  nl: { home: "Startpagina" },
});

const nav = path.join(root, "app/lib/settings-nav-ui-i18n.ts");
let navSrc = fs.readFileSync(nav, "utf8");
const itStart = navSrc.indexOf("\n  it: {");
const nlStart = navSrc.indexOf("\n  nl: {");
if (itStart >= 0) {
  const end = nlStart > itStart ? nlStart : navSrc.indexOf("\n};", itStart);
  let block = navSrc.slice(itStart, end);
  block = block.replace(/emailSmtp:\s*"[^"]*"/, 'emailSmtp: "E-mail SMTP"');
  navSrc = navSrc.slice(0, itStart) + block + navSrc.slice(end);
  fs.writeFileSync(nav, navSrc);
  console.log("patched settings-nav-ui-i18n.ts");
}

console.log("done");
