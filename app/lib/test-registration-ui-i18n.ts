import { normalizeLangCode } from "./languages";

export const TEST_REGISTRATION_CATEGORY_IDS = [
  "config",
  "conditional",
  "validationConfig",
  "plan",
  "planFile",
  "required",
  "advanced",
  "multistep",
  "metafields",
  "approval",
  "flow",
  "files",
  "isolation",
] as const;

export type TestRegistrationCategoryId = (typeof TEST_REGISTRATION_CATEGORY_IDS)[number];

export type TestRegistrationDetailKey =
  | "tooManyFields"
  | "conditionalValid"
  | "conditionalSelfReference"
  | "conditionalMissingSource"
  | "conditionalUnsupportedSource"
  | "conditionalProtectedTarget"
  | "conditionalInvalidOperator"
  | "conditionalForwardReference"
  | "conditionalCrossStepForward"
  | "conditionalCycle"
  | "conditionalTooManyRuled"
  | "validationConfigInvalid"
  | "planMultiStep"
  | "planFileUpload"
  | "requiredFailed"
  | "requiredPassed"
  | "requiredNotApplicable"
  | "advancedFailed"
  | "advancedConfigInvalid"
  | "advancedBlocked"
  | "advancedPassed"
  | "advancedNotApplicable"
  | "multistepWithProgress"
  | "multistepSteps"
  | "multistepSingle"
  | "metafieldsUnresolved"
  | "metafieldsMapped"
  | "metafieldsWarnings"
  | "metafieldsNone"
  | "approvalBlocked"
  | "approvalAuto"
  | "approvalConditionalApprove"
  | "approvalConditionalPending"
  | "approvalManual"
  | "flowBlocked"
  | "flowSubmittedThenApproved"
  | "flowSubmitted"
  | "filesSimulated"
  | "filesMissing"
  | "filesTooMany"
  | "filesTooLarge"
  | "filesNone"
  | "isolationPassed"
  | "configDraft"
  | "configSaved";

export type TestRegistrationIssueKey =
  | "required"
  | "minSelections"
  | "maxSelections"
  | "allowedOptions"
  | "invalidOption"
  | "invalidCountry"
  | "countryRequiredForAddress"
  | "invalidEmail"
  | "invalidPhone"
  | "passwordLength"
  | "textFormat"
  | "invalidPostalCode"
  | "invalidNumber"
  | "invalidDate"
  | "invalidUrl"
  | "inputTooLong"
  | "tooManyFields"
  | "minLength"
  | "maxLength"
  | "format"
  | "startsWith"
  | "endsWith"
  | "contains"
  | "minValue"
  | "maxValue"
  | "integerOnly"
  | "decimalPlaces"
  | "nonNegative"
  | "positive"
  | "dateRange"
  | "urlProtocol"
  | "emailDomain"
  | "invalidValue";

export type TestRegistrationErrorCode =
  | "methodNotAllowed"
  | "invalidRequest"
  | "formLocked"
  | "formNotFound"
  | "formIdRequired"
  | "draftFieldsRequired"
  | "draftConditionalInvalid"
  | "draftValidationInvalid";

export type TestRegistrationDetailParams = Record<string, string | number | string[]>;

export type TestRegistrationUiStrings = {
  categories: Record<TestRegistrationCategoryId, string>;
  details: Record<TestRegistrationDetailKey, string>;
  issues: Record<TestRegistrationIssueKey, string>;
  errors: Record<TestRegistrationErrorCode, string>;
  modal: {
    previous: string;
    next: string;
    close: string;
    selectPlaceholder: string;
    noFieldsOnStep: string;
    runFailed: string;
    runUnreachable: string;
    none: string;
  };
};

const EN: TestRegistrationUiStrings = {
  categories: {
    config: "Form configuration",
    conditional: "Conditional logic",
    validationConfig: "Advanced validation configuration",
    plan: "Plan requirements",
    planFile: "File upload plan requirements",
    required: "Required fields",
    advanced: "Advanced validation",
    multistep: "Multi-step configuration",
    metafields: "Customer metafield compatibility",
    approval: "Approval prediction",
    flow: "Flow eligibility",
    files: "File upload configuration",
    isolation: "External side-effect isolation",
  },
  details: {
    tooManyFields: "Too many fields (max {max}).",
    conditionalValid: "Conditional graph is valid for this configuration.",
    conditionalSelfReference: "“{field}” cannot depend on itself.",
    conditionalMissingSource: "A condition on “{field}” uses a source field that does not exist.",
    conditionalUnsupportedSource: "A condition on “{field}” uses an unsupported source type ({sourceType}).",
    conditionalProtectedTarget: "Conditional logic cannot hide the protected field type {type}.",
    conditionalInvalidOperator: "A condition on “{field}” uses an invalid operator ({operator}).",
    conditionalForwardReference: "Conditions on “{field}” may only use fields that come before it.",
    conditionalCrossStepForward: "Conditions on “{field}” cannot depend on a later step.",
    conditionalCycle: "Circular conditional dependency detected.",
    conditionalTooManyRuled: "Too many fields with conditional logic (max {max}).",
    validationConfigInvalid: "{count} advanced validation rule setting(s) are invalid. Fix them in the Form Builder.",
    planMultiStep: "Multi-step forms require Standard or higher.",
    planFileUpload: "Document upload fields require Premium.",
    requiredFailed: "Missing required values: {fields}.",
    requiredPassed: "All applicable required fields are satisfied.",
    requiredNotApplicable: "No applicable required fields in this configuration.",
    advancedFailed: "Values failed validation: {fields}.",
    advancedConfigInvalid: "Advanced validation could not run because {count} rule setting(s) are invalid.",
    advancedBlocked: "Advanced rules on {count} field(s) were not evaluated because required values are missing.",
    advancedPassed: "Field values passed advanced validation rules.",
    advancedNotApplicable: "No advanced validation rules applied to the submitted values.",
    multistepWithProgress: "Configuration uses {steps} steps with progress bar enabled.",
    multistepSteps: "Configuration uses {steps} steps.",
    multistepSingle: "Single-step form.",
    metafieldsUnresolved: "{count} mapping(s) unresolved on destination; no metafield writes performed.",
    metafieldsMapped:
      "{count} applicable mapping(s) are locally compatible. Overwrite conflicts were not checked against live customer values. No metafield writes performed.",
    metafieldsWarnings: "Mapping configuration has compatibility warnings. No metafield writes performed.",
    metafieldsNone: "No enabled customer metafield mappings on applicable fields.",
    approvalBlocked: "Approval outcome not evaluated because validation failed.",
    approvalAuto:
      "Eligible for automatic approval based on shop approval mode. External business verification was not performed. Approval was not executed.",
    approvalConditionalApprove:
      "Predicted automatic approval (simulation only). Matched: {matched}. Unmatched or missing: {unmatched}. Reason: {reason}. External business verification was not performed. Approval was not executed.",
    approvalConditionalPending:
      "Predicted pending manual review (simulation only). Matched: {matched}. Unmatched or missing: {unmatched}. Reason: {reason}. External business verification was not performed. Approval was not executed.",
    approvalManual: "Would remain pending manual approval. Approval/rejection was not executed.",
    flowBlocked:
      "Flow eligibility not evaluated because validation failed. No FlowOutbox rows or live triggers were created.",
    flowSubmittedThenApproved:
      "Predicted eligible events: registration_submitted, then registration_approved if automatic approval succeeds. Shopify Flow was not executed and no FlowOutbox records were inserted.",
    flowSubmitted:
      "Predicted eligible events: registration_submitted. Shopify Flow was not executed and no FlowOutbox records were inserted.",
    filesSimulated:
      "File upload fields present. Metadata-only simulation — signatures/malware not verified. No uploads performed.",
    filesMissing: "Missing simulated files for required upload field “{field}”.",
    filesTooMany: "Too many simulated files for “{field}” (max {max}).",
    filesTooLarge: "Simulated file exceeds max size for “{field}” ({maxMb} MB).",
    filesNone: "No file upload fields configured.",
    isolationPassed:
      "Test path did not create customers, registrations, metafields, emails, Flow events, uploads, or snapshots.",
    configDraft: "Testing unsaved draft configuration. No save or publish was performed.",
    configSaved: "Testing saved configuration. No save or publish was performed.",
  },
  issues: {
    required: "This field is required.",
    minSelections: "Select more options.",
    maxSelections: "Too many options selected.",
    allowedOptions: "Invalid option selected.",
    invalidOption: "Select a valid option.",
    invalidCountry: "Select a valid country.",
    countryRequiredForAddress: "Country is required when address is provided.",
    invalidEmail: "Enter a valid email address.",
    invalidPhone: "Enter a valid phone number.",
    passwordLength: "Password must be between 8 and 256 characters.",
    textFormat: "Enter a value in the expected format.",
    invalidPostalCode: "Enter a valid postal code for the selected country.",
    invalidNumber: "Enter a valid number.",
    invalidDate: "Enter a valid date (YYYY-MM-DD).",
    invalidUrl: "Enter a valid http:// or https:// URL.",
    inputTooLong: "Value exceeds maximum allowed size.",
    tooManyFields: "Too many fields.",
    minLength: "Value is too short.",
    maxLength: "Value is too long.",
    format: "Please enter a value in the correct format.",
    startsWith: "Value has an invalid prefix.",
    endsWith: "Value has an invalid suffix.",
    contains: "Value is missing required text.",
    minValue: "Value is below the minimum.",
    maxValue: "Value is above the maximum.",
    integerOnly: "Enter a whole number.",
    decimalPlaces: "Too many decimal places.",
    nonNegative: "Value cannot be negative.",
    positive: "Value must be greater than zero.",
    dateRange: "Date is outside the allowed range.",
    urlProtocol: "Enter a valid URL with an allowed protocol.",
    emailDomain: "Email domain is not allowed.",
    invalidValue: "Please enter a valid value.",
  },
  errors: {
    methodNotAllowed: "Method not allowed.",
    invalidRequest: "The test request was invalid. Reload the page and try again.",
    formLocked: "This form is locked on Basic. Upgrade on Pricing to test additional forms.",
    formNotFound: "Form not found.",
    formIdRequired: "Save the form before testing the saved configuration.",
    draftFieldsRequired: "The draft has no fields to test.",
    draftConditionalInvalid: "Draft configuration has invalid conditional logic.",
    draftValidationInvalid: "Draft configuration has invalid advanced validation rules.",
  },
  modal: {
    previous: "Previous",
    next: "Next",
    close: "Close",
    selectPlaceholder: "Select…",
    noFieldsOnStep: "No fields on this step.",
    runFailed: "Test registration failed.",
    runUnreachable: "Could not run test registration.",
    none: "none",
  },
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, TestRegistrationUiStrings> = {
  fr: {
    categories: {
      config: "Configuration du formulaire",
      conditional: "Logique conditionnelle",
      validationConfig: "Configuration de la validation avancée",
      plan: "Exigences du forfait",
      planFile: "Exigences du forfait pour le téléversement de fichiers",
      required: "Champs obligatoires",
      advanced: "Validation avancée",
      multistep: "Configuration multi-étapes",
      metafields: "Compatibilité des métachamps client",
      approval: "Prévision d’approbation",
      flow: "Éligibilité Flow",
      files: "Configuration du téléversement de fichiers",
      isolation: "Isolation des effets externes",
    },
    details: {
      tooManyFields: "Trop de champs (max. {max}).",
      conditionalValid: "Le graphe conditionnel est valide pour cette configuration.",
      conditionalSelfReference: "« {field} » ne peut pas dépendre de lui-même.",
      conditionalMissingSource: "Une condition sur « {field} » utilise un champ source inexistant.",
      conditionalUnsupportedSource: "Une condition sur « {field} » utilise un type de source non pris en charge ({sourceType}).",
      conditionalProtectedTarget: "La logique conditionnelle ne peut pas masquer le type de champ protégé {type}.",
      conditionalInvalidOperator: "Une condition sur « {field} » utilise un opérateur non valide ({operator}).",
      conditionalForwardReference: "Les conditions sur « {field} » ne peuvent utiliser que des champs placés avant lui.",
      conditionalCrossStepForward: "Les conditions sur « {field} » ne peuvent pas dépendre d’une étape ultérieure.",
      conditionalCycle: "Dépendance conditionnelle circulaire détectée.",
      conditionalTooManyRuled: "Trop de champs avec une logique conditionnelle (max. {max}).",
      validationConfigInvalid: "{count} paramètre(s) de règle de validation avancée ne sont pas valides. Corrigez-les dans le Form Builder.",
      planMultiStep: "Les formulaires multi-étapes nécessitent le forfait Standard ou supérieur.",
      planFileUpload: "Les champs de téléversement de documents nécessitent le forfait Premium.",
      requiredFailed: "Valeurs obligatoires manquantes : {fields}.",
      requiredPassed: "Tous les champs obligatoires applicables sont remplis.",
      requiredNotApplicable: "Aucun champ obligatoire applicable dans cette configuration.",
      advancedFailed: "Valeurs non valides : {fields}.",
      advancedConfigInvalid: "La validation avancée n’a pas pu s’exécuter car {count} paramètre(s) de règle ne sont pas valides.",
      advancedBlocked: "Les règles avancées de {count} champ(s) n’ont pas été évaluées car des valeurs obligatoires manquent.",
      advancedPassed: "Les valeurs des champs respectent les règles de validation avancée.",
      advancedNotApplicable: "Aucune règle de validation avancée ne s’applique aux valeurs envoyées.",
      multistepWithProgress: "La configuration utilise {steps} étapes avec la barre de progression activée.",
      multistepSteps: "La configuration utilise {steps} étapes.",
      multistepSingle: "Formulaire en une seule étape.",
      metafieldsUnresolved: "{count} mappage(s) non résolu(s) à destination ; aucune écriture de métachamp effectuée.",
      metafieldsMapped:
        "{count} mappage(s) applicable(s) localement compatible(s). Les conflits d’écrasement n’ont pas été vérifiés avec les valeurs client réelles. Aucune écriture de métachamp effectuée.",
      metafieldsWarnings: "La configuration des mappages présente des avertissements de compatibilité. Aucune écriture de métachamp effectuée.",
      metafieldsNone: "Aucun mappage de métachamp client activé sur les champs applicables.",
      approvalBlocked: "Résultat d’approbation non évalué car la validation a échoué.",
      approvalAuto:
        "Éligible à l’approbation automatique selon le mode d’approbation de la boutique. Aucune vérification externe de l’entreprise n’a été effectuée. L’approbation n’a pas été exécutée.",
      approvalConditionalApprove:
        "Approbation automatique prévue (simulation uniquement). Correspondances : {matched}. Non correspondants ou manquants : {unmatched}. Motif : {reason}. Aucune vérification externe de l’entreprise n’a été effectuée. L’approbation n’a pas été exécutée.",
      approvalConditionalPending:
        "Examen manuel prévu (simulation uniquement). Correspondances : {matched}. Non correspondants ou manquants : {unmatched}. Motif : {reason}. Aucune vérification externe de l’entreprise n’a été effectuée. L’approbation n’a pas été exécutée.",
      approvalManual: "Resterait en attente d’approbation manuelle. Aucune approbation ni aucun refus n’a été exécuté.",
      flowBlocked:
        "Éligibilité Flow non évaluée car la validation a échoué. Aucune ligne FlowOutbox ni aucun déclencheur réel n’a été créé.",
      flowSubmittedThenApproved:
        "Événements éligibles prévus : registration_submitted, puis registration_approved si l’approbation automatique réussit. Shopify Flow n’a pas été exécuté et aucun enregistrement FlowOutbox n’a été inséré.",
      flowSubmitted:
        "Événements éligibles prévus : registration_submitted. Shopify Flow n’a pas été exécuté et aucun enregistrement FlowOutbox n’a été inséré.",
      filesSimulated:
        "Champs de téléversement présents. Simulation basée uniquement sur les métadonnées — signatures et logiciels malveillants non vérifiés. Aucun fichier téléversé.",
      filesMissing: "Fichiers simulés manquants pour le champ de téléversement obligatoire « {field} ».",
      filesTooMany: "Trop de fichiers simulés pour « {field} » (max. {max}).",
      filesTooLarge: "Un fichier simulé dépasse la taille maximale pour « {field} » ({maxMb} Mo).",
      filesNone: "Aucun champ de téléversement de fichiers configuré.",
      isolationPassed:
        "Le test n’a créé aucun client, inscription, métachamp, e-mail, événement Flow, fichier téléversé ni instantané.",
      configDraft: "Test de la configuration brouillon non enregistrée. Aucun enregistrement ni aucune publication n’a été effectué.",
      configSaved: "Test de la configuration enregistrée. Aucun enregistrement ni aucune publication n’a été effectué.",
    },
    issues: {
      required: "Ce champ est obligatoire.",
      minSelections: "Sélectionnez davantage d’options.",
      maxSelections: "Trop d’options sélectionnées.",
      allowedOptions: "Option sélectionnée non valide.",
      invalidOption: "Sélectionnez une option valide.",
      invalidCountry: "Sélectionnez un pays valide.",
      countryRequiredForAddress: "Le pays est obligatoire lorsqu’une adresse est fournie.",
      invalidEmail: "Saisissez une adresse e-mail valide.",
      invalidPhone: "Saisissez un numéro de téléphone valide.",
      passwordLength: "Le mot de passe doit comporter entre 8 et 256 caractères.",
      textFormat: "Saisissez une valeur au format attendu.",
      invalidPostalCode: "Saisissez un code postal valide pour le pays sélectionné.",
      invalidNumber: "Saisissez un nombre valide.",
      invalidDate: "Saisissez une date valide (AAAA-MM-JJ).",
      invalidUrl: "Saisissez une URL http:// ou https:// valide.",
      inputTooLong: "La valeur dépasse la taille maximale autorisée.",
      tooManyFields: "Trop de champs.",
      minLength: "La valeur est trop courte.",
      maxLength: "La valeur est trop longue.",
      format: "Saisissez une valeur au bon format.",
      startsWith: "Le préfixe de la valeur n’est pas valide.",
      endsWith: "Le suffixe de la valeur n’est pas valide.",
      contains: "La valeur ne contient pas le texte requis.",
      minValue: "La valeur est inférieure au minimum.",
      maxValue: "La valeur est supérieure au maximum.",
      integerOnly: "Saisissez un nombre entier.",
      decimalPlaces: "Trop de décimales.",
      nonNegative: "La valeur ne peut pas être négative.",
      positive: "La valeur doit être supérieure à zéro.",
      dateRange: "La date est en dehors de la plage autorisée.",
      urlProtocol: "Saisissez une URL valide avec un protocole autorisé.",
      emailDomain: "Ce domaine e-mail n’est pas autorisé.",
      invalidValue: "Saisissez une valeur valide.",
    },
    errors: {
      methodNotAllowed: "Méthode non autorisée.",
      invalidRequest: "La demande de test n’est pas valide. Actualisez la page et réessayez.",
      formLocked: "Ce formulaire est verrouillé avec le forfait Basic. Passez à un forfait supérieur dans Tarifs pour tester d’autres formulaires.",
      formNotFound: "Formulaire introuvable.",
      formIdRequired: "Enregistrez le formulaire avant de tester la configuration enregistrée.",
      draftFieldsRequired: "Le brouillon ne contient aucun champ à tester.",
      draftConditionalInvalid: "La configuration brouillon contient une logique conditionnelle non valide.",
      draftValidationInvalid: "La configuration brouillon contient des règles de validation avancée non valides.",
    },
    modal: {
      previous: "Précédent",
      next: "Suivant",
      close: "Fermer",
      selectPlaceholder: "Sélectionner…",
      noFieldsOnStep: "Aucun champ à cette étape.",
      runFailed: "L’inscription de test a échoué.",
      runUnreachable: "Impossible d’exécuter l’inscription de test.",
      none: "aucun",
    },
  },
  de: {
    categories: {
      config: "Formularkonfiguration",
      conditional: "Bedingte Logik",
      validationConfig: "Konfiguration der erweiterten Validierung",
      plan: "Tarifanforderungen",
      planFile: "Tarifanforderungen für Datei-Uploads",
      required: "Pflichtfelder",
      advanced: "Erweiterte Validierung",
      multistep: "Mehrstufige Konfiguration",
      metafields: "Kompatibilität der Kunden-Metafelder",
      approval: "Freigabeprognose",
      flow: "Flow-Berechtigung",
      files: "Konfiguration für Datei-Uploads",
      isolation: "Isolierung externer Nebenwirkungen",
    },
    details: {
      tooManyFields: "Zu viele Felder (max. {max}).",
      conditionalValid: "Der Bedingungsgraph ist für diese Konfiguration gültig.",
      conditionalSelfReference: "„{field}“ kann nicht von sich selbst abhängen.",
      conditionalMissingSource: "Eine Bedingung für „{field}“ verwendet ein nicht vorhandenes Quellfeld.",
      conditionalUnsupportedSource: "Eine Bedingung für „{field}“ verwendet einen nicht unterstützten Quelltyp ({sourceType}).",
      conditionalProtectedTarget: "Bedingte Logik kann den geschützten Feldtyp {type} nicht ausblenden.",
      conditionalInvalidOperator: "Eine Bedingung für „{field}“ verwendet einen ungültigen Operator ({operator}).",
      conditionalForwardReference: "Bedingungen für „{field}“ dürfen nur vorangehende Felder verwenden.",
      conditionalCrossStepForward: "Bedingungen für „{field}“ dürfen nicht von einem späteren Schritt abhängen.",
      conditionalCycle: "Zirkuläre bedingte Abhängigkeit erkannt.",
      conditionalTooManyRuled: "Zu viele Felder mit bedingter Logik (max. {max}).",
      validationConfigInvalid: "{count} Einstellung(en) für erweiterte Validierungsregeln sind ungültig. Korrigieren Sie sie im Form Builder.",
      planMultiStep: "Mehrstufige Formulare erfordern Standard oder höher.",
      planFileUpload: "Felder für Dokument-Uploads erfordern Premium.",
      requiredFailed: "Fehlende Pflichtangaben: {fields}.",
      requiredPassed: "Alle zutreffenden Pflichtfelder sind ausgefüllt.",
      requiredNotApplicable: "Keine zutreffenden Pflichtfelder in dieser Konfiguration.",
      advancedFailed: "Ungültige Werte: {fields}.",
      advancedConfigInvalid: "Die erweiterte Validierung konnte nicht ausgeführt werden, da {count} Regeleinstellung(en) ungültig sind.",
      advancedBlocked: "Erweiterte Regeln für {count} Feld(er) wurden nicht ausgewertet, da Pflichtangaben fehlen.",
      advancedPassed: "Die Feldwerte erfüllen die erweiterten Validierungsregeln.",
      advancedNotApplicable: "Für die übermittelten Werte gelten keine erweiterten Validierungsregeln.",
      multistepWithProgress: "Die Konfiguration verwendet {steps} Schritte mit aktivierter Fortschrittsanzeige.",
      multistepSteps: "Die Konfiguration verwendet {steps} Schritte.",
      multistepSingle: "Einstufiges Formular.",
      metafieldsUnresolved: "{count} Zuordnung(en) am Ziel nicht aufgelöst; keine Metafelder geschrieben.",
      metafieldsMapped:
        "{count} zutreffende Zuordnung(en) sind lokal kompatibel. Überschreibkonflikte wurden nicht mit echten Kundenwerten geprüft. Keine Metafelder geschrieben.",
      metafieldsWarnings: "Die Zuordnungskonfiguration enthält Kompatibilitätswarnungen. Keine Metafelder geschrieben.",
      metafieldsNone: "Keine aktivierten Kunden-Metafeld-Zuordnungen für zutreffende Felder.",
      approvalBlocked: "Freigabeergebnis nicht ausgewertet, da die Validierung fehlgeschlagen ist.",
      approvalAuto:
        "Berechtigt zur automatischen Freigabe gemäß Freigabemodus des Shops. Es wurde keine externe Unternehmensprüfung durchgeführt. Die Freigabe wurde nicht ausgeführt.",
      approvalConditionalApprove:
        "Voraussichtlich automatische Freigabe (nur Simulation). Übereinstimmend: {matched}. Nicht übereinstimmend oder fehlend: {unmatched}. Grund: {reason}. Es wurde keine externe Unternehmensprüfung durchgeführt. Die Freigabe wurde nicht ausgeführt.",
      approvalConditionalPending:
        "Voraussichtlich manuelle Prüfung ausstehend (nur Simulation). Übereinstimmend: {matched}. Nicht übereinstimmend oder fehlend: {unmatched}. Grund: {reason}. Es wurde keine externe Unternehmensprüfung durchgeführt. Die Freigabe wurde nicht ausgeführt.",
      approvalManual: "Würde auf manuelle Freigabe warten. Freigabe oder Ablehnung wurde nicht ausgeführt.",
      flowBlocked:
        "Flow-Berechtigung nicht ausgewertet, da die Validierung fehlgeschlagen ist. Es wurden keine FlowOutbox-Zeilen oder Live-Trigger erstellt.",
      flowSubmittedThenApproved:
        "Voraussichtlich berechtigte Ereignisse: registration_submitted, danach registration_approved, wenn die automatische Freigabe erfolgreich ist. Shopify Flow wurde nicht ausgeführt und es wurden keine FlowOutbox-Einträge angelegt.",
      flowSubmitted:
        "Voraussichtlich berechtigte Ereignisse: registration_submitted. Shopify Flow wurde nicht ausgeführt und es wurden keine FlowOutbox-Einträge angelegt.",
      filesSimulated:
        "Felder für Datei-Uploads vorhanden. Simulation nur mit Metadaten — Signaturen und Schadsoftware nicht geprüft. Es wurden keine Dateien hochgeladen.",
      filesMissing: "Simulierte Dateien für das Pflicht-Uploadfeld „{field}“ fehlen.",
      filesTooMany: "Zu viele simulierte Dateien für „{field}“ (max. {max}).",
      filesTooLarge: "Eine simulierte Datei überschreitet die maximale Größe für „{field}“ ({maxMb} MB).",
      filesNone: "Keine Felder für Datei-Uploads konfiguriert.",
      isolationPassed:
        "Der Test hat keine Kunden, Registrierungen, Metafelder, E-Mails, Flow-Ereignisse, Uploads oder Snapshots erstellt.",
      configDraft: "Test der nicht gespeicherten Entwurfskonfiguration. Es wurde nichts gespeichert oder veröffentlicht.",
      configSaved: "Test der gespeicherten Konfiguration. Es wurde nichts gespeichert oder veröffentlicht.",
    },
    issues: {
      required: "Dieses Feld ist erforderlich.",
      minSelections: "Wählen Sie weitere Optionen aus.",
      maxSelections: "Zu viele Optionen ausgewählt.",
      allowedOptions: "Ungültige Option ausgewählt.",
      invalidOption: "Wählen Sie eine gültige Option aus.",
      invalidCountry: "Wählen Sie ein gültiges Land aus.",
      countryRequiredForAddress: "Das Land ist erforderlich, wenn eine Adresse angegeben wird.",
      invalidEmail: "Geben Sie eine gültige E-Mail-Adresse ein.",
      invalidPhone: "Geben Sie eine gültige Telefonnummer ein.",
      passwordLength: "Das Passwort muss zwischen 8 und 256 Zeichen lang sein.",
      textFormat: "Geben Sie einen Wert im erwarteten Format ein.",
      invalidPostalCode: "Geben Sie eine gültige Postleitzahl für das ausgewählte Land ein.",
      invalidNumber: "Geben Sie eine gültige Zahl ein.",
      invalidDate: "Geben Sie ein gültiges Datum ein (JJJJ-MM-TT).",
      invalidUrl: "Geben Sie eine gültige http://- oder https://-URL ein.",
      inputTooLong: "Der Wert überschreitet die maximal zulässige Größe.",
      tooManyFields: "Zu viele Felder.",
      minLength: "Der Wert ist zu kurz.",
      maxLength: "Der Wert ist zu lang.",
      format: "Geben Sie einen Wert im richtigen Format ein.",
      startsWith: "Der Wert hat ein ungültiges Präfix.",
      endsWith: "Der Wert hat ein ungültiges Suffix.",
      contains: "Dem Wert fehlt der erforderliche Text.",
      minValue: "Der Wert liegt unter dem Minimum.",
      maxValue: "Der Wert liegt über dem Maximum.",
      integerOnly: "Geben Sie eine ganze Zahl ein.",
      decimalPlaces: "Zu viele Dezimalstellen.",
      nonNegative: "Der Wert darf nicht negativ sein.",
      positive: "Der Wert muss größer als null sein.",
      dateRange: "Das Datum liegt außerhalb des zulässigen Bereichs.",
      urlProtocol: "Geben Sie eine gültige URL mit einem zulässigen Protokoll ein.",
      emailDomain: "Diese E-Mail-Domain ist nicht zulässig.",
      invalidValue: "Geben Sie einen gültigen Wert ein.",
    },
    errors: {
      methodNotAllowed: "Methode nicht zulässig.",
      invalidRequest: "Die Testanfrage war ungültig. Laden Sie die Seite neu und versuchen Sie es erneut.",
      formLocked: "Dieses Formular ist im Basic-Tarif gesperrt. Führen Sie unter Preise ein Upgrade durch, um weitere Formulare zu testen.",
      formNotFound: "Formular nicht gefunden.",
      formIdRequired: "Speichern Sie das Formular, bevor Sie die gespeicherte Konfiguration testen.",
      draftFieldsRequired: "Der Entwurf enthält keine Felder zum Testen.",
      draftConditionalInvalid: "Die Entwurfskonfiguration enthält ungültige bedingte Logik.",
      draftValidationInvalid: "Die Entwurfskonfiguration enthält ungültige erweiterte Validierungsregeln.",
    },
    modal: {
      previous: "Zurück",
      next: "Weiter",
      close: "Schließen",
      selectPlaceholder: "Auswählen…",
      noFieldsOnStep: "Keine Felder in diesem Schritt.",
      runFailed: "Testregistrierung fehlgeschlagen.",
      runUnreachable: "Testregistrierung konnte nicht ausgeführt werden.",
      none: "keine",
    },
  },
  es: {
    categories: {
      config: "Configuración del formulario",
      conditional: "Lógica condicional",
      validationConfig: "Configuración de la validación avanzada",
      plan: "Requisitos del plan",
      planFile: "Requisitos del plan para la carga de archivos",
      required: "Campos obligatorios",
      advanced: "Validación avanzada",
      multistep: "Configuración de varios pasos",
      metafields: "Compatibilidad de metacampos de cliente",
      approval: "Predicción de aprobación",
      flow: "Elegibilidad de Flow",
      files: "Configuración de carga de archivos",
      isolation: "Aislamiento de efectos externos",
    },
    details: {
      tooManyFields: "Demasiados campos (máx. {max}).",
      conditionalValid: "El grafo condicional es válido para esta configuración.",
      conditionalSelfReference: "«{field}» no puede depender de sí mismo.",
      conditionalMissingSource: "Una condición en «{field}» usa un campo de origen que no existe.",
      conditionalUnsupportedSource: "Una condición en «{field}» usa un tipo de origen no compatible ({sourceType}).",
      conditionalProtectedTarget: "La lógica condicional no puede ocultar el tipo de campo protegido {type}.",
      conditionalInvalidOperator: "Una condición en «{field}» usa un operador no válido ({operator}).",
      conditionalForwardReference: "Las condiciones en «{field}» solo pueden usar campos anteriores.",
      conditionalCrossStepForward: "Las condiciones en «{field}» no pueden depender de un paso posterior.",
      conditionalCycle: "Se detectó una dependencia condicional circular.",
      conditionalTooManyRuled: "Demasiados campos con lógica condicional (máx. {max}).",
      validationConfigInvalid: "{count} ajuste(s) de reglas de validación avanzada no son válidos. Corrígelos en el Form Builder.",
      planMultiStep: "Los formularios de varios pasos requieren Standard o superior.",
      planFileUpload: "Los campos de carga de documentos requieren Premium.",
      requiredFailed: "Faltan valores obligatorios: {fields}.",
      requiredPassed: "Todos los campos obligatorios aplicables están completos.",
      requiredNotApplicable: "No hay campos obligatorios aplicables en esta configuración.",
      advancedFailed: "Valores no válidos: {fields}.",
      advancedConfigInvalid: "La validación avanzada no se pudo ejecutar porque {count} ajuste(s) de reglas no son válidos.",
      advancedBlocked: "Las reglas avanzadas de {count} campo(s) no se evaluaron porque faltan valores obligatorios.",
      advancedPassed: "Los valores de los campos cumplen las reglas de validación avanzada.",
      advancedNotApplicable: "No se aplicaron reglas de validación avanzada a los valores enviados.",
      multistepWithProgress: "La configuración usa {steps} pasos con la barra de progreso activada.",
      multistepSteps: "La configuración usa {steps} pasos.",
      multistepSingle: "Formulario de un solo paso.",
      metafieldsUnresolved: "{count} asignación(es) sin resolver en el destino; no se escribió ningún metacampo.",
      metafieldsMapped:
        "{count} asignación(es) aplicable(s) son compatibles localmente. No se comprobaron conflictos de sobrescritura con valores reales de clientes. No se escribió ningún metacampo.",
      metafieldsWarnings: "La configuración de asignaciones tiene advertencias de compatibilidad. No se escribió ningún metacampo.",
      metafieldsNone: "No hay asignaciones de metacampos de cliente activadas en los campos aplicables.",
      approvalBlocked: "No se evaluó el resultado de aprobación porque la validación falló.",
      approvalAuto:
        "Apto para aprobación automática según el modo de aprobación de la tienda. No se realizó ninguna verificación externa de la empresa. La aprobación no se ejecutó.",
      approvalConditionalApprove:
        "Aprobación automática prevista (solo simulación). Coincidencias: {matched}. Sin coincidencia o faltantes: {unmatched}. Motivo: {reason}. No se realizó ninguna verificación externa de la empresa. La aprobación no se ejecutó.",
      approvalConditionalPending:
        "Revisión manual prevista (solo simulación). Coincidencias: {matched}. Sin coincidencia o faltantes: {unmatched}. Motivo: {reason}. No se realizó ninguna verificación externa de la empresa. La aprobación no se ejecutó.",
      approvalManual: "Quedaría pendiente de aprobación manual. No se ejecutó ninguna aprobación ni rechazo.",
      flowBlocked:
        "No se evaluó la elegibilidad de Flow porque la validación falló. No se crearon filas de FlowOutbox ni activadores reales.",
      flowSubmittedThenApproved:
        "Eventos aptos previstos: registration_submitted y, después, registration_approved si la aprobación automática se completa. Shopify Flow no se ejecutó y no se insertaron registros de FlowOutbox.",
      flowSubmitted:
        "Eventos aptos previstos: registration_submitted. Shopify Flow no se ejecutó y no se insertaron registros de FlowOutbox.",
      filesSimulated:
        "Hay campos de carga de archivos. Simulación solo con metadatos — no se verificaron firmas ni malware. No se cargó ningún archivo.",
      filesMissing: "Faltan archivos simulados para el campo de carga obligatorio «{field}».",
      filesTooMany: "Demasiados archivos simulados para «{field}» (máx. {max}).",
      filesTooLarge: "Un archivo simulado supera el tamaño máximo para «{field}» ({maxMb} MB).",
      filesNone: "No hay campos de carga de archivos configurados.",
      isolationPassed:
        "La prueba no creó clientes, registros, metacampos, correos electrónicos, eventos de Flow, cargas ni instantáneas.",
      configDraft: "Prueba de la configuración de borrador sin guardar. No se guardó ni se publicó nada.",
      configSaved: "Prueba de la configuración guardada. No se guardó ni se publicó nada.",
    },
    issues: {
      required: "Este campo es obligatorio.",
      minSelections: "Selecciona más opciones.",
      maxSelections: "Se seleccionaron demasiadas opciones.",
      allowedOptions: "Opción seleccionada no válida.",
      invalidOption: "Selecciona una opción válida.",
      invalidCountry: "Selecciona un país válido.",
      countryRequiredForAddress: "El país es obligatorio cuando se indica una dirección.",
      invalidEmail: "Introduce una dirección de correo electrónico válida.",
      invalidPhone: "Introduce un número de teléfono válido.",
      passwordLength: "La contraseña debe tener entre 8 y 256 caracteres.",
      textFormat: "Introduce un valor con el formato esperado.",
      invalidPostalCode: "Introduce un código postal válido para el país seleccionado.",
      invalidNumber: "Introduce un número válido.",
      invalidDate: "Introduce una fecha válida (AAAA-MM-DD).",
      invalidUrl: "Introduce una URL http:// o https:// válida.",
      inputTooLong: "El valor supera el tamaño máximo permitido.",
      tooManyFields: "Demasiados campos.",
      minLength: "El valor es demasiado corto.",
      maxLength: "El valor es demasiado largo.",
      format: "Introduce un valor con el formato correcto.",
      startsWith: "El valor tiene un prefijo no válido.",
      endsWith: "El valor tiene un sufijo no válido.",
      contains: "Al valor le falta el texto obligatorio.",
      minValue: "El valor es inferior al mínimo.",
      maxValue: "El valor es superior al máximo.",
      integerOnly: "Introduce un número entero.",
      decimalPlaces: "Demasiados decimales.",
      nonNegative: "El valor no puede ser negativo.",
      positive: "El valor debe ser mayor que cero.",
      dateRange: "La fecha está fuera del intervalo permitido.",
      urlProtocol: "Introduce una URL válida con un protocolo permitido.",
      emailDomain: "Este dominio de correo electrónico no está permitido.",
      invalidValue: "Introduce un valor válido.",
    },
    errors: {
      methodNotAllowed: "Método no permitido.",
      invalidRequest: "La solicitud de prueba no es válida. Vuelve a cargar la página e inténtalo de nuevo.",
      formLocked: "Este formulario está bloqueado en Basic. Mejora el plan en Precios para probar más formularios.",
      formNotFound: "No se encontró el formulario.",
      formIdRequired: "Guarda el formulario antes de probar la configuración guardada.",
      draftFieldsRequired: "El borrador no tiene campos para probar.",
      draftConditionalInvalid: "La configuración de borrador tiene lógica condicional no válida.",
      draftValidationInvalid: "La configuración de borrador tiene reglas de validación avanzada no válidas.",
    },
    modal: {
      previous: "Anterior",
      next: "Siguiente",
      close: "Cerrar",
      selectPlaceholder: "Seleccionar…",
      noFieldsOnStep: "No hay campos en este paso.",
      runFailed: "El registro de prueba falló.",
      runUnreachable: "No se pudo ejecutar el registro de prueba.",
      none: "ninguno",
    },
  },
  it: {
    categories: {
      config: "Configurazione del modulo",
      conditional: "Logica condizionale",
      validationConfig: "Configurazione della convalida avanzata",
      plan: "Requisiti del piano",
      planFile: "Requisiti del piano per il caricamento file",
      required: "Campi obbligatori",
      advanced: "Convalida avanzata",
      multistep: "Configurazione multi-step",
      metafields: "Compatibilità dei metafield cliente",
      approval: "Previsione di approvazione",
      flow: "Idoneità Flow",
      files: "Configurazione caricamento file",
      isolation: "Isolamento degli effetti esterni",
    },
    details: {
      tooManyFields: "Troppi campi (max {max}).",
      conditionalValid: "Il grafo condizionale è valido per questa configurazione.",
      conditionalSelfReference: "«{field}» non può dipendere da se stesso.",
      conditionalMissingSource: "Una condizione su «{field}» usa un campo di origine inesistente.",
      conditionalUnsupportedSource: "Una condizione su «{field}» usa un tipo di origine non supportato ({sourceType}).",
      conditionalProtectedTarget: "La logica condizionale non può nascondere il tipo di campo protetto {type}.",
      conditionalInvalidOperator: "Una condizione su «{field}» usa un operatore non valido ({operator}).",
      conditionalForwardReference: "Le condizioni su «{field}» possono usare solo campi precedenti.",
      conditionalCrossStepForward: "Le condizioni su «{field}» non possono dipendere da uno step successivo.",
      conditionalCycle: "Rilevata una dipendenza condizionale circolare.",
      conditionalTooManyRuled: "Troppi campi con logica condizionale (max {max}).",
      validationConfigInvalid: "{count} impostazione/i delle regole di convalida avanzata non sono valide. Correggile nel Form Builder.",
      planMultiStep: "I moduli multi-step richiedono Standard o superiore.",
      planFileUpload: "I campi di caricamento documenti richiedono Premium.",
      requiredFailed: "Valori obbligatori mancanti: {fields}.",
      requiredPassed: "Tutti i campi obbligatori applicabili sono compilati.",
      requiredNotApplicable: "Nessun campo obbligatorio applicabile in questa configurazione.",
      advancedFailed: "Valori non validi: {fields}.",
      advancedConfigInvalid: "Impossibile eseguire la convalida avanzata perché {count} impostazione/i delle regole non sono valide.",
      advancedBlocked: "Le regole avanzate di {count} campo/i non sono state valutate perché mancano valori obbligatori.",
      advancedPassed: "I valori dei campi rispettano le regole di convalida avanzata.",
      advancedNotApplicable: "Nessuna regola di convalida avanzata applicata ai valori inviati.",
      multistepWithProgress: "La configurazione usa {steps} step con la barra di avanzamento attiva.",
      multistepSteps: "La configurazione usa {steps} step.",
      multistepSingle: "Modulo a step singolo.",
      metafieldsUnresolved: "{count} mappatura/e non risolte nella destinazione; nessun metafield scritto.",
      metafieldsMapped:
        "{count} mappatura/e applicabili sono compatibili localmente. I conflitti di sovrascrittura non sono stati verificati sui valori reali dei clienti. Nessun metafield scritto.",
      metafieldsWarnings: "La configurazione delle mappature presenta avvisi di compatibilità. Nessun metafield scritto.",
      metafieldsNone: "Nessuna mappatura di metafield cliente attiva sui campi applicabili.",
      approvalBlocked: "Esito dell’approvazione non valutato perché la convalida non è riuscita.",
      approvalAuto:
        "Idoneo all’approvazione automatica in base alla modalità di approvazione del negozio. Non è stata eseguita alcuna verifica aziendale esterna. L’approvazione non è stata eseguita.",
      approvalConditionalApprove:
        "Approvazione automatica prevista (solo simulazione). Corrispondenze: {matched}. Non corrispondenti o mancanti: {unmatched}. Motivo: {reason}. Non è stata eseguita alcuna verifica aziendale esterna. L’approvazione non è stata eseguita.",
      approvalConditionalPending:
        "Revisione manuale prevista (solo simulazione). Corrispondenze: {matched}. Non corrispondenti o mancanti: {unmatched}. Motivo: {reason}. Non è stata eseguita alcuna verifica aziendale esterna. L’approvazione non è stata eseguita.",
      approvalManual: "Resterebbe in attesa di approvazione manuale. Nessuna approvazione o rifiuto è stato eseguito.",
      flowBlocked:
        "Idoneità Flow non valutata perché la convalida non è riuscita. Non sono state create righe FlowOutbox né trigger reali.",
      flowSubmittedThenApproved:
        "Eventi idonei previsti: registration_submitted, poi registration_approved se l’approvazione automatica riesce. Shopify Flow non è stato eseguito e non sono stati inseriti record FlowOutbox.",
      flowSubmitted:
        "Eventi idonei previsti: registration_submitted. Shopify Flow non è stato eseguito e non sono stati inseriti record FlowOutbox.",
      filesSimulated:
        "Sono presenti campi di caricamento file. Simulazione basata solo sui metadati — firme e malware non verificati. Nessun file caricato.",
      filesMissing: "File simulati mancanti per il campo di caricamento obbligatorio «{field}».",
      filesTooMany: "Troppi file simulati per «{field}» (max {max}).",
      filesTooLarge: "Un file simulato supera la dimensione massima per «{field}» ({maxMb} MB).",
      filesNone: "Nessun campo di caricamento file configurato.",
      isolationPassed:
        "Il test non ha creato clienti, registrazioni, metafield, email, eventi Flow, caricamenti o snapshot.",
      configDraft: "Test della configurazione bozza non salvata. Non è stato salvato né pubblicato nulla.",
      configSaved: "Test della configurazione salvata. Non è stato salvato né pubblicato nulla.",
    },
    issues: {
      required: "Questo campo è obbligatorio.",
      minSelections: "Seleziona altre opzioni.",
      maxSelections: "Troppe opzioni selezionate.",
      allowedOptions: "Opzione selezionata non valida.",
      invalidOption: "Seleziona un’opzione valida.",
      invalidCountry: "Seleziona un paese valido.",
      countryRequiredForAddress: "Il paese è obbligatorio quando viene indicato un indirizzo.",
      invalidEmail: "Inserisci un indirizzo email valido.",
      invalidPhone: "Inserisci un numero di telefono valido.",
      passwordLength: "La password deve contenere tra 8 e 256 caratteri.",
      textFormat: "Inserisci un valore nel formato previsto.",
      invalidPostalCode: "Inserisci un CAP valido per il paese selezionato.",
      invalidNumber: "Inserisci un numero valido.",
      invalidDate: "Inserisci una data valida (AAAA-MM-GG).",
      invalidUrl: "Inserisci un URL http:// o https:// valido.",
      inputTooLong: "Il valore supera la dimensione massima consentita.",
      tooManyFields: "Troppi campi.",
      minLength: "Il valore è troppo corto.",
      maxLength: "Il valore è troppo lungo.",
      format: "Inserisci un valore nel formato corretto.",
      startsWith: "Il valore ha un prefisso non valido.",
      endsWith: "Il valore ha un suffisso non valido.",
      contains: "Nel valore manca il testo richiesto.",
      minValue: "Il valore è inferiore al minimo.",
      maxValue: "Il valore è superiore al massimo.",
      integerOnly: "Inserisci un numero intero.",
      decimalPlaces: "Troppe cifre decimali.",
      nonNegative: "Il valore non può essere negativo.",
      positive: "Il valore deve essere maggiore di zero.",
      dateRange: "La data è al di fuori dell’intervallo consentito.",
      urlProtocol: "Inserisci un URL valido con un protocollo consentito.",
      emailDomain: "Questo dominio email non è consentito.",
      invalidValue: "Inserisci un valore valido.",
    },
    errors: {
      methodNotAllowed: "Metodo non consentito.",
      invalidRequest: "La richiesta di test non è valida. Ricarica la pagina e riprova.",
      formLocked: "Questo modulo è bloccato con il piano Basic. Esegui l’upgrade in Prezzi per testare altri moduli.",
      formNotFound: "Modulo non trovato.",
      formIdRequired: "Salva il modulo prima di testare la configurazione salvata.",
      draftFieldsRequired: "La bozza non contiene campi da testare.",
      draftConditionalInvalid: "La configurazione bozza contiene una logica condizionale non valida.",
      draftValidationInvalid: "La configurazione bozza contiene regole di convalida avanzata non valide.",
    },
    modal: {
      previous: "Indietro",
      next: "Avanti",
      close: "Chiudi",
      selectPlaceholder: "Seleziona…",
      noFieldsOnStep: "Nessun campo in questo step.",
      runFailed: "Registrazione di test non riuscita.",
      runUnreachable: "Impossibile eseguire la registrazione di test.",
      none: "nessuno",
    },
  },
  nl: {
    categories: {
      config: "Formulierconfiguratie",
      conditional: "Voorwaardelijke logica",
      validationConfig: "Configuratie van geavanceerde validatie",
      plan: "Abonnementsvereisten",
      planFile: "Abonnementsvereisten voor bestandsuploads",
      required: "Verplichte velden",
      advanced: "Geavanceerde validatie",
      multistep: "Configuratie met meerdere stappen",
      metafields: "Compatibiliteit van klantmetavelden",
      approval: "Goedkeuringsvoorspelling",
      flow: "Flow-geschiktheid",
      files: "Configuratie van bestandsuploads",
      isolation: "Isolatie van externe neveneffecten",
    },
    details: {
      tooManyFields: "Te veel velden (max. {max}).",
      conditionalValid: "De voorwaardengrafiek is geldig voor deze configuratie.",
      conditionalSelfReference: "‘{field}’ kan niet van zichzelf afhangen.",
      conditionalMissingSource: "Een voorwaarde op ‘{field}’ gebruikt een bronveld dat niet bestaat.",
      conditionalUnsupportedSource: "Een voorwaarde op ‘{field}’ gebruikt een niet-ondersteund brontype ({sourceType}).",
      conditionalProtectedTarget: "Voorwaardelijke logica kan het beschermde veldtype {type} niet verbergen.",
      conditionalInvalidOperator: "Een voorwaarde op ‘{field}’ gebruikt een ongeldige operator ({operator}).",
      conditionalForwardReference: "Voorwaarden op ‘{field}’ mogen alleen eerdere velden gebruiken.",
      conditionalCrossStepForward: "Voorwaarden op ‘{field}’ mogen niet afhangen van een latere stap.",
      conditionalCycle: "Circulaire voorwaardelijke afhankelijkheid gedetecteerd.",
      conditionalTooManyRuled: "Te veel velden met voorwaardelijke logica (max. {max}).",
      validationConfigInvalid: "{count} instelling(en) voor geavanceerde validatieregels zijn ongeldig. Corrigeer ze in de Form Builder.",
      planMultiStep: "Formulieren met meerdere stappen vereisen Standard of hoger.",
      planFileUpload: "Velden voor documentuploads vereisen Premium.",
      requiredFailed: "Ontbrekende verplichte waarden: {fields}.",
      requiredPassed: "Alle toepasselijke verplichte velden zijn ingevuld.",
      requiredNotApplicable: "Geen toepasselijke verplichte velden in deze configuratie.",
      advancedFailed: "Ongeldige waarden: {fields}.",
      advancedConfigInvalid: "Geavanceerde validatie kon niet worden uitgevoerd omdat {count} regelinstelling(en) ongeldig zijn.",
      advancedBlocked: "Geavanceerde regels voor {count} veld(en) zijn niet geëvalueerd omdat verplichte waarden ontbreken.",
      advancedPassed: "De veldwaarden voldoen aan de geavanceerde validatieregels.",
      advancedNotApplicable: "Er zijn geen geavanceerde validatieregels toegepast op de verzonden waarden.",
      multistepWithProgress: "De configuratie gebruikt {steps} stappen met de voortgangsbalk ingeschakeld.",
      multistepSteps: "De configuratie gebruikt {steps} stappen.",
      multistepSingle: "Formulier met één stap.",
      metafieldsUnresolved: "{count} koppeling(en) niet opgelost op de bestemming; er zijn geen metavelden geschreven.",
      metafieldsMapped:
        "{count} toepasselijke koppeling(en) zijn lokaal compatibel. Overschrijfconflicten zijn niet gecontroleerd tegen echte klantwaarden. Er zijn geen metavelden geschreven.",
      metafieldsWarnings: "De koppelingsconfiguratie heeft compatibiliteitswaarschuwingen. Er zijn geen metavelden geschreven.",
      metafieldsNone: "Geen ingeschakelde klantmetaveldkoppelingen op toepasselijke velden.",
      approvalBlocked: "Goedkeuringsresultaat niet geëvalueerd omdat de validatie is mislukt.",
      approvalAuto:
        "Komt in aanmerking voor automatische goedkeuring op basis van de goedkeuringsmodus van de winkel. Er is geen externe bedrijfsverificatie uitgevoerd. De goedkeuring is niet uitgevoerd.",
      approvalConditionalApprove:
        "Voorspelde automatische goedkeuring (alleen simulatie). Overeenkomend: {matched}. Niet overeenkomend of ontbrekend: {unmatched}. Reden: {reason}. Er is geen externe bedrijfsverificatie uitgevoerd. De goedkeuring is niet uitgevoerd.",
      approvalConditionalPending:
        "Voorspelde handmatige beoordeling (alleen simulatie). Overeenkomend: {matched}. Niet overeenkomend of ontbrekend: {unmatched}. Reden: {reason}. Er is geen externe bedrijfsverificatie uitgevoerd. De goedkeuring is niet uitgevoerd.",
      approvalManual: "Zou in afwachting van handmatige goedkeuring blijven. Er is geen goedkeuring of afwijzing uitgevoerd.",
      flowBlocked:
        "Flow-geschiktheid niet geëvalueerd omdat de validatie is mislukt. Er zijn geen FlowOutbox-rijen of live triggers aangemaakt.",
      flowSubmittedThenApproved:
        "Voorspelde geschikte gebeurtenissen: registration_submitted, daarna registration_approved als de automatische goedkeuring slaagt. Shopify Flow is niet uitgevoerd en er zijn geen FlowOutbox-records toegevoegd.",
      flowSubmitted:
        "Voorspelde geschikte gebeurtenissen: registration_submitted. Shopify Flow is niet uitgevoerd en er zijn geen FlowOutbox-records toegevoegd.",
      filesSimulated:
        "Er zijn velden voor bestandsuploads. Simulatie alleen op basis van metadata — handtekeningen en malware niet gecontroleerd. Er zijn geen bestanden geüpload.",
      filesMissing: "Gesimuleerde bestanden ontbreken voor het verplichte uploadveld ‘{field}’.",
      filesTooMany: "Te veel gesimuleerde bestanden voor ‘{field}’ (max. {max}).",
      filesTooLarge: "Een gesimuleerd bestand overschrijdt de maximale grootte voor ‘{field}’ ({maxMb} MB).",
      filesNone: "Geen velden voor bestandsuploads geconfigureerd.",
      isolationPassed:
        "De test heeft geen klanten, registraties, metavelden, e-mails, Flow-gebeurtenissen, uploads of snapshots aangemaakt.",
      configDraft: "Test van de niet-opgeslagen conceptconfiguratie. Er is niets opgeslagen of gepubliceerd.",
      configSaved: "Test van de opgeslagen configuratie. Er is niets opgeslagen of gepubliceerd.",
    },
    issues: {
      required: "Dit veld is verplicht.",
      minSelections: "Selecteer meer opties.",
      maxSelections: "Te veel opties geselecteerd.",
      allowedOptions: "Ongeldige optie geselecteerd.",
      invalidOption: "Selecteer een geldige optie.",
      invalidCountry: "Selecteer een geldig land.",
      countryRequiredForAddress: "Het land is verplicht wanneer een adres is opgegeven.",
      invalidEmail: "Voer een geldig e-mailadres in.",
      invalidPhone: "Voer een geldig telefoonnummer in.",
      passwordLength: "Het wachtwoord moet tussen 8 en 256 tekens lang zijn.",
      textFormat: "Voer een waarde in het verwachte formaat in.",
      invalidPostalCode: "Voer een geldige postcode in voor het geselecteerde land.",
      invalidNumber: "Voer een geldig getal in.",
      invalidDate: "Voer een geldige datum in (JJJJ-MM-DD).",
      invalidUrl: "Voer een geldige http://- of https://-URL in.",
      inputTooLong: "De waarde overschrijdt de maximaal toegestane grootte.",
      tooManyFields: "Te veel velden.",
      minLength: "De waarde is te kort.",
      maxLength: "De waarde is te lang.",
      format: "Voer een waarde in het juiste formaat in.",
      startsWith: "De waarde heeft een ongeldig voorvoegsel.",
      endsWith: "De waarde heeft een ongeldig achtervoegsel.",
      contains: "De vereiste tekst ontbreekt in de waarde.",
      minValue: "De waarde ligt onder het minimum.",
      maxValue: "De waarde ligt boven het maximum.",
      integerOnly: "Voer een geheel getal in.",
      decimalPlaces: "Te veel decimalen.",
      nonNegative: "De waarde mag niet negatief zijn.",
      positive: "De waarde moet groter zijn dan nul.",
      dateRange: "De datum valt buiten het toegestane bereik.",
      urlProtocol: "Voer een geldige URL met een toegestaan protocol in.",
      emailDomain: "Dit e-maildomein is niet toegestaan.",
      invalidValue: "Voer een geldige waarde in.",
    },
    errors: {
      methodNotAllowed: "Methode niet toegestaan.",
      invalidRequest: "Het testverzoek is ongeldig. Vernieuw de pagina en probeer het opnieuw.",
      formLocked: "Dit formulier is vergrendeld op Basic. Upgrade via Prijzen om meer formulieren te testen.",
      formNotFound: "Formulier niet gevonden.",
      formIdRequired: "Sla het formulier op voordat je de opgeslagen configuratie test.",
      draftFieldsRequired: "Het concept bevat geen velden om te testen.",
      draftConditionalInvalid: "De conceptconfiguratie bevat ongeldige voorwaardelijke logica.",
      draftValidationInvalid: "De conceptconfiguratie bevat ongeldige geavanceerde validatieregels.",
    },
    modal: {
      previous: "Vorige",
      next: "Volgende",
      close: "Sluiten",
      selectPlaceholder: "Selecteren…",
      noFieldsOnStep: "Geen velden in deze stap.",
      runFailed: "Testregistratie mislukt.",
      runUnreachable: "Kan de testregistratie niet uitvoeren.",
      none: "geen",
    },
  },
  pl: {
    categories: {
      config: "Konfiguracja formularza",
      conditional: "Logika warunkowa",
      validationConfig: "Konfiguracja zaawansowanej walidacji",
      plan: "Wymagania planu",
      planFile: "Wymagania planu dla przesyłania plików",
      required: "Pola wymagane",
      advanced: "Zaawansowana walidacja",
      multistep: "Konfiguracja wieloetapowa",
      metafields: "Zgodność metapól klienta",
      approval: "Prognoza zatwierdzenia",
      flow: "Kwalifikowalność Flow",
      files: "Konfiguracja przesyłania plików",
      isolation: "Izolacja zewnętrznych skutków ubocznych",
    },
    details: {
      tooManyFields: "Za dużo pól (maks. {max}).",
      conditionalValid: "Graf warunków jest prawidłowy dla tej konfiguracji.",
      conditionalSelfReference: "„{field}” nie może zależeć od samego siebie.",
      conditionalMissingSource: "Warunek pola „{field}” używa nieistniejącego pola źródłowego.",
      conditionalUnsupportedSource: "Warunek pola „{field}” używa nieobsługiwanego typu źródła ({sourceType}).",
      conditionalProtectedTarget: "Logika warunkowa nie może ukryć chronionego typu pola {type}.",
      conditionalInvalidOperator: "Warunek pola „{field}” używa nieprawidłowego operatora ({operator}).",
      conditionalForwardReference: "Warunki pola „{field}” mogą używać tylko wcześniejszych pól.",
      conditionalCrossStepForward: "Warunki pola „{field}” nie mogą zależeć od późniejszego etapu.",
      conditionalCycle: "Wykryto cykliczną zależność warunkową.",
      conditionalTooManyRuled: "Za dużo pól z logiką warunkową (maks. {max}).",
      validationConfigInvalid: "Nieprawidłowe ustawienia reguł zaawansowanej walidacji: {count}. Popraw je w Form Builderze.",
      planMultiStep: "Formularze wieloetapowe wymagają planu Standard lub wyższego.",
      planFileUpload: "Pola przesyłania dokumentów wymagają planu Premium.",
      requiredFailed: "Brakujące wymagane wartości: {fields}.",
      requiredPassed: "Wszystkie mające zastosowanie pola wymagane są wypełnione.",
      requiredNotApplicable: "Brak mających zastosowanie pól wymaganych w tej konfiguracji.",
      advancedFailed: "Nieprawidłowe wartości: {fields}.",
      advancedConfigInvalid: "Nie można uruchomić zaawansowanej walidacji, ponieważ ustawienia reguł są nieprawidłowe (liczba: {count}).",
      advancedBlocked: "Zaawansowane reguły dla pól (liczba: {count}) nie zostały ocenione, ponieważ brakuje wymaganych wartości.",
      advancedPassed: "Wartości pól spełniają reguły zaawansowanej walidacji.",
      advancedNotApplicable: "Do przesłanych wartości nie zastosowano żadnych reguł zaawansowanej walidacji.",
      multistepWithProgress: "Konfiguracja ma etapy (liczba: {steps}) z włączonym paskiem postępu.",
      multistepSteps: "Konfiguracja ma etapy (liczba: {steps}).",
      multistepSingle: "Formularz jednoetapowy.",
      metafieldsUnresolved: "Nierozwiązane mapowania w miejscu docelowym: {count}; nie zapisano żadnych metapól.",
      metafieldsMapped:
        "Mapowania zgodne lokalnie: {count}. Konflikty nadpisania nie zostały sprawdzone z rzeczywistymi wartościami klientów. Nie zapisano żadnych metapól.",
      metafieldsWarnings: "Konfiguracja mapowań zawiera ostrzeżenia o zgodności. Nie zapisano żadnych metapól.",
      metafieldsNone: "Brak włączonych mapowań metapól klienta w mających zastosowanie polach.",
      approvalBlocked: "Wynik zatwierdzenia nie został oceniony, ponieważ walidacja nie powiodła się.",
      approvalAuto:
        "Kwalifikuje się do automatycznego zatwierdzenia zgodnie z trybem zatwierdzania sklepu. Nie przeprowadzono zewnętrznej weryfikacji firmy. Zatwierdzenie nie zostało wykonane.",
      approvalConditionalApprove:
        "Przewidywane automatyczne zatwierdzenie (tylko symulacja). Dopasowane: {matched}. Niedopasowane lub brakujące: {unmatched}. Powód: {reason}. Nie przeprowadzono zewnętrznej weryfikacji firmy. Zatwierdzenie nie zostało wykonane.",
      approvalConditionalPending:
        "Przewidywana ręczna weryfikacja (tylko symulacja). Dopasowane: {matched}. Niedopasowane lub brakujące: {unmatched}. Powód: {reason}. Nie przeprowadzono zewnętrznej weryfikacji firmy. Zatwierdzenie nie zostało wykonane.",
      approvalManual: "Rejestracja oczekiwałaby na ręczne zatwierdzenie. Nie wykonano zatwierdzenia ani odrzucenia.",
      flowBlocked:
        "Kwalifikowalność Flow nie została oceniona, ponieważ walidacja nie powiodła się. Nie utworzono wierszy FlowOutbox ani rzeczywistych wyzwalaczy.",
      flowSubmittedThenApproved:
        "Przewidywane kwalifikujące się zdarzenia: registration_submitted, a następnie registration_approved, jeśli automatyczne zatwierdzenie się powiedzie. Shopify Flow nie został uruchomiony i nie dodano rekordów FlowOutbox.",
      flowSubmitted:
        "Przewidywane kwalifikujące się zdarzenia: registration_submitted. Shopify Flow nie został uruchomiony i nie dodano rekordów FlowOutbox.",
      filesSimulated:
        "Formularz zawiera pola przesyłania plików. Symulacja tylko na podstawie metadanych — podpisy i złośliwe oprogramowanie nie zostały sprawdzone. Nie przesłano żadnych plików.",
      filesMissing: "Brak symulowanych plików dla wymaganego pola przesyłania „{field}”.",
      filesTooMany: "Za dużo symulowanych plików dla „{field}” (maks. {max}).",
      filesTooLarge: "Symulowany plik przekracza maksymalny rozmiar dla „{field}” ({maxMb} MB).",
      filesNone: "Nie skonfigurowano pól przesyłania plików.",
      isolationPassed:
        "Test nie utworzył klientów, rejestracji, metapól, e-maili, zdarzeń Flow, przesłanych plików ani migawek.",
      configDraft: "Test niezapisanej konfiguracji roboczej. Niczego nie zapisano ani nie opublikowano.",
      configSaved: "Test zapisanej konfiguracji. Niczego nie zapisano ani nie opublikowano.",
    },
    issues: {
      required: "To pole jest wymagane.",
      minSelections: "Wybierz więcej opcji.",
      maxSelections: "Wybrano za dużo opcji.",
      allowedOptions: "Wybrano nieprawidłową opcję.",
      invalidOption: "Wybierz prawidłową opcję.",
      invalidCountry: "Wybierz prawidłowy kraj.",
      countryRequiredForAddress: "Kraj jest wymagany, gdy podano adres.",
      invalidEmail: "Wpisz prawidłowy adres e-mail.",
      invalidPhone: "Wpisz prawidłowy numer telefonu.",
      passwordLength: "Hasło musi mieć od 8 do 256 znaków.",
      textFormat: "Wpisz wartość w oczekiwanym formacie.",
      invalidPostalCode: "Wpisz prawidłowy kod pocztowy dla wybranego kraju.",
      invalidNumber: "Wpisz prawidłową liczbę.",
      invalidDate: "Wpisz prawidłową datę (RRRR-MM-DD).",
      invalidUrl: "Wpisz prawidłowy adres URL http:// lub https://.",
      inputTooLong: "Wartość przekracza maksymalny dozwolony rozmiar.",
      tooManyFields: "Za dużo pól.",
      minLength: "Wartość jest za krótka.",
      maxLength: "Wartość jest za długa.",
      format: "Wpisz wartość w prawidłowym formacie.",
      startsWith: "Wartość ma nieprawidłowy prefiks.",
      endsWith: "Wartość ma nieprawidłowy sufiks.",
      contains: "W wartości brakuje wymaganego tekstu.",
      minValue: "Wartość jest niższa niż minimum.",
      maxValue: "Wartość jest wyższa niż maksimum.",
      integerOnly: "Wpisz liczbę całkowitą.",
      decimalPlaces: "Za dużo miejsc po przecinku.",
      nonNegative: "Wartość nie może być ujemna.",
      positive: "Wartość musi być większa od zera.",
      dateRange: "Data jest poza dozwolonym zakresem.",
      urlProtocol: "Wpisz prawidłowy adres URL z dozwolonym protokołem.",
      emailDomain: "Ta domena e-mail jest niedozwolona.",
      invalidValue: "Wpisz prawidłową wartość.",
    },
    errors: {
      methodNotAllowed: "Metoda niedozwolona.",
      invalidRequest: "Żądanie testu jest nieprawidłowe. Odśwież stronę i spróbuj ponownie.",
      formLocked: "Ten formularz jest zablokowany w planie Basic. Przejdź na wyższy plan w Cenniku, aby testować kolejne formularze.",
      formNotFound: "Nie znaleziono formularza.",
      formIdRequired: "Zapisz formularz przed przetestowaniem zapisanej konfiguracji.",
      draftFieldsRequired: "Wersja robocza nie zawiera pól do przetestowania.",
      draftConditionalInvalid: "Konfiguracja robocza zawiera nieprawidłową logikę warunkową.",
      draftValidationInvalid: "Konfiguracja robocza zawiera nieprawidłowe reguły zaawansowanej walidacji.",
    },
    modal: {
      previous: "Wstecz",
      next: "Dalej",
      close: "Zamknij",
      selectPlaceholder: "Wybierz…",
      noFieldsOnStep: "Brak pól na tym etapie.",
      runFailed: "Rejestracja testowa nie powiodła się.",
      runUnreachable: "Nie można uruchomić rejestracji testowej.",
      none: "brak",
    },
  },
  pt: {
    categories: {
      config: "Configuração do formulário",
      conditional: "Lógica condicional",
      validationConfig: "Configuração da validação avançada",
      plan: "Requisitos do plano",
      planFile: "Requisitos do plano para envio de arquivos",
      required: "Campos obrigatórios",
      advanced: "Validação avançada",
      multistep: "Configuração de várias etapas",
      metafields: "Compatibilidade de metacampos do cliente",
      approval: "Previsão de aprovação",
      flow: "Elegibilidade do Flow",
      files: "Configuração de envio de arquivos",
      isolation: "Isolamento de efeitos externos",
    },
    details: {
      tooManyFields: "Campos demais (máx. {max}).",
      conditionalValid: "O grafo condicional é válido para esta configuração.",
      conditionalSelfReference: "“{field}” não pode depender de si mesmo.",
      conditionalMissingSource: "Uma condição em “{field}” usa um campo de origem inexistente.",
      conditionalUnsupportedSource: "Uma condição em “{field}” usa um tipo de origem não compatível ({sourceType}).",
      conditionalProtectedTarget: "A lógica condicional não pode ocultar o tipo de campo protegido {type}.",
      conditionalInvalidOperator: "Uma condição em “{field}” usa um operador inválido ({operator}).",
      conditionalForwardReference: "As condições em “{field}” só podem usar campos anteriores.",
      conditionalCrossStepForward: "As condições em “{field}” não podem depender de uma etapa posterior.",
      conditionalCycle: "Dependência condicional circular detectada.",
      conditionalTooManyRuled: "Campos demais com lógica condicional (máx. {max}).",
      validationConfigInvalid: "{count} configuração(ões) de regras de validação avançada são inválidas. Corrija-as no Form Builder.",
      planMultiStep: "Formulários de várias etapas exigem o plano Standard ou superior.",
      planFileUpload: "Campos de envio de documentos exigem o plano Premium.",
      requiredFailed: "Valores obrigatórios ausentes: {fields}.",
      requiredPassed: "Todos os campos obrigatórios aplicáveis foram preenchidos.",
      requiredNotApplicable: "Nenhum campo obrigatório aplicável nesta configuração.",
      advancedFailed: "Valores inválidos: {fields}.",
      advancedConfigInvalid: "Não foi possível executar a validação avançada porque {count} configuração(ões) de regras são inválidas.",
      advancedBlocked: "As regras avançadas de {count} campo(s) não foram avaliadas porque faltam valores obrigatórios.",
      advancedPassed: "Os valores dos campos atendem às regras de validação avançada.",
      advancedNotApplicable: "Nenhuma regra de validação avançada foi aplicada aos valores enviados.",
      multistepWithProgress: "A configuração usa {steps} etapas com a barra de progresso ativada.",
      multistepSteps: "A configuração usa {steps} etapas.",
      multistepSingle: "Formulário de etapa única.",
      metafieldsUnresolved: "{count} mapeamento(s) não resolvido(s) no destino; nenhum metacampo foi gravado.",
      metafieldsMapped:
        "{count} mapeamento(s) aplicável(is) são compatíveis localmente. Conflitos de substituição não foram verificados com valores reais de clientes. Nenhum metacampo foi gravado.",
      metafieldsWarnings: "A configuração de mapeamentos tem avisos de compatibilidade. Nenhum metacampo foi gravado.",
      metafieldsNone: "Nenhum mapeamento de metacampo do cliente ativado nos campos aplicáveis.",
      approvalBlocked: "Resultado da aprovação não avaliado porque a validação falhou.",
      approvalAuto:
        "Elegível para aprovação automática com base no modo de aprovação da loja. Nenhuma verificação externa da empresa foi realizada. A aprovação não foi executada.",
      approvalConditionalApprove:
        "Aprovação automática prevista (somente simulação). Correspondências: {matched}. Sem correspondência ou ausentes: {unmatched}. Motivo: {reason}. Nenhuma verificação externa da empresa foi realizada. A aprovação não foi executada.",
      approvalConditionalPending:
        "Revisão manual prevista (somente simulação). Correspondências: {matched}. Sem correspondência ou ausentes: {unmatched}. Motivo: {reason}. Nenhuma verificação externa da empresa foi realizada. A aprovação não foi executada.",
      approvalManual: "Ficaria pendente de aprovação manual. Nenhuma aprovação ou rejeição foi executada.",
      flowBlocked:
        "Elegibilidade do Flow não avaliada porque a validação falhou. Nenhuma linha FlowOutbox ou acionador real foi criado.",
      flowSubmittedThenApproved:
        "Eventos elegíveis previstos: registration_submitted e, depois, registration_approved se a aprovação automática for concluída. O Shopify Flow não foi executado e nenhum registro FlowOutbox foi inserido.",
      flowSubmitted:
        "Eventos elegíveis previstos: registration_submitted. O Shopify Flow não foi executado e nenhum registro FlowOutbox foi inserido.",
      filesSimulated:
        "Há campos de envio de arquivos. Simulação apenas com metadados — assinaturas e malware não verificados. Nenhum arquivo foi enviado.",
      filesMissing: "Faltam arquivos simulados no campo de envio obrigatório “{field}”.",
      filesTooMany: "Arquivos simulados demais para “{field}” (máx. {max}).",
      filesTooLarge: "Um arquivo simulado excede o tamanho máximo para “{field}” ({maxMb} MB).",
      filesNone: "Nenhum campo de envio de arquivos configurado.",
      isolationPassed:
        "O teste não criou clientes, cadastros, metacampos, e-mails, eventos do Flow, envios ou snapshots.",
      configDraft: "Teste da configuração de rascunho não salva. Nada foi salvo ou publicado.",
      configSaved: "Teste da configuração salva. Nada foi salvo ou publicado.",
    },
    issues: {
      required: "Este campo é obrigatório.",
      minSelections: "Selecione mais opções.",
      maxSelections: "Opções demais selecionadas.",
      allowedOptions: "Opção selecionada inválida.",
      invalidOption: "Selecione uma opção válida.",
      invalidCountry: "Selecione um país válido.",
      countryRequiredForAddress: "O país é obrigatório quando um endereço é informado.",
      invalidEmail: "Insira um endereço de e-mail válido.",
      invalidPhone: "Insira um número de telefone válido.",
      passwordLength: "A senha deve ter entre 8 e 256 caracteres.",
      textFormat: "Insira um valor no formato esperado.",
      invalidPostalCode: "Insira um código postal válido para o país selecionado.",
      invalidNumber: "Insira um número válido.",
      invalidDate: "Insira uma data válida (AAAA-MM-DD).",
      invalidUrl: "Insira um URL http:// ou https:// válido.",
      inputTooLong: "O valor excede o tamanho máximo permitido.",
      tooManyFields: "Campos demais.",
      minLength: "O valor é muito curto.",
      maxLength: "O valor é muito longo.",
      format: "Insira um valor no formato correto.",
      startsWith: "O valor tem um prefixo inválido.",
      endsWith: "O valor tem um sufixo inválido.",
      contains: "Falta o texto obrigatório no valor.",
      minValue: "O valor está abaixo do mínimo.",
      maxValue: "O valor está acima do máximo.",
      integerOnly: "Insira um número inteiro.",
      decimalPlaces: "Casas decimais demais.",
      nonNegative: "O valor não pode ser negativo.",
      positive: "O valor deve ser maior que zero.",
      dateRange: "A data está fora do intervalo permitido.",
      urlProtocol: "Insira um URL válido com um protocolo permitido.",
      emailDomain: "Este domínio de e-mail não é permitido.",
      invalidValue: "Insira um valor válido.",
    },
    errors: {
      methodNotAllowed: "Método não permitido.",
      invalidRequest: "A solicitação de teste é inválida. Recarregue a página e tente novamente.",
      formLocked: "Este formulário está bloqueado no plano Basic. Faça upgrade em Preços para testar outros formulários.",
      formNotFound: "Formulário não encontrado.",
      formIdRequired: "Salve o formulário antes de testar a configuração salva.",
      draftFieldsRequired: "O rascunho não tem campos para testar.",
      draftConditionalInvalid: "A configuração de rascunho tem lógica condicional inválida.",
      draftValidationInvalid: "A configuração de rascunho tem regras de validação avançada inválidas.",
    },
    modal: {
      previous: "Anterior",
      next: "Próximo",
      close: "Fechar",
      selectPlaceholder: "Selecionar…",
      noFieldsOnStep: "Nenhum campo nesta etapa.",
      runFailed: "O cadastro de teste falhou.",
      runUnreachable: "Não foi possível executar o cadastro de teste.",
      none: "nenhum",
    },
  },
};

export function getTestRegistrationUiStrings(lang: string): TestRegistrationUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return BY_LANG[code as Lang] ?? EN;
}

export function formatTestRegistrationText(
  template: string,
  params: TestRegistrationDetailParams | undefined,
  none: string,
): string {
  return String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params?.[name];
    if (value === undefined) return match;
    if (Array.isArray(value)) return value.length ? value.join(", ") : none;
    return String(value);
  });
}

export function testRegistrationDetailText(
  ui: TestRegistrationUiStrings,
  key: TestRegistrationDetailKey,
  params?: TestRegistrationDetailParams,
): string {
  return formatTestRegistrationText(ui.details[key], params, ui.modal.none);
}

export function isTestRegistrationCategoryId(id: string): id is TestRegistrationCategoryId {
  return (TEST_REGISTRATION_CATEGORY_IDS as readonly string[]).includes(id);
}

const RULE_ISSUE_KEYS: Record<string, TestRegistrationIssueKey> = {
  safeCharset: "format",
  safePattern: "format",
  minDate: "dateRange",
  maxDate: "dateRange",
  pastOnly: "dateRange",
  futureOnly: "dateRange",
  urlHttpsOnly: "urlProtocol",
  allowedProtocols: "urlProtocol",
  emailAllowDomains: "emailDomain",
  emailBlockDomains: "emailDomain",
};

/** Merchant-authored error messages stay verbatim; built-in messages are localized by code. */
export function testRegistrationIssueMessage(
  ui: TestRegistrationUiStrings,
  issue: { code?: string; custom?: boolean; message?: string },
): string {
  if (issue.custom && issue.message) return issue.message;
  const code = String(issue.code || "");
  const key = RULE_ISSUE_KEYS[code] ?? (code in ui.issues ? (code as TestRegistrationIssueKey) : "invalidValue");
  return ui.issues[key];
}

export function testRegistrationErrorMessage(ui: TestRegistrationUiStrings, code: unknown): string {
  return typeof code === "string" && code in ui.errors
    ? ui.errors[code as TestRegistrationErrorCode]
    : ui.modal.runFailed;
}
