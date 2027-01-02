/**
 * Admin Settings → Legal section labels.
 * Document bodies remain in the canonical English drafts.
 */
import { normalizeLangCode } from "./languages";

export type SettingsLegalUiStrings = {
  documentsHeading: string;
  documentsSubheading: string;
  viewLabel: string;
  closeLabel: string;
  versionLabel: string;
  effectiveDateLabel: string;
  reviewStatusLabel: string;
  documentLanguageNote: string;
  privacyTitle: string;
  termsTitle: string;
  dpaTitle: string;
  subprocessorsTitle: string;
  dpaHeading: string;
  dpaBody: string;
  acceptedBadge: string;
  pendingBadge: string;
  currentVersionLabel: string;
  acceptedOnLabel: string;
  acceptedVersionLabel: string;
  agreementAcceptedHeading: string;
  agreementAcceptedBody: string;
  errorHeading: string;
  reviewAcceptedLabel: string;
  reviewDraftLabel: string;
  acceptedReviewNote: string;
  confirmDpaLabel: string;
  acceptAgreementLabel: string;
  dsarHeading: string;
  dsarBody: string;
  dsarEmptyHeading: string;
  dsarEmptyBody: string;
  dsarRequestTitle: string;
  requestedLabel: string;
  expiresLabel: string;
  downloadPackageLabel: string;
  alreadyDownloadedLabel: string;
  statusDownloaded: string;
  statusReady: string;
  statusNotified: string;
  statusUnknown: string;
};

const EN: SettingsLegalUiStrings = {
  documentsHeading: "Legal documents",
  documentsSubheading: "Review Approvefy legal drafts in the app. Unpublished documents stay marked pending review.",
  viewLabel: "View",
  closeLabel: "Close",
  versionLabel: "Version",
  effectiveDateLabel: "Effective date",
  reviewStatusLabel: "Review status",
  documentLanguageNote: "The document text is shown in English.",
  privacyTitle: "Privacy Policy",
  termsTitle: "Terms of Service",
  dpaTitle: "Merchant Data Processing Agreement",
  subprocessorsTitle: "Subprocessors",
  dpaHeading: "Merchant Data Processing Agreement",
  dpaBody:
    "Approvefy processes customer registration data on your instructions. Acceptance is recorded for this shop only and is never applied automatically.",
  acceptedBadge: "Accepted",
  pendingBadge: "Pending",
  currentVersionLabel: "Current version",
  acceptedOnLabel: "Accepted",
  acceptedVersionLabel: "version",
  agreementAcceptedHeading: "Agreement accepted",
  agreementAcceptedBody: "Version {version} was recorded for this shop.",
  errorHeading: "Something went wrong",
  reviewAcceptedLabel: "Review accepted agreement",
  reviewDraftLabel: "View pending draft",
  acceptedReviewNote:
    "You can review the accepted agreement version anytime. A pending-review draft does not replace that version.",
  confirmDpaLabel: "I am authorized for {shop} and accept Merchant DPA {version}",
  acceptAgreementLabel: "Accept agreement",
  dsarHeading: "Customer data requests",
  dsarBody:
    "When a customer asks Shopify for their data, Approvefy prepares a secure package you can download while signed in. Packages are not emailed as attachments and are not available on public links.",
  dsarEmptyHeading: "No data requests yet",
  dsarEmptyBody:
    "When Shopify sends a customer data request for this store, a secure download will appear here.",
  dsarRequestTitle: "Customer data request",
  requestedLabel: "Requested",
  expiresLabel: "Expires",
  downloadPackageLabel: "Download secure package",
  alreadyDownloadedLabel: "Already downloaded",
  statusDownloaded: "Downloaded",
  statusReady: "Ready",
  statusNotified: "Notified",
  statusUnknown: "Unknown",
};

