/**
 * Regenerates form-builder-admin-ui-i18n.ts with full fr–pt translations.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];

const fieldTypes = {
  first_name: "First Name",
  last_name: "Last Name",
  email: "Email",
  password: "Password",
  phone: "Phone",
  company: "Company",
  company_id: "Company ID",
  tax_id: "Tax ID",
  company_tax_information: "Company Tax Information",
  address: "Address",
  city: "City",
  state: "State / Province",
  zip_code: "Zip / Postal Code",
  country: "Country",
  text: "Text",
  textarea: "Text Area",
  number: "Number",
  date: "Date",
  dropdown: "Dropdown",
  checkbox: "Multiple Checkbox",
  newsletter: "Newsletter subscription",
  radio: "Radio",
  heading: "Heading",
  file_upload: "File Upload",
};

const fieldByLang = {
  fr: {
    first_name: "Prénom",
    last_name: "Nom",
    phone: "Téléphone",
    password: "Mot de passe",
    company: "Entreprise",
    company_id: "Identifiant entreprise",
    tax_id: "Numéro fiscal",
    company_tax_information: "Informations fiscales de l'entreprise",
    address: "Adresse",
    city: "Ville",
    state: "État / Province",
    zip_code: "Code postal",
    country: "Pays",
    text: "Texte",
    textarea: "Zone de texte",
    number: "Nombre",
    dropdown: "Liste déroulante",
    checkbox: "Cases à cocher multiples",
    newsletter: "Inscription à la newsletter",
    radio: "Boutons radio",
    heading: "Titre",
    file_upload: "Téléversement de fichier",
  },
  de: {
    first_name: "Vorname",
    last_name: "Nachname",
    phone: "Telefon",
    password: "Passwort",
    company: "Unternehmen",
    company_id: "Unternehmens-ID",
    tax_id: "Steuer-ID",
    company_tax_information: "Unternehmenssteuerdaten",
    address: "Adresse",
    city: "Stadt",
    state: "Bundesland / Provinz",
    zip_code: "PLZ",
    country: "Land",
    text: "Text",
    textarea: "Textbereich",
    number: "Zahl",
    dropdown: "Auswahlliste",
    checkbox: "Mehrfach-Checkbox",
    newsletter: "Newsletter-Abonnement",
    radio: "Radio",
    heading: "Überschrift",
    file_upload: "Datei-Upload",
  },
  es: {
    first_name: "Nombre",
    last_name: "Apellido",
    phone: "Teléfono",
    password: "Contraseña",
    company: "Empresa",
    company_id: "ID de empresa",
    tax_id: "ID fiscal",
    company_tax_information: "Información fiscal de la empresa",
    address: "Dirección",
    city: "Ciudad",
    state: "Estado / Provincia",
    zip_code: "Código postal",
    country: "País",
    text: "Texto",
    textarea: "Área de texto",
    number: "Número",
    dropdown: "Lista desplegable",
    checkbox: "Casillas múltiples",
    newsletter: "Suscripción al boletín",
    radio: "Radio",
    heading: "Encabezado",
    file_upload: "Carga de archivo",
  },
  it: {
    first_name: "Nome",
    last_name: "Cognome",
    phone: "Telefono",
    password: "Password",
    company: "Azienda",
    company_id: "ID azienda",
    tax_id: "ID fiscale",
    company_tax_information: "Dati fiscali azienda",
    address: "Indirizzo",
    city: "Città",
    state: "Stato / Provincia",
    zip_code: "CAP",
    country: "Paese",
    text: "Testo",
    textarea: "Area di testo",
    number: "Numero",
    dropdown: "Elenco a discesa",
    checkbox: "Caselle multiple",
    newsletter: "Iscrizione newsletter",
    radio: "Radio",
    heading: "Intestazione",
    file_upload: "Caricamento file",
  },
  nl: {
    first_name: "Voornaam",
    last_name: "Achternaam",
    phone: "Telefoon",
    password: "Wachtwoord",
    company: "Bedrijf",
    company_id: "Bedrijfs-ID",
    tax_id: "Belasting-ID",
    company_tax_information: "Bedrijfsbelastinggegevens",
    address: "Adres",
    city: "Plaats",
    state: "Staat / Provincie",
    zip_code: "Postcode",
    country: "Land",
    text: "Tekst",
    textarea: "Tekstgebied",
    number: "Nummer",
    dropdown: "Keuzelijst",
    checkbox: "Meerdere selectievakjes",
    newsletter: "Nieuwsbriefabonnement",
    radio: "Radio",
    heading: "Kop",
    file_upload: "Bestand uploaden",
  },
  pl: {
    first_name: "Imię",
    last_name: "Nazwisko",
    phone: "Telefon",
    password: "Hasło",
    company: "Firma",
    company_id: "ID firmy",
    tax_id: "NIP",
    company_tax_information: "Dane podatkowe firmy",
    address: "Adres",
    city: "Miasto",
    state: "Województwo / Prowincja",
    zip_code: "Kod pocztowy",
    country: "Kraj",
    text: "Tekst",
    textarea: "Pole tekstowe",
    number: "Liczba",
    dropdown: "Lista rozwijana",
    checkbox: "Wiele pól wyboru",
    newsletter: "Subskrypcja newslettera",
    radio: "Przyciski radio",
    heading: "Nagłówek",
    file_upload: "Przesyłanie pliku",
  },
  pt: {
    first_name: "Nome",
    last_name: "Apelido",
    phone: "Telefone",
    password: "Palavra-passe",
    company: "Empresa",
    company_id: "ID da empresa",
    tax_id: "ID fiscal",
    company_tax_information: "Informação fiscal da empresa",
    address: "Morada",
    city: "Cidade",
    state: "Estado / Província",
    zip_code: "Código postal",
    country: "País",
    text: "Texto",
    textarea: "Área de texto",
    number: "Número",
    dropdown: "Lista pendente",
    checkbox: "Múltiplas caixas de seleção",
    newsletter: "Subscrição da newsletter",
    radio: "Rádio",
    heading: "Cabeçalho",
    file_upload: "Carregamento de ficheiro",
  },
};

const dateFormatEn = {
  dd_slash_mm_yyyy: "DD/MM/YYYY (e.g. 05/03/2026)",
  mm_slash_dd_yyyy: "MM/DD/YYYY (e.g. 03/05/2026)",
  yyyy_slash_mm_dd: "YYYY/MM/DD (e.g. 2026/03/05)",
  yyyy_dash_mm_dd: "YYYY-MM-DD (e.g. 2026-03-05)",
  dd_dash_mm_yyyy: "DD-MM-YYYY (e.g. 05-03-2026)",
  mm_dash_dd_yy: "MM-DD-YY (e.g. 03-05-26)",
  dd_dot_mm_yyyy: "DD.MM.YYYY (e.g. 05.03.2026)",
  yyyymmdd: "YYYYMMDD (e.g. 20260305)",
  dd_short_month_yyyy: "DD Mon YYYY (e.g. 05 Mar 2026)",
  d_short_month_yyyy: "D Mon YYYY (e.g. 5 Mar 2026)",
  short_month_dd_yyyy: "Mon DD, YYYY (e.g. Mar 05, 2026)",
  short_month_d_yyyy: "Mon D, YYYY (e.g. Mar 5, 2026)",
  dd_dash_short_month_yyyy: "DD-Mon-YYYY (e.g. 05-Mar-2026)",
  dd_full_month_yyyy: "DD Month YYYY (e.g. 05 March 2026)",
  full_month_dd_yyyy: "Month DD, YYYY (e.g. March 05, 2026)",
  d_ordinal_full_month_yyyy: "Dth Month YYYY (e.g. 5th March 2026)",
  weekday_full_month_d_yyyy: "Weekday, Month D, YYYY (e.g. Thursday, March 5, 2026)",
};

const dateByLang = {
  fr: {
    dd_full_month_yyyy: "JJ Mois AAAA (ex. 05 mars 2026)",
    full_month_dd_yyyy: "Mois JJ, AAAA (ex. mars 05, 2026)",
    d_ordinal_full_month_yyyy: "J Mois AAAA (ex. 5 mars 2026)",
    weekday_full_month_d_yyyy: "Jour, Mois J, AAAA (ex. jeudi 5 mars 2026)",
  },
  de: {
    dd_full_month_yyyy: "TT Monat JJJJ (z. B. 05 März 2026)",
    full_month_dd_yyyy: "Monat TT, JJJJ (z. B. März 05, 2026)",
    d_ordinal_full_month_yyyy: "T. Monat JJJJ (z. B. 5. März 2026)",
    weekday_full_month_d_yyyy: "Wochentag, Monat T, JJJJ (z. B. Donnerstag, 5. März 2026)",
  },
  es: {
    dd_full_month_yyyy: "DD Mes AAAA (ej. 05 marzo 2026)",
    full_month_dd_yyyy: "Mes DD, AAAA (ej. marzo 05, 2026)",
    d_ordinal_full_month_yyyy: "D Mes AAAA (ej. 5 marzo 2026)",
    weekday_full_month_d_yyyy: "Día, Mes D, AAAA (ej. jueves, 5 marzo 2026)",
  },
  it: {
    dd_full_month_yyyy: "GG Mese AAAA (es. 05 marzo 2026)",
    full_month_dd_yyyy: "Mese GG, AAAA (es. marzo 05, 2026)",
    d_ordinal_full_month_yyyy: "G Mese AAAA (es. 5 marzo 2026)",
    weekday_full_month_d_yyyy: "Giorno, Mese G, AAAA (es. giovedì, 5 marzo 2026)",
  },
  nl: {
    dd_full_month_yyyy: "DD Maand JJJJ (bijv. 05 maart 2026)",
    full_month_dd_yyyy: "Maand DD, JJJJ (bijv. maart 05, 2026)",
    d_ordinal_full_month_yyyy: "D Maand JJJJ (bijv. 5 maart 2026)",
    weekday_full_month_d_yyyy: "Weekdag, Maand D, JJJJ (bijv. donderdag, 5 maart 2026)",
  },
  pl: {
    dd_full_month_yyyy: "DD Miesiąc RRRR (np. 05 marca 2026)",
    full_month_dd_yyyy: "Miesiąc DD, RRRR (np. marca 05, 2026)",
    d_ordinal_full_month_yyyy: "D Miesiąc RRRR (np. 5 marca 2026)",
    weekday_full_month_d_yyyy: "Dzień tygodnia, Miesiąc D, RRRR (np. czwartek, 5 marca 2026)",
  },
  pt: {
    dd_full_month_yyyy: "DD Mês AAAA (ex. 05 março 2026)",
    full_month_dd_yyyy: "Mês DD, AAAA (ex. março 05, 2026)",
    d_ordinal_full_month_yyyy: "D Mês AAAA (ex. 5 março 2026)",
    weekday_full_month_d_yyyy: "Dia da semana, Mês D, AAAA (ex. quinta-feira, 5 março 2026)",
  },
};

const chromeEn = {
  newField: "New Field",
  formName: "Form name",
  storefrontHeading: "Heading",
  storefrontDescription: "Description",
  buttonText: "Button text",
  customerTags: "Customer tags",
  showProgressBar: "Show progress bar",
  sectionStandardPremium: "Standard & Premium",
  sectionPremium: "Premium",
  headingText: "Heading text",
  helpText: "Help text",
  fieldWidth: "Field width",
  headingLevel: "Heading level",
  placeholder: "Placeholder",
  label: "Label",
  optionsOnePerLine: "Options (one per line)",
  minimumRequired: "Minimum required",
  defaultCountry: "Default country",
  defaultCountryCode: "Default country code",
  showAllCountries: "Show all countries",
  dateFormat: "Date format",
  format: "Format",
  maxFileUploadCount: "Max file upload count",
  maxFileSizeMb: "Max file size (MB)",
  required: "Required",
  step: "Step",
  addField: "Add field",
  addFieldChooseAria: "Add field — choose field type",
  formElements: "Form elements",
  dragReorderField: "Drag to reorder field",
  unsavedLeave: "You have unsaved changes. Do you want to leave or stay?",
  leave: "Leave",
  stay: "Stay",
};

const chromeByLang = {
  fr: {
    newField: "Nouveau champ",
    formName: "Nom du formulaire",
    storefrontHeading: "Titre",
    storefrontDescription: "Description affichée sur la boutique",
    buttonText: "Texte du bouton",
    customerTags: "Balises client",
    showProgressBar: "Afficher la barre de progression",
    sectionStandardPremium: "Standard et Premium",
    headingText: "Texte du titre",
    helpText: "Texte d'aide",
    fieldWidth: "Largeur du champ",
    headingLevel: "Niveau de titre",
    placeholder: "Texte indicatif",
    label: "Libellé",
    optionsOnePerLine: "Options (une par ligne)",
    minimumRequired: "Minimum requis",
    defaultCountry: "Pays par défaut",
    defaultCountryCode: "Code pays par défaut",
    showAllCountries: "Afficher tous les pays",
    dateFormat: "Format de date",
    format: "Format",
    maxFileUploadCount: "Nombre maximal de fichiers",
    maxFileSizeMb: "Taille max. du fichier (Mo)",
    required: "Obligatoire",
    step: "Étape",
    addField: "Ajouter un champ",
    addFieldChooseAria: "Ajouter un champ — choisir le type",
    formElements: "Éléments du formulaire",
    dragReorderField: "Glisser pour réordonner le champ",
    unsavedLeave: "Des modifications ne sont pas enregistrées. Quitter ou rester ?",
    leave: "Quitter",
    stay: "Rester",
  },
  de: {
    newField: "Neues Feld",
    formName: "Formularname",
    storefrontHeading: "Überschrift",
    storefrontDescription: "Beschreibung",
    buttonText: "Button-Text",
    customerTags: "Kunden-Tags",
    showProgressBar: "Fortschrittsbalken anzeigen",
    sectionStandardPremium: "Standard & Premium",
    headingText: "Überschriftentext",
    helpText: "Hilfetext",
    fieldWidth: "Feldbreite",
    headingLevel: "Überschriftenebene",
    placeholder: "Platzhalter",
    label: "Beschriftung",
    optionsOnePerLine: "Optionen (eine pro Zeile)",
    minimumRequired: "Mindestanzahl",
    defaultCountry: "Standardland",
    defaultCountryCode: "Standard-Ländercode",
    showAllCountries: "Alle Länder anzeigen",
    dateFormat: "Datumsformat",
    format: "Format",
    maxFileUploadCount: "Max. Anzahl Datei-Uploads",
    maxFileSizeMb: "Max. Dateigröße (MB)",
    required: "Pflichtfeld",
    step: "Schritt",
    addField: "Feld hinzufügen",
    addFieldChooseAria: "Feld hinzufügen — Feldtyp wählen",
    formElements: "Formularelemente",
    dragReorderField: "Ziehen zum Sortieren",
    unsavedLeave: "Es gibt ungespeicherte Änderungen. Verlassen oder bleiben?",
    leave: "Verlassen",
    stay: "Bleiben",
  },
  es: {
    newField: "Nuevo campo",
    formName: "Nombre del formulario",
    storefrontHeading: "Encabezado",
    storefrontDescription: "Descripción",
    buttonText: "Texto del botón",
    customerTags: "Etiquetas de cliente",
    showProgressBar: "Mostrar barra de progreso",
    sectionStandardPremium: "Standard y Premium",
    headingText: "Texto del encabezado",
    helpText: "Texto de ayuda",
    fieldWidth: "Ancho del campo",
    headingLevel: "Nivel de encabezado",
    placeholder: "Marcador de posición",
    label: "Etiqueta",
    optionsOnePerLine: "Opciones (una por línea)",
    minimumRequired: "Mínimo obligatorio",
    defaultCountry: "País predeterminado",
    defaultCountryCode: "Código de país predeterminado",
    showAllCountries: "Mostrar todos los países",
    dateFormat: "Formato de fecha",
    format: "Formato",
    maxFileUploadCount: "Máximo de archivos",
    maxFileSizeMb: "Tamaño máx. del archivo (MB)",
    required: "Obligatorio",
    step: "Paso",
    addField: "Añadir campo",
    addFieldChooseAria: "Añadir campo — elegir tipo",
    formElements: "Elementos del formulario",
    dragReorderField: "Arrastrar para reordenar",
    unsavedLeave: "Hay cambios sin guardar. ¿Salir o quedarse?",
    leave: "Salir",
    stay: "Quedarse",
  },
  it: {
    newField: "Nuovo campo",
    formName: "Nome modulo",
    storefrontHeading: "Intestazione",
    storefrontDescription: "Descrizione",
    buttonText: "Testo pulsante",
    customerTags: "Tag cliente",
    showProgressBar: "Mostra barra di avanzamento",
    sectionStandardPremium: "Standard e Premium",
    headingText: "Testo intestazione",
    helpText: "Testo di aiuto",
    fieldWidth: "Larghezza campo",
    headingLevel: "Livello intestazione",
    placeholder: "Segnaposto",
    label: "Etichetta",
    optionsOnePerLine: "Opzioni (una per riga)",
    minimumRequired: "Minimo richiesto",
    defaultCountry: "Paese predefinito",
    defaultCountryCode: "Codice paese predefinito",
    showAllCountries: "Mostra tutti i paesi",
    dateFormat: "Formato data",
    format: "Formato",
    maxFileUploadCount: "Numero max file",
    maxFileSizeMb: "Dimensione max file (MB)",
    required: "Obbligatorio",
    step: "Passaggio",
    addField: "Aggiungi campo",
    addFieldChooseAria: "Aggiungi campo — scegli tipo",
    formElements: "Elementi modulo",
    dragReorderField: "Trascina per riordinare",
    unsavedLeave: "Ci sono modifiche non salvate. Uscire o restare?",
    leave: "Esci",
    stay: "Resta",
  },
  nl: {
    newField: "Nieuw veld",
    formName: "Formuliernaam",
    storefrontHeading: "Kop",
    storefrontDescription: "Beschrijving",
    buttonText: "Knoptekst",
    customerTags: "Klanttags",
    showProgressBar: "Voortgangsbalk tonen",
    sectionStandardPremium: "Standard en Premium",
    headingText: "Koptekst",
    helpText: "Helptekst",
    fieldWidth: "Veldbreedte",
    headingLevel: "Kopniveau",
    placeholder: "Tijdelijke tekst",
    label: "Label",
    optionsOnePerLine: "Opties (één per regel)",
    minimumRequired: "Minimum vereist",
    defaultCountry: "Standaardland",
    defaultCountryCode: "Standaard landcode",
    showAllCountries: "Alle landen tonen",
    dateFormat: "Datumnotatie",
    format: "Formaat",
    maxFileUploadCount: "Max. aantal bestanden",
    maxFileSizeMb: "Max. bestandsgrootte (MB)",
    required: "Verplicht",
    step: "Stap",
    addField: "Veld toevoegen",
    addFieldChooseAria: "Veld toevoegen — kies type",
    formElements: "Formulierelementen",
    dragReorderField: "Slepen om te sorteren",
    unsavedLeave: "Er zijn niet-opgeslagen wijzigingen. Verlaten of blijven?",
    leave: "Verlaten",
    stay: "Blijven",
  },
  pl: {
    newField: "Nowe pole",
    formName: "Nazwa formularza",
    storefrontHeading: "Nagłówek",
    storefrontDescription: "Opis",
    buttonText: "Tekst przycisku",
    customerTags: "Tagi klienta",
    showProgressBar: "Pokaż pasek postępu",
    sectionStandardPremium: "Standard i Premium",
    headingText: "Tekst nagłówka",
    helpText: "Tekst pomocy",
    fieldWidth: "Szerokość pola",
    headingLevel: "Poziom nagłówka",
    placeholder: "Symbol zastępczy",
    label: "Etykieta",
    optionsOnePerLine: "Opcje (jedna na wiersz)",
    minimumRequired: "Wymagane minimum",
    defaultCountry: "Domyślny kraj",
    defaultCountryCode: "Domyślny kod kraju",
    showAllCountries: "Pokaż wszystkie kraje",
    dateFormat: "Format daty",
    format: "Format",
    maxFileUploadCount: "Maks. liczba plików",
    maxFileSizeMb: "Maks. rozmiar pliku (MB)",
    required: "Wymagane",
    step: "Krok",
    addField: "Dodaj pole",
    addFieldChooseAria: "Dodaj pole — wybierz typ",
    formElements: "Elementy formularza",
    dragReorderField: "Przeciągnij, aby zmienić kolejność",
    unsavedLeave: "Masz niezapisane zmiany. Opuścić stronę czy zostać?",
    leave: "Opuść",
    stay: "Zostań",
  },
  pt: {
    newField: "Novo campo",
    formName: "Nome do formulário",
    storefrontHeading: "Cabeçalho",
    storefrontDescription: "Descrição",
    buttonText: "Texto do botão",
    customerTags: "Etiquetas de cliente",
    showProgressBar: "Mostrar barra de progresso",
    sectionStandardPremium: "Standard e Premium",
    headingText: "Texto do cabeçalho",
    helpText: "Texto de ajuda",
    fieldWidth: "Largura do campo",
    headingLevel: "Nível do cabeçalho",
    placeholder: "Texto de exemplo",
    label: "Etiqueta",
    optionsOnePerLine: "Opções (uma por linha)",
    minimumRequired: "Mínimo obrigatório",
    defaultCountry: "País predefinido",
    defaultCountryCode: "Código de país predefinido",
    showAllCountries: "Mostrar todos os países",
    dateFormat: "Formato de data",
    format: "Formato",
    maxFileUploadCount: "Máx. de ficheiros",
    maxFileSizeMb: "Tamanho máx. do ficheiro (MB)",
    required: "Obrigatório",
    step: "Passo",
    addField: "Adicionar campo",
    addFieldChooseAria: "Adicionar campo — escolher tipo",
    formElements: "Elementos do formulário",
    dragReorderField: "Arrastar para reordenar",
    unsavedLeave: "Tem alterações por guardar. Sair ou ficar?",
    leave: "Sair",
    stay: "Ficar",
  },
};

const dateFormatValues = Object.keys(dateFormatEn);

function mergeField(lang) {
  return { ...fieldTypes, ...(fieldByLang[lang] || {}) };
}

function mergeDate(lang) {
  return { ...dateFormatEn, ...(dateByLang[lang] || {}) };
}

function mergeChrome(lang) {
  return { ...chromeEn, ...(chromeByLang[lang] || {}) };
}

let out = `import { normalizeLangCode } from "./languages";

export type FormBuilderFieldLabels = Record<string, string>;
export type FormBuilderDateFormatLabels = Record<string, string>;

export type FormBuilderAdminUiStrings = {
  newField: string;
  formName: string;
  storefrontHeading: string;
  storefrontDescription: string;
  buttonText: string;
  customerTags: string;
  showProgressBar: string;
  sectionStandardPremium: string;
  sectionPremium: string;
  headingText: string;
  helpText: string;
  fieldWidth: string;
  headingLevel: string;
  placeholder: string;
  label: string;
  optionsOnePerLine: string;
  minimumRequired: string;
  defaultCountry: string;
  defaultCountryCode: string;
  showAllCountries: string;
  dateFormat: string;
  format: string;
  maxFileUploadCount: string;
  maxFileSizeMb: string;
  required: string;
  step: string;
  addField: string;
  addFieldChooseAria: string;
  formElements: string;
  dragReorderField: string;
  unsavedLeave: string;
  leave: string;
  stay: string;
  fieldLabels: FormBuilderFieldLabels;
  dateFormatLabels: FormBuilderDateFormatLabels;
};

const EN_FIELD: FormBuilderFieldLabels = ${JSON.stringify(fieldTypes, null, 2)};

const EN_DATE: FormBuilderDateFormatLabels = ${JSON.stringify(dateFormatEn, null, 2)};

const EN_CHROME = ${JSON.stringify(chromeEn, null, 2)};

const EN: FormBuilderAdminUiStrings = {
  ...EN_CHROME,
  fieldLabels: EN_FIELD,
  dateFormatLabels: EN_DATE,
};

type Lang = ${LANGS.map((l) => `"${l}"`).join(" | ")};

const BY_LANG: Record<Lang, FormBuilderAdminUiStrings> = {
${LANGS.map((lang) => {
  const pack = {
    ...mergeChrome(lang),
    fieldLabels: mergeField(lang),
    dateFormatLabels: mergeDate(lang),
  };
  return `  ${lang}: ${JSON.stringify(pack, null, 2)},`;
}).join("\n")}
};

export const FORM_BUILDER_DATE_FORMAT_VALUES = ${JSON.stringify(dateFormatValues)} as const;

export function getFormBuilderAdminUiStrings(lang: string): FormBuilderAdminUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export function getFieldTypeOptions(lang: string): { label: string; value: string }[] {
  const ui = getFormBuilderAdminUiStrings(lang);
  return Object.keys(EN_FIELD).map((value) => ({
    value,
    label: ui.fieldLabels[value] ?? EN_FIELD[value] ?? value,
  }));
}

export function getDateFormatOptions(lang: string): { label: string; value: string }[] {
  const ui = getFormBuilderAdminUiStrings(lang);
  return FORM_BUILDER_DATE_FORMAT_VALUES.map((value) => ({
    value,
    label: ui.dateFormatLabels[value] ?? EN_DATE[value] ?? value,
  }));
}

export function fieldTypeLabel(type: string, lang: string): string {
  const ui = getFormBuilderAdminUiStrings(lang);
  return ui.fieldLabels[type] ?? EN_FIELD[type] ?? ui.newField;
}
`;

fs.writeFileSync(path.join(root, "app/lib/form-builder-admin-ui-i18n.ts"), out, "utf8");
console.log("Wrote form-builder-admin-ui-i18n.ts");