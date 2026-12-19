import { normalizeLangCode } from "./languages";

export type FormConfigIoUiStrings = {
  exportFormAria: string;
  exportSavedOnlyNotice: string;
  exportSuccessToast: string;
  importForm: string;
  importFormModal: string;
  importDescription: string;
  importFileLabel: string;
  importFileHelp: string;
  importFormatMeta: string;
  importDraftBanner: string;
  importPreview: string;
  importAsDraft: string;
  importSuccessToast: string;
  importInvalid: string;
  importFileTypeRejected: string;
  importFileTooLarge: string;
  importRemoveFile: string;
  importReplaceFile: string;
  importSelectedFile: string;
  importPreviewing: string;
  fieldCount: string;
  requiredCount: string;
  conditionalCount: string;
  validationCount: string;
  multiStepYes: string;
  multiStepNo: string;
  unresolvedMappings: string;
  appearanceNote: string;
  cssExcludedNote: string;
  piiWarning: string;
  chooseFile: string;
  noFileSelected: string;
};

const EN: FormConfigIoUiStrings = {
  exportFormAria: "Export form configuration",
  exportSavedOnlyNotice:
    "Export downloads the last saved configuration from the server, not unsaved editor changes.",
  exportSuccessToast: "Configuration exported.",
  importForm: "Import form",
  importFormModal: "Import form configuration",
  importDescription:
    "Import an existing Approvefy form using a JSON configuration file.",
  importFileLabel: "JSON configuration file",
  importFileHelp: "Maximum 512 KB. Exports use format approvefy-form schema v1.",
  importFormatMeta: "JSON · Maximum 512 KB · Schema version 1",
  importDraftBanner:
    "Imported forms are saved as drafts. Review the configuration before enabling the form.",
  importPreview: "Import preview",
  importAsDraft: "Import as draft",
  importSuccessToast: "Form imported as a disabled draft.",
  importInvalid: "This file cannot be imported.",
  importFileTypeRejected: "Only JSON files are accepted.",
  importFileTooLarge: "File is too large. Maximum size is 512 KB.",
  importRemoveFile: "Remove file",
  importReplaceFile: "Replace file",
  importSelectedFile: "{name} · {size}",
  importPreviewing: "Validating file…",
  fieldCount: "{count} fields",
  requiredCount: "{count} required",
  conditionalCount: "{count} conditional rules",
  validationCount: "{count} validation rules",
  multiStepYes: "Multi-step",
  multiStepNo: "Single step",
  unresolvedMappings: "{count} metafield mappings need destination resolution",
  appearanceNote: "Appearance is shop-level and is not applied automatically.",
  cssExcludedNote: "Custom CSS is excluded from portable exports.",
  piiWarning:
    "Labels and descriptions may contain information you entered. Do not share exports that include personal data.",
  chooseFile: "Choose file",
  noFileSelected: "No file selected",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, FormConfigIoUiStrings> = {
  fr: {
    exportFormAria: "Exporter la configuration du formulaire",
    exportSavedOnlyNotice:
      "L’export télécharge la dernière configuration enregistrée sur le serveur, pas les modifications non enregistrées de l’éditeur.",
    exportSuccessToast: "Configuration exportée.",
    importForm: "Importer un formulaire",
    importFormModal: "Importer une configuration de formulaire",
    importDescription:
      "Importez un formulaire Approvefy existant à l’aide d’un fichier de configuration JSON.",
    importFileLabel: "Fichier de configuration JSON",
    importFileHelp: "Maximum 512 Ko. Les exports utilisent le format approvefy-form schéma v1.",
    importFormatMeta: "JSON · Maximum 512 Ko · Schéma version 1",
    importDraftBanner:
      "Les formulaires importés sont enregistrés en brouillon. Vérifiez la configuration avant d’activer le formulaire.",
    importPreview: "Aperçu de l’import",
    importAsDraft: "Importer en brouillon",
    importSuccessToast: "Formulaire importé en brouillon désactivé.",
    importInvalid: "Ce fichier ne peut pas être importé.",
    importFileTypeRejected: "Seuls les fichiers JSON sont acceptés.",
    importFileTooLarge: "Le fichier est trop volumineux. La taille maximale est de 512 Ko.",
    importRemoveFile: "Retirer le fichier",
    importReplaceFile: "Remplacer le fichier",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Validation du fichier…",
    fieldCount: "{count} champs",
    requiredCount: "{count} obligatoires",
    conditionalCount: "{count} règles conditionnelles",
    validationCount: "{count} règles de validation",
    multiStepYes: "Multi-étapes",
    multiStepNo: "Étape unique",
    unresolvedMappings: "{count} mappages de metafields nécessitent une destination",
    appearanceNote: "L’apparence est au niveau de la boutique et n’est pas appliquée automatiquement.",
    cssExcludedNote: "Le CSS personnalisé est exclu des exports portables.",
    piiWarning:
      "Les libellés et descriptions peuvent contenir des informations que vous avez saisies. Ne partagez pas d’exports contenant des données personnelles.",
    chooseFile: "Choisir un fichier",
    noFileSelected: "Aucun fichier sélectionné",
  },
  de: {
    exportFormAria: "Formularkonfiguration exportieren",
    exportSavedOnlyNotice:
      "Der Export lädt die zuletzt gespeicherte Konfiguration vom Server herunter, nicht ungespeicherte Editor-Änderungen.",
    exportSuccessToast: "Konfiguration exportiert.",
    importForm: "Formular importieren",
    importFormModal: "Formularkonfiguration importieren",
    importDescription:
      "Importieren Sie ein vorhandenes Approvefy-Formular über eine JSON-Konfigurationsdatei.",
    importFileLabel: "JSON-Konfigurationsdatei",
    importFileHelp: "Maximal 512 KB. Exporte verwenden das Format approvefy-form Schema v1.",
    importFormatMeta: "JSON · Maximal 512 KB · Schemaversion 1",
    importDraftBanner:
      "Importierte Formulare werden als Entwürfe gespeichert. Prüfen Sie die Konfiguration, bevor Sie das Formular aktivieren.",
    importPreview: "Importvorschau",
    importAsDraft: "Als Entwurf importieren",
    importSuccessToast: "Formular als deaktivierter Entwurf importiert.",
    importInvalid: "Diese Datei kann nicht importiert werden.",
    importFileTypeRejected: "Nur JSON-Dateien werden akzeptiert.",
    importFileTooLarge: "Die Datei ist zu groß. Maximale Größe ist 512 KB.",
    importRemoveFile: "Datei entfernen",
    importReplaceFile: "Datei ersetzen",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Datei wird geprüft…",
    fieldCount: "{count} Felder",
    requiredCount: "{count} erforderlich",
    conditionalCount: "{count} bedingte Regeln",
    validationCount: "{count} Validierungsregeln",
    multiStepYes: "Mehrstufig",
    multiStepNo: "Einstufig",
    unresolvedMappings: "{count} Metafeld-Zuordnungen benötigen eine Zielauflösung",
    appearanceNote: "Das Erscheinungsbild ist shopweit und wird nicht automatisch übernommen.",
    cssExcludedNote: "Benutzerdefiniertes CSS ist von portablen Exporten ausgeschlossen.",
    piiWarning:
      "Bezeichnungen und Beschreibungen können von Ihnen eingegebene Informationen enthalten. Teilen Sie keine Exporte mit personenbezogenen Daten.",
    chooseFile: "Datei auswählen",
    noFileSelected: "Keine Datei ausgewählt",
  },
  es: {
    exportFormAria: "Exportar configuración del formulario",
    exportSavedOnlyNotice:
      "La exportación descarga la última configuración guardada del servidor, no los cambios no guardados del editor.",
    exportSuccessToast: "Configuración exportada.",
    importForm: "Importar formulario",
    importFormModal: "Importar configuración del formulario",
    importDescription:
      "Importe un formulario Approvefy existente con un archivo de configuración JSON.",
    importFileLabel: "Archivo de configuración JSON",
    importFileHelp: "Máximo 512 KB. Las exportaciones usan el formato approvefy-form esquema v1.",
    importFormatMeta: "JSON · Máximo 512 KB · Esquema versión 1",
    importDraftBanner:
      "Los formularios importados se guardan como borradores. Revise la configuración antes de activar el formulario.",
    importPreview: "Vista previa de importación",
    importAsDraft: "Importar como borrador",
    importSuccessToast: "Formulario importado como borrador desactivado.",
    importInvalid: "Este archivo no se puede importar.",
    importFileTypeRejected: "Solo se aceptan archivos JSON.",
    importFileTooLarge: "El archivo es demasiado grande. El tamaño máximo es 512 KB.",
    importRemoveFile: "Quitar archivo",
    importReplaceFile: "Reemplazar archivo",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Validando archivo…",
    fieldCount: "{count} campos",
    requiredCount: "{count} obligatorios",
    conditionalCount: "{count} reglas condicionales",
    validationCount: "{count} reglas de validación",
    multiStepYes: "Varios pasos",
    multiStepNo: "Un solo paso",
    unresolvedMappings: "{count} asignaciones de metafields requieren resolver el destino",
    appearanceNote: "La apariencia es a nivel de tienda y no se aplica automáticamente.",
    cssExcludedNote: "El CSS personalizado se excluye de las exportaciones portátiles.",
    piiWarning:
      "Las etiquetas y descripciones pueden contener información que introdujo. No comparta exportaciones que incluyan datos personales.",
    chooseFile: "Elegir archivo",
    noFileSelected: "Ningún archivo seleccionado",
  },
  it: {
    exportFormAria: "Esporta configurazione modulo",
    exportSavedOnlyNotice:
      "L’esportazione scarica l’ultima configurazione salvata dal server, non le modifiche non salvate dell’editor.",
    exportSuccessToast: "Configurazione esportata.",
    importForm: "Importa modulo",
    importFormModal: "Importa configurazione modulo",
    importDescription:
      "Importa un modulo Approvefy esistente con un file di configurazione JSON.",
    importFileLabel: "File di configurazione JSON",
    importFileHelp: "Massimo 512 KB. Le esportazioni usano il formato approvefy-form schema v1.",
    importFormatMeta: "JSON · Massimo 512 KB · Schema versione 1",
    importDraftBanner:
      "I moduli importati vengono salvati come bozze. Controlla la configurazione prima di abilitare il modulo.",
    importPreview: "Anteprima importazione",
    importAsDraft: "Importa come bozza",
    importSuccessToast: "Modulo importato come bozza disattivata.",
    importInvalid: "Questo file non può essere importato.",
    importFileTypeRejected: "Sono accettati solo file JSON.",
    importFileTooLarge: "Il file è troppo grande. La dimensione massima è 512 KB.",
    importRemoveFile: "Rimuovi file",
    importReplaceFile: "Sostituisci file",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Convalida del file…",
    fieldCount: "{count} campi",
    requiredCount: "{count} obbligatori",
    conditionalCount: "{count} regole condizionali",
    validationCount: "{count} regole di validazione",
    multiStepYes: "Più passaggi",
    multiStepNo: "Passaggio singolo",
    unresolvedMappings: "{count} mappature metafield richiedono la risoluzione della destinazione",
    appearanceNote: "L’aspetto è a livello di negozio e non viene applicato automaticamente.",
    cssExcludedNote: "Il CSS personalizzato è escluso dalle esportazioni portabili.",
    piiWarning:
      "Etichette e descrizioni possono contenere informazioni inserite da te. Non condividere esportazioni con dati personali.",
    chooseFile: "Scegli file",
    noFileSelected: "Nessun file selezionato",
  },
  nl: {
    exportFormAria: "Formulierconfiguratie exporteren",
    exportSavedOnlyNotice:
      "Export downloadt de laatst opgeslagen configuratie van de server, niet niet-opgeslagen editorwijzigingen.",
    exportSuccessToast: "Configuratie geëxporteerd.",
    importForm: "Formulier importeren",
    importFormModal: "Formulierconfiguratie importeren",
    importDescription:
      "Importeer een bestaand Approvefy-formulier met een JSON-configuratiebestand.",
    importFileLabel: "JSON-configuratiebestand",
    importFileHelp: "Maximaal 512 KB. Exports gebruiken het formaat approvefy-form schema v1.",
    importFormatMeta: "JSON · Maximaal 512 KB · Schemaversie 1",
    importDraftBanner:
      "Geïmporteerde formulieren worden als concepten opgeslagen. Controleer de configuratie voordat u het formulier inschakelt.",
    importPreview: "Importvoorbeeld",
    importAsDraft: "Importeren als concept",
    importSuccessToast: "Formulier geïmporteerd als uitgeschakeld concept.",
    importInvalid: "Dit bestand kan niet worden geïmporteerd.",
    importFileTypeRejected: "Alleen JSON-bestanden worden geaccepteerd.",
    importFileTooLarge: "Het bestand is te groot. Maximale grootte is 512 KB.",
    importRemoveFile: "Bestand verwijderen",
    importReplaceFile: "Bestand vervangen",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Bestand valideren…",
    fieldCount: "{count} velden",
    requiredCount: "{count} verplicht",
    conditionalCount: "{count} voorwaardelijke regels",
    validationCount: "{count} validatieregels",
    multiStepYes: "Meerdere stappen",
    multiStepNo: "Eén stap",
    unresolvedMappings: "{count} metafield-toewijzingen hebben een doelresolutie nodig",
    appearanceNote: "Uiterlijk is op winkelniveau en wordt niet automatisch toegepast.",
    cssExcludedNote: "Aangepaste CSS is uitgesloten van draagbare exports.",
    piiWarning:
      "Labels en beschrijvingen kunnen door u ingevoerde informatie bevatten. Deel geen exports met persoonsgegevens.",
    chooseFile: "Bestand kiezen",
    noFileSelected: "Geen bestand geselecteerd",
  },
  pl: {
    exportFormAria: "Eksportuj konfigurację formularza",
    exportSavedOnlyNotice:
      "Eksport pobiera ostatnią zapisaną konfigurację z serwera, a nie niezapisane zmiany w edytorze.",
    exportSuccessToast: "Wyeksportowano konfigurację.",
    importForm: "Importuj formularz",
    importFormModal: "Importuj konfigurację formularza",
    importDescription:
      "Zaimportuj istniejący formularz Approvefy za pomocą pliku konfiguracji JSON.",
    importFileLabel: "Plik konfiguracji JSON",
    importFileHelp: "Maksymalnie 512 KB. Eksporty używają formatu approvefy-form schemat v1.",
    importFormatMeta: "JSON · Maksymalnie 512 KB · Wersja schematu 1",
    importDraftBanner:
      "Zaimportowane formularze są zapisywane jako szkice. Sprawdź konfigurację przed włączeniem formularza.",
    importPreview: "Podgląd importu",
    importAsDraft: "Importuj jako szkic",
    importSuccessToast: "Zaimportowano formularz jako wyłączony szkic.",
    importInvalid: "Tego pliku nie można zaimportować.",
    importFileTypeRejected: "Akceptowane są tylko pliki JSON.",
    importFileTooLarge: "Plik jest zbyt duży. Maksymalny rozmiar to 512 KB.",
    importRemoveFile: "Usuń plik",
    importReplaceFile: "Zastąp plik",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "Sprawdzanie pliku…",
    fieldCount: "{count} pól",
    requiredCount: "{count} wymaganych",
    conditionalCount: "{count} reguł warunkowych",
    validationCount: "{count} reguł walidacji",
    multiStepYes: "Wielostopniowy",
    multiStepNo: "Jednostopniowy",
    unresolvedMappings: "{count} mapowań metafield wymaga określenia miejsca docelowego",
    appearanceNote: "Wygląd jest na poziomie sklepu i nie jest stosowany automatycznie.",
    cssExcludedNote: "Niestandardowy CSS jest wykluczony z przenośnych eksportów.",
    piiWarning:
      "Etykiety i opisy mogą zawierać wprowadzone przez Ciebie informacje. Nie udostępniaj eksportów zawierających dane osobowe.",
    chooseFile: "Wybierz plik",
    noFileSelected: "Nie wybrano pliku",
  },
  pt: {
    exportFormAria: "Exportar configuração do formulário",
    exportSavedOnlyNotice:
      "A exportação descarrega a última configuração guardada no servidor, não as alterações não guardadas do editor.",
    exportSuccessToast: "Configuração exportada.",
    importForm: "Importar formulário",
    importFormModal: "Importar configuração do formulário",
    importDescription:
      "Importe um formulário Approvefy existente com um ficheiro de configuração JSON.",
    importFileLabel: "Ficheiro de configuração JSON",
    importFileHelp: "Máximo 512 KB. As exportações usam o formato approvefy-form esquema v1.",
    importFormatMeta: "JSON · Máximo 512 KB · Esquema versão 1",
    importDraftBanner:
      "Os formulários importados são guardados como rascunhos. Reveja a configuração antes de ativar o formulário.",
    importPreview: "Pré-visualização da importação",
    importAsDraft: "Importar como rascunho",
    importSuccessToast: "Formulário importado como rascunho desativado.",
    importInvalid: "Este ficheiro não pode ser importado.",
    importFileTypeRejected: "Só são aceites ficheiros JSON.",
    importFileTooLarge: "O ficheiro é demasiado grande. O tamanho máximo é 512 KB.",
    importRemoveFile: "Remover ficheiro",
    importReplaceFile: "Substituir ficheiro",
    importSelectedFile: "{name} · {size}",
    importPreviewing: "A validar ficheiro…",
    fieldCount: "{count} campos",
    requiredCount: "{count} obrigatórios",
    conditionalCount: "{count} regras condicionais",
    validationCount: "{count} regras de validação",
    multiStepYes: "Vários passos",
    multiStepNo: "Passo único",
    unresolvedMappings: "{count} mapeamentos de metafields precisam de resolução do destino",
    appearanceNote: "A aparência é ao nível da loja e não é aplicada automaticamente.",
    cssExcludedNote: "O CSS personalizado é excluído das exportações portáteis.",
    piiWarning:
      "Os rótulos e descrições podem conter informações que introduziu. Não partilhe exportações que incluam dados pessoais.",
    chooseFile: "Escolher ficheiro",
    noFileSelected: "Nenhum ficheiro selecionado",
  },
};

export function formatImportSelectedFileLabel(
  template: string,
  name: string,
  sizeLabel: string,
): string {
  return template.replace("{name}", name).replace("{size}", sizeLabel);
}

export function getFormConfigIoUiStrings(lang: string): FormConfigIoUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function formatIoCount(template: string, count: number): string {
  return template.replace("{count}", String(count));
}
