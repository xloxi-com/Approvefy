import fs from "node:fs";

const path = "app/lib/customers-admin-ui-i18n.ts";
let src = fs.readFileSync(path, "utf8");

if (!src.includes("dateUpdated: string")) {
  src = src.replace(
    "dateJoin: string;\n  action: string;",
    "dateJoin: string;\n  dateUpdated: string;\n  action: string;",
  );
}

if (!src.includes("rejectCustomerAria: string")) {
  src = src.replace(
    "revokeApproval: string;",
    [
      "revokeApproval: string;",
      "  rejectCustomerAria: string;",
      "  retryGrantSyncAria: string;",
      "  toastGrantSync: string;",
      "  exportFailed: string;",
    ].join("\n"),
  );
}

const packs = {
  en: {
    dateUpdated: "Last updated",
    rejectCustomerAria: "Reject customer",
    retryGrantSyncAria: "Retry checkout grant sync",
    toastGrantSync: "Checkout grant synchronized.",
    exportFailed: "Customer export failed. Try again.",
  },
  fr: {
    dateUpdated: "Dernière mise à jour",
    rejectCustomerAria: "Rejeter le client",
    retryGrantSyncAria: "Réessayer la synchronisation du droit de paiement",
    toastGrantSync: "Droit de paiement synchronisé.",
    exportFailed: "Échec de l’export des clients. Réessayez.",
  },
  de: {
    dateUpdated: "Zuletzt aktualisiert",
    rejectCustomerAria: "Kunden ablehnen",
    retryGrantSyncAria: "Checkout-Freigabe erneut synchronisieren",
    toastGrantSync: "Checkout-Freigabe synchronisiert.",
    exportFailed: "Kundenexport fehlgeschlagen. Bitte erneut versuchen.",
  },
  es: {
    dateUpdated: "Última actualización",
    rejectCustomerAria: "Rechazar cliente",
    retryGrantSyncAria: "Reintentar sincronización del permiso de pago",
    toastGrantSync: "Permiso de pago sincronizado.",
    exportFailed: "Error al exportar clientes. Inténtalo de nuevo.",
  },
  it: {
    dateUpdated: "Ultimo aggiornamento",
    rejectCustomerAria: "Rifiuta cliente",
    retryGrantSyncAria: "Riprova sincronizzazione concessione checkout",
    toastGrantSync: "Concessione checkout sincronizzata.",
    exportFailed: "Esportazione clienti non riuscita. Riprova.",
  },
  nl: {
    dateUpdated: "Laatst bijgewerkt",
    rejectCustomerAria: "Klant afwijzen",
    retryGrantSyncAria: "Checkout-machtiging opnieuw synchroniseren",
    toastGrantSync: "Checkout-machtiging gesynchroniseerd.",
    exportFailed: "Klantenexport mislukt. Probeer opnieuw.",
  },
  pl: {
    dateUpdated: "Ostatnia aktualizacja",
    rejectCustomerAria: "Odrzuć klienta",
    retryGrantSyncAria: "Ponów synchronizację uprawnienia do kasy",
    toastGrantSync: "Uprawnienie do kasy zsynchronizowane.",
    exportFailed: "Eksport klientów nie powiódł się. Spróbuj ponownie.",
  },
  pt: {
    dateUpdated: "Última atualização",
    rejectCustomerAria: "Rejeitar cliente",
    retryGrantSyncAria: "Repetir sincronização da concessão de checkout",
    toastGrantSync: "Concessão de checkout sincronizada.",
    exportFailed: "Falha na exportação de clientes. Tente novamente.",
  },
};

function injectKeys(block, localeKeys) {
  let next = block;
  if (!next.includes('"dateUpdated"')) {
    next = next.replace(
      /("dateJoin":\s*"[^"]*",)/,
      `$1\n  "dateUpdated": ${JSON.stringify(localeKeys.dateUpdated)},`,
    );
  }
  if (!next.includes('"rejectCustomerAria"')) {
    next = next.replace(
      /("revokeApproval":\s*"[^"]*",)/,
      [
        "$1",
        `  "rejectCustomerAria": ${JSON.stringify(localeKeys.rejectCustomerAria)},`,
        `  "retryGrantSyncAria": ${JSON.stringify(localeKeys.retryGrantSyncAria)},`,
        `  "toastGrantSync": ${JSON.stringify(localeKeys.toastGrantSync)},`,
        `  "exportFailed": ${JSON.stringify(localeKeys.exportFailed)},`,
      ].join("\n"),
    );
  }
  return next;
}

src = src.replace(/const EN: CustomersAdminUiStrings = \{[\s\S]*?\n\},/, (m) =>
  injectKeys(m, packs.en),
);

for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
  const re = new RegExp(`(\\n\\s*${lang}:\\s*\\{)([\\s\\S]*?)(\\n\\s*\\},)`, "m");
  const match = src.match(re);
  if (!match) {
    throw new Error(`Could not find locale block for ${lang}`);
  }
  const patchedBody = injectKeys(match[2], packs[lang]);
  src = src.replace(re, `${match[1]}${patchedBody}${match[3]}`);
}

fs.writeFileSync(path, src);
console.log("patched customers-admin-ui-i18n.ts");
console.log({
  type: src.includes("dateUpdated: string"),
  en: /"dateUpdated": "Last updated"/.test(src),
  fr: src.includes("Dernière mise à jour"),
  reject: src.includes("rejectCustomerAria"),
});
