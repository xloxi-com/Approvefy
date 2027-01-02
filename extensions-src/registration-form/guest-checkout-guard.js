/**
 * Storefront checkout / Buy it now guard (app proxy config):
 * - Guests: redirect when redirectGuestsFromCheckout.
 * - Logged-in without approved tag: redirect when blockLoggedInWithoutApprovedTag.
 * - Popup (loggedInCheckoutBlockedMessage) is shown before redirect for both.
 */
(function () {
  'use strict';

  if (window.__approvefyGuestCheckoutGuardLoaded) {
    return;
  }
  window.__approvefyGuestCheckoutGuardLoaded = true;

  function approvefyResolveAppProxyBase() {
    var fallback = '/apps/customer-approval';
    var raw = '';
    try {
      raw = String(window.__APPROVEFY_APP_PROXY_BASE__ || '').trim();
    } catch (eProxy) {
      void eProxy;
      raw = '';
    }
    if (!raw) return fallback;
    if (raw.charAt(0) !== '/') raw = '/' + raw;
    if (raw.length > 42 || raw.length < 4) return fallback;
    if (
      raw.indexOf('//') !== -1 ||
      raw.indexOf('..') !== -1 ||
      raw.indexOf('?') !== -1 ||
      raw.indexOf('#') !== -1
    ) {
      return fallback;
    }
    if (!/^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}$/.test(raw)) return fallback;
    return raw;
  }
  function approvefyAppProxyUrl(leaf, query) {
    var path = approvefyResolveAppProxyBase() + '/' + String(leaf || '').replace(/^\/+/, '');
    return query ? path + query : path;
  }

  function isShopifyDesignMode() {
    try {
      return !!(typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode);
    } catch (eDesign) {
      void eDesign;
      return false;
    }
  }

  /** Theme editor preview — skip checkout guard, redirects, and network polling. */
  if (isShopifyDesignMode()) {
    return;
  }

  if (!window.__APPROVEFY_APP_EMBED_ENABLED) {
    return;
  }

  function isAllowedStorefrontAccountRedirectPath(pathLower) {
    var p = pathLower.indexOf('/') === 0 ? pathLower : '/' + pathLower;
    return /\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?account\/(?:login|register)(?:\/|\?|$)/.test(p);
  }
  /** Scheme the browser would navigate to; throws when the URL is malformed. */
  function registrationRedirectScheme(t) {
    if (typeof URL === 'function') {
      // The URL parser drops tabs, newlines and edge control characters ("java\tscript:" is "javascript:").
      return new URL(t, 'https://approvefy.invalid/').protocol.toLowerCase();
    }
    var m = /^([a-z][a-z0-9+.-]*:)/.exec(t.replace(/[\t\n\r]/g, '').toLowerCase());
    return m ? m[1] : '';
  }
  function isUnsafeRegistrationRedirectUrl(raw) {
    var t = (raw && String(raw).trim()) || '';
    if (!t) return true;
    var lower = t.toLowerCase();
    var scheme;
    try {
      scheme = registrationRedirectScheme(t);
    } catch (eScheme) {
      return true;
    }
    if (scheme === 'javascript:' || scheme === 'vbscript:' || scheme === 'data:') return true;
    try {
      if (lower.indexOf('http://') === 0 || lower.indexOf('https://') === 0 || lower.indexOf('//') === 0) {
        var u = new URL(lower.indexOf('//') === 0 ? 'https:' + lower : t);
        var host = (u.hostname || '').toLowerCase();
        if (host === 'shopify.com' || host === 'www.shopify.com') return true;
        var urlPath = (u.pathname || '/').toLowerCase();
        if (isAllowedStorefrontAccountRedirectPath(urlPath)) return false;
        if (urlPath === '/account' || urlPath.indexOf('/account/') === 0) return true;
        return false;
      }
      var pathPart = t.split('?')[0];
      var relPath = (pathPart.indexOf('/') === 0 ? pathPart : '/' + pathPart).toLowerCase();
      if (isAllowedStorefrontAccountRedirectPath(relPath)) return false;
      if (relPath === '/account' || relPath.indexOf('/account/') === 0) return true;
      return false;
    } catch (e) {
      return true;
    }
  }

  var cfg = window.__REGISTRATION_FORM_CONFIG__ || {};
  var shop = cfg.shop || (typeof window !== 'undefined' && window.Shopify && window.Shopify.shop) || '';
  if (!shop) {
    return;
  }
  cfg.shop = shop;
  window.__REGISTRATION_FORM_CONFIG__ = cfg;
  if (!Array.isArray(cfg.customerTags)) {
    cfg.customerTags = [];
  }

  function resolveLoggedInShopifyCustomerId() {
    if (
      cfg.shopifyLoggedInCustomerId != null &&
      String(cfg.shopifyLoggedInCustomerId).trim() !== ''
    ) {
      return String(cfg.shopifyLoggedInCustomerId).trim();
    }
    try {
      var stGlobal = typeof window !== 'undefined' ? window.__st : undefined;
      if (stGlobal && stGlobal.cid != null && String(stGlobal.cid).trim() !== '') {
        return String(stGlobal.cid).trim();
      }
    } catch (eSt) {
      void eSt;
    }
    try {
      if (window.Shopify && window.Shopify.customer && window.Shopify.customer.id != null) {
        var shopifyCustomerId = String(window.Shopify.customer.id).trim();
        if (shopifyCustomerId) {
          return shopifyCustomerId;
        }
      }
    } catch (eShopifyCustomer) {
      void eShopifyCustomer;
    }
    try {
      var analyticsId =
        window.ShopifyAnalytics &&
        window.ShopifyAnalytics.meta &&
        window.ShopifyAnalytics.meta.page &&
        window.ShopifyAnalytics.meta.page.customerId;
      if (analyticsId != null && String(analyticsId).trim() !== '') {
        return String(analyticsId).trim();
      }
    } catch (eAnalytics) {
      void eAnalytics;
    }
    try {
      var meta = document.querySelector(
        'meta[name="shopify-customer-id"], meta[name="customer-id"]'
      );
      if (meta) {
        var metaId = (meta.getAttribute('content') || '').trim();
        if (metaId) {
          return metaId;
        }
      }
    } catch (eMeta) {
      void eMeta;
    }
    return '';
  }

  function syncLoggedInCustomerConfig(customerId) {
    if (!customerId) {
      return;
    }
    cfg.customerLoggedIn = true;
    cfg.shopifyLoggedInCustomerId = customerId;
    window.__REGISTRATION_FORM_CONFIG__ = cfg;
  }

  function fetchCustomerIdFromCart() {
    return fetch('/cart.js', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (cart) {
        if (
          cart &&
          cart.customer_id != null &&
          String(cart.customer_id).trim() !== '' &&
          Number(cart.customer_id) > 0
        ) {
          var cartCustomerId = String(cart.customer_id).trim();
          syncLoggedInCustomerConfig(cartCustomerId);
          return cartCustomerId;
        }
        return '';
      })
      .catch(function () {
        return '';
      });
  }

  function trustedLiquidCustomerLoggedIn() {
    try {
      var snap = window.__APPROVEFY_CUSTOMER_STATUS__;
      if (snap && snap.loggedIn === true) return true;
    } catch (eSnap) {
      void eSnap;
    }
    return cfg.customerLoggedIn === true;
  }

  function resolveCustomerLoggedIn() {
    if (trustedLiquidCustomerLoggedIn()) {
      var liquidId = resolveLoggedInShopifyCustomerId();
      if (liquidId) syncLoggedInCustomerConfig(liquidId);
      cfg.customerLoggedIn = true;
      window.__REGISTRATION_FORM_CONFIG__ = cfg;
      return true;
    }
    var id = resolveLoggedInShopifyCustomerId();
    if (id) {
      syncLoggedInCustomerConfig(id);
      return true;
    }
    if (cfg.customerLoggedIn === true && cfg.shopifyLoggedInCustomerId) {
      return true;
    }
    return false;
  }

  function guardCustomerShopifyIdParam() {
    var id = resolveLoggedInShopifyCustomerId();
    return id ? '&customerShopifyId=' + encodeURIComponent(id) : '';
  }

  function guardCustomerEmailParam() {
    if (
      resolveCustomerLoggedIn() &&
      cfg.customerEmail &&
      String(cfg.customerEmail).trim() !== ''
    ) {
      return '&customerEmail=' + encodeURIComponent(String(cfg.customerEmail).trim());
    }
    return '';
  }

  var guardStorefrontCustomerTags = null;
  /** Cached `/cart.js` probe: null = not yet checked, '' = guest, string = customer id. */
  var cartCustomerIdCached = null;
  var cartCustomerIdFetchPromise = null;

  function blockCheckMayNeedCart() {
    return !!(guardConfig && guardConfig.blockLoggedInWithoutApprovedTag === true);
  }

  function probeCartCustomerId() {
    if (cartCustomerIdCached !== null) {
      return Promise.resolve(cartCustomerIdCached);
    }
    if (cartCustomerIdFetchPromise) {
      return cartCustomerIdFetchPromise;
    }
    cartCustomerIdFetchPromise = fetchCustomerIdFromCart()
      .then(function (cartId) {
        cartCustomerIdCached = cartId || '';
        cartCustomerIdFetchPromise = null;
        return cartCustomerIdCached;
      })
      .catch(function () {
        cartCustomerIdCached = '';
        cartCustomerIdFetchPromise = null;
        return '';
      });
    return cartCustomerIdFetchPromise;
  }

  function prewarmCartCustomerProbe() {
    if (!blockCheckMayNeedCart() || resolveCustomerLoggedIn()) {
      return;
    }
    probeCartCustomerId();
  }

  var guardConfig = null;
  var liquidGuard = window.__APPROVEFY_CHECKOUT_GUARD__;
  if (
    window.__APPROVEFY_CHECKOUT_GUARD_INJECTED__ === true &&
    liquidGuard &&
    typeof liquidGuard === 'object'
  ) {
    guardConfig = {
      redirectGuestsFromCheckout: liquidGuard.redirectGuestsFromCheckout === true,
      blockLoggedInWithoutApprovedTag: liquidGuard.blockLoggedInWithoutApprovedTag === true,
      guestCheckoutRedirectUrl: liquidGuard.guestCheckoutRedirectUrl || '',
      loggedInCheckoutBlockedMessage: liquidGuard.loggedInCheckoutBlockedMessage || '',
      approvedTag: liquidGuard.approvedTag || '',
      redirectSignInLinksToFormPage: liquidGuard.redirectSignInLinksToFormPage === true,
      customerAccountExperience: liquidGuard.customerAccountExperience || null,
      registrationDestinationAvailable: liquidGuard.registrationDestinationAvailable !== false,
      showCheckoutApprovalPopup: liquidGuard.showCheckoutApprovalPopup !== false,
      checkoutApprovalPopupTitle: liquidGuard.checkoutApprovalPopupTitle || '',
      checkoutApprovalPopupMessage: liquidGuard.checkoutApprovalPopupMessage || '',
      checkoutApprovalPopupPendingMessage: liquidGuard.checkoutApprovalPopupPendingMessage || '',
      checkoutApprovalPopupRegisterLabel: liquidGuard.checkoutApprovalPopupRegisterLabel || '',
      checkoutApprovalPopupSignInLabel: liquidGuard.checkoutApprovalPopupSignInLabel || '',
    };
  }
  var guardTranslations = null;
  var guardRegisterExperienceState = '';
  var guardRegisterStateResolved = false;
  var guardRegisterVerificationFailed = false;
  function guardLocaleParam() {
    var loc = '';
    var pathMatch = (window.location.pathname || '').match(/^\/([a-z]{2})(?:-[a-z]{2})?(\/|$)/);
    if (pathMatch) loc = pathMatch[1].toLowerCase();
    if (!loc) {
      try {
        var sl = window.Shopify && window.Shopify.locale;
        loc = String(typeof sl === 'string' ? sl : (sl && (sl.iso_code || sl.isoCode || sl.language)) || '')
          .toLowerCase()
          .split('-')[0];
      } catch (eLoc) { loc = ''; }
    }
    if (!loc) loc = (document.documentElement.lang || '').toLowerCase().split('-')[0];
    if (!loc) loc = 'en';
    return loc;
  }
  function translateGuard(key, fallback) {
    if (!guardTranslations || typeof guardTranslations !== 'object') return fallback;
    var v = guardTranslations[key];
    if (v != null && String(v).trim() !== '') return String(v).trim();
    return fallback;
  }
  function applyRegisterExperienceFromConfig(data) {
    var loggedIn = resolveCustomerLoggedIn();
    var auth = data && data.customerAuth;
    var state =
      auth && typeof auth.experienceState === 'string' ? String(auth.experienceState).trim() : '';
    if (!loggedIn) {
      guardRegisterExperienceState = 'guest';
      guardRegisterStateResolved = true;
      guardRegisterVerificationFailed = false;
      return;
    }
    // HMAC-backed customerAuth.experienceState only. Tags, cache, and browser IDs never approve.
    if (state && state !== 'guest') {
      guardRegisterExperienceState = state;
      guardRegisterStateResolved = true;
      guardRegisterVerificationFailed = false;
      return;
    }
    guardRegisterExperienceState = '';
    guardRegisterStateResolved = false;
    guardRegisterVerificationFailed = !!data;
  }

  function resolveRegisterLinkVisibility() {
    if (!registrationDestinationIsAvailable()) {
      return 'hide';
    }
    if (!resolveCustomerLoggedIn()) {
      return 'show';
    }
    if (guardRegisterVerificationFailed) return 'hide';
    if (!guardRegisterStateResolved) {
      return 'unresolved';
    }
    if (
      guardRegisterExperienceState === 'approved_wholesale' ||
      guardRegisterExperienceState === 'approved_b2b_verified'
    ) {
      return 'hide';
    }
    return guardRegisterExperienceState === 'authenticated_unregistered' ? 'show' : 'hide';
  }

  function applyGuardConfig(data) {
    guardTranslations = (data && data.translations) || null;
    var cas = data && data.customerApprovalSettings;
    if (cas && typeof cas === 'object') {
      guardConfig = cas;
    }
    // Preserve merchant post-login destination from customerAuth (Settings → Checkout Protection).
    var customerAuth = data && data.customerAuth;
    if (customerAuth && typeof customerAuth === 'object') {
      if (!guardConfig || typeof guardConfig !== 'object') {
        guardConfig = {};
      }
      if (typeof customerAuth.postLoginRedirectPath === 'string') {
        guardConfig.postLoginRedirectPath = customerAuth.postLoginRedirectPath;
      }
      if (typeof customerAuth.accountVersion === 'string') {
        guardConfig.accountVersion = customerAuth.accountVersion;
      }
    }
    applyRegisterExperienceFromConfig(data);
    // Presentation-only: price amounts remain controlled by Liquid and checkout policy.
    try {
      document.dispatchEvent(new CustomEvent('approvefy:customer-experience', { detail: { state: guardRegisterExperienceState } }));
    } catch (eStatusEvent) { void eStatusEvent; }
    if (data && typeof data.storefrontLoginUrl === 'string') {
      if (!guardConfig || typeof guardConfig !== 'object') {
        guardConfig = {};
      }
      guardConfig.storefrontLoginUrl = data.storefrontLoginUrl;
    }
    if (data && typeof data.accountLoginUrl === 'string') {
      if (!guardConfig || typeof guardConfig !== 'object') {
        guardConfig = {};
      }
      guardConfig.accountLoginUrl = data.accountLoginUrl;
    }
    if (data && data.settingsUpdatedAt) {
      try {
        if (window.sessionStorage) {
          sessionStorage.setItem(
            'approvefy_settings_revision_' + shop,
            String(data.settingsUpdatedAt)
          );
        }
      } catch (eRev) {
        void eRev;
      }
    }
    if (data && Array.isArray(data.storefrontCustomerTags)) {
      guardStorefrontCustomerTags = data.storefrontCustomerTags;
      cfg.customerTags = data.storefrontCustomerTags.slice();
      window.__REGISTRATION_FORM_CONFIG__ = cfg;
    }
    if (
      data &&
      Object.prototype.hasOwnProperty.call(data, 'loggedInCustomerHasPendingRegistration')
    ) {
      cfg.loggedInCustomerHasPendingRegistration = data.loggedInCustomerHasPendingRegistration === true;
      window.__REGISTRATION_FORM_CONFIG__ = cfg;
    }
    var resolvedId = resolveLoggedInShopifyCustomerId();
    if (resolvedId) {
      cfg.customerLoggedIn = true;
      cfg.shopifyLoggedInCustomerId = resolvedId;
      window.__REGISTRATION_FORM_CONFIG__ = cfg;
    }
    if (guardConfig && guardConfig.redirectSignInLinksToFormPage === false) {
      window.__approvefySignInRedirectEnabled = false;
    } else {
      window.__approvefySignInRedirectEnabled = true;
    }
    persistCheckoutGuardSession();
    syncCheckoutGuardRuntimeFromConfig();
    ensureShopifyAccountModalHidden();
    syncHeaderAccountIconRedirectState();
    bindHeaderShopifyAccountRedirects();
    prewarmCartCustomerProbe();
    return guardConfig;
  }

  function buildGuardConfigUrl() {
    return (
      approvefyAppProxyUrl('config', '?shop=') +
      encodeURIComponent(shop) +
      '&locale=' +
      encodeURIComponent(guardLocaleParam()) +
      guardCustomerShopifyIdParam() +
      guardCustomerEmailParam() +
      '&guardOnly=1'
    );
  }

  var guardConfigNetworkPromise = null;
  var guardConfigNetworkUrl = '';
  function fetchGuardConfigFromNetwork() {
    var requestUrl = buildGuardConfigUrl();
    if (guardConfigNetworkPromise && guardConfigNetworkUrl === requestUrl) {
      return guardConfigNetworkPromise;
    }
    var fetchOpts = {
      credentials: 'same-origin',
      cache: 'no-store',
    };
    guardConfigNetworkUrl = requestUrl;
    guardConfigNetworkPromise = fetch(requestUrl, fetchOpts)
      .then(function (r) {
        if (!r.ok) {
          throw new Error('Guard config HTTP ' + r.status);
        }
        return r.json();
      })
      .then(function (data) {
        // Ignore a completed response after a later customer-id or locale refresh.
        if (requestUrl !== buildGuardConfigUrl()) {
          return guardConfig;
        }
        return applyGuardConfig(data);
      })
      .catch(function () {
        // Keep the resolved value as the config object. An early `return guardConfig`
        // after a URL mismatch was minified into a boolean and would skip checkout protection.
        if (requestUrl === buildGuardConfigUrl()) {
          if (!guardConfig && liquidGuard && typeof liquidGuard === 'object') {
            guardConfig = {
              redirectGuestsFromCheckout: liquidGuard.redirectGuestsFromCheckout === true,
              blockLoggedInWithoutApprovedTag: liquidGuard.blockLoggedInWithoutApprovedTag === true,
              guestCheckoutRedirectUrl: liquidGuard.guestCheckoutRedirectUrl || '',
              loggedInCheckoutBlockedMessage: liquidGuard.loggedInCheckoutBlockedMessage || '',
              approvedTag: liquidGuard.approvedTag || '',
              redirectSignInLinksToFormPage: liquidGuard.redirectSignInLinksToFormPage === true,
              customerAccountExperience: liquidGuard.customerAccountExperience || null,
              registrationDestinationAvailable: liquidGuard.registrationDestinationAvailable !== false,
            };
          }
          if (!guardRegisterStateResolved) {
            if (resolveCustomerLoggedIn()) {
              guardRegisterVerificationFailed = true;
            } else {
              guardRegisterExperienceState = 'guest';
              guardRegisterStateResolved = true;
              guardRegisterVerificationFailed = false;
            }
          }
          syncApprovefyRegisterLinks();
        }
        return guardConfig;
      })
      .then(function (result) {
        if (guardConfigNetworkUrl === requestUrl) {
          guardConfigNetworkPromise = null;
          guardConfigNetworkUrl = '';
        }
        return result;
      });
  }

  function guardNeedsCustomerTagsRefresh() {
    if (!resolveCustomerLoggedIn()) {
      return false;
    }
    if (Array.isArray(guardStorefrontCustomerTags)) {
      return false;
    }
    if (Array.isArray(cfg.customerTags) && cfg.customerTags.length > 0) {
      return false;
    }
    return true;
  }

  function ensureGuardConfigReady() {
    var prefetchUrl = window.__approvefyConfigPrefetchUrl;
    var prefetchHadCustomerId =
      prefetchUrl && typeof prefetchUrl === 'string' && prefetchUrl.indexOf('customerShopifyId=') !== -1;
    var canUsePrefetch =
      window.__approvefyConfigPromise && typeof window.__approvefyConfigPromise.then === 'function';
    if (canUsePrefetch && resolveLoggedInShopifyCustomerId() && prefetchUrl && !prefetchHadCustomerId) {
      canUsePrefetch = false;
    }

    if (canUsePrefetch) {
      return window.__approvefyConfigPromise
        .then(function (data) {
          return applyGuardConfig(data);
        })
        .catch(function () {
          return fetchGuardConfigFromNetwork();
        });
    }
    return fetchGuardConfigFromNetwork();
  }

  var guardReady = ensureGuardConfigReady()
    .then(function () {
      prewarmCartCustomerProbe();
      if (!blockCheckMayNeedCart()) {
        return guardConfig;
      }
      return ensureLoggedInCustomerIdResolved().then(function () {
        if (guardNeedsCustomerTagsRefresh()) {
          return fetchGuardConfigFromNetwork();
        }
        return guardConfig;
      });
    });

  function watchForLateCustomerLogin() {
    var knownId = resolveLoggedInShopifyCustomerId();
    var ticks = 0;
    var maxTicks = 80;
    var timer = window.setInterval(function () {
      ticks += 1;
      var id = resolveLoggedInShopifyCustomerId();
      if (id && id !== knownId) {
        window.clearInterval(timer);
        guardRegisterStateResolved = false;
        guardRegisterVerificationFailed = false;
        guardRegisterExperienceState = '';
        syncApprovefyRegisterLinks();
        guardReady = fetchGuardConfigFromNetwork();
        return;
      }
      if (ticks >= maxTicks) {
        window.clearInterval(timer);
        if (!knownId) {
          probeCartCustomerId().then(function (cartId) {
            if (cartId && cartId !== knownId) {
              guardReady = fetchGuardConfigFromNetwork();
            }
          });
        }
      }
    }, 50);
  }
  watchForLateCustomerLogin();

  function registrationPageFallback() {
    if (guardConfig) {
      var regPath = guardConfig.registrationPagePath;
      if (regPath && String(regPath).trim() && !isUnsafeRegistrationRedirectUrl(String(regPath).trim())) {
        return String(regPath).trim();
      }
    }
    if (cfg && cfg.registrationPagePath && String(cfg.registrationPagePath).trim()) {
      var fromCfg = String(cfg.registrationPagePath).trim();
      if (!isUnsafeRegistrationRedirectUrl(fromCfg)) {
        return fromCfg;
      }
    }
    return DEFAULT_REGISTRATION_PAGE_PATH;
  }

  function redirectDestination() {
    if (!guardConfig) {
      return '';
    }
    var u = guardConfig.guestCheckoutRedirectUrl;
    var s = (u && String(u).trim()) || '';
    if (s && !isUnsafeRegistrationRedirectUrl(s)) {
      return s;
    }
    if (
      guardConfig.redirectGuestsFromCheckout === true ||
      guardConfig.blockLoggedInWithoutApprovedTag === true
    ) {
      return registrationPageFallback();
    }
    return '';
  }

  var DEFAULT_REGISTRATION_PAGE_PATH = '/pages/customer-registration';

  function signInRedirectDestinationRaw() {
    return redirectDestination() || registrationPageFallback();
  }

  /**
   * Locale/Markets-aware path for `<a href>` patches.
   * Do NOT pass this into `go()` — `go()` already prefixes Shopify.routes.root.
   */
  function localeAwareStorefrontPath(dest) {
    var d = String(dest || '').trim();
    if (!d) return '';
    if (d.indexOf('http://') === 0 || d.indexOf('https://') === 0 || d.indexOf('//') === 0) {
      return d;
    }
    var path = d.indexOf('/') === 0 ? d : '/' + d;
    if (extractGuardLocalePrefix(path)) {
      return path;
    }
    var localePrefix = currentStorefrontLocalePrefix();
    if (!localePrefix) {
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
          localePrefix = extractGuardLocalePrefix(String(window.Shopify.routes.root));
        }
      } catch (eLoc) {
        void eLoc;
      }
    }
    if (!localePrefix || localePrefix === '/') {
      return path;
    }
    return localePrefix.replace(/\/$/, '') + path;
  }

  function signInRedirectDestination() {
    return withAuthTabQuery(localeAwareStorefrontPath(signInRedirectDestinationRaw()), 'login');
  }

  function signInRedirectDestinationForNavigation() {
    return withAuthTabQuery(signInRedirectDestinationRaw(), 'login');
  }

  function signInRedirectEnabledInSettings() {
    if (guardConfig && guardConfig.redirectSignInLinksToFormPage === false) {
      return false;
    }
    return true;
  }

  /**
   * Registration page must exist/be published before we rewrite guest account links.
   * Preference stays independent of form publish state; when the destination is known
   * unavailable we keep native Shopify account navigation instead of sending buyers to 404.
   * Missing flag → treat as available (legacy metafields / first paint).
   */
  function registrationDestinationIsAvailable() {
    if (!guardConfig) {
      return true;
    }
    // Explicit false from Admin/metafield/config — preserve native account navigation.
    return guardConfig.registrationDestinationAvailable !== false;
  }

  function shouldRedirectSignInLinks() {
    // Direct registration only — legacy approvefy_account_menu uses native menu path.
    if (isShopifyDesignMode()) {
      return false;
    }
    if (resolveCustomerLoggedIn()) {
      return false;
    }
    // Without a resolved Admin/config snapshot, keep native register/login.
    // Redirecting guests off /account/register after a failed config load hides
    // the native Shopify form and can land them on an empty destination page.
    if (!guardConfig) {
      return false;
    }
    if (typeof resolveCustomerAccountExperienceMode === 'function') {
      if (resolveCustomerAccountExperienceMode() !== 'direct_registration') {
        return false;
      }
    } else if (!signInRedirectEnabledInSettings()) {
      return false;
    }
    if (!registrationDestinationIsAvailable()) {
      return false;
    }
    return !!signInRedirectDestination();
  }

  /**
   * Official Shopify theme sign-in + return_to (relative paths only).
   * @see https://shopify.dev/docs/storefronts/themes/sign-in
   * @see https://shopify.dev/docs/api/storefront-web-components/components/shopify-account
   */
  function sanitizeGuardReturnTo(raw, fallback) {
    var fb = typeof fallback === 'string' && fallback.indexOf('/') === 0 ? fallback : '/';
    if (typeof raw !== 'string') return fb;
    var trimmed = raw.trim();
    if (!trimmed || trimmed.length > 2048) return fb;
    for (var i = 0; i < trimmed.length; i++) {
      var code = trimmed.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return fb;
    }
    if (trimmed.indexOf('\\') !== -1) return fb;
    if (trimmed.indexOf('/') !== 0 || trimmed.indexOf('//') === 0) return fb;
    var pathOnly = trimmed.split(/[?#]/)[0];
    var d1 = pathOnly;
    var d2 = pathOnly;
    try {
      d1 = decodeURIComponent(pathOnly);
      d2 = decodeURIComponent(d1);
    } catch (eDec) {
      return fb;
    }
    var checks = [pathOnly, d1, d2];
    for (var j = 0; j < checks.length; j++) {
      var c = checks[j];
      if (
        c.indexOf('\\') !== -1 ||
        c.indexOf('//') === 0 ||
        /^[a-z][a-z0-9+.-]*:/i.test(c) ||
        c.indexOf('..') !== -1
      ) {
        return fb;
      }
    }
    try {
      var u = new URL(trimmed, 'https://storefront.approvefy.invalid');
      if (u.origin !== 'https://storefront.approvefy.invalid') return fb;
      if (u.pathname.indexOf('/') !== 0 || u.pathname.indexOf('//') === 0) return fb;
      if (
        /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:account\/(?:login|logout|authorize|refresh|recover)|customer_authentication(?:\/.*)?)(?:\/|$)/i.test(
          u.pathname,
        )
      ) {
        return fb;
      }
      if (u.searchParams.has('return_to')) u.searchParams.delete('return_to');
      var qs = u.searchParams.toString();
      var out = u.pathname + (qs ? '?' + qs : '') + (u.hash || '');
      return out.length <= 2048 ? out : fb;
    } catch (eUrl) {
      return fb;
    }
  }

  function extractGuardLocalePrefix(pathname) {
    if (typeof pathname !== 'string') return '';
    var m = pathname.trim().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
    return m ? m[1].toLowerCase() : '';
  }

  function currentStorefrontLocalePrefix() {
    var fromPath = extractGuardLocalePrefix(window.location.pathname || '/');
    if (fromPath) return fromPath;
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        return extractGuardLocalePrefix(String(window.Shopify.routes.root));
      }
    } catch (eRoot) {
      void eRoot;
    }
    return '';
  }

  /**
   * Official return_to is a relative path without forcing a locale prefix
   * (Shopify docs: `/customer_authentication/login?return_to=/pages/…`).
   * Prefixing `/fr/pages/…` 404s on some market web presences; Shopify keeps the
   * buyer locale when return_to is the bare storefront path.
   */
  function stripStorefrontLocalePrefix(relativePath) {
    var safe = sanitizeGuardReturnTo(relativePath, DEFAULT_REGISTRATION_PAGE_PATH);
    var locale = extractGuardLocalePrefix(safe);
    if (!locale) return safe;
    var rest = safe.slice(locale.length) || '/';
    return rest.charAt(0) === '/' ? rest : '/' + rest;
  }

  /**
   * Post-login destination is ONLY Settings → postLoginRedirectPath.
   * Independent of guest-checkout redirect and account-icon redirect toggles.
   */
  function resolvePostLoginReturnToPath() {
    var fromSettings =
      guardConfig && typeof guardConfig.postLoginRedirectPath === 'string'
        ? String(guardConfig.postLoginRedirectPath).trim()
        : '';
    return stripStorefrontLocalePrefix(
      sanitizeGuardReturnTo(
        fromSettings || DEFAULT_REGISTRATION_PAGE_PATH,
        DEFAULT_REGISTRATION_PAGE_PATH,
      ),
    );
  }

  var PENDING_POST_LOGIN_KEY = 'approvefy_pending_post_login';

  function markPendingPostLogin(returnToPath) {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.setItem(
        PENDING_POST_LOGIN_KEY,
        JSON.stringify({ path: returnToPath, ts: Date.now() }),
      );
    } catch (eMark) {
      void eMark;
    }
  }

  function clearPendingPostLogin() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.removeItem(PENDING_POST_LOGIN_KEY);
    } catch (eClear) {
      void eClear;
    }
  }

  function readPendingPostLogin() {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      var raw = sessionStorage.getItem(PENDING_POST_LOGIN_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.path !== 'string') {
        clearPendingPostLogin();
        return null;
      }
      if (typeof parsed.ts === 'number' && Date.now() - parsed.ts > 60 * 60 * 1000) {
        clearPendingPostLogin();
        return null;
      }
      return sanitizeGuardReturnTo(parsed.path, '');
    } catch (eRead) {
      clearPendingPostLogin();
      return null;
    }
  }

  function isStorefrontHomePath(pathname) {
    var current = normalizeComparePathForRegistration(pathname || '/');
    var home = normalizeComparePathForRegistration(storefrontHomeHref());
    return current === home || current === '/';
  }

  /**
   * If Shopify returns the customer to the page they started on (often locale home /en)
   * instead of honoring return_to, complete the merchant post-login destination once.
   * Uses only same-origin relative navigation after official auth already succeeded.
   */
  function maybeCompletePendingPostLogin() {
    if (isShopifyDesignMode()) return;
    if (!resolveCustomerLoggedIn()) return;
    var pending = readPendingPostLogin();
    if (!pending) return;
    var current = normalizeComparePathForRegistration(window.location.pathname || '/');
    var dest = normalizeComparePathForRegistration(pending);
    if (current === dest) {
      clearPendingPostLogin();
      return;
    }
    // Only auto-complete when stranded on locale home (the observed browser failure).
    // Do not pull customers away from Orders / Profile / account pages.
    if (!isStorefrontHomePath(window.location.pathname)) {
      return;
    }
    clearPendingPostLogin();
    try {
      window.location.replace(pending);
    } catch (eGo) {
      void eGo;
    }
  }

  function buildOfficialShopifySignInUrl(returnToPath) {
    var safeReturnTo = sanitizeGuardReturnTo(returnToPath, '/');
    var version = String(
      (guardConfig && guardConfig.accountVersion) ||
        (cfg && cfg.customerAccountsVersion) ||
        'new',
    ).toLowerCase();
    var localePrefix = currentStorefrontLocalePrefix();
    var params = new URLSearchParams();
    params.set('return_to', safeReturnTo);

    if (version === 'classic') {
      var rawClassic =
        (guardConfig && guardConfig.accountLoginUrl) ||
        (cfg && cfg.accountLoginUrl) ||
        '';
      rawClassic = String(rawClassic).trim();
      var classicBase =
        rawClassic && rawClassic.indexOf('/') === 0 && rawClassic.indexOf('//') !== 0
          ? rawClassic.split(/[?#]/)[0]
          : localePrefix + '/account/login';
      return classicBase + '?' + params.toString();
    }

    var basePath = localePrefix + '/customer_authentication/login';
    var rawSf =
      (guardConfig && guardConfig.storefrontLoginUrl) ||
      (cfg && cfg.storefrontLoginUrl) ||
      '';
    rawSf = String(rawSf).trim();
    if (rawSf && rawSf.indexOf('/') === 0 && rawSf.indexOf('//') !== 0) {
      try {
        var parsedSf = new URL(rawSf, 'https://storefront.approvefy.invalid');
        if (parsedSf.pathname.indexOf('/customer_authentication/login') !== -1) {
          basePath = parsedSf.pathname;
          parsedSf.searchParams.forEach(function (val, key) {
            if (key === 'locale' || key === 'region_country' || key === 'ui_hint') {
              params.set(key, val);
            }
          });
        }
      } catch (eSf) {
        void eSf;
      }
    }
    return basePath + '?' + params.toString();
  }

  function publishShopifyAccountMenuHandleHint(handle) {
    try {
      var rootEl = document.documentElement;
      if (!rootEl || !rootEl.setAttribute) return;
      if (handle) {
        if (rootEl.getAttribute('data-approvefy-shopify-account-menu') !== handle) {
          rootEl.setAttribute('data-approvefy-shopify-account-menu', handle);
        }
      } else if (rootEl.hasAttribute('data-approvefy-shopify-account-menu')) {
        rootEl.removeAttribute('data-approvefy-shopify-account-menu');
      }
    } catch (eHint) {
      void eHint;
    }
  }

  /**
   * Detect native <shopify-account menu="…"> handles (customer-account-main-menu or
   * theme-custom). Read-only light-DOM attribute — never enters Shadow DOM.
   */
  function detectShopifyAccountMenuHandle() {
    try {
      var nodes = document.querySelectorAll('shopify-account');
      var i;
      for (i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!el || el.nodeType !== 1) continue;
        var raw = el.getAttribute('menu') || el.getAttribute('Menu') || '';
        var handle = String(raw || '')
          .trim()
          .toLowerCase()
          .replace(/^#+/, '');
        if (handle && /^[a-z0-9][a-z0-9-_]*$/i.test(handle)) {
          publishShopifyAccountMenuHandleHint(handle);
          return handle;
        }
      }
    } catch (eDetect) {
      void eDetect;
    }
    publishShopifyAccountMenuHandleHint('');
    return null;
  }

  function applyShopifyAccountSignInUrl() {
    if (isShopifyDesignMode()) {
      return;
    }
    if (resolveCustomerLoggedIn()) {
      return;
    }
    detectShopifyAccountMenuHandle();
    var returnTo = resolvePostLoginReturnToPath();
    var signInUrl = buildOfficialShopifySignInUrl(returnTo);
    markPendingPostLogin(returnTo);
    var nodes = document.querySelectorAll('shopify-account');
    var i;
    for (i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.getAttribute('data-approvefy-signin-url') === signInUrl) continue;
      // Official attribute only — Shopify appends auth query params to this URL.
      el.setAttribute('sign-in-url', signInUrl);
      el.setAttribute('data-approvefy-signin-url', signInUrl);
      el.setAttribute('data-approvefy-return-to', returnTo);
    }
  }

  function resolveCustomerAccountExperienceMode() {
    var exp = guardConfig && guardConfig.customerAccountExperience;
    if (
      exp === 'shopify_default' ||
      exp === 'approvefy_account_menu' ||
      exp === 'direct_registration'
    ) {
      return exp;
    }
    if (liquidGuard && typeof liquidGuard.customerAccountExperience === 'string') {
      exp = liquidGuard.customerAccountExperience;
      if (
        exp === 'shopify_default' ||
        exp === 'approvefy_account_menu' ||
        exp === 'direct_registration'
      ) {
        return exp;
      }
    }
    if (guardConfig && guardConfig.redirectSignInLinksToFormPage === false) {
      return 'shopify_default';
    }
    return 'direct_registration';
  }

  function removeShopifyAccountRegistrationAlternatives() {
    var existing = document.querySelectorAll('a[data-approvefy-account-register-alt="1"]');
    var i;
    for (i = 0; i < existing.length; i++) {
      if (existing[i] && existing[i].parentNode) {
        existing[i].parentNode.removeChild(existing[i]);
      }
    }
  }

  function syncMerchantHeaderRegisterBlockLabels() {
    var blocks = document.querySelectorAll('[data-approvefy-header-register-block]');
    if (!blocks.length) return;
    var label = translateGuard('registerNow', translateGuard('account_menu_register', 'Register'));
    var i;
    for (i = 0; i < blocks.length; i++) {
      var el = blocks[i];
      if (!el || el.getAttribute('data-approvefy-label-locked') === '1') continue;
      el.setAttribute('aria-label', label);
      var textEl = el.querySelector('.approvefy-account-register-alt__text');
      if (textEl && textEl.textContent !== label) {
        textEl.textContent = label;
      }
    }
  }

  // eslint-disable-next-line no-unused-vars -- kept for Header Register source contracts; current Register runtime does not invoke it
  function setMerchantRegisterBlocksHidden(hidden) {
    var blocks = document.querySelectorAll('[data-approvefy-header-register-block]');
    var i;
    for (i = 0; i < blocks.length; i++) {
      var el = blocks[i];
      if (!el) continue;
      if (hidden) {
        if (!el.getAttribute('data-approvefy-register-hidden-by-menu')) {
          el.setAttribute('data-approvefy-register-hidden-by-menu', '1');
          el.setAttribute('hidden', '');
          el.setAttribute('aria-hidden', 'true');
        }
      } else if (el.getAttribute('data-approvefy-register-hidden-by-menu') === '1') {
        el.removeAttribute('data-approvefy-register-hidden-by-menu');
        el.removeAttribute('hidden');
        el.removeAttribute('aria-hidden');
      }
    }
  }

  function withAuthTabQuery(dest, tab) {
    var d = String(dest || '').trim();
    var wanted = String(tab || '').trim().toLowerCase();
    if (!d || (wanted !== 'login' && wanted !== 'register')) return d;
    var hash = '';
    var hashIdx = d.indexOf('#');
    if (hashIdx !== -1) {
      hash = d.slice(hashIdx);
      d = d.slice(0, hashIdx);
    }
    var qIdx = d.indexOf('?');
    var path = qIdx === -1 ? d : d.slice(0, qIdx);
    var query = qIdx === -1 ? '' : d.slice(qIdx + 1);
    var parts = query ? query.split('&') : [];
    var kept = [];
    var i;
    for (i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (part === 'tab' || part.indexOf('tab=') === 0) continue;
      kept.push(part);
    }
    kept.push('tab=' + encodeURIComponent(wanted));
    return path + '?' + kept.join('&') + hash;
  }

  function registerLinkDestinationHref() {
    var dest = '';
    if (guardConfig && guardConfig.guestCheckoutRedirectUrl) {
      dest = String(guardConfig.guestCheckoutRedirectUrl).trim();
    }
    if (!dest || isUnsafeRegistrationRedirectUrl(dest)) {
      dest = registrationPageFallback();
    }
    return withAuthTabQuery(localeAwareStorefrontPath(dest || DEFAULT_REGISTRATION_PAGE_PATH), 'register');
  }

  function hrefMatchesRegistrationDestination(href) {
    var parts = normalizeHrefParts(href);
    if (!parts) {
      return false;
    }
    if (parts.origin && parts.origin !== String(window.location.origin || '').toLowerCase()) {
      return false;
    }
    var dests = [registrationPageFallback(), DEFAULT_REGISTRATION_PAGE_PATH];
    if (guardConfig && guardConfig.guestCheckoutRedirectUrl) {
      dests.push(String(guardConfig.guestCheckoutRedirectUrl).trim());
    }
    if (cfg && cfg.registrationPagePath) {
      dests.push(String(cfg.registrationPagePath).trim());
    }
    var i;
    for (i = 0; i < dests.length; i++) {
      var raw = dests[i];
      if (!raw) continue;
      var candidate = raw.indexOf('/') === 0 || raw.indexOf('http') === 0 ? raw : '/' + raw;
      var destParts = normalizeHrefParts(candidate);
      if (destParts && parts.pathNoLocale === destParts.pathNoLocale) {
        return true;
      }
    }
    return parts.pathNoLocale.indexOf('/pages/customer-registration') !== -1;
  }

  function isThemeAccountMenuScope(el) {
    if (!el || !el.closest || isShopifyAccountComponent(el)) {
      return false;
    }
    return !!(
      isInsideThemeHeader(el) ||
      el.closest(
        'menu-drawer, header-drawer, .menu-drawer, #menu-drawer, .drawer, [data-menu-drawer], .header__drawer',
      )
    );
  }

  function isAccountMenuSignalHref(href) {
    var parts = normalizeHrefParts(href);
    if (!parts) {
      return false;
    }
    var p = parts.pathNoLocale;
    if (p.indexOf('/account/logout') !== -1) {
      return true;
    }
    if (p === '/account' || p.indexOf('/account/') === 0) {
      return true;
    }
    return /\/(?:orders|profile)(?:\/|$)/.test(p);
  }

  function accountMenuContainerFromLink(link) {
    if (!link || !link.closest) {
      return null;
    }
    return link.closest(
      'ul, ol, [role="menu"], [role="list"], .header__submenu, .menu-drawer__menu, .menu-drawer__account, details > ul, details > ol, details > div',
    );
  }

  function setRegisterControlVisible(el, visible) {
    if (!el) {
      return;
    }
    var host = el;
    if (el.parentNode && String(el.parentNode.nodeName || '').toLowerCase() === 'li') {
      host = el.parentNode;
    }
    if (visible) {
      host.removeAttribute('hidden');
      host.removeAttribute('aria-hidden');
      el.removeAttribute('hidden');
      el.removeAttribute('aria-hidden');
      el.removeAttribute('data-approvefy-register-unresolved');
    } else {
      host.setAttribute('hidden', '');
      host.setAttribute('aria-hidden', 'true');
      el.setAttribute('hidden', '');
      el.setAttribute('aria-hidden', 'true');
    }
  }

  function applyRegisterHref(el) {
    if (!el || !el.setAttribute) {
      return;
    }
    var href = registerLinkDestinationHref();
    if (href && el.getAttribute('href') !== href) {
      el.setAttribute('href', href);
    }
  }

  function findThemeAccountMenuContainers() {
    var links = document.querySelectorAll(
      'header a[href], header-component a[href], .header a[href], .shopify-section-header a[href], menu-drawer a[href], header-drawer a[href], .menu-drawer a[href], #menu-drawer a[href], .header__drawer a[href]',
    );
    var containers = [];
    var i;
    var link;
    var container;
    for (i = 0; i < links.length; i++) {
      link = links[i];
      if (!link || !isThemeAccountMenuScope(link)) {
        continue;
      }
      if (!isAccountMenuSignalHref(link.getAttribute('href') || link.href || '')) {
        continue;
      }
      container = accountMenuContainerFromLink(link);
      if (!container || isShopifyAccountComponent(container)) {
        continue;
      }
      if (containers.indexOf(container) === -1) {
        containers.push(container);
      }
    }
    return containers;
  }

  // eslint-disable-next-line no-unused-vars -- kept for duplicate Register source contracts; current Register runtime does not invoke it
  function containerHasRegistrationLink(container) {
    if (!container) {
      return false;
    }
    var links = container.querySelectorAll('a[href]');
    var i;
    for (i = 0; i < links.length; i++) {
      if (
        links[i].getAttribute('data-approvefy-account-menu-register') === '1' ||
        hrefMatchesRegistrationDestination(links[i].getAttribute('href') || links[i].href || '')
      ) {
        return true;
      }
    }
    return false;
  }

  function findAccountMenuTemplateLink(container) {
    var links = container.querySelectorAll('a[href]');
    var profile = null;
    var orders = null;
    var first = null;
    var i;
    var link;
    var href;
    var path;
    for (i = 0; i < links.length; i++) {
      link = links[i];
      if (!link || link.getAttribute('data-approvefy-account-menu-register') === '1') {
        continue;
      }
      href = link.getAttribute('href') || link.href || '';
      if (!first) {
        first = link;
      }
      var parts = normalizeHrefParts(href);
      path = parts ? parts.pathNoLocale : '';
      if (/\/profile(?:\/|$)/.test(path)) {
        profile = link;
      } else if (!orders && /\/orders(?:\/|$)/.test(path)) {
        orders = link;
      }
    }
    return profile || orders || first;
  }

  function cloneAccountMenuRegisterItem(template, href, label) {
    var source = template;
    var parent = template.parentNode;
    var clone;
    var anchor;
    if (parent && String(parent.nodeName || '').toLowerCase() === 'li') {
      source = parent;
      clone = source.cloneNode(true);
      anchor = clone.querySelector('a[href]') || clone.querySelector('a');
    } else {
      clone = template.cloneNode(true);
      anchor = clone;
    }
    if (!anchor) {
      return null;
    }
    clone.removeAttribute('id');
    anchor.removeAttribute('id');
    anchor.setAttribute('href', href);
    anchor.setAttribute('data-approvefy-account-menu-register', '1');
    anchor.setAttribute('aria-label', label);
    if (anchor.childNodes.length === 1 && anchor.firstChild && anchor.firstChild.nodeType === 3) {
      anchor.firstChild.nodeValue = label;
    } else {
      anchor.textContent = label;
    }
    return clone;
  }

  function insertAccountMenuRegisterItem(container, href, label) {
    var template = findAccountMenuTemplateLink(container);
    if (!template || !template.parentNode) {
      return null;
    }
    var clone = cloneAccountMenuRegisterItem(template, href, label);
    if (!clone) {
      return null;
    }
    var anchorEl =
      String(template.parentNode.nodeName || '').toLowerCase() === 'li' ? template.parentNode : template;
    if (anchorEl.nextSibling) {
      anchorEl.parentNode.insertBefore(clone, anchorEl.nextSibling);
    } else {
      anchorEl.parentNode.appendChild(clone);
    }
    return clone;
  }

  function syncLightDomAccountMenuRegister(visible) {
    var containers = findThemeAccountMenuContainers();
    var href = registerLinkDestinationHref();
    var label = translateGuard('registerNow', translateGuard('account_menu_register', 'Register'));
    var i;
    var j;
    var container;
    var links;
    var link;
    var extras;
    for (i = 0; i < containers.length; i++) {
      container = containers[i];
      extras = container.querySelectorAll('a[data-approvefy-account-menu-register="1"]');
      for (j = 1; j < extras.length; j++) {
        if (extras[j] && extras[j].parentNode) {
          var extraHost =
            extras[j].parentNode && String(extras[j].parentNode.nodeName || '').toLowerCase() === 'li'
              ? extras[j].parentNode
              : extras[j];
          if (extraHost.parentNode) {
            extraHost.parentNode.removeChild(extraHost);
          }
        }
      }
      links = container.querySelectorAll('a[href]');
      var found = false;
      for (j = 0; j < links.length; j++) {
        link = links[j];
        if (
          link.getAttribute('data-approvefy-account-menu-register') === '1' ||
          hrefMatchesRegistrationDestination(link.getAttribute('href') || link.href || '')
        ) {
          found = true;
          applyRegisterHref(link);
          setRegisterControlVisible(link, visible);
        }
      }
      if (visible && !found) {
        insertAccountMenuRegisterItem(container, href, label);
      }
    }
  }

  function syncHeaderRegisterBlocks(visible) {
    var blocks = document.querySelectorAll('[data-approvefy-header-register-block]');
    var i;
    for (i = 0; i < blocks.length; i++) {
      applyRegisterHref(blocks[i]);
      setRegisterControlVisible(blocks[i], visible);
    }
    syncMerchantHeaderRegisterBlockLabels();
  }

  function syncApprovefyRegisterLinks() {
    var mode = resolveRegisterLinkVisibility();
    var visible = mode === 'show' || mode === 'fallback';
    // Native <shopify-account> Orders/Profile live in Shopify-controlled UI.
    // Never enter that shadow root; only theme-controlled light-DOM menus are updated.
    syncHeaderRegisterBlocks(visible);
    syncLightDomAccountMenuRegister(visible);
  }

  /**
   * Hyper / Horizon / Theme Store headers use Shopify's native <shopify-account>.
   * Never hides or touches private Shadow DOM of that component.
   */
  function documentHasNativeShopifyAccount() {
    try {
      return !!document.querySelector('shopify-account');
    } catch (eNative) {
      void eNative;
      return false;
    }
  }

  function publishAccountMenuCapabilityHint(strategy) {
    try {
      var rootEl = document.documentElement;
      if (!rootEl || !rootEl.setAttribute) return;
      if (strategy) {
        if (rootEl.getAttribute('data-approvefy-account-menu-strategy') !== strategy) {
          rootEl.setAttribute('data-approvefy-account-menu-strategy', strategy);
        }
      } else if (rootEl.hasAttribute('data-approvefy-account-menu-strategy')) {
        rootEl.removeAttribute('data-approvefy-account-menu-strategy');
      }
    } catch (eHint) {
      void eHint;
    }
  }

  function restoreOriginalAccountControls() {
    var originals = document.querySelectorAll('[data-approvefy-account-original="1"]');
    var i;
    for (i = 0; i < originals.length; i++) {
      var el = originals[i];
      if (!el) continue;
      var prevAria = el.getAttribute('data-approvefy-account-original-aria-hidden');
      el.removeAttribute('hidden');
      if (prevAria) el.setAttribute('aria-hidden', prevAria);
      else el.removeAttribute('aria-hidden');
      el.removeAttribute('data-approvefy-account-original');
      el.removeAttribute('data-approvefy-account-original-aria-hidden');
      el.removeAttribute('tabindex');
    }
  }

  /** Cleanup leftover custom dropdown nodes from older Approvefy builds. */
  function destroyLegacyApprovefyAccountMenus() {
    var menus = document.querySelectorAll('[data-approvefy-account-menu="1"]');
    var i;
    for (i = 0; i < menus.length; i++) {
      if (menus[i] && menus[i].parentNode) {
        menus[i].parentNode.removeChild(menus[i]);
      }
    }
    restoreOriginalAccountControls();
  }

  /**
   * Legacy `approvefy_account_menu` preference: custom header dropdown retired.
   * Keep Shopify native sheet + OTP (`sign-in-url`) and Header Register app block.
   */
  function syncLegacyAccountMenuPreference() {
    destroyLegacyApprovefyAccountMenus();
    if (isShopifyDesignMode() || resolveCustomerLoggedIn()) {
      publishAccountMenuCapabilityHint('');
      syncMerchantHeaderRegisterBlockLabels();
      return;
    }
    publishAccountMenuCapabilityHint(
      documentHasNativeShopifyAccount()
        ? 'native_shopify_account'
        : 'legacy_menu_retired',
    );
    scheduleApplyShopifyAccountSignInUrl();
    syncMerchantHeaderRegisterBlockLabels();
  }

  var guardDomObserver = null;
  var guardDomRaf = 0;
  var guardNeedHeaderSync = false;
  var guardNeedBinCover = false;
  function isOwnGuardMutationNode(node) {
    if (!node) return true;
    if (node.nodeType !== 1) return true;
    if (node.classList && node.classList.contains('approvefy-bin-guard-cover')) return true;
    if (node.classList && String(node.className || '').indexOf('approvefy-price-cta') !== -1) return true;
    if (node.id === 'approvefy-bin-guard-style' || node.id === 'approvefy-pv-summary-css') return true;
    if (node.id === 'approvefy-checkout-block-modal') return true;
    return false;
  }
  function isRegistrationOwnedNode(node) {
    try {
      return !!(
        node.closest &&
        node.closest(
          '[data-approvefy-registration-block], .approvefy-registration, [data-approvefy-liquid-rendered], [data-approvefy-registration-root]',
        )
      );
    } catch (eReg) {
      return false;
    }
  }
  function subtreeHasPaymentHost(node) {
    if (!node) return false;
    try {
      if (node.getElementsByTagName) {
        if (node.getElementsByTagName('shopify-accelerated-checkout').length) return true;
        if (node.getElementsByTagName('shopify-accelerated-checkout-button').length) return true;
        if (node.getElementsByTagName('shopify-buy-it-now-button').length) return true;
        if (node.getElementsByTagName('shopify-accelerated-checkout-cart').length) return true;
      }
      if (node.getElementsByClassName && node.getElementsByClassName('shopify-payment-button').length) {
        return true;
      }
    } catch (eTags) {
      return true;
    }
    var name = node.nodeName || '';
    var scan =
      name === 'FORM' ||
      name === 'PRODUCT-FORM' ||
      name === 'SECTION' ||
      name.indexOf('CART') !== -1;
    if (!scan && node.classList) {
      scan =
        node.classList.contains('shopify-section') ||
        node.classList.contains('product-form') ||
        node.classList.contains('shopify-payment-button');
    }
    try {
      if (!scan && node.getElementsByTagName && node.getElementsByTagName('form').length) scan = true;
    } catch (eForm) {
      return true;
    }
    if (!scan) return false;
    if (!node.querySelector) return true;
    try {
      return !!node.querySelector('[data-shopify="payment-button"]');
    } catch (eQuery) {
      return true;
    }
  }
  function nodeTouchesPaymentHost(node) {
    if (!node || node.nodeType !== 1) return false;
    var name = node.nodeName || '';
    if (
      name === 'SHOPIFY-ACCELERATED-CHECKOUT' ||
      name === 'SHOPIFY-ACCELERATED-CHECKOUT-BUTTON' ||
      name === 'SHOPIFY-BUY-IT-NOW-BUTTON' ||
      name === 'SHOPIFY-ACCELERATED-CHECKOUT-CART'
    ) {
      return true;
    }
    if (node.getAttribute && node.getAttribute('data-shopify') === 'payment-button') return true;
    if (node.classList && node.classList.contains('shopify-payment-button')) return true;
    if (isRegistrationOwnedNode(node)) return false;
    if (node.childNodes && node.childNodes.length) return subtreeHasPaymentHost(node);
    return false;
  }
  function nodeTouchesHeaderAccount(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (
        node.closest &&
        node.closest(
          'header, .header, #shopify-section-header, .shopify-section-group-header-group, shopify-account, [data-approvefy-header-register-block]',
        )
      ) {
        return true;
      }
    } catch (eHeader) {
      return true;
    }
    return false;
  }
  function collectGuardMutationNeeds(records) {
    var i;
    var a;
    var r;
    var added;
    var removed;
    var node;
    if (!records || !records.length) {
      guardNeedHeaderSync = true;
      guardNeedBinCover = true;
      return;
    }
    for (i = 0; i < records.length; i++) {
      if (records[i] && records[i].type === 'attributes') {
        node = records[i].target;
        if (isOwnGuardMutationNode(node)) continue;
        if (nodeTouchesHeaderAccount(node)) guardNeedHeaderSync = true;
        if (nodeTouchesPaymentHost(node)) guardNeedBinCover = true;
        continue;
      }
      added = (records[i] && records[i].addedNodes) || [];
      for (a = 0; a < added.length; a++) {
        node = added[a];
        if (isOwnGuardMutationNode(node)) continue;
        if (nodeTouchesHeaderAccount(node)) guardNeedHeaderSync = true;
        if (nodeTouchesPaymentHost(node)) guardNeedBinCover = true;
      }
      removed = (records[i] && records[i].removedNodes) || [];
      for (r = 0; r < removed.length; r++) {
        node = removed[r];
        if (isOwnGuardMutationNode(node)) continue;
        if (nodeTouchesHeaderAccount(node)) guardNeedHeaderSync = true;
        if (nodeTouchesPaymentHost(node)) guardNeedBinCover = true;
      }
    }
  }
  function ensureGuardDomObserver() {
    if (guardDomObserver || typeof MutationObserver !== 'function') {
      return;
    }
    var flush = function () {
      var needHeader = guardNeedHeaderSync;
      var needCover = guardNeedBinCover;
      guardDomRaf = 0;
      guardNeedHeaderSync = false;
      guardNeedBinCover = false;
      if (needHeader) {
        syncHeaderAccountIconRedirectState();
      }
      if (needCover && shouldInterceptCheckout()) {
        coverBuyItNowButtons();
      }
    };
    guardDomObserver = new MutationObserver(function (records) {
      collectGuardMutationNeeds(records);
      if (!guardNeedHeaderSync && !guardNeedBinCover) return;
      if (guardDomRaf) return;
      if (typeof window.requestAnimationFrame === 'function') {
        guardDomRaf = window.requestAnimationFrame(flush);
      } else {
        guardDomRaf = window.setTimeout(flush, 16);
      }
    });
    try {
      guardDomObserver.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden', 'data-shopify', 'disabled'],
      });
    } catch (eObs) {
      guardDomObserver = null;
    }
  }

  /**
   * Public documented `<shopify-account sign-in-url="...">` sync only.
   * Does NOT change the avatar click destination or touch private Shadow DOM.
   */
  function scheduleApplyShopifyAccountSignInUrl() {
    applyShopifyAccountSignInUrl();
    ensureGuardDomObserver();
  }

  function normalizePathForCompare(pathname, search) {
    var p = (pathname || '/').replace(/\/+$/, '') || '/';
    var q = search || '';
    return (p + q).toLowerCase();
  }

  function isAlreadyOnRedirectDestination(dest) {
    if (!dest) {
      return false;
    }
    var current = normalizePathForCompare(window.location.pathname, window.location.search);
    try {
      var d = dest.trim();
      if (d.indexOf('http://') === 0 || d.indexOf('https://') === 0 || d.indexOf('//') === 0) {
        var u = new URL(d.indexOf('//') === 0 ? 'https:' + d : d);
        if (u.origin !== window.location.origin) {
          return false;
        }
        return current === normalizePathForCompare(u.pathname, u.search);
      }
      var rel = d.indexOf('/') === 0 ? d : '/' + d;
      var parts = rel.split('?');
      return current === normalizePathForCompare(parts[0], parts[1] ? '?' + parts[1] : '');
    } catch (e) {
      return false;
    }
  }

  function pathWithoutLocaleSegment(pathname) {
    var p = (pathname || '/').toLowerCase();
    var m = p.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(\/.*|$)/);
    if (m && m[1] && m[1].length <= 6) {
      return m[2] && m[2].length > 0 ? m[2] : '/';
    }
    return p;
  }

  function normalizeComparePathForRegistration(pathnameOrUrl) {
    var raw = String(pathnameOrUrl || '').trim();
    if (!raw) {
      return '/';
    }
    try {
      if (raw.indexOf('http://') === 0 || raw.indexOf('https://') === 0 || raw.indexOf('//') === 0) {
        var abs = new URL(raw.indexOf('//') === 0 ? 'https:' + raw : raw);
        raw = abs.pathname || '/';
      }
    } catch (ePath) {
      void ePath;
    }
    var pathOnly = raw.split('?')[0];
    var stripped = pathWithoutLocaleSegment(pathOnly).replace(/\/+$/, '') || '/';
    return stripped.toLowerCase();
  }

  function storefrontHomeHref() {
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        return window.Shopify.routes.root;
      }
    } catch (eHome) {
      void eHome;
    }
    return '/';
  }

  /**
   * Intentionally a no-op. redirectSignInLinksToFormPage=false must only disable
   * account-icon rewrites — never bounce authenticated (or OTP return_to) visitors
   * off /pages/customer-registration onto Shopify.routes.root (/en, /fr, …).
   */
  function maybeLeaveDisabledRegistrationPage() {
    return;
  }

  function pathIsCustomerAccountEntry(pathname) {
    var p = pathWithoutLocaleSegment(pathname).replace(/\/+$/, '') || '/';
    if (p.indexOf('/account/logout') === 0) {
      return false;
    }
    if (p === '/account') {
      return true;
    }
    if (/\/account\/(?:login|register)(?:\/|\?|$)/.test(p)) {
      return true;
    }
    if (p === '/customer_authentication') {
      return true;
    }
    if (/\/customer_authentication\/(?:login|register|profile)(?:\/|\?|$)/.test(p)) {
      return true;
    }
    return false;
  }

  function isShopifyAccountElement(el) {
    return !!(el && el.nodeType === 1 && String(el.nodeName || '').toLowerCase() === 'shopify-account');
  }

  function isShopifyAccountComponent(el) {
    return isShopifyAccountElement(el) || !!(el && el.closest && el.closest('shopify-account'));
  }

  function isInsideThemeHeader(el) {
    return !!(
      el &&
      el.closest &&
      el.closest(
        [
          'header',
          'header-component',
          'sticky-header',
          '#shopify-section-header',
          '.shopify-section-header',
          '.shopify-section--header',
          '.header',
          '.section-header',
          'shop-header',
          '.header-wrapper',
          '.site-header',
          '#header',
          '#site-header',
          '.page-header',
          '[id^="shopify-section"][id*="header"]',
          '.shopify-section-group-header-group',
          '[class*="header-group"]',
        ].join(', ')
      )
    );
  }

  function composedPathNodes(event) {
    if (event.composedPath && typeof event.composedPath === 'function') {
      return event.composedPath();
    }
    var out = [];
    var n = event.target;
    while (n) {
      out.push(n);
      n = n.parentNode || (n.host && n.host);
    }
    return out;
  }

  function findShopifyAccountHostInComposedPath(event) {
    if (!event) {
      return null;
    }
    var nodes = composedPathNodes(event);
    var i;
    var node;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (node && isShopifyAccountElement(node) && isInsideThemeHeader(node)) {
        return node;
      }
    }
    return null;
  }

  var HEADER_LOGO_HOME_SELECTORS =
    'a[rel="home"], [data-header-logo], .header__logo, .site-header__logo, .site-logo, a.logo, .header__heading-link, .header__heading, .site-header__logo-link, a.header__logo-link, .logo-link';

  var themeAccountUrlCompareKeys = null;

  function normalizeHrefParts(href) {
    if (!href || typeof href !== 'string') {
      return null;
    }
    var h = href.trim();
    if (!h || h === '#') {
      return null;
    }
    if (h.indexOf('javascript:') === 0 || h.indexOf('mailto:') === 0 || h.indexOf('tel:') === 0) {
      return null;
    }
    try {
      var u = new URL(h.indexOf('//') === 0 ? 'https:' + h : h, window.location.origin);
      var pathname = u.pathname || '/';
      var pathNoLocale = pathWithoutLocaleSegment(pathname).replace(/\/+$/, '') || '/';
      var pathWithLocale = pathname.replace(/\/+$/, '') || '/';
      return {
        href: u.href,
        origin: (u.origin || '').toLowerCase(),
        host: (u.hostname || '').toLowerCase(),
        pathNoLocale: pathNoLocale.toLowerCase(),
        pathWithLocale: pathWithLocale.toLowerCase(),
        search: (u.search || '').toLowerCase(),
      };
    } catch (eNormHref) {
      void eNormHref;
      return null;
    }
  }

  function buildThemeAccountUrlCompareKeys() {
    if (themeAccountUrlCompareKeys) {
      return themeAccountUrlCompareKeys;
    }
    var keys = [];
    var seen = {};
    function addKey(key) {
      if (!key || seen[key]) {
        return;
      }
      seen[key] = true;
      keys.push(key);
    }
    function addConfiguredUrl(url) {
      if (!url || !String(url).trim()) {
        return;
      }
      var themeParts = normalizeHrefParts(String(url).trim());
      if (themeParts) {
        addKey(themeParts.pathWithLocale);
        addKey(themeParts.pathNoLocale);
      }
    }
    addConfiguredUrl(cfg.accountUrl);
    addConfiguredUrl(cfg.accountLoginUrl);
    addConfiguredUrl(cfg.storefrontLoginUrl);
    addKey('/account');
    addKey('/account/login');
    addKey('/account/register');
    addKey('/customer_authentication');
    addKey('/customer_authentication/login');
    themeAccountUrlCompareKeys = keys;
    return keys;
  }

  function hrefHostIsShopifyAccountHost(host) {
    if (!host) {
      return false;
    }
    return host === 'shopify.com' || host === 'www.shopify.com' || host.indexOf('shopify.com') !== -1;
  }

  function hrefMatchesRoutesAccountUrl(href) {
    var parts = normalizeHrefParts(href);
    if (!parts) {
      return false;
    }
    if (parts.host && parts.host !== window.location.hostname.toLowerCase()) {
      if (hrefHostIsShopifyAccountHost(parts.host)) {
        return true;
      }
      return false;
    }
    var keys = buildThemeAccountUrlCompareKeys();
    var i;
    for (i = 0; i < keys.length; i++) {
      if (parts.pathWithLocale === keys[i] || parts.pathNoLocale === keys[i]) {
        return true;
      }
    }
    var configuredUrls = [cfg.accountUrl, cfg.accountLoginUrl, cfg.storefrontLoginUrl];
    for (i = 0; i < configuredUrls.length; i++) {
      var configured = configuredUrls[i];
      if (!configured || !String(configured).trim()) {
        continue;
      }
      var themeRaw = String(configured).trim();
      if (themeRaw.toLowerCase() === href.trim().toLowerCase()) {
        return true;
      }
      var themeParts = normalizeHrefParts(themeRaw);
      if (
        themeParts &&
        themeParts.pathNoLocale === parts.pathNoLocale &&
        themeParts.pathWithLocale === parts.pathWithLocale
      ) {
        return true;
      }
    }
    // Never intercept logout, password recovery, activation, authorize, or checkout.
    if (
      /\/account\/(?:logout|recover|activate|reset|authorize)(?:\/|\?|$)/.test(parts.pathNoLocale) ||
      /\/customer_authentication\/(?:logout|recover)(?:\/|\?|$)/.test(parts.pathNoLocale) ||
      parts.pathNoLocale.indexOf('/checkout') === 0 ||
      parts.pathNoLocale.indexOf('/checkouts/') === 0
    ) {
      return false;
    }
    if (parts.pathNoLocale === '/account' || parts.pathNoLocale === '/customer_authentication') {
      return true;
    }
    if (/\/account\/(?:login|register)(?:\/|\?|$)/.test(parts.pathNoLocale)) {
      return true;
    }
    if (/\/customer_authentication\/(?:login|register|profile)(?:\/|\?|$)/.test(parts.pathNoLocale)) {
      return true;
    }
    return false;
  }

  function findHeaderAccountLink(el) {
    if (!el || !el.closest) {
      return null;
    }
    var link = el.closest('a[href]');
    if (!link) {
      return null;
    }
    var href = link.getAttribute('data-approvefy-account-href-original') || link.getAttribute('href') || link.href || '';
    if (!hrefMatchesRoutesAccountUrl(href)) {
      return null;
    }
    return link;
  }

  function isIntentionalSignInElement(el) {
    if (!el || el.nodeType !== 1) {
      return false;
    }
    if (isShopifyAccountElement(el)) {
      return true;
    }
    if (el.getAttribute && el.getAttribute('data-approvefy-intentional-login') === '1') {
      return true;
    }
    if (el.closest) {
      if (
        el.closest('[data-approvefy-intentional-login="1"]') ||
        el.closest('.approvefy-login-panel') ||
        el.closest('.approvefy-auth-tabs') ||
        el.closest('shopify-account')
      ) {
        return true;
      }
    }
    return false;
  }

  function isIntentionalShopifyLoginHref(href) {
    var parts = normalizeHrefParts(href);
    if (!parts) {
      return false;
    }
    var p = parts.pathNoLocale;
    if (
      p === '/account/login' ||
      p === '/customer_authentication/login' ||
      p === '/customer_authentication' ||
      /\/account\/login(?:\/|\?|$)/.test(p) ||
      /\/customer_authentication\/login(?:\/|\?|$)/.test(p)
    ) {
      return true;
    }
    return false;
  }

  function isHeaderRoutesAccountUrlTarget(el, event) {
    if (!el) {
      return false;
    }
    if (isIntentionalSignInElement(el)) {
      return false;
    }
    if (el.closest && isInsideApprovefyAuthTabs(el)) {
      return false;
    }
    // Phase 06: NEVER hijack or block Shopify's native <shopify-account> component.
    if (findShopifyAccountHostInComposedPath(event)) {
      return false;
    }
    if (!el.closest) {
      return false;
    }
    if (!isInsideThemeHeader(el)) {
      return false;
    }
    if (isHeaderLogoOrHomeNavigationTarget(el)) {
      return false;
    }
    var headerLink = findHeaderAccountLink(el);
    if (!headerLink) {
      return false;
    }
    var headerHref = headerLink.getAttribute('href') || headerLink.href || '';
    if (isIntentionalShopifyLoginHref(headerHref)) {
      return false;
    }
    return true;
  }

  function hrefLooksLikeHomepage(href) {
    if (!href || typeof href !== 'string') {
      return false;
    }
    var h = href.trim();
    if (!h || h === '#') {
      return false;
    }
    if (h.indexOf('javascript:') === 0 || h.indexOf('mailto:') === 0 || h.indexOf('tel:') === 0) {
      return false;
    }
    try {
      var u = new URL(href, window.location.origin);
      if (
        u.hostname &&
        u.hostname.toLowerCase() !== window.location.hostname.toLowerCase()
      ) {
        return false;
      }
      var path = pathWithoutLocaleSegment(u.pathname || '/').replace(/\/+$/, '') || '/';
      var homePath = pathWithoutLocaleSegment(storefrontHomeHref()).replace(/\/+$/, '') || '/';
      return path === homePath;
    } catch (eHomeHref) {
      void eHomeHref;
      return false;
    }
  }

  function isHeaderLogoOrHomeNavigationTarget(el) {
    if (!el || !el.closest) {
      return false;
    }
    if (el.closest(HEADER_LOGO_HOME_SELECTORS)) {
      return true;
    }
    var link = el.closest('a[href]');
    if (!link) {
      return false;
    }
    if (link.getAttribute && link.getAttribute('rel') === 'home') {
      return true;
    }
    if (link.closest(HEADER_LOGO_HOME_SELECTORS)) {
      return true;
    }
    return hrefLooksLikeHomepage(link.getAttribute('href') || link.href || '');
  }

  function isExplicitHeaderAccountIconTarget(el, event) {
    if (!isHeaderRoutesAccountUrlTarget(el, event)) {
      return false;
    }
    return !resolveCustomerLoggedIn() || !guardConfig || shouldRedirectRestrictedAccountLinks();
  }

  function isBenignHeaderNavigationClick(event) {
    var t = event && event.target;
    if (!t || !t.closest) {
      return false;
    }
    if (isInsideApprovefyAuthTabs(t)) {
      return false;
    }
    if (!isInsideThemeHeader(t)) {
      return false;
    }
    return !isExplicitHeaderAccountIconTarget(t, event);
  }

  function isInsideApprovefyAuthTabs(node) {
    return !!(node && node.closest && node.closest('.approvefy-auth-tabs'));
  }

  function isStorefrontUiChromeClick(event) {
    var t = event && event.target;
    if (!t || !t.closest) {
      return false;
    }
    if (isInsideApprovefyAuthTabs(t)) {
      return false;
    }
    /* Buy it now / accelerated checkout is never chrome — including inside drawers. */
    if (eventHitsBuyItNowOrCheckout(event)) {
      return false;
    }
    if (isBenignHeaderNavigationClick(event)) {
      return true;
    }
    if (isInsideThemeHeader(t) && !isExplicitHeaderAccountIconTarget(t, event)) {
      return true;
    }
    return !!t.closest(
      [
        'cart-drawer',
        'cart-drawer-component',
        'cart-notification',
        'cart-icon-bubble',
        '#cart-icon-bubble',
        '#CartDrawer',
        '#CartDrawer-Overlay',
        '.cart-drawer',
        '.cart-items',
        '.drawer',
        '.search-modal',
        'details-modal',
        'menu-drawer',
        'header-drawer',
        'header-menu',
        '.header__search',
        'predictive-search',
        'shopify-accelerated-checkout-cart',
      ].join(', ')
    );
  }

  function findHeaderAccountIconClick(event) {
    var t = event && event.target;
    if (!isExplicitHeaderAccountIconTarget(t, event)) {
      return null;
    }
    if (findShopifyAccountHostInComposedPath(event) || isShopifyAccountComponent(t)) {
      return { kind: 'account-icon', href: '' };
    }
    var accountLink = findHeaderAccountLink(t);
    return {
      kind: 'link',
      href: accountLink ? accountLink.getAttribute('href') || accountLink.href : '',
    };
  }

  function replayNativeAccountIconNavigation(intent) {
    window.__approvefyBypassGuestCheckoutGuard = true;
    if (intent.href) {
      window.location.href = intent.href;
      return;
    }
    // Never programmatically click <shopify-account> — it opens the Shop sign-in drawer.
  }

  function shouldInterceptHeaderAccountIcon(intent) {
    if (!intent) {
      return false;
    }
    if (resolveCustomerLoggedIn()) {
      return shouldRedirectRestrictedAccountLinks();
    }
    return signInRedirectEnabledInSettings();
  }

  // Scope to merchant-enabled direct registration and ordinary storefront anchors.
  // Native <shopify-account> and Shopify-hosted pages remain Shopify-owned.
  function shouldRedirectRestrictedAccountLinks() {
    if (!resolveCustomerLoggedIn() || isShopifyDesignMode() || !guardConfig ||
        resolveCustomerAccountExperienceMode() !== 'direct_registration' ||
        !registrationDestinationIsAvailable() || !signInRedirectEnabledInSettings()) return false;
    var trusted = resolveTrustedRegistrationState();
    if (trusted === 'approved') return false;
    return trusted === 'pending' || trusted === 'processing' || trusted === 'rejected' || trusted === 'revoked' || trusted === 'unregistered';
  }

  function ensureShopifyAccountModalHidden() {
    // Phase 06: Never hide or disable Shopify's official <shopify-account> UI components.
    // Clean up any legacy injected style elements if present.
    var existing = document.getElementById('approvefy-hide-shopify-account-ui');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var legacyDrawer = document.getElementById('approvefy-block-shopify-account-drawer');
    if (legacyDrawer && legacyDrawer.parentNode) legacyDrawer.parentNode.removeChild(legacyDrawer);
  }

  function redirectHeaderAccountIcon(e) {
    var target = e && e.target;
    if (isIntentionalSignInElement(target) && !isRestrictedFormAccountLink(target)) {
      return;
    }
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
    var destNav = resolveCustomerLoggedIn()
      ? withAuthTabQuery(signInRedirectDestinationRaw(), 'register')
      : signInRedirectDestinationForNavigation();
    var destHref = localeAwareStorefrontPath(signInRedirectDestinationRaw());
    if (!destNav || isAlreadyOnRedirectDestination(destHref) || isAlreadyOnRedirectDestination(destNav) || isAlreadyOnRedirectDestination(signInRedirectDestinationRaw())) {
      return;
    }
    // go() applies Shopify.routes.root — pass raw path to avoid /en/en/... double prefix.
    go(destNav);
  }

  function isRestrictedFormAccountLink(target) {
    return !!(target && target.closest && target.closest('[data-approvefy-registration-root] .approvefy-auth-tab--link') && shouldRedirectRestrictedAccountLinks());
  }

  function bindHeaderShopifyAccountRedirects() {
    // Official integration: set light-DOM sign-in-url + return_to. Do not hijack clicks,
    // shadow DOM, Orders, or Profile menu links inside <shopify-account>.
    // sign-in-url does not redirect the avatar itself to the registration page.
    scheduleApplyShopifyAccountSignInUrl();
    // Register alt is owned by syncHeaderAccountIconRedirectState (enable/disable + restore).
  }

  function restoreHeaderAccountIconHrefs() {
    var links = document.querySelectorAll('a[data-approvefy-account-href-original]');
    var i;
    var link;
    var original;
    for (i = 0; i < links.length; i++) {
      link = links[i];
      if (!link) continue;
      original = link.getAttribute('data-approvefy-account-href-original');
      if (original != null && original !== '') {
        link.setAttribute('href', original);
      }
      link.removeAttribute('data-approvefy-account-href-original');
      link.removeAttribute('data-approvefy-account-href-patched');
    }
  }

  function patchHeaderAccountIconHrefs() {
    var restricted = shouldRedirectRestrictedAccountLinks();
    if (!restricted && !shouldRedirectSignInLinks()) {
      restoreHeaderAccountIconHrefs();
      return;
    }
    var currentPathNoLocale = pathWithoutLocaleSegment(window.location.pathname || '/');
    if (
      isIntentionalShopifyLoginHref(currentPathNoLocale) ||
      (!restricted && isAlreadyOnRedirectDestination(signInRedirectDestination()))
    ) {
      return;
    }
    var dest = restricted ? withAuthTabQuery(localeAwareStorefrontPath(signInRedirectDestinationRaw()), 'register') : signInRedirectDestination();
    if (!dest) {
      restoreHeaderAccountIconHrefs();
      return;
    }
    var links = document.querySelectorAll('a[href]');
    var i;
    var link;
    var href;
    for (i = 0; i < links.length; i++) {
      link = links[i];
      if (!link || (!isInsideThemeHeader(link) && !isRestrictedFormAccountLink(link))) {
        continue;
      }
      if (isHeaderLogoOrHomeNavigationTarget(link) || (isIntentionalSignInElement(link) && !isRestrictedFormAccountLink(link))) {
        continue;
      }
      if (link.getAttribute && link.getAttribute('data-approvefy-account-register-alt') === '1') {
        continue;
      }
      href = link.getAttribute('data-approvefy-account-href-original') || link.getAttribute('href') || link.href || '';
      if (isIntentionalShopifyLoginHref(href)) {
        continue;
      }
      if (!hrefMatchesRoutesAccountUrl(href)) {
        continue;
      }
      if (link.getAttribute('data-approvefy-account-href-patched') === dest) {
        continue;
      }
      if (!link.getAttribute('data-approvefy-account-href-original')) {
        link.setAttribute('data-approvefy-account-href-original', href);
      }
      link.setAttribute('data-approvefy-account-href-patched', dest);
      link.setAttribute('href', dest);
    }
  }

  function syncHeaderAccountIconRedirectState() {
    var experience = resolveCustomerAccountExperienceMode();
    removeShopifyAccountRegistrationAlternatives();
    destroyLegacyApprovefyAccountMenus();
    if (experience === 'approvefy_account_menu') {
      restoreHeaderAccountIconHrefs();
      syncLegacyAccountMenuPreference();
      syncApprovefyRegisterLinks();
      return;
    }
    if (shouldRedirectSignInLinks() || shouldRedirectRestrictedAccountLinks()) {
      publishAccountMenuCapabilityHint('direct_registration');
      schedulePatchHeaderAccountIconHrefs();
      scheduleApplyShopifyAccountSignInUrl();
      syncApprovefyRegisterLinks();
      return;
    }
    restoreHeaderAccountIconHrefs();
    publishAccountMenuCapabilityHint(
      experience === 'shopify_default' ? 'shopify_default' : '',
    );
    scheduleApplyShopifyAccountSignInUrl();
    syncApprovefyRegisterLinks();
  }

  var headerAccountHrefPatchTimer = null;
  function schedulePatchHeaderAccountIconHrefs() {
    if (headerAccountHrefPatchTimer) {
      window.clearTimeout(headerAccountHrefPatchTimer);
    }
    headerAccountHrefPatchTimer = window.setTimeout(function () {
      headerAccountHrefPatchTimer = null;
      patchHeaderAccountIconHrefs();
    }, 50);
  }

  function startHeaderAccountHrefObserver() {
    ensureGuardDomObserver();
  }

  function handleHeaderAccountIconClick(e) {
    if (window.__approvefyBypassGuestCheckoutGuard) {
      return;
    }
    if (e && isRestrictedFormAccountLink(e.target)) {
      redirectHeaderAccountIcon(e);
      return;
    }
    if (e && e.target && isIntentionalSignInElement(e.target)) {
      return;
    }
    if (isBenignHeaderNavigationClick(e)) {
      return;
    }
    var intent = findHeaderAccountIconClick(e);
    if (!intent) {
      return;
    }
    if (intent.href && isIntentionalShopifyLoginHref(intent.href)) {
      return;
    }
    if (shouldInterceptHeaderAccountIcon(intent)) {
      redirectHeaderAccountIcon(e);
      return;
    }
    if (guardConfig !== null) {
      return;
    }
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
    guardReady.then(function () {
      if (shouldInterceptHeaderAccountIcon(intent)) {
        redirectHeaderAccountIcon(e);
        return;
      }
      if (intent.href) {
        replayNativeAccountIconNavigation(intent);
      }
    });
  }

  function shouldRedirectGuest() {
    return (
      !resolveCustomerLoggedIn() &&
      guardConfig &&
      guardConfig.redirectGuestsFromCheckout === true &&
      !!redirectDestination()
    );
  }

  function effectiveCustomerTags() {
    if (Array.isArray(guardStorefrontCustomerTags)) {
      return guardStorefrontCustomerTags;
    }
    if (Array.isArray(cfg.customerTags)) {
      return cfg.customerTags;
    }
    return [];
  }

  function customerHasApprovedTag() {
    var raw = guardConfig && guardConfig.approvedTag;
    if (!raw || typeof raw !== 'string') {
      return false;
    }
    var parts = raw.split(',').map(function (s) {
      return String(s || '').trim().toLowerCase();
    }).filter(Boolean);
    if (!parts.length) {
      return false;
    }
    var tags = effectiveCustomerTags();
    if (!Array.isArray(tags)) {
      return false;
    }
    var i;
    var j;
    for (i = 0; i < tags.length; i++) {
      var ct = String(tags[i] == null ? '' : tags[i]).trim().toLowerCase();
      if (!ct) continue;
      for (j = 0; j < parts.length; j++) {
        if (ct === parts[j]) {
          return true;
        }
      }
    }
    return false;
  }

  function shouldBlockLoggedInWithoutTag() {
    return (
      resolveCustomerLoggedIn() &&
      guardConfig &&
      guardConfig.blockLoggedInWithoutApprovedTag === true &&
      !customerHasApprovedTag() &&
      !!redirectDestination()
    );
  }

  function loggedInBlockedAlertMessage() {
    var popupMsg = guardConfig && guardConfig.checkoutApprovalPopupMessage;
    if (popupMsg && String(popupMsg).trim()) {
      return String(popupMsg).trim();
    }
    var m = guardConfig && guardConfig.loggedInCheckoutBlockedMessage;
    if (m && String(m).trim()) {
      return String(m).trim();
    }
    return translateGuard(
      'checkout_approval_popup_message',
      translateGuard(
        'logged_in_checkout_blocked_message',
        'Your account must be approved before you can check out. Register or sign in to continue.',
      ),
    );
  }

  function checkoutApprovalPopupTitleText() {
    var t = guardConfig && guardConfig.checkoutApprovalPopupTitle;
    if (t && String(t).trim()) return String(t).trim();
    return translateGuard('checkout_approval_popup_title', 'Account approval required');
  }

  function checkoutApprovalPopupPendingMessageText() {
    var t = guardConfig && guardConfig.checkoutApprovalPopupPendingMessage;
    if (t && String(t).trim()) return String(t).trim();
    return translateGuard(
      'checkout_approval_popup_pending_message',
      'Your account is pending approval. You can check out once a merchant approves your registration.',
    );
  }

  function checkoutApprovalPopupRegisterLabelText() {
    var t = guardConfig && guardConfig.checkoutApprovalPopupRegisterLabel;
    if (t && String(t).trim()) return String(t).trim();
    return translateGuard('checkout_approval_popup_register_label', 'Register now');
  }

  function checkoutApprovalPopupSignInLabelText() {
    var t = guardConfig && guardConfig.checkoutApprovalPopupSignInLabel;
    if (t && String(t).trim()) return String(t).trim();
    return translateGuard('checkout_approval_popup_sign_in_label', 'Sign in');
  }

  function isCheckoutApprovalPopupEnabled() {
    if (guardConfig && guardConfig.showCheckoutApprovalPopup === false) {
      return false;
    }
    return true;
  }

  function customerIsPendingApproval() {
    if (!resolveCustomerLoggedIn()) return false;
    if (customerHasApprovedTag()) return false;
    var registration = resolveTrustedRegistrationState();
    if (registration === 'pending' || registration === 'processing') return true;
    if (registration === 'unregistered' || registration === 'rejected' || registration === 'revoked') {
      return false;
    }
    if (cfg && cfg.loggedInCustomerHasPendingRegistration === true) return true;
    var tags = effectiveCustomerTags();
    if (!Array.isArray(tags)) return false;
    var i;
    for (i = 0; i < tags.length; i++) {
      if (String(tags[i] == null ? '' : tags[i]).trim().toLowerCase() === 'status:pending') {
        return true;
      }
    }
    return false;
  }

  function resolveTrustedRegistrationState() {
    if (!resolveCustomerLoggedIn()) return 'unknown';
    if (guardRegisterVerificationFailed) return 'unknown';
    if (guardRegisterStateResolved) {
      if (guardRegisterExperienceState === 'registration_pending' || guardRegisterExperienceState === 'manual_review_required') return 'pending';
      if (guardRegisterExperienceState === 'approval_processing' || guardRegisterExperienceState === 'revocation_incomplete') return 'processing';
      if (guardRegisterExperienceState === 'rejected') return 'rejected';
      if (guardRegisterExperienceState === 'authenticated_unregistered') return 'unregistered';
      if (guardRegisterExperienceState === 'approved_wholesale' || guardRegisterExperienceState === 'approved_b2b_verified') return 'approved';
      return 'unknown';
    }
    var snap = null;
    try {
      snap = window.__APPROVEFY_CUSTOMER_STATUS__;
    } catch (eSnap) {
      snap = null;
    }
    var src = snap && snap.src != null ? String(snap.src).trim() : '';
    var st = snap && snap.st != null ? String(snap.st).trim() : '';
    if (src === 'approvefy' && st) {
      if (st === 'approved' && snap.ok === true) return 'approved';
      if (
        st === 'unregistered' ||
        st === 'pending' ||
        st === 'processing' ||
        st === 'rejected' ||
        st === 'revoked'
      ) {
        return st;
      }
      return 'unknown';
    }
    return 'unknown';
  }

  function resolveCheckoutModalKind() {
    if (!resolveCustomerLoggedIn()) return 'guest';
    if (customerHasApprovedTag()) return 'none';
    var registration = resolveTrustedRegistrationState();
    if (registration === 'approved') return 'unknown';
    if (registration === 'unregistered') return 'unregistered';
    if (registration === 'pending' || registration === 'processing') return 'pending';
    if (registration === 'rejected' || registration === 'revoked') return 'rejected';
    if (customerIsPendingApproval()) return 'pending';
    return 'unknown';
  }

  function checkoutModalCopy(kind) {
    if (kind === 'unregistered') {
      return {
        title: translateGuard('checkout_modal_registration_title', 'Registration required'),
        message: translateGuard(
          'checkout_modal_registration_message',
          'Complete your registration to request account approval.',
        ),
        primary: checkoutApprovalPopupRegisterLabelText(),
        secondary: '',
        action: 'register',
      };
    }
    if (kind === 'pending') {
      var pendingCustom = guardConfig && guardConfig.checkoutApprovalPopupPendingMessage;
      var pendingBuiltin =
        !pendingCustom ||
        String(pendingCustom).trim() ===
          'Your account is pending approval. You can check out once a merchant approves your registration.';
      return {
        title: translateGuard('checkout_modal_pending_title', 'Account approval pending'),
        message: pendingBuiltin
          ? translateGuard(
              'checkout_modal_pending_message',
              'Your application is being reviewed. You can place orders once your account is approved.',
            )
          : String(pendingCustom).trim(),
        primary: translateGuard('checkout_modal_view_application', 'View application'),
        secondary: '',
        action: 'status',
      };
    }
    if (kind === 'rejected') {
      return {
        title: translateGuard('checkout_modal_rejected_title', 'Account not approved'),
        message: translateGuard(
          'checkout_modal_rejected_message',
          'Your account is not approved for purchasing.',
        ),
        primary: translateGuard('checkout_modal_view_status', 'View account status'),
        secondary: '',
        action: 'status',
      };
    }
    if (kind === 'unknown') {
      return {
        title: translateGuard('checkout_modal_unknown_title', 'Account verification required'),
        message: translateGuard(
          'checkout_modal_unknown_message',
          'Check your account status to continue.',
        ),
        primary: translateGuard('checkout_modal_check_status', 'Check account status'),
        secondary: '',
        action: 'status',
      };
    }
    return {
      title: checkoutApprovalPopupTitleText(),
      message: loggedInBlockedAlertMessage(),
      primary: checkoutApprovalPopupRegisterLabelText(),
      secondary: checkoutApprovalPopupSignInLabelText(),
      action: 'guest',
    };
  }

  function checkoutGuardSettingOff() {
    return !!(
      guardConfig &&
      guardConfig.redirectGuestsFromCheckout !== true &&
      guardConfig.blockLoggedInWithoutApprovedTag !== true
    );
  }

  function persistCheckoutGuardSession() {
    if (!guardConfig) {
      return;
    }
    try {
      if (!window.sessionStorage) {
        return;
      }
      sessionStorage.setItem(
        'approvefy_checkout_guard',
        JSON.stringify({
          g: guardConfig.redirectGuestsFromCheckout === true,
          l: guardConfig.blockLoggedInWithoutApprovedTag === true,
          u: guardConfig.guestCheckoutRedirectUrl || '',
          m: guardConfig.loggedInCheckoutBlockedMessage || '',
          t: guardConfig.approvedTag || '',
        })
      );
    } catch (ePersist) {
      void ePersist;
    }
  }

  var PAYMENT_BUTTON_HOSTS =
    '[data-shopify="payment-button"], .shopify-payment-button, shopify-accelerated-checkout, shopify-buy-it-now-button, shopify-accelerated-checkout-button';

  function ensureBinGuardStyle() {
    if (document.getElementById('approvefy-bin-guard-style')) {
      return;
    }
    var style = document.createElement('style');
    style.id = 'approvefy-bin-guard-style';
    style.textContent =
      '[data-shopify="payment-button"],.shopify-payment-button,shopify-accelerated-checkout,shopify-buy-it-now-button,shopify-accelerated-checkout-button{position:relative!important}' +
      '.approvefy-bin-guard-cover{position:absolute;inset:0;z-index:2147483000;width:100%;height:100%;margin:0;padding:0;border:none;background:transparent;cursor:pointer;appearance:none;-webkit-appearance:none}';
    (document.head || document.documentElement).appendChild(style);
  }

  function onBinCoverClick(e) {
    if (window.__approvefyCheckoutGuardAllowNative || window.__approvefyCheckoutGuardDisabled) {
      return;
    }
    if (!shouldInterceptCheckout()) {
      return;
    }
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
    if (e.type === 'click' || e.type === 'pointerup') {
      handleCheckoutIntercept();
    }
  }

  function makeBinCover() {
    var cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'approvefy-bin-guard-cover';
    cover.setAttribute('aria-label', 'Buy it now');
    cover.addEventListener('pointerdown', onBinCoverClick, true);
    cover.addEventListener('pointerup', onBinCoverClick, true);
    cover.addEventListener('click', onBinCoverClick, true);
    return cover;
  }

  function coverBuyItNowButtons() {
    if (window.__approvefyCheckoutGuardAllowNative || window.__approvefyCheckoutGuardDisabled) {
      return;
    }
    if (!shouldInterceptCheckout()) {
      return;
    }
    if (!document.querySelectorAll) {
      return;
    }
    ensureBinGuardStyle();
    var hosts = document.querySelectorAll(PAYMENT_BUTTON_HOSTS);
    var i;
    var host;
    var box;
    var parent;
    var cover;
    for (i = 0; i < hosts.length; i++) {
      host = hosts[i];
      if (!host || host.nodeType !== 1) {
        continue;
      }
      if (host.classList && host.classList.contains('approvefy-bin-guard-cover')) {
        continue;
      }
      box = host.closest
        ? host.closest('[data-shopify="payment-button"], .shopify-payment-button')
        : null;
      if (box) {
        if (box.querySelector && box.querySelector('.approvefy-bin-guard-cover')) {
          continue;
        }
        try {
          box.appendChild(makeBinCover());
        } catch (eBox) {
          void eBox;
        }
        continue;
      }
      parent = host.parentNode;
      if (!parent) {
        continue;
      }
      if (
        host.nextElementSibling &&
        host.nextElementSibling.classList &&
        host.nextElementSibling.classList.contains('approvefy-bin-guard-cover')
      ) {
        continue;
      }
      cover = makeBinCover();
      cover.style.position = 'absolute';
      cover.style.top = host.offsetTop + 'px';
      cover.style.left = host.offsetLeft + 'px';
      cover.style.width = (host.offsetWidth || host.getBoundingClientRect().width) + 'px';
      cover.style.height = (host.offsetHeight || host.getBoundingClientRect().height) + 'px';
      try {
        var cs = window.getComputedStyle(parent);
        if (cs && cs.position === 'static') {
          parent.style.position = 'relative';
        }
      } catch (ePos) {
        parent.style.position = 'relative';
      }
      if (host.nextSibling) {
        parent.insertBefore(cover, host.nextSibling);
      } else {
        parent.appendChild(cover);
      }
    }
    ensureGuardDomObserver();
  }

  function syncCheckoutGuardRuntimeFromConfig() {
    if (!guardConfig) {
      return;
    }
    var allowNative = !shouldRedirectGuest() && !shouldBlockLoggedInWithoutTag();
    if (allowNative) {
      window.__approvefyCheckoutGuardAllowNative = true;
      window.__approvefyCheckoutGuardDisabled = checkoutGuardSettingOff();
      window.__APPROVEFY_CHECKOUT_GUARD_INJECTED__ = false;
      removeLeftoverBuyItNowCovers();
      return;
    }
    window.__approvefyCheckoutGuardAllowNative = false;
    window.__approvefyCheckoutGuardDisabled = false;
    coverBuyItNowButtons();
  }

  function shouldInterceptCheckout() {
    if (window.__approvefyCheckoutGuardAllowNative === true) {
      return false;
    }
    if (window.__approvefyCheckoutGuardDisabled === true) {
      return false;
    }
    if (guardConfig) {
      return shouldRedirectGuest() || shouldBlockLoggedInWithoutTag();
    }
    return window.__APPROVEFY_CHECKOUT_GUARD_INJECTED__ === true;
  }

  function checkoutInterceptLockActive() {
    return !!(
      window.__approvefyCheckoutInterceptInProgress ||
      document.getElementById(CHECKOUT_BLOCK_MODAL_ID)
    );
  }

  function shouldShowPopupBeforeRedirect() {
    if (!shouldInterceptCheckout()) {
      return false;
    }
    if (!redirectDestination()) {
      return false;
    }
    if (!isCheckoutApprovalPopupEnabled()) {
      return false;
    }
    return true;
  }

  function handleCheckoutIntercept() {
    if (!shouldInterceptCheckout()) {
      window.__approvefyCheckoutInterceptInProgress = false;
      return;
    }
    if (document.getElementById(CHECKOUT_BLOCK_MODAL_ID)) {
      return;
    }
    // Approved customers must never see the popup.
    if (resolveCustomerLoggedIn() && customerHasApprovedTag()) {
      window.__approvefyCheckoutInterceptInProgress = false;
      return;
    }
    var dest = redirectDestination();
    if (!dest) {
      return;
    }

    function showModalOrRedirect() {
      if (document.getElementById(CHECKOUT_BLOCK_MODAL_ID)) {
        return;
      }
      if (shouldShowPopupBeforeRedirect()) {
        showCheckoutApprovalPopup(dest);
        return;
      }
      window.__approvefyCheckoutInterceptInProgress = false;
      go(resolveCustomerLoggedIn() ? dest : withAuthTabQuery(dest, 'register'));
    }

    showModalOrRedirect();
  }
  window.__approvefyHandleCheckoutIntercept = handleCheckoutIntercept;

  function guardConfigReadyForFastIntercept() {
    if (!guardConfig) {
      return false;
    }
    if (guardNeedsCustomerTagsRefresh()) {
      return false;
    }
    if (blockCheckMayNeedCart() && !resolveCustomerLoggedIn() && cartCustomerIdCached === null) {
      return false;
    }
    return true;
  }

  /**
   * Links to the cart page, cart updates, or drawer "View cart" — must NOT trigger guest redirect.
   * (Checkout / Buy it now is handled separately.)
   */
  function isCartPageNavigationOnly(href) {
    if (!href || typeof href !== 'string') {
      return false;
    }
    var h = href.trim().toLowerCase();
    if (h.indexOf('javascript:') === 0 || h.indexOf('mailto:') === 0 || h.indexOf('tel:') === 0) {
      return false;
    }
    try {
      var u = new URL(href, window.location.origin);
      if (u.searchParams.get('checkout')) {
        return false;
      }
      var path = (u.pathname || '').replace(/\/+$/, '').toLowerCase();
      if (path.indexOf('/checkout') !== -1 || path.indexOf('/checkouts/') !== -1) {
        return false;
      }
      if (path.indexOf('/cart/add') !== -1) {
        return false;
      }
      if (path === '/cart' || path.lastIndexOf('/cart') === path.length - 5) {
        return true;
      }
      if (path.indexOf('/cart/change') !== -1 || path.indexOf('/cart/update') !== -1) {
        return true;
      }
    } catch (e) {
      return false;
    }
    return false;
  }

  function innermostLinkHref(event) {
    var t = event.target;
    if (!t || !t.closest) {
      return null;
    }
    var a = t.closest('a[href]');
    if (!a) {
      return null;
    }
    return a.getAttribute('href');
  }

  function hrefLooksLikeCheckout(href) {
    if (!href || typeof href !== 'string') {
      return false;
    }
    var h = href.trim().toLowerCase();
    if (h.indexOf('javascript:') === 0 || h.indexOf('mailto:') === 0 || h.indexOf('tel:') === 0) {
      return false;
    }
    try {
      var u = new URL(href, window.location.origin);
      var path = (u.pathname || '').toLowerCase();
      if (path.indexOf('/checkout') !== -1 || path.indexOf('/checkouts/') !== -1) {
        return true;
      }
      if (path.indexOf('/cart') !== -1) {
        if (u.searchParams.get('checkout')) {
          return true;
        }
        var rt = u.searchParams.get('return_to') || '';
        if (rt.toLowerCase().indexOf('checkout') !== -1) {
          return true;
        }
      }
      if (path.indexOf('/cart/add') !== -1) {
        if (u.searchParams.get('checkout')) {
          return true;
        }
      }
    } catch (e) {
      return false;
    }
    return false;
  }

  function returnToTargetsCheckout(form) {
    if (!form || !form.querySelector) {
      return false;
    }
    var rt = form.querySelector('input[name="return_to"], textarea[name="return_to"]');
    if (!rt || !rt.value) {
      return false;
    }
    return hrefLooksLikeCheckout(rt.value);
  }

  var BUY_IT_NOW_ANCESTOR_SELECTORS =
    '.shopify-payment-button, .shopify-payment-button__button, shopify-buy-it-now-button, shopify-accelerated-checkout, shopify-accelerated-checkout-button, [data-shopify="payment-button"], .dynamic-checkout__content, .additional-checkout-buttons';

  function isBuyItNowControl(el) {
    if (!el || el.nodeType !== 1) {
      return false;
    }
    if (isShopifyCheckoutCustomElement(el)) {
      return true;
    }
    if (isDynamicCheckoutNode(el)) {
      return true;
    }
    if (!el.closest) {
      return false;
    }
    return !!el.closest(BUY_IT_NOW_ANCESTOR_SELECTORS);
  }

  /**
   * Official Shopify `{% form 'localization' %}` — language / country / market switching.
   * Must never be treated as checkout (theme picker POSTs to /localization).
   */
  function isLocalizationOrMarketForm(form) {
    if (!form || form.nodeName !== 'FORM') {
      return false;
    }
    var actionAttr = String(form.getAttribute('action') || '').toLowerCase();
    if (actionAttr.indexOf('/localization') !== -1) {
      return true;
    }
    try {
      var actionProp = String(form.action || '').toLowerCase();
      if (actionProp.indexOf('/localization') !== -1) {
        return true;
      }
    } catch (eAct) {
      void eAct;
    }
    if (form.classList && form.classList.contains('localization-form')) {
      return true;
    }
    if (form.classList && form.classList.contains('shopify-localization-form')) {
      return true;
    }
    var formType = form.querySelector && form.querySelector('input[name="form_type"]');
    if (formType && String(formType.value || '').toLowerCase() === 'localization') {
      return true;
    }
    if (
      form.querySelector &&
      form.querySelector(
        'input[name="language_code"], select[name="language_code"], input[name="locale_code"], select[name="locale_code"], input[name="country_code"], select[name="country_code"]',
      )
    ) {
      // Localization fields alone are not enough if this is also a checkout cart form.
      if (!form.querySelector('[name="checkout"]') && !hrefLooksLikeCheckout(actionAttr)) {
        return true;
      }
    }
    return false;
  }

  /** True when this form submission would send the buyer toward checkout (Buy it now, cart checkout, etc.). */
  function formLeadsToCheckout(form) {
    if (!form || form.nodeName !== 'FORM') {
      return false;
    }
    if (isLocalizationOrMarketForm(form)) {
      return false;
    }
    if (form.closest && form.closest(BUY_IT_NOW_ANCESTOR_SELECTORS)) {
      return true;
    }
    var action = form.getAttribute('action') || form.action || '';
    if (hrefLooksLikeCheckout(action)) {
      return true;
    }
    if (form.querySelector('[name="checkout"]')) {
      return true;
    }
    if (returnToTargetsCheckout(form)) {
      return true;
    }
    var al = action.toLowerCase();
    if (al.indexOf('/cart/add') !== -1) {
      if (form.querySelector('input[name="checkout"], button[name="checkout"]')) {
        return true;
      }
      if (returnToTargetsCheckout(form)) {
        return true;
      }
    }
    return false;
  }

  function submissionLeadsToCheckout(form, submitter) {
    if (!form || form.nodeName !== 'FORM') {
      return false;
    }
    if (isLocalizationOrMarketForm(form)) {
      return false;
    }
    if (submitter && isBuyItNowControl(submitter)) {
      return true;
    }
    if (submitter && submitter.getAttribute && submitter.getAttribute('name') === 'checkout') {
      return true;
    }
    return formLeadsToCheckout(form);
  }

  /* Do not include shopify-accelerated-checkout-cart — it wraps the whole cart drawer ("View cart" lives inside). */
  var DYNAMIC_CHECKOUT_SELECTORS = [
    '.shopify-payment-button',
    '.shopify-payment-button__button',
    '.shopify-payment-button__more-options',
    'shopify-buy-it-now-button',
    'shopify-accelerated-checkout',
    'shopify-accelerated-checkout-button',
    '[data-shopify="payment-button"]',
    '[data-testid="Checkout-button"]',
    '.dynamic-checkout__content',
    '.additional-checkout-buttons',
  ].join(', ');

  function isShopifyCheckoutCustomElement(node) {
    if (!node || !node.nodeName) {
      return null;
    }
    var name = node.nodeName;
    if (
      name === 'SHOPIFY-BUY-IT-NOW-BUTTON' ||
      name === 'SHOPIFY-ACCELERATED-CHECKOUT' ||
      name === 'SHOPIFY-ACCELERATED-CHECKOUT-BUTTON' ||
      name === 'SHOPIFY-ACCELERATED-CHECKOUT-CART'
    ) {
      return node;
    }
    return null;
  }

  function isDynamicCheckoutNode(el) {
    if (!el) {
      return null;
    }
    var host = isShopifyCheckoutCustomElement(el);
    if (host) {
      return host;
    }
    if (!el.closest) {
      return null;
    }
    return el.closest(DYNAMIC_CHECKOUT_SELECTORS);
  }

  function eventHitsBuyItNowOrCheckout(event) {
    if (!event) {
      return false;
    }
    var nodes = composedPathNodes(event);
    var i;
    var node;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (!node || node.nodeType !== 1) {
        continue;
      }
      if (isShopifyCheckoutCustomElement(node) || isDynamicCheckoutNode(node) || isBuyItNowControl(node)) {
        return true;
      }
    }
    return false;
  }

  function findCheckoutIntent(event) {
    var cartNav = innermostLinkHref(event);
    if (cartNav && isCartPageNavigationOnly(cartNav)) {
      return null;
    }

    var nodes = composedPathNodes(event);
    var i;
    var node;
    var href;
    var a;
    var form;
    var dyn;

    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (!node || node.nodeType !== 1) {
        continue;
      }

      if (node.classList && node.classList.contains('approvefy-bin-guard-cover')) {
        return { kind: 'dynamic', el: node };
      }

      if (node.nodeName === 'A' && node.href) {
        href = node.getAttribute('href');
        if (hrefLooksLikeCheckout(href)) {
          return { kind: 'link', href: href };
        }
      }

      dyn = isShopifyCheckoutCustomElement(node) || isDynamicCheckoutNode(node);
      if (dyn) {
        return { kind: 'dynamic', el: dyn };
      }

      if (node.nodeName === 'FORM') {
        form = node;
        if (formLeadsToCheckout(form)) {
          return { kind: 'form', form: form };
        }
      }

      if ((node.nodeName === 'BUTTON' || node.nodeName === 'INPUT') && isBuyItNowControl(node)) {
        form = node.closest ? node.closest('form') : null;
        return { kind: 'dynamic', el: isDynamicCheckoutNode(node) || node, form: form };
      }

      if ((node.nodeName === 'BUTTON' || node.nodeName === 'INPUT') && node.getAttribute('name') === 'checkout') {
        form = node.closest('form');
        if (form && formLeadsToCheckout(form)) {
          return { kind: 'form', form: form };
        }
        return { kind: 'named-checkout', el: node };
      }
    }

    /* Fallback: single-target closest (non-shadow). Skip theme chrome unless this is Buy it now. */
    if (isStorefrontUiChromeClick(event)) {
      return null;
    }
    var t = event.target;
    if (!t || !t.closest) {
      return null;
    }
    a = t.closest('a[href]');
    if (a) {
      href = a.getAttribute('href');
      if (hrefLooksLikeCheckout(href)) {
        return { kind: 'link', href: href };
      }
    }
    dyn = isShopifyCheckoutCustomElement(t) || isDynamicCheckoutNode(t);
    if (dyn) {
      return { kind: 'dynamic', el: dyn };
    }
    form = t.closest('form');
    if (form && formLeadsToCheckout(form)) {
      return { kind: 'form', form: form };
    }
    return null;
  }

  function go(dest, replaceEntry) {
    var d = String(dest || '').trim();
    if (!d) return;
    var url;
    if (d.indexOf('http://') === 0 || d.indexOf('https://') === 0 || d.indexOf('//') === 0) {
      url = d.indexOf('//') === 0 ? 'https:' + d : d;
    } else {
      var root = '/';
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
          root = window.Shopify.routes.root;
        }
      } catch (eRoot) {
        void eRoot;
      }
      var path = d.indexOf('/') === 0 ? d : '/' + d;
      var base = String(root || '/');
      if (base.charAt(base.length - 1) !== '/') base += '/';
      url = base + path.replace(/^\//, '');
    }
    if (replaceEntry) {
      window.location.replace(url);
    } else {
      window.location.href = url;
    }
  }

  var CHECKOUT_BLOCK_MODAL_ID = 'approvefy-checkout-block-modal';

  function removeCheckoutBlockedModal() {
    var existing = document.getElementById(CHECKOUT_BLOCK_MODAL_ID);
    if (existing) {
      existing.remove();
    }
    if (document.body) {
      document.body.style.overflow = '';
    }
    document.removeEventListener('keydown', onCheckoutBlockedModalEscape, true);
    window.__approvefyCheckoutInterceptInProgress = false;
  }

  function onCheckoutBlockedModalEscape(ke) {
    if (ke.key === 'Escape') {
      ke.preventDefault();
      removeCheckoutBlockedModal();
    }
  }

  /**
   * Professional checkout approval popup (Theme App Extension only).
   * Register → merchant registration page. Sign in → official Shopify auth URL.
   * Does not enter wallet internals, payment iframes, or Shopify's native failure modal.
   * Native Cart & Checkout Validation remains the authoritative server-side protection.
   */
  function showCheckoutApprovalPopup(dest) {
    removeCheckoutBlockedModal();
    window.__approvefyCheckoutInterceptInProgress = true;
    if (!document.body) {
      window.__approvefyCheckoutInterceptInProgress = false;
      go(resolveCustomerLoggedIn() ? dest : withAuthTabQuery(dest, 'register'));
      return;
    }

    var kind = resolveCheckoutModalKind();
    if (kind === 'none') {
      window.__approvefyCheckoutInterceptInProgress = false;
      return;
    }
    var copy = checkoutModalCopy(kind);
    var message = copy.message;

    var overlay = document.createElement('div');
    overlay.id = CHECKOUT_BLOCK_MODAL_ID;
    overlay.className = 'approvefy-checkout-block-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'approvefy-checkout-block-title');
    overlay.setAttribute('aria-describedby', 'approvefy-checkout-block-message');
    overlay.setAttribute('data-approvefy-checkout-kind', kind);

    var panel = document.createElement('div');
    panel.className = 'approvefy-checkout-block-panel';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'approvefy-checkout-block-close';
    closeBtn.setAttribute(
      'aria-label',
      translateGuard('logged_in_checkout_close_label', 'Close'),
    );
    closeBtn.textContent = '\u00d7';

    var title = document.createElement('h2');
    title.id = 'approvefy-checkout-block-title';
    title.className = 'approvefy-checkout-block-title';
    title.textContent = copy.title;

    var msg = document.createElement('p');
    msg.id = 'approvefy-checkout-block-message';
    msg.className = 'approvefy-checkout-block-message';
    msg.textContent = message || '';

    var actions = document.createElement('div');
    actions.className =
      'approvefy-checkout-block-actions' +
      (copy.secondary ? '' : ' approvefy-checkout-block-actions--single');

    var registerBtn = document.createElement('button');
    registerBtn.type = 'button';
    registerBtn.className = 'approvefy-checkout-block-btn approvefy-checkout-block-btn-primary';
    registerBtn.textContent = copy.primary;
    registerBtn.setAttribute('data-approvefy-checkout-register', '1');

    var signInBtn = null;
    if (kind === 'guest' && copy.secondary) {
      signInBtn = document.createElement('button');
      signInBtn.type = 'button';
      signInBtn.className = 'approvefy-checkout-block-btn approvefy-checkout-block-btn-secondary';
      signInBtn.textContent = copy.secondary;
      signInBtn.setAttribute('data-approvefy-checkout-signin', '1');
      signInBtn.setAttribute('data-approvefy-intentional-login', '1');
    }

    function handleDismiss() {
      removeCheckoutBlockedModal();
    }

    function handleRegister() {
      removeCheckoutBlockedModal();
      if (copy.action === 'status') {
        go(dest);
        return;
      }
      go(withAuthTabQuery(dest, 'register'));
    }

    function handleSignIn() {
      removeCheckoutBlockedModal();
      go(withAuthTabQuery(dest || signInRedirectDestinationRaw(), 'login'));
    }

    closeBtn.addEventListener('click', handleDismiss);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) {
        handleDismiss();
      }
    });
    panel.addEventListener('click', function (ev) {
      ev.stopPropagation();
    });
    registerBtn.addEventListener('click', handleRegister);
    if (signInBtn) {
      signInBtn.addEventListener('click', handleSignIn);
      actions.appendChild(signInBtn);
    }
    actions.appendChild(registerBtn);

    panel.appendChild(closeBtn);
    panel.appendChild(title);
    panel.appendChild(msg);
    panel.appendChild(actions);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onCheckoutBlockedModalEscape, true);

    window.setTimeout(function () {
      try {
        registerBtn.focus();
      } catch (f) {
        void f;
      }
    }, 0);
  }

  function resumeCheckoutIntent(intent) {
    window.__approvefyBypassGuestCheckoutGuard = true;
    if (intent.kind === 'link' && intent.href) {
      window.location.href = intent.href;
      return;
    }
    if (intent.kind === 'form' && intent.form) {
      if (typeof intent.form.requestSubmit === 'function') {
        intent.form.requestSubmit();
      } else {
        intent.form.submit();
      }
      return;
    }
    if (intent.kind === 'dynamic' && intent.el && typeof intent.el.click === 'function') {
      intent.el.click();
      return;
    }
    if (intent.kind === 'named-checkout' && intent.el && typeof intent.el.click === 'function') {
      intent.el.click();
    }
  }

  function ensureLoggedInCustomerIdResolved() {
    var id = resolveLoggedInShopifyCustomerId();
    if (id) {
      syncLoggedInCustomerConfig(id);
      return Promise.resolve(id);
    }
    if (cfg.customerLoggedIn === true && cfg.shopifyLoggedInCustomerId) {
      return Promise.resolve(String(cfg.shopifyLoggedInCustomerId));
    }
    if (!blockCheckMayNeedCart()) {
      return Promise.resolve('');
    }
    return probeCartCustomerId();
  }

  function whenGuardReadyForIntercept() {
    if (guardConfigReadyForFastIntercept()) {
      return Promise.resolve(guardConfig);
    }
    return guardReady.then(function () {
      if (guardConfigReadyForFastIntercept()) {
        return guardConfig;
      }
      if (blockCheckMayNeedCart() && !resolveCustomerLoggedIn()) {
        return probeCartCustomerId().then(function (cartId) {
          if (cartId && guardNeedsCustomerTagsRefresh()) {
            return fetchGuardConfigFromNetwork();
          }
          return guardConfig;
        });
      }
      if (guardNeedsCustomerTagsRefresh()) {
        return fetchGuardConfigFromNetwork();
      }
      return guardConfig;
    });
  }

  function finishCheckoutIntercept(intent) {
    if (checkoutInterceptLockActive()) {
      return;
    }
    if (shouldInterceptCheckout()) {
      window.__approvefyCheckoutInterceptInProgress = true;
      window.__approvefyLastCheckoutIntercept = Date.now();
      handleCheckoutIntercept();
      return;
    }
    window.__approvefyCheckoutInterceptInProgress = false;
    resumeCheckoutIntent(intent);
  }

  function runCheckoutInterceptFlow(intent) {
    if (guardConfigReadyForFastIntercept()) {
      finishCheckoutIntercept(intent);
      return;
    }
    whenGuardReadyForIntercept().then(function () {
      finishCheckoutIntercept(intent);
    });
  }

  function blockGuestCheckoutPointerEarly(e) {
    if (window.__approvefyBypassGuestCheckoutGuard) {
      return;
    }
    if (isStorefrontUiChromeClick(e) && !eventHitsBuyItNowOrCheckout(e)) {
      return;
    }
    if (e && typeof e.button === 'number' && e.button !== 0) {
      return;
    }
    if (checkoutInterceptLockActive()) {
      return;
    }
    var intent = findCheckoutIntent(e);
    if (!intent) {
      return;
    }
    if (!guardConfigReadyForFastIntercept()) {
      return;
    }
    if (!shouldInterceptCheckout()) {
      return;
    }
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
  }

  function handleGuestCheckoutEvent(e) {
    if (isStorefrontUiChromeClick(e) && !eventHitsBuyItNowOrCheckout(e)) {
      return;
    }
    if (checkoutInterceptLockActive()) {
      if (findCheckoutIntent(e)) {
        e.preventDefault();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
        e.stopPropagation();
      }
      return;
    }
    if (e.type === 'click') {
      var last = window.__approvefyLastCheckoutIntercept;
      if (last && Date.now() - last < 600) {
        return;
      }
    }
    if (window.__approvefyBypassGuestCheckoutGuard) {
      window.__approvefyBypassGuestCheckoutGuard = false;
      return;
    }
    if (!shouldInterceptCheckout()) {
      return;
    }
    var intent = findCheckoutIntent(e);
    if (!intent) {
      return;
    }
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
    runCheckoutInterceptFlow(intent);
  }

  // Idempotent capture listeners — module guard prevents duplicate script evaluation.
  if (!window.__approvefyHeaderAccountListenersBound) {
    window.__approvefyHeaderAccountListenersBound = true;
    document.addEventListener('pointerdown', handleHeaderAccountIconClick, true);
    document.addEventListener('click', handleHeaderAccountIconClick, true);
  }
  document.addEventListener('pointerdown', blockGuestCheckoutPointerEarly, true);
  document.addEventListener('click', handleGuestCheckoutEvent, true);

  document.addEventListener(
    'submit',
    function (e) {
      var form = e.target;
      if (checkoutInterceptLockActive()) {
        if (form && form.nodeName === 'FORM' && submissionLeadsToCheckout(form, e.submitter || null)) {
          e.preventDefault();
          if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
          }
          e.stopPropagation();
        }
        return;
      }
      if (window.__approvefyBypassGuestCheckoutGuard) {
        window.__approvefyBypassGuestCheckoutGuard = false;
        return;
      }
      if (!form || form.nodeName !== 'FORM') {
        return;
      }
      var submitter = e.submitter || null;
      if (!submissionLeadsToCheckout(form, submitter)) {
        return;
      }
      if (!shouldInterceptCheckout()) {
        return;
      }
      e.preventDefault();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }
      e.stopPropagation();
      whenGuardReadyForIntercept().then(function () {
        if (checkoutInterceptLockActive()) {
          return;
        }
        if (shouldInterceptCheckout()) {
          window.__approvefyCheckoutInterceptInProgress = true;
          handleCheckoutIntercept();
        } else {
          window.__approvefyBypassGuestCheckoutGuard = true;
          if (typeof form.requestSubmit === 'function') {
            form.requestSubmit();
          } else {
            form.submit();
          }
        }
      });
    },
    true
  );

  /**
   * When "Block buyers without an approved customer tag" is on, customers who are not approved
   * (e.g. status:pending or status:denied) are redirected away from /account* so a login session
   * cannot use the account area until they have an approved tag. Uses the same guard settings as checkout.
   */
  function isAccountAreaPath() {
    var p = pathWithoutLocaleSegment(window.location.pathname || '/');
    if (p === '/account' || p.indexOf('/account/') === 0) {
      if (p.indexOf('/account/logout') === 0) {
        return false;
      }
      return true;
    }
    return false;
  }

  function accountBlockDestination() {
    var d = redirectDestination();
    if (d) {
      return d;
    }
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        return window.Shopify.routes.root;
      }
    } catch (e) {
      void 0;
    }
    return '/';
  }

  function hasPendingOrDeniedStatusTag() {
    var tags = effectiveCustomerTags();
    if (!Array.isArray(tags)) {
      return false;
    }
    var i;
    for (i = 0; i < tags.length; i++) {
      var t = String(tags[i] == null ? '' : tags[i])
        .trim()
        .toLowerCase();
      if (t === 'status:pending' || t === 'status:denied') {
        return true;
      }
    }
    return false;
  }

  function shouldRedirectUnapprovedFromAccount() {
    if (customerHasApprovedTag()) {
      return false;
    }
    if (!guardConfig) {
      return hasPendingOrDeniedStatusTag();
    }
    if (hasPendingOrDeniedStatusTag()) {
      return true;
    }
    return guardConfig.blockLoggedInWithoutApprovedTag === true;
  }

  function maybeRedirectUnapprovedFromAccount() {
    if (!resolveCustomerLoggedIn()) {
      return;
    }
    if (!isAccountAreaPath()) {
      return;
    }
    guardReady.then(function () {
      if (guardNeedsCustomerTagsRefresh()) {
        return fetchGuardConfigFromNetwork();
      }
      return guardConfig;
    }).then(function () {
      if (!shouldRedirectUnapprovedFromAccount()) {
        return;
      }
      var dest = accountBlockDestination();
      if (
        guardConfig &&
        guardConfig.blockLoggedInWithoutApprovedTag === true &&
        loggedInBlockedAlertMessage()
      ) {
        showCheckoutApprovalPopup(dest);
        return;
      }
      go(dest);
    });
  }

  function guestAccountEntryTab() {
    var p = pathWithoutLocaleSegment(window.location.pathname || '/');
    return /\/(?:account|customer_authentication)\/register(?:\/|$)/.test(p) ? 'register' : 'login';
  }

  function maybeRedirectGuestFromAccountEntry() {
    if (!cfg || resolveCustomerLoggedIn()) {
      return;
    }
    if (!pathIsCustomerAccountEntry(window.location.pathname)) {
      return;
    }
    function attemptRedirect() {
      if (!shouldRedirectSignInLinks()) {
        return;
      }
      var destNav = withAuthTabQuery(signInRedirectDestinationRaw(), guestAccountEntryTab());
      var destHref = localeAwareStorefrontPath(signInRedirectDestinationRaw());
      if (destNav && !isAlreadyOnRedirectDestination(destHref) && !isAlreadyOnRedirectDestination(destNav) && !isAlreadyOnRedirectDestination(signInRedirectDestinationRaw())) {
        // Replace: a history entry for the account page would make Back re-enter this redirect.
        go(destNav, true);
      }
    }
    if (guardConfig !== null) {
      attemptRedirect();
      return;
    }
    guardReady.then(attemptRedirect);
  }

  function runGuardIdle(fn) {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(fn);
    } else {
      fn();
    }
  }

  /** Previous builds overlaid Buy it now; strip leftovers so native checkout works when the setting is off. */
  function removeLeftoverBuyItNowCovers() {
    var covers = document.querySelectorAll('.approvefy-bin-guard-cover');
    var i;
    var wrap;
    var child;
    for (i = 0; i < covers.length; i++) {
      if (covers[i] && covers[i].parentNode) {
        covers[i].parentNode.removeChild(covers[i]);
      }
    }
    var wraps = document.querySelectorAll('[data-approvefy-bin-wrap="1"]');
    for (i = 0; i < wraps.length; i++) {
      wrap = wraps[i];
      if (!wrap || !wrap.parentNode) {
        continue;
      }
      while (wrap.firstChild) {
        child = wrap.firstChild;
        wrap.parentNode.insertBefore(child, wrap);
      }
      wrap.parentNode.removeChild(wrap);
    }
    var marked = document.querySelectorAll('[data-approvefy-bin-cover="1"]');
    for (i = 0; i < marked.length; i++) {
      marked[i].removeAttribute('data-approvefy-bin-cover');
      marked[i].classList.remove('approvefy-bin-guard-parent');
    }
  }

  function runInitialGuardTasks() {
    runGuardIdle(function () {
      removeCheckoutBlockedModal();
      ensureShopifyAccountModalHidden();
      if (guardConfig !== null) {
        syncHeaderAccountIconRedirectState();
        bindHeaderShopifyAccountRedirects();
        startHeaderAccountHrefObserver();
      } else {
        guardReady.then(function () {
          syncHeaderAccountIconRedirectState();
          bindHeaderShopifyAccountRedirects();
          startHeaderAccountHrefObserver();
        });
      }
      maybeRedirectGuestFromAccountEntry();
      maybeRedirectUnapprovedFromAccount();
      maybeLeaveDisabledRegistrationPage();
      maybeCompletePendingPostLogin();
      syncApprovefyRegisterLinks();
      if (shouldInterceptCheckout()) {
        coverBuyItNowButtons();
      } else {
        removeLeftoverBuyItNowCovers();
      }
      if (window.__approvefyPendingCheckoutIntercept) {
        window.__approvefyPendingCheckoutIntercept = false;
        handleCheckoutIntercept();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runInitialGuardTasks, { once: true });
  } else {
    runInitialGuardTasks();
  }

  window.addEventListener('pageshow', function (ev) {
    if (!ev || ev.persisted !== true) {
      return;
    }
    if (resolveCustomerLoggedIn()) {
      guardRegisterStateResolved = false;
      guardRegisterVerificationFailed = false;
      guardRegisterExperienceState = '';
      guardReady = fetchGuardConfigFromNetwork();
      return;
    }
    guardRegisterExperienceState = 'guest';
    guardRegisterStateResolved = true;
    guardRegisterVerificationFailed = false;
    syncApprovefyRegisterLinks();
  });
})();

