/**
 * Admin UI copy for the registration form template gallery.
 * Independent of storefront language — uses admin UI language only.
 */

import { normalizeLangCode } from "./languages";
import type { TemplateCategoryId } from "./registration-form-templates";

export type TemplateGalleryUiStrings = {
  galleryHeading: string;
  searchPlaceholder: string;
  searchAria: string;
  categoryLabel: string;
  categoryAll: string;
  categoryStarter: string;
  categoryWholesale: string;
  categoryB2b: string;
  categoryRetail: string;
  categoryTrade: string;
  categoryCompliance: string;
  previewHeading: string;
  previewFields: string;
  previewRequired: string;
  previewSteps: string;
  previewStepLabel: string;
  previewConditional: string;
  previewValidation: string;
  previewApprovalNote: string;
  previewMetafieldNote: string;
  previewPlusNote: string;
  previewPremiumNote: string;
  customizeAfterCreate: string;
  createFromTemplate: string;
  useThisTemplate: string;
  previewTemplate: string;
  backToGallery: string;
  emptySearch: string;
  lockedPlanBadge: string;
  upgradeForTemplates: string;
  formCreatedToast: string;
  creatingForm: string;
  blankAvailableOnBasic: string;
  fieldCountLabel: string;
  requiredCountLabel: string;
  multiStepBadge: string;
  formatOnlyBadge: string;
};

