import path from "node:path";
import { emitAdminI18nTs } from "./lib/admin-i18n-gen-lib.mjs";

const root = path.resolve(import.meta.dirname, "..");

const en = {
  pageTitle: "Form configuration",
  createForm: "Create form",
  loadError: "Could not load forms",
  loadErrorHeading: "Could not load forms",
  deleteForm: "Delete form?",
  createFormModal: "Create form",
  upgradeMoreForms: "Upgrade to create more forms",
  upgradeMoreFormsBody:
    "You're on Basic (one form). Create another form, clone, or use multi-step only after upgrading.",
  unlockFeatures: "Unlock more features",
  upgradePlan: "Upgrade plan",
  themeBannerBody:
    "In Theme Editor, open App embeds and enable Approvefy. Use Form to display only when you want a specific Form ID; leave it blank to use the default form.",
  customizeTheme: "Customize theme",
  noForms: "No forms configured",
  noFormsBody: "Build your first registration form to start collecting B2B customer applications.",
  colFormId: "Form ID",
  colName: "Name",
  colFormType: "Form type",
  colStatus: "Status",
  colActions: "Actions",
  copyFormIdAria: "Copy form ID for app embed",
  formIdCopiedToast:
    "Form ID copied. Paste it in the theme app embed block (Form to display).",
  lockedBasic: "Locked (Basic)",
  enabled: "Enabled",
  disabled: "Disabled",
  editFormAria: "Edit form",
  editFormUpgradeAria: "Edit form (upgrade required)",
  cloneFormAria: "Clone form",
  cloneFormUpgradeAria: "Clone form (upgrade required)",
  deleteFormAria: "Delete form",
  formClonedToast: "Form cloned successfully. The new form appears in the list.",
  formDeletedToast: "Form deleted.",
  wholesaleFormLabel: "Wholesale registration form",
  multiStepLabel: "Multi-step form",
  companyFormLabel: "Shopify B2B company",
  wholesaleCreateDesc:
    "Streamline onboarding for retailers and distributors with a customizable registration form.",
  wholesaleHighlight1: "Collect custom business details and documents",
  wholesaleHighlight2: "Review and approve applicants before granting access",
  wholesaleCta: "Create wholesale form",
  companyCreateDesc:
    "Collect company details on your storefront, then create a Shopify B2B company once approved.",
  companyHighlight1: "Captures company profile, contact, and tax ID",
  companyHighlight2: "Creates a Shopify B2B company automatically on approval",
  companyCta: "Create B2B company form",
  basicOneFormBanner:
    "Basic includes one registration form. Upgrade to add more forms and multi-step layouts.",
  basicOneFormBannerBody:
    "Basic includes one registration form. Upgrade to add more forms and multi-step layouts.",
  basicEmptyUpgradeBody:
    "Basic includes one registration form. Upgrade on Pricing to duplicate or add more.",
  loadingForms: "Loading forms...",
  deleteConfirmBody: "This cannot be undone.",
  cancel: "Cancel",
  confirm: "Delete",
  refreshTryAgain: "Refresh the page or try again in a moment.",
  selectFormType: "Select the type of registration form you want to add to your storefront.",
  deleteConfirmNamed: 'Are you sure you want to delete "{name}"? This cannot be undone.',
  upgradeCreateHeading: "Upgrade to create more forms",
  upgradeCreateBody:
    "Basic includes one registration form. Upgrade to Standard to add more forms and B2B workflows.",
  selectedSuffix: " (selected)",
};

