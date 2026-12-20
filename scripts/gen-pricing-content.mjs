import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

const en = {
  basicTagline: "Start small — 1 form, 30 customers/month.",
  standardTagline: "No limits — full builder, emails & manual approval.",
  premiumTagline: "For bigger stores — languages, uploads & priority help.",
  basicCta: "Subscribe — Basic",
  standardCta: "Subscribe — Standard",
  premiumCta: "Subscribe — Premium",
  basicFeatures: [
    "1 registration form",
    "30 customers/month",
    "B2B registration",
    "Customer approval",
    "Storefront widget",
    "Guest checkout guard",
  ],
  standardFeatures: [
    "Unlimited forms",
    "Unlimited customers",
    "Multi-step forms",
    "Custom form design",
    "Custom approval emails",
    "Customer tags",
  ],
  premiumFeatures: [
    "Everything in Standard",
    "File upload fields",
    "Download customer files",
    "Custom language codes",
    "Priority support",
    "Early feature access",
  ],
  compare: [
    "7-day free trial",
    "30 customers/month (Basic only)",
    "Storefront registration widget",
    "Registration forms (1 on Basic)",
    "Wholesale form",
    "Multi-step form",
    "B2B company form",
    "Limited field types",
    "Advanced fields (date, dropdown…)",
    "File upload",
    "Custom form design & CSS",
    "Form templates",
    "Auto approval",
    "Manual approval",
    "Shopify customer tags",
    "Multiple languages",
    "Custom manual languages",
    "Custom emails (SMTP)",
    "Resend approval email",
    "Setup guide & analytics",
    "Customer search & filters",
    "CSV export",
    "Guest checkout guard",
    "Webhooks & GDPR requests",
    "Priority support",
    "Early access to new features",
  ],
};

const fr = {
  ...en,
  basicTagline: "Démarrez — 1 formulaire, 30 clients/mois.",
  standardTagline: "Sans limites — builder complet, e-mails et approbation manuelle.",
  premiumTagline: "Grands magasins — langues, uploads et aide prioritaire.",
  basicCta: "S’abonner — Basic",
  standardCta: "S’abonner — Standard",
  premiumCta: "S’abonner — Premium",
  basicFeatures: [
    "1 formulaire d'inscription",
    "30 clients/mois",
    "Inscription B2B",
    "Approbation des clients",
    "Widget vitrine",
    "Protection paiement invité",
  ],
  standardFeatures: [
    "Formulaires illimités",
    "Clients illimités",
    "Formulaires multi-étapes",
    "Design de formulaire personnalisé",
    "E-mails d'approbation personnalisés",
    "Balises clients",
  ],
  premiumFeatures: [
    "Tout Standard",
    "Champs de téléversement",
    "Télécharger les fichiers clients",
    "Codes de langue personnalisés",
    "Support prioritaire",
    "Accès anticipé aux nouveautés",
  ],
  compare: [
    "Essai gratuit de 7 jours",
    "30 clients/mois (Basic uniquement)",
    "Widget d'inscription vitrine",
    "Formulaires d'inscription (1 sur Basic)",
    "Formulaire grossiste",
    "Formulaire multi-étapes",
    "Formulaire entreprise B2B",
    "Types de champs limités",
    "Champs avancés (date, liste…)",
    "Téléversement de fichiers",
    "Design personnalisé et CSS",
    "Modèles de formulaire",
    "Approbation automatique",
    "Approbation manuelle",
    "Balises clients Shopify",
    "Plusieurs langues",
    "Langues manuelles personnalisées",
    "E-mails personnalisés (SMTP)",
    "Renvoyer l'e-mail d'approbation",
    "Guide et analyses",
    "Recherche et filtres clients",
    "Export CSV",
    "Protection paiement invité",
    "Webhooks et demandes RGPD",
    "Support prioritaire",
    "Accès anticipé aux nouveautés",
  ],
};

