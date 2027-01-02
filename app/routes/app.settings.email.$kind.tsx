import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import {
  planAllowsMultipleStorefrontLanguages,
  planAllowsSmtpAndEmailCustomization,
} from "../lib/plan-limits";
import { EmailCustomizerWorkspace } from "../components/email-templates/EmailCustomizerWorkspace";
import { AppErrorPage } from "../components/AppErrorPage";
import { ShopifyAuthBoundary } from "../components/ShopifyAuthBoundary";
import {
  loadEmailCustomizerContext,
  parseEmailCustomizerKind,
  persistEmailCustomizerDraft,
  refreshBrandForCustomizer,
  sendCustomizerTestEmail,
} from "../lib/email-customizer.server";
import { buildOutboundEmailPayload } from "../lib/email-v2/outbound-render.server";
import { buildEmailPreviewLiquidVars } from "../lib/email-template-ui";
import type { EmailKind } from "../lib/email-v2";
import { normalizeLangCode } from "../lib/locale-normalize";
import {
  buildEmailAutoTranslateDraft,
  TranslationProviderError,
  getTranslationProviderStatus,
} from "../lib/email-v2/email-translate.server";
import { coreLanguageName } from "../lib/languages";
import { shouldUseShopifyBoundary } from "../lib/route-error";
import { resolveStorefrontCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "../lib/storefront-auth";

function parseLanguageOptions(raw: unknown): Array<{ code: string; name: string }> {
  if (!Array.isArray(raw)) return [{ code: "en", name: "English" }];
  const out: Array<{ code: string; name: string }> = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const code = normalizeLangCode(String((row as { code?: unknown }).code ?? ""));
    if (!code) continue;
    const nameRaw = (row as { name?: unknown }).name;
    const name =
      typeof nameRaw === "string" && nameRaw.trim()
        ? nameRaw.trim()
        : coreLanguageName(code) || code.toUpperCase();
    out.push({ code, name });
  }
  return out.length ? out : [{ code: "en", name: "English" }];
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const kind = parseEmailCustomizerKind(params.kind);
  if (!shop || !kind) {
    throw new Response("Not found", { status: 404 });
  }

  const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
  const planLocked = !planAllowsSmtpAndEmailCustomization(merchantPlan);
  const planLanguageLocked = !planAllowsMultipleStorefrontLanguages(merchantPlan);
  const classicCustomerAccounts = isClassicCustomerAccounts(
    await resolveStorefrontCustomerAccountsVersion(admin, shop),
  );
  const ctx = await loadEmailCustomizerContext(admin, shop, kind);

  const settingsRow = await prisma.appSettings.findUnique({
    where: { shop },
    select: { defaultLanguage: true, languageOptions: true },
  });
  const defaultLanguage =
    normalizeLangCode(settingsRow?.defaultLanguage || "") || "en";
  const languages = parseLanguageOptions(settingsRow?.languageOptions);
  if (!languages.some((l) => l.code === defaultLanguage)) {
    languages.unshift({
      code: defaultLanguage,
      name: coreLanguageName(defaultLanguage) || defaultLanguage.toUpperCase(),
    });
  }

  let shopDisplayName = ctx.brand.shopName;
  let storeDomain = shop.replace(/\.myshopify\.com$/i, "") || shop;
  try {
    const res = await admin.graphql(`#graphql
      query EmailCustomizerShopMeta {
        shop { name primaryDomain { host } }
      }
    `);
    const json = (await res.json()) as {
      data?: { shop?: { name?: string; primaryDomain?: { host?: string } } };
    };
    if (json.data?.shop?.name) shopDisplayName = json.data.shop.name.trim();
    if (json.data?.shop?.primaryDomain?.host) {
      storeDomain = json.data.shop.primaryDomain.host;
    }
  } catch {
    /* optional */
  }

  return {
    kind,
    initialCas: ctx.cas,
    brand: ctx.brand,
    planLocked,
    planLanguageLocked,
    smtpConfigured: ctx.smtpConfigured,
    shopDisplayName,
    storeDomain,
    savedAt: ctx.emailSectionRevision,
    languages,
    defaultLanguage,
    deeplConfigured: getTranslationProviderStatus().configured,
    classicCustomerAccounts,
  };
};

