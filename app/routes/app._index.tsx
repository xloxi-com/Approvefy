import { Suspense, useCallback, useEffect, useId, useRef, useState, memo, type ReactNode } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Await, useFetcher, useLoaderData, useNavigate, Link, useRevalidator } from "react-router";
import {
  Page,
  Text,
  Card,
  BlockStack,
  Button,
  Box,
  InlineStack,
  Icon,
  ProgressBar,
  Banner,
  Layout,
  Badge,
  InlineGrid,
  Divider,
  Toast,
} from "@shopify/polaris";
import {
  CheckCircleIcon,
  ViewIcon,
  ThemeEditIcon,
  PageIcon,
  FormsIcon,
  SettingsIcon,
  RefreshIcon,
  ClipboardIcon,
} from "@shopify/polaris-icons";
import { APP_DISPLAY_NAME, APP_URL } from "../lib/app-constants";
import { REGISTRATION_PAGE_HANDLE } from "../lib/registration-page.constants";
import { parseThemeExtensionSetupStatus } from "../lib/theme-extension-setup-status";
import { openThemeEditorUrl } from "../lib/open-theme-editor.client";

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
  denied?: number;
} | null;

const SETUP_TUTORIAL_URL = "https://youtu.be/HH3PXhFb0Iw";

function countsFromAnalytics(analytics: HomeAnalytics): {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
} {
  if (!analytics) {
    return { pending: 0, approved: 0, rejected: 0, total: 0 };
  }
  const total = analytics.total ?? 0;
  const pending = analytics.pending ?? 0;
  const denied = analytics.denied ?? 0;
  const approved = Math.max(0, total - pending - denied);
  return { pending, approved, rejected: denied, total };
}

const MetricCard = memo(function MetricCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: "caution" | "success" | "critical" | "subdued";
}) {
  return (
    <Card>
      <BlockStack gap="200">
        <Text as="p" variant="bodySm" tone="subdued">
          {label}
        </Text>
        <Text as="p" variant="headingLg" tone={tone}>
          {value}
        </Text>
      </BlockStack>
    </Card>
  );
});

const MetricsRow = memo(function MetricsRow({
  analytics,
  formsCount,
}: {
  analytics: HomeAnalytics;
  formsCount: number;
}) {
  const { pending, approved, total } = countsFromAnalytics(analytics);
  const loading = analytics == null;

  return (
    <InlineGrid columns={{ xs: 2, sm: 2, md: 4 }} gap="400">
      <MetricCard label="Registrations" value={loading ? "—" : total} />
      <MetricCard label="Pending" value={loading ? "—" : pending} tone="caution" />
      <MetricCard label="Approved" value={loading ? "—" : approved} tone="success" />
      <MetricCard label="Forms" value={formsCount} />
    </InlineGrid>
  );
});

function SetupStep({
  step,
  icon,
  title,
  description,
  complete,
  optional,
  actions,
  footer,
}: {
  step: number;
  icon: typeof ThemeEditIcon;
  title: string;
  description: ReactNode;
  complete?: boolean;
  optional?: boolean;
  actions: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card padding="0">
      <Box padding="500">
        <BlockStack gap="400">
          <InlineStack align="space-between" blockAlign="start" wrap gap="300">
            <InlineStack gap="400" blockAlign="start" wrap={false}>
              <Box
                minWidth="36px"
                minHeight="36px"
                borderRadius="full"
                background={complete ? "bg-fill-success-secondary" : "bg-surface-secondary"}
                padding="200"
              >
                <InlineStack align="center" blockAlign="center">
                  {complete ? (
                    <Icon source={CheckCircleIcon} tone="success" accessibilityLabel="Completed" />
                  ) : (
                    <Icon source={icon} tone="subdued" accessibilityLabel="" />
                  )}
                </InlineStack>
              </Box>
              <BlockStack gap="100">
                <InlineStack gap="200" blockAlign="center" wrap>
                  <Text as="span" variant="bodySm" tone="subdued">
                    Step {step}
                  </Text>
                  {complete ? (
                    <Badge tone="success">Done</Badge>
                  ) : optional ? (
                    <Badge tone="info">Required</Badge>
                  ) : (
                    <Badge tone="attention">To do</Badge>
                  )}
                </InlineStack>
                <Text as="h3" variant="headingSm">
                  {title}
                </Text>
              </BlockStack>
            </InlineStack>
          </InlineStack>
          {typeof description === "string" ? (
            <Text as="p" variant="bodyMd" tone="subdued">
              {description}
            </Text>
          ) : (
            description
          )}
          <InlineStack gap="300" wrap blockAlign="center">
            {actions}
          </InlineStack>
        </BlockStack>
      </Box>
      {footer ? (
        <Box
          background="bg-surface-secondary"
          paddingInline="500"
          paddingBlock="300"
          borderBlockStartWidth="025"
          borderColor="border"
        >
          {footer}
        </Box>
      ) : null}
    </Card>
  );
}

