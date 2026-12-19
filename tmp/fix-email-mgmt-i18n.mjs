import fs from "node:fs";

const path = "app/lib/email-management-ui-i18n.ts";
let src = fs.readFileSync(path, "utf8");

// Remove duplicated misplaced blocks inside es and pt.
src = src.replace(
  /footerFromBranding: "El pie de página proviene de la marca del correo\.",\n  customDestination: "Benutzerdefiniertes Button-Ziel",\n  resetDestination: "Standardziel verwenden",\n  destinationHint: "Der Anmeldelink wird für Genehmigungs-E-Mails automatisch gesetzt\.",\n  customFooter: "Benutzerdefinierte Fußzeile für diese E-Mail",\n  resetFooter: "Marken-Fußzeile verwenden",\n  footerFromBranding: "Die Fußzeile stammt aus der E-Mail-Markeneinstellung\.",\n/,
  `footerFromBranding: "El pie de página proviene de la marca del correo.",\n`,
);

src = src.replace(
  /footerFromBranding: "O rodapé vem da marca do e-mail\.",\n  customDestination: "Niestandardowy cel przycisku",\n  resetDestination: "Użyj domyślnego celu",\n  destinationHint: "Link logowania jest ustawiany automatycznie dla wiadomości o zatwierdzeniu\.",\n  customFooter: "Niestandardowa stopka tej wiadomości",\n  resetFooter: "Użyj stopki marki",\n  footerFromBranding: "Stopka pochodzi z ustawień marki e-mail\.",\n/,
  `footerFromBranding: "O rodapé vem da marca do e-mail.",\n`,
);

const blocks = {
  de: `    customDestination: "Benutzerdefiniertes Button-Ziel",
    resetDestination: "Standardziel verwenden",
    destinationHint: "Der Anmeldelink wird für Genehmigungs-E-Mails automatisch gesetzt.",
    customFooter: "Benutzerdefinierte Fußzeile für diese E-Mail",
    resetFooter: "Marken-Fußzeile verwenden",
    footerFromBranding: "Die Fußzeile stammt aus der E-Mail-Markeneinstellung.",
`,
  pl: `    customDestination: "Niestandardowy cel przycisku",
    resetDestination: "Użyj domyślnego celu",
    destinationHint: "Link logowania jest ustawiany automatycznie dla wiadomości o zatwierdzeniu.",
    customFooter: "Niestandardowa stopka tej wiadomości",
    resetFooter: "Użyj stopki marki",
    footerFromBranding: "Stopka pochodzi z ustawień marki e-mail.",
`,
};

for (const [lang, block] of Object.entries(blocks)) {
  if (src.includes(`${lang}:`) && src.match(new RegExp(`${lang}:[\\s\\S]*?customDestination:`))) {
    continue;
  }
  const re = new RegExp(`(${lang}:\\s*\\{[\\s\\S]*?stockCopyNote:[^,\\n]*,\\n)`);
  if (!re.test(src)) {
    console.error("missing stockCopyNote for", lang);
    process.exit(1);
  }
  src = src.replace(re, (_, a) => a + block);
}

// Normalize indentation for inserted fr/it/nl/es/pt keys (2 spaces -> 4).
src = src.replace(
  /\n  (customDestination|resetDestination|destinationHint|customFooter|resetFooter|footerFromBranding):/g,
  "\n    $1:",
);

fs.writeFileSync(path, src);
console.log("fixed");
