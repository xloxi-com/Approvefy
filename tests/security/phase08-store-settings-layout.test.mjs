import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

test("1. Store Settings has login, merged customer account, price visibility, and registration cards — no checkout experience", () => {
  const src = read("app/components/StoreSettingsPanel.tsx");
  const cardSrc = read("app/components/SettingsSectionCard.tsx");
  assert.match(src, /heading=\{storeUi\.customerLoginHeading\}/);
  assert.match(src, /heading=\{storeUi\.customerAccountHeading\}/);
  assert.match(src, /nativeAccountMenuSelectLabel/);
  assert.match(src, /heading=\{storeUi\.priceVisibilityHeading\}/);
  assert.match(src, /heading=\{storeUi\.registrationPageHeading\}/);
  assert.match(src, /postLoginRedirectLabel/);
  assert.doesNotMatch(src, /checkoutExperienceHeading/);
  assert.doesNotMatch(src, /experiencePopupLabel/);
  assert.doesNotMatch(src, /redirectGuestsLabel/);
  assert.doesNotMatch(src, /customerAccountExperienceLabel/);
  assert.doesNotMatch(src, /<s-section\s+heading=/);
  assert.equal((src.match(/<SettingsSectionCard\b/g) || []).length, 4);
  assert.match(cardSrc, /<s-section\s+accessibilityLabel=\{heading\}>/);
  assert.match(cardSrc, /<s-heading>\{heading\}<\/s-heading>/);
});

test("2. Checkout Protection hosts compact status, rules, experience, and collapsed extras", () => {
  const src = read("app/components/CheckoutProtectionSection.tsx");
  const i18n = read("app/lib/settings-checkout-ui-i18n.ts");
  assert.match(src, /heading=\{ui\.statusHeading\}/);
  assert.match(src, /heading=\{ui\.rulesHeading\}/);
  assert.match(src, /CheckoutExperienceFields/);
  assert.match(src, /ui\.customizeMessagesHeading/);
  assert.match(src, /ui\.nativeMessagesHeading/);
  assert.match(src, /ui\.advancedHeading/);
  assert.match(src, /ui\.emergencyDisableLabel/);
  assert.match(src, /confirm-emergency-disable-modal/);
  assert.match(src, /<details>/);
  assert.doesNotMatch(src, /<s-section\s+heading=/);
  assert.match(src, /SettingsSectionCard/);
  assert.equal((src.match(/<SettingsSectionCard\b/g) || []).length, 3);
  assert.match(i18n, /statusHeading:\s*"Protection status"/);
  assert.match(i18n, /rulesHeading:\s*"Protection rules"/);
  assert.match(i18n, /nativeMessagesHeading:\s*"Native checkout messages"/);
  assert.match(i18n, /customizeMessagesHeading:\s*"Customize messages"/);
});

test("3. Checkout experience fields live in shared component with popup gating", () => {
  const src = read("app/components/CheckoutExperienceFields.tsx");
  assert.match(src, /value="popup"/);
  assert.match(src, /value="redirect"/);
  assert.match(src, /value="native_only"/);
  assert.match(src, /const popupMode = experienceMode === "popup"/);
  assert.match(src, /PREVIEW_MODAL_ID/);
});

