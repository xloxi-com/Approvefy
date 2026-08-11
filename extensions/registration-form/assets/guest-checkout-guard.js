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
  function isUnsafeRegistrationRedirectUrl(raw) {
    var t = (raw && String(raw).trim()) || '';
    if (!t) return true;
    var lower = t.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('data:') === 0 || lower.indexOf('vbscript:') === 0) return true;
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

  function resolveCustomerLoggedIn() {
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
    };
  }
  var guardTranslations = null;
  function guardLocaleParam() {
    var loc = (document.documentElement.lang || '').toLowerCase().split('-')[0];
    if (!loc) {
      var pathMatch = (window.location.pathname || '').match(/^\/([a-z]{2})(?:-[a-z]{2})?(\/|$)/);
      loc = pathMatch ? pathMatch[1].toLowerCase() : '';
    }
    if (!loc) loc = 'en';
    return loc;
  }
  function translateGuard(key, fallback) {
    if (!guardTranslations || typeof guardTranslations !== 'object') return fallback;
    var v = guardTranslations[key];
    if (v != null && String(v).trim() !== '') return String(v).trim();
    return fallback;
  }
  function applyGuardConfig(data) {
    guardTranslations = (data && data.translations) || null;
    var cas = data && data.customerApprovalSettings;
    if (cas && typeof cas === 'object') {
      guardConfig = cas;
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
    schedulePatchHeaderAccountIconHrefs();
    bindHeaderShopifyAccountRedirects();
    prewarmCartCustomerProbe();
    return guardConfig;
  }

  function buildGuardConfigUrl() {
    return (
      '/apps/customer-approval/config?shop=' +
      encodeURIComponent(shop) +
      '&locale=' +
      encodeURIComponent(guardLocaleParam()) +
      guardCustomerShopifyIdParam() +
      guardCustomerEmailParam() +
      '&guardOnly=1'
    );
  }

  function fetchGuardConfigFromNetwork() {
    var fetchOpts = {
      credentials: 'same-origin',
      cache: 'no-store',
    };
    return fetch(buildGuardConfigUrl(), fetchOpts)
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        return applyGuardConfig(data);
      })
      .catch(function () {
        if (!guardConfig && liquidGuard && typeof liquidGuard === 'object') {
          guardConfig = {
            redirectGuestsFromCheckout: liquidGuard.redirectGuestsFromCheckout === true,
            blockLoggedInWithoutApprovedTag: liquidGuard.blockLoggedInWithoutApprovedTag === true,
            guestCheckoutRedirectUrl: liquidGuard.guestCheckoutRedirectUrl || '',
            loggedInCheckoutBlockedMessage: liquidGuard.loggedInCheckoutBlockedMessage || '',
            approvedTag: liquidGuard.approvedTag || '',
            redirectSignInLinksToFormPage: liquidGuard.redirectSignInLinksToFormPage === true,
          };
        }
        return guardConfig;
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

  function signInRedirectDestination() {
    var dest = redirectDestination();
    if (dest) {
      return dest;
    }
    if (guardConfig && guardConfig.guestCheckoutRedirectUrl) {
      var configured = String(guardConfig.guestCheckoutRedirectUrl).trim();
      if (configured && !isUnsafeRegistrationRedirectUrl(configured)) {
        return configured;
      }
    }
    return registrationPageFallback();
  }

  function signInRedirectEnabledInSettings() {
    if (guardConfig && guardConfig.redirectSignInLinksToFormPage === false) {
      return false;
    }
    return true;
  }

  function shouldRedirectSignInLinks() {
    if (resolveCustomerLoggedIn()) {
      return false;
    }
    if (!signInRedirectEnabledInSettings()) {
      return false;
    }
    return !!signInRedirectDestination();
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

  function isDedicatedRegistrationPagePath(cas) {
    var current = normalizeComparePathForRegistration(window.location.pathname);
    if (/\/pages\/customer-registration\/?$/i.test(current)) {
      return true;
    }
    var candidates = ['/pages/customer-registration'];
    if (cfg && cfg.registrationPagePath) {
      candidates.push(cfg.registrationPagePath);
    }
    if (cas && cas.registrationPagePath) {
      candidates.push(cas.registrationPagePath);
    }
    var i;
    for (i = 0; i < candidates.length; i++) {
      if (normalizeComparePathForRegistration(candidates[i]) === current) {
        return true;
      }
    }
    return false;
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

  function maybeLeaveDisabledRegistrationPage() {
    if (!isDedicatedRegistrationPagePath(null)) {
      return;
    }
    guardReady.then(function (cas) {
      if (cas && cas.redirectSignInLinksToFormPage === true) {
        return;
      }
      var home = storefrontHomeHref();
      if (normalizeComparePathForRegistration(window.location.pathname) === normalizeComparePathForRegistration(home)) {
        return;
      }
      window.location.replace(home);
    });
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
    var href = link.getAttribute('href') || link.href || '';
    if (!hrefMatchesRoutesAccountUrl(href)) {
      return null;
    }
    return link;
  }

  function isHeaderRoutesAccountUrlTarget(el, event) {
    if (!el) {
      return false;
    }
    if (el.closest && isInsideApprovefyAuthTabs(el)) {
      return false;
    }
    var accountHost = findShopifyAccountHostInComposedPath(event);
    if (accountHost) {
      return true;
    }
    if (isShopifyAccountElement(el) && isInsideThemeHeader(el)) {
      return true;
    }
    if (el.closest) {
      var shopifyAccountHost = el.closest('shopify-account');
      if (shopifyAccountHost && isInsideThemeHeader(shopifyAccountHost)) {
        return true;
      }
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
    return !!findHeaderAccountLink(el);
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
    return !resolveCustomerLoggedIn();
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
      return false;
    }
    return signInRedirectEnabledInSettings();
  }

  function ensureShopifyAccountModalHidden() {
    if (!signInRedirectEnabledInSettings() || resolveCustomerLoggedIn()) {
      var existing = document.getElementById('approvefy-hide-shopify-account-ui');
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      return;
    }
    if (document.getElementById('approvefy-hide-shopify-account-ui')) {
      return;
    }
    var style = document.createElement('style');
    style.id = 'approvefy-hide-shopify-account-ui';
    style.textContent =
      'shopify-account-modal,shopify-account-dialog,shopify-account-popover,[data-shopify-account-modal],shopify-account-sheet,shopify-account-drawer{display:none!important;visibility:hidden!important;pointer-events:none!important;opacity:0!important}';
    document.head.appendChild(style);
  }

  function dismissShopifyAccountModalIfOpen() {
    var nodes = document.querySelectorAll(
      'shopify-account-modal, shopify-account-dialog, shopify-account-popover, shopify-account-sheet, shopify-account-drawer, [data-shopify-account-modal]'
    );
    var i;
    for (i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!node) {
        continue;
      }
      if (typeof node.close === 'function') {
        try {
          node.close();
        } catch (closeErr) {
          void closeErr;
        }
      }
      node.removeAttribute('open');
      node.setAttribute('aria-hidden', 'true');
      node.style.display = 'none';
    }
  }

  function redirectHeaderAccountIcon(e) {
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    e.stopPropagation();
    dismissShopifyAccountModalIfOpen();
    var dest = signInRedirectDestination();
    if (!dest || isAlreadyOnRedirectDestination(dest)) {
      return;
    }
    go(dest);
  }

  function handleBoundShopifyAccountActivate(e) {
    if (window.__approvefyBypassGuestCheckoutGuard) {
      return;
    }
    if (resolveCustomerLoggedIn()) {
      return;
    }
    if (!signInRedirectEnabledInSettings()) {
      return;
    }
    redirectHeaderAccountIcon(e);
  }

  function bindHeaderShopifyAccountRedirects() {
    if (resolveCustomerLoggedIn()) {
      return;
    }
    var nodes = document.querySelectorAll('shopify-account');
    var i;
    var node;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (!node || !isInsideThemeHeader(node)) {
        continue;
      }
      if (node.getAttribute('data-approvefy-shopify-account-bound') === '1') {
        continue;
      }
      node.setAttribute('data-approvefy-shopify-account-bound', '1');
      node.addEventListener('pointerdown', handleBoundShopifyAccountActivate, true);
      node.addEventListener('click', handleBoundShopifyAccountActivate, true);
    }
  }

  function patchHeaderAccountIconHrefs() {
    if (!shouldRedirectSignInLinks()) {
      return;
    }
    var dest = signInRedirectDestination();
    if (!dest) {
      return;
    }
    var links = document.querySelectorAll('a[href]');
    var i;
    var link;
    var href;
    for (i = 0; i < links.length; i++) {
      link = links[i];
      if (!link || !isInsideThemeHeader(link)) {
        continue;
      }
      if (isHeaderLogoOrHomeNavigationTarget(link)) {
        continue;
      }
      href = link.getAttribute('href') || link.href || '';
      if (!hrefMatchesRoutesAccountUrl(href)) {
        continue;
      }
      if (link.getAttribute('data-approvefy-account-href-patched') === dest) {
        continue;
      }
      link.setAttribute('data-approvefy-account-href-original', href);
      link.setAttribute('data-approvefy-account-href-patched', dest);
      link.setAttribute('href', dest);
    }
    bindHeaderShopifyAccountRedirects();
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

  var headerAccountHrefObserverStarted = false;
  function startHeaderAccountHrefObserver() {
    if (headerAccountHrefObserverStarted || typeof MutationObserver !== 'function') {
      return;
    }
    headerAccountHrefObserverStarted = true;
    var observer = new MutationObserver(function () {
      if (!shouldRedirectSignInLinks()) {
        return;
      }
      schedulePatchHeaderAccountIconHrefs();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function handleHeaderAccountIconClick(e) {
    if (window.__approvefyBypassGuestCheckoutGuard) {
      return;
    }
    if (isBenignHeaderNavigationClick(e)) {
      return;
    }
    var intent = findHeaderAccountIconClick(e);
    if (!intent) {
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
    var m = guardConfig && guardConfig.loggedInCheckoutBlockedMessage;
    if (m && String(m).trim()) {
      return String(m).trim();
    }
    return translateGuard(
      'logged_in_checkout_blocked_message',
      'Please complete the registration form after your order.'
    );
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
  var binCoverObserver = null;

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
    if (!binCoverObserver && typeof MutationObserver === 'function') {
      binCoverObserver = new MutationObserver(function () {
        coverBuyItNowButtons();
      });
      binCoverObserver.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
      });
    }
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
    var dest = redirectDestination();
    if (!dest) {
      return;
    }

    function showModalOrRedirect() {
      if (document.getElementById(CHECKOUT_BLOCK_MODAL_ID)) {
        return;
      }
      if (shouldShowPopupBeforeRedirect()) {
        showCheckoutBlockedModal(loggedInBlockedAlertMessage(), dest);
        return;
      }
      window.__approvefyCheckoutInterceptInProgress = false;
      go(dest);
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

  /** True when this form submission would send the buyer toward checkout (Buy it now, cart checkout, etc.). */
  function formLeadsToCheckout(form) {
    if (!form || form.nodeName !== 'FORM') {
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

  function go(dest) {
    var d = String(dest || '').trim();
    if (!d) return;
    if (d.indexOf('http://') === 0 || d.indexOf('https://') === 0 || d.indexOf('//') === 0) {
      window.location.href = d.indexOf('//') === 0 ? 'https:' + d : d;
      return;
    }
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
    window.location.href = base + path.replace(/^\//, '');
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
   * In-page modal (styles in guest-checkout-guard.css). Continue → redirect; close / backdrop / Esc → dismiss only.
   */
  function showCheckoutBlockedModal(message, dest) {
    removeCheckoutBlockedModal();
    window.__approvefyCheckoutInterceptInProgress = true;
    if (!document.body) {
      window.__approvefyCheckoutInterceptInProgress = false;
      go(dest);
      return;
    }

    var overlay = document.createElement('div');
    overlay.id = CHECKOUT_BLOCK_MODAL_ID;
    overlay.className = 'approvefy-checkout-block-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'approvefy-checkout-block-title');

    var panel = document.createElement('div');
    panel.className = 'approvefy-checkout-block-panel';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'approvefy-checkout-block-close';
    closeBtn.setAttribute(
      'aria-label',
      translateGuard('logged_in_checkout_close_label', 'Close')
    );
    closeBtn.textContent = '\u00d7';

    var title = document.createElement('h2');
    title.id = 'approvefy-checkout-block-title';
    title.className = 'approvefy-checkout-block-title';
    title.textContent = translateGuard('logged_in_checkout_modal_title', 'Before you continue');

    var msg = document.createElement('p');
    msg.className = 'approvefy-checkout-block-message';
    msg.textContent = message || '';

    var actions = document.createElement('div');
    actions.className = 'approvefy-checkout-block-actions';

    var primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'approvefy-checkout-block-btn approvefy-checkout-block-btn-primary';
    primary.textContent = translateGuard('logged_in_checkout_continue', 'Continue');

    function handleContinue() {
      removeCheckoutBlockedModal();
      go(dest);
    }

    function handleDismiss() {
      removeCheckoutBlockedModal();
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
    primary.addEventListener('click', handleContinue);

    actions.appendChild(primary);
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
        primary.focus();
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

  document.addEventListener('pointerdown', handleHeaderAccountIconClick, true);
  document.addEventListener('click', handleHeaderAccountIconClick, true);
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
  function pathWithoutLocale(pathname) {
    var p = pathname || '/';
    var m = p.toLowerCase().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(\/.*|$)/);
    if (m && m[1] && m[1].length <= 6) {
      return m[2] && m[2].length > 0 ? m[2] : '/';
    }
    return p;
  }

  function isAccountAreaPath() {
    var p = pathWithoutLocale(window.location.pathname || '/').toLowerCase();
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
        showCheckoutBlockedModal(loggedInBlockedAlertMessage(), dest);
        return;
      }
      go(dest);
    });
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
      var dest = signInRedirectDestination();
      if (dest && !isAlreadyOnRedirectDestination(dest)) {
        window.location.replace(dest);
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

  function removeLegacyAccountDrawerBlocker() {
    var legacyStyle = document.getElementById('approvefy-block-shopify-account-drawer');
    if (legacyStyle && legacyStyle.parentNode) {
      legacyStyle.parentNode.removeChild(legacyStyle);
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
      removeLegacyAccountDrawerBlocker();
      ensureShopifyAccountModalHidden();
      dismissShopifyAccountModalIfOpen();
      if (guardConfig !== null) {
        patchHeaderAccountIconHrefs();
        bindHeaderShopifyAccountRedirects();
        startHeaderAccountHrefObserver();
      } else {
        guardReady.then(function () {
          patchHeaderAccountIconHrefs();
          bindHeaderShopifyAccountRedirects();
          startHeaderAccountHrefObserver();
        });
      }
      maybeRedirectGuestFromAccountEntry();
      maybeRedirectUnapprovedFromAccount();
      maybeLeaveDisabledRegistrationPage();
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
})();
