import { normalizeLangCode } from "./languages";

/**
 * Merchant-facing copy for Registration analytics (conversion / lifecycle).
 * Admin chrome only — resolved via useAdminUiLanguage / resolveAdminUiLanguage.
 * Independent of storefront defaultLanguage and customer-facing formTranslations.
 */

export type ConversionAnalyticsUiStrings = {
  pageHeading: string;
  subtitle: string;
  rangeLabel: string;
  range7d: string;
  range30d: string;
  range90d: string;
  rangeCustom: string;
  startDate: string;
  endDate: string;
  applyRange: string;
  formFilter: string;
  allForms: string;
  exportCsv: string;
  loading: string;
  loadFailed: string;
  emptyTitle: string;
  emptyBody: string;
  emptyFilterTitle: string;
  emptyFilterBody: string;
  metricSubmissions: string;
  metricPending: string;
  metricApproved: string;
  metricRejected: string;
  metricApprovalRateSubmitted: string;
  metricApprovalRateReviewed: string;
  metricAvgApprovalTime: string;
  metricMedianApprovalTime: string;
  metricFormViews: string;
  metricFormStarts: string;
  metricTrackedSubmissions: string;
  metricViewToStart: string;
  metricViewToSubmit: string;
  metricStartToSubmit: string;
  metricSubmissionConversion: string;
  notTracked: string;
  unavailable: string;
  definitionsHeading: string;
  funnelHeading: string;
  funnelNote: string;
  sessionFunnelHeading: string;
  sessionFunnelNote: string;
  trackingCoverage: string;
  collectionStart: string;
  collectionNone: string;
  collectionDisabled: string;
  trendHeading: string;
  trendDetails: string;
  trendHide: string;
  trendGrouped: string;
  overviewNote: string;
  formDisabled: string;
  moreDetails: string;
  hideDetails: string;
  aboutMetrics: string;
  statusHeading: string;
  formsHeading: string;
  countriesHeading: string;
  colDay: string;
  colShare: string;
  colSubmissions: string;
  colForm: string;
  colPending: string;
  colApproved: string;
  colRejected: string;
  colCountry: string;
  colMetric: string;
  colValue: string;
  allTimeHeading: string;
  timezoneNote: string;
  autoApprovals: string;
  manualApprovals: string;
  reviewsInRange: string;
};