const locales = {
  fr: {
    pageTitle: "Configuration des formulaires",
    createForm: "Créer un formulaire",
    loadError: "Impossible de charger les formulaires",
    loadErrorHeading: "Impossible de charger les formulaires",
    deleteForm: "Supprimer le formulaire ?",
    createFormModal: "Créer un formulaire",
    upgradeMoreForms: "Mettre à niveau pour créer d'autres formulaires",
    upgradeMoreFormsBody:
      "Vous êtes sur Basic (un formulaire). Créez un autre formulaire, dupliquez ou utilisez le multi-étapes uniquement après une mise à niveau.",
    unlockFeatures: "Débloquer plus de fonctionnalités",
    upgradePlan: "Mettre à niveau",
    themeBannerBody:
      "Dans l'éditeur de thème, ouvrez Intégrations d'application et activez Approvefy. Utilisez Formulaire à afficher uniquement pour un ID de formulaire précis ; laissez vide pour le formulaire par défaut.",
    customizeTheme: "Personnaliser le thème",
    noForms: "Aucun formulaire configuré",
    noFormsBody:
      "Créez votre premier formulaire d'inscription pour commencer à collecter des demandes clients B2B.",
    colFormId: "ID du formulaire",
    colName: "Nom",
    colFormType: "Type de formulaire",
    colStatus: "Statut",
    colActions: "Actions",
    copyFormIdAria: "Copier l'ID du formulaire pour l'intégration",
    formIdCopiedToast:
      "ID du formulaire copié. Collez-le dans le bloc d'intégration (Formulaire à afficher).",
    lockedBasic: "Verrouillé (Basic)",
    enabled: "Activé",
    disabled: "Désactivé",
    editFormAria: "Modifier le formulaire",
    editFormUpgradeAria: "Modifier le formulaire (mise à niveau requise)",
    cloneFormAria: "Dupliquer le formulaire",
    cloneFormUpgradeAria: "Dupliquer le formulaire (mise à niveau requise)",
    deleteFormAria: "Supprimer le formulaire",
    formClonedToast: "Formulaire dupliqué. Le nouveau formulaire apparaît dans la liste.",
    formDeletedToast: "Formulaire supprimé.",
    wholesaleFormLabel: "Formulaire d'inscription en gros",
    multiStepLabel: "Formulaire en plusieurs étapes",
    companyFormLabel: "Entreprise B2B Shopify",
    wholesaleCreateDesc:
      "Simplifiez l'intégration des détaillants et distributeurs avec un formulaire d'inscription personnalisable.",
    wholesaleHighlight1: "Collectez des informations commerciales et documents sur mesure",
    wholesaleHighlight2: "Examinez et approuvez les candidats avant d'accorder l'accès",
    wholesaleCta: "Créer un formulaire grossiste",
    companyCreateDesc:
      "Collectez les informations d'entreprise sur votre boutique, puis créez une entreprise B2B Shopify une fois approuvé.",
    companyHighlight1: "Capture le profil d'entreprise, le contact et l'identifiant fiscal",
    companyHighlight2: "Crée automatiquement une entreprise B2B Shopify à l'approbation",
    companyCta: "Créer un formulaire entreprise B2B",
    basicOneFormBanner:
      "Basic inclut un formulaire d'inscription. Mettez à niveau pour ajouter des formulaires et des mises en page multi-étapes.",
    basicOneFormBannerBody:
      "Basic inclut un formulaire d'inscription. Mettez à niveau pour ajouter des formulaires et des mises en page multi-étapes.",
    basicEmptyUpgradeBody:
      "Basic inclut un formulaire d'inscription. Mettez à niveau dans Tarifs pour dupliquer ou en ajouter.",
    loadingForms: "Chargement des formulaires…",
    deleteConfirmBody: "Cette action est irréversible.",
    cancel: "Annuler",
    confirm: "Supprimer",
    refreshTryAgain: "Actualisez la page ou réessayez dans un instant.",
    selectFormType:
      "Sélectionnez le type de formulaire d'inscription à ajouter à votre boutique en ligne.",
    deleteConfirmNamed:
      'Voulez-vous vraiment supprimer « {name} » ? Cette action est irréversible.',
    upgradeCreateHeading: "Mettre à niveau pour créer d'autres formulaires",
    upgradeCreateBody:
      "Basic inclut un formulaire d'inscription. Passez à Standard pour ajouter des formulaires et des workflows B2B.",
    selectedSuffix: " (sélectionné)",
  },
  de: {
    pageTitle: "Formularkonfiguration",
    createForm: "Formular erstellen",
    loadError: "Formulare konnten nicht geladen werden",
    loadErrorHeading: "Formulare konnten nicht geladen werden",
    deleteForm: "Formular löschen?",
    createFormModal: "Formular erstellen",
    upgradeMoreForms: "Upgrade, um weitere Formulare zu erstellen",
    upgradeMoreFormsBody:
      "Sie nutzen Basic (ein Formular). Weitere Formulare, Klonen oder Mehrstufig erst nach einem Upgrade.",
    unlockFeatures: "Weitere Funktionen freischalten",
    upgradePlan: "Plan upgraden",
    themeBannerBody:
      "Öffnen Sie im Theme-Editor App-Einbettungen und aktivieren Sie Approvefy. Nutzen Sie „Anzuzeigendes Formular“ nur für eine bestimmte Formular-ID; leer lassen für das Standardformular.",
    customizeTheme: "Theme anpassen",
    noForms: "Keine Formulare konfiguriert",
    noFormsBody:
      "Erstellen Sie Ihr erstes Registrierungsformular, um B2B-Kundenanfragen zu sammeln.",
    colFormId: "Formular-ID",
    colName: "Bezeichnung",
    colFormType: "Formulartyp",
    colStatus: "Status",
    colActions: "Aktionen",
    copyFormIdAria: "Formular-ID für App-Einbettung kopieren",
    formIdCopiedToast:
      "Formular-ID kopiert. Fügen Sie sie im App-Einbettungsblock (Anzuzeigendes Formular) ein.",
    lockedBasic: "Gesperrt (Basic)",
    enabled: "Aktiviert",
    disabled: "Deaktiviert",
    editFormAria: "Formular bearbeiten",
    editFormUpgradeAria: "Formular bearbeiten (Upgrade erforderlich)",
    cloneFormAria: "Formular klonen",
    cloneFormUpgradeAria: "Formular klonen (Upgrade erforderlich)",
    deleteFormAria: "Formular löschen",
    formClonedToast: "Formular erfolgreich geklont. Das neue Formular erscheint in der Liste.",
    formDeletedToast: "Formular gelöscht.",
    wholesaleFormLabel: "Großhandels-Registrierungsformular",
    multiStepLabel: "Mehrstufiges Formular",
    companyFormLabel: "Shopify B2B-Unternehmen",
    wholesaleCreateDesc:
      "Vereinfachen Sie das Onboarding für Händler und Distributoren mit einem anpassbaren Registrierungsformular.",
    wholesaleHighlight1: "Individuelle Geschäftsdaten und Dokumente erfassen",
    wholesaleHighlight2: "Bewerber prüfen und freigeben, bevor Zugriff gewährt wird",
    wholesaleCta: "Großhandelsformular erstellen",
    companyCreateDesc:
      "Erfassen Sie Unternehmensdaten im Storefront und erstellen Sie nach Freigabe ein Shopify-B2B-Unternehmen.",
    companyHighlight1: "Erfasst Unternehmensprofil, Kontakt und Steuer-ID",
    companyHighlight2: "Erstellt bei Freigabe automatisch ein Shopify-B2B-Unternehmen",
    companyCta: "B2B-Unternehmensformular erstellen",
    basicOneFormBanner:
      "Basic enthält ein Registrierungsformular. Upgraden Sie, um weitere Formulare und Mehrstufig-Layouts hinzuzufügen.",
    basicOneFormBannerBody:
      "Basic enthält ein Registrierungsformular. Upgraden Sie, um weitere Formulare und Mehrstufig-Layouts hinzuzufügen.",
    basicEmptyUpgradeBody:
      "Basic enthält ein Registrierungsformular. Upgraden Sie unter Preise, um zu duplizieren oder mehr hinzuzufügen.",
    loadingForms: "Formulare werden geladen…",
    deleteConfirmBody: "Dies kann nicht rückgängig gemacht werden.",
    cancel: "Abbrechen",
    confirm: "Löschen",
    refreshTryAgain: "Seite aktualisieren oder gleich erneut versuchen.",
    selectFormType:
      "Wählen Sie den Registrierungsformulartyp für Ihren Online-Shop.",
    deleteConfirmNamed:
      'Möchten Sie „{name}" wirklich löschen? Dies kann nicht rückgängig gemacht werden.',
    upgradeCreateHeading: "Upgrade, um weitere Formulare zu erstellen",
    upgradeCreateBody:
      "Basic enthält ein Registrierungsformular. Upgraden Sie auf Standard für weitere Formulare und B2B-Workflows.",
    selectedSuffix: " (ausgewählt)",
  },
  es: {
    pageTitle: "Configuración de formularios",
    createForm: "Crear formulario",
    loadError: "No se pudieron cargar los formularios",
    loadErrorHeading: "No se pudieron cargar los formularios",
    deleteForm: "¿Eliminar formulario?",
    createFormModal: "Crear formulario",
    upgradeMoreForms: "Actualice el plan para crear más formularios",
    upgradeMoreFormsBody:
      "Está en Basic (un formulario). Cree otro formulario, clone o use multietapa solo después de actualizar.",
    unlockFeatures: "Desbloquear más funciones",
    upgradePlan: "Actualizar plan",
    themeBannerBody:
      "En el editor de temas, abra Integraciones de app y active Approvefy. Use Formulario a mostrar solo para un ID concreto; déjelo vacío para el formulario predeterminado.",
    customizeTheme: "Personalizar tema",
    noForms: "No hay formularios configurados",
    noFormsBody:
      "Cree su primer formulario de registro para empezar a recibir solicitudes B2B.",
    colFormId: "ID del formulario",
    colName: "Nombre",
    colFormType: "Tipo de formulario",
    colStatus: "Estado",
    colActions: "Acciones",
    copyFormIdAria: "Copiar ID del formulario para la integración",
    formIdCopiedToast:
      "ID copiado. Péguelo en el bloque de integración (Formulario a mostrar).",
    lockedBasic: "Bloqueado (Basic)",
    enabled: "Activado",
    disabled: "Desactivado",
    editFormAria: "Editar formulario",
    editFormUpgradeAria: "Editar formulario (se requiere actualización)",
    cloneFormAria: "Clonar formulario",
    cloneFormUpgradeAria: "Clonar formulario (se requiere actualización)",
    deleteFormAria: "Eliminar formulario",
    formClonedToast: "Formulario clonado correctamente. El nuevo formulario aparece en la lista.",
    formDeletedToast: "Formulario eliminado.",
    wholesaleFormLabel: "Formulario de registro mayorista",
    multiStepLabel: "Formulario multietapa",
    companyFormLabel: "Empresa B2B de Shopify",
    wholesaleCreateDesc:
      "Agilice la incorporación de minoristas y distribuidores con un formulario de registro personalizable.",
    wholesaleHighlight1: "Recopile datos comerciales y documentos personalizados",
    wholesaleHighlight2: "Revise y apruebe solicitantes antes de conceder acceso",
    wholesaleCta: "Crear formulario mayorista",
    companyCreateDesc:
      "Recopile datos de la empresa en su tienda y cree una empresa B2B de Shopify tras la aprobación.",
    companyHighlight1: "Captura perfil de empresa, contacto e ID fiscal",
    companyHighlight2: "Crea automáticamente una empresa B2B de Shopify al aprobar",
    companyCta: "Crear formulario de empresa B2B",
    basicOneFormBanner:
      "Basic incluye un formulario de registro. Actualice para añadir más formularios y diseños multietapa.",
    basicOneFormBannerBody:
      "Basic incluye un formulario de registro. Actualice para añadir más formularios y diseños multietapa.",
    basicEmptyUpgradeBody:
      "Basic incluye un formulario de registro. Actualice en Precios para duplicar o añadir más.",
    loadingForms: "Cargando formularios…",
    deleteConfirmBody: "Esta acción no se puede deshacer.",
    cancel: "Cancelar",
    confirm: "Eliminar",
    refreshTryAgain: "Actualice la página o inténtelo de nuevo en un momento.",
    selectFormType:
      "Seleccione el tipo de formulario de registro que desea añadir a su tienda.",
    deleteConfirmNamed:
      '¿Seguro que desea eliminar «{name}»? Esta acción no se puede deshacer.',
    upgradeCreateHeading: "Actualice el plan para crear más formularios",
    upgradeCreateBody:
      "Basic incluye un formulario de registro. Pase a Standard para más formularios y flujos B2B.",
    selectedSuffix: " (seleccionado)",
  },
  it: {
    pageTitle: "Configurazione moduli",
    createForm: "Crea modulo",
    loadError: "Impossibile caricare i moduli",
    loadErrorHeading: "Impossibile caricare i moduli",
    deleteForm: "Eliminare il modulo?",
    createFormModal: "Crea modulo",
    upgradeMoreForms: "Esegui l'upgrade per creare altri moduli",
    upgradeMoreFormsBody:
      "Sei su Basic (un modulo). Crea un altro modulo, clona o usa multistep solo dopo l'upgrade.",
    unlockFeatures: "Sblocca altre funzioni",
    upgradePlan: "Aggiorna piano",
    themeBannerBody:
      "Nell'editor del tema, apri Incorporamenti app e abilita Approvefy. Usa Modulo da mostrare solo per un ID specifico; lascia vuoto per il modulo predefinito.",
    customizeTheme: "Personalizza tema",
    noForms: "Nessun modulo configurato",
    noFormsBody:
      "Crea il primo modulo di registrazione per raccogliere richieste clienti B2B.",
    colFormId: "ID modulo",
    colName: "Nome",
    colFormType: "Tipo di modulo",
    colStatus: "Stato",
    colActions: "Azioni",
    copyFormIdAria: "Copia ID modulo per incorporamento",
    formIdCopiedToast:
      "ID modulo copiato. Incollalo nel blocco incorporamento (Modulo da mostrare).",
    lockedBasic: "Bloccato (Basic)",
    enabled: "Abilitato",
    disabled: "Disabilitato",
    editFormAria: "Modifica modulo",
    editFormUpgradeAria: "Modifica modulo (upgrade richiesto)",
    cloneFormAria: "Clona modulo",
    cloneFormUpgradeAria: "Clona modulo (upgrade richiesto)",
    deleteFormAria: "Elimina modulo",
    formClonedToast: "Modulo clonato. Il nuovo modulo compare nell'elenco.",
    formDeletedToast: "Modulo eliminato.",
    wholesaleFormLabel: "Modulo di registrazione all'ingrosso",
    multiStepLabel: "Modulo multistep",
    companyFormLabel: "Azienda B2B Shopify",
    wholesaleCreateDesc:
      "Semplifica l'onboarding di rivenditori e distributori con un modulo di registrazione personalizzabile.",
    wholesaleHighlight1: "Raccogli dati aziendali e documenti personalizzati",
    wholesaleHighlight2: "Esamina e approva i candidati prima di concedere l'accesso",
    wholesaleCta: "Crea modulo all'ingrosso",
    companyCreateDesc:
      "Raccogli i dati aziendali sullo storefront e crea un'azienda B2B Shopify dopo l'approvazione.",
    companyHighlight1: "Acquisisce profilo azienda, contatto e partita IVA",
    companyHighlight2: "Crea automaticamente un'azienda B2B Shopify all'approvazione",
    companyCta: "Crea modulo azienda B2B",
    basicOneFormBanner:
      "Basic include un modulo di registrazione. Esegui l'upgrade per altri moduli e layout multistep.",
    basicOneFormBannerBody:
      "Basic include un modulo di registrazione. Esegui l'upgrade per altri moduli e layout multistep.",
    basicEmptyUpgradeBody:
      "Basic include un modulo di registrazione. Esegui l'upgrade in Prezzi per duplicare o aggiungerne.",
    loadingForms: "Caricamento moduli…",
    deleteConfirmBody: "Questa azione non può essere annullata.",
    cancel: "Annulla",
    confirm: "Elimina",
    refreshTryAgain: "Aggiorna la pagina o riprova tra poco.",
    selectFormType:
      "Seleziona il tipo di modulo di registrazione da aggiungere al tuo negozio.",
    deleteConfirmNamed:
      'Eliminare «{name}»? Questa azione non può essere annullata.',
    upgradeCreateHeading: "Esegui l'upgrade per creare altri moduli",
    upgradeCreateBody:
      "Basic include un modulo di registrazione. Passa a Standard per più moduli e workflow B2B.",
    selectedSuffix: " (selezionato)",
  },
  nl: {
    pageTitle: "Formulierconfiguratie",
    createForm: "Formulier maken",
    loadError: "Formulieren konden niet worden geladen",
    loadErrorHeading: "Formulieren konden niet worden geladen",
    deleteForm: "Formulier verwijderen?",
    createFormModal: "Formulier maken",
    upgradeMoreForms: "Upgrade om meer formulieren te maken",
    upgradeMoreFormsBody:
      "Je gebruikt Basic (één formulier). Maak pas een tweede formulier, kloon of gebruik meerstaps na een upgrade.",
    unlockFeatures: "Meer functies ontgrendelen",
    upgradePlan: "Plan upgraden",
    themeBannerBody:
      "Open in de thema-editor App-integraties en schakel Approvefy in. Gebruik Weer te geven formulier alleen voor een specifiek formulier-ID; laat leeg voor het standaardformulier.",
    customizeTheme: "Thema aanpassen",
    noForms: "Geen formulieren geconfigureerd",
    noFormsBody:
      "Maak je eerste registratieformulier om B2B-aanvragen te verzamelen.",
    colFormId: "Formulier-ID",
    colName: "Naam",
    colFormType: "Formuliertype",
    colStatus: "Status",
    colActions: "Acties",
    copyFormIdAria: "Formulier-ID kopiëren voor app-integratie",
    formIdCopiedToast:
      "Formulier-ID gekopieerd. Plak in het app-integratieblok (Weer te geven formulier).",
    lockedBasic: "Vergrendeld (Basic)",
    enabled: "Ingeschakeld",
    disabled: "Uitgeschakeld",
    editFormAria: "Formulier bewerken",
    editFormUpgradeAria: "Formulier bewerken (upgrade vereist)",
    cloneFormAria: "Formulier klonen",
    cloneFormUpgradeAria: "Formulier klonen (upgrade vereist)",
    deleteFormAria: "Formulier verwijderen",
    formClonedToast: "Formulier gekloond. Het nieuwe formulier staat in de lijst.",
    formDeletedToast: "Formulier verwijderd.",
    wholesaleFormLabel: "Groothandelsregistratieformulier",
    multiStepLabel: "Meerstapsformulier",
    companyFormLabel: "Shopify B2B-bedrijf",
    wholesaleCreateDesc:
      "Stroomlijn onboarding voor retailers en distributeurs met een aanpasbaar registratieformulier.",
    wholesaleHighlight1: "Verzamel aangepaste bedrijfsgegevens en documenten",
    wholesaleHighlight2: "Beoordeel en keur aanvragers goed voordat je toegang geeft",
    wholesaleCta: "Groothandsformulier maken",
    companyCreateDesc:
      "Verzamel bedrijfsgegevens in je storefront en maak na goedkeuring een Shopify B2B-bedrijf.",
    companyHighlight1: "Leg bedrijfsprofiel, contact en btw-nummer vast",
    companyHighlight2: "Maakt bij goedkeuring automatisch een Shopify B2B-bedrijf",
    companyCta: "B2B-bedrijfsformulier maken",
    basicOneFormBanner:
      "Basic bevat één registratieformulier. Upgrade om meer formulieren en meerstapslayouts toe te voegen.",
    basicOneFormBannerBody:
      "Basic bevat één registratieformulier. Upgrade om meer formulieren en meerstapslayouts toe te voegen.",
    basicEmptyUpgradeBody:
      "Basic bevat één registratieformulier. Upgrade onder Prijzen om te dupliceren of meer toe te voegen.",
    loadingForms: "Formulieren laden…",
    deleteConfirmBody: "Dit kan niet ongedaan worden gemaakt.",
    cancel: "Annuleren",
    confirm: "Verwijderen",
    refreshTryAgain: "Vernieuw de pagina of probeer het zo opnieuw.",
    selectFormType:
      "Kies het type registratieformulier voor je webshop.",
    deleteConfirmNamed:
      'Weet je zeker dat je «{name}» wilt verwijderen? Dit kan niet ongedaan worden gemaakt.',
    upgradeCreateHeading: "Upgrade om meer formulieren te maken",
    upgradeCreateBody:
      "Basic bevat één registratieformulier. Upgrade naar Standard voor meer formulieren en B2B-workflows.",
    selectedSuffix: " (geselecteerd)",
  },
  pl: {
    pageTitle: "Konfiguracja formularzy",
    createForm: "Utwórz formularz",
    loadError: "Nie udało się wczytać formularzy",
    loadErrorHeading: "Nie udało się wczytać formularzy",
    deleteForm: "Usunąć formularz?",
    createFormModal: "Utwórz formularz",
    upgradeMoreForms: "Ulepsz plan, aby tworzyć więcej formularzy",
    upgradeMoreFormsBody:
      "Masz Basic (jeden formularz). Utwórz kolejny, sklonuj lub użyj wieloetapowego dopiero po ulepszeniu.",
    unlockFeatures: "Odblokuj więcej funkcji",
    upgradePlan: "Ulepsz plan",
    themeBannerBody:
      "W edytorze motywu otwórz Osadzenia aplikacji i włącz Approvefy. Pole Formularz do wyświetlenia używaj tylko dla konkretnego ID; zostaw puste dla domyślnego formularza.",
    customizeTheme: "Dostosuj motyw",
    noForms: "Brak skonfigurowanych formularzy",
    noFormsBody:
      "Utwórz pierwszy formularz rejestracji, aby zbierać wnioski B2B.",
    colFormId: "ID formularza",
    colName: "Nazwa",
    colFormType: "Typ formularza",
    colStatus: "Status",
    colActions: "Akcje",
    copyFormIdAria: "Kopiuj ID formularza do osadzenia",
    formIdCopiedToast:
      "Skopiowano ID formularza. Wklej w bloku osadzenia (Formularz do wyświetlenia).",
    lockedBasic: "Zablokowane (Basic)",
    enabled: "Włączone",
    disabled: "Wyłączone",
    editFormAria: "Edytuj formularz",
    editFormUpgradeAria: "Edytuj formularz (wymagane ulepszenie)",
    cloneFormAria: "Klonuj formularz",
    cloneFormUpgradeAria: "Klonuj formularz (wymagane ulepszenie)",
    deleteFormAria: "Usuń formularz",
    formClonedToast: "Formularz sklonowany. Nowy formularz pojawi się na liście.",
    formDeletedToast: "Formularz usunięty.",
    wholesaleFormLabel: "Formularz rejestracji hurtowej",
    multiStepLabel: "Formularz wieloetapowy",
    companyFormLabel: "Firma B2B Shopify",
    wholesaleCreateDesc:
      "Usprawnij onboarding detalistów i dystrybutorów dzięki konfigurowalnemu formularzowi rejestracji.",
    wholesaleHighlight1: "Zbieraj niestandardowe dane firmowe i dokumenty",
    wholesaleHighlight2: "Sprawdzaj i zatwierdzaj wnioskodawców przed przyznaniem dostępu",
    wholesaleCta: "Utwórz formularz hurtowy",
    companyCreateDesc:
      "Zbieraj dane firmy w sklepie, a po zatwierdzeniu utwórz firmę B2B Shopify.",
    companyHighlight1: "Rejestruje profil firmy, kontakt i NIP",
    companyHighlight2: "Automatycznie tworzy firmę B2B Shopify po zatwierdzeniu",
    companyCta: "Utwórz formularz firmy B2B",
    basicOneFormBanner:
      "Basic obejmuje jeden formularz rejestracji. Ulepsz, aby dodać więcej formularzy i układów wieloetapowych.",
    basicOneFormBannerBody:
      "Basic obejmuje jeden formularz rejestracji. Ulepsz, aby dodać więcej formularzy i układów wieloetapowych.",
    basicEmptyUpgradeBody:
      "Basic obejmuje jeden formularz rejestracji. Ulepsz w Cennik, aby duplikować lub dodać więcej.",
    loadingForms: "Wczytywanie formularzy…",
    deleteConfirmBody: "Tej operacji nie można cofnąć.",
    cancel: "Anuluj",
    confirm: "Usuń",
    refreshTryAgain: "Odśwież stronę lub spróbuj ponownie za chwilę.",
    selectFormType:
      "Wybierz typ formularza rejestracji do dodania w sklepie.",
    deleteConfirmNamed:
      'Czy na pewno usunąć „{name}"? Tej operacji nie można cofnąć.',
    upgradeCreateHeading: "Ulepsz plan, aby tworzyć więcej formularzy",
    upgradeCreateBody:
      "Basic obejmuje jeden formularz rejestracji. Przejdź na Standard, aby dodać formularze i workflow B2B.",
    selectedSuffix: " (wybrano)",
  },
  pt: {
    pageTitle: "Configuração de formulários",
    createForm: "Criar formulário",
    loadError: "Não foi possível carregar os formulários",
    loadErrorHeading: "Não foi possível carregar os formulários",
    deleteForm: "Eliminar formulário?",
    createFormModal: "Criar formulário",
    upgradeMoreForms: "Atualize o plano para criar mais formulários",
    upgradeMoreFormsBody:
      "Está no Basic (um formulário). Crie outro, clone ou use multietapas só depois de atualizar.",
    unlockFeatures: "Desbloquear mais funcionalidades",
    upgradePlan: "Atualizar plano",
    themeBannerBody:
      "No editor de temas, abra Incorporações de app e ative a Approvefy. Use Formulário a apresentar só para um ID específico; deixe vazio para o formulário predefinido.",
    customizeTheme: "Personalizar tema",
    noForms: "Nenhum formulário configurado",
    noFormsBody:
      "Crie o primeiro formulário de registo para começar a recolher candidaturas B2B.",
    colFormId: "ID do formulário",
    colName: "Nome",
    colFormType: "Tipo de formulário",
    colStatus: "Estado",
    colActions: "Ações",
    copyFormIdAria: "Copiar ID do formulário para incorporação",
    formIdCopiedToast:
      "ID copiado. Cole no bloco de incorporação (Formulário a apresentar).",
    lockedBasic: "Bloqueado (Basic)",
    enabled: "Ativado",
    disabled: "Desativado",
    editFormAria: "Editar formulário",
    editFormUpgradeAria: "Editar formulário (atualização necessária)",
    cloneFormAria: "Clonar formulário",
    cloneFormUpgradeAria: "Clonar formulário (atualização necessária)",
    deleteFormAria: "Eliminar formulário",
    formClonedToast: "Formulário clonado. O novo formulário aparece na lista.",
    formDeletedToast: "Formulário eliminado.",
    wholesaleFormLabel: "Formulário de registo por grosso",
    multiStepLabel: "Formulário multietapas",
    companyFormLabel: "Empresa B2B Shopify",
    wholesaleCreateDesc:
      "Simplifique a integração de retalhistas e distribuidores com um formulário de registo personalizável.",
    wholesaleHighlight1: "Recolha dados comerciais e documentos personalizados",
    wholesaleHighlight2: "Reveja e aprove candidatos antes de conceder acesso",
    wholesaleCta: "Criar formulário por grosso",
    companyCreateDesc:
      "Recolha dados da empresa na loja e crie uma empresa B2B Shopify após aprovação.",
    companyHighlight1: "Captura perfil da empresa, contacto e NIF",
    companyHighlight2: "Cria automaticamente uma empresa B2B Shopify na aprovação",
    companyCta: "Criar formulário de empresa B2B",
    basicOneFormBanner:
      "O Basic inclui um formulário de registo. Atualize para adicionar mais formulários e layouts multietapas.",
    basicOneFormBannerBody:
      "O Basic inclui um formulário de registo. Atualize para adicionar mais formulários e layouts multietapas.",
    basicEmptyUpgradeBody:
      "O Basic inclui um formulário de registo. Atualize em Preços para duplicar ou adicionar mais.",
    loadingForms: "A carregar formulários…",
    deleteConfirmBody: "Esta ação não pode ser anulada.",
    cancel: "Cancelar",
    confirm: "Eliminar",
    refreshTryAgain: "Atualize a página ou tente novamente dentro de momentos.",
    selectFormType:
      "Selecione o tipo de formulário de registo a adicionar à loja.",
    deleteConfirmNamed:
      'Tem a certeza de que deseja eliminar «{name}»? Esta ação não pode ser anulada.',
    upgradeCreateHeading: "Atualize o plano para criar mais formulários",
    upgradeCreateBody:
      "O Basic inclui um formulário de registo. Passe para Standard para mais formulários e fluxos B2B.",
    selectedSuffix: " (selecionado)",
  },
};

