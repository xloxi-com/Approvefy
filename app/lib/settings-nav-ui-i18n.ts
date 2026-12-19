/**
 * Admin Settings sidebar / mobile nav labels.
 * Independent of storefront customer language packs; follows merchant default language.
 */
import { normalizeLangCode } from "./languages";

export type SettingsNavUiStrings = {
  store: string;
  checkoutProtection: string;
  language: string;
  approval: string;
  email: string;
  legal: string;
  emailSmtp: string;
  emailTemplates: string;
  smtp: string;
  templates: string;
  notifications: string;
  branding: string;
  delivery: string;
  emailNotifications: string;
  emailBranding: string;
  emailDelivery: string;
};

const EN: SettingsNavUiStrings = {
  store: "Store",
  checkoutProtection: "Checkout Protection",
  language: "Language",
  approval: "Approval",
  email: "Email",
  legal: "Legal",
  emailSmtp: "Email · SMTP",
  emailTemplates: "Email · Templates",
  smtp: "SMTP",
  templates: "Templates",
  notifications: "Notifications",
  branding: "Branding",
  delivery: "Delivery",
  emailNotifications: "Email · Notifications",
  emailBranding: "Email · Branding",
  emailDelivery: "Email · Delivery",
};

const BY_LANG: Record<string, Partial<SettingsNavUiStrings>> = {
  fr: {
    store: "Boutique",
    checkoutProtection: "Protection du paiement",
    language: "Langue",
    approval: "Approbation",
    email: "E-mail",
    emailSmtp: "E-mail · SMTP",
    emailTemplates: "E-mail · Modèles",
    smtp: "SMTP",
    templates: "Modèles",
    notifications: "Alertes",
    branding: "Image de marque",
    delivery: "Envoi",
    emailNotifications: "E-mail · Notifications",
    emailBranding: "E-mail · Image de marque",
    emailDelivery: "E-mail · Envoi",
  },
  de: {
    store: "Shop",
    checkoutProtection: "Checkout-Schutz",
    language: "Sprache",
    approval: "Freigabe",
    email: "E-Mail",
    emailSmtp: "E-Mail · SMTP",
    emailTemplates: "E-Mail · Vorlagen",
    smtp: "SMTP",
    templates: "Vorlagen",
    notifications: "Benachrichtigungen",
    branding: "Markenauftritt",
    delivery: "Versand",
    emailNotifications: "E-Mail · Benachrichtigungen",
    emailBranding: "E-Mail · Markenauftritt",
    emailDelivery: "E-Mail · Versand",
  },
  es: {
    store: "Tienda",
    checkoutProtection: "Protección de pago",
    language: "Idioma",
    approval: "Aprobación",
    email: "Correo",
    emailSmtp: "Correo · SMTP",
    emailTemplates: "Correo · Plantillas",
    smtp: "SMTP",
    templates: "Plantillas",
    notifications: "Avisos",
    branding: "Marca",
    delivery: "Envío",
    emailNotifications: "Correo · Avisos",
    emailBranding: "Correo · Marca",
    emailDelivery: "Correo · Envío",
  },
  it: {
    store: "Negozio",
    checkoutProtection: "Protezione checkout",
    language: "Lingua",
    approval: "Approvazione",
    email: "Email",
    emailSmtp: "E-mail SMTP",
    emailTemplates: "Email · Modelli",
    smtp: "SMTP",
    templates: "Modelli",
    notifications: "Notifiche",
    branding: "Marchio",
    delivery: "Invio",
    emailNotifications: "Email · Notifiche",
    emailBranding: "Email · Marchio",
    emailDelivery: "Email · Invio",
  },
  nl: {
    store: "Winkel",
    checkoutProtection: "Checkoutbescherming",
    language: "Taal",
    approval: "Goedkeuring",
    email: "E-mail",
    emailSmtp: "E-mail · SMTP",
    emailTemplates: "E-mail · Sjablonen",
    smtp: "SMTP",
    templates: "Sjablonen",
    notifications: "Meldingen",
    branding: "Huisstijl",
    delivery: "Verzending",
    emailNotifications: "E-mail · Meldingen",
    emailBranding: "E-mail · Huisstijl",
    emailDelivery: "E-mail · Verzending",
  },
  pl: {
    store: "Sklep",
    checkoutProtection: "Ochrona kasy",
    language: "Język",
    approval: "Zatwierdzanie",
    email: "E-mail",
    emailSmtp: "E-mail · SMTP",
    emailTemplates: "E-mail · Szablony",
    smtp: "SMTP",
    templates: "Szablony",
    notifications: "Powiadomienia",
    branding: "Marka",
    delivery: "Wysyłka",
    emailNotifications: "E-mail · Powiadomienia",
    emailBranding: "E-mail · Marka",
    emailDelivery: "E-mail · Wysyłka",
  },
  pt: {
    store: "Loja",
    checkoutProtection: "Proteção de checkout",
    language: "Idioma",
    approval: "Aprovação",
    email: "E-mail",
    emailSmtp: "E-mail · SMTP",
    emailTemplates: "E-mail · Modelos",
    smtp: "SMTP",
    templates: "Modelos",
    notifications: "Notificações",
    branding: "Marca",
    delivery: "Envio",
    emailNotifications: "E-mail · Notificações",
    emailBranding: "E-mail · Marca",
    emailDelivery: "E-mail · Envio",
  },
};

export function getSettingsNavUiStrings(lang: string): SettingsNavUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code] || {}) };
}
