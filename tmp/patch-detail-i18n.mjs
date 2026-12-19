import fs from "node:fs";

const path = "app/lib/customer-detail-admin-ui-i18n.ts";
let src = fs.readFileSync(path, "utf8");

if (!src.includes("approvalActivity: string")) {
  src = src.replace(
    "saveAfterApprovalNote: string;",
    [
      "saveAfterApprovalNote: string;",
      "  approvalActivity: string;",
      "  shopifySyncLabel: string;",
      "  syncNotSynchronized: string;",
      "  syncPending: string;",
      "  syncSynchronizing: string;",
      "  syncSynchronized: string;",
      "  syncFailed: string;",
      "  syncVerificationRequired: string;",
    ].join("\n"),
  );
}

const packs = {
  en: {
    approvalActivity: "Approval activity",
    shopifySyncLabel: "Shopify synchronization",
    syncNotSynchronized: "Not synchronized",
    syncPending: "Pending synchronization",
    syncSynchronizing: "Synchronizing",
    syncSynchronized: "Synchronized",
    syncFailed: "Synchronization failed",
    syncVerificationRequired: "Verification required",
  },
  fr: {
    approvalActivity: "Activité d’approbation",
    shopifySyncLabel: "Synchronisation Shopify",
    syncNotSynchronized: "Non synchronisé",
    syncPending: "Synchronisation en attente",
    syncSynchronizing: "Synchronisation en cours",
    syncSynchronized: "Synchronisé",
    syncFailed: "Échec de la synchronisation",
    syncVerificationRequired: "Vérification requise",
  },
  de: {
    approvalActivity: "Freigabeaktivität",
    shopifySyncLabel: "Shopify-Synchronisierung",
    syncNotSynchronized: "Nicht synchronisiert",
    syncPending: "Synchronisierung ausstehend",
    syncSynchronizing: "Wird synchronisiert",
    syncSynchronized: "Synchronisiert",
    syncFailed: "Synchronisierung fehlgeschlagen",
    syncVerificationRequired: "Überprüfung erforderlich",
  },
  es: {
    approvalActivity: "Actividad de aprobación",
    shopifySyncLabel: "Sincronización con Shopify",
    syncNotSynchronized: "No sincronizado",
    syncPending: "Sincronización pendiente",
    syncSynchronizing: "Sincronizando",
    syncSynchronized: "Sincronizado",
    syncFailed: "Error de sincronización",
    syncVerificationRequired: "Verificación requerida",
  },
  it: {
    approvalActivity: "Attività di approvazione",
    shopifySyncLabel: "Sincronizzazione Shopify",
    syncNotSynchronized: "Non sincronizzato",
    syncPending: "Sincronizzazione in sospeso",
    syncSynchronizing: "Sincronizzazione in corso",
    syncSynchronized: "Sincronizzato",
    syncFailed: "Sincronizzazione non riuscita",
    syncVerificationRequired: "Verifica richiesta",
  },
  nl: {
    approvalActivity: "Goedkeuringsactiviteit",
    shopifySyncLabel: "Shopify-synchronisatie",
    syncNotSynchronized: "Niet gesynchroniseerd",
    syncPending: "Synchronisatie in behandeling",
    syncSynchronizing: "Bezig met synchroniseren",
    syncSynchronized: "Gesynchroniseerd",
    syncFailed: "Synchronisatie mislukt",
    syncVerificationRequired: "Verificatie vereist",
  },
  pl: {
    approvalActivity: "Aktywność zatwierdzeń",
    shopifySyncLabel: "Synchronizacja Shopify",
    syncNotSynchronized: "Niezsynchronizowane",
    syncPending: "Oczekuje na synchronizację",
    syncSynchronizing: "Trwa synchronizacja",
    syncSynchronized: "Zsynchronizowano",
    syncFailed: "Synchronizacja nie powiodła się",
    syncVerificationRequired: "Wymagana weryfikacja",
  },
  pt: {
    approvalActivity: "Atividade de aprovação",
    shopifySyncLabel: "Sincronização Shopify",
    syncNotSynchronized: "Não sincronizado",
    syncPending: "Sincronização pendente",
    syncSynchronizing: "A sincronizar",
    syncSynchronized: "Sincronizado",
    syncFailed: "Falha na sincronização",
    syncVerificationRequired: "Verificação necessária",
  },
};

function inject(block, keys) {
  let next = block;
  if (next.includes('"approvalActivity"')) return next;
  return next.replace(
    /("saveAfterApprovalNote":\s*"[^"]*")/,
    [
      "$1,",
      `  "approvalActivity": ${JSON.stringify(keys.approvalActivity)},`,
      `  "shopifySyncLabel": ${JSON.stringify(keys.shopifySyncLabel)},`,
      `  "syncNotSynchronized": ${JSON.stringify(keys.syncNotSynchronized)},`,
      `  "syncPending": ${JSON.stringify(keys.syncPending)},`,
      `  "syncSynchronizing": ${JSON.stringify(keys.syncSynchronizing)},`,
      `  "syncSynchronized": ${JSON.stringify(keys.syncSynchronized)},`,
      `  "syncFailed": ${JSON.stringify(keys.syncFailed)},`,
      `  "syncVerificationRequired": ${JSON.stringify(keys.syncVerificationRequired)}`,
    ].join("\n"),
  );
}

src = src.replace(/const EN:[\s\S]*?\n\},/, (m) => inject(m, packs.en));

for (const lang of ["fr", "de", "es", "it", "nl", "pl", "pt"]) {
  const re = new RegExp(`(\\n\\s*${lang}:\\s*\\{)([\\s\\S]*?)(\\n\\s*\\},)`, "m");
  const match = src.match(re);
  if (!match) throw new Error(`missing ${lang}`);
  src = src.replace(re, `${match[1]}${inject(match[2], packs[lang])}${match[3]}`);
}

fs.writeFileSync(path, src);
console.log("detail i18n patched", src.includes("approvalActivity: string"));
