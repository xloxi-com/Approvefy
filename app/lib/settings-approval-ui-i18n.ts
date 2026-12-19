/**
 * Admin Settings → Approval section labels.
 * Follows admin UI language (Shopify Admin locale / adminUiLanguage), independent of
 * storefront defaultLanguage. Storefront customer language remains separate via formTranslations packs.
 */
import { normalizeLangCode } from "./languages";

export type SettingsApprovalUiStrings = {
  registrationApprovalHeading: string;
  approvalMethodLabel: string;
  approvalMethodHelp: string;
  manualApprovalOption: string;
  automaticApprovalOption: string;
  conditionalApprovalOption: string;
  conditionalHeading: string;
  conditionalHelp: string;
  matchLabel: string;
  matchAllOption: string;
  matchAnyOption: string;
  addConditionLabel: string;
  removeConditionLabel: string;
  sourceLabel: string;
  operatorLabel: string;
  valueLabel: string;
  valueHelp: string;
  onMatchLabel: string;
  onMatchApprove: string;
  onNoMatchLabel: string;
  onNoMatchPending: string;
  sourceCountry: string;
  sourceEmailDomain: string;
  sourceCompany: string;
  sourceTaxId: string;
  sourceCustomField: string;
  emptyRulesWarning: string;
  verificationDisclaimer: string;
  noCustomFields: string;
  afterRegistrationLabel: string;
  afterRegistrationHelp: string;
  afterStatusOption: string;
  afterSuccessOption: string;
  afterRedirectOption: string;
  redirectUrlLabel: string;
  redirectUrlHelp: string;
  redirectUrlError: string;
  redirectUnsafeBanner: string;
  customizationHeading: string;
  customerMessagesHeading: string;
  advancedHeading: string;
  showLabel: string;
  hideLabel: string;
  expandLabel: string;
  collapseLabel: string;
  pendingTitleLabel: string;
  pendingTitleHelp: string;
  pendingMessageLabel: string;
  pendingMessageHelp: string;
  successMessageLabel: string;
  successMessageHelp: string;
  previewLabel: string;
  previewPendingBadge: string;
  previewSuccessBadge: string;
  previewSuccessTitle: string;
  redirectActiveHelp: string;
  emailOffWarning: string;
  resetDefaultsLabel: string;
  languageSettingsLink: string;
  approvedTagLabel: string;
  approvedTagHelp: string;
  approvedTagLockedHelp: string;
  planManualLockedBody: string;
};

const EN: SettingsApprovalUiStrings = {
  registrationApprovalHeading: "Registration & approval",
  approvalMethodLabel: "Approval method",
  approvalMethodHelp: "Forms can still override this default.",
  manualApprovalOption: "Manual approval",
  automaticApprovalOption: "Automatic approval (all)",
  conditionalApprovalOption: "Conditional automatic approval",
  conditionalHeading: "Automatic approval conditions",
  conditionalHelp:
    "Approve automatically only when the conditions below match. Otherwise the registration stays pending for manual review. Rules use server-validated values only.",
  matchLabel: "Match",
  matchAllOption: "Match all conditions (AND)",
  matchAnyOption: "Match any condition (OR)",
  addConditionLabel: "Add condition",
  removeConditionLabel: "Remove condition",
  sourceLabel: "Source",
  operatorLabel: "Operator",
  valueLabel: "Value",
  valueHelp: "For lists, separate values with commas. Country uses ISO codes (e.g. US, GB).",
  onMatchLabel: "When conditions match",
  onMatchApprove: "Approve automatically",
  onNoMatchLabel: "When conditions do not match",
  onNoMatchPending: "Keep pending for manual review",
  sourceCountry: "Country (ISO)",
  sourceEmailDomain: "Email domain",
  sourceCompany: "Company name",
  sourceTaxId: "Company registration / tax ID (presence)",
  sourceCustomField: "Form field",
  emptyRulesWarning:
    "Conditional approval has no conditions yet — registrations will remain pending until you add rules.",
  verificationDisclaimer:
    "Matching is not official company, VAT, document, or email-ownership verification. Format-valid values are not proof of authenticity.",
  noCustomFields: "No eligible custom fields on the primary form",
  afterRegistrationLabel: "After registration",
  afterRegistrationHelp: "Messages follow the customer’s verified approval state.",
  afterStatusOption: "Show registration status",
  afterSuccessOption: "Show success message",
  afterRedirectOption: "Redirect to a page",
  redirectUrlLabel: "Redirect URL",
  redirectUrlHelp: "Prefer /pages/… on your store.",
  redirectUrlError: "Use a same-store path or shop URL. External hosts are blocked.",
  redirectUnsafeBanner: "Unsafe redirect — save will fall back to a message.",
  customizationHeading: "Customization",
  customerMessagesHeading: "Customer messages",
  advancedHeading: "Advanced settings",
  showLabel: "Show",
  hideLabel: "Hide",
  expandLabel: "Expand",
  collapseLabel: "Collapse",
  pendingTitleLabel: "Pending status title",
  pendingTitleHelp: "Leave blank to use Language translations.",
  pendingMessageLabel: "Pending status message",
  pendingMessageHelp: "Plain text. Leave blank to use Language translations.",
  successMessageLabel: "Success message",
  successMessageHelp: "HTML is sanitized on save.",
  previewLabel: "Preview",
  previewPendingBadge: "Pending",
  previewSuccessBadge: "Success",
  previewSuccessTitle: "Registration received",
  redirectActiveHelp:
    "Redirect is active. Storefront state messages below still apply after login or when redirect is unavailable.",
  emailOffWarning: "Approval emails are off — avoid promising email delivery.",
  resetDefaultsLabel: "Reset to defaults",
  languageSettingsLink: "Language settings",
  approvedTagLabel: "Approved customer tag",
  approvedTagHelp: "Does not bypass Strict B2B checkout validation by itself.",
  approvedTagLockedHelp: "Editable on Standard or Premium.",
  planManualLockedBody: "Manual approval unlocks on Standard or higher.",
};

