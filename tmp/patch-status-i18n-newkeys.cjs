const fs = require("fs");
const path = "app/lib/translations.server.ts";
let src = fs.readFileSync(path, "utf8");

const newKeysByLang = {
  en: {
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
  const line = "    " + key + ': "' + escapeTs(value) + '"';
  if (re.test(block)) {
    return block.replace(re, "$1" + key + ': "' + escapeTs(value) + '"');
  }
  // Insert before final closing brace of the object literal.
  return block.replace(/\n\}$/, ",\n" + line + "\n}");
}

for (const [lang, updates] of Object.entries(newKeysByLang)) {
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
console.log("new status keys inserted");