const extraTs = `
export function formTypeLabelFromConfig(value: string, ui: FormConfigUiStrings): string {
  const v = (value || "").toLowerCase();
  if (v === "wholesale") return ui.wholesaleFormLabel;
  if (v === "multi_step") return ui.multiStepLabel;
  if (v === "company") return ui.companyFormLabel;
  return value;
}

export type CreateFormOptionId = "wholesale" | "company";

export function getCreateFormOptions(
  ui: FormConfigUiStrings,
): Array<{
  id: CreateFormOptionId;
  label: string;
  icon: "forms" | "organization";
  description: string;
  highlights: string[];
  ctaLabel: string;
}> {
  return [
    {
      id: "wholesale",
      label: ui.wholesaleFormLabel,
      icon: "forms",
      description: ui.wholesaleCreateDesc,
      highlights: [ui.wholesaleHighlight1, ui.wholesaleHighlight2],
      ctaLabel: ui.wholesaleCta,
    },
    {
      id: "company",
      label: ui.companyFormLabel,
      icon: "organization",
      description: ui.companyCreateDesc,
      highlights: [ui.companyHighlight1, ui.companyHighlight2],
      ctaLabel: ui.companyCta,
    },
  ];
}
`;

const n = emitAdminI18nTs({
  root,
  outFile: "app/lib/form-config-ui-i18n.ts",
  typeName: "FormConfigUiStrings",
  getterName: "getFormConfigUiStrings",
  cacheBaseName: "form-config-ui-i18n",
  en,
  locales,
  extraTs,
});
console.log("form-config keys:", n);