const BY_LANG: Record<string, Partial<SettingsLegalUiStrings>> = {
  fr: {
    documentsHeading: "Documents juridiques",
    documentsSubheading:
      "Consultez les projets juridiques d’Approvefy dans l’application. Les documents non publiés restent marqués en attente de relecture.",
    viewLabel: "Voir",
    closeLabel: "Fermer",
    versionLabel: "Version du document",
    effectiveDateLabel: "Date d’effet",
    reviewStatusLabel: "État de relecture",
    documentLanguageNote: "Le texte du document est affiché en anglais.",
    privacyTitle: "Politique de confidentialité",
    termsTitle: "Conditions d’utilisation",
    dpaTitle: "Accord de traitement des données marchand",
    subprocessorsTitle: "Sous-traitants",
    dpaHeading: "Accord de traitement des données marchand",
    dpaBody:
      "Approvefy traite les données d’inscription client selon vos instructions. L’acceptation est enregistrée uniquement pour cette boutique et n’est jamais appliquée automatiquement.",
    acceptedBadge: "Accepté",
    pendingBadge: "En attente",
    currentVersionLabel: "Version actuelle",
    acceptedOnLabel: "Accepté",
    acceptedVersionLabel: "numéro de version",
    agreementAcceptedHeading: "Accord accepté",
    agreementAcceptedBody: "La version {version} a été enregistrée pour cette boutique.",
    errorHeading: "Un problème est survenu",
    reviewAcceptedLabel: "Consulter l’accord accepté",
    reviewDraftLabel: "Voir le projet en attente",
    acceptedReviewNote:
      "Vous pouvez consulter à tout moment la version acceptée. Un projet en attente de relecture ne remplace pas cette version.",
    confirmDpaLabel: "Je suis autorisé pour {shop} et j’accepte l’accord DPA marchand {version}",
    acceptAgreementLabel: "Accepter l’accord",
    dsarHeading: "Demandes de données client",
    dsarBody:
      "Lorsqu’un client demande ses données à Shopify, Approvefy prépare un dossier sécurisé téléchargeable une fois connecté. Les dossiers ne sont pas envoyés en pièce jointe et ne sont pas disponibles via des liens publics.",
    dsarEmptyHeading: "Aucune demande pour le moment",
    dsarEmptyBody:
      "Lorsque Shopify envoie une demande de données client pour cette boutique, un téléchargement sécurisé apparaîtra ici.",
    dsarRequestTitle: "Demande de données client",
    requestedLabel: "Demandé",
    expiresLabel: "Expire",
    downloadPackageLabel: "Télécharger le dossier sécurisé",
    alreadyDownloadedLabel: "Déjà téléchargé",
    statusDownloaded: "Téléchargé",
    statusReady: "Prêt",
    statusNotified: "Notifié",
    statusUnknown: "Inconnu",
  },
  de: {
    documentsHeading: "Rechtliche Dokumente",
    documentsSubheading:
      "Prüfen Sie die rechtlichen Entwürfe von Approvefy in der App. Unveröffentlichte Dokumente bleiben als ausstehende Prüfung gekennzeichnet.",
    viewLabel: "Anzeigen",
    closeLabel: "Schließen",
    versionLabel: "Dokumentversion",
    effectiveDateLabel: "Gültig ab",
    reviewStatusLabel: "Prüfstatus",
    documentLanguageNote: "Der Dokumenttext wird auf Englisch angezeigt.",
    privacyTitle: "Datenschutzerklärung",
    termsTitle: "Nutzungsbedingungen",
    dpaTitle: "Auftragsverarbeitungsvertrag für Händler",
    subprocessorsTitle: "Unterauftragsverarbeiter",
    dpaHeading: "Auftragsverarbeitungsvertrag für Händler",
    dpaBody:
      "Approvefy verarbeitet Kundenregistrierungsdaten nach Ihren Weisungen. Die Annahme wird nur für diesen Shop gespeichert und niemals automatisch angewendet.",
    acceptedBadge: "Angenommen",
    pendingBadge: "Ausstehend",
    currentVersionLabel: "Aktuelle Version",
    acceptedOnLabel: "Angenommen",
    acceptedVersionLabel: "Fassung",
    agreementAcceptedHeading: "Vereinbarung angenommen",
    agreementAcceptedBody: "Version {version} wurde für diesen Shop gespeichert.",
    errorHeading: "Etwas ist schiefgelaufen",
    reviewAcceptedLabel: "Angenommene Vereinbarung prüfen",
    reviewDraftLabel: "Ausstehenden Entwurf anzeigen",
    acceptedReviewNote:
      "Sie können die angenommene Vertragsversion jederzeit prüfen. Ein Entwurf zur Prüfung ersetzt diese Version nicht.",
    confirmDpaLabel: "Ich bin für {shop} berechtigt und akzeptiere den Händler-DPA {version}",
    acceptAgreementLabel: "Vereinbarung annehmen",
    dsarHeading: "Kundenanfragen zu Daten",
    dsarBody:
      "Wenn ein Kunde Shopify nach seinen Daten fragt, erstellt Approvefy ein sicheres Paket, das Sie nach der Anmeldung herunterladen können. Pakete werden nicht als Anhang versendet und sind nicht über öffentliche Links verfügbar.",
    dsarEmptyHeading: "Noch keine Datenanfragen",
    dsarEmptyBody:
      "Wenn Shopify eine Kundenanfrage zu Daten für diesen Shop sendet, erscheint hier ein sicherer Download.",
    dsarRequestTitle: "Kundenanfrage zu Daten",
    requestedLabel: "Angefragt",
    expiresLabel: "Läuft ab",
    downloadPackageLabel: "Sicheres Paket herunterladen",
    alreadyDownloadedLabel: "Bereits heruntergeladen",
    statusDownloaded: "Heruntergeladen",
    statusReady: "Bereit",
    statusNotified: "Benachrichtigt",
    statusUnknown: "Unbekannt",
  },
  es: {
    documentsHeading: "Documentos legales",
    documentsSubheading:
      "Revise los borradores legales de Approvefy en la aplicación. Los documentos no publicados permanecen marcados como pendientes de revisión.",
    viewLabel: "Ver",
    closeLabel: "Cerrar",
    versionLabel: "Versión",
    effectiveDateLabel: "Fecha de vigencia",
    reviewStatusLabel: "Estado de revisión",
    documentLanguageNote: "El texto del documento se muestra en inglés.",
    privacyTitle: "Política de privacidad",
    termsTitle: "Términos del servicio",
    dpaTitle: "Acuerdo de tratamiento de datos del comerciante",
    subprocessorsTitle: "Subencargados",
    dpaHeading: "Acuerdo de tratamiento de datos del comerciante",
    dpaBody:
      "Approvefy trata los datos de registro de clientes según sus instrucciones. La aceptación se registra solo para esta tienda y nunca se aplica automáticamente.",
    acceptedBadge: "Aceptado",
    pendingBadge: "Pendiente",
    currentVersionLabel: "Versión actual",
    acceptedOnLabel: "Aceptado",
    acceptedVersionLabel: "versión",
    agreementAcceptedHeading: "Acuerdo aceptado",
    agreementAcceptedBody: "La versión {version} se registró para esta tienda.",
    errorHeading: "Algo salió mal",
    reviewAcceptedLabel: "Revisar acuerdo aceptado",
    reviewDraftLabel: "Ver borrador pendiente",
    acceptedReviewNote:
      "Puede revisar la versión aceptada en cualquier momento. Un borrador pendiente de revisión no sustituye esa versión.",
    confirmDpaLabel: "Estoy autorizado para {shop} y acepto el DPA del comerciante {version}",
    acceptAgreementLabel: "Aceptar acuerdo",
    dsarHeading: "Solicitudes de datos de clientes",
    dsarBody:
      "Cuando un cliente pide sus datos a Shopify, Approvefy prepara un paquete seguro que puede descargar con la sesión iniciada. Los paquetes no se envían como adjuntos ni están disponibles en enlaces públicos.",
    dsarEmptyHeading: "Aún no hay solicitudes",
    dsarEmptyBody:
      "Cuando Shopify envíe una solicitud de datos de cliente para esta tienda, aquí aparecerá una descarga segura.",
    dsarRequestTitle: "Solicitud de datos de cliente",
    requestedLabel: "Solicitado",
    expiresLabel: "Caduca",
    downloadPackageLabel: "Descargar paquete seguro",
    alreadyDownloadedLabel: "Ya descargado",
    statusDownloaded: "Descargado",
    statusReady: "Listo",
    statusNotified: "Notificado",
    statusUnknown: "Desconocido",
  },
  it: {
    documentsHeading: "Documenti legali",
    documentsSubheading:
      "Consulta le bozze legali di Approvefy nell’app. I documenti non pubblicati restano contrassegnati come in attesa di revisione.",
    viewLabel: "Visualizza",
    closeLabel: "Chiudi",
    versionLabel: "Versione",
    effectiveDateLabel: "Data di efficacia",
    reviewStatusLabel: "Stato di revisione",
    documentLanguageNote: "Il testo del documento è mostrato in inglese.",
    privacyTitle: "Informativa sulla privacy",
    termsTitle: "Termini di servizio",
    dpaTitle: "Accordo sul trattamento dei dati del merchant",
    subprocessorsTitle: "Sub-responsabili",
    dpaHeading: "Accordo sul trattamento dei dati del merchant",
    dpaBody:
      "Approvefy tratta i dati di registrazione dei clienti secondo le tue istruzioni. L’accettazione è registrata solo per questo negozio e non viene mai applicata automaticamente.",
    acceptedBadge: "Accettato",
    pendingBadge: "In attesa",
    currentVersionLabel: "Versione corrente",
    acceptedOnLabel: "Accettato",
    acceptedVersionLabel: "versione",
    agreementAcceptedHeading: "Accordo accettato",
    agreementAcceptedBody: "La versione {version} è stata registrata per questo negozio.",
    errorHeading: "Si è verificato un problema",
    reviewAcceptedLabel: "Rivedi accordo accettato",
    reviewDraftLabel: "Visualizza bozza in attesa",
    acceptedReviewNote:
      "Puoi rivedere in qualsiasi momento la versione accettata. Una bozza in attesa di revisione non sostituisce quella versione.",
    confirmDpaLabel: "Sono autorizzato per {shop} e accetto il DPA merchant {version}",
    acceptAgreementLabel: "Accetta accordo",
    dsarHeading: "Richieste dati cliente",
    dsarBody:
      "Quando un cliente chiede i propri dati a Shopify, Approvefy prepara un pacchetto sicuro scaricabile dopo l’accesso. I pacchetti non vengono inviati come allegati e non sono disponibili su link pubblici.",
    dsarEmptyHeading: "Nessuna richiesta al momento",
    dsarEmptyBody:
      "Quando Shopify invia una richiesta dati cliente per questo negozio, qui comparirà un download sicuro.",
    dsarRequestTitle: "Richiesta dati cliente",
    requestedLabel: "Richiesto",
    expiresLabel: "Scade",
    downloadPackageLabel: "Scarica pacchetto sicuro",
    alreadyDownloadedLabel: "Già scaricato",
    statusDownloaded: "Scaricato",
    statusReady: "Pronto",
    statusNotified: "Notificato",
    statusUnknown: "Sconosciuto",
  },
  nl: {
    documentsHeading: "Juridische documenten",
    documentsSubheading:
      "Bekijk de juridische concepten van Approvefy in de app. Niet-gepubliceerde documenten blijven gemarkeerd als in afwachting van beoordeling.",
    viewLabel: "Bekijken",
    closeLabel: "Sluiten",
    versionLabel: "Versie",
    effectiveDateLabel: "Ingangsdatum",
    reviewStatusLabel: "Beoordelingsstatus",
    documentLanguageNote: "De documenttekst wordt in het Engels getoond.",
    privacyTitle: "Privacybeleid",
    termsTitle: "Servicevoorwaarden",
    dpaTitle: "Verwerkersovereenkomst voor merchants",
    subprocessorsTitle: "Subverwerkers",
    dpaHeading: "Verwerkersovereenkomst voor merchants",
    dpaBody:
      "Approvefy verwerkt klantregistratiegegevens volgens uw instructies. Acceptatie wordt alleen voor deze winkel vastgelegd en nooit automatisch toegepast.",
    acceptedBadge: "Geaccepteerd",
    pendingBadge: "In behandeling",
    currentVersionLabel: "Huidige versie",
    acceptedOnLabel: "Geaccepteerd",
    acceptedVersionLabel: "versie",
    agreementAcceptedHeading: "Overeenkomst geaccepteerd",
    agreementAcceptedBody: "Versie {version} is vastgelegd voor deze winkel.",
    errorHeading: "Er is iets misgegaan",
    reviewAcceptedLabel: "Geaccepteerde overeenkomst bekijken",
    reviewDraftLabel: "Concept in behandeling bekijken",
    acceptedReviewNote:
      "U kunt de geaccepteerde versie altijd bekijken. Een concept in afwachting van beoordeling vervangt die versie niet.",
    confirmDpaLabel: "Ik ben gemachtigd voor {shop} en accepteer merchant-DPA {version}",
    acceptAgreementLabel: "Overeenkomst accepteren",
    dsarHeading: "Verzoeken om klantgegevens",
    dsarBody:
      "Wanneer een klant Shopify om zijn gegevens vraagt, maakt Approvefy een beveiligd pakket dat u kunt downloaden terwijl u bent aangemeld. Pakketten worden niet als bijlage gemaild en zijn niet beschikbaar via openbare links.",
    dsarEmptyHeading: "Nog geen gegevensverzoeken",
    dsarEmptyBody:
      "Wanneer Shopify een verzoek om klantgegevens voor deze winkel stuurt, verschijnt hier een beveiligde download.",
    dsarRequestTitle: "Verzoek om klantgegevens",
    requestedLabel: "Aangevraagd",
    expiresLabel: "Verloopt",
    downloadPackageLabel: "Beveiligd pakket downloaden",
    alreadyDownloadedLabel: "Al gedownload",
    statusDownloaded: "Gedownload",
    statusReady: "Gereed",
    statusNotified: "Gemeld",
    statusUnknown: "Onbekend",
  },
  pl: {
    documentsHeading: "Dokumenty prawne",
    documentsSubheading:
      "Przejrzyj projekty dokumentów prawnych Approvefy w aplikacji. Niepublikowane dokumenty pozostają oznaczone jako oczekujące na przegląd.",
    viewLabel: "Zobacz",
    closeLabel: "Zamknij",
    versionLabel: "Wersja",
    effectiveDateLabel: "Data wejścia w życie",
    reviewStatusLabel: "Status przeglądu",
    documentLanguageNote: "Tekst dokumentu jest wyświetlany w języku angielskim.",
    privacyTitle: "Polityka prywatności",
    termsTitle: "Warunki korzystania",
    dpaTitle: "Umowa powierzenia przetwarzania danych sprzedawcy",
    subprocessorsTitle: "Podmioty przetwarzające",
    dpaHeading: "Umowa powierzenia przetwarzania danych sprzedawcy",
    dpaBody:
      "Approvefy przetwarza dane rejestracji klientów zgodnie z Twoimi instrukcjami. Akceptacja jest zapisywana tylko dla tego sklepu i nigdy nie jest stosowana automatycznie.",
    acceptedBadge: "Zaakceptowano",
    pendingBadge: "Oczekuje",
    currentVersionLabel: "Bieżąca wersja",
    acceptedOnLabel: "Zaakceptowano",
    acceptedVersionLabel: "wersja",
    agreementAcceptedHeading: "Umowa zaakceptowana",
    agreementAcceptedBody: "Wersja {version} została zapisana dla tego sklepu.",
    errorHeading: "Coś poszło nie tak",
    reviewAcceptedLabel: "Przejrzyj zaakceptowaną umowę",
    reviewDraftLabel: "Zobacz oczekujący projekt",
    acceptedReviewNote:
      "Zaakceptowaną wersję umowy możesz przejrzeć w dowolnym momencie. Projekt oczekujący na przegląd nie zastępuje tej wersji.",
    confirmDpaLabel: "Mam upoważnienie dla {shop} i akceptuję umowę DPA sprzedawcy {version}",
    acceptAgreementLabel: "Zaakceptuj umowę",
    dsarHeading: "Wnioski o dane klienta",
    dsarBody:
      "Gdy klient poprosi Shopify o swoje dane, Approvefy przygotowuje bezpieczny pakiet do pobrania po zalogowaniu. Pakiety nie są wysyłane jako załączniki i nie są dostępne przez publiczne linki.",
    dsarEmptyHeading: "Brak wniosków o dane",
    dsarEmptyBody:
      "Gdy Shopify wyśle wniosek o dane klienta dla tego sklepu, pojawi się tutaj bezpieczne pobieranie.",
    dsarRequestTitle: "Wniosek o dane klienta",
    requestedLabel: "Złożono",
    expiresLabel: "Wygasa",
    downloadPackageLabel: "Pobierz bezpieczny pakiet",
    alreadyDownloadedLabel: "Już pobrano",
    statusDownloaded: "Pobrano",
    statusReady: "Gotowe",
    statusNotified: "Powiadomiono",
    statusUnknown: "Nieznany",
  },
  pt: {
    documentsHeading: "Documentos legais",
    documentsSubheading:
      "Consulte os rascunhos legais da Approvefy na aplicação. Documentos não publicados permanecem marcados como pendentes de revisão.",
    viewLabel: "Ver",
    closeLabel: "Fechar",
    versionLabel: "Versão",
    effectiveDateLabel: "Data de vigência",
    reviewStatusLabel: "Estado da revisão",
    documentLanguageNote: "O texto do documento é apresentado em inglês.",
    privacyTitle: "Política de privacidade",
    termsTitle: "Termos de serviço",
    dpaTitle: "Acordo de tratamento de dados do comerciante",
    subprocessorsTitle: "Subcontratantes",
    dpaHeading: "Acordo de tratamento de dados do comerciante",
    dpaBody:
      "A Approvefy trata os dados de registo de clientes segundo as suas instruções. A aceitação é registada apenas para esta loja e nunca é aplicada automaticamente.",
    acceptedBadge: "Aceite",
    pendingBadge: "Pendente",
    currentVersionLabel: "Versão atual",
    acceptedOnLabel: "Aceite",
    acceptedVersionLabel: "versão",
    agreementAcceptedHeading: "Acordo aceite",
    agreementAcceptedBody: "A versão {version} foi registada para esta loja.",
    errorHeading: "Ocorreu um problema",
    reviewAcceptedLabel: "Rever acordo aceite",
    reviewDraftLabel: "Ver rascunho pendente",
    acceptedReviewNote:
      "Pode rever a versão aceite a qualquer momento. Um rascunho pendente de revisão não substitui essa versão.",
    confirmDpaLabel: "Estou autorizado para {shop} e aceito o DPA do comerciante {version}",
    acceptAgreementLabel: "Aceitar acordo",
    dsarHeading: "Pedidos de dados de clientes",
    dsarBody:
      "Quando um cliente pede os seus dados à Shopify, a Approvefy prepara um pacote seguro que pode descarregar com sessão iniciada. Os pacotes não são enviados como anexos nem estão disponíveis em ligações públicas.",
    dsarEmptyHeading: "Ainda não há pedidos",
    dsarEmptyBody:
      "Quando a Shopify enviar um pedido de dados de cliente para esta loja, um download seguro aparecerá aqui.",
    dsarRequestTitle: "Pedido de dados de cliente",
    requestedLabel: "Pedido",
    expiresLabel: "Expira",
    downloadPackageLabel: "Descarregar pacote seguro",
    alreadyDownloadedLabel: "Já descarregado",
    statusDownloaded: "Descarregado",
    statusReady: "Pronto",
    statusNotified: "Notificado",
    statusUnknown: "Desconhecido",
  },
};

export function getSettingsLegalUiStrings(lang: string): SettingsLegalUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code] || {}) };
}
