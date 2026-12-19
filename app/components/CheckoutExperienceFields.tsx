import { useRef } from "react";
import { CHECKOUT_APPROVAL_POPUP_DEFAULTS } from "../lib/checkout-approval-popup";
import {
  deriveStorefrontInterceptFromPolicy,
  isCheckoutExperienceMode,
  isLegacyStorefrontOnlyProtection,
  type CheckoutExperienceMode,
} from "../lib/checkout-experience-policy";
import type { CheckoutProtectionMode } from "../lib/checkout-validation-config";
import type { SettingsStoreUiStrings } from "../lib/settings-ui-i18n";

export type CheckoutExperienceSettingsSlice = {
  checkoutExperienceMode: CheckoutExperienceMode;
  showCheckoutApprovalPopup: boolean;
  redirectGuestsFromCheckout: boolean;
  blockLoggedInWithoutApprovedTag: boolean;
  checkoutApprovalPopupTitle: string;
  checkoutApprovalPopupMessage: string;
  loggedInCheckoutBlockedMessage: string;
  checkoutApprovalPopupPendingMessage: string;
  checkoutApprovalPopupRegisterLabel: string;
  checkoutApprovalPopupSignInLabel: string;
};

export type ProtectionPolicyForExperience = {
  desiredMode: CheckoutProtectionMode;
  requireAuthentication: boolean;
  remoteEnabled: boolean;
};

interface OverlayModalElement extends HTMLElement {
  showOverlay?: () => void;
  hideOverlay?: () => void;
}

const PREVIEW_MODAL_ID = "approvefy-checkout-approval-popup-preview";

export function applyExperienceToSettingsSlice<T extends CheckoutExperienceSettingsSlice>(
  prev: T,
  experienceMode: CheckoutExperienceMode,
  protection: ProtectionPolicyForExperience,
): T {
  const derived = deriveStorefrontInterceptFromPolicy({
    experienceMode,
    protectionMode: protection.desiredMode,
    requireAuthentication: protection.requireAuthentication,
  });
  return {
    ...prev,
    checkoutExperienceMode: experienceMode,
    ...derived,
  };
}

/** Checkout experience choice list + optional popup customization + preview modal. */
export function CheckoutExperienceFields({
  storeUi,
  settings,
  onChange,
  protection,
}: {
  storeUi: SettingsStoreUiStrings;
  settings: CheckoutExperienceSettingsSlice;
  onChange: (next: CheckoutExperienceSettingsSlice) => void;
  protection: ProtectionPolicyForExperience;
}) {
  const previewModalRef = useRef<OverlayModalElement | null>(null);
  const experienceMode: CheckoutExperienceMode = isCheckoutExperienceMode(
    settings.checkoutExperienceMode,
  )
    ? settings.checkoutExperienceMode
    : "popup";
  const popupMode = experienceMode === "popup";
  const popupTitle =
    settings.checkoutApprovalPopupTitle.trim() ||
    CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupTitle;
  const popupMessage =
    (settings.checkoutApprovalPopupMessage || settings.loggedInCheckoutBlockedMessage).trim() ||
    CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupMessage;
  const registerLabel =
    settings.checkoutApprovalPopupRegisterLabel.trim() ||
    CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupRegisterLabel;
  const signInLabel =
    settings.checkoutApprovalPopupSignInLabel.trim() ||
    CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupSignInLabel;

  const legacyStorefrontOnly = isLegacyStorefrontOnlyProtection(
    experienceMode,
    protection.desiredMode,
  );
  const nativeConfiguredButNotActive =
    protection.desiredMode !== "off" &&
    !protection.remoteEnabled &&
    experienceMode !== "native_only";

  return (
    <s-stack gap="small">
      {legacyStorefrontOnly ? (
        <s-banner tone="warning" heading={storeUi.experienceLegacyBannerHeading}>
          <s-paragraph>{storeUi.experienceLegacyBannerBody}</s-paragraph>
        </s-banner>
      ) : null}

      {nativeConfiguredButNotActive ? (
        <s-banner tone="info" heading={storeUi.experienceNativeInactiveBannerHeading}>
          <s-paragraph>{storeUi.experienceNativeInactiveBannerBody}</s-paragraph>
        </s-banner>
      ) : null}

      <s-choice-list
        label={storeUi.checkoutExperienceLabel}
        name="checkoutExperienceMode"
        values={[experienceMode]}
        onChange={(e) => {
          const el = e.currentTarget as unknown as { values?: string[] };
          const next = Array.isArray(el.values) ? el.values[0] : experienceMode;
          if (!isCheckoutExperienceMode(next)) return;
          onChange(applyExperienceToSettingsSlice(settings, next, protection));
        }}
      >
        <s-choice value="popup">
          {storeUi.experiencePopupLabel}
          <s-text slot="details" color="subdued">
            {storeUi.experiencePopupHelp} · {storeUi.experienceRecommendedBadge}
          </s-text>
        </s-choice>
        <s-choice value="redirect">
          {storeUi.experienceRedirectLabel}
          <s-text slot="details" color="subdued">
            {storeUi.experienceRedirectHelp}
          </s-text>
        </s-choice>
        <s-choice value="native_only">
          {storeUi.experienceNativeLabel}
          <s-text slot="details" color="subdued">
            {storeUi.experienceNativeHelp}
          </s-text>
        </s-choice>
      </s-choice-list>

      {popupMode ? (
        <>
          <s-text-field
            label={storeUi.approvalPopupTitleLabel}
            value={settings.checkoutApprovalPopupTitle}
            placeholder={CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupTitle}
            onInput={(e) =>
              onChange({
                ...settings,
                checkoutApprovalPopupTitle: e.currentTarget.value,
              })
            }
          />
          <s-text-area
            label={storeUi.popupMessageLabel}
            value={
              settings.checkoutApprovalPopupMessage || settings.loggedInCheckoutBlockedMessage
            }
            placeholder={CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupMessage}
            rows={2}
            details={storeUi.popupMessageHelp}
            onInput={(e) => {
              const checkoutApprovalPopupMessage = e.currentTarget.value;
              onChange({
                ...settings,
                checkoutApprovalPopupMessage,
                loggedInCheckoutBlockedMessage: checkoutApprovalPopupMessage,
              });
            }}
          />
          <s-text-area
            label={storeUi.approvalPopupPendingLabel}
            value={settings.checkoutApprovalPopupPendingMessage}
            placeholder={CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupPendingMessage}
            rows={2}
            details={storeUi.approvalPopupPendingHelp}
            onInput={(e) =>
              onChange({
                ...settings,
                checkoutApprovalPopupPendingMessage: e.currentTarget.value,
              })
            }
          />
          <s-grid gridTemplateColumns="1fr 1fr" gap="base">
            <s-text-field
              label={storeUi.approvalPopupRegisterLabel}
              value={settings.checkoutApprovalPopupRegisterLabel}
              placeholder={CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupRegisterLabel}
              onInput={(e) =>
                onChange({
                  ...settings,
                  checkoutApprovalPopupRegisterLabel: e.currentTarget.value,
                })
              }
            />
            <s-text-field
              label={storeUi.approvalPopupSignInLabel}
              value={settings.checkoutApprovalPopupSignInLabel}
              placeholder={CHECKOUT_APPROVAL_POPUP_DEFAULTS.checkoutApprovalPopupSignInLabel}
              onInput={(e) =>
                onChange({
                  ...settings,
                  checkoutApprovalPopupSignInLabel: e.currentTarget.value,
                })
              }
            />
          </s-grid>
          <s-button
            variant="secondary"
            icon="view"
            commandFor={PREVIEW_MODAL_ID}
            command="--show"
            onClick={() => previewModalRef.current?.showOverlay?.()}
          >
            {storeUi.previewPopupButtonLabel}
          </s-button>
        </>
      ) : null}

      <s-modal
        id={PREVIEW_MODAL_ID}
        heading={popupTitle}
        size="small-100"
        ref={(el) => {
          previewModalRef.current = el as OverlayModalElement | null;
        }}
      >
        <s-stack gap="base">
          <s-paragraph>{popupMessage}</s-paragraph>
          <s-stack direction="inline" gap="small">
            <s-button variant="primary">{registerLabel}</s-button>
            <s-button variant="secondary">{signInLabel}</s-button>
          </s-stack>
          <s-paragraph color="subdued">{storeUi.previewPopupDisclaimer}</s-paragraph>
        </s-stack>
        <s-button
          slot="primary-action"
          variant="primary"
          commandFor={PREVIEW_MODAL_ID}
          command="--hide"
          onClick={() => previewModalRef.current?.hideOverlay?.()}
        >
          {storeUi.previewPopupCloseLabel}
        </s-button>
      </s-modal>
    </s-stack>
  );
}
