/**
 * Admin copy for B2B catalog and market assignment on Customer Details.
 * Follows the merchant's Admin language.
 */
import { normalizeLangCode } from "./languages";

export type B2bCatalogUiStrings = {
  heading: string;
  planLabel: string;
  b2bCapabilityLabel: string;
  b2bAvailable: string;
  b2bUnavailable: string;
  assignmentMethod: string;
  methodNone: string;
  methodMarket: string;
  methodDirect: string;
  marketSelector: string;
  catalogSelector: string;
  inheritedCatalogs: string;
  noInheritedCatalogs: string;
  useAsDefault: string;
  infoLabel: string;
  infoHeading: string;
  syncStatus: string;
  statusNotConfigured: string;
  statusPending: string;
  statusSynchronized: string;
  statusFailed: string;
  statusManual: string;
  statusSkipped: string;
  retrySync: string;
  addressWarning: string;
  volumePricingNote: string;
  directUnsupported: string;
  manualSetup: string;
  nativePricingNote: string;
  loadingOptions: string;
  optionsFailed: string;
  missingMarket: string;
  missingCatalog: string;
};

const EN: B2bCatalogUiStrings = {
  heading: "B2B Catalog & Market",
  planLabel: "Shopify plan",
  b2bCapabilityLabel: "B2B capability",
  b2bAvailable: "Available",
  b2bUnavailable: "Not available on this store",
  assignmentMethod: "Assignment method",
  methodNone: "Do not assign",
  methodMarket: "Inherit from B2B market",
  methodDirect: "Assign catalog directly",
  marketSelector: "B2B Market",
  catalogSelector: "Direct catalog",
  inheritedCatalogs: "Inherited catalogs",
  noInheritedCatalogs: "No catalogs are attached to this market.",
  useAsDefault: "Set as default for future approvals",
  infoLabel: "Catalog assignment details",
  infoHeading: "How catalog assignment works",
  syncStatus: "Catalog synchronization",
  statusNotConfigured: "Not configured",
  statusPending: "Pending",
  statusSynchronized: "Synchronized",
  statusFailed: "Failed",
  statusManual: "Manual Shopify setup required",
  statusSkipped: "Not assigned",
  retrySync: "Retry synchronization",
  addressWarning:
    "This market needs a company location country. Add the registration address, then retry. Approvefy will not invent shipping or billing addresses.",
  volumePricingNote:
    "A synchronized catalog means Shopify has the catalog context. Volume pricing on the storefront still depends on the buyer shopping for this company location.",
  directUnsupported:
    "This Shopify plan does not support assigning catalogs directly to company locations. Use a B2B market catalog instead.",
  manualSetup:
    "Open Shopify admin, add this company location to the selected B2B market, then retry synchronization. Approvefy will not change shared market conditions.",
  nativePricingNote:
    "Pricing, quantity rules, and volume price breaks come from the Shopify catalog. Approvefy does not override storefront prices.",
  loadingOptions: "Loading markets and catalogs…",
  optionsFailed: "Could not load Shopify markets or catalogs. Retry after refreshing this page.",
  missingMarket: "Select a B2B market.",
  missingCatalog: "Select a catalog.",
};