const de = {
  ...en,
  basicTagline: "Klein starten — 1 Formular, 30 Kunden/Monat.",
  standardTagline: "Keine Limits — voller Builder, E-Mails und manuelle Freigabe.",
  premiumTagline: "Große Shops — Sprachen, Uploads und Priority-Support.",
  basicCta: "Abonnieren — Basic",
  standardCta: "Abonnieren — Standard",
  premiumCta: "Abonnieren — Premium",
  basicFeatures: [
    "1 Registrierungsformular",
    "30 Kunden/Monat",
    "B2B-Registrierung",
    "Kundenfreigabe",
    "Storefront-Widget",
    "Gast-Checkout-Schutz",
  ],
  standardFeatures: [
    "Unbegrenzte Formulare",
    "Unbegrenzte Kunden",
    "Mehrstufige Formulare",
    "Individuelles Formulardesign",
    "Individuelle Freigabe-E-Mails",
    "Kunden-Tags",
  ],
  premiumFeatures: [
    "Alles in Standard",
    "Datei-Upload-Felder",
    "Kundendateien herunterladen",
    "Eigene Sprachcodes",
    "Priority-Support",
    "Früher Zugang zu Funktionen",
  ],
  compare: fr.compare.map((_, i) =>
    [
      "7 Tage kostenlos testen",
      "30 Kunden/Monat (nur Basic)",
      "Storefront-Registrierungs-Widget",
      "Registrierungsformulare (1 bei Basic)",
      "Großhandelsformular",
      "Mehrstufiges Formular",
      "B2B-Unternehmensformular",
      "Eingeschränkte Feldtypen",
      "Erweiterte Felder (Datum, Dropdown…)",
      "Datei-Upload",
      "Individuelles Formular-Design & CSS",
      "Formularvorlagen",
      "Automatische Freigabe",
      "Manuelle Freigabe",
      "Shopify-Kunden-Tags",
      "Mehrere Sprachen",
      "Benutzerdefinierte Sprachcodes",
      "Benutzerdefinierte E-Mails (SMTP)",
      "Freigabe-E-Mail erneut senden",
      "Setup-Anleitung & Analysen",
      "Kundensuche & Filter",
      "CSV-Export",
      "Gast-Checkout-Schutz",
      "Webhooks & DSGVO-Anfragen",
      "Priority-Support",
      "Früher Zugang zu neuen Funktionen",
    ][i],
  ),
};

const es = {
  ...en,
  basicTagline: "Empiece pequeño — 1 formulario, 30 clientes/mes.",
  standardTagline: "Sin límites — constructor completo, correos y aprobación manual.",
  premiumTagline: "Tiendas grandes — idiomas, cargas y ayuda prioritaria.",
  basicCta: "Suscribirse — Basic",
  standardCta: "Suscribirse — Standard",
  premiumCta: "Suscribirse — Premium",
  basicFeatures: [
    "1 formulario de registro",
    "30 clientes/mes",
    "Registro B2B",
    "Aprobación de clientes",
    "Widget de la tienda",
    "Protección de pago como invitado",
  ],
  standardFeatures: [
    "Formularios ilimitados",
    "Clientes ilimitados",
    "Formularios multipaso",
    "Diseño de formulario personalizado",
    "Correos de aprobación personalizados",
    "Etiquetas de cliente",
  ],
  premiumFeatures: [
    "Todo lo incluido en Standard",
    "Campos de carga de archivos",
    "Descargar archivos de clientes",
    "Códigos de idioma personalizados",
    "Soporte prioritario",
    "Acceso anticipado a novedades",
  ],
  compare: [
    "Prueba gratis de 7 días",
    "30 clientes/mes (solo Basic)",
    "Widget de registro en la tienda",
    "Formularios de registro (1 en Basic)",
    "Formulario mayorista",
    "Formulario de varios pasos",
    "Formulario B2B de empresa",
    "Tipos de campo limitados",
    "Campos avanzados (fecha, desplegable…)",
    "Carga de archivos",
    "Diseño personalizado y CSS",
    "Plantillas de formulario",
    "Aprobación automática",
    "Aprobación manual",
    "Etiquetas de cliente Shopify",
    "Varios idiomas",
    "Idiomas manuales personalizados",
    "Correos personalizados (SMTP)",
    "Reenviar correo de aprobación",
    "Guía de configuración y analíticas",
    "Búsqueda y filtros de clientes",
    "Exportación CSV",
    "Protección de pago como invitado",
    "Webhooks y solicitudes RGPD",
    "Soporte prioritario",
    "Acceso anticipado a novedades",
  ],
};

