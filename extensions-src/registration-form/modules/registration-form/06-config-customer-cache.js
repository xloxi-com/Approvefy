  const shop = window.Shopify?.shop || (cfg.shop || '');
  var shopCountryCode = (cfg.shopCountryCode || 'US');

  function resolveLoggedInShopifyCustomerIdForConfig() {
    if (
      cfg.shopifyLoggedInCustomerId != null &&
      String(cfg.shopifyLoggedInCustomerId).trim() !== ''
    ) {
      return String(cfg.shopifyLoggedInCustomerId).trim();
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
    return '';
  }

  var resolvedLoggedInCustomerId = resolveLoggedInShopifyCustomerIdForConfig();
  if (resolvedLoggedInCustomerId) {
    cfg.customerLoggedIn = true;
    cfg.shopifyLoggedInCustomerId = resolvedLoggedInCustomerId;
    window.__REGISTRATION_FORM_CONFIG__ = cfg;
  }

  // Config caching: short TTL so Appearance / form saves show on storefront immediately after refresh.
  var loggedInCustIdForCache = resolvedLoggedInCustomerId || '0';
  var CACHE_SCHEMA_VERSION = 'v21';
  var CONFIG_CACHE_KEY = function () {
    return 'customer_approval_config_' + [CACHE_SCHEMA_VERSION, shop, readEmbedFormId() || '', locale, loggedInCustIdForCache].join('_');
  };
  var CONFIG_CACHE_TTL_MS = 15 * 1000; // 15s — instant paint, then network reconcile picks up admin saves
  try {
    var customerScopeKey = 'approvefy_customer_scope_' + shop;
    var previousCustomerScope = window.sessionStorage ? sessionStorage.getItem(customerScopeKey) : null;
    if (previousCustomerScope && previousCustomerScope !== String(loggedInCustIdForCache)) {
      clearStoredApprovalConfigCache();
    }
    if (window.sessionStorage) sessionStorage.setItem(customerScopeKey, String(loggedInCustIdForCache));
  } catch (eScope) {
    void eScope;
  }

  function parseCachedConfigPayload(raw) {
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.ts && (Date.now() - parsed.ts) > CONFIG_CACHE_TTL_MS) return null;
    if (!parsed.data || typeof parsed.data !== 'object') return null;
    return parsed.data;
  }

  function readCachedConfig() {
    try {
      if (!window.sessionStorage) return null;
      var fromSession = parseCachedConfigPayload(sessionStorage.getItem(CONFIG_CACHE_KEY()));
      if (!fromSession) return null;
      var cas = fromSession.customerApprovalSettings;
      if (cas && typeof cas === 'object' && cas.blockLoggedInWithoutApprovedTag === true) {
        var storedRev = sessionStorage.getItem('approvefy_settings_revision_' + shop);
        var cachedRev =
          fromSession.settingsUpdatedAt && String(fromSession.settingsUpdatedAt).trim()
            ? String(fromSession.settingsUpdatedAt).trim()
            : '';
        if (storedRev && cachedRev && storedRev !== cachedRev) return null;
      }
      return fromSession;
    } catch (e) {
      return null;
    }
  }

  function writeCachedConfig(cfg) {
    try {
      var payload = { ts: Date.now(), data: cfg };
      var json = JSON.stringify(payload);
      if (window.sessionStorage) sessionStorage.setItem(CONFIG_CACHE_KEY(), json);
    } catch (e) {
      // ignore quota / privacy mode
    }
  }

  function clearStoredApprovalConfigCache() {
    try {
      if (window.sessionStorage) sessionStorage.removeItem(CONFIG_CACHE_KEY());
    } catch (eClr) {
      void eClr;
    }
  }

  // Config URL must match inline prefetch in registration-form-embed.liquid when locale/formId/customer id align.
  var customerShopifyIdParam = resolvedLoggedInCustomerId
    ? '&customerShopifyId=' + encodeURIComponent(resolvedLoggedInCustomerId)
    : '';
  var customerEmailParam =
    resolvedLoggedInCustomerId && cfg.customerEmail && String(cfg.customerEmail).trim() !== ''
      ? '&customerEmail=' + encodeURIComponent(String(cfg.customerEmail).trim())
      : '';
  function buildApprovefyConfigUrl(localeCode, cacheBust) {
    return (
      approvefyAppProxyUrl('config', '?shop=') +
      encodeURIComponent(shop) +
      '&locale=' +
      encodeURIComponent(localeCode || locale) +
      buildFormIdParam() +
      themeEditorPreviewParam +
      customerShopifyIdParam +
      customerEmailParam +
      (cacheBust ? '&_t=' + Date.now() : '')
    );
  }
  var configUrl = buildApprovefyConfigUrl(locale, false);

  // Module-level cache for the config fetch.
  //
  // The actual network request fires once per page during initial parse — either by the
  // inline preload in registration-form-embed.liquid (which sets `__approvefyConfigPromise`
  // before this script loads) or by the fallback `fetch()` below. Either way the resolved
  // promise is shared with every later caller via `window.__approvefyConfigPromise` and the
  // local `configPromise`, so opening and closing the form repeatedly on the same page does
  // NOT cause a refetch. Locale changes + visibility refresh rebuild the promise.
  var configPromise;
  var configPromiseFormId = readEmbedFormId();
  /** Only the primary block publishes the page-level prefetch pair read by the embed and checkout guard. */
  function publishPageConfigPromise(url, promise) {
    if (!isPrimaryInstance) return;
    if (url) window.__approvefyConfigPrefetchUrl = url;
    window.__approvefyConfigPromise = promise;
  }
  function wireConfigPromise(p, expectedLocale, requestId) {
    return p.then(function (cfg) {
      if (requestId != null && requestId !== localeConfigRequestId) {
        return cfg;
      }
      if (
        expectedLocale &&
        cfg &&
        typeof cfg === 'object' &&
        cfg.locale != null &&
        normalizeStorefrontLocalePrimary(cfg.locale) &&
        normalizeStorefrontLocalePrimary(cfg.locale) !== expectedLocale
      ) {
        // Out-of-order / stale locale payload — do not cache as current.
        return cfg;
      }
      if (requestId == null || requestId === localeConfigRequestId) {
        writeCachedConfig(cfg);
      }
      return cfg;
    });
  }
  function rebuildConfigPromise(opts) {
    var bust = !!(opts && opts.cacheBust);
    var expectedLocale = locale;
    var requestId = ++localeConfigRequestId;
    configPromiseFormId = readEmbedFormId();
    var nextUrl = buildApprovefyConfigUrl(expectedLocale, bust);
    configUrl = buildApprovefyConfigUrl(expectedLocale, false);
    var abortSignal = nextConfigAbortSignal();
    var nextPromise = wireConfigPromise(
      fetchConfigWithTimeout(
        nextUrl,
        abortSignal
          ? { credentials: 'same-origin', cache: 'no-store', signal: abortSignal }
          : { credentials: 'same-origin', cache: 'no-store' },
        CONFIG_FETCH_TIMEOUT_MS
      ),
      expectedLocale,
      requestId
    );
    publishPageConfigPromise(nextUrl, nextPromise);
    configPromise = nextPromise;
    return nextPromise;
  }
  function approvefyConfigUrlWithoutFormId(url) {
    var raw = String(url || '');
    var q = raw.indexOf('?');
    if (q === -1) return raw;
    var path = raw.slice(0, q);
    var parts = raw.slice(q + 1).split('&');
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i] || parts[i].indexOf('formId=') === 0) continue;
      kept.push(parts[i]);
    }
    return kept.length ? path + '?' + kept.join('&') : path;
  }
  function approvefyConfigMatchesSelectedForm(payload, selectedFormId) {
    if (!selectedFormId) return true;
    if (!payload || typeof payload !== 'object') return false;
    var got =
      payload.id != null && String(payload.id).trim() !== ''
        ? payload.id
        : payload.formId;
    return String(got || '') === String(selectedFormId);
  }
  function fetchSelectedFormConfig() {
    return fetchConfigWithTimeout(
      configUrl,
      { cache: 'no-store', credentials: 'same-origin' },
      CONFIG_FETCH_TIMEOUT_MS
    );
  }
  var seededConfig = readCachedConfig();
  var prefetchUrl = window.__approvefyConfigPrefetchUrl || '';
  var prefetchHadCustomerId =
    prefetchUrl && String(prefetchUrl).indexOf('customerShopifyId=') !== -1;
  var prefetchCustomerOk = !resolvedLoggedInCustomerId || prefetchHadCustomerId;
  var canReusePrefetch =
    prefetchUrl === configUrl &&
    window.__approvefyConfigPromise &&
    prefetchCustomerOk;
  // App embed boot can start /config before the section block publishes its Form ID.
  // Reuse that in-flight payload when it is the selected form; otherwise keep Form ID isolation.
  var canReusePrefetchForSelectedForm =
    !canReusePrefetch &&
    window.__approvefyConfigPromise &&
    prefetchCustomerOk &&
    prefetchUrl &&
    configUrl &&
    approvefyConfigUrlWithoutFormId(prefetchUrl) === approvefyConfigUrlWithoutFormId(configUrl);
  if (canReusePrefetch) {
    configPromise = wireConfigPromise(
      withConfigTimeout(window.__approvefyConfigPromise.then(approvefyCloneConfig), CONFIG_FETCH_TIMEOUT_MS),
      locale,
      null
    );
    publishPageConfigPromise(null, configPromise);
  } else if (seededConfig && !cfg.customerLoggedIn) {
    configPromise = wireConfigPromise(Promise.resolve(seededConfig), locale, null);
    publishPageConfigPromise(configUrl, configPromise);
  } else if (canReusePrefetchForSelectedForm) {
    var selectedFormIdForPrefetch = readEmbedFormId();
    configPromise = wireConfigPromise(
      withConfigTimeout(
        window.__approvefyConfigPromise
          .then(approvefyCloneConfig)
          .then(function (prefetched) {
            if (approvefyConfigMatchesSelectedForm(prefetched, selectedFormIdForPrefetch)) {
              return prefetched;
            }
            return fetchSelectedFormConfig();
          })
          .catch(function () {
            return fetchSelectedFormConfig();
          }),
        CONFIG_FETCH_TIMEOUT_MS
      ),
      locale,
      null
    );
    publishPageConfigPromise(configUrl, configPromise);
  } else {
    configPromise = wireConfigPromise(
      fetchSelectedFormConfig(),
      locale,
      null
    );
    publishPageConfigPromise(configUrl, configPromise);
  }

  function fetchFreshConfig() {
    clearStoredApprovalConfigCache();
    return rebuildConfigPromise({ cacheBust: true });
  }

  function fetchLatestConfigFromNetwork() {
    var expectedLocale = locale;
    var requestId = localeConfigRequestId;
    return fetchConfigWithTimeout(
      buildApprovefyConfigUrl(expectedLocale, true),
      { cache: 'no-store', credentials: 'same-origin' },
      CONFIG_FETCH_TIMEOUT_MS,
    )
      .then(function (cfg) {
        if (requestId !== localeConfigRequestId) return null;
        if (!cfg || typeof cfg !== 'object') return null;
        if (
          cfg.locale &&
          normalizeStorefrontLocalePrimary(cfg.locale) &&
          normalizeStorefrontLocalePrimary(cfg.locale) !== expectedLocale
        ) {
          return null;
        }
        writeCachedConfig(cfg);
        return cfg;
      })
      .catch(function () {
        return null;
      });
  }

  function remountAndInit() {
    var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
    if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
    approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
    return init(shop);
  }

  function reconcileCachedConfigWithNetwork(cachedConfig, initSeq) {
    // Fingerprint before init() normalizes `cachedConfig` in place; comparing the normalized object
    // never matches the raw network payload and re-renders + refetches in an endless loop.
    var cachedFingerprint = configStructureFingerprint(cachedConfig);
    fetchLatestConfigFromNetwork().then(function (latestConfig) {
      try {
        if (initSeq !== approvefyInitSeq) return;
        if (!latestConfig || typeof latestConfig !== 'object') return;
        var latestFingerprint = configStructureFingerprint(latestConfig);
        if (cachedFingerprint === latestFingerprint) return;
        if (isRegistrationFormDirty()) return;
        configPromise = wireConfigPromise(Promise.resolve(latestConfig), locale, null);
        publishPageConfigPromise(null, configPromise);
        remountAndInit();
      } catch (bgErr) {
        void bgErr;
      }
    });
  }