const FR: B2bCatalogUiStrings = {
  heading: "Catalogue et marché B2B",
  planLabel: "Forfait Shopify",
  b2bCapabilityLabel: "Capacité B2B",
  b2bAvailable: "Disponible",
  b2bUnavailable: "Indisponible sur cette boutique",
  assignmentMethod: "Méthode d’affectation",
  methodNone: "Ne pas affecter",
  methodMarket: "Hériter du marché B2B",
  methodDirect: "Affecter le catalogue directement",
  marketSelector: "Marché B2B",
  catalogSelector: "Catalogue direct",
  inheritedCatalogs: "Catalogues hérités",
  noInheritedCatalogs: "Aucun catalogue n’est associé à ce marché.",
  useAsDefault: "Définir par défaut pour les prochaines approbations",
  infoLabel: "Détails de l’affectation du catalogue",
  infoHeading: "Fonctionnement de l’affectation du catalogue",
  syncStatus: "Synchronisation du catalogue",
  statusNotConfigured: "Non configuré",
  statusPending: "En attente",
  statusSynchronized: "Synchronisé",
  statusFailed: "Échec",
  statusManual: "Configuration Shopify manuelle requise",
  statusSkipped: "Non affecté",
  retrySync: "Réessayer la synchronisation",
  addressWarning:
    "Ce marché nécessite le pays de l’emplacement de l’entreprise. Ajoutez l’adresse d’inscription, puis réessayez. Approvefy n’inventera pas d’adresses de livraison ou de facturation.",
  volumePricingNote:
    "Un catalogue synchronisé signifie que Shopify dispose du contexte catalogue. Les tarifs dégressifs en boutique dépendent encore de l’achat pour cet emplacement d’entreprise.",
  directUnsupported:
    "Ce forfait Shopify ne permet pas d’affecter des catalogues directement aux emplacements d’entreprise. Utilisez plutôt un catalogue de marché B2B.",
  manualSetup:
    "Ouvrez l’admin Shopify, ajoutez cet emplacement d’entreprise au marché B2B sélectionné, puis réessayez la synchronisation. Approvefy ne modifiera pas les conditions de marché partagées.",
  nativePricingNote:
    "Les prix, règles de quantité et paliers de volume proviennent du catalogue Shopify. Approvefy ne remplace pas les prix de la boutique.",
  loadingOptions: "Chargement des marchés et catalogues…",
  optionsFailed: "Impossible de charger les marchés ou catalogues Shopify. Réessayez après actualisation.",
  missingMarket: "Sélectionnez un marché B2B.",
  missingCatalog: "Sélectionnez un catalogue.",
};

const DE: B2bCatalogUiStrings = {
  heading: "B2B-Katalog und Markt",
  planLabel: "Shopify-Tarif",
  b2bCapabilityLabel: "B2B-Funktion",
  b2bAvailable: "Verfügbar",
  b2bUnavailable: "In diesem Shop nicht verfügbar",
  assignmentMethod: "Zuweisungsmethode",
  methodNone: "Nicht zuweisen",
  methodMarket: "Vom B2B-Markt übernehmen",
  methodDirect: "Katalog direkt zuweisen",
  marketSelector: "B2B-Markt",
  catalogSelector: "Direkter Katalog",
  inheritedCatalogs: "Übernommene Kataloge",
  noInheritedCatalogs: "Diesem Markt sind keine Kataloge zugeordnet.",
  useAsDefault: "Als Standard für künftige Freigaben festlegen",
  infoLabel: "Details zur Katalogzuweisung",
  infoHeading: "So funktioniert die Katalogzuweisung",
  syncStatus: "Katalogsynchronisierung",
  statusNotConfigured: "Nicht konfiguriert",
  statusPending: "Ausstehend",
  statusSynchronized: "Synchronisiert",
  statusFailed: "Fehlgeschlagen",
  statusManual: "Manuelle Shopify-Einrichtung erforderlich",
  statusSkipped: "Nicht zugewiesen",
  retrySync: "Synchronisierung erneut versuchen",
  addressWarning:
    "Dieser Markt benötigt das Land des Unternehmensstandorts. Ergänzen Sie die Registrierungsadresse und versuchen Sie es erneut. Approvefy erfindet keine Liefer- oder Rechnungsadressen.",
  volumePricingNote:
    "Ein synchronisierter Katalog bedeutet, dass Shopify den Katalogkontext hat. Mengenpreise im Storefront hängen weiter davon ab, dass der Einkauf für diesen Unternehmensstandort erfolgt.",
  directUnsupported:
    "Dieser Shopify-Tarif unterstützt keine direkte Katalogzuweisung an Unternehmensstandorte. Verwenden Sie stattdessen einen B2B-Marktkatalog.",
  manualSetup:
    "Öffnen Sie die Shopify-Administration, fügen Sie diesen Unternehmensstandort dem gewählten B2B-Markt hinzu und versuchen Sie die Synchronisierung erneut. Approvefy ändert keine gemeinsamen Marktbedingungen.",
  nativePricingNote:
    "Preise, Mengenregeln und Staffelpreise stammen aus dem Shopify-Katalog. Approvefy überschreibt keine Storefront-Preise.",
  loadingOptions: "Märkte und Kataloge werden geladen…",
  optionsFailed: "Shopify-Märkte oder Kataloge konnten nicht geladen werden. Seite aktualisieren und erneut versuchen.",
  missingMarket: "Wählen Sie einen B2B-Markt.",
  missingCatalog: "Wählen Sie einen Katalog.",
};