const it = {
  ...en,
  basicTagline: "Inizia in piccolo — 1 modulo, 30 clienti/mese.",
  standardTagline: "Senza limiti — builder completo, email e approvazione manuale.",
  premiumTagline: "Negozi grandi — lingue, upload e supporto prioritario.",
  basicCta: "Abbonati — Basic",
  standardCta: "Abbonati — Standard",
  premiumCta: "Abbonati — Premium",
  basicFeatures: [
    "1 modulo di registrazione",
    "30 clienti/mese",
    "Registrazione B2B",
    "Approvazione clienti",
    "Widget vetrina",
    "Protezione checkout ospiti",
  ],
  standardFeatures: [
    "Moduli illimitati",
    "Clienti illimitati",
    "Moduli multi-step",
    "Design modulo personalizzato",
    "Email di approvazione personalizzate",
    "Tag clienti",
  ],
  premiumFeatures: [
    "Tutto ciò che è in Standard",
    "Campi upload file",
    "Scarica file dei clienti",
    "Codici lingua personalizzati",
    "Supporto prioritario",
    "Accesso anticipato alle novità",
  ],
  compare: [
    "Prova gratuita di 7 giorni",
    "30 clienti/mese (solo Basic)",
    "Widget di registrazione vetrina",
    "Moduli di registrazione (1 su Basic)",
    "Modulo grossista",
    "Modulo multi-step",
    "Modulo azienda B2B",
    "Tipi di campo limitati",
    "Campi avanzati (data, elenco…)",
    "Upload file",
    "Design modulo personalizzato e CSS",
    "Modelli modulo",
    "Approvazione automatica",
    "Approvazione manuale",
    "Tag clienti Shopify",
    "Più lingue",
    "Lingue manuali personalizzate",
    "Email personalizzate (SMTP)",
    "Reinvia email di approvazione",
    "Guida configurazione e analisi",
    "Ricerca e filtri clienti",
    "Export CSV",
    "Protezione checkout ospiti",
    "Webhook e richieste GDPR",
    "Supporto prioritario",
    "Accesso anticipato alle novità",
  ],
};

const nl = {
  ...en,
  basicTagline: "Klein beginnen — 1 formulier, 30 klanten/maand.",
  standardTagline: "Geen limieten — volledige builder, e-mails en handmatige goedkeuring.",
  premiumTagline: "Grotere winkels — talen, uploads en prioriteitshelp.",
  basicCta: "Abonneren — Basic",
  standardCta: "Abonneren — Standard",
  premiumCta: "Abonneren — Premium",
  basicFeatures: [
    "1 registratieformulier",
    "30 klanten/maand",
    "B2B-registratie",
    "Klantgoedkeuring",
    "Winkelwidget",
    "Gast-checkoutbeveiliging",
  ],
  standardFeatures: [
    "Onbeperkte formulieren",
    "Onbeperkte klanten",
    "Multi-step formulieren",
    "Aangepast formulierontwerp",
    "Aangepaste goedkeuringsmails",
    "Klanttags",
  ],
  premiumFeatures: [
    "Alles in Standard",
    "Bestandsuploadvelden",
    "Klantbestanden downloaden",
    "Aangepaste taalcodes",
    "Prioriteitsondersteuning",
    "Vroege toegang tot functies",
  ],
  compare: [
    "7 dagen gratis proberen",
    "30 klanten/maand (alleen Basic)",
    "Registratiewidget winkel",
    "Registratieformulieren (1 op Basic)",
    "Groothandelsformulier",
    "Multi-step formulier",
    "B2B-bedrijfsformulier",
    "Beperkte veldtypen",
    "Geavanceerde velden (datum, dropdown…)",
    "Bestandsupload",
    "Aangepast formulierontwerp en CSS",
    "Formuliersjablonen",
    "Automatische goedkeuring",
    "Handmatige goedkeuring",
    "Shopify-klanttags",
    "Meerdere talen",
    "Aangepaste handmatige talen",
    "Aangepaste e-mails (SMTP)",
    "Goedkeuringsmail opnieuw verzenden",
    "Installatiegids en analyses",
    "Klantzoekopdracht en filters",
    "CSV-export",
    "Gast-checkoutbeveiliging",
    "Webhooks en GDPR-verzoeken",
    "Prioriteitsondersteuning",
    "Vroege toegang tot nieuwe functies",
  ],
};

