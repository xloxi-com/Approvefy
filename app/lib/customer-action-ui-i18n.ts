import { normalizeLangCode } from "./languages";

export type CustomerActionErrorKey =
  | "missingIdOrShop"
  | "customerNotFound"
  | "invalidMethod"
  | "invalidIntent"
  | "loadDetailsFailed"
  | "saveDetailsFailed"
  | "rejectionEmailDisabled"
  | "approvalEmailDisabled"
  | "couldNotSendRejection"
  | "couldNotSendApproval"
  | "resendRequiresUpgrade"
  | "grantSyncFailed"
  | "grantSyncPending"
  | "grantSyncAlready"
  | "companyApprovalVerified"
  | "companyAssociationVerified"
  | "approvalRetryFailed"
  | "companyAssociationFailed"
  | "revokeSuccess"
  | "revokeFailed"
  | "verifyApprovalFailed"
  | "rejectRevokeFailed"
  | "registrationIdRequired";

export type CustomerActionUiStrings = Record<CustomerActionErrorKey, string>;

const EN: CustomerActionUiStrings = {
  missingIdOrShop: "Missing id or shop",
  customerNotFound: "Customer not found",
  invalidMethod: "Invalid method",
  invalidIntent: "Invalid intent",
  loadDetailsFailed: "Failed to load customer details. Please try again later.",
  saveDetailsFailed: "Failed to save customer details. Please try again later.",
  rejectionEmailDisabled: "Rejection email is disabled in Settings.",
  approvalEmailDisabled: "Approval email is disabled in Settings.",
  couldNotSendRejection: "Could not send rejection email.",
  couldNotSendApproval: "Could not send approval email.",
  resendRequiresUpgrade:
    "Resending approval emails requires Standard or Premium. Upgrade under Settings → Pricing.",
  grantSyncFailed: "Could not complete checkout grant sync.",
  grantSyncPending: "Pending checkout authorization grant synchronized and verified.",
  grantSyncAlready: "Checkout authorization grant is already synchronized.",
  companyApprovalVerified: "Company approval verified and completed.",
  companyAssociationVerified: "Company association verified and approval completed.",
  approvalRetryFailed: "Could not complete approval retry.",
  companyAssociationFailed: "Could not complete company association.",
  revokeSuccess: "Approval rejected/revoked successfully.",
  revokeFailed: "Could not revoke approval.",
  verifyApprovalFailed: "Failed to verify approval in Shopify.",
  rejectRevokeFailed: "Failed to reject or revoke customer.",
  registrationIdRequired: "Registration identifier is required to refresh verification.",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, CustomerActionUiStrings> = {
  fr:   {
    "missingIdOrShop": "Identifiant ou boutique manquant",
    "customerNotFound": "Client introuvable",
    "invalidMethod": "Méthode non valide",
    "invalidIntent": "Intent non valide",
    "loadDetailsFailed": "Impossible de charger les détails du client. Réessayez plus tard.",
    "saveDetailsFailed": "Impossible d’enregistrer les détails du client. Réessayez plus tard.",
    "rejectionEmailDisabled": "L’e-mail de refus est désactivé dans les paramètres.",
    "approvalEmailDisabled": "L’e-mail d’approbation est désactivé dans les paramètres.",
    "couldNotSendRejection": "Impossible d’envoyer l’e-mail de refus.",
    "couldNotSendApproval": "Impossible d’envoyer l’e-mail d’approbation.",
    "resendRequiresUpgrade": "Le renvoi des e-mails d’approbation nécessite Standard ou Premium. Mettez à niveau dans Paramètres → Tarifs.",
    "grantSyncFailed": "Impossible de terminer la synchronisation du droit de paiement.",
    "grantSyncPending": "Autorisation de paiement en attente synchronisée et vérifiée.",
    "grantSyncAlready": "L’autorisation de paiement est déjà synchronisée.",
    "companyApprovalVerified": "Approbation de l’entreprise vérifiée et terminée.",
    "companyAssociationVerified": "Association d’entreprise vérifiée et approbation terminée.",
    "approvalRetryFailed": "Impossible de terminer la nouvelle tentative d’approbation.",
    "companyAssociationFailed": "Impossible de terminer l’association d’entreprise.",
    "revokeSuccess": "Approbation refusée/révoquée avec succès.",
    "revokeFailed": "Impossible de révoquer l’approbation.",
    "verifyApprovalFailed": "Échec de la vérification de l’approbation dans Shopify.",
    "rejectRevokeFailed": "Échec du refus ou de la révocation du client.",
    "registrationIdRequired": "L’identifiant d’inscription est requis pour actualiser la vérification."
  },
  de:   {
    "missingIdOrShop": "ID oder Shop fehlt",
    "customerNotFound": "Kunde nicht gefunden",
    "invalidMethod": "Ungültige Methode",
    "invalidIntent": "Ungültiger Intent",
    "loadDetailsFailed": "Kundendetails konnten nicht geladen werden. Bitte später erneut versuchen.",
    "saveDetailsFailed": "Kundendetails konnten nicht gespeichert werden. Bitte später erneut versuchen.",
    "rejectionEmailDisabled": "Ablehnungs-E-Mail ist in den Einstellungen deaktiviert.",
    "approvalEmailDisabled": "Freigabe-E-Mail ist in den Einstellungen deaktiviert.",
    "couldNotSendRejection": "Ablehnungs-E-Mail konnte nicht gesendet werden.",
    "couldNotSendApproval": "Freigabe-E-Mail konnte nicht gesendet werden.",
    "resendRequiresUpgrade": "Erneutes Senden von Freigabe-E-Mails erfordert Standard oder Premium. Upgrade unter Einstellungen → Preise.",
    "grantSyncFailed": "Checkout-Berechtigungssynchronisierung konnte nicht abgeschlossen werden.",
    "grantSyncPending": "Ausstehende Checkout-Autorisierung synchronisiert und verifiziert.",
    "grantSyncAlready": "Checkout-Autorisierung ist bereits synchronisiert.",
    "companyApprovalVerified": "Unternehmensfreigabe verifiziert und abgeschlossen.",
    "companyAssociationVerified": "Unternehmenszuordnung verifiziert und Freigabe abgeschlossen.",
    "approvalRetryFailed": "Freigabe-Wiederholung konnte nicht abgeschlossen werden.",
    "companyAssociationFailed": "Unternehmenszuordnung konnte nicht abgeschlossen werden.",
    "revokeSuccess": "Freigabe erfolgreich abgelehnt/widerrufen.",
    "revokeFailed": "Freigabe konnte nicht widerrufen werden.",
    "verifyApprovalFailed": "Freigabe in Shopify konnte nicht verifiziert werden.",
    "rejectRevokeFailed": "Kunde konnte nicht abgelehnt oder widerrufen werden.",
    "registrationIdRequired": "Registrierungs-ID ist erforderlich, um die Verifizierung zu aktualisieren."
  },
  es:   {
    "missingIdOrShop": "Falta el id o la tienda",
    "customerNotFound": "Cliente no encontrado",
    "invalidMethod": "Método no válido",
    "invalidIntent": "Intent no válido",
    "loadDetailsFailed": "No se pudieron cargar los detalles del cliente. Inténtelo más tarde.",
    "saveDetailsFailed": "No se pudieron guardar los detalles del cliente. Inténtelo más tarde.",
    "rejectionEmailDisabled": "El correo de rechazo está desactivado en Ajustes.",
    "approvalEmailDisabled": "El correo de aprobación está desactivado en Ajustes.",
    "couldNotSendRejection": "No se pudo enviar el correo de rechazo.",
    "couldNotSendApproval": "No se pudo enviar el correo de aprobación.",
    "resendRequiresUpgrade": "Reenviar correos de aprobación requiere Standard o Premium. Actualice en Ajustes → Precios.",
    "grantSyncFailed": "No se pudo completar la sincronización del permiso de pago.",
    "grantSyncPending": "Autorización de pago pendiente sincronizada y verificada.",
    "grantSyncAlready": "La autorización de pago ya está sincronizada.",
    "companyApprovalVerified": "Aprobación de empresa verificada y completada.",
    "companyAssociationVerified": "Asociación de empresa verificada y aprobación completada.",
    "approvalRetryFailed": "No se pudo completar el reintento de aprobación.",
    "companyAssociationFailed": "No se pudo completar la asociación de empresa.",
    "revokeSuccess": "Aprobación rechazada/revocada correctamente.",
    "revokeFailed": "No se pudo revocar la aprobación.",
    "verifyApprovalFailed": "Error al verificar la aprobación en Shopify.",
    "rejectRevokeFailed": "Error al rechazar o revocar al cliente.",
    "registrationIdRequired": "Se requiere el identificador de registro para actualizar la verificación."
  },
  it:   {
    "missingIdOrShop": "ID o negozio mancante",
    "customerNotFound": "Cliente non trovato",
    "invalidMethod": "Metodo non valido",
    "invalidIntent": "Intent non valido",
    "loadDetailsFailed": "Impossibile caricare i dettagli del cliente. Riprova più tardi.",
    "saveDetailsFailed": "Impossibile salvare i dettagli del cliente. Riprova più tardi.",
    "rejectionEmailDisabled": "L’email di rifiuto è disattivata nelle impostazioni.",
    "approvalEmailDisabled": "L’email di approvazione è disattivata nelle impostazioni.",
    "couldNotSendRejection": "Impossibile inviare l’email di rifiuto.",
    "couldNotSendApproval": "Impossibile inviare l’email di approvazione.",
    "resendRequiresUpgrade": "Il reinvio delle email di approvazione richiede Standard o Premium. Aggiorna in Impostazioni → Prezzi.",
    "grantSyncFailed": "Impossibile completare la sincronizzazione del permesso di checkout.",
    "grantSyncPending": "Autorizzazione di checkout in sospeso sincronizzata e verificata.",
    "grantSyncAlready": "L’autorizzazione di checkout è già sincronizzata.",
    "companyApprovalVerified": "Approvazione azienda verificata e completata.",
    "companyAssociationVerified": "Associazione azienda verificata e approvazione completata.",
    "approvalRetryFailed": "Impossibile completare il nuovo tentativo di approvazione.",
    "companyAssociationFailed": "Impossibile completare l’associazione azienda.",
    "revokeSuccess": "Approvazione rifiutata/revocata con successo.",
    "revokeFailed": "Impossibile revocare l’approvazione.",
    "verifyApprovalFailed": "Verifica approvazione in Shopify non riuscita.",
    "rejectRevokeFailed": "Rifiuto o revoca cliente non riuscita.",
    "registrationIdRequired": "È richiesto l’ID registrazione per aggiornare la verifica."
  },
  nl:   {
    "missingIdOrShop": "Id of winkel ontbreekt",
    "customerNotFound": "Klant niet gevonden",
    "invalidMethod": "Ongeldige methode",
    "invalidIntent": "Ongeldige intent",
    "loadDetailsFailed": "Klantgegevens laden mislukt. Probeer het later opnieuw.",
    "saveDetailsFailed": "Klantgegevens opslaan mislukt. Probeer het later opnieuw.",
    "rejectionEmailDisabled": "Afwijzings-e-mail is uitgeschakeld in Instellingen.",
    "approvalEmailDisabled": "Goedkeurings-e-mail is uitgeschakeld in Instellingen.",
    "couldNotSendRejection": "Afwijzings-e-mail kon niet worden verzonden.",
    "couldNotSendApproval": "Goedkeurings-e-mail kon niet worden verzonden.",
    "resendRequiresUpgrade": "Opnieuw verzenden van goedkeuringsmails vereist Standard of Premium. Upgrade via Instellingen → Prijzen.",
    "grantSyncFailed": "Synchronisatie van checkout-rechten kon niet worden voltooid.",
    "grantSyncPending": "Openstaande checkout-autorisatie gesynchroniseerd en geverifieerd.",
    "grantSyncAlready": "Checkout-autorisatie is al gesynchroniseerd.",
    "companyApprovalVerified": "Bedrijfsgoedkeuring geverifieerd en voltooid.",
    "companyAssociationVerified": "Bedrijfskoppeling geverifieerd en goedkeuring voltooid.",
    "approvalRetryFailed": "Goedkeuringspoging kon niet worden voltooid.",
    "companyAssociationFailed": "Bedrijfskoppeling kon niet worden voltooid.",
    "revokeSuccess": "Goedkeuring succesvol afgewezen/ingetrokken.",
    "revokeFailed": "Goedkeuring kon niet worden ingetrokken.",
    "verifyApprovalFailed": "Goedkeuring verifiëren in Shopify mislukt.",
    "rejectRevokeFailed": "Klant afwijzen of intrekken mislukt.",
    "registrationIdRequired": "Registratie-ID is vereist om verificatie te vernieuwen."
  },
  pl:   {
    "missingIdOrShop": "Brak identyfikatora lub sklepu",
    "customerNotFound": "Nie znaleziono klienta",
    "invalidMethod": "Nieprawidłowa metoda",
    "invalidIntent": "Nieprawidłowy intent",
    "loadDetailsFailed": "Nie udało się wczytać danych klienta. Spróbuj ponownie później.",
    "saveDetailsFailed": "Nie udało się zapisać danych klienta. Spróbuj ponownie później.",
    "rejectionEmailDisabled": "E-mail odrzucenia jest wyłączony w Ustawieniach.",
    "approvalEmailDisabled": "E-mail zatwierdzenia jest wyłączony w Ustawieniach.",
    "couldNotSendRejection": "Nie można wysłać e-maila odrzucenia.",
    "couldNotSendApproval": "Nie można wysłać e-maila zatwierdzenia.",
    "resendRequiresUpgrade": "Ponowne wysyłanie e-maili zatwierdzenia wymaga Standard lub Premium. Ulepsz w Ustawienia → Cennik.",
    "grantSyncFailed": "Nie udało się zsynchronizować uprawnień checkout.",
    "grantSyncPending": "Oczekująca autoryzacja checkout zsynchronizowana i zweryfikowana.",
    "grantSyncAlready": "Autoryzacja checkout jest już zsynchronizowana.",
    "companyApprovalVerified": "Zatwierdzenie firmy zweryfikowane i zakończone.",
    "companyAssociationVerified": "Powiązanie firmy zweryfikowane i zatwierdzenie zakończone.",
    "approvalRetryFailed": "Nie udało się ponowić zatwierdzenia.",
    "companyAssociationFailed": "Nie udało się zakończyć powiązania firmy.",
    "revokeSuccess": "Zatwierdzenie odrzucone/cofnięte pomyślnie.",
    "revokeFailed": "Nie można cofnąć zatwierdzenia.",
    "verifyApprovalFailed": "Nie udało się zweryfikować zatwierdzenia w Shopify.",
    "rejectRevokeFailed": "Nie udało się odrzucić lub cofnąć klienta.",
    "registrationIdRequired": "Identyfikator rejestracji jest wymagany do odświeżenia weryfikacji."
  },
  pt:   {
    "missingIdOrShop": "Falta id ou loja",
    "customerNotFound": "Cliente não encontrado",
    "invalidMethod": "Método inválido",
    "invalidIntent": "Intent inválido",
    "loadDetailsFailed": "Não foi possível carregar os detalhes do cliente. Tente mais tarde.",
    "saveDetailsFailed": "Não foi possível guardar os detalhes do cliente. Tente mais tarde.",
    "rejectionEmailDisabled": "O e-mail de rejeição está desativado nas Definições.",
    "approvalEmailDisabled": "O e-mail de aprovação está desativado nas Definições.",
    "couldNotSendRejection": "Não foi possível enviar o e-mail de rejeição.",
    "couldNotSendApproval": "Não foi possível enviar o e-mail de aprovação.",
    "resendRequiresUpgrade": "Reenviar e-mails de aprovação requer Standard ou Premium. Atualize em Definições → Preços.",
    "grantSyncFailed": "Não foi possível concluir a sincronização da permissão de checkout.",
    "grantSyncPending": "Autorização de checkout pendente sincronizada e verificada.",
    "grantSyncAlready": "A autorização de checkout já está sincronizada.",
    "companyApprovalVerified": "Aprovação da empresa verificada e concluída.",
    "companyAssociationVerified": "Associação da empresa verificada e aprovação concluída.",
    "approvalRetryFailed": "Não foi possível concluir a nova tentativa de aprovação.",
    "companyAssociationFailed": "Não foi possível concluir a associação da empresa.",
    "revokeSuccess": "Aprovação rejeitada/revogada com sucesso.",
    "revokeFailed": "Não foi possível revogar a aprovação.",
    "verifyApprovalFailed": "Falha ao verificar a aprovação no Shopify.",
    "rejectRevokeFailed": "Falha ao rejeitar ou revogar o cliente.",
    "registrationIdRequired": "O identificador de registo é necessário para atualizar a verificação."
  }
};

export function getCustomerActionUiStrings(lang: string): CustomerActionUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}

