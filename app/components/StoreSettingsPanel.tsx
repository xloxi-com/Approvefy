import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useFetcher } from "react-router";
import {
  describeCustomerAccountsCompatibility,
  type ExtendedCustomerAccountsVersion,
} from "../lib/storefront-auth";
import type { SettingsStoreUiStrings } from "../lib/settings-ui-i18n";
import type { CustomerApprovalSettings } from "../routes/app.settings";
import { classifyPriceVisibilityTheme } from "../lib/price-visibility";
import {
  readPolarisCheckboxChecked,
  readPolarisFieldValue,
} from "../lib/polaris-field-events";
import {
  DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE,
  customerAccountsSupportMenu,
} from "../lib/customer-account-menu-integration";
import { getFeaturePermissionsUiStrings } from "../lib/feature-permissions-ui-i18n";
import { useAdminUiLanguage } from "../lib/use-admin-ui";
import { GrantFeaturePermissions } from "./GrantFeaturePermissions";
import type { CustomerAccountMenuIntegrationStatusCode } from "../lib/customer-account-menu-integration";
import { SettingsSectionCard } from "./SettingsSectionCard";

export type RegistrationPageDestinationUi = {
  ok: boolean;
  warning: string | null;
  pageExists: boolean;
  pagePublished: boolean;
  targetsRegistrationPage: boolean;
};

export type CustomerAccountMenuIntegrationUi = {
  ok: boolean;
  status: CustomerAccountMenuIntegrationStatusCode | string;
  requiredScopes: string[];
  missingScopes: string[];
  hasNavigationScopes: boolean;
  menuHandle: string;
  menus: Array<{
    id: string;
    handle: string;
    title: string;
    isDefault: boolean;
    itemCount: number;
    fingerprint: string;
    hasRegisterLink: boolean;
  }>;
  selectedMenu: {
    id: string;
    handle: string;
    title: string;
    fingerprint: string;
    hasRegisterLink: boolean;
  } | null;
  registrationPath: string;
  registrationPagePublished: boolean;
  message: string | null;
  manualSetupSteps: string[];
  customerAccountsVersion?: string;
};

type MenuActionData = {
  ok?: boolean;
  intent?: string;
  error?: string;
  customerAccountMenuIntegration?: CustomerAccountMenuIntegrationUi | null;
  menuMutation?: {
    status?: string;
    message?: string | null;
    missingScopes?: string[];
  } | null;
};

export function resolveRegistrationPageHref(
  storeDomain: string,
  pathOrUrl: string,
): string | null {
  const raw = (pathOrUrl || "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const host = storeDomain.includes(".") ? storeDomain : `${storeDomain}.myshopify.com`;
  const path = raw.startsWith("/") ? raw : `/${raw}`;
  return `https://${host}${path}`;
}

function StoreDisclosure({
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

export function StoreSettingsPanel({
  storeUi,
  settings,
  setSettings,
  storeDomain,
  registrationDestination,
  customerAccountsVersion,
  postLoginDestinationWarning,
  customerAccountMenuIntegration = null,
  registerMenuLabel = "Register",
  publishedThemeName = null,
  themeSetupCheckAvailable = false,
}: {
  storeUi: SettingsStoreUiStrings;
  settings: CustomerApprovalSettings;
  setSettings: Dispatch<SetStateAction<CustomerApprovalSettings>>;
  storeDomain: string;
  registrationDestination: RegistrationPageDestinationUi | null;
  customerAccountsVersion: ExtendedCustomerAccountsVersion;
  postLoginDestinationWarning?: string | null;
  /** @deprecated Kept for call-site compatibility; unused after legacy experience UI removal. */
  appEmbedEnabled?: boolean;
  themeSetupCheckAvailable?: boolean;
  customerAccountMenuIntegration?: CustomerAccountMenuIntegrationUi | null;
  registerMenuLabel?: string;
  publishedThemeName?: string | null;
}) {
  const adminUiLanguage = useAdminUiLanguage();
  const permUi = getFeaturePermissionsUiStrings(adminUiLanguage);
  const menuFetcher = useFetcher<MenuActionData>();
  const [selectedHandle, setSelectedHandle] = useState(
    customerAccountMenuIntegration?.menuHandle || DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE,
  );

  const liveIntegration =
    menuFetcher.data?.customerAccountMenuIntegration ?? customerAccountMenuIntegration;
  const mutationMessage = menuFetcher.data?.menuMutation?.message || null;
  const mutationOk = menuFetcher.data?.menuMutation
    ? menuFetcher.data.ok === true
    : null;

  useEffect(() => {
    if (liveIntegration?.menuHandle) {
      setSelectedHandle(liveIntegration.menuHandle);
    }
  }, [liveIntegration?.menuHandle]);

  const registrationHref = resolveRegistrationPageHref(
    storeDomain,
    settings.guestCheckoutRedirectUrl,
  );
  const themeCompat = classifyPriceVisibilityTheme(publishedThemeName);
  const themeStatus = themeSetupCheckAvailable ? themeCompat.status : "partial";
  const themeBadgeTone =
    themeStatus === "verified" ? "info" : themeStatus === "unsupported" ? "critical" : "warning";
  const themeBadgeLabel =
    themeStatus === "verified"
      ? storeUi.priceThemeStatusVerified
      : themeStatus === "unsupported"
        ? storeUi.priceThemeStatusUnsupported
        : storeUi.priceThemeStatusPartial;

  const destination = registrationDestination;
  const showDestinationWarning = Boolean(destination && !destination.ok && destination.warning);
  const publishedBadgeTone =
    destination?.ok && destination.pagePublished
      ? "success"
      : destination?.targetsRegistrationPage
        ? "warning"
        : "info";
  const publishedBadgeLabel = !destination
    ? storeUi.registrationPageStatusUnknown
    : !destination.targetsRegistrationPage
      ? storeUi.registrationPageStatusCustom
      : destination.pagePublished
        ? storeUi.registrationPageStatusPublished
        : destination.pageExists
          ? storeUi.registrationPageStatusUnpublished
          : storeUi.registrationPageStatusMissing;

  const liveAccountsVersion = liveIntegration?.customerAccountsVersion;
  const accountsVersion =
    liveAccountsVersion && liveAccountsVersion !== "unknown"
      ? (liveAccountsVersion as ExtendedCustomerAccountsVersion)
      : customerAccountsVersion;
  const authCompat = describeCustomerAccountsCompatibility(accountsVersion);
  const menuSupported =
    liveIntegration?.status !== "unsupported_accounts" &&
    customerAccountsSupportMenu(accountsVersion);

  const selectedMenu =
    liveIntegration?.menus?.find((m) => m.handle === selectedHandle) ||
    liveIntegration?.selectedMenu ||
    null;
  const busy = menuFetcher.state !== "idle";
  const registerPresent = selectedMenu?.hasRegisterLink === true;
  const menuAccessGranted = liveIntegration?.hasNavigationScopes === true;
  const showMenuControls = menuSupported || (liveIntegration?.menus?.length || 0) > 0;
  const showMenuDestinationWarning =
    Boolean(destination && destination.targetsRegistrationPage && !destination.ok);
  const priceFieldsDisabled = settings.priceRestrictionEnabled !== true;

  function refreshMenuStatus() {
    const fd = new FormData();
    fd.set("intent", "inspectCustomerAccountMenu");
    fd.set("menuHandle", selectedHandle);
    menuFetcher.submit(fd, { method: "post" });
  }

  function confirmAddRegister() {
    const fd = new FormData();
    fd.set("intent", "addRegisterToCustomerAccountMenu");
    fd.set("confirm", "1");
    fd.set("menuHandle", selectedHandle);
    if (selectedMenu?.id) fd.set("menuId", selectedMenu.id);
    if (selectedMenu?.fingerprint) fd.set("expectedFingerprint", selectedMenu.fingerprint);
    fd.set("registerLabel", registerMenuLabel);
    menuFetcher.submit(fd, { method: "post" });
  }

  function confirmRemoveRegister() {
    const fd = new FormData();
    fd.set("intent", "removeRegisterFromCustomerAccountMenu");
    fd.set("confirm", "1");
    fd.set("menuHandle", selectedHandle);
    if (selectedMenu?.id) fd.set("menuId", selectedMenu.id);
    if (selectedMenu?.fingerprint) fd.set("expectedFingerprint", selectedMenu.fingerprint);
    menuFetcher.submit(fd, { method: "post" });
  }

  return (
    <s-stack gap="base">
      <SettingsSectionCard
        heading={storeUi.customerLoginHeading}
        badge={<s-badge tone={authCompat.tone}>{authCompat.label}</s-badge>}
      >
        <s-stack gap="small">
          <s-paragraph color="subdued">{authCompat.summary}</s-paragraph>
          {authCompat.deprecationNotice ? (
            <s-banner tone="warning" heading="Update recommended">
              <s-paragraph>{authCompat.deprecationNotice}</s-paragraph>
            </s-banner>
          ) : null}
          <s-text-field
            label={storeUi.postLoginRedirectLabel}
            value={settings.postLoginRedirectPath || "/"}
            placeholder="/"
            details={storeUi.postLoginRedirectHelp}
            onInput={(e) => {
              const postLoginRedirectPath = e.currentTarget.value;
              setSettings((prev) => ({
                ...prev,
                postLoginRedirectPath,
              }));
            }}
          />
          {postLoginDestinationWarning ? (
            <s-banner tone="warning" heading={storeUi.registrationPageWarningHeading}>
              <s-paragraph>{postLoginDestinationWarning}</s-paragraph>
            </s-banner>
          ) : null}
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard heading={storeUi.priceVisibilityHeading}>
        <s-stack gap="small">
          <s-checkbox
            label={storeUi.priceRestrictionEnableLabel}
            checked={settings.priceRestrictionEnabled === true}
            onChange={(e) => {
              const priceRestrictionEnabled = readPolarisCheckboxChecked(e);
              setSettings((prev) => ({
                ...prev,
                priceRestrictionEnabled,
              }));
            }}
          />
          <s-choice-list
            label={storeUi.priceVisibilityWhoCanSeeLabel}
            name="priceVisibilityMode"
            values={[settings.priceVisibilityMode || "logged_in"]}
            disabled={priceFieldsDisabled}
            onChange={(e) => {
              const selected = Array.from((e.currentTarget.values ?? []) as string[])[0];
              const priceVisibilityMode =
                selected === "shopify_b2b" || selected === "approvefy_approved"
                  ? selected
                  : "logged_in";
              setSettings((prev) => ({
                ...prev,
                priceVisibilityMode,
              }));
            }}
          >
            <s-choice value="logged_in">{storeUi.priceVisibilityLoggedIn}</s-choice>
            <s-choice value="shopify_b2b">{storeUi.priceVisibilityShopifyB2b}</s-choice>
            <s-choice value="approvefy_approved">{storeUi.priceVisibilityApprovefyApproved}</s-choice>
          </s-choice-list>
          <s-checkbox
            label={storeUi.priceHidePurchaseLabel}
            details={storeUi.priceHidePurchaseHelp}
            checked={settings.hidePurchaseButtons === true}
            disabled={priceFieldsDisabled}
            onChange={(e) => {
              const hidePurchaseButtons = readPolarisCheckboxChecked(e);
              setSettings((prev) => ({
                ...prev,
                hidePurchaseButtons,
              }));
            }}
          />
          <s-paragraph color="subdued">{storeUi.priceVisibilitySecurityNotice}</s-paragraph>
          <s-paragraph color="subdued">{storeUi.priceVisibilityCheckoutNotice}</s-paragraph>
          <s-stack
            direction="inline"
            gap="small"
            alignItems="center"
            accessibilityLabel={storeUi.priceThemeCompatHeading}
          >
            <s-text>
              {publishedThemeName
                ? `${storeUi.priceThemeNameLabel}: ${publishedThemeName}`
                : storeUi.priceThemeNameUnknown}
            </s-text>
            <s-badge tone={themeBadgeTone}>{themeBadgeLabel}</s-badge>
          </s-stack>
          <s-paragraph color="subdued">{storeUi.priceThemeCompatHelp}</s-paragraph>
          <StoreDisclosure heading={storeUi.priceCustomizeMessagesHeading}>
            <s-stack gap="small">
              <s-text-field
                label={storeUi.priceLoginButtonTextLabel}
                value={settings.priceLoginButtonText || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceLoginButtonText = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceLoginButtonText,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceRegisterButtonTextLabel}
                value={settings.priceRegisterButtonText || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceRegisterButtonText = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceRegisterButtonText,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.pricePendingMessageLabel}
                value={settings.pricePendingApprovalMessage || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const pricePendingApprovalMessage = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    pricePendingApprovalMessage,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceRejectedMessageLabel}
                value={settings.priceRejectedAccountMessage || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceRejectedAccountMessage = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceRejectedAccountMessage,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceB2bMessageLabel}
                value={settings.priceB2bAccessMessage || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceB2bAccessMessage = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceB2bAccessMessage,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceUnavailableMessageLabel}
                value={settings.priceUnavailableMessage || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceUnavailableMessage = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceUnavailableMessage,
                  }));
                }}
              />
              <s-button
                variant="secondary"
                disabled={priceFieldsDisabled}
                onClick={() => {
                  setSettings((prev) => ({
                    ...prev,
                    priceLoginButtonText: "",
                    priceRegisterButtonText: "",
                    pricePendingApprovalMessage: "",
                    priceRejectedAccountMessage: "",
                    priceB2bAccessMessage: "",
                    priceUnavailableMessage: "",
                  }));
                }}
              >
                {storeUi.priceResetMessagesLabel}
              </s-button>
            </s-stack>
          </StoreDisclosure>
          <StoreDisclosure heading={storeUi.priceAdvancedThemeHeading}>
            <s-stack gap="small">
              <s-text-field
                label={storeUi.priceCustomPriceSelectorsLabel}
                details={storeUi.priceCustomSelectorsHelp}
                value={settings.priceCustomPriceSelectors || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceCustomPriceSelectors = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceCustomPriceSelectors,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceCustomCardSelectorsLabel}
                details={storeUi.priceCustomSelectorsHelp}
                value={settings.priceCustomCardSelectors || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceCustomCardSelectors = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceCustomCardSelectors,
                  }));
                }}
              />
              <s-text-field
                label={storeUi.priceCustomPurchaseSelectorsLabel}
                details={storeUi.priceCustomSelectorsHelp}
                value={settings.priceCustomPurchaseSelectors || ""}
                disabled={priceFieldsDisabled}
                onInput={(e) => {
                  const priceCustomPurchaseSelectors = e.currentTarget.value;
                  setSettings((prev) => ({
                    ...prev,
                    priceCustomPurchaseSelectors,
                  }));
                }}
              />
            </s-stack>
          </StoreDisclosure>
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard heading={storeUi.customerAccountHeading}>
        <s-stack gap="small">
          <s-paragraph color="subdued">{storeUi.customerAccountSectionHelp}</s-paragraph>
          {!menuSupported ? (
            <s-banner tone="info" heading={storeUi.nativeAccountMenuHeading}>
              <s-paragraph>{permUi.navigationUnsupported}</s-paragraph>
            </s-banner>
          ) : liveIntegration?.missingScopes?.length ? (
            <GrantFeaturePermissions
              feature="online_store_navigation"
              heading={storeUi.nativeAccountMenuScopesHeading}
              body={permUi.navigationPermissionBody}
              missingScopes={liveIntegration.missingScopes}
              language={adminUiLanguage}
              disabled={busy}
              onGranted={refreshMenuStatus}
            />
          ) : null}

          {menuSupported && liveIntegration && !liveIntegration.missingScopes?.length && liveIntegration.message ? (
            <s-banner
              tone={
                liveIntegration.status === "register_link_present"
                  ? "success"
                  : liveIntegration.status === "register_link_missing"
                    ? "info"
                    : "warning"
              }
              heading={
                liveIntegration.status === "register_link_present"
                  ? storeUi.nativeAccountMenuStatusPresent
                  : liveIntegration.status === "register_link_missing"
                    ? storeUi.nativeAccountMenuStatusMissing
                    : storeUi.nativeAccountMenuHeading
              }
            >
              <s-paragraph>{liveIntegration.message}</s-paragraph>
            </s-banner>
          ) : null}

          {mutationMessage ? (
            <s-banner
              tone={mutationOk ? "success" : "critical"}
              heading={storeUi.nativeAccountMenuHeading}
            >
              <s-paragraph>{mutationMessage}</s-paragraph>
            </s-banner>
          ) : null}

          {showMenuDestinationWarning ? (
            <s-banner tone="warning" heading={storeUi.registrationPageWarningHeading}>
              <s-paragraph>
                {destination?.warning || storeUi.accountIconRedirectDestinationWarning}
              </s-paragraph>
            </s-banner>
          ) : null}

          {!showMenuControls ? null : (liveIntegration?.menus?.length || 0) > 0 ? (
            <s-select
              label={storeUi.nativeAccountMenuSelectLabel}
              value={selectedHandle}
              onChange={(e) => {
                const next = readPolarisFieldValue(e) || DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE;
                setSelectedHandle(next);
              }}
            >
              {selectedMenu ? null : (
                <s-option value={selectedHandle}>{selectedHandle}</s-option>
              )}
              {liveIntegration!.menus.map((menu) => (
                <s-option key={menu.id} value={menu.handle}>
                  {`${menu.title} (${menu.handle})`}
                </s-option>
              ))}
            </s-select>
          ) : (
            <s-text-field
              label={storeUi.nativeAccountMenuSelectLabel}
              value={selectedHandle}
              details={DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE}
              onInput={(e) => setSelectedHandle(e.currentTarget.value)}
            />
          )}

          {showMenuControls ? (
          <s-stack direction="inline" gap="small">
            <s-button variant="secondary" disabled={busy} onClick={refreshMenuStatus}>
              {storeUi.nativeAccountMenuRefreshLabel}
            </s-button>
            <s-button
              variant="primary"
              disabled={
                busy ||
                !menuSupported ||
                !menuAccessGranted ||
                !selectedMenu ||
                liveIntegration?.registrationPagePublished === false ||
                registerPresent
              }
              commandFor="approvefy-native-account-menu-confirm"
            >
              {storeUi.nativeAccountMenuAddRegisterLabel}
            </s-button>
            <s-button
              variant="secondary"
              tone="critical"
              disabled={
                busy ||
                !menuAccessGranted ||
                !registerPresent
              }
              commandFor="approvefy-native-account-menu-remove-confirm"
            >
              {storeUi.nativeAccountMenuRemoveRegisterLabel}
            </s-button>
          </s-stack>
          ) : null}

          {(liveIntegration?.manualSetupSteps?.length || 0) > 0 ? (
            <StoreDisclosure heading={storeUi.nativeAccountMenuManualHeading}>
              <s-stack gap="small">
                {liveIntegration!.manualSetupSteps.map((step) => (
                  <s-paragraph key={step}>{step}</s-paragraph>
                ))}
              </s-stack>
            </StoreDisclosure>
          ) : null}

          <s-checkbox
            label={storeUi.showAuthTabsLabel}
            checked={settings.showAuthTabsOnRegistration}
            details={storeUi.showAuthTabsHelp}
            onChange={(e) => {
              const checked = readPolarisCheckboxChecked(e);
              setSettings((prev) => ({
                ...prev,
                showAuthTabsOnRegistration: checked,
              }));
            }}
          />

          <s-modal
            id="approvefy-native-account-menu-confirm"
            heading={storeUi.nativeAccountMenuConfirmHeading}
          >
            <s-paragraph>{storeUi.nativeAccountMenuConfirmBody}</s-paragraph>
            <s-paragraph color="subdued">{storeUi.nativeAccountMenuSignedInNote}</s-paragraph>
            <s-button
              slot="secondary-actions"
              commandFor="approvefy-native-account-menu-confirm"
              command="--hide"
            >
              {storeUi.nativeAccountMenuCancelLabel}
            </s-button>
            <s-button
              slot="primary-action"
              variant="primary"
              disabled={busy}
              commandFor="approvefy-native-account-menu-confirm"
              command="--hide"
              onClick={confirmAddRegister}
            >
              {storeUi.nativeAccountMenuConfirmAction}
            </s-button>
          </s-modal>

          <s-modal
            id="approvefy-native-account-menu-remove-confirm"
            heading={storeUi.nativeAccountMenuRemoveConfirmHeading}
          >
            <s-paragraph>{storeUi.nativeAccountMenuRemoveConfirmBody}</s-paragraph>
            <s-button
              slot="secondary-actions"
              commandFor="approvefy-native-account-menu-remove-confirm"
              command="--hide"
            >
              {storeUi.nativeAccountMenuCancelLabel}
            </s-button>
            <s-button
              slot="primary-action"
              variant="primary"
              tone="critical"
              disabled={busy}
              commandFor="approvefy-native-account-menu-remove-confirm"
              command="--hide"
              onClick={confirmRemoveRegister}
            >
              {storeUi.nativeAccountMenuRemoveConfirmAction}
            </s-button>
          </s-modal>
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard
        heading={storeUi.registrationPageHeading}
        badge={<s-badge tone={publishedBadgeTone}>{publishedBadgeLabel}</s-badge>}
      >
        <s-stack gap="small">
          {showDestinationWarning ? (
            <s-banner tone="warning" heading={storeUi.registrationPageWarningHeading}>
              <s-paragraph>{destination?.warning}</s-paragraph>
            </s-banner>
          ) : null}

          <s-text-field
            label={storeUi.redirectUrlLabel}
            value={settings.guestCheckoutRedirectUrl}
            placeholder={storeUi.redirectUrlPlaceholder}
            details={storeUi.redirectUrlHelp}
            onInput={(e) => {
              const guestCheckoutRedirectUrl = e.currentTarget.value;
              setSettings((prev) => ({
                ...prev,
                guestCheckoutRedirectUrl,
              }));
            }}
          />

          <s-button
            variant="secondary"
            href={registrationHref ?? undefined}
            target="_blank"
            disabled={!registrationHref}
            icon="external"
          >
            {storeUi.viewRegistrationPageLabel}
          </s-button>
        </s-stack>
      </SettingsSectionCard>
    </s-stack>
  );
}