const EN: TemplateGalleryUiStrings = {
  galleryHeading: "Choose a registration form template",
  searchPlaceholder: "Search templates",
  searchAria: "Search registration form templates",
  categoryLabel: "Category",
  categoryAll: "All",
  categoryStarter: "Starter",
  categoryWholesale: "Wholesale",
  categoryB2b: "B2B",
  categoryRetail: "Retail",
  categoryTrade: "Trade",
  categoryCompliance: "Compliance",
  previewHeading: "Template preview",
  previewFields: "Fields",
  previewRequired: "Required",
  previewSteps: "Steps",
  previewStepLabel: "Step {n}",
  previewConditional: "Shows when conditions are met",
  previewValidation: "Has format or length validation",
  previewApprovalNote:
    "New forms stay disabled and are not set as default. Publish and activate from the form builder when ready.",
  previewMetafieldNote:
    "Templates do not include Shopify customer metafield mappings. Configure mapping in Advanced settings after creation.",
  previewPlusNote: "Shopify B2B company APIs require a Plus-capable store.",
  previewPremiumNote: "Secure document upload requires Premium.",
  customizeAfterCreate: "You can customize all fields after creating the form.",
  createFromTemplate: "Create form",
  useThisTemplate: "Use this template",
  previewTemplate: "Preview",
  backToGallery: "Back to templates",
  emptySearch: "No templates match your search.",
  lockedPlanBadge: "Upgrade required",
  upgradeForTemplates: "Registration form templates require Standard or higher. Blank forms remain available on Basic.",
  formCreatedToast: "Form created. Customize it in the form builder.",
  creatingForm: "Creating form…",
  blankAvailableOnBasic: "Available on Basic",
  fieldCountLabel: "{count} fields",
  requiredCountLabel: "{count} required",
  multiStepBadge: "Multi-step",
  formatOnlyBadge: "Format validation only",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, Partial<TemplateGalleryUiStrings>> = {
  fr: {
    galleryHeading: "Choisir un modèle de formulaire d'inscription",
    searchPlaceholder: "Rechercher des modèles",
    searchAria: "Rechercher des modèles de formulaire d'inscription",
    categoryLabel: "Catégorie",
    categoryAll: "Tous",
    categoryStarter: "Démarrage",
    categoryWholesale: "Grossiste",
    categoryB2b: "B2B",
    categoryRetail: "Détail",
    categoryTrade: "Métiers",
    categoryCompliance: "Conformité",
    previewHeading: "Aperçu du modèle",
    previewFields: "Champs",
    previewRequired: "Obligatoire",
    previewSteps: "Étapes",
    previewStepLabel: "Étape {n}",
    previewConditional: "Affiché selon des conditions",
    previewValidation: "Validation de format ou de longueur",
    previewApprovalNote:
      "Les nouveaux formulaires restent désactivés et ne sont pas définis par défaut. Activez-les dans le générateur quand vous êtes prêt.",
    previewMetafieldNote:
      "Les modèles n'incluent pas de mapping de métachamps client. Configurez-le dans les paramètres avancés après création.",
    previewPlusNote: "Les API entreprise B2B Shopify nécessitent une boutique compatible Plus.",
    previewPremiumNote: "Le téléversement sécurisé de documents nécessite Premium.",
    customizeAfterCreate: "Vous pourrez personnaliser tous les champs après la création du formulaire.",
    createFromTemplate: "Créer le formulaire",
    useThisTemplate: "Utiliser ce modèle",
    previewTemplate: "Aperçu",
    backToGallery: "Retour aux modèles",
    emptySearch: "Aucun modèle ne correspond à votre recherche.",
    lockedPlanBadge: "Mise à niveau requise",
    upgradeForTemplates:
      "Les modèles de formulaires nécessitent Standard ou supérieur. Les formulaires vides restent disponibles en Basic.",
    formCreatedToast: "Formulaire créé. Personnalisez-le dans le générateur.",
    creatingForm: "Création du formulaire…",
    blankAvailableOnBasic: "Disponible en Basic",
    fieldCountLabel: "{count} champs",
    requiredCountLabel: "{count} obligatoires",
    multiStepBadge: "Multi-étapes",
    formatOnlyBadge: "Validation de format uniquement",
  },
  de: {
    galleryHeading: "Registrierungsformular-Vorlage wählen",
    searchPlaceholder: "Vorlagen suchen",
    searchAria: "Registrierungsformular-Vorlagen suchen",
    categoryLabel: "Kategorie",
    categoryAll: "Alle",
    categoryStarter: "Start",
    categoryWholesale: "Großhandel",
    categoryB2b: "B2B",
    categoryRetail: "Einzelhandel",
    categoryTrade: "Handwerk",
    categoryCompliance: "Compliance",
    previewHeading: "Vorlagenvorschau",
    previewFields: "Felder",
    previewRequired: "Pflicht",
    previewSteps: "Schritte",
    previewStepLabel: "Schritt {n}",
    previewConditional: "Wird bei erfüllten Bedingungen angezeigt",
    previewValidation: "Mit Format- oder Längenvalidierung",
    previewApprovalNote:
      "Neue Formulare bleiben deaktiviert und sind nicht Standard. Aktivieren Sie sie im Formular-Builder, wenn Sie bereit sind.",
    previewMetafieldNote:
      "Vorlagen enthalten keine Kunden-Metafeld-Zuordnungen. Konfigurieren Sie diese nach der Erstellung unter Erweitert.",
    previewPlusNote: "Shopify-B2B-Unternehmens-APIs erfordern einen Plus-fähigen Shop.",
    previewPremiumNote: "Sicherer Dokument-Upload erfordert Premium.",
    customizeAfterCreate: "Sie können alle Felder nach dem Erstellen des Formulars anpassen.",
    createFromTemplate: "Formular erstellen",
    useThisTemplate: "Diese Vorlage verwenden",
    previewTemplate: "Vorschau",
    backToGallery: "Zurück zu Vorlagen",
    emptySearch: "Keine Vorlagen passen zur Suche.",
    lockedPlanBadge: "Upgrade erforderlich",
    upgradeForTemplates:
      "Formularvorlagen erfordern Standard oder höher. Leere Formulare bleiben in Basic verfügbar.",
    formCreatedToast: "Formular erstellt. Passen Sie es im Formular-Builder an.",
    creatingForm: "Formular wird erstellt…",
    blankAvailableOnBasic: "In Basic verfügbar",
    fieldCountLabel: "{count} Felder",
    requiredCountLabel: "{count} Pflicht",
    multiStepBadge: "Mehrstufig",
    formatOnlyBadge: "Nur Formatvalidierung",
  },
  es: {
    galleryHeading: "Elija una plantilla de formulario de registro",
    searchPlaceholder: "Buscar plantillas",
    searchAria: "Buscar plantillas de formulario de registro",
    categoryLabel: "Categoría",
    categoryAll: "Todas",
    categoryStarter: "Inicio",
    categoryWholesale: "Mayorista",
    categoryB2b: "B2B",
    categoryRetail: "Minorista",
    categoryTrade: "Oficios",
    categoryCompliance: "Cumplimiento",
    previewHeading: "Vista previa de la plantilla",
    previewFields: "Campos",
    previewRequired: "Obligatorio",
    previewSteps: "Pasos",
    previewStepLabel: "Paso {n}",
    previewConditional: "Se muestra según condiciones",
    previewValidation: "Tiene validación de formato o longitud",
    previewApprovalNote:
      "Los formularios nuevos permanecen desactivados y no son predeterminados. Actívelos en el editor cuando esté listo.",
    previewMetafieldNote:
      "Las plantillas no incluyen asignaciones de metacampos de cliente. Configúrelas en Ajustes avanzados después de crear.",
    previewPlusNote: "Las API de empresa B2B de Shopify requieren una tienda compatible con Plus.",
    previewPremiumNote: "La carga segura de documentos requiere Premium.",
    customizeAfterCreate: "Puede personalizar todos los campos después de crear el formulario.",
    createFromTemplate: "Crear formulario",
    useThisTemplate: "Usar esta plantilla",
    previewTemplate: "Vista previa",
    backToGallery: "Volver a plantillas",
    emptySearch: "Ninguna plantilla coincide con la búsqueda.",
    lockedPlanBadge: "Actualización requerida",
    upgradeForTemplates:
      "Las plantillas requieren Standard o superior. Los formularios en blanco siguen disponibles en Basic.",
    formCreatedToast: "Formulario creado. Personalícelo en el editor.",
    creatingForm: "Creando formulario…",
    blankAvailableOnBasic: "Disponible en Basic",
    fieldCountLabel: "{count} campos",
    requiredCountLabel: "{count} obligatorios",
    multiStepBadge: "Multietapa",
    formatOnlyBadge: "Solo validación de formato",
  },
  it: {
    galleryHeading: "Scegli un modello di modulo di registrazione",
    searchPlaceholder: "Cerca modelli",
    searchAria: "Cerca modelli di modulo di registrazione",
    categoryLabel: "Categoria",
    categoryAll: "Tutti",
    categoryStarter: "Avvio",
    categoryWholesale: "Ingrosso",
    categoryB2b: "B2B",
    categoryRetail: "Retail",
    categoryTrade: "Mestieri",
    categoryCompliance: "Conformità",
    previewHeading: "Anteprima modello",
    previewFields: "Campi",
    previewRequired: "Obbligatorio",
    previewSteps: "Passaggi",
    previewStepLabel: "Passaggio {n}",
    previewConditional: "Visibile con condizioni",
    previewValidation: "Con convalida di formato o lunghezza",
    previewApprovalNote:
      "I nuovi moduli restano disattivati e non sono predefiniti. Attivali dal generatore quando sei pronto.",
    previewMetafieldNote:
      "I modelli non includono mapping dei metacampi cliente. Configurali in Impostazioni avanzate dopo la creazione.",
    previewPlusNote: "Le API azienda B2B Shopify richiedono un negozio compatibile Plus.",
    previewPremiumNote: "Il caricamento sicuro dei documenti richiede Premium.",
    customizeAfterCreate: "Puoi personalizzare tutti i campi dopo aver creato il modulo.",
    createFromTemplate: "Crea modulo",
    useThisTemplate: "Usa questo modello",
    previewTemplate: "Anteprima",
    backToGallery: "Torna ai modelli",
    emptySearch: "Nessun modello corrisponde alla ricerca.",
    lockedPlanBadge: "Upgrade richiesto",
    upgradeForTemplates:
      "I modelli richiedono Standard o superiore. I moduli vuoti restano disponibili in Basic.",
    formCreatedToast: "Modulo creato. Personalizzalo nel generatore.",
    creatingForm: "Creazione modulo…",
    blankAvailableOnBasic: "Disponibile in Basic",
    fieldCountLabel: "{count} campi",
    requiredCountLabel: "{count} obbligatori",
    multiStepBadge: "Multistep",
    formatOnlyBadge: "Solo convalida formato",
  },
  nl: {
    galleryHeading: "Kies een registratieformuliersjabloon",
    searchPlaceholder: "Zoek sjablonen",
    searchAria: "Zoek registratieformuliersjablonen",
    categoryLabel: "Categorie",
    categoryAll: "Alle",
    categoryStarter: "Start",
    categoryWholesale: "Groothandel",
    categoryB2b: "B2B",
    categoryRetail: "Retail",
    categoryTrade: "Vak",
    categoryCompliance: "Compliance",
    previewHeading: "Sjabloonvoorbeeld",
    previewFields: "Velden",
    previewRequired: "Verplicht",
    previewSteps: "Stappen",
    previewStepLabel: "Stap {n}",
    previewConditional: "Zichtbaar bij voorwaarden",
    previewValidation: "Heeft formaat- of lengtevalidatie",
    previewApprovalNote:
      "Nieuwe formulieren blijven uitgeschakeld en zijn niet standaard. Activeer ze in de builder wanneer u klaar bent.",
    previewMetafieldNote:
      "Sjablonen bevatten geen klant-metafieldkoppelingen. Stel die in bij Geavanceerd na aanmaken.",
    previewPlusNote: "Shopify B2B-bedrijfs-API’s vereisen een Plus-geschikte winkel.",
    previewPremiumNote: "Veilige documentupload vereist Premium.",
    customizeAfterCreate: "U kunt alle velden aanpassen nadat u het formulier hebt gemaakt.",
    createFromTemplate: "Formulier maken",
    useThisTemplate: "Dit sjabloon gebruiken",
    previewTemplate: "Voorbeeld",
    backToGallery: "Terug naar sjablonen",
    emptySearch: "Geen sjablonen komen overeen met uw zoekopdracht.",
    lockedPlanBadge: "Upgrade vereist",
    upgradeForTemplates:
      "Sjablonen vereisen Standard of hoger. Lege formulieren blijven beschikbaar op Basic.",
    formCreatedToast: "Formulier gemaakt. Pas het aan in de builder.",
    creatingForm: "Formulier maken…",
    blankAvailableOnBasic: "Beschikbaar op Basic",
    fieldCountLabel: "{count} velden",
    requiredCountLabel: "{count} verplicht",
    multiStepBadge: "Meerdere stappen",
    formatOnlyBadge: "Alleen formaatvalidatie",
  },
  pl: {
    galleryHeading: "Wybierz szablon formularza rejestracji",
    searchPlaceholder: "Szukaj szablonów",
    searchAria: "Szukaj szablonów formularzy rejestracji",
    categoryLabel: "Kategoria",
    categoryAll: "Wszystkie",
    categoryStarter: "Start",
    categoryWholesale: "Hurt",
    categoryB2b: "B2B",
    categoryRetail: "Detal",
    categoryTrade: "Zawody",
    categoryCompliance: "Zgodność",
    previewHeading: "Podgląd szablonu",
    previewFields: "Pola",
    previewRequired: "Wymagane",
    previewSteps: "Kroki",
    previewStepLabel: "Krok {n}",
    previewConditional: "Widoczne przy spełnionych warunkach",
    previewValidation: "Ma walidację formatu lub długości",
    previewApprovalNote:
      "Nowe formularze pozostają wyłączone i nie są domyślne. Aktywuj je w kreatorze, gdy będziesz gotowy.",
    previewMetafieldNote:
      "Szablony nie zawierają mapowań metapól klienta. Skonfiguruj je w ustawieniach zaawansowanych po utworzeniu.",
    previewPlusNote: "API firm B2B Shopify wymaga sklepu zgodnego z Plus.",
    previewPremiumNote: "Bezpieczne przesyłanie dokumentów wymaga Premium.",
    customizeAfterCreate: "Możesz dostosować wszystkie pola po utworzeniu formularza.",
    createFromTemplate: "Utwórz formularz",
    useThisTemplate: "Użyj tego szablonu",
    previewTemplate: "Podgląd",
    backToGallery: "Wróć do szablonów",
    emptySearch: "Żaden szablon nie pasuje do wyszukiwania.",
    lockedPlanBadge: "Wymagana aktualizacja",
    upgradeForTemplates:
      "Szablony wymagają planu Standard lub wyższego. Puste formularze pozostają dostępne w Basic.",
    formCreatedToast: "Formularz utworzony. Dostosuj go w kreatorze.",
    creatingForm: "Tworzenie formularza…",
    blankAvailableOnBasic: "Dostępne w Basic",
    fieldCountLabel: "{count} pól",
    requiredCountLabel: "{count} wymaganych",
    multiStepBadge: "Wielostopniowy",
    formatOnlyBadge: "Tylko walidacja formatu",
  },
  pt: {
    galleryHeading: "Escolha um modelo de formulário de registo",
    searchPlaceholder: "Pesquisar modelos",
    searchAria: "Pesquisar modelos de formulário de registo",
    categoryLabel: "Categoria",
    categoryAll: "Todos",
    categoryStarter: "Início",
    categoryWholesale: "Grossista",
    categoryB2b: "B2B",
    categoryRetail: "Retalho",
    categoryTrade: "Ofícios",
    categoryCompliance: "Conformidade",
    previewHeading: "Pré-visualização do modelo",
    previewFields: "Campos",
    previewRequired: "Obrigatório",
    previewSteps: "Passos",
    previewStepLabel: "Passo {n}",
    previewConditional: "Mostrado com condições",
    previewValidation: "Tem validação de formato ou comprimento",
    previewApprovalNote:
      "Novos formulários ficam desativados e não são predefinidos. Ative-os no editor quando estiver pronto.",
    previewMetafieldNote:
      "Os modelos não incluem mapeamentos de metacampos de cliente. Configure-os em Definições avançadas após criar.",
    previewPlusNote: "As API de empresa B2B da Shopify requerem uma loja compatível com Plus.",
    previewPremiumNote: "O carregamento seguro de documentos requer Premium.",
    customizeAfterCreate: "Pode personalizar todos os campos depois de criar o formulário.",
    createFromTemplate: "Criar formulário",
    useThisTemplate: "Usar este modelo",
    previewTemplate: "Pré-visualizar",
    backToGallery: "Voltar aos modelos",
    emptySearch: "Nenhum modelo corresponde à pesquisa.",
    lockedPlanBadge: "Atualização necessária",
    upgradeForTemplates:
      "Os modelos requerem Standard ou superior. Formulários em branco continuam disponíveis no Basic.",
    formCreatedToast: "Formulário criado. Personalize-o no editor.",
    creatingForm: "A criar formulário…",
    blankAvailableOnBasic: "Disponível no Basic",
    fieldCountLabel: "{count} campos",
    requiredCountLabel: "{count} obrigatórios",
    multiStepBadge: "Multietapas",
    formatOnlyBadge: "Apenas validação de formato",
  },
};

/** Localized built-in template titles/descriptions (identity remains English catalog id). */
const TEMPLATE_COPY_EN: Record<string, { title: string; description: string }> = {
  blank: {
    title: "Blank registration form",
    description: "Start with essential contact fields and customize everything yourself.",
  },
  wholesale: {
    title: "Wholesale registration",
    description: "Collect company details, tax ID, and order preferences for wholesale applicants.",
  },
  b2b_customer: {
    title: "B2B customer application",
    description: "Multi-step application for business customers with profile, company, and address.",
  },
  retail: {
    title: "Retail registration",
    description: "Lightweight signup for retail buyers with optional store details.",
  },
  distributor: {
    title: "Distributor application",
    description: "Step-by-step distributor intake with territories and volume estimates.",
  },
  vat_business: {
    title: "VAT and business registration",
    description: "Capture business identifiers with format-safe validation presets.",
  },
  trade_professional: {
    title: "Trade professional registration",
    description: "For licensed trade professionals with credential and trade type fields.",
  },
  document_verification: {
    title: "Business document verification",
    description: "Request contact details plus supporting document uploads (Premium).",
  },
  shopify_b2b_company: {
    title: "Shopify B2B company intake",
    description: "Company registration fields for Shopify Plus B2B company creation on approval.",
  },
};

const TEMPLATE_COPY_BY_LANG: Record<Lang, Record<string, { title: string; description: string }>> = {
  fr: {
    blank: {
      title: "Formulaire d'inscription vide",
      description: "Commencez avec les champs de contact essentiels et personnalisez tout.",
    },
    wholesale: {
      title: "Inscription grossiste",
      description: "Collectez société, TVA et préférences de commande pour les candidats grossistes.",
    },
    b2b_customer: {
      title: "Demande client B2B",
      description: "Demande multi-étapes avec profil, entreprise et adresse.",
    },
    retail: {
      title: "Inscription détaillant",
      description: "Inscription légère pour acheteurs retail avec détails magasin optionnels.",
    },
    distributor: {
      title: "Candidature distributeur",
      description: "Parcours étape par étape avec territoires et volumes.",
    },
    vat_business: {
      title: "TVA et immatriculation",
      description: "Identifiants d'entreprise avec validation de format sécurisée.",
    },
    trade_professional: {
      title: "Inscription professionnel du métier",
      description: "Pour artisans agréés avec type de métier et justificatifs.",
    },
    document_verification: {
      title: "Vérification de documents",
      description: "Coordonnées plus téléversement de documents justificatifs (Premium).",
    },
    shopify_b2b_company: {
      title: "Entreprise B2B Shopify",
      description: "Champs entreprise pour création d'entreprise B2B Shopify Plus à l'approbation.",
    },
  },
  de: {
    blank: {
      title: "Leeres Registrierungsformular",
      description: "Starten Sie mit Kontaktdaten und passen Sie alles selbst an.",
    },
    wholesale: {
      title: "Großhandelsregistrierung",
      description: "Unternehmensdaten, Steuer-ID und Bestellpräferenzen für Großhandel.",
    },
    b2b_customer: {
      title: "B2B-Kundenantrag",
      description: "Mehrstufiger Antrag mit Profil, Unternehmen und Adresse.",
    },
    retail: {
      title: "Einzelhandelsregistrierung",
      description: "Leichte Anmeldung für Einzelhändler mit optionalen Ladendetails.",
    },
    distributor: {
      title: "Distributor-Bewerbung",
      description: "Schrittweiser Intake mit Gebieten und Mengenschätzungen.",
    },
    vat_business: {
      title: "USt- und Unternehmensregistrierung",
      description: "Unternehmenskennungen mit sicheren Formatprüfungen.",
    },
    trade_professional: {
      title: "Registrierung für Fachgewerbe",
      description: "Für lizenzierte Fachkräfte mit Gewerbeart und Nachweisen.",
    },
    document_verification: {
      title: "Geschäftsdokumentenprüfung",
      description: "Kontaktdaten plus sicherer Dokument-Upload (Premium).",
    },
    shopify_b2b_company: {
      title: "Shopify-B2B-Unternehmen",
      description: "Unternehmensfelder für Shopify-Plus-B2B-Unternehmensanlage nach Freigabe.",
    },
  },
  es: {
    blank: {
      title: "Formulario de registro en blanco",
      description: "Empiece con campos de contacto esenciales y personalice todo.",
    },
    wholesale: {
      title: "Registro mayorista",
      description: "Recopile empresa, NIF/IVA y preferencias de pedido para mayoristas.",
    },
    b2b_customer: {
      title: "Solicitud de cliente B2B",
      description: "Solicitud multietapa con perfil, empresa y dirección.",
    },
    retail: {
      title: "Registro minorista",
      description: "Alta ligera para compradores minoristas con datos de tienda opcionales.",
    },
    distributor: {
      title: "Solicitud de distribuidor",
      description: "Proceso paso a paso con territorios y volúmenes.",
    },
    vat_business: {
      title: "IVA y registro mercantil",
      description: "Identificadores empresariales con validación de formato segura.",
    },
    trade_professional: {
      title: "Registro profesional del oficio",
      description: "Para profesionales con licencia, oficio y credenciales.",
    },
    document_verification: {
      title: "Verificación de documentos",
      description: "Contacto más carga segura de documentos (Premium).",
    },
    shopify_b2b_company: {
      title: "Empresa B2B de Shopify",
      description: "Campos de empresa para creación B2B Shopify Plus al aprobar.",
    },
  },
  it: {
    blank: {
      title: "Modulo di registrazione vuoto",
      description: "Parti dai campi di contatto essenziali e personalizza tutto.",
    },
    wholesale: {
      title: "Registrazione ingrosso",
      description: "Raccogli azienda, partita IVA e preferenze d’ordine per l’ingrosso.",
    },
    b2b_customer: {
      title: "Domanda cliente B2B",
      description: "Domanda multistep con profilo, azienda e indirizzo.",
    },
    retail: {
      title: "Registrazione retail",
      description: "Iscrizione leggera per acquirenti retail con dettagli negozio opzionali.",
    },
    distributor: {
      title: "Candidatura distributore",
      description: "Percorso passo-passo con territori e volumi.",
    },
    vat_business: {
      title: "IVA e registrazione aziendale",
      description: "Identificativi aziendali con convalida di formato sicura.",
    },
    trade_professional: {
      title: "Registrazione professionista",
      description: "Per professionisti abilitati con mestiere e credenziali.",
    },
    document_verification: {
      title: "Verifica documenti aziendali",
      description: "Contatti più caricamento sicuro di documenti (Premium).",
    },
    shopify_b2b_company: {
      title: "Azienda B2B Shopify",
      description: "Campi azienda per creazione azienda B2B Shopify Plus all’approvazione.",
    },
  },
  nl: {
    blank: {
      title: "Leeg registratieformulier",
      description: "Begin met essentiële contactvelden en pas alles zelf aan.",
    },
    wholesale: {
      title: "Groothandelregistratie",
      description: "Verzamel bedrijfsgegevens, btw-nummer en ordervoorkeuren.",
    },
    b2b_customer: {
      title: "B2B-klantaanvraag",
      description: "Meertrapsaanvraag met profiel, bedrijf en adres.",
    },
    retail: {
      title: "Retailregistratie",
      description: "Lichte aanmelding voor retailkopers met optionele winkelgegevens.",
    },
    distributor: {
      title: "Distributeursaanvraag",
      description: "Stapsgewijze intake met gebieden en volumes.",
    },
    vat_business: {
      title: "btw- en bedrijfsregistratie",
      description: "Bedrijfs-ID’s met veilige formaatvalidatie.",
    },
    trade_professional: {
      title: "Registratie vakprofessional",
      description: "Voor gelicentieerde vakmensen met vakrichting en credentials.",
    },
    document_verification: {
      title: "Verificatie van bedrijfsdocumenten",
      description: "Contactgegevens plus veilige documentupload (Premium).",
    },
    shopify_b2b_company: {
      title: "Shopify B2B-bedrijf",
      description: "Bedrijfsvelden voor Shopify Plus B2B-bedrijfscreatie bij goedkeuring.",
    },
  },
  pl: {
    blank: {
      title: "Pusty formularz rejestracji",
      description: "Zacznij od pól kontaktowych i dostosuj wszystko samodzielnie.",
    },
    wholesale: {
      title: "Rejestracja hurtowa",
      description: "Zbieraj dane firmy, NIP/VAT i preferencje zamówień.",
    },
    b2b_customer: {
      title: "Wniosek klienta B2B",
      description: "Wielostopniowy wniosek z profilem, firmą i adresem.",
    },
    retail: {
      title: "Rejestracja detaliczna",
      description: "Lekka rejestracja dla kupujących detalicznych z opcjonalnymi danymi sklepu.",
    },
    distributor: {
      title: "Wniosek dystrybutora",
      description: "Krok po kroku z terytoriami i szacunkami wolumenu.",
    },
    vat_business: {
      title: "VAT i rejestracja firmy",
      description: "Identyfikatory firmowe z bezpieczną walidacją formatu.",
    },
    trade_professional: {
      title: "Rejestracja profesjonalisty",
      description: "Dla licencjonowanych fachowców z zawodem i uprawnieniami.",
    },
    document_verification: {
      title: "Weryfikacja dokumentów firmowych",
      description: "Kontakt plus bezpieczne przesyłanie dokumentów (Premium).",
    },
    shopify_b2b_company: {
      title: "Firma B2B Shopify",
      description: "Pola firmy do utworzenia firmy B2B Shopify Plus po zatwierdzeniu.",
    },
  },
  pt: {
    blank: {
      title: "Formulário de registo em branco",
      description: "Comece com campos de contacto essenciais e personalize tudo.",
    },
    wholesale: {
      title: "Registo grossista",
      description: "Recolha empresa, NIF/IVA e preferências de encomenda para grossistas.",
    },
    b2b_customer: {
      title: "Pedido de cliente B2B",
      description: "Pedido multietapas com perfil, empresa e morada.",
    },
    retail: {
      title: "Registo retalhista",
      description: "Inscrição leve para compradores retalhistas com dados de loja opcionais.",
    },
    distributor: {
      title: "Candidatura de distribuidor",
      description: "Processo passo a passo com territórios e volumes.",
    },
    vat_business: {
      title: "IVA e registo empresarial",
      description: "Identificadores empresariais com validação de formato segura.",
    },
    trade_professional: {
      title: "Registo profissional de ofício",
      description: "Para profissionais licenciados com ofício e credenciais.",
    },
    document_verification: {
      title: "Verificação de documentos empresariais",
      description: "Contactos mais carregamento seguro de documentos (Premium).",
    },
    shopify_b2b_company: {
      title: "Empresa B2B Shopify",
      description: "Campos de empresa para criação B2B Shopify Plus na aprovação.",
    },
  },
};

export function getTemplateGalleryUiStrings(lang: string): TemplateGalleryUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function localizeTemplateCopy(
  templateId: string,
  lang: string,
  fallback: { title: string; description: string },
): { title: string; description: string } {
  const code = normalizeLangCode(lang) || "en";
  const fromLang = TEMPLATE_COPY_BY_LANG[code as Lang]?.[templateId];
  if (fromLang) return fromLang;
  return TEMPLATE_COPY_EN[templateId] || fallback;
}

export function localizeTemplateCategory(
  category: TemplateCategoryId | "all",
  ui: TemplateGalleryUiStrings,
): string {
  switch (category) {
    case "all":
      return ui.categoryAll;
    case "starter":
      return ui.categoryStarter;
    case "wholesale":
      return ui.categoryWholesale;
    case "b2b":
      return ui.categoryB2b;
    case "retail":
      return ui.categoryRetail;
    case "trade":
      return ui.categoryTrade;
    case "compliance":
      return ui.categoryCompliance;
    default:
      return category;
  }
}

export function formatTemplateCount(template: string, count: number): string {
  return template.replace("{count}", String(count));
}
