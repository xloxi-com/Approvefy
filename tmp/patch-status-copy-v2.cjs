const fs = require("fs");
const path = "app/lib/translations.server.ts";
let src = fs.readFileSync(path, "utf8");

const packs = {
  en: {
    success_message:
      "Thank you for registering. Your application is currently under review.",
    approved_account_heading: "Your account is approved",
    approved_account_message:
      "Your registration has been approved. You can now access your customer account.",
    my_account: "My account",
    registration_pending_heading: "Application under review",
    registration_pending_message:
      "Thank you for registering. Your application is currently under review.",
    pending_submitted_account_message:
      "Thank you for registering. Your application is currently under review.",
    application_processing_heading: "Application under review",
    application_processing_message:
      "Your application is still being processed. Please check back later.",
    notice_message:
      "Your account will be reviewed by our team before you can place orders.",
  },
  fr: {
    success_message:
      "Merci pour votre inscription. Votre demande est actuellement en cours d'examen.",
    approved_account_heading: "Votre compte est approuvé",
    approved_account_message:
      "Votre inscription a été approuvée. Vous pouvez maintenant accéder à votre compte client.",
    my_account: "Mon compte",
    registration_pending_heading: "Demande en cours d'examen",
    registration_pending_message:
      "Merci pour votre inscription. Votre demande est actuellement en cours d'examen.",
    pending_submitted_account_message:
      "Merci pour votre inscription. Votre demande est actuellement en cours d'examen.",
    application_processing_heading: "Demande en cours d'examen",
    application_processing_message:
      "Votre demande est encore en cours de traitement. Veuillez revenir plus tard.",
  },
  de: {
    success_message:
      "Vielen Dank für Ihre Registrierung. Ihr Antrag wird derzeit geprüft.",
    approved_account_heading: "Ihr Konto ist freigegeben",
    approved_account_message:
      "Ihre Registrierung wurde genehmigt. Sie können jetzt auf Ihr Kundenkonto zugreifen.",
    my_account: "Mein Konto",
    registration_pending_heading: "Antrag wird geprüft",
    registration_pending_message:
      "Vielen Dank für Ihre Registrierung. Ihr Antrag wird derzeit geprüft.",
    pending_submitted_account_message:
      "Vielen Dank für Ihre Registrierung. Ihr Antrag wird derzeit geprüft.",
    application_processing_heading: "Antrag wird geprüft",
    application_processing_message:
      "Ihr Antrag wird noch bearbeitet. Bitte schauen Sie später erneut nach.",
  },
  es: {
    success_message:
      "Gracias por registrarse. Su solicitud está actualmente en revisión.",
    approved_account_heading: "Su cuenta está aprobada",
    approved_account_message:
      "Su registro ha sido aprobado. Ya puede acceder a su cuenta de cliente.",
    my_account: "Mi cuenta",
    registration_pending_heading: "Solicitud en revisión",
    registration_pending_message:
      "Gracias por registrarse. Su solicitud está actualmente en revisión.",
    pending_submitted_account_message:
      "Gracias por registrarse. Su solicitud está actualmente en revisión.",
    application_processing_heading: "Solicitud en revisión",
    application_processing_message:
      "Su solicitud todavía se está procesando. Vuelva más tarde.",
  },
  it: {
    success_message:
      "Grazie per la registrazione. La tua richiesta è attualmente in revisione.",
    approved_account_heading: "Il tuo account è approvato",
    approved_account_message:
      "La tua registrazione è stata approvata. Ora puoi accedere al tuo account cliente.",
    my_account: "Il mio account",
    registration_pending_heading: "Richiesta in revisione",
    registration_pending_message:
      "Grazie per la registrazione. La tua richiesta è attualmente in revisione.",
    pending_submitted_account_message:
      "Grazie per la registrazione. La tua richiesta è attualmente in revisione.",
    application_processing_heading: "Richiesta in revisione",
    application_processing_message:
      "La tua richiesta è ancora in elaborazione. Controlla di nuovo più tardi.",
  },
  nl: {
    success_message:
      "Bedankt voor uw registratie. Uw aanvraag is momenteel in beoordeling.",
    approved_account_heading: "Uw account is goedgekeurd",
    approved_account_message:
      "Uw registratie is goedgekeurd. U kunt nu uw klantaccount openen.",
    my_account: "Mijn account",
    registration_pending_heading: "Aanvraag in beoordeling",
    registration_pending_message:
      "Bedankt voor uw registratie. Uw aanvraag is momenteel in beoordeling.",
    pending_submitted_account_message:
      "Bedankt voor uw registratie. Uw aanvraag is momenteel in beoordeling.",
    application_processing_heading: "Aanvraag in beoordeling",
    application_processing_message:
      "Uw aanvraag wordt nog verwerkt. Kom later terug.",
  },
  pl: {
    success_message:
      "Dziękujemy za rejestrację. Twoje zgłoszenie jest obecnie w trakcie weryfikacji.",
    approved_account_heading: "Twoje konto zostało zatwierdzone",
    approved_account_message:
      "Twoja rejestracja została zatwierdzona. Możesz teraz przejść do konta klienta.",
    my_account: "Moje konto",
    registration_pending_heading: "Zgłoszenie w trakcie weryfikacji",
    registration_pending_message:
      "Dziękujemy za rejestrację. Twoje zgłoszenie jest obecnie w trakcie weryfikacji.",
    pending_submitted_account_message:
      "Dziękujemy za rejestrację. Twoje zgłoszenie jest obecnie w trakcie weryfikacji.",
    application_processing_heading: "Zgłoszenie w trakcie weryfikacji",
    application_processing_message:
      "Twoje zgłoszenie jest nadal przetwarzane. Sprawdź ponownie później.",
  },
  pt: {
    success_message:
      "Obrigado por se registar. O seu pedido está atualmente em análise.",
    approved_account_heading: "A sua conta foi aprovada",
    approved_account_message:
      "O seu registo foi aprovado. Já pode aceder à sua conta de cliente.",
    my_account: "A minha conta",
    registration_pending_heading: "Pedido em análise",
    registration_pending_message:
      "Obrigado por se registar. O seu pedido está atualmente em análise.",
    pending_submitted_account_message:
      "Obrigado por se registar. O seu pedido está atualmente em análise.",
    application_processing_heading: "Pedido em análise",
    application_processing_message:
      "O seu pedido ainda está a ser processado. Volte mais tarde.",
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
  if (re.test(block)) {
    return block.replace(re, "$1" + key + ': "' + escapeTs(value) + '"');
  }
  return block.replace(/\n\}$/, ",\n    " + key + ': "' + escapeTs(value) + '"\n}');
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
console.log("status copy v2 patched");
