(function () {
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

  /** Phase 06: Safe relative return_to validator (blocks external/encoded/loop redirects). */
  function sanitizeApprovefyReturnTo(raw, fallback) {
    var fb = typeof fallback === 'string' && fallback.startsWith('/') ? fallback : '/';
    if (typeof raw !== 'string') return fb;
    var trimmed = raw.trim();
    if (!trimmed || trimmed.length > 2048) return fb;
    for (var i = 0; i < trimmed.length; i++) {
      var code = trimmed.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return fb;
    }
    if (trimmed.indexOf('\\') !== -1) return fb;
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fb;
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
      if (c.indexOf('\\') !== -1 || c.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(c) || c.indexOf('..') !== -1) {
        return fb;
      }
    }
    try {
      var u = new URL(trimmed, 'https://storefront.approvefy.invalid');
      if (u.origin !== 'https://storefront.approvefy.invalid') return fb;
      if (!u.pathname.startsWith('/') || u.pathname.startsWith('//')) return fb;
      if (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:account\/(?:login|logout|authorize|refresh|recover)|customer_authentication(?:\/.*)?)(?:\/|$)/i.test(u.pathname)) {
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

  function extractApprovefyLocalePrefix(pathname) {
    if (typeof pathname !== 'string') return '';
    var m = pathname.trim().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
    return m ? m[1].toLowerCase() : '';
  }

  function currentApprovefyLocalePrefix() {
    var fromPath = extractApprovefyLocalePrefix(window.location.pathname || '/');
    if (fromPath) return fromPath;
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        return extractApprovefyLocalePrefix(String(window.Shopify.routes.root));
      }
    } catch (eRoot) {
      void eRoot;
    }
    return '';
  }

  /**
   * Official return_to stays unprefixed (Shopify sign-in docs). Strips accidental
   * /en|/fr prefixes so market web presences that 404 on /fr/pages/… still work.
   */
  function stripApprovefyLocalePrefix(relativePath, fallback) {
    var safe = sanitizeApprovefyReturnTo(relativePath, fallback || '/');
    var locale = extractApprovefyLocalePrefix(safe);
    if (!locale) return safe;
    var rest = safe.slice(locale.length) || '/';
    return rest.charAt(0) === '/' ? rest : '/' + rest;
  }

  // eslint-disable-next-line no-unused-vars -- kept for storefront locale helper contracts
  function withApprovefyLocalePrefix(relativePath, fallback) {
    return stripApprovefyLocalePrefix(relativePath, fallback);
  }

  function markApprovefyPendingPostLogin(returnToPath) {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.setItem(
        'approvefy_pending_post_login',
        JSON.stringify({ path: returnToPath, ts: Date.now() }),
      );
    } catch (eMark) {
      void eMark;
    }
  }

  function clearApprovefyPendingPostLogin() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.removeItem('approvefy_pending_post_login');
    } catch (eClear) {
      void eClear;
    }
  }

  function isApprovefyValidEmailSyntax(raw) {
    if (typeof raw !== 'string') return false;
    var email = raw.trim();
    if (!email || email.length > 254 || email.indexOf('..') !== -1) return false;
    if (/[\s\r\n\t\0<>()[\]\\,;:]/.test(email)) return false;
    var parts = email.split('@');
    if (parts.length !== 2) return false;
    if (!parts[0] || parts[0].length > 64 || !parts[1] || parts[1].length > 253) return false;
    if (parts[1].indexOf('.') === -1 || parts[1].startsWith('.') || parts[1].endsWith('.')) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }

  /**
   * Shopify first-sign-in form redirect uses an absolute https `return_to` on a store/Shopify
   * domain. Keep it for after submit; never use it as the login return_to destination.
   * @see https://shopify.dev/docs/storefronts/themes/sign-in
   */
  function readShopifyFirstSignInContinueUrl() {
    try {
      var raw = String(new URLSearchParams(window.location.search || '').get('return_to') || '').trim();
      if (!raw) return null;
      if (!(raw.indexOf('https://') === 0 || raw.indexOf('http://') === 0)) return null;
      var u = new URL(raw);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      var host = String(u.hostname || '').toLowerCase();
      var storeHost = String(window.location.hostname || '').toLowerCase();
      var allowed =
        host === storeHost ||
        host === 'shopify.com' ||
        host === 'www.shopify.com' ||
        /\.shopify\.com$/i.test(host) ||
        /\.myshopify\.com$/i.test(host);
      if (!allowed) return null;
      return u.toString();
    } catch (eFirstRt) {
      return null;
    }
  }

  function buildApprovefyShopifyLoginHref(opts) {
    var version = String((opts && opts.accountVersion) || 'unknown').toLowerCase();
    var localePrefix =
      opts && typeof opts.localePrefix === 'string' && /^\/[a-z]{2}(?:-[a-z]{2})?$/i.test(opts.localePrefix.trim())
        ? opts.localePrefix.trim().toLowerCase()
        : currentApprovefyLocalePrefix();
    // return_to: bare relative path only (official Shopify docs). Login route may keep locale.
    var safeReturnTo = stripApprovefyLocalePrefix(
      sanitizeApprovefyReturnTo(opts && opts.returnTo, '/'),
      '/',
    );
    var cleanEmail = isApprovefyValidEmailSyntax(opts && opts.email) ? String(opts.email).trim() : '';

    if (version === 'classic') {
      var rawClassic = String((opts && opts.accountLoginUrl) || '').trim();
      var classicBase =
        rawClassic && rawClassic.startsWith('/') && !rawClassic.startsWith('//')
          ? rawClassic.split(/[?#]/)[0]
          : localePrefix + '/account/login';
      var cp = new URLSearchParams();
      cp.set('return_to', safeReturnTo);
      return classicBase + '?' + cp.toString();
    }

    var basePath = localePrefix + '/customer_authentication/login';
    var params = new URLSearchParams();
    var rawSf = String((opts && opts.storefrontLoginUrl) || '').trim();
    if (rawSf && rawSf.startsWith('/') && !rawSf.startsWith('//')) {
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
    params.set('return_to', safeReturnTo);
    if (cleanEmail) {
      params.set('login_hint', cleanEmail);
    }
    return basePath + '?' + params.toString();
  }

  function bindApprovefyAuthTabsAndLogin(rootEl, authOpts) {
    if (!rootEl || rootEl.getAttribute('data-approvefy-auth-tabs-bound') === '1') return;
    rootEl.setAttribute('data-approvefy-auth-tabs-bound', '1');

    var tabButtons = Array.prototype.slice.call(rootEl.querySelectorAll('[role="tab"][data-approvefy-tab]'));
    var loginPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-login');
    var registerPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-register');

    function activateTab(tabName, moveFocus) {
      tabButtons.forEach(function (btn) {
        var isActive = btn.getAttribute('data-approvefy-tab') === tabName;
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        btn.setAttribute('tabindex', isActive ? '0' : '-1');
        btn.classList.toggle('approvefy-auth-tab--active', isActive);
        if (isActive && moveFocus && typeof btn.focus === 'function') {
          btn.focus();
        }
      });
      if (loginPanel) loginPanel.hidden = tabName !== 'login';
      if (registerPanel) registerPanel.hidden = tabName !== 'register';
    }

    tabButtons.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        activateTab(btn.getAttribute('data-approvefy-tab'), false);
      });
      btn.addEventListener('keydown', function (e) {
        if (!tabButtons.length) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          var nextIdx = idx;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabButtons.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabButtons.length - 1;
          activateTab(tabButtons[nextIdx].getAttribute('data-approvefy-tab'), true);
        }
      });
    });

    var otpForm = approvefyFindScopedId(rootEl, 'approvefy-otp-login-form');
    if (otpForm) {
      var emailInput = approvefyFindScopedId(otpForm, 'approvefy-login-email');
      var errBox = approvefyFindScopedId(otpForm, 'approvefy-login-error');
      var submitBtn = otpForm.querySelector('button[type="submit"]');
      var setEmailError = function (msg) {
        if (errBox) {
          errBox.textContent = msg;
          errBox.hidden = !msg;
        }
        if (!emailInput) return;
        if (msg) emailInput.setAttribute('aria-invalid', 'true');
        else emailInput.removeAttribute('aria-invalid');
        var field = emailInput.closest && emailInput.closest('.custom-form-field');
        if (field) field.classList.toggle('has-field-error', !!msg);
      };
      var setBusy = function (busy) {
        if (!submitBtn) return;
        submitBtn.disabled = busy;
        var spinner = submitBtn.querySelector('.custom-btn-spinner');
        if (busy) {
          submitBtn.setAttribute('aria-busy', 'true');
          if (!spinner) submitBtn.insertAdjacentHTML('afterbegin', '<span class="custom-btn-spinner" aria-hidden="true"></span>');
        } else {
          submitBtn.removeAttribute('aria-busy');
          if (spinner) spinner.remove();
        }
      };
      if (emailInput) {
        emailInput.addEventListener('input', function () {
          if (errBox && !errBox.hidden) setEmailError('');
        });
      }
      otpForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (submitBtn && submitBtn.disabled) return;
        var rawEmail = emailInput ? String(emailInput.value || '').trim() : '';
        if (!isApprovefyValidEmailSyntax(rawEmail)) {
          setEmailError(
            (authOpts && typeof authOpts.getInvalidEmailMessage === 'function'
              ? authOpts.getInvalidEmailMessage()
              : '') || 'Please enter a valid email address.'
          );
          if (emailInput && typeof emailInput.focus === 'function') emailInput.focus();
          return;
        }
        setEmailError('');
        if (submitBtn && typeof authOpts.listenWindow === 'function') {
          setBusy(true);
          authOpts.listenWindow('pageshow', function () { setBusy(false); }, { once: true });
        }
        var targetUrl = buildApprovefyShopifyLoginHref({
          accountVersion: authOpts.accountVersion,
          email: rawEmail,
          returnTo: authOpts.returnTo,
          storefrontLoginUrl: authOpts.storefrontLoginUrl,
          accountLoginUrl: authOpts.accountLoginUrl,
          localePrefix: authOpts.localePrefix,
        });
        try {
          var pendingRt = new URL(targetUrl, window.location.origin).searchParams.get('return_to');
          if (pendingRt) markApprovefyPendingPostLogin(pendingRt);
        } catch (ePending) {
          if (authOpts.returnTo) markApprovefyPendingPostLogin(authOpts.returnTo);
          void ePending;
        }
        window.__approvefyBypassGuestCheckoutGuard = true;
        if (typeof authOpts.onNavigate === 'function') {
          authOpts.onNavigate(targetUrl);
        } else {
          window.location.assign(targetUrl);
        }
      });
    }
  }

  /** True when Approvefy should run: register route, Registration Form block, or theme editor on registration page. */
  function isShopifyDesignModeEarly() {
    try {
      return !!(typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode);
    } catch (eDesignEarly) {
      void eDesignEarly;
      return false;
    }
  }

  function isCustomerRegistrationPathEarly() {
    var path = stripApprovefyLocalePrefix(String(window.location.pathname || '/').split('?')[0]).replace(/\/+$/, '') || '/';
    return /\/pages\/customer-registration\/?$/i.test(path);
  }

  function hasApprovefyMountOrRegisterPage() {
    if (window.location.pathname.indexOf('/account/register') !== -1) return true;
    if (document.querySelector('[data-approvefy-registration-block]')) return true;
    if (isShopifyDesignModeEarly() && isCustomerRegistrationPathEarly()) return true;
    return false;
  }

  /*
   * Multi-instance runtime: every Registration Form block gets its own runtime closure whose
   * `document` is scoped to the block, so selectors, state, listeners and config never cross
   * blocks. Only page-wide resources (prefetch, i18n/upload scripts, history hook) are shared.
   */
  function approvefyCssAttrValue(value) {
    return String(value).replace(/["\\]/g, '\\$&');
  }
  function approvefyFindScopedId(root, id) {
    if (!root || !id) return null;
    if (root.id === id) return root;
    var v = approvefyCssAttrValue(id);
    var exact = /^[A-Za-z][\w-]*$/.test(id) ? '#' + id : '[id="' + v + '"]';
    return root.querySelector(exact) || root.querySelector('[data-approvefy-scoped-id="' + v + '"]');
  }
  var APPROVEFY_ID_REF_ATTRS = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls'];
  /** Renames ids that also exist outside `root`; the original id stays in data-approvefy-scoped-id. */
  function approvefyDedupeInstanceIds(root, suffix) {
    if (!root || !root.querySelectorAll || !suffix) return 0;
    var renamed = {};
    var count = 0;
    var nodes = root.querySelectorAll('[id]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var id = el.id;
      if (!id) continue;
      var same = document.querySelectorAll('[id="' + approvefyCssAttrValue(id) + '"]');
      var clash = false;
      for (var j = 0; j < same.length; j++) {
        if (same[j] !== el && !root.contains(same[j])) {
          clash = true;
          break;
        }
      }
      if (!clash) continue;
      if (!el.hasAttribute('data-approvefy-scoped-id')) el.setAttribute('data-approvefy-scoped-id', id);
      // Suffix before a trailing "-error" so `zone.id + '-error'` lookups keep resolving.
      var next = id.replace(/(-error)?$/, '--' + suffix + '$1');
      el.id = next;
      renamed[id] = next;
      count++;
    }
    if (!count) return 0;
    APPROVEFY_ID_REF_ATTRS.forEach(function (attr) {
      root.querySelectorAll('[' + attr + ']').forEach(function (ref) {
        var parts = String(ref.getAttribute(attr) || '').split(/\s+/);
        var changed = false;
        for (var k = 0; k < parts.length; k++) {
          if (renamed[parts[k]]) {
            parts[k] = renamed[parts[k]];
            changed = true;
          }
        }
        if (changed) ref.setAttribute(attr, parts.join(' '));
      });
    });
    return count;
  }

  var APPROVEFY_PAGE_LEVEL_IDS = {
    MainContent: true,
    'customer-approval-theme-style': true,
    'customer-approval-google-font': true,
  };
  // Theme landmarks, injected scripts and dropdown panels ported to <body> live outside the block.
  var APPROVEFY_PAGE_LEVEL_SELECTOR =
    /^(?:#MainContent|main\b|\[role="main"\]|script\b|cart-drawer|\.custom-(?:country-)?select-(?:list|trigger)\.open|\.approvefy-anchored-open|\.approvefy-dropdown-ported)/;

  function approvefyCreateInstanceContext(root) {
    var realDoc = window.document;
    var cleanups = [];
    var renderCleanups = [];
    function listen(target, type, fn, opts, bucket) {
      target.addEventListener(type, fn, opts);
      (bucket || cleanups).push(function () {
        target.removeEventListener(type, fn, opts);
      });
    }
    var ctx = {
      root: root,
      cleanups: cleanups,
      renderCleanups: renderCleanups,
      document: realDoc,
      listenWindow: function (type, fn, opts) {
        listen(window, type, fn, opts, cleanups);
      },
      listenRenderDocument: function (type, fn, opts) {
        listen(realDoc, type, fn, opts, renderCleanups);
      },
      listenRenderWindow: function (type, fn, opts) {
        listen(window, type, fn, opts, renderCleanups);
      },
      addRenderCleanup: function (fn) {
        if (typeof fn === 'function') renderCleanups.push(fn);
      },
      resetRenderListeners: function () {
        renderCleanups.splice(0).forEach(function (cleanup) {
          try {
            cleanup();
          } catch (eRenderClean) {
            void eRenderClean;
          }
        });
      },
    };
    if (!root || typeof Proxy !== 'function') return ctx;
    var overrides = {
      querySelector: function (sel) {
        if (root.matches(sel)) return root;
        var hit = root.querySelector(sel);
        if (!hit && APPROVEFY_PAGE_LEVEL_SELECTOR.test(sel)) hit = realDoc.querySelector(sel);
        return hit;
      },
      querySelectorAll: function (sel) {
        if (APPROVEFY_PAGE_LEVEL_SELECTOR.test(sel)) return realDoc.querySelectorAll(sel);
        var list = Array.prototype.slice.call(root.querySelectorAll(sel));
        if (root.matches(sel)) list.unshift(root);
        return list;
      },
      getElementById: function (id) {
        if (APPROVEFY_PAGE_LEVEL_IDS[id] === true) return realDoc.getElementById(id);
        return approvefyFindScopedId(root, id);
      },
      addEventListener: function (type, fn, opts) {
        listen(realDoc, type, fn, opts);
      },
      removeEventListener: function (type, fn, opts) {
        realDoc.removeEventListener(type, fn, opts);
      },
    };
    ctx.document = new Proxy(realDoc, {
      get: function (target, prop) {
        if (Object.prototype.hasOwnProperty.call(overrides, prop)) return overrides[prop];
        var value = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
      set: function (target, prop, value) {
        target[prop] = value;
        return true;
      },
    });
    return ctx;
  }

  /** In-flight /config requests shared by exact URL (shop, locale, form, customer); cache-bust ignored. */
  var approvefyConfigInflight = {};
  function approvefyConfigInflightKey(url) {
    return String(url || '').replace(/&_t=\d+/, '');
  }
  function approvefyCloneConfig(data) {
    if (!data || typeof data !== 'object') return data;
    try {
      return JSON.parse(JSON.stringify(data));
    } catch (eClone) {
      void eClone;
      return data;
    }
  }

  var approvefyScriptLoads = {};
  function approvefyLoadScriptOnce(url) {
    if (!approvefyScriptLoads[url]) {
      approvefyScriptLoads[url] = new Promise(function (resolve) {
        var script = document.createElement('script');
        script.src = url;
        script.defer = true;
        script.onload = function () {
          resolve(true);
        };
        script.onerror = function () {
          delete approvefyScriptLoads[url];
          resolve(false);
        };
        (document.head || document.documentElement).appendChild(script);
      });
    }
    return approvefyScriptLoads[url];
  }

  var approvefyHistoryListeners = [];
  var approvefyHistoryWrapped = false;
  function approvefyOnHistoryChange(fn) {
    if (!approvefyHistoryWrapped) {
      approvefyHistoryWrapped = true;
      try {
        var wrapHistory = function (methodName) {
          var original = history[methodName];
          if (typeof original !== 'function') return;
          history[methodName] = function () {
            var result = original.apply(this, arguments);
            approvefyHistoryListeners.slice().forEach(function (listener) {
              try {
                listener();
              } catch (eHist) {
                void eHist;
              }
            });
            return result;
          };
        };
        wrapHistory('pushState');
        wrapHistory('replaceState');
      } catch (eHistWrap) {
        void eHistWrap;
      }
    }
    approvefyHistoryListeners.push(fn);
    return function () {
      var idx = approvefyHistoryListeners.indexOf(fn);
      if (idx !== -1) approvefyHistoryListeners.splice(idx, 1);
    };
  }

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

  function isShopifyDesignMode() {
    try {
      return !!(typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode);
    } catch (eDesign) {
      void eDesign;
      return false;
    }
  }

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
        var hex = '';
        for (var i = 0; i < bytes.length; i++) {
          hex += (bytes[i] & 0xff).toString(16).padStart(2, '0');
        }
        return hex;
      }
    } catch (eKey) {
      void eKey;
    }
    var fallback = '';
    for (var j = 0; j < 32; j++) {
      fallback += Math.floor(Math.random() * 16).toString(16);
    }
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
  function normalizeStorefrontLocalePrimary(raw) {
    var code = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/_/g, '-');
    if (!code) return '';
    var primary = code.split('-')[0] || '';
    return /^[a-z]{2}$/.test(primary) ? primary : '';
  }
  function detectStorefrontLocale() {
    try {
      var pathMatch = window.location.pathname.match(
        /^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i
      );
      if (pathMatch) {
        var fromPath = normalizeStorefrontLocalePrimary(pathMatch[1]);
        if (fromPath) return fromPath;
      }
    } catch (ePath) {
      void ePath;
    }
    try {
      var shopifyLocale = window.Shopify && window.Shopify.locale;
      if (typeof shopifyLocale === 'string') {
        var fromShopify = normalizeStorefrontLocalePrimary(shopifyLocale);
        if (fromShopify) return fromShopify;
      } else if (shopifyLocale && typeof shopifyLocale === 'object') {
        var active =
          shopifyLocale.active ||
          shopifyLocale.iso_code ||
          shopifyLocale.isoCode ||
          shopifyLocale.language;
        var fromObj = normalizeStorefrontLocalePrimary(active);
        if (fromObj) return fromObj;
      }
    } catch (eShopifyLoc) {
      void eShopifyLoc;
    }
    try {
      var fromHtml = normalizeStorefrontLocalePrimary(document.documentElement.lang);
      if (fromHtml) return fromHtml;
    } catch (eHtml) {
      void eHtml;
    }
    return 'en';
  }
  var locale = detectStorefrontLocale();
  var localeConfigRequestId = 0;

  function readRegistrationFormConfig() {
    return window.__REGISTRATION_FORM_CONFIG__ || {};
  }
  function readEmbedFormId() {
    // The block this runtime mounts owns the selection; the page global is last-block-wins.
    var block = document.querySelector('[data-approvefy-registration-block]');
    if (block && block.hasAttribute('data-approvefy-form-id-setting')) {
      return String(block.getAttribute('data-approvefy-form-id-setting') || '').trim();
    }
    var id = readRegistrationFormConfig().embedFormId;
    return typeof id === 'string' ? id.trim() : '';
  }
  function buildFormIdParam() {
    var id = readEmbedFormId();
    return id ? '&formId=' + encodeURIComponent(id) : '';
  }
  var cfg = readRegistrationFormConfig();
  var themeEditorPreviewParam =
    (typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode) ? '&themeEditorPreview=1' : '';
  var CONFIG_FETCH_TIMEOUT_MS = 12000;

  var approvefyConfigAbort = null;
  function nextConfigAbortSignal() {
    try {
      if (approvefyConfigAbort) approvefyConfigAbort.abort();
    } catch (eAbortPrev) {
      void eAbortPrev;
    }
    approvefyConfigAbort = typeof AbortController === 'function' ? new AbortController() : null;
    return approvefyConfigAbort ? approvefyConfigAbort.signal : undefined;
  }
  function fetchConfigWithTimeout(url, fetchOpts, timeoutMs) {
    var opts = fetchOpts || {};
    var signal = opts.signal;
    var key = approvefyConfigInflightKey(url);
    var shared = approvefyConfigInflight[key];
    if (!shared) {
      // The shared request never takes a caller's AbortSignal: aborting one block must not cancel another's.
      shared = fetchConfigNetworkWithTimeout(
        url,
        { cache: opts.cache || 'no-store', credentials: opts.credentials || 'same-origin' },
        timeoutMs
      );
      approvefyConfigInflight[key] = shared;
      var release = function () {
        if (approvefyConfigInflight[key] === shared) delete approvefyConfigInflight[key];
      };
      shared.then(release, release);
    }
    var own = shared.then(approvefyCloneConfig);
    if (!signal) return own;
    return new Promise(function (resolve, reject) {
      function onAbort() {
        var abortErr = new Error('Approvefy config request aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      }
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      own.then(
        function (data) {
          signal.removeEventListener('abort', onAbort);
          resolve(data);
        },
        function (err) {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  }
  function fetchConfigNetworkWithTimeout(url, fetchOpts, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('Approvefy config timed out after ' + ms + 'ms'));
      }, ms);
      fetch(url, fetchOpts || { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (!r.ok) {
            reject(new Error('Approvefy config failed (HTTP ' + r.status + '). Check App proxy URL / deploy.'));
            return;
          }
          resolve(r);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        });
    }).then(function (r) {
      return r.json();
    });
  }

  function withConfigTimeout(promise, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    var timer = 0;
    return Promise.race([
      promise,
      new Promise(function (_resolve, reject) {
        timer = setTimeout(function () {
          reject(new Error('Approvefy config timed out after ' + ms + 'ms'));
        }, ms);
      }),
    ]).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  // Backend translations (from Settings) - set after config fetch. When set, these override fallbacks.
  var backendTranslations = null;
  // Custom CSS coming from app backend Appearance tab
  var backendCustomCss = '';
  /* Classic Customer Accounts only — updated when api.config customerAuth loads. Fail closed. */
  var collectRegistrationPasswordFlag = false;

  // Map frontend t() keys to backend translation keys (snake_case)
  var UI_KEY_TO_BACKEND = {
    previous: 'step_previous',
    next: 'step_next',
    stepOf: 'step_label',
    of: 'step_of',
    registrationFailed: 'error_message',
    uploadHint: 'upload_hint',
    newsletterOptionYes: 'newsletter_option_yes',
    newsletterOptionEmail: 'newsletter_option_email',
    newsletterOptionSms: 'newsletter_option_sms',
    newsletterOptionWhatsapp: 'newsletter_option_whatsapp',
    registrationSaveFailed: 'registration_save_failed'
  };
  // Map API field label (English) to backend translation key for field labels
  var LABEL_TO_KEY = {
    'First Name': 'first_name', 'Last Name': 'last_name', 'Email': 'email', 'Password': 'password',
    'Phone Number': 'phone', 'Phone': 'phone', 'Company Name': 'company', 'Company': 'company',
    'Company ID': 'company_id', 'Tax ID': 'tax_id',
    'Address': 'address', 'Address Line 2': 'address2', 'City': 'city', 'State / Province': 'state', 'State': 'state',
    'Country': 'country', 'Zip / Postal Code': 'zip_code', 'Zip Code': 'zip_code',
    'Preferred Language': 'language', 'Street address': 'street_address',
    'Subscribe to newsletter': 'newsletter_label'
  };

  var TRANSLATIONS = {
    en: {
      processing: 'Processing...',
      previous: 'Previous step',
      next: 'Next step',
      submit: 'Submit',
      stepOf: 'Step',
      of: 'of',
      createYourAccount: 'Create Your Account',
      formDescription: 'Please fill out the information below. Your registration will be reviewed by our team.',
      b2bCompanyHeading: 'B2B Company',
      b2bCompanyDescription:
        'Please fill out the information below to register your company. Your application will be reviewed by our team.',
      formNotConfigured: 'Registration form is not configured yet. Please contact the store owner.',
      formUnavailable: 'This registration form is no longer available. Please refresh the page or contact the store.',
      selectPlaceholder: 'Select...',
      selectCountry: 'Select country',
      searchCountry: 'Search country...',
      phonePlaceholder: 'Phone number',
      addressPlaceholder: 'Enter your address',
      uploadClickOrDrag: 'Click or drag to upload',
      uploadProgress: 'Uploading',
      uploadComplete: 'Upload complete',
      uploadVerifying: 'Verifying upload…',
      uploadVerifyFailed: 'Upload verification failed.',
      uploadRetry: 'Retry',
      uploadRemove: 'Remove',
      uploadIncompleteBlock: 'Please wait for file uploads to finish before submitting.',
      selectFile: 'Click or drag to upload',
      filesSelected: 'files selected',
      registrationSuccess: 'Registration successful! Redirecting...',
      success_message: 'Thank you for registering. Your application is currently under review.',
      registrationFailed: 'Registration failed. Please try again.',
      errorOccurred: 'An error occurred. Please try again.',
      invalidResponse: 'Invalid response from server',
      heading: 'Heading',
      phoneAlreadyRegistered: 'This phone number is already registered. Please use a different number.',
      registrationSaveFailed: 'Unable to save your application. Please contact the store for help.',
      phoneRequired: 'Phone number is required.',
      invalidPhone: 'Enter a valid phone number.',
      phoneTooLong: 'Phone number cannot exceed 15 digits.',
      openCalendar: 'Choose date',
      chooseDate: 'Choose date',
      invalidDateFormat: 'Please enter the date in the correct format.',
      invalidTextFormat: 'Please enter a value in the correct format.',
      checkboxMinRequired: 'Please select at least {min} option(s) for "{label}".',
      fileRequired: 'This file is required.',
      fileTypeError: 'Only JPG, PNG, and PDF files are allowed.',
      fileSizeError: 'File size must be under {max} MB.',
      fileCountError: 'You can upload a maximum of {max} file(s).',
      thisField: 'This field',
      uploadHintMax: 'JPG, PNG, PDF — Max {max} MB',
      fieldRequired: 'This field is required.',
      invalidEmailFormat: 'Please enter a valid email address.',
      approvedAccountHeading: 'Your account is approved',
      approvedAccountMessage: 'Your registration has been approved. You can now access your customer account.',
      registrationPendingHeading: 'Application under review',
      registrationPendingMessage:
        'Thank you for registering. Your application is currently under review.',
      pendingSubmittedAccountMessage:
        'Thank you for registering. Your application is currently under review.',
      myAccount: 'My account',
      continueShopping: 'Continue shopping',
      checkApplicationStatus: 'Check application status',
      applicationProcessingHeading: 'Application under review',
      applicationProcessingMessage:
        'Your application is still being processed. Please check back later.',
      applicationRejectedHeading: 'Application not approved',
      statusRefreshChecking: 'Checking status…',
      statusRefreshError: 'We could not refresh your status. Please try again.',
      statusRefreshUnchanged: 'Your application is still under review.',
      progressComplete: '{pct}% complete',
      signUpTab: 'Sign up',
      logInTab: 'Log in',
      logInHeading: 'Welcome back',
      continueToSignIn: 'Continue to sign in',
      loginClassicDescription: 'Sign in securely using your store customer account on Shopify.',
      loginOtpDescription: 'Enter your email address to receive a secure one-time verification code.',
      emailAddress: 'Email address',
      loginSecureNote: 'Secure sign-in powered by Shopify',
      emailPendingApproval:
        'Your application is currently under review. Please check back for updates.',
      emailAlreadyPendingRegistration: 'This customer is already registered. Approval is pending.',
      emailRegistrationRejected: 'We have rejected this email. Please contact us.',
      emailRegistrationRejectedLead: 'We have rejected this email. Please',
      emailApprovalRemovedContactSupport:
        'Your account no longer shows as approved. Please contact support.',
      emailApprovalRemovedLead:
        'Your account no longer shows as approved in our records. Please',
      contactSupport: 'Contact support',
      contactUs: 'Contact us',
      emailAlreadyRegistered: 'This email is already registered. Please log in with your existing account.'
    }
  };
  Object.keys(TRANSLATIONS.en).forEach(function (k) {
    if (!UI_KEY_TO_BACKEND[k]) UI_KEY_TO_BACKEND[k] = k.replace(/[A-Z]/g, function (c) { return '_' + c.toLowerCase(); });
  });

  var FIELD_LABEL_BY_LOCALE = {};
  var approvefyI18nModulePromise = null;
  function approvefyApplyLazyI18nPack() {
    var pack = window.__approvefyStorefrontI18n;
    if (!pack || typeof pack !== 'object') return;
    if (pack.translations && typeof pack.translations === 'object') {
      for (var loc in pack.translations) {
        if (Object.prototype.hasOwnProperty.call(pack.translations, loc)) {
          TRANSLATIONS[loc] = pack.translations[loc];
        }
      }
    }
    if (pack.fieldLabelsByLocale && typeof pack.fieldLabelsByLocale === 'object') {
      FIELD_LABEL_BY_LOCALE = pack.fieldLabelsByLocale;
    }
  }
  function approvefyLoadI18nModule() {
    if (locale === 'en' && !(cfg && cfg.locale && String(cfg.locale).toLowerCase().indexOf('en') !== 0)) {
      return Promise.resolve();
    }
    if (TRANSLATIONS[locale] && FIELD_LABEL_BY_LOCALE[locale]) return Promise.resolve();
    if (approvefyI18nModulePromise) return approvefyI18nModulePromise;
    var url = typeof window.__APPROVEFY_I18N_JS_URL === 'string' ? window.__APPROVEFY_I18N_JS_URL.trim() : '';
    if (!url) return Promise.resolve();
    approvefyI18nModulePromise = approvefyLoadScriptOnce(url).then(function (loaded) {
      if (loaded) approvefyApplyLazyI18nPack();
      else approvefyI18nModulePromise = null;
    });
    return approvefyI18nModulePromise;
  }

  approvefyLoadI18nModule();
  function t(key) {
    if (backendTranslations) {
      var backKey = UI_KEY_TO_BACKEND[key] || key;
      var val = backendTranslations[backKey] || backendTranslations[key];
      var str = val != null ? String(val).trim() : '';
      if (str !== '' && str !== key && str !== backKey) {
        // Skip English built-ins wrongly stored in non-English translation packs.
        var enLine = TRANSLATIONS.en && TRANSLATIONS.en[key];
        if (!(locale !== 'en' && enLine && str === enLine)) {
          return str;
        }
      }
    }
    var locLine = TRANSLATIONS[locale] && TRANSLATIONS[locale][key];
    if (locLine) return locLine;
    return TRANSLATIONS.en[key] || key;
  }

  /** Newer copy keys: untranslated non-English locales use `fallbackKey` (or nothing) instead of English. */
  function tLocalized(key, fallbackKey) {
    var value = t(key);
    if (locale !== 'en' && value === TRANSLATIONS.en[key]) return fallbackKey ? t(fallbackKey) : '';
    return value;
  }
  // If server sends an error key (snake_case or camelCase), return translated message; else return msg as-is
  function translateError(msg) {
    if (!msg || typeof msg !== 'string') return msg;
    var trimmed = msg.trim();
    var uiKey = null;
    if (trimmed === 'Unable to save your application. Please contact the store for help.') {
      uiKey = 'registrationSaveFailed';
    } else if (TRANSLATIONS.en[trimmed]) uiKey = trimmed;
    else {
      for (var k in UI_KEY_TO_BACKEND) { if (UI_KEY_TO_BACKEND[k] === trimmed) { uiKey = k; break; } }
    }
    if (uiKey) {
      var out = t(uiKey);
      if (out && out !== uiKey && out !== trimmed) return out;
      var locLine = TRANSLATIONS[locale] && TRANSLATIONS[locale][uiKey];
      if (locLine && locLine !== uiKey) return locLine;
      var enLine = TRANSLATIONS.en && TRANSLATIONS.en[uiKey];
      if (enLine && enLine !== uiKey) return enLine;
      return trimmed;
    }
    return trimmed;
  }
  function translateLabel(label, translationKey, fieldType) {
    if (!label && !translationKey && !fieldType) return '';
    var trimmed = String(label || '').trim();
    if (backendTranslations) {
      var customKey = translationKey && String(translationKey).trim();
      if (customKey) {
        var customVal = backendTranslations[customKey];
        if (customVal != null && String(customVal).trim() !== '') return String(customVal).trim();
      }
      // Prefer field type key so Form Builder label edits (synced to translations) always apply.
      var typeKey = fieldType && String(fieldType).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey && backendTranslations[typeKey] != null && String(backendTranslations[typeKey]).trim() !== '') {
        return String(backendTranslations[typeKey]).trim();
      }
      var key = LABEL_TO_KEY[trimmed] || LABEL_TO_KEY[label];
      if (key) {
        var val = backendTranslations[key];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
    }
    var locLabels = FIELD_LABEL_BY_LOCALE[locale];
    if (locLabels) {
      var mapped = locLabels[trimmed] || locLabels[label];
      if (mapped) return mapped;
    }
    return label;
  }

  function translateFieldHelpText(field) {
    if (!field) return '';
    var help = field.helpText != null ? String(field.helpText).trim() : '';
    if (!help) return '';
    if (backendTranslations) {
      var tk = field.translationKey && String(field.translationKey).trim();
      if (tk) {
        var helpKey = tk + '_help';
        var val = backendTranslations[helpKey];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
      var typeKey = field.type && String(field.type).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey) {
        var builtinHelp = backendTranslations[typeKey + '_help'];
        if (builtinHelp != null && String(builtinHelp).trim() !== '') return String(builtinHelp).trim();
      }
    }
    return help;
  }

  function readOptionParts(opt, optionIndex) {
    if (opt && typeof opt === 'object') {
      var text = opt.label != null ? String(opt.label) : (opt.text != null ? String(opt.text) : (opt.value != null ? String(opt.value) : ''));
      var id = opt.id != null ? String(opt.id).trim() : '';
      return { text: text, id: id, index: optionIndex };
    }
    return { text: opt != null ? String(opt) : '', id: '', index: optionIndex };
  }

  function translateFieldOption(field, opt, optionIndex) {
    var parts = readOptionParts(opt, optionIndex);
    var raw = parts.text;
    if (!backendTranslations) return raw;
    var tk = field && field.translationKey && String(field.translationKey).trim();
    if (tk && parts.id) {
      var stableKey = tk + '_opt_' + parts.id;
      var stableVal = backendTranslations[stableKey];
      if (stableVal != null && String(stableVal).trim() !== '') return String(stableVal).trim();
    }
    if (tk && parts.index != null) {
      var legacyKey = tk + '_option_' + parts.index;
      var legacyVal = backendTranslations[legacyKey];
      if (legacyVal != null && String(legacyVal).trim() !== '') return String(legacyVal).trim();
    }
    return raw;
  }

  function translateFieldPlaceholder(field, fallback) {
    var ph = field && field.placeholder != null ? String(field.placeholder).trim() : '';
    if (backendTranslations) {
      var tk = field && field.translationKey && String(field.translationKey).trim();
      if (tk) {
        var phKey = tk + '_placeholder';
        var val = backendTranslations[phKey];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
      var typeKey = field && field.type && String(field.type).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey) {
        var builtinPh = backendTranslations[typeKey + '_placeholder'];
        if (builtinPh != null && String(builtinPh).trim() !== '') return String(builtinPh).trim();
      }
    }
    if (ph) return ph;
    return fallback || '';
  }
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
    return (
      'customer_approval_config_' +
      CACHE_SCHEMA_VERSION +
      '_' +
      shop +
      '_' +
      (readEmbedFormId() || '') +
      '_' +
      locale +
      '_' +
      loggedInCustIdForCache
    );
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
  var seededConfig = readCachedConfig();
  var prefetchHadCustomerId =
    window.__approvefyConfigPrefetchUrl &&
    String(window.__approvefyConfigPrefetchUrl).indexOf('customerShopifyId=') !== -1;
  var canReusePrefetch =
    window.__approvefyConfigPrefetchUrl === configUrl &&
    window.__approvefyConfigPromise &&
    (!resolvedLoggedInCustomerId || prefetchHadCustomerId);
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
  } else {
    configPromise = wireConfigPromise(
      fetchConfigWithTimeout(
        configUrl,
        { cache: 'no-store', credentials: 'same-origin' },
        CONFIG_FETCH_TIMEOUT_MS
      ),
      locale,
      null
    );
    publishPageConfigPromise(configUrl, configPromise);
  }

  function fetchFreshConfig() {
    clearStoredApprovalConfigCache();
    return rebuildConfigPromise({ cacheBust: true });
  }

  /** Always hits the network — used to reconcile stale sessionStorage config after a fast cache render. */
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
        var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
        if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
        approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
        init(shop);
      } catch (bgErr) {
        void bgErr;
      }
    });
  }

  var approvefyInitSeq = 0;

  function getRegistrationFormElement(rootEl) {
    var scope = rootEl && rootEl.querySelector ? rootEl : document;
    return (
      scope.querySelector('form[data-approvefy-liquid-form]') ||
      scope.querySelector('form.custom-registration-form-el') ||
      scope.querySelector('form[id^="custom-registration-form"]') ||
      document.getElementById('custom-registration-form')
    );
  }

  function getRegistrationContainerElement(rootEl) {
    var scope = rootEl && rootEl.querySelector ? rootEl : document;
    return (
      scope.querySelector('[data-approvefy-registration-root]') ||
      scope.querySelector('[data-approvefy-liquid-rendered="1"]') ||
      scope.querySelector('[id^="custom-registration-container"]') ||
      document.getElementById('custom-registration-container')
    );
  }

  function readLiquidStorefrontSnapshot() {
    try {
      var el =
        document.querySelector('[data-approvefy-storefront-snapshot]') ||
        document.getElementById('approvefy-storefront-snapshot');
      if (!el || !el.textContent) return null;
      var parsed = JSON.parse(el.textContent);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.fields)) return null;
      return parsed;
    } catch (eSnap) {
      return null;
    }
  }

  function configFromLiquidSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    var localePack = null;
    if (snap.translations && typeof snap.translations === 'object') {
      localePack =
        snap.translations[locale] ||
        snap.translations[snap.defaultLanguage] ||
        snap.translations.en ||
        null;
    }
    return {
      id: snap.formId,
      fields: snap.fields,
      formId: snap.formId,
      formType: snap.formType,
      totalSteps: snap.totalSteps || 1,
      showProgressBar: snap.showProgressBar !== false,
      storefrontHeading: snap.heading,
      storefrontDescription: snap.description,
      storefrontSubmitButtonText: snap.submitButtonText,
      customCss: snap.appearanceCss || '',
      cardLayout: snap.cardLayout === 'borderless' ? 'borderless' : 'card',
      translations: localePack || {},
      locale: snap.defaultLanguage || locale,
      availableLocales: Array.isArray(snap.languages) ? snap.languages : [],
      settingsUpdatedAt: snap.revision,
      customerApprovalSettings: {
        showAuthTabsOnRegistration: snap.showAuthTabs !== false,
        successMessage: (snap.messages && snap.messages.successMessage) || '',
        pendingRegistrationScreenTitle: (snap.messages && snap.messages.pendingTitle) || '',
        pendingRegistrationScreenMessage: (snap.messages && snap.messages.pendingMessage) || '',
      },
      __fromLiquidSnapshot: true,
      __snapshotRevision: snap.revision,
    };
  }

  function enableLiquidSubmitWhenReady(formEl) {
    if (!formEl) return;
    var btn =
      approvefyFindScopedId(formEl, 'custom-submit-btn') ||
      formEl.querySelector('[data-approvefy-submit]');
    if (!btn) return;
    btn.removeAttribute('disabled');
    btn.removeAttribute('aria-disabled');
    btn.disabled = false;
  }

  /** True when the shopper has started filling the form (or is focused in it). */
  function isRegistrationFormDirty() {
    var form = getRegistrationFormElement();
    if (!form) return false;
    if (form._approvefyUserTouched === true) return true;
    try {
      if (document.activeElement && form.contains(document.activeElement)) return true;
    } catch (focusErr) {
      void focusErr;
    }
    var els = form.querySelectorAll(
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select'
    );
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.disabled || el.readOnly) continue;
      if (el.type === 'file') continue;
      if (el.classList && el.classList.contains('custom-phone-country-select')) continue;
      if (String(el.value || '').trim() !== '') return true;
    }
    var hids = form.querySelectorAll('.custom-country-select-dropdown input[type="hidden"], .custom-select-dropdown input[type="hidden"]');
    for (var h = 0; h < hids.length; h++) {
      var hid = hids[h];
      var initVal = hid.getAttribute('data-initial-value');
      if (initVal != null && String(hid.value || '') !== initVal) return true;
    }
    if (form.querySelector('input[type="checkbox"]:checked, input[type="radio"]:checked')) return true;
    return false;
  }

  function emitHiddenFieldEvents(hidden, formEl) {
    if (!hidden) return;
    if (formEl) formEl._approvefyUserTouched = true;
    try {
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (eEv) { void eEv; }
  }

  function isCondSkippedEl(el) {
    if (!el || el.disabled || el.getAttribute('data-approvefy-cond-skip') === '1') return true;
    var w = el.closest && el.closest('.custom-form-field');
    return !!(w && (w.classList.contains('approvefy-cond-hidden') || w.getAttribute('data-approvefy-cond-skip') === '1'));
  }

  function moveKbListFocus(list, items, delta) {
    if (!items.length) return;
    var cur = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].classList.contains('kb-focus')) { cur = items[i]; break; }
      if (!cur && items[i].classList.contains('active')) cur = items[i];
    }
    var idx = cur ? items.indexOf(cur) + delta : (delta > 0 ? 0 : items.length - 1);
    if (idx < 0) idx = items.length - 1;
    if (idx >= items.length) idx = 0;
    list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
    items[idx].classList.add('kb-focus');
    if (items[idx].scrollIntoView) items[idx].scrollIntoView({ block: 'nearest' });
  }

  function setCustomSelectDropdownUI(dd, val, fireEvents) {
    if (!dd) return;
    var hidden = dd.querySelector('input[type="hidden"]');
    var triggerText = dd.querySelector('.custom-select-trigger-text');
    var strVal = val == null ? '' : String(val);
    if (hidden) hidden.value = strVal;
    var matchedLabel = strVal;
    dd.querySelectorAll('.custom-select-item').forEach(function (item) {
      var isMatch = strVal !== '' && item.getAttribute('data-value') === strVal;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      if (isMatch) matchedLabel = (item.textContent || strVal).trim();
    });
    if (triggerText) {
      triggerText.textContent = strVal ? matchedLabel : (t('selectPlaceholder') || 'Select…');
      triggerText.classList.toggle('placeholder', !strVal);
    }
    if (fireEvents) emitHiddenFieldEvents(hidden, dd.closest('form'));
  }

  function bindCountryFlagFallback(img, code) {
    if (!img || img._approvefyFlagErr) return;
    img._approvefyFlagErr = true;
    img.addEventListener('error', function () {
      var iso = String(img.getAttribute('data-iso') || code || '').toUpperCase();
      var wrap = img.parentNode;
      img.style.display = 'none';
      if (wrap && !wrap.querySelector('.approvefy-flag-fb')) {
        var fb = document.createElement('span');
        fb.className = 'approvefy-flag-fb';
        fb.textContent = isoToFlagEmoji(iso) || iso;
        wrap.appendChild(fb);
      }
    });
  }

  function setCountrySelectDropdownUI(dd, isoRaw, fireEvents) {
    if (!dd) return false;
    var hidden = dd.querySelector('input[type="hidden"]');
    var trigger = dd.querySelector('.custom-country-select-trigger');
    var triggerText = trigger && trigger.querySelector('.custom-country-select-trigger-text');
    var val = String(isoRaw || '').trim().toUpperCase();
    var matchedItem = null;
    var allItems = dd.querySelectorAll('.custom-country-select-item');
    allItems.forEach(function (item) {
      var isMatch = val !== '' && String(item.getAttribute('data-value') || '').toUpperCase() === val;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      if (isMatch) matchedItem = item;
    });
    if (val && allItems.length > 0 && !matchedItem) return false;
    var prevVal = hidden ? String(hidden.value || '').toUpperCase() : '';
    if (hidden) hidden.value = val;
    if (triggerText) {
      triggerText.textContent = val
        ? ((matchedItem && (matchedItem.getAttribute('data-name') || matchedItem.textContent || '').trim()) || getLocalizedCountryName(val, val))
        : (t('selectCountry') || 'Select country');
      triggerText.classList.toggle('placeholder', !val);
    }
    if (trigger) {
      var flagWrap = trigger.querySelector('.custom-country-select-trigger-flag');
      if (val) {
        if (!flagWrap) {
          flagWrap = document.createElement('span');
          flagWrap.className = 'custom-country-select-trigger-flag';
          flagWrap.innerHTML = '<img alt="" role="presentation">';
          trigger.insertBefore(flagWrap, triggerText);
        }
        var fbOld = flagWrap.querySelector('.approvefy-flag-fb');
        if (fbOld) fbOld.remove();
        var fImg = flagWrap.querySelector('img');
        if (fImg) {
          fImg.setAttribute('data-iso', val);
          fImg.style.display = '';
          fImg.src = FLAG_CDN + val.toLowerCase() + '.png';
          bindCountryFlagFallback(fImg, val);
        }
      } else if (flagWrap) {
        flagWrap.style.display = 'none';
      }
    }
    var formEl = dd.closest('form');
    if (formEl && hidden && hidden.name === 'country') {
      syncAddressFieldsForCountry(formEl, val, fireEvents && prevVal !== '' && prevVal !== val);
    }
    if (fireEvents) emitHiddenFieldEvents(hidden, formEl);
    return true;
  }

  function captureRegistrationFormFieldValues() {
    var form = getRegistrationFormElement();
    if (!form) return null;
    var snapshot = { inputs: {}, checkboxes: {}, radios: {} };
    form.querySelectorAll('input, textarea, select').forEach(function (el) {
      var name = el.name;
      if (!name || el.disabled) return;
      if (el.type === 'checkbox') {
        if (!el.checked) return;
        if (!snapshot.checkboxes[name]) snapshot.checkboxes[name] = [];
        snapshot.checkboxes[name].push(el.value);
      } else if (el.type === 'radio') {
        if (el.checked) snapshot.radios[name] = el.value;
      } else if (el.type === 'file') {
        return;
      } else {
        snapshot.inputs[name] = el.value;
      }
    });
    return snapshot;
  }

  function restoreRegistrationFormFieldValues(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    var form = getRegistrationFormElement();
    if (!form) return;
    var inputs = snapshot.inputs || {};
    Object.keys(inputs).forEach(function (name) {
      var els = form.querySelectorAll('[name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') continue;
        var countryDd = el.closest && el.closest('.custom-country-select-dropdown');
        var selectDd = !countryDd && el.closest && el.closest('.custom-select-dropdown');
        if (countryDd) {
          setCountrySelectDropdownUI(countryDd, inputs[name], false);
        } else if (selectDd) {
          setCustomSelectDropdownUI(selectDd, inputs[name], false);
        } else {
          el.value = inputs[name];
        }
        break;
      }
    });
    var radios = snapshot.radios || {};
    Object.keys(radios).forEach(function (name) {
      var val = radios[name];
      var radio = form.querySelector(
        'input[type="radio"][name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"][value="' + String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]'
      );
      if (radio) radio.checked = true;
    });
    var checkboxes = snapshot.checkboxes || {};
    Object.keys(checkboxes).forEach(function (name) {
      var values = checkboxes[name];
      if (!Array.isArray(values)) return;
      form.querySelectorAll('input[type="checkbox"][name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]').forEach(function (cb) {
        cb.checked = values.indexOf(cb.value) !== -1;
      });
    });
  }

  function scopeThemeCssToForm(cssText) {
    if (typeof cssText !== 'string' || !cssText.trim()) return '';
    var trimmed = cssText.trim();
    /* Already uses the shared Admin/storefront root contract — leave as-is. */
    if (
      trimmed.indexOf('[data-approvefy-registration-root]') !== -1 &&
      trimmed.indexOf('[id^="custom-registration-container-"]') !== -1
    ) {
      return trimmed;
    }
    if (
      trimmed.indexOf('#custom-registration-container') !== -1 ||
      trimmed.indexOf('[data-approvefy-registration-block]') !== -1
    ) {
      return trimmed;
    }
    return (
      '#custom-registration-container,\n' +
      '[id^="custom-registration-container-"],\n' +
      '[data-approvefy-registration-root],\n' +
      '[data-approvefy-registration-block] #custom-registration-container,\n' +
      '[data-approvefy-registration-block] [data-approvefy-registration-root] {\n' +
      trimmed +
      '\n}'
    );
  }

  function resolveApprovefyCardLayout(config, snap) {
    if (config && config.cardLayout === 'borderless') return 'borderless';
    if (config && config.cardLayout === 'card') return 'card';
    if (snap && snap.cardLayout === 'borderless') return 'borderless';
    if (snap && snap.cardLayout === 'card') return 'card';
    var theme =
      config && config.themeSettings && typeof config.themeSettings === 'object'
        ? config.themeSettings
        : null;
    if (theme && theme.cardLayout === 'borderless') return 'borderless';
    if (theme && theme.cardLayout === 'card') return 'card';
    var css =
      (config && typeof config.customCss === 'string' && config.customCss) ||
      (snap && typeof snap.appearanceCss === 'string' && snap.appearanceCss) ||
      '';
    if (css.indexOf('--approvefy-card-border-width: 0px') !== -1) return 'borderless';
    return 'card';
  }

  function syncApprovefyCardLayout(root, layout) {
    if (!root || !root.classList) return;
    var borderless = layout === 'borderless';
    if (borderless) root.classList.add('approvefy-card-layout--borderless');
    else root.classList.remove('approvefy-card-layout--borderless');
    if (root.setAttribute) {
      root.setAttribute('data-approvefy-card-layout', borderless ? 'borderless' : 'card');
    }
  }

  function refreshThemeCssFromConfig(cssText) {
    if (typeof cssText !== 'string' || !cssText.trim()) return;
    var scopedCss = scopeThemeCssToForm(cssText);
    /* Only refresh when CSS targets block-suffixed + data-root (parity contract). */
    if (
      scopedCss.indexOf('[data-approvefy-registration-root]') === -1 ||
      scopedCss.indexOf('[id^="custom-registration-container-"]') === -1
    ) {
      return;
    }
    upsertPageThemeCss(scopedCss);
  }

  /** Appearance CSS is shop-level: one <style> in <head> serves every block and outlives block unloads. */
  function upsertPageThemeCss(scopedCss) {
    var styleEl = document.getElementById('customer-approval-theme-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'customer-approval-theme-style';
    }
    if (styleEl.textContent !== scopedCss) styleEl.textContent = scopedCss;
    styleEl.setAttribute('data-approvefy-appearance-source', 'network');
    if (styleEl.parentNode !== document.head) document.head.appendChild(styleEl);
  }

  function setApprovefyFormActiveState(active, inlineRoot) {
    if (active) {
      if (inlineRoot) {
        inlineRoot.classList.add('approvefy-form-active');
        var inlineContainer = getRegistrationContainerElement(inlineRoot);
        if (inlineContainer) inlineContainer.classList.add('approvefy-form-active');
        return;
      }
      var registerContainer = getRegistrationContainerElement();
      if (registerContainer) registerContainer.classList.add('approvefy-form-active');
      return;
    }
    if (inlineRoot) {
      inlineRoot.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
      var inlineContainerOff = getRegistrationContainerElement(inlineRoot);
      if (inlineContainerOff) inlineContainerOff.classList.remove('approvefy-form-active');
      return;
    }
    document
      .querySelectorAll(
        '[data-approvefy-registration-block], #custom-registration-container, [data-approvefy-registration-root], [id^="custom-registration-container"]',
      )
      .forEach(function (el) {
        el.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
      });
    document.body.classList.remove('approvefy-post-submit-success');
  }

  function isApprovefyHeaderSection(section) {
    if (!section || !section.classList) return false;
    if (section.classList.contains('shopify-section-group-header-group')) return true;
    var sectionId = String(section.id || '').toLowerCase();
    if (sectionId.indexOf('header') !== -1 || sectionId.indexOf('announcement') !== -1) return true;
    if (section.querySelector('header, sticky-header, .header-wrapper, .shopify-section-header')) return true;
    return false;
  }

  function configStructureFingerprint(cfg) {
    if (!cfg || typeof cfg !== 'object') return '';
    return JSON.stringify({
      fields: cfg.fields || [],
      customerApprovalSettings: cfg.customerApprovalSettings || null,
      customCss: cfg.customCss || '',
      translations: cfg.translations || {},
      availableLocales: cfg.availableLocales || [],
      storefrontHeading: cfg.storefrontHeading || '',
      storefrontDescription: cfg.storefrontDescription || '',
      storefrontSubmitButtonText: cfg.storefrontSubmitButtonText || '',
      formConfigUpdatedAt: cfg.formConfigUpdatedAt || '',
      settingsUpdatedAt: cfg.settingsUpdatedAt || '',
      showProgressBar: cfg.showProgressBar !== false
    });
  }

  function refreshConfigAndForm() {
    if (isRegistrationFormDirty()) return;
    fetchFreshConfig().then(function () {
      if (isRegistrationFormDirty()) return;
      var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
      if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
      approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
      init(shop);
    });
  }

  function registrationMountNode() {
    return document.querySelector('[data-approvefy-registration-block] .approvefy-registration-mount, [data-approvefy-registration-root]');
  }

  function registrationIdentityIsStable() {
    var stamped = String(loggedInCustIdForCache || '0');
    var liveId = resolveLoggedInShopifyCustomerIdForConfig() || '0';
    var liveCfg = window.__REGISTRATION_FORM_CONFIG__ || {};
    if (liveCfg.shopifyLoggedInCustomerId != null && String(liveCfg.shopifyLoggedInCustomerId).trim()) {
      liveId = String(liveCfg.shopifyLoggedInCustomerId).trim();
    } else if (liveCfg.customerLoggedIn === false) liveId = '0';
    try {
      var analyticsId = (((window.ShopifyAnalytics || {}).meta || {}).page || {}).customerId;
      var analytics = analyticsId != null ? String(analyticsId).trim() : '';
      if (analytics && analytics !== '0') {
        if (liveId !== '0' && analytics !== String(liveId)) return false;
        if (liveId === '0') liveId = analytics;
      } else if (analytics === '0' && stamped !== '0') return false;
    } catch (eAnalyticsId) {
      /* ignore */
    }
    if (String(liveId) !== stamped || (cfg.customerLoggedIn && liveId === '0')) return false;
    var mount = registrationMountNode();
    if (!mount) return true;
    var resolvedShop = mount.getAttribute('data-approvefy-resolved-shop');
    var resolvedCustomer = mount.getAttribute('data-approvefy-resolved-customer');
    return !(resolvedShop && resolvedShop !== shop) && !(resolvedCustomer && resolvedCustomer !== stamped);
  }

  function liquidRegistrationRoot(scope) {
    if (!scope) return null;
    if (scope.getAttribute && scope.getAttribute('data-approvefy-liquid-rendered') === '1') return scope;
    return scope.querySelector ? scope.querySelector('[data-approvefy-liquid-rendered="1"]') : null;
  }
  function setRegHidden(el, hide) {
    if (!el) return;
    if (hide) {
      el.setAttribute('hidden', 'hidden');
      el.style.setProperty('display', 'none', 'important');
    } else {
      el.removeAttribute('hidden');
      el.style.removeProperty('display');
    }
  }
  function hideCustomerStateChrome(scope, keepFallback) {
    if (!scope || !scope.querySelector) return;
    var loading = scope.querySelector('[data-approvefy-eligibility-loading]');
    setRegHidden(loading, true);
    if (loading) loading.setAttribute('aria-busy', 'false');
    if (!keepFallback) setRegHidden(scope.querySelector('[data-approvefy-eligibility-fallback]'), true);
  }
  function hideStatusSlot(scope) {
    var slot = scope && scope.querySelector('[data-approvefy-customer-state]');
    if (!slot) return;
    slot.innerHTML = '';
    setRegHidden(slot, true);
  }
  function setFormHoldHidden(scope, hide) {
    var hold = scope && scope.querySelector('[data-approvefy-eligibility-form]');
    if (!hold) return;
    setRegHidden(hold, hide);
    if (hide) hold.setAttribute('aria-hidden', 'true');
    else hold.removeAttribute('aria-hidden');
  }
  function clearLiquidStatusMode(root) {
    if (!root || !root.classList) return;
    Array.prototype.slice.call(root.classList).forEach(function (name) {
      if (name === 'approvefy-status-mode' || name === 'approvefy-status-panel' || name.indexOf('approvefy-status-panel--') === 0) {
        root.classList.remove(name);
      }
    });
    root.removeAttribute('data-approvefy-status');
    root.removeAttribute('data-approvefy-status-mode');
    if (root.getAttribute('role') === 'status') root.removeAttribute('role');
  }

  function stampResolvedRegistrationUi(state) {
    var mount = registrationMountNode();
    if (!mount || !state) return;
    mount.setAttribute('data-approvefy-resolved-state', state);
    mount.setAttribute('data-approvefy-resolved-shop', shop);
    mount.setAttribute('data-approvefy-resolved-customer', String(loggedInCustIdForCache || '0'));
    mount.removeAttribute('data-approvefy-awaiting-eligibility');
    var root = liquidRegistrationRoot(mount);
    if (root) root.removeAttribute('data-approvefy-awaiting-eligibility');
    hideCustomerStateChrome(mount, state === 'loading_error');
    setFormHoldHidden(mount, state !== 'eligible' && state !== 'unauthenticated');
    if (state === 'eligible' || state === 'unauthenticated' || state === 'loading_error') {
      clearLiquidStatusMode(root);
      hideStatusSlot(mount);
    }
  }

  var approvefyRevalidateInFlight = false;
  function revalidatePreservingResolvedUi() {
    if (isRegistrationFormDirty() || approvefyRevalidateInFlight) return;
    var mount = registrationMountNode();
    var preservedState = mount ? mount.getAttribute('data-approvefy-resolved-state') || '' : '';
    if (!registrationIdentityIsStable()) {
      if (mount) {
        mount.removeAttribute('data-approvefy-resolved-state');
        mount.removeAttribute('data-approvefy-resolved-customer');
        mount.removeAttribute('data-approvefy-resolved-shop');
        var staleRoot = liquidRegistrationRoot(mount);
        if (staleRoot) {
          clearLiquidStatusMode(staleRoot);
          hideStatusSlot(staleRoot);
        } else {
          mount.innerHTML = '';
        }
      }
      approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
      paintRegistrationInitializing(null);
      refreshConfigAndForm();
      return;
    }
    if (!preservedState) {
      refreshConfigAndForm();
      return;
    }
    approvefyRevalidateInFlight = true;
    var revalidateSeq = approvefyInitSeq;
    fetchFreshConfig()
      .then(function (fresh) {
        if (revalidateSeq !== approvefyInitSeq || !fresh || typeof fresh !== 'object') return;
        if (!registrationIdentityIsStable()) {
          approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
          refreshConfigAndForm();
          return;
        }
        var nextState = resolveAuthoritativeRegistrationState(fresh, !!cfg.customerLoggedIn);
        if (nextState === preservedState && nextState !== 'loading_error') {
          stampResolvedRegistrationUi(preservedState);
          return;
        }
        approvefyInstanceGlobals.__approvefyPreserveResolvedUi = nextState !== 'loading_error';
        configPromise = Promise.resolve(fresh);
        publishPageConfigPromise(null, configPromise);
        var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
        if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
        approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
        return init(shop);
      })
      .catch(function (err) {
        if (/HTTP 401|HTTP 403/.test(String((err && err.message) || '')) || !registrationIdentityIsStable()) {
          approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
          paintRegistrationLoadError(document.querySelector('[data-approvefy-registration-block]'));
        }
      })
      .then(function () {
        approvefyRevalidateInFlight = false;
        approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
      });
  }

  var approvefyRevalidateTimer = 0;
  function scheduleRegistrationRevalidation() {
    if (approvefyRevalidateTimer) return;
    approvefyRevalidateTimer = setTimeout(function () {
      approvefyRevalidateTimer = 0;
      revalidatePreservingResolvedUi();
    }, 30);
  }

  function clearCachesForLocaleCode(localeCode) {
    var previous = locale;
    locale = localeCode || previous;
    clearStoredApprovalConfigCache();
    locale = previous;
  }
  /**
   * Theme localization form / Markets may update html[lang] or the URL without a full
   * navigation our script reloads for. Refresh the translation pack for the new locale
   * while preserving shopper field values. No DeepL; no polling.
   */
  function refreshForStorefrontLocaleChange(nextRaw) {
    var next = normalizeStorefrontLocalePrimary(nextRaw) || detectStorefrontLocale();
    if (!next || next === locale) return;
    var previousLocale = locale;
    var snapshot = captureRegistrationFormFieldValues();
    clearCachesForLocaleCode(previousLocale);
    locale = next;
    approvefyLoadI18nModule();
    clearCachesForLocaleCode(next);
    configUrl = buildApprovefyConfigUrl(locale, false);
    var refreshPromise = Promise.all([
      approvefyLoadI18nModule(),
      rebuildConfigPromise({ cacheBust: true }),
    ]).then(function (pair) {
      return pair[1];
    });
    var requestId = localeConfigRequestId;
    approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore = {
      requestId: requestId,
      snapshot: snapshot,
    };
    refreshPromise
      .then(function (cfg) {
        if (requestId !== localeConfigRequestId) return null;
        if (
          cfg &&
          cfg.locale &&
          normalizeStorefrontLocalePrimary(cfg.locale) &&
          normalizeStorefrontLocalePrimary(cfg.locale) !== locale
        ) {
          return null;
        }
        var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
        if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
        approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
        return init(shop);
      })
      .catch(function () {
        void 0;
      })
      .then(function () {
        if (requestId !== localeConfigRequestId) return;
        var pending = approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore;
        if (!pending || pending.requestId !== requestId) return;
        approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore = null;
        if (pending.snapshot) {
          try {
            restoreRegistrationFormFieldValues(pending.snapshot);
          } catch (eRestore) {
            void eRestore;
          }
        }
      });
  }
  function syncStorefrontLocaleFromEnvironment() {
    refreshForStorefrontLocaleChange(detectStorefrontLocale());
  }
  // When merchant saves in admin then returns to the storefront tab, refresh promptly.
  var lastTabHiddenAt = 0;
  var VISIBILITY_REFRESH_MIN_HIDDEN_MS = 2 * 1000;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      lastTabHiddenAt = Date.now();
      return;
    }
    if (lastTabHiddenAt <= 0) return;
    var hiddenFor = Date.now() - lastTabHiddenAt;
    lastTabHiddenAt = 0;
    if (hiddenFor < VISIBILITY_REFRESH_MIN_HIDDEN_MS) return;
    syncStorefrontLocaleFromEnvironment();
    scheduleRegistrationRevalidation();
  });
  approvefyInstance.listenWindow('pageshow', function (ev) {
    if (ev.persisted) {
      syncStorefrontLocaleFromEnvironment();
      scheduleRegistrationRevalidation();
    }
  });
  approvefyInstance.listenWindow('popstate', function () {
    syncStorefrontLocaleFromEnvironment();
  });
  // Block mount/dispose on shopify:section:load / unload is owned by the page-level instance registry.
  document.addEventListener(
    'shopify:section:load',
    function () {
      syncStorefrontLocaleFromEnvironment();
    },
    false
  );
  try {
    var htmlLangObserver = new MutationObserver(function () {
      syncStorefrontLocaleFromEnvironment();
    });
    htmlLangObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    });
    approvefyInstance.cleanups.push(function () {
      htmlLangObserver.disconnect();
    });
  } catch (eObs) {
    void eObs;
  }
  // Official {% form 'localization' %} — language_code changes / submit.
  document.addEventListener(
    'change',
    function (ev) {
      var t = ev && ev.target;
      if (!t || !t.name) return;
      if (t.name !== 'locale_code' && t.name !== 'language_code') return;
      var next = t.value || detectStorefrontLocale();
      refreshForStorefrontLocaleChange(next);
    },
    true
  );
  document.addEventListener(
    'submit',
    function (ev) {
      var form = ev && ev.target;
      if (!form || !form.getAttribute) return;
      var isLocalization =
        (form.getAttribute('action') || '').indexOf('/localization') !== -1 ||
        form.classList.contains('shopify-localization-form') ||
        (form.querySelector && form.querySelector('input[name="language_code"], input[name="locale_code"]'));
      if (!isLocalization) return;
      var langInput =
        form.querySelector('input[name="language_code"]') ||
        form.querySelector('input[name="locale_code"]') ||
        form.querySelector('select[name="language_code"]') ||
        form.querySelector('select[name="locale_code"]');
      var next = langInput && langInput.value ? langInput.value : detectStorefrontLocale();
      // Optimistic refresh; full navigation still wins if the theme posts.
      refreshForStorefrontLocaleChange(next);
    },
    true
  );
  // Localized path changes via History API (Markets / some language pickers); wrapped once per page.
  approvefyInstance.cleanups.push(approvefyOnHistoryChange(syncStorefrontLocaleFromEnvironment));

  var COUNTRY_PHONES = [{c:'AF',d:'+93'},{c:'AX',d:'+358'},{c:'AL',d:'+355'},{c:'DZ',d:'+213'},{c:'AS',d:'+1684'},{c:'AD',d:'+376'},{c:'AO',d:'+244'},{c:'AI',d:'+1264'},{c:'AQ',d:'+672'},{c:'AG',d:'+1268'},{c:'AR',d:'+54'},{c:'AM',d:'+374'},{c:'AW',d:'+297'},{c:'AC',d:'+247'},{c:'AU',d:'+61'},{c:'AT',d:'+43'},{c:'AZ',d:'+994'},{c:'BS',d:'+1242'},{c:'BH',d:'+973'},{c:'BD',d:'+880'},{c:'BB',d:'+1246'},{c:'BY',d:'+375'},{c:'BE',d:'+32'},{c:'BZ',d:'+501'},{c:'BJ',d:'+229'},{c:'BM',d:'+1441'},{c:'BT',d:'+975'},{c:'BO',d:'+591'},{c:'BQ',d:'+599'},{c:'BA',d:'+387'},{c:'BW',d:'+267'},{c:'BV',d:'+47'},{c:'BR',d:'+55'},{c:'IO',d:'+246'},{c:'VG',d:'+1284'},{c:'BN',d:'+673'},{c:'BG',d:'+359'},{c:'BF',d:'+226'},{c:'BI',d:'+257'},{c:'KH',d:'+855'},{c:'CM',d:'+237'},{c:'CA',d:'+1'},{c:'CV',d:'+238'},{c:'KY',d:'+1345'},{c:'CF',d:'+236'},{c:'TD',d:'+235'},{c:'CL',d:'+56'},{c:'CN',d:'+86'},{c:'CX',d:'+61'},{c:'CC',d:'+61'},{c:'CO',d:'+57'},{c:'KM',d:'+269'},{c:'CG',d:'+242'},{c:'CD',d:'+243'},{c:'CK',d:'+682'},{c:'CR',d:'+506'},{c:'CI',d:'+225'},{c:'HR',d:'+385'},{c:'CU',d:'+53'},{c:'CW',d:'+599'},{c:'CY',d:'+357'},{c:'CZ',d:'+420'},{c:'DK',d:'+45'},{c:'DJ',d:'+253'},{c:'DM',d:'+1767'},{c:'DO',d:'+1809'},{c:'EC',d:'+593'},{c:'EG',d:'+20'},{c:'SV',d:'+503'},{c:'GQ',d:'+240'},{c:'ER',d:'+291'},{c:'EE',d:'+372'},{c:'SZ',d:'+268'},{c:'ET',d:'+251'},{c:'FK',d:'+500'},{c:'FO',d:'+298'},{c:'FJ',d:'+679'},{c:'FI',d:'+358'},{c:'FR',d:'+33'},{c:'GF',d:'+594'},{c:'PF',d:'+689'},{c:'TF',d:'+262'},{c:'GA',d:'+241'},{c:'GM',d:'+220'},{c:'GE',d:'+995'},{c:'DE',d:'+49'},{c:'GH',d:'+233'},{c:'GI',d:'+350'},{c:'GR',d:'+30'},{c:'GL',d:'+299'},{c:'GD',d:'+1473'},{c:'GP',d:'+590'},{c:'GU',d:'+1671'},{c:'GT',d:'+502'},{c:'GG',d:'+44'},{c:'GN',d:'+224'},{c:'GW',d:'+245'},{c:'GY',d:'+592'},{c:'HT',d:'+509'},{c:'HM',d:'+672'},{c:'HN',d:'+504'},{c:'HK',d:'+852'},{c:'HU',d:'+36'},{c:'IS',d:'+354'},{c:'IN',d:'+91'},{c:'ID',d:'+62'},{c:'IR',d:'+98'},{c:'IQ',d:'+964'},{c:'IE',d:'+353'},{c:'IM',d:'+44'},{c:'IL',d:'+972'},{c:'IT',d:'+39'},{c:'JM',d:'+1876'},{c:'JP',d:'+81'},{c:'JE',d:'+44'},{c:'JO',d:'+962'},{c:'KZ',d:'+7'},{c:'KE',d:'+254'},{c:'KI',d:'+686'},{c:'KP',d:'+850'},{c:'KR',d:'+82'},{c:'KW',d:'+965'},{c:'KG',d:'+996'},{c:'LA',d:'+856'},{c:'LV',d:'+371'},{c:'LB',d:'+961'},{c:'LS',d:'+266'},{c:'LR',d:'+231'},{c:'LY',d:'+218'},{c:'LI',d:'+423'},{c:'LT',d:'+370'},{c:'LU',d:'+352'},{c:'MO',d:'+853'},{c:'MG',d:'+261'},{c:'MW',d:'+265'},{c:'MY',d:'+60'},{c:'MV',d:'+960'},{c:'ML',d:'+223'},{c:'MT',d:'+356'},{c:'MH',d:'+692'},{c:'MQ',d:'+596'},{c:'MR',d:'+222'},{c:'MU',d:'+230'},{c:'YT',d:'+262'},{c:'MX',d:'+52'},{c:'FM',d:'+691'},{c:'MD',d:'+373'},{c:'MC',d:'+377'},{c:'MN',d:'+976'},{c:'ME',d:'+382'},{c:'MS',d:'+1664'},{c:'MA',d:'+212'},{c:'MZ',d:'+258'},{c:'MM',d:'+95'},{c:'NA',d:'+264'},{c:'NR',d:'+674'},{c:'NP',d:'+977'},{c:'NL',d:'+31'},{c:'NC',d:'+687'},{c:'NZ',d:'+64'},{c:'NI',d:'+505'},{c:'NE',d:'+227'},{c:'NG',d:'+234'},{c:'NU',d:'+683'},{c:'NF',d:'+672'},{c:'MK',d:'+389'},{c:'MP',d:'+1670'},{c:'NO',d:'+47'},{c:'OM',d:'+968'},{c:'PK',d:'+92'},{c:'PW',d:'+680'},{c:'PS',d:'+970'},{c:'PA',d:'+507'},{c:'PG',d:'+675'},{c:'PY',d:'+595'},{c:'PE',d:'+51'},{c:'PH',d:'+63'},{c:'PN',d:'+64'},{c:'PL',d:'+48'},{c:'PT',d:'+351'},{c:'PR',d:'+1787'},{c:'QA',d:'+974'},{c:'RE',d:'+262'},{c:'RO',d:'+40'},{c:'RU',d:'+7'},{c:'RW',d:'+250'},{c:'BL',d:'+590'},{c:'SH',d:'+290'},{c:'KN',d:'+1869'},{c:'LC',d:'+1758'},{c:'MF',d:'+590'},{c:'PM',d:'+508'},{c:'VC',d:'+1784'},{c:'WS',d:'+685'},{c:'SM',d:'+378'},{c:'ST',d:'+239'},{c:'SA',d:'+966'},{c:'SN',d:'+221'},{c:'RS',d:'+381'},{c:'SC',d:'+248'},{c:'SL',d:'+232'},{c:'SG',d:'+65'},{c:'SX',d:'+1721'},{c:'SK',d:'+421'},{c:'SI',d:'+386'},{c:'SB',d:'+677'},{c:'SO',d:'+252'},{c:'ZA',d:'+27'},{c:'GS',d:'+500'},{c:'SS',d:'+211'},{c:'ES',d:'+34'},{c:'LK',d:'+94'},{c:'SD',d:'+249'},{c:'SR',d:'+597'},{c:'SJ',d:'+47'},{c:'SE',d:'+46'},{c:'CH',d:'+41'},{c:'SY',d:'+963'},{c:'TW',d:'+886'},{c:'TJ',d:'+992'},{c:'TZ',d:'+255'},{c:'TH',d:'+66'},{c:'TL',d:'+670'},{c:'TG',d:'+228'},{c:'TK',d:'+690'},{c:'TO',d:'+676'},{c:'TT',d:'+1868'},{c:'TA',d:'+290'},{c:'TN',d:'+216'},{c:'TR',d:'+90'},{c:'TM',d:'+993'},{c:'TC',d:'+1649'},{c:'TV',d:'+688'},{c:'UM',d:'+1'},{c:'VI',d:'+1340'},{c:'UG',d:'+256'},{c:'UA',d:'+380'},{c:'AE',d:'+971'},{c:'GB',d:'+44'},{c:'US',d:'+1'},{c:'UY',d:'+598'},{c:'UZ',d:'+998'},{c:'VU',d:'+678'},{c:'VA',d:'+379'},{c:'VE',d:'+58'},{c:'VN',d:'+84'},{c:'WF',d:'+681'},{c:'EH',d:'+212'},{c:'YE',d:'+967'},{c:'ZM',d:'+260'},{c:'ZW',d:'+263'},{c:'XK',d:'+383'}];
  // Display names: Intl.DisplayNames via getLocalizedCountryName(iso, iso).

  function makeIsoLookup(csv) {
    var m = Object.create(null);
    csv.split(',').forEach(function (k) { if (k) m[k] = true; });
    return m;
  }
  var NO_POSTAL_ISO = makeIsoLookup('AE,AG,AN,AO,AW,BF,BI,BJ,BO,BQ,BS,BW,BZ,CD,CF,CG,CI,CK,CM,CW,DJ,DM,ER,FJ,GA,GD,GH,GM,GQ,GY,HK,HM,IE,JM,KE,KI,KM,KN,KP,LC,LY,ML,MO,MR,MS,MW,NA,NR,NU,PA,QA,RW,SB,SC,SL,SO,SR,SS,ST,SX,SY,TD,TG,TK,TL,TO,TT,TV,TZ,UG,VU,WS,YE,ZW');
  var HAS_PROVINCE_ISO = makeIsoLookup('AE,AR,AU,BR,CA,CL,CN,CO,EG,ES,GT,ID,IE,IN,IT,JP,KR,MY,MX,NG,NZ,PA,PE,PH,PT,RO,RU,TH,TR,US,VE,ZA');
  var SUBDIVISIONS_BY_ISO = {
    US: 'AL,AK,AZ,AR,CA,CO,CT,DE,DC,FL,GA,HI,ID,IL,IN,IA,KS,KY,LA,ME,MD,MA,MI,MN,MS,MO,MT,NE,NV,NH,NJ,NM,NY,NC,ND,OH,OK,OR,PA,RI,SC,SD,TN,TX,UT,VT,VA,WA,WV,WI,WY',
    CA: 'AB,BC,MB,NB,NL,NT,NS,NU,ON,PE,QC,SK,YT',
    AU: 'ACT,NSW,NT,QLD,SA,TAS,VIC,WA',
    BR: 'AC,AL,AP,AM,BA,CE,DF,ES,GO,MA,MT,MS,MG,PA,PB,PR,PE,PI,RJ,RN,RS,RO,RR,SC,SP,SE,TO',
    IN: 'AN,AP,AR,AS,BR,CH,CT,DN,DD,DL,GA,GJ,HR,HP,JK,JH,KA,KL,LA,LD,MP,MH,MN,ML,MZ,NL,OR,PY,PB,RJ,SK,TN,TG,TR,UP,UT,WB',
    AE: 'AZ,AJ,DU,FU,RK,SH,UQ'
  };

  function toggleDynamicRequiredInput(inp, shouldRelax) {
    if (!inp) return;
    if (inp.getAttribute('data-orig-required') == null) {
      inp.setAttribute('data-orig-required', inp.hasAttribute('required') ? '1' : '0');
    }
    var wrap = inp.closest('.custom-form-field');
    if (wrap && wrap.classList.contains('approvefy-cond-hidden')) return;
    var nextReq = inp.getAttribute('data-orig-required') === '1' && !shouldRelax;
    inp.required = nextReq;
    if (nextReq) inp.setAttribute('required', ''); else inp.removeAttribute('required');
    var star = wrap && wrap.querySelector('label .required');
    if (star) star.style.display = nextReq ? '' : 'none';
  }

  function syncAddressFieldsForCountry(formEl, countryCode, isCountrySwitch) {
    if (!formEl) return;
    var cc = String(countryCode || '').trim().toUpperCase();
    var relaxZip = !!(cc && NO_POSTAL_ISO[cc]);
    var relaxState = !!(cc && !HAS_PROVINCE_ISO[cc]);
    formEl.querySelectorAll('input[name="zipCode"], input[data-field-type="zip_code"]').forEach(function (z) {
      toggleDynamicRequiredInput(z, relaxZip);
    });
    formEl.querySelectorAll('input[name="state"], input[data-field-type="state"]').forEach(function (st) {
      toggleDynamicRequiredInput(st, relaxState);
      var codesCsv = cc && SUBDIVISIONS_BY_ISO[cc];
      if (isCountrySwitch && st.value) {
        var curUpper = String(st.value || '').trim().toUpperCase();
        if (!(codesCsv ? (',' + codesCsv + ',').indexOf(',' + curUpper + ',') !== -1 : !relaxState)) {
          st.value = '';
        }
      }
      var safeDlId = ((formEl.id || 'afy') + '-state-dl').replace(/[^a-zA-Z0-9_-]/g, '_');
      var dl = formEl.querySelector('#' + safeDlId);
      if (codesCsv) {
        if (!dl) { dl = document.createElement('datalist'); dl.id = safeDlId; formEl.appendChild(dl); }
        dl.innerHTML = codesCsv.split(',').map(function (c) { return '<option value="' + c + '">'; }).join('');
        st.setAttribute('list', safeDlId);
      } else if (st.getAttribute('list') === safeDlId) {
        st.removeAttribute('list');
      }
    });
  }

  var FLAG_CDN = 'https://flagcdn.com/24x18/';

  /** ISO codes from Shopify Markets (`localization.available_countries` / config API). */
  var marketCountryCodes = null;

  function normalizeMarketCountryCodes(raw) {
    if (!raw || !Array.isArray(raw) || raw.length === 0) return null;
    var seen = {};
    var out = [];
    raw.forEach(function(code) {
      var c = String(code || '').trim().toUpperCase();
      if (c.length === 2 && !seen[c]) {
        seen[c] = true;
        out.push(c);
      }
    });
    return out.length > 0 ? out : null;
  }

  function getCountryOptionsForAddressField(field) {
    if (field && field.showAllCountries === true) return COUNTRY_PHONES;
    var markets = marketCountryCodes;
    if (!markets || !markets.length) {
      try {
        var embedCfg = window.__REGISTRATION_FORM_CONFIG__ || {};
        markets = normalizeMarketCountryCodes(embedCfg.marketCountryCodes);
        if (markets && markets.length) marketCountryCodes = markets;
      } catch (e) { /* ignore */ }
    }
    if (!markets || !markets.length) return COUNTRY_PHONES;
    var allowed = {};
    markets.forEach(function(c) { allowed[c] = true; });
    var filtered = COUNTRY_PHONES.filter(function(cp) { return allowed[cp.c]; });
    return filtered.length > 0 ? filtered : COUNTRY_PHONES;
  }

  function pickDefaultCountryForField(field) {
    var options = getCountryOptionsForAddressField(field);
    var preferred = (field.phoneCountryCode && String(field.phoneCountryCode).trim())
      ? field.phoneCountryCode
      : shopCountryCode;
    var dc = String(preferred || 'US').toUpperCase();
    for (var ci = 0; ci < options.length; ci++) {
      if (options[ci].c === dc) return options[ci];
    }
    return options[0] || COUNTRY_PHONES[0];
  }

  marketCountryCodes = normalizeMarketCountryCodes(cfg.marketCountryCodes);

  /** ITU E.164 maximum digits including country calling code. */
  var PHONE_MAX_DIGITS = 15;

  function phoneDigitsOnly(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function phoneHasInvalidCharacters(raw) {
    var s = String(raw || '');
    if (!s.trim()) return false;
    if (/[A-Za-z]/.test(s)) return true;
    var plusCount = (s.match(/\+/g) || []).length;
    if (plusCount > 1) return true;
    if (plusCount === 1 && s.trim().charAt(0) !== '+') return true;
    if (/[^0-9+\s().\-/]/.test(s)) return true;
    return false;
  }

  function stripDuplicateDialPrefix(nationalDigits, dialDigits) {
    var national = String(nationalDigits || '').replace(/^0+/, '');
    var dial = String(dialDigits || '');
    if (!national || !dial) return national;
    if (national.indexOf(dial) === 0 && national.length > dial.length) {
      return national.slice(dial.length).replace(/^0+/, '');
    }
    return national;
  }

  function phoneMsgRequired() {
    var m = t('phoneRequired');
    return (m && m !== 'phoneRequired') ? m : 'Phone number is required.';
  }
  function phoneMsgInvalid() {
    var m = t('invalidPhone');
    return (m && m !== 'invalidPhone') ? m : 'Enter a valid phone number.';
  }
  function phoneMsgTooLong() {
    var m = t('phoneTooLong');
    return (m && m !== 'phoneTooLong') ? m : 'Phone number cannot exceed 15 digits.';
  }

  /** Dial codes sorted by length descending so +353 matches before +33, +33 before +3 */
  var COUNTRY_PHONES_BY_DIAL_LENGTH = COUNTRY_PHONES.slice().sort(function(a, b) { return (b.d.length - a.d.length); });
  var COUNTRY_PHONES_BY_ISO = (function () {
    var m = {};
    for (var i = 0; i < COUNTRY_PHONES.length; i++) m[COUNTRY_PHONES[i].c] = COUNTRY_PHONES[i];
    return m;
  })();

  /**
   * If value starts with + and matches a country dial code, return { country, nationalNumber }.
   * nationalNumber is the rest of the value after the dial code (digits/spaces only, trimmed).
   */
  function parsePhoneWithCountryCode(value) {
    if (!value || typeof value !== 'string') return null;
    var raw = value.trim();
    if (raw.charAt(0) !== '+') return null;
    var digitsAfterPlus = raw.slice(1).replace(/\D/g, '');
    var normalized = '+' + digitsAfterPlus;
    for (var i = 0; i < COUNTRY_PHONES_BY_DIAL_LENGTH.length; i++) {
      var cp = COUNTRY_PHONES_BY_DIAL_LENGTH[i];
      if (normalized === cp.d || (normalized.length > cp.d.length && normalized.indexOf(cp.d) === 0)) {
        var rest = raw.slice(cp.d.length).replace(/^\s+/, '').trim();
        return { country: cp, nationalNumber: rest };
      }
    }
    return null;
  }

  var approvefyRegionDisplayNames = null;
  function getLocalizedCountryName(iso, fallback) {
    var code = String(iso || '').toUpperCase();
    var fb = fallback || code;
    try {
      if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return fb;
      if (!approvefyRegionDisplayNames) {
        var lang = (typeof locale === 'string' && locale) || 'en';
        approvefyRegionDisplayNames = new Intl.DisplayNames([lang], { type: 'region' });
      }
      return approvefyRegionDisplayNames.of(code) || fb;
    } catch (eName) {
      return fb;
    }
  }

  function resolvePhoneCountrySelection(defaultCountry) {
    var dc = String(defaultCountry || 'US').toUpperCase();
    return COUNTRY_PHONES_BY_ISO[dc] || COUNTRY_PHONES[0];
  }

  function isoToFlagEmoji(iso) {
    var code = String(iso || '').toUpperCase();
    if (code === 'XK' || !/^[A-Z]{2}$/.test(code)) return '';
    try {
      return String.fromCodePoint(
        0x1F1E6 + code.charCodeAt(0) - 65,
        0x1F1E6 + code.charCodeAt(1) - 65,
      );
    } catch (eFlag) {
      return '';
    }
  }

  /**
   * Native <option> labels start with the localized country name so the browser
   * can match letter / multi-character search on "Sri Lanka", not "+94" or a flag emoji.
   * Closed face chrome still shows flag + dial only.
   */
  function formatPhoneCountryOptionLabel(cp) {
    var name = getLocalizedCountryName(cp.c, cp.c);
    var dial = String(cp.d || '');
    return name + ' (' + dial + ')';
  }

  function getPhoneCountrySelectLocale() {
    return (typeof locale === 'string' && locale) || 'en';
  }

  function comparePhoneCountryLabels(aName, bName, lang) {
    try {
      return String(aName || '').localeCompare(String(bName || ''), lang || 'en', { sensitivity: 'base' });
    } catch (eCmp) {
      var a = String(aName || '');
      var b = String(bName || '');
      return a < b ? -1 : a > b ? 1 : 0;
    }
  }

  /** Alphabetically sorted by localized display name for the active storefront language. */
  function getPhoneCountriesSortedForSelect() {
    var lang = getPhoneCountrySelectLocale();
    var list = COUNTRY_PHONES.slice();
    list.sort(function(a, b) {
      return comparePhoneCountryLabels(
        getLocalizedCountryName(a.c, a.c),
        getLocalizedCountryName(b.c, b.c),
        lang,
      );
    });
    return list;
  }

  /** Strip trailing " (+dial)" from option labels for first-letter matching. */
  function phoneCountryOptionNameForTypeahead(label) {
    return String(label || '').replace(/\s*\(\+[0-9]+\)\s*$/, '').trim();
  }

  function isPhoneCountryTypeaheadLetter(ch) {
    if (!ch || String(ch).length !== 1) return false;
    if (/\s/.test(ch) || /[0-9]/.test(ch)) return false;
    // Cased alphabets: lower !== upper.
    if (ch.toLowerCase() !== ch.toUpperCase()) return true;
    // Uncased letters (e.g. some scripts): allow non-ASCII code points outside basic punctuation.
    var code = ch.charCodeAt(0);
    return code > 0xbf;
  }

  /**
   * First-letter type-ahead index helper (not multi-char prefix).
   * Different letters jump to the first match; repeated same letter cycles (wraps).
   * Returns -1 when there is no match. Pure — unit-tested via mirrored algorithm + source contracts.
   */
  function findNextPhoneCountryTypeaheadIndex(optionLabels, selectedIndex, letter, lang) {
    var labels = optionLabels || [];
    var needle = String(letter || '').toLocaleLowerCase(lang || 'en');
    if (!needle) return -1;
    var matches = [];
    for (var i = 0; i < labels.length; i++) {
      var name = phoneCountryOptionNameForTypeahead(labels[i]);
      if (!name) continue;
      var first = name.charAt(0).toLocaleLowerCase(lang || 'en');
      if (first === needle) matches.push(i);
    }
    if (!matches.length) return -1;
    var cur = typeof selectedIndex === 'number' ? selectedIndex : -1;
    var at = matches.indexOf(cur);
    if (at >= 0) return matches[(at + 1) % matches.length];
    return matches[0];
  }

  /**
   * Replace native multi-char type-ahead when the <select> receives keydown.
   * Root cause: browsers buffer printable keys (~1s) so F then S searches "fs…", not S.
   * Limitation: many Chromium builds deliver no key events while the OS picker is open —
   * this handler only runs when keydown reaches the element (focused / closed, or UAs that
   * forward keys). Arrow/Tab/Escape/Space stay native. Mobile OS pickers unchanged.
   */
  function handlePhoneCountryTypeaheadKeydown(selectEl, e) {
    if (!selectEl || !e) return false;
    if (e.key === 'Enter') {
      e.preventDefault();
      return true;
    }
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'Escape' ||
      e.key === 'Tab' ||
      e.key === ' ' ||
      e.key === 'Spacebar' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'PageUp' ||
      e.key === 'PageDown'
    ) {
      return false;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (!isPhoneCountryTypeaheadLetter(e.key)) return false;

    e.preventDefault();
    var lang = getPhoneCountrySelectLocale();
    var labels = [];
    for (var i = 0; i < selectEl.options.length; i++) {
      labels.push(selectEl.options[i].textContent || '');
    }
    var next = findNextPhoneCountryTypeaheadIndex(labels, selectEl.selectedIndex, e.key, lang);
    if (next < 0 || next === selectEl.selectedIndex) return true;
    selectEl.selectedIndex = next;
    try {
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (eChange) {
      var ev;
      try {
        ev = document.createEvent('HTMLEvents');
        ev.initEvent('change', true, false);
        selectEl.dispatchEvent(ev);
      } catch (eLegacy) { /* ignore */ }
    }
    return true;
  }

  function buildPhoneCountryFaceHTML(selected) {
    var code = String(selected.c || 'US').toUpperCase();
    var dial = String(selected.d || '');
    var flagEmoji = isoToFlagEmoji(code);
    return (
      '<div class="custom-phone-country-face" aria-hidden="true">' +
        '<span class="custom-phone-country-flag">' +
          '<img src="' + FLAG_CDN + code.toLowerCase() + '.png" alt="" width="20" height="15" loading="eager" decoding="async" data-approvefy-phone-flag>' +
          (flagEmoji
            ? '<span class="custom-phone-country-flag-fallback" data-approvefy-phone-flag-fallback>' + flagEmoji + '</span>'
            : '<span class="custom-phone-country-flag-fallback" data-approvefy-phone-flag-fallback>' + escapeHtml(code) + '</span>') +
        '</span>' +
        '<span class="custom-phone-country-dial" data-approvefy-phone-dial-display>' + escapeHtml(dial) + '</span>' +
        '<svg class="custom-phone-country-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"/></svg>' +
      '</div>'
    );
  }

  /** Native <select> under compact face chrome — ISO value, dial in data-dial + hidden phoneCountryCode. */
  function buildPhoneNativeSelectHTML(defaultCountry, uniqueId, fieldLabel) {
    var selected = resolvePhoneCountrySelection(defaultCountry);
    var selectId = 'approvefy-phone-cc-' + String(uniqueId || '0').replace(/[^a-zA-Z0-9_-]/g, '');
    var aria = escapeHtml(fieldLabel || t('selectCountry') || 'Select country');
    var sorted = getPhoneCountriesSortedForSelect();
    var optionsHtml = '';
    for (var i = 0; i < sorted.length; i++) {
      var cp = sorted[i];
      var isSel = cp.c === selected.c;
      optionsHtml +=
        '<option value="' + escapeHtml(cp.c) + '" data-dial="' + escapeHtml(cp.d) + '"' +
        (isSel ? ' selected' : '') + '>' +
        escapeHtml(formatPhoneCountryOptionLabel(cp)) +
        '</option>';
    }
    return {
      selected: selected,
      selectId: selectId,
      html:
        '<div class="custom-phone-country">' +
          buildPhoneCountryFaceHTML(selected) +
          '<select id="' + selectId + '" class="custom-phone-country-select" name="phoneCountryIso" ' +
            'data-approvefy-phone-country data-unique="' + escapeHtml(String(uniqueId || '')) + '" ' +
            'aria-label="' + aria + '" autocomplete="country">' +
            optionsHtml +
          '</select>' +
          '<input type="hidden" name="phoneCountryCode" value="' + escapeHtml(selected.d) + '" data-approvefy-phone-dial>' +
        '</div>',
    };
  }

  // Map Form Builder field types to HTML input types
  function getInputType(fieldType) {
    const k = String(fieldType || '').trim().toLowerCase();
    const map = {
      first_name: 'text',
      last_name: 'text',
      text: 'text',
      textarea: 'text',
      email: 'email',
      password: 'password',
      phone: 'tel',
      number: 'number',
      url: 'url',
      company: 'text',
      company_id: 'text',
      tax_id: 'text',
      date: 'date',
      address: 'text',
      zip_code: 'text',
      city: 'text',
      state: 'text',
      country: 'text'
    };
    return map[k] || 'text';
  }
  
  // Map field type to backend API input name
  function getFieldName(field, index) {
    const t = String(field && field.type != null ? field.type : '').trim().toLowerCase();
    var tk = field && field.translationKey && String(field.translationKey).trim();
    if (t === 'country' && tk && /^custom_field_[a-z0-9]+$/i.test(tk)) return tk;
    const backendMap = {
      first_name: 'firstName',
      last_name: 'lastName',
      email: 'email',
      phone: 'phone',
      company: 'company',
      company_id: 'companyId',
      tax_id: 'taxId',
      password: 'password',
      address: 'address',
      address2: 'address2',
      address_2: 'address2',
      address_line_2: 'address2',
      zip_code: 'zipCode',
      city: 'city',
      state: 'state',
      country: 'country'
    };
    if (backendMap[t]) return backendMap[t];
    if (t === 'company_tax_information') return 'companyTaxInformation';
    // Prefer persistent translationKey so reorder/rename/duplicate-label fields stay unique.
    if (tk && /^custom_field_[a-z0-9]+$/i.test(tk)) return tk;
    return 'custom_' + String(field.label || '').toLowerCase().replace(/\s+/g, '_') + '_' + index;
  }

  /** Stable conditional identity — mirrors app/lib/conditional-logic.ts resolveFieldKey. */
  function getConditionalFieldKey(field) {
    var sk = field && field.sortKey != null ? String(field.sortKey).trim() : '';
    if (sk) return sk;
    var tk = field && field.translationKey != null ? String(field.translationKey).trim() : '';
    if (tk) return tk;
    return String(field && field.type != null ? field.type : '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  }

  function normalizeCondCompareValue(type, raw) {
    var t = String(type || '').toLowerCase();
    if (raw == null) return '';
    if (typeof raw === 'boolean') return raw ? 'true' : 'false';
    if (Array.isArray(raw)) {
      return raw.map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean).join('\u0001');
    }
    var s = String(raw).trim();
    if (t === 'country') s = s.toUpperCase();
    if (t === 'email') s = s.toLowerCase();
    return s;
  }

  function evaluateCondRule(operator, sourceType, sourceValue, compareValue) {
    var type = String(sourceType || '').toLowerCase();
    var left = normalizeCondCompareValue(type, sourceValue);
    var right = normalizeCondCompareValue(type, compareValue == null ? '' : compareValue);
    switch (operator) {
      case 'is_empty': return left === '';
      case 'is_not_empty': return left !== '';
      case 'is_checked':
        if (typeof sourceValue === 'boolean') return sourceValue;
        if (Array.isArray(sourceValue)) return sourceValue.length > 0;
        return left === 'true' || left === 'on' || left === '1' || left === 'yes';
      case 'is_not_checked': return !evaluateCondRule('is_checked', sourceType, sourceValue, compareValue);
      case 'equals': return left === right;
      case 'not_equals': return left !== right;
      case 'contains': return left.indexOf(right) !== -1;
      case 'not_contains': return left.indexOf(right) === -1;
      case 'starts_with': return left.indexOf(right) === 0;
      case 'ends_with': return right === '' ? true : left.slice(-right.length) === right;
      case 'includes': {
        if (Array.isArray(sourceValue)) {
          return sourceValue.map(function (x) { return String(x).trim(); }).indexOf(right) !== -1;
        }
        var parts = left ? left.split('\u0001') : [];
        return parts.indexOf(right) !== -1 || left === right;
      }
      case 'not_includes': return !evaluateCondRule('includes', sourceType, sourceValue, compareValue);
      case 'gt':
      case 'lt':
      case 'gte':
      case 'lte': {
        var a = left === '' ? NaN : Number(left);
        var b = right === '' ? NaN : Number(right);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
        if (operator === 'gt') return a > b;
        if (operator === 'lt') return a < b;
        if (operator === 'gte') return a >= b;
        return a <= b;
      }
      default: return false;
    }
  }

  /** Stash values for fields hidden by conditionals (restored when shown again). */
  var __approvefyCondStash = Object.create(null);

  function readFieldWrapperValue(wrap) {
    if (!wrap) return '';
    var dd = wrap.querySelector('.custom-select-dropdown[data-field-name]');
    if (dd) {
      var hid = dd.querySelector('input[type="hidden"]');
      return hid ? String(hid.value || '') : '';
    }
    var country = wrap.querySelector('.custom-country-select-dropdown input[type="hidden"], .custom-country-select-dropdown input[name="country"]');
    if (country) return String(country.value || '');
    var checks = wrap.querySelectorAll('input[type="checkbox"]:checked');
    if (checks.length) {
      return Array.prototype.map.call(checks, function (c) { return c.value; });
    }
    var radio = wrap.querySelector('input[type="radio"]:checked');
    if (radio) return String(radio.value || '');
    var input = wrap.querySelector('input:not([type="hidden"]):not([type="file"]), textarea, select');
    if (input) return String(input.value || '');
    var hidden = wrap.querySelector('input[type="hidden"]');
    return hidden ? String(hidden.value || '') : '';
  }

  function applyConditionalVisibility(form, fieldsConfig) {
    if (!form || !Array.isArray(fieldsConfig)) return;
    var metaByKey = Object.create(null);
    fieldsConfig.forEach(function (f) {
      if (!f) return;
      metaByKey[getConditionalFieldKey(f)] = f;
    });
    var values = Object.create(null);
    var wraps = form.querySelectorAll('.custom-form-field[data-field-key]');
    Array.prototype.forEach.call(wraps, function (wrap) {
      var key = wrap.getAttribute('data-field-key');
      if (!key) return;
      values[key] = readFieldWrapperValue(wrap);
    });

    var visCache = Object.create(null);
    function isVisible(fieldKey) {
      if (Object.prototype.hasOwnProperty.call(visCache, fieldKey)) return visCache[fieldKey];
      var f = metaByKey[fieldKey];
      var logic = f && f.conditionalLogic;
      if (!logic || logic.enabled !== true || !Array.isArray(logic.rules) || logic.rules.length === 0) {
        visCache[fieldKey] = true;
        return true;
      }
      visCache[fieldKey] = true; // cycle guard
      var results = [];
      for (var i = 0; i < logic.rules.length; i++) {
        var rule = logic.rules[i];
        var srcKey = rule && rule.sourceFieldKey ? String(rule.sourceFieldKey) : '';
        var src = metaByKey[srcKey];
        if (!src || !isVisible(srcKey)) {
          results.push(false);
          continue;
        }
        results.push(evaluateCondRule(rule.operator, src.type, values[srcKey], rule.value));
      }
      var matched = logic.match === 'any'
        ? results.some(Boolean)
        : results.every(Boolean);
      visCache[fieldKey] = matched;
      return matched;
    }

    function restoreCondWrapAttrs(wrap) {
      wrap.classList.remove('approvefy-cond-hidden');
      wrap.removeAttribute('aria-hidden');
      wrap.querySelectorAll('input, textarea, select, button').forEach(function (el) {
        if (el.getAttribute('data-approvefy-cond-disabled') === '1') {
          el.disabled = false;
          el.removeAttribute('data-approvefy-cond-disabled');
        }
        if (el.getAttribute('data-approvefy-cond-required') === '1') {
          el.required = true;
          el.removeAttribute('data-approvefy-cond-required');
        }
      });
    }

    Array.prototype.forEach.call(wraps, function (wrap) {
      var key = wrap.getAttribute('data-field-key');
      if (!key) return;
      var f = metaByKey[key];
      var hasLogic = f && f.conditionalLogic && f.conditionalLogic.enabled === true &&
        Array.isArray(f.conditionalLogic.rules) && f.conditionalLogic.rules.length > 0;
      if (!hasLogic) {
        restoreCondWrapAttrs(wrap);
        return;
      }
      var show = isVisible(key);
      if (show) {
        if (wrap.classList.contains('approvefy-cond-hidden')) {
          var stashed = __approvefyCondStash[key];
          if (stashed != null) {
            var cDd = wrap.querySelector('.custom-country-select-dropdown');
            var sDd = !cDd && wrap.querySelector('.custom-select-dropdown');
            if (cDd && typeof stashed === 'string') setCountrySelectDropdownUI(cDd, stashed, false);
            else if (sDd && typeof stashed === 'string') setCustomSelectDropdownUI(sDd, stashed, false);
            else if (Array.isArray(stashed)) {
              wrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = stashed.indexOf(cb.value) !== -1; });
            } else {
              var rads = wrap.querySelectorAll('input[type="radio"]');
              if (rads.length && typeof stashed === 'string') rads.forEach(function (r) { r.checked = r.value === stashed; });
              else {
                var restoreInput = wrap.querySelector('input:not([type="file"]):not([type="checkbox"]):not([type="radio"]), textarea');
                if (restoreInput && !String(restoreInput.value || '').trim() && typeof stashed === 'string') restoreInput.value = stashed;
              }
            }
          }
        }
        var zoneShow = wrap.querySelector('.custom-file-upload-zone[data-field-name]');
        if (zoneShow) zoneShow.removeAttribute('data-approvefy-cond-skip');
        restoreCondWrapAttrs(wrap);
      } else {
        if (!wrap.classList.contains('approvefy-cond-hidden')) {
          __approvefyCondStash[key] = readFieldWrapperValue(wrap);
        }
        // Mark file zones so submit can skip hidden uploads without touching enhance-local maps.
        var zone = wrap.querySelector('.custom-file-upload-zone[data-field-name]');
        if (zone) zone.setAttribute('data-approvefy-cond-skip', '1');
        wrap.classList.add('approvefy-cond-hidden');
        wrap.setAttribute('aria-hidden', 'true');
        wrap.querySelectorAll('input, textarea, select, button').forEach(function (el) {
          if (el.required) {
            el.required = false;
            el.setAttribute('data-approvefy-cond-required', '1');
          }
          if (!el.disabled) {
            el.disabled = true;
            el.setAttribute('data-approvefy-cond-disabled', '1');
          }
        });
      }
    });
  }

  function initConditionalLogic(form, fieldsConfig) {
    if (!form || form.getAttribute('data-approvefy-cond-bound') === '1') {
      applyConditionalVisibility(form, fieldsConfig);
      return;
    }
    form.setAttribute('data-approvefy-cond-bound', '1');
    var run = function () { applyConditionalVisibility(form, fieldsConfig); };
    form.addEventListener('input', run);
    form.addEventListener('change', run);
    run();
  }

  function getCompanyTaxSubmitName(fieldKey, countryCode) {
    var key = String(fieldKey || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || 'field';
    var cc = String(countryCode || '').trim().toLowerCase() || 'xx';
    return 'cti_' + key + '_' + cc;
  }

  function sanitizeCompanyTaxConfig(raw) {
    var cfg = raw && typeof raw === 'object' ? raw : {};
    var address = cfg.address && typeof cfg.address === 'object' ? cfg.address : {};
    var enabled = address.enabled !== false && address.enabled !== 0;
    var countries = Array.isArray(cfg.countries) ? cfg.countries : [];
    return {
      address: {
        enabled: enabled,
        countrySource: 'internal',
        showAllCountries: address.showAllCountries === true
      },
      showCompany: cfg.showCompany !== false && cfg.showCompany !== 0,
      countries: countries
        .map(function(c) {
          if (!c || typeof c !== 'object') return null;
          var code = String(c.countryCode || '').trim().toUpperCase();
          if (!/^[A-Z]{2}$/.test(code)) return null;
          var fields = Array.isArray(c.fields) ? c.fields : [];
          return {
            countryCode: code,
            fields: fields.filter(function(f) { return f && typeof f === 'object'; })
          };
        })
        .filter(Boolean)
    };
  }

  function buildCompanyTaxInformationHTML(field, index) {
    var displayLabel = translateLabel(field.label, field.translationKey, field.type) || field.label || 'Company Tax Information';
    var cfg = sanitizeCompanyTaxConfig(field.companyTaxInformation || field);
    var html = '<div class="custom-form-field field-w-100 company-tax-information-block" data-field-type="company_tax_information" data-field-index="' + index + '" data-cti-address-enabled="' + (cfg.address.enabled ? 'true' : 'false') + '" data-cti-country-source="' + escapeHtml(cfg.address.countrySource) + '" data-cti-show-company="' + (cfg.showCompany ? 'true' : 'false') + '">';
    html += '<div class="custom-heading-h3">' + escapeHtml(displayLabel) + '</div>';
    if (field.helpText) {
      html += '<p class="custom-help-text">' + escapeHtml(translateFieldHelpText(field) || field.helpText) + '</p>';
    }

    if (cfg.showCompany) {
      var companyLabel = translateLabel('Company', null, 'company') || 'Company';
      var companyPh = translateFieldPlaceholder({ type: 'company', placeholder: '' }, companyLabel) || companyLabel;
      html += '<div class="custom-form-field field-w-100 company-tax-company-field"><label>' + escapeHtml(companyLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="company" data-field-type="company" data-cti-company="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(companyPh) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
    }

    if (cfg.address.enabled) {
      html += '<div class="company-tax-address-fields form-fields-grid">';
      var addr1Label = translateLabel('Address', null, 'address') || 'Address Line 1';
      var addr2Label = (backendTranslations && backendTranslations.address_line_2) || 'Address Line 2';
      var cityLabel = translateLabel('City', null, 'city') || 'City';
      var zipLabel = translateLabel('Zip / Postal Code', null, 'zip_code') || 'Postal Code';
      html += '<div class="custom-form-field field-w-100"><label>' + escapeHtml(addr1Label) + ' <span class="required">*</span></label>' +
        '<input type="text" name="address" data-field-type="address" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(addr1Label) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-100"><label>' + escapeHtml(String(addr2Label)) + '</label>' +
        '<input type="text" name="address2" data-field-type="address2" data-cti-address="1" data-step="' + (field.step || 1) + '" placeholder="' + escapeHtml(String(addr2Label)) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-50"><label>' + escapeHtml(cityLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="city" data-field-type="city" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(cityLabel) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-50"><label>' + escapeHtml(zipLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="zipCode" data-field-type="zip_code" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(zipLabel) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '</div>';
    }

    // Country always shown — drives matching tax fields (Show Address OFF = country only).
    html += '<div class="company-tax-country-field">';
    var countryField = {
      type: 'country',
      label: 'Country',
      required: true,
      step: field.step || 1,
      showAllCountries: cfg.address.showAllCountries === true,
      phoneCountryCode: field.phoneCountryCode,
      width: '100'
    };
    html += buildFieldHTML(countryField, index);
    html += '</div>';

    html += '<div class="company-tax-dynamic-fields" data-cti-dynamic="true"></div>';
    html += '<script type="application/json" class="company-tax-config-json">' +
      JSON.stringify(cfg).replace(/</g, '\\u003c') +
      '</script>';
    html += '</div>';
    return html;
  }

  var DATE_FORMAT_PLACEHOLDERS = {
    dd_slash_mm_yyyy: '05/03/2026',
    mm_slash_dd_yyyy: '03/05/2026',
    yyyy_slash_mm_dd: '2026/03/05',
    yyyy_dash_mm_dd: '2026-03-05',
    dd_dash_mm_yyyy: '05-03-2026',
    mm_dash_dd_yy: '03-05-26',
    dd_dot_mm_yyyy: '05.03.2026',
    yyyymmdd: '20260305',
    dd_short_month_yyyy: '05 Mar 2026',
    d_short_month_yyyy: '5 Mar 2026',
    short_month_dd_yyyy: 'Mar 05, 2026',
    short_month_d_yyyy: 'Mar 5, 2026',
    dd_dash_short_month_yyyy: '05-Mar-2026',
    dd_full_month_yyyy: '05 March 2026',
    full_month_dd_yyyy: 'March 05, 2026',
    d_ordinal_full_month_yyyy: '5th March 2026',
    weekday_full_month_d_yyyy: 'Thursday, March 5, 2026'
  };

  var MONTH_NAMES_FULL = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  var MONTH_NAMES_SHORT = MONTH_NAMES_FULL.map(function (m) { return m.slice(0, 3); });
  var CHEVRON_SVG_HTML = '<svg class="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"/></svg>';

  var TEXT_FORMAT_PATTERNS = {
    numbers: /^[0-9]+$/,
    alphanumeric_no_spaces: /^[a-zA-Z0-9]+$/,
    alphanumeric_with_spaces: /^[a-zA-Z0-9 ]+$/,
    alphanumeric_hyphen_underscore: /^[a-zA-Z0-9 _-]+$/,
    alphabets_no_spaces: /^[a-zA-Z]+$/,
    alphabets_with_spaces: /^[a-zA-Z ]+$/
  };

  var TEXT_FORMAT_SAMPLES = {
    text: 'Hello!',
    numbers: '12345',
    alphanumeric_no_spaces: 'Abc123',
    alphanumeric_with_spaces: 'Abc 123',
    alphanumeric_hyphen_underscore: 'Abc-12_x',
    alphabets_no_spaces: 'Hello',
    alphabets_with_spaces: 'Hello World'
  };

  var TEXT_FORMAT_ERROR_MESSAGES = {
    numbers: 'Please enter numbers only (0-9).',
    alphanumeric_no_spaces: 'Please enter a valid value (e.g. Abc123).',
    alphanumeric_with_spaces: 'Please enter a valid value (e.g. Abc 123).',
    alphanumeric_hyphen_underscore: 'Please enter a valid value (e.g. Abc-12_x).',
    alphabets_no_spaces: 'Please enter a valid value (e.g. Hello).',
    alphabets_with_spaces: 'Please enter a valid value (e.g. Hello World).'
  };

  function getTextFormatSample(formatKey) {
    var fmt = formatKey || 'text';
    return TEXT_FORMAT_SAMPLES[fmt] || null;
  }

  function getTextFormatPlaceholder(formatKey) {
    var sample = getTextFormatSample(formatKey);
    if (!sample || !formatKey || formatKey === 'text') return null;
    return 'e.g. ' + sample;
  }

  function resolveTextFieldPlaceholder(field, displayLabel) {
    var translatedPh = translateFieldPlaceholder(field, '');
    if (translatedPh) return translatedPh;
    var formatPh = getTextFormatPlaceholder(field.textFormat);
    if (formatPh) return formatPh;
    return displayLabel;
  }

  function validateTextFormatValue(value, formatKey) {
    var fmt = formatKey || 'text';
    if (fmt === 'text' || !value) return true;
    var pattern = TEXT_FORMAT_PATTERNS[fmt];
    if (!pattern) return true;
    return pattern.test(value);
  }

  function getTextFormatErrorMessage(formatKey) {
    return TEXT_FORMAT_ERROR_MESSAGES[formatKey] || null;
  }

  function shouldCollectPasswordFromConfig(cfgObj) {
    var auth = (cfgObj && cfgObj.customerAuth) || null;
    if (auth) {
      if (typeof auth.collectRegistrationPassword === 'boolean') {
        return auth.collectRegistrationPassword === true;
      }
      return String(auth.accountVersion || '').toLowerCase() === 'classic';
    }
    return collectRegistrationPasswordFlag === true;
  }

  function rememberCollectRegistrationPassword(cfgObj) {
    collectRegistrationPasswordFlag = shouldCollectPasswordFromConfig(cfgObj || {});
  }

  function getEnabledFormFields(fields, cfgObj) {
    if (!fields || !Array.isArray(fields)) return [];
    var collectPassword = shouldCollectPasswordFromConfig(cfgObj);
    return fields.filter(function(f) {
      if (f && String(f.type || '').toLowerCase() === 'password') {
        return collectPassword;
      }
      return f.enabled !== false;
    });
  }

  function findFormInputByField(formEl, field, enabledIndex) {
    if (!formEl || !field) return null;
    var name = getFieldName(field, enabledIndex);
    try {
      if (typeof CSS !== 'undefined' && CSS.escape) {
        return formEl.querySelector('[name="' + CSS.escape(name) + '"]');
      }
    } catch (cssErr) {
      void cssErr;
    }
    return formEl.querySelector('[name="' + name.replace(/"/g, '\\"') + '"]');
  }

  function hideGlobalFormMessage() {
    var el = document.getElementById('custom-message');
    if (!el) return;
    el.style.display = 'none';
    el.textContent = '';
    el.innerHTML = '';
  }

  function clearAllInlineFieldErrors(formEl) {
    if (!formEl) return;
    formEl.querySelectorAll('.custom-form-field.has-field-error').forEach(function(w) {
      w.classList.remove('has-field-error');
    });
    formEl.querySelectorAll('.custom-field-error').forEach(function(el) {
      el.style.display = 'none';
      el.textContent = '';
    });
    formEl.querySelectorAll('[aria-invalid="true"]').forEach(function(el) {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
    });
  }

  function displayInlineFieldError(input, msg) {
    if (!input || !msg) return false;
    var wrap = input.closest('.custom-form-field');
    if (!wrap) return false;
    var errEl = wrap.querySelector('.custom-field-error');
    if (!errEl) {
      errEl = document.createElement('div');
      errEl.className = 'custom-field-error';
      errEl.setAttribute('role', 'alert');
      wrap.appendChild(errEl);
    }
    var errId = errEl.id || ('approvefy-err-' + Math.random().toString(36).slice(2, 9));
    errEl.id = errId;
    wrap.classList.add('has-field-error');
    errEl.textContent = msg;
    errEl.style.display = 'block';
    var focusEl = (input.type === 'hidden' && wrap.querySelector('.custom-select-trigger, .custom-country-select-trigger')) || input;
    try {
      focusEl.setAttribute('aria-invalid', 'true');
      focusEl.setAttribute('aria-describedby', errId);
    } catch (ariaErr) { void ariaErr; }
    hideGlobalFormMessage();
    try {
      wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (scrollErr) {
      try { wrap.scrollIntoView(); } catch (e2) { void e2; }
    }
    try {
      focusEl.focus({ preventScroll: true });
    } catch (focusErr) {
      if (focusEl.focus) focusEl.focus();
    }
    return true;
  }

  // Phase 07 — advanced validation (mirrors app/lib/field-validation.ts; no merchant RegExp).
  var ADV_VAL_MAX_INPUT = 10000;

  function advCodePointLength(s) {
    var n = 0;
    for (var i = 0; i < s.length; ) {
      var cp = s.codePointAt(i);
      n += 1;
      i += cp > 0xffff ? 2 : 1;
    }
    return n;
  }

  function advIsDigit(ch) { return ch >= '0' && ch <= '9'; }
  function advIsLetter(ch) {
    try { return /^\p{L}$/u.test(ch); } catch (e) { return /^[A-Za-z]$/.test(ch); }
  }

  function advMatchSafePattern(pattern, input) {
    if (!pattern || pattern.length > 64 || advCodePointLength(input) > ADV_VAL_MAX_INPUT) return false;
    if (/[()[\]{}+|^$]/.test(String(pattern).replace(/\\./g, ''))) return false;
    var tokens = [];
    for (var i = 0; i < pattern.length; ) {
      var ch = pattern.charAt(i);
      if (ch === '\\') {
        if (i + 1 >= pattern.length) return false;
        tokens.push({ kind: 'lit', lit: pattern.charAt(i + 1), optional: false });
        i += 2;
        continue;
      }
      if (ch === '?') {
        if (!tokens.length) return false;
        tokens[tokens.length - 1].optional = true;
        i += 1;
        continue;
      }
      if (ch === '#') tokens.push({ kind: 'digit', optional: false });
      else if (ch === '@') tokens.push({ kind: 'letter', optional: false });
      else if (ch === '*') tokens.push({ kind: 'alnum', optional: false });
      else if (ch === '.') tokens.push({ kind: 'any', optional: false });
      else tokens.push({ kind: 'lit', lit: ch, optional: false });
      i += 1;
    }
    var chars = Array.from(input);
    var pos = 0;
    for (var t = 0; t < tokens.length; t++) {
      var tok = tokens[t];
      var c = pos < chars.length ? chars[pos] : null;
      var ok = false;
      if (c != null) {
        if (tok.kind === 'lit') ok = c === tok.lit;
        else if (tok.kind === 'digit') ok = advIsDigit(c);
        else if (tok.kind === 'letter') ok = advIsLetter(c);
        else if (tok.kind === 'alnum') ok = advIsDigit(c) || advIsLetter(c);
        else if (tok.kind === 'any') ok = true;
      }
      if (ok) pos += 1;
      else if (!tok.optional) return false;
    }
    return pos === chars.length;
  }

  function advMatchFormat(input, preset) {
    var ch, i, chars = Array.from(input);
    if (preset === 'digits') {
      for (i = 0; i < chars.length; i++) if (!advIsDigit(chars[i])) return false;
      return chars.length > 0;
    }
    if (preset === 'letters') {
      for (i = 0; i < chars.length; i++) if (!advIsLetter(chars[i])) return false;
      return chars.length > 0;
    }
    if (preset === 'letters_spaces') {
      for (i = 0; i < chars.length; i++) {
        ch = chars[i];
        if (ch !== ' ' && !advIsLetter(ch)) return false;
      }
      return true;
    }
    if (preset === 'alphanumeric') {
      for (i = 0; i < chars.length; i++) {
        ch = chars[i];
        if (!(advIsDigit(ch) || advIsLetter(ch))) return false;
      }
      return chars.length > 0;
    }
    if (preset === 'alphanumeric_spaces') {
      for (i = 0; i < chars.length; i++) {
        ch = chars[i];
        if (ch !== ' ' && !(advIsDigit(ch) || advIsLetter(ch))) return false;
      }
      return true;
    }
    if (preset === 'alphanumeric_hyphen_underscore') {
      for (i = 0; i < chars.length; i++) {
        ch = chars[i];
        if (ch === ' ' || ch === '-' || ch === '_') continue;
        if (!(advIsDigit(ch) || advIsLetter(ch))) return false;
      }
      return true;
    }
    if (preset === 'postal_code') {
      if (advCodePointLength(input) < 2 || advCodePointLength(input) > 16) return false;
      for (i = 0; i < chars.length; i++) {
        ch = chars[i];
        if (ch === ' ' || ch === '-') continue;
        if (!(advIsDigit(ch) || advIsLetter(ch))) return false;
      }
      return true;
    }
    if (preset === 'vat_like' || preset === 'company_id_like') {
      var cleaned = input.replace(/[\s./-]/g, '');
      var min = preset === 'vat_like' ? 4 : 2;
      var max = preset === 'vat_like' ? 20 : 32;
      if (advCodePointLength(cleaned) < min || advCodePointLength(cleaned) > max) return false;
      var cc = Array.from(cleaned);
      for (i = 0; i < cc.length; i++) {
        if (!(advIsDigit(cc[i]) || advIsLetter(cc[i]))) return false;
      }
      return true;
    }
    return true;
  }

  function advDomainMatch(emailDomain, policyDomain, allowSub) {
    var d = String(emailDomain || '').toLowerCase();
    var p = String(policyDomain || '').toLowerCase();
    if (d === p) return true;
    if (!allowSub) return false;
    return d.length > p.length + 1 && d.slice(-(p.length + 1)) === '.' + p;
  }

  function evaluateAdvancedFieldRules(field, rawValue) {
    var validation = field && field.validation;
    if (!validation || !Array.isArray(validation.rules) || !validation.rules.length) return null;
    var customMsg = validation.errorMessage ? String(validation.errorMessage).slice(0, 200) : '';
    var type = String(field.type || '').toLowerCase();
    var rules = validation.rules;
    var allowSub = false;
    for (var a = 0; a < rules.length; a++) {
      if (rules[a] && rules[a].type === 'emailAllowSubdomains' && rules[a].value === true) allowSub = true;
    }
    var str = rawValue == null ? '' : String(rawValue);
    if (str.length > ADV_VAL_MAX_INPUT) return customMsg || 'Value exceeds maximum allowed size.';
    var trimmed = str.trim();
    if (!trimmed) return null;

    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      if (!rule || !rule.type) continue;
      var failMsg = customMsg || 'Please enter a valid value.';
      if (rule.type === 'minLength' && advCodePointLength(trimmed) < Number(rule.value)) return failMsg;
      if (rule.type === 'maxLength' && advCodePointLength(trimmed) > Number(rule.value)) return failMsg;
      if (rule.type === 'format' && !advMatchFormat(trimmed, rule.value)) return failMsg;
      if (rule.type === 'startsWith' && trimmed.indexOf(String(rule.value)) !== 0) return failMsg;
      if (rule.type === 'endsWith' && trimmed.slice(-String(rule.value).length) !== String(rule.value)) return failMsg;
      if (rule.type === 'contains' && trimmed.indexOf(String(rule.value)) === -1) return failMsg;
      if (rule.type === 'safePattern' && !advMatchSafePattern(String(rule.pattern || ''), trimmed)) return failMsg;
      if (rule.type === 'safeCharset') {
        var len = advCodePointLength(trimmed);
        if (rule.minLength != null && len < Number(rule.minLength)) return failMsg;
        if (rule.maxLength != null && len > Number(rule.maxLength)) return failMsg;
        if (!advMatchFormat(trimmed, rule.charset === 'digits' ? 'digits' : rule.charset === 'letters' ? 'letters' : 'alphanumeric') && rule.charset !== 'custom') return failMsg;
        if (rule.charset === 'custom') {
          var set = {};
          var custom = String(rule.customChars || '');
          for (var ci = 0; ci < custom.length; ci++) set[custom.charAt(ci)] = true;
          var chars2 = Array.from(trimmed);
          for (var cj = 0; cj < chars2.length; cj++) if (!set[chars2[cj]]) return failMsg;
        }
      }
      if ((rule.type === 'minValue' || rule.type === 'maxValue' || rule.type === 'integerOnly' || rule.type === 'nonNegative' || rule.type === 'positive' || rule.type === 'decimalPlaces') && (type === 'number' || type === 'text')) {
        if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return failMsg;
        var num = Number(trimmed);
        if (!isFinite(num) || isNaN(num)) return failMsg;
        if (rule.type === 'minValue' && num < Number(rule.value)) return failMsg;
        if (rule.type === 'maxValue' && num > Number(rule.value)) return failMsg;
        if (rule.type === 'integerOnly' && !/^-?\d+$/.test(trimmed)) return failMsg;
        if (rule.type === 'nonNegative' && num < 0) return failMsg;
        if (rule.type === 'positive' && num <= 0) return failMsg;
        if (rule.type === 'decimalPlaces') {
          var parts = trimmed.split('.');
          if ((parts[1] || '').length > Number(rule.value)) return failMsg;
        }
      }
      if ((rule.type === 'minDate' || rule.type === 'maxDate' || rule.type === 'pastOnly' || rule.type === 'futureOnly')) {
        var iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
        if (!iso) return failMsg;
        var today = new Date().toISOString().slice(0, 10);
        if (rule.type === 'minDate' && iso < String(rule.value)) return failMsg;
        if (rule.type === 'maxDate' && iso > String(rule.value)) return failMsg;
        if (rule.type === 'pastOnly' && iso >= today) return failMsg;
        if (rule.type === 'futureOnly' && iso <= today) return failMsg;
      }
      if (rule.type === 'urlHttpsOnly' || rule.type === 'allowedProtocols') {
        try {
          var u = new URL(trimmed);
          var proto = (u.protocol || '').replace(':', '').toLowerCase();
          if (proto === 'javascript' || proto === 'data' || proto === 'file' || proto === 'vbscript') return failMsg;
          if (rule.type === 'urlHttpsOnly' && proto !== 'https') return failMsg;
          if (rule.type === 'allowedProtocols' && Array.isArray(rule.value) && rule.value.indexOf(proto) === -1) return failMsg;
        } catch (urlErr) { return failMsg; }
      }
      if ((rule.type === 'emailAllowDomains' || rule.type === 'emailBlockDomains') && (type === 'email' || type === 'text')) {
        var at = trimmed.lastIndexOf('@');
        if (at < 1) return failMsg;
        var domain = trimmed.slice(at + 1).toLowerCase();
        var list = Array.isArray(rule.value) ? rule.value : [];
        if (rule.type === 'emailAllowDomains') {
          var okAllow = false;
          for (var ei = 0; ei < list.length; ei++) if (advDomainMatch(domain, list[ei], allowSub)) okAllow = true;
          if (!okAllow) return failMsg;
        } else {
          for (var bi = 0; bi < list.length; bi++) if (advDomainMatch(domain, list[bi], allowSub)) return failMsg;
        }
      }
      if (rule.type === 'minSelections' || rule.type === 'maxSelections' || rule.type === 'allowedOptions') {
        // handled for checkbox groups separately where applicable
      }
    }
    return null;
  }

  function showAdvancedValidationErrorNearField(formEl, fieldsConfig, stepFilter) {
    if (!formEl || !fieldsConfig || !fieldsConfig.length) return false;
    var enabled = getEnabledFormFields(fieldsConfig, approvefyInstanceGlobals.__approvefyLastConfig);
    for (var i = 0; i < enabled.length; i++) {
      var field = enabled[i];
      if (!field || !field.validation || !field.validation.rules || !field.validation.rules.length) continue;
      var step = Math.max(1, parseInt(field.step, 10) || 1);
      if (stepFilter != null && step !== stepFilter) continue;
      // Conditional skip: if input wrapper marked skip
      var input = findFormInputByField(formEl, field, i);
      if (isCondSkippedEl(input)) continue;
      var val = input.value;
      if (field.type === 'checkbox') {
        var name = input.name;
        var boxes = formEl.querySelectorAll('input[type="checkbox"][name="' + name.replace(/"/g, '\\"') + '"]');
        var selected = [];
        boxes.forEach(function(b) { if (b.checked) selected.push(b.value); });
        val = selected;
        var rules = field.validation.rules;
        for (var ri = 0; ri < rules.length; ri++) {
          var rr = rules[ri];
          if (rr.type === 'minSelections' && selected.length < Number(rr.value)) {
            return displayInlineFieldError(input, field.validation.errorMessage || 'Select more options.');
          }
          if (rr.type === 'maxSelections' && selected.length > Number(rr.value)) {
            return displayInlineFieldError(input, field.validation.errorMessage || 'Too many options selected.');
          }
        }
        continue;
      }
      var err = evaluateAdvancedFieldRules(field, val);
      if (err) return displayInlineFieldError(input, err);
    }
    return false;
  }

  function showTextFormatErrorNearField(formEl, fieldsConfig, messageOverride) {
    if (!formEl) return false;
    var enabledFields = fieldsConfig ? getEnabledFormFields(fieldsConfig, approvefyInstanceGlobals.__approvefyLastConfig) : [];
    for (var i = 0; i < enabledFields.length; i++) {
      var field = enabledFields[i];
      var type = String(field.type || '').toLowerCase();
      if (type !== 'text' && type !== 'textarea') continue;
      var fmt = field.textFormat || 'text';
      if (fmt === 'text') continue;
      var input = findFormInputByField(formEl, field, i);
      if (isCondSkippedEl(input)) continue;
      var val = (input.value && input.value.trim()) || '';
      if (!val) continue;
      if (validateTextFormatValue(val, fmt)) continue;
      var msg = messageOverride || getTextFormatErrorMessage(fmt);
      if (!msg) msg = 'Please enter a value in the correct format.';
      return displayInlineFieldError(input, msg);
    }

    var inputs = formEl.querySelectorAll('input[data-text-format], textarea[data-text-format]');
    for (var j = 0; j < inputs.length; j++) {
      var inp = inputs[j];
      var attrFmt = inp.getAttribute('data-text-format') || 'text';
      if (attrFmt === 'text') continue;
      var attrVal = (inp.value && inp.value.trim()) || '';
      if (!attrVal || validateTextFormatValue(attrVal, attrFmt)) continue;
      var attrMsg = messageOverride || getTextFormatErrorMessage(attrFmt);
      if (!attrMsg) attrMsg = 'Please enter a value in the correct format.';
      return displayInlineFieldError(inp, attrMsg);
    }

    if (messageOverride) {
      for (var fmtKey in TEXT_FORMAT_PATTERNS) {
        if (getTextFormatErrorMessage(fmtKey) !== messageOverride) continue;
        for (var k = 0; k < inputs.length; k++) {
          var inp2 = inputs[k];
          var val2 = (inp2.value && inp2.value.trim()) || '';
          if (!val2 || validateTextFormatValue(val2, fmtKey)) continue;
          return displayInlineFieldError(inp2, messageOverride);
        }
      }
    }

    return false;
  }

  function parseDateByFormat(str, formatKey) {
    if (!str || typeof str !== 'string') return null;
    var s = str.trim();
    if (!s) return null;
    var d, m, y;
    var parts, monthIdx;

    switch (formatKey) {
      case 'dd_slash_mm_yyyy':
        parts = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'mm_slash_dd_yyyy':
        parts = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (parts) { m = parts[1]; d = parts[2]; y = parts[3]; }
        break;
      case 'yyyy_slash_mm_dd':
        parts = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'yyyy_dash_mm_dd':
        parts = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'dd_dash_mm_yyyy':
        parts = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'mm_dash_dd_yy':
        parts = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2})$/);
        if (parts) { m = parts[1]; d = parts[2]; y = parts[3]; y = parseInt(y, 10) < 50 ? '20' + y : '19' + y; }
        break;
      case 'dd_dot_mm_yyyy':
        parts = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'yyyymmdd':
        parts = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'dd_short_month_yyyy':
      case 'd_short_month_yyyy':
        parts = s.match(/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_SHORT.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'short_month_dd_yyyy':
      case 'short_month_d_yyyy':
        parts = s.match(/^([a-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_SHORT.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      case 'dd_dash_short_month_yyyy':
        parts = s.match(/^(\d{1,2})-([a-z]{3})-(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_SHORT.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'dd_full_month_yyyy':
        parts = s.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_FULL.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'full_month_dd_yyyy':
        parts = s.match(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_FULL.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      case 'd_ordinal_full_month_yyyy':
        parts = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_FULL.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'weekday_full_month_d_yyyy':
        parts = s.match(/^[a-z]+,\s+([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_FULL.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      default:
        return null;
    }

    if (d == null || m == null || y == null) return null;
    var dd = parseInt(d, 10);
    var mm = parseInt(m, 10);
    var yy = parseInt(y, 10);
    if (isNaN(dd) || isNaN(mm) || isNaN(yy) || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    var yStr = String(yy);
    if (yStr.length === 2) yStr = (yy < 50 ? '20' : '19') + yStr;
    var mStr = mm < 10 ? '0' + mm : String(mm);
    var dStr = dd < 10 ? '0' + dd : String(dd);
    return yStr + '-' + mStr + '-' + dStr;
  }

  function formatDateToDisplay(isoYyyyMmDd, formatKey) {
    if (!isoYyyyMmDd || typeof isoYyyyMmDd !== 'string') return '';
    var parts = isoYyyyMmDd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!parts) return '';
    var y = parts[1];
    var m = parts[2];
    var d = parts[3];
    var mm = parseInt(m, 10);
    var dd = parseInt(d, 10);
    var monthShort = MONTH_NAMES_SHORT[mm - 1] ? (MONTH_NAMES_SHORT[mm - 1].charAt(0).toUpperCase() + MONTH_NAMES_SHORT[mm - 1].slice(1)) : '';
    var monthFull = MONTH_NAMES_FULL[mm - 1] ? (MONTH_NAMES_FULL[mm - 1].charAt(0).toUpperCase() + MONTH_NAMES_FULL[mm - 1].slice(1)) : '';
    var ord = (n) => { var j = n % 10, k = n % 100; return n + (j === 1 && k !== 11 ? 'st' : j === 2 && k !== 12 ? 'nd' : j === 3 && k !== 13 ? 'rd' : 'th'); };
    var weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var dateObj = new Date(parseInt(parts[1], 10), mm - 1, dd);
    var weekday = weekdays[dateObj.getDay()];
    switch (formatKey) {
      case 'dd_slash_mm_yyyy': return d + '/' + m + '/' + y;
      case 'mm_slash_dd_yyyy': return m + '/' + d + '/' + y;
      case 'yyyy_slash_mm_dd': return y + '/' + m + '/' + d;
      case 'yyyy_dash_mm_dd': return y + '-' + m + '-' + d;
      case 'dd_dash_mm_yyyy': return d + '-' + m + '-' + y;
      case 'mm_dash_dd_yy': return m + '-' + d + '-' + y.slice(2);
      case 'dd_dot_mm_yyyy': return d + '.' + m + '.' + y;
      case 'yyyymmdd': return y + m + d;
      case 'dd_short_month_yyyy': return d + ' ' + monthShort + ' ' + y;
      case 'd_short_month_yyyy': return String(dd) + ' ' + monthShort + ' ' + y;
      case 'short_month_dd_yyyy': return monthShort + ' ' + d + ', ' + y;
      case 'short_month_d_yyyy': return monthShort + ' ' + dd + ', ' + y;
      case 'dd_dash_short_month_yyyy': return d + '-' + monthShort + '-' + y;
      case 'dd_full_month_yyyy': return d + ' ' + monthFull + ' ' + y;
      case 'full_month_dd_yyyy': return monthFull + ' ' + d + ', ' + y;
      case 'd_ordinal_full_month_yyyy': return ord(dd) + ' ' + monthFull + ' ' + y;
      case 'weekday_full_month_d_yyyy': return weekday + ', ' + monthFull + ' ' + dd + ', ' + y;
      default: return isoYyyyMmDd;
    }
  }
  
  function buildCountryPanelInnerHtml(countryOptions, selIso) {
    var listItemsHtml = '';
    countryOptions.forEach(function (cp) {
      var isSel = cp.c === selIso;
      var locName = getLocalizedCountryName(cp.c, cp.c);
      listItemsHtml += '<div class="custom-country-select-item' + (isSel ? ' active' : '') + '" role="option" aria-selected="' + (isSel ? 'true' : 'false') + '" data-value="' + escapeHtml(cp.c) + '" data-name="' + escapeHtml(locName) + '" data-search="' + escapeHtml((cp.c + ' ' + locName).toLowerCase()) + '">' +
        '<span class="custom-country-select-flag-wrap"><img src="' + FLAG_CDN + cp.c.toLowerCase() + '.png" data-iso="' + escapeHtml(cp.c) + '" alt="" class="custom-country-select-flag" role="presentation" loading="lazy"></span>' +
        '<span class="custom-country-select-item-name">' + escapeHtml(locName) + '</span></div>';
    });
    return (countryOptions.length > 20
      ? '<div class="custom-dropdown-search-wrap"><input type="text" class="custom-country-select-search custom-dropdown-search" placeholder="' + escapeHtml(t('searchCountry') || 'Search country...') + '" autocomplete="off" aria-label="' + escapeHtml(t('searchCountry') || 'Search country') + '"></div>'
      : '') +
      '<div class="custom-country-select-no-results custom-dropdown-no-results">No country found</div>' +
      '<div class="custom-country-select-list-inner custom-dropdown-list-inner">' + listItemsHtml + '</div>';
  }

  function buildDatePickerTailHtml() {
    return '<button type="button" class="custom-date-picker-btn" aria-label="' + escapeHtml(t('openCalendar') || 'Choose date') + '" tabindex="-1">' +
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clip-rule="evenodd"/></svg></button>' +
      '<div class="custom-date-picker" role="dialog" aria-label="' + escapeHtml(t('chooseDate') || 'Choose date') + '" style="display:none;"></div>';
  }

  // Build single field HTML (uses translated labels when locale is French)
  function buildFieldHTML(field, index) {
    if (String(field && field.type || '').toLowerCase() === 'company_tax_information') {
      return buildCompanyTaxInformationHTML(field, index);
    }
    var displayLabel = translateLabel(field.label, field.translationKey, field.type) || field.label;
    const inputType = getInputType(field.type);
    const name = getFieldName(field, index);
    const requiredAttr = field.required ? ' required' : '';
    const requiredStar = field.required ? ' <span class="required">*</span>' : '';
    var fieldKey = getConditionalFieldKey(field);
    var condAttr = ' data-field-key="' + escapeHtml(fieldKey) + '"';
    if (field.conditionalLogic && field.conditionalLogic.enabled === true &&
        Array.isArray(field.conditionalLogic.rules) && field.conditionalLogic.rules.length > 0) {
      condAttr += ' data-approvefy-conditional="1"';
    }

    var translatedHelp = translateFieldHelpText(field);
    var helpHtml = translatedHelp ? '<p class="custom-help-text">' + escapeHtml(translatedHelp) + '</p>' : '';
    var phPhone = translateFieldPlaceholder(field, t('phonePlaceholder'));
    var widthClass = 'field-w-' + (field.width || '100');

    // File upload field (uses drag & drop zone + hidden JS data map)
    if (field.type === 'file_upload') {
      var maxCount = typeof field.maxFileCount === 'number' && field.maxFileCount > 0 ? field.maxFileCount : 1;
      var rawMb = field.maxFileSizeMb != null ? field.maxFileSizeMb : (field.max_file_size_mb != null ? field.max_file_size_mb : 5);
      var maxFileSizeMb = typeof rawMb === 'number' && rawMb > 0 ? rawMb : (typeof rawMb === 'string' ? (parseInt(rawMb, 10) || 5) : 5);
      if (maxFileSizeMb < 1 || maxFileSizeMb > 100) maxFileSizeMb = 5;
      var zoneId = 'file-upload-' + index;
      var uploadLabel = t('uploadClickOrDrag') || 'Click or drag to upload';
      var hintMax = t('uploadHintMax');
      if (!hintMax || hintMax === 'uploadHintMax') hintMax = 'JPG, PNG, PDF \u2014 Max {max} MB';
      var uploadHint = hintMax.replace('{max}', String(maxFileSizeMb)) + (maxCount > 1 ? ' \u00b7 Max ' + maxCount + ' files' : '');
      var multipleAttr = maxCount > 1 ? ' multiple' : '';
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-file-upload-zone" id="' + zoneId + '" data-field-name="' + name + '" data-max-file-count="' + maxCount + '" data-max-file-size-mb="' + maxFileSizeMb + '"' + (field.required ? ' data-required="true"' : '') + '>' +
          '<div class="custom-file-upload-prompt">' +
            '<div class="custom-file-upload-icon" aria-hidden="true">' +
              '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>' +
            '</div>' +
            '<div class="custom-file-upload-text">' + escapeHtml(uploadLabel) + '</div>' +
            '<div class="custom-file-upload-hint">' + escapeHtml(uploadHint) + '</div>' +
          '</div>' +
          '<input type="file" accept=".jpg,.jpeg,.png,.pdf" style="display:none;"' + multipleAttr + ' />' +
          '<div class="custom-file-upload-progress" style="display:none;">' +
            '<span class="custom-file-upload-spinner" aria-hidden="true"></span>' +
            '<div class="custom-file-upload-progress-track">' +
              '<div class="custom-file-upload-progress-bar"></div>' +
            '</div>' +
            '<div class="custom-file-upload-progress-text"></div>' +
          '</div>' +
          '<div class="custom-file-upload-list"></div>' +
        '</div>' +
        '<div class="custom-file-upload-error" id="' + zoneId + '-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'phone') {
      var defaultPhoneCountry = (field.phoneCountryCode && String(field.phoneCountryCode).trim()) ? field.phoneCountryCode : shopCountryCode;
      var phoneSelectId = 'phone-cc-' + index;
      var phoneSelect = buildPhoneNativeSelectHTML(defaultPhoneCountry, phoneSelectId, displayLabel);
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-phone-field" data-approvefy-phone-field>' +
          '<div class="custom-phone-wrapper">' +
            phoneSelect.html +
            '<input type="tel" name="' + name + '" data-field-type="phone" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" data-phone-country="' + escapeHtml(phoneSelect.selected.c) + '"' + requiredAttr + ' placeholder="' + escapeHtml(phPhone) + '">' +
          '</div>' +
        '</div>' +
        '<div class="custom-phone-error" id="phone-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'heading') {
      var hLvl = field.headingLevel === 'h2' || field.headingLevel === 'h4' ? field.headingLevel : 'h3';
      return '<div class="custom-form-field custom-form-heading ' + widthClass + '"' + condAttr + ' data-step="' + (field.step || 1) + '">' +
        '<div class="custom-heading-' + hLvl + '">' + escapeHtml(displayLabel) + '</div>' +
        helpHtml +
      '</div>';
    }

    if (field.type === 'dropdown') {
      var opts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var placeholder = translateFieldPlaceholder(field, t('selectPlaceholder'));
      var listHtml = '';
      opts.forEach(function(o, oi) {
        var parts = readOptionParts(o, oi);
        var label = translateFieldOption(field, o, oi);
        listHtml += '<div class="custom-select-item" role="option" aria-selected="false" data-value="' + escapeHtml(parts.text) + '">' + escapeHtml(label) + '</div>';
      });
      var ddId = 'custom-dd-' + index;
      var reqDataAttr = field.required ? ' data-required="true"' : '';
      var reqInputAttr = field.required ? ' required' : '';
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-select-dropdown" id="' + ddId + '" data-field-name="' + name + '" data-field-type="dropdown" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + reqDataAttr + '>' +
          '<div class="custom-select-trigger" tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox">' +
            '<span class="custom-select-trigger-text placeholder">' + escapeHtml(placeholder) + '</span>' +
            CHEVRON_SVG_HTML +
          '</div>' +
          '<div class="custom-select-list" role="listbox">' + listHtml + '</div>' +
          '<input type="hidden" name="' + name + '" value="" data-initial-value=""' + reqInputAttr + '>' +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'radio') {
      var radioOpts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var radioHtml = '';
      radioOpts.forEach(function(o, oi) {
        var rParts = readOptionParts(o, oi);
        var rLabel = translateFieldOption(field, o, oi);
        radioHtml += '<label class="custom-radio-item"><input type="radio" name="' + name + '" value="' + escapeHtml(rParts.text) + '" data-field-type="radio" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + '><span class="custom-option-label-text">' + escapeHtml(rLabel) + '</span></label>';
      });
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-options-group">' + radioHtml + '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'checkbox') {
      var checkOpts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var minReq = field.minRequired != null ? field.minRequired : (field.required ? 1 : 0);
      var checkboxRequiredStar = (field.required || (field.minRequired != null && field.minRequired >= 1)) ? ' <span class="required">*</span>' : '';
      var checkHtml = '';
      checkOpts.forEach(function(o, idx) {
        var reqAttr = (minReq >= 1 && idx === 0) ? ' required' : '';
        var cParts = readOptionParts(o, idx);
        var cLabel = translateFieldOption(field, o, idx);
        checkHtml += '<label class="custom-checkbox-item"><input type="checkbox" name="' + name + '" value="' + escapeHtml(cParts.text) + '" data-field-type="checkbox" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + reqAttr + '><span class="custom-option-label-text">' + escapeHtml(cLabel) + '</span></label>';
      });
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + checkboxRequiredStar + '</label>' +
        helpHtml +
        '<div class="custom-options-group" data-min-required="' + minReq + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' + checkHtml + '</div>' +
        '<div class="custom-checkbox-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'newsletter') {
      var newsletterChannelMeta = {
        email: { translationKey: 'newsletterOptionEmail', fallback: 'Email marketing' },
        sms: { translationKey: 'newsletterOptionSms', fallback: 'SMS marketing' },
        whatsapp: { translationKey: 'newsletterOptionWhatsapp', fallback: 'WhatsApp marketing' }
      };
      var defaultNewsletterOrder = ['email', 'sms', 'whatsapp'];
      var newsletterOrder = [];
      var seenNewsletterChannels = {};
      if (Array.isArray(field.newsletterChannelOrder)) {
        field.newsletterChannelOrder.forEach(function(rawChannel) {
          var key = String(rawChannel || '').trim().toLowerCase();
          if (!newsletterChannelMeta[key] || seenNewsletterChannels[key]) return;
          seenNewsletterChannels[key] = true;
          newsletterOrder.push(key);
        });
      }
      defaultNewsletterOrder.forEach(function(key) {
        if (!seenNewsletterChannels[key]) newsletterOrder.push(key);
      });
      var channelEnabledMap = field.newsletterChannels && typeof field.newsletterChannels === 'object'
        ? field.newsletterChannels
        : {};
      var isNewsletterChannelShown = function(channelValue) {
        var flag = channelEnabledMap[channelValue];
        if (flag === false || flag === 0 || flag === 'false' || flag === '0' || flag === 'off' || flag === 'no') return false;
        return true;
      };
      var newsletterCheckHtml = '';
      var visibleChannelCount = 0;
      newsletterOrder.forEach(function(channelValue, optionIndex) {
        if (!isNewsletterChannelShown(channelValue)) return;
        visibleChannelCount += 1;
        var meta = newsletterChannelMeta[channelValue];
        var fromOptions =
          field.options &&
          field.options.length > optionIndex &&
          String(field.options[optionIndex] || '').trim()
            ? String(field.options[optionIndex]).trim()
            : '';
        // Prefer merchant-configured labels; fall back to translations, then defaults.
        var channelLabel = fromOptions;
        if (!channelLabel) {
          var translated = t(meta.translationKey);
          if (
            translated &&
            translated !== meta.translationKey &&
            translated !== 'newsletter_option_' + channelValue
          ) {
            channelLabel = translated;
          }
        }
        if (!channelLabel && channelValue === 'email') {
          var legacyYes = t('newsletterOptionYes');
          if (legacyYes && legacyYes !== 'newsletterOptionYes' && legacyYes !== 'newsletter_option_yes') {
            channelLabel = legacyYes;
          }
        }
        if (!channelLabel) channelLabel = meta.fallback;
        newsletterCheckHtml +=
          '<label class="custom-checkbox-item"><input type="checkbox" name="' +
          name +
          '" value="' +
          channelValue +
          '" data-field-type="newsletter" data-marketing-channel="' +
          channelValue +
          '" data-field-label="' +
          escapeHtml(field.label) +
          '" data-step="' +
          (field.step || 1) +
          '"><span class="custom-option-label-text">' +
          escapeHtml(channelLabel) +
          '</span></label>';
      });
      if (visibleChannelCount === 0) return '';
      var newsletterRequired = field.required ? 1 : 0;
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + (newsletterRequired ? ' <span class="required">*</span>' : '') + '</label>' +
        helpHtml +
        '<div class="custom-options-group" data-min-required="' + newsletterRequired + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' +
          newsletterCheckHtml +
        '</div>' +
        '<div class="custom-checkbox-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'textarea') {
      var ph = resolveTextFieldPlaceholder(field, displayLabel);
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<textarea name="' + name + '" rows="4" data-field-type="textarea" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(ph) + '"></textarea>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    var isAddressField = field.type === 'address' || LABEL_TO_KEY[field.label] === 'address';
    if (isAddressField) {
      var addressPh = translateFieldPlaceholder(field, t('addressPlaceholder') || 'Enter your address');
      return '<div class="custom-form-field ' + widthClass + ' address-autocomplete-wrap"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<input type="text" name="' + name + '" data-field-type="address" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" autocomplete="off"' + requiredAttr + ' placeholder="' + escapeHtml(addressPh) + '">' +
        '<ul class="address-autocomplete-list" role="listbox" aria-label="Address suggestions" style="display:none;"></ul>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'country') {
      var countryOptions = getCountryOptionsForAddressField(field);
      var selectedCountry = pickDefaultCountryForField(field);
      var selIso = selectedCountry ? selectedCountry.c : '';
      var triggerText = selectedCountry ? getLocalizedCountryName(selIso, selIso) : t('selectCountry');
      var isSingleCountry = countryOptions.length <= 1;
      var triggerFlagSrc = selIso ? FLAG_CDN + selIso.toLowerCase() + '.png' : '';
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-country-select-dropdown" data-field-name="' + escapeHtml(name) + '" data-field-type="country" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" data-default-country="' + escapeHtml(field.phoneCountryCode || '') + '" data-show-all-countries="' + (field.showAllCountries === true ? 'true' : 'false') + '"' + (isSingleCountry ? ' data-single-option="true"' : '') + '>' +
          '<div class="custom-country-select-trigger"' + (isSingleCountry ? '' : ' tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox"') + '>' +
            (triggerFlagSrc ? '<span class="custom-country-select-trigger-flag"><img src="' + triggerFlagSrc + '" data-iso="' + escapeHtml(selIso) + '" alt="" role="presentation"></span>' : '') +
            '<span class="custom-country-select-trigger-text' + (!selectedCountry ? ' placeholder' : '') + '">' + escapeHtml(triggerText) + '</span>' +
            (isSingleCountry ? '' : CHEVRON_SVG_HTML) +
          '</div>' +
          (isSingleCountry ? '' : '<div class="custom-country-select-list custom-dropdown-panel" role="listbox">' + buildCountryPanelInnerHtml(countryOptions, selIso) + '</div>') +
          '<input type="hidden" name="' + name + '" value="' + escapeHtml(selIso) + '" data-initial-value="' + escapeHtml(selIso) + '"' + requiredAttr + '>' +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'date' && field.dateFormat) {
      var datePh = translateFieldPlaceholder(field, DATE_FORMAT_PLACEHOLDERS[field.dateFormat] || 'YYYY-MM-DD');
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-date-input-wrap" id="custom-date-wrap-' + index + '" data-date-format="' + escapeHtml(field.dateFormat) + '">' +
          '<input type="text" name="' + name + '" data-field-type="date" data-date-format="' + escapeHtml(field.dateFormat) + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(datePh) + '" autocomplete="off">' +
          buildDatePickerTailHtml() +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    var inputPlaceholder = resolveTextFieldPlaceholder(field, displayLabel);
    var acMap = { first_name: 'given-name', last_name: 'family-name', email: 'email', company: 'organization', address2: 'address-line2', city: 'address-level2', state: 'address-level1', zip_code: 'postal-code', password: 'new-password' };
    var acAttr = acMap[field.type] ? ' autocomplete="' + acMap[field.type] + '"' : '';
    return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '>' +
      '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
      helpHtml +
      '<input type="' + inputType + '" name="' + name + '" data-field-type="' + escapeHtml(field.type) + '" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + acAttr + requiredAttr + ' placeholder="' + escapeHtml(inputPlaceholder) + '">' +
      '<div class="custom-field-error" style="display:none;"></div>' +
    '</div>';
  }
  
  function formHasCtiShowCompany(fields) {
    if (!fields || !fields.length) return false;
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (!f || f.enabled === false) continue;
      if (String(f.type || '').toLowerCase() !== 'company_tax_information') continue;
      var cfg = sanitizeCompanyTaxConfig(f.companyTaxInformation || f);
      if (cfg.showCompany) return true;
    }
    return false;
  }

  // Build form HTML - ONLY fields with "Show in form" enabled.
  // Password: Classic Customer Accounts only (customerAuth.collectRegistrationPassword).
  // New Customer Accounts / OTP — never render password inputs even if legacy config still has the field.
  function buildFormFieldsHTML(fields, cfgObj) {
    if (!fields || fields.length === 0) return { html: '', steps: 1 };
    var collectPassword = shouldCollectPasswordFromConfig(cfgObj);
    const enabledFields = fields.filter(function(f) {
      if (f && String(f.type || '').toLowerCase() === 'password') {
        return collectPassword;
      }
      return f.enabled !== false;
    });
    if (enabledFields.length === 0) return { html: '', steps: 1 };
    var skipStandaloneCompany = formHasCtiShowCompany(enabledFields);
    const steps = {};
    let maxStep = 1;
    enabledFields.forEach(function(field, index) {
      const step = field.step || 1;
      maxStep = Math.max(maxStep, step);
      if (!steps[step]) steps[step] = [];
      steps[step].push({ field: field, index: index });
    });
    let html = '';
    const stepCount = maxStep;
    if (stepCount > 1) {
      for (let s = 1; s <= stepCount; s++) {
        const stepFields = steps[s] || [];
        html += '<div class="form-step form-fields-grid" data-step="' + s + '"' + (s > 1 ? ' style="display:none"' : '') + '>';
        stepFields.forEach(function(item) {
          if (skipStandaloneCompany && String(item.field.type || '').toLowerCase() === 'company') return;
          html += buildFieldHTML(item.field, item.index);
        });
        html += '</div>';
      }
    } else {
      html += '<div class="form-fields-grid">';
      enabledFields.forEach(function(field, index) {
        if (skipStandaloneCompany && String(field.type || '').toLowerCase() === 'company') return;
        html += buildFieldHTML(field, index);
      });
      html += '</div>';
    }
    return { html: html, steps: stepCount };
  }
  
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  /** Contact page: set in theme snippet (pages.contact) or defaults to /pages/contact on this storefront. */
  function resolveStorefrontContactHref() {
    var raw = cfg && cfg.contactPageUrl ? String(cfg.contactPageUrl).trim() : '';
    if (!raw) raw = '/pages/contact';
    try {
      if (/^https?:\/\//i.test(raw)) return raw;
      return new URL(raw, window.location.origin).href;
    } catch (e) {
      try {
        return new URL('/pages/contact', window.location.origin).href;
      } catch (e2) {
        return raw.charAt(0) === '/' ? raw : '/' + raw;
      }
    }
  }

  function buildContactSupportMessageHtml(leadKey, leadFallback, ctaKey, ctaFallback) {
    var href = escapeHtml(resolveStorefrontContactHref());
    var leadVal = t(leadKey);
    var lead = String((leadVal && leadVal !== leadKey ? leadVal : '') || leadFallback).replace(/\s+$/, '');
    var ctaVal = t(ctaKey);
    var cta = (ctaVal && ctaVal !== ctaKey ? ctaVal : '') || ctaFallback;
    return (
      '<span class="approvefy-rejected-msg">' +
      escapeHtml(lead) +
      '</span> <a href="' +
      href +
      '" class="approvefy-contact-link">' +
      escapeHtml(cta) +
      '</a><span class="approvefy-rejected-msg-tail">.</span>'
    );
  }

  function buildRejectedRegistrationMessageHtml() {
    return buildContactSupportMessageHtml(
      'emailRegistrationRejectedLead',
      'We have rejected this email. Please',
      'contactUs',
      'Contact us',
    );
  }

  function buildApprovalRemovedSupportMessageHtml() {
    return buildContactSupportMessageHtml(
      'emailApprovalRemovedLead',
      'Your account no longer shows as approved in our records. Please',
      'contactSupport',
      'Contact support',
    );
  }

  /** Logged-in customer has at least one Customer-approval "approved" tag (same rules as checkout guard). */
  function customerHasApprovedTagFromSettings(cas) {
    var raw = cas && cas.approvedTag;
    if (!raw || typeof raw !== 'string') {
      return false;
    }
    var parts = raw.split(',').map(function (s) {
      return String(s || '').trim().toLowerCase();
    }).filter(Boolean);
    if (!parts.length) {
      return false;
    }
    var tags = cfg.customerTags;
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

  /** Pre-fill email (and name) when logged in and not yet carrying the approved tag. */
  function shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig) {
    if (!cfg.customerLoggedIn) {
      return false;
    }
    var cas = formConfig && formConfig.customerApprovalSettings;
    if (!cas || !cas.approvedTag || !String(cas.approvedTag).trim()) {
      return true;
    }
    return !customerHasApprovedTagFromSettings(cas);
  }

  function prefillLoggedInCustomerRegistrationFields(formEl, formConfig) {
    if (!formEl || !shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig)) {
      return;
    }
    var email = typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '';
    if (!email) {
      return;
    }
    var emailInput = formEl.querySelector('input[name="email"]');
    if (emailInput && !String(emailInput.value || '').trim()) {
      emailInput.value = email;
      try {
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        emailInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (evErr) {
        void evErr;
      }
    }
    var fn = typeof cfg.customerFirstName === 'string' ? cfg.customerFirstName.trim() : '';
    var ln = typeof cfg.customerLastName === 'string' ? cfg.customerLastName.trim() : '';
    if (fn) {
      var firstInp = formEl.querySelector('input[name="firstName"]');
      if (firstInp && !String(firstInp.value || '').trim()) {
        firstInp.value = fn;
      }
    }
    if (ln) {
      var lastInp = formEl.querySelector('input[name="lastName"]');
      if (lastInp && !String(lastInp.value || '').trim()) {
        lastInp.value = ln;
      }
    }
  }

  /** Logged-in customers should not edit the account email on storefront registration form. */
  function lockLoggedInCustomerEmailField(formEl) {
    if (!formEl || !cfg.customerLoggedIn) {
      return;
    }
    var emailInput = formEl.querySelector(
      'input[name="email"]:not([type="hidden"]), input[name="email"][type="email"]'
    );
    if (!emailInput) {
      return;
    }
    var lockedValue = String(emailInput.value || cfg.customerEmail || '').trim();
    if (!lockedValue) {
      return;
    }

    // Keep email in payload while showing a true disabled field on UI.
    var hiddenEmail = formEl.querySelector('input[type="hidden"][name="email"][data-email-locked-hidden="true"]');
    if (!hiddenEmail) {
      hiddenEmail = document.createElement('input');
      hiddenEmail.type = 'hidden';
      hiddenEmail.name = 'email';
      hiddenEmail.setAttribute('data-email-locked-hidden', 'true');
      formEl.appendChild(hiddenEmail);
    }
    hiddenEmail.value = lockedValue;

    emailInput.value = lockedValue;
    emailInput.name = 'email_display';
    emailInput.disabled = true;
    emailInput.setAttribute('disabled', 'disabled');
    emailInput.setAttribute('aria-disabled', 'true');
    emailInput.setAttribute('data-email-locked', 'true');
  }

  function pathWithoutLocaleForRegistration(pathname) {
    return stripApprovefyLocalePrefix(pathname || '/');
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
    var stripped = pathWithoutLocaleForRegistration(pathOnly).replace(/\/+$/, '') || '/';
    return stripped.toLowerCase();
  }

  function isAccountRegisterPagePath() {
    return normalizeComparePathForRegistration(window.location.pathname).indexOf('/account/register') !== -1;
  }

  /** App embed injects the form on /account/register — hide duplicate section-block loaders. */
  function reconcileRegisterPageSectionBlocks() {
    if (!isAccountRegisterPagePath()) return;
    document.querySelectorAll('[data-approvefy-registration-block]').forEach(function (block) {
      var section = block.closest('.shopify-section');
      var target = section || block;
      target.style.setProperty('display', 'none', 'important');
      target.setAttribute('data-approvefy-hidden-on-register', '1');
      var mount = block.querySelector('.approvefy-registration-mount');
      if (mount) {
        var loading = mount.querySelector('[data-approvefy-eligibility-loading]');
        if (loading) {
          loading.setAttribute('hidden', 'hidden');
          loading.style.setProperty('display', 'none', 'important');
        }
      }
    });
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

  function markInlineRegistrationMounted(inlineBlock) {
    if (!inlineBlock) return;
    // Outer block is a transparent positioning shell only — never add card class here
    // (card chrome belongs on #custom-registration-container).
    inlineBlock.classList.remove('approvefy-registration');
    inlineBlock.setAttribute('data-approvefy-mounted', '1');
    inlineBlock.setAttribute('data-approvefy-mounted-form-id', readEmbedFormId());
  }

  function approvefyEnsureRegistrationRootClass(el) {
    if (!el) return;
    if (el.classList) el.classList.add('approvefy-registration');
    // Matches Liquid first-paint CSS scope for block-suffixed container ids.
    if (el.setAttribute && !el.getAttribute('data-approvefy-registration-root')) {
      el.setAttribute('data-approvefy-registration-root', '');
    }
  }

  // For inline section blocks, start immediately when the mount exists; otherwise wait for DOM
  // so async-loaded scripts don't exit before `[data-approvefy-registration-block]` is parsed.
  var approvefyInlineMountEarly = document.querySelector('[data-approvefy-registration-block]');
  if (approvefyInlineMountEarly) {
    init(shop);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { init(shop); });
  } else {
    init(shop);
  }
  
  function resolveAuthoritativeRegistrationState(configObj, loggedIn) {
    if (!loggedIn) return 'unauthenticated';
    if (!configObj || typeof configObj !== 'object') return 'loading_error';
    var auth = configObj.customerAuth;
    var experience = auth && typeof auth.experienceState === 'string' ? String(auth.experienceState).trim() : '';
    if (!experience) return 'loading_error';
    if (experience === 'guest') return 'loading_error';
    if (experience === 'approved_b2b_verified' || experience === 'approved_wholesale') return 'approved';
    if (experience === 'rejected') return 'rejected';
    if (
      experience === 'registration_pending' ||
      experience === 'manual_review_required' ||
      experience === 'approval_processing' ||
      experience === 'revocation_incomplete'
    ) {
      return 'pending';
    }
    if (experience === 'authenticated_unregistered') {
      if (configObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      return 'eligible';
    }
    return 'loading_error';
  }

  function registrationMountEl(inlineRootEl) {
    if (inlineRootEl && inlineRootEl.querySelector) {
      return inlineRootEl.querySelector('.approvefy-registration-mount') || inlineRootEl;
    }
    return (
      document.querySelector('[data-approvefy-registration-block] .approvefy-registration-mount') ||
      document.querySelector('[data-approvefy-registration-root]')
    );
  }

  function paintRegistrationInitializing(inlineRootEl) {
    var mount = registrationMountEl(inlineRootEl);
    if (!mount) return;
    if (approvefyInstanceGlobals.__approvefyPreserveResolvedUi && mount.getAttribute('data-approvefy-resolved-state')) return;
    var root = liquidRegistrationRoot(mount) || mount.querySelector('[data-approvefy-registration-root]') || mount;
    if (root) {
      root.setAttribute('data-approvefy-awaiting-eligibility', '1');
      clearLiquidStatusMode(root);
    }
    mount.setAttribute('data-approvefy-awaiting-eligibility', '1');
    setFormHoldHidden(mount, true);
    setRegHidden(mount.querySelector('[data-approvefy-eligibility-fallback]'), true);
    hideStatusSlot(mount);
    var existingLoading = mount.querySelector('[data-approvefy-eligibility-loading]');
    if (existingLoading) {
      setRegHidden(existingLoading, false);
      existingLoading.setAttribute('aria-busy', 'true');
      return;
    }
    var loading = document.createElement('div');
    loading.className = 'approvefy-customer-state-pending';
    loading.setAttribute('data-approvefy-eligibility-loading', '1');
    loading.setAttribute('role', 'status');
    loading.setAttribute('aria-live', 'polite');
    loading.setAttribute('aria-busy', 'true');
    var p = document.createElement('p');
    p.className = 'ap-sr-only';
    p.textContent = 'Loading...';
    loading.appendChild(p);
    var hold = mount.querySelector('[data-approvefy-eligibility-form]');
    if (hold && hold.parentNode) hold.parentNode.insertBefore(loading, hold);
    else if (root) root.appendChild(loading);
    else mount.appendChild(loading);
  }

  function revealEligibleRegistrationForm(inlineRootEl) {
    var mount = registrationMountEl(inlineRootEl);
    if (!mount) return;
    hideCustomerStateChrome(mount, false);
    var err = mount.querySelector('[data-approvefy-eligibility-error]');
    if (err && err.parentNode) err.parentNode.removeChild(err);
    setFormHoldHidden(mount, false);
    mount.removeAttribute('data-approvefy-awaiting-eligibility');
    var root = liquidRegistrationRoot(mount) || mount.querySelector('[data-approvefy-registration-root]') || mount;
    if (root) {
      root.removeAttribute('data-approvefy-awaiting-eligibility');
      clearLiquidStatusMode(root);
      hideStatusSlot(root);
    }
  }

  function paintStatusIntoMount(mount, htmlStr) {
    var liquidRoot = liquidRegistrationRoot(mount);
    if (!liquidRoot) {
      mount.innerHTML = htmlStr;
      return;
    }
    hideCustomerStateChrome(mount, false);
    setFormHoldHidden(mount, true);
    var tmp = document.createElement('div');
    tmp.innerHTML = htmlStr;
    var panel = tmp.querySelector('.approvefy-status-panel') || tmp.firstElementChild;
    var slot = liquidRoot.querySelector('[data-approvefy-customer-state]');
    if (!slot) {
      slot = document.createElement('div');
      slot.setAttribute('data-approvefy-customer-state', '1');
      liquidRoot.appendChild(slot);
    }
    slot.innerHTML = '';
    setRegHidden(slot, false);
    if (panel) {
      var cls = String(panel.className || '').split(/\s+/);
      liquidRoot.classList.add('approvefy-status-mode', 'approvefy-status-panel');
      for (var ci = 0; ci < cls.length; ci++) {
        if (cls[ci].indexOf('approvefy-status-panel--') === 0) liquidRoot.classList.add(cls[ci]);
      }
      var statusName = panel.getAttribute('data-approvefy-status');
      if (statusName) liquidRoot.setAttribute('data-approvefy-status', statusName);
      liquidRoot.setAttribute('data-approvefy-status-mode', '1');
      liquidRoot.setAttribute('role', 'status');
      var inner = panel.querySelector('.approvefy-status-panel__inner');
      if (inner) slot.appendChild(inner);
      else while (panel.firstChild) slot.appendChild(panel.firstChild);
    }
  }

  function paintRegistrationLoadError(inlineRootEl) {
    var mount = registrationMountEl(inlineRootEl);
    if (!mount) return;
    var liquidRoot = liquidRegistrationRoot(mount);
    if (liquidRoot) {
      hideCustomerStateChrome(mount, true);
      clearLiquidStatusMode(liquidRoot);
      hideStatusSlot(liquidRoot);
      setFormHoldHidden(mount, true);
      var fallback = mount.querySelector('[data-approvefy-eligibility-fallback]');
      if (fallback) {
        setRegHidden(fallback, false);
        var retryEl = fallback.querySelector('a,button');
        if (retryEl) {
          retryEl.onclick = function (ev) {
            if (ev && ev.preventDefault) ev.preventDefault();
            refreshConfigAndForm();
          };
        }
      }
      stampResolvedRegistrationUi('loading_error');
      return;
    }
    mount.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'approvefy-registration ap-w-full approvefy-customer-state-retry';
    wrap.setAttribute('data-approvefy-registration-root', '');
    wrap.setAttribute('data-approvefy-eligibility-error', '1');
    wrap.setAttribute('role', 'alert');
    var msg = document.createElement('p');
    msg.className = 'form-description';
    msg.textContent = t('errorOccurred') !== 'errorOccurred' ? t('errorOccurred') : 'An error occurred. Please try again.';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'custom-submit-btn';
    btn.textContent = t('uploadRetry') !== 'uploadRetry' ? t('uploadRetry') : 'Retry';
    btn.onclick = function () {
      refreshConfigAndForm();
    };
    wrap.appendChild(msg);
    wrap.appendChild(btn);
    mount.appendChild(wrap);
    stampResolvedRegistrationUi('loading_error');
  }

  async function init(shopDomain) {
    var initSeq = ++approvefyInitSeq;
    await approvefyLoadI18nModule();
    if (initSeq !== approvefyInitSeq) return;
    var inlineRoot = document.querySelector('[data-approvefy-registration-block]');
    var isRegisterPage = isAccountRegisterPagePath();
    var isInline = !!(inlineRoot && !isRegisterPage);
    var onDedicatedRegistrationPage = isDedicatedRegistrationPagePath(null);
    // Block-suffixed Liquid IDs (custom-registration-container-<blockId>) must still
    // qualify as liquid-first — exact #custom-registration-container misses first paint.
    var liquidContainer =
      (inlineRoot && inlineRoot.querySelector('[data-approvefy-liquid-rendered="1"]')) ||
      document.querySelector('[data-approvefy-liquid-rendered="1"]');
    var liquidSnapshot = liquidContainer ? readLiquidStorefrontSnapshot() : null;
    var selectedFormId = readEmbedFormId();
    var liquidFirstMode = !!(
      liquidContainer &&
      liquidSnapshot &&
      (!selectedFormId || String(liquidSnapshot.formId || '') === selectedFormId)
    );
    if (cfg.customerLoggedIn && !approvefyInstanceGlobals.__approvefyPreserveResolvedUi) {
      paintRegistrationInitializing(inlineRoot);
    }
    if (liquidFirstMode && inlineRoot) {
      markInlineRegistrationMounted(inlineRoot);
      setApprovefyFormActiveState(true, inlineRoot);
      var existingLiquidForm = getRegistrationFormElement();
      if (
        inlineRoot.getAttribute('data-approvefy-mounted') === '1' &&
        existingLiquidForm &&
        existingLiquidForm.getAttribute('data-approvefy-enhanced') === '1' &&
        !cfg.customerLoggedIn
      ) {
        return;
      }
    }

    if (isInline && inlineRoot && !liquidFirstMode) {
      var activeFormId = readEmbedFormId();
      var mountedFormId = inlineRoot.getAttribute('data-approvefy-mounted-form-id') || '';
      if (
        inlineRoot.getAttribute('data-approvefy-mounted') === '1' &&
        mountedFormId === activeFormId
      ) {
        return;
      }
      if (inlineRoot.getAttribute('data-approvefy-mounted') === '1' && mountedFormId !== activeFormId) {
        inlineRoot.removeAttribute('data-approvefy-mounted');
        approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
        clearStoredApprovalConfigCache();
        rebuildConfigPromise();
      }
    }
    if (configPromiseFormId !== selectedFormId) {
      rebuildConfigPromise();
    }
    if (!isInline && approvefyInstanceGlobals.__approvefyRegistrationFormMounted && getRegistrationFormElement()) {
      if (isRegistrationFormDirty()) return;
    }

    /** Page title first, Registration Form app block below — never inject into Page section. */
    if (onDedicatedRegistrationPage && !inlineRoot) {
      approvefyInstance.resetRenderListeners();
      var staleInjected = document.getElementById('custom-registration-container');
      if (staleInjected && staleInjected.parentNode) {
        staleInjected.parentNode.removeChild(staleInjected);
      }
      setApprovefyFormActiveState(false);
      return;
    }

    // Find the main content area and the existing Shopify registration form
    const mainContent =
      document.querySelector('#MainContent') ||
      document.querySelector('main') ||
      (isInline ? null : document.body);
    if (!mainContent && !isInline) {
      return;
    }
    const existingRegisterForm = mainContent
      ? mainContent.querySelector('form[action*="/account"]')
      : null;

    // Optional existing container if we've already rendered once
    let container = document.getElementById('custom-registration-container');

    let formFieldsHTML = '';
    let hasConfig = false;
    var config = null;
    var liquidEnhanceOnly = false;

    var liquidComplexFieldsUpgrade = false;
    if (liquidFirstMode) {
      config = configFromLiquidSnapshot(liquidSnapshot);
      if (config) {
        hasConfig = true;
        liquidEnhanceOnly = true;
        approvefyInstanceGlobals.__registrationFormType = (config.formType || '').toLowerCase();
        approvefyInstanceGlobals.__registrationFormSteps = 1;
        if (config.translations && typeof config.translations === 'object') {
          backendTranslations = config.translations;
        }
        if (typeof config.customCss === 'string' && config.customCss.trim().length > 0) {
          backendCustomCss = String(config.customCss);
        }
      }
    }

    // NOTE: redirectSignInLinksToFormPage=false must NOT bounce visitors off the
    // registration page. That setting only controls pre-login account-icon rewrites.
    // Bouncing to Shopify.routes.root (e.g. /en) broke post-login return_to → /pages/customer-registration.

    try {
      // Liquid-first guests: form HTML is already visible. Logged-in customers wait for
      // authenticated shop-scoped customerAuth before any form or status UI is shown.
      var embedFormIdForCache = readEmbedFormId();
      var cachedConfig = embedFormIdForCache ? null : readCachedConfig();
      var networkConfig = null;
      var mustAwaitCustomerAuth = !!cfg.customerLoggedIn;
      if (mustAwaitCustomerAuth) {
        networkConfig = await configPromise;
        if (initSeq !== approvefyInitSeq) return;
      } else if (liquidFirstMode) {
        if (cachedConfig && typeof cachedConfig === 'object') {
          networkConfig = cachedConfig;
          if (!isShopifyDesignMode()) {
            reconcileCachedConfigWithNetwork(cachedConfig, initSeq);
          }
        } else if (configPromise) {
          configPromise
            .then(function (fresh) {
              if (initSeq !== approvefyInitSeq || !fresh || typeof fresh !== 'object') return;
              if (fresh.customerApprovalSettings) {
                config.customerApprovalSettings = Object.assign(
                  {},
                  config.customerApprovalSettings || {},
                  fresh.customerApprovalSettings,
                );
              }
              if (fresh.translations && typeof fresh.translations === 'object') {
                backendTranslations = fresh.translations;
              }
              enableLiquidSubmitWhenReady(getRegistrationFormElement());
            })
            .catch(function () {
              enableLiquidSubmitWhenReady(getRegistrationFormElement());
            });
        }
      } else if (cachedConfig && typeof cachedConfig === 'object') {
        networkConfig = cachedConfig;
        if (!isShopifyDesignMode()) {
          reconcileCachedConfigWithNetwork(cachedConfig, initSeq);
        }
      } else {
        networkConfig = await configPromise;
      }

      if (networkConfig && typeof networkConfig === 'object') {
        if (liquidFirstMode && config) {
          config = Object.assign({}, config, networkConfig, {
            fields: Array.isArray(networkConfig.fields) && networkConfig.fields.length
              ? networkConfig.fields
              : config.fields,
            __fromLiquidSnapshot: true,
            __snapshotRevision: config.__snapshotRevision,
          });
        } else {
          config = networkConfig;
        }
      }
      if (!config) throw new Error('Approvefy config unavailable');
      approvefyInstanceGlobals.__approvefyLastConfig = config;
      rememberCollectRegistrationPassword(config);
      var embedFormId = readEmbedFormId();
      if (config.formPlanLocked) {
        approvefyInstanceGlobals.__approvefyFormPlanLockedMessage =
          (typeof config.formPlanLockedMessage === 'string' && config.formPlanLockedMessage.trim()) ||
          'This registration form is not available on your current plan. Clear Form to display in the theme editor or use your active form ID.';
      } else if (config.formNotFound && embedFormId) {
        approvefyInstanceGlobals.__approvefyFormPlanLockedMessage = isShopifyDesignMode()
          ? 'Form ID "' + embedFormId + '" was not found or is disabled. Copy an enabled Form ID from Approvefy → Form Configuration, or leave Form ID blank for the default form.'
          : t('formUnavailable');
      } else {
        approvefyInstanceGlobals.__approvefyFormPlanLockedMessage = '';
      }
      if (config.shopCountryCode) shopCountryCode = config.shopCountryCode;
      if (config.marketCountryCodes) {
        var normalizedMarkets = normalizeMarketCountryCodes(config.marketCountryCodes);
        // Never wipe Liquid Markets with an empty API list — that forced the worldwide fallback.
        if (normalizedMarkets && normalizedMarkets.length) {
          marketCountryCodes = normalizedMarkets;
        }
      }
      if (config.translations && typeof config.translations === 'object') {
        var cfgLocale = config.locale
          ? normalizeStorefrontLocalePrimary(config.locale)
          : '';
        if (!cfgLocale || cfgLocale === locale) {
          backendTranslations = config.translations;
        }
        // Stale locale payload: keep prior pack until a matching response arrives.
      }
      if (typeof config.customCss === 'string' && config.customCss.trim().length > 0) {
        backendCustomCss = String(config.customCss);
      }
      if (liquidEnhanceOnly) {
        hasConfig = true;
        var needsComplexUpgrade = Array.isArray(config.fields) && config.fields.some(function (f) {
          if (!f || f.enabled === false) return false;
          return (Number(f.step) || 1) > 1 || String(f.type || '').toLowerCase() === 'company_tax_information';
        });
        if (needsComplexUpgrade) {
          liquidComplexFieldsUpgrade = true;
          var upgFormType = (config.formType || '').toLowerCase();
          var upgResult = buildFormFieldsHTML(config.fields, config);
          formFieldsHTML = upgResult.html;
          approvefyInstanceGlobals.__registrationFormSteps = upgResult.steps;
          approvefyInstanceGlobals.__registrationFormType = upgFormType;
        }
      } else if (
        cfg.customerLoggedIn &&
        resolveAuthoritativeRegistrationState(config, true) !== 'eligible'
      ) {
        hasConfig = true;
      } else if (config.fields && Array.isArray(config.fields) && config.fields.length > 0) {
        if (!(config.formPlanLocked || (config.formNotFound && embedFormId))) {
          var formType = (config.formType || '').toLowerCase();
          const formResult = buildFormFieldsHTML(config.fields, config);
          formFieldsHTML = formResult.html;
          hasConfig = formFieldsHTML.length > 0;
          approvefyInstanceGlobals.__registrationFormSteps = formResult.steps;
          approvefyInstanceGlobals.__registrationFormType = formType;
        }
      }
    } catch (e) {
      if (cfg.customerLoggedIn) {
        if (initSeq !== approvefyInitSeq) return;
        approvefyInstance.resetRenderListeners();
        paintRegistrationLoadError(inlineRoot);
        return;
      }
      if (liquidFirstMode && config) {
        hasConfig = true;
        liquidEnhanceOnly = true;
      }
    } finally {
      reconcileRegisterPageSectionBlocks();
    }

    if (initSeq !== approvefyInitSeq) return;
    approvefyInstance.resetRenderListeners();

    if (cfg.customerLoggedIn) {
      var resolvedUiState = resolveAuthoritativeRegistrationState(config, true);
      if (resolvedUiState === 'loading_error') {
        paintRegistrationLoadError(inlineRoot);
        return;
      }
    }

    if (config && typeof config === 'object') {
      var cas0 = config.customerApprovalSettings;
      var casDefaults = {
        approvalMode: 'manual',
        afterSubmit: 'message',
        redirectUrl: '',
        successMessage: '',
        approvedTag: 'status:approved',
        redirectGuestsFromCheckout: true,
        guestCheckoutRedirectUrl: '/pages/customer-registration',
        blockLoggedInWithoutApprovedTag: true,
        loggedInCheckoutBlockedMessage: '',
        showAuthTabsOnRegistration: true,
        redirectSignInLinksToFormPage: true,
        showAutoApprovalOptOut: true,
        automatedDecisionPossible: false
      };
      if (!cas0 || typeof cas0 !== 'object' || Array.isArray(cas0)) {
        config.customerApprovalSettings = casDefaults;
      } else {
        config.customerApprovalSettings = Object.assign({}, casDefaults, cas0);
        [
          'redirectGuestsFromCheckout',
          'blockLoggedInWithoutApprovedTag',
          'redirectSignInLinksToFormPage',
          'showAuthTabsOnRegistration',
          'showAutoApprovalOptOut',
          'automatedDecisionPossible',
        ].forEach(function (boolKey) {
          if (typeof cas0[boolKey] !== 'boolean') {
            config.customerApprovalSettings[boolKey] = casDefaults[boolKey];
          }
        });
        if (!String(config.customerApprovalSettings.approvedTag || '').trim()) {
          config.customerApprovalSettings.approvedTag = casDefaults.approvedTag;
        }
      }
      try {
        var casOpt = config.customerApprovalSettings || {};
        var showOptOut =
          casOpt.showAutoApprovalOptOut !== false &&
          (casOpt.automatedDecisionPossible === true ||
            String(casOpt.approvalMode || '').toLowerCase() === 'auto');
        var optRoots = document.querySelectorAll('[data-approvefy-auto-opt-out]');
        for (var oi = 0; oi < optRoots.length; oi++) {
          var optEl = optRoots[oi];
          if (showOptOut) {
            optEl.removeAttribute('hidden');
            optEl.style.display = '';
          } else {
            optEl.setAttribute('hidden', 'hidden');
            optEl.style.display = 'none';
            var optInput = optEl.querySelector('[data-approvefy-auto-opt-out-input]');
            if (optInput) optInput.checked = false;
          }
        }
      } catch (eOptOut) {
        void eOptOut;
      }
      if (config.settingsUpdatedAt && window.sessionStorage) {
        try {
          sessionStorage.setItem(
            'approvefy_settings_revision_' + shop,
            String(config.settingsUpdatedAt)
          );
        } catch (eStoreRev) {
          void eStoreRev;
        }
      }
    }

    // If there is no active configuration, leave the native Shopify form as-is (register page), or show a message in the section block.
    if (!hasConfig) {
      setApprovefyFormActiveState(false, inlineRoot);
      if (isRegisterPage) {
        reconcileRegisterPageSectionBlocks();
      }
      if (isInline && inlineRoot) {
        var mountEmpty = inlineRoot.querySelector('.approvefy-registration-mount');
        if (
          mountEmpty &&
          (readEmbedFormId() || !mountEmpty.querySelector('[data-approvefy-liquid-rendered="1"]'))
        ) {
          var planLockedMsg =
            approvefyInstanceGlobals.__approvefyFormPlanLockedMessage ||
            (config && typeof config.formPlanLockedMessage === 'string' ? config.formPlanLockedMessage : '');
          mountEmpty.innerHTML =
            '<p class="approvefy-form-not-configured" style="padding:12px;border-radius:8px;background:#fef3c7;color:#92400e;">' +
            escapeHtml(
              planLockedMsg && readEmbedFormId() ? planLockedMsg : t('formNotConfigured')
            ) +
            '</p>';
        }
      }
      return;
    }

    // We have a configured form: build markup, then activate scoped form state after mount.
    // Liquid-first mode keeps Shopify HTML and only binds progressive enhancement below.

    function getLoggedInPendingSessionKey() {
      var id = cfg.shopifyLoggedInCustomerId;
      var suf = id != null && String(id) !== '' ? String(id) : '0';
      return 'approvefy_logged_in_pending_submit_' + suf;
    }
    function setLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage && cfg.customerLoggedIn) {
          sessionStorage.setItem(getLoggedInPendingSessionKey(), '1');
        }
      } catch (eSess) {
        void eSess;
      }
    }
    function clearLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage) sessionStorage.removeItem(getLoggedInPendingSessionKey());
      } catch (eClr) {
        void eClr;
      }
    }

    const stepCount = approvefyInstanceGlobals.__registrationFormSteps || 1;
    var initialStepPct = stepCount > 1 ? Math.min(100, Math.round((1 / stepCount) * 100)) : 0;
    var showStorefrontStepProgress = stepCount > 1 && config && config.showProgressBar !== false;
    var stepNavHTML = '';
    if (stepCount > 1) {
      var pctLabel0 = (t('progressComplete') || '{pct}% complete').replace('{pct}', String(initialStepPct));
      var progressBlock = showStorefrontStepProgress
        ? '<div class="approvefy-step-progress" id="step-progress-root" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + initialStepPct + '" aria-label="' + escapeHtml(pctLabel0) + '">' +
          '<div class="approvefy-step-progress-track" id="step-progress-track">' +
          '<div class="approvefy-step-progress-bar" id="step-progress-bar" style="width:' + initialStepPct + '%"></div>' +
          '</div>' +
          '<span class="approvefy-step-progress-text" id="step-progress-text">' + escapeHtml(pctLabel0) + '</span>' +
          '</div>'
        : '';
      stepNavHTML =
        '<div class="approvefy-step-nav-wrap">' +
        progressBlock +
        '<div class="form-step-nav" style="display:flex;justify-content:space-between;align-items:center;margin:20px 0;flex-wrap:wrap;gap:12px">' +
        '<button type="button" class="step-prev-btn custom-submit-btn" style="max-width:140px" id="step-prev-btn" disabled>' + escapeHtml(t('previous')) + '</button>' +
        '<span id="step-indicator">' + escapeHtml(t('stepOf')) + ' 1 ' + t('of') + ' ' + stepCount + '</span>' +
        '<button type="button" class="step-next-btn custom-submit-btn" style="max-width:140px" id="step-next-btn">' + escapeHtml(t('next')) + '</button>' +
        '</div></div>';
    }
    
    var headingFromApi = config ? config.storefrontHeading : null;
    var descFromApi = config ? config.storefrontDescription : null;
    var submitFromApi = config ? config.storefrontSubmitButtonText : null;
    /** Explicit empty string from Form Builder = hide; null/undefined = use defaults. */
    var headingCleared = headingFromApi === '';
    var descCleared = descFromApi === '';
    var cfgHeading =
      !headingCleared && typeof headingFromApi === 'string' ? String(headingFromApi).trim() : '';
    var cfgDesc =
      !descCleared && typeof descFromApi === 'string' ? String(descFromApi).trim() : '';
    var cfgSubmitBtn = typeof submitFromApi === 'string' ? String(submitFromApi).trim() : '';
    var blockHeading =
      isInline && inlineRoot && inlineRoot.getAttribute('data-heading')
        ? String(inlineRoot.getAttribute('data-heading') || '').trim()
        : '';
    var blockDescription =
      isInline && inlineRoot && inlineRoot.getAttribute('data-description')
        ? String(inlineRoot.getAttribute('data-description') || '').trim()
        : '';
    var hasBuilderStorefrontCopy = !!(cfgHeading || cfgDesc);
    var hasThemeBlockCopy = !!(blockHeading || blockDescription);
    var skipFormHeader =
      isInline && isDedicatedRegistrationPagePath(config && config.customerApprovalSettings) && !hasBuilderStorefrontCopy && hasThemeBlockCopy;
    var isCompanyForm = (config && config.formType || approvefyInstanceGlobals.__registrationFormType || '').toLowerCase() === 'company';
    var BUILTIN_EN_COMPANY_HEADING = 'B2B Company';
    var BUILTIN_EN_COMPANY_DESC =
      'Please fill out the information below to register your company. Your application will be reviewed by our team.';
    var BUILTIN_EN_COMPANY_DESC_SHORT = 'Complete the form below to register your company.';
    var BUILTIN_EN_ACCOUNT_HEADING = 'Create Your Account';
    var BUILTIN_EN_FORM_DESC =
      'Please fill out the information below to create your account. Your registration will be reviewed by our team.';
    /** Map any-language built-in heading/description/submit → t() key (so FR saved copy still localizes on /en/). */
    var BUILTIN_HEADING_TO_KEY = {};
    var BUILTIN_DESC_TO_KEY = {};
    var BUILTIN_SUBMIT_LABELS = { Submit: true };
    (function buildBuiltinCopyMaps() {
      function addHeading(text, key) {
        var v = String(text || '').trim();
        if (v) BUILTIN_HEADING_TO_KEY[v] = key;
      }
      function addDesc(text, key) {
        var v = String(text || '').trim();
        if (v) BUILTIN_DESC_TO_KEY[v] = key;
      }
      function addSubmit(text) {
        var v = String(text || '').trim();
        if (v) BUILTIN_SUBMIT_LABELS[v] = true;
      }
      addHeading(BUILTIN_EN_ACCOUNT_HEADING, 'createYourAccount');
      addHeading(BUILTIN_EN_COMPANY_HEADING, 'b2bCompanyHeading');
      addDesc(BUILTIN_EN_FORM_DESC, 'formDescription');
      addDesc(BUILTIN_EN_COMPANY_DESC, 'b2bCompanyDescription');
      addDesc(BUILTIN_EN_COMPANY_DESC_SHORT, 'b2bCompanyDescription');
      addDesc('Remplissez le formulaire ci-dessous pour enregistrer votre entreprise.', 'b2bCompanyDescription');
      Object.keys(TRANSLATIONS).forEach(function (lang) {
        var pack = TRANSLATIONS[lang] || {};
        addHeading(pack.createYourAccount, 'createYourAccount');
        addHeading(pack.b2bCompanyHeading, 'b2bCompanyHeading');
        addDesc(pack.formDescription, 'formDescription');
        addDesc(pack.b2bCompanyDescription, 'b2bCompanyDescription');
        addSubmit(pack.submit);
      });
      if (backendTranslations) {
        addHeading(backendTranslations.create_your_account, 'createYourAccount');
        addHeading(backendTranslations.b2b_company_heading, 'b2bCompanyHeading');
        addDesc(backendTranslations.form_description, 'formDescription');
        addDesc(backendTranslations.b2b_company_description, 'b2bCompanyDescription');
        addSubmit(backendTranslations.submit);
      }
    })();
    function isBuiltinStorefrontHeading(text) {
      var v = (text || '').trim();
      if (!v) return true;
      return !!BUILTIN_HEADING_TO_KEY[v];
    }
    function isBuiltinStorefrontDescription(text) {
      var v = (text || '').trim();
      if (!v) return true;
      return !!BUILTIN_DESC_TO_KEY[v];
    }
    function translateBuiltinHeading(text) {
      var v = (text || '').trim();
      var key = BUILTIN_HEADING_TO_KEY[v];
      if (key) return t(key);
      return isCompanyForm ? t('b2bCompanyHeading') : t('createYourAccount');
    }
    function translateBuiltinDescription(text) {
      var v = (text || '').trim();
      var key = BUILTIN_DESC_TO_KEY[v];
      if (key) return t(key);
      return isCompanyForm ? t('b2bCompanyDescription') : t('formDescription');
    }
    // Priority: Form Builder API copy (custom or builtin/localized) > theme block
    // data-heading/description. Theme block values are page-title fallbacks only when
    // the builder did not send storefront heading/description for this form.
    var h2Text = '';
    if (headingCleared) {
      h2Text = '';
    } else if (cfgHeading) {
      h2Text = isBuiltinStorefrontHeading(cfgHeading)
        ? escapeHtml(translateBuiltinHeading(cfgHeading))
        : escapeHtml(cfgHeading);
    } else if (!skipFormHeader && blockHeading) {
      h2Text = escapeHtml(blockHeading);
    } else if (!skipFormHeader) {
      h2Text = escapeHtml(translateBuiltinHeading(''));
    }
    var descText = '';
    if (descCleared) {
      descText = '';
    } else if (cfgDesc) {
      descText = isBuiltinStorefrontDescription(cfgDesc)
        ? escapeHtml(translateBuiltinDescription(cfgDesc))
        : escapeHtml(cfgDesc);
    } else if (!skipFormHeader && blockDescription) {
      descText = escapeHtml(blockDescription);
    } else if (!skipFormHeader) {
      descText = escapeHtml(translateBuiltinDescription(''));
    }
    function isBuiltinSubmitButton(text) {
      var v = (text || '').trim();
      return !v || !!BUILTIN_SUBMIT_LABELS[v];
    }
    var submitLabel = isBuiltinSubmitButton(cfgSubmitBtn) ? (t('submit') || 'Submit') : cfgSubmitBtn;
    var formHeaderHtml = '';
    if (!skipFormHeader && (h2Text || descText)) {
      formHeaderHtml =
        (h2Text ? '<h2 class="approvefy-form-title">' + h2Text + '</h2>' : '') +
        (descText ? '<p class="approvefy-form-description form-description">' + descText + '</p>' : '');
    }
    var registrationUiState = resolveAuthoritativeRegistrationState(config, !!cfg.customerLoggedIn);
    var customerAlreadyApproved =
      cfg.customerLoggedIn && registrationUiState === 'approved';

    function storefrontAccountPath(segment) {
      var suffix = segment ? '/account/' + segment : '/account';
      var path = window.location.pathname || '';
      var regMarker = '/account/register';
      var regIdx = path.indexOf(regMarker);
      if (regIdx !== -1) {
        return path.slice(0, regIdx) + suffix + path.slice(regIdx + regMarker.length);
      }
      var loginMarker = '/account/login';
      var loginIdx = path.indexOf(loginMarker);
      if (loginIdx !== -1) {
        return path.slice(0, loginIdx) + suffix + path.slice(loginIdx + loginMarker.length);
      }
      var pref = path.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + suffix;
      return suffix;
    }
    function storefrontCustomerAccountHref() {
      return storefrontAccountPath('');
    }

    var shopifyLoginHref = storefrontAccountPath('login');
    try {
      var spLoginEarly = new URLSearchParams(window.location.search || '');
      spLoginEarly.delete('view');
      var restLoginEarly = spLoginEarly.toString();
      if (restLoginEarly) shopifyLoginHref += '?' + restLoginEarly;
    } catch (eLoginHref) {
      void eLoginHref;
    }

    var approvefyStatusRefreshSeq = 0;
    var approvefyStatusRefreshInFlight = false;

    function storefrontHomeHref() {
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
          return String(window.Shopify.routes.root);
        }
      } catch (eHome) {
        void eHome;
      }
      var pref = (window.location.pathname || '').match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + '/';
      return '/';
    }

    function statusIconSvg(kind) {
      var p = kind === 'approved'
        ? '<path d="m8.25 12.25 2.25 2.25L15.75 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
        : kind === 'rejected'
          ? '<path d="m9 9 6 6M15 9l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'
          : '<path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
      return '<svg class="approvefy-status-panel__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
        '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.5"/>' + p + '</svg>';
    }

    function tOr(key, fallback) {
      var v = t(key);
      if (!v || v === key) return fallback;
      return v;
    }

    /**
     * Unified customer registration status panel (Liquid-first + JS hydrate share markup).
     * opts: {
     *   status: 'pending'|'processing'|'approved'|'rejected'|'guest_submitted'|'guest_auto_approved',
     *   heading, body, bodyHtml,
     *   primaryHref, primaryLabel, primaryLoginAttr,
     *   secondaryMode: 'refresh'|'login'|null,
     *   secondaryLabel, secondaryHref
     * }
     */
    function buildCustomerStatusPanelHtml(opts) {
      opts = opts || {};
      var status = String(opts.status || 'pending');
      var iconKind =
        status === 'approved' || status === 'guest_auto_approved'
          ? 'approved'
          : status === 'rejected'
            ? 'rejected'
            : status === 'processing'
              ? 'processing'
              : 'pending';
      var heading = String(opts.heading || '').trim();
      var body = String(opts.body || '').trim();
      var bodyHtml = typeof opts.bodyHtml === 'string' ? opts.bodyHtml : '';
      var bodyBlock = bodyHtml
        ? '<div class="approvefy-status-panel__body approvefy-status-panel__body--html">' + bodyHtml + '</div>'
        : '<p class="approvefy-status-panel__body">' + escapeHtml(body) + '</p>';

      var actions = '';
      if (opts.primaryHref && opts.primaryLabel) {
        var loginAttr = opts.primaryLoginAttr
          ? ' data-approvefy-intentional-login="1"'
          : '';
        actions +=
          '<a href="' +
          escapeHtml(opts.primaryHref) +
          '" class="custom-submit-btn approvefy-status-panel__btn"' +
          loginAttr +
          '>' +
          escapeHtml(opts.primaryLabel) +
          '</a>';
      }
      if (opts.secondaryMode === 'refresh') {
        actions +=
          '<button type="button" class="approvefy-status-panel__secondary" data-approvefy-status-refresh="1">' +
          escapeHtml(opts.secondaryLabel || tOr('checkApplicationStatus', 'Check application status')) +
          '</button>';
      } else if (opts.secondaryMode === 'login' && opts.secondaryHref) {
        actions +=
          '<a href="' +
          escapeHtml(opts.secondaryHref) +
          '" class="approvefy-status-panel__secondary" data-approvefy-intentional-login="1">' +
          escapeHtml(opts.secondaryLabel || tOr('checkApplicationStatus', 'Check application status')) +
          '</a>';
      }

      return (
        '<div id="custom-registration-container" class="approvefy-registration ap-w-full approvefy-status-mode approvefy-status-panel approvefy-status-panel--' +
        escapeHtml(status) +
        '" data-approvefy-registration-root="" data-approvefy-status="' +
        escapeHtml(status) +
        '" data-approvefy-status-mode="1" role="status">' +
        '<div class="approvefy-status-panel__inner ap-mx-auto ap-w-full ap-text-center">' +
        '<div class="approvefy-status-panel__icon" aria-hidden="true">' +
        statusIconSvg(iconKind) +
        '</div>' +
        '<h2 class="approvefy-status-panel__title">' +
        escapeHtml(heading) +
        '</h2>' +
        bodyBlock +
        (actions
          ? '<div class="approvefy-status-panel__actions">' + actions + '</div>'
          : '') +
        '<p class="approvefy-status-panel__refresh-msg" data-approvefy-status-refresh-msg hidden></p>' +
        '</div></div>'
      );
    }

    /**
     * Authoritative status presentation — heading/body/actions share one lifecycle state.
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
    var OBSOLETE_STATUS_STOCK_EN = {
      approvedAccountHeading: ['Account already approved'],
      approvedAccountMessage: [
        'Your account creation was successful and already approved. You can now check your orders in My Account.',
        'Welcome! Your application has been approved.'
      ],
      myAccount: ['My Account', 'Go to my account'],
      success_message: [
        'Registration successful! Your account is pending approval. You will receive an email once approved.'
      ],
      registrationPendingHeading: ['Your registration has been submitted successfully.'],
      registrationPendingMessage: [
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
        "Thank you for registering. We're reviewing your application and will update you once a decision has been made."
      ],
      pendingSubmittedAccountMessage: [
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
        "Thank you for registering. We're reviewing your application and will update you once a decision has been made."
      ],
      applicationProcessingHeading: ['Application processing'],
      applicationProcessingMessage: [
        'Your application is being processed. Please check back shortly.'
      ]
    };

    function isObsoleteStatusStock(key, value) {
      var trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed) return false;
      var list = OBSOLETE_STATUS_STOCK_EN[key];
      if (!list) return false;
      for (var i = 0; i < list.length; i++) {
        if (list[i] === trimmed) return true;
      }
      return false;
    }

    function isPendingLifecycleMessage(value) {
      var trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed) return false;
      if (/pending approval/i.test(trimmed)) return true;
      if (/you will receive an email/i.test(trimmed)) return true;
      if (/under review/i.test(trimmed) && /thank you for registering/i.test(trimmed)) return true;
      if (isObsoleteStatusStock('success_message', trimmed)) return true;
      if (isObsoleteStatusStock('registrationPendingMessage', trimmed)) return true;
      if (isObsoleteStatusStock('pendingSubmittedAccountMessage', trimmed)) return true;
      return false;
    }

    function resolveStatusLine(uiKey, fallback, candidates) {
      var list = candidates || [];
      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (typeof raw !== 'string') continue;
        var trimmed = raw.trim();
        if (!trimmed) continue;
        if (isObsoleteStatusStock(uiKey, trimmed)) continue;
        if (/you will receive an email/i.test(trimmed)) continue;
        return trimmed;
      }
      var fromT = t(uiKey);
      if (
        fromT &&
        fromT !== uiKey &&
        !isObsoleteStatusStock(uiKey, fromT) &&
        !/you will receive an email/i.test(fromT)
      ) {
        return fromT;
      }
      return fallback;
    }

    /**
     * One resolver for Liquid-hydrate + JS mounts + status refresh.
     * opts.successMessage — ONLY consumed for pending/guest_submitted
     */
    function resolveStatusPresentation(status, opts) {
      opts = opts || {};
      var cas = (config && config.customerApprovalSettings) || {};
      var pendingTitle =
        typeof cas.pendingRegistrationScreenTitle === 'string'
          ? cas.pendingRegistrationScreenTitle.trim()
          : '';
      var pendingMsg =
        typeof cas.pendingRegistrationScreenMessage === 'string'
          ? cas.pendingRegistrationScreenMessage.trim()
          : '';
      var successOverride =
        opts.successMessage && String(opts.successMessage).trim()
          ? String(opts.successMessage).trim()
          : '';

      if (status === 'approved' || status === 'guest_auto_approved') {
        // Drop pending-lifecycle overrides (CAS successMessage / pending screen) explicitly.
        if (successOverride && isPendingLifecycleMessage(successOverride)) {
          successOverride = '';
        }
        return {
          status: status,
          heading: resolveStatusLine(
            'approvedAccountHeading',
            'Your account is approved',
            [],
          ),
          body: resolveStatusLine(
            'approvedAccountMessage',
            'Your registration has been approved. You can now access your customer account.',
            // Never pass successOverride / pending fields here.
            [],
          ),
          bodyHtml: '',
          primaryHref:
            status === 'guest_auto_approved'
              ? shopifyLoginHref
              : storefrontCustomerAccountHref(),
          primaryLabel:
            status === 'guest_auto_approved'
              ? resolveStatusLine('logInTab', 'Log in', [])
              : resolveStatusLine('myAccount', 'My account', []),
          primaryLoginAttr: true,
          secondaryMode: null,
          secondaryLabel: null,
        };
      }

      if (status === 'rejected') {
        var contactHref = '';
        try {
          contactHref = resolveStorefrontContactHref();
        } catch (eContact) {
          contactHref = '';
        }
        var hasContact =
          typeof contactHref === 'string' &&
          contactHref.trim() !== '' &&
          contactHref !== '#' &&
          contactHref.toLowerCase() !== 'javascript:void(0)';
        return {
          status: 'rejected',
          heading: resolveStatusLine(
            'applicationRejectedHeading',
            'Application not approved',
            [],
          ),
          body: resolveStatusLine(
            'emailRegistrationRejected',
            'We have rejected this email. Please contact us.',
            [tOr('emailApprovalRemovedContactSupport', '')],
          ),
          bodyHtml: '',
          primaryHref: hasContact ? contactHref : '',
          primaryLabel: hasContact
            ? resolveStatusLine('contactUs', 'Contact us', [])
            : '',
          primaryLoginAttr: false,
          secondaryMode: null,
          secondaryLabel: null,
        };
      }

      if (status === 'processing') {
        return {
          status: 'processing',
          heading: resolveStatusLine(
            'applicationProcessingHeading',
            'Application under review',
            [tOr('registrationPendingHeading', '')],
          ),
          body: resolveStatusLine(
            'applicationProcessingMessage',
            'Your application is still being processed. Please check back later.',
            [],
          ),
          bodyHtml: '',
          primaryHref: storefrontHomeHref(),
          primaryLabel: resolveStatusLine('continueShopping', 'Continue shopping', []),
          primaryLoginAttr: false,
          secondaryMode: 'refresh',
          secondaryLabel: resolveStatusLine(
            'checkApplicationStatus',
            'Check application status',
            [],
          ),
        };
      }

      var pendingHeading = resolveStatusLine(
        'registrationPendingHeading',
        'Application under review',
        [pendingTitle],
      );
      var pendingBody = resolveStatusLine(
        'registrationPendingMessage',
        'Thank you for registering. Your application is currently under review.',
        [
          successOverride,
          pendingMsg,
          tOr('pendingSubmittedAccountMessage', ''),
          tOr('registrationPendingMessage', ''),
          tOr('success_message', ''),
        ],
      );
      return {
        status: status === 'guest_submitted' ? 'guest_submitted' : 'pending',
        heading: pendingHeading,
        body: pendingBody,
        bodyHtml: '',
        primaryHref: storefrontHomeHref(),
        primaryLabel: resolveStatusLine('continueShopping', 'Continue shopping', []),
        primaryLoginAttr: false,
        secondaryMode: status === 'guest_submitted' ? 'login' : 'refresh',
        secondaryHref: status === 'guest_submitted' ? shopifyLoginHref : '',
        secondaryLabel: resolveStatusLine(
          'checkApplicationStatus',
          'Check application status',
          [],
        ),
      };
    }

    function buildStatusHtmlFromPresentation(pres) {
      return buildCustomerStatusPanelHtml({
        status: pres.status,
        heading: pres.heading,
        body: pres.body,
        bodyHtml: pres.bodyHtml || '',
        primaryHref: pres.primaryHref,
        primaryLabel: pres.primaryLabel,
        primaryLoginAttr: !!pres.primaryLoginAttr,
        secondaryMode: pres.secondaryMode,
        secondaryHref: pres.secondaryHref,
        secondaryLabel: pres.secondaryLabel,
      });
    }

    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var showLogin = !!(opts && opts.showLogin);
      if (showLogin) {
        return buildStatusHtmlFromPresentation(
          resolveStatusPresentation('guest_auto_approved', {}),
        );
      }
      return buildStatusHtmlFromPresentation(
        resolveStatusPresentation('guest_submitted', { successMessage: successMsg }),
      );
    }

    function buildLoggedInPendingSubmittedHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('pending', {}));
    }

    function buildApprovedStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('approved', {}));
    }

    function buildRejectedStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('rejected', {}));
    }

    function buildProcessingStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('processing', {}));
    }

    function classifyStatusFromConfig(cfgObj) {
      var auth = (cfgObj && cfgObj.customerAuth) || {};
      var state = String(auth.experienceState || '').toLowerCase();
      if (
        state === 'approved_wholesale' ||
        state === 'approved_b2b_verified'
      ) {
        return 'approved';
      }
      if (state === 'rejected') return 'rejected';
      if (state === 'approval_processing' || state === 'revocation_incomplete') {
        return 'processing';
      }
      if (state === 'manual_review_required' || state === 'registration_pending') {
        return 'pending';
      }
      if (cfgObj && cfgObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      return state || 'pending';
    }

    function wireStatusRefreshHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var btn = scope.querySelector('[data-approvefy-status-refresh="1"]');
      if (!btn || btn.__approvefyStatusRefreshBound) return;
      btn.__approvefyStatusRefreshBound = true;
      btn.addEventListener('click', function () {
        if (approvefyStatusRefreshInFlight) return;
        if (!cfg.customerLoggedIn) {
          window.location.assign(shopifyLoginHref);
          return;
        }
        var msgEl =
          scope.querySelector('[data-approvefy-status-refresh-msg]') ||
          document.querySelector('[data-approvefy-status-refresh-msg]');
        var panel =
          scope.closest
            ? scope.closest('[data-approvefy-status]') || scope
            : document.querySelector('[data-approvefy-status]');
        var previousStatus =
          (panel && panel.getAttribute && panel.getAttribute('data-approvefy-status')) ||
          'pending';
        approvefyStatusRefreshInFlight = true;
        var seq = ++approvefyStatusRefreshSeq;
        btn.disabled = true;
        if (msgEl) {
          msgEl.hidden = false;
          msgEl.textContent = tOr('statusRefreshChecking', 'Checking status…');
        }
        fetchLatestConfigFromNetwork()
          .then(function (latest) {
            if (seq !== approvefyStatusRefreshSeq) return;
            if (!latest || typeof latest !== 'object') {
              throw new Error('refresh_failed');
            }
            if (latest.translations && typeof latest.translations === 'object') {
              backendTranslations = latest.translations;
            }
            config = latest;
            var next = classifyStatusFromConfig(latest);
            if (next === 'approved') {
              clearLoggedInPendingSubmittedSession();
              var approvedHtml = buildApprovedStatusHtml();
              mountLoggedInPendingHtml(approvedHtml);
              return;
            }
            if (next === 'rejected') {
              clearLoggedInPendingSubmittedSession();
              mountLoggedInPendingHtml(buildRejectedStatusHtml());
              return;
            }
            if (next === 'processing') {
              mountLoggedInPendingHtml(buildProcessingStatusHtml());
              return;
            }
            if (next === 'pending') {
              mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
              if (msgEl && previousStatus === 'pending') {
                var unchanged = document.querySelector('[data-approvefy-status-refresh-msg]');
                if (unchanged) {
                  unchanged.hidden = false;
                  unchanged.textContent = tOr(
                    'statusRefreshUnchanged',
                    'Your application is still under review.',
                  );
                }
              }
              return;
            }
            if (msgEl) {
              msgEl.hidden = false;
              msgEl.textContent = tOr(
                'statusRefreshUnchanged',
                'Your application is still under review.',
              );
            }
          })
          .catch(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            var errEl = document.querySelector('[data-approvefy-status-refresh-msg]');
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = tOr(
                'statusRefreshError',
                'We could not refresh your status. Please try again.',
              );
            }
          })
          .then(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            approvefyStatusRefreshInFlight = false;
            var liveBtn = document.querySelector('[data-approvefy-status-refresh="1"]');
            if (liveBtn) liveBtn.disabled = false;
            wireStatusRefreshHandlers(document);
          });
      });
    }

    /** Hide theme page title/description (e.g. main-page "Customer Registration") after submit. */
    function hideThemePageIntroForPostSubmit() {
      try {
        var regBlock = document.querySelector('[data-approvefy-registration-block]');
        if (regBlock) regBlock.classList.add('approvefy-post-submit-success');
        else document.body.classList.add('approvefy-post-submit-success');
        var regSection = regBlock && regBlock.closest ? regBlock.closest('.shopify-section') : null;
        if (regSection) {
          var prev = regSection.previousElementSibling;
          while (prev) {
            if (prev.classList && prev.classList.contains('shopify-section')) {
              prev.setAttribute('data-approvefy-hidden-for-success', '1');
              prev.style.setProperty('display', 'none', 'important');
              break;
            }
            prev = prev.previousElementSibling;
          }
        }
        var mainEl =
          document.getElementById('MainContent') ||
          document.querySelector('main') ||
          document.querySelector('[role="main"]');
        var scope = mainEl || document;
        scope.querySelectorAll('.main-page-title, h1.main-page-title, .page-title, .main-page-content').forEach(function(el) {
          var section = el.closest ? el.closest('.shopify-section') : null;
          if (section && isApprovefyHeaderSection(section)) return;
          if (section && section.querySelector('[data-approvefy-registration-block], #custom-registration-container')) {
            return;
          }
          if (section) {
            section.setAttribute('data-approvefy-hidden-for-success', '1');
            section.style.setProperty('display', 'none', 'important');
          } else {
            el.setAttribute('data-approvefy-hidden-for-success', '1');
            el.style.setProperty('display', 'none', 'important');
          }
        });
      } catch (eHideIntro) {
        void eHideIntro;
      }
    }

    function mountLoggedInPendingHtml(htmlStr) {
      if (isInline && inlineRoot) {
        var pm = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!pm) {
          return;
        }
        paintStatusIntoMount(pm, htmlStr);
        markInlineRegistrationMounted(inlineRoot);
        stampResolvedRegistrationUi(
          htmlStr.indexOf('approvefy-status-panel--approved') !== -1
            ? 'approved'
            : htmlStr.indexOf('approvefy-status-panel--rejected') !== -1
              ? 'rejected'
              : 'pending'
        );
      } else {
        var ctn = document.getElementById('custom-registration-container');
        if (!ctn) {
          ctn = document.createElement('div');
          ctn.id = 'custom-registration-container';
          approvefyEnsureRegistrationRootClass(ctn);
          if (existingRegisterForm && existingRegisterForm.parentNode) {
            existingRegisterForm.parentNode.insertBefore(ctn, existingRegisterForm);
          } else {
            mainContent.insertBefore(ctn, mainContent.firstChild);
          }
        }
        ctn.outerHTML = htmlStr;
      }
      if (existingRegisterForm) {
        existingRegisterForm.style.display = 'none';
      }
      hideThemePageIntroForPostSubmit();
      try {
        wireStatusRefreshHandlers(document);
      } catch (eWire) {
        void eWire;
      }
    }

    var preferLoginTab =
      typeof window !== 'undefined' &&
      window.location.search &&
      /[?&](?:view=login|show=login|login=1)(?:&|$)/i.test(window.location.search);
    if (preferLoginTab && isRegisterPage && !isInline && !cfg.customerLoggedIn) {
      window.location.assign(shopifyLoginHref);
      return;
    }

    if (customerAlreadyApproved) {
      clearLoggedInPendingSubmittedSession();
      var approvedHTML = buildApprovedStatusHtml();

      if (isInline && inlineRoot) {
        var approvedMount = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!approvedMount) {
          return;
        }
        paintStatusIntoMount(approvedMount, approvedHTML);
        markInlineRegistrationMounted(inlineRoot);
        stampResolvedRegistrationUi('approved');
      } else {
        if (!container) {
          container = document.createElement('div');
          container.id = 'custom-registration-container';
          approvefyEnsureRegistrationRootClass(container);
          if (existingRegisterForm && existingRegisterForm.parentNode) {
            existingRegisterForm.parentNode.insertBefore(container, existingRegisterForm);
          } else {
            mainContent.insertBefore(container, mainContent.firstChild);
          }
        }
        container.outerHTML = approvedHTML;
        stampResolvedRegistrationUi('approved');
      }

      if (existingRegisterForm) {
        existingRegisterForm.style.display = 'none';
      }
      hideThemePageIntroForPostSubmit();
      try { wireStatusRefreshHandlers(document); } catch (eWireApproved) { void eWireApproved; }
      return;
    }

    // Do not treat Shopify tag `status:pending` alone as "form already submitted": the
    // customers_create webhook tags new accounts before they fill this form, which would
    // hide the form prematurely. Show this screen only when the server authoritatively
    // reports a pending registration for this logged-in customer. Browser session flags
    // must never paint "Application under review" after refresh.
    var casPendingGate = config && config.customerApprovalSettings;
    var pendingFromServer =
      config && Object.prototype.hasOwnProperty.call(config, 'loggedInCustomerHasPendingRegistration')
        ? config.loggedInCustomerHasPendingRegistration
        : undefined;
    if (cfg.customerLoggedIn && pendingFromServer === false) {
      clearLoggedInPendingSubmittedSession();
    }
    var showLoggedInPendingSubmittedView =
      cfg.customerLoggedIn &&
      registrationUiState !== 'approved' &&
      registrationUiState !== 'rejected' &&
      (registrationUiState === 'pending' || pendingFromServer === true);
    if (showLoggedInPendingSubmittedView) {
      mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
      return;
    }

    var customerAuthMeta = (config && config.customerAuth) || {};
    var accountVersion = String(customerAuthMeta.accountVersion || 'unknown').toLowerCase();
    var experienceState = String(
      customerAuthMeta.experienceState || (cfg.customerLoggedIn ? '' : 'guest')
    );
    if (cfg.customerLoggedIn && !experienceState) {
      paintRegistrationLoadError(inlineRoot);
      return;
    }
    var shopifyFirstSignInContinueUrl = readShopifyFirstSignInContinueUrl();
    var rawQueryReturnTo = '';
    try {
      rawQueryReturnTo = String(new URLSearchParams(window.location.search || '').get('return_to') || '').trim();
    } catch (eRtRead) {
      rawQueryReturnTo = '';
    }
    // Prefer relative storefront return_to; never treat Shopify's absolute continue URL as login return_to.
    var relativeQueryReturnTo =
      rawQueryReturnTo && rawQueryReturnTo.indexOf('/') === 0 && rawQueryReturnTo.indexOf('//') !== 0
        ? rawQueryReturnTo
        : '';
    var postLoginReturnTo = stripApprovefyLocalePrefix(
      sanitizeApprovefyReturnTo(
        relativeQueryReturnTo || customerAuthMeta.postLoginRedirectPath || '/',
        customerAuthMeta.postLoginRedirectPath || '/',
      ),
      customerAuthMeta.postLoginRedirectPath || '/',
    );
    window.__approvefyShopifyFirstSignInContinueUrl = shopifyFirstSignInContinueUrl;
    if (cfg.customerLoggedIn) {
      clearApprovefyPendingPostLogin();
    }

    // Authoritative server-side authenticated customer status views (when logged in)
    if (
      cfg.customerLoggedIn &&
      (experienceState === 'approval_processing' ||
        experienceState === 'manual_review_required' ||
        experienceState === 'rejected' ||
        experienceState === 'revocation_incomplete' ||
        experienceState === 'approved_b2b_verified' ||
        experienceState === 'approved_wholesale' ||
        experienceState === 'registration_pending')
    ) {
      var statusHtml = '';
      if (
        experienceState === 'approved_b2b_verified' ||
        experienceState === 'approved_wholesale'
      ) {
        statusHtml = buildApprovedStatusHtml();
      } else if (experienceState === 'rejected') {
        statusHtml = buildRejectedStatusHtml();
      } else if (
        experienceState === 'approval_processing' ||
        experienceState === 'revocation_incomplete'
      ) {
        statusHtml = buildProcessingStatusHtml();
      } else {
        // manual_review_required + registration_pending
        statusHtml = buildLoggedInPendingSubmittedHtml();
      }
      if (statusHtml) {
        mountLoggedInPendingHtml(statusHtml);
        return;
      }
    }

    if (cfg.customerLoggedIn && registrationUiState !== 'eligible') {
      paintRegistrationLoadError(inlineRoot);
      return;
    }
    if (cfg.customerLoggedIn) {
      revealEligibleRegistrationForm(inlineRoot);
      stampResolvedRegistrationUi('eligible');
    }

    var showAuthTabs =
      !!(casPendingGate && casPendingGate.showAuthTabsOnRegistration !== false);
    var authTabsHtml = '';
    var loginPanelHtml = '';
    var initialTab = 'register';
    try {
      var tabParam = String(new URLSearchParams(window.location.search || '').get('tab') || '').toLowerCase();
      if (!cfg.customerLoggedIn && (tabParam === 'login' || tabParam === 'signin')) {
        initialTab = 'login';
      }
    } catch (eTabParam) {
      void eTabParam;
    }

    if (showAuthTabs) {
      if (cfg.customerLoggedIn) {
        var authTabsNavHref = storefrontCustomerAccountHref();
        var authTabsNavLabel = t('myAccount');
        var authTabsAriaLabel = escapeHtml(t('myAccount') + ' / ' + t('signUpTab'));
        authTabsHtml =
          '<div class="approvefy-auth-tabs" aria-label="' + authTabsAriaLabel + '">' +
            '<a class="approvefy-auth-tab approvefy-auth-tab--link" data-approvefy-intentional-login="1" href="' + escapeHtml(authTabsNavHref) + '">' + escapeHtml(authTabsNavLabel) + '</a>' +
            '<span class="approvefy-auth-tab approvefy-auth-tab--active" aria-current="page">' + escapeHtml(t('signUpTab')) + '</span>' +
          '</div>';
      } else {
        var loginSelected = initialTab === 'login';
        var tabsAria = escapeHtml(t('logInTab') + ' / ' + t('signUpTab'));
        var loginHrefClassic = buildApprovefyShopifyLoginHref({
          accountVersion: 'classic',
          returnTo: postLoginReturnTo,
          accountLoginUrl: cfg.accountLoginUrl,
          localePrefix: extractApprovefyLocalePrefix(window.location.pathname || '/'),
        });
        authTabsHtml =
          '<div class="approvefy-auth-tabs" role="tablist" aria-label="' + tabsAria + '">' +
            '<button type="button" role="tab" id="approvefy-tab-login" class="approvefy-auth-tab' + (loginSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (loginSelected ? 'true' : 'false') + '" aria-controls="approvefy-panel-login" tabindex="' + (loginSelected ? '0' : '-1') + '" data-approvefy-tab="login">' + escapeHtml(t('logInTab')) + '</button>' +
            '<button type="button" role="tab" id="approvefy-tab-register" class="approvefy-auth-tab' + (!loginSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (!loginSelected ? 'true' : 'false') + '" aria-controls="approvefy-panel-register" tabindex="' + (!loginSelected ? '0' : '-1') + '" data-approvefy-tab="register">' + escapeHtml(t('signUpTab')) + '</button>' +
          '</div>';

        var loginNote = tLocalized('loginSecureNote');
        var loginHead =
          '<div id="approvefy-panel-login" class="approvefy-login-panel" role="tabpanel" aria-labelledby="approvefy-tab-login"' + (loginSelected ? '' : ' hidden') + '>' +
            '<h2 class="approvefy-login-panel__title">' + escapeHtml(t('logInHeading')) + '</h2>' +
            '<p class="approvefy-login-panel__desc">' + escapeHtml(t(accountVersion === 'classic' ? 'loginClassicDescription' : 'loginOtpDescription')) + '</p>';
        var loginFoot =
            (loginNote
              ? '<p class="approvefy-login-panel__note"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4"/></svg>' + escapeHtml(loginNote) + '</p>'
              : '') +
          '</div>';
        if (accountVersion === 'classic') {
          loginPanelHtml = loginHead +
            '<a class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1" href="' + escapeHtml(loginHrefClassic) + '">' + escapeHtml(t('continueToSignIn')) + '</a>' +
            loginFoot;
        } else {
          loginPanelHtml = loginHead +
            '<form id="approvefy-otp-login-form" class="approvefy-login-form" novalidate>' +
              '<div class="custom-form-field">' +
                '<label for="approvefy-login-email">' + escapeHtml(tLocalized('emailAddress', 'email')) + ' <span class="required" aria-hidden="true">*</span></label>' +
                '<input id="approvefy-login-email" name="login_email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="you@company.com" aria-describedby="approvefy-login-error" required />' +
                '<div id="approvefy-login-error" class="custom-field-error" role="alert" hidden></div>' +
              '</div>' +
              '<button type="submit" class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1">' + escapeHtml(t('continueToSignIn')) + '</button>' +
            '</form>' +
            loginFoot;
        }
      }
    }

    const formHTML = '<div id="custom-registration-container" class="approvefy-registration ap-w-full" data-approvefy-registration-root="">' +
      authTabsHtml + loginPanelHtml +
      '<div id="approvefy-panel-register" role="tabpanel" aria-labelledby="approvefy-tab-register"' + (!cfg.customerLoggedIn && showAuthTabs && initialTab === 'login' ? ' hidden' : '') + '>' +
      formHeaderHtml +
      '<form id="custom-registration-form" class="custom-registration-form-el" novalidate>' +
      '<div class="afy-hp" aria-hidden="true" inert style="position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);opacity:0;pointer-events:none">' +
      '<label for="afy_hp_extra">Company website</label>' +
      '<input type="text" id="afy_hp_extra" name="afy_hp_extra" value="" tabindex="-1" autocomplete="new-password" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="none" />' +
      '<input type="hidden" name="afy_form_rendered_at" value="' + Date.now() + '" /></div>' +
      formFieldsHTML + stepNavHTML +
      '<button type="submit" class="custom-submit-btn form-final-step" id="custom-submit-btn" ' + (stepCount > 1 ? 'style="display:none"' : '') + '>' +
      '<span id="btn-text">' + escapeHtml(submitLabel) + '</span>' +
      '<span id="btn-loading" class="custom-btn-loading" style="display:none;"><span class="custom-btn-spinner" aria-hidden="true"></span><span>' + escapeHtml(t('processing')) + '</span></span>' +
      '</button></form><div class="custom-message approvefy-form-footer-message" id="custom-message"></div></div></div>';
    
    // Apply appearance styles before mount so cold loads do not flash/rescale after first paint.
    // Liquid-first: refresh only when api.config returns the shared root selector contract
    // (fixes legacy exact-id CSS without restoring obsolete card chrome).
    if (liquidEnhanceOnly) {
      try {
        if (backendCustomCss && typeof backendCustomCss === 'string' && backendCustomCss.trim().length > 0) {
          refreshThemeCssFromConfig(backendCustomCss);
        }
      } catch (eRefreshCss) {
        /* ignore */
      }
    } else {
      try {
        if (backendCustomCss && typeof backendCustomCss === 'string' && backendCustomCss.trim().length > 0) {
          upsertPageThemeCss(scopeThemeCssToForm(backendCustomCss));
        } else {
          var existingThemeStyle = document.getElementById('customer-approval-theme-style');
          if (existingThemeStyle) existingThemeStyle.remove();
        }
      } catch (e) {
        /* ignore */
      }
    }

    function injectGoogleFontDeferred() {
      var existingFontLink = document.getElementById('customer-approval-google-font');
      var hasFont = !!(config.googleFont && typeof config.googleFont === 'string' && config.googleFont.trim().length > 0);
      var href = hasFont
        ? 'https://fonts.googleapis.com/css2?family=' + config.googleFont.trim().replace(/\s+/g, '+') + ':wght@400;500;600;700&display=swap'
        : '';
      // Same font for every block: keep the loaded stylesheet instead of re-fetching it per instance.
      if (existingFontLink && existingFontLink.getAttribute('href') === href) return;
      if (existingFontLink) existingFontLink.remove();
      if (!hasFont) return;
      try {
        var fontLink = document.createElement('link');
        fontLink.id = 'customer-approval-google-font';
        fontLink.rel = 'stylesheet';
        fontLink.href = href;
        document.head.appendChild(fontLink);
      } catch (e) {
        /* ignore */
      }
    }

    if (initSeq !== approvefyInitSeq) return;

    var preservedFormValues = captureRegistrationFormFieldValues();

    if (liquidEnhanceOnly && liquidContainer) {
      // Progressive enhancement: never replace Liquid-rendered form HTML on the normal path.
      if (liquidComplexFieldsUpgrade && formFieldsHTML) {
        var liqFormEl = getRegistrationFormElement(liquidContainer);
        var liqGrid = liqFormEl && liqFormEl.querySelector('.form-fields-grid');
        if (liqFormEl && liqGrid && !liqFormEl.querySelector('.form-step, .company-tax-information-block')) {
          var tmpUpg = document.createElement('div');
          tmpUpg.innerHTML = formFieldsHTML + stepNavHTML;
          while (tmpUpg.firstChild) liqGrid.parentNode.insertBefore(tmpUpg.firstChild, liqGrid);
          liqGrid.remove();
          var liqSubBtn = approvefyFindScopedId(liqFormEl, 'custom-submit-btn') || liqFormEl.querySelector('[data-approvefy-submit]');
          if (liqSubBtn && stepCount > 1) {
            liqSubBtn.classList.add('form-final-step');
            liqSubBtn.style.display = 'none';
          }
        }
      }
      markInlineRegistrationMounted(inlineRoot);
      approvefyEnsureRegistrationRootClass(liquidContainer);
      syncApprovefyCardLayout(
        liquidContainer,
        resolveApprovefyCardLayout(config, liquidSnapshot),
      );
      stampResolvedRegistrationUi(cfg.customerLoggedIn ? 'eligible' : 'unauthenticated');
    } else if (isInline && inlineRoot) {
      var mountPt = inlineRoot.querySelector('.approvefy-registration-mount');
      if (!mountPt) {
        return;
      }
        mountPt.innerHTML = formHTML;
      markInlineRegistrationMounted(inlineRoot);
      stampResolvedRegistrationUi(cfg.customerLoggedIn ? 'eligible' : 'unauthenticated');
    } else {
      // If no container exists yet, create one now at the right place
      if (!container) {
        container = document.createElement('div');
        container.id = 'custom-registration-container';
        approvefyEnsureRegistrationRootClass(container);
        if (existingRegisterForm && existingRegisterForm.parentNode) {
          existingRegisterForm.parentNode.insertBefore(container, existingRegisterForm);
        } else {
          mainContent.insertBefore(container, mainContent.firstChild);
        }
      }

      container.outerHTML = formHTML;
    }
    if (instanceRoot) approvefyDedupeInstanceIds(instanceRoot, instanceSuffix);
    setApprovefyFormActiveState(true, isInline ? inlineRoot : null);
    var mountedAuthRoot =
      (isInline && inlineRoot ? getRegistrationContainerElement(inlineRoot) : null) ||
      getRegistrationContainerElement();
    approvefyEnsureRegistrationRootClass(mountedAuthRoot);
    if (mountedAuthRoot) {
      syncApprovefyCardLayout(
        mountedAuthRoot,
        resolveApprovefyCardLayout(config, liquidSnapshot),
      );
      bindApprovefyAuthTabsAndLogin(mountedAuthRoot, {
        accountVersion: accountVersion,
        returnTo: postLoginReturnTo,
        storefrontLoginUrl: cfg.storefrontLoginUrl,
        accountLoginUrl: cfg.accountLoginUrl,
        localePrefix: extractApprovefyLocalePrefix(window.location.pathname || '/'),
        getInvalidEmailMessage: function () {
          return t('invalidEmailFormat');
        },
        listenWindow: approvefyInstance.listenWindow,
      });
    }
    if (isRegisterPage) {
      reconcileRegisterPageSectionBlocks();
    }
    approvefyInstanceGlobals.__approvefyRegistrationFormMounted = true;
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(injectGoogleFontDeferred);
      });
    } else {
      setTimeout(injectGoogleFontDeferred, 0);
    }
    
    /* Hide duplicate theme heading only on the native registration page, not on arbitrary pages with the section block */
    if (isRegisterPage && !isInline) {
      (function hideThemeDuplicateHeading() {
        var container = document.getElementById('custom-registration-container');
        if (!container || !container.parentElement) return;
        var parent = container.parentElement;
        var children = Array.prototype.slice.call(parent.children);
        for (var i = 0; i < children.length; i++) {
          var el = children[i];
          if (el === container) break;
          if (el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'P') {
            el.style.setProperty('display', 'none', 'important');
          }
        }
      })();
    }
    
    const form = getRegistrationFormElement();
    if (!form) return;
    if (initSeq !== approvefyInitSeq) return;

    prefillLoggedInCustomerRegistrationFields(form, config);
    lockLoggedInCustomerEmailField(form);
    if (preservedFormValues) restoreRegistrationFormFieldValues(preservedFormValues);
    if (liquidEnhanceOnly) {
      form.setAttribute('data-approvefy-enhanced', '1');
      enableLiquidSubmitWhenReady(form);
    }

    if (cfg.customerLoggedIn && cfg.shopifyLoggedInCustomerId != null && String(cfg.shopifyLoggedInCustomerId) !== '') {
      var hidCid = document.createElement('input');
      hidCid.type = 'hidden';
      hidCid.name = 'loggedInShopifyCustomerId';
      hidCid.value = String(cfg.shopifyLoggedInCustomerId);
      form.appendChild(hidCid);
    }

    function clearFieldErrorOnEdit(e) {
      if (e && e.isTrusted) form._approvefyUserTouched = true;
      var wrap = e.target && e.target.closest ? e.target.closest('.custom-form-field') : null;
      if (wrap) {
        wrap.classList.remove('has-field-error');
        var err = wrap.querySelector('.custom-field-error');
        if (err) { err.style.display = 'none'; err.textContent = ''; }
      }
    }
    form.addEventListener('input', clearFieldErrorOnEdit);
    form.addEventListener('change', clearFieldErrorOnEdit);

    try {
      var condFields =
        typeof config !== 'undefined' && config && Array.isArray(config.fields)
          ? config.fields
          : [];
      initConditionalLogic(form, condFields);
    } catch (condErr) {
      console.warn('[Approvefy] conditional logic init skipped', condErr);
    }
    
    const currentStepCount = approvefyInstanceGlobals.__registrationFormSteps || 1;
    var updateStepUI;
    if (currentStepCount > 1) {
      let currentStep = 1;
      const steps = form.querySelectorAll('.form-step');
      const prevBtn = document.getElementById('step-prev-btn');
      const nextBtn = document.getElementById('step-next-btn');
      const stepIndicator = document.getElementById('step-indicator');
      const stepProgressBar = document.getElementById('step-progress-bar');
      const stepProgressText = document.getElementById('step-progress-text');
      const stepProgressRoot = document.getElementById('step-progress-root');
      var finalElements = form.querySelectorAll('.form-final-step');
      updateStepUI = function() {
        steps.forEach(function(el, idx) { el.style.display = (idx + 1) === currentStep ? 'block' : 'none'; });
        if (prevBtn) prevBtn.disabled = currentStep <= 1;
        if (nextBtn) { nextBtn.textContent = currentStep >= currentStepCount ? (t('submit') || 'Submit') : t('next'); nextBtn.type = currentStep >= currentStepCount ? 'submit' : 'button'; }
        if (stepIndicator) stepIndicator.textContent = t('stepOf') + ' ' + currentStep + ' ' + t('of') + ' ' + currentStepCount;
        var pct = Math.min(100, Math.round((currentStep / currentStepCount) * 100));
        var pctMsg = (t('progressComplete') || '{pct}% complete').replace('{pct}', String(pct));
        if (stepProgressBar) stepProgressBar.style.width = pct + '%';
        if (stepProgressText) stepProgressText.textContent = pctMsg;
        if (stepProgressRoot) {
          stepProgressRoot.setAttribute('aria-valuenow', String(pct));
          stepProgressRoot.setAttribute('aria-label', pctMsg);
        }
        finalElements.forEach(function(el) { el.style.display = currentStep >= currentStepCount ? 'block' : 'none'; });
      };
      if (prevBtn) prevBtn.addEventListener('click', function() { if (currentStep > 1) { currentStep--; updateStepUI(); } });
      if (nextBtn) nextBtn.addEventListener('click', function(e) {
        if (currentStep < currentStepCount) {
          e.preventDefault();
          clearAllInlineFieldErrors(form);
          // Validate applicable fields on the current step before advancing.
          var stepFields = (config && config.fields) ? config.fields : [];
          var stepScope = form.querySelector('.form-step[data-step="' + currentStep + '"]') || form;
          var stepInputs = stepScope === form
            ? form.querySelectorAll('[data-step="' + currentStep + '"]')
            : stepScope.querySelectorAll('input, textarea, select');
          var checkedRadioNames = Object.create(null);
          for (var si = 0; si < stepInputs.length; si++) {
            var sinp = stepInputs[si];
            if (isCondSkippedEl(sinp)) continue;
            if (sinp.type === 'radio' && sinp.required && sinp.name && !checkedRadioNames[sinp.name]) {
              checkedRadioNames[sinp.name] = true;
              if (!stepScope.querySelector('input[type="radio"][name="' + sinp.name.replace(/"/g, '\\"') + '"]:checked')) {
                var rMsg = t('requiredField') || 'This field is required.';
                if (!displayInlineFieldError(sinp, rMsg)) showMessage(rMsg, 'error');
                return;
              }
            } else if (sinp.required && !(sinp.value && String(sinp.value).trim()) && sinp.type !== 'checkbox' && sinp.type !== 'radio') {
              var reqMsg = t('requiredField') || 'This field is required.';
              if (!displayInlineFieldError(sinp, reqMsg)) showMessage(reqMsg, 'error');
              return;
            }
          }
          var stepCbGroups = stepScope.querySelectorAll('.custom-options-group[data-min-required]');
          for (var scg = 0; scg < stepCbGroups.length; scg++) {
            var sGroup = stepCbGroups[scg];
            if (isCondSkippedEl(sGroup)) continue;
            var sMin = parseInt(sGroup.getAttribute('data-min-required'), 10) || 0;
            if (sMin >= 1 && sGroup.querySelectorAll('input[type="checkbox"]:checked').length < sMin) {
              var sgWrap = sGroup.closest('.custom-form-field');
              var sCbErr = sgWrap && sgWrap.querySelector('.custom-checkbox-error');
              var sCbMsg = (t('checkboxMinRequired') !== 'checkboxMinRequired' ? t('checkboxMinRequired') : 'Please select at least {min} option(s) for "{label}".')
                .replace('{min}', String(sMin)).replace('{label}', sGroup.getAttribute('data-field-label') || t('thisField'));
              if (sCbErr) { sCbErr.textContent = sCbMsg; sCbErr.style.display = 'block'; } else showMessage(sCbMsg, 'error');
              return;
            }
          }
          var stepZones = stepScope.querySelectorAll('.custom-file-upload-zone[data-required="true"]');
          for (var sz = 0; sz < stepZones.length; sz++) {
            var zEl = stepZones[sz];
            if (isCondSkippedEl(zEl)) continue;
            if (approvefyFileFieldValueEmpty(fileDataMap[zEl.getAttribute('data-field-name')])) {
              var zWrap = zEl.closest('.custom-form-field');
              var zErr = document.getElementById(zEl.id + '-error') || (zWrap && zWrap.querySelector('.custom-file-upload-error'));
              var zMsg = t('fileRequired') !== 'fileRequired' ? t('fileRequired') : 'This file is required.';
              if (zErr) { zErr.textContent = zMsg; zErr.style.display = 'block'; } else showMessage(zMsg, 'error');
              return;
            }
          }
          if (showTextFormatErrorNearField(form, stepFields, null)) return;
          if (showAdvancedValidationErrorNearField(form, stepFields, currentStep)) return;
          currentStep++;
          updateStepUI();
        }
      });
      updateStepUI();
    }
    
    var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
    var ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.pdf'];
    var fileDataMap = {};
    var approvefyDirectUploadImpl = null;
    var approvefyDirectUploadModulePromise = null;

    function approvefyIsMetadataOnlyFileSimulation() {
      if (isShopifyDesignMode()) return true;
      try {
        var qs = new URLSearchParams(window.location.search || '');
        if (qs.get('themeEditorPreview') === '1') return true;
        if (qs.get('approvefyTestMode') === '1' || qs.get('isPreview') === '1') return true;
      } catch (eSimQs) {
        void eSimQs;
      }
      if (window.__APPROVEFY_TEST_MODE === true || window.__APPROVEFY_PREVIEW_MODE === true) return true;
      return false;
    }

    function approvefyDirectUploadLiveEnabled() {
      return !!(config && config.directUpload === true) && !approvefyIsMetadataOnlyFileSimulation();
    }

    function approvefyFormHasFileUploadZones() {
      try {
        return !!(form && form.querySelectorAll('.custom-file-upload-zone').length > 0);
      } catch (eZones) {
        void eZones;
        return false;
      }
    }

    function approvefyDirectUploadDeps() {
      return {
        getConfig: function () {
          return config;
        },
        t: t,
        getCfg: function () {
          return cfg;
        },
        readEmbedFormId: readEmbedFormId,
        isDirectUploadLiveEnabled: approvefyDirectUploadLiveEnabled,
        getFileDataMap: function () {
          return fileDataMap;
        },
        mergeFileDataMap: approvefyMergeFileDataMap,
        readFileListValue: approvefyReadFileListValue,
        validateSelectedFiles: approvefyValidateSelectedFiles,
        renderFileList: renderFileList,
      };
    }

    function approvefyInstantiateDirectUploadImpl() {
      if (approvefyDirectUploadImpl) return approvefyDirectUploadImpl;
      if (typeof window.__approvefyDirectUploadFactory !== 'function') return null;
      approvefyDirectUploadImpl = window.__approvefyDirectUploadFactory(approvefyDirectUploadDeps());
      return approvefyDirectUploadImpl;
    }

    function approvefyLoadDirectUploadModule() {
      if (!approvefyDirectUploadLiveEnabled() || !approvefyFormHasFileUploadZones()) {
        return Promise.reject(new Error('direct_upload_unavailable'));
      }
      var existing = approvefyInstantiateDirectUploadImpl();
      if (existing) return Promise.resolve(existing);
      if (approvefyDirectUploadModulePromise) return approvefyDirectUploadModulePromise;
      var url =
        typeof window.__APPROVEFY_UPLOAD_JS_URL === 'string' ? window.__APPROVEFY_UPLOAD_JS_URL.trim() : '';
      if (!url) return Promise.reject(new Error('upload_module_url_missing'));
      approvefyDirectUploadModulePromise = new Promise(function (resolve, reject) {
        function onReady() {
          var impl = approvefyInstantiateDirectUploadImpl();
          if (impl) resolve(impl);
          else reject(new Error('upload_factory_missing'));
        }
        if (typeof window.__approvefyDirectUploadFactory === 'function') {
          onReady();
          return;
        }
        var script = document.querySelector('script[data-approvefy-direct-upload-module]');
        if (script && script.getAttribute('data-loaded') === '1') {
          onReady();
          return;
        }
        if (!script) {
          script = document.createElement('script');
          script.src = url;
          script.defer = true;
          script.setAttribute('data-approvefy-direct-upload-module', '1');
          script.onload = function () {
            script.setAttribute('data-loaded', '1');
            onReady();
          };
          script.onerror = function () {
            approvefyDirectUploadModulePromise = null;
            reject(new Error('upload_module_load_failed'));
          };
          (document.head || document.documentElement).appendChild(script);
          return;
        }
        script.addEventListener('load', onReady, { once: true });
        script.addEventListener(
          'error',
          function () {
            approvefyDirectUploadModulePromise = null;
            reject(new Error('upload_module_load_failed'));
          },
          { once: true },
        );
      });
      return approvefyDirectUploadModulePromise;
    }

    function approvefyMergeFileDataMap(fieldName, combined, maxCount) {
      if (!combined.length) {
        delete fileDataMap[fieldName];
      } else if (combined.length === 1) {
        fileDataMap[fieldName] = combined[0];
      } else {
        fileDataMap[fieldName] = combined.slice(0, maxCount);
      }
    }

    function approvefyReadFileListValue(fieldName) {
      var value = fileDataMap[fieldName];
      return Array.isArray(value) ? value.slice() : value ? [value] : [];
    }

    function approvefySerializeFileEntry(item) {
      if (!item || typeof item !== 'object') return item;
      var out = { name: item.name, type: item.type, size: item.size };
      if (item.intentId) out.intentId = item.intentId;
      if (item.data) out.data = item.data;
      return out;
    }

    function approvefySerializeFileFieldValue(value) {
      if (Array.isArray(value)) return value.map(approvefySerializeFileEntry);
      return approvefySerializeFileEntry(value);
    }

    function approvefyFileFieldValueEmpty(value) {
      if (value == null) return true;
      var list = Array.isArray(value) ? value : [value];
      if (!list.length) return true;
      if (approvefyDirectUploadLiveEnabled()) {
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || !item.intentId) return true;
        }
      }
      return false;
    }

    function approvefyHasBlockingUploads() {
      if (!approvefyDirectUploadLiveEnabled()) return false;
      for (var fk in fileDataMap) {
        if (!Object.prototype.hasOwnProperty.call(fileDataMap, fk)) continue;
        var list = approvefyReadFileListValue(fk);
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || typeof item !== 'object') continue;
          var st = item._uploadState;
          if (st === 'uploading' || st === 'verifying' || st === 'error') return true;
          if (!item.intentId && !item.data) return true;
        }
      }
      return false;
    }

    function approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing) {
      var maxMb = Math.round(maxFileSizeBytes / (1024 * 1024));
      var existingCount = Array.isArray(existing) ? existing.length : existing ? 1 : 0;
      if (existingCount + fileList.length > maxCount) {
        if (errorDiv) {
          var countErrorMsg = t('fileCountError');
          if (!countErrorMsg || countErrorMsg === 'fileCountError') {
            countErrorMsg = 'You can upload a maximum of {max} file(s).';
          }
          if (countErrorMsg.indexOf('{max}') === -1) countErrorMsg = 'You can upload a maximum of {max} file(s).';
          errorDiv.textContent = countErrorMsg.replace('{max}', String(maxCount));
          errorDiv.style.display = 'block';
        }
        return null;
      }
      var valid = [];
      for (var fi = 0; fi < fileList.length; fi++) {
        var file = fileList[fi];
        var ext = '.' + file.name.split('.').pop().toLowerCase();
        if (ALLOWED_EXT.indexOf(ext) === -1 && ALLOWED_TYPES.indexOf(file.type) === -1) {
          var typeErr = t('fileTypeError');
          if (errorDiv) {
            errorDiv.textContent =
              typeErr && typeErr !== 'fileTypeError' ? typeErr : 'Only JPG, PNG, and PDF files are allowed.';
            errorDiv.style.display = 'block';
          }
          return null;
        }
        if (file.size > maxFileSizeBytes) {
          if (errorDiv) {
            var sizeErrorMsg = t('fileSizeError');
            if (!sizeErrorMsg || sizeErrorMsg === 'fileSizeError') sizeErrorMsg = 'File size must be under {max} MB.';
            if (sizeErrorMsg.indexOf('{max}') === -1) sizeErrorMsg = 'File size must be under {max} MB.';
            errorDiv.textContent = sizeErrorMsg.replace('{max}', String(maxMb));
            errorDiv.style.display = 'block';
          }
          return null;
        }
        valid.push(file);
      }
      return valid;
    }

    function handleFileSelectMetadataOnly(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      if (errorDiv) {
        errorDiv.style.display = 'none';
        errorDiv.textContent = '';
      }
      var fileList = files && files.length ? (Array.isArray(files) ? files : [files]) : [];
      if (!fileList.length) return;
      var existing = fileDataMap[fieldName];
      var valid = approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing);
      if (!valid || !valid.length) return;
      var existingArr = approvefyReadFileListValue(fieldName);
      var entries = valid.map(function (f) {
        return { name: f.name, type: f.type, size: f.size, _uploadState: 'complete' };
      });
      approvefyMergeFileDataMap(fieldName, existingArr.concat(entries), maxCount);
      var input = zone.querySelector('input[type="file"]');
      if (input) input.value = '';
      renderFileList(zone, fieldName);
    }

    function initFileUploadZones() {
      var zones = form.querySelectorAll('.custom-file-upload-zone');
      zones.forEach(function(zone) {
        var input = zone.querySelector('input[type="file"]');
        var fieldName = zone.getAttribute('data-field-name');
        var maxCount = parseInt(zone.getAttribute('data-max-file-count'), 10) || 1;
        var maxFileSizeMb = parseInt(zone.getAttribute('data-max-file-size-mb'), 10) || 5;
        var maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
        var errorDiv = document.getElementById(zone.id + '-error');

        zone.addEventListener('click', function(e) {
          if (e.target === input) return;
          input.click();
        });

        zone.addEventListener('dragover', function(e) {
          e.preventDefault();
          zone.classList.add('dragover');
        });

        zone.addEventListener('dragleave', function() {
          zone.classList.remove('dragover');
        });

        zone.addEventListener('drop', function(e) {
          e.preventDefault();
          zone.classList.remove('dragover');
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFileSelect(Array.prototype.slice.call(e.dataTransfer.files), zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });

        input.addEventListener('change', function() {
          if (input.files && input.files.length > 0) {
            var selected = Array.prototype.slice.call(input.files);
            handleFileSelect(selected, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });
      });
    }

    function handleFileSelect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      if (errorDiv) { errorDiv.style.display = 'none'; errorDiv.textContent = ''; }
      if (!files || files.length === 0) return;
      maxCount = maxCount || 1;
      maxFileSizeBytes = maxFileSizeBytes || (5 * 1024 * 1024);
      var fileList = files.length ? (Array.isArray(files) ? files : Array.prototype.slice.call(files)) : [];
      var existing = fileDataMap[fieldName];
      var validFiles = approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing);
      if (!validFiles || !validFiles.length) {
        var resetInput = zone.querySelector('input[type="file"]');
        if (resetInput) resetInput.value = '';
        return;
      }
      if (approvefyDirectUploadLiveEnabled()) {
        approvefyLoadDirectUploadModule()
          .then(function (impl) {
            impl.handleFileSelectDirect(validFiles, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          })
          .catch(function () {
            var loadFail = t('uploadVerifyFailed') || 'Upload verification failed.';
            if (errorDiv) {
              errorDiv.textContent = loadFail;
              errorDiv.style.display = 'block';
            }
          });
        return;
      }
      if (config && config.directUpload === true && approvefyIsMetadataOnlyFileSimulation()) {
        handleFileSelectMetadataOnly(validFiles, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
        return;
      }
      var results = [];
      var pending = validFiles.length;
      var progressWrap = zone.querySelector('.custom-file-upload-progress');
      var progressBar = zone.querySelector('.custom-file-upload-progress-bar');
      var progressText = zone.querySelector('.custom-file-upload-progress-text');
      var totalBytes = 0;
      validFiles.forEach(function(f) { totalBytes += f.size; });
      var loadedByIndex = {};
      function updateProgress() {
        if (!progressBar || !progressText) return;
        var loaded = 0;
        for (var k in loadedByIndex) loaded += loadedByIndex[k];
        var pct = totalBytes ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0;
        progressBar.style.width = pct + '%';
        var label = t('uploadProgress') || 'Uploading';
        progressText.textContent = label + ' ' + pct + '%';
      }
      if (progressWrap && progressBar && progressText) {
        progressWrap.style.display = 'block';
        progressBar.style.width = '0%';
        var startLabel = t('uploadProgress') || 'Uploading';
        progressText.textContent = startLabel + ' 0%';
      }
      validFiles.forEach(function(file, idx) {
        var reader = new FileReader();
        reader.onprogress = function(e) {
          loadedByIndex[idx] = (e && e.lengthComputable && e.loaded != null) ? e.loaded : file.size;
          updateProgress();
        };
        reader.onload = function() {
          loadedByIndex[idx] = file.size;
          updateProgress();
          results.push({ name: file.name, type: file.type, size: file.size, data: reader.result });
          pending--;
          if (pending === 0) {
            if (progressWrap && progressBar && progressText) {
              progressWrap.style.display = 'none';
              progressBar.style.width = '0%';
            }
            var existingArr = approvefyReadFileListValue(fieldName);
            approvefyMergeFileDataMap(fieldName, existingArr.concat(results), maxCount);
            renderFileList(zone, fieldName);
          }
        };
        reader.readAsDataURL(file);
      });
    }

    function renderFileList(zone, fieldName) {
      var list = zone.querySelector('.custom-file-upload-list');
      var textEl = zone.querySelector('.custom-file-upload-text');
      var hintEl = zone.querySelector('.custom-file-upload-hint');
      if (!list) return;
      list.innerHTML = '';
      var files = approvefyReadFileListValue(fieldName);
      if (!files.length) {
        zone.classList.remove('has-file');
        var emptyLabel = t('selectFile') || t('uploadClickOrDrag');
        if (textEl) textEl.textContent = emptyLabel;
        if (hintEl) { var mb = zone.getAttribute('data-max-file-size-mb') || '5'; var h = t('uploadHintMax'); hintEl.textContent = (h && h !== 'uploadHintMax') ? h.replace('{max}', mb) : 'JPG, PNG, PDF \u2014 Max ' + mb + ' MB'; }
        return;
      }
      files.forEach(function(file, idx) {
        var row = document.createElement('div');
        row.className = 'custom-file-item';
        var nameSpan = document.createElement('span');
        nameSpan.className = 'custom-file-item-name';
        var statusSuffix = '';
        if (file._uploadState === 'uploading') {
          statusSuffix = ' (' + (t('uploadProgress') || 'Uploading') + ' ' + (file._uploadPct || 0) + '%)';
        } else if (file._uploadState === 'verifying') {
          statusSuffix = ' (' + (t('uploadVerifying') || 'Verifying upload…') + ')';
        } else if (file._uploadState === 'error') {
          statusSuffix = ' (' + (t('uploadVerifyFailed') || 'Upload verification failed.') + ')';
        } else if (file._uploadState === 'complete' || file.intentId) {
          statusSuffix = ' (' + (t('uploadComplete') || 'Upload complete') + ')';
        }
        nameSpan.textContent = file.name + statusSuffix;
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'custom-file-item-remove';
        var removeLabel = t('uploadRemove') || 'Remove';
        removeBtn.setAttribute('aria-label', removeLabel);
        removeBtn.textContent = '\u00d7';
        removeBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          if (file._xhr && typeof file._xhr.abort === 'function') {
            try { file._xhr.abort(); } catch (eAbort) { void eAbort; }
          }
          var cancelId = file.intentId || file._pendingIntentId;
          if (cancelId && approvefyDirectUploadLiveEnabled()) {
            void approvefyLoadDirectUploadModule().then(function (impl) {
              return impl.cancelIntent(cancelId);
            });
          }
          var arr = approvefyReadFileListValue(fieldName);
          arr.splice(idx, 1);
          approvefyMergeFileDataMap(fieldName, arr, parseInt(zone.getAttribute('data-max-file-count'), 10) || 1);
          var input = zone.querySelector('input[type="file"]');
          if (input) input.value = '';
          renderFileList(zone, fieldName);
        });
        row.appendChild(nameSpan);
        row.appendChild(removeBtn);
        if (file._uploadState === 'error' && file._sourceFile) {
          var retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'custom-file-item-retry';
          retryBtn.textContent = t('uploadRetry') || 'Retry';
          retryBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            var source = file._sourceFile;
            file._uploadState = 'uploading';
            file._uploadPct = 0;
            renderFileList(zone, fieldName);
            approvefyLoadDirectUploadModule()
              .then(function (impl) {
                return impl.uploadSingleFile(source, fieldName, zone, file, function () {
                  renderFileList(zone, fieldName);
                });
              })
              .catch(function () {
                var errDiv = document.getElementById(zone.id + '-error');
                var failMsg = t('uploadVerifyFailed') || 'Upload verification failed.';
                if (errDiv) {
                  errDiv.textContent = failMsg;
                  errDiv.style.display = 'block';
                }
              });
          });
          row.appendChild(retryBtn);
        }
        list.appendChild(row);
      });
      zone.classList.add('has-file');
      if (files.length === 1) {
        if (textEl) textEl.textContent = files[0].name;
        if (hintEl) hintEl.textContent = (files[0].size / 1024).toFixed(1) + ' KB';
      } else {
        if (textEl) textEl.textContent = files.length + ' ' + (t('filesSelected') || 'files selected');
        if (hintEl) hintEl.textContent = '';
      }
    }

    /**
     * Single anchored-panel controller for phone / country / select dropdowns.
     * Prefers native non-modal Popover (top layer); falls back to a fixed portal
     * or inline expand when viewport space is insufficient. Never force-scrolls.
     */
    var approvefyDropdownCloseGuardUntil = 0;
    var approvefyAnchoredListenersBound = false;
    var approvefyAnchoredRaf = 0;

    function approvefyArmDropdownCloseGuard(ms) {
      approvefyDropdownCloseGuardUntil = Date.now() + (typeof ms === 'number' ? ms : 500);
    }
    function approvefyDropdownCloseGuardActive() {
      return Date.now() < approvefyDropdownCloseGuardUntil;
    }
    function approvefyIsCoarsePointer() {
      try {
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
      } catch (eCoarse) {
        void eCoarse;
      }
      return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    }
    function approvefyGetVisualViewportBox() {
      var vv = window.visualViewport;
      if (vv && typeof vv.width === 'number') {
        return {
          width: vv.width,
          height: vv.height,
          offsetTop: vv.offsetTop || 0,
          offsetLeft: vv.offsetLeft || 0,
        };
      }
      return { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0 };
    }
    function approvefyStickyTopInset() {
      var inset = 0;
      try {
        var nodes = document.querySelectorAll(
          'sticky-header, .shopify-section-header-sticky, .header-wrapper, header[data-sticky], [data-sticky-header], .announcement-bar',
        );
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          var style = window.getComputedStyle(el);
          var pos = style.position;
          if (pos !== 'fixed' && pos !== 'sticky') continue;
          var r = el.getBoundingClientRect();
          if (r.bottom > 0 && r.top < 120 && r.height > 0 && r.height < 220) {
            inset = Math.max(inset, Math.round(r.bottom));
          }
        }
      } catch (eSticky) {
        void eSticky;
      }
      return inset;
    }
    function approvefyIsDropdownSearchTarget(el) {
      if (!el || !el.closest) return false;
      return !!(
        el.closest('.custom-dropdown-search') ||
        el.closest('.custom-country-select-search') ||
        el.closest('.custom-dropdown-panel') ||
        el.closest('.custom-country-select-list') ||
        el.closest('.custom-select-list')
      );
    }
    function approvefyThemeOverlayActive() {
      try {
        return !!(
          document.querySelector('cart-drawer[open], .cart-drawer.active, .menu-drawer.active, details[open].menu-opening, .modal[aria-hidden="false"], .shopify-pc__banner')
        );
      } catch (eOverlay) {
        return false;
      }
    }
    function approvefyClearAnchoredStyles(list) {
      if (!list) return;
      list.style.position = '';
      list.style.top = '';
      list.style.left = '';
      list.style.right = '';
      list.style.bottom = '';
      list.style.width = '';
      list.style.minWidth = '';
      list.style.maxWidth = '';
      list.style.maxHeight = '';
      list.style.overflowY = '';
      list.style.visibility = '';
      list.style.display = '';
      list.style.zIndex = '';
      list.style.inset = '';
      list.style.margin = '';
    }
    function approvefyPositionAnchoredPanel(list, trigger, opts) {
      if (!list || !trigger || !trigger.isConnected) return;
      var gap = 6;
      var margin = 12;
      var preferredW = (opts && opts.minWidth) || 320;
      var preferredMaxH = (opts && opts.maxHeight) || 320;
      var panelDisplay = list.classList.contains('custom-dropdown-panel') ? 'flex' : 'block';
      var vv = approvefyGetVisualViewportBox();
      var stickyTop = approvefyStickyTopInset();
      var rect = trigger.getBoundingClientRect();
      var width = (opts && opts.matchTrigger)
        ? rect.width
        : Math.max(rect.width, preferredW);
      width = Math.min(width, Math.max(180, vv.width - margin * 2));
      var left = Math.max(
        vv.offsetLeft + margin,
        Math.min(Math.round(rect.left), Math.round(vv.offsetLeft + vv.width - width - margin)),
      );

      list.style.visibility = 'hidden';
      list.style.display = panelDisplay;
      list.classList.remove('approvefy-inline-expand');
      list.style.position = 'fixed';
      list.style.left = left + 'px';
      list.style.width = Math.round(width) + 'px';
      list.style.minWidth = Math.round(Math.min(width, preferredW)) + 'px';
      list.style.maxWidth = Math.round(width) + 'px';
      list.style.right = 'auto';
      list.style.bottom = 'auto';
      list.style.top = Math.round(rect.bottom + gap) + 'px';
      list.style.maxHeight = '';
      list.style.overflowY = '';

      var naturalHeight = Math.min(list.scrollHeight || preferredMaxH, preferredMaxH);
      var spaceBelow = Math.max(0, vv.offsetTop + vv.height - rect.bottom - gap - margin);
      var spaceAbove = Math.max(0, rect.top - stickyTop - gap - margin);
      var minOpen = 140;
      var placeBelow =
        spaceBelow >= naturalHeight ||
        (spaceBelow >= minOpen && spaceBelow >= spaceAbove);
      var usable = placeBelow ? spaceBelow : spaceAbove;
      var vpSpan = Math.max(140, vv.height - margin * 2);
      var maxH = Math.max(110, Math.floor(Math.min(naturalHeight, Math.max(usable, Math.min(180, vpSpan)), preferredMaxH, vpSpan)));
      list.style.maxHeight = maxH + 'px';
      list.style.overflowY = 'auto';
      var topPx = placeBelow ? Math.round(rect.bottom + gap) : Math.round(rect.top - gap - maxH);
      var minTop = Math.round(vv.offsetTop + Math.min(stickyTop, vv.height * 0.25) + margin);
      var maxTop = Math.round(vv.offsetTop + vv.height - maxH - margin);
      if (topPx > maxTop) topPx = Math.max(minTop, maxTop);
      if (topPx < minTop) topPx = minTop;
      list.style.top = topPx + 'px';
      list.style.visibility = 'visible';
    }
    function approvefyBindAnchoredListeners() {
      if (approvefyAnchoredListenersBound) return;
      approvefyAnchoredListenersBound = true;
      var schedule = function() {
        if (approvefyAnchoredRaf) return;
        approvefyAnchoredRaf = requestAnimationFrame(function() {
          approvefyAnchoredRaf = 0;
          approvefyRepositionOpenDropdowns();
        });
      };
      approvefyInstance.listenRenderWindow('resize', schedule);
      approvefyInstance.listenRenderWindow('scroll', schedule, true);
      var viewport = window.visualViewport;
      if (viewport) {
        viewport.addEventListener('resize', schedule);
        viewport.addEventListener('scroll', schedule);
      }
      approvefyInstance.addRenderCleanup(function () {
        if (approvefyAnchoredRaf) {
          cancelAnimationFrame(approvefyAnchoredRaf);
          approvefyAnchoredRaf = 0;
        }
        if (viewport) {
          viewport.removeEventListener('resize', schedule);
          viewport.removeEventListener('scroll', schedule);
        }
        document.querySelectorAll('.approvefy-anchored-open').forEach(function (panel) {
          var home = panel._approvefyHome;
          if (!instanceRoot || (home && home.parent && instanceRoot.contains(home.parent))) {
            approvefyCloseAnchoredPanel(panel);
          }
        });
      });
      approvefyInstance.listenRenderDocument('toggle', function() {
        // Close when a theme modal/details overlay opens.
        if (approvefyThemeOverlayActive()) {
          document.querySelectorAll('.approvefy-anchored-open').forEach(function(panel) {
            approvefyCloseAnchoredPanel(panel);
          });
        }
      }, true);
    }
    function approvefyOpenAnchoredPanel(list, trigger, opts) {
      if (!list || !trigger) return;
      // Phone uses native <select> — never portal/position phone controls.
      if (
        (trigger && trigger.closest && trigger.closest('[data-approvefy-phone-field], .custom-phone-field')) ||
        (list && list.closest && list.closest('[data-approvefy-phone-field], .custom-phone-field'))
      ) {
        return;
      }
      approvefyBindAnchoredListeners();
      if (!list._approvefyHome) {
        list._approvefyHome = { parent: list.parentNode, next: list.nextSibling };
      }
      list._approvefyTrigger = trigger;
      list._approvefyOpts = opts || {};
      list.hidden = false;
      list.removeAttribute('hidden');
      // Shared select/country panels only — phone country uses in-flow expand (never here).
      list.classList.add('open', 'approvefy-anchored-open', 'approvefy-dropdown-ported');
      list._approvefyUsesPopover = false;
      if (list.parentNode !== document.body) {
        document.body.appendChild(list);
      }

      var run = function() {
        if (!trigger.isConnected) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        if (approvefyThemeOverlayActive()) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        approvefyPositionAnchoredPanel(list, trigger, opts || {});
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function() {
          requestAnimationFrame(run);
        });
      } else {
        run();
      }
    }
    function approvefyCloseAnchoredPanel(list) {
      if (!list) return;
      var trigger = list._approvefyTrigger;
      if (trigger) {
        trigger.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      }
      list.classList.remove('open', 'approvefy-anchored-open', 'approvefy-dropdown-ported', 'approvefy-inline-expand');
      approvefyClearAnchoredStyles(list);
      list.hidden = true;
      list.setAttribute('hidden', '');
      var home = list._approvefyHome;
      if (home && home.parent && list.parentNode !== home.parent) {
        if (home.next && home.next.parentNode === home.parent) {
          home.parent.insertBefore(list, home.next);
        } else {
          home.parent.appendChild(list);
        }
      }
    }
    function approvefyRepositionOpenDropdowns() {
      document.querySelectorAll('.approvefy-anchored-open.open, .approvefy-dropdown-ported.open').forEach(function(list) {
        var trigger = list._approvefyTrigger;
        if (!trigger || !trigger.isConnected) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        var rect = trigger.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        approvefyPositionAnchoredPanel(list, trigger, list._approvefyOpts || {});
      });
    }
    /** Back-compat aliases used by select/country dropdowns. */
    function approvefyPortDropdown(list, trigger, opts) {
      approvefyOpenAnchoredPanel(list, trigger, opts);
    }
    function approvefyUnportDropdown(list) {
      approvefyCloseAnchoredPanel(list);
    }

    function syncPhoneCountryFace(phoneField, cp) {
      if (!phoneField || !cp) return;
      var dialDisplay = phoneField.querySelector('[data-approvefy-phone-dial-display]');
      if (dialDisplay) dialDisplay.textContent = String(cp.d || '');
      var flagImg = phoneField.querySelector('[data-approvefy-phone-flag]');
      var flagFallback = phoneField.querySelector('[data-approvefy-phone-flag-fallback]');
      var code = String(cp.c || '').toUpperCase();
      if (flagImg && code) {
        flagImg.src = FLAG_CDN + code.toLowerCase() + '.png';
        flagImg.hidden = false;
        if (flagFallback) {
          flagFallback.textContent = isoToFlagEmoji(code);
          flagFallback.hidden = true;
        }
      } else if (flagFallback) {
        flagFallback.textContent = isoToFlagEmoji(code) || code;
        flagFallback.hidden = false;
        if (flagImg) flagImg.hidden = true;
      }
    }

    function syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField) {
      if (!selectEl) return null;
      var iso = String(selectEl.value || '').toUpperCase();
      var opt = selectEl.options[selectEl.selectedIndex];
      var dial =
        (opt && opt.getAttribute('data-dial')) ||
        (resolvePhoneCountrySelection(iso).d);
      if (dialInput) dialInput.value = dial;
      if (phoneInput && iso) phoneInput.setAttribute('data-phone-country', iso);
      var cp = COUNTRY_PHONES_BY_ISO[iso] || { c: iso, d: dial, n: '' };
      syncPhoneCountryFace(phoneField || (selectEl.closest && selectEl.closest('[data-approvefy-phone-field], .custom-phone-field')), cp);
      return cp;
    }

    function localizePhoneCountrySelectOptions(selectEl) {
      if (!selectEl || selectEl.getAttribute('data-approvefy-phone-localized') === '1') return;
      var lang = getPhoneCountrySelectLocale();
      var selectedIso = String(selectEl.value || '').toUpperCase();
      var opts = Array.prototype.slice.call(selectEl.options);
      for (var i = 0; i < opts.length; i++) {
        var opt = opts[i];
        var iso = String(opt.value || '').toUpperCase();
        var dial = opt.getAttribute('data-dial') || '';
        var cp = COUNTRY_PHONES_BY_ISO[iso] || { c: iso, d: dial, n: iso };
        opt.textContent = formatPhoneCountryOptionLabel(cp);
      }
      opts.sort(function(a, b) {
        return comparePhoneCountryLabels(a.textContent, b.textContent, lang);
      });
      for (var k = 0; k < opts.length; k++) {
        selectEl.appendChild(opts[k]);
      }
      if (selectedIso) selectEl.value = selectedIso;
      selectEl.setAttribute('data-approvefy-phone-localized', '1');
    }

    function initPhoneCountrySelects() {
      var fields = form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field');
      form._approvefyPhoneCleanup = function() {
        form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field').forEach(function(pf) {
          pf.removeAttribute('data-approvefy-phone-ready');
          var sel = pf.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
          if (sel) sel.removeAttribute('data-approvefy-phone-localized');
        });
      };
      fields.forEach(function(phoneField) {
        if (phoneField.getAttribute('data-approvefy-phone-ready') === '1') return;
        var selectEl = phoneField.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
        var dialInput = phoneField.querySelector('input[name="phoneCountryCode"][data-approvefy-phone-dial], input[name="phoneCountryCode"]');
        var phoneInput = phoneField.querySelector('input[type="tel"], input[name="phone"], input[data-field-type="phone"]');
        if (!selectEl || !dialInput) return;
        phoneField.setAttribute('data-approvefy-phone-ready', '1');
        // Ensure compact face chrome exists (Liquid-first or legacy upgrade).
        var countryWrap = selectEl.closest('.custom-phone-country');
        if (!countryWrap) {
          countryWrap = document.createElement('div');
          countryWrap.className = 'custom-phone-country';
          selectEl.parentNode.insertBefore(countryWrap, selectEl);
          countryWrap.appendChild(selectEl);
          if (dialInput && dialInput.parentNode !== countryWrap) countryWrap.appendChild(dialInput);
        }
        if (!countryWrap.querySelector('.custom-phone-country-face')) {
          var initialCp = resolvePhoneCountrySelection(selectEl.value || shopCountryCode || 'US');
          countryWrap.insertAdjacentHTML('afterbegin', buildPhoneCountryFaceHTML(initialCp));
        }
        var flagImg = countryWrap.querySelector('[data-approvefy-phone-flag]');
        if (flagImg && flagImg.getAttribute('data-approvefy-flag-bound') !== '1') {
          flagImg.setAttribute('data-approvefy-flag-bound', '1');
          flagImg.addEventListener('error', function() {
            flagImg.hidden = true;
            var fb = countryWrap.querySelector('[data-approvefy-phone-flag-fallback]');
            if (fb) {
              if (!(fb.textContent || '').trim()) {
                fb.textContent = isoToFlagEmoji(String(selectEl.value || '').toUpperCase()) || String(selectEl.value || '').toUpperCase();
              }
              fb.hidden = false;
            }
          });
        }
        localizePhoneCountrySelectOptions(selectEl);
        syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField);
        selectEl.addEventListener('change', function() {
          syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField);
          if (phoneInput) {
            // Preserve national digits; re-cap to remaining E.164 budget for the new dial.
            enforcePhoneNationalFormat(phoneInput);
            var fmtErr = validatePhoneInput(phoneInput);
            var phoneErrorEl = phoneField.parentElement
              ? phoneField.parentElement.querySelector('.custom-phone-error')
              : document.getElementById('phone-field-error');
            if (phoneErrorEl) {
              if (fmtErr && phoneInput.value.replace(/\D/g, '')) {
                phoneErrorEl.textContent = fmtErr;
                phoneErrorEl.style.display = 'block';
              } else {
                phoneErrorEl.style.display = 'none';
                phoneErrorEl.textContent = '';
              }
            }
          }
        });
        // First-letter cycle when keydown reaches the select; Enter must not submit.
        selectEl.addEventListener('keydown', function(e) {
          handlePhoneCountryTypeaheadKeydown(selectEl, e);
        });
      });
    }

    function getSelectedPhoneCountry(phoneInput) {
      var wrapper = phoneInput && phoneInput.closest('.custom-phone-wrapper');
      var phoneField =
        wrapper &&
        (wrapper.closest('[data-approvefy-phone-field], .custom-phone-field') || wrapper.parentElement);
      var selectEl =
        (wrapper && wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select')) ||
        (phoneField && phoneField.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select'));
      if (selectEl && selectEl.value) {
        var iso = String(selectEl.value).toUpperCase();
        if (COUNTRY_PHONES_BY_ISO[iso]) return COUNTRY_PHONES_BY_ISO[iso];
        var opt = selectEl.options[selectEl.selectedIndex];
        var dialFromOpt = opt && opt.getAttribute('data-dial');
        if (dialFromOpt) return { c: iso, d: dialFromOpt, n: iso };
      }
      var hidden =
        (wrapper && wrapper.querySelector('input[name="phoneCountryCode"]')) ||
        (phoneField && phoneField.querySelector('input[name="phoneCountryCode"]'));
      var dial = hidden && hidden.value ? String(hidden.value).trim() : '';
      // Prefer ISO match when multiple countries share a dial (e.g. US/CA +1).
      var dataIso = phoneInput && phoneInput.getAttribute('data-phone-country');
      if (dataIso) {
        var preferred = String(dataIso).toUpperCase();
        if (COUNTRY_PHONES_BY_ISO[preferred]) return COUNTRY_PHONES_BY_ISO[preferred];
      }
      for (var d = 0; d < COUNTRY_PHONES.length; d++) {
        if (COUNTRY_PHONES[d].d === dial) return COUNTRY_PHONES[d];
      }
      return dial ? { c: '', d: dial, n: '' } : null;
    }

    /**
     * Normalize national phone input: peel pasted +E.164, strip duplicate dial,
     * allow formatting chars while typing, cap so dial+national ≤ 15 digits.
     * Does not apply country-specific subscriber patterns.
     */
    function enforcePhoneNationalFormat(phoneInput) {
      if (!phoneInput) return;
      var val = phoneInput.value || '';
      if (phoneHasInvalidCharacters(val) && val.replace(/\s/g, '').charAt(0) !== '+') {
        // Keep raw so validatePhoneInput can surface invalid; strip letters from value for UX.
        var cleanedKeep = val.replace(/[A-Za-z]/g, '');
        if (cleanedKeep !== val) phoneInput.value = cleanedKeep;
        val = phoneInput.value || '';
      }
      var startsWithPlus = val.replace(/\s/g, '').charAt(0) === '+';
      if (startsWithPlus) {
        var parsed = parsePhoneWithCountryCode(val.replace(/\s/g, ''));
        if (parsed) {
          var wrapper = phoneInput.closest('.custom-phone-wrapper');
          var selectEl = wrapper && wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
          var hidden = wrapper && wrapper.querySelector('input[name="phoneCountryCode"]');
          var cp = parsed.country;
          if (selectEl && cp.c) {
            selectEl.value = cp.c;
            if (selectEl.value !== cp.c) {
              var curOpt = selectEl.options[selectEl.selectedIndex];
              var curDial = curOpt && curOpt.getAttribute('data-dial');
              if (curDial !== cp.d) selectEl.value = cp.c;
            }
          }
          if (hidden) hidden.value = cp.d;
          if (cp.c) phoneInput.setAttribute('data-phone-country', cp.c);
          var phoneFieldForFace =
            wrapper &&
            (wrapper.closest('[data-approvefy-phone-field], .custom-phone-field') || wrapper.parentElement);
          syncPhoneCountryFace(phoneFieldForFace, cp);
          val = parsed.nationalNumber;
        }
      }
      var country = getSelectedPhoneCountry(phoneInput);
      var dialDigits = phoneDigitsOnly((country && country.d) || '');
      var digits = stripDuplicateDialPrefix(phoneDigitsOnly(val).replace(/^0+/, ''), dialDigits);
      var maxNational = Math.max(1, PHONE_MAX_DIGITS - (dialDigits.length || 0));
      // Soft cap only — prevent exceeding E.164 total; do not invent validity via truncation of shorter invalid patterns.
      if (digits.length > maxNational) digits = digits.slice(0, maxNational);
      // Preserve user formatting when possible; prefer digits for stable submit payload.
      phoneInput.value = digits;
      phoneInput.setAttribute('maxlength', String(maxNational + 8)); // room for formatting if re-enabled
      phoneInput.setAttribute('inputmode', 'tel');
      phoneInput.removeAttribute('pattern');
      phoneInput.removeAttribute('data-phone-nsn-len');
      phoneInput.setAttribute('data-phone-max-digits', String(PHONE_MAX_DIGITS));
    }

    /** When user types a number starting with + (e.g. +33), sync country dropdown and show only national number in input */
    function initPhoneInputSyncCountryCode() {
      var phoneInputs = form.querySelectorAll('.custom-phone-wrapper input[type="tel"], .custom-phone-wrapper input[name="phone"], .custom-phone-wrapper input[data-field-type="phone"]');
      phoneInputs.forEach(function(phoneInput) {
        enforcePhoneNationalFormat(phoneInput);
        function syncFromValue() {
          enforcePhoneNationalFormat(phoneInput);
        }
        phoneInput.addEventListener('input', syncFromValue);
        phoneInput.addEventListener('blur', syncFromValue);
        phoneInput.addEventListener('paste', function() {
          setTimeout(syncFromValue, 0);
        });
      });
    }

    function initAddressAutocomplete(formEl) {
      // Use OpenStreetMap Nominatim for free address suggestions (fair-use, not guaranteed unlimited)
      var NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
      var DEBOUNCE_MS = 280;
      var wrappers = formEl.querySelectorAll('.address-autocomplete-wrap');
      if (!wrappers.length) return;
      var debounceTimer = null;
      var currentAbort = null;

      function setFormAddress(feature) {
        var props = feature.properties || feature || {};
        var addr = feature.address || {};
        var street = [
          addr.road || props.street,
          addr.house_number || props.housenumber
        ].filter(Boolean).join(' ') || addr.name || props.name || '';
        var city = addr.city || addr.town || addr.village || props.city || '';
        var state = addr.state || props.state || '';
        var postcode = addr.postcode || props.postcode || '';
        var countryCode = (addr.country_code || props.countrycode || '').toUpperCase();
        var addressInput = formEl.querySelector('input[name="address"], input[data-field-type="address"]');
        var cityInput = formEl.querySelector('input[name="city"], input[data-field-type="city"]');
        var stateInput = formEl.querySelector('input[name="state"], input[data-field-type="state"]');
        var zipInput = formEl.querySelector('input[name="zipCode"], input[data-field-type="zip_code"]');
        var countrySelect = formEl.querySelector('select[name="country"]');
        var countryHidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]');
        if (countryCode) {
          if (countrySelect) {
            var opt = countrySelect.querySelector('option[value="' + countryCode + '"]');
            if (opt) countrySelect.value = countryCode;
          }
          if (countryHidden) {
            var dd = countryHidden.closest('.custom-country-select-dropdown');
            if (dd) setCountrySelectDropdownUI(dd, countryCode, true);
          }
          if (typeof syncAllCompanyTaxBlocks === 'function') {
            syncAllCompanyTaxBlocks(formEl);
          }
        }
        [
          [addressInput, street],
          [cityInput, city],
          [stateInput, state],
          [zipInput, postcode]
        ].forEach(function (pair) {
          if (pair[0] && pair[1]) {
            pair[0].value = pair[1];
            try {
              pair[0].dispatchEvent(new Event('input', { bubbles: true }));
              pair[0].dispatchEvent(new Event('change', { bubbles: true }));
            } catch (eAc) { void eAc; }
          }
        });
        formEl._approvefyUserTouched = true;
      }

      function hideAllLists() {
        formEl.querySelectorAll('.address-autocomplete-list').forEach(function(list) {
          list.style.display = 'none';
          list.innerHTML = '';
        });
      }

      wrappers.forEach(function(wrap) {
        var input = wrap.querySelector('input[data-field-type="address"]');
        var list = wrap.querySelector('.address-autocomplete-list');
        if (!input || !list) return;

        function showSuggestions(features) {
          list.innerHTML = '';
          if (!features || features.length === 0) {
            list.style.display = 'none';
            return;
          }
          features.forEach(function(f) {
            var p = f.properties || f || {};
            var a = f.address || {};
            var street = [
              a.road || p.street,
              a.house_number || p.housenumber
            ].filter(Boolean).join(' ') || a.name || p.name || '';
            var city = a.city || a.town || a.village || p.city || '';
            var state = a.state || p.state || '';
            var postcode = a.postcode || p.postcode || '';
            var country = a.country || p.country || '';
            var parts = [street, city, state, postcode, country].filter(Boolean);
            var text = parts.join(', ');
            var li = document.createElement('li');
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            li.textContent = text;
            li.addEventListener('click', function() {
              setFormAddress(f);
              input.value = street;
              hideAllLists();
              input.focus();
            });
            list.appendChild(li);
          });
          list.style.display = 'block';
        }

        function fetchSuggestions(q) {
          if (currentAbort) currentAbort.abort();
          var query = (q || '').trim();
          if (query.length < 2) {
            hideAllLists();
            return;
          }
          currentAbort = new AbortController();
          var url = NOMINATIM_URL + '?q=' + encodeURIComponent(query) + '&format=json&addressdetails=1&limit=6';
          fetch(url, {
            signal: currentAbort.signal,
            headers: {
              'Accept-Language': (typeof locale !== 'undefined' && locale) ? locale : 'en'
            }
          })
          .then(function(r) { return r.ok ? r.json() : []; })
          .then(function(data) {
            var features = Array.isArray(data) ? data : (data && data.features) ? data.features : [];
            showSuggestions(features);
          })
          .catch(function(err) {
            if (err.name !== 'AbortError') hideAllLists();
          });
        }

        input.addEventListener('input', function() {
          clearTimeout(debounceTimer);
          debounceTimer = setTimeout(function() {
            fetchSuggestions(input.value);
          }, DEBOUNCE_MS);
        });

        input.addEventListener('focus', function() {
          if (list.children.length > 0) list.style.display = 'block';
        });

        input.addEventListener('blur', function() {
          setTimeout(hideAllLists, 180);
        });

        input.addEventListener('keydown', function(e) {
          var items = list.querySelectorAll('li');
          if (e.key === 'Escape') {
            hideAllLists();
            return;
          }
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
          e.preventDefault();
          if (items.length === 0) return;
          var current = list.querySelector('li[aria-selected="true"]');
          var idx = current ? Array.prototype.indexOf.call(items, current) : -1;
          if (e.key === 'ArrowDown') {
            idx = idx < items.length - 1 ? idx + 1 : 0;
          } else if (e.key === 'ArrowUp') {
            idx = idx <= 0 ? items.length - 1 : idx - 1;
          } else if (e.key === 'Enter' && current) {
            current.click();
            return;
          }
          items.forEach(function(item, i) {
            item.setAttribute('aria-selected', i === idx ? 'true' : 'false');
          });
          if (items[idx]) items[idx].scrollIntoView({ block: 'nearest' });
        });
      });

      approvefyInstance.addRenderCleanup(function () {
        clearTimeout(debounceTimer);
        if (currentAbort) currentAbort.abort();
      });
      approvefyInstance.listenRenderDocument('click', function(e) {
        if (!e.target.closest('.address-autocomplete-wrap')) hideAllLists();
      });
    }

    function getFullPhoneValue() {
      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (!phoneInput || !phoneInput.value.replace(/\s/g, '').length) return '';
      var wrapper = phoneInput.closest('.custom-phone-wrapper');
      var codeInput = wrapper && wrapper.querySelector('input[name="phoneCountryCode"]');
      var code = (codeInput && codeInput.value) ? String(codeInput.value).replace(/\s/g, '') : '';
      var dialDigits = phoneDigitsOnly(code);
      var num = stripDuplicateDialPrefix(phoneDigitsOnly(phoneInput.value).replace(/^0+/, ''), dialDigits);
      if (!num) return '';
      return dialDigits ? ('+' + dialDigits + num) : ('+' + num);
    }

    /**
     * Universal international phone validation (format only).
     * Same contract as app/lib/registration-phone.ts — no country-specific NSN rules.
     */
    function validatePhoneInput(phoneInput) {
      if (!phoneInput) return null;
      var raw = phoneInput.value || '';
      if (!String(raw).replace(/\s/g, '').length) return null;
      if (phoneHasInvalidCharacters(raw)) return phoneMsgInvalid();

      var country = getSelectedPhoneCountry(phoneInput);
      var dialDigits = phoneDigitsOnly((country && country.d) || '');
      var nationalDigits = stripDuplicateDialPrefix(
        phoneDigitsOnly(raw).replace(/^0+/, ''),
        dialDigits,
      );
      if (!nationalDigits) return null;

      if (!dialDigits) return phoneMsgInvalid();
      var total = dialDigits.length + nationalDigits.length;
      if (total > PHONE_MAX_DIGITS) return phoneMsgTooLong();
      return null;
    }

    /** Required-field check for phone (submit path). */
    function validatePhoneInputRequired(phoneInput, isRequired) {
      if (!phoneInput) return isRequired ? phoneMsgRequired() : null;
      var raw = phoneInput.value || '';
      var nationalDigits = phoneDigitsOnly(raw);
      if (!nationalDigits) return isRequired ? phoneMsgRequired() : null;
      return validatePhoneInput(phoneInput);
    }

    function showPhoneValidationError(phoneInput, message) {
      var phoneErrorEl = document.getElementById('phone-field-error');
      if (!phoneInput || !phoneErrorEl) return;
      if (message) {
        phoneErrorEl.textContent = message;
        phoneErrorEl.style.display = 'block';
        phoneInput.focus();
      } else {
        phoneErrorEl.style.display = 'none';
        phoneErrorEl.textContent = '';
      }
    }

    function initPhoneAlreadyRegisteredCheck() {
      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      var errorEl = document.getElementById('phone-field-error');
      if (!phoneInput || !errorEl) return;
      var checkTimeout = null;
      var PHONE_CHECK_DEBOUNCE_MS = 600;
      function doCheck() {
        if (validatePhoneInput(phoneInput)) {
          errorEl.style.display = 'none';
          errorEl.textContent = '';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        var full = getFullPhoneValue();
        if (!full || full.replace(/\D/g, '').length < 2) {
          errorEl.style.display = 'none';
          errorEl.textContent = '';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        var shop = window.Shopify && window.Shopify.shop ? window.Shopify.shop : (typeof shopDomain !== 'undefined' ? shopDomain : '');
        if (!shop) { errorEl.style.display = 'none'; return; }
        fetch(approvefyAppProxyUrl('check-phone', '?shop=' + encodeURIComponent(shop) + '&phone=' + encodeURIComponent(full)), { method: 'GET' })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            if (data.taken) {
              errorEl.textContent = t('phoneAlreadyRegistered');
              errorEl.style.display = 'block';
              phoneInput.setAttribute('data-phone-taken', 'true');
            } else {
              errorEl.style.display = 'none';
              errorEl.textContent = '';
              phoneInput.removeAttribute('data-phone-taken');
            }
          })
          .catch(function() {
            errorEl.style.display = 'none';
            phoneInput.removeAttribute('data-phone-taken');
          });
      }
      phoneInput.addEventListener('blur', function() {
        var fmtErr = validatePhoneInput(phoneInput);
        if (fmtErr) {
          errorEl.textContent = fmtErr;
          errorEl.style.display = 'block';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        if (checkTimeout) clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, PHONE_CHECK_DEBOUNCE_MS);
      });
      phoneInput.addEventListener('input', function() {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
        phoneInput.removeAttribute('data-phone-taken');
        if (checkTimeout) clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, PHONE_CHECK_DEBOUNCE_MS);
      });
    }

    function initCustomSelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-select-dropdown');
      if (!dropdowns.length) return;
      function closeAllSelect() {
        document.querySelectorAll('.custom-select-list.open').forEach(function(l) {
          approvefyUnportDropdown(l);
        });
        form.querySelectorAll('.custom-select-trigger.open').forEach(function(t) {
          t.classList.remove('open');
          t.setAttribute('aria-expanded', 'false');
        });
      }
      // Phase 13I: document/window listeners once per block instance, removed when the instance is disposed.
      if (!approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound = true;
        document.addEventListener('click', function(e) {
          if (approvefyDropdownCloseGuardActive()) return;
          if (approvefyIsDropdownSearchTarget(e.target)) return;
          if (!e.target.closest('.custom-select-dropdown') &&
              !e.target.closest('.custom-select-list')) {
            document.querySelectorAll('.custom-select-list.open').forEach(function(l) {
              approvefyUnportDropdown(l);
            });
            document.querySelectorAll('.custom-select-trigger.open').forEach(function(t) {
              t.classList.remove('open');
              t.setAttribute('aria-expanded', 'false');
            });
          }
        });
      }
      dropdowns.forEach(function(dd) {
        if (dd.getAttribute('data-approvefy-dd-bound') === '1') return;
        var trigger = dd.querySelector('.custom-select-trigger');
        var list = dd.querySelector('.custom-select-list');
        var hidden = dd.querySelector('input[type="hidden"]');
        var triggerText = trigger && trigger.querySelector('.custom-select-trigger-text');
        if (!trigger || !list || !hidden || !triggerText) return;
        dd.setAttribute('data-approvefy-dd-bound', '1');
        if (hidden.value) setCustomSelectDropdownUI(dd, hidden.value, false);
        function selectItems() { return Array.prototype.slice.call(list.querySelectorAll('.custom-select-item')); }

        function close(focusTrigger) {
          list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (focusTrigger) trigger.focus();
        }

        function open() {
          closeAllSelect();
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-select-item.active') || list.querySelector('.custom-select-item');
          list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
          if (act) act.classList.add('kb-focus');
        }

        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          if (list.classList.contains('open')) close(false); else open();
        });

        trigger.addEventListener('keydown', function(e) {
          var isOpen = list.classList.contains('open');
          if (e.key === 'Escape') {
            if (isOpen) { e.preventDefault(); close(true); }
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen) open(); else moveKbListFocus(list, selectItems(), e.key === 'ArrowDown' ? 1 : -1);
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!isOpen) open();
            else {
              var kb = list.querySelector('.custom-select-item.kb-focus');
              if (kb) setCustomSelectDropdownUI(dd, kb.getAttribute('data-value'), true);
              close(true);
            }
          } else if (e.key === 'Tab' && isOpen) close(false);
        });

        list.querySelectorAll('.custom-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            setCustomSelectDropdownUI(dd, item.getAttribute('data-value'), true);
            close(true);
          });
        });
      });
    }

    function initCountrySelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-country-select-dropdown');
      if (!dropdowns.length) return;
      function closeAll() {
        document.querySelectorAll('.custom-country-select-list.open').forEach(function(l) {
          approvefyUnportDropdown(l);
        });
        form.querySelectorAll('.custom-country-select-trigger.open').forEach(function(t) {
          t.classList.remove('open');
          t.setAttribute('aria-expanded', 'false');
        });
      }
      // Phase 13I: bind document/window handlers once (avoids listener growth on re-init).
      if (!approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound = true;
        document.addEventListener('click', function(e) {
          if (approvefyDropdownCloseGuardActive()) return;
          if (approvefyIsDropdownSearchTarget(e.target)) return;
          if (!e.target.closest('.custom-country-select-dropdown') &&
              !e.target.closest('.custom-country-select-list')) {
            document.querySelectorAll('.custom-country-select-list.open').forEach(function(l) {
              approvefyUnportDropdown(l);
            });
            document.querySelectorAll('.custom-country-select-trigger.open').forEach(function(t) {
              t.classList.remove('open');
              t.setAttribute('aria-expanded', 'false');
            });
          }
        });
      }
      dropdowns.forEach(function(dd) {
        if (dd.getAttribute('data-approvefy-dd-bound') === '1') return;
        var trigger = dd.querySelector('.custom-country-select-trigger');
        var list = dd.querySelector('.custom-country-select-list');
        var listInner = dd.querySelector('.custom-country-select-list-inner');
        var searchInput = dd.querySelector('.custom-country-select-search');
        var noResults = dd.querySelector('.custom-country-select-no-results');
        var hidden = dd.querySelector('input[type="hidden"]');
        if (trigger) {
          var trigImg = trigger.querySelector('.custom-country-select-trigger-flag img');
          if (trigImg) bindCountryFlagFallback(trigImg, hidden && hidden.value);
        }
        if (!trigger || !list || !hidden) return;
        dd.setAttribute('data-approvefy-dd-bound', '1');
        list.querySelectorAll('.custom-country-select-flag').forEach(function (img) {
          bindCountryFlagFallback(img, img.getAttribute('data-iso'));
        });
        if (hidden.value) setCountrySelectDropdownUI(dd, hidden.value, false);

        function visibleCountryItems() {
          return Array.prototype.slice.call((listInner || list).querySelectorAll('.custom-country-select-item')).filter(function (it) {
            return it.getAttribute('data-filter-hidden') !== 'true';
          });
        }

        function filterList(query) {
          var q = (query || '').toLowerCase().trim();
          var items = listInner ? listInner.querySelectorAll('.custom-country-select-item') : list.querySelectorAll('.custom-country-select-item');
          var visibleCount = 0;
          var firstVis = null;
          items.forEach(function(item) {
            item.classList.remove('kb-focus');
            var searchText = item.getAttribute('data-search') || '';
            var show = !q || searchText.indexOf(q) !== -1;
            item.setAttribute('data-filter-hidden', show ? 'false' : 'true');
            if (show) {
              visibleCount++;
              if (!firstVis) firstVis = item;
            }
          });
          if (q && firstVis) firstVis.classList.add('kb-focus');
          if (noResults) noResults.classList.toggle('visible', visibleCount === 0);
        }

        function close(focusTrigger) {
          list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (searchInput) { searchInput.value = ''; filterList(''); }
          if (focusTrigger) trigger.focus();
        }

        function selectCountryItem(item) {
          if (!item || item.getAttribute('data-filter-hidden') === 'true') return;
          var val = item.getAttribute('data-value');
          setCountrySelectDropdownUI(dd, val, true);
          close(true);
          syncAllCompanyTaxBlocks(form);
        }

        function open() {
          closeAll();
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (searchInput) { searchInput.value = ''; filterList(''); }
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-country-select-item.active') || list.querySelector('.custom-country-select-item');
          if (act) {
            act.classList.add('kb-focus');
            if (act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
          }
          // Autofocus opens the mobile keyboard and scrolls/resizes → instant close.
          if (searchInput && !approvefyIsCoarsePointer()) searchInput.focus();
        }

        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          if (list.classList.contains('open')) close(false); else open();
        });

        trigger.addEventListener('keydown', function(e) {
          var isOpen = list.classList.contains('open');
          if (e.key === 'Escape') {
            if (isOpen) { e.preventDefault(); close(true); }
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen) open(); else moveKbListFocus(list, visibleCountryItems(), e.key === 'ArrowDown' ? 1 : -1);
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!isOpen) open();
            else selectCountryItem(list.querySelector('.custom-country-select-item.kb-focus:not([data-filter-hidden="true"])') || visibleCountryItems()[0]);
          } else if (e.key === 'Tab' && isOpen && !searchInput) {
            close(false);
          }
        });

        if (searchInput) {
          var keepCountrySearchOpen = function (e) {
            if (e) e.stopPropagation();
            approvefyArmDropdownCloseGuard(1200);
          };
          searchInput.addEventListener('pointerdown', keepCountrySearchOpen);
          searchInput.addEventListener('touchstart', keepCountrySearchOpen, { passive: true });
          searchInput.addEventListener('mousedown', keepCountrySearchOpen);
          searchInput.addEventListener('click', keepCountrySearchOpen);
          searchInput.addEventListener('focus', function() {
            approvefyArmDropdownCloseGuard(1200);
            approvefyRepositionOpenDropdowns();
          });
          searchInput.addEventListener('input', function() { filterList(this.value); });
          searchInput.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { close(true); e.preventDefault(); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              moveKbListFocus(list, visibleCountryItems(), e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              selectCountryItem(list.querySelector('.custom-country-select-item.kb-focus:not([data-filter-hidden="true"])') || visibleCountryItems()[0]);
            } else if (e.key === 'Tab') {
              close(false);
            }
          });
        }

        list.addEventListener('pointerdown', function(e) { e.stopPropagation(); });
        list.addEventListener('touchstart', function(e) { e.stopPropagation(); }, { passive: true });
        list.addEventListener('mousedown', function(e) { e.stopPropagation(); });
        list.addEventListener('click', function(e) { e.stopPropagation(); });

        var itemsContainer = listInner || list;
        itemsContainer.querySelectorAll('.custom-country-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            selectCountryItem(item);
          });
        });
      });
    }

    function readSelectedCountryCode(formEl) {
      var hidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]') ||
        formEl.querySelector('input[name="country"]') ||
        formEl.querySelector('select[name="country"]');
      return hidden ? String(hidden.value || '').trim().toUpperCase() : '';
    }

    function syncCompanyTaxBlock(block) {
      if (!block) return;
      var jsonEl = block.querySelector('.company-tax-config-json');
      var mount = block.querySelector('[data-cti-dynamic="true"]');
      if (!jsonEl || !mount) return;
      var cfg;
      try {
        cfg = JSON.parse(jsonEl.textContent || '{}');
      } catch (e) {
        cfg = { countries: [] };
      }
      var formEl = block.closest('form') || form;
      var ctiCountryHid = block.querySelector('.company-tax-country-field input[type="hidden"]');
      var selected = ctiCountryHid && ctiCountryHid.value
        ? String(ctiCountryHid.value).trim().toUpperCase()
        : readSelectedCountryCode(formEl);
      var ctiZip = block.querySelector('input[name="zipCode"]');
      if (ctiZip) toggleDynamicRequiredInput(ctiZip, !!(selected && NO_POSTAL_ISO[selected]));
      var countries = Array.isArray(cfg.countries) ? cfg.countries : [];
      var match = null;
      for (var i = 0; i < countries.length; i++) {
        if (String(countries[i].countryCode || '').toUpperCase() === selected) {
          match = countries[i];
          break;
        }
      }
      // Clear previous dynamic fields so they are never submitted.
      mount.innerHTML = '';
      if (!match || !Array.isArray(match.fields) || match.fields.length === 0) return;

      var sectionHeading =
        translateLabel('Company Tax Information', null, 'company_tax_information') ||
        'Company Tax Information';
      var html = '<div class="custom-heading-h4">' + escapeHtml(sectionHeading) + '</div>';
      match.fields.forEach(function(f) {
        if (!f || typeof f !== 'object') return;
        var rawLabel = String(f.label || 'Field');
        var tk = f.translationKey && String(f.translationKey).trim();
        if (!tk && f.id) {
          tk = 'custom_field_cti' + String(f.id).replace(/[^a-z0-9]/gi, '').slice(0, 16);
        }
        var label = translateLabel(rawLabel, tk, null) || rawLabel;
        var key = String(f.key || '').trim();
        var name = getCompanyTaxSubmitName(key, selected);
        var required = f.required === true;
        var ph = translateFieldPlaceholder(
          { translationKey: tk, type: f.type, placeholder: f.placeholder },
          String(f.placeholder || '')
        );
        var help = '';
        if (f.helpText) {
          help = translateFieldHelpText({ translationKey: tk, type: f.type, helpText: f.helpText }) || String(f.helpText || '');
        }
        var inputType = f.type === 'number' ? 'number' : 'text';
        var textFormat = f.type === 'number' ? 'numbers' : String(f.textFormat || 'text');
        html += '<div class="custom-form-field field-w-100" data-cti-field="true">';
        html += '<label>' + escapeHtml(label) + (required ? ' <span class="required">*</span>' : '') + '</label>';
        if (help) html += '<p class="custom-help-text">' + escapeHtml(help) + '</p>';
        if (f.type === 'textarea') {
          html += '<textarea name="' + escapeHtml(name) + '" rows="3" data-field-type="company_tax_field" data-text-format="' +
            escapeHtml(textFormat) + '" data-cti-dynamic-input="true"' + (required ? ' required' : '') +
            ' placeholder="' + escapeHtml(ph) + '"></textarea>';
        } else {
          html += '<input type="' + inputType + '" name="' + escapeHtml(name) +
            '" data-field-type="company_tax_field" data-text-format="' + escapeHtml(textFormat) +
            '" data-cti-dynamic-input="true"' + (required ? ' required' : '') +
            ' placeholder="' + escapeHtml(ph) + '">';
        }
        html += '<div class="custom-field-error" style="display:none;"></div></div>';
      });
      mount.innerHTML = html;
    }

    function syncAllCompanyTaxBlocks(formEl) {
      if (!formEl) return;
      formEl.querySelectorAll('.company-tax-information-block').forEach(function(block) {
        syncCompanyTaxBlock(block);
      });
    }

    function initCompanyTaxInformation(formEl) {
      syncAllCompanyTaxBlocks(formEl);
      var countryHidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]');
      if (countryHidden && !countryHidden._approvefyCtiHooked) {
        countryHidden._approvefyCtiHooked = true;
        countryHidden.addEventListener('change', function() {
          syncAllCompanyTaxBlocks(formEl);
        });
      }
    }

    function initDatePickers() {
      var wraps = form.querySelectorAll('.custom-date-input-wrap');
      if (!wraps.length) return;
      var monthNames = MONTH_NAMES_FULL.map(function (m) { return m.charAt(0).toUpperCase() + m.slice(1); });
      var openPicker = null;

      function closeAllPickers() {
        if (openPicker) {
          openPicker.querySelector('.custom-date-picker').style.display = 'none';
          openPicker = null;
        }
      }

      wraps.forEach(function(wrap) {
        var input = wrap.querySelector('input[data-date-format]');
        var btn = wrap.querySelector('.custom-date-picker-btn');
        var pickerEl = wrap.querySelector('.custom-date-picker');
        var formatKey = wrap.getAttribute('data-date-format');
        if (!input || !pickerEl || !formatKey) return;

        function getDisplayYearMonth() {
          var raw = (input.value && input.value.trim()) || '';
          var iso = raw ? parseDateByFormat(raw, formatKey) : null;
          if (iso) {
            var p = iso.match(/^(\d{4})-(\d{2})/);
            if (p) return { year: parseInt(p[1], 10), month: parseInt(p[2], 10) - 1 };
          }
          var now = new Date();
          return { year: now.getFullYear(), month: now.getMonth() };
        }

        function renderCalendar(year, month) {
          var first = new Date(year, month, 1);
          var last = new Date(year, month + 1, 0);
          var startDay = first.getDay();
          var daysInMonth = last.getDate();
          var prevMonth = month === 0 ? 11 : month - 1;
          var prevYear = month === 0 ? year - 1 : year;
          var prevLast = new Date(prevYear, prevMonth + 1, 0);
          var prevDays = prevLast.getDate();
          var html = '<div class="custom-date-picker-header">' +
            '<button type="button" class="custom-date-picker-prev" aria-label="Previous month">&lsaquo;</button>' +
            '<span class="custom-date-picker-title">' + monthNames[month] + ' ' + year + '</span>' +
            '<button type="button" class="custom-date-picker-next" aria-label="Next month">&rsaquo;</button>' +
            '</div><table class="custom-date-picker-table"><thead><tr>' +
            '<th scope="col">Su</th><th scope="col">Mo</th><th scope="col">Tu</th><th scope="col">We</th><th scope="col">Th</th><th scope="col">Fr</th><th scope="col">Sa</th>' +
            '</tr></thead><tbody><tr>';
          var dayCount = 0;
          for (var i = 0; i < startDay; i++) {
            var d = prevDays - startDay + i + 1;
            html += '<td class="custom-date-picker-day other-month"><button type="button" data-year="' + prevYear + '" data-month="' + (prevMonth + 1) + '" data-day="' + d + '">' + d + '</button></td>';
            dayCount++;
          }
          for (var dayNum = 1; dayNum <= daysInMonth; dayNum++) {
            if (dayCount > 0 && dayCount % 7 === 0) html += '</tr><tr>';
            html += '<td class="custom-date-picker-day"><button type="button" data-year="' + year + '" data-month="' + (month + 1) + '" data-day="' + dayNum + '">' + dayNum + '</button></td>';
            dayCount++;
          }
          var nextMonthStart = 1;
          while (dayCount % 7 !== 0) {
            html += '<td class="custom-date-picker-day other-month"><button type="button" data-year="' + (month === 11 ? year + 1 : year) + '" data-month="' + (month === 11 ? 1 : month + 2) + '" data-day="' + nextMonthStart + '">' + nextMonthStart + '</button></td>';
            nextMonthStart++;
            dayCount++;
          }
          html += '</tr></tbody></table>';
          pickerEl.innerHTML = html;

          pickerEl.querySelector('.custom-date-picker-prev').addEventListener('click', function(e) {
            e.preventDefault();
            if (month === 0) { month = 11; year--; } else month--;
            renderCalendar(year, month);
          });
          pickerEl.querySelector('.custom-date-picker-next').addEventListener('click', function(e) {
            e.preventDefault();
            if (month === 11) { month = 0; year++; } else month++;
            renderCalendar(year, month);
          });

          pickerEl.querySelectorAll('.custom-date-picker-day button').forEach(function(bt) {
            bt.addEventListener('click', function(e) {
              e.preventDefault();
              var y = parseInt(bt.getAttribute('data-year'), 10);
              var m = parseInt(bt.getAttribute('data-month'), 10);
              var d = parseInt(bt.getAttribute('data-day'), 10);
              var mStr = m < 10 ? '0' + m : String(m);
              var dStr = d < 10 ? '0' + d : String(d);
              var iso = y + '-' + mStr + '-' + dStr;
              input.value = formatDateToDisplay(iso, formatKey);
              pickerEl.style.display = 'none';
              openPicker = null;
              input.focus();
            });
          });
        }

        function showPicker() {
          closeAllPickers();
          openPicker = wrap;
          var dm = getDisplayYearMonth();
          renderCalendar(dm.year, dm.month);
          pickerEl.style.display = 'block';
        }

        btn.addEventListener('click', function(e) {
          e.preventDefault();
          if (pickerEl.style.display === 'block') { closeAllPickers(); return; }
          showPicker();
        });
        input.addEventListener('focus', function() { showPicker(); });
        input.addEventListener('click', function() { showPicker(); });
      });

      approvefyInstance.listenRenderDocument('click', function(e) {
        if (openPicker && !openPicker.contains(e.target)) closeAllPickers();
      });
      approvefyInstance.listenRenderDocument('keydown', function(e) {
        if (e.key === 'Escape') closeAllPickers();
      });
    }

    /** Ensure Liquid phone fields have a complete native <select> without rebuilding the form. */
    function hydrateLiquidPhoneCountrySelects() {
      form.querySelectorAll('.custom-phone-wrapper').forEach(function(wrapper, idx) {
        var phoneField = wrapper.closest('[data-approvefy-phone-field], .custom-phone-field');
        if (!phoneField) {
          phoneField = document.createElement('div');
          phoneField.className = 'custom-phone-field';
          phoneField.setAttribute('data-approvefy-phone-field', '1');
          wrapper.parentNode.insertBefore(phoneField, wrapper);
          phoneField.appendChild(wrapper);
        }
        var existing = wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
        if (existing && existing.options && existing.options.length > 1) {
          return;
        }
        var tel = wrapper.querySelector('input[type="tel"], input[name="phone"], input[data-field-type="phone"]');
        var defaultCountry =
          (existing && existing.value) ||
          (tel && tel.getAttribute('data-phone-country')) ||
          shopCountryCode ||
          'US';
        var uniqueId =
          (existing && existing.getAttribute('data-unique')) ||
          'phone-cc-liquid-' + idx;
        var labelEl = phoneField.parentElement && phoneField.parentElement.querySelector('label');
        var built = buildPhoneNativeSelectHTML(defaultCountry, uniqueId, labelEl ? labelEl.textContent : '');
        var tmp = document.createElement('div');
        tmp.innerHTML = built.html;
        if (existing) {
          while (tmp.firstChild) wrapper.insertBefore(tmp.firstChild, existing);
          wrapper.removeChild(existing);
          var oldDial = wrapper.querySelectorAll('input[name="phoneCountryCode"]');
          if (oldDial.length > 1) {
            for (var oi = 0; oi < oldDial.length - 1; oi++) {
              if (oldDial[oi].parentNode) oldDial[oi].parentNode.removeChild(oldDial[oi]);
            }
          }
        } else if (tel) {
          while (tmp.firstChild) wrapper.insertBefore(tmp.firstChild, tel);
        }
      });
    }

    function findMatchingCfgField(cfgFields, type, fKey, name) {
      for (var i = 0; i < cfgFields.length; i++) {
        var cf = cfgFields[i];
        if (cf && String(cf.type || '').toLowerCase() === type && (getConditionalFieldKey(cf) === fKey || getFieldName(cf, i) === name)) return cf;
      }
      return null;
    }

    function hydrateLiquidCountrySelects() {
      var cfgFields = (config && Array.isArray(config.fields)) ? config.fields : [];
      form.querySelectorAll('.custom-country-select-dropdown').forEach(function (dd) {
        if (dd.querySelector('.custom-country-select-list') || dd.getAttribute('data-single-option') === 'true') return;
        var hidden = dd.querySelector('input[type="hidden"]');
        var trigger = dd.querySelector('.custom-country-select-trigger');
        if (!hidden || !trigger) return;
        var wrap = dd.closest('.custom-form-field');
        var fieldSpec = findMatchingCfgField(cfgFields, 'country', wrap && wrap.getAttribute('data-field-key'), hidden.name) || {
          type: 'country',
          showAllCountries: dd.getAttribute('data-show-all-countries') === 'true',
          phoneCountryCode: dd.getAttribute('data-default-country') || ''
        };
        var opts = getCountryOptionsForAddressField(fieldSpec);
        var curVal = String(hidden.value || '').trim().toUpperCase();
        var selCp = curVal ? { c: curVal } : (!form._approvefyUserTouched ? pickDefaultCountryForField(fieldSpec) : null);
        var selIso = selCp ? selCp.c : '';
        if (opts.length <= 1) {
          dd.setAttribute('data-single-option', 'true');
          ['tabindex', 'role', 'aria-expanded', 'aria-haspopup'].forEach(function (a) { trigger.removeAttribute(a); });
          var chev = trigger.querySelector('.custom-dropdown-chevron');
          if (chev) chev.remove();
        } else {
          var panel = document.createElement('div');
          panel.className = 'custom-country-select-list custom-dropdown-panel';
          panel.setAttribute('role', 'listbox');
          panel.innerHTML = buildCountryPanelInnerHtml(opts, selIso);
          dd.insertBefore(panel, hidden);
        }
        if (!curVal && selIso) hidden.setAttribute('data-initial-value', selIso);
        if (curVal || selIso) setCountrySelectDropdownUI(dd, curVal || selIso, false);
      });
    }

    function hydrateLiquidDateFields() {
      var cfgFields = (config && Array.isArray(config.fields)) ? config.fields : [];
      if (!cfgFields.length) return;
      form.querySelectorAll('input[data-field-type="date"]:not([data-date-format])').forEach(function (inp, dIdx) {
        var wrap = inp.closest('.custom-form-field');
        var matched = findMatchingCfgField(cfgFields, 'date', wrap && wrap.getAttribute('data-field-key'), inp.name);
        if (!matched || !matched.dateFormat || inp.closest('.custom-date-input-wrap')) return;
        var fmt = matched.dateFormat;
        inp.setAttribute('data-date-format', fmt);
        inp.setAttribute('autocomplete', 'off');
        if (!matched.placeholderEmpty && !matched.placeholder) inp.placeholder = DATE_FORMAT_PLACEHOLDERS[fmt] || 'YYYY-MM-DD';
        var dWrap = document.createElement('div');
        dWrap.className = 'custom-date-input-wrap';
        dWrap.id = (form.id || 'afy') + '-dw-' + dIdx;
        dWrap.setAttribute('data-date-format', fmt);
        inp.parentNode.insertBefore(dWrap, inp);
        dWrap.appendChild(inp);
        dWrap.insertAdjacentHTML('beforeend', buildDatePickerTailHtml());
      });
    }

    function runApprovefyFieldEnhancements() {
      if (typeof form._approvefyPhoneCleanup === 'function') {
        try { form._approvefyPhoneCleanup(); } catch (ePhoneClean) { void ePhoneClean; }
      }
      if (form.querySelector('.custom-file-upload-zone')) {
        initFileUploadZones();
      }
      if (form.querySelector('[data-approvefy-phone-field], .custom-phone-field, input[data-field-type="phone"], input[name="phone"]')) {
        hydrateLiquidPhoneCountrySelects();
        initPhoneCountrySelects();
        initPhoneInputSyncCountryCode();
        initPhoneAlreadyRegisteredCheck();
      }
      hydrateLiquidCountrySelects();
      hydrateLiquidDateFields();
      initAddressAutocomplete(form);
      initCustomSelectDropdowns();
      initCountrySelectDropdowns();
      initDatePickers();
      initCompanyTaxInformation(form);
      var initCountry = readSelectedCountryCode(form);
      if (initCountry) syncAddressFieldsForCountry(form, initCountry, false);
      try {
        if (config && Array.isArray(config.fields)) applyConditionalVisibility(form, config.fields);
      } catch (eCondSync) { void eCondSync; }
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(runApprovefyFieldEnhancements);
      });
    } else {
      setTimeout(runApprovefyFieldEnhancements, 0);
    }

    const submitBtn =
      form.querySelector('[data-approvefy-submit]') ||
      form.querySelector('button.custom-submit-btn, button[id^="custom-submit-btn"]') ||
      document.getElementById('custom-submit-btn');
    const btnText =
      (submitBtn && submitBtn.querySelector('.approvefy-btn-text, #btn-text, [id^="btn-text"]')) ||
      form.querySelector('.approvefy-btn-text, #btn-text') ||
      document.getElementById('btn-text');
    const btnLoading =
      (submitBtn && submitBtn.querySelector('.approvefy-btn-loading, #btn-loading, [id^="btn-loading"]')) ||
      form.querySelector('.approvefy-btn-loading, #btn-loading') ||
      document.getElementById('btn-loading');
    const messageDiv =
      form.querySelector('[data-approvefy-form-message]') ||
      form.querySelector('.approvefy-form-footer-message, [id^="custom-message"]') ||
      document.getElementById('custom-message');

    // Optional consented analytics — never blocks field enhancements or submit.
    try {
      initApprovefyAnalyticsTracking(form, config);
    } catch (eAnalyticsInit) {
      void eAnalyticsInit;
    }
    
    if (form.getAttribute('data-approvefy-submit-bound') === '1') {
      return;
    }
    form.setAttribute('data-approvefy-submit-bound', '1');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form._approvefySubmitInFlight) return;

      if (isShopifyDesignMode()) {
        showMessage(
          'Theme editor preview only. Save the theme, then test registration on your live storefront.',
          'warning'
        );
        return;
      }

      if (config && config.registrationClosed) {
        var limitMsg =
          (typeof config.registrationClosedMessage === 'string' && config.registrationClosedMessage.trim()) ||
          'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
        showMessage(limitMsg, 'warning');
        return;
      }

      hideGlobalFormMessage();
      clearAllInlineFieldErrors(form);

      var requiredMsg = t('fieldRequired');
      if (!requiredMsg || requiredMsg === 'fieldRequired') requiredMsg = 'This field is required.';
      form.querySelectorAll('.custom-phone-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });

      var requiredInputs = form.querySelectorAll('input[required]:not([type="hidden"]), textarea[required]');
      for (var ri = 0; ri < requiredInputs.length; ri++) {
        var inp = requiredInputs[ri];
        var val = (inp.value && inp.value.trim()) || '';
        if (!val) {
          displayInlineFieldError(inp, requiredMsg);
          return;
        }
      }
      var requiredHidden = form.querySelectorAll('input[type="hidden"][required]');
      for (var rh = 0; rh < requiredHidden.length; rh++) {
        var hid = requiredHidden[rh];
        var hVal = (hid.value && hid.value.trim()) || '';
        if (!hVal) {
          var trigger = hid.closest('.custom-form-field');
          var focusEl = trigger ? trigger.querySelector('[tabindex="0"]') : null;
          if (focusEl) {
            displayInlineFieldError(focusEl, requiredMsg);
          } else {
            displayInlineFieldError(hid, requiredMsg);
          }
          return;
        }
      }
      var radioGroups = form.querySelectorAll('input[type="radio"][required]');
      for (var rg = 0; rg < radioGroups.length; rg++) {
        var r = radioGroups[rg];
        var name = r.getAttribute('name');
        var checked = form.querySelector('input[type="radio"][name="' + name.replace(/"/g, '\\"') + '"]:checked');
        if (!checked) {
          displayInlineFieldError(r, requiredMsg);
          return;
        }
      }

      var emailInputForValidation = form.querySelector('input[name="email"]');
      var emailWrap = emailInputForValidation ? emailInputForValidation.closest('.custom-form-field') : null;
      var emailErrEl = emailWrap ? emailWrap.querySelector('.custom-field-error') : null;
      var emailValueForValidation = emailInputForValidation ? (emailInputForValidation.value || '') : '';
      if (!emailInputForValidation) {
        var hiddenEmailInput = form.querySelector('input[type="hidden"][name="email"]');
        emailValueForValidation = hiddenEmailInput ? (hiddenEmailInput.value || '') : '';
      }
      if (emailValueForValidation && !isApprovefyValidEmailSyntax(emailValueForValidation)) {
        var invalidEmailMsg = t('invalidEmailFormat');
        if (!invalidEmailMsg || invalidEmailMsg === 'invalidEmailFormat') invalidEmailMsg = 'Please enter a valid email address.';
        if (emailErrEl) {
          emailErrEl.textContent = invalidEmailMsg;
          emailErrEl.style.display = 'block';
        } else {
          showMessage(invalidEmailMsg, 'error');
        }
        if (emailInputForValidation) emailInputForValidation.focus();
        return;
      }

      if (approvefyHasBlockingUploads()) {
        var blockMsg = t('uploadIncompleteBlock');
        if (!blockMsg || blockMsg === 'uploadIncompleteBlock') {
          blockMsg = 'Please wait for file uploads to finish before submitting.';
        }
        showMessage(blockMsg, 'error');
        return;
      }

      var fileZones = form.querySelectorAll('.custom-file-upload-zone');
      var fileError = false;
      fileZones.forEach(function(zone) {
        if (zone.getAttribute('data-approvefy-cond-skip') === '1') return;
        var fieldName = zone.getAttribute('data-field-name');
        var isRequired = zone.getAttribute('data-required') === 'true';
        var errorDiv = document.getElementById(zone.id + '-error');
        var value = fileDataMap[fieldName];
        var isEmpty = approvefyFileFieldValueEmpty(value);
        if (isRequired && isEmpty) {
          var reqMsg = t('fileRequired');
          if (errorDiv) { errorDiv.textContent = (reqMsg && reqMsg !== 'fileRequired') ? reqMsg : 'This file is required.'; errorDiv.style.display = 'block'; }
          fileError = true;
        }
      });
      if (fileError) return;

      var dateFormatInputsCheck = form.querySelectorAll('input[data-date-format]');
      for (var di = 0; di < dateFormatInputsCheck.length; di++) {
        var dateInp = dateFormatInputsCheck[di];
        if (isCondSkippedEl(dateInp)) continue;
        var rawVal = (dateInp.value && dateInp.value.trim()) || '';
        if (rawVal && !parseDateByFormat(rawVal, dateInp.getAttribute('data-date-format'))) {
          var dateErrMsg = t('invalidDateFormat');
          if (!dateErrMsg || dateErrMsg === 'invalidDateFormat') dateErrMsg = 'Please enter the date in the correct format.';
          if (!displayInlineFieldError(dateInp, dateErrMsg)) showMessage(dateErrMsg, 'error');
          return;
        }
      }

      if (showTextFormatErrorNearField(form, config && config.fields, null)) return;
      if (showAdvancedValidationErrorNearField(form, config && config.fields, null)) return;

      form.querySelectorAll('.custom-checkbox-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      var checkboxGroups = form.querySelectorAll('.custom-options-group[data-min-required]');
      for (var cg = 0; cg < checkboxGroups.length; cg++) {
        var group = checkboxGroups[cg];
        if (isCondSkippedEl(group)) continue;
        var minRequired = parseInt(group.getAttribute('data-min-required'), 10) || 0;
        if (minRequired < 1) continue;
        if (group.querySelectorAll('input[type="checkbox"]:checked').length < minRequired) {
          var fieldWrap = group.closest('.custom-form-field');
          var label = group.getAttribute('data-field-label') || t('thisField');
          var msgKey = t('checkboxMinRequired');
          var cbMsg = ((msgKey && msgKey !== 'checkboxMinRequired') ? msgKey : 'Please select at least {min} option(s) for "{label}".')
            .replace('{min}', String(minRequired)).replace('{label}', label);
          var cbErrEl = fieldWrap ? fieldWrap.querySelector('.custom-checkbox-error') : null;
          if (cbErrEl) { cbErrEl.textContent = cbMsg; cbErrEl.style.display = 'block'; } else showMessage(cbMsg, 'error');
          var firstCb = group.querySelector('input[type="checkbox"]');
          if (firstCb) firstCb.focus();
          return;
        }
      }

      var zipInput = form.querySelector('input[name="zipCode"]');
      if (zipInput && !isCondSkippedEl(zipInput)) {
        var rawZip = (zipInput.value && zipInput.value.trim()) || '';
        if (rawZip) {
          var countryCode = readSelectedCountryCode(form) || String(shopCountryCode || '').toUpperCase();
          var zipErrMsg = '';
          if (countryCode === 'LK' && rawZip.replace(/\D/g, '').length !== 5) zipErrMsg = 'Postal code must be 5 digits.';
          else if (countryCode === 'US' && !/^\d{5}(-\d{4})?$/.test(rawZip)) zipErrMsg = 'Enter a valid US ZIP code (e.g. 90210).';
          else if (countryCode === 'CA' && !/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(rawZip)) zipErrMsg = 'Enter a valid Canadian postal code.';
          else if (!advMatchFormat(rawZip, 'postal_code')) zipErrMsg = 'Enter a valid postal code.';
          if (zipErrMsg) {
            if (!displayInlineFieldError(zipInput, zipErrMsg)) showMessage(zipErrMsg, 'error');
            return;
          }
        }
      }

      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (phoneInput && !isCondSkippedEl(phoneInput)) {
        var phoneFmtErr = validatePhoneInputRequired(phoneInput, phoneInput.hasAttribute('required'));
        if (phoneFmtErr) { showPhoneValidationError(phoneInput, phoneFmtErr); return; }
        if (phoneInput.getAttribute('data-phone-taken') === 'true') {
          var phWrap = phoneInput.closest('.custom-form-field');
          var phoneErr = document.getElementById('phone-field-error') || (phWrap && phWrap.querySelector('.custom-phone-error'));
          var phoneMsg = t('phoneAlreadyRegistered');
          if (phoneErr) { phoneErr.style.display = 'block'; phoneErr.textContent = (phoneMsg && phoneMsg !== 'phoneAlreadyRegistered') ? phoneMsg : 'This phone number is already registered. Please use a different number.'; }
          phoneInput.focus();
          return;
        }
      }
      
      if (form._approvefySubmitInFlight) return;
      form._approvefySubmitInFlight = true;
      submitBtn.disabled = true;
      btnText.style.display = 'none';
      btnLoading.style.display = 'inline-flex';

      var registrationSucceeded = false;

      try {
        const formData = new FormData(form);

        // Disabled fields are omitted from FormData; always send locked logged-in account email.
        var hiddenLockedEmail = form.querySelector(
          'input[type="hidden"][name="email"][data-email-locked-hidden="true"]'
        );
        var lockedEmailDisplay = form.querySelector('input[data-email-locked="true"]');
        var emailForSubmit =
          (hiddenLockedEmail && String(hiddenLockedEmail.value || '').trim()) ||
          (lockedEmailDisplay && String(lockedEmailDisplay.value || '').trim()) ||
          (typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '');
        if (emailForSubmit) {
          formData.set('email', emailForSubmit);
        }

        var dateFormatInputs = form.querySelectorAll('input[data-date-format]');
        dateFormatInputs.forEach(function(inp) {
          var formatKey = inp.getAttribute('data-date-format');
          var raw = (inp.value && inp.value.trim()) || '';
          if (raw) {
            var normalized = parseDateByFormat(raw, formatKey);
            if (normalized) formData.set(inp.name, normalized);
          }
        });

        if (phoneInput) {
          var composedPhone = getFullPhoneValue();
          if (composedPhone) formData.set('phone', composedPhone);
        }
        formData.delete('phoneCountryCode');
        formData.delete('phoneCountryIso');

        for (var fk in fileDataMap) {
          if (!Object.prototype.hasOwnProperty.call(fileDataMap, fk)) continue;
          var skipZone = form.querySelector(
            '.custom-file-upload-zone[data-field-name="' + fk.replace(/"/g, '') + '"][data-approvefy-cond-skip="1"]',
          );
          if (skipZone) continue;
          formData.append(fk, JSON.stringify(approvefySerializeFileFieldValue(fileDataMap[fk])));
        }

        formData.delete('');
        var keysToRemove = [];
        for (var pair of formData.entries()) {
          if (pair[1] instanceof File) keysToRemove.push(pair[0]);
        }
        keysToRemove.forEach(function(k) { formData.delete(k); });

        if (cfg.customerLoggedIn && cfg.shopifyLoggedInCustomerId != null && String(cfg.shopifyLoggedInCustomerId) !== '') {
          var cidSubmit = String(cfg.shopifyLoggedInCustomerId);
          if (!formData.get('loggedInShopifyCustomerId')) {
            formData.set('loggedInShopifyCustomerId', cidSubmit);
          }
        }

        var submitFormId =
          (config && config.id && String(config.id).trim()) ||
          (typeof readEmbedFormId() === 'string' ? readEmbedFormId() : '');
        if (submitFormId) {
          formData.set('formId', submitFormId);
        }

        if (approvefyDirectUploadLiveEnabled()) {
          var uploadImplForSubmit =
            typeof approvefyInstantiateDirectUploadImpl === 'function'
              ? approvefyInstantiateDirectUploadImpl()
              : null;
          var attemptTok =
            uploadImplForSubmit && typeof uploadImplForSubmit.getAttemptToken === 'function'
              ? uploadImplForSubmit.getAttemptToken()
              : '';
          if (attemptTok) formData.set('afy_attempt_token', attemptTok);
        }

        // Consent withdrawal / deny: never attribute submissions without analytics consent.
        if (
          form &&
          form._approvefyAnalyticsSessionKey &&
          typeof approvefyAnalyticsProcessingAllowed === 'function' &&
          approvefyAnalyticsProcessingAllowed()
        ) {
          formData.set('analyticsSessionKey', String(form._approvefyAnalyticsSessionKey));
        }

        const shop = window.Shopify?.shop || (cfg.shop || '');
        
        const response = await fetch(approvefyAppProxyUrl('register', '?shop=' + encodeURIComponent(shop)), {
          method: 'POST',
          body: formData
        });
        
        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          var invResp = t('invalidResponse');
          data = { error: (invResp && invResp !== 'invalidResponse') ? invResp : 'Invalid response from server' };
        }
        
        var persistedRegistrationId =
          data && data.registrationId != null ? String(data.registrationId).trim() : '';
        if (
          response.ok &&
          (data.success === true || data.success === 'true') &&
          !persistedRegistrationId
        ) {
          data.error = 'registration_save_failed';
        }
        var okSuccess =
          response.ok &&
          (data.success === true || data.success === 'true') &&
          persistedRegistrationId.length > 0;
        if (okSuccess) {
          // First-sign-in form: honor Shopify's absolute continue URL when present.
          var shopifyContinue =
            typeof window.__approvefyShopifyFirstSignInContinueUrl === 'string'
              ? window.__approvefyShopifyFirstSignInContinueUrl
              : null;
          if (shopifyContinue) {
            window.location.href = shopifyContinue;
            return;
          }
          var afterSubmit = (data.afterSubmit === 'redirect') ? 'redirect' : 'message';
          var redirectUrl = (data.redirectUrl && String(data.redirectUrl).trim()) ? String(data.redirectUrl).trim() : '';
          if (afterSubmit === 'redirect' && redirectUrl && !isUnsafeRegistrationRedirectUrl(redirectUrl)) {
            window.location.href = redirectUrl;
            return;
          }
          if (cfg.customerLoggedIn) {
            setLoggedInPendingSubmittedSession();
            clearStoredApprovalConfigCache();
            mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
            registrationSucceeded = true;
          } else {
          // Prefer server copy (auto vs manual, custom success text); do not let generic t('success_message') override API message.
          var serverLine =
            (typeof data.successMessage === 'string' && data.successMessage.trim()) ||
            (typeof data.message === 'string' && data.message.trim()) ||
            '';
          var trOk = t('success_message');
          if (!trOk || trOk === 'success_message') trOk = '';
          var trReg = t('registrationSuccess');
          if (!trReg || trReg === 'registrationSuccess') trReg = '';
          var successMsg = serverLine || trOk || trReg || 'Registration successful!';
          var isAutoApproved = data.approved === true || data.approvalMode === 'auto';
          // Hide all fields / tabs / submit and show a large success card only.
          // Auto-approval: include Log in button so the customer can sign in immediately.
          clearStoredApprovalConfigCache();
          mountLoggedInPendingHtml(
            buildGuestRegistrationSuccessHtml(successMsg, { showLogin: isAutoApproved }),
          );
          registrationSucceeded = true;
          try {
            var successRoot =
              document.querySelector('.approvefy-status-panel') ||
              document.querySelector('.approvefy-success-screen') ||
              document.getElementById('custom-registration-container');
            if (successRoot && successRoot.scrollIntoView) {
              successRoot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          } catch (scrollErr) { /* ignore */ }
          }
        } else {
          const rawErr = data.error || data.message || (data.details && data.details.map(function(d){ return d.message; }).join(', ')) || '';
          var rawTrim = typeof rawErr === 'string' ? rawErr.trim() : '';
          var isPendingDuplicate =
            rawTrim === 'email_already_pending_registration' || rawTrim === 'email_pending_approval';
          var isRejectedRegistration = rawTrim === 'email_registration_rejected';
          var isApprovalRemovedContactSupport =
            rawTrim === 'email_approval_removed_contact_support';
          var isPlanLimitReached = rawTrim === 'plan_limit_reached';
          var isFormNotFound = rawTrim === 'form_not_found';
          var errMsg = '';
          var useHtmlMessage = false;
          if (rawTrim) {
            if (isPendingDuplicate) {
              var penDup = t('emailAlreadyPendingRegistration');
              errMsg =
                penDup && penDup !== 'emailAlreadyPendingRegistration'
                  ? penDup
                  : 'This customer is already registered. Approval is pending.';
            } else if (isRejectedRegistration) {
              errMsg = buildRejectedRegistrationMessageHtml();
              useHtmlMessage = true;
            } else if (isApprovalRemovedContactSupport) {
              errMsg = buildApprovalRemovedSupportMessageHtml();
              useHtmlMessage = true;
            } else if (isPlanLimitReached) {
              errMsg =
                (typeof data.message === 'string' && data.message.trim()) ||
                'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
            } else if (isFormNotFound) {
              errMsg = t('formUnavailable');
            } else {
              errMsg = translateError(rawTrim);
            }
          } else {
            errMsg =
              t('registrationFailed') !== 'registrationFailed'
                ? t('registrationFailed')
                : 'Registration failed. Please try again.';
          }
          if (cfg.customerLoggedIn && isPendingDuplicate) {
            setLoggedInPendingSubmittedSession();
            clearStoredApprovalConfigCache();
            mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
          } else if (useHtmlMessage) {
            showMessageHtml(errMsg, 'error');
          } else if (showTextFormatErrorNearField(form, config && config.fields, errMsg)) {
            hideGlobalFormMessage();
          } else {
            showMessage(errMsg, isPendingDuplicate ? 'warning' : 'error');
          }
        }
      } catch (error) {
        var errOccurred = t('errorOccurred');
        showMessage((errOccurred && errOccurred !== 'errorOccurred' ? errOccurred : 'An error occurred. Please try again.') + ' ' + (error.message || ''), 'error');
      } finally {
        if (!registrationSucceeded) form._approvefySubmitInFlight = false;
        if (submitBtn) {
          submitBtn.disabled = !!registrationSucceeded;
        }
        if (btnText) btnText.style.display = 'inline';
        if (btnLoading) btnLoading.style.display = 'none';
      }
    });
    
    function renderMessage(content, type, asHtml) {
      var el = messageDiv && messageDiv.isConnected ? messageDiv : document.getElementById('custom-message');
      if (!el) return;
      if (asHtml) el.innerHTML = content;
      else el.textContent = content;
      el.className = 'custom-message ' + (type || 'error');
      el.style.display = 'block';
    }
    function showMessage(msg, type) {
      renderMessage(msg, type, false);
    }
    function showMessageHtml(html, type) {
      renderMessage(html, type, true);
    }

    if (config && config.registrationClosed) {
      var planClosedMsg =
        (typeof config.registrationClosedMessage === 'string' && config.registrationClosedMessage.trim()) ||
        'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
      showMessage(planClosedMsg, 'warning');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-disabled', 'true');
      }
    }
  }

  return {
    root: instanceRoot || null,
    primary: !!isPrimaryInstance,
    reinit: function () {
      var block = document.querySelector('[data-approvefy-registration-block]');
      if (block) block.removeAttribute('data-approvefy-mounted');
      approvefyInstanceGlobals.__approvefyRegistrationFormMounted = false;
      return init(shop);
    },
    dispose: function () {
      // Bumping both sequences makes every pending init / config continuation of this block a no-op.
      approvefyInitSeq++;
      localeConfigRequestId++;
      try {
        if (approvefyConfigAbort) approvefyConfigAbort.abort();
      } catch (eAbortDispose) {
        void eAbortDispose;
      }
      if (approvefyRevalidateTimer) clearTimeout(approvefyRevalidateTimer);
      approvefyRevalidateTimer = 0;
      // Open dropdown panels are ported to <body>; drop the ones whose home was inside this block.
      if (instanceRoot) {
        document.querySelectorAll('.approvefy-dropdown-ported').forEach(function (list) {
          var home = list._approvefyHome;
          if (home && home.parent && instanceRoot.contains(home.parent) && list.parentNode) {
            list.parentNode.removeChild(list);
          }
        });
      }
      approvefyInstance.resetRenderListeners();
      approvefyInstance.cleanups.splice(0).forEach(function (cleanup) {
        try {
          cleanup();
        } catch (eCleanup) {
          void eCleanup;
        }
      });
    },
  };
  }

  /** Live runtime instances: one per Registration Form block, or one page-level instance. */
  var approvefyInstances = [];
  var approvefyInstanceSeq = 0;

  function approvefyRuntimeAllowed() {
    if (!window.__APPROVEFY_APP_EMBED_ENABLED) return false;
    if (window.__APPROVEFY_REGISTRATION_FORM_ENABLED === false) return false;
    if (window.__approvefyRegistrationAssetsEnabled === false) return false;
    return hasApprovefyMountOrRegisterPage();
  }

  function approvefyIsAccountRegisterPath() {
    return String(window.location.pathname || '').toLowerCase().indexOf('/account/register') !== -1;
  }

  function disposeApprovefyInstance(inst) {
    try {
      inst.dispose();
    } catch (eDispose) {
      void eDispose;
    }
    if (inst.root && inst.root.__approvefyRuntimeInstance === inst) inst.root.__approvefyRuntimeInstance = null;
  }

  function pruneApprovefyInstances(shouldDispose) {
    approvefyInstances = approvefyInstances.filter(function (inst) {
      var drop = (inst.root && !inst.root.isConnected) || (shouldDispose && shouldDispose(inst));
      if (drop) disposeApprovefyInstance(inst);
      return !drop;
    });
  }

  function showApprovefyBlockFallback(block) {
    try {
      var loading = block && block.querySelector('[data-approvefy-eligibility-loading]');
      if (loading) loading.setAttribute('hidden', 'hidden');
      var fallback = block && block.querySelector('[data-approvefy-eligibility-fallback]');
      if (fallback) fallback.removeAttribute('hidden');
    } catch (eBlockFallback) {
      void eBlockFallback;
    }
  }

  function bootApprovefyInstance(root) {
    var hasPrimary = approvefyInstances.some(function (inst) {
      return inst.primary;
    });
    var inst = bootApprovefyRegistrationRuntime(root, root ? 'afy' + ++approvefyInstanceSeq : '', !hasPrimary);
    approvefyInstances.push(inst);
    if (root) root.__approvefyRuntimeInstance = inst;
    return inst;
  }

  /** Boots every unmounted block (or the page-level instance) and disposes instances whose block is gone. */
  function mountApprovefyRegistrationInstances() {
    pruneApprovefyInstances(null);
    var blocks = Array.prototype.slice.call(document.querySelectorAll('[data-approvefy-registration-block]'));
    // /account/register: the app embed renders one page-level form and hides section blocks.
    if (approvefyIsAccountRegisterPath() || !blocks.length) {
      if (!approvefyInstances.length) bootApprovefyInstance(null);
      return { booted: 1, failed: 0 };
    }
    pruneApprovefyInstances(function (inst) {
      return !inst.root;
    });
    var booted = 0;
    var failed = 0;
    blocks.forEach(function (block) {
      var existing = block.__approvefyRuntimeInstance;
      if (existing && approvefyInstances.indexOf(existing) !== -1) return;
      try {
        bootApprovefyInstance(block);
        booted++;
      } catch (eBlockBoot) {
        failed++;
        showApprovefyBlockFallback(block);
      }
    });
    return { booted: booted, failed: failed };
  }

  var approvefyDesignMountTimer = null;
  function scheduleDesignPreviewInit() {
    clearTimeout(approvefyDesignMountTimer);
    approvefyDesignMountTimer = setTimeout(function () {
      try {
        mountApprovefyRegistrationInstances();
      } catch (eDesignMount) {
        void eDesignMount;
      }
    }, 250);
  }

  function bindApprovefyInstanceLifecycle() {
    document.addEventListener('shopify:section:unload', function (ev) {
      var section = ev && ev.target;
      if (!section || !section.contains) return;
      pruneApprovefyInstances(function (inst) {
        return !!(inst.root && section.contains(inst.root));
      });
    });
    document.addEventListener('shopify:section:load', function (ev) {
      var section = ev && ev.target;
      if (!section || !section.querySelector || !section.querySelector('[data-approvefy-registration-block]')) return;
      if (approvefyIsAccountRegisterPath()) {
        approvefyInstances.forEach(function (inst) {
          if (!inst.root) inst.reinit();
        });
        return;
      }
      mountApprovefyRegistrationInstances();
    });
    if (isShopifyDesignModeEarly() && typeof MutationObserver === 'function') {
      var approvefyDesignMountObserver = new MutationObserver(scheduleDesignPreviewInit);
      var observeRoot = document.getElementById('MainContent') || document.body || document.documentElement;
      if (observeRoot) {
        approvefyDesignMountObserver.observe(observeRoot, { childList: true, subtree: true });
      }
    }
  }

  function runApprovefyRegistrationBoot() {
    try {
      if (window.__approvefyRegistrationScriptLoaded || !approvefyRuntimeAllowed()) return;
      window.__approvefyRegistrationScriptLoaded = true;
      var result = mountApprovefyRegistrationInstances();
      bindApprovefyInstanceLifecycle();
      if (result.failed && !result.booted) throw new Error('Approvefy registration runtime failed to boot');
      window.__approvefyRegistrationRuntimeReady = true;
    } catch (eBoot) {
      window.__approvefyRegistrationScriptLoaded = window.__approvefyRegistrationRuntimeReady = false;
      try {
        if (window.__approvefyShowEligibilityFallback) window.__approvefyShowEligibilityFallback();
      } catch (eFallback) {
        /* ignore */
      }
    }
  }

  if (!hasApprovefyMountOrRegisterPage() && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runApprovefyRegistrationBoot, { once: true });
  } else {
    runApprovefyRegistrationBoot();
  }
})();