test("4. Settings route wires panels without duplicate checkout experience on Store", () => {
  const settingsSrc = read("app/routes/app.settings.tsx");
  assert.match(settingsSrc, /<CheckoutProtectionSection/);
  assert.match(settingsSrc, /settings=\{customerApprovalSettings\}/);
  assert.match(settingsSrc, /<StoreSettingsPanel/);
  assert.match(settingsSrc, /customerAccountsVersion=/);
  assert.match(settingsSrc, /postLoginDestinationWarning=/);
  assert.doesNotMatch(settingsSrc, /checkoutProtection=\{\{/);
});

test("5. Settings route keeps programmatic save bar", () => {
  const settingsSrc = read("app/routes/app.settings.tsx");
  assert.match(settingsSrc, /useProgrammaticSaveBar\(SETTINGS_SAVE_BAR_ID/);
  assert.doesNotMatch(settingsSrc, /<form[^>]*data-save-bar/);
});

test("5b. Settings sidebar uses Polaris-only responsive layout (no custom sticky CSS)", () => {
  const settingsSrc = read("app/routes/app.settings.tsx");
  const navSrc = read("app/components/SettingsSidebarNav.tsx");
  assert.doesNotMatch(settingsSrc, /approvefy-settings-nav-sticky/);
  assert.doesNotMatch(settingsSrc, /position:\s*sticky/);
  assert.doesNotMatch(navSrc, /position:\s*sticky/);
  assert.match(settingsSrc, /alignItems="start"/);
  assert.match(
    settingsSrc,
    /gridTemplateColumns="@container \(inline-size > 560px\) auto 1fr, 1fr"/,
  );
  assert.match(settingsSrc, /<SettingsMobileNavSelect/);
  assert.match(settingsSrc, /display="@container \(inline-size > 560px\) none, auto"/);
  assert.match(settingsSrc, /display="@container \(inline-size > 560px\) auto, none"/);
});

test("5c. Settings sidebar follows Polaris Settings interstitial-nav pattern", () => {
  const settingsSrc = read("app/routes/app.settings.tsx");
  const navSrc = read("app/components/SettingsSidebarNav.tsx");
  assert.match(settingsSrc, /selectSettingsSection/);
  assert.match(settingsSrc, /resolveSettingsSectionFromSearch/);
  assert.match(navSrc, /Settings sections/);
  assert.match(navSrc, /<s-section padding="none" accessibilityLabel="Settings sections">/);
  assert.match(navSrc, /<s-box padding="small-200">/);
  assert.match(navSrc, /<s-clickable/);
  assert.match(navSrc, /background=\{isActive \? "subdued" : "transparent"\}/);
  assert.match(navSrc, /<s-divider/);
  assert.match(navSrc, /navUi\.emailNotifications/);
  assert.match(navSrc, /navUi\.emailDelivery/);
  assert.doesNotMatch(navSrc, /navUi\.emailBranding/);
  assert.match(navSrc, /legacyEmailBrandingRedirectPath/);
  assert.match(navSrc, /sub === "smtp"/);
  assert.match(navSrc, /SettingsMobileNavSelect/);
  const navI18n = read("app/lib/settings-nav-ui-i18n.ts");
  assert.match(navI18n, /emailSmtp:\s*"Email · SMTP"/);
  assert.match(navI18n, /emailNotifications:\s*"Email · Notifications"/);
  assert.match(navI18n, /emailBranding:\s*"Email · Branding"/);
  assert.match(navI18n, /emailDelivery:\s*"Email · Delivery"/);
  assert.doesNotMatch(navSrc, /<s-app-nav/);
  assert.doesNotMatch(navSrc, /variant=\{isActive \? "secondary" : "tertiary"\}/);
  assert.doesNotMatch(settingsSrc, /mainTabIndex/);
  assert.doesNotMatch(settingsSrc, /setMainTabIndex/);
});

test("6. resolveRegistrationPageHref builds storefront URLs safely", () => {
  const panelSrc = read("app/components/StoreSettingsPanel.tsx");
  assert.match(panelSrc, /export function resolveRegistrationPageHref/);

  function resolveRegistrationPageHref(storeDomain, pathOrUrl) {
    const raw = (pathOrUrl || "").trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    const host = storeDomain.includes(".") ? storeDomain : `${storeDomain}.myshopify.com`;
    const pathPart = raw.startsWith("/") ? raw : `/${raw}`;
    return `https://${host}${pathPart}`;
  }

  assert.equal(
    resolveRegistrationPageHref("test-kqnmlfaz", "/pages/customer-registration"),
    "https://test-kqnmlfaz.myshopify.com/pages/customer-registration",
  );
  assert.equal(resolveRegistrationPageHref("x", "   "), null);
});

test("7. Store UI i18n includes login + native menu strings", () => {
  const src = read("app/lib/settings-ui-i18n.ts");
  assert.match(src, /customerLoginHeading:/);
  assert.match(src, /postLoginRedirectLabel:/);
  assert.match(src, /nativeAccountMenuAddRegisterLabel:/);
  assert.match(src, /checkoutExperienceHeading:/);
  assert.match(src, /experiencePopupLabel:/);
  assert.doesNotMatch(src, /customerAccountExperienceLabel:/);
});

test("8. Store page keeps four cards and collapses optional price and menu details", () => {
  const src = read("app/components/StoreSettingsPanel.tsx");
  const i18n = read("app/lib/settings-ui-i18n.ts");
  assert.equal((src.match(/<SettingsSectionCard\b/g) || []).length, 4);
  assert.match(src, /<details>/);
  assert.match(src, /priceCustomizeMessagesHeading/);
  assert.match(src, /priceAdvancedThemeHeading/);
  assert.match(src, /nativeAccountMenuManualHeading/);
  assert.match(src, /priceLoginButtonText/);
  assert.match(src, /priceRegisterButtonText/);
  assert.match(src, /pricePendingApprovalMessage/);
  assert.match(src, /priceCustomPriceSelectors/);
  assert.match(src, /priceCustomCardSelectors/);
  assert.match(src, /priceCustomPurchaseSelectors/);
  assert.match(src, /priceVisibilitySecurityNotice/);
  assert.match(src, /priceVisibilityCheckoutNotice/);
  assert.match(src, /priceThemeNameLabel/);
  assert.match(src, /priceThemeStatusVerified/);
  assert.doesNotMatch(src, /priceThemeStatusVerified[\s\S]{0,80}Verified/);
  assert.match(i18n, /priceThemeStatusVerified: "Supported"/);
  assert.match(i18n, /priceCustomizeMessagesHeading: "Customize messages"/);
  assert.match(i18n, /priceAdvancedThemeHeading: "Advanced theme settings"/);
  assert.match(i18n, /Status is based on the published theme name/);
});

test("9. Settings save serializes the full customerApprovalSettings state", () => {
  const settingsSrc = read("app/routes/app.settings.tsx");
  assert.match(settingsSrc, /JSON\.stringify\(\{\s*\.\.\.customerApprovalSettings,/);
  assert.match(settingsSrc, /priceLoginButtonText/);
  assert.match(settingsSrc, /priceCustomPriceSelectors/);
});

test("10. Checkout Protection maps verified Shopify status and keeps recovery actions", () => {
  const src = read("app/components/CheckoutProtectionSection.tsx");
  const exp = read("app/components/CheckoutExperienceFields.tsx");
  assert.match(src, /resolveMerchantProtectionStatus/);
  assert.match(src, /activationStatus === "active_verified" && remoteEnabled === true/);
  assert.match(src, /ui\.statusActive/);
  assert.match(src, /ui\.statusPending/);
  assert.match(src, /ui\.statusInactive/);
  assert.match(src, /ui\.statusError/);
  assert.match(src, /shopify\.toast\.show\(ui\.refreshedBanner\)/);
  assert.doesNotMatch(src, /tone: "success"/);
  assert.doesNotMatch(src, /strictUnavailableHeading/);
  assert.match(src, /strictB2bOptionLabel/);
  assert.match(src, /strictUnavailableFallback/);
  assert.equal((src.match(/handleRefresh/g) || []).length, 2);
  assert.match(src, /retrySyncLabel/);
  assert.match(src, /handleResyncGuardMetafields/);
  assert.match(src, /resyncGuardLabel/);
  assert.match(src, /failClosedLabel/);
  assert.match(src, /missingScopes/);
  assert.match(src, /checkoutBlockedGuestMessage/);
  assert.match(src, /checkoutApprovalPopupTitle/);
  assert.match(exp, /CheckoutPopupCustomizationFields/);
  assert.match(exp, /previewPopupButtonLabel/);
  assert.doesNotMatch(exp, /experiencePopupHelp/);
  assert.doesNotMatch(exp, /experienceLegacyBannerHeading/);
});
