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
  let registrationPageThemeEditorUrl = "";
  let registrationPageStorefrontUrl = "";
  let registrationPageExists = false;
  let registrationPagePublished = false;
  let registrationPageUsesDedicatedTemplate = false;
  let registrationPageTemplateExists = false;
  let registrationThemeTemplateFileExists = false;
  let registrationStorefrontReady = false;
  let registrationFormOnDefaultPage = false;
  let appEmbedEnabled = false;
  let registrationFormBlockOnPage = false;
  let themeSetupCheckAvailable = false;
  let themeSupportsJsonTemplates = true;
  let registrationNeedsManualTemplate = false;

  let appSettingsRow: { customerApprovalSettings: unknown } | null = null;
  let themeSetup = EMPTY_THEME_SETUP;
  let existingPage: Awaited<ReturnType<typeof findRegistrationPage>> = null;

  const [dbBundle, themeBundle, pageBundle, editedFormsBundle] = await Promise.allSettled([
    Promise.all([
      prisma.formConfig.count({ where: { shop } }),
      getCachedAppSettings(shop),
    ]),
    getThemeSetupStatus(admin, shop),
    findRegistrationPage(admin, shop),
    shopHasMerchantEditedForm(shop),
  ]);

  if (dbBundle.status === "fulfilled") {
    const [formCount, settingsRow] = dbBundle.value;
    formsCount = formCount;
    appSettingsRow = settingsRow;
  } else {
    dbUnavailable = true;
    console.error("[Home] Database query failed:", dbBundle.reason);
  }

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

  if (!dbUnavailable) {
    const approvalSettings = parseCustomerApprovalSettings(appSettingsRow?.customerApprovalSettings);
    formReviewed = isOnboardingFormReviewed(approvalSettings);
    settingsSaved = isOnboardingSettingsSaved(approvalSettings);

    // Recover Step 3 when Settings save previously wiped onboardingFormSaved.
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

    const pageExists = !!existingPage;
    const pagePublished = existingPage?.isPublished === true;
    const templateFileExists = themeSetup.registrationPageTemplateExists;
    const blockOnTemplate = themeSetup.registrationFormBlockOnPage;

    registrationStorefrontReady = isRegistrationPageStorefrontReady({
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

    registrationPageThemeEditorUrl = buildRegistrationPageThemeEditorUrl(shop, {
      pageExists,
      templateExists: templateFileExists,
      blockOnTemplate,
      themeGid: themeSetup.mainThemeId,
    });
    registrationPageStorefrontUrl = registrationStorefrontUrl(shop);
    registrationPageExists = pageExists;
    registrationPagePublished = pagePublished;
    registrationPageUsesDedicatedTemplate =
      existingPage?.templateSuffix?.toLowerCase() === REGISTRATION_PAGE_HANDLE;
    registrationThemeTemplateFileExists = templateFileExists;
    registrationPageTemplateExists = registrationThemeTemplateFileExists;
    registrationFormOnDefaultPage = themeSetup.registrationFormOnDefaultPage;
    appEmbedEnabled = themeSetup.appEmbedEnabled;
    registrationFormBlockOnPage = blockOnTemplate;
    themeSetupCheckAvailable = themeSetup.themeCheckAvailable;
    themeSupportsJsonTemplates = themeSetup.themeSupportsJsonTemplates;
    registrationNeedsManualTemplate =
      !registrationStorefrontReady && !registrationThemeTemplateFileExists;

    if (!themeSetup.appEmbedEnabled && themeSetup.themeCheckAvailable) {
      scheduleBackgroundTask(ensureAppEmbedEnabled(admin), (err) => {
        console.warn("[Home] ensureAppEmbedEnabled background failed:", err);
      });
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

  let dpaAccepted = false;
  let dpaVersion = "";
  try {
    const { getMerchantDpaAcceptanceStatus, CURRENT_DPA_VERSION } = await import(
      "./merchant-agreement.server"
    );
    dpaVersion = CURRENT_DPA_VERSION;
    const dpa = await getMerchantDpaAcceptanceStatus(shop);
    dpaAccepted = dpa.accepted;
  } catch {
    dpaAccepted = false;
  }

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
      billingPending,
      dpaAccepted,
      dpaVersion,
      registrationPagePath: REGISTRATION_PAGE_PATH,
      registrationPageThemeEditorUrl,
      registrationPageStorefrontUrl,
      registrationPageCreated,
      registrationPageExists,
      registrationPagePublished,
      registrationPageUsesDedicatedTemplate,
      registrationPageTemplateExists,
      registrationThemeTemplateFileExists,
      registrationStorefrontReady,
      registrationFormOnDefaultPage,
      appEmbedEnabled,
      registrationFormBlockOnPage,
      themeSetupCheckAvailable,
      themeSupportsJsonTemplates,
      registrationNeedsManualTemplate,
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
