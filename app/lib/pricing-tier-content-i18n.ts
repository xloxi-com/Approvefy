import type { PricingCompareRow, PricingTier, PricingTierId } from "./pricing-tiers";
import { PRICING_COMPARE_ROWS, PRICING_TIERS } from "./pricing-tiers";
import { normalizeLangCode } from "./languages";
import { getPricingUiStrings, localizedTierBadge, localizedTierPeriodNote } from "./pricing-ui-i18n";

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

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

const EN: PricingContentPack = {
  "basicTagline": "Start small — 1 form, 30 customers/month.",
  "standardTagline": "No limits — full builder, emails & manual approval.",
  "premiumTagline": "For bigger stores — languages, uploads & priority help.",
  "basicCta": "Subscribe — Basic",
  "standardCta": "Subscribe — Standard",
  "premiumCta": "Subscribe — Premium",
  "basicFeatures": [
    "1 registration form",
    "Limited field types",
    "30 customers per month",
    "B2B company form",
    "Storefront registration widget",
    "Form appearance (templates, colors, fonts)",
    "Auto or manual approval",
    "Approved customer tag",
    "Multiple storefront languages",
    "Setup guide & analytics",
    "Customer list & CSV export",
    "Guest checkout guard"
  ],
  "standardFeatures": [
    "Unlimited forms & customers",
    "All fields except file upload",
    "Multi-step & B2B forms",
    "Form templates & custom design",
    "Auto or manual approval",
    "Multiple storefront languages",
    "Shopify customer tags",
    "Custom approval & rejection emails",
    "Resend approval email"
  ],
  "premiumFeatures": [
    "Everything in Standard",
    "Custom manual language codes",
    "File upload on forms",
    "Download customer uploads",
    "Webhooks & GDPR requests",
    "Priority support & onboarding",
    "Early access to new features"
  ],
  "compare": [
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
    "Early access to new features"
  ]
};

