/**
 * App Home — Shopify Polaris web components only.
 * Layout: metrics row, numbered setup steps, recommended apps, help footer.
 */
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import {
  formatHomeUiString,
  getHomeAdminUiStrings,
} from "../lib/home-admin-ui-i18n";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Await, useFetcher, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { APP_URL } from "../lib/app-constants";
import {
  isRegistrationPageSetupComplete,
  parseThemeExtensionSetupStatus,
} from "../lib/theme-extension-setup-status";
import { openThemeEditorUrl } from "../lib/open-theme-editor.client";
import { mergeEmbedParamsForAppPath } from "../lib/shopify-embed-navigation";
import type { HomeSetupDiagnostics } from "../lib/home-route.server";

export async function loader(args: LoaderFunctionArgs) {
  const { loader: homeLoader } = await import("../lib/home-route.server");
  return homeLoader(args);
}

export async function action(args: ActionFunctionArgs) {
  const { action: homeAction } = await import("../lib/home-route.server");
  return homeAction(args);
}

type ShopifyAppHome = {
  app?: {
    extensions?: () => Promise<unknown[]>;
  };
};

type HomeAnalytics = {
  total?: number;
  pending?: number;
  approved?: number;
  denied?: number;
} | null;

const SETUP_TUTORIAL_URL = "https://youtu.be/HH3PXhFb0Iw";

const FEATURED_APPS = [
  {
    name: "Offrefy",
    href: "https://apps.shopify.com/offrefy?surface_intra_position=1&surface_type=partners&surface_version=simplified",
    icon: "https://cdn.shopify.com/app-store/listing_images/5bc674730835cd4d44ce63b0da5cbd59/icon/COO84cWe2pUDEAE=.png",
    price: "Free plan available",
    description: "Quantity breaks and volume discounts at checkout.",
  },
  {
    name: "Billoxi",
    href: "https://apps.shopify.com/billoxi?surface_intra_position=3&surface_type=partners&surface_version=simplified",
    icon: "https://cdn.shopify.com/app-store/listing_images/565c4664a7b842ddeabe5a2dbea1b308/icon/CJris-yljJYDEAE=.png",
    price: "From $9.99/month",
    description: "Branded invoices, packing slips and credit notes.",
  },
] as const;

function countsFromAnalytics(analytics: HomeAnalytics) {
  if (!analytics) {
    return { pending: 0, approved: 0, total: 0 };
  }
  const total = analytics.total ?? 0;
  const pending = analytics.pending ?? 0;
  const denied = analytics.denied ?? 0;
  const approved =
    typeof analytics.approved === "number"
      ? analytics.approved
      : Math.max(0, total - pending - denied);
  return { pending, approved, total };
}

const HOME_METRICS_GRID =
  "@container (inline-size <= 400px) 1fr, 1fr auto 1fr auto 1fr";

function MetricCell({
  label,
  value,
  href,
  badge,
}: {
  label: string;
  value: string | number;
  href: string;
  badge?: ReactNode;
}) {
  return (
    <s-clickable
      href={href}
      paddingBlock="small-400"
      paddingInline="small-100"
      borderRadius="base"
      accessibilityLabel={label}
    >
      <s-grid gap="small-300">
        <s-heading>{label}</s-heading>
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text type="strong">{value}</s-text>
          {badge}
        </s-stack>
      </s-grid>
    </s-clickable>
  );
}

function MetricsSection({
  analytics,
  customersHref,
  ui,
  homeUi,
}: {
  analytics: HomeAnalytics;
  customersHref: string;
  ui: ReturnType<typeof useAdminUiStrings>;
  homeUi: ReturnType<typeof getHomeAdminUiStrings>;
}) {
  const { pending, approved, total } = countsFromAnalytics(analytics);
  const loading = analytics == null;
  const v = (n: number) => (loading ? "—" : n);

  const pendingHref = customersHref.includes("?")
    ? `${customersHref}&status=pending`
    : `${customersHref}?status=pending`;
  const approvedHref = customersHref.includes("?")
    ? `${customersHref}&status=approved`
    : `${customersHref}?status=approved`;

  return (
    <s-query-container>
      <s-section padding="base" accessibilityLabel={ui.registrations}>
        <s-grid gap="small" gridTemplateColumns={HOME_METRICS_GRID}>
          <MetricCell label={ui.registrations} value={v(total)} href={customersHref} />
          <s-divider direction="block" />
          <MetricCell
            label={ui.pending}
            value={v(pending)}
            href={pendingHref}
            badge={
              !loading && pending > 0 ? (
                <s-badge tone="warning" size="base" color="base">
                  {homeUi.reviewBadge}
                </s-badge>
              ) : undefined
            }
          />
          <s-divider direction="block" />
          <MetricCell label={ui.approved} value={v(approved)} href={approvedHref} />
        </s-grid>
      </s-section>
    </s-query-container>
  );
}