export type CustomerActionNoticeKey =
  | "grantSyncPending"
  | "grantSyncAlready"
  | "companyApprovalVerified"
  | "companyAssociationVerified"
  | "revokeSuccess";

const NOTICE_KEYS: CustomerActionNoticeKey[] = [
  "grantSyncPending",
  "grantSyncAlready",
  "companyApprovalVerified",
  "companyAssociationVerified",
  "revokeSuccess",
];

export function resolveCustomerActionMessage(
  lang: string,
  payload: {
    errorKey?: CustomerActionErrorKey;
    noticeKey?: CustomerActionNoticeKey;
    error?: string | null;
    notice?: string | null;
  },
): string | null {
  const ui = getCustomerActionUiStrings(lang);
  if (payload.errorKey && payload.errorKey in ui) return ui[payload.errorKey];
  if (payload.noticeKey && NOTICE_KEYS.includes(payload.noticeKey))
    return ui[payload.noticeKey];
  if (payload.notice) return payload.notice;
  if (payload.error) return payload.error;
  return null;
}

/** Map legacy English server strings to error keys (application-controlled). */
export function customerActionErrorKeyFromEnglish(
  message: string | null | undefined,
): CustomerActionErrorKey | undefined {
  if (!message) return undefined;
  const m = message.trim();
  const entries: [string, CustomerActionErrorKey][] = [
    ["Missing id or shop", "missingIdOrShop"],
    ["Customer not found", "customerNotFound"],
    ["Invalid method", "invalidMethod"],
    ["Invalid intent", "invalidIntent"],
    [
      "Failed to load customer details. Please try again later.",
      "loadDetailsFailed",
    ],
    [
      "Failed to save customer details. Please try again later.",
      "saveDetailsFailed",
    ],
    ["Rejection email is disabled in Settings.", "rejectionEmailDisabled"],
    ["Approval email is disabled in Settings.", "approvalEmailDisabled"],
    ["Could not send rejection email.", "couldNotSendRejection"],
    ["Could not send approval email.", "couldNotSendApproval"],
    [
      "Resending approval emails requires Standard or Premium. Upgrade under Settings → Pricing.",
      "resendRequiresUpgrade",
    ],
    ["Could not complete checkout grant sync.", "grantSyncFailed"],
    ["Could not revoke approval.", "revokeFailed"],
  ];
  for (const [en, key] of entries) {
    if (m === en) return key;
  }
  return undefined;
}