const pl = {
  ...en,
  basicTagline: "Na start — 1 formularz, 30 klientów/mies.",
  standardTagline: "Bez limitów — pełny kreator, e-maile i ręczna akceptacja.",
  premiumTagline: "Większe sklepy — języki, uploady i priorytetowe wsparcie.",
  basicCta: "Subskrybuj — Basic",
  standardCta: "Subskrybuj — Standard",
  premiumCta: "Subskrybuj — Premium",
  basicFeatures: [
    "1 formularz rejestracji",
    "30 klientów/mies.",
    "Rejestracja B2B",
    "Akceptacja klientów",
    "Widżet sklepu",
    "Ochrona checkoutu gości",
  ],
  standardFeatures: [
    "Nieograniczone formularze",
    "Nieograniczeni klienci",
    "Formularze wieloetapowe",
    "Własny wygląd formularza",
    "Własne e-maile akceptacji",
    "Tagi klientów",
  ],
  premiumFeatures: [
    "Wszystko ze Standard",
    "Pola przesyłania plików",
    "Pobieranie plików klientów",
    "Własne kody językowe",
    "Priorytetowe wsparcie",
    "Wczesny dostęp do funkcji",
  ],
  compare: [
    "7-dniowy bezpłatny okres próbny",
    "30 klientów/mies. (tylko Basic)",
    "Widżet rejestracji w sklepie",
    "Formularze rejestracji (1 w Basic)",
    "Formularz hurtowy",
    "Formularz wieloetapowy",
    "Formularz firmy B2B",
    "Ograniczone typy pól",
    "Zaawansowane pola (data, lista…)",
    "Przesyłanie plików",
    "Własny wygląd formularza i CSS",
    "Szablony formularzy",
    "Automatyczna akceptacja",
    "Ręczna akceptacja",
    "Tagi klientów Shopify",
    "Wiele języków",
    "Własne języki ręczne",
    "Własne e-maile (SMTP)",
    "Wyślij ponownie e-mail akceptacji",
    "Przewodnik konfiguracji i analityka",
    "Wyszukiwanie i filtry klientów",
    "Eksport CSV",
    "Ochrona checkoutu gości",
    "Webhooki i żądania RODO",
    "Priorytetowe wsparcie",
    "Wczesny dostęp do nowych funkcji",
  ],
};

