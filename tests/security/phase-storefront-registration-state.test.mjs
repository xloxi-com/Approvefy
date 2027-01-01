/**
 * Storefront registration state controller — hard-refresh flicker and race contracts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const jsSrc = read("extensions-src/registration-form/registration-form.js");
const liquidSrc = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
const embedSrc =
  read("extensions/registration-form/snippets/registration-form-embed.liquid") +
  read("extensions-src/registration-form/storefront-boot.js");
const blockSrc = read("extensions/registration-form/blocks/registration-form.liquid");

function extractFunction(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, "missing function " + name);
  let i = src.indexOf("{", start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error("unclosed function " + name);
}

const resolveAuthoritativeRegistrationState = new Function(
  extractFunction(jsSrc, "resolveAuthoritativeRegistrationState") +
    "; return resolveAuthoritativeRegistrationState;",
)();

test("logged-in Liquid first paint holds the registration form", () => {
  assert.match(liquidSrc, /hold_logged_in_form/);
  assert.match(liquidSrc, /data-approvefy-awaiting-eligibility/);
  assert.match(liquidSrc, /data-approvefy-eligibility-form hidden/);
  assert.match(liquidSrc, /data-approvefy-eligibility-loading/);
  assert.match(liquidSrc, /approvefy-customer-state-pending/);
  assert.match(liquidSrc, /data-approvefy-customer-state/);
  assert.match(liquidSrc, /ap-sr-only/);
  assert.match(liquidSrc, /if customer/);
  assert.match(blockSrc, /approvefy-storefront-form/);
  assert.doesNotMatch(liquidSrc, /customer\.tags/);
  assert.doesNotMatch(liquidSrc, /approvefy-form-loading/);
});

test("guest Liquid evidence path still renders the form markup", () => {
  assert.match(liquidSrc, /data-approvefy-liquid-form/);
  assert.match(liquidSrc, /custom-registration-form/);
});

test("server status uses registration rows before Shopify tag reads and fails closed", () => {
  const apiConfig = read("app/routes/api.config.tsx");
  const guardSrc = read("extensions-src/registration-form/guest-checkout-guard.js");
  assert.match(apiConfig, /doPendingRegistrationLookup\s*\?\s*fetchStorefrontCustomerTags/);
  assert.match(apiConfig, /storefrontCustomerTagsPromise/);
  assert.match(apiConfig, /tagsUnavailable \|\| registrationLookupFailed \? "" : derivedExperienceState/);
  assert.match(apiConfig, /const hasApprovedTag = hasApprovedTagFromShopify/);
  assert.match(apiConfig, /loggedInStatusResolvedFromRegistration/);
  assert.match(apiConfig, /logged_in_customer_id/);
  assert.match(guardSrc, /storefrontCustomerTags/);
  assert.match(guardSrc, /__approvefyConfigPromise/);
  assert.doesNotMatch(jsSrc, /customerAlreadyApproved[\s\S]{0,120}customerHasApprovedTagFromSettings/);
  assert.match(jsSrc, /customerAlreadyApproved =\s*cfg\.customerLoggedIn && registrationUiState === 'approved'/);
  assert.match(jsSrc, /resolveAuthoritativeRegistrationState\(config, true\) !== 'eligible'/);
});

test("approved customer never treats missing customerAuth as eligible", () => {
  assert.equal(resolveAuthoritativeRegistrationState(null, true), "loading_error");
  assert.equal(resolveAuthoritativeRegistrationState({}, true), "loading_error");
  assert.equal(
    resolveAuthoritativeRegistrationState({ customerAuth: {} }, true),
    "loading_error",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "guest" } },
      true,
    ),
    "loading_error",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { loggedInCustomerHasPendingRegistration: true },
      true,
    ),
    "pending",
  );
});

test("authoritative states map to existing business experience states", () => {
  assert.equal(resolveAuthoritativeRegistrationState({}, false), "unauthenticated");
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "approved_b2b_verified" } },
      true,
    ),
    "approved",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "approved_wholesale" } },
      true,
    ),
    "approved",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "registration_pending" } },
      true,
    ),
    "pending",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "manual_review_required" } },
      true,
    ),
    "pending",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "approval_processing" } },
      true,
    ),
    "processing",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "rejected" } },
      true,
    ),
    "rejected",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      { customerAuth: { experienceState: "authenticated_unregistered" } },
      true,
    ),
    "eligible",
  );
  assert.equal(
    resolveAuthoritativeRegistrationState(
      {
        customerAuth: { experienceState: "authenticated_unregistered" },
        loggedInCustomerHasPendingRegistration: true,
      },
      true,
    ),
    "pending",
  );
});

test("logged-in init awaits network customerAuth and ignores stale generations", () => {
  assert.match(jsSrc, /mustAwaitCustomerAuth/);
  assert.match(jsSrc, /networkConfig = await configPromise/);
  assert.match(jsSrc, /if \(initSeq !== approvefyInitSeq\) return;/);
  assert.match(jsSrc, /resolveAuthoritativeRegistrationState/);
  assert.match(jsSrc, /paintRegistrationLoadError/);
  assert.match(jsSrc, /revealEligibleRegistrationForm/);
  assert.doesNotMatch(
    jsSrc,
    /experienceState \|\| \(cfg\.customerLoggedIn \? 'authenticated_unregistered'/,
  );
  assert.match(jsSrc, /seededConfig && !cfg\.customerLoggedIn/);
});

test("approved\/pending\/rejected hard refresh cannot paint cached status HTML", () => {
  assert.doesNotMatch(embedSrc, /customer_approval_rendered_form_v21_/);
  assert.doesNotMatch(embedSrc, /paintCachedFormHtmlEarly/);
  assert.match(embedSrc, /customer_approval_config_v21_/);
  assert.doesNotMatch(embedSrc, /localStorage\.getItem\(htmlKey\)/);
  assert.doesNotMatch(jsSrc, /customer_approval_rendered_form_/);
  assert.match(jsSrc, /approvefy-status-panel/);
  assert.doesNotMatch(jsSrc, /localStorage\.setItem\(FORM_HTML_CACHE_KEY/);
  assert.match(embedSrc, /if\s*\(\s*cfg\.customerLoggedIn\s*===\s*true\s*\)\s*throw err;/);
});

test("cross-customer and cross-shop cache keys stay shop and customer scoped", () => {
  assert.match(jsSrc, /approvefy_customer_scope_/);
  assert.match(jsSrc, /loggedInCustIdForCache/);
  assert.match(jsSrc, /CACHE_SCHEMA_VERSION = 'v21'/);
  assert.match(jsSrc, /customer_approval_config_'/);
});

test("duplicate init, submit, section reload, and abort guards exist", () => {
  assert.match(jsSrc, /data-approvefy-submit-bound/);
  assert.match(jsSrc, /_approvefySubmitInFlight/);
  assert.match(jsSrc, /shopify:section:load/);
  assert.match(jsSrc, /shopify:section:unload/);
  assert.match(jsSrc, /AbortController/);
  assert.match(jsSrc, /nextConfigAbortSignal/);
  assert.match(jsSrc, /pageshow/);
});

test("phone country hydrate preserves an existing selected country", () => {
  assert.match(jsSrc, /\(existing && existing\.value\)/);
  const fieldsSrc = readFormFieldsLiquid(root);
  assert.match(fieldsSrc, /assign phone_cc = field\.phoneCountryCode \| default: shop\.address\.country_code/);
});

test("network failure for logged-in customers shows retry, never the form", () => {
  assert.match(jsSrc, /paintRegistrationLoadError\(inlineRoot\)/);
  assert.match(jsSrc, /registrationUiState !== 'eligible'/);
  assert.match(jsSrc, /refreshConfigAndForm/);
});

test("JS load failure shows a localized retry fallback and keeps the form hidden", () => {
  assert.match(liquidSrc, /data-approvefy-eligibility-fallback/);
  assert.match(liquidSrc, /<noscript>/);
  assert.match(liquidSrc, /__approvefyShowEligibilityFallback/);
  assert.match(liquidSrc, /__approvefyRegistrationRuntimeReady/);
  assert.match(liquidSrc, /pack\.error_occurred/);
  assert.match(liquidSrc, /pack\.upload_retry/);
  assert.match(liquidSrc, /document\.readyState\s*===\s*'complete'/);
  assert.doesNotMatch(liquidSrc, /data-approvefy-eligibility-noscript/);
  assert.match(embedSrc, /__approvefyRegistrationScriptFailed=1/);
  assert.match(blockSrc, /__approvefyRegistrationScriptFailed=1/);
  assert.match(liquidSrc, /data-approvefy-eligibility-form hidden/);
  assert.match(jsSrc, /__approvefyRegistrationRuntimeReady = true/);
  assert.match(jsSrc, /runApprovefyRegistrationBoot/);
});

test("tab focus and bfcache revalidate without discarding a stable resolved UI", () => {
  assert.match(jsSrc, /function revalidatePreservingResolvedUi/);
  assert.match(jsSrc, /function scheduleRegistrationRevalidation/);
  assert.match(jsSrc, /scheduleRegistrationRevalidation\(\)/);
  assert.match(jsSrc, /__approvefyPreserveResolvedUi/);
  assert.match(jsSrc, /approvefyRevalidateInFlight/);
  assert.match(jsSrc, /registrationIdentityIsStable/);
  assert.match(jsSrc, /data-approvefy-resolved-state/);
  assert.match(jsSrc, /pageshow/);
  assert.match(jsSrc, /HTTP 401\|HTTP 403/);
  assert.match(jsSrc, /ShopifyAnalytics/);
  assert.doesNotMatch(
    jsSrc,
    /if \(hiddenFor < VISIBILITY_REFRESH_MIN_HIDDEN_MS\) return;\s*syncStorefrontLocaleFromEnvironment\(\);\s*refreshConfigAndForm\(\);/,
  );
});

test("obsolete v15 cache scan and duplicate form cache writes are gone", () => {
  assert.doesNotMatch(jsSrc, /customer_approval_config_v15_/);
  assert.doesNotMatch(jsSrc, /approvefy_config_/);
  assert.doesNotMatch(jsSrc, /readCachedRenderedFormHtml/);
  assert.doesNotMatch(jsSrc, /writeCachedRenderedFormHtml/);
});

test("resolved registration states stay mutually exclusive in the stamp helper", () => {
  const stampSrc = extractFunction(jsSrc, "stampResolvedRegistrationUi");
  const cssSrc = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(jsSrc, /function hideCustomerStateChrome/);
  assert.match(jsSrc, /data-approvefy-eligibility-loading/);
  assert.match(jsSrc, /data-approvefy-eligibility-form/);
  assert.match(stampSrc, /state !== 'eligible'/);
  assert.match(cssSrc, /\[data-approvefy-eligibility-loading\]\[hidden\]/);
  assert.match(cssSrc, /\[data-approvefy-eligibility-fallback\]\[hidden\]/);
  assert.match(cssSrc, /min-height: 3rem/);
  assert.doesNotMatch(cssSrc, /approvefy-form-loading/);
  assert.doesNotMatch(cssSrc, /min-height: 12rem/);
  assert.match(jsSrc, /function paintStatusIntoMount/);
  assert.match(jsSrc, /paintStatusIntoMount\(pm, htmlStr\)/);
  assert.match(jsSrc, /paintStatusIntoMount\(approvedMount, approvedHTML\)/);
  assert.doesNotMatch(jsSrc, /approvedMount\.innerHTML = approvedHTML/);
  assert.doesNotMatch(jsSrc, /pm\.innerHTML = htmlStr/);
  assert.match(jsSrc, /stampResolvedRegistrationUi\('approved'\)/);
  assert.match(jsSrc, /stampResolvedRegistrationUi\('eligible'\)/);
  assert.match(jsSrc, /stampResolvedRegistrationUi\('loading_error'\)/);
  assert.match(jsSrc, /'rejected'/);
  assert.match(jsSrc, /'pending'/);
});

test("embed starts the authenticated config request with high fetch priority", () => {
  assert.match(embedSrc, /priority\s*=\s*'high'/);
  assert.match(embedSrc, /window\.__approvefyConfigPromise\s*=\s*startNetworkConfig/);
  assert.match(jsSrc, /canReusePrefetch/);
});


test("unresolved signed-in state shows localized text without exposing the held form", () => {
  assert.match(liquidSrc, /data-approvefy-eligibility-loading[^>]*>[\s\S]*?<p class="ap-sr-only">\{\{ loading_text \| escape \}\}/);
  for (const rel of [
    "extensions-src/registration-form/styles/registration-form.css",
    "extensions/registration-form/assets/registration-form.css",
  ]) {
    const css = read(rel);
    assert.match(css, /\[data-approvefy-eligibility-loading\]:not\(\[hidden\]\) > \.ap-sr-only\s*\{[^}]*position:\s*static;[^}]*clip:\s*auto;[^}]*white-space:\s*normal;/);
    assert.match(css, /\[data-approvefy-awaiting-eligibility="1"\] \[data-approvefy-eligibility-form\][\s\S]*?display:\s*none\s*!important;/);
  }
});

test("form and non-English translation assets preload before the form stylesheet", () => {
  for (const liquid of [embedSrc, blockSrc]) {
    const main = liquid.indexOf("'registration-form.js' | asset_url | preload_tag: as: 'script'");
    const translations = liquid.indexOf("'registration-form-i18n.js' | asset_url | preload_tag: as: 'script'");
    const css = liquid.indexOf("'registration-form.css' | asset_url | stylesheet_tag");
    assert.ok(main >= 0 && main < translations && translations < css);
    assert.match(liquid, /\{% unless approvefy_i18n_locale == 'en' %\}\{\{ 'registration-form-i18n\.js' \| asset_url \| preload_tag: as: 'script' \}\}\{% endunless %\}/);
  }
});