const ES: B2bCatalogUiStrings = {
  heading: "Catálogo y mercado B2B",
  planLabel: "Plan de Shopify",
  b2bCapabilityLabel: "Capacidad B2B",
  b2bAvailable: "Disponible",
  b2bUnavailable: "No disponible en esta tienda",
  assignmentMethod: "Método de asignación",
  methodNone: "No asignar",
  methodMarket: "Heredar del mercado B2B",
  methodDirect: "Asignar catálogo directamente",
  marketSelector: "Mercado B2B",
  catalogSelector: "Catálogo directo",
  inheritedCatalogs: "Catálogos heredados",
  noInheritedCatalogs: "Este mercado no tiene catálogos asociados.",
  useAsDefault: "Establecer como predeterminado para futuras aprobaciones",
  infoLabel: "Detalles de la asignación del catálogo",
  infoHeading: "Cómo funciona la asignación del catálogo",
  syncStatus: "Sincronización del catálogo",
  statusNotConfigured: "Sin configurar",
  statusPending: "Pendiente",
  statusSynchronized: "Sincronizado",
  statusFailed: "Error",
  statusManual: "Se requiere configuración manual en Shopify",
  statusSkipped: "Sin asignar",
  retrySync: "Reintentar sincronización",
  addressWarning:
    "Este mercado necesita el país de la ubicación de la empresa. Añada la dirección del registro y vuelva a intentarlo. Approvefy no inventará direcciones de envío ni de facturación.",
  volumePricingNote:
    "Un catálogo sincronizado significa que Shopify tiene el contexto del catálogo. Los precios por volumen en la tienda siguen dependiendo de que el comprador compre para esta ubicación de empresa.",
  directUnsupported:
    "Este plan de Shopify no permite asignar catálogos directamente a ubicaciones de empresa. Use un catálogo de mercado B2B.",
  manualSetup:
    "Abra el admin de Shopify, añada esta ubicación de empresa al mercado B2B seleccionado y reintente la sincronización. Approvefy no cambiará las condiciones de mercado compartidas.",
  nativePricingNote:
    "Los precios, las reglas de cantidad y los tramos por volumen proceden del catálogo de Shopify. Approvefy no anula los precios de la tienda.",
  loadingOptions: "Cargando mercados y catálogos…",
  optionsFailed: "No se pudieron cargar los mercados o catálogos de Shopify. Actualice la página e inténtelo de nuevo.",
  missingMarket: "Seleccione un mercado B2B.",
  missingCatalog: "Seleccione un catálogo.",
};

const IT: B2bCatalogUiStrings = {
  heading: "Catalogo e mercato B2B",
  planLabel: "Piano Shopify",
  b2bCapabilityLabel: "Funzionalità B2B",
  b2bAvailable: "Disponibile",
  b2bUnavailable: "Non disponibile in questo negozio",
  assignmentMethod: "Metodo di assegnazione",
  methodNone: "Non assegnare",
  methodMarket: "Eredita dal mercato B2B",
  methodDirect: "Assegna il catalogo direttamente",
  marketSelector: "Mercato B2B",
  catalogSelector: "Catalogo diretto",
  inheritedCatalogs: "Cataloghi ereditati",
  noInheritedCatalogs: "A questo mercato non è associato alcun catalogo.",
  useAsDefault: "Imposta come predefinito per le approvazioni future",
  infoLabel: "Dettagli dell’assegnazione del catalogo",
  infoHeading: "Come funziona l’assegnazione del catalogo",
  syncStatus: "Sincronizzazione catalogo",
  statusNotConfigured: "Non configurato",
  statusPending: "In attesa",
  statusSynchronized: "Sincronizzato",
  statusFailed: "Non riuscito",
  statusManual: "Configurazione Shopify manuale richiesta",
  statusSkipped: "Non assegnato",
  retrySync: "Riprova sincronizzazione",
  addressWarning:
    "Questo mercato richiede il paese della sede aziendale. Aggiungi l’indirizzo di registrazione e riprova. Approvefy non inventerà indirizzi di spedizione o fatturazione.",
  volumePricingNote:
    "Un catalogo sincronizzato significa che Shopify ha il contesto del catalogo. I prezzi a volume nello storefront dipendono ancora dall’acquisto per questa sede aziendale.",
  directUnsupported:
    "Questo piano Shopify non consente di assegnare cataloghi direttamente alle sedi aziendali. Usa un catalogo di mercato B2B.",
  manualSetup:
    "Apri l’admin Shopify, aggiungi questa sede aziendale al mercato B2B selezionato e riprova la sincronizzazione. Approvefy non modifica le condizioni di mercato condivise.",
  nativePricingNote:
    "Prezzi, regole di quantità e scaglioni di volume arrivano dal catalogo Shopify. Approvefy non sovrascrive i prezzi dello storefront.",
  loadingOptions: "Caricamento di mercati e cataloghi…",
  optionsFailed: "Impossibile caricare mercati o cataloghi Shopify. Aggiorna la pagina e riprova.",
  missingMarket: "Seleziona un mercato B2B.",
  missingCatalog: "Seleziona un catalogo.",
};

