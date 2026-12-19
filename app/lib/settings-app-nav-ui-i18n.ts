/**
 * Top-level Admin app nav labels (Home / Customers / Form Builder / Pricing / Settings).
 * Follows merchant default language; independent of storefront customer locale packs.
 */
import { normalizeLangCode } from "./languages";

export type SettingsAppNavUiStrings = {
  home: string;
  customers: string;
  analytics: string;
  formBuilder: string;
  pricing: string;
  settings: string;
};

const EN: SettingsAppNavUiStrings = {
  home: "Home",
  customers: "Customers",
  analytics: "Analytics",
  formBuilder: "Form Builder",
  pricing: "Pricing",
  settings: "Settings",
};

const BY_LANG: Record<string, Partial<SettingsAppNavUiStrings>> = {
  fr: {
    home: "Accueil",
    customers: "Clients",
    analytics: "Analytique",
    formBuilder: "Créateur de formulaires",
    pricing: "Tarifs",
    settings: "Paramètres",
  },
  de: {
    home: "Start",
    customers: "Kunden",
    analytics: "Analysen",
    formBuilder: "Formular-Builder",
    pricing: "Preise",
    settings: "Einstellungen",
  },
  es: {
    home: "Inicio",
    customers: "Clientes",
    analytics: "Analítica",
    formBuilder: "Creador de formularios",
    pricing: "Precios",
    settings: "Ajustes",
  },
  it: {
    home: "Pagina iniziale",
    customers: "Clienti",
    analytics: "Analisi",
    formBuilder: "Creatore moduli",
    pricing: "Prezzi",
    settings: "Impostazioni",
  },
  nl: {
    home: "Startpagina",
    customers: "Klanten",
    analytics: "Analyses",
    formBuilder: "Formulierbouwer",
    pricing: "Prijzen",
    settings: "Instellingen",
  },
  pl: {
    home: "Start",
    customers: "Klienci",
    analytics: "Analityka",
    formBuilder: "Kreator formularzy",
    pricing: "Cennik",
    settings: "Ustawienia",
  },
  pt: {
    home: "Início",
    customers: "Clientes",
    analytics: "Análises",
    formBuilder: "Criador de formulários",
    pricing: "Preços",
    settings: "Definições",
  },
};

export function getSettingsAppNavUiStrings(lang: string): SettingsAppNavUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code] || {}) };
}
