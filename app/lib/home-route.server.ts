import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data } from "react-router";
import { authenticate } from "../shopify.server";
import { scheduleBackgroundTask } from "./background-task.server";
import prisma from "../db.server";
import { getAnalytics } from "../models/registration-analytics.server";
import { REGISTRATION_PAGE_HANDLE, REGISTRATION_PAGE_PATH } from "./registration-page.constants";
import {
  buildRegistrationPageThemeEditorUrl,
  buildRegistrationPagePreviewThemeEditorUrl,
  ensureRegistrationStorefrontPage,
  findRegistrationPage,
  invalidateRegistrationPageCache,
  registrationStorefrontUrl,
  runAddRegistrationFormSetup,
  runCreateRegistrationTemplateSetup,
  resolveThemeWriteAccessToken,
  shouldSkipEnsureRegistrationStorefront,
} from "./registration-page.server";
import { cleanRegistrationFormOffDefaultPageTemplate } from "./theme-registration-template.server";
import {
  isRegistrationPageStorefrontReady,
} from "./registration-page-storefront.server";
import { getThemeSetupStatus, invalidateThemeSetupStatusCache } from "./theme-setup-status.server";
import { buildAppEmbedThemeEditorUrl, ensureAppEmbedEnabled } from "./theme-app-embed.server";
import {
  isOnboardingFormReviewed,
  isOnboardingSettingsSaved,
  markOnboardingFormReviewed,
  shopHasMerchantEditedForm,
} from "./onboarding-status.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { getCachedAppSettings } from "./cached-settings.server";

type Analytics = Awaited<ReturnType<typeof getAnalytics>>;

const EMPTY_THEME_SETUP = {
  appEmbedEnabled: false,
  registrationFormBlockOnPage: false,
  registrationFormOnDefaultPage: false,
  registrationPageTemplateExists: false,
  themeSupportsJsonTemplates: true,
  mainThemeId: null as string | null,
  themeCheckAvailable: false,
};

export type HomeSetupDiagnostics = {
  registrationPageThemeEditorUrl: string;
  registrationPageStorefrontUrl: string;
  registrationPageExists: boolean;
  registrationPagePublished: boolean;
  registrationPageUsesDedicatedTemplate: boolean;
  registrationPageTemplateExists: boolean;
  registrationThemeTemplateFileExists: boolean;
  registrationStorefrontReady: boolean;
  registrationFormOnDefaultPage: boolean;
  appEmbedEnabled: boolean;
  registrationFormBlockOnPage: boolean;
  themeSetupCheckAvailable: boolean;
  themeSupportsJsonTemplates: boolean;
  registrationNeedsManualTemplate: boolean;
};

const EMPTY_HOME_DIAGNOSTICS: HomeSetupDiagnostics = {
  registrationPageThemeEditorUrl: "",
  registrationPageStorefrontUrl: "",
  registrationPageExists: false,
  registrationPagePublished: false,
  registrationPageUsesDedicatedTemplate: false,
  registrationPageTemplateExists: false,
  registrationThemeTemplateFileExists: false,
  registrationStorefrontReady: false,
  registrationFormOnDefaultPage: false,
  appEmbedEnabled: false,
  registrationFormBlockOnPage: false,
  themeSetupCheckAvailable: false,
  themeSupportsJsonTemplates: true,
  registrationNeedsManualTemplate: false,
};

