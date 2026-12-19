const fs = require("fs");
const path = "app/lib/translations.server.ts";
let src = fs.readFileSync(path, "utf8");

const packs = {
  en: {
    success_message:
      "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
    notice_message:
      "Your account will be reviewed by our team before you can place orders.",
    approved_account_heading: "Your account is approved",
    approved_account_message: "Welcome! Your application has been approved.",
    my_account: "Go to my account",
    registration_pending_heading: "Application under review",
    registration_pending_message:
      "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
    pending_submitted_account_message:
      "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
    email_pending_approval:
      "Your application is currently under review. Please check back for updates.",
    continue_shopping: "Continue shopping",
    check_application_status: "Check application status",
    application_processing_heading: "Application processing",
    application_processing_message:
      "Your application is being processed. Please check back shortly.",
    application_rejected_heading: "Application not approved",
    status_refresh_checking: "Checking status…",
    status_refresh_error: "We could not refresh your status. Please try again.",
    status_refresh_unchanged: "Your application is still under review.",
  },
  fr: {
    success_message:
      "Merci pour votre inscription. Nous examinons votre demande et vous informerons une fois qu'une décision aura été prise.",
    notice_message:
      "Votre compte sera examiné par notre équipe avant que vous puissiez passer commande.",
    approved_account_heading: "Votre compte est approuvé",
    approved_account_message: "Bienvenue ! Votre demande a été approuvée.",
    my_account: "Accéder à mon compte",
    registration_pending_heading: "Demande en cours d'examen",
    registration_pending_message:
      "Merci pour votre inscription. Nous examinons votre demande et vous informerons une fois qu'une décision aura été prise.",
    pending_submitted_account_message:
      "Merci pour votre inscription. Nous examinons votre demande et vous informerons une fois qu'une décision aura été prise.",
    email_pending_approval:
      "Votre demande est actuellement en cours d'examen. Veuillez revenir plus tard pour les mises à jour.",
    continue_shopping: "Continuer vos achats",
    check_application_status: "Vérifier le statut de la demande",
    application_processing_heading: "Traitement de la demande",
    application_processing_message:
      "Votre demande est en cours de traitement. Veuillez revenir sous peu.",
    application_rejected_heading: "Demande non approuvée",
    status_refresh_checking: "Vérification du statut…",
    status_refresh_error:
      "Impossible d'actualiser votre statut. Veuillez réessayer.",
    status_refresh_unchanged: "Votre demande est toujours en cours d'examen.",
  },
  de: {
    success_message:
      "Vielen Dank für Ihre Registrierung. Wir prüfen Ihren Antrag und informieren Sie, sobald eine Entscheidung getroffen wurde.",
    notice_message:
      "Ihr Konto wird von unserem Team geprüft, bevor Sie Bestellungen aufgeben können.",
    approved_account_heading: "Ihr Konto ist freigegeben",
    approved_account_message: "Willkommen! Ihr Antrag wurde genehmigt.",
    my_account: "Zu meinem Konto",
    registration_pending_heading: "Antrag wird geprüft",
    registration_pending_message:
      "Vielen Dank für Ihre Registrierung. Wir prüfen Ihren Antrag und informieren Sie, sobald eine Entscheidung getroffen wurde.",
    pending_submitted_account_message:
      "Vielen Dank für Ihre Registrierung. Wir prüfen Ihren Antrag und informieren Sie, sobald eine Entscheidung getroffen wurde.",
    email_pending_approval:
      "Ihr Antrag wird derzeit geprüft. Bitte schauen Sie später erneut nach.",
    continue_shopping: "Weiter einkaufen",
    check_application_status: "Antragsstatus prüfen",
    application_processing_heading: "Antrag wird bearbeitet",
    application_processing_message:
      "Ihr Antrag wird bearbeitet. Bitte schauen Sie in Kürze erneut nach.",
    application_rejected_heading: "Antrag nicht genehmigt",
    status_refresh_checking: "Status wird geprüft…",
    status_refresh_error:
      "Der Status konnte nicht aktualisiert werden. Bitte versuchen Sie es erneut.",
    status_refresh_unchanged: "Ihr Antrag wird noch geprüft.",
  },
  es: {
    success_message:
      "Gracias por registrarse. Estamos revisando su solicitud y le avisaremos cuando se tome una decisión.",
    notice_message:
      "Nuestro equipo revisará su cuenta antes de que pueda realizar pedidos.",
    approved_account_heading: "Su cuenta está aprobada",
    approved_account_message: "Bienvenido. Su solicitud ha sido aprobada.",
    my_account: "Ir a mi cuenta",
    registration_pending_heading: "Solicitud en revisión",
    registration_pending_message:
      "Gracias por registrarse. Estamos revisando su solicitud y le avisaremos cuando se tome una decisión.",
    pending_submitted_account_message:
      "Gracias por registrarse. Estamos revisando su solicitud y le avisaremos cuando se tome una decisión.",
    email_pending_approval:
      "Su solicitud está en revisión. Vuelva más tarde para ver actualizaciones.",
    continue_shopping: "Seguir comprando",
    check_application_status: "Comprobar el estado de la solicitud",
    application_processing_heading: "Solicitud en proceso",
    application_processing_message:
      "Su solicitud se está procesando. Vuelva en breve.",
    application_rejected_heading: "Solicitud no aprobada",
    status_refresh_checking: "Comprobando estado…",
    status_refresh_error:
      "No pudimos actualizar su estado. Inténtelo de nuevo.",
    status_refresh_unchanged: "Su solicitud sigue en revisión.",
  },
  it: {
    success_message:
      "Grazie per la registrazione. Stiamo esaminando la tua richiesta e ti aggiorneremo quando sarà stata presa una decisione.",
    notice_message:
      "Il tuo account sarà esaminato dal nostro team prima che tu possa effettuare ordini.",
    approved_account_heading: "Il tuo account è approvato",
    approved_account_message: "Benvenuto! La tua richiesta è stata approvata.",
    my_account: "Vai al mio account",
    registration_pending_heading: "Richiesta in revisione",
    registration_pending_message:
      "Grazie per la registrazione. Stiamo esaminando la tua richiesta e ti aggiorneremo quando sarà stata presa una decisione.",
    pending_submitted_account_message:
      "Grazie per la registrazione. Stiamo esaminando la tua richiesta e ti aggiorneremo quando sarà stata presa una decisione.",
    email_pending_approval:
      "La tua richiesta è attualmente in revisione. Controlla di nuovo più tardi.",
    continue_shopping: "Continua gli acquisti",
    check_application_status: "Controlla lo stato della richiesta",
    application_processing_heading: "Richiesta in elaborazione",
    application_processing_message:
      "La tua richiesta è in elaborazione. Controlla di nuovo a breve.",
    application_rejected_heading: "Richiesta non approvata",
    status_refresh_checking: "Controllo dello stato…",
    status_refresh_error: "Non è stato possibile aggiornare lo stato. Riprova.",
    status_refresh_unchanged: "La tua richiesta è ancora in revisione.",
  },
  nl: {
    success_message:
      "Bedankt voor uw registratie. We beoordelen uw aanvraag en laten het u weten zodra er een beslissing is genomen.",
    notice_message:
      "Uw account wordt door ons team beoordeeld voordat u bestellingen kunt plaatsen.",
    approved_account_heading: "Uw account is goedgekeurd",
    approved_account_message: "Welkom! Uw aanvraag is goedgekeurd.",
    my_account: "Naar mijn account",
    registration_pending_heading: "Aanvraag in beoordeling",
    registration_pending_message:
      "Bedankt voor uw registratie. We beoordelen uw aanvraag en laten het u weten zodra er een beslissing is genomen.",
    pending_submitted_account_message:
      "Bedankt voor uw registratie. We beoordelen uw aanvraag en laten het u weten zodra er een beslissing is genomen.",
    email_pending_approval:
      "Uw aanvraag wordt momenteel beoordeeld. Kom later terug voor updates.",
    continue_shopping: "Verder winkelen",
    check_application_status: "Aanvraagstatus controleren",
    application_processing_heading: "Aanvraag wordt verwerkt",
    application_processing_message:
      "Uw aanvraag wordt verwerkt. Kom binnenkort terug.",
    application_rejected_heading: "Aanvraag niet goedgekeurd",
    status_refresh_checking: "Status controleren…",
    status_refresh_error:
      "We konden uw status niet vernieuwen. Probeer het opnieuw.",
    status_refresh_unchanged: "Uw aanvraag is nog in beoordeling.",
  },
  pl: {
    success_message:
      "Dziękujemy za rejestrację. Sprawdzamy Twoje zgłoszenie i poinformujemy Cię, gdy decyzja zostanie podjęta.",
    notice_message:
      "Twoje konto zostanie sprawdzone przez nasz zespół, zanim będziesz mógł składać zamówienia.",
    approved_account_heading: "Twoje konto zostało zatwierdzone",
    approved_account_message: "Witamy! Twoje zgłoszenie zostało zatwierdzone.",
    my_account: "Przejdź do mojego konta",
    registration_pending_heading: "Zgłoszenie w trakcie weryfikacji",
    registration_pending_message:
      "Dziękujemy za rejestrację. Sprawdzamy Twoje zgłoszenie i poinformujemy Cię, gdy decyzja zostanie podjęta.",
    pending_submitted_account_message:
      "Dziękujemy za rejestrację. Sprawdzamy Twoje zgłoszenie i poinformujemy Cię, gdy decyzja zostanie podjęta.",
    email_pending_approval:
      "Twoje zgłoszenie jest obecnie w trakcie weryfikacji. Sprawdź ponownie później.",
    continue_shopping: "Kontynuuj zakupy",
    check_application_status: "Sprawdź status zgłoszenia",
    application_processing_heading: "Przetwarzanie zgłoszenia",
    application_processing_message:
      "Twoje zgłoszenie jest przetwarzane. Sprawdź ponownie wkrótce.",
    application_rejected_heading: "Zgłoszenie nie zostało zatwierdzone",
    status_refresh_checking: "Sprawdzanie statusu…",
    status_refresh_error: "Nie udało się odświeżyć statusu. Spróbuj ponownie.",
    status_refresh_unchanged: "Twoje zgłoszenie nadal jest w trakcie weryfikacji.",
  },
  pt: {
    success_message:
      "Obrigado por se registar. Estamos a analisar o seu pedido e atualizaremos assim que for tomada uma decisão.",
    notice_message:
      "A sua conta será analisada pela nossa equipa antes de poder fazer encomendas.",
    approved_account_heading: "A sua conta foi aprovada",
    approved_account_message: "Bem-vindo! O seu pedido foi aprovado.",
    my_account: "Ir para a minha conta",
    registration_pending_heading: "Pedido em análise",
    registration_pending_message:
      "Obrigado por se registar. Estamos a analisar o seu pedido e atualizaremos assim que for tomada uma decisão.",
    pending_submitted_account_message:
      "Obrigado por se registar. Estamos a analisar o seu pedido e atualizaremos assim que for tomada uma decisão.",
    email_pending_approval:
      "O seu pedido está atualmente em análise. Volte mais tarde para atualizações.",
    continue_shopping: "Continuar a comprar",
    check_application_status: "Verificar o estado do pedido",
    application_processing_heading: "Pedido em processamento",
    application_processing_message:
      "O seu pedido está a ser processado. Volte em breve.",
    application_rejected_heading: "Pedido não aprovado",
    status_refresh_checking: "A verificar o estado…",
    status_refresh_error:
      "Não foi possível atualizar o seu estado. Tente novamente.",
    status_refresh_unchanged: "O seu pedido ainda está em análise.",
  },
};

