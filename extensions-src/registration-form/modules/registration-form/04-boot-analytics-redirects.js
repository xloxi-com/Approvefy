  function bootApprovefyRegistrationRuntime(instanceRoot, instanceSuffix, isPrimaryInstance) {
    var approvefyInstance = approvefyCreateInstanceContext(instanceRoot || null);
    // Shadows the global for this closure: lookups stay inside this block (see approvefyCreateInstanceContext).
    var document = approvefyInstance.document;
    var approvefyInstanceGlobals = {};
    try {
      var jsFallback = document.querySelector('[data-approvefy-eligibility-fallback]');
      if (jsFallback) jsFallback.setAttribute('hidden', 'hidden');
      var jsLoading = document.querySelector('[data-approvefy-awaiting-eligibility="1"] [data-approvefy-eligibility-loading]');
      if (jsLoading) jsLoading.removeAttribute('hidden');
    } catch (eHideFallback) {
      /* ignore */
    }

    /* Stabilize layout before form paint (locale change / refresh scrollbar jump). */
    try {
      if (document.documentElement && document.documentElement.style) {
        document.documentElement.style.scrollbarGutter = 'stable';
      }
    } catch (eGutter) {
      void eGutter;
    }

  /** Same rules as app/lib/safe-registration-redirect.ts */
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

  var isShopifyDesignMode = isShopifyDesignModeEarly;

  /**
   * Phase 13F.2 — Consent-aware ephemeral form session analytics.
   * In-memory session only (reload = new session). No cookies / localStorage.
   * Never blocks registration. Skips designMode / theme editor.
   */
  function approvefyAnalyticsProcessingAllowed() {
    try {
      var cp = window.Shopify && window.Shopify.customerPrivacy;
      if (!cp || typeof cp.analyticsProcessingAllowed !== 'function') {
        return false;
      }
      return cp.analyticsProcessingAllowed() === true;
    } catch (ePriv) {
      void ePriv;
      return false;
    }
  }

  function approvefyCreateAnalyticsSessionKey() {
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, function (b) { return (b & 0xff).toString(16).padStart(2, '0'); }).join('');
      }
    } catch (eKey) {
      void eKey;
    }
    var fallback = '';
    for (var j = 0; j < 32; j++) fallback += Math.floor(Math.random() * 16).toString(16);
    return fallback;
  }

  function approvefyPostAnalyticsEvent(payload) {
    try {
      if (isShopifyDesignMode()) return;
      if (!approvefyAnalyticsProcessingAllowed()) return;
      var shop = (window.Shopify && window.Shopify.shop) || '';
      if (!shop || !payload || !payload.formId || !payload.sessionKey || !payload.event) return;
      var body = JSON.stringify({
        formId: String(payload.formId),
        event: String(payload.event),
        sessionKey: String(payload.sessionKey),
        clientTs: Date.now(),
      });
      var url = approvefyAppProxyUrl('analytics-session', '?shop=' + encodeURIComponent(shop));
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          var blob = new Blob([body], { type: 'application/json' });
          if (navigator.sendBeacon(url, blob)) return;
        } catch (beaconErr) {
          void beaconErr;
        }
      }
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true,
        credentials: 'same-origin',
      }).catch(function () {});
    } catch (errPost) {
      void errPost;
    }
  }

  function initApprovefyAnalyticsTracking(formEl, formConfig) {
    try {
      if (!formEl || isShopifyDesignMode()) return null;
      if (formEl.getAttribute('data-approvefy-analytics') === '1') {
        return formEl._approvefyAnalyticsSessionKey || null;
      }
      var formId =
        (formConfig && formConfig.id && String(formConfig.id).trim()) ||
        (typeof readEmbedFormId === 'function' ? String(readEmbedFormId() || '').trim() : '') ||
        '';
      if (!formId) return null;

      var sessionKey = approvefyCreateAnalyticsSessionKey();
      formEl._approvefyAnalyticsSessionKey = sessionKey;
      formEl.setAttribute('data-approvefy-analytics', '1');

      var state = {
        formId: formId,
        sessionKey: sessionKey,
        viewedSent: false,
        startedSent: false,
      };

      var sendViewIfAllowed = function () {
        if (state.viewedSent) return;
        if (!approvefyAnalyticsProcessingAllowed()) return;
        state.viewedSent = true;
        approvefyPostAnalyticsEvent({
          formId: state.formId,
          sessionKey: state.sessionKey,
          event: 'form_view',
        });
      };

      var sendStartIfAllowed = function () {
        if (state.startedSent) return;
        if (!approvefyAnalyticsProcessingAllowed()) return;
        state.startedSent = true;
        if (!state.viewedSent) {
          state.viewedSent = true;
          approvefyPostAnalyticsEvent({
            formId: state.formId,
            sessionKey: state.sessionKey,
            event: 'form_view',
          });
        }
        approvefyPostAnalyticsEvent({
          formId: state.formId,
          sessionKey: state.sessionKey,
          event: 'form_start',
        });
      };

      var onMeaningfulStart = function (ev) {
        try {
          var t = ev && ev.target;
          if (!t || !formEl.contains(t)) return;
          var tag = (t.tagName || '').toLowerCase();
          if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return;
          var typ = (t.getAttribute('type') || '').toLowerCase();
          if (typ === 'hidden' || typ === 'submit' || typ === 'button' || typ === 'file') return;
          if (t.name === 'website' || t.getAttribute('data-approvefy-honeypot') === '1') return;
          sendStartIfAllowed();
        } catch (eStart) {
          void eStart;
        }
      };

      sendViewIfAllowed();
      approvefyInstance.listenRenderDocument('visitorConsentCollected', function () {
        if (approvefyAnalyticsProcessingAllowed()) sendViewIfAllowed();
      });
      formEl.addEventListener('input', onMeaningfulStart, true);
      formEl.addEventListener('change', onMeaningfulStart, true);
      return sessionKey;
    } catch (errInit) {
      void errInit;
      return null;
    }
  }

  /**
   * Official storefront locale signals (Markets / localization form):
   * 1) URL prefix (/en/, /fr/, /de/, /pt-BR/)
   * 2) window.Shopify.locale when present
   * 3) document.documentElement.lang
   * Primary subtag only (matches api.config / Approvefy language packs).
   */
