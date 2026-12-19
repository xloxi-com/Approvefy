import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useFetcher } from "react-router";
import {
  DEFAULT_CHECKOUT_MESSAGES,
  describeCheckoutProtectionStatusForAdmin,
  type CheckoutProtectionMode,
  type CheckoutValidationRemoteSnapshot,
} from "../lib/checkout-validation-config";
import type { ExtendedCustomerAccountsVersion } from "../lib/storefront-auth";
import { getSettingsStoreUiStrings } from "../lib/settings-ui-i18n";
import { getSettingsCheckoutUiStrings } from "../lib/settings-checkout-ui-i18n";
import type { CustomerApprovalSettings } from "../routes/app.settings";
import { SettingsCollapsibleSection } from "./SettingsCollapsibleSection";
import { SettingsSectionCard } from "./SettingsSectionCard";
import {
  applyExperienceToSettingsSlice,
  CheckoutExperienceFields,
} from "./CheckoutExperienceFields";
import { isCheckoutExperienceMode } from "../lib/checkout-experience-policy";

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
  const storeUi = useMemo(
    () => getSettingsStoreUiStrings(adminUiLanguage || "en"),
    [adminUiLanguage],
  );
  const ui = useMemo(
    () => getSettingsCheckoutUiStrings(adminUiLanguage || "en"),
    [adminUiLanguage],
  );
  const fetcher = useFetcher<ActionResponse>();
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

  const [messagesOpen, setMessagesOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [strictModalOpen, setStrictModalOpen] = useState(false);
  const [disableModalOpen, setDisableModalOpen] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "critical" | "warning" | "info";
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
      if (res.intent === "disableCheckoutValidation") {
        setFeedbackBanner({ tone: "info", text: ui.turnedOffBanner });
      } else if (res.intent === "refreshCheckoutValidation") {
        setFeedbackBanner({ tone: "info", text: ui.refreshedBanner });
      } else if (res.intent === "resyncCheckoutGuardMetafields") {
        setFeedbackBanner({ tone: "success", text: ui.guardResyncOkBanner });
      } else if (res.checkoutGuardSync && !res.checkoutGuardSync.ok) {
        setFeedbackBanner({
          tone: "warning",
          text: ui.guardSyncPartialBanner,
        });
      } else {
        setFeedbackBanner({ tone: "success", text: ui.savedBanner });
      }
    }
  }, [fetcher.data, setSettings, ui]);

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

  const protectionForExperience = {
    desiredMode: mode,
    requireAuthentication,
    remoteEnabled: data.remote.remoteEnabled === true,
  };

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

  const lastVerifiedLabel = data.remote.lastVerifiedAt
    ? new Date(data.remote.lastVerifiedAt).toLocaleString()
    : ui.neverVerified;

  const remoteStatusLabel = data.remote.remoteEnabled
    ? configSyncMatch
      ? ui.remoteActive
      : ui.needsSyncLabel
    : data.desiredMode === "off"
      ? ui.remoteInactive
      : data.remote.activationStatus === "pending_activation"
        ? ui.remotePending
        : data.remote.activationStatus === "activation_failed"
          ? ui.remoteFailed
          : ui.remoteNotVerified;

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

      {/* 1. Protection status */}
      <SettingsSectionCard
        heading={ui.statusHeading}
        subheading={ui.statusSubheading}
        badge={<s-badge tone={statusDesc.badgeTone}>{statusDesc.badgeLabel}</s-badge>}
      >
        <s-stack gap="small">
          <s-banner
            tone={
              statusDesc.badgeTone === "success"
                ? "success"
                : statusDesc.badgeTone === "critical"
                  ? "critical"
                  : statusDesc.badgeTone === "warning"
                    ? "warning"
                    : "info"
            }
          >
            <s-paragraph>{statusDesc.summary}</s-paragraph>
          </s-banner>

          {!data.scopes.hasRequiredScopes ? (
            <s-banner tone="warning" heading={ui.permissionNeededHeading}>
              <s-paragraph>
                {ui.permissionNeededBody}{" "}
                <s-text type="strong">{data.scopes.missingScopes.join(", ")}</s-text>.
              </s-paragraph>
            </s-banner>
          ) : null}

          <s-grid gridTemplateColumns="1fr 1fr" gap="small">
            <s-stack gap="small-200">
              <s-text type="strong">{ui.shopifyPlanLabel}</s-text>
              <s-text color="subdued">
                {data.capabilities.planDisplayName || ui.unknownPlan}
                {data.capabilities.isShopifyPlus ? " · Plus" : ""}
              </s-text>
            </s-stack>
            <s-stack gap="small-200">
              <s-text type="strong">{ui.nativeValidationLabel}</s-text>
              <s-text color="subdued">{remoteStatusLabel}</s-text>
            </s-stack>
            <s-stack gap="small-200">
              <s-text type="strong">{ui.lastVerifiedLabel}</s-text>
              <s-text color="subdued">{lastVerifiedLabel}</s-text>
            </s-stack>
            <s-stack gap="small-200">
              <s-text type="strong">{ui.failClosedLabel}</s-text>
              <s-text color="subdued">
                {data.remote.remoteBlockOnFailure ? ui.onLabel : ui.offUnknownLabel}
              </s-text>
            </s-stack>
          </s-grid>

          <s-stack direction="inline" gap="small">
            <s-button disabled={isSubmitting} onClick={handleRefresh}>
              {ui.refreshStatusLabel}
            </s-button>
            {data.remote.remoteEnabled ? (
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

      {/* 2. Protection rules */}
      <SettingsSectionCard
        heading={ui.rulesHeading}
        subheading={ui.rulesSubheading}
      >
        <s-stack gap="small">
          <s-select
            label={ui.protectionModeLabel}
            value={mode}
            onChange={(e) => updateMode(e.currentTarget.value as CheckoutProtectionMode)}
          >
            <s-option value="off">{ui.modeOff}</s-option>
            <s-option value="legacy_tag">{ui.modeTag}</s-option>
            <s-option value="strict_b2b" disabled={!data.eligibility.strictB2bSupported}>
              {ui.modeStrictB2b}
            </s-option>
          </s-select>

          {!data.eligibility.strictB2bSupported ? (
            <s-banner tone="info" heading={ui.strictUnavailableHeading}>
              <s-paragraph>
                {data.eligibility.strictB2bBlockers.join(" ") ||
                  ui.strictUnavailableFallback}
              </s-paragraph>
            </s-banner>
          ) : null}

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
            <s-stack gap="small">
              <s-banner tone="warning" heading={ui.strictBannerHeading}>
                <s-paragraph>
                  {ui.strictBannerBody}
                </s-paragraph>
              </s-banner>
              <s-checkbox
                label={ui.matchContactLabel}
                checked={requireCompanyContact}
                details={ui.matchContactHelp}
                onChange={(e) => setRequireCompanyContact(Boolean(e.currentTarget.checked))}
              />
            </s-stack>
          ) : null}
        </s-stack>
      </SettingsSectionCard>

      {/* 3. Checkout experience */}
      <SettingsSectionCard
        heading={storeUi.checkoutExperienceHeading}
        subheading={storeUi.checkoutExperienceHelp}
      >
        <CheckoutExperienceFields
          storeUi={storeUi}
          settings={settings}
          protection={protectionForExperience}
          onChange={(next) => setSettings((prev) => ({ ...prev, ...next }))}
        />
      </SettingsSectionCard>

      {/* 4. Native checkout messages (collapsible) */}
      <SettingsCollapsibleSection
        id="checkout-native-messages"
        heading={ui.nativeMessagesHeading}
        subheading={ui.nativeMessagesSubheading}
        open={messagesOpen}
        onToggle={() => setMessagesOpen((v) => !v)}
      >
        {mode === "off" ? (
          <s-paragraph color="subdued">
            {ui.nativeMessagesOffHint}
          </s-paragraph>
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
      </SettingsCollapsibleSection>

      {/* 5. Advanced settings (collapsible) */}
      <SettingsCollapsibleSection
        id="checkout-advanced-settings"
        heading={ui.advancedHeading}
        subheading={ui.advancedSubheading}
        open={advancedOpen}
        onToggle={() => setAdvancedOpen((v) => !v)}
      >
        <s-text color="subdued">
          {ui.b2bCompaniesLabel}:{" "}
          {data.capabilities.hasCompaniesAccess ? ui.availableLabel : ui.notAvailableLabel}
        </s-text>
        <s-text color="subdued">
          {ui.validationFunctionLabel}:{" "}
          {data.functionInfo.installed
            ? `${data.functionInfo.title || ui.installedLabel}${
                data.functionInfo.apiVersion ? ` · ${data.functionInfo.apiVersion}` : ""
              }`
            : ui.notInstalledLabel}
        </s-text>
        <s-text color="subdued">
          {ui.syncLabel}: {configSyncMatch ? ui.matchedLabel : ui.needsSyncLabel} · {ui.remoteLabel}:{" "}
          {data.remote.remoteEnabled ? ui.onLabel : ui.modeOff} · {ui.statusLabel}:{" "}
          {data.remote.activationStatus}
        </s-text>
        {data.remote.lastError ? (
          <s-banner tone="critical" heading={ui.lastErrorHeading}>
            <s-paragraph>{data.remote.lastError}</s-paragraph>
          </s-banner>
        ) : null}
        <s-paragraph color="subdued">{data.eligibility.functionAvailabilityNote}</s-paragraph>
        {data.remote.activationStatus === "activation_failed" ||
        data.remote.activationStatus === "configuration_mismatch" ||
        data.remote.activationStatus === "pending_activation" ? (
          <s-button
            disabled={isSubmitting}
            onClick={() => submitSync(mode, mode === "strict_b2b")}
          >
            {ui.retrySyncLabel}
          </s-button>
        ) : null}
      </SettingsCollapsibleSection>

      <s-stack direction="inline" gap="small">
        <s-button
          variant="primary"
          loading={isSubmitting}
          disabled={isSubmitting}
          onClick={handleSaveClick}
        >
          {mode === "off" ? ui.saveTurnOffLabel : ui.saveLabel}
        </s-button>
        <s-button disabled={isSubmitting} onClick={handleRefresh}>
          {ui.refreshLabel}
        </s-button>
        <s-button disabled={isSubmitting} onClick={handleResyncGuardMetafields}>
          {ui.resyncGuardLabel}
        </s-button>
      </s-stack>
      <s-paragraph color="subdued">{ui.resyncGuardHelp}</s-paragraph>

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