export default function Index() {
  const {
    themeEditorUrl,
    storefrontUrl,
    formsCount,
    formReviewed,
    settingsSaved,
    dbUnavailable,
    setupTasksTotal,
    analytics,
    billingPending,
    registrationPagePath,
    registrationPageThemeEditorUrl,
    registrationPageStorefrontUrl,
    registrationPagePublished,
    registrationFormOnDefaultPage,
    appEmbedEnabled,
    registrationFormBlockOnPage,
    themeSetupCheckAvailable,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const appEmbedFetcher = useFetcher<typeof action>();
  const registrationFetcher = useFetcher<typeof action>();
  const setupRefreshFetcher = useFetcher<typeof action>();
  const pendingAppEmbedOpenRef = useRef(false);
  const lastRegistrationResultRef = useRef<unknown>(null);
  const lastRegistrationSubmitIntentRef = useRef<string | null>(null);
  /** Prevents opening a second theme-editor tab after we already opened one on click. */
  const registrationEditorOpenedRef = useRef(false);
  const lastSetupRefreshDataRef = useRef<unknown>(null);
  const [appEmbedNotice, setAppEmbedNotice] = useState<string | null>(null);
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [copiedTemplateNameToast, setCopiedTemplateNameToast] = useState(false);
  const progressLabelId = useId();

  const copyTemplateName = useCallback(() => {
    void navigator.clipboard.writeText(REGISTRATION_PAGE_HANDLE).then(
      () => setCopiedTemplateNameToast(true),
      () => {
        try {
          const el = document.createElement("textarea");
          el.value = REGISTRATION_PAGE_HANDLE;
          document.body.appendChild(el);
          el.select();
          document.execCommand("copy");
          document.body.removeChild(el);
          setCopiedTemplateNameToast(true);
        } catch {
          /* ignore */
        }
      },
    );
  }, []);

  type LiveSetupStatus = {
    appEmbedEnabled: boolean;
    registrationFormBlockOnPage: boolean;
    registrationFormOnDefaultPage: boolean;
    themeSetupCheckAvailable: boolean;
    registrationPagePublished: boolean;
    registrationPageThemeEditorUrl: string;
    registrationPageStorefrontUrl: string;
  };

  const [liveSetup, setLiveSetup] = useState<LiveSetupStatus | null>(null);
  const [extensionSetup, setExtensionSetup] = useState({
    appEmbedEnabled: false,
    registrationFormBlockOnPage: false,
    loaded: false,
  });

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
  const effectiveRegistrationPagePublished =
    liveSetup?.registrationPagePublished ?? registrationPagePublished;
  const effectiveRegistrationPageThemeEditorUrl =
    liveSetup?.registrationPageThemeEditorUrl || registrationPageThemeEditorUrl;
  const effectiveRegistrationPageStorefrontUrl =
    liveSetup?.registrationPageStorefrontUrl || registrationPageStorefrontUrl;

  const serverAppEmbedDone =
    effectiveThemeSetupCheckAvailable && effectiveAppEmbedEnabled;
  const clientAppEmbedDone =
    extensionSetup.loaded && extensionSetup.appEmbedEnabled;
  const appEmbedDone = serverAppEmbedDone || clientAppEmbedDone;

  const serverRegistrationFormDone =
    effectiveThemeSetupCheckAvailable && effectiveRegistrationFormBlockOnPage;
  const clientRegistrationFormDone =
    extensionSetup.loaded && extensionSetup.registrationFormBlockOnPage;
  const registrationPageFormDone = serverRegistrationFormDone || clientRegistrationFormDone;
  const formDone = formReviewed;
  const settingsDone = settingsSaved;

  const setupTasksComplete =
    (appEmbedDone ? 1 : 0) +
    (registrationPageFormDone ? 1 : 0) +
    (formDone ? 1 : 0) +
    (settingsDone ? 1 : 0);

  const progressPercent = setupTasksTotal
    ? Math.min(100, Math.round((100 * setupTasksComplete) / setupTasksTotal))
    : 0;

  const setupRefreshing = setupRefreshFetcher.state !== "idle";

  useEffect(() => {
    void refreshExtensionSetup();
  }, [refreshExtensionSetup]);

  const lastSetupReloadAtRef = useRef(0);

  const reloadSetupStatus = useCallback(() => {
    void refreshExtensionSetup();
    setupRefreshFetcher.submit({ intent: "refresh-setup" }, { method: "post" });
    revalidator.revalidate();
  }, [setupRefreshFetcher, refreshExtensionSetup, revalidator]);

  useEffect(() => {
    if (setupRefreshFetcher.state !== "idle") return;
    const result = setupRefreshFetcher.data;
    if (
      !result ||
      !("intent" in result) ||
      result.intent !== "refresh-setup" ||
      !result.ok
    ) {
      return;
    }
    if (lastSetupRefreshDataRef.current === result) return;
    lastSetupRefreshDataRef.current = result;
    setLiveSetup({
      appEmbedEnabled: result.appEmbedEnabled,
      registrationFormBlockOnPage: result.registrationFormBlockOnPage,
      registrationFormOnDefaultPage: result.registrationFormOnDefaultPage,
      themeSetupCheckAvailable: result.themeSetupCheckAvailable,
      registrationPagePublished: result.registrationPagePublished,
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

  const enableAppEmbed = useCallback(() => {
    setAppEmbedNotice(null);
    pendingAppEmbedOpenRef.current = true;
    // Open editor on the click gesture so the tab isn't blocked; API runs in parallel.
    if (themeEditorUrl) {
      openThemeEditorUrl(themeEditorUrl);
    }
    appEmbedFetcher.submit({ intent: "enable-app-embed" }, { method: "post" });
  }, [appEmbedFetcher, themeEditorUrl]);

  useEffect(() => {
    if (!pendingAppEmbedOpenRef.current) return;
    if (appEmbedFetcher.state !== "idle") return;

    pendingAppEmbedOpenRef.current = false;

    if (!appEmbedFetcher.data?.ok || appEmbedFetcher.data.intent !== "enable-app-embed") {
      setAppEmbedNotice("Couldn't enable app embed. Refresh and try again.");
      return;
    }

    // Optimistic UI only — skip heavy refresh-setup + full revalidate (was making the button feel stuck).
    if (appEmbedFetcher.data.savedViaApi) {
      setLiveSetup((prev) => ({
        appEmbedEnabled: true,
        registrationFormBlockOnPage:
          prev?.registrationFormBlockOnPage ?? effectiveRegistrationFormBlockOnPage,
        registrationFormOnDefaultPage:
          prev?.registrationFormOnDefaultPage ?? effectiveRegistrationFormOnDefaultPage,
        themeSetupCheckAvailable: true,
        registrationPagePublished:
          prev?.registrationPagePublished ?? effectiveRegistrationPagePublished,
        registrationPageThemeEditorUrl:
          prev?.registrationPageThemeEditorUrl || effectiveRegistrationPageThemeEditorUrl,
        registrationPageStorefrontUrl:
          prev?.registrationPageStorefrontUrl || effectiveRegistrationPageStorefrontUrl,
      }));
      setAppEmbedNotice("App embed enabled.");
      void refreshExtensionSetup();
      return;
    }

    setAppEmbedNotice(
      "Theme editor opened. Turn on Approvefy under App embeds and click Save.",
    );
  }, [appEmbedFetcher.state, appEmbedFetcher.data, refreshExtensionSetup, effectiveRegistrationFormBlockOnPage, effectiveRegistrationFormOnDefaultPage, effectiveRegistrationPagePublished, effectiveRegistrationPageThemeEditorUrl, effectiveRegistrationPageStorefrontUrl]);

  const submitCreateRegistrationTemplate = useCallback(() => {
    setRegistrationNotice(null);
    setRegistrationNotice("Setting up registration page…");
    lastRegistrationResultRef.current = null;
    lastRegistrationSubmitIntentRef.current = "create-registration-template";
    registrationEditorOpenedRef.current = false;
    // Wait for page + template + form block, then open one theme editor tab.
    registrationFetcher.submit({ intent: "create-registration-template" }, { method: "post" });
  }, [registrationFetcher]);

  const submitAddRegistrationForm = useCallback(() => {
    setRegistrationNotice(null);
    setRegistrationNotice("Adding registration form…");
    lastRegistrationResultRef.current = null;
    lastRegistrationSubmitIntentRef.current = "add-registration-form";
    registrationFetcher.submit({ intent: "add-registration-form" }, { method: "post" });
  }, [registrationFetcher]);

  const registrationBusyIntent =
    registrationFetcher.state !== "idle"
      ? String(
          registrationFetcher.formData?.get("intent") ??
            lastRegistrationSubmitIntentRef.current ??
            "",
        )
      : null;

  useEffect(() => {
    if (registrationFetcher.state !== "idle") return;

    const result = registrationFetcher.data;
    if (!result || result === lastRegistrationResultRef.current) return;
    lastRegistrationResultRef.current = result;

    if (!("intent" in result)) return;

    if (
      result.ok &&
      (result.intent === "create-registration-template" || result.intent === "add-registration-form") &&
      "blockOnTemplate" in result &&
      result.blockOnTemplate
    ) {
      setExtensionSetup((prev) => ({
        ...prev,
        registrationFormBlockOnPage: true,
        loaded: true,
      }));
      setLiveSetup((prev) => ({
        appEmbedEnabled: prev?.appEmbedEnabled ?? effectiveAppEmbedEnabled,
        registrationFormBlockOnPage: true,
        registrationFormOnDefaultPage:
          prev?.registrationFormOnDefaultPage ?? effectiveRegistrationFormOnDefaultPage,
        themeSetupCheckAvailable: true,
        registrationPagePublished:
          ("pagePublished" in result && result.pagePublished) ||
          prev?.registrationPagePublished ||
          effectiveRegistrationPagePublished,
        registrationPageThemeEditorUrl:
          prev?.registrationPageThemeEditorUrl || effectiveRegistrationPageThemeEditorUrl,
        registrationPageStorefrontUrl:
          prev?.registrationPageStorefrontUrl || effectiveRegistrationPageStorefrontUrl,
      }));
    } else if (result.ok && result.intent === "create-registration-template" && "blockOnTemplate" in result) {
      setExtensionSetup((prev) => ({
        ...prev,
        registrationFormBlockOnPage: prev.registrationFormBlockOnPage || result.blockOnTemplate === true,
        loaded: true,
      }));
    }

    queueMicrotask(() => {
      void refreshExtensionSetup();
    });

    if (!result.ok) {
      setRegistrationNotice("Setup failed. Refresh and try again.");
      return;
    }

    if (result.intent === "create-registration-template") {
      if (!result.pageExists) {
        setRegistrationNotice("Couldn't create the page. Check Pages permissions.");
        return;
      }

      // One tab only — open after setup finishes with the correct deep link.
      if (result.openUrl && !registrationEditorOpenedRef.current) {
        openThemeEditorUrl(result.openUrl);
        registrationEditorOpenedRef.current = true;
      }

      if (result.needsManualTemplate) {
        setRegistrationNotice(
          `Page ready at ${registrationPagePath}. Theme editor opened — create a new template and name it exactly "customer-registration", then add Registration Form under Apps, then click Save.`,
        );
        return;
      }

      if ("blockOnTemplate" in result && result.blockOnTemplate) {
        setRegistrationNotice(
          `${"pageCreated" in result && result.pageCreated ? "Page created. " : ""}Template & Registration Form ready. Click Save in the theme editor.`,
        );
        return;
      }

      setRegistrationNotice(
        `${"pageCreated" in result && result.pageCreated ? "Page created. " : ""}Theme editor opened with Registration Form ready to add. Click Save.`,
      );
    }

    if (result.intent === "add-registration-form") {
      if (result.openUrl) {
        openThemeEditorUrl(result.openUrl);
      }
      if (result.needsManualTemplate) {
        setRegistrationNotice("Create the template in the theme editor, then try again.");
        return;
      }
      if (
        result.blockOnTemplate &&
        "savedViaApi" in result &&
        result.savedViaApi
      ) {
        setRegistrationNotice("Form added. Review in the theme editor.");
        return;
      }
      if (result.needsEditorSave) {
        setRegistrationNotice("Theme editor opened. Click Save to publish the form.");
        return;
      }
      if (result.blockOnTemplate) {
        setRegistrationNotice("Form is already on the registration page.");
        return;
      }
      setRegistrationNotice("Theme editor opened.");
    }
  }, [registrationFetcher.state, registrationFetcher.data, refreshExtensionSetup, effectiveAppEmbedEnabled, effectiveRegistrationFormOnDefaultPage, effectiveRegistrationPagePublished, effectiveRegistrationPageThemeEditorUrl, effectiveRegistrationPageStorefrontUrl, registrationPageThemeEditorUrl, themeEditorUrl, registrationPagePath]);

  return (
    <Page
      title={APP_DISPLAY_NAME}
      subtitle="B2B registration and approvals"
      primaryAction={{
        content: "Customers",
        onAction: () => navigate("/app/customers"),
      }}
      secondaryActions={[
        { content: "Form Builder", onAction: () => navigate("/app/form-config") },
        { content: "Settings", onAction: () => navigate("/app/settings") },
        { content: "Support", url: APP_URL, external: true },
      ]}
    >
      <Layout>
        {billingPending && (
          <Layout.Section>
            <Banner tone="info" title="Activating plan">
              Confirming your subscription. This page will refresh shortly.
            </Banner>
          </Layout.Section>
        )}

        {dbUnavailable && (
          <Layout.Section>
            <Banner tone="critical" title="Database unavailable">
              <p style={{ margin: 0 }}>
                Setup data couldn&apos;t load. Check{" "}
                <Text as="span" variant="bodyMd" fontWeight="semibold">
                  DATABASE_URL
                </Text>{" "}
                and{" "}
                <Text as="span" variant="bodyMd" fontWeight="semibold">
                  DIRECT_URL
                </Text>
                , then redeploy.
              </p>
            </Banner>
          </Layout.Section>
        )}

        <Layout.Section>
          <Suspense
            fallback={
              <InlineGrid columns={{ xs: 2, sm: 2, md: 4 }} gap="400">
                {[1, 2, 3, 4].map((n) => (
                  <Card key={n}>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Loading…
                    </Text>
                  </Card>
                ))}
              </InlineGrid>
            }
          >
            <Await
              resolve={analytics}
              errorElement={
                <MetricsRow analytics={null} formsCount={formsCount} />
              }
            >
              {(resolved) => <MetricsRow analytics={resolved} formsCount={formsCount} />}
            </Await>
          </Suspense>
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">
                  Getting started
                </Text>
                <Text as="p" variant="bodyMd" tone="subdued">
                  Finish these steps to publish your registration form.
                </Text>
              </BlockStack>
              <Divider />
              <InlineStack align="space-between" blockAlign="center" wrap gap="300">
                <Text id={progressLabelId} as="span" variant="bodySm" fontWeight="medium">
                  {setupTasksComplete} of {setupTasksTotal} steps done
                </Text>
                <InlineStack gap="200" blockAlign="center" wrap={false}>
                  <Text as="span" variant="bodySm" tone="subdued">
                    {progressPercent}%
                  </Text>
                  <Button
                    icon={RefreshIcon}
                    variant="plain"
                    accessibilityLabel="Reload setup status"
                    onClick={reloadSetupStatus}
                    loading={setupRefreshing}
                    disabled={setupRefreshing}
                  />
                </InlineStack>
              </InlineStack>
              <ProgressBar
                progress={progressPercent}
                tone="primary"
                size="small"
                ariaLabelledBy={progressLabelId}
              />
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <BlockStack gap="400">
            {effectiveRegistrationFormOnDefaultPage && (
              <Banner tone="warning" title="Form on wrong template">
                Registration Form is on <Text as="span" variant="bodyMd" fontWeight="semibold">Default page</Text>.
                Remove it there (Template → Apps → Registration Form), click Save, then run{" "}
                <Text as="span" variant="bodyMd" fontWeight="semibold">
                  Set up registration page
                </Text>.
              </Banner>
            )}
            {appEmbedNotice ? (
              <Banner
                tone={appEmbedNotice.includes("Couldn't") ? "warning" : "success"}
                title="App embed"
                onDismiss={() => setAppEmbedNotice(null)}
              >
                <p style={{ margin: 0 }}>{appEmbedNotice}</p>
              </Banner>
            ) : null}
            {registrationNotice ? (
              <Banner
                tone={registrationNotice.includes("Couldn't") || registrationNotice.includes("failed") ? "warning" : "success"}
                title="Registration page"
                onDismiss={() => setRegistrationNotice(null)}
              >
                <p style={{ margin: 0 }}>{registrationNotice}</p>
              </Banner>
            ) : null}
            {!effectiveThemeSetupCheckAvailable && !extensionSetup.loaded && (
              <Banner tone="info" title="Theme status unavailable">
                Couldn&apos;t read theme files. Re-open the app, approve permissions, and refresh.
              </Banner>
            )}
            <SetupStep
              step={1}
              icon={ThemeEditIcon}
              title="Enable app embed"
              description="Turn on Approvefy under Theme settings → App embeds, then click Save."
              complete={appEmbedDone}
              optional={!appEmbedDone}
              actions={
                <>
                  {appEmbedDone ? (
                    <Button url={themeEditorUrl} variant="secondary" external>
                      Open theme editor
                    </Button>
                  ) : (
                    <Button
                      onClick={enableAppEmbed}
                      loading={appEmbedFetcher.state !== "idle"}
                      variant="primary"
                    >
                      Enable app embed
                    </Button>
                  )}
                  <Button
                    url={effectiveRegistrationPageStorefrontUrl || `${storefrontUrl}${registrationPagePath}`}
                    variant="secondary"
                    external
                  >
                    Preview store
                  </Button>
                </>
              }
              footer={
                <InlineStack align="space-between" blockAlign="center" gap="400" wrap>
                  <Text as="span" variant="bodySm" tone="subdued">
                    Required on every page
                  </Text>
                  <Button variant="plain" icon={ViewIcon} url={SETUP_TUTORIAL_URL} external>
                    Tutorial
                  </Button>
                </InlineStack>
              }
            />

            <SetupStep
              step={2}
              icon={PageIcon}
              title="Add form to page"
              description={
                <BlockStack gap="300">
                  <Text as="p" variant="bodyMd" tone="subdued">
                    Click <Text as="span" fontWeight="semibold">Set up registration page</Text>, then{" "}
                    <Text as="span" fontWeight="semibold">Save</Text> in the theme editor.
                  </Text>
                  <BlockStack gap="200">
                    <InlineStack gap="200" blockAlign="start" wrap={false}>
                      <Text as="span" variant="bodyMd" fontWeight="semibold">
                        1.
                      </Text>
                      <Text as="span" variant="bodyMd" tone="subdued">
                        Create page <Text as="span" fontWeight="semibold">{registrationPagePath}</Text>
                      </Text>
                    </InlineStack>
                    <InlineStack gap="200" blockAlign="center" wrap>
                      <Text as="span" variant="bodyMd" fontWeight="semibold">
                        2.
                      </Text>
                      <Text as="span" variant="bodyMd" tone="subdued">
                        Create template
                      </Text>
                      <InlineStack gap="100" blockAlign="center" wrap={false}>
                        <Text as="span" variant="bodyMd" fontWeight="semibold">
                          {REGISTRATION_PAGE_HANDLE}
                        </Text>
                        <Button
                          variant="plain"
                          icon={ClipboardIcon}
                          accessibilityLabel={`Copy template name ${REGISTRATION_PAGE_HANDLE}`}
                          onClick={copyTemplateName}
                        />
                      </InlineStack>
                    </InlineStack>
                    <InlineStack gap="200" blockAlign="start" wrap={false}>
                      <Text as="span" variant="bodyMd" fontWeight="semibold">
                        3.
                      </Text>
                      <Text as="span" variant="bodyMd" tone="subdued">
                        Add <Text as="span" fontWeight="semibold">Registration Form</Text> under Apps
                      </Text>
                    </InlineStack>
                    <InlineStack gap="200" blockAlign="start" wrap={false}>
                      <Text as="span" variant="bodyMd" fontWeight="semibold">
                        4.
                      </Text>
                      <Text as="span" variant="bodyMd" tone="subdued">
                        Click <Text as="span" fontWeight="semibold">Save</Text> in the theme editor
                      </Text>
                    </InlineStack>
                  </BlockStack>
                </BlockStack>
              }
              complete={registrationPageFormDone}
              optional={!registrationPageFormDone}
              actions={
                <>
                  {registrationPageFormDone ? (
                    <Button
                      url={effectiveRegistrationPageThemeEditorUrl || themeEditorUrl}
                      variant="secondary"
                      external
                    >
                      Open in theme editor
                    </Button>
                  ) : (
                    <Button
                      onClick={submitCreateRegistrationTemplate}
                      loading={registrationBusyIntent === "create-registration-template"}
                      variant="primary"
                    >
                      Set up registration page
                    </Button>
                  )}
                  {effectiveRegistrationPageStorefrontUrl && effectiveRegistrationPagePublished ? (
                    <Button url={effectiveRegistrationPageStorefrontUrl} variant="secondary" external>
                      Preview page
                    </Button>
                  ) : null}
                </>
              }
            />

            <SetupStep
              step={3}
              icon={FormsIcon}
              title="Review registration form"
              description="Open Form Builder, review the default form, and save to complete this step."
              complete={formDone}
              actions={
                <Link to="/app/form-config" prefetch="render">
                  <Button variant={formDone ? "secondary" : "primary"}>
                    {formDone ? "Form Builder" : "Open Form Builder"}
                  </Button>
                </Link>
              }
            />

            <SetupStep
              step={4}
              icon={SettingsIcon}
              title="Configure settings"
              description="Languages, form style, approvals, email, and storefront messages. Save once to finish."
              complete={settingsDone}
              actions={
                <Link to="/app/settings" prefetch="render">
                  <Button variant={settingsDone ? "secondary" : "primary"}>
                    {settingsDone ? "Settings" : "Open Settings"}
                  </Button>
                </Link>
              }
            />
          </BlockStack>
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                Quick links
              </Text>
              <InlineStack gap="400" wrap>
                <Button variant="plain" onClick={() => navigate("/app/customers")}>
                  Customers
                </Button>
                <Button variant="plain" onClick={() => navigate("/app/form-config")}>
                  Form Builder
                </Button>
                <Button variant="plain" onClick={() => navigate("/app/settings")}>
                  Settings
                </Button>
                <Button variant="plain" url={APP_URL} external>
                  Support
                </Button>
                <Button variant="plain" url={SETUP_TUTORIAL_URL} external>
                  Docs
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
      {copiedTemplateNameToast ? (
        <Toast
          content={`Copied "${REGISTRATION_PAGE_HANDLE}"`}
          onDismiss={() => setCopiedTemplateNameToast(false)}
        />
      ) : null}
    </Page>
  );
}
