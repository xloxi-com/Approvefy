import { normalizeLangCode } from "./languages";
import type { PricingTier } from "./pricing-tiers";

export type PricingUiStrings = {
  pageTitle: string;
  pageIntro: string;
  trialNote: string;
  compareTitle: string;
  choosePlanBanner: string;
  activatingBanner: string;
  billingFailedBanner: string;
  subscribeAdminBanner: string;
  perMonth: string;
  mostPopular: string;
  included: string;
  notIncluded: string;
  currentPage: string;
  allCustomers: string;
  choosePlanBannerBody: string;
  activatingBannerBody: string;
  subscribeAdminBannerBody: string;
  compareIntro: string;
  featureColumn: string;
  currentBadge: string;
  selectedBadge: string;
  startTrialCta: string;
  subscribeCta: string;
  monthlyAfterTrial: string;
  trialEndsOn: string;
  currentPeriodEndsOn: string;
  pendingBanner: string;
  pendingBannerBody: string;
  trialUnavailableNote: string;
};

const EN: PricingUiStrings = {
  pageTitle: "Pricing",
  pageIntro: "Choose a plan and switch anytime. Every plan includes support.",
  trialNote: "7-day free trial",
  compareTitle: "Compare plans",
  choosePlanBanner: "Choose a plan to get started",
  activatingBanner: "Activating your plan",
  billingFailedBanner: "Billing could not start",
  subscribeAdminBanner: "Subscribe from Shopify admin",
  perMonth: "per month",
  mostPopular: "Most popular",
  included: "Included",
  notIncluded: "Not included",
  currentPage: "Current page",
  allCustomers: "All customers",
  choosePlanBannerBody:
    "Pick Basic, Standard, or Premium to unlock Customers, Form Builder, Settings, and your storefront form.",
  activatingBannerBody:
    "Thanks — your subscription is being confirmed. You will be redirected to Home shortly.",
  subscribeAdminBannerBody:
    "Open Pricing from Apps → Approvefy inside your Shopify admin so subscription billing can return you to the embedded app correctly.",
  compareIntro: "What's included in each plan.",
  featureColumn: "Feature",
  currentBadge: "Current",
  selectedBadge: "Selected",
  startTrialCta: "Start 7-day free trial",
  subscribeCta: "Subscribe",
  monthlyAfterTrial: "Then {price} per month",
  trialEndsOn: "Trial ends on {date}",
  currentPeriodEndsOn: "Current period ends on {date}",
  pendingBanner: "Subscription approval pending",
  pendingBannerBody:
    "Shopify is waiting for subscription approval. Features stay locked until the subscription is approved.",
  trialUnavailableNote: "Billed monthly after approval. A free trial is offered only when Shopify eligibility allows it.",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, PricingUiStrings> = {
  fr: {
    ...EN,
    pageTitle: "Tarifs",
    pageIntro: "Choisissez un forfait et changez à tout moment. Chaque forfait inclut l’assistance.",
    trialNote: "Essai gratuit de 7 jours",
    compareTitle: "Comparer les forfaits",
    choosePlanBanner: "Choisissez un forfait pour commencer",
    activatingBanner: "Activation de votre forfait",
    billingFailedBanner: "Impossible de démarrer la facturation",
    subscribeAdminBanner: "Abonnez-vous depuis l’admin Shopify",
    perMonth: "par mois",
    mostPopular: "Le plus populaire",
    included: "Inclus",
    notIncluded: "Non inclus",
    currentPage: "Page actuelle",
    allCustomers: "Tous les clients",
    choosePlanBannerBody:
      "Choisissez Basic, Standard ou Premium pour débloquer Clients, le concepteur de formulaire, les paramètres et votre formulaire vitrine.",
    activatingBannerBody:
      "Merci — votre abonnement est en cours de confirmation. Vous serez redirigé vers l’accueil sous peu.",
    subscribeAdminBannerBody:
      "Ouvrez Tarifs depuis Applications → Approvefy dans l’admin Shopify pour que la facturation vous ramène correctement à l’application intégrée.",
    compareIntro: "Ce qui est inclus dans chaque forfait.",
    featureColumn: "Fonctionnalité",
    currentBadge: "Actuel",
    selectedBadge: "Sélectionné",
    startTrialCta: "Commencer l’essai gratuit de 7 jours",
    subscribeCta: "S’abonner",
    monthlyAfterTrial: "Puis {price} par mois",
    trialEndsOn: "L’essai se termine le {date}",
    currentPeriodEndsOn: "La période en cours se termine le {date}",
    pendingBanner: "Approbation d’abonnement en attente",
    pendingBannerBody:
      "Shopify attend l’approbation de l’abonnement. Les fonctions restent verrouillées jusqu’à l’approbation.",
    trialUnavailableNote:
      "Facturé mensuellement après approbation. L’essai gratuit n’est proposé que si Shopify le permet.",
  },
  de: {
    ...EN,
    pageTitle: "Preise",
    pageIntro: "Wählen Sie einen Plan und wechseln Sie jederzeit. Support ist in jedem Plan enthalten.",
    trialNote: "7 Tage kostenlos testen",
    compareTitle: "Pläne vergleichen",
    choosePlanBanner: "Wählen Sie einen Plan zum Start",
    activatingBanner: "Ihr Plan wird aktiviert",
    billingFailedBanner: "Abrechnung konnte nicht gestartet werden",
    subscribeAdminBanner: "Im Shopify-Admin abonnieren",
    perMonth: "pro Monat",
    mostPopular: "Am beliebtesten",
    included: "Enthalten",
    notIncluded: "Nicht enthalten",
    currentPage: "Aktuelle Seite",
    allCustomers: "Alle Kunden",
    choosePlanBannerBody:
      "Wählen Sie Basic, Standard oder Premium, um Kunden, Formular-Editor, Einstellungen und Ihr Storefront-Formular freizuschalten.",
    activatingBannerBody:
      "Danke — Ihr Abonnement wird bestätigt. Sie werden gleich zur Startseite weitergeleitet.",
    subscribeAdminBannerBody:
      "Öffnen Sie Preise über Apps → Approvefy im Shopify-Admin, damit die Abrechnung Sie korrekt zur eingebetteten App zurückführt.",
    compareIntro: "Das ist in jedem Plan enthalten.",
    featureColumn: "Funktion",
    currentBadge: "Aktuell",
    selectedBadge: "Ausgewählt",
    startTrialCta: "7-tägige kostenlose Testphase starten",
    subscribeCta: "Abonnieren",
    monthlyAfterTrial: "Danach {price} pro Monat",
    trialEndsOn: "Testphase endet am {date}",
    currentPeriodEndsOn: "Aktueller Zeitraum endet am {date}",
    pendingBanner: "Abonnementgenehmigung ausstehend",
    pendingBannerBody:
      "Shopify wartet auf die Genehmigung des Abonnements. Funktionen bleiben bis zur Genehmigung gesperrt.",
    trialUnavailableNote:
      "Nach der Genehmigung monatliche Abrechnung. Eine kostenlose Testphase gibt es nur, wenn Shopify sie zulässt.",
  },
  es: {
    ...EN,
    pageTitle: "Precios",
    pageIntro: "Elige un plan y cámbialo cuando quieras. Todos incluyen soporte.",
    trialNote: "Prueba gratis de 7 días",
    compareTitle: "Comparar planes",
    choosePlanBanner: "Elige un plan para empezar",
    activatingBanner: "Activando tu plan",
    billingFailedBanner: "No se pudo iniciar la facturación",
    subscribeAdminBanner: "Suscríbete desde el admin de Shopify",
    perMonth: "al mes",
    mostPopular: "Más popular",
    included: "Incluido",
    notIncluded: "No incluido",
    currentPage: "Página actual",
    allCustomers: "Todos los clientes",
    choosePlanBannerBody:
      "Elige Basic, Standard o Premium para desbloquear Clientes, el editor de formularios, Ajustes y tu formulario de la tienda.",
    activatingBannerBody:
      "Gracias — se está confirmando tu suscripción. En breve serás redirigido al inicio.",
    subscribeAdminBannerBody:
      "Abre Precios desde Aplicaciones → Approvefy en el admin de Shopify para que la facturación te devuelva correctamente a la app integrada.",
    compareIntro: "Qué incluye cada plan.",
    featureColumn: "Función",
    currentBadge: "Actual",
    selectedBadge: "Seleccionado",
    startTrialCta: "Empezar prueba gratis de 7 días",
    subscribeCta: "Suscribirse",
    monthlyAfterTrial: "Luego {price} al mes",
    trialEndsOn: "La prueba termina el {date}",
    currentPeriodEndsOn: "El periodo actual termina el {date}",
    pendingBanner: "Aprobación de suscripción pendiente",
    pendingBannerBody:
      "Shopify está esperando la aprobación de la suscripción. Las funciones permanecen bloqueadas hasta la aprobación.",
    trialUnavailableNote:
      "Se factura mensualmente tras la aprobación. La prueba gratis solo se ofrece cuando Shopify lo permite.",
  },
  it: {
    ...EN,
    pageTitle: "Prezzi",
    pageIntro: "Scegli un piano e cambialo quando vuoi. Ogni piano include il supporto.",
    trialNote: "Prova gratuita di 7 giorni",
    compareTitle: "Confronta i piani",
    choosePlanBanner: "Scegli un piano per iniziare",
    activatingBanner: "Attivazione del piano",
    billingFailedBanner: "Impossibile avviare la fatturazione",
    subscribeAdminBanner: "Abbonati dall’admin Shopify",
    perMonth: "al mese",
    mostPopular: "Più popolare",
    included: "Incluso",
    notIncluded: "Non incluso",
    currentPage: "Pagina corrente",
    allCustomers: "Tutti i clienti",
    choosePlanBannerBody:
      "Scegli Basic, Standard o Premium per sbloccare Clienti, il costruttore di moduli, Impostazioni e il modulo vetrina.",
    activatingBannerBody:
      "Grazie — l’abbonamento è in conferma. Sarai reindirizzato alla Home a breve.",
    subscribeAdminBannerBody:
      "Apri Prezzi da App → Approvefy nell’admin Shopify così la fatturazione ti riporta correttamente all’app incorporata.",
    compareIntro: "Cosa è incluso in ogni piano.",
    featureColumn: "Funzionalità",
    currentBadge: "Attuale",
    selectedBadge: "Selezionato",
    startTrialCta: "Inizia la prova gratuita di 7 giorni",
    subscribeCta: "Abbonati",
    monthlyAfterTrial: "Poi {price} al mese",
    trialEndsOn: "La prova termina il {date}",
    currentPeriodEndsOn: "Il periodo corrente termina il {date}",
    pendingBanner: "Approvazione abbonamento in sospeso",
    pendingBannerBody:
      "Shopify è in attesa dell’approvazione dell’abbonamento. Le funzioni restano bloccate fino all’approvazione.",
    trialUnavailableNote:
      "Fatturazione mensile dopo l’approvazione. La prova gratuita è offerta solo se Shopify lo consente.",
  },
  nl: {
    ...EN,
    pageTitle: "Prijzen",
    pageIntro: "Kies een abonnement en wissel wanneer je wilt. Elk abonnement bevat support.",
    trialNote: "7 dagen gratis proberen",
    compareTitle: "Abonnementen vergelijken",
    choosePlanBanner: "Kies een abonnement om te starten",
    activatingBanner: "Je abonnement wordt geactiveerd",
    billingFailedBanner: "Facturering kon niet starten",
    subscribeAdminBanner: "Abonneer via Shopify-beheer",
    perMonth: "per maand",
    mostPopular: "Meest populair",
    included: "Inbegrepen",
    notIncluded: "Niet inbegrepen",
    currentPage: "Huidige pagina",
    allCustomers: "Alle klanten",
    choosePlanBannerBody:
      "Kies Basic, Standard of Premium om Klanten, de formuleditor, Instellingen en je winkelformulier te ontgrendelen.",
    activatingBannerBody:
      "Bedankt — je abonnement wordt bevestigd. Je wordt zo doorgestuurd naar Home.",
    subscribeAdminBannerBody:
      "Open Prijzen via Apps → Approvefy in Shopify-beheer zodat facturering je correct terugstuurt naar de ingesloten app.",
    compareIntro: "Wat in elk abonnement zit.",
    featureColumn: "Functie",
    currentBadge: "Huidig",
    selectedBadge: "Geselecteerd",
    startTrialCta: "Start 7 dagen gratis proberen",
    subscribeCta: "Abonneren",
    monthlyAfterTrial: "Daarna {price} per maand",
    trialEndsOn: "Proefperiode eindigt op {date}",
    currentPeriodEndsOn: "Huidige periode eindigt op {date}",
    pendingBanner: "Goedkeuring van abonnement in behandeling",
    pendingBannerBody:
      "Shopify wacht op goedkeuring van het abonnement. Functies blijven vergrendeld tot goedkeuring.",
    trialUnavailableNote:
      "Na goedkeuring maandelijks gefactureerd. Een gratis proefperiode geldt alleen als Shopify dat toestaat.",
  },
  pl: {
    ...EN,
    pageTitle: "Cennik",
    pageIntro: "Wybierz plan i zmieniaj go w dowolnym momencie. Każdy plan obejmuje wsparcie.",
    trialNote: "7-dniowy bezpłatny okres próbny",
    compareTitle: "Porównaj plany",
    choosePlanBanner: "Wybierz plan, aby zacząć",
    activatingBanner: "Aktywacja planu",
    billingFailedBanner: "Nie można rozpocząć rozliczeń",
    subscribeAdminBanner: "Subskrybuj w panelu Shopify",
    perMonth: "miesięcznie",
    mostPopular: "Najpopularniejszy",
    included: "W zestawie",
    notIncluded: "Nie w zestawie",
    currentPage: "Bieżąca strona",
    allCustomers: "Wszyscy klienci",
    choosePlanBannerBody:
      "Wybierz Basic, Standard lub Premium, aby odblokować Klientów, kreator formularzy, Ustawienia i formularz w sklepie.",
    activatingBannerBody:
      "Dziękujemy — subskrypcja jest potwierdzana. Wkrótce nastąpi przekierowanie do strony głównej.",
    subscribeAdminBannerBody:
      "Otwórz Cennik z Aplikacje → Approvefy w panelu Shopify, aby rozliczenia poprawnie wracały do osadzonej aplikacji.",
    compareIntro: "Co zawiera każdy plan.",
    featureColumn: "Funkcja",
    currentBadge: "Bieżący",
    selectedBadge: "Wybrany",
    startTrialCta: "Rozpocznij 7-dniowy bezpłatny okres próbny",
    subscribeCta: "Subskrybuj",
    monthlyAfterTrial: "Potem {price} miesięcznie",
    trialEndsOn: "Okres próbny kończy się {date}",
    currentPeriodEndsOn: "Bieżący okres kończy się {date}",
    pendingBanner: "Oczekiwanie na zatwierdzenie subskrypcji",
    pendingBannerBody:
      "Shopify oczekuje na zatwierdzenie subskrypcji. Funkcje pozostają zablokowane do czasu zatwierdzenia.",
    trialUnavailableNote:
      "Po zatwierdzeniu rozliczenie miesięczne. Bezpłatny okres próbny jest dostępny tylko wtedy, gdy Shopify na to pozwala.",
  },
  pt: {
    ...EN,
    pageTitle: "Preços",
    pageIntro: "Escolha um plano e mude quando quiser. Todos incluem suporte.",
    trialNote: "Teste grátis de 7 dias",
    compareTitle: "Comparar planos",
    choosePlanBanner: "Escolha um plano para começar",
    activatingBanner: "A ativar o seu plano",
    billingFailedBanner: "Não foi possível iniciar a faturação",
    subscribeAdminBanner: "Subscreva no admin Shopify",
    perMonth: "por mês",
    mostPopular: "Mais popular",
    included: "Incluído",
    notIncluded: "Não incluído",
    currentPage: "Página atual",
    allCustomers: "Todos os clientes",
    choosePlanBannerBody:
      "Escolha Basic, Standard ou Premium para desbloquear Clientes, o editor de formulários, Definições e o formulário da loja.",
    activatingBannerBody:
      "Obrigado — a sua subscrição está a ser confirmada. Será redirecionado para o Início em breve.",
    subscribeAdminBannerBody:
      "Abra Preços em Aplicações → Approvefy no admin Shopify para a faturação o devolver corretamente à app incorporada.",
    compareIntro: "O que está incluído em cada plano.",
    featureColumn: "Funcionalidade",
    currentBadge: "Atual",
    selectedBadge: "Selecionado",
    startTrialCta: "Começar teste grátis de 7 dias",
    subscribeCta: "Subscrever",
    monthlyAfterTrial: "Depois {price} por mês",
    trialEndsOn: "O teste termina em {date}",
    currentPeriodEndsOn: "O período atual termina em {date}",
    pendingBanner: "Aprovação da subscrição pendente",
    pendingBannerBody:
      "A Shopify está a aguardar a aprovação da subscrição. As funcionalidades permanecem bloqueadas até à aprovação.",
    trialUnavailableNote:
      "Faturado mensalmente após aprovação. O teste grátis só é oferecido quando a Shopify o permite.",
  },
};

export function getPricingUiStrings(lang: string): PricingUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function localizedTierPeriodNote(tier: PricingTier, ui: PricingUiStrings): string {
  if (tier.periodNote === "per month") return ui.perMonth;
  return tier.periodNote;
}

export function localizedTierBadge(badge: string | undefined, ui: PricingUiStrings): string | undefined {
  if (badge === "Most popular") return ui.mostPopular;
  return badge;
}