const pt = {
  ...en,
  basicTagline: "Comece pequeno — 1 formulário, 30 clientes/mês.",
  standardTagline: "Sem limites — builder completo, e-mails e aprovação manual.",
  premiumTagline: "Lojas maiores — idiomas, uploads e ajuda prioritária.",
  basicCta: "Subscrever — Basic",
  standardCta: "Subscrever — Standard",
  premiumCta: "Subscrever — Premium",
  basicFeatures: [
    "1 formulário de registo",
    "30 clientes/mês",
    "Registo B2B",
    "Aprovação de clientes",
    "Widget da loja",
    "Proteção de checkout de convidados",
  ],
  standardFeatures: [
    "Formulários ilimitados",
    "Clientes ilimitados",
    "Formulários multi-etapa",
    "Design de formulário personalizado",
    "E-mails de aprovação personalizados",
    "Etiquetas de cliente",
  ],
  premiumFeatures: [
    "Tudo no Standard",
    "Campos de carregamento de ficheiros",
    "Transferir ficheiros dos clientes",
    "Códigos de idioma personalizados",
    "Suporte prioritário",
    "Acesso antecipado a novidades",
  ],
  compare: [
    "Teste gratuito de 7 dias",
    "30 clientes/mês (apenas Basic)",
    "Widget de registo na loja",
    "Formulários de registo (1 no Basic)",
    "Formulário grossista",
    "Formulário multi-etapa",
    "Formulário de empresa B2B",
    "Tipos de campo limitados",
    "Campos avançados (data, lista…)",
    "Carregamento de ficheiros",
    "Design de formulário personalizado e CSS",
    "Modelos de formulário",
    "Aprovação automática",
    "Aprovação manual",
    "Etiquetas de cliente Shopify",
    "Vários idiomas",
    "Idiomas manuais personalizados",
    "E-mails personalizados (SMTP)",
    "Reenviar e-mail de aprovação",
    "Guia de configuração e análises",
    "Pesquisa e filtros de clientes",
    "Exportação CSV",
    "Proteção de checkout de convidados",
    "Webhooks e pedidos RGPD",
    "Suporte prioritário",
    "Acesso antecipado a novidades",
  ],
};

const byLang = { fr, de, es, it, nl, pl, pt };

const out = `import type { PricingCompareRow, PricingTier, PricingTierId } from "./pricing-tiers";
import { PRICING_COMPARE_ROWS, PRICING_TIERS } from "./pricing-tiers";
import { normalizeLangCode } from "./languages";
import { getPricingUiStrings, localizedTierBadge, localizedTierPeriodNote } from "./pricing-ui-i18n";

type Lang = ${LANGS.map((l) => `"${l}"`).join(" | ")};

type PricingContentPack = {
  basicTagline: string;
  standardTagline: string;
  premiumTagline: string;
  basicCta: string;
  standardCta: string;
  premiumCta: string;
  basicFeatures: string[];
  standardFeatures: string[];
  premiumFeatures: string[];
  compare: string[];
};

const EN: PricingContentPack = ${JSON.stringify(en, null, 2)};

const BY_LANG: Record<Lang, PricingContentPack> = {
${LANGS.map((l) => `  ${l}: ${JSON.stringify(byLang[l], null, 2)},`).join("\n")}
};

function packFor(lang: string): PricingContentPack {
  const code = normalizeLangCode(lang) || "en";
  if (code === "en") return EN;
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function getLocalizedPricingTiers(lang: string): PricingTier[] {
  const pack = packFor(lang);
  const ui = getPricingUiStrings(lang);
  const taglines: Record<PricingTierId, string> = {
    basic: pack.basicTagline,
    standard: pack.standardTagline,
    premium: pack.premiumTagline,
  };
  const features: Record<PricingTierId, string[]> = {
    basic: pack.basicFeatures,
    standard: pack.standardFeatures,
    premium: pack.premiumFeatures,
  };
  const ctas: Record<PricingTierId, string> = {
    basic: pack.basicCta,
    standard: pack.standardCta,
    premium: pack.premiumCta,
  };
  return PRICING_TIERS.map((tier) => ({
    ...tier,
    tagline: taglines[tier.id],
    features: features[tier.id],
    ctaLabel: ctas[tier.id],
    periodNote: localizedTierPeriodNote(tier, ui),
    badge: localizedTierBadge(tier.badge, ui),
  }));
}

export function getLocalizedPricingCompareRows(lang: string): PricingCompareRow[] {
  const pack = packFor(lang);
  return PRICING_COMPARE_ROWS.map((row, index) => ({
    ...row,
    feature: pack.compare[index] ?? row.feature,
  }));
}
`;

fs.writeFileSync(path.join(root, "app/lib/pricing-tier-content-i18n.ts"), out, "utf8");
console.log("pricing content langs:", LANGS.length, "compare rows:", en.compare.length);