function HomeBlock({
  heading,
  subheading,
  action,
  children,
}: {
  heading: string;
  subheading?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const title = (
    <s-stack gap="small-200">
      <s-heading>{heading}</s-heading>
      {subheading ? <s-text color="subdued">{subheading}</s-text> : null}
    </s-stack>
  );
  return (
    <s-section padding="base" accessibilityLabel={heading}>
      <s-stack gap="base">
        {action ? (
          <s-grid gridTemplateColumns="1fr auto" gap="small" alignItems="start">
            {title}
            {action}
          </s-grid>
        ) : (
          title
        )}
        {children}
      </s-stack>
    </s-section>
  );
}

function StepRow({
  title,
  detail,
  complete,
  current,
  action,
  doneLabel,
  nextLabel,
}: {
  title: string;
  detail: string;
  complete: boolean;
  current: boolean;
  action: ReactNode;
  doneLabel: string;
  nextLabel: string;
}) {
  return (
    <s-grid gridTemplateColumns="auto 1fr auto" gap="base" alignItems="center">
      <s-icon
        type={complete ? "check-circle" : "circle"}
        tone={complete ? "success" : "neutral"}
        color={complete ? "base" : "subdued"}
      />
      <s-stack gap="small-300">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-heading>{title}</s-heading>
          {complete ? (
            <s-badge tone="success" size="base" color="base">
              {doneLabel}
            </s-badge>
          ) : current ? (
            <s-badge tone="info" size="base" color="base">
              {nextLabel}
            </s-badge>
          ) : null}
        </s-stack>
        <s-paragraph color="subdued">{detail}</s-paragraph>
      </s-stack>
      {action}
    </s-grid>
  );
}

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const homeUi = useMemo(
    () => getHomeAdminUiStrings(adminUiLanguage),
    [adminUiLanguage],
  );
  const [searchParams] = useSearchParams();
  const nav = useCallback(
    (path: string) => mergeEmbedParamsForAppPath(path, searchParams),
    [searchParams],
  );
  const customersHref = nav("/app/customers");
  const formsHref = nav("/app/form-config");
  const settingsHref = nav("/app/settings");

  return (
    <s-page heading={adminUi.home} inlineSize="base">
      <s-button slot="primary-action" variant="primary" href={customersHref}>
        {adminUi.customers}
      </s-button>
      <s-button slot="secondary-actions" href={formsHref}>
        {adminUi.formBuilder}
      </s-button>
      <s-button slot="secondary-actions" href={settingsHref}>
        {adminUi.settings}
      </s-button>
      <s-query-container>
        <s-stack gap="base">
          <Suspense
            fallback={
              <s-section padding="base" accessibilityLabel={adminUi.loading}>
                <s-stack direction="inline" gap="base" alignItems="center">
                  <s-spinner accessibilityLabel={adminUi.loading} />
                  <s-text color="subdued">{adminUi.loadingEllipsis}</s-text>
                </s-stack>
              </s-section>
            }
          >
            <Await
              resolve={data.analytics}
              errorElement={
                <MetricsSection
                  analytics={null}
                  customersHref={customersHref}
                  ui={adminUi}
                  homeUi={homeUi}
                />
              }
            >
              {(resolved) => (
                <MetricsSection
                  analytics={resolved}
                  customersHref={customersHref}
                  ui={adminUi}
                  homeUi={homeUi}
                />
              )}
            </Await>
          </Suspense>
          <Suspense
            fallback={
              <s-section padding="base" accessibilityLabel={adminUi.loading}>
                <s-stack direction="inline" gap="base" alignItems="center">
                  <s-spinner accessibilityLabel={adminUi.loading} />
                  <s-text color="subdued">{adminUi.loadingEllipsis}</s-text>
                </s-stack>
              </s-section>
            }
          >
            <Await resolve={data.setupDiagnostics}>
              {(setup) => <IndexReady data={data} setup={setup} />}
            </Await>
          </Suspense>
        </s-stack>
      </s-query-container>
    </s-page>
  );
}

function IndexReady({
  data,
  setup,
}: {
  data: ReturnType<typeof useLoaderData<typeof loader>>;
  setup: HomeSetupDiagnostics;
}) {
  const {
    themeEditorUrl,
    formReviewed,
    settingsSaved,
    dbUnavailable,
    setupTasksTotal,
    billingPending,
    dpaAccepted,
    registrationPagePath,
  } = data;
  const {
    registrationPageThemeEditorUrl,
    registrationPageStorefrontUrl,
    registrationPageExists,
    registrationPagePublished,
    registrationPageUsesDedicatedTemplate,
    registrationPageTemplateExists,
    registrationFormOnDefaultPage,
    appEmbedEnabled,
    registrationFormBlockOnPage,
    themeSetupCheckAvailable,
    themeSupportsJsonTemplates,
  } = setup;

  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const homeUi = useMemo(
    () => getHomeAdminUiStrings(adminUiLanguage),
    [adminUiLanguage],
  );

  const revalidator = useRevalidator();
  const [searchParams] = useSearchParams();
  const legalHref = (() => {
    const legalParams = new URLSearchParams(searchParams);
    legalParams.set("section", "legal");
    return mergeEmbedParamsForAppPath("/app/settings", legalParams);
  })();
  const appEmbedFetcher = useFetcher<typeof action>();
  const registrationFetcher = useFetcher<typeof action>();
  const setupRefreshFetcher = useFetcher<typeof action>();

  const pendingAppEmbedOpenRef = useRef(false);
  const lastRegistrationResultRef = useRef<unknown>(null);
  const lastRegistrationSubmitIntentRef = useRef<string | null>(null);
  const registrationEditorOpenedRef = useRef(false);
  const lastSetupRefreshDataRef = useRef<unknown>(null);
  const lastSetupReloadAtRef = useRef(0);

  const [appEmbedNotice, setAppEmbedNotice] = useState<string | null>(null);
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [dismissedApps, setDismissedApps] = useState<string[]>([]);

  const [liveSetup, setLiveSetup] = useState<{
    appEmbedEnabled: boolean;
    registrationFormBlockOnPage: boolean;
    registrationFormOnDefaultPage: boolean;
    themeSetupCheckAvailable: boolean;
    themeSupportsJsonTemplates: boolean;
    registrationPageExists: boolean;
    registrationPagePublished: boolean;
    registrationPageUsesDedicatedTemplate: boolean;
    registrationPageTemplateExists: boolean;
    registrationPageThemeEditorUrl: string;
    registrationPageStorefrontUrl: string;
  } | null>(null);

  const [extensionSetup, setExtensionSetup] = useState({
    appEmbedEnabled: false,
    registrationFormBlockOnPage: false,
    loaded: false,
  });

  const nav = useCallback(
    (path: string) => mergeEmbedParamsForAppPath(path, searchParams),
    [searchParams],
  );
  const formsHref = nav("/app/form-config");
  const settingsHref = nav("/app/settings");

  const refreshExtensionSetup = useCallback(async () => {
    try {
      const shopifyGlobal = (globalThis as { shopify?: ShopifyAppHome }).shopify;
      if (!shopifyGlobal?.app?.extensions) return;
      const extensions = await shopifyGlobal.app.extensions();
      const parsed = parseThemeExtensionSetupStatus(Array.isArray(extensions) ? extensions : []);
      setExtensionSetup({
        appEmbedEnabled: parsed.appEmbedEnabled,
        registrationFormBlockOnPage: parsed.registrationFormBlockOnPage,
        loaded: true,
      });
    } catch (err) {
      console.warn("[Home] shopify.app.extensions() failed:", err);
    }
  }, []);

  const effectiveAppEmbedEnabled = liveSetup?.appEmbedEnabled ?? appEmbedEnabled;
  const effectiveRegistrationFormBlockOnPage =
    liveSetup?.registrationFormBlockOnPage ?? registrationFormBlockOnPage;
  const effectiveRegistrationFormOnDefaultPage =
    liveSetup?.registrationFormOnDefaultPage ?? registrationFormOnDefaultPage;
  const effectiveThemeSetupCheckAvailable =
    liveSetup?.themeSetupCheckAvailable ?? themeSetupCheckAvailable;
  const effectiveThemeSupportsJsonTemplates =
    liveSetup?.themeSupportsJsonTemplates ?? themeSupportsJsonTemplates;
  const effectiveRegistrationPageExists =
    liveSetup?.registrationPageExists ?? registrationPageExists;
  const effectiveRegistrationPagePublished =
    liveSetup?.registrationPagePublished ?? registrationPagePublished;
  const effectiveRegistrationPageUsesDedicatedTemplate =
    liveSetup?.registrationPageUsesDedicatedTemplate ?? registrationPageUsesDedicatedTemplate;
  const effectiveRegistrationPageTemplateExists =
    liveSetup?.registrationPageTemplateExists ?? registrationPageTemplateExists;
  const effectiveRegistrationPageThemeEditorUrl =
    liveSetup?.registrationPageThemeEditorUrl || registrationPageThemeEditorUrl;
  const effectiveRegistrationPageStorefrontUrl =
    liveSetup?.registrationPageStorefrontUrl || registrationPageStorefrontUrl;

  const appEmbedDone =
    (effectiveThemeSetupCheckAvailable && effectiveAppEmbedEnabled) ||
    (extensionSetup.loaded && extensionSetup.appEmbedEnabled);
  const registrationPageFormDone = isRegistrationPageSetupComplete({
    pageExists: effectiveRegistrationPageExists,
    pageUsesDedicatedTemplate: effectiveRegistrationPageUsesDedicatedTemplate,
    templateFileExists: effectiveRegistrationPageTemplateExists,
    blockOnTemplate: effectiveRegistrationFormBlockOnPage,
    themeCheckAvailable: effectiveThemeSetupCheckAvailable,
    extensionBlockActive: extensionSetup.loaded && extensionSetup.registrationFormBlockOnPage,
  });
  const formDone = formReviewed;
  const settingsDone = settingsSaved;

  const setupTasksComplete =
    Number(appEmbedDone) +
    Number(registrationPageFormDone) +
    Number(formDone) +
    Number(settingsDone);
  const setupComplete = setupTasksComplete >= setupTasksTotal;
  const nextStepIndex = [appEmbedDone, registrationPageFormDone, formDone, settingsDone].indexOf(
    false,
  );

  const setupRefreshing = setupRefreshFetcher.state !== "idle";

  const registrationBusyIntent =
    registrationFetcher.state !== "idle"
      ? String(
          registrationFetcher.formData?.get("intent") ??
            lastRegistrationSubmitIntentRef.current ??
            "",
        )
      : null;

  const reloadSetupStatus = useCallback(() => {
    if (setupRefreshFetcher.state !== "idle") return;
    void refreshExtensionSetup();
    // A successful POST fetcher already revalidates the page loaders.
    setupRefreshFetcher.submit({ intent: "refresh-setup" }, { method: "post" });
  }, [setupRefreshFetcher, refreshExtensionSetup]);

  const enableAppEmbed = useCallback(() => {
    setAppEmbedNotice(null);
    pendingAppEmbedOpenRef.current = true;
    if (themeEditorUrl) openThemeEditorUrl(themeEditorUrl);
    appEmbedFetcher.submit({ intent: "enable-app-embed" }, { method: "post" });
  }, [appEmbedFetcher, themeEditorUrl]);

  const submitCreateRegistrationTemplate = useCallback(() => {
    if (registrationFetcher.state !== "idle") return;
    setRegistrationNotice(homeUi.regPreparing);
    lastRegistrationResultRef.current = null;
    lastRegistrationSubmitIntentRef.current = "create-registration-template";
    registrationEditorOpenedRef.current = false;
    registrationFetcher.submit({ intent: "create-registration-template" }, { method: "post" });
  }, [registrationFetcher, homeUi.regPreparing]);

  useEffect(() => {
    void refreshExtensionSetup();
  }, [refreshExtensionSetup]);

  useEffect(() => {
    if (setupRefreshFetcher.state !== "idle") return;
    const result = setupRefreshFetcher.data;
    if (!result || !("intent" in result) || result.intent !== "refresh-setup" || !result.ok) {
      return;
    }
    if (lastSetupRefreshDataRef.current === result) return;
    lastSetupRefreshDataRef.current = result;
    setLiveSetup({
      appEmbedEnabled: result.appEmbedEnabled,
      registrationFormBlockOnPage: result.registrationFormBlockOnPage,
      registrationFormOnDefaultPage: result.registrationFormOnDefaultPage,
      themeSetupCheckAvailable: result.themeSetupCheckAvailable,
      themeSupportsJsonTemplates: result.themeSupportsJsonTemplates,
      registrationPageExists: result.registrationPageExists,
      registrationPagePublished: result.registrationPagePublished,
      registrationPageUsesDedicatedTemplate: result.registrationPageUsesDedicatedTemplate,
      registrationPageTemplateExists: result.registrationPageTemplateExists,
      registrationPageThemeEditorUrl: result.registrationPageThemeEditorUrl,
      registrationPageStorefrontUrl: result.registrationPageStorefrontUrl,
    });
  }, [setupRefreshFetcher.state, setupRefreshFetcher.data]);

  useEffect(() => {
    if (!billingPending) return;
    const timer = window.setInterval(() => revalidator.revalidate(), 2000);
    return () => window.clearInterval(timer);
  }, [billingPending, revalidator]);

  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastSetupReloadAtRef.current < 3000) return;
      lastSetupReloadAtRef.current = now;
      reloadSetupStatus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reloadSetupStatus]);

  useEffect(() => {
    if (!pendingAppEmbedOpenRef.current) return;
    if (appEmbedFetcher.state !== "idle") return;
    pendingAppEmbedOpenRef.current = false;

    if (!appEmbedFetcher.data?.ok || appEmbedFetcher.data.intent !== "enable-app-embed") {
      setAppEmbedNotice(homeUi.appEmbedFailed);
      return;
    }

    if (appEmbedFetcher.data.savedViaApi) {
      setLiveSetup((prev) => ({
        appEmbedEnabled: true,
        registrationFormBlockOnPage:
          prev?.registrationFormBlockOnPage ?? effectiveRegistrationFormBlockOnPage,
        registrationFormOnDefaultPage:
          prev?.registrationFormOnDefaultPage ?? effectiveRegistrationFormOnDefaultPage,
        themeSetupCheckAvailable: true,
        themeSupportsJsonTemplates:
          prev?.themeSupportsJsonTemplates ?? effectiveThemeSupportsJsonTemplates,
        registrationPageExists:
          prev?.registrationPageExists ?? effectiveRegistrationPageExists,
        registrationPagePublished:
          prev?.registrationPagePublished ?? effectiveRegistrationPagePublished,
        registrationPageUsesDedicatedTemplate:
          prev?.registrationPageUsesDedicatedTemplate ??
          effectiveRegistrationPageUsesDedicatedTemplate,
        registrationPageTemplateExists:
          prev?.registrationPageTemplateExists ?? effectiveRegistrationPageTemplateExists,
        registrationPageThemeEditorUrl:
          prev?.registrationPageThemeEditorUrl || effectiveRegistrationPageThemeEditorUrl,
        registrationPageStorefrontUrl:
          prev?.registrationPageStorefrontUrl || effectiveRegistrationPageStorefrontUrl,
      }));
      setAppEmbedNotice(homeUi.appEmbedOk);
      void refreshExtensionSetup();
      return;
    }

    setAppEmbedNotice(homeUi.appEmbedEditorHint);
  }, [
    appEmbedFetcher.state,
    appEmbedFetcher.data,
    homeUi.appEmbedFailed,
    homeUi.appEmbedOk,
    homeUi.appEmbedEditorHint,
    refreshExtensionSetup,
    effectiveRegistrationFormBlockOnPage,
    effectiveRegistrationFormOnDefaultPage,
    effectiveThemeSupportsJsonTemplates,
    effectiveRegistrationPageExists,
    effectiveRegistrationPagePublished,
    effectiveRegistrationPageUsesDedicatedTemplate,
    effectiveRegistrationPageTemplateExists,
    effectiveRegistrationPageThemeEditorUrl,
    effectiveRegistrationPageStorefrontUrl,
  ]);

  useEffect(() => {
    if (registrationFetcher.state !== "idle") return;
    const result = registrationFetcher.data;
    if (!result || result === lastRegistrationResultRef.current) return;
    lastRegistrationResultRef.current = result;
    if (!("intent" in result)) return;

    if (
      result.ok &&
      (result.intent === "create-registration-template" ||
        result.intent === "add-registration-form") &&
      "formSavedViaApi" in result &&
      result.formSavedViaApi === true &&
      result.pageExists &&
      result.templateExists &&
      !result.needsEditorSave
    ) {
      setLiveSetup((prev) => ({
        appEmbedEnabled: prev?.appEmbedEnabled ?? effectiveAppEmbedEnabled,
        registrationFormBlockOnPage: true,
        registrationFormOnDefaultPage:
          prev?.registrationFormOnDefaultPage ?? effectiveRegistrationFormOnDefaultPage,
        themeSetupCheckAvailable: true,
        themeSupportsJsonTemplates:
          prev?.themeSupportsJsonTemplates ?? effectiveThemeSupportsJsonTemplates,
        registrationPageExists: true,
        registrationPagePublished:
          ("pagePublished" in result && result.pagePublished) ||
          prev?.registrationPagePublished ||
          effectiveRegistrationPagePublished,
        registrationPageUsesDedicatedTemplate: true,
        registrationPageTemplateExists: true,
        registrationPageThemeEditorUrl:
          prev?.registrationPageThemeEditorUrl || effectiveRegistrationPageThemeEditorUrl,
        registrationPageStorefrontUrl:
          prev?.registrationPageStorefrontUrl || effectiveRegistrationPageStorefrontUrl,
      }));
    }

    queueMicrotask(() => {
      void refreshExtensionSetup();
    });

    if (!result.ok) {
      setRegistrationNotice(homeUi.regFailed);
      return;
    }

    if (result.intent === "create-registration-template") {
      if (!result.pageExists) {
        setRegistrationNotice(homeUi.regPageFailed);
        return;
      }
      if (result.openUrl && !registrationEditorOpenedRef.current) {
        openThemeEditorUrl(result.openUrl);
        registrationEditorOpenedRef.current = true;
      }
      if (result.needsManualTemplate) {
        setRegistrationNotice(
          formatHomeUiString(homeUi.regPageReady, { path: registrationPagePath }),
        );
        return;
      }
      if ("blockOnTemplate" in result && result.blockOnTemplate) {
        setRegistrationNotice(
          `${"pageCreated" in result && result.pageCreated ? homeUi.pageCreated : ""}${homeUi.regTemplateReady}`,
        );
        return;
      }
      setRegistrationNotice(
        `${"pageCreated" in result && result.pageCreated ? homeUi.pageCreated : ""}${homeUi.regEditorSave}`,
      );
    }

    if (result.intent === "add-registration-form") {
      if (result.openUrl) openThemeEditorUrl(result.openUrl);
      if (result.needsManualTemplate) {
        setRegistrationNotice(homeUi.regManualTemplate);
        return;
      }
      if (result.blockOnTemplate && "savedViaApi" in result && result.savedViaApi) {
        setRegistrationNotice(homeUi.regFormAdded);
        return;
      }
      if (result.needsEditorSave) {
        setRegistrationNotice(homeUi.regPublish);
        return;
      }
      if (result.blockOnTemplate) {
        setRegistrationNotice(homeUi.regAlreadyThere);
        return;
      }
      setRegistrationNotice(homeUi.regEditorOpened);
    }
  }, [
    registrationFetcher.state,
    registrationFetcher.data,
    homeUi,
    refreshExtensionSetup,
    effectiveAppEmbedEnabled,
    effectiveRegistrationFormOnDefaultPage,
    effectiveThemeSupportsJsonTemplates,
    effectiveRegistrationPagePublished,
    effectiveRegistrationPageThemeEditorUrl,
    effectiveRegistrationPageStorefrontUrl,
    registrationPagePath,
  ]);

  const banner = (() => {
    if (dbUnavailable) {
      return (
        <s-banner tone="critical" heading={homeUi.bannerDbHeading}>
          {homeUi.bannerDbBody}
        </s-banner>
      );
    }
    if (billingPending) {
      return (
        <s-banner tone="info" heading={adminUi.activatingPlan}>
          {homeUi.bannerActivatingBody}
        </s-banner>
      );
    }
    if (effectiveThemeSetupCheckAvailable && !effectiveThemeSupportsJsonTemplates) {
      return (
        <s-banner tone="warning" heading={adminUi.incompatibleTheme}>
          {homeUi.bannerIncompatibleBody}
        </s-banner>
      );
    }
    if (effectiveRegistrationFormOnDefaultPage) {
      return (
        <s-banner tone="warning" heading={adminUi.formOnWrongPage}>
          {homeUi.bannerFormWrongBody}
        </s-banner>
      );
    }
    if (appEmbedNotice) {
      return (
        <s-banner tone={appEmbedNotice === homeUi.appEmbedFailed ? "warning" : "success"}
          heading={adminUi.appEmbed}
          dismissible
          onDismiss={() => setAppEmbedNotice(null)}
        >
          {appEmbedNotice}
        </s-banner>
      );
    }
    if (registrationNotice) {
      return (
        <s-banner tone={
            registrationNotice === homeUi.regFailed ||
            registrationNotice === homeUi.regPageFailed ||
            registrationNotice === homeUi.regManualTemplate
              ? "warning"
              : "success"
          }
          heading={adminUi.registrationPage}
          dismissible
          onDismiss={() => setRegistrationNotice(null)}
        >
          {registrationNotice}
        </s-banner>
      );
    }
    if (!effectiveThemeSetupCheckAvailable && !extensionSetup.loaded) {
      return (
        <s-banner tone="info" heading={adminUi.themeStatusUnavailable}>
          {homeUi.bannerThemeStatusBody}
        </s-banner>
      );
    }
    return null;
  })();

  return (
    <s-stack gap="base">
      {banner}

      <HomeBlock
        heading={adminUi.getStarted}
        subheading={
          setupComplete ? homeUi.getStartedComplete : homeUi.getStartedIncomplete
        }
        action={
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-badge
              tone={setupComplete ? "success" : "info"}
              size="base"
              color="base"
            >
              {formatHomeUiString(homeUi.setupProgress, {
                done: setupTasksComplete,
                total: setupTasksTotal,
              })}
            </s-badge>
            <s-button
              type="button"
              accessibilityLabel={homeUi.refreshStatusAria}
              variant="tertiary"
              tone="neutral"
              icon="refresh"
              loading={setupRefreshing}
              disabled={setupRefreshing}
              onClick={reloadSetupStatus}
            />
          </s-stack>
        }
      >
        <s-stack gap="base">
          <StepRow
            title={homeUi.step1Title}
            detail={homeUi.step1Detail}
            complete={appEmbedDone}
            current={nextStepIndex === 0}
            doneLabel={homeUi.doneBadge}
            nextLabel={homeUi.nextBadge}
            action={
              appEmbedDone ? (
                <s-button href={themeEditorUrl} target="_blank" variant="tertiary">
                  {homeUi.themeEditor}
                </s-button>
              ) : (
                <s-button
                  type="button"
                  variant="primary"
                  loading={appEmbedFetcher.state !== "idle"}
                  onClick={enableAppEmbed}
                >
                  {homeUi.enable}
                </s-button>
              )
            }
          />
          <s-divider />
          <StepRow
            title={homeUi.step2Title}
            detail={
              registrationBusyIntent === "create-registration-template"
                ? homeUi.step2Preparing
                : homeUi.step2Detail
            }
            complete={registrationPageFormDone}
            current={nextStepIndex === 1}
            doneLabel={homeUi.doneBadge}
            nextLabel={homeUi.nextBadge}
            action={
              registrationPageFormDone ? (
                <s-button
                  href={effectiveRegistrationPageThemeEditorUrl || themeEditorUrl}
                  target="_blank"
                  variant="tertiary"
                >
                  {homeUi.themeEditor}
                </s-button>
              ) : (
                <s-button
                  type="button"
                  variant="primary"
                  loading={registrationBusyIntent === "create-registration-template"}
                  disabled={registrationBusyIntent === "create-registration-template"}
                  onClick={submitCreateRegistrationTemplate}
                >
                  {homeUi.setUp}
                </s-button>
              )
            }
          />
          <s-divider />
          <StepRow
            title={homeUi.step3Title}
            detail={homeUi.step3Detail}
            complete={formDone}
            current={nextStepIndex === 2}
            doneLabel={homeUi.doneBadge}
            nextLabel={homeUi.nextBadge}
            action={
              <s-button href={formsHref} variant={formDone ? "tertiary" : "primary"}>
                {formDone ? adminUi.formBuilder : homeUi.open}
              </s-button>
            }
          />
          <s-divider />
          <StepRow
            title={homeUi.step4Title}
            detail={homeUi.step4Detail}
            complete={settingsDone}
            current={nextStepIndex === 3}
            doneLabel={homeUi.doneBadge}
            nextLabel={homeUi.nextBadge}
            action={
              <s-button href={settingsHref} variant={settingsDone ? "tertiary" : "primary"}>
                {settingsDone ? adminUi.settings : homeUi.open}
              </s-button>
            }
          />
        </s-stack>
      </HomeBlock>

      {(() => {
        const visibleApps = FEATURED_APPS.filter((app) => !dismissedApps.includes(app.name));
        if (visibleApps.length === 0) return null;
        return (
          <HomeBlock heading={homeUi.recommendedApps}>
            <s-grid
              gridTemplateColumns={
                visibleApps.length === 1
                  ? "1fr"
                  : "repeat(auto-fit, minmax(240px, 1fr))"
              }
              gap="base"
            >
              {visibleApps.map((app) => (
                <s-box
                  key={app.href}
                  border="base"
                  borderRadius="base"
                  padding="base"
                >
                  <s-grid
                    gridTemplateColumns="1fr auto"
                    gap="small-200"
                    alignItems="start"
                  >
                    <s-clickable
                      href={app.href}
                      target="_blank"
                      accessibilityLabel={`${homeUi.viewApp}: ${app.name}`}
                    >
                      <s-grid
                        gridTemplateColumns="auto 1fr auto"
                        gap="base"
                        alignItems="start"
                      >
                        <s-thumbnail
                          size="small"
                          src={app.icon}
                          alt={`${app.name} icon`}
                        />
                        <s-box>
                          <s-heading>{app.name}</s-heading>
                          <s-paragraph color="subdued">{app.price}</s-paragraph>
                          <s-paragraph color="subdued">{app.description}</s-paragraph>
                        </s-box>
                        <s-icon type="external" color="subdued" />
                      </s-grid>
                    </s-clickable>
                    <s-button
                      type="button"
                      accessibilityLabel={formatHomeUiString(homeUi.dismissApp, {
                        name: app.name,
                      })}
                      variant="tertiary"
                      tone="neutral"
                      icon="x"
                      onClick={() =>
                        setDismissedApps((prev) => [...prev, app.name])
                      }
                    />
                  </s-grid>
                </s-box>
              ))}
            </s-grid>
          </HomeBlock>
        );
      })()}

      <s-stack alignItems="center" paddingBlock="large" gap="small-200">
        {dpaAccepted === false ? (
          <s-text color="subdued" fontSize="small">
            {homeUi.dpaFooter}{" "}
            <s-link href={legalHref}>Settings → Legal</s-link>
          </s-text>
        ) : null}
        <s-text color="subdued">
          {homeUi.needHelp}{" "}
          <s-link href={SETUP_TUTORIAL_URL} target="_blank">
            {homeUi.watchSetupVideo}
          </s-link>{" "}
          or{" "}
          <s-link href={APP_URL} target="_blank">
            {homeUi.contactSupport}
          </s-link>
          .
        </s-text>
      </s-stack>
    </s-stack>
  );
}
