/**
 * Admin Settings → Checkout Protection section labels.
 * Follows merchant default language; native checkout message *content* remains merchant-editable
 * (and defaults stay English until customized — Shopify Function has no locale packs).
 */
import { normalizeLangCode } from "./languages";

export type SettingsCheckoutUiStrings = {
  statusHeading: string;
  statusSubheading: string;
  permissionNeededHeading: string;
  permissionNeededBody: string;
  shopifyPlanLabel: string;
  nativeValidationLabel: string;
  lastVerifiedLabel: string;
  failClosedLabel: string;
  onLabel: string;
  offUnknownLabel: string;
  refreshStatusLabel: string;
  emergencyDisableLabel: string;
  rulesHeading: string;
  rulesSubheading: string;
  protectionModeLabel: string;
  modeOff: string;
  modeTag: string;
  modeStrictB2b: string;
  strictUnavailableHeading: string;
  strictUnavailableFallback: string;
  requireSignInLabel: string;
  requireSignInHelp: string;
  approvedTagsLabel: string;
  approvedTagsHelp: string;
  strictBannerHeading: string;
  strictBannerBody: string;
  matchContactLabel: string;
  matchContactHelp: string;
  nativeMessagesHeading: string;
  nativeMessagesSubheading: string;
  nativeMessagesOffHint: string;
  guestMessageLabel: string;
  unapprovedMessageLabel: string;
  strictMessageLabel: string;
  advancedHeading: string;
  advancedSubheading: string;
  b2bCompaniesLabel: string;
  availableLabel: string;
  notAvailableLabel: string;
  validationFunctionLabel: string;
  installedLabel: string;
  notInstalledLabel: string;
  syncLabel: string;
  matchedLabel: string;
  needsSyncLabel: string;
  remoteLabel: string;
  statusLabel: string;
  lastErrorHeading: string;
  retrySyncLabel: string;
  saveLabel: string;
  saveTurnOffLabel: string;
  refreshLabel: string;
  resyncGuardLabel: string;
  resyncGuardHelp: string;
  savedBanner: string;
  turnedOffBanner: string;
  refreshedBanner: string;
  guardResyncOkBanner: string;
  guardSyncPartialBanner: string;
  confirmStrictHeading: string;
  confirmStrictBody: string;
  confirmStrictFailClosed: string;
  cancelLabel: string;
  turnOnStrictLabel: string;
  emergencyDisableHeading: string;
  emergencyDisableBody: string;
  turnOffNowLabel: string;
  remoteActive: string;
  remoteInactive: string;
  remotePending: string;
  remoteFailed: string;
  remoteNotVerified: string;
  neverVerified: string;
  unknownPlan: string;
};

const EN: SettingsCheckoutUiStrings = {
  statusHeading: "Protection status",
  statusSubheading: "Live status from Shopify checkout validation.",
  permissionNeededHeading: "Permission needed",
  permissionNeededBody: "Re-authorize Approvefy to grant:",
  shopifyPlanLabel: "Shopify plan",
  nativeValidationLabel: "Native validation",
  lastVerifiedLabel: "Last verified",
  failClosedLabel: "Fail-closed",
  onLabel: "On",
  offUnknownLabel: "Off / unknown",
  refreshStatusLabel: "Refresh status",
  emergencyDisableLabel: "Emergency disable",
  rulesHeading: "Protection rules",
  rulesSubheading: "Who can complete checkout.",
  protectionModeLabel: "Protection mode",
  modeOff: "Off",
  modeTag: "Tag protection",
  modeStrictB2b: "Strict B2B",
  strictUnavailableHeading: "Strict B2B unavailable",
  strictUnavailableFallback: "Requires Shopify Plus and New Customer Accounts.",
  requireSignInLabel: "Require customer sign-in",
  requireSignInHelp: "Blocks guest checkout.",
  approvedTagsLabel: "Approved customer tags",
  approvedTagsHelp: "Comma-separated. Customer needs at least one tag.",
  strictBannerHeading: "Strict B2B",
  strictBannerBody: "Only approved company contacts can check out. Tags alone are not enough.",
  matchContactLabel: "Match company contact exactly",
  matchContactHelp: "Recommended. Checkout must match the approved company contact.",
  nativeMessagesHeading: "Native checkout messages",
  nativeMessagesSubheading: "Shown by Shopify when validation blocks checkout.",
  nativeMessagesOffHint: "Turn on a protection mode to customize blocked checkout messages.",
  guestMessageLabel: "Guest message",
  unapprovedMessageLabel: "Unapproved customer message",
  strictMessageLabel: "Strict B2B message",
  advancedHeading: "Advanced settings",
  advancedSubheading: "Capabilities, permissions, and sync details.",
  b2bCompaniesLabel: "B2B companies",
  availableLabel: "Available",
  notAvailableLabel: "Not available",
  validationFunctionLabel: "Validation function",
  installedLabel: "Installed",
  notInstalledLabel: "Not installed",
  syncLabel: "Sync",
  matchedLabel: "Matched",
  needsSyncLabel: "Needs sync",
  remoteLabel: "Remote",
  statusLabel: "Status",
  lastErrorHeading: "Last error",
  retrySyncLabel: "Retry sync",
  saveLabel: "Save",
  saveTurnOffLabel: "Save & turn off",
  refreshLabel: "Refresh",
  resyncGuardLabel: "Resync storefront guard",
  resyncGuardHelp:
    "Republishes Liquid checkout-guard metafields without changing protection mode or fail-closed policy.",
  savedBanner: "Checkout Protection saved.",
  turnedOffBanner: "Checkout Protection turned off.",
  refreshedBanner: "Status refreshed.",
  guardResyncOkBanner: "Storefront checkout guard metafields synchronized.",
  guardSyncPartialBanner:
    "Native validation saved, but storefront checkout-guard metafield sync did not complete. Use Resync storefront guard.",
  confirmStrictHeading: "Turn on Strict B2B?",
  confirmStrictBody:
    "Only approved company contacts can check out. Guests and tag-only customers are blocked.",
  confirmStrictFailClosed:
    "If validation fails, checkout stays blocked until you turn protection off.",
  cancelLabel: "Cancel",
  turnOnStrictLabel: "Turn on Strict B2B",
  emergencyDisableHeading: "Emergency disable?",
  emergencyDisableBody:
    "This turns off Native Checkout Protection immediately. Storefront experience settings are kept; enable protection again when ready.",
  turnOffNowLabel: "Turn off now",
  remoteActive: "Active",
  remoteInactive: "Inactive",
  remotePending: "Pending",
  remoteFailed: "Failed",
  remoteNotVerified: "Not verified active",
  neverVerified: "Never",
  unknownPlan: "Unknown",
};

