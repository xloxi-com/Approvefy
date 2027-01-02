/**
 * Admin copy for on-demand Shopify permissions, plan compatibility, and the
 * customer account menu. Follows the merchant's Admin language.
 */
import { normalizeLangCode } from "./languages";

const EN = {
  grantLabel: "Grant permissions",
  granted: "Permissions granted.",
  declined: "Permissions were not granted. Nothing was changed.",
  unavailable: "These permissions can't be requested in this app version yet.",
  failed: "Could not request permissions. Try again.",
  checkoutPermissionBody:
    "Approvefy needs permission to manage Shopify checkout rules before it can turn on protection.",
  approvefyPlanLabel: "Approvefy plan",
  approvefyPlanIncluded: "Included",
  approvefyPlanLocked: "Checkout Protection isn't included in your Approvefy plan.",
  compatibilitySupported: "Supported on your Shopify plan",
  compatibilityRequiresPlus: "Requires a Shopify Plus plan",
  compatibilityUnknown: "Could not check your Shopify plan",
  statusUnsupported: "Not supported",
  statusUnverified: "Could not check checkout protection with Shopify. Refresh the status to try again.",
  statusNeedsPermission: "Checkout protection is set up, but Approvefy can't access it on Shopify.",
  navigationPermissionBody:
    "Grant Approvefy permission to manage your navigation menus, or add the link yourself with manual setup.",
  navigationUnsupported:
    "Shopify's customer account menu works only with New Customer Accounts. Use the Header Register app block or add the link to your main menu.",
};

export type FeaturePermissionsUiStrings = typeof EN;

