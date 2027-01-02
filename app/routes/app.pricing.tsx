import { useEffect, useMemo, useState } from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import {
  getPricingUiStrings,
  localizedTierBadge,
  localizedTierPeriodNote,
} from "../lib/pricing-ui-i18n";
import {
  getLocalizedPricingCompareRows,
  getLocalizedPricingTiers,
} from "../lib/pricing-tier-content-i18n";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { redirect, useFetcher, useLoaderData, useNavigate, useRevalidator, useSearchParams } from "react-router";

import { authenticate } from "../shopify.server";
import {
  syncMerchantPlanAfterBillingApproval,
  syncMerchantPlanFromActiveSubscription,
} from "../lib/sync-merchant-plan-from-billing.server";
import type { PricingTierId } from "../lib/pricing-tiers";
import {
  APP_EMBED_ENTRY_PATH,
  clearBillingReturnPending,
  markBillingReturnPending,
  mergeEmbedParamsForAppPath,
  mergeEmbedParamsForServerPath,
  readBillingReturnPending,
  readShopifyBridgeHost,
  readStoredEmbedHost,
  resolveEmbedHost,
  SHOPIFY_EMBED_HOST_STORAGE_KEY,
} from "../lib/shopify-embed-navigation";
import { billingSubscribeAction } from "../lib/billing-subscribe.server";
import { openBillingConfirmationUrl } from "../lib/open-billing-confirmation.client";
import { getCachedOrFreshBillingSnapshot } from "../lib/app-subscription.server";
import { defaultSelectedPlan } from "../lib/billing-lifecycle";
import {
  developerIdFromAuthenticatedAdmin,
  isPreviewTestBillingIntent,
  previewTestBillingAction,
  readPreviewTestModeForAdmin,
} from "../lib/preview-test-billing.server";
import {
  PreviewTestModeControls,
  PreviewTestModeNotice,
  previewTestPlanCtaLabel,
  submitPreviewTestPlanActivation,
} from "../components/PreviewTestModePanel";

type BillingSubscribeResponse =
  | { ok: true; confirmationUrl: string }
  | { ok: false; error: string };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const auth = await authenticate.admin(request);
  const { admin, session } = auth;
  const shop = session.shop;
  const url = new URL(request.url);
  const billingFlow = url.searchParams.get("billing");
  /** Set after Shopify sends the merchant back from the charge approval page. */
  const billingReturned = billingFlow === "callback";

  /** Resolved from Shopify active subscription (Basic / Standard / Premium), or null if none. */
  const shopifyPlan = billingReturned
    ? await syncMerchantPlanAfterBillingApproval(admin, shop)
    : await syncMerchantPlanFromActiveSubscription(admin, shop);
  const previewTestMode = await readPreviewTestModeForAdmin({
    request,
    shop,
    developerUserId: developerIdFromAuthenticatedAdmin(auth),
  });
  const subscribedPlan = shopifyPlan ?? previewTestMode.activePlan;
  const billingSnapshot = await getCachedOrFreshBillingSnapshot(admin, shop, true, {
    includeHistory: true,
  });

  /** Billing return (including legacy /app/pricing URLs) — go straight to Home when active. */
  if (billingReturned && subscribedPlan != null) {
    throw redirect(mergeEmbedParamsForServerPath(APP_EMBED_ENTRY_PATH, url.searchParams));
  }

  /** Billing returnUrl needs embed host; derive from shop when URL lost `?host=`. */
  const embeddedHost = resolveEmbedHost({
    fromUrl: url.searchParams.get("host"),
    shop,
  });

  return {
    billingReturned,
    embeddedHost,
    shop,
    subscribedPlan,
    selectedPlan: defaultSelectedPlan(subscribedPlan),
    trialEligible: billingSnapshot.trialEligible === true,
    trialActive: billingSnapshot.trialActive,
    trialEndsAt: billingSnapshot.trialEndsAt,
    currentPeriodEnd: billingSnapshot.currentPeriodEnd,
    pendingApproval: billingSnapshot.state === "pending" || Boolean(billingSnapshot.pendingPlan),
    previewTestMode: previewTestMode.enabled,
    previewTestPlan: previewTestMode.activePlan,
  };
};

export const action = async (args: ActionFunctionArgs) => {
  const formData = await args.request.clone().formData();
  if (isPreviewTestBillingIntent(formData.get("intent"))) {
    return previewTestBillingAction(args);
  }
  return billingSubscribeAction(args);
};

function CompareCell({ included }: { included: boolean }) {
  return included ? (
    <s-icon type="check" tone="success" />
  ) : (
    <s-icon type="x" color="subdued" />
  );
}

export default function PricingPage() {
  const {
    billingReturned,
    embeddedHost: hostFromLoader,
    shop,
    subscribedPlan,
    selectedPlan: selectedPlanFromLoader,
    trialEligible,
    trialActive,
    trialEndsAt,
    currentPeriodEnd,
    pendingApproval,
    previewTestMode,
    previewTestPlan,
  } = useLoaderData<typeof loader>();
  const [selectedPlan, setSelectedPlan] = useState<PricingTierId>(selectedPlanFromLoader);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const fetcher = useFetcher<BillingSubscribeResponse>();
  const [billingSubmittingTier, setBillingSubmittingTier] =
    useState<PricingTierId | null>(null);

  const hostFromUrl = searchParams.get("host")?.trim() ?? "";
  /** Read cache / App Bridge on first paint — keeps Subscribe enabled after nav drops `?host=`. */
  const [persistedEmbedHost, setPersistedEmbedHost] = useState(() =>
    resolveEmbedHost({
      fromBridge: readShopifyBridgeHost(),
      fromStorage: readStoredEmbedHost(),
      shop,
    }),
  );

  useEffect(() => {
    const fromBridge = readShopifyBridgeHost();
    let cached = "";
    try {
      cached = sessionStorage.getItem(SHOPIFY_EMBED_HOST_STORAGE_KEY)?.trim() ?? "";
    } catch {
      /* ignore */
    }
    const resolved = resolveEmbedHost({
      fromUrl: hostFromUrl || hostFromLoader,
      fromBridge,
      fromStorage: cached,
      shop,
    });
    setPersistedEmbedHost(resolved);
    if (!resolved) return;
    try {
      sessionStorage.setItem(SHOPIFY_EMBED_HOST_STORAGE_KEY, resolved);
    } catch {
      /* ignore */
    }
  }, [hostFromLoader, hostFromUrl, shop]);

  const resolvedEmbedHost = resolveEmbedHost({
    fromUrl: hostFromUrl || hostFromLoader,
    fromStorage: persistedEmbedHost,
    shop,
  });

  useEffect(() => {
    const d = fetcher.data;
    if (!d || !d.ok) return;
    if (!d.confirmationUrl || typeof window === "undefined") return;
    openBillingConfirmationUrl(d.confirmationUrl);
    /** If the top-level navigation is blocked, don't leave Subscribe spinning. */
    const timer = window.setTimeout(() => setBillingSubmittingTier(null), 4000);
    return () => window.clearTimeout(timer);
  }, [fetcher.data]);

  useEffect(() => {
    if (fetcher.state !== "idle" || !billingSubmittingTier) return;
    if (fetcher.data && fetcher.data.ok !== true) {
      setBillingSubmittingTier(null);
    }
  }, [fetcher.state, fetcher.data, billingSubmittingTier]);

  useEffect(() => {
    if (subscribedPlan == null) {
      if (billingReturned || readBillingReturnPending()) {
        const timer = window.setTimeout(() => revalidator.revalidate(), 1500);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    const shouldRedirectHome = billingReturned || readBillingReturnPending();
    if (!shouldRedirectHome) return;

    clearBillingReturnPending();
    revalidator.revalidate();
    navigate(mergeEmbedParamsForAppPath("/app", searchParams), { replace: true });
  }, [billingReturned, subscribedPlan, navigate, searchParams, revalidator]);

  useEffect(() => {
    setSelectedPlan(selectedPlanFromLoader);
  }, [selectedPlanFromLoader]);

  const billingError =
    !previewTestMode &&
    fetcher.state === "idle" &&
    fetcher.data &&
    !fetcher.data.ok
      ? fetcher.data.error
      : undefined;

  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const pricingUi = useMemo(
    () => getPricingUiStrings(adminUiLanguage),
    [adminUiLanguage],
  );
  const pricingTiers = useMemo(
    () => getLocalizedPricingTiers(adminUiLanguage),
    [adminUiLanguage],
  );
  const compareRows = useMemo(
    () => getLocalizedPricingCompareRows(adminUiLanguage),
    [adminUiLanguage],
  );

  return (
    <s-page heading={pricingUi.pageTitle} inlineSize="base">
      <s-stack gap="base">
        <s-paragraph color="subdued">{pricingUi.pageIntro}</s-paragraph>
        {previewTestMode ? <PreviewTestModeNotice /> : null}
        {subscribedPlan == null && !previewTestMode ? (
          <s-paragraph color="subdued">
            {trialEligible ? pricingUi.trialNote : pricingUi.trialUnavailableNote}
          </s-paragraph>
        ) : null}

        {subscribedPlan == null && !billingReturned ? (
          <s-banner tone="info" heading={pricingUi.choosePlanBanner}>
            <s-paragraph>{pricingUi.choosePlanBannerBody}</s-paragraph>
          </s-banner>
        ) : null}

        {billingReturned && subscribedPlan == null ? (
          <s-banner tone="info" heading={pricingUi.activatingBanner}>
            <s-paragraph>{pricingUi.activatingBannerBody}</s-paragraph>
          </s-banner>
        ) : null}

        {pendingApproval && subscribedPlan == null ? (
          <s-banner tone="warning" heading={pricingUi.pendingBanner}>
            <s-paragraph>{pricingUi.pendingBannerBody}</s-paragraph>
          </s-banner>
        ) : null}

        {subscribedPlan != null && trialActive && trialEndsAt ? (
          <s-banner tone="info" heading={pricingUi.trialEndsOn.replace("{date}", trialEndsAt.slice(0, 10))}>
            <s-paragraph>
              {pricingUi.trialEndsOn.replace("{date}", trialEndsAt.slice(0, 10))}
            </s-paragraph>
          </s-banner>
        ) : subscribedPlan != null && currentPeriodEnd ? (
          <s-banner
            tone="info"
            heading={pricingUi.currentPeriodEndsOn.replace("{date}", currentPeriodEnd.slice(0, 10))}
          >
            <s-paragraph>
              {pricingUi.currentPeriodEndsOn.replace("{date}", currentPeriodEnd.slice(0, 10))}
            </s-paragraph>
          </s-banner>
        ) : null}

        {billingError ? (
          <s-banner tone="critical" heading={pricingUi.billingFailedBanner}>
            <s-paragraph>{billingError}</s-paragraph>
          </s-banner>
        ) : null}

        {!resolvedEmbedHost ? (
          <s-banner tone="warning" heading={pricingUi.subscribeAdminBanner}>
            <s-paragraph>{pricingUi.subscribeAdminBannerBody}</s-paragraph>
          </s-banner>
        ) : null}

        <s-query-container>
          <s-grid
            gridTemplateColumns="@container (inline-size > 720px) 1fr 1fr 1fr, 1fr"
            gap="base"
            alignItems="stretch"
            justifyItems="stretch"
          >
            {pricingTiers.map((tier) => {
              const isCurrentPlan = subscribedPlan != null && tier.id === subscribedPlan;
              const isSelected = selectedPlan === tier.id;
              const isLoading =
                !isCurrentPlan && fetcher.state !== "idle" && billingSubmittingTier === tier.id;
              const ctaLabel = isCurrentPlan
                ? adminUi.currentPlan
                : previewTestMode
                  ? previewTestPlanCtaLabel(adminUiLanguage)
                  : trialEligible
                    ? pricingUi.startTrialCta
                    : pricingUi.subscribeCta;
              const cardFeatures = tier.features.slice(0, 6);
              return (
                <s-grid-item key={tier.id}>
                  <s-box
                    padding="base"
                    border="base"
                    borderRadius="base"
                    background={isSelected ? "subdued" : "transparent"}
                    blockSize="100%"
                    inlineSize="100%"
                  >
                    <s-stack gap="base" blockSize="100%" justifyContent="space-between">
                      <s-clickable
                        accessibilityLabel={tier.name}
                        padding="none"
                        onClick={() => setSelectedPlan(tier.id)}
                      >
                        <s-stack gap="base">
                          <s-stack gap="small-200">
                            <s-stack
                              direction="inline"
                              gap="small-200"
                              alignItems="center"
                              justifyContent="space-between"
                            >
                              <s-heading>{tier.name}</s-heading>
                              <s-stack direction="inline" gap="small-200" alignItems="center">
                                {tier.badge ? (
                                  <s-badge tone="info">
                                    {localizedTierBadge(tier.badge, pricingUi)}
                                  </s-badge>
                                ) : null}
                                {isCurrentPlan ? (
                                  <s-badge tone="success">{pricingUi.currentBadge}</s-badge>
                                ) : isSelected ? (
                                  <s-badge tone="info">{pricingUi.selectedBadge}</s-badge>
                                ) : null}
                              </s-stack>
                            </s-stack>
                            <s-box minBlockSize="60px">
                              <s-paragraph color="subdued">{tier.tagline}</s-paragraph>
                            </s-box>
                            <s-stack direction="inline" gap="small-300" alignItems="baseline">
                              <s-text fontSize="large-100" fontWeight="bold">
                                {tier.priceDisplay}
                              </s-text>
                              <s-text color="subdued">{localizedTierPeriodNote(tier, pricingUi)}</s-text>
                            </s-stack>
                          </s-stack>

                          <s-divider />

                          <s-stack gap="small-200">
                            {cardFeatures.map((line) => (
                              <s-grid
                                key={`${tier.id}:${line}`}
                                gridTemplateColumns="auto 1fr"
                                gap="small-200"
                                alignItems="start"
                              >
                                <s-icon type="check" size="small" tone="success" />
                                <s-text>{line}</s-text>
                              </s-grid>
                            ))}
                          </s-stack>
                        </s-stack>
                      </s-clickable>

                      <s-button
                        variant={isCurrentPlan ? "secondary" : "primary"}
                        inlineSize="fill"
                        loading={isLoading}
                        disabled={
                          isCurrentPlan ||
                          pendingApproval ||
                          fetcher.state !== "idle" ||
                          (!previewTestMode && !resolvedEmbedHost)
                        }
                        onClick={() => {
                          if (isCurrentPlan || pendingApproval) return;
                          if (!previewTestMode && !resolvedEmbedHost) return;
                          setSelectedPlan(tier.id);
                          setBillingSubmittingTier(tier.id);
                          if (previewTestMode) {
                            submitPreviewTestPlanActivation(fetcher, tier.id);
                            return;
                          }
                          markBillingReturnPending();
                          fetcher.submit(
                            { plan: tier.id, host: resolvedEmbedHost },
                            { method: "POST" },
                          );
                        }}
                      >
                        {ctaLabel}
                      </s-button>
                    </s-stack>
                  </s-box>
                </s-grid-item>
              );
            })}
          </s-grid>
        </s-query-container>

        {previewTestMode ? (
          <PreviewTestModeControls
            activePlan={previewTestPlan}
            busy={fetcher.state !== "idle"}
            fetcher={fetcher}
          />
        ) : null}

        <s-section padding="none">
          <s-box padding="base">
            <s-stack gap="small-200">
              <s-heading>{pricingUi.compareTitle}</s-heading>
              <s-paragraph color="subdued">{pricingUi.compareIntro}</s-paragraph>
              <s-stack direction="inline" gap="base" alignItems="center">
                <s-stack direction="inline" gap="small-300" alignItems="center">
                  <s-icon type="check" size="small" tone="success" />
                  <s-text color="subdued">{pricingUi.included}</s-text>
                </s-stack>
                <s-stack direction="inline" gap="small-300" alignItems="center">
                  <s-icon type="x" size="small" color="subdued" />
                  <s-text color="subdued">{pricingUi.notIncluded}</s-text>
                </s-stack>
              </s-stack>
            </s-stack>
          </s-box>
          <s-divider />
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">{pricingUi.featureColumn}</s-table-header>
              <s-table-header>Basic</s-table-header>
              <s-table-header>Standard</s-table-header>
              <s-table-header>Premium</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {compareRows.map((row) => (
                <s-table-row key={row.feature}>
                  <s-table-cell>{row.feature}</s-table-cell>
                  <s-table-cell>
                    <CompareCell included={row.basic} />
                  </s-table-cell>
                  <s-table-cell>
                    <CompareCell included={row.standard} />
                  </s-table-cell>
                  <s-table-cell>
                    <CompareCell included={row.premium} />
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      </s-stack>
    </s-page>
  );
}