const NL: B2bCatalogUiStrings = {
  heading: "B2B-catalogus en markt",
  planLabel: "Shopify-abonnement",
  b2bCapabilityLabel: "B2B-mogelijkheid",
  b2bAvailable: "Beschikbaar",
  b2bUnavailable: "Niet beschikbaar in deze winkel",
  assignmentMethod: "Toewijzingsmethode",
  methodNone: "Niet toewijzen",
  methodMarket: "Overnemen van B2B-markt",
  methodDirect: "Catalogus rechtstreeks toewijzen",
  marketSelector: "B2B-markt",
  catalogSelector: "Directe catalogus",
  inheritedCatalogs: "Overgenomen catalogi",
  noInheritedCatalogs: "Aan deze markt zijn geen catalogi gekoppeld.",
  useAsDefault: "Instellen als standaard voor toekomstige goedkeuringen",
  infoLabel: "Details van catalogustoewijzing",
  infoHeading: "Hoe catalogustoewijzing werkt",
  syncStatus: "Catalogussynchronisatie",
  statusNotConfigured: "Niet geconfigureerd",
  statusPending: "In behandeling",
  statusSynchronized: "Gesynchroniseerd",
  statusFailed: "Mislukt",
  statusManual: "Handmatige Shopify-instelling vereist",
  statusSkipped: "Niet toegewezen",
  retrySync: "Synchronisatie opnieuw proberen",
  addressWarning:
    "Deze markt heeft het land van de bedrijfslocatie nodig. Voeg het registratieadres toe en probeer het opnieuw. Approvefy verzint geen verzend- of factuuradressen.",
  volumePricingNote:
    "Een gesynchroniseerde catalogus betekent dat Shopify de cataloguscontext heeft. Staffelprijzen in de storefront hangen nog af van inkopen voor deze bedrijfslocatie.",
  directUnsupported:
    "Dit Shopify-abonnement ondersteunt geen directe catalogustoewijzing aan bedrijfslocaties. Gebruik in plaats daarvan een B2B-marktcatalogus.",
  manualSetup:
    "Open Shopify-admin, voeg deze bedrijfslocatie toe aan de geselecteerde B2B-markt en probeer de synchronisatie opnieuw. Approvefy wijzigt geen gedeelde marktvoorwaarden.",
  nativePricingNote:
    "Prijzen, hoeveelheidsregels en staffelprijzen komen uit de Shopify-catalogus. Approvefy overschrijft geen storefrontprijzen.",
  loadingOptions: "Markten en catalogi laden…",
  optionsFailed: "Shopify-markten of catalogi konden niet worden geladen. Vernieuw de pagina en probeer het opnieuw.",
  missingMarket: "Selecteer een B2B-markt.",
  missingCatalog: "Selecteer een catalogus.",
};

const PL: B2bCatalogUiStrings = {
  heading: "Katalog i rynek B2B",
  planLabel: "Plan Shopify",
  b2bCapabilityLabel: "Możliwość B2B",
  b2bAvailable: "Dostępne",
  b2bUnavailable: "Niedostępne w tym sklepie",
  assignmentMethod: "Metoda przypisania",
  methodNone: "Nie przypisuj",
  methodMarket: "Dziedzicz z rynku B2B",
  methodDirect: "Przypisz katalog bezpośrednio",
  marketSelector: "Rynek B2B",
  catalogSelector: "Katalog bezpośredni",
  inheritedCatalogs: "Dziedziczone katalogi",
  noInheritedCatalogs: "Do tego rynku nie przypisano katalogów.",
  useAsDefault: "Ustaw jako domyślne dla przyszłych zatwierdzeń",
  infoLabel: "Szczegóły przypisania katalogu",
  infoHeading: "Jak działa przypisanie katalogu",
  syncStatus: "Synchronizacja katalogu",
  statusNotConfigured: "Nieskonfigurowane",
  statusPending: "Oczekujące",
  statusSynchronized: "Zsynchronizowano",
  statusFailed: "Niepowodzenie",
  statusManual: "Wymagana ręczna konfiguracja Shopify",
  statusSkipped: "Nieprzypisane",
  retrySync: "Ponów synchronizację",
  addressWarning:
    "Ten rynek wymaga kraju lokalizacji firmy. Dodaj adres z rejestracji i spróbuj ponownie. Approvefy nie utworzy fikcyjnych adresów wysyłki ani rozliczeń.",
  volumePricingNote:
    "Zsynchronizowany katalog oznacza, że Shopify ma kontekst katalogu. Ceny ilościowe w sklepie nadal zależą od zakupów dla tej lokalizacji firmy.",
  directUnsupported:
    "Ten plan Shopify nie obsługuje bezpośredniego przypisywania katalogów do lokalizacji firmy. Użyj katalogu rynku B2B.",
  manualSetup:
    "Otwórz panel Shopify, dodaj tę lokalizację firmy do wybranego rynku B2B i ponów synchronizację. Approvefy nie zmienia współdzielonych warunków rynku.",
  nativePricingNote:
    "Ceny, reguły ilości i progi ilościowe pochodzą z katalogu Shopify. Approvefy nie nadpisuje cen w sklepie.",
  loadingOptions: "Ładowanie rynków i katalogów…",
  optionsFailed: "Nie udało się wczytać rynków lub katalogów Shopify. Odśwież stronę i spróbuj ponownie.",
  missingMarket: "Wybierz rynek B2B.",
  missingCatalog: "Wybierz katalog.",
};

const PT: B2bCatalogUiStrings = {
  heading: "Catálogo e mercado B2B",
  planLabel: "Plano Shopify",
  b2bCapabilityLabel: "Capacidade B2B",
  b2bAvailable: "Disponível",
  b2bUnavailable: "Indisponível nesta loja",
  assignmentMethod: "Método de atribuição",
  methodNone: "Não atribuir",
  methodMarket: "Herdar do mercado B2B",
  methodDirect: "Atribuir catálogo diretamente",
  marketSelector: "Mercado B2B",
  catalogSelector: "Catálogo direto",
  inheritedCatalogs: "Catálogos herdados",
  noInheritedCatalogs: "Não há catálogos associados a este mercado.",
  useAsDefault: "Definir como predefinição para futuras aprovações",
  infoLabel: "Detalhes da atribuição do catálogo",
  infoHeading: "Como funciona a atribuição do catálogo",
  syncStatus: "Sincronização do catálogo",
  statusNotConfigured: "Não configurado",
  statusPending: "Pendente",
  statusSynchronized: "Sincronizado",
  statusFailed: "Falhou",
  statusManual: "É necessária configuração manual no Shopify",
  statusSkipped: "Não atribuído",
  retrySync: "Tentar sincronização novamente",
  addressWarning:
    "Este mercado precisa do país da localização da empresa. Adicione a morada do registo e tente novamente. A Approvefy não inventa moradas de envio ou faturação.",
  volumePricingNote:
    "Um catálogo sincronizado significa que o Shopify tem o contexto do catálogo. Os preços por volume na loja continuam a depender da compra para esta localização da empresa.",
  directUnsupported:
    "Este plano Shopify não permite atribuir catálogos diretamente a localizações da empresa. Use um catálogo de mercado B2B.",
  manualSetup:
    "Abra o admin Shopify, adicione esta localização da empresa ao mercado B2B selecionado e tente sincronizar novamente. A Approvefy não altera condições de mercado partilhadas.",
  nativePricingNote:
    "Os preços, regras de quantidade e escalões de volume vêm do catálogo Shopify. A Approvefy não substitui os preços da loja.",
  loadingOptions: "A carregar mercados e catálogos…",
  optionsFailed: "Não foi possível carregar mercados ou catálogos Shopify. Atualize a página e tente novamente.",
  missingMarket: "Selecione um mercado B2B.",
  missingCatalog: "Selecione um catálogo.",
};

const BY_LANG: Record<string, B2bCatalogUiStrings> = {
  en: EN,
  fr: FR,
  de: DE,
  es: ES,
  it: IT,
  nl: NL,
  pl: PL,
  pt: PT,
};

export function getB2bCatalogUiStrings(lang: string): B2bCatalogUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return BY_LANG[code] || EN;
}
