import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { parseCustomerApprovalSettings } from "../lib/customer-approval-settings.server";
import prisma from "../db.server";
import {
  sanitizeStoredFormTranslations,
  translationDocumentRevision,
} from "../lib/settings-optimistic-lock";
import { readPersistedCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import {
  inspectSettingsCheckoutSection,
  inspectSettingsStoreSection,
  loadSettingsEmailSection,
  loadSettingsLanguageSection,
} from "../lib/settings-section-diagnostics.server";
import {
  sanitizeSettingsSectionFormId,
  sanitizeSettingsSectionRequestId,
} from "../lib/settings-section-request";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  if (!shop) {
    return Response.json({ ok: false }, { status: 401 });
  }

  const url = new URL(request.url);
  const part = String(url.searchParams.get("part") || "").trim();
  const rid = sanitizeSettingsSectionRequestId(url.searchParams.get("rid"));
  const tf = sanitizeSettingsSectionFormId(url.searchParams.get("tf"));
  const headers = { "Cache-Control": "private, no-store" };
  const identity = { rid, tf };

  if (part === "email") {
    return Response.json(
      { ok: true, part, ...identity, ...(await loadSettingsEmailSection(shop)) },
      { headers },
    );
  }
  if (part === "checkout") {
    return Response.json(
      {
        ok: true,
        part,
        ...identity,
        checkoutProtection: await inspectSettingsCheckoutSection(admin, shop),
      },
      { headers },
    );
  }
  if (part === "store") {
    return Response.json(
      { ok: true, part, ...identity, ...(await inspectSettingsStoreSection(admin, shop)) },
      { headers },
    );
  }
  if (part === "language") {
    const settingsRow = await prisma.appSettings.findUnique({
      where: { shop },
      select: { customerApprovalSettings: true, formTranslations: true },
    });
    const cas = parseCustomerApprovalSettings(settingsRow?.customerApprovalSettings);
    const formTranslationsRaw = settingsRow?.formTranslations;
    const formTranslations =
      formTranslationsRaw && typeof formTranslationsRaw === "object" && !Array.isArray(formTranslationsRaw)
        ? (formTranslationsRaw as Record<string, Record<string, string>>)
        : {};
    const customerAccountsVersion = await readPersistedCustomerAccountsVersion(shop);
    const language = await loadSettingsLanguageSection({
      shop,
      formId: tf || null,
      showAuthTabs: cas.showAuthTabsOnRegistration !== false,
      showCheckoutApprovalPopup: cas.showCheckoutApprovalPopup !== false,
      showPriceVisibility: cas.priceRestrictionEnabled === true,
      customerAccountsVersion,
      formTranslations,
      admin,
    });
    return Response.json(
      {
        ok: true,
        part,
        ...identity,
        ...language,
        translationsRevision: translationDocumentRevision(
          sanitizeStoredFormTranslations(formTranslations),
        ),
      },
      { headers },
    );
  }

  return Response.json({ ok: false }, { status: 400, headers });
};