const BY_LANG: Record<string, FeaturePermissionsUiStrings> = {
  fr: {
    grantLabel: "Accorder les autorisations",
    granted: "Autorisations accordées.",
    declined: "Les autorisations n’ont pas été accordées. Aucune modification n’a été effectuée.",
    unavailable: "Ces autorisations ne peuvent pas encore être demandées dans cette version de l’app.",
    failed: "Impossible de demander les autorisations. Réessayez.",
    checkoutPermissionBody:
      "Approvefy a besoin de l’autorisation de gérer les règles de paiement Shopify pour activer la protection.",
    approvefyPlanLabel: "Forfait Approvefy",
    approvefyPlanIncluded: "Inclus",
    approvefyPlanLocked: "La protection du paiement n’est pas incluse dans votre forfait Approvefy.",
    compatibilitySupported: "Compatible avec votre forfait Shopify",
    compatibilityRequiresPlus: "Nécessite un forfait Shopify Plus",
    compatibilityUnknown: "Impossible de vérifier votre forfait Shopify",
    statusUnsupported: "Non pris en charge",
    statusUnverified: "Impossible de vérifier la protection du paiement auprès de Shopify. Actualisez le statut pour réessayer.",
    statusNeedsPermission: "La protection du paiement est configurée, mais Approvefy n’y a pas accès sur Shopify.",
    navigationPermissionBody:
      "Autorisez Approvefy à gérer vos menus de navigation, ou ajoutez le lien vous-même avec la configuration manuelle.",
    navigationUnsupported:
      "Le menu de compte client Shopify fonctionne uniquement avec les nouveaux comptes client. Utilisez le bloc d’app Header Register ou ajoutez le lien à votre menu principal.",
  },
  de: {
    grantLabel: "Berechtigungen erteilen",
    granted: "Berechtigungen erteilt.",
    declined: "Die Berechtigungen wurden nicht erteilt. Es wurde nichts geändert.",
    unavailable: "Diese Berechtigungen können in dieser App-Version noch nicht angefordert werden.",
    failed: "Berechtigungen konnten nicht angefordert werden. Versuchen Sie es erneut.",
    checkoutPermissionBody:
      "Approvefy benötigt die Berechtigung, Shopify-Checkout-Regeln zu verwalten, bevor der Schutz aktiviert werden kann.",
    approvefyPlanLabel: "Approvefy-Plan",
    approvefyPlanIncluded: "Enthalten",
    approvefyPlanLocked: "Der Checkout-Schutz ist in Ihrem Approvefy-Plan nicht enthalten.",
    compatibilitySupported: "Von Ihrem Shopify-Plan unterstützt",
    compatibilityRequiresPlus: "Erfordert einen Shopify Plus-Plan",
    compatibilityUnknown: "Ihr Shopify-Plan konnte nicht geprüft werden",
    statusUnsupported: "Nicht unterstützt",
    statusUnverified: "Der Checkout-Schutz konnte bei Shopify nicht geprüft werden. Aktualisieren Sie den Status.",
    statusNeedsPermission: "Der Checkout-Schutz ist eingerichtet, aber Approvefy hat bei Shopify keinen Zugriff darauf.",
    navigationPermissionBody:
      "Erlauben Sie Approvefy, Ihre Navigationsmenüs zu verwalten, oder fügen Sie den Link manuell hinzu.",
    navigationUnsupported:
      "Das Kundenkontomenü von Shopify funktioniert nur mit neuen Kundenkonten. Verwenden Sie den App-Block Header Register oder fügen Sie den Link Ihrem Hauptmenü hinzu.",
  },
  es: {
    grantLabel: "Conceder permisos",
    granted: "Permisos concedidos.",
    declined: "No se concedieron los permisos. No se realizó ningún cambio.",
    unavailable: "Estos permisos aún no se pueden solicitar en esta versión de la app.",
    failed: "No se pudieron solicitar los permisos. Inténtalo de nuevo.",
    checkoutPermissionBody:
      "Approvefy necesita permiso para gestionar las reglas de pago de Shopify antes de activar la protección.",
    approvefyPlanLabel: "Plan de Approvefy",
    approvefyPlanIncluded: "Incluido",
    approvefyPlanLocked: "La protección del pago no está incluida en tu plan de Approvefy.",
    compatibilitySupported: "Compatible con tu plan de Shopify",
    compatibilityRequiresPlus: "Requiere un plan Shopify Plus",
    compatibilityUnknown: "No se pudo comprobar tu plan de Shopify",
    statusUnsupported: "No compatible",
    statusUnverified: "No se pudo comprobar la protección del pago con Shopify. Actualiza el estado para reintentarlo.",
    statusNeedsPermission: "La protección del pago está configurada, pero Approvefy no puede acceder a ella en Shopify.",
    navigationPermissionBody:
      "Concede a Approvefy permiso para gestionar tus menús de navegación o añade el enlace manualmente.",
    navigationUnsupported:
      "El menú de cuenta de cliente de Shopify solo funciona con las nuevas cuentas de cliente. Usa el bloque de app Header Register o añade el enlace a tu menú principal.",
  },
  it: {
    grantLabel: "Concedi autorizzazioni",
    granted: "Autorizzazioni concesse.",
    declined: "Le autorizzazioni non sono state concesse. Non è stata apportata alcuna modifica.",
    unavailable: "Queste autorizzazioni non possono ancora essere richieste in questa versione dell’app.",
    failed: "Impossibile richiedere le autorizzazioni. Riprova.",
    checkoutPermissionBody:
      "Approvefy ha bisogno dell’autorizzazione a gestire le regole di checkout di Shopify prima di attivare la protezione.",
    approvefyPlanLabel: "Piano Approvefy",
    approvefyPlanIncluded: "Incluso",
    approvefyPlanLocked: "La protezione del checkout non è inclusa nel tuo piano Approvefy.",
    compatibilitySupported: "Supportata dal tuo piano Shopify",
    compatibilityRequiresPlus: "Richiede un piano Shopify Plus",
    compatibilityUnknown: "Impossibile verificare il tuo piano Shopify",
    statusUnsupported: "Non supportato",
    statusUnverified: "Impossibile verificare la protezione del checkout con Shopify. Aggiorna lo stato per riprovare.",
    statusNeedsPermission: "La protezione del checkout è configurata, ma Approvefy non può accedervi su Shopify.",
    navigationPermissionBody:
      "Autorizza Approvefy a gestire i tuoi menu di navigazione oppure aggiungi il link manualmente.",
    navigationUnsupported:
      "Il menu dell’account cliente di Shopify funziona solo con i nuovi account cliente. Usa il blocco app Header Register o aggiungi il link al menu principale.",
  },
  nl: {
    grantLabel: "Machtigingen verlenen",
    granted: "Machtigingen verleend.",
    declined: "De machtigingen zijn niet verleend. Er is niets gewijzigd.",
    unavailable: "Deze machtigingen kunnen in deze app-versie nog niet worden aangevraagd.",
    failed: "Machtigingen konden niet worden aangevraagd. Probeer het opnieuw.",
    checkoutPermissionBody:
      "Approvefy heeft toestemming nodig om Shopify-checkoutregels te beheren voordat de bescherming kan worden ingeschakeld.",
    approvefyPlanLabel: "Approvefy-abonnement",
    approvefyPlanIncluded: "Inbegrepen",
    approvefyPlanLocked: "Checkoutbescherming is niet inbegrepen in je Approvefy-abonnement.",
    compatibilitySupported: "Ondersteund door je Shopify-abonnement",
    compatibilityRequiresPlus: "Vereist een Shopify Plus-abonnement",
    compatibilityUnknown: "Je Shopify-abonnement kon niet worden gecontroleerd",
    statusUnsupported: "Niet ondersteund",
    statusUnverified: "Checkoutbescherming kon niet bij Shopify worden gecontroleerd. Vernieuw de status om het opnieuw te proberen.",
    statusNeedsPermission: "Checkoutbescherming is ingesteld, maar Approvefy heeft er geen toegang toe in Shopify.",
    navigationPermissionBody:
      "Geef Approvefy toestemming om je navigatiemenu’s te beheren of voeg de link handmatig toe.",
    navigationUnsupported:
      "Het klantaccountmenu van Shopify werkt alleen met nieuwe klantaccounts. Gebruik het app-blok Header Register of voeg de link toe aan je hoofdmenu.",
  },
  pl: {
    grantLabel: "Przyznaj uprawnienia",
    granted: "Uprawnienia przyznane.",
    declined: "Uprawnienia nie zostały przyznane. Nic nie zmieniono.",
    unavailable: "W tej wersji aplikacji nie można jeszcze poprosić o te uprawnienia.",
    failed: "Nie udało się poprosić o uprawnienia. Spróbuj ponownie.",
    checkoutPermissionBody:
      "Approvefy potrzebuje uprawnień do zarządzania regułami kasy Shopify, aby włączyć ochronę.",
    approvefyPlanLabel: "Plan Approvefy",
    approvefyPlanIncluded: "W cenie",
    approvefyPlanLocked: "Ochrona kasy nie jest dostępna w Twoim planie Approvefy.",
    compatibilitySupported: "Obsługiwane w Twoim planie Shopify",
    compatibilityRequiresPlus: "Wymaga planu Shopify Plus",
    compatibilityUnknown: "Nie udało się sprawdzić Twojego planu Shopify",
    statusUnsupported: "Nieobsługiwane",
    statusUnverified: "Nie udało się sprawdzić ochrony kasy w Shopify. Odśwież status, aby spróbować ponownie.",
    statusNeedsPermission: "Ochrona kasy jest skonfigurowana, ale Approvefy nie ma do niej dostępu w Shopify.",
    navigationPermissionBody:
      "Zezwól Approvefy na zarządzanie menu nawigacji albo dodaj link ręcznie.",
    navigationUnsupported:
      "Menu konta klienta Shopify działa tylko z nowymi kontami klientów. Użyj bloku aplikacji Header Register lub dodaj link do menu głównego.",
  },
  pt: {
    grantLabel: "Conceder permissões",
    granted: "Permissões concedidas.",
    declined: "As permissões não foram concedidas. Nada foi alterado.",
    unavailable: "Estas permissões ainda não podem ser solicitadas nesta versão da app.",
    failed: "Não foi possível solicitar as permissões. Tente novamente.",
    checkoutPermissionBody:
      "A Approvefy precisa de permissão para gerir as regras de checkout da Shopify antes de ativar a proteção.",
    approvefyPlanLabel: "Plano Approvefy",
    approvefyPlanIncluded: "Incluído",
    approvefyPlanLocked: "A proteção de checkout não está incluída no seu plano Approvefy.",
    compatibilitySupported: "Compatível com o seu plano Shopify",
    compatibilityRequiresPlus: "Requer um plano Shopify Plus",
    compatibilityUnknown: "Não foi possível verificar o seu plano Shopify",
    statusUnsupported: "Não suportado",
    statusUnverified: "Não foi possível verificar a proteção de checkout na Shopify. Atualize o estado para tentar novamente.",
    statusNeedsPermission: "A proteção de checkout está configurada, mas a Approvefy não lhe consegue aceder na Shopify.",
    navigationPermissionBody:
      "Conceda à Approvefy permissão para gerir os seus menus de navegação ou adicione a ligação manualmente.",
    navigationUnsupported:
      "O menu da conta de cliente da Shopify só funciona com as novas contas de cliente. Use o bloco de app Header Register ou adicione a ligação ao menu principal.",
  },
};

export function getFeaturePermissionsUiStrings(lang: string): FeaturePermissionsUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return BY_LANG[code] || BY_LANG[code.split("-")[0]] || EN;
}