const BY_LANG: Record<string, Partial<SettingsApprovalUiStrings>> = {
  fr: {
    registrationApprovalHeading: "Inscription et approbation",
    approvalMethodLabel: "Mode d’approbation",
    approvalMethodHelp: "Les formulaires peuvent encore remplacer cette valeur par défaut.",
    manualApprovalOption: "Approbation manuelle",
    automaticApprovalOption: "Approbation automatique (tous)",
    conditionalApprovalOption: "Approbation automatique conditionnelle",
    conditionalHeading: "Conditions d’approbation automatique",
    conditionalHelp:
      "Approuve automatiquement uniquement lorsque les conditions ci-dessous correspondent. Sinon, l’inscription reste en attente d’examen manuel.",
    matchLabel: "Correspondance",
    matchAllOption: "Toutes les conditions (ET)",
    matchAnyOption: "N’importe quelle condition (OU)",
    addConditionLabel: "Ajouter une condition",
    removeConditionLabel: "Supprimer la condition",
    sourceLabel: "Provenance",
    operatorLabel: "Opérateur",
    valueLabel: "Valeur",
    valueHelp: "Pour les listes, séparez les valeurs par des virgules. Pays = codes ISO.",
    onMatchLabel: "Si les conditions correspondent",
    onMatchApprove: "Approuver automatiquement",
    onNoMatchLabel: "Sinon",
    onNoMatchPending: "Garder en attente d’examen manuel",
    sourceCountry: "Pays (ISO)",
    sourceEmailDomain: "Domaine e-mail",
    sourceCompany: "Nom de l’entreprise",
    sourceTaxId: "N° d’entreprise / fiscal (présence)",
    sourceCustomField: "Champ du formulaire",
    emptyRulesWarning:
      "Aucune condition — les inscriptions resteront en attente jusqu’à l’ajout de règles.",
    verificationDisclaimer:
      "La correspondance n’est pas une vérification officielle d’entreprise, de TVA, de document ou de propriété d’e-mail.",
    noCustomFields: "Aucun champ personnalisé éligible sur le formulaire principal",
    afterRegistrationLabel: "Après l’inscription",
    afterRegistrationHelp: "Les messages suivent l’état d’approbation vérifié du client.",
    afterStatusOption: "Afficher le statut d’inscription",
    afterSuccessOption: "Afficher le message de succès",
    afterRedirectOption: "Rediriger vers une page",
    redirectUrlLabel: "URL de redirection",
    redirectUrlHelp: "Préférez /pages/… sur votre boutique.",
    redirectUrlError:
      "Utilisez un chemin de la même boutique ou l’URL de la boutique. Les hôtes externes sont bloqués.",
    redirectUnsafeBanner:
      "Redirection non sécurisée — l’enregistrement basculera vers un message.",
    customizationHeading: "Personnalisation",
    customerMessagesHeading: "Messages client",
    advancedHeading: "Paramètres avancés",
    showLabel: "Afficher",
    hideLabel: "Masquer",
    expandLabel: "Développer",
    collapseLabel: "Réduire",
    pendingTitleLabel: "Titre du statut en attente",
    pendingTitleHelp: "Laissez vide pour utiliser les traductions de langue.",
    pendingMessageLabel: "Message du statut en attente",
    pendingMessageHelp: "Texte brut. Laissez vide pour utiliser les traductions de langue.",
    successMessageLabel: "Message de succès",
    successMessageHelp: "Le HTML est assaini à l’enregistrement.",
    previewLabel: "Aperçu",
    previewPendingBadge: "En attente",
    previewSuccessBadge: "Succès",
    previewSuccessTitle: "Inscription reçue",
    redirectActiveHelp:
      "La redirection est active. Les messages d’état de la vitrine ci-dessous s’appliquent toujours après connexion ou lorsque la redirection est indisponible.",
    emailOffWarning:
      "Les e-mails d’approbation sont désactivés — évitez de promettre une livraison par e-mail.",
    resetDefaultsLabel: "Réinitialiser",
    languageSettingsLink: "Paramètres de langue",
    approvedTagLabel: "Étiquette client approuvé",
    approvedTagHelp: "Ne contourne pas à elle seule la validation Strict B2B du paiement.",
    approvedTagLockedHelp: "Modifiable sur Standard ou Premium.",
    planManualLockedBody: "L’approbation manuelle est disponible à partir de Standard.",
  },
  de: {
    registrationApprovalHeading: "Registrierung & Freigabe",
    approvalMethodLabel: "Freigabemodus",
    approvalMethodHelp: "Formulare können diesen Standard weiterhin überschreiben.",
    manualApprovalOption: "Manuelle Freigabe",
    automaticApprovalOption: "Automatische Freigabe (alle)",
    conditionalApprovalOption: "Bedingte automatische Freigabe",
    conditionalHeading: "Bedingungen für automatische Freigabe",
    conditionalHelp:
      "Nur bei erfüllten Bedingungen automatisch freigeben. Sonst bleibt die Registrierung zur manuellen Prüfung ausstehend.",
    matchLabel: "Übereinstimmung",
    matchAllOption: "Alle Bedingungen (UND)",
    matchAnyOption: "Beliebige Bedingung (ODER)",
    addConditionLabel: "Bedingung hinzufügen",
    removeConditionLabel: "Bedingung entfernen",
    sourceLabel: "Quelle",
    operatorLabel: "Operatorzeichen",
    valueLabel: "Wert",
    valueHelp: "Listen per Komma trennen. Land = ISO-Codes.",
    onMatchLabel: "Bei Übereinstimmung",
    onMatchApprove: "Automatisch freigeben",
    onNoMatchLabel: "Sonst",
    onNoMatchPending: "Zur manuellen Prüfung ausstehend lassen",
    sourceCountry: "Land (ISO)",
    sourceEmailDomain: "E-Mail-Domain",
    sourceCompany: "Firmenname",
    sourceTaxId: "Firmen-/Steuernummer (Vorhandensein)",
    sourceCustomField: "Formularfeld",
    emptyRulesWarning:
      "Keine Bedingungen — Registrierungen bleiben ausstehend, bis Regeln hinzugefügt werden.",
    verificationDisclaimer:
      "Abgleich ist keine offizielle Firmen-, USt-, Dokument- oder E-Mail-Eigentumsprüfung.",
    noCustomFields: "Keine geeigneten benutzerdefinierten Felder im Hauptformular",
    afterRegistrationLabel: "Nach der Registrierung",
    afterRegistrationHelp: "Nachrichten folgen dem verifizierten Freigabestatus des Kunden.",
    afterStatusOption: "Registrierungsstatus anzeigen",
    afterSuccessOption: "Erfolgsmeldung anzeigen",
    afterRedirectOption: "Zu einer Seite weiterleiten",
    redirectUrlLabel: "Weiterleitungs-URL",
    redirectUrlHelp: "Bevorzugen Sie /pages/… in Ihrem Shop.",
    redirectUrlError:
      "Verwenden Sie einen Pfad desselben Shops oder die Shop-URL. Externe Hosts sind blockiert.",
    redirectUnsafeBanner:
      "Unsichere Weiterleitung — beim Speichern wird auf eine Nachricht zurückgefallen.",
    customizationHeading: "Anpassung",
    customerMessagesHeading: "Kundennachrichten",
    advancedHeading: "Erweiterte Einstellungen",
    showLabel: "Anzeigen",
    hideLabel: "Ausblenden",
    expandLabel: "Erweitern",
    collapseLabel: "Einklappen",
    pendingTitleLabel: "Titel des ausstehenden Status",
    pendingTitleHelp: "Leer lassen, um Sprachübersetzungen zu verwenden.",
    pendingMessageLabel: "Nachricht des ausstehenden Status",
    pendingMessageHelp: "Nur Text. Leer lassen, um Sprachübersetzungen zu verwenden.",
    successMessageLabel: "Erfolgsmeldung",
    successMessageHelp: "HTML wird beim Speichern bereinigt.",
    previewLabel: "Vorschau",
    previewPendingBadge: "Ausstehend",
    previewSuccessBadge: "Erfolg",
    previewSuccessTitle: "Registrierung eingegangen",
    redirectActiveHelp:
      "Weiterleitung ist aktiv. Die Shop-Statusmeldungen unten gelten weiterhin nach der Anmeldung oder wenn die Weiterleitung nicht verfügbar ist.",
    emailOffWarning:
      "Freigabe-E-Mails sind aus — versprechen Sie keine E-Mail-Zustellung.",
    resetDefaultsLabel: "Zurücksetzen",
    languageSettingsLink: "Spracheinstellungen",
    approvedTagLabel: "Freigabe-Kunden-Tag",
    approvedTagHelp: "Umgeht die Strict-B2B-Checkout-Validierung nicht allein.",
    approvedTagLockedHelp: "Bearbeitbar bei Standard oder Premium.",
    planManualLockedBody: "Manuelle Freigabe ab Standard verfügbar.",
  },
  es: {
    registrationApprovalHeading: "Registro y aprobación",
    approvalMethodLabel: "Método de aprobación",
    approvalMethodHelp: "Los formularios aún pueden anular este valor predeterminado.",
    manualApprovalOption: "Aprobación manual",
    automaticApprovalOption: "Aprobación automática",
    conditionalApprovalOption: "Aprobación automática condicional",
    conditionalHeading: "Condiciones de aprobación automática",
    conditionalHelp:
      "Aprueba automáticamente solo cuando se cumplan las condiciones siguientes. De lo contrario, el registro permanece pendiente de revisión manual. Las reglas usan únicamente valores validados en el servidor.",
    matchLabel: "Coincidencia",
    matchAllOption: "Todas las condiciones (Y)",
    matchAnyOption: "Cualquier condición (O)",
    addConditionLabel: "Añadir condición",
    removeConditionLabel: "Eliminar condición",
    sourceLabel: "Origen",
    operatorLabel: "Operador",
    valueLabel: "Valor",
    valueHelp:
      "En las listas, separe los valores con comas. El país usa códigos ISO (p. ej. US, GB).",
    onMatchLabel: "Cuando las condiciones coinciden",
    onMatchApprove: "Aprobar automáticamente",
    onNoMatchLabel: "Cuando las condiciones no coinciden",
    onNoMatchPending: "Mantener pendiente de revisión manual",
    sourceCountry: "País (ISO)",
    sourceEmailDomain: "Dominio de correo",
    sourceCompany: "Nombre de la empresa",
    sourceTaxId: "Registro mercantil / NIF (presencia)",
    sourceCustomField: "Campo del formulario",
    emptyRulesWarning:
      "La aprobación condicional aún no tiene condiciones: los registros permanecerán pendientes hasta que añada reglas.",
    verificationDisclaimer:
      "La coincidencia no es una verificación oficial de empresa, IVA, documento ni propiedad del correo. Los valores con formato válido no demuestran autenticidad.",
    noCustomFields: "No hay campos personalizados elegibles en el formulario principal",
    afterRegistrationLabel: "Después del registro",
    afterRegistrationHelp: "Los mensajes siguen el estado de aprobación verificado del cliente.",
    afterStatusOption: "Mostrar estado de registro",
    afterSuccessOption: "Mostrar mensaje de éxito",
    afterRedirectOption: "Redirigir a una página",
    redirectUrlLabel: "URL de redirección",
    redirectUrlHelp: "Prefiera /pages/… en su tienda.",
    redirectUrlError:
      "Use una ruta de la misma tienda o la URL de la tienda. Los hosts externos están bloqueados.",
    redirectUnsafeBanner:
      "Redirección no segura — al guardar se usará un mensaje.",
    customizationHeading: "Personalización",
    customerMessagesHeading: "Mensajes al cliente",
    advancedHeading: "Ajustes avanzados",
    showLabel: "Mostrar",
    hideLabel: "Ocultar",
    expandLabel: "Expandir",
    collapseLabel: "Contraer",
    pendingTitleLabel: "Título del estado pendiente",
    pendingTitleHelp: "Déjelo en blanco para usar las traducciones de idioma.",
    pendingMessageLabel: "Mensaje del estado pendiente",
    pendingMessageHelp: "Texto sin formato. Déjelo en blanco para usar las traducciones de idioma.",
    successMessageLabel: "Mensaje de éxito",
    successMessageHelp: "El HTML se sanitiza al guardar.",
    previewLabel: "Vista previa",
    previewPendingBadge: "Pendiente",
    previewSuccessBadge: "Éxito",
    previewSuccessTitle: "Registro recibido",
    redirectActiveHelp:
      "La redirección está activa. Los mensajes de estado de la tienda siguientes siguen aplicando tras el inicio de sesión o cuando la redirección no está disponible.",
    emailOffWarning:
      "Los correos de aprobación están desactivados — evite prometer el envío por correo.",
    resetDefaultsLabel: "Restablecer",
    languageSettingsLink: "Ajustes de idioma",
    approvedTagLabel: "Etiqueta de cliente aprobado",
    approvedTagHelp: "No omite por sí sola la validación Strict B2B del pago.",
    approvedTagLockedHelp: "Editable en Standard o Premium.",
    planManualLockedBody: "La aprobación manual se desbloquea en Standard o superior.",
  },
  it: {
    registrationApprovalHeading: "Registrazione e approvazione",
    approvalMethodLabel: "Metodo di approvazione",
    approvalMethodHelp: "I moduli possono ancora sostituire questo valore predefinito.",
    manualApprovalOption: "Approvazione manuale",
    automaticApprovalOption: "Approvazione automatica",
    conditionalApprovalOption: "Approvazione automatica condizionale",
    conditionalHeading: "Condizioni di approvazione automatica",
    conditionalHelp:
      "Approva automaticamente solo quando le condizioni seguenti corrispondono. Altrimenti la registrazione resta in sospeso per la revisione manuale. Le regole usano solo valori convalidati dal server.",
    matchLabel: "Corrispondenza",
    matchAllOption: "Tutte le condizioni (E)",
    matchAnyOption: "Qualsiasi condizione (O)",
    addConditionLabel: "Aggiungi condizione",
    removeConditionLabel: "Rimuovi condizione",
    sourceLabel: "Origine",
    operatorLabel: "Operatore",
    valueLabel: "Valore",
    valueHelp:
      "Per gli elenchi, separa i valori con virgole. Il paese usa codici ISO (es. US, GB).",
    onMatchLabel: "Quando le condizioni corrispondono",
    onMatchApprove: "Approva automaticamente",
    onNoMatchLabel: "Quando le condizioni non corrispondono",
    onNoMatchPending: "Mantieni in sospeso per revisione manuale",
    sourceCountry: "Paese (ISO)",
    sourceEmailDomain: "Dominio e-mail",
    sourceCompany: "Nome azienda",
    sourceTaxId: "Partita IVA / codice fiscale (presenza)",
    sourceCustomField: "Campo del modulo",
    emptyRulesWarning:
      "L’approvazione condizionale non ha ancora condizioni: le registrazioni resteranno in sospeso finché non aggiungi regole.",
    verificationDisclaimer:
      "La corrispondenza non è una verifica ufficiale di azienda, IVA, documento o proprietà dell’e-mail. Valori formalmente validi non dimostrano autenticità.",
    noCustomFields: "Nessun campo personalizzato idoneo nel modulo principale",
    afterRegistrationLabel: "Dopo la registrazione",
    afterRegistrationHelp: "I messaggi seguono lo stato di approvazione verificato del cliente.",
    afterStatusOption: "Mostra stato di registrazione",
    afterSuccessOption: "Mostra messaggio di successo",
    afterRedirectOption: "Reindirizza a una pagina",
    redirectUrlLabel: "URL di reindirizzamento",
    redirectUrlHelp: "Preferisci /pages/… sul tuo negozio.",
    redirectUrlError:
      "Usa un percorso dello stesso negozio o l’URL del negozio. Gli host esterni sono bloccati.",
    redirectUnsafeBanner:
      "Reindirizzamento non sicuro — il salvataggio tornerà a un messaggio.",
    customizationHeading: "Personalizzazione",
    customerMessagesHeading: "Messaggi cliente",
    advancedHeading: "Impostazioni avanzate",
    showLabel: "Mostra",
    hideLabel: "Nascondi",
    expandLabel: "Espandi",
    collapseLabel: "Comprimi",
    pendingTitleLabel: "Titolo stato in sospeso",
    pendingTitleHelp: "Lascia vuoto per usare le traduzioni della lingua.",
    pendingMessageLabel: "Messaggio stato in sospeso",
    pendingMessageHelp: "Testo semplice. Lascia vuoto per usare le traduzioni della lingua.",
    successMessageLabel: "Messaggio di successo",
    successMessageHelp: "L’HTML viene sanitizzato al salvataggio.",
    previewLabel: "Anteprima",
    previewPendingBadge: "In sospeso",
    previewSuccessBadge: "Successo",
    previewSuccessTitle: "Registrazione ricevuta",
    redirectActiveHelp:
      "Il reindirizzamento è attivo. I messaggi di stato del negozio sotto si applicano comunque dopo l’accesso o quando il reindirizzamento non è disponibile.",
    emailOffWarning:
      "Le e-mail di approvazione sono disattivate — evita di promettere la consegna via e-mail.",
    resetDefaultsLabel: "Reimposta",
    languageSettingsLink: "Impostazioni lingua",
    approvedTagLabel: "Tag cliente approvato",
    approvedTagHelp: "Non ignora da sola la validazione Strict B2B del checkout.",
    approvedTagLockedHelp: "Modificabile su Standard o Premium.",
    planManualLockedBody: "L’approvazione manuale si sblocca da Standard in su.",
  },
  nl: {
    registrationApprovalHeading: "Registratie & goedkeuring",
    approvalMethodLabel: "Goedkeuringsmethode",
    approvalMethodHelp: "Formulieren kunnen deze standaard nog overschrijven.",
    manualApprovalOption: "Handmatige goedkeuring",
    automaticApprovalOption: "Automatische goedkeuring",
    conditionalApprovalOption: "Voorwaardelijke automatische goedkeuring",
    conditionalHeading: "Voorwaarden voor automatische goedkeuring",
    conditionalHelp:
      "Keur automatisch alleen goed wanneer de onderstaande voorwaarden overeenkomen. Anders blijft de registratie in behandeling voor handmatige controle. Regels gebruiken alleen servergevalideerde waarden.",
    matchLabel: "Overeenkomst",
    matchAllOption: "Alle voorwaarden (EN)",
    matchAnyOption: "Elke voorwaarde (OF)",
    addConditionLabel: "Voorwaarde toevoegen",
    removeConditionLabel: "Voorwaarde verwijderen",
    sourceLabel: "Bron",
    operatorLabel: "Operatorteken",
    valueLabel: "Waarde",
    valueHelp:
      "Voor lijsten scheidt u waarden met komma’s. Land gebruikt ISO-codes (bijv. US, GB).",
    onMatchLabel: "Wanneer voorwaarden overeenkomen",
    onMatchApprove: "Automatisch goedkeuren",
    onNoMatchLabel: "Wanneer voorwaarden niet overeenkomen",
    onNoMatchPending: "In behandeling houden voor handmatige controle",
    sourceCountry: "Land (ISO)",
    sourceEmailDomain: "E-maildomein",
    sourceCompany: "Bedrijfsnaam",
    sourceTaxId: "KvK-/btw-nummer (aanwezigheid)",
    sourceCustomField: "Formulierveld",
    emptyRulesWarning:
      "Voorwaardelijke goedkeuring heeft nog geen voorwaarden — registraties blijven in behandeling tot u regels toevoegt.",
    verificationDisclaimer:
      "Overeenkomst is geen officiële bedrijfs-, btw-, document- of e-maileigendomsverificatie. Formaatgeldige waarden bewijzen geen authenticiteit.",
    noCustomFields: "Geen geschikte aangepaste velden op het primaire formulier",
    afterRegistrationLabel: "Na registratie",
    afterRegistrationHelp: "Berichten volgen de geverifieerde goedkeuringsstatus van de klant.",
    afterStatusOption: "Registratiestatus tonen",
    afterSuccessOption: "Succesbericht tonen",
    afterRedirectOption: "Doorverwijzen naar een pagina",
    redirectUrlLabel: "Doorverwijzings-URL",
    redirectUrlHelp: "Geef de voorkeur aan /pages/… in je winkel.",
    redirectUrlError:
      "Gebruik een pad van dezelfde winkel of de winkel-URL. Externe hosts worden geblokkeerd.",
    redirectUnsafeBanner:
      "Onveilige doorverwijzing — bij opslaan wordt teruggevallen op een bericht.",
    customizationHeading: "Aanpassing",
    customerMessagesHeading: "Klantberichten",
    advancedHeading: "Geavanceerde instellingen",
    showLabel: "Tonen",
    hideLabel: "Verbergen",
    expandLabel: "Uitvouwen",
    collapseLabel: "Inklappen",
    pendingTitleLabel: "Titel openstaande status",
    pendingTitleHelp: "Laat leeg om taalvertalingen te gebruiken.",
    pendingMessageLabel: "Bericht openstaande status",
    pendingMessageHelp: "Platte tekst. Laat leeg om taalvertalingen te gebruiken.",
    successMessageLabel: "Succesbericht",
    successMessageHelp: "HTML wordt bij opslaan gesaneerd.",
    previewLabel: "Voorbeeld",
    previewPendingBadge: "In behandeling",
    previewSuccessBadge: "Geslaagd",
    previewSuccessTitle: "Registratie ontvangen",
    redirectActiveHelp:
      "Doorverwijzing is actief. Winkelstatusberichten hieronder gelden nog steeds na inloggen of wanneer doorverwijzing niet beschikbaar is.",
    emailOffWarning:
      "Goedkeuringsmails staan uit — beloof geen e-mailbezorging.",
    resetDefaultsLabel: "Herstellen",
    languageSettingsLink: "Taalinstellingen",
    approvedTagLabel: "Goedgekeurde klanttag",
    approvedTagHelp: "Omzeilt Strict B2B-checkoutvalidatie niet op zichzelf.",
    approvedTagLockedHelp: "Bewerkbaar op Standard of Premium.",
    planManualLockedBody: "Handmatige goedkeuring vanaf Standard.",
  },
  pl: {
    registrationApprovalHeading: "Rejestracja i zatwierdzanie",
    approvalMethodLabel: "Metoda zatwierdzania",
    approvalMethodHelp: "Formularze nadal mogą nadpisać tę wartość domyślną.",
    manualApprovalOption: "Zatwierdzanie ręczne",
    automaticApprovalOption: "Zatwierdzanie automatyczne",
    conditionalApprovalOption: "Warunkowe zatwierdzanie automatyczne",
    conditionalHeading: "Warunki automatycznego zatwierdzania",
    conditionalHelp:
      "Zatwierdzaj automatycznie tylko gdy poniższe warunki są spełnione. W przeciwnym razie rejestracja pozostaje oczekująca do ręcznej weryfikacji. Reguły używają wyłącznie wartości zweryfikowanych na serwerze.",
    matchLabel: "Dopasowanie",
    matchAllOption: "Wszystkie warunki (ORAZ)",
    matchAnyOption: "Dowolny warunek (LUB)",
    addConditionLabel: "Dodaj warunek",
    removeConditionLabel: "Usuń warunek",
    sourceLabel: "Źródło",
    operatorLabel: "Operator",
    valueLabel: "Wartość",
    valueHelp:
      "W listach oddzielaj wartości przecinkami. Kraj używa kodów ISO (np. US, GB).",
    onMatchLabel: "Gdy warunki są spełnione",
    onMatchApprove: "Zatwierdź automatycznie",
    onNoMatchLabel: "Gdy warunki nie są spełnione",
    onNoMatchPending: "Pozostaw oczekujące do ręcznej weryfikacji",
    sourceCountry: "Kraj (ISO)",
    sourceEmailDomain: "Domena e-mail",
    sourceCompany: "Nazwa firmy",
    sourceTaxId: "NIP / numer rejestracyjny (obecność)",
    sourceCustomField: "Pole formularza",
    emptyRulesWarning:
      "Warunkowe zatwierdzanie nie ma jeszcze warunków — rejestracje pozostaną oczekujące, dopóki nie dodasz reguł.",
    verificationDisclaimer:
      "Dopasowanie nie jest oficjalną weryfikacją firmy, VAT, dokumentu ani własności e-maila. Poprawny format wartości nie potwierdza autentyczności.",
    noCustomFields: "Brak kwalifikujących się pól niestandardowych w formularzu głównym",
    afterRegistrationLabel: "Po rejestracji",
    afterRegistrationHelp: "Komunikaty zależą od zweryfikowanego stanu zatwierdzenia klienta.",
    afterStatusOption: "Pokaż status rejestracji",
    afterSuccessOption: "Pokaż komunikat o sukcesie",
    afterRedirectOption: "Przekieruj na stronę",
    redirectUrlLabel: "URL przekierowania",
    redirectUrlHelp: "Preferuj /pages/… w swoim sklepie.",
    redirectUrlError:
      "Użyj ścieżki tego samego sklepu lub adresu sklepu. Zewnętrzne hosty są blokowane.",
    redirectUnsafeBanner:
      "Niebezpieczne przekierowanie — zapis wróci do komunikatu.",
    customizationHeading: "Personalizacja",
    customerMessagesHeading: "Komunikaty dla klienta",
    advancedHeading: "Ustawienia zaawansowane",
    showLabel: "Pokaż",
    hideLabel: "Ukryj",
    expandLabel: "Rozwiń",
    collapseLabel: "Zwiń",
    pendingTitleLabel: "Tytuł statusu oczekującego",
    pendingTitleHelp: "Pozostaw puste, aby użyć tłumaczeń języka.",
    pendingMessageLabel: "Komunikat statusu oczekującego",
    pendingMessageHelp: "Zwykły tekst. Pozostaw puste, aby użyć tłumaczeń języka.",
    successMessageLabel: "Komunikat o sukcesie",
    successMessageHelp: "HTML jest oczyszczany przy zapisie.",
    previewLabel: "Podgląd",
    previewPendingBadge: "Oczekujące",
    previewSuccessBadge: "Sukces",
    previewSuccessTitle: "Rejestracja otrzymana",
    redirectActiveHelp:
      "Przekierowanie jest aktywne. Komunikaty stanu sklepu poniżej nadal obowiązują po zalogowaniu lub gdy przekierowanie jest niedostępne.",
    emailOffWarning:
      "E-maile zatwierdzające są wyłączone — unikaj obietnic dostawy e-mailem.",
    resetDefaultsLabel: "Przywróć domyślne",
    languageSettingsLink: "Ustawienia języka",
    approvedTagLabel: "Tag zatwierdzonego klienta",
    approvedTagHelp: "Sam nie omija walidacji Strict B2B przy kasie.",
    approvedTagLockedHelp: "Edytowalne w Standard lub Premium.",
    planManualLockedBody: "Ręczne zatwierdzanie od planu Standard.",
  },
  pt: {
    registrationApprovalHeading: "Registo e aprovação",
    approvalMethodLabel: "Método de aprovação",
    approvalMethodHelp: "Os formulários ainda podem substituir este valor predefinido.",
    manualApprovalOption: "Aprovação manual",
    automaticApprovalOption: "Aprovação automática",
    conditionalApprovalOption: "Aprovação automática condicional",
    conditionalHeading: "Condições de aprovação automática",
    conditionalHelp:
      "Aprova automaticamente apenas quando as condições abaixo correspondem. Caso contrário, o registo permanece pendente para revisão manual. As regras usam apenas valores validados no servidor.",
    matchLabel: "Correspondência",
    matchAllOption: "Todas as condições (E)",
    matchAnyOption: "Qualquer condição (OU)",
    addConditionLabel: "Adicionar condição",
    removeConditionLabel: "Remover condição",
    sourceLabel: "Origem",
    operatorLabel: "Operador",
    valueLabel: "Valor",
    valueHelp:
      "Nas listas, separe os valores com vírgulas. O país usa códigos ISO (ex.: US, GB).",
    onMatchLabel: "Quando as condições correspondem",
    onMatchApprove: "Aprovar automaticamente",
    onNoMatchLabel: "Quando as condições não correspondem",
    onNoMatchPending: "Manter pendente para revisão manual",
    sourceCountry: "País (ISO)",
    sourceEmailDomain: "Domínio de e-mail",
    sourceCompany: "Nome da empresa",
    sourceTaxId: "N.º de registo / fiscal (presença)",
    sourceCustomField: "Campo do formulário",
    emptyRulesWarning:
      "A aprovação condicional ainda não tem condições — os registos permanecerão pendentes até adicionar regras.",
    verificationDisclaimer:
      "A correspondência não é uma verificação oficial de empresa, IVA, documento ou propriedade de e-mail. Valores com formato válido não provam autenticidade.",
    noCustomFields: "Nenhum campo personalizado elegível no formulário principal",
    afterRegistrationLabel: "Após o registo",
    afterRegistrationHelp: "As mensagens seguem o estado de aprovação verificado do cliente.",
    afterStatusOption: "Mostrar estado do registo",
    afterSuccessOption: "Mostrar mensagem de sucesso",
    afterRedirectOption: "Redirecionar para uma página",
    redirectUrlLabel: "URL de redirecionamento",
    redirectUrlHelp: "Prefira /pages/… na sua loja.",
    redirectUrlError:
      "Use um caminho da mesma loja ou o URL da loja. Hosts externos são bloqueados.",
    redirectUnsafeBanner:
      "Redirecionamento inseguro — ao guardar, será usada uma mensagem.",
    customizationHeading: "Personalização",
    customerMessagesHeading: "Mensagens do cliente",
    advancedHeading: "Definições avançadas",
    showLabel: "Mostrar",
    hideLabel: "Ocultar",
    expandLabel: "Expandir",
    collapseLabel: "Fechar",
    pendingTitleLabel: "Título do estado pendente",
    pendingTitleHelp: "Deixe em branco para usar as traduções de idioma.",
    pendingMessageLabel: "Mensagem do estado pendente",
    pendingMessageHelp: "Texto simples. Deixe em branco para usar as traduções de idioma.",
    successMessageLabel: "Mensagem de sucesso",
    successMessageHelp: "O HTML é sanitizado ao guardar.",
    previewLabel: "Pré-visualizar",
    previewPendingBadge: "Pendente",
    previewSuccessBadge: "Sucesso",
    previewSuccessTitle: "Registo recebido",
    redirectActiveHelp:
      "O redirecionamento está ativo. As mensagens de estado da loja abaixo ainda se aplicam após o início de sessão ou quando o redirecionamento não está disponível.",
    emailOffWarning:
      "Os e-mails de aprovação estão desativados — evite prometer entrega por e-mail.",
    resetDefaultsLabel: "Repor predefinições",
    languageSettingsLink: "Definições de idioma",
    approvedTagLabel: "Etiqueta de cliente aprovado",
    approvedTagHelp: "Não contorna sozinha a validação Strict B2B no checkout.",
    approvedTagLockedHelp: "Editável no Standard ou Premium.",
    planManualLockedBody: "A aprovação manual desbloqueia no Standard ou superior.",
  },
};

export function getSettingsApprovalUiStrings(lang: string): SettingsApprovalUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code] || {}) };
}
