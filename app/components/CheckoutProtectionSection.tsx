import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  DEFAULT_CHECKOUT_MESSAGES,
  describeCheckoutProtectionStatusForAdmin,
  type CheckoutProtectionMode,
  type CheckoutValidationActivationStatus,
  type CheckoutValidationRemoteSnapshot,
} from "../lib/checkout-validation-config";
import type { ExtendedCustomerAccountsVersion } from "../lib/storefront-auth";
import { getSettingsStoreUiStrings } from "../lib/settings-ui-i18n";
import { getSettingsCheckoutUiStrings } from "../lib/settings-checkout-ui-i18n";
import { DATE_TIME_DEFAULT, formatDateForRender, useHydrated } from "../lib/hydration-safe-date";
import type { CustomerApprovalSettings } from "../routes/app.settings";
import { SettingsSectionCard } from "./SettingsSectionCard";
import {
  applyExperienceToSettingsSlice,
  CheckoutExperienceFields,
  CheckoutPopupCustomizationFields,
} from "./CheckoutExperienceFields";
import {
  isCheckoutExperienceMode,
  isLegacyStorefrontOnlyProtection,
} from "../lib/checkout-experience-policy";

export interface CheckoutProtectionUiData {
  desiredMode: CheckoutProtectionMode;
  requireAuthentication: boolean;
  approvedTags: string[];
  requireCompanyContact: boolean;
  blockedGuestMessage: string;
  blockedUnapprovedMessage: string;
  blockedStrictB2bMessage: string;
  configRevision: number;
  capabilities: {
    isShopifyPlus: boolean;
    hasCompaniesAccess: boolean;
    customerAccountsVersion: ExtendedCustomerAccountsVersion;
    supportedForStrictB2bMode: boolean;
    planDisplayName: string | null;
  };
  authSettings?: {
    postLoginRedirectPath: string;
    showAuthTabsOnRegistration: boolean;
    destinationWarning?: string | null;
    destinationOk?: boolean;
  };
  scopes: {
    hasRequiredScopes: boolean;
    missingScopes: string[];
  };
  functionInfo: {
    installed: boolean;
    title: string | null;
    apiVersion: string | null;
  };
  remote: CheckoutValidationRemoteSnapshot;
  eligibility: {
    legacyTagSupported: boolean;
    strictB2bSupported: boolean;
    legacyTagBlockers: string[];
    strictB2bBlockers: string[];
    functionAvailabilityNote: string;
  };
}

interface OverlayModalElement extends HTMLElement {
  showOverlay?: () => void;
  hideOverlay?: () => void;
}

interface CheckoutGuardSyncUi {
  ok: boolean;
  status: string;
  correlationId: string;
  detail?: string;
}

interface ActionResponse {
  ok?: boolean;
  intent?: string;
  error?: string;
  checkoutProtection?: CheckoutProtectionUiData;
  checkoutGuardSync?: CheckoutGuardSyncUi;
}

type MerchantProtectionStatus = "active" | "pending" | "inactive" | "error";

function CheckoutDisclosure({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <details>
      <summary>
        <s-text type="strong">{heading}</s-text>
      </summary>
      <s-box paddingBlockStart="small">{children}</s-box>
    </details>
  );
}

/** Active only after Shopify reports `active_verified` with remote validation enabled. */
export function resolveMerchantProtectionStatus(
  activationStatus: CheckoutValidationActivationStatus,
  remoteEnabled: boolean,
): MerchantProtectionStatus {
  if (activationStatus === "active_verified" && remoteEnabled === true) {
    return "active";
  }
  if (activationStatus === "pending_activation") return "pending";
  if (activationStatus === "not_configured" && remoteEnabled !== true) {
    return "inactive";
  }
  return "error";
}

export function CheckoutProtectionSection({
  initialData,
  settings,
  setSettings,
  adminUiLanguage = "en",
}: {
  initialData: CheckoutProtectionUiData;
  settings: CustomerApprovalSettings;
  setSettings: Dispatch<SetStateAction<CustomerApprovalSettings>>;
  /** Merchant default language for Admin chrome (independent of storefront customer locale). */
  adminUiLanguage?: string;
}) {
  const shopify = useAppBridge();
  const storeUi = useMemo(
    () => getSettingsStoreUiStrings(adminUiLanguage || "en"),
    [adminUiLanguage],
  );
  const ui = useMemo(
    () => getSettingsCheckoutUiStrings(adminUiLanguage || "en"),
    [adminUiLanguage],
  );
  const fetcher = useFetcher<ActionResponse>();
  const hydrated = useHydrated();
  const [data, setData] = useState<CheckoutProtectionUiData>(initialData);

  const [mode, setMode] = useState<CheckoutProtectionMode>(initialData.desiredMode);
  const [requireAuthentication, setRequireAuthentication] = useState(
    initialData.requireAuthentication,
  );
  const [approvedTagsText, setApprovedTagsText] = useState(
    initialData.approvedTags.join(", "),
  );
  const [requireCompanyContact, setRequireCompanyContact] = useState(
    initialData.requireCompanyContact,
  );
  const [blockedGuestMessage, setBlockedGuestMessage] = useState(
    initialData.blockedGuestMessage || DEFAULT_CHECKOUT_MESSAGES.blockedGuestMessage,
  );
  const [blockedUnapprovedMessage, setBlockedUnapprovedMessage] = useState(
    initialData.blockedUnapprovedMessage || DEFAULT_CHECKOUT_MESSAGES.blockedUnapprovedMessage,
  );
  const [blockedStrictB2bMessage, setBlockedStrictB2bMessage] = useState(
    initialData.blockedStrictB2bMessage || DEFAULT_CHECKOUT_MESSAGES.blockedStrictB2bMessage,
  );

  const [strictModalOpen, setStrictModalOpen] = useState(false);
  const [disableModalOpen, setDisableModalOpen] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "critical" | "warning";
    text: string;
  } | null>(null);

  const strictModalRef = useRef<OverlayModalElement | null>(null);
  const disableModalRef = useRef<OverlayModalElement | null>(null);

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    const res = fetcher.data;
    if (!res) return;
    if (res.checkoutProtection) {
      setData(res.checkoutProtection);
      setMode(res.checkoutProtection.desiredMode);
      setRequireAuthentication(res.checkoutProtection.requireAuthentication);
      setApprovedTagsText(res.checkoutProtection.approvedTags.join(", "));
      setRequireCompanyContact(res.checkoutProtection.requireCompanyContact);
      setBlockedGuestMessage(res.checkoutProtection.blockedGuestMessage);
      setBlockedUnapprovedMessage(res.checkoutProtection.blockedUnapprovedMessage);
      setBlockedStrictB2bMessage(res.checkoutProtection.blockedStrictB2bMessage);
      // Re-derive storefront experience flags against the saved protection policy.
      setSettings((prev) =>
        applyExperienceToSettingsSlice(
          prev,
          isCheckoutExperienceMode(prev.checkoutExperienceMode)
            ? prev.checkoutExperienceMode
            : "popup",
          {
            desiredMode: res.checkoutProtection!.desiredMode,
            requireAuthentication: res.checkoutProtection!.requireAuthentication,
            remoteEnabled: res.checkoutProtection!.remote.remoteEnabled === true,
          },
        ),
      );
    }
    if (res.error) {
      setFeedbackBanner({ tone: "critical", text: res.error });
    } else if (res.ok) {
      if (res.checkoutGuardSync && !res.checkoutGuardSync.ok) {
        setFeedbackBanner({
          tone: "warning",
          text: ui.guardSyncPartialBanner,
        });
      } else {
        setFeedbackBanner(null);
        if (res.intent === "disableCheckoutValidation") {
          shopify.toast.show(ui.turnedOffBanner);
        } else if (res.intent === "refreshCheckoutValidation") {
          shopify.toast.show(ui.refreshedBanner);
        } else if (res.intent === "resyncCheckoutGuardMetafields") {
          shopify.toast.show(ui.guardResyncOkBanner);
        } else {
          shopify.toast.show(ui.savedBanner);
        }
      }
    }
  }, [fetcher.data, setSettings, shopify, ui]);

  useEffect(() => {
    const el = strictModalRef.current;
    if (!el) return;
    if (strictModalOpen) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [strictModalOpen]);

  useEffect(() => {
    const el = disableModalRef.current;
    if (!el) return;
    if (disableModalOpen) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [disableModalOpen]);

  const isSubmitting = fetcher.state !== "idle";
  const statusDesc = describeCheckoutProtectionStatusForAdmin({
    activationStatus: data.remote.activationStatus,
    desiredMode: data.desiredMode,
    remoteEnabled: data.remote.remoteEnabled,
    lastError: data.remote.lastError,
  });
  const merchantStatus = resolveMerchantProtectionStatus(
    data.remote.activationStatus,
    data.remote.remoteEnabled === true,
  );
  const statusBadgeTone =
    merchantStatus === "active"
      ? "success"
      : merchantStatus === "pending"
        ? "info"
        : merchantStatus === "inactive"
          ? "neutral"
          : "critical";
  const statusBadgeLabel =
    merchantStatus === "active"
      ? ui.statusActive
      : merchantStatus === "pending"
        ? ui.statusPending
        : merchantStatus === "inactive"
          ? ui.statusInactive
          : ui.statusError;
  const statusSummary =
    merchantStatus === "active"
      ? ui.statusSummaryActive
      : merchantStatus === "pending"
        ? ui.statusSummaryPending
        : merchantStatus === "inactive"
          ? ui.statusSummaryInactive
          : ui.statusSummaryError;

  const protectionForExperience = {
    desiredMode: mode,
    requireAuthentication,
    remoteEnabled: data.remote.remoteEnabled === true,
  };
  const experienceMode = isCheckoutExperienceMode(settings.checkoutExperienceMode)
    ? settings.checkoutExperienceMode
    : "popup";
  const legacyStorefrontOnly = isLegacyStorefrontOnlyProtection(
    experienceMode,
    data.desiredMode,
  );
  const nativeConfiguredButNotActive =
    data.desiredMode !== "off" &&
    data.remote.remoteEnabled !== true &&
    data.remote.activationStatus !== "active_verified";

  const submitSync = (targetMode: CheckoutProtectionMode, confirmStrict: boolean) => {
    setFeedbackBanner(null);
    const fd = new FormData();
    fd.set("intent", "syncCheckoutValidation");
    fd.set("checkoutProtectionMode", targetMode);
    fd.set("checkoutRequireAuthentication", requireAuthentication ? "true" : "false");
    fd.set("checkoutApprovedTags", approvedTagsText);
    fd.set("checkoutRequireCompanyContact", requireCompanyContact ? "true" : "false");
    fd.set("checkoutBlockedGuestMessage", blockedGuestMessage);
    fd.set("checkoutBlockedUnapprovedMessage", blockedUnapprovedMessage);
    fd.set("checkoutBlockedStrictB2bMessage", blockedStrictB2bMessage);
    fd.set("checkoutExperienceMode", settings.checkoutExperienceMode || "popup");
    fd.set("checkoutApprovalPopupTitle", settings.checkoutApprovalPopupTitle || "");
    fd.set("checkoutApprovalPopupMessage", settings.checkoutApprovalPopupMessage || "");
    fd.set(
      "checkoutApprovalPopupPendingMessage",
      settings.checkoutApprovalPopupPendingMessage || "",
    );
    fd.set(
      "checkoutApprovalPopupRegisterLabel",
      settings.checkoutApprovalPopupRegisterLabel || "",
    );
    fd.set("checkoutApprovalPopupSignInLabel", settings.checkoutApprovalPopupSignInLabel || "");
    if (confirmStrict) fd.set("confirmStrictB2bActivation", "true");
    fetcher.submit(fd, { method: "POST" });
  };

  const handleSaveClick = () => {
    if (mode === "strict_b2b" && data.remote.remoteMode !== "strict_b2b") {
      setStrictModalOpen(true);
      return;
    }
    submitSync(mode, mode === "strict_b2b");
  };

  const handleConfirmStrictB2b = () => {
    setStrictModalOpen(false);
    submitSync("strict_b2b", true);
  };

  const handleRefresh = () => {
    setFeedbackBanner(null);
    const fd = new FormData();
    fd.set("intent", "refreshCheckoutValidation");
    fetcher.submit(fd, { method: "POST" });
  };

  /** Idempotent Liquid metafield repair — does not change protection mode or blockOnFailure. */
  const handleResyncGuardMetafields = () => {
    setFeedbackBanner(null);
    const fd = new FormData();
    fd.set("intent", "resyncCheckoutGuardMetafields");
    fetcher.submit(fd, { method: "POST" });
  };

  const handleConfirmDisable = () => {
    setDisableModalOpen(false);
    setFeedbackBanner(null);
    const fd = new FormData();
    fd.set("intent", "disableCheckoutValidation");
    fetcher.submit(fd, { method: "POST" });
  };

  const updateMode = (next: CheckoutProtectionMode) => {
    setMode(next);
    setSettings((prev) =>
      applyExperienceToSettingsSlice(
        prev,
        isCheckoutExperienceMode(prev.checkoutExperienceMode)
          ? prev.checkoutExperienceMode
          : "popup",
        {
          desiredMode: next,
          requireAuthentication,
          remoteEnabled: data.remote.remoteEnabled === true,
        },
      ),
    );
  };

  const configSyncMatch =
    data.desiredMode === "off"
      ? !data.remote.remoteEnabled
      : data.remote.remoteEnabled &&
        data.remote.remoteMode === data.desiredMode &&
        data.remote.remoteConfigValid &&
        (data.configRevision === 0 ||
          (data.remote.remoteConfigRevision !== null &&
            data.remote.remoteConfigRevision >= data.configRevision));

  const lastVerifiedLabel =
    formatDateForRender(data.remote.lastVerifiedAt, hydrated, DATE_TIME_DEFAULT) ??
    ui.neverVerified;

  const planLabel = `${data.capabilities.planDisplayName || ui.unknownPlan}${
    data.capabilities.isShopifyPlus ? " · Plus" : ""
  }`;
  const strictB2bOptionLabel = data.eligibility.strictB2bSupported
    ? ui.modeStrictB2b
    : `${ui.modeStrictB2b} — ${
        data.eligibility.strictB2bBlockers.join(" ") || ui.strictUnavailableFallback
      }`;
  const showStatusFailure =
    merchantStatus === "error" ||
    merchantStatus === "pending" ||
    !data.scopes.hasRequiredScopes ||
    Boolean(data.remote.lastError) ||
    nativeConfiguredButNotActive ||
    legacyStorefrontOnly;

  return (
    <s-stack gap="base">
      {feedbackBanner ? (
        <s-banner
          tone={feedbackBanner.tone}
          dismissible
          onDismiss={() => setFeedbackBanner(null)}
        >
          <s-paragraph>{feedbackBanner.text}</s-paragraph>
        </s-banner>
      ) : null}

      <SettingsSectionCard
        heading={ui.statusHeading}
        badge={<s-badge tone={statusBadgeTone}>{statusBadgeLabel}</s-badge>}
      >
        <s-stack gap="small">
          {showStatusFailure ? null : (
            <s-paragraph color="subdued">{statusSummary}</s-paragraph>
          )}
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-text color="subdued">
              {ui.shopifyPlanLabel}: {planLabel}
            </s-text>
            <s-text color="subdued">
              {ui.lastVerifiedLabel}: {lastVerifiedLabel}
            </s-text>
          </s-stack>

          {showStatusFailure ? (
            <s-banner
              tone={merchantStatus === "pending" ? "info" : merchantStatus === "inactive" ? "warning" : "critical"}
              heading={statusBadgeLabel}
            >
              <s-stack gap="small-200">
                <s-paragraph>{statusSummary}</s-paragraph>
                {!data.scopes.hasRequiredScopes ? (
                  <s-paragraph>
                    {ui.permissionNeededBody}{" "}
                    <s-text type="strong">{data.scopes.missingScopes.join(", ")}</s-text>
                  </s-paragraph>
                ) : null}
                {data.remote.lastError ? (
                  <s-paragraph>{data.remote.lastError}</s-paragraph>
                ) : null}
                {nativeConfiguredButNotActive ? (
                  <s-paragraph>{storeUi.experienceNativeInactiveBannerBody}</s-paragraph>
                ) : null}
                {legacyStorefrontOnly ? (
                  <s-paragraph>{storeUi.experienceLegacyBannerBody}</s-paragraph>
                ) : null}
              </s-stack>
            </s-banner>
          ) : null}

          <s-stack direction="inline" gap="small">
            <s-button disabled={isSubmitting} onClick={handleRefresh}>
              {ui.refreshStatusLabel}
            </s-button>
            {statusDesc.canRetrySync ? (
              <s-button
                disabled={isSubmitting}
                onClick={() => submitSync(mode, mode === "strict_b2b")}
              >
                {ui.retrySyncLabel}
              </s-button>
            ) : null}
            {statusDesc.canDisable || data.remote.remoteEnabled ? (
              <s-button
                tone="critical"
                disabled={isSubmitting}
                onClick={() => setDisableModalOpen(true)}
              >
                {ui.emergencyDisableLabel}
              </s-button>
            ) : null}
          </s-stack>
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard heading={ui.rulesHeading}>
        <s-stack gap="small">
          <s-select
            label={ui.protectionModeLabel}
            value={mode}
            onChange={(e) => updateMode(e.currentTarget.value as CheckoutProtectionMode)}
          >
            <s-option value="off">{ui.modeOff}</s-option>
            <s-option value="legacy_tag">{ui.modeTag}</s-option>
            <s-option value="strict_b2b" disabled={!data.eligibility.strictB2bSupported}>
              {strictB2bOptionLabel}
            </s-option>
          </s-select>

          {mode === "legacy_tag" ? (
            <s-stack gap="small">
              <s-checkbox
                label={ui.requireSignInLabel}
                checked={requireAuthentication}
                details={ui.requireSignInHelp}
                onChange={(e) => {
                  const checked = Boolean(e.currentTarget.checked);
                  setRequireAuthentication(checked);
                  setSettings((prev) =>
                    applyExperienceToSettingsSlice(
                      prev,
                      isCheckoutExperienceMode(prev.checkoutExperienceMode)
                        ? prev.checkoutExperienceMode
                        : "popup",
                      {
                        desiredMode: mode,
                        requireAuthentication: checked,
                        remoteEnabled: data.remote.remoteEnabled === true,
                      },
                    ),
                  );
                }}
              />
              <s-text-field
                label={ui.approvedTagsLabel}
                value={approvedTagsText}
                placeholder="status:approved"
                details={ui.approvedTagsHelp}
                onInput={(e) => setApprovedTagsText(e.currentTarget.value)}
              />
            </s-stack>
          ) : null}

          {mode === "strict_b2b" ? (
            <s-checkbox
              label={ui.matchContactLabel}
              checked={requireCompanyContact}
              details={ui.matchContactHelp}
              onChange={(e) => setRequireCompanyContact(Boolean(e.currentTarget.checked))}
            />
          ) : null}
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard heading={storeUi.checkoutExperienceHeading}>
        <CheckoutExperienceFields
          storeUi={storeUi}
          settings={settings}
          protection={protectionForExperience}
          onChange={(next) => setSettings((prev) => ({ ...prev, ...next }))}
        />
      </SettingsSectionCard>

      <CheckoutDisclosure heading={ui.customizeMessagesHeading}>
        <s-stack gap="small">
          <CheckoutPopupCustomizationFields
            storeUi={storeUi}
            settings={settings}
            onChange={(next) => setSettings((prev) => ({ ...prev, ...next }))}
          />
          <s-text type="strong">{ui.nativeMessagesHeading}</s-text>
          {mode === "off" ? (
            <s-paragraph color="subdued">{ui.nativeMessagesOffHint}</s-paragraph>
          ) : (
            <>
              <s-text-area
                label={ui.guestMessageLabel}
                value={blockedGuestMessage}
                rows={2}
                onInput={(e) => setBlockedGuestMessage(e.currentTarget.value)}
              />
              {mode === "legacy_tag" ? (
                <s-text-area
                  label={ui.unapprovedMessageLabel}
                  value={blockedUnapprovedMessage}
                  rows={2}
                  onInput={(e) => setBlockedUnapprovedMessage(e.currentTarget.value)}
                />
              ) : (
                <s-text-area
                  label={ui.strictMessageLabel}
                  value={blockedStrictB2bMessage}
                  rows={2}
                  onInput={(e) => setBlockedStrictB2bMessage(e.currentTarget.value)}
                />
              )}
            </>
          )}
        </s-stack>
      </CheckoutDisclosure>

      <CheckoutDisclosure heading={ui.advancedHeading}>
        <s-stack gap="small">
          {!data.scopes.hasRequiredScopes ? (
            <s-paragraph color="subdued">
              {ui.permissionNeededHeading}: {data.scopes.missingScopes.join(", ")}
            </s-paragraph>
          ) : (
            <s-paragraph color="subdued">{ui.permissionNeededHeading}: {ui.availableLabel}</s-paragraph>
          )}
          <s-paragraph color="subdued">
            {ui.failClosedLabel}:{" "}
            {data.remote.remoteBlockOnFailure ? ui.onLabel : ui.offUnknownLabel}
          </s-paragraph>
          <s-paragraph color="subdued">
            {ui.b2bCompaniesLabel}:{" "}
            {data.capabilities.hasCompaniesAccess ? ui.availableLabel : ui.notAvailableLabel}
          </s-paragraph>
          <s-paragraph color="subdued">
            {ui.validationFunctionLabel}:{" "}
            {data.functionInfo.installed
              ? `${data.functionInfo.title || ui.installedLabel}${
                  data.functionInfo.apiVersion ? ` · ${data.functionInfo.apiVersion}` : ""
                }`
              : ui.notInstalledLabel}
          </s-paragraph>
          <s-paragraph color="subdued">
            {ui.syncLabel}: {configSyncMatch ? ui.matchedLabel : ui.needsSyncLabel} · {ui.remoteLabel}:{" "}
            {data.remote.remoteEnabled ? ui.onLabel : ui.modeOff} · {ui.statusLabel}:{" "}
            {data.remote.activationStatus}
          </s-paragraph>
          {data.remote.lastError ? (
            <s-banner tone="critical" heading={ui.lastErrorHeading}>
              <s-paragraph>{data.remote.lastError}</s-paragraph>
            </s-banner>
          ) : null}
          <s-paragraph color="subdued">{data.eligibility.functionAvailabilityNote}</s-paragraph>
          <s-paragraph color="subdued">{ui.resyncGuardHelp}</s-paragraph>
        </s-stack>
      </CheckoutDisclosure>

      <s-stack direction="inline" gap="small">
        <s-button
          variant="primary"
          loading={isSubmitting}
          disabled={isSubmitting}
          onClick={handleSaveClick}
        >
          {mode === "off" ? ui.saveTurnOffLabel : ui.saveLabel}
        </s-button>
        <s-button disabled={isSubmitting} onClick={handleResyncGuardMetafields}>
          {ui.resyncGuardLabel}
        </s-button>
      </s-stack>

      <s-modal
        id="confirm-strict-b2b-modal"
        ref={(el) => {
          strictModalRef.current = el as OverlayModalElement | null;
        }}
        heading={ui.confirmStrictHeading}
        onHide={() => setStrictModalOpen(false)}
      >
        <s-stack gap="small">
          <s-paragraph>
            {ui.confirmStrictBody}
          </s-paragraph>
          <s-paragraph color="subdued">
            {ui.confirmStrictFailClosed}
          </s-paragraph>
        </s-stack>
        <s-button
          slot="secondary-actions"
          commandFor="confirm-strict-b2b-modal"
          command="--hide"
          disabled={isSubmitting}
          onClick={() => setStrictModalOpen(false)}
        >
          {ui.cancelLabel}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          loading={isSubmitting}
          disabled={isSubmitting}
          onClick={handleConfirmStrictB2b}
        >
          {ui.turnOnStrictLabel}
        </s-button>
      </s-modal>

      <s-modal
        id="confirm-emergency-disable-modal"
        ref={(el) => {
          disableModalRef.current = el as OverlayModalElement | null;
        }}
        heading={ui.emergencyDisableHeading}
        onHide={() => setDisableModalOpen(false)}
      >
        <s-stack gap="small">
          <s-paragraph>
            {ui.emergencyDisableBody}
          </s-paragraph>
        </s-stack>
        <s-button
          slot="secondary-actions"
          commandFor="confirm-emergency-disable-modal"
          command="--hide"
          disabled={isSubmitting}
          onClick={() => setDisableModalOpen(false)}
        >
          {ui.cancelLabel}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          loading={isSubmitting}
          disabled={isSubmitting}
          onClick={handleConfirmDisable}
        >
          {ui.turnOffNowLabel}
        </s-button>
      </s-modal>
    </s-stack>
  );
}
