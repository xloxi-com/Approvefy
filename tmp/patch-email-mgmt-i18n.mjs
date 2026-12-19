import fs from "node:fs";

const path = "app/lib/email-management-ui-i18n.ts";
let src = fs.readFileSync(path, "utf8");

const inserts = {
  fr: `  customDestination: "Destination personnalisée du bouton",
  resetDestination: "Utiliser la destination par défaut",
  destinationHint: "Le lien de connexion est défini automatiquement pour les e-mails d'approbation.",
  customFooter: "Pied de page personnalisé pour cet e-mail",
  resetFooter: "Utiliser le pied de page de la marque",
  footerFromBranding: "Le pied de page provient de la section Marque de l'e-mail.",
`,
  de: `  customDestination: "Benutzerdefiniertes Button-Ziel",
  resetDestination: "Standardziel verwenden",
  destinationHint: "Der Anmeldelink wird für Genehmigungs-E-Mails automatisch gesetzt.",
  customFooter: "Benutzerdefinierte Fußzeile für diese E-Mail",
  resetFooter: "Marken-Fußzeile verwenden",
  footerFromBranding: "Die Fußzeile stammt aus der E-Mail-Markeneinstellung.",
`,
  es: `  customDestination: "Destino personalizado del botón",
  resetDestination: "Usar destino predeterminado",
  destinationHint: "El enlace de inicio de sesión se configura automáticamente en los correos de aprobación.",
  customFooter: "Pie de página personalizado para este correo",
  resetFooter: "Usar pie de página de la marca",
  footerFromBranding: "El pie de página proviene de la marca del correo.",
`,
  it: `  customDestination: "Destinazione personalizzata del pulsante",
  resetDestination: "Usa destinazione predefinita",
  destinationHint: "Il link di accesso viene impostato automaticamente per le email di approvazione.",
  customFooter: "Piè di pagina personalizzato per questa email",
  resetFooter: "Usa piè di pagina del brand",
  footerFromBranding: "Il piè di pagina proviene dal branding email.",
`,
  nl: `  customDestination: "Aangepaste knopbestemming",
  resetDestination: "Standaardbestemming gebruiken",
  destinationHint: "De inloglink wordt automatisch ingesteld voor goedkeuringsmails.",
  customFooter: "Aangepaste voettekst voor deze e-mail",
  resetFooter: "Merkvoettekst gebruiken",
  footerFromBranding: "De voettekst komt uit E-mailbranding.",
`,
  pl: `  customDestination: "Niestandardowy cel przycisku",
  resetDestination: "Użyj domyślnego celu",
  destinationHint: "Link logowania jest ustawiany automatycznie dla wiadomości o zatwierdzeniu.",
  customFooter: "Niestandardowa stopka tej wiadomości",
  resetFooter: "Użyj stopki marki",
  footerFromBranding: "Stopka pochodzi z ustawień marki e-mail.",
`,
  pt: `  customDestination: "Destino personalizado do botão",
  resetDestination: "Usar destino predefinido",
  destinationHint: "A ligação de início de sessão é definida automaticamente nos e-mails de aprovação.",
  customFooter: "Rodapé personalizado para este e-mail",
  resetFooter: "Usar rodapé da marca",
  footerFromBranding: "O rodapé vem da marca do e-mail.",
`,
};

for (const [lang, block] of Object.entries(inserts)) {
  const re = new RegExp(`(${lang}:\\s*\\{[\\s\\S]*?stockCopyNote:[^,\\n]*,\\n)`);
  if (!re.test(src)) {
    console.error("miss", lang);
    process.exit(1);
  }
  src = src.replace(re, (_, a) => a + block);
}

fs.writeFileSync(path, src);
console.log("patched");