const BY_LANG: Record<Lang, PricingContentPack> = {
  fr: {
  "basicTagline": "Démarrez — 1 formulaire, 30 clients/mois.",
  "standardTagline": "Sans limites — builder complet, e-mails et approbation manuelle.",
  "premiumTagline": "Grands magasins — langues, uploads et aide prioritaire.",
  "basicCta": "S’abonner — Basic",
  "standardCta": "S’abonner — Standard",
  "premiumCta": "S’abonner — Premium",
  "basicFeatures": [
    "1 formulaire d'inscription",
    "Types de champs limités",
    "30 clients par mois",
    "Formulaire entreprise B2B",
    "Widget d'inscription vitrine",
    "Apparence (modèles, couleurs, polices)",
    "Approbation auto ou manuelle",
    "Balise client approuvé",
    "Plusieurs langues vitrine",
    "Guide de configuration et analyses",
    "Liste clients et export CSV",
    "Protection paiement invité"
  ],
  "standardFeatures": [
    "Formulaires et clients illimités",
    "Tous les champs sauf fichier",
    "Formulaires multi-étapes et B2B",
    "Modèles et design personnalisé",
    "Approbation auto ou manuelle",
    "Plusieurs langues vitrine",
    "Balises clients Shopify",
    "E-mails d'approbation et refus",
    "Renvoyer l'e-mail d'approbation"
  ],
  "premiumFeatures": [
    "Tout Standard",
    "Codes de langue manuels",
    "Téléversement de fichiers",
    "Télécharger les fichiers clients",
    "Webhooks et demandes RGPD",
    "Support prioritaire et onboarding",
    "Accès anticipé aux nouveautés"
  ],
  "compare": [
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
    "Accès anticipé aux nouveautés"
  ]
},
  de: {
  "basicTagline": "Klein starten — 1 Formular, 30 Kunden/Monat.",
  "standardTagline": "Keine Limits — voller Builder, E-Mails und manuelle Freigabe.",
  "premiumTagline": "Große Shops — Sprachen, Uploads und Priority-Support.",
  "basicCta": "Abonnieren — Basic",
  "standardCta": "Abonnieren — Standard",
  "premiumCta": "Abonnieren — Premium",
  "basicFeatures": [
    "1 Registrierungsformular",
    "Eingeschränkte Feldtypen",
    "30 Kunden pro Monat",
    "B2B-Unternehmensformular",
    "Storefront-Registrierungs-Widget",
    "Formularaussehen (Vorlagen, Farben, Schriften)",
    "Auto- oder manuelle Freigabe",
    "Freigegebenes Kunden-Tag",
    "Mehrere Storefront-Sprachen",
    "Setup-Anleitung & Analysen",
    "Kundenliste & CSV-Export",
    "Gast-Checkout-Schutz"
  ],
  "standardFeatures": [
    "Unbegrenzte Formulare & Kunden",
    "Alle Felder außer Datei-Upload",
    "Mehrstufige & B2B-Formulare",
    "Formularvorlagen & individuelles Design",
    "Auto- oder manuelle Freigabe",
    "Mehrere Storefront-Sprachen",
    "Shopify-Kunden-Tags",
    "Individuelle Freigabe- & Ablehnungs-E-Mails",
    "Freigabe-E-Mail erneut senden"
  ],
  "premiumFeatures": [
    "Alles in Standard",
    "Eigene manuelle Sprachcodes",
    "Datei-Upload in Formularen",
    "Kunden-Uploads herunterladen",
    "Webhooks & DSGVO-Anfragen",
    "Priority-Support & Onboarding",
    "Früher Zugang zu neuen Funktionen"
  ],
  "compare": [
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
    "Früher Zugang zu neuen Funktionen"
  ]
},
  es: {
  "basicTagline": "Empiece pequeño — 1 formulario, 30 clientes/mes.",
  "standardTagline": "Sin límites — constructor completo, correos y aprobación manual.",
  "premiumTagline": "Tiendas grandes — idiomas, cargas y ayuda prioritaria.",
  "basicCta": "Suscribirse — Basic",
  "standardCta": "Suscribirse — Standard",
  "premiumCta": "Suscribirse — Premium",
  "basicFeatures": [
    "1 formulario de registro",
    "Tipos de campo limitados",
    "30 clientes al mes",
    "Formulario de empresa B2B",
    "Widget de registro en la tienda",
    "Apariencia del formulario (plantillas, colores, fuentes)",
    "Aprobación automática o manual",
    "Etiqueta de cliente aprobado",
    "Varios idiomas en la tienda",
    "Guía de configuración y analíticas",
    "Lista de clientes y exportación CSV",
    "Protección de pago como invitado"
  ],
  "standardFeatures": [
    "Formularios y clientes ilimitados",
    "Todos los campos excepto carga de archivos",
    "Formularios multipaso y B2B",
    "Plantillas y diseño personalizado",
    "Aprobación automática o manual",
    "Varios idiomas en la tienda",
    "Etiquetas de cliente Shopify",
    "Correos personalizados de aprobación y rechazo",
    "Reenviar correo de aprobación"
  ],
  "premiumFeatures": [
    "Todo lo incluido en Standard",
    "Códigos de idioma manuales personalizados",
    "Carga de archivos en formularios",
    "Descargar cargas de clientes",
    "Webhooks y solicitudes RGPD",
    "Soporte prioritario y onboarding",
    "Acceso anticipado a novedades"
  ],
  "compare": [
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
    "Acceso anticipado a novedades"
  ]
},
  it: {
  "basicTagline": "Inizia in piccolo — 1 modulo, 30 clienti/mese.",
  "standardTagline": "Senza limiti — builder completo, email e approvazione manuale.",
  "premiumTagline": "Negozi grandi — lingue, upload e supporto prioritario.",
  "basicCta": "Abbonati — Basic",
  "standardCta": "Abbonati — Standard",
  "premiumCta": "Abbonati — Premium",
  "basicFeatures": [
    "1 modulo di registrazione",
    "Tipi di campo limitati",
    "30 clienti al mese",
    "Modulo azienda B2B",
    "Widget di registrazione vetrina",
    "Aspetto modulo (modelli, colori, font)",
    "Approvazione automatica o manuale",
    "Tag cliente approvato",
    "Più lingue vetrina",
    "Guida configurazione e analisi",
    "Elenco clienti ed export CSV",
    "Protezione checkout ospiti"
  ],
  "standardFeatures": [
    "Moduli e clienti illimitati",
    "Tutti i campi tranne upload file",
    "Moduli multi-step e B2B",
    "Modelli e design personalizzato",
    "Approvazione automatica o manuale",
    "Più lingue vetrina",
    "Tag clienti Shopify",
    "Email approvazione e rifiuto personalizzate",
    "Reinvia email di approvazione"
  ],
  "premiumFeatures": [
    "Tutto ciò che è in Standard",
    "Codici lingua manuali personalizzati",
    "Upload file nei moduli",
    "Scarica upload dei clienti",
    "Webhook e richieste GDPR",
    "Supporto prioritario e onboarding",
    "Accesso anticipato alle novità"
  ],
  "compare": [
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
    "Accesso anticipato alle novità"
  ]
},
  nl: {
  "basicTagline": "Klein beginnen — 1 formulier, 30 klanten/maand.",
  "standardTagline": "Geen limieten — volledige builder, e-mails en handmatige goedkeuring.",
  "premiumTagline": "Grotere winkels — talen, uploads en prioriteitshelp.",
  "basicCta": "Abonneren — Basic",
  "standardCta": "Abonneren — Standard",
  "premiumCta": "Abonneren — Premium",
  "basicFeatures": [
    "1 registratieformulier",
    "Beperkte veldtypen",
    "30 klanten per maand",
    "B2B-bedrijfsformulier",
    "Registratiewidget winkel",
    "Formulieruiterlijk (sjablonen, kleuren, lettertypen)",
    "Auto- of handmatige goedkeuring",
    "Goedgekeurde klanttag",
    "Meerdere winkel talen",
    "Installatiegids en analyses",
    "Klantenlijst en CSV-export",
    "Gast-checkoutbeveiliging"
  ],
  "standardFeatures": [
    "Onbeperkte formulieren en klanten",
    "Alle velden behalve bestandsupload",
    "Multi-step en B2B-formulieren",
    "Sjablonen en aangepast ontwerp",
    "Auto- of handmatige goedkeuring",
    "Meerdere winkel talen",
    "Shopify-klanttags",
    "Aangepaste goedkeurings- en afwijzingsmails",
    "Goedkeuringsmail opnieuw verzenden"
  ],
  "premiumFeatures": [
    "Alles in Standard",
    "Aangepaste handmatige taalcodes",
    "Bestandsupload op formulieren",
    "Klantuploads downloaden",
    "Webhooks en GDPR-verzoeken",
    "Prioriteitsondersteuning en onboarding",
    "Vroege toegang tot nieuwe functies"
  ],
  "compare": [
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
    "Vroege toegang tot nieuwe functies"
  ]
},
  pl: {
  "basicTagline": "Na start — 1 formularz, 30 klientów/mies.",
  "standardTagline": "Bez limitów — pełny kreator, e-maile i ręczna akceptacja.",
  "premiumTagline": "Większe sklepy — języki, uploady i priorytetowe wsparcie.",
  "basicCta": "Subskrybuj — Basic",
  "standardCta": "Subskrybuj — Standard",
  "premiumCta": "Subskrybuj — Premium",
  "basicFeatures": [
    "1 formularz rejestracji",
    "Ograniczone typy pól",
    "30 klientów miesięcznie",
    "Formularz firmy B2B",
    "Widżet rejestracji w sklepie",
    "Wygląd formularza (szablony, kolory, czcionki)",
    "Automatyczna lub ręczna akceptacja",
    "Tag zatwierdzonego klienta",
    "Wiele języków sklepu",
    "Przewodnik konfiguracji i analityka",
    "Lista klientów i eksport CSV",
    "Ochrona checkoutu gości"
  ],
  "standardFeatures": [
    "Nieograniczone formularze i klienci",
    "Wszystkie pola oprócz przesyłania plików",
    "Formularze wieloetapowe i B2B",
    "Szablony i własny wygląd",
    "Automatyczna lub ręczna akceptacja",
    "Wiele języków sklepu",
    "Tagi klientów Shopify",
    "Własne e-maile akceptacji i odrzucenia",
    "Wyślij ponownie e-mail akceptacji"
  ],
  "premiumFeatures": [
    "Wszystko ze Standard",
    "Własne ręczne kody językowe",
    "Przesyłanie plików w formularzach",
    "Pobieranie przesłanych plików klientów",
    "Webhooki i żądania RODO",
    "Priorytetowe wsparcie i onboarding",
    "Wczesny dostęp do nowych funkcji"
  ],
  "compare": [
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
    "Wczesny dostęp do nowych funkcji"
  ]
},
  pt: {
  "basicTagline": "Comece pequeno — 1 formulário, 30 clientes/mês.",
  "standardTagline": "Sem limites — builder completo, e-mails e aprovação manual.",
  "premiumTagline": "Lojas maiores — idiomas, uploads e ajuda prioritária.",
  "basicCta": "Subscrever — Basic",
  "standardCta": "Subscrever — Standard",
  "premiumCta": "Subscrever — Premium",
  "basicFeatures": [
    "1 formulário de registo",
    "Tipos de campo limitados",
    "30 clientes por mês",
    "Formulário de empresa B2B",
    "Widget de registo na loja",
    "Aspeto do formulário (modelos, cores, tipos de letra)",
    "Aprovação automática ou manual",
    "Etiqueta de cliente aprovado",
    "Vários idiomas na loja",
    "Guia de configuração e análises",
    "Lista de clientes e exportação CSV",
    "Proteção de checkout de convidados"
  ],
  "standardFeatures": [
    "Formulários e clientes ilimitados",
    "Todos os campos exceto carregamento de ficheiros",
    "Formulários multi-etapa e B2B",
    "Modelos e design personalizado",
    "Aprovação automática ou manual",
    "Vários idiomas na loja",
    "Etiquetas de cliente Shopify",
    "E-mails personalizados de aprovação e rejeição",
    "Reenviar e-mail de aprovação"
  ],
  "premiumFeatures": [
    "Tudo no Standard",
    "Códigos de idioma manuais personalizados",
    "Carregamento de ficheiros nos formulários",
    "Transferir uploads dos clientes",
    "Webhooks e pedidos RGPD",
    "Suporte prioritário e onboarding",
    "Acesso antecipado a novidades"
  ],
  "compare": [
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
    "Acesso antecipado a novidades"
  ]
},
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