const constNames = {
  en: "DEFAULT_TRANSLATIONS_EN",
  fr: "DEFAULT_TRANSLATIONS_FR",
  de: "DEFAULT_TRANSLATIONS_DE",
  es: "DEFAULT_TRANSLATIONS_ES",
  it: "DEFAULT_TRANSLATIONS_IT",
  nl: "DEFAULT_TRANSLATIONS_NL",
  pl: "DEFAULT_TRANSLATIONS_PL",
  pt: "DEFAULT_TRANSLATIONS_PT",
};

function escapeTs(s) {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function upsertKey(block, key, value) {
  const re = new RegExp("(\\n\\s*)" + key + ':\\s*"(?:\\\\.|[^"\\\\])*"', "m");
  const line = key + ': "' + escapeTs(value) + '"';
  if (re.test(block)) {
    return block.replace(re, "$1" + line);
  }
  return block.replace(/(\n\};)/, ",\n    " + line + "$1");
}

for (const [lang, updates] of Object.entries(packs)) {
  const name = constNames[lang];
  const start = src.indexOf("export const " + name);
  if (start < 0) throw new Error("missing " + name);
  const brace = src.indexOf("{", start);
  let i = brace;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  let block = src.slice(brace, i);
  for (const [k, v] of Object.entries(updates)) {
    block = upsertKey(block, k, v);
  }
  src = src.slice(0, brace) + block + src.slice(i);
}

fs.writeFileSync(path, src);
console.log("translations patched ok");