async function loadHomeSetupDiagnostics(
  admin: { graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response> },
  shop: string,
): Promise<HomeSetupDiagnostics> {
  let themeSetup = EMPTY_THEME_SETUP;
  let existingPage: Awaited<ReturnType<typeof findRegistrationPage>> = null;
  const [themeBundle, pageBundle] = await Promise.allSettled([
    getThemeSetupStatus(admin, shop),
    findRegistrationPage(admin, shop),
  ]);
  if (themeBundle.status === "fulfilled") {
    themeSetup = themeBundle.value;
  } else {
    console.warn("[Home] Theme setup check failed:", themeBundle.reason);
  }
  if (pageBundle.status === "fulfilled") {
    existingPage = pageBundle.value;
  } else {
    console.warn("[Home] Registration page lookup failed:", pageBundle.reason);
  }

  const pageExists = !!existingPage;
  const pagePublished = existingPage?.isPublished === true;
  const templateFileExists = themeSetup.registrationPageTemplateExists;
  const blockOnTemplate = themeSetup.registrationFormBlockOnPage;
  const registrationStorefrontReady = isRegistrationPageStorefrontReady({
    pageExists,
    pagePublished,
    templateFileExists,
    appEmbedEnabled: themeSetup.appEmbedEnabled,
  });

  if (themeSetup.themeCheckAvailable) {
    const needsSuffixSync =
      templateFileExists &&
      existingPage?.templateSuffix?.toLowerCase() !== REGISTRATION_PAGE_HANDLE;
    const setupAlreadyComplete =
      pageExists &&
      pagePublished &&
      templateFileExists &&
      blockOnTemplate &&
      !needsSuffixSync;
    const needsRegistrationPageEnsure =
      !setupAlreadyComplete &&
      (!pageExists || !registrationStorefrontReady || needsSuffixSync);

    if (needsRegistrationPageEnsure && !shouldSkipEnsureRegistrationStorefront(shop)) {
      scheduleBackgroundTask(ensureRegistrationStorefrontPage(admin, shop), (error) => {
        console.warn("[Home] ensureRegistrationStorefrontPage background failed:", error);
      });
    }

    if (themeSetup.registrationFormOnDefaultPage) {
      scheduleBackgroundTask(cleanRegistrationFormOffDefaultPageTemplate(admin), (err) => {
        console.warn("[Home] cleanRegistrationFormOffDefaultPageTemplate failed:", err);
      });
    }
  }

  if (!themeSetup.appEmbedEnabled && themeSetup.themeCheckAvailable) {
    scheduleBackgroundTask(ensureAppEmbedEnabled(admin), (err) => {
      console.warn("[Home] ensureAppEmbedEnabled background failed:", err);
    });
  }

  return {
    registrationPageThemeEditorUrl: buildRegistrationPageThemeEditorUrl(shop, {
      pageExists,
      templateExists: templateFileExists,
      blockOnTemplate,
      themeGid: themeSetup.mainThemeId,
    }),
    registrationPageStorefrontUrl: registrationStorefrontUrl(shop),
    registrationPageExists: pageExists,
    registrationPagePublished: pagePublished,
    registrationPageUsesDedicatedTemplate:
      existingPage?.templateSuffix?.toLowerCase() === REGISTRATION_PAGE_HANDLE,
    registrationPageTemplateExists: templateFileExists,
    registrationThemeTemplateFileExists: templateFileExists,
    registrationStorefrontReady,
    registrationFormOnDefaultPage: themeSetup.registrationFormOnDefaultPage,
    appEmbedEnabled: themeSetup.appEmbedEnabled,
    registrationFormBlockOnPage: blockOnTemplate,
    themeSetupCheckAvailable: themeSetup.themeCheckAvailable,
    themeSupportsJsonTemplates: themeSetup.themeSupportsJsonTemplates,
    registrationNeedsManualTemplate: !registrationStorefrontReady && !templateFileExists,
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const url = new URL(request.url);
  const billingPending = url.searchParams.get("billing") === "callback";
  const registrationPageCreated = false;

  const t0 = performance.now();

  let formsCount = 0;
  let formReviewed = false;
  let settingsSaved = false;
  let dbUnavailable = false;
  let appSettingsRow: { customerApprovalSettings: unknown } | null = null;

  const [dbBundle, editedFormsBundle, dpaBundle] = await Promise.allSettled([
    Promise.all([
      prisma.formConfig.count({ where: { shop } }),
      getCachedAppSettings(shop),
    ]),
    shopHasMerchantEditedForm(shop),
    import("./merchant-agreement.server").then(async (mod) => ({
      version: mod.CURRENT_DPA_VERSION,
      accepted: (await mod.getMerchantDpaAcceptanceStatus(shop)).accepted,
    })),
  ]);

  if (dbBundle.status === "fulfilled") {
    const [formCount, settingsRow] = dbBundle.value;
    formsCount = formCount;
    appSettingsRow = settingsRow;
  } else {
    dbUnavailable = true;
    console.error("[Home] Database query failed:", dbBundle.reason);
  }

  if (!dbUnavailable) {
    const approvalSettings = parseCustomerApprovalSettings(appSettingsRow?.customerApprovalSettings);
    formReviewed = isOnboardingFormReviewed(approvalSettings);
    settingsSaved = isOnboardingSettingsSaved(approvalSettings);

    if (!formReviewed && formsCount > 0) {
      const merchantEdited =
        editedFormsBundle.status === "fulfilled" ? editedFormsBundle.value : false;
      if (merchantEdited) {
        formReviewed = true;
        scheduleBackgroundTask(markOnboardingFormReviewed(shop), (err) => {
          console.warn("[Home] markOnboardingFormReviewed recovery failed:", err);
        });
      }
    }
  }
  const dbMs = Math.round(performance.now() - t0);

  const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
  const themeEditorUrl = buildAppEmbedThemeEditorUrl(shop);
  const storefrontUrl = `https://${storeHandle}.myshopify.com`;
  const setupTasksTotal = 4;

  const analyticsPromise: Promise<Analytics | null> = getAnalytics(shop).catch(
    (err: unknown) => {
      console.warn("[Home] analytics fetch failed:", err);
      return null;
    },
  );

  const setupDiagnostics: Promise<HomeSetupDiagnostics> = dbUnavailable
    ? Promise.resolve(EMPTY_HOME_DIAGNOSTICS)
    : loadHomeSetupDiagnostics(admin, shop).catch((err: unknown) => {
        console.warn("[Home] setup diagnostics failed:", err);
        return EMPTY_HOME_DIAGNOSTICS;
      });

  const dpaAccepted = dpaBundle.status === "fulfilled" ? dpaBundle.value.accepted : false;
  const dpaVersion = dpaBundle.status === "fulfilled" ? dpaBundle.value.version : "";

  return data(
    {
      themeEditorUrl,
      storefrontUrl,
      formsCount,
      formReviewed,
      settingsSaved,
      dbUnavailable,
      setupTasksTotal,
      analytics: analyticsPromise,
      setupDiagnostics,
      billingPending,
      dpaAccepted,
      dpaVersion,
      registrationPagePath: REGISTRATION_PAGE_PATH,
      registrationPageCreated,
    },
    { headers: { "Server-Timing": `db;dur=${dbMs}` } },
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");
  const shop = session.shop;

  if (intent === "refresh-setup") {
    invalidateRegistrationPageCache(shop);
    invalidateThemeSetupStatusCache(shop);
    const [themeSetup, existingPage] = await Promise.all([
      getThemeSetupStatus(admin, shop),
      findRegistrationPage(admin, shop),
    ]);
    const pageExists = !!existingPage;
    const pagePublished = existingPage?.isPublished === true;
    const pageUsesDedicatedTemplate =
      existingPage?.templateSuffix?.toLowerCase() === REGISTRATION_PAGE_HANDLE;
    const templateFileExists = themeSetup.registrationPageTemplateExists;
    const blockOnTemplate = themeSetup.registrationFormBlockOnPage;
    return data({
      ok: true as const,
      intent: "refresh-setup" as const,
      appEmbedEnabled: themeSetup.appEmbedEnabled,
      registrationFormBlockOnPage: blockOnTemplate,
      registrationFormOnDefaultPage: themeSetup.registrationFormOnDefaultPage,
      themeSetupCheckAvailable: themeSetup.themeCheckAvailable,
      themeSupportsJsonTemplates: themeSetup.themeSupportsJsonTemplates,
      registrationPageExists: pageExists,
      registrationPagePublished: pagePublished,
      registrationPageUsesDedicatedTemplate: pageUsesDedicatedTemplate,
      registrationPageTemplateExists: templateFileExists,
      registrationPageThemeEditorUrl: buildRegistrationPageThemeEditorUrl(shop, {
        pageExists,
        templateExists: templateFileExists,
        blockOnTemplate,
        themeGid: themeSetup.mainThemeId,
      }),
      registrationPageStorefrontUrl: registrationStorefrontUrl(shop),
    });
  }

  if (intent === "enable-app-embed") {
    const embed = await ensureAppEmbedEnabled(admin);
    invalidateThemeSetupStatusCache(shop);
    return data({
      ok: true as const,
      intent: "enable-app-embed" as const,
      savedViaApi: embed.enabled && !embed.writeFailed,
      writeFailed: embed.writeFailed,
      openUrl: buildAppEmbedThemeEditorUrl(shop),
    });
  }

  if (intent === "create-registration-template") {
    try {
      const token = await resolveThemeWriteAccessToken(shop, session.accessToken);
      const setup = await runCreateRegistrationTemplateSetup(admin, shop, token);
      invalidateThemeSetupStatusCache(shop);
      return data({
        ok: true as const,
        intent: "create-registration-template" as const,
        openUrl: setup.themeEditorUrl,
        templateExists: setup.templateExists,
        blockOnTemplate: setup.blockOnTemplate,
        savedViaApi: setup.savedViaApi,
        formSavedViaApi: setup.formSavedViaApi,
        needsManualTemplate: setup.needsManualTemplate,
        needsEditorSave: setup.needsEditorSave,
        pageExists: setup.pageExists,
        pagePublished: setup.pagePublished,
        pageCreated: setup.pageCreated,
      });
    } catch (error) {
      console.error("[Home] create-registration-template action failed:", error);
      return data({
        ok: false as const,
        intent: "create-registration-template" as const,
        openUrl: buildRegistrationPagePreviewThemeEditorUrl(shop, { templateExists: false }),
      });
    }
  }

  if (intent === "add-registration-form") {
    try {
      const token = await resolveThemeWriteAccessToken(shop, session.accessToken);
      const setup = await runAddRegistrationFormSetup(admin, shop, token);
      invalidateThemeSetupStatusCache(shop);
      return data({
        ok: true as const,
        intent: "add-registration-form" as const,
        openUrl:
          setup.themeEditorUrl ||
          buildRegistrationPageThemeEditorUrl(shop, {
            pageExists: setup.pageExists,
            templateExists: setup.templateExists,
            blockOnTemplate: setup.blockOnTemplate,
          }),
        blockOnTemplate: setup.blockOnTemplate,
        templateExists: setup.templateExists,
        templateWriteFailed: setup.templateWriteFailed,
        needsManualTemplate: setup.needsManualTemplate,
        pageExists: setup.pageExists,
        needsEditorSave: setup.needsEditorSave,
        savedViaApi: setup.savedViaApi,
      });
    } catch (error) {
      console.error("[Home] add-registration-form action failed:", error);
      return data({
        ok: false as const,
        intent: "add-registration-form" as const,
        openUrl: buildRegistrationPageThemeEditorUrl(shop, {
          pageExists: true,
          templateExists: false,
        }),
      });
    }
  }

  return data({ ok: false as const });
};
