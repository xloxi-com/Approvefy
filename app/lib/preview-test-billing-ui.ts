import { normalizeLangCode } from "./languages";

export type PreviewTestBillingUiStrings = {
  previewTestModeNotice: string;
  activateTestPlanCta: string;
  resetTestSubscription: string;
  simulateTrialExpiry: string;
  simulateCancellation: string;
  activeTestPlan: string;
};

const EN: PreviewTestBillingUiStrings = {
  previewTestModeNotice: "Preview Test Mode — No real charges",
  activateTestPlanCta: "Activate Test Plan",
  resetTestSubscription: "Reset Test Subscription",
  simulateTrialExpiry: "Simulate trial expiry",
  simulateCancellation: "Simulate cancellation",
  activeTestPlan: "Active test plan: {plan}",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, PreviewTestBillingUiStrings> = {
  fr: {
    previewTestModeNotice: "Mode test Preview — Aucun frais réel",
    activateTestPlanCta: "Activer le forfait test",
    resetTestSubscription: "Réinitialiser l’abonnement test",
    simulateTrialExpiry: "Simuler l’expiration de l’essai",
    simulateCancellation: "Simuler l’annulation",
    activeTestPlan: "Forfait test actif : {plan}",
  },
  de: {
    previewTestModeNotice: "Preview-Testmodus — Keine echten Gebühren",
    activateTestPlanCta: "Testplan aktivieren",
    resetTestSubscription: "Testabonnement zurücksetzen",
    simulateTrialExpiry: "Ablauf der Testphase simulieren",
    simulateCancellation: "Kündigung simulieren",
    activeTestPlan: "Aktiver Testplan: {plan}",
  },
  es: {
    previewTestModeNotice: "Modo de prueba Preview — Sin cargos reales",
    activateTestPlanCta: "Activar plan de prueba",
    resetTestSubscription: "Restablecer suscripción de prueba",
    simulateTrialExpiry: "Simular caducidad de la prueba",
    simulateCancellation: "Simular cancelación",
    activeTestPlan: "Plan de prueba activo: {plan}",
  },
  it: {
    previewTestModeNotice: "Modalità test Preview — Nessun addebito reale",
    activateTestPlanCta: "Attiva piano di test",
    resetTestSubscription: "Reimposta abbonamento di test",
    simulateTrialExpiry: "Simula scadenza della prova",
    simulateCancellation: "Simula annullamento",
    activeTestPlan: "Piano di test attivo: {plan}",
  },
  nl: {
    previewTestModeNotice: "Preview-testmodus — Geen echte kosten",
    activateTestPlanCta: "Testabonnement activeren",
    resetTestSubscription: "Testabonnement resetten",
    simulateTrialExpiry: "Verlopen proefperiode simuleren",
    simulateCancellation: "Annulering simuleren",
    activeTestPlan: "Actief testabonnement: {plan}",
  },
  pl: {
    previewTestModeNotice: "Tryb testowy Preview — Bez prawdziwych opłat",
    activateTestPlanCta: "Aktywuj plan testowy",
    resetTestSubscription: "Resetuj subskrypcję testową",
    simulateTrialExpiry: "Symuluj wygaśnięcie okresu próbnego",
    simulateCancellation: "Symuluj anulowanie",
    activeTestPlan: "Aktywny plan testowy: {plan}",
  },
  pt: {
    previewTestModeNotice: "Modo de teste Preview — Sem cobranças reais",
    activateTestPlanCta: "Ativar plano de teste",
    resetTestSubscription: "Repor subscrição de teste",
    simulateTrialExpiry: "Simular expiração do teste",
    simulateCancellation: "Simular cancelamento",
    activeTestPlan: "Plano de teste ativo: {plan}",
  },
};

export function getPreviewTestBillingUiStrings(lang: string): PreviewTestBillingUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}
