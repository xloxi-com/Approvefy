import { normalizeLangCode } from "./languages";

export type SettingsChromeUiStrings = {
  planBasicBanner: string;
  planLanguageLockedBanner: string;
  searchLanguages: string;
};

const EN: SettingsChromeUiStrings = {
  planBasicBanner:
    "Basic includes approval modes, approved customer tag, and multiple storefront languages. SMTP and editable email templates unlock on Standard. Custom manual languages unlock on Premium.",
  planLanguageLockedBanner:
    "Multiple storefront languages and per-language form translations are included on Standard. Basic uses English only.",
  searchLanguages: "Search languages",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, SettingsChromeUiStrings> = {
  fr: {
    planBasicBanner:
      "Basic inclut les modes d’approbation, l’étiquette client approuvé et plusieurs langues vitrine. SMTP et modèles d’e-mail modifiables se débloquent avec Standard. Les langues manuelles personnalisées se débloquent avec Premium.",
    planLanguageLockedBanner:
      "Plusieurs langues vitrine et traductions par langue sont incluses avec Standard. Basic est limité à l'anglais.",
    searchLanguages: "Rechercher des langues",
  },
  de: {
    planBasicBanner:
      "Basic umfasst Freigabemodi, Freigabe-Kunden-Tag und mehrere Shop-Sprachen. SMTP und bearbeitbare E-Mail-Vorlagen werden mit Standard freigeschaltet. Benutzerdefinierte manuelle Sprachen werden mit Premium freigeschaltet.",
    planLanguageLockedBanner:
      "Mehrere Shop-Sprachen und Formularübersetzungen pro Sprache sind in Standard enthalten. Basic nutzt nur Englisch.",
    searchLanguages: "Sprachen suchen",
  },
  es: {
    planBasicBanner:
      "Basic incluye modos de aprobación, etiqueta de cliente aprobado e idiomas de tienda múltiples. SMTP y plantillas de correo editables se desbloquean en Standard. Los idiomas manuales personalizados se desbloquean en Premium.",
    planLanguageLockedBanner:
      "Varios idiomas de tienda y traducciones de formulario por idioma están incluidos en Standard. Basic usa solo inglés.",
    searchLanguages: "Buscar idiomas",
  },
  it: {
    planBasicBanner:
      "Basic include modalità di approvazione, tag cliente approvato e più lingue del negozio. SMTP e modelli e-mail modificabili si sbloccano con Standard. Le lingue manuali personalizzate si sbloccano con Premium.",
    planLanguageLockedBanner:
      "Più lingue del negozio e traduzioni del modulo per lingua sono incluse in Standard. Basic usa solo l’inglese.",
    searchLanguages: "Cerca lingue",
  },
  nl: {
    planBasicBanner:
      "Basic omvat goedkeuringsmodi, goedgekeurde klanttag en meerdere winkeltalen. SMTP en bewerkbare e-mailsjablonen ontgrendelen bij Standard. Aangepaste handmatige talen ontgrendelen bij Premium.",
    planLanguageLockedBanner:
      "Meerdere winkeltalen en formuliervertalingen per taal zijn inbegrepen bij Standard. Basic gebruikt alleen Engels.",
    searchLanguages: "Talen zoeken",
  },
  pl: {
    planBasicBanner:
      "Basic obejmuje tryby zatwierdzania, tag zatwierdzonego klienta i wiele języków witryny. SMTP i edytowalne szablony e-mail odblokowują się w Standard. Niestandardowe języki ręczne odblokowują się w Premium.",
    planLanguageLockedBanner:
      "Wiele języków witryny i tłumaczenia formularza per język są zawarte w Standard. Basic używa tylko angielskiego.",
    searchLanguages: "Szukaj języków",
  },
  pt: {
    planBasicBanner:
      "Basic inclui modos de aprovação, etiqueta de cliente aprovado e vários idiomas da loja. SMTP e modelos de e-mail editáveis desbloqueiam no Standard. Idiomas manuais personalizados desbloqueiam no Premium.",
    planLanguageLockedBanner:
      "Vários idiomas da loja e traduções de formulário por idioma estão incluídos no Standard. Basic usa apenas inglês.",
    searchLanguages: "Pesquisar idiomas",
  },
};

export function getSettingsChromeUiStrings(lang: string): SettingsChromeUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}