function parseCasDraft(formData: FormData): Record<string, unknown> | null {
  const raw = formData.get("casDraft");
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const kind = parseEmailCustomizerKind(params.kind);
  if (!shop || !kind) return { error: "Not found" };

  const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
  if (!planAllowsSmtpAndEmailCustomization(merchantPlan)) {
    return { error: "Email template customization is not available on this plan." };
  }

  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "refresh-branding") {
    const draft = parseCasDraft(formData);
    const ctx = await loadEmailCustomizerContext(admin, shop, kind);
    const cas = draft ? { ...ctx.cas, ...draft } : ctx.cas;
    const refreshed = await refreshBrandForCustomizer(admin, shop, cas, kind);
    return {
      ok: true,
      brand: refreshed.brand,
      suggestedLogoUrl: refreshed.suggestedLogoUrl,
    };
  }

  if (intent === "preview") {
    const draft = parseCasDraft(formData);
    if (!draft) return { error: "Invalid draft." };
    const ctx = await loadEmailCustomizerContext(admin, shop, kind);
    const cas = { ...ctx.cas, ...draft };
    const vars = buildEmailPreviewLiquidVars({
      shopDisplayName: ctx.brand.shopName,
      includeActivation: kind === "approval" && isClassicCustomerAccounts(
        await resolveStorefrontCustomerAccountsVersion(admin, shop),
      ),
    });
    const classicActivation =
      kind === "approval" &&
      isClassicCustomerAccounts(await resolveStorefrontCustomerAccountsVersion(admin, shop));
    const { html } = await buildOutboundEmailPayload(
      kind,
      cas,
      ctx.template,
      ctx.brand,
      vars,
      { classicActivation },
    );
    return { ok: true, previewHtml: html };
  }

  if (intent === "send-test") {
    const draft = parseCasDraft(formData);
    const testEmail = String(formData.get("testEmail") ?? "").trim();
    if (!draft) return { error: "Invalid draft." };
    const ctx = await loadEmailCustomizerContext(admin, shop, kind);
    const cas = { ...ctx.cas, ...draft };
    const result = await sendCustomizerTestEmail(shop, kind, testEmail, cas, ctx.brand, {
      classicActivation:
        kind === "approval" &&
        isClassicCustomerAccounts(await resolveStorefrontCustomerAccountsVersion(admin, shop)),
    });
    if (!result.ok) return { error: result.error };
    if (result.renderOnly) return { ok: true, renderOnly: true, message: result.error };
    return { ok: true, testSent: true };
  }

  if (intent === "auto-translate-email") {
    if (!planAllowsMultipleStorefrontLanguages(merchantPlan)) {
      return { error: "Multiple languages require Standard or higher." };
    }
    const draft = parseCasDraft(formData);
    if (!draft) return { error: "Invalid draft." };
    const targetLang = normalizeLangCode(String(formData.get("targetLang") ?? ""));
    const sourceLang =
      normalizeLangCode(String(formData.get("sourceLang") ?? "")) || "en";
    if (!targetLang) return { error: "Pick a target language." };
    try {
      const result = await buildEmailAutoTranslateDraft({
        kind,
        cas: draft,
        targetLang,
        sourceLang,
      });
      return {
        ok: true,
        emailTranslationDraft: result.draft,
        targetLang: result.targetLang,
        translatedCount: result.translatedCount,
      };
    } catch (err) {
      if (err instanceof TranslationProviderError) {
        return { error: err.message };
      }
      return {
        error: err instanceof Error ? err.message : "Auto-translate failed.",
      };
    }
  }

  if (intent === "save") {
    const draft = parseCasDraft(formData);
    if (!draft) return { error: "Invalid draft." };
    const ctx = await loadEmailCustomizerContext(admin, shop, kind);
    const merged = { ...ctx.cas, ...draft };
    const expectedUpdatedAt = String(formData.get("expectedUpdatedAt") ?? "").trim();
    const expectedEmailRevision = String(formData.get("expectedEmailRevision") ?? "").trim();
    const res = await persistEmailCustomizerDraft(shop, kind, merged, {
      expectedUpdatedAt: expectedUpdatedAt || null,
      expectedEmailRevision: expectedEmailRevision || expectedUpdatedAt || null,
    });
    if (res.error) return { error: res.error, conflict: res.conflict === true };
    return {
      ok: true,
      updatedAt: res.updatedAt ?? null,
      emailSectionRevision: res.emailSectionRevision ?? null,
    };
  }

  return { error: "Invalid request" };
};

export default function EmailCustomizerRoute() {
  const data = useLoaderData<typeof loader>();
  return (
    <EmailCustomizerWorkspace
      kind={data.kind as EmailKind}
      initialCas={data.initialCas}
      brand={data.brand}
      planLocked={data.planLocked}
      planLanguageLocked={data.planLanguageLocked}
      smtpConfigured={data.smtpConfigured}
      shopDisplayName={data.shopDisplayName}
      storeDomain={data.storeDomain}
      savedAt={data.savedAt}
      languages={data.languages}
      defaultLanguage={data.defaultLanguage}
      deeplConfigured={data.deeplConfigured}
      classicCustomerAccounts={data.classicCustomerAccounts === true}
    />
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  if (shouldUseShopifyBoundary(error)) {
    return <ShopifyAuthBoundary error={error} />;
  }

  return (
    <AppErrorPage
      error={error}
      pageTitle="Email templates"
      homePath="/app"
      secondaryHref="/app/settings?section=email&sub=template"
      secondaryLabel="Back to Email templates"
      logScope="EmailCustomizer"
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