const BY_LANG: Record<string, Partial<SettingsCheckoutUiStrings>> = {
  fr: {
    statusHeading: "État de la protection",
    statusSubheading: "État en direct de la validation Shopify du paiement.",
    permissionNeededHeading: "Autorisation requise",
    permissionNeededBody: "Réautorisez Approvefy pour accorder :",
    shopifyPlanLabel: "Forfait Shopify",
    nativeValidationLabel: "Validation native",
    lastVerifiedLabel: "Dernière vérification",
    failClosedLabel: "Échec fermé",
    onLabel: "Activé",
    offUnknownLabel: "Désactivé / inconnu",
    refreshStatusLabel: "Actualiser l’état",
    emergencyDisableLabel: "Désactivation d’urgence",
    rulesHeading: "Règles de protection",
    rulesSubheading: "Qui peut finaliser le paiement.",
    protectionModeLabel: "Mode de protection",
    modeOff: "Désactivé",
    modeTag: "Protection par étiquette",
    modeStrictB2b: "B2B strict",
    strictUnavailableHeading: "Strict B2B indisponible",
    strictUnavailableFallback: "Nécessite Shopify Plus et les nouveaux comptes client.",
    requireSignInLabel: "Exiger la connexion client",
    requireSignInHelp: "Bloque le paiement invité.",
    approvedTagsLabel: "Étiquettes client approuvées",
    approvedTagsHelp: "Séparées par des virgules. Le client doit en avoir au moins une.",
    strictBannerHeading: "B2B strict",
    strictBannerBody:
      "Seuls les contacts d’entreprise approuvés peuvent payer. Les étiquettes seules ne suffisent pas.",
    matchContactLabel: "Correspondre exactement au contact d’entreprise",
    matchContactHelp: "Recommandé. Le paiement doit correspondre au contact approuvé.",
    nativeMessagesHeading: "Messages de paiement natifs",
    nativeMessagesSubheading: "Affichés par Shopify lorsque la validation bloque le paiement.",
    nativeMessagesOffHint:
      "Activez un mode de protection pour personnaliser les messages de blocage.",
    guestMessageLabel: "Message invité",
    unapprovedMessageLabel: "Message client non approuvé",
    strictMessageLabel: "Message Strict B2B",
    advancedHeading: "Paramètres avancés",
    advancedSubheading: "Capacités, autorisations et synchronisation.",
    b2bCompaniesLabel: "Entreprises B2B",
    availableLabel: "Disponible",
    notAvailableLabel: "Indisponible",
    validationFunctionLabel: "Fonction de validation",
    installedLabel: "Installée",
    notInstalledLabel: "Non installée",
    syncLabel: "Synchronisation",
    matchedLabel: "Correspond",
    needsSyncLabel: "Sync requise",
    remoteLabel: "Distant",
    statusLabel: "État",
    lastErrorHeading: "Dernière erreur",
    retrySyncLabel: "Réessayer la sync",
    saveLabel: "Enregistrer",
    saveTurnOffLabel: "Enregistrer et désactiver",
    refreshLabel: "Actualiser",
    resyncGuardLabel: "Resynchroniser la garde vitrine",
    resyncGuardHelp:
      "Republie les métachamps Liquid de garde checkout sans modifier le mode de protection ni la politique fail-closed.",
    savedBanner: "Protection du paiement enregistrée.",
    turnedOffBanner: "Protection du paiement désactivée.",
    refreshedBanner: "État actualisé.",
    guardResyncOkBanner: "Métachamps de garde checkout vitrine synchronisés.",
    guardSyncPartialBanner:
      "Validation native enregistrée, mais la sync des métachamps de garde vitrine est incomplète. Utilisez Resynchroniser la garde vitrine.",
    confirmStrictHeading: "Activer Strict B2B ?",
    confirmStrictBody:
      "Seuls les contacts d’entreprise approuvés peuvent payer. Les invités et clients avec seule étiquette sont bloqués.",
    confirmStrictFailClosed:
      "Si la validation échoue, le paiement reste bloqué jusqu’à désactivation de la protection.",
    cancelLabel: "Annuler",
    turnOnStrictLabel: "Activer Strict B2B",
    emergencyDisableHeading: "Désactivation d’urgence ?",
    emergencyDisableBody:
      "Cela désactive immédiatement la protection native. Les réglages d’expérience boutique sont conservés.",
    turnOffNowLabel: "Désactiver maintenant",
    remoteActive: "Actif",
    remoteInactive: "Inactif",
    remotePending: "En attente",
    remoteFailed: "Échec",
    remoteNotVerified: "Non vérifié actif",
    neverVerified: "Jamais",
    unknownPlan: "Inconnu",
  },
  de: {
    statusHeading: "Schutzstatus",
    statusSubheading: "Live-Status der Shopify-Checkout-Validierung.",
    permissionNeededHeading: "Berechtigung erforderlich",
    permissionNeededBody: "Autorisieren Sie Approvefy erneut für:",
    shopifyPlanLabel: "Shopify-Plan",
    nativeValidationLabel: "Native Validierung",
    lastVerifiedLabel: "Zuletzt geprüft",
    failClosedLabel: "Geschlossen bei Fehler",
    onLabel: "An",
    offUnknownLabel: "Aus / unbekannt",
    refreshStatusLabel: "Status aktualisieren",
    emergencyDisableLabel: "Notfall-Deaktivierung",
    rulesHeading: "Schutzregeln",
    rulesSubheading: "Wer den Checkout abschließen darf.",
    protectionModeLabel: "Schutzmodus",
    modeOff: "Aus",
    modeTag: "Tag-Schutz",
    modeStrictB2b: "Strenges B2B",
    strictUnavailableHeading: "Strict B2B nicht verfügbar",
    strictUnavailableFallback: "Erfordert Shopify Plus und neue Kundenkonten.",
    requireSignInLabel: "Kundenanmeldung erforderlich",
    requireSignInHelp: "Blockiert Gast-Checkout.",
    approvedTagsLabel: "Freigegebene Kunden-Tags",
    approvedTagsHelp: "Kommagetrennt. Kunde braucht mindestens einen Tag.",
    strictBannerHeading: "Strenges B2B",
    strictBannerBody:
      "Nur freigegebene Firmenkontakte können auschecken. Tags allein reichen nicht.",
    matchContactLabel: "Firmenkontakt exakt abgleichen",
    matchContactHelp: "Empfohlen. Checkout muss dem freigegebenen Kontakt entsprechen.",
    nativeMessagesHeading: "Native Checkout-Meldungen",
    nativeMessagesSubheading: "Von Shopify angezeigt, wenn Validierung den Checkout blockiert.",
    nativeMessagesOffHint:
      "Aktivieren Sie einen Schutzmodus, um blockierte Checkout-Meldungen anzupassen.",
    guestMessageLabel: "Gast-Nachricht",
    unapprovedMessageLabel: "Nachricht für nicht freigegebene Kunden",
    strictMessageLabel: "Strict-B2B-Nachricht",
    advancedHeading: "Erweiterte Einstellungen",
    advancedSubheading: "Fähigkeiten, Berechtigungen und Sync-Details.",
    b2bCompaniesLabel: "B2B-Unternehmen",
    availableLabel: "Verfügbar",
    notAvailableLabel: "Nicht verfügbar",
    validationFunctionLabel: "Validierungsfunktion",
    installedLabel: "Installiert",
    notInstalledLabel: "Nicht installiert",
    syncLabel: "Synchronisierung",
    matchedLabel: "Übereinstimmend",
    needsSyncLabel: "Sync nötig",
    remoteLabel: "Remote-Status",
    statusLabel: "Status",
    lastErrorHeading: "Letzter Fehler",
    retrySyncLabel: "Sync erneut",
    saveLabel: "Speichern",
    saveTurnOffLabel: "Speichern & ausschalten",
    refreshLabel: "Aktualisieren",
    resyncGuardLabel: "Storefront-Guard neu syncen",
    resyncGuardHelp:
      "Veröffentlicht Liquid-Checkout-Guard-Metafelder erneut, ohne Schutzmodus oder Fail-Closed-Richtlinie zu ändern.",
    savedBanner: "Checkout-Schutz gespeichert.",
    turnedOffBanner: "Checkout-Schutz deaktiviert.",
    refreshedBanner: "Status aktualisiert.",
    guardResyncOkBanner: "Storefront-Checkout-Guard-Metafelder synchronisiert.",
    guardSyncPartialBanner:
      "Native Validierung gespeichert, aber Storefront-Guard-Metafeld-Sync unvollständig. Nutzen Sie Storefront-Guard neu syncen.",
    confirmStrictHeading: "Strict B2B aktivieren?",
    confirmStrictBody:
      "Nur freigegebene Firmenkontakte können auschecken. Gäste und nur-Tag-Kunden werden blockiert.",
    confirmStrictFailClosed:
      "Bei Validierungsfehler bleibt der Checkout blockiert, bis Sie den Schutz ausschalten.",
    cancelLabel: "Abbrechen",
    turnOnStrictLabel: "Strict B2B aktivieren",
    emergencyDisableHeading: "Notfall-Deaktivierung?",
    emergencyDisableBody:
      "Schaltet den nativen Checkout-Schutz sofort aus. Storefront-Erlebnis bleibt erhalten.",
    turnOffNowLabel: "Jetzt ausschalten",
    remoteActive: "Aktiv",
    remoteInactive: "Inaktiv",
    remotePending: "Ausstehend",
    remoteFailed: "Fehlgeschlagen",
    remoteNotVerified: "Nicht aktiv verifiziert",
    neverVerified: "Nie",
    unknownPlan: "Unbekannt",
  },
  es: {
    statusHeading: "Estado de protección",
    statusSubheading: "Estado en vivo de la validación de pago de Shopify.",
    permissionNeededHeading: "Permiso necesario",
    permissionNeededBody: "Vuelva a autorizar Approvefy para conceder:",
    shopifyPlanLabel: "Plan de Shopify",
    nativeValidationLabel: "Validación nativa",
    lastVerifiedLabel: "Última verificación",
    failClosedLabel: "Fallo cerrado",
    onLabel: "Activado",
    offUnknownLabel: "Desactivado / desconocido",
    refreshStatusLabel: "Actualizar estado",
    emergencyDisableLabel: "Desactivación de emergencia",
    rulesHeading: "Reglas de protección",
    rulesSubheading: "Quién puede completar el pago.",
    protectionModeLabel: "Modo de protección",
    modeOff: "Desactivado",
    modeTag: "Protección por etiqueta",
    modeStrictB2b: "B2B estricto",
    strictUnavailableHeading: "Strict B2B no disponible",
    strictUnavailableFallback: "Requiere Shopify Plus y nuevas cuentas de cliente.",
    requireSignInLabel: "Exigir inicio de sesión del cliente",
    requireSignInHelp: "Bloquea el pago como invitado.",
    approvedTagsLabel: "Etiquetas de cliente aprobado",
    approvedTagsHelp: "Separadas por comas. El cliente necesita al menos una.",
    strictBannerHeading: "B2B estricto",
    strictBannerBody:
      "Solo los contactos de empresa aprobados pueden pagar. Las etiquetas solas no bastan.",
    matchContactLabel: "Coincidir exactamente con el contacto de empresa",
    matchContactHelp: "Recomendado. El pago debe coincidir con el contacto aprobado.",
    nativeMessagesHeading: "Mensajes nativos de pago",
    nativeMessagesSubheading: "Mostrados por Shopify cuando la validación bloquea el pago.",
    nativeMessagesOffHint:
      "Active un modo de protección para personalizar los mensajes de bloqueo.",
    guestMessageLabel: "Mensaje para invitados",
    unapprovedMessageLabel: "Mensaje para cliente no aprobado",
    strictMessageLabel: "Mensaje Strict B2B",
    advancedHeading: "Ajustes avanzados",
    advancedSubheading: "Capacidades, permisos y sincronización.",
    b2bCompaniesLabel: "Empresas B2B",
    availableLabel: "Disponible",
    notAvailableLabel: "No disponible",
    validationFunctionLabel: "Función de validación",
    installedLabel: "Instalada",
    notInstalledLabel: "No instalada",
    syncLabel: "Sincronización",
    matchedLabel: "Coincide",
    needsSyncLabel: "Necesita sync",
    remoteLabel: "Remoto",
    statusLabel: "Estado",
    lastErrorHeading: "Último error",
    retrySyncLabel: "Reintentar sync",
    saveLabel: "Guardar",
    saveTurnOffLabel: "Guardar y desactivar",
    refreshLabel: "Actualizar",
    resyncGuardLabel: "Resincronizar guardia de tienda",
    resyncGuardHelp:
      "Republica los metacampos Liquid de la guardia de checkout sin cambiar el modo de protección ni la política fail-closed.",
    savedBanner: "Protección de checkout guardada.",
    turnedOffBanner: "Protección de checkout desactivada.",
    refreshedBanner: "Estado actualizado.",
    guardResyncOkBanner: "Metacampos de guardia de checkout sincronizados.",
    guardSyncPartialBanner:
      "Validación nativa guardada, pero la sync de metacampos de guardia de tienda no se completó. Use Resincronizar guardia de tienda.",
    confirmStrictHeading: "¿Activar Strict B2B?",
    confirmStrictBody:
      "Solo los contactos de empresa aprobados pueden pagar. Los invitados y clientes solo con etiqueta se bloquean.",
    confirmStrictFailClosed:
      "Si falla la validación, el pago permanece bloqueado hasta desactivar la protección.",
    cancelLabel: "Cancelar",
    turnOnStrictLabel: "Activar Strict B2B",
    emergencyDisableHeading: "¿Desactivación de emergencia?",
    emergencyDisableBody:
      "Desactiva de inmediato la protección nativa. Se conservan los ajustes de experiencia.",
    turnOffNowLabel: "Desactivar ahora",
    remoteActive: "Activo",
    remoteInactive: "Inactivo",
    remotePending: "Pendiente",
    remoteFailed: "Fallido",
    remoteNotVerified: "No verificado activo",
    neverVerified: "Nunca",
    unknownPlan: "Desconocido",
  },
  it: {
    statusHeading: "Stato protezione",
    statusSubheading: "Stato live della validazione checkout Shopify.",
    permissionNeededHeading: "Autorizzazione necessaria",
    permissionNeededBody: "Riautorizza Approvefy per concedere:",
    shopifyPlanLabel: "Piano Shopify",
    nativeValidationLabel: "Validazione nativa",
    lastVerifiedLabel: "Ultima verifica",
    failClosedLabel: "Chiusura in caso di errore",
    onLabel: "Attivo",
    offUnknownLabel: "Disattivo / sconosciuto",
    refreshStatusLabel: "Aggiorna stato",
    emergencyDisableLabel: "Disattivazione di emergenza",
    rulesHeading: "Regole di protezione",
    rulesSubheading: "Chi può completare il checkout.",
    protectionModeLabel: "Modalità di protezione",
    modeOff: "Disattivo",
    modeTag: "Protezione per tag",
    modeStrictB2b: "B2B rigoroso",
    strictUnavailableHeading: "Strict B2B non disponibile",
    strictUnavailableFallback: "Richiede Shopify Plus e i nuovi account cliente.",
    requireSignInLabel: "Richiedi accesso cliente",
    requireSignInHelp: "Blocca il checkout ospite.",
    approvedTagsLabel: "Tag cliente approvati",
    approvedTagsHelp: "Separati da virgola. Il cliente ne serve almeno uno.",
    strictBannerHeading: "B2B rigoroso",
    strictBannerBody:
      "Solo i contatti aziendali approvati possono completare il checkout. I soli tag non bastano.",
    matchContactLabel: "Corrispondenza esatta del contatto aziendale",
    matchContactHelp: "Consigliato. Il checkout deve corrispondere al contatto approvato.",
    nativeMessagesHeading: "Messaggi checkout nativi",
    nativeMessagesSubheading: "Mostrati da Shopify quando la validazione blocca il checkout.",
    nativeMessagesOffHint:
      "Attiva una modalità di protezione per personalizzare i messaggi di blocco.",
    guestMessageLabel: "Messaggio ospite",
    unapprovedMessageLabel: "Messaggio cliente non approvato",
    strictMessageLabel: "Messaggio Strict B2B",
    advancedHeading: "Impostazioni avanzate",
    advancedSubheading: "Capacità, autorizzazioni e sync.",
    b2bCompaniesLabel: "Aziende B2B",
    availableLabel: "Disponibile",
    notAvailableLabel: "Non disponibile",
    validationFunctionLabel: "Funzione di validazione",
    installedLabel: "Installata",
    notInstalledLabel: "Non installata",
    syncLabel: "Sincronizzazione",
    matchedLabel: "Corrisponde",
    needsSyncLabel: "Serve sync",
    remoteLabel: "Remoto",
    statusLabel: "Stato",
    lastErrorHeading: "Ultimo errore",
    retrySyncLabel: "Riprova sync",
    saveLabel: "Salva",
    saveTurnOffLabel: "Salva e disattiva",
    refreshLabel: "Aggiorna",
    resyncGuardLabel: "Risincronizza guard storefront",
    resyncGuardHelp:
      "Ripubblica i metafield Liquid della guardia checkout senza modificare modalità di protezione o policy fail-closed.",
    savedBanner: "Protezione checkout salvata.",
    turnedOffBanner: "Protezione checkout disattivata.",
    refreshedBanner: "Stato aggiornato.",
    guardResyncOkBanner: "Metafield della guardia checkout storefront sincronizzati.",
    guardSyncPartialBanner:
      "Validazione nativa salvata, ma la sync dei metafield della guardia storefront non è completa. Usa Risincronizza guard storefront.",
    confirmStrictHeading: "Attivare Strict B2B?",
    confirmStrictBody:
      "Solo i contatti aziendali approvati possono pagare. Ospiti e clienti solo-tag sono bloccati.",
    confirmStrictFailClosed:
      "Se la validazione fallisce, il checkout resta bloccato finché non disattivi la protezione.",
    cancelLabel: "Annulla",
    turnOnStrictLabel: "Attiva Strict B2B",
    emergencyDisableHeading: "Disattivazione di emergenza?",
    emergencyDisableBody:
      "Disattiva subito la protezione checkout nativa. Le impostazioni esperienza restano.",
    turnOffNowLabel: "Disattiva ora",
    remoteActive: "Attivo",
    remoteInactive: "Inattivo",
    remotePending: "In attesa",
    remoteFailed: "Non riuscito",
    remoteNotVerified: "Non verificato attivo",
    neverVerified: "Mai",
    unknownPlan: "Sconosciuto",
  },
  nl: {
    statusHeading: "Beschermingsstatus",
    statusSubheading: "Live status van Shopify-checkoutvalidatie.",
    permissionNeededHeading: "Machtiging nodig",
    permissionNeededBody: "Autoriseer Approvefy opnieuw voor:",
    shopifyPlanLabel: "Shopify-abonnement",
    nativeValidationLabel: "Native validatie",
    lastVerifiedLabel: "Laatst geverifieerd",
    failClosedLabel: "Sluiten bij fout",
    onLabel: "Aan",
    offUnknownLabel: "Uit / onbekend",
    refreshStatusLabel: "Status vernieuwen",
    emergencyDisableLabel: "Nooduitschakeling",
    rulesHeading: "Beschermingsregels",
    rulesSubheading: "Wie mag afrekenen.",
    protectionModeLabel: "Beschermingsmodus",
    modeOff: "Uit",
    modeTag: "Tagbescherming",
    modeStrictB2b: "Strikt B2B",
    strictUnavailableHeading: "Strict B2B niet beschikbaar",
    strictUnavailableFallback: "Vereist Shopify Plus en nieuwe klantaccounts.",
    requireSignInLabel: "Klantaanmelding vereisen",
    requireSignInHelp: "Blokkeert gastafrekening.",
    approvedTagsLabel: "Goedgekeurde klanttags",
    approvedTagsHelp: "Kommagescheiden. Klant heeft minstens één tag nodig.",
    strictBannerHeading: "Strikt B2B",
    strictBannerBody:
      "Alleen goedgekeurde bedrijfscontacten kunnen afrekenen. Tags alleen volstaan niet.",
    matchContactLabel: "Bedrijfscontact exact matchen",
    matchContactHelp: "Aanbevolen. Checkout moet overeenkomen met het goedgekeurde contact.",
    nativeMessagesHeading: "Native checkoutberichten",
    nativeMessagesSubheading: "Getoond door Shopify wanneer validatie checkout blokkeert.",
    nativeMessagesOffHint:
      "Schakel een beschermingsmodus in om geblokkeerde berichten aan te passen.",
    guestMessageLabel: "Gastbericht",
    unapprovedMessageLabel: "Bericht niet-goedgekeurde klant",
    strictMessageLabel: "Strict B2B-bericht",
    advancedHeading: "Geavanceerde instellingen",
    advancedSubheading: "Mogelijkheden, machtigingen en sync.",
    b2bCompaniesLabel: "B2B-bedrijven",
    availableLabel: "Beschikbaar",
    notAvailableLabel: "Niet beschikbaar",
    validationFunctionLabel: "Validatiefunctie",
    installedLabel: "Geïnstalleerd",
    notInstalledLabel: "Niet geïnstalleerd",
    syncLabel: "Synchronisatie",
    matchedLabel: "Overeenkomend",
    needsSyncLabel: "Sync nodig",
    remoteLabel: "Extern",
    statusLabel: "Status",
    lastErrorHeading: "Laatste fout",
    retrySyncLabel: "Sync opnieuw",
    saveLabel: "Opslaan",
    saveTurnOffLabel: "Opslaan & uitschakelen",
    refreshLabel: "Vernieuwen",
    resyncGuardLabel: "Storefront-guard opnieuw syncen",
    resyncGuardHelp:
      "Publiceert Liquid checkout-guard-metavelden opnieuw zonder beschermingsmodus of fail-closed-beleid te wijzigen.",
    savedBanner: "Checkoutbescherming opgeslagen.",
    turnedOffBanner: "Checkoutbescherming uitgeschakeld.",
    refreshedBanner: "Status vernieuwd.",
    guardResyncOkBanner: "Storefront checkout-guard-metavelden gesynchroniseerd.",
    guardSyncPartialBanner:
      "Native validatie opgeslagen, maar storefront-guard-metaveld-sync is incompleet. Gebruik Storefront-guard opnieuw syncen.",
    confirmStrictHeading: "Strict B2B inschakelen?",
    confirmStrictBody:
      "Alleen goedgekeurde bedrijfscontacten kunnen afrekenen. Gasten en alleen-tag-klanten worden geblokkeerd.",
    confirmStrictFailClosed:
      "Als validatie faalt, blijft checkout geblokkeerd tot u bescherming uitschakelt.",
    cancelLabel: "Annuleren",
    turnOnStrictLabel: "Strict B2B inschakelen",
    emergencyDisableHeading: "Nooduitschakeling?",
    emergencyDisableBody:
      "Schakelt native checkoutbescherming meteen uit. Storefront-ervaring blijft behouden.",
    turnOffNowLabel: "Nu uitschakelen",
    remoteActive: "Actief",
    remoteInactive: "Inactief",
    remotePending: "In behandeling",
    remoteFailed: "Mislukt",
    remoteNotVerified: "Niet actief geverifieerd",
    neverVerified: "Nooit",
    unknownPlan: "Onbekend",
  },
  pl: {
    statusHeading: "Status ochrony",
    statusSubheading: "Bieżący status walidacji kasy Shopify.",
    permissionNeededHeading: "Wymagane uprawnienie",
    permissionNeededBody: "Ponownie autoryzuj Approvefy, aby przyznać:",
    shopifyPlanLabel: "Plan Shopify",
    nativeValidationLabel: "Walidacja natywna",
    lastVerifiedLabel: "Ostatnia weryfikacja",
    failClosedLabel: "Zamknięcie przy błędzie",
    onLabel: "Wł.",
    offUnknownLabel: "Wył. / nieznane",
    refreshStatusLabel: "Odśwież status",
    emergencyDisableLabel: "Awaryjne wyłączenie",
    rulesHeading: "Reguły ochrony",
    rulesSubheading: "Kto może dokończyć zakup.",
    protectionModeLabel: "Tryb ochrony",
    modeOff: "Wyłączona",
    modeTag: "Ochrona tagami",
    modeStrictB2b: "Rygorystyczny B2B",
    strictUnavailableHeading: "Strict B2B niedostępne",
    strictUnavailableFallback: "Wymaga Shopify Plus i nowych kont klientów.",
    requireSignInLabel: "Wymagaj logowania klienta",
    requireSignInHelp: "Blokuje płatność gościa.",
    approvedTagsLabel: "Tagi zatwierdzonego klienta",
    approvedTagsHelp: "Oddzielone przecinkami. Klient potrzebuje co najmniej jednego.",
    strictBannerHeading: "Rygorystyczny B2B",
    strictBannerBody:
      "Tylko zatwierdzeni kontakt firmowi mogą kupować. Same tagi nie wystarczą.",
    matchContactLabel: "Dokładne dopasowanie kontaktu firmowego",
    matchContactHelp: "Zalecane. Kasa musi odpowiadać zatwierdzonemu kontaktowi.",
    nativeMessagesHeading: "Natywne komunikaty kasy",
    nativeMessagesSubheading: "Pokazywane przez Shopify, gdy walidacja blokuje kasę.",
    nativeMessagesOffHint: "Włącz tryb ochrony, aby dostosować komunikaty blokady.",
    guestMessageLabel: "Komunikat dla gościa",
    unapprovedMessageLabel: "Komunikat dla niezatwierdzonego klienta",
    strictMessageLabel: "Komunikat Strict B2B",
    advancedHeading: "Ustawienia zaawansowane",
    advancedSubheading: "Możliwości, uprawnienia i synchronizacja.",
    b2bCompaniesLabel: "Firmy B2B",
    availableLabel: "Dostępne",
    notAvailableLabel: "Niedostępne",
    validationFunctionLabel: "Funkcja walidacji",
    installedLabel: "Zainstalowana",
    notInstalledLabel: "Nie zainstalowana",
    syncLabel: "Synchronizacja",
    matchedLabel: "Zgodne",
    needsSyncLabel: "Wymaga sync",
    remoteLabel: "Zdalne",
    statusLabel: "Status",
    lastErrorHeading: "Ostatni błąd",
    retrySyncLabel: "Ponów sync",
    saveLabel: "Zapisz",
    saveTurnOffLabel: "Zapisz i wyłącz",
    refreshLabel: "Odśwież",
    resyncGuardLabel: "Ponów sync ochrony storefront",
    resyncGuardHelp:
      "Ponownie publikuje metafieldy Liquid ochrony checkout bez zmiany trybu ochrony ani polityki fail-closed.",
    savedBanner: "Ochrona checkout zapisana.",
    turnedOffBanner: "Ochrona checkout wyłączona.",
    refreshedBanner: "Status odświeżony.",
    guardResyncOkBanner: "Metafieldy ochrony checkout storefront zsynchronizowane.",
    guardSyncPartialBanner:
      "Natywna walidacja zapisana, ale sync metafieldów ochrony storefront nieukończony. Użyj Ponów sync ochrony storefront.",
    confirmStrictHeading: "Włączyć Strict B2B?",
    confirmStrictBody:
      "Tylko zatwierdzeni kontakt firmowi mogą kupować. Goście i klienci tylko z tagiem są blokowani.",
    confirmStrictFailClosed:
      "Gdy walidacja zawiedzie, kasa pozostaje zablokowana do wyłączenia ochrony.",
    cancelLabel: "Anuluj",
    turnOnStrictLabel: "Włącz Strict B2B",
    emergencyDisableHeading: "Awaryjne wyłączenie?",
    emergencyDisableBody:
      "Natychmiast wyłącza natywną ochronę kasy. Ustawienia doświadczenia sklepu zostają.",
    turnOffNowLabel: "Wyłącz teraz",
    remoteActive: "Aktywne",
    remoteInactive: "Nieaktywne",
    remotePending: "Oczekujące",
    remoteFailed: "Nieudane",
    remoteNotVerified: "Niezweryfikowane jako aktywne",
    neverVerified: "Nigdy",
    unknownPlan: "Nieznany",
  },
  pt: {
    statusHeading: "Estado da proteção",
    statusSubheading: "Estado em direto da validação de checkout da Shopify.",
    permissionNeededHeading: "Permissão necessária",
    permissionNeededBody: "Reautorize a Approvefy para conceder:",
    shopifyPlanLabel: "Plano Shopify",
    nativeValidationLabel: "Validação nativa",
    lastVerifiedLabel: "Última verificação",
    failClosedLabel: "Falhar fechado",
    onLabel: "Ligado",
    offUnknownLabel: "Desligado / desconhecido",
    refreshStatusLabel: "Atualizar estado",
    emergencyDisableLabel: "Desativação de emergência",
    rulesHeading: "Regras de proteção",
    rulesSubheading: "Quem pode concluir o checkout.",
    protectionModeLabel: "Modo de proteção",
    modeOff: "Desligado",
    modeTag: "Proteção por etiqueta",
    modeStrictB2b: "B2B rigoroso",
    strictUnavailableHeading: "Strict B2B indisponível",
    strictUnavailableFallback: "Requer Shopify Plus e novas contas de cliente.",
    requireSignInLabel: "Exigir início de sessão do cliente",
    requireSignInHelp: "Bloqueia o checkout de convidado.",
    approvedTagsLabel: "Etiquetas de cliente aprovado",
    approvedTagsHelp: "Separadas por vírgulas. O cliente precisa de pelo menos uma.",
    strictBannerHeading: "B2B rigoroso",
    strictBannerBody:
      "Só contactos de empresa aprovados podem pagar. Etiquetas sozinhas não bastam.",
    matchContactLabel: "Corresponder exatamente ao contacto da empresa",
    matchContactHelp: "Recomendado. O checkout deve corresponder ao contacto aprovado.",
    nativeMessagesHeading: "Mensagens nativas de checkout",
    nativeMessagesSubheading: "Mostradas pela Shopify quando a validação bloqueia o checkout.",
    nativeMessagesOffHint:
      "Ative um modo de proteção para personalizar as mensagens de bloqueio.",
    guestMessageLabel: "Mensagem para convidados",
    unapprovedMessageLabel: "Mensagem para cliente não aprovado",
    strictMessageLabel: "Mensagem Strict B2B",
    advancedHeading: "Definições avançadas",
    advancedSubheading: "Capacidades, permissões e sincronização.",
    b2bCompaniesLabel: "Empresas B2B",
    availableLabel: "Disponível",
    notAvailableLabel: "Indisponível",
    validationFunctionLabel: "Função de validação",
    installedLabel: "Instalada",
    notInstalledLabel: "Não instalada",
    syncLabel: "Sincronização",
    matchedLabel: "Corresponde",
    needsSyncLabel: "Precisa de sync",
    remoteLabel: "Remoto",
    statusLabel: "Estado",
    lastErrorHeading: "Último erro",
    retrySyncLabel: "Repetir sync",
    saveLabel: "Guardar",
    saveTurnOffLabel: "Guardar e desligar",
    refreshLabel: "Atualizar",
    resyncGuardLabel: "Ressincronizar guarda da loja",
    resyncGuardHelp:
      "Republica os metacampos Liquid da guarda de checkout sem alterar o modo de proteção nem a política fail-closed.",
    savedBanner: "Proteção de checkout guardada.",
    turnedOffBanner: "Proteção de checkout desativada.",
    refreshedBanner: "Estado atualizado.",
    guardResyncOkBanner: "Metacampos da guarda de checkout da loja sincronizados.",
    guardSyncPartialBanner:
      "Validação nativa guardada, mas a sync dos metacampos da guarda da loja não concluiu. Use Ressincronizar guarda da loja.",
    confirmStrictHeading: "Ativar Strict B2B?",
    confirmStrictBody:
      "Só contactos de empresa aprovados podem pagar. Convidados e clientes só com etiqueta são bloqueados.",
    confirmStrictFailClosed:
      "Se a validação falhar, o checkout permanece bloqueado até desligar a proteção.",
    cancelLabel: "Cancelar",
    turnOnStrictLabel: "Ativar Strict B2B",
    emergencyDisableHeading: "Desativação de emergência?",
    emergencyDisableBody:
      "Desliga de imediato a proteção nativa de checkout. As definições de experiência mantêm-se.",
    turnOffNowLabel: "Desligar agora",
    remoteActive: "Ativo",
    remoteInactive: "Inativo",
    remotePending: "Pendente",
    remoteFailed: "Falhou",
    remoteNotVerified: "Não verificado como ativo",
    neverVerified: "Nunca",
    unknownPlan: "Desconhecido",
  },
};

export function getSettingsCheckoutUiStrings(lang: string): SettingsCheckoutUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code] || {}) };
}
