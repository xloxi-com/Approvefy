import { normalizeLangCode } from "./languages";

export type EmailDeliveryUiStrings = {
  deliveryMethodLabel: string;
  approvefyEmail: string;
  approvefyEmailDefault: string;
  approvefyEmailHelp: string;
  customSmtp: string;
  customSmtpHelp: string;
  defaultSenderLabel: string;
  replyToNote: string;
  statusReady: string;
  statusSmtpActive: string;
  statusResendDisabled: string;
  statusResendUnavailable: string;
  statusLimitReached: string;
  statusSmtpIncomplete: string;
  savedSmtpPreserved: string;
  smtpRequiredToSend: string;
};

const EN: EmailDeliveryUiStrings = {
  deliveryMethodLabel: "Email delivery method",
  approvefyEmail: "Approvefy Email",
  approvefyEmailDefault: "Default",
  approvefyEmailHelp: "No SMTP configuration required.",
  customSmtp: "Custom SMTP",
  customSmtpHelp: "Use your own business email server.",
  defaultSenderLabel: "Default sender",
  replyToNote: "Customer replies go to your store contact email when it is available.",
  statusReady: "Approvefy Email is ready.",
  statusSmtpActive: "Custom SMTP is active.",
  statusResendDisabled: "Approvefy Email is not enabled yet.",
  statusResendUnavailable: "Approvefy Email is not configured.",
  statusLimitReached: "Approvefy Email sending limit reached.",
  statusSmtpIncomplete: "Custom SMTP is selected but the server details are incomplete.",
  savedSmtpPreserved: "Saved SMTP credentials stay on file when you switch methods.",
  smtpRequiredToSend: "Choose Approvefy Email or complete Custom SMTP to send emails.",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, EmailDeliveryUiStrings> = {
  fr: {
    deliveryMethodLabel: "Mode d'envoi des e-mails",
    approvefyEmail: "E-mail Approvefy",
    approvefyEmailDefault: "Par défaut",
    approvefyEmailHelp: "Aucune configuration SMTP requise.",
    customSmtp: "SMTP personnalisé",
    customSmtpHelp: "Utilisez le serveur e-mail de votre entreprise.",
    defaultSenderLabel: "Expéditeur par défaut",
    replyToNote: "Les réponses des clients sont envoyées à l'e-mail de contact de la boutique lorsqu'il est disponible.",
    statusReady: "L'e-mail Approvefy est prêt.",
    statusSmtpActive: "Le SMTP personnalisé est actif.",
    statusResendDisabled: "L'e-mail Approvefy n'est pas encore activé.",
    statusResendUnavailable: "L'e-mail Approvefy n'est pas configuré.",
    statusLimitReached: "La limite d'envoi de l'e-mail Approvefy est atteinte.",
    statusSmtpIncomplete: "Le SMTP personnalisé est sélectionné, mais les informations du serveur sont incomplètes.",
    savedSmtpPreserved: "Les identifiants SMTP enregistrés sont conservés lorsque vous changez de mode.",
    smtpRequiredToSend: "Choisissez l'e-mail Approvefy ou complétez le SMTP personnalisé pour envoyer des e-mails.",
  },
  de: {
    deliveryMethodLabel: "E-Mail-Zustellmethode",
    approvefyEmail: "Approvefy-E-Mail",
    approvefyEmailDefault: "Standard",
    approvefyEmailHelp: "Keine SMTP-Konfiguration erforderlich.",
    customSmtp: "Eigenes SMTP",
    customSmtpHelp: "Nutzen Sie den E-Mail-Server Ihres Unternehmens.",
    defaultSenderLabel: "Standardabsender",
    replyToNote: "Kundenantworten gehen an die Kontakt-E-Mail des Shops, sofern sie verfügbar ist.",
    statusReady: "Approvefy-E-Mail ist bereit.",
    statusSmtpActive: "Eigenes SMTP ist aktiv.",
    statusResendDisabled: "Approvefy-E-Mail ist noch nicht aktiviert.",
    statusResendUnavailable: "Approvefy-E-Mail ist nicht konfiguriert.",
    statusLimitReached: "Das Sendelimit für Approvefy-E-Mail ist erreicht.",
    statusSmtpIncomplete: "Eigenes SMTP ist ausgewählt, aber die Serverdaten sind unvollständig.",
    savedSmtpPreserved: "Gespeicherte SMTP-Zugangsdaten bleiben erhalten, wenn Sie die Methode wechseln.",
    smtpRequiredToSend: "Wählen Sie Approvefy-E-Mail oder vervollständigen Sie eigenes SMTP, um E-Mails zu senden.",
  },
  es: {
    deliveryMethodLabel: "Método de envío de correo",
    approvefyEmail: "Correo de Approvefy",
    approvefyEmailDefault: "Predeterminado",
    approvefyEmailHelp: "No se requiere configuración SMTP.",
    customSmtp: "SMTP personalizado",
    customSmtpHelp: "Use el servidor de correo de su empresa.",
    defaultSenderLabel: "Remitente predeterminado",
    replyToNote: "Las respuestas de los clientes van al correo de contacto de la tienda cuando está disponible.",
    statusReady: "El correo de Approvefy está listo.",
    statusSmtpActive: "El SMTP personalizado está activo.",
    statusResendDisabled: "El correo de Approvefy aún no está habilitado.",
    statusResendUnavailable: "El correo de Approvefy no está configurado.",
    statusLimitReached: "Se alcanzó el límite de envío del correo de Approvefy.",
    statusSmtpIncomplete: "El SMTP personalizado está seleccionado, pero faltan datos del servidor.",
    savedSmtpPreserved: "Las credenciales SMTP guardadas se conservan al cambiar de método.",
    smtpRequiredToSend: "Elija el correo de Approvefy o complete el SMTP personalizado para enviar correos.",
  },
  it: {
    deliveryMethodLabel: "Metodo di invio email",
    approvefyEmail: "Email Approvefy",
    approvefyEmailDefault: "Predefinito",
    approvefyEmailHelp: "Nessuna configurazione SMTP richiesta.",
    customSmtp: "SMTP personalizzato",
    customSmtpHelp: "Usa il server email della tua attività.",
    defaultSenderLabel: "Mittente predefinito",
    replyToNote: "Le risposte dei clienti vanno all'email di contatto del negozio quando è disponibile.",
    statusReady: "L'email Approvefy è pronta.",
    statusSmtpActive: "L'SMTP personalizzato è attivo.",
    statusResendDisabled: "L'email Approvefy non è ancora attiva.",
    statusResendUnavailable: "L'email Approvefy non è configurata.",
    statusLimitReached: "È stato raggiunto il limite di invio dell'email Approvefy.",
    statusSmtpIncomplete: "L'SMTP personalizzato è selezionato, ma i dati del server sono incompleti.",
    savedSmtpPreserved: "Le credenziali SMTP salvate restano memorizzate quando cambi metodo.",
    smtpRequiredToSend: "Scegli l'email Approvefy o completa l'SMTP personalizzato per inviare email.",
  },
  nl: {
    deliveryMethodLabel: "Methode voor e-mailverzending",
    approvefyEmail: "Approvefy-e-mail",
    approvefyEmailDefault: "Standaard",
    approvefyEmailHelp: "Geen SMTP-configuratie vereist.",
    customSmtp: "Aangepaste SMTP",
    customSmtpHelp: "Gebruik de e-mailserver van uw bedrijf.",
    defaultSenderLabel: "Standaardafzender",
    replyToNote: "Antwoorden van klanten gaan naar het contact-e-mailadres van de winkel als dat beschikbaar is.",
    statusReady: "Approvefy-e-mail is gereed.",
    statusSmtpActive: "Aangepaste SMTP is actief.",
    statusResendDisabled: "Approvefy-e-mail is nog niet ingeschakeld.",
    statusResendUnavailable: "Approvefy-e-mail is niet geconfigureerd.",
    statusLimitReached: "De verzendlimiet voor Approvefy-e-mail is bereikt.",
    statusSmtpIncomplete: "Aangepaste SMTP is geselecteerd, maar de servergegevens zijn onvolledig.",
    savedSmtpPreserved: "Opgeslagen SMTP-gegevens blijven bewaard als u van methode wisselt.",
    smtpRequiredToSend: "Kies Approvefy-e-mail of vul aangepaste SMTP in om e-mails te verzenden.",
  },
  pl: {
    deliveryMethodLabel: "Metoda dostarczania e-maili",
    approvefyEmail: "E-mail Approvefy",
    approvefyEmailDefault: "Domyślna",
    approvefyEmailHelp: "Konfiguracja SMTP nie jest wymagana.",
    customSmtp: "Własny SMTP",
    customSmtpHelp: "Użyj serwera e-mail swojej firmy.",
    defaultSenderLabel: "Domyślny nadawca",
    replyToNote: "Odpowiedzi klientów trafiają na kontaktowy e-mail sklepu, jeśli jest dostępny.",
    statusReady: "E-mail Approvefy jest gotowy.",
    statusSmtpActive: "Własny SMTP jest aktywny.",
    statusResendDisabled: "E-mail Approvefy nie jest jeszcze włączony.",
    statusResendUnavailable: "E-mail Approvefy nie jest skonfigurowany.",
    statusLimitReached: "Osiągnięto limit wysyłki e-maili Approvefy.",
    statusSmtpIncomplete: "Wybrano własny SMTP, ale dane serwera są niekompletne.",
    savedSmtpPreserved: "Zapisane dane SMTP pozostają zachowane po zmianie metody.",
    smtpRequiredToSend: "Wybierz e-mail Approvefy lub uzupełnij własny SMTP, aby wysyłać wiadomości.",
  },
  pt: {
    deliveryMethodLabel: "Método de envio de e-mail",
    approvefyEmail: "E-mail Approvefy",
    approvefyEmailDefault: "Predefinição",
    approvefyEmailHelp: "Não é necessária configuração SMTP.",
    customSmtp: "SMTP personalizado",
    customSmtpHelp: "Utilize o servidor de e-mail da sua empresa.",
    defaultSenderLabel: "Remetente predefinido",
    replyToNote: "As respostas dos clientes seguem para o e-mail de contacto da loja quando estiver disponível.",
    statusReady: "O e-mail Approvefy está pronto.",
    statusSmtpActive: "O SMTP personalizado está ativo.",
    statusResendDisabled: "O e-mail Approvefy ainda não está ativado.",
    statusResendUnavailable: "O e-mail Approvefy não está configurado.",
    statusLimitReached: "O limite de envio do e-mail Approvefy foi atingido.",
    statusSmtpIncomplete: "O SMTP personalizado está selecionado, mas os dados do servidor estão incompletos.",
    savedSmtpPreserved: "As credenciais SMTP guardadas mantêm-se quando muda de método.",
    smtpRequiredToSend: "Escolha o e-mail Approvefy ou complete o SMTP personalizado para enviar e-mails.",
  },
};

export function getEmailDeliveryUiStrings(lang: string): EmailDeliveryUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}