const EN: ConversionAnalyticsUiStrings = {
  pageHeading: "Registration analytics",
  subtitle:
    "Lifecycle metrics from durable registration records, plus consented tracked-session conversion when collection is enabled.",
  rangeLabel: "Date range",
  range7d: "Last 7 days",
  range30d: "Last 30 days",
  range90d: "Last 90 days",
  rangeCustom: "Custom",
  startDate: "Start date",
  endDate: "End date",
  applyRange: "Apply",
  formFilter: "Form",
  allForms: "All forms",
  exportCsv: "Export CSV",
  loading: "Loading analytics…",
  loadFailed: "Could not load analytics.",
  emptyTitle: "No registrations yet",
  emptyBody: "Registration insights will appear here once customers submit your forms.",
  emptyFilterTitle: "No matching registrations",
  emptyFilterBody: "No registrations were found for the selected date range or form.",
  metricSubmissions: "Total registrations",
  metricPending: "Pending",
  metricApproved: "Approved",
  metricRejected: "Rejected",
  metricApprovalRateSubmitted: "Approval rate (of submissions)",
  metricApprovalRateReviewed: "Approval rate",
  metricAvgApprovalTime: "Average approval time",
  metricMedianApprovalTime: "Median approval time",
  metricFormViews: "Tracked form views",
  metricFormStarts: "Tracked form starts",
  metricTrackedSubmissions: "Tracked session submissions",
  metricViewToStart: "View → start",
  metricViewToSubmit: "View → submit",
  metricStartToSubmit: "Start → submit",
  metricSubmissionConversion: "View → submit conversion",
  notTracked: "Not tracked",
  unavailable: "Unavailable",
  definitionsHeading: "Metric definitions",
  funnelHeading: "Application lifecycle",
  funnelNote:
    "Application cohort (submitted → current status). Separate from tracked-session conversion below.",
  sessionFunnelHeading: "Tracked session conversion",
  sessionFunnelNote:
    "Consented ephemeral form sessions only. Not unique people. Reload creates a new session. Historical data before collection began is unavailable.",
  trackingCoverage:
    "Tracking coverage is limited to visitors who grant analytics consent and shops with collection enabled. Untracked registrations are excluded from session conversion rates.",
  collectionStart: "Tracking data available from",
  collectionNone: "No tracked-session data available.",
  collectionDisabled: "Session tracking is currently disabled.",
  trendHeading: "Registration trend",
  trendDetails: "View trend data",
  trendHide: "Show active days",
  trendGrouped: "Longer ranges group consecutive days into bars.",
  overviewNote: "Current status of registrations in range. Approval rate is based on approved and rejected registrations; approval time is based on approvals completed in range.",
  formDisabled: "Disabled",
  moreDetails: "More details",
  hideDetails: "Hide details",
  aboutMetrics: "About these metrics",
  statusHeading: "Application status breakdown",
  formsHeading: "Form performance",
  countriesHeading: "Business country breakdown",
  colDay: "Day",
  colShare: "Share",
  colSubmissions: "Submissions",
  colForm: "Form",
  colPending: "Pending",
  colApproved: "Approved",
  colRejected: "Rejected",
  colCountry: "Country",
  colMetric: "Metric",
  colValue: "Value",
  allTimeHeading: "All-time status snapshot",
  timezoneNote: "Ranges use inclusive UTC calendar days. Display timezone follows UTC aggregation.",
  autoApprovals: "Automatic approvals completed",
  manualApprovals: "Manual approvals completed",
  reviewsInRange: "Reviews completed in range",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, ConversionAnalyticsUiStrings> = {
  fr: {
    pageHeading: "Analyses des inscriptions",
    subtitle:
      "Indicateurs de cycle de vie issus des dossiers d'inscription durables, plus la conversion des sessions suivies avec consentement lorsque la collecte est activée.",
    rangeLabel: "Période",
    range7d: "7 derniers jours",
    range30d: "30 derniers jours",
    range90d: "90 derniers jours",
    rangeCustom: "Personnalisée",
    startDate: "Date de début",
    endDate: "Date de fin",
    applyRange: "Appliquer",
    formFilter: "Formulaire",
    allForms: "Tous les formulaires",
    exportCsv: "Exporter CSV",
    loading: "Chargement des analyses…",
    loadFailed: "Impossible de charger les analyses.",
    emptyTitle: "Aucune inscription pour le moment",
    emptyBody:
      "Les analyses d'inscription apparaîtront ici dès que les clients enverront vos formulaires.",
    emptyFilterTitle: "Aucune inscription correspondante",
    emptyFilterBody: "Aucune inscription n'a été trouvée pour la période ou le formulaire sélectionné.",
    metricSubmissions: "Inscriptions au total",
    metricPending: "En attente",
    metricApproved: "Approuvées",
    metricRejected: "Refusées",
    metricApprovalRateSubmitted: "Taux d'approbation (sur les soumissions)",
    metricApprovalRateReviewed: "Taux d'approbation",
    metricAvgApprovalTime: "Délai moyen d'approbation",
    metricMedianApprovalTime: "Délai médian d'approbation",
    metricFormViews: "Vues de formulaire suivies",
    metricFormStarts: "Démarrages de formulaire suivis",
    metricTrackedSubmissions: "Soumissions de session suivies",
    metricViewToStart: "Vue → démarrage",
    metricViewToSubmit: "Vue → soumission",
    metricStartToSubmit: "Démarrage → soumission",
    metricSubmissionConversion: "Conversion vue → soumission",
    notTracked: "Non suivi",
    unavailable: "Indisponible",
    definitionsHeading: "Définitions des indicateurs",
    funnelHeading: "Cycle de vie des demandes",
    funnelNote:
      "Cohorte de demandes (soumises → statut actuel). Distinct de la conversion des sessions suivies ci-dessous.",
    sessionFunnelHeading: "Conversion des sessions suivies",
    sessionFunnelNote:
      "Sessions de formulaire éphémères avec consentement uniquement. Pas de personnes uniques. Un rechargement crée une nouvelle session. Les données historiques avant le début de la collecte sont indisponibles.",
    trackingCoverage:
      "Le suivi est limité aux visiteurs qui consentent aux analyses et aux boutiques où la collecte est activée. Les inscriptions non suivies sont exclues des taux de conversion de session.",
    collectionStart: "Données de suivi disponibles à partir du",
    collectionNone: "Aucune donnée de session suivie disponible.",
    collectionDisabled: "Le suivi des sessions est actuellement désactivé.",
    trendHeading: "Évolution des inscriptions",
    trendDetails: "Voir les données",
    trendHide: "Afficher les jours actifs",
    trendGrouped: "Les périodes longues regroupent les jours consécutifs en barres.",
    overviewNote: "Statut actuel des inscriptions de la période. Le taux concerne les inscriptions approuvées et refusées ; le délai concerne les approbations effectuées pendant la période.",
    formDisabled: "Désactivé",
    moreDetails: "Plus de détails",
    hideDetails: "Masquer les détails",
    aboutMetrics: "À propos de ces indicateurs",
    statusHeading: "Répartition du statut des demandes",
    formsHeading: "Performance des formulaires",
    countriesHeading: "Répartition par pays de l'entreprise",
    colDay: "Jour",
    colShare: "Part",
    colSubmissions: "Soumissions",
    colForm: "Formulaire",
    colPending: "En attente",
    colApproved: "Approuvées",
    colRejected: "Refusées",
    colCountry: "Pays",
    colMetric: "Indicateur",
    colValue: "Valeur",
    allTimeHeading: "Instantané du statut (toute la période)",
    timezoneNote:
      "Les périodes utilisent des jours calendaires UTC inclusifs. Le fuseau d'affichage suit l'agrégation UTC.",
    autoApprovals: "Approbations automatiques terminées",
    manualApprovals: "Approbations manuelles terminées",
    reviewsInRange: "Examens terminés sur la période",
  },
  de: {
    pageHeading: "Registrierungsanalysen",
    subtitle:
      "Lebenszyklus-Kennzahlen aus dauerhaften Registrierungsdatensätzen sowie Conversion aus zugestimmten, getrackten Sessions, sofern die Erfassung aktiviert ist.",
    rangeLabel: "Zeitraum",
    range7d: "Letzte 7 Tage",
    range30d: "Letzte 30 Tage",
    range90d: "Letzte 90 Tage",
    rangeCustom: "Benutzerdefiniert",
    startDate: "Startdatum",
    endDate: "Enddatum",
    applyRange: "Anwenden",
    formFilter: "Formular",
    allForms: "Alle Formulare",
    exportCsv: "CSV exportieren",
    loading: "Analysen werden geladen…",
    loadFailed: "Analysen konnten nicht geladen werden.",
    emptyTitle: "Noch keine Registrierungen",
    emptyBody:
      "Registrierungseinblicke erscheinen hier, sobald Kunden Ihre Formulare absenden.",
    emptyFilterTitle: "Keine passenden Registrierungen",
    emptyFilterBody: "Für den ausgewählten Zeitraum oder das Formular wurden keine Registrierungen gefunden.",
    metricSubmissions: "Registrierungen insgesamt",
    metricPending: "Ausstehend",
    metricApproved: "Genehmigt",
    metricRejected: "Abgelehnt",
    metricApprovalRateSubmitted: "Genehmigungsrate (bezogen auf Einreichungen)",
    metricApprovalRateReviewed: "Genehmigungsrate",
    metricAvgApprovalTime: "Durchschnittliche Genehmigungsdauer",
    metricMedianApprovalTime: "Mediane Genehmigungsdauer",
    metricFormViews: "Getrackte Formularaufrufe",
    metricFormStarts: "Getrackte Formularstarts",
    metricTrackedSubmissions: "Getrackte Session-Einreichungen",
    metricViewToStart: "Aufruf → Start",
    metricViewToSubmit: "Aufruf → Einreichung",
    metricStartToSubmit: "Start → Einreichung",
    metricSubmissionConversion: "Conversion Aufruf → Einreichung",
    notTracked: "Nicht getrackt",
    unavailable: "Nicht verfügbar",
    definitionsHeading: "Kennzahlendefinitionen",
    funnelHeading: "Antragslebenszyklus",
    funnelNote:
      "Antragskohorte (eingereicht → aktueller Status). Getrennt von der getrackten Session-Conversion darunter.",
    sessionFunnelHeading: "Getrackte Session-Conversion",
    sessionFunnelNote:
      "Nur zugestimmte, kurzlebige Formular-Sessions. Keine eindeutigen Personen. Ein Neuladen erzeugt eine neue Session. Historische Daten vor Beginn der Erfassung sind nicht verfügbar.",
    trackingCoverage:
      "Das Tracking beschränkt sich auf Besucher mit Analyse-Einwilligung und Shops mit aktivierter Erfassung. Nicht getrackte Registrierungen fließen nicht in die Session-Conversion-Raten ein.",
    collectionStart: "Tracking-Daten verfügbar ab",
    collectionNone: "Keine Trackingdaten verfügbar.",
    collectionDisabled: "Das Sitzungstracking ist derzeit deaktiviert.",
    trendHeading: "Anmeldetrend",
    trendDetails: "Trenddaten anzeigen",
    trendHide: "Aktive Tage anzeigen",
    trendGrouped: "Längere Zeiträume fassen aufeinanderfolgende Tage in Balken zusammen.",
    overviewNote: "Aktueller Status der Anmeldungen im Zeitraum. Die Quote basiert auf genehmigten und abgelehnten Anmeldungen; die Dauer auf Genehmigungen im Zeitraum.",
    formDisabled: "Deaktiviert",
    moreDetails: "Weitere Details",
    hideDetails: "Details ausblenden",
    aboutMetrics: "Über diese Kennzahlen",
    statusHeading: "Aufschlüsselung des Antragsstatus",
    formsHeading: "Formularleistung",
    countriesHeading: "Aufschlüsselung nach Geschäftsland",
    colDay: "Tag",
    colShare: "Anteil",
    colSubmissions: "Einreichungen",
    colForm: "Formular",
    colPending: "Ausstehend",
    colApproved: "Genehmigt",
    colRejected: "Abgelehnt",
    colCountry: "Land",
    colMetric: "Kennzahl",
    colValue: "Wert",
    allTimeHeading: "Statusübersicht (gesamter Zeitraum)",
    timezoneNote:
      "Zeiträume nutzen inklusive UTC-Kalendertage. Die Anzeigezeitzone folgt der UTC-Aggregation.",
    autoApprovals: "Abgeschlossene automatische Genehmigungen",
    manualApprovals: "Abgeschlossene manuelle Genehmigungen",
    reviewsInRange: "Abgeschlossene Prüfungen im Zeitraum",
  },
  es: {
    pageHeading: "Análisis de registros",
    subtitle:
      "Métricas del ciclo de vida a partir de registros de inscripción permanentes, más la conversión de sesiones rastreadas con consentimiento cuando la recopilación está activada.",
    rangeLabel: "Intervalo de fechas",
    range7d: "Últimos 7 días",
    range30d: "Últimos 30 días",
    range90d: "Últimos 90 días",
    rangeCustom: "Personalizado",
    startDate: "Fecha de inicio",
    endDate: "Fecha de fin",
    applyRange: "Aplicar",
    formFilter: "Formulario",
    allForms: "Todos los formularios",
    exportCsv: "Exportar CSV",
    loading: "Cargando análisis…",
    loadFailed: "No se pudieron cargar los análisis.",
    emptyTitle: "Aún no hay registros",
    emptyBody:
      "Los análisis de registros aparecerán aquí cuando los clientes envíen sus formularios.",
    emptyFilterTitle: "No hay registros coincidentes",
    emptyFilterBody: "No se encontraron registros para el intervalo de fechas o el formulario seleccionado.",
    metricSubmissions: "Registros totales",
    metricPending: "Pendientes",
    metricApproved: "Aprobados",
    metricRejected: "Rechazados",
    metricApprovalRateSubmitted: "Tasa de aprobación (sobre envíos)",
    metricApprovalRateReviewed: "Tasa de aprobación",
    metricAvgApprovalTime: "Tiempo medio de aprobación",
    metricMedianApprovalTime: "Tiempo mediano de aprobación",
    metricFormViews: "Vistas de formulario rastreadas",
    metricFormStarts: "Inicios de formulario rastreados",
    metricTrackedSubmissions: "Envíos de sesión rastreados",
    metricViewToStart: "Vista → inicio",
    metricViewToSubmit: "Vista → envío",
    metricStartToSubmit: "Inicio → envío",
    metricSubmissionConversion: "Conversión vista → envío",
    notTracked: "No rastreado",
    unavailable: "No disponible",
    definitionsHeading: "Definiciones de métricas",
    funnelHeading: "Ciclo de vida de las solicitudes",
    funnelNote:
      "Cohorte de solicitudes (enviadas → estado actual). Independiente de la conversión de sesiones rastreadas que aparece más abajo.",
    sessionFunnelHeading: "Conversión de sesiones rastreadas",
    sessionFunnelNote:
      "Solo sesiones de formulario efímeras con consentimiento. No son personas únicas. Recargar crea una sesión nueva. Los datos históricos anteriores al inicio de la recopilación no están disponibles.",
    trackingCoverage:
      "El seguimiento se limita a visitantes que conceden consentimiento de análisis y a tiendas con la recopilación activada. Los registros no rastreados se excluyen de las tasas de conversión de sesión.",
    collectionStart: "Datos de seguimiento disponibles desde",
    collectionNone: "No hay datos de sesiones rastreadas disponibles.",
    collectionDisabled: "El seguimiento de sesiones está desactivado.",
    trendHeading: "Tendencia de registros",
    trendDetails: "Ver datos de tendencia",
    trendHide: "Mostrar días activos",
    trendGrouped: "Los periodos largos agrupan días consecutivos en barras.",
    overviewNote: "Estado actual de los registros del periodo. La tasa se basa en registros aprobados y rechazados; el tiempo, en aprobaciones realizadas en el periodo.",
    formDisabled: "Desactivado",
    moreDetails: "Más detalles",
    hideDetails: "Ocultar detalles",
    aboutMetrics: "Acerca de estas métricas",
    statusHeading: "Desglose del estado de las solicitudes",
    formsHeading: "Rendimiento de formularios",
    countriesHeading: "Desglose por país de la empresa",
    colDay: "Día",
    colShare: "Proporción",
    colSubmissions: "Envíos",
    colForm: "Formulario",
    colPending: "Pendientes",
    colApproved: "Aprobados",
    colRejected: "Rechazados",
    colCountry: "País",
    colMetric: "Métrica",
    colValue: "Valor",
    allTimeHeading: "Instantánea de estado de todo el tiempo",
    timezoneNote:
      "Los intervalos usan días calendario UTC inclusivos. La zona horaria de visualización sigue la agregación UTC.",
    autoApprovals: "Aprobaciones automáticas completadas",
    manualApprovals: "Aprobaciones manuales completadas",
    reviewsInRange: "Revisiones completadas en el intervalo",
  },
  it: {
    pageHeading: "Analisi delle registrazioni",
    subtitle:
      "Metriche del ciclo di vita dai record di registrazione persistenti, più la conversione delle sessioni tracciate con consenso quando la raccolta è abilitata.",
    rangeLabel: "Intervallo di date",
    range7d: "Ultimi 7 giorni",
    range30d: "Ultimi 30 giorni",
    range90d: "Ultimi 90 giorni",
    rangeCustom: "Personalizzato",
    startDate: "Data di inizio",
    endDate: "Data di fine",
    applyRange: "Applica",
    formFilter: "Modulo",
    allForms: "Tutti i moduli",
    exportCsv: "Esporta CSV",
    loading: "Caricamento analisi…",
    loadFailed: "Impossibile caricare le analisi.",
    emptyTitle: "Nessuna registrazione al momento",
    emptyBody:
      "Le analisi delle registrazioni appariranno qui quando i clienti invieranno i moduli.",
    emptyFilterTitle: "Nessuna registrazione corrispondente",
    emptyFilterBody: "Nessuna registrazione trovata per l'intervallo di date o il modulo selezionato.",
    metricSubmissions: "Registrazioni totali",
    metricPending: "In attesa",
    metricApproved: "Approvati",
    metricRejected: "Rifiutati",
    metricApprovalRateSubmitted: "Tasso di approvazione (sugli invii)",
    metricApprovalRateReviewed: "Tasso di approvazione",
    metricAvgApprovalTime: "Tempo medio di approvazione",
    metricMedianApprovalTime: "Tempo mediano di approvazione",
    metricFormViews: "Visualizzazioni modulo tracciate",
    metricFormStarts: "Avvii modulo tracciati",
    metricTrackedSubmissions: "Invii di sessione tracciati",
    metricViewToStart: "Visualizzazione → avvio",
    metricViewToSubmit: "Visualizzazione → invio",
    metricStartToSubmit: "Avvio → invio",
    metricSubmissionConversion: "Conversione visualizzazione → invio",
    notTracked: "Non tracciato",
    unavailable: "Non disponibile",
    definitionsHeading: "Definizioni delle metriche",
    funnelHeading: "Ciclo di vita delle domande",
    funnelNote:
      "Coorte di domande (inviate → stato attuale). Separata dalla conversione delle sessioni tracciate qui sotto.",
    sessionFunnelHeading: "Conversione delle sessioni tracciate",
    sessionFunnelNote:
      "Solo sessioni di modulo effimere con consenso. Non persone uniche. Un ricaricamento crea una nuova sessione. I dati storici precedenti all'inizio della raccolta non sono disponibili.",
    trackingCoverage:
      "Il tracciamento è limitato ai visitatori che concedono il consenso alle analisi e ai negozi con raccolta abilitata. Le registrazioni non tracciate sono escluse dai tassi di conversione della sessione.",
    collectionStart: "Dati di tracciamento disponibili dal",
    collectionNone: "Nessun dato di sessioni tracciate disponibile.",
    collectionDisabled: "Il tracciamento delle sessioni è disattivato.",
    trendHeading: "Andamento delle registrazioni",
    trendDetails: "Mostra dati dell’andamento",
    trendHide: "Mostra giorni attivi",
    trendGrouped: "I periodi più lunghi raggruppano giorni consecutivi in barre.",
    overviewNote: "Stato attuale delle registrazioni nel periodo. Il tasso si basa sulle registrazioni approvate e rifiutate; il tempo sulle approvazioni completate nel periodo.",
    formDisabled: "Disattivato",
    moreDetails: "Altri dettagli",
    hideDetails: "Nascondi dettagli",
    aboutMetrics: "Informazioni su queste metriche",
    statusHeading: "Ripartizione dello stato delle domande",
    formsHeading: "Prestazioni dei moduli",
    countriesHeading: "Ripartizione per paese dell'azienda",
    colDay: "Giorno",
    colShare: "Quota",
    colSubmissions: "Invii",
    colForm: "Modulo",
    colPending: "In attesa",
    colApproved: "Approvati",
    colRejected: "Rifiutati",
    colCountry: "Paese",
    colMetric: "Metrica",
    colValue: "Valore",
    allTimeHeading: "Istantanea dello stato di sempre",
    timezoneNote:
      "Gli intervalli usano giorni di calendario UTC inclusivi. Il fuso orario di visualizzazione segue l'aggregazione UTC.",
    autoApprovals: "Approvazioni automatiche completate",
    manualApprovals: "Approvazioni manuali completate",
    reviewsInRange: "Revisioni completate nell'intervallo",
  },
  nl: {
    pageHeading: "Registratie-analyses",
    subtitle:
      "Levenscyclusstatistieken uit duurzame registratierecords, plus conversie van toestemmingsgebonden getraceerde sessies wanneer verzameling is ingeschakeld.",
    rangeLabel: "Datumbereik",
    range7d: "Laatste 7 dagen",
    range30d: "Laatste 30 dagen",
    range90d: "Laatste 90 dagen",
    rangeCustom: "Aangepast",
    startDate: "Startdatum",
    endDate: "Einddatum",
    applyRange: "Toepassen",
    formFilter: "Formulier",
    allForms: "Alle formulieren",
    exportCsv: "CSV exporteren",
    loading: "Analyses laden…",
    loadFailed: "Analyses konden niet worden geladen.",
    emptyTitle: "Nog geen registraties",
    emptyBody:
      "Registratie-inzichten verschijnen hier zodra klanten uw formulieren indienen.",
    emptyFilterTitle: "Geen overeenkomende registraties",
    emptyFilterBody: "Er zijn geen registraties gevonden voor het geselecteerde datumbereik of formulier.",
    metricSubmissions: "Totaal registraties",
    metricPending: "In behandeling",
    metricApproved: "Goedgekeurd",
    metricRejected: "Afgewezen",
    metricApprovalRateSubmitted: "Goedkeuringspercentage (van inzendingen)",
    metricApprovalRateReviewed: "Goedkeuringspercentage",
    metricAvgApprovalTime: "Gemiddelde goedkeuringstijd",
    metricMedianApprovalTime: "Mediane goedkeuringstijd",
    metricFormViews: "Getraceerde formulierweergaven",
    metricFormStarts: "Getraceerde formulierstarts",
    metricTrackedSubmissions: "Getraceerde sessie-inzendingen",
    metricViewToStart: "Weergave → start",
    metricViewToSubmit: "Weergave → inzending",
    metricStartToSubmit: "Start → inzending",
    metricSubmissionConversion: "Conversie weergave → inzending",
    notTracked: "Niet getraceerd",
    unavailable: "Niet beschikbaar",
    definitionsHeading: "Definities van statistieken",
    funnelHeading: "Levenscyclus van aanvragen",
    funnelNote:
      "Aanvraagcohort (ingediend → huidige status). Los van de getraceerde sessieconversie hieronder.",
    sessionFunnelHeading: "Getraceerde sessieconversie",
    sessionFunnelNote:
      "Alleen kortstondige formuliersessies met toestemming. Geen unieke personen. Herladen maakt een nieuwe sessie. Historische gegevens van vóór de start van de verzameling zijn niet beschikbaar.",
    trackingCoverage:
      "Tracking is beperkt tot bezoekers die toestemming voor analyses geven en shops met verzameling ingeschakeld. Niet-getraceerde registraties worden uitgesloten van sessieconversiepercentages.",
    collectionStart: "Trackinggegevens beschikbaar vanaf",
    collectionNone: "Geen gegevens van gevolgde sessies beschikbaar.",
    collectionDisabled: "Sessietracking is momenteel uitgeschakeld.",
    trendHeading: "Registratietrend",
    trendDetails: "Trendgegevens bekijken",
    trendHide: "Actieve dagen tonen",
    trendGrouped: "Langere perioden groeperen opeenvolgende dagen in balken.",
    overviewNote: "Huidige status van registraties in de periode. Het percentage is gebaseerd op goedgekeurde en afgewezen registraties; de tijd op goedkeuringen in de periode.",
    formDisabled: "Uitgeschakeld",
    moreDetails: "Meer details",
    hideDetails: "Details verbergen",
    aboutMetrics: "Over deze statistieken",
    statusHeading: "Uitsplitsing van de aanvraagstatus",
    formsHeading: "Formulierprestaties",
    countriesHeading: "Uitsplitsing naar bedrijfsland",
    colDay: "Dag",
    colShare: "Aandeel",
    colSubmissions: "Inzendingen",
    colForm: "Formulier",
    colPending: "In behandeling",
    colApproved: "Goedgekeurd",
    colRejected: "Afgewezen",
    colCountry: "Land",
    colMetric: "Statistiek",
    colValue: "Waarde",
    allTimeHeading: "Statusoverzicht aller tijden",
    timezoneNote:
      "Bereiken gebruiken inclusieve UTC-kalenderdagen. De weergavetijdzone volgt de UTC-aggregatie.",
    autoApprovals: "Voltooide automatische goedkeuringen",
    manualApprovals: "Voltooide handmatige goedkeuringen",
    reviewsInRange: "Voltooide beoordelingen in bereik",
  },
  pl: {
    pageHeading: "Analityka rejestracji",
    subtitle:
      "Wskaźniki cyklu życia z trwałych rekordów rejestracji oraz konwersja śledzonych sesji za zgodą, gdy zbieranie danych jest włączone.",
    rangeLabel: "Zakres dat",
    range7d: "Ostatnie 7 dni",
    range30d: "Ostatnie 30 dni",
    range90d: "Ostatnie 90 dni",
    rangeCustom: "Niestandardowy",
    startDate: "Data początkowa",
    endDate: "Data końcowa",
    applyRange: "Zastosuj",
    formFilter: "Formularz",
    allForms: "Wszystkie formularze",
    exportCsv: "Eksportuj CSV",
    loading: "Ładowanie analityki…",
    loadFailed: "Nie udało się wczytać analityki.",
    emptyTitle: "Brak rejestracji",
    emptyBody:
      "Analizy rejestracji pojawią się tutaj, gdy klienci wyślą formularze.",
    emptyFilterTitle: "Brak pasujących rejestracji",
    emptyFilterBody: "Nie znaleziono rejestracji dla wybranego zakresu dat lub formularza.",
    metricSubmissions: "Łączna liczba rejestracji",
    metricPending: "Oczekujące",
    metricApproved: "Zatwierdzone",
    metricRejected: "Odrzucone",
    metricApprovalRateSubmitted: "Wskaźnik zatwierdzeń (ze zgłoszeń)",
    metricApprovalRateReviewed: "Wskaźnik zatwierdzeń",
    metricAvgApprovalTime: "Średni czas zatwierdzenia",
    metricMedianApprovalTime: "Mediana czasu zatwierdzenia",
    metricFormViews: "Śledzone wyświetlenia formularza",
    metricFormStarts: "Śledzone rozpoczęcia formularza",
    metricTrackedSubmissions: "Śledzone zgłoszenia sesji",
    metricViewToStart: "Wyświetlenie → start",
    metricViewToSubmit: "Wyświetlenie → zgłoszenie",
    metricStartToSubmit: "Start → zgłoszenie",
    metricSubmissionConversion: "Konwersja wyświetlenie → zgłoszenie",
    notTracked: "Nieśledzone",
    unavailable: "Niedostępne",
    definitionsHeading: "Definicje wskaźników",
    funnelHeading: "Cykl życia wniosków",
    funnelNote:
      "Kohorta wniosków (zgłoszone → bieżący status). Oddzielna od konwersji śledzonych sesji poniżej.",
    sessionFunnelHeading: "Konwersja śledzonych sesji",
    sessionFunnelNote:
      "Tylko efemeryczne sesje formularza za zgodą. Nie unikalne osoby. Odświeżenie tworzy nową sesję. Dane historyczne sprzed rozpoczęcia zbierania są niedostępne.",
    trackingCoverage:
      "Śledzenie obejmuje wyłącznie odwiedzających, którzy wyrazili zgodę na analitykę, oraz sklepy ze włączonym zbieraniem. Nieśledzone rejestracje są wykluczone ze wskaźników konwersji sesji.",
    collectionStart: "Dane śledzenia dostępne od",
    collectionNone: "Brak dostępnych danych śledzonych sesji.",
    collectionDisabled: "Śledzenie sesji jest obecnie wyłączone.",
    trendHeading: "Trend rejestracji",
    trendDetails: "Pokaż dane trendu",
    trendHide: "Pokaż aktywne dni",
    trendGrouped: "Dłuższe okresy grupują kolejne dni w słupki.",
    overviewNote: "Aktualny status zgłoszeń z okresu. Wskaźnik uwzględnia zatwierdzone i odrzucone zgłoszenia, a czas dotyczy zatwierdzeń w okresie.",
    formDisabled: "Wyłączony",
    moreDetails: "Więcej informacji",
    hideDetails: "Ukryj szczegóły",
    aboutMetrics: "Informacje o tych wskaźnikach",
    statusHeading: "Podział statusu wniosków",
    formsHeading: "Wydajność formularzy",
    countriesHeading: "Podział według kraju firmy",
    colDay: "Dzień",
    colShare: "Udział",
    colSubmissions: "Zgłoszenia",
    colForm: "Formularz",
    colPending: "Oczekujące",
    colApproved: "Zatwierdzone",
    colRejected: "Odrzucone",
    colCountry: "Kraj",
    colMetric: "Metryka",
    colValue: "Wartość",
    allTimeHeading: "Migawka statusu od początku",
    timezoneNote:
      "Zakresy używają inkluzywnych dni kalendarzowych UTC. Strefa wyświetlania podąża za agregacją UTC.",
    autoApprovals: "Ukończone zatwierdzenia automatyczne",
    manualApprovals: "Ukończone zatwierdzenia ręczne",
    reviewsInRange: "Ukończone przeglądy w zakresie",
  },
  pt: {
    pageHeading: "Análises de registo",
    subtitle:
      "Métricas do ciclo de vida a partir de registos de inscrição duradouros, mais a conversão de sessões rastreadas com consentimento quando a recolha está ativada.",
    rangeLabel: "Intervalo de datas",
    range7d: "Últimos 7 dias",
    range30d: "Últimos 30 dias",
    range90d: "Últimos 90 dias",
    rangeCustom: "Personalizado",
    startDate: "Data de início",
    endDate: "Data de fim",
    applyRange: "Aplicar",
    formFilter: "Formulário",
    allForms: "Todos os formulários",
    exportCsv: "Exportar CSV",
    loading: "A carregar análises…",
    loadFailed: "Não foi possível carregar as análises.",
    emptyTitle: "Ainda não há registos",
    emptyBody:
      "As análises de registo aparecerão aqui quando os clientes enviarem os seus formulários.",
    emptyFilterTitle: "Nenhum registo correspondente",
    emptyFilterBody: "Não foram encontrados registos para o intervalo de datas ou o formulário selecionado.",
    metricSubmissions: "Total de registos",
    metricPending: "Pendentes",
    metricApproved: "Aprovados",
    metricRejected: "Rejeitados",
    metricApprovalRateSubmitted: "Taxa de aprovação (das submissões)",
    metricApprovalRateReviewed: "Taxa de aprovação",
    metricAvgApprovalTime: "Tempo médio de aprovação",
    metricMedianApprovalTime: "Tempo mediano de aprovação",
    metricFormViews: "Visualizações de formulário rastreadas",
    metricFormStarts: "Inícios de formulário rastreados",
    metricTrackedSubmissions: "Submissões de sessão rastreadas",
    metricViewToStart: "Visualização → início",
    metricViewToSubmit: "Visualização → submissão",
    metricStartToSubmit: "Início → submissão",
    metricSubmissionConversion: "Conversão visualização → submissão",
    notTracked: "Não rastreado",
    unavailable: "Indisponível",
    definitionsHeading: "Definições das métricas",
    funnelHeading: "Ciclo de vida das candidaturas",
    funnelNote:
      "Coorte de candidaturas (submetidas → estado atual). Separada da conversão de sessões rastreadas abaixo.",
    sessionFunnelHeading: "Conversão de sessões rastreadas",
    sessionFunnelNote:
      "Apenas sessões de formulário efémeras com consentimento. Não são pessoas únicas. Recarregar cria uma nova sessão. Dados históricos anteriores ao início da recolha estão indisponíveis.",
    trackingCoverage:
      "O rastreio limita-se a visitantes que concedem consentimento de análises e a lojas com recolha ativada. Registos não rastreados são excluídos das taxas de conversão de sessão.",
    collectionStart: "Dados de rastreio disponíveis a partir de",
    collectionNone: "Não há dados de sessões acompanhadas disponíveis.",
    collectionDisabled: "O acompanhamento de sessões está desativado.",
    trendHeading: "Tendência de registos",
    trendDetails: "Ver dados da tendência",
    trendHide: "Mostrar dias ativos",
    trendGrouped: "Os períodos mais longos agrupam dias consecutivos em barras.",
    overviewNote: "Estado atual dos registos do período. A taxa considera os registos aprovados e rejeitados; o tempo considera as aprovações concluídas no período.",
    formDisabled: "Desativado",
    moreDetails: "Mais detalhes",
    hideDetails: "Ocultar detalhes",
    aboutMetrics: "Acerca destas métricas",
    statusHeading: "Distribuição do estado das candidaturas",
    formsHeading: "Desempenho dos formulários",
    countriesHeading: "Distribuição por país da empresa",
    colDay: "Dia",
    colShare: "Quota",
    colSubmissions: "Submissões",
    colForm: "Formulário",
    colPending: "Pendentes",
    colApproved: "Aprovados",
    colRejected: "Rejeitados",
    colCountry: "País",
    colMetric: "Métrica",
    colValue: "Valor",
    allTimeHeading: "Instantâneo de estado de todos os tempos",
    timezoneNote:
      "Os intervalos usam dias de calendário UTC inclusivos. O fuso horário de apresentação segue a agregação UTC.",
    autoApprovals: "Aprovações automáticas concluídas",
    manualApprovals: "Aprovações manuais concluídas",
    reviewsInRange: "Análises concluídas no intervalo",
  },
};

export function getConversionAnalyticsUiStrings(lang: string | null | undefined): ConversionAnalyticsUiStrings {
  const code = normalizeLangCode(lang || "en");
  if (code === "en") return EN;
  return BY_LANG[code as Lang] || EN;
}
