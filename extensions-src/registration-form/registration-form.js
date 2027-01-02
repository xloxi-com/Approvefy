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

  function resolveApprovefyInitialAuthTab() {
    try {
      var t = String(new URLSearchParams(window.location.search || '').get('tab') || '').toLowerCase();
      if (t === 'register' || t === 'signup' || t === 'sign-up') return 'register';
    } catch (eTab) {}
    return 'login';
  }

  function resolveLoggedInAccountTab() {
    try {
      var t = String(new URLSearchParams(window.location.search || '').get('tab') || '').toLowerCase();
      if (t === 'account' || t === 'login') return 'login';
    } catch (eAcctTab) {}
    return 'register';
  }

  function mountLiquidAuthTabs(rootEl, tabsHtml, loginPanelHtml, startOnLogin) {
    if (!rootEl || !tabsHtml) return;
    if (rootEl.querySelector('.approvefy-auth-tabs') && !rootEl.querySelector('[id^="approvefy-panel-login"]') && loginPanelHtml) {
      var loggedRegister = document.createElement('div');
      loggedRegister.id = 'approvefy-panel-register';
      loggedRegister.setAttribute('role', 'tabpanel');
      if (startOnLogin) loggedRegister.hidden = true;
      var loggedTabs = rootEl.querySelector('.approvefy-auth-tabs');
      while (loggedTabs.nextSibling) loggedRegister.appendChild(loggedTabs.nextSibling);
      loggedTabs.insertAdjacentHTML('afterend', loginPanelHtml);
      rootEl.appendChild(loggedRegister);
      return;
    }
    if (rootEl.querySelector('.approvefy-auth-tabs') && rootEl.querySelector('[id^="approvefy-panel-login"]')) {
      var existingRegister = rootEl.querySelector('[id^="approvefy-panel-register"]');
      if (existingRegister) existingRegister.hidden = !!startOnLogin;
      var existingLogin = rootEl.querySelector('[id^="approvefy-panel-login"]');
      if (existingLogin) existingLogin.hidden = !startOnLogin;
      var loginTabBtn = rootEl.querySelector('[data-approvefy-tab="login"]');
      var registerTabBtn = rootEl.querySelector('[data-approvefy-tab="register"]');
      if (loginTabBtn) {
        loginTabBtn.classList.toggle('approvefy-auth-tab--active', !!startOnLogin);
        loginTabBtn.setAttribute('aria-selected', startOnLogin ? 'true' : 'false');
      }
      if (registerTabBtn) {
        registerTabBtn.classList.toggle('approvefy-auth-tab--active', !startOnLogin);
        registerTabBtn.setAttribute('aria-selected', startOnLogin ? 'false' : 'true');
      }
      try { document.documentElement.removeAttribute('data-afy-reg'); } catch (eAfyReg) { void eAfyReg; }
      return;
    }
    if (loginPanelHtml) {
      var registerPanel = document.createElement('div');
      registerPanel.id = 'approvefy-panel-register';
      registerPanel.setAttribute('role', 'tabpanel');
      registerPanel.setAttribute('aria-labelledby', 'approvefy-tab-register');
      if (startOnLogin) registerPanel.hidden = true;
      while (rootEl.firstChild) registerPanel.appendChild(rootEl.firstChild);
      rootEl.appendChild(registerPanel);
    }
    (rootEl.querySelector('[data-approvefy-eligibility-form]') || rootEl).insertAdjacentHTML('afterbegin', tabsHtml + (loginPanelHtml || ''));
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
    function writeAuthTabQuery(tabName) {
      try {
        var n = tabName === 'register' ? 'register' : (authOpts && authOpts.loggedIn ? 'account' : 'login');
        var p = new URLSearchParams(window.location.search);
        if (p.get('tab') === n) return;
        p.set('tab', n);
        history.replaceState(0, '', window.location.pathname + '?' + p + window.location.hash);
      } catch (eTabWrite) {}
    }

    var completeBtn = rootEl.querySelector('[data-approvefy-complete-registration="1"]');
    if (completeBtn && !completeBtn.__approvefyCompleteBound) {
      completeBtn.__approvefyCompleteBound = true;
      completeBtn.addEventListener('click', function () {
        activateTab('register', false);
        writeAuthTabQuery('register');
      });
    }

    tabButtons.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-approvefy-tab');
        activateTab(nextTab, false);
        writeAuthTabQuery(nextTab);
      });
      btn.addEventListener('keydown', function (e) {
        var k = e.key;
        if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
        e.preventDefault();
        var n = tabButtons.length;
        var nextIdx = k === 'Home' ? 0 : k === 'End' ? n - 1 : (idx + (k === 'ArrowRight' ? 1 : n - 1)) % n;
        var keyTab = tabButtons[nextIdx].getAttribute('data-approvefy-tab');
        activateTab(keyTab, true);
        writeAuthTabQuery(keyTab);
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

  var acPromise = null;
  function maybeInitAddressAutocomplete(form, config) {
    var fields = config && config.fields;
    if (!form || !fields || !fields.some(function (f) { var t = String(f && f.type || '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return f && f.enabled !== false && (t === 'address' || t === 'address1' || t === 'address_1') && f.addressAutocomplete === true; })) return;
    var start = function () { if (window.ApprovefyAddressAutocomplete) window.ApprovefyAddressAutocomplete.init(form, { fields: fields, language: config.locale || config.language || 'en', shop: config.shop || '' }); };
    if (window.ApprovefyAddressAutocomplete) return start();
    var scripts = document.querySelectorAll('script[src*="registration-form.js"]');
    var src = scripts.length ? String(scripts[scripts.length - 1].getAttribute('src') || '') : '';
    if (!src) return;
    if (!acPromise) acPromise = approvefyLoadScriptOnce(src.replace(/registration-form\.js(\?.*)?$/, 'address-autocomplete.js$1'));
    acPromise.then(function (ok) { if (ok) start(); });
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
      var pathMatch = window.location.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i);
      var fromPath = pathMatch && normalizeStorefrontLocalePrimary(pathMatch[1]);
      if (fromPath) return fromPath;
    } catch (ePath) { void ePath; }
    try {
      var sl = window.Shopify && window.Shopify.locale;
      var fromSl = normalizeStorefrontLocalePrimary(
        typeof sl === 'string' ? sl : (sl && (sl.active || sl.iso_code || sl.isoCode || sl.language))
      );
      if (fromSl) return fromSl;
    } catch (eShopifyLoc) { void eShopifyLoc; }
    try {
      return normalizeStorefrontLocalePrimary(document.documentElement.lang) || 'en';
    } catch (eHtml) { return 'en'; }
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
    return withConfigTimeout(
      fetch(url, fetchOpts || { cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('Approvefy config failed');
        return r.json();
      }),
      timeoutMs,
    );
  }

  function withConfigTimeout(promise, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    var timer = 0;
    return Promise.race([
      promise,
      new Promise(function (_resolve, reject) {
        timer = setTimeout(function () {
          reject(new Error('Approvefy timeout'));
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
  var passwordPolicyConfig = null;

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
    'Address': 'address', 'Address Line 2': 'address_line_2', 'City': 'city', 'State / Province': 'state', 'State': 'state',
    'Country': 'country', 'Zip / Postal Code': 'zip_code', 'Zip Code': 'zip_code',
    'Preferred Language': 'language', 'Street address': 'street_address',
    'Subscribe to newsletter': 'newsletter_label'
  };

  var UNDER_REVIEW_DEFAULT_MSG = 'Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.';
  var CLASSIC_PENDING_DEFAULT_MSG =
    'Thank you for registering. Your application is under review. You cannot log in until the store approves your account. After approval, check your email and select Activate Account & Set Password, then log in with the password you create.';
  var CLASSIC_APPROVED_DEFAULT_MSG =
    'Your registration has been approved. Check your email, select Activate Account & Set Password, then log in with the password you create.';
  var CLASSIC_PASSWORD_PENDING_DEFAULT_MSG =
    'Thank you for registering. Your application is under review. You cannot log in until the store approves your account.';
  var CLASSIC_PASSWORD_APPROVED_DEFAULT_MSG =
    'Your registration has been approved. You can log in with your email and password.';
  var APP_UNDER_REVIEW_HEADING = 'Application under review';
  var PLAN_LIMIT_DEFAULT_MSG = 'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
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
      formUnavailable: 'This registration form is no longer available.',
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
      success_message: UNDER_REVIEW_DEFAULT_MSG,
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
      checkboxMinRequired: 'Please select at least {min} option(s) for "{label}".',
      fileRequired: 'This file is required.',
      fileTypeError: 'Only JPG, PNG, and PDF files are allowed.',
      fileSizeError: 'File size must be under {max} MB.',
      fileCountError: 'You can upload a maximum of {max} file(s).',
      thisField: 'This field',
      uploadHintMax: 'JPG, PNG, PDF — Max {max} MB',
      fieldRequired: 'This field is required.',
      invalidEmailFormat: 'Please enter a valid email address.',
      invalidPostalCode: 'Enter a valid postal code for the selected country.',
      approvedAccountHeading: 'Your account is approved',
      approvedAccountMessage: 'Your registration has been approved. You can now access your customer account.',
      registrationPendingHeading: APP_UNDER_REVIEW_HEADING,
      registrationPendingMessage: UNDER_REVIEW_DEFAULT_MSG,
      pendingSubmittedAccountMessage: UNDER_REVIEW_DEFAULT_MSG,
      myAccount: 'My account',
      continueShopping: 'Continue shopping',
      checkApplicationStatus: 'Check application status',
      returnToStore: 'Return to store',
      refreshStatus: 'Refresh status',
      accountLogout: 'Log out',
      statusBadgePending: 'Under review',
      statusBadgeProcessing: 'Processing',
      statusBadgeApproved: 'Approved',
      statusBadgeRejected: 'Rejected',
      statusBadgeRevoked: 'Revoked',
      statusBadgeVerifying: 'Verifying',
      statusStepSignedIn: 'Account signed in',
      statusStepSubmitted: 'Application submitted',
      statusStepValidation: 'Application review',
      statusStepComplete: 'Complete',
      statusStepCurrent: 'In progress',
      statusStepUpcoming: 'Upcoming',
      statusAccountLabel: 'Registered account',
      statusSignedIn: 'Signed in',
      statusB2bLabel: 'B2B access',
      statusB2bAfterApproval: 'Available after approval',
      statusB2bRestricted: 'B2B access not authorized',
      statusB2bAuthorized: 'B2B access authorized',
      emailApprovalRemovedContactSupport: 'Your account no longer shows as approved. Please contact support.',
      statusVerificationHeading: 'Verifying your account',
      statusVerificationMessage: 'We are verifying your account status. Please wait or try again.',
      yourAccountHeading: 'Your account',
      accountSignedInSuccess: 'Successfully signed in',

      accountApplicationLabel: 'B2B application',
      accountApplicationNotSubmitted: 'Not submitted',
      accountUnregisteredDescription: 'Complete your B2B registration to access wholesale prices.',

      completeB2bRegistration: 'Complete B2B registration',
      verificationUnavailableHeading: 'Unable to verify your account.',
      verificationUnavailableMessage:
        'Account status could not be verified. Access stays restricted.',

      applicationProcessingHeading: APP_UNDER_REVIEW_HEADING,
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
      email: 'Email',
      emailAlreadyPendingRegistration: 'This customer is already registered. Approval is pending.',
      emailRegistrationRejected: 'We have rejected this email. Please contact us.',
      emailRegistrationRejectedLead: 'We have rejected this email. Please',
      emailApprovalRemovedContactSupport:
        'Your account no longer shows as approved. Please contact support.',
      emailApprovalRemovedLead:
        'Your account no longer shows as approved in our records. Please',
      contactSupport: 'Contact support',
      contactUs: 'Contact us'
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
      Object.assign(TRANSLATIONS, pack.translations);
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

  function approvefyStatusModuleUrl() {
    var src = '';
    try {
      var nodes = document.querySelectorAll('script[src]');
      for (var i = nodes.length - 1; i >= 0; i--) {
        var href = String(nodes[i].src || '');
        if (
          /registration-form\.js(?:\?|$)/.test(href) &&
          href.indexOf('registration-form-i18n') === -1 &&
          href.indexOf('registration-form-upload') === -1 &&
          href.indexOf('registration-form-status') === -1
        ) {
          src = href;
          break;
        }
      }
    } catch (eStatusUrl) {
      void eStatusUrl;
    }
    return src ? src.replace(/registration-form\.js/, 'registration-form-status.js') : '';
  }
  var approvefyStatusModulePromise = null;
  function approvefyLoadStatusModule() {
    if (typeof window.__approvefyStatusFactory === 'function') return Promise.resolve(true);
    if (approvefyStatusModulePromise) return approvefyStatusModulePromise;
    var url = approvefyStatusModuleUrl();
    if (!url) return Promise.resolve(false);
    approvefyStatusModulePromise = approvefyLoadScriptOnce(url).then(function (loaded) {
      if (!loaded || typeof window.__approvefyStatusFactory !== 'function') {
        approvefyStatusModulePromise = null;
        return false;
      }
      return true;
    });
    return approvefyStatusModulePromise;
  }

  approvefyLoadI18nModule();
  function chromeOverrideFromPack(pack, key) {
    if (pack && Object.prototype.hasOwnProperty.call(pack, key) && pack[key] != null) {
      return String(pack[key]);
    }
    return null;
  }
  function t(key) {
    if (backendTranslations) {
      var backKey = UI_KEY_TO_BACKEND[key] || key;
      var hasExplicit =
        Object.prototype.hasOwnProperty.call(backendTranslations, backKey) ||
        Object.prototype.hasOwnProperty.call(backendTranslations, key);
      var val = Object.prototype.hasOwnProperty.call(backendTranslations, backKey)
        ? backendTranslations[backKey]
        : backendTranslations[key];
      var str = val != null ? String(val).trim() : '';
      if (hasExplicit && str === '') return '';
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
  function tOr(key, fallback) {
    var v = t(key);
    return (!v || v === key) ? fallback : v;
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
    if (trimmed === TRANSLATIONS.en.registrationSaveFailed) {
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
  function explicitTrans(key) {
    if (!backendTranslations || !key || !Object.prototype.hasOwnProperty.call(backendTranslations, key)) return null;
    return backendTranslations[key] == null ? '' : String(backendTranslations[key]);
  }
  function normTransTypeKey(ft) {
    var k = ft && String(ft).trim().toLowerCase().replace(/\s+/g, '_');
    return k === 'newsletter' ? 'newsletter_label' : (k || '');
  }
  function translateLabel(label, translationKey, fieldType) {
    if (!label && !translationKey && !fieldType) return '';
    var trimmed = String(label || '').trim();
    if (backendTranslations) {
      var typeKey = normTransTypeKey(fieldType);
      var hit = explicitTrans(translationKey && String(translationKey).trim());
      if (hit === null) hit = explicitTrans(typeKey);
      if (hit === null && typeKey === 'address2') hit = explicitTrans('address_line_2');
      if (hit === null && !fieldType) hit = explicitTrans(LABEL_TO_KEY[trimmed] || LABEL_TO_KEY[label]);
      if (hit !== null) return hit;
    }
    var locLabels = FIELD_LABEL_BY_LOCALE[locale];
    if (locLabels && LABEL_TO_KEY[trimmed]) {
      var mapped = locLabels[trimmed] || locLabels[label];
      if (mapped) return mapped;
    }
    return label;
  }

  function lookupFieldTransSuffix(field, suffix) {
    if (!backendTranslations || !field) return null;
    var tk = field.translationKey && String(field.translationKey).trim();
    var keyed = tk ? explicitTrans(tk + suffix) : null;
    if (keyed !== null) return keyed;
    var typeKey = normTransTypeKey(field.type);
    return typeKey ? explicitTrans(typeKey + suffix) : null;
  }

  function translateFieldHelpText(field) {
    if (!field) return '';
    var help = field.helpText != null ? String(field.helpText).trim() : '';
    if (!help) return '';
    var translatedHelp = lookupFieldTransSuffix(field, '_help');
    return translatedHelp !== null ? translatedHelp : help;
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
    var byId = tk && parts.id ? explicitTrans(tk + '_opt_' + parts.id) : null;
    if (byId !== null) return byId;
    var byIndex = tk && parts.index != null ? explicitTrans(tk + '_option_' + parts.index) : null;
    return byIndex !== null ? byIndex : raw;
  }

  function translateFieldPlaceholder(field, fallback) {
    if (field && field.placeholderEmpty === true) return '';
    var translatedPh = lookupFieldTransSuffix(field, '_placeholder');
    if (translatedPh !== null) return translatedPh;
    var ph = field && field.placeholder != null ? String(field.placeholder).trim() : '';
    return ph || fallback || '';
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

  var approvefyInitSeq = 0;

  function isInsideApprovefyRegistrationBlock(el) {
    return !!(el && el.closest && el.closest('[data-approvefy-registration-block]'));
  }

  function getPageLevelRegistrationContainer() {
    var byId = document.getElementById('custom-registration-container');
    if (byId && !isInsideApprovefyRegistrationBlock(byId)) return byId;
    var nodes = document.querySelectorAll(
      '[data-approvefy-registration-root], [data-approvefy-liquid-rendered="1"], [id^="custom-registration-container"]',
    );
    for (var i = 0; i < nodes.length; i++) {
      if (!isInsideApprovefyRegistrationBlock(nodes[i])) return nodes[i];
    }
    return null;
  }

  function getRegistrationFormElement(rootEl) {
    if (!(rootEl && rootEl.querySelector) && isAccountRegisterPagePath()) {
      var pageContainer = getPageLevelRegistrationContainer();
      if (pageContainer) {
        var pageForm =
          pageContainer.querySelector('form[data-approvefy-liquid-form]') ||
          pageContainer.querySelector('form.custom-registration-form-el') ||
          pageContainer.querySelector('form[id^="custom-registration-form"]');
        if (pageForm) return pageForm;
      }
    }
    var scope = rootEl && rootEl.querySelector ? rootEl : document;
    return (
      scope.querySelector('form[data-approvefy-liquid-form]') ||
      scope.querySelector('form.custom-registration-form-el') ||
      scope.querySelector('form[id^="custom-registration-form"]') ||
      document.getElementById('custom-registration-form')
    );
  }

  function getRegistrationContainerElement(rootEl) {
    if (!(rootEl && rootEl.querySelector) && isAccountRegisterPagePath()) {
      var pageLevel = getPageLevelRegistrationContainer();
      if (pageLevel) return pageLevel;
    }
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
      customerAuth:
        snap.customerAuth && typeof snap.customerAuth === 'object'
          ? {
              accountVersion: snap.customerAuth.accountVersion || '',
              collectRegistrationPassword: snap.customerAuth.collectRegistrationPassword === true,
            }
          : undefined,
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

  var kbOptionUid = 0;
  function focusKbOption(el, hostEl) {
    if (!el) return;
    el.classList.add('kb-focus');
    if (!el.id) el.id = 'afy-opt-' + (++kbOptionUid);
    if (hostEl && hostEl.setAttribute) hostEl.setAttribute('aria-activedescendant', el.id);
  }
  function clearKbFocus(list) {
    list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
  }
  function moveKbListFocus(list, items, delta, hostEl) {
    if (!items.length) return;
    var cur = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].classList.contains('kb-focus')) { cur = items[i]; break; }
      if (!cur && items[i].classList.contains('active')) cur = items[i];
    }
    var idx = delta === 'first'
      ? 0
      : delta === 'last'
        ? items.length - 1
        : (cur ? items.indexOf(cur) + delta : (delta > 0 ? 0 : items.length - 1));
    if (idx < 0) idx = items.length - 1;
    if (idx >= items.length) idx = 0;
    clearKbFocus(list);
    var target = items[idx];
    focusKbOption(target, hostEl);
    if (target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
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
          fImg.src = approvefyFlagSrc(val);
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
    var v = (config && config.cardLayout) || (snap && snap.cardLayout) || (config && config.themeSettings && config.themeSettings.cardLayout);
    if (v === 'borderless' || v === 'card') return v;
    var css = (config && typeof config.customCss === 'string' && config.customCss) || (snap && typeof snap.appearanceCss === 'string' && snap.appearanceCss) || '';
    return css.indexOf('--approvefy-card-border-width: 0px') !== -1 ? 'borderless' : 'card';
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
      remountAndInit();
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
    if (!scope || !scope.querySelector) return;
    var hold = scope.querySelector('[data-approvefy-eligibility-form]');
    var form = scope.querySelector('.custom-registration-form-el, [data-approvefy-liquid-form]');
    if (hold) {
      setRegHidden(hold, hide);
      if (hide) hold.setAttribute('aria-hidden', 'true');
      else hold.removeAttribute('aria-hidden');
    }
    if (form && (!hold || !hold.contains(form))) setRegHidden(form, hide);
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
    if (!cfg.customerLoggedIn && preservedState === 'guest_submitted') return;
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
        return remountAndInit();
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
        return remountAndInit();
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
  var NO_POSTAL_ISO = makeIsoLookup('AE,AG,AO,AW,BF,BI,BJ,BO,BQ,BS,BV,BW,BZ,CD,CF,CG,CI,CK,CM,CW,DJ,DM,ER,FJ,GA,GD,GH,GM,GQ,GY,HK,JM,KI,KM,KN,KP,LC,ML,MO,MR,MS,MW,NA,NR,NU,PA,QA,RW,SB,SC,SL,SO,SR,SS,ST,SX,SY,TF,TG,TK,TL,TO,TT,TV,TZ,UG,VU,YE,ZW');
  var CTI_OPT_POSTAL_ISO = makeIsoLookup('IE');
  var HAS_PROVINCE_ISO = makeIsoLookup('AE,AR,AU,BO,BR,CA,CL,CN,CO,CR,EC,EG,ES,GT,HK,ID,IE,IN,IT,JP,KR,MY,MX,NG,NI,NZ,PA,PE,PH,PT,PY,RO,RU,SV,TH,US,UY,VE,ZA');

  function toggleDynamicRequiredInput(inp, shouldRelax) {
    if (!inp) return;
    if (inp.getAttribute('data-orig-required') == null) {
      inp.setAttribute('data-orig-required', inp.hasAttribute('required') ? '1' : '0');
    }
    var wrap = inp.closest('.custom-form-field');
    if (wrap) {
      if (wrap.classList.contains('approvefy-cond-hidden')) return;
      if (wrap.getAttribute('data-approvefy-conditional') === '1' || wrap.getAttribute('data-approvefy-merchant-val') === '1') {
        shouldRelax = false;
      }
    }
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
      if (!z.closest('.company-tax-information-block')) toggleDynamicRequiredInput(z, relaxZip);
    });
    formEl.querySelectorAll('input[name="state"], input[data-field-type="state"]').forEach(function (st) {
      toggleDynamicRequiredInput(st, relaxState);
      var stWrap = st.closest('.custom-form-field');
      var hasMerchantRule = stWrap && (stWrap.getAttribute('data-approvefy-conditional') === '1' || stWrap.getAttribute('data-approvefy-merchant-val') === '1');
      if (isCountrySwitch && relaxState && !hasMerchantRule && /^[A-Z]{2,3}$/.test(String(st.value || '').trim())) {
        st.value = '';
      }
    });
  }

  function approvefyFlagSrc(code) {
    var node = document.querySelector('[data-approvefy-flag-us]');
    var tpl = node ? node.getAttribute('data-approvefy-flag-us') || '' : '';
    if (!tpl) {
      var scripts = document.querySelectorAll('script[src*="registration-form.js"]');
      var src = scripts.length ? String(scripts[scripts.length - 1].getAttribute('src') || '') : '';
      tpl = src ? src.replace(/registration-form\.js(\?.*)?$/, 'approvefy-flag-us.svg$1') : '';
    }
    return tpl.replace('approvefy-flag-us.svg', 'approvefy-flag-' + String(code || 'us').toLowerCase() + '.svg');
  }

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

  function phoneMsgRequired() { return tOr('phoneRequired', 'Phone number is required.'); }
  function phoneMsgInvalid() { return tOr('invalidPhone', 'Enter a valid phone number.'); }
  function phoneMsgTooLong() { return tOr('phoneTooLong', 'Phone number cannot exceed 15 digits.'); }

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

  var CHEVRON_SVG_PATH = 'M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z';

  function buildPhoneCountryFaceHTML(selected) {
    var code = String(selected.c || 'US').toUpperCase();
    var dial = String(selected.d || '');
    var flagEmoji = isoToFlagEmoji(code);
    return (
      '<div class="custom-phone-country-face" aria-hidden="true">' +
        '<span class="custom-phone-country-flag">' +
          '<img src="' + approvefyFlagSrc(code) + '" alt="" width="20" height="15" loading="eager" decoding="async" data-approvefy-phone-flag>' +
          (flagEmoji
            ? '<span class="custom-phone-country-flag-fallback" data-approvefy-phone-flag-fallback>' + flagEmoji + '</span>'
            : '<span class="custom-phone-country-flag-fallback" data-approvefy-phone-flag-fallback>' + escapeHtml(code) + '</span>') +
        '</span>' +
        '<span class="custom-phone-country-dial" data-approvefy-phone-dial-display>' + escapeHtml(dial) + '</span>' +
        '<svg class="custom-phone-country-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="' + CHEVRON_SVG_PATH + '"/></svg>' +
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
    const map = { email: 'email', password: 'password', phone: 'tel', number: 'number', url: 'url', date: 'date' };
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
      address1: 'address',
      address_1: 'address',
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

  function resolveCondOptionValue(opts, rawVal) {
    var t = rawVal == null ? '' : String(rawVal).trim();
    if (!t || !Array.isArray(opts)) return t;
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < opts.length; i++) {
        var p = readOptionParts(opts[i], i);
        var txt = p.text.trim();
        if (pass === 0 ? txt === t : p.id && p.id === t) return txt || p.id;
      }
    }
    return t;
  }

  function evaluateCondRule(operator, sourceType, sourceValue, compareValue, sourceOptions) {
    var type = String(sourceType || '').toLowerCase();
    if (type === 'checkbox' && typeof sourceValue === 'string') {
      var sTrim = sourceValue.trim();
      if (!sTrim) sourceValue = [];
      else if (sTrim.charAt(0) === '[') {
        try { var parsed = JSON.parse(sTrim); if (Array.isArray(parsed)) sourceValue = parsed; } catch (e) { void e; }
      }
    }
    var resolvedCompare = resolveCondOptionValue(sourceOptions, compareValue == null ? '' : compareValue);
    var normSrc = (typeof sourceValue === 'string' && (type === 'radio' || type === 'dropdown'))
      ? resolveCondOptionValue(sourceOptions, sourceValue)
      : sourceValue;
    var left = normalizeCondCompareValue(type, normSrc);
    var right = normalizeCondCompareValue(type, resolvedCompare);
    switch (operator) {
      case 'is_empty': return left === '';
      case 'is_not_empty': return left !== '';
      case 'is_checked':
        if (typeof sourceValue === 'boolean') return sourceValue;
        if (Array.isArray(sourceValue)) return sourceValue.length > 0;
        return left === 'true' || left === 'on' || left === '1' || left === 'yes';
      case 'is_not_checked': return !evaluateCondRule('is_checked', sourceType, sourceValue, compareValue, sourceOptions);
      case 'equals': return left === right;
      case 'not_equals': return left !== right;
      case 'contains': return left.indexOf(right) !== -1;
      case 'not_contains': return left.indexOf(right) === -1;
      case 'starts_with': return left.indexOf(right) === 0;
      case 'ends_with': return right === '' ? true : left.slice(-right.length) === right;
      case 'includes': {
        if (Array.isArray(sourceValue)) {
          return sourceValue.map(function (x) { return resolveCondOptionValue(sourceOptions, String(x == null ? '' : x).trim()); }).indexOf(right) !== -1;
        }
        var parts = left ? left.split('\u0001') : [];
        return parts.indexOf(right) !== -1 || left === right;
      }
      case 'not_includes': return !evaluateCondRule('includes', sourceType, sourceValue, compareValue, sourceOptions);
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
        results.push(evaluateCondRule(rule.operator, src.type, values[srcKey], rule.value, src.options));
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
        var cbHideErr = wrap.querySelector('.custom-checkbox-error');
        if (cbHideErr) cbHideErr.style.display = 'none';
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

  var approvefyFieldIdSeq = 0;
  // Field labels are rendered without `for`; link each to its text control so screen readers
  // announce it and tapping the label focuses the input. Option groups wrap inputs in labels already.
  function linkFieldLabels(scope) {
    scope.querySelectorAll('.custom-form-field > label:not([for])').forEach(function (label) {
      var wrap = label.parentNode;
      var control = wrap.querySelector('input[type=tel]') || [].find.call(wrap.querySelectorAll('input,select,textarea'), function (el) {
        return !/^(hidden|checkbox|radio|file)$/.test(el.type) && !el.closest('label');
      });
      if (control) label.htmlFor = control.id = control.id || 'approvefy-field-' + ++approvefyFieldIdSeq;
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
    var cfg = sanitizeCompanyTaxConfig(field.companyTaxInformation || field);
    var ctiKey = getConditionalFieldKey(field);
    var ctiCondAttr = ' data-field-key="' + escapeHtml(ctiKey) + '"' + (field.conditionalLogic && field.conditionalLogic.enabled === true && Array.isArray(field.conditionalLogic.rules) && field.conditionalLogic.rules.length > 0 ? ' data-approvefy-conditional="1"' : '');
    var html = '<div class="custom-form-field field-w-100 company-tax-information-block"' + ctiCondAttr + ' data-field-type="company_tax_information" data-field-index="' + index + '" data-cti-address-enabled="' + (cfg.address.enabled ? 'true' : 'false') + '" data-cti-country-source="' + escapeHtml(cfg.address.countrySource) + '" data-cti-show-company="' + (cfg.showCompany ? 'true' : 'false') + '">';
    if (field.helpText) {
      html += '<p class="custom-help-text">' + escapeHtml(translateFieldHelpText(field)) + '</p>';
    }

    function ctiFieldBox(wCls, extraCls, lbl, name, fType, markerAttr, req, ph) {
      return '<div class="custom-form-field ' + wCls + (extraCls ? ' ' + extraCls : '') + '"><label>' + escapeHtml(lbl) + (req ? ' <span class="required">*</span>' : '') + '</label>' +
        '<input type="text" name="' + name + '" data-field-type="' + fType + '" ' + markerAttr + '="1" data-step="' + (field.step || 1) + '"' + (req ? ' required' : '') + ' placeholder="' + escapeHtml(ph || lbl) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
    }
    if (cfg.showCompany) {
      var companyLabel = translateLabel('Company', null, 'company') ?? 'Company';
      var companyPh = translateFieldPlaceholder({ type: 'company', placeholder: '' }, companyLabel) || companyLabel;
      html += ctiFieldBox('field-w-100', 'company-tax-company-field', companyLabel, 'company', 'company', 'data-cti-company', true, companyPh);
    }

    if (cfg.address.enabled) {
      html += '<div class="company-tax-address-fields form-fields-grid">' +
        ctiFieldBox('field-w-100', '', translateLabel('Address', null, 'address') ?? 'Address Line 1', 'address', 'address', 'data-cti-address', true) +
        ctiFieldBox('field-w-100', '', explicitTrans('address_line_2') ?? 'Address Line 2', 'address2', 'address2', 'data-cti-address', false) +
        ctiFieldBox('field-w-50', '', translateLabel('City', null, 'city') ?? 'City', 'city', 'city', 'data-cti-address', true) +
        ctiFieldBox('field-w-50', '', translateLabel('Zip / Postal Code', null, 'zip_code') ?? 'Postal Code', 'zipCode', 'zip_code', 'data-cti-address', true) +
        '</div>';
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

  var MONTH_NAMES_FULL = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  var MONTH_NAMES_SHORT = MONTH_NAMES_FULL.map(function (m) { return m.slice(0, 3); });
  var CHEVRON_SVG_HTML = '<svg class="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="' + CHEVRON_SVG_PATH + '"/></svg>';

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

  function getTextFormatSample(formatKey) {
    return TEXT_FORMAT_SAMPLES[formatKey || 'text'] || null;
  }

  function getTextFormatPlaceholder(formatKey) {
    var sample = getTextFormatSample(formatKey);
    return (sample && formatKey && formatKey !== 'text') ? 'e.g. ' + sample : null;
  }

  function resolveTextFieldPlaceholder(field, displayLabel) {
    if (field && field.placeholderEmpty === true) return '';
    var translatedPh = lookupFieldTransSuffix(field, '_placeholder');
    if (translatedPh !== null) return translatedPh;
    return translateFieldPlaceholder(field, '') || getTextFormatPlaceholder(field.textFormat) || displayLabel;
  }

  function validateTextFormatValue(value, formatKey) {
    var fmt = formatKey || 'text';
    if (fmt === 'text' || !value) return true;
    var pattern = TEXT_FORMAT_PATTERNS[fmt];
    return pattern ? pattern.test(value) : true;
  }

  function getTextFormatErrorMessage(formatKey) {
    if (formatKey === 'numbers') return 'Please enter numbers only (0-9).';
    var sample = formatKey && formatKey !== 'text' ? TEXT_FORMAT_SAMPLES[formatKey] : null;
    return sample ? 'Please enter a valid value (e.g. ' + sample + ').' : null;
  }

  function shouldCollectPasswordFromConfig(cfgObj) {
    var auth = (cfgObj && cfgObj.customerAuth) || null;
    if (!auth) return false;
    if (String(auth.accountVersion || '').toLowerCase() !== 'classic') return false;
    return auth.collectRegistrationPassword === true;
  }

  function isClassicCustomerAccountsConfig(cfgObj) {
    var auth = (cfgObj && cfgObj.customerAuth) || null;
    if (!auth) return false;
    if (String(auth.accountVersion || '').toLowerCase() === 'classic') return true;
    // Older Classic snapshots marked password collection before activation-only policy.
    return auth.collectRegistrationPassword === true;
  }

  function stripRegistrationPasswordFields(rootEl) {
    if (collectRegistrationPasswordFlag) return;
    var root = rootEl;
    if (!root || !root.querySelectorAll) return;
    var nodes = root.querySelectorAll(
      'input[name="password"], input[type="password"], [data-field-type="password"]',
    );
    var i;
    for (i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.closest && (node.closest('.approvefy-login-panel') || node.closest('.approvefy-login-form'))) {
        continue;
      }
      var wrap =
        (node.closest && (node.closest('.custom-form-field') || node.closest('.custom-field'))) || node;
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
  }

  function rememberCollectRegistrationPassword(cfgObj) {
    collectRegistrationPasswordFlag = shouldCollectPasswordFromConfig(cfgObj || {});
  }

  function isPasswordField(f) {
    return String(f.type || '').toLowerCase() === 'password';
  }

  /** True when a config both allows and shows a registration password field. */
  function configShowsPasswordField(cfgObj) {
    return shouldCollectPasswordFromConfig(cfgObj) && getEnabledFormFields(cfgObj.fields, cfgObj).some(isPasswordField);
  }

  /** True when live config disagrees with the rendered form about password collection. */
  function passwordPolicyChanged(renderedCfg, liveCfg) {
    if (!liveCfg || !liveCfg.customerAuth || !Array.isArray(liveCfg.fields) || !liveCfg.fields.length) return false;
    return configShowsPasswordField(renderedCfg) !== configShowsPasswordField(liveCfg);
  }

  /** Adds the password field that a stale Liquid snapshot left out, keeping saved order. */
  function insertMissingPasswordField(formEl, cfgObj) {
    if (!formEl || !configShowsPasswordField(cfgObj) || formEl.querySelector('input[name="password"]')) return;
    var fields = getEnabledFormFields(cfgObj.fields, cfgObj);
    var idx = fields.findIndex(isPasswordField);
    var html = buildFieldHTML(fields[idx], idx);
    var step = fields[idx].step || 1;
    for (var i = idx - 1; i >= 0; i--) {
      if ((fields[i].step || 1) !== step) continue;
      var prev = formEl.querySelector('[data-field-key="' + approvefyCssAttrValue(getConditionalFieldKey(fields[i])) + '"]');
      if (prev) return prev.insertAdjacentHTML('afterend', html);
    }
    var grid = formEl.querySelector('.form-fields-grid');
    if (grid) grid.insertAdjacentHTML('afterbegin', html);
  }

  /**
   * Older servers reject a filled honeypot before saving, so a password sent during
   * a deploy overlap is retried instead of dropped. A really filled trap is kept.
   */
  function guardPasswordSubmission(formData) {
    if (formData.get('password') && !formData.get('afy_hp_extra')) {
      formData.set('afy_hp_extra', 'afy-pw-guard-v1');
    }
  }

  function getEnabledFormFields(fields, cfgObj) {
    if (!fields || !Array.isArray(fields)) return [];
    var collectPassword = shouldCollectPasswordFromConfig(cfgObj);
    return fields.filter(function(f) {
      if (!f) return false;
      if (String(f.type || '').toLowerCase() === 'password' && !collectPassword) {
        return false;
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
    if (preset === 'vat_like' || preset === 'company_id_like') {
      var cleaned = input.replace(/[\s./-]/g, '');
      var clen = advCodePointLength(cleaned);
      if (clen < (preset === 'vat_like' ? 4 : 2) || clen > (preset === 'vat_like' ? 20 : 32)) return false;
      return Array.from(cleaned).every(function (c) { return advIsDigit(c) || advIsLetter(c); });
    }
    if (preset === 'postal_code' && (advCodePointLength(input) < 2 || advCodePointLength(input) > 16)) return false;
    var chars = Array.from(input);
    var rules = {
      digits: [true, function (c) { return advIsDigit(c); }],
      letters: [true, function (c) { return advIsLetter(c); }],
      letters_spaces: [false, function (c) { return c === ' ' || advIsLetter(c); }],
      alphanumeric: [true, function (c) { return advIsDigit(c) || advIsLetter(c); }],
      alphanumeric_spaces: [false, function (c) { return c === ' ' || advIsDigit(c) || advIsLetter(c); }],
      alphanumeric_hyphen_underscore: [false, function (c) { return c === ' ' || c === '-' || c === '_' || advIsDigit(c) || advIsLetter(c); }],
      postal_code: [false, function (c) { return c === ' ' || c === '-' || advIsDigit(c) || advIsLetter(c); }]
    }[preset];
    if (!rules) return true;
    return (!rules[0] || chars.length > 0) && chars.every(rules[1]);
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
      if (rule.type === 'minSelections' || rule.type === 'maxSelections') {
        // handled for checkbox groups separately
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
      var msg = messageOverride || getTextFormatErrorMessage(fmt) || 'Please enter a value in the correct format.';
      return displayInlineFieldError(input, msg);
    }

    var inputs = formEl.querySelectorAll('input[data-text-format], textarea[data-text-format]');
    for (var j = 0; j < inputs.length; j++) {
      var inp = inputs[j];
      var attrFmt = inp.getAttribute('data-text-format') || 'text';
      if (attrFmt === 'text') continue;
      var attrVal = (inp.value && inp.value.trim()) || '';
      if (!attrVal || validateTextFormatValue(attrVal, attrFmt)) continue;
      return displayInlineFieldError(inp, messageOverride || getTextFormatErrorMessage(attrFmt) || 'Please enter a value in the correct format.');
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

  var DATE_PARSE_MAP = {
    dd_slash_mm_yyyy: [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 1, 2, 3, 0],
    mm_slash_dd_yyyy: [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, 2, 1, 3, 0],
    yyyy_slash_mm_dd: [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, 3, 2, 1, 0],
    yyyy_dash_mm_dd: [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, 3, 2, 1, 0],
    dd_dash_mm_yyyy: [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, 1, 2, 3, 0],
    mm_dash_dd_yy: [/^(\d{1,2})-(\d{1,2})-(\d{2})$/, 2, 1, 3, 0],
    dd_dot_mm_yyyy: [/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, 1, 2, 3, 0],
    yyyymmdd: [/^(\d{4})(\d{2})(\d{2})$/, 3, 2, 1, 0],
    dd_short_month_yyyy: [/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i, 1, 2, 3, 1],
    d_short_month_yyyy: [/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i, 1, 2, 3, 1],
    short_month_dd_yyyy: [/^([a-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/i, 2, 1, 3, 1],
    short_month_d_yyyy: [/^([a-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/i, 2, 1, 3, 1],
    dd_dash_short_month_yyyy: [/^(\d{1,2})-([a-z]{3})-(\d{4})$/i, 1, 2, 3, 1],
    dd_full_month_yyyy: [/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i, 1, 2, 3, 2],
    full_month_dd_yyyy: [/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i, 2, 1, 3, 2],
    d_ordinal_full_month_yyyy: [/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+(\d{4})$/i, 1, 2, 3, 2],
    weekday_full_month_d_yyyy: [/^[a-z]+,\s+([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i, 2, 1, 3, 2]
  };

  function parseDateByFormat(str, formatKey) {
    if (!str || typeof str !== 'string') return null;
    var spec = DATE_PARSE_MAP[formatKey];
    var parts = spec && str.trim().match(spec[0]);
    if (!parts) return null;
    var dd = parseInt(parts[spec[1]], 10);
    var mRaw = parts[spec[2]];
    var mm = spec[4] === 1
      ? MONTH_NAMES_SHORT.indexOf(mRaw.toLowerCase()) + 1
      : spec[4] === 2
        ? MONTH_NAMES_FULL.indexOf(mRaw.toLowerCase()) + 1
        : parseInt(mRaw, 10);
    var yRaw = parts[spec[3]];
    var yy = parseInt(yRaw, 10);
    if (yRaw.length === 2) yy += yy < 50 ? 2000 : 1900;
    if (isNaN(dd) || mm < 1 || mm > 12 || isNaN(yy) || dd < 1 || dd > 31) return null;
    var utc = new Date(Date.UTC(yy, mm - 1, dd));
    if (utc.getUTCFullYear() !== yy || utc.getUTCMonth() + 1 !== mm || utc.getUTCDate() !== dd) return null;
    return yy + '-' + (mm < 10 ? '0' + mm : mm) + '-' + (dd < 10 ? '0' + dd : dd);
  }

  function formatDateToDisplay(isoYyyyMmDd, formatKey) {
    var parts = typeof isoYyyyMmDd === 'string' && isoYyyyMmDd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!parts) return '';
    var y = parts[1], m = parts[2], d = parts[3], mm = +m, dd = +d;
    var cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; };
    var ms = cap(MONTH_NAMES_SHORT[mm - 1]), mf = cap(MONTH_NAMES_FULL[mm - 1]);
    var j = dd % 10, k = dd % 100;
    var ord = dd + (j === 1 && k !== 11 ? 'st' : j === 2 && k !== 12 ? 'nd' : j === 3 && k !== 13 ? 'rd' : 'th');
    var wd = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(+y, mm - 1, dd).getDay()];
    var map = {
      dd_slash_mm_yyyy: d + '/' + m + '/' + y,
      mm_slash_dd_yyyy: m + '/' + d + '/' + y,
      yyyy_slash_mm_dd: y + '/' + m + '/' + d,
      yyyy_dash_mm_dd: y + '-' + m + '-' + d,
      dd_dash_mm_yyyy: d + '-' + m + '-' + y,
      mm_dash_dd_yy: m + '-' + d + '-' + y.slice(2),
      dd_dot_mm_yyyy: d + '.' + m + '.' + y,
      yyyymmdd: y + m + d,
      dd_short_month_yyyy: d + ' ' + ms + ' ' + y,
      d_short_month_yyyy: dd + ' ' + ms + ' ' + y,
      short_month_dd_yyyy: ms + ' ' + d + ', ' + y,
      short_month_d_yyyy: ms + ' ' + dd + ', ' + y,
      dd_dash_short_month_yyyy: d + '-' + ms + '-' + y,
      dd_full_month_yyyy: d + ' ' + mf + ' ' + y,
      full_month_dd_yyyy: mf + ' ' + d + ', ' + y,
      d_ordinal_full_month_yyyy: ord + ' ' + mf + ' ' + y,
      weekday_full_month_d_yyyy: wd + ', ' + mf + ' ' + dd + ', ' + y
    };
    return map[formatKey] || isoYyyyMmDd;
  }

  var DATE_FORMAT_PLACEHOLDERS = (function () {
    var m = {};
    Object.keys(DATE_PARSE_MAP).forEach(function (k) { m[k] = formatDateToDisplay('2026-03-05', k); });
    return m;
  })();
  
  function buildCountryPanelInnerHtml(countryOptions, selIso) {
    var listItemsHtml = '';
    countryOptions.forEach(function (cp) {
      var isSel = cp.c === selIso;
      var locName = getLocalizedCountryName(cp.c, cp.c);
      listItemsHtml += '<div class="custom-country-select-item' + (isSel ? ' active' : '') + '" role="option" aria-selected="' + (isSel ? 'true' : 'false') + '" data-value="' + escapeHtml(cp.c) + '" data-name="' + escapeHtml(locName) + '" data-search="' + escapeHtml((cp.c + ' ' + locName).toLowerCase()) + '">' +
        '<span class="custom-country-select-flag-wrap"><img src="' + approvefyFlagSrc(cp.c) + '" data-iso="' + escapeHtml(cp.c) + '" alt="" class="custom-country-select-flag" role="presentation" loading="lazy"></span>' +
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
    var displayLabel = translateLabel(field.label, field.translationKey, field.type) ?? (field.label || '');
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
    if (field.validation && Array.isArray(field.validation.rules) && field.validation.rules.length > 0) {
      condAttr += ' data-approvefy-merchant-val="1"';
    }

    var translatedHelp = translateFieldHelpText(field);
    var helpHtml = translatedHelp ? '<p class="custom-help-text">' + escapeHtml(translatedHelp) + '</p>' : '';
    var phPhone = translateFieldPlaceholder(field, t('phonePlaceholder'));
    var widthClass = 'field-w-' + (field.width || '100');
    function wrapField(bodyHtml, errHtml, starOverride) {
      var star = starOverride !== undefined ? starOverride : requiredStar;
      var err = errHtml !== undefined ? errHtml : '<div class="custom-field-error" style="display:none;"></div>';
      return '<div class="custom-form-field ' + widthClass + '"' + condAttr + '><label>' + (displayLabel ? escapeHtml(displayLabel) : '<span class="ap-sr-only">' + escapeHtml(field.label || field.type || '') + '</span>') + star + '</label>' + helpHtml + bodyHtml + err + '</div>';
    }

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
      return wrapField(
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
        '</div>',
        '<div class="custom-file-upload-error" id="' + zoneId + '-error" style="display:none;"></div>'
      );
    }

    if (field.type === 'phone') {
      var defaultPhoneCountry = (field.phoneCountryCode && String(field.phoneCountryCode).trim()) ? field.phoneCountryCode : shopCountryCode;
      var phoneSelectId = 'phone-cc-' + index;
      var phoneSelect = buildPhoneNativeSelectHTML(defaultPhoneCountry, phoneSelectId, displayLabel);
      return wrapField(
        '<div class="custom-phone-field" data-approvefy-phone-field>' +
          '<div class="custom-phone-wrapper">' +
            phoneSelect.html +
            '<input type="tel" name="' + name + '" data-field-type="phone" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" data-phone-country="' + escapeHtml(phoneSelect.selected.c) + '"' + requiredAttr + ' placeholder="' + escapeHtml(phPhone) + '">' +
          '</div>' +
        '</div>',
        '<div class="custom-phone-error" id="phone-field-error" style="display:none;"></div>'
      );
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
      return wrapField(
        '<div class="custom-select-dropdown" id="' + ddId + '" data-field-name="' + name + '" data-field-type="dropdown" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + reqDataAttr + '>' +
          '<div class="custom-select-trigger" tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox">' +
            '<span class="custom-select-trigger-text placeholder">' + escapeHtml(placeholder) + '</span>' +
            CHEVRON_SVG_HTML +
          '</div>' +
          '<div class="custom-select-list" role="listbox">' + listHtml + '</div>' +
          '<input type="hidden" name="' + name + '" value="" data-initial-value=""' + reqInputAttr + '>' +
        '</div>'
      );
    }

    if (field.type === 'radio') {
      var radioOpts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var radioHtml = '';
      radioOpts.forEach(function(o, oi) {
        var rParts = readOptionParts(o, oi);
        var rLabel = translateFieldOption(field, o, oi);
        radioHtml += '<label class="custom-radio-item"><input type="radio" name="' + name + '" value="' + escapeHtml(rParts.text) + '" data-field-type="radio" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + '><span class="custom-option-label-text">' + escapeHtml(rLabel) + '</span></label>';
      });
      return wrapField('<div class="custom-options-group">' + radioHtml + '</div>');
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
      return wrapField(
        '<div class="custom-options-group" data-min-required="' + minReq + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' + checkHtml + '</div>',
        '<div class="custom-checkbox-error" style="display:none;"></div>',
        checkboxRequiredStar
      );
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
      return wrapField(
        '<div class="custom-options-group" data-min-required="' + newsletterRequired + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' + newsletterCheckHtml + '</div>',
        '<div class="custom-checkbox-error" style="display:none;"></div>',
        newsletterRequired ? ' <span class="required">*</span>' : ''
      );
    }

    if (field.type === 'textarea') {
      var ph = resolveTextFieldPlaceholder(field, displayLabel);
      return wrapField('<textarea name="' + name + '" rows="4" data-field-type="textarea" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(ph) + '"></textarea>');
    }

    if (field.type === 'country') {
      var countryOptions = getCountryOptionsForAddressField(field);
      var selectedCountry = pickDefaultCountryForField(field);
      var selIso = selectedCountry ? selectedCountry.c : '';
      var triggerText = selectedCountry ? getLocalizedCountryName(selIso, selIso) : t('selectCountry');
      var isSingleCountry = countryOptions.length <= 1;
      var triggerFlagSrc = selIso ? approvefyFlagSrc(selIso) : '';
      return wrapField(
        '<div class="custom-country-select-dropdown" data-field-name="' + escapeHtml(name) + '" data-field-type="country" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" data-default-country="' + escapeHtml(field.phoneCountryCode || '') + '" data-show-all-countries="' + (field.showAllCountries === true ? 'true' : 'false') + '"' + (isSingleCountry ? ' data-single-option="true"' : '') + '>' +
          '<div class="custom-country-select-trigger"' + (isSingleCountry ? '' : ' tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox"') + '>' +
            (triggerFlagSrc ? '<span class="custom-country-select-trigger-flag"><img src="' + triggerFlagSrc + '" data-iso="' + escapeHtml(selIso) + '" alt="" role="presentation"></span>' : '') +
            '<span class="custom-country-select-trigger-text' + (!selectedCountry ? ' placeholder' : '') + '">' + escapeHtml(triggerText) + '</span>' +
            (isSingleCountry ? '' : CHEVRON_SVG_HTML) +
          '</div>' +
          (isSingleCountry ? '' : '<div class="custom-country-select-list custom-dropdown-panel" role="listbox">' + buildCountryPanelInnerHtml(countryOptions, selIso) + '</div>') +
          '<input type="hidden" name="' + name + '" value="' + escapeHtml(selIso) + '" data-initial-value="' + escapeHtml(selIso) + '"' + requiredAttr + '>' +
        '</div>'
      );
    }

    if (field.type === 'date' && field.dateFormat) {
      var datePh = translateFieldPlaceholder(field, DATE_FORMAT_PLACEHOLDERS[field.dateFormat] || 'YYYY-MM-DD');
      return wrapField(
        '<div class="custom-date-input-wrap" id="custom-date-wrap-' + index + '" data-date-format="' + escapeHtml(field.dateFormat) + '">' +
          '<input type="text" name="' + name + '" data-field-type="date" data-date-format="' + escapeHtml(field.dateFormat) + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(datePh) + '" autocomplete="off">' +
          buildDatePickerTailHtml() +
        '</div>'
      );
    }

    var addrType = String(field.type || '').trim().toLowerCase();
    var isAddr1 = addrType === 'address' || addrType === 'address1' || addrType === 'address_1' || LABEL_TO_KEY[field.label] === 'address';
    var effType = isAddr1 ? 'address' : field.type;
    var inputPlaceholder = isAddr1
      ? translateFieldPlaceholder(field, t('addressPlaceholder') || 'Enter your address')
      : resolveTextFieldPlaceholder(field, displayLabel);
    var acMap = { first_name: 'given-name', last_name: 'family-name', email: 'email', company: 'organization', address: 'street-address', address2: 'address-line2', city: 'address-level2', state: 'address-level1', zip_code: 'postal-code', password: 'new-password' };
    var acAttr = acMap[effType] ? ' autocomplete="' + acMap[effType] + '"' : '';
    return wrapField('<input type="' + inputType + '" name="' + name + '" data-field-type="' + escapeHtml(effType) + '" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + acAttr + requiredAttr + ' placeholder="' + escapeHtml(inputPlaceholder) + '">');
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
  // Password: never render registration password inputs. Classic customers set a
  // password through Shopify account activation after approval.
  function buildFormFieldsHTML(fields, cfgObj) {
    const enabledFields = getEnabledFormFields(fields, cfgObj);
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
    for (let s = 1; s <= maxStep; s++) {
      html += maxStep > 1
        ? '<div class="form-step form-fields-grid" data-step="' + s + '"' + (s > 1 ? ' style="display:none"' : '') + '>'
        : '<div class="form-fields-grid">';
      (steps[s] || []).forEach(function(item) {
        if (skipStandaloneCompany && String(item.field.type || '').toLowerCase() === 'company') return;
        html += buildFieldHTML(item.field, item.index);
      });
      html += '</div>';
    }
    return { html: html, steps: maxStep };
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

  function buildContactSupportMessageHtml(leadKey, ctaKey) {
    var href = escapeHtml(resolveStorefrontContactHref());
    var lead = String(t(leadKey) || '').replace(/\s+$/, '');
    var cta = t(ctaKey) || '';
    return '<span class="approvefy-rejected-msg">' + escapeHtml(lead) + '</span> <a href="' + href + '" class="approvefy-contact-link">' + escapeHtml(cta) + '</a><span class="approvefy-rejected-msg-tail">.</span>';
  }

  function buildRejectedRegistrationMessageHtml() {
    return buildContactSupportMessageHtml('emailRegistrationRejectedLead', 'contactUs');
  }

  function buildApprovalRemovedSupportMessageHtml() {
    return buildContactSupportMessageHtml('emailApprovalRemovedLead', 'contactSupport');
  }

  /** Logged-in customer has at least one Customer-approval "approved" tag (same rules as checkout guard). */
  function customerHasApprovedTagFromSettings(cas) {
    var raw = cas && cas.approvedTag;
    if (!raw || typeof raw !== 'string' || !Array.isArray(cfg.customerTags)) return false;
    var parts = raw.split(',').map(function (s) { return String(s || '').trim().toLowerCase(); }).filter(Boolean);
    return parts.length > 0 && cfg.customerTags.some(function (tag) {
      var ct = String(tag == null ? '' : tag).trim().toLowerCase();
      return ct && parts.indexOf(ct) !== -1;
    });
  }

  /** Pre-fill email (and name) when logged in and not yet carrying the approved tag. */
  function shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig) {
    if (!cfg.customerLoggedIn) return false;
    var cas = formConfig && formConfig.customerApprovalSettings;
    if (!cas || !cas.approvedTag || !String(cas.approvedTag).trim()) return true;
    return !customerHasApprovedTagFromSettings(cas);
  }

  function prefillLoggedInCustomerRegistrationFields(formEl, formConfig) {
    if (!formEl || !shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig)) return;
    var email = typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '';
    if (!email) return;
    var emailInput = formEl.querySelector('input[name="email"]');
    if (emailInput && !String(emailInput.value || '').trim()) {
      emailInput.value = email;
      try {
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        emailInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (evErr) { void evErr; }
    }
    [['firstName', cfg.customerFirstName], ['lastName', cfg.customerLastName]].forEach(function (pair) {
      var val = typeof pair[1] === 'string' ? pair[1].trim() : '';
      var inp = val && formEl.querySelector('input[name="' + pair[0] + '"]');
      if (inp && !String(inp.value || '').trim()) inp.value = val;
    });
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

  function isVisiblyRenderedRegistrationNode(el) {
    if (!el) return false;
    if (el.closest && el.closest('[data-approvefy-hidden-on-register="1"]')) return false;
    try {
      var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    } catch (eVis) {
      void eVis;
    }
    return el.offsetWidth > 0 || el.offsetHeight > 0 || (el.getClientRects && el.getClientRects().length > 0);
  }

  function hasVisiblePageLevelRegistrationUi() {
    var page = getPageLevelRegistrationContainer();
    if (!page || isInsideApprovefyRegistrationBlock(page)) return false;
    if (!isVisiblyRenderedRegistrationNode(page)) return false;
    return !!page.querySelector(
      'form, .approvefy-status-panel, .approvefy-success-screen, .approvefy-pending-notice, .approvefy-form-recovery, [data-approvefy-awaiting-config]',
    );
  }

  function hasVisibleBlockRegistrationUi() {
    var blocks = document.querySelectorAll('[data-approvefy-registration-block]');
    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];
      var section = (block.closest && block.closest('.shopify-section')) || block;
      if (section.getAttribute && section.getAttribute('data-approvefy-hidden-on-register') === '1') continue;
      if (!isVisiblyRenderedRegistrationNode(block) && !isVisiblyRenderedRegistrationNode(section)) continue;
      if (
        block.querySelector(
          'form.custom-registration-form-el, form[data-approvefy-liquid-form], .approvefy-status-panel, .approvefy-success-screen',
        )
      ) {
        return true;
      }
    }
    return false;
  }

  function unhideRegisterPageSectionBlocks() {
    document.querySelectorAll('[data-approvefy-hidden-on-register="1"]').forEach(function (el) {
      el.style.removeProperty('display');
      el.removeAttribute('data-approvefy-hidden-on-register');
    });
  }

  function hideRegisterPageSectionBlocks() {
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

  /** Hide duplicate section blocks only after a visible page-level register form exists. */
  function reconcileRegisterPageSectionBlocks() {
    if (!isAccountRegisterPagePath()) return;
    if (hasVisiblePageLevelRegistrationUi()) {
      hideRegisterPageSectionBlocks();
      return;
    }
    unhideRegisterPageSectionBlocks();
  }

  function findNativeRegisterForm(mainContent) {
    var scope = mainContent || document.querySelector('#MainContent') || document.querySelector('main') || document;
    return scope.querySelector('form[action*="/account"]');
  }

  function syncRegisterPageVisibility(existingRegisterForm) {
    if (!isAccountRegisterPagePath()) return;
    reconcileRegisterPageSectionBlocks();
    var nativeForm = existingRegisterForm || findNativeRegisterForm();
    if (!nativeForm) return;
    if (hasVisiblePageLevelRegistrationUi() || hasVisibleBlockRegistrationUi()) {
      nativeForm.style.display = 'none';
      return;
    }
    nativeForm.style.removeProperty('display');
  }

  function isDedicatedRegistrationPagePath(cas) {
    var current = normalizeComparePathForRegistration(window.location.pathname);
    return ['/pages/customer-registration', cfg && cfg.registrationPagePath, cas && cas.registrationPagePath].some(function (p) {
      return p && normalizeComparePathForRegistration(p) === current;
    });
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
    if (!experience) {
      if (configObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      return 'loading_error';
    }
    if (experience === 'guest') return 'loading_error';
    if (experience === 'approved_b2b_verified' || experience === 'approved_wholesale') return 'approved';
    if (experience === 'rejected' || experience === 'revoked') return 'rejected';
    if (experience === 'registration_pending' || experience === 'manual_review_required') {
      return 'pending';
    }
    if (experience === 'approval_processing' || experience === 'revocation_incomplete') {
      return 'processing';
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
    if (root && root.getAttribute('data-st') === 'unregistered' && root.getAttribute('data-approvefy-awaiting-eligibility') !== '1') {
      return;
    }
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
    loading.innerHTML = '<p class="ap-sr-only">Loading...</p>';
    var hold = mount.querySelector('[data-approvefy-eligibility-form]');
    if (hold && hold.parentNode) hold.parentNode.insertBefore(loading, hold);
    else (root || mount).appendChild(loading);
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
    var nextStatus = '';
    var statusMatch = String(htmlStr || '').match(/data-approvefy-status="([^"]+)"/);
    if (statusMatch) nextStatus = statusMatch[1];
    if (
      liquidRoot &&
      nextStatus &&
      liquidRoot.getAttribute('data-approvefy-status') === nextStatus &&
      liquidRoot.querySelector('.approvefy-status-panel__steps')
    ) {
      return;
    }
    if (!liquidRoot || !liquidRoot.querySelector('[data-approvefy-eligibility-form]')) {
      mount.innerHTML = htmlStr;
      return;
    }
    hideCustomerStateChrome(mount, false);
    clearLiquidStatusMode(liquidRoot);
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
    if (cfg.customerLoggedIn) {
      var verifyRoot = liquidRegistrationRoot(mount) || mount;
      hideCustomerStateChrome(mount, true);
      setFormHoldHidden(mount, true);
      clearLiquidStatusMode(verifyRoot);
      hideStatusSlot(verifyRoot);
      var retryBox = mount.querySelector('[data-approvefy-eligibility-fallback]');
      var homeHref = '/';
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) homeHref = String(window.Shopify.routes.root);
      } catch (eHomeHref) { void eHomeHref; }
      if (!retryBox) {
        retryBox = document.createElement('div');
        retryBox.setAttribute('data-approvefy-eligibility-fallback', '1');
        (verifyRoot || mount).appendChild(retryBox);
      }
      retryBox.className = 'approvefy-customer-state-retry approvefy-verify-error';
      retryBox.setAttribute('role', 'alert');
        retryBox.innerHTML =
        '<h2 class="approvefy-verify-error__title">' + escapeHtml(t('verificationUnavailableHeading')) + '</h2><p>' + escapeHtml(t('verificationUnavailableMessage')) + '</p><button type="button" class="custom-submit-btn" data-approvefy-eligibility-retry="1">' + escapeHtml(t('uploadRetry')) + '</button><a class="custom-submit-btn" href="' + escapeHtml(homeHref) + '">' + escapeHtml(t('returnToStore')) + '</a><a href="/account/logout" data-approvefy-status-logout="1">' + escapeHtml(t('accountLogout')) + '</a>';
      retryBox.querySelector('[data-approvefy-eligibility-retry]').onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        refreshConfigAndForm();
      };
      setRegHidden(retryBox, false);
      stampResolvedRegistrationUi('loading_error');
      return;
    }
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
    msg.textContent = t('errorOccurred');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'custom-submit-btn';
    btn.textContent = t('uploadRetry');
    btn.onclick = function () { refreshConfigAndForm(); };
    wrap.appendChild(msg);
    wrap.appendChild(btn);
    mount.appendChild(wrap);
    stampResolvedRegistrationUi('loading_error');
  }

  async function init(shopDomain) {
    var initSeq = ++approvefyInitSeq;
    await approvefyLoadI18nModule();
    await approvefyLoadStatusModule();
    if (initSeq !== approvefyInitSeq) return;
    var inlineRoot = document.querySelector('[data-approvefy-registration-block]');
    var isRegisterPage = isAccountRegisterPagePath();
    // Keep the Liquid-rendered block form on /account/register so JS does not
    // replace first paint with a second page-level form.
    var isInline = !!inlineRoot;
    var onDedicatedRegistrationPage = isDedicatedRegistrationPagePath(null);
    // Block-suffixed Liquid IDs (custom-registration-container-<blockId>) must still
    // qualify as liquid-first — exact #custom-registration-container misses first paint.
    var liquidContainer = (function () {
      if (isRegisterPage) {
        var pageLevel = getPageLevelRegistrationContainer();
        if (pageLevel && pageLevel.getAttribute('data-approvefy-liquid-rendered') === '1') return pageLevel;
      }
      return (inlineRoot && inlineRoot.querySelector('[data-approvefy-liquid-rendered="1"]')) ||
        document.querySelector('[data-approvefy-liquid-rendered="1"]');
    })();
    var liquidSnapshot =
      liquidContainer || isRegisterPage ? readLiquidStorefrontSnapshot() : null;
    var selectedFormId = readEmbedFormId();
    var liquidFirstMode = !!(
      liquidContainer &&
      liquidSnapshot &&
      (!selectedFormId || String(liquidSnapshot.formId || '') === selectedFormId)
    );
    var trustedStatusPaint = !!(
      liquidContainer &&
      liquidContainer.getAttribute('data-approvefy-status-mode') === '1' &&
      liquidContainer.querySelector('.approvefy-status-panel__steps')
    );
    var trustedUnregisteredPaint = !!(
      liquidContainer &&
      liquidContainer.getAttribute('data-st') === 'unregistered' &&
      liquidContainer.getAttribute('data-approvefy-awaiting-eligibility') !== '1'
    );
    if (
      cfg.customerLoggedIn &&
      !approvefyInstanceGlobals.__approvefyPreserveResolvedUi &&
      !trustedStatusPaint &&
      !trustedUnregisteredPaint
    ) {
      paintRegistrationInitializing(inlineRoot);
    }
    if (liquidFirstMode && inlineRoot && isInline) {
      markInlineRegistrationMounted(inlineRoot);
      setApprovefyFormActiveState(true, inlineRoot);
      var existingLiquidForm = getRegistrationFormElement(inlineRoot);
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
    } else if (
      isRegisterPage &&
      !inlineRoot &&
      liquidSnapshot &&
      (!selectedFormId || String(liquidSnapshot.formId || '') === selectedFormId)
    ) {
      // Page-level fallback: no Registration Form block is on the theme.
      config = configFromLiquidSnapshot(liquidSnapshot);
      if (config) {
        hasConfig = Array.isArray(config.fields) && config.fields.length > 0;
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
      var cachedConfig = passwordPolicyConfig || (embedFormIdForCache ? null : readCachedConfig());
      passwordPolicyConfig = null;
      var networkConfig = null;
      var mustAwaitCustomerAuth = !!cfg.customerLoggedIn;
      if (mustAwaitCustomerAuth) {
        networkConfig = await configPromise;
        if (initSeq !== approvefyInitSeq) return;
      } else if (liquidFirstMode || (isRegisterPage && config && hasConfig && !cfg.customerLoggedIn)) {
        var snapshotHasAuth = !!(config && config.customerAuth && typeof config.customerAuth.collectRegistrationPassword === 'boolean');
        if (cachedConfig && typeof cachedConfig === 'object' && cachedConfig.customerAuth) {
          networkConfig = cachedConfig;
          if (!isShopifyDesignMode()) {
            reconcileCachedConfigWithNetwork(cachedConfig, initSeq);
          }
        } else if (!snapshotHasAuth && configPromise) {
          // Snapshot-first guests rebuild the form (CTI / register page). Wait for
          // live customerAuth so Classic activation copy stays accurate.
          try {
            networkConfig = await configPromise;
            if (initSeq !== approvefyInitSeq) return;
          } catch (guestCfgErr) {
            void guestCfgErr;
            if (cachedConfig && typeof cachedConfig === 'object') networkConfig = cachedConfig;
          }
        } else if (cachedConfig && typeof cachedConfig === 'object') {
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
              if (fresh.fields && fresh.fields.length) { config.fields = fresh.fields; maybeInitAddressAutocomplete(getRegistrationFormElement(), config); }
              if (liquidFirstMode) enableLiquidSubmitWhenReady(getRegistrationFormElement());
              // The published snapshot can lag behind a change in password eligibility.
              if (!isShopifyDesignMode() && passwordPolicyChanged(config, fresh)) {
                if (!configShowsPasswordField(fresh)) {
                  collectRegistrationPasswordFlag = false;
                  stripRegistrationPasswordFields(getRegistrationFormElement());
                } else if (!isRegistrationFormDirty()) {
                  // Keep the live config for the remount even when the cache is unavailable.
                  passwordPolicyConfig = fresh;
                  remountAndInit();
                }
              }
            })
            .catch(function () {
              if (liquidFirstMode) enableLiquidSubmitWhenReady(getRegistrationFormElement());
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
        if ((liquidFirstMode || isRegisterPage) && config) {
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
      if ((liquidFirstMode || isRegisterPage) && config) {
        hasConfig = Array.isArray(config.fields) ? config.fields.length > 0 || hasConfig : hasConfig || liquidFirstMode;
        if (liquidFirstMode) liquidEnhanceOnly = true;
      }
    } finally {
      syncRegisterPageVisibility(existingRegisterForm);
    }

    if (
      isRegisterPage &&
      !liquidEnhanceOnly &&
      !formFieldsHTML &&
      config &&
      Array.isArray(config.fields) &&
      config.fields.length > 0 &&
      !(config.formPlanLocked || (config.formNotFound && readEmbedFormId()))
    ) {
      var registerSnapResult = buildFormFieldsHTML(config.fields, config);
      formFieldsHTML = registerSnapResult.html;
      hasConfig = formFieldsHTML.length > 0;
      approvefyInstanceGlobals.__registrationFormSteps = registerSnapResult.steps;
      approvefyInstanceGlobals.__registrationFormType = (config.formType || '').toLowerCase();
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
      setApprovefyFormActiveState(false, isInline ? inlineRoot : null);
      if (isRegisterPage) {
        syncRegisterPageVisibility(existingRegisterForm);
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
    
    var headingPack = chromeOverrideFromPack(backendTranslations, 'storefront_heading');
    var descPack = chromeOverrideFromPack(backendTranslations, 'storefront_description');
    var submitPack = chromeOverrideFromPack(backendTranslations, 'storefront_submit');
    var headingFromApi = headingPack !== null ? headingPack : (config ? config.storefrontHeading : null);
    var descFromApi = descPack !== null ? descPack : (config ? config.storefrontDescription : null);
    var submitFromApi = submitPack !== null ? submitPack : (config ? config.storefrontSubmitButtonText : null);
    /** Explicit empty string from Form Builder = hide; null/undefined = use defaults. */
    var headingCleared = headingFromApi === '';
    var descCleared = descFromApi === '';
    var cfgHeading =
      !headingCleared && typeof headingFromApi === 'string' ? String(headingFromApi).trim() : '';
    var cfgDesc =
      !descCleared && typeof descFromApi === 'string' ? String(descFromApi).trim() : '';
    var submitCleared = submitFromApi === '';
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
    var BUILTIN_HEADING_TO_KEY = {};
    var BUILTIN_DESC_TO_KEY = {};
    var BUILTIN_SUBMIT_LABELS = { Submit: true };
    (function buildBuiltinCopyMaps() {
      function addMap(map, text, val) {
        var v = String(text || '').trim();
        if (v) map[v] = val;
      }
      addMap(BUILTIN_DESC_TO_KEY, 'Please fill out the information below to create your account. Your registration will be reviewed by our team.', 'formDescription');
      addMap(BUILTIN_DESC_TO_KEY, 'Complete the form below to register your company.', 'b2bCompanyDescription');
      addMap(BUILTIN_DESC_TO_KEY, 'Remplissez le formulaire ci-dessous pour enregistrer votre entreprise.', 'b2bCompanyDescription');
      Object.keys(TRANSLATIONS).forEach(function (lang) {
        var pack = TRANSLATIONS[lang] || {};
        addMap(BUILTIN_HEADING_TO_KEY, pack.createYourAccount, 'createYourAccount');
        addMap(BUILTIN_HEADING_TO_KEY, pack.b2bCompanyHeading, 'b2bCompanyHeading');
        addMap(BUILTIN_DESC_TO_KEY, pack.formDescription, 'formDescription');
        addMap(BUILTIN_DESC_TO_KEY, pack.b2bCompanyDescription, 'b2bCompanyDescription');
        addMap(BUILTIN_SUBMIT_LABELS, pack.submit, true);
      });
      if (backendTranslations) {
        addMap(BUILTIN_HEADING_TO_KEY, backendTranslations.create_your_account, 'createYourAccount');
        addMap(BUILTIN_HEADING_TO_KEY, backendTranslations.b2b_company_heading, 'b2bCompanyHeading');
        addMap(BUILTIN_DESC_TO_KEY, backendTranslations.form_description, 'formDescription');
        addMap(BUILTIN_DESC_TO_KEY, backendTranslations.b2b_company_description, 'b2bCompanyDescription');
        addMap(BUILTIN_SUBMIT_LABELS, backendTranslations.submit, true);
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
    var submitLabel = submitCleared
      ? ''
      : isBuiltinSubmitButton(cfgSubmitBtn)
        ? (t('submit') || 'Submit')
        : cfgSubmitBtn;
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

    function storefrontLogoutHref() {
      return storefrontAccountPath('logout');
    }

    function storefrontReturnHref() {
      var fallback = storefrontHomeHref();
      try {
        var raw = String(new URLSearchParams(window.location.search || '').get('return_to') || '').trim();
        if (raw) return sanitizeApprovefyReturnTo(raw, fallback);
      } catch (eRet) {
        void eRet;
      }
      return fallback;
    }

    /**
     * Unified customer registration status panel (Liquid-first + JS hydrate share markup).
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
    var approvefyStatusApiCache = null;
    function approvefyStatusApi() {
      if (approvefyStatusApiCache) return approvefyStatusApiCache;
      if (typeof window.__approvefyStatusFactory !== 'function') return null;
      approvefyStatusApiCache = window.__approvefyStatusFactory({
        t: t,
        tOr: tOr,
        escapeHtml: escapeHtml,
        getConfig: function () { return config; },
        getCfg: function () { return cfg; },
        storefrontReturnHref: storefrontReturnHref,
        storefrontLogoutHref: storefrontLogoutHref,
        storefrontCustomerAccountHref: storefrontCustomerAccountHref,
        getShopifyLoginHref: function () { return shopifyLoginHref; },
        isClassicCustomerAccountsConfig: isClassicCustomerAccountsConfig,
        getCollectPassword: function () { return collectRegistrationPasswordFlag; },
        classicPending: CLASSIC_PENDING_DEFAULT_MSG,
        classicApproved: CLASSIC_APPROVED_DEFAULT_MSG,
        classicPasswordPending: CLASSIC_PASSWORD_PENDING_DEFAULT_MSG,
        classicPasswordApproved: CLASSIC_PASSWORD_APPROVED_DEFAULT_MSG,
        underReviewMsg: UNDER_REVIEW_DEFAULT_MSG,
        underReviewHeading: APP_UNDER_REVIEW_HEADING
      });
      return approvefyStatusApiCache;
    }
    function buildCustomerStatusPanelHtml(opts) {
      var api = approvefyStatusApi();
      return api ? api.buildCustomerStatusPanelHtml(opts) : '';
    }
    function resolveStatusPresentation(status, opts) {
      var api = approvefyStatusApi();
      return api ? api.resolveStatusPresentation(status, opts) : { status: status || 'pending', heading: '', body: '', bodyHtml: '', primaryHref: '', primaryLabel: '', primaryLoginAttr: false, secondaryMode: null, secondaryHref: '', secondaryLabel: null };
    }
    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var api = approvefyStatusApi();
      return api ? api.buildGuestRegistrationSuccessHtml(successMsg, opts) : '';
    }
    function buildLoggedInPendingSubmittedHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildLoggedInPendingSubmittedHtml() : '';
    }
    function buildApprovedStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildApprovedStatusHtml() : '';
    }
    function buildRejectedStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildRejectedStatusHtml() : '';
    }
    function buildRevokedStatusHtml() {
      var api = approvefyStatusApi();
      return api && api.buildRevokedStatusHtml ? api.buildRevokedStatusHtml() : buildRejectedStatusHtml();
    }
    function buildProcessingStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildProcessingStatusHtml() : '';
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
      if (state === 'revoked') return 'revoked';
      if (state === 'rejected') return 'rejected';
      if (state === 'approval_processing' || state === 'revocation_incomplete') {
        return 'processing';
      }
      if (state === 'manual_review_required' || state === 'registration_pending') {
        return 'pending';
      }
      if (cfgObj && cfgObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      if (state === 'authenticated_unregistered') return 'eligible';
      return 'loading_error';
    }

    function wireStatusRefreshHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var btn = scope.querySelector('[data-approvefy-status-refresh="1"]');
      if (!btn || btn.__approvefyStatusRefreshBound) return;
      btn.__approvefyStatusRefreshBound = true;
      btn.addEventListener('click', function () {
        if (approvefyStatusRefreshInFlight || btn.disabled) return;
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
        btn.setAttribute('aria-busy', 'true');
        btn.setAttribute('aria-label', t('statusRefreshChecking'));
        if (!btn.querySelector('.custom-btn-spinner')) {
          btn.insertAdjacentHTML('afterbegin', '<span class="custom-btn-spinner" aria-hidden="true"></span>');
        }
        if (msgEl) {
          msgEl.hidden = true;
          msgEl.textContent = '';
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
            try {
              var expNow = latest.customerAuth && latest.customerAuth.experienceState;
              if (expNow) {
                document.dispatchEvent(new CustomEvent('approvefy:customer-experience', { detail: { state: String(expNow) } }));
              }
            } catch (eExp) { void eExp; }
            if (next === 'approved') {
              clearLoggedInPendingSubmittedSession();
              try {
                window.__APPROVEFY_CUSTOMER_STATUS__ = {
                  loggedIn: true,
                  b2b: !!(latest.customerAuth && latest.customerAuth.b2b),
                  src: 'approvefy',
                  st: 'approved',
                  ok: true,
                };
              } catch (eSt) { void eSt; }
              mountLoggedInPendingHtml(buildApprovedStatusHtml());
              return;
            }
            if (next === 'rejected' || next === 'revoked') {
              clearLoggedInPendingSubmittedSession();
              mountLoggedInPendingHtml(next === 'revoked' ? buildRevokedStatusHtml() : buildRejectedStatusHtml());
              return;
            }
            if (next === 'processing') {
              mountLoggedInPendingHtml(buildProcessingStatusHtml());
              return;
            }
            if (next === 'eligible') {
              revealEligibleRegistrationForm(inlineRoot);
              stampResolvedRegistrationUi('eligible');
              return;
            }
            if (next === 'loading_error' || next === 'verifying' || next === 'unknown') {
              throw new Error('refresh_unverified');
            }
            if (next === 'pending') {
              mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
              if (msgEl && previousStatus === 'pending') {
                var unchanged = document.querySelector('[data-approvefy-status-refresh-msg]');
                if (unchanged) {
                  unchanged.hidden = false;
                  unchanged.textContent = t('statusRefreshUnchanged');
                }
              }
              return;
            }
            if (msgEl) {
              msgEl.hidden = false;
              msgEl.textContent = t('statusRefreshUnchanged');
            }
          })
          .catch(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            var errEl = document.querySelector('[data-approvefy-status-refresh-msg]');
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = t('statusRefreshError');
            }
          })
          .then(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            approvefyStatusRefreshInFlight = false;
            var liveBtn = document.querySelector('[data-approvefy-status-refresh="1"]');
            if (liveBtn) {
              liveBtn.disabled = false;
              liveBtn.removeAttribute('aria-busy');
              liveBtn.removeAttribute('aria-label');
              var spin = liveBtn.querySelector('.custom-btn-spinner');
              if (spin) spin.remove();
            }
            wireStatusRefreshHandlers(document);
          });
      });
    }

    /** Keep merchant sections visible. Status cards stay inside the registration block. */
    function hideThemePageIntroForPostSubmit() {
      try {
        var regBlock = document.querySelector('[data-approvefy-registration-block]');
        if (regBlock) regBlock.classList.add('approvefy-post-submit-success');
        else document.body.classList.add('approvefy-post-submit-success');
      } catch (eHideIntro) {
        void eHideIntro;
      }
    }

    function mountLoggedInPendingHtml(htmlStr) {
      if (!htmlStr) {
        approvefyLoadStatusModule().then(function (ok) {
          if (!ok || !approvefyStatusApi()) return;
          var next = classifyStatusFromConfig(config);
          if (next === 'approved') mountLoggedInPendingHtml(buildApprovedStatusHtml());
          else if (next === 'rejected' || next === 'revoked') mountLoggedInPendingHtml(next === 'revoked' ? buildRevokedStatusHtml() : buildRejectedStatusHtml());
          else if (next === 'processing') mountLoggedInPendingHtml(buildProcessingStatusHtml());
          else if (next === 'pending') mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
          else paintRegistrationLoadError(inlineRoot);
        });
        return;
      }
      var uiKind = htmlStr.indexOf('approvefy-status-panel--approved') !== -1
        ? 'approved'
        : htmlStr.indexOf('approvefy-status-panel--rejected') !== -1
          ? 'rejected'
          : htmlStr.indexOf('approvefy-status-panel--processing') !== -1
            ? 'processing'
            : htmlStr.indexOf('approvefy-status-panel--verifying') !== -1
              ? 'verifying'
              : 'pending';
      if (isInline && inlineRoot) {
        var pm = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!pm) return;
        paintStatusIntoMount(pm, htmlStr);
        markInlineRegistrationMounted(inlineRoot);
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
      stampResolvedRegistrationUi(cfg.customerLoggedIn ? uiKind : 'guest_submitted');
      syncRegisterPageVisibility(existingRegisterForm);
      hideThemePageIntroForPostSubmit();
      try { wireStatusRefreshHandlers(document); } catch (eWire) { void eWire; }
      try { wireStatusLogoutHandlers(document); } catch (eOut) { void eOut; }
    }

    function wireStatusLogoutHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var link = scope.querySelector('[data-approvefy-status-logout="1"]');
      if (!link || link.__approvefyStatusLogoutBound) return;
      link.__approvefyStatusLogoutBound = true;
      link.addEventListener('click', function () {
        try { clearStoredApprovalConfigCache(); } catch (eCache) { void eCache; }
        try { clearLoggedInPendingSubmittedSession(); } catch (ePend) { void ePend; }
        try { clearApprovefyPendingPostLogin(); } catch (ePost) { void ePost; }
      });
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
        if (!approvedMount) return;
        paintStatusIntoMount(approvedMount, approvedHTML);
        markInlineRegistrationMounted(inlineRoot);
        stampResolvedRegistrationUi('approved');
        syncRegisterPageVisibility(existingRegisterForm);
        hideThemePageIntroForPostSubmit();
        try { wireStatusRefreshHandlers(document); } catch (eApprWire) { void eApprWire; }
        try { wireStatusLogoutHandlers(document); } catch (eApprOut) { void eApprOut; }
        return;
      }
      mountLoggedInPendingHtml(approvedHTML);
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
      registrationUiState !== 'processing' &&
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
        experienceState === 'revoked' ||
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
      } else if (experienceState === 'revoked') {
        statusHtml = buildRevokedStatusHtml();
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
    var initialTab = !cfg.customerLoggedIn ? resolveApprovefyInitialAuthTab() : resolveLoggedInAccountTab();

    if (showAuthTabs) {
      if (cfg.customerLoggedIn) {
        var accountSelected = initialTab === 'login';
        var accountEmail = typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '';
        authTabsHtml =
          '<div class="approvefy-auth-tabs" role="tablist">' +
            '<button type="button" role="tab" id="approvefy-tab-login" class="approvefy-auth-tab' + (accountSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (accountSelected ? 'true' : 'false') + '" data-approvefy-tab="login">' + escapeHtml(t('myAccount')) + '</button>' +
            '<button type="button" role="tab" id="approvefy-tab-register" class="approvefy-auth-tab' + (!accountSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (!accountSelected ? 'true' : 'false') + '" data-approvefy-tab="register">' + escapeHtml(t('signUpTab')) + '</button>' +
          '</div>';
        loginPanelHtml =
          '<div id="approvefy-panel-login" class="approvefy-account-panel" role="tabpanel"' + (accountSelected ? '' : ' hidden') + '>' +
            '<h2 class="approvefy-account-panel__title">' + escapeHtml(t('yourAccountHeading')) + '</h2>' +
            '<p class="approvefy-account-panel__status">' + escapeHtml(t('accountSignedInSuccess')) + '</p>' +
            '<p class="approvefy-status-panel__kicker">' + escapeHtml(t('statusAccountLabel')) + '</p>' +
            '<p class="approvefy-status-panel__meta">' + escapeHtml(accountEmail) + '</p>' +
            '<p class="approvefy-status-panel__kicker">' + escapeHtml(t('accountApplicationLabel')) + '</p>' +
            '<p class="approvefy-status-panel__meta">' + escapeHtml(t('accountApplicationNotSubmitted')) + '</p>' +
            '<p class="approvefy-account-panel__status">' + escapeHtml(t('accountUnregisteredDescription')) + '</p>' +
            '<div class="approvefy-account-panel__actions">' +
              '<button type="button" class="custom-submit-btn" data-approvefy-complete-registration="1">' + escapeHtml(t('completeB2bRegistration')) + '</button>' +
              '<a class="approvefy-status-panel__logout approvefy-account-panel__logout" href="' + escapeHtml(storefrontLogoutHref()) + '" data-approvefy-status-logout="1">' + escapeHtml(t('accountLogout')) + '</a>' +
            '</div>' +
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

        var loginHead =
          '<div id="approvefy-panel-login" class="approvefy-login-panel" role="tabpanel" aria-labelledby="approvefy-tab-login"' + (loginSelected ? '' : ' hidden') + '>' +
            '<h2 class="approvefy-login-panel__title">' + escapeHtml(t('logInHeading')) + '</h2>' +
            '<p class="approvefy-login-panel__desc">' + escapeHtml(t(accountVersion === 'classic' ? 'loginClassicDescription' : 'loginOtpDescription')) + '</p>';
        if (accountVersion === 'classic') {
          loginPanelHtml = loginHead +
            '<a class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1" href="' + escapeHtml(loginHrefClassic) + '">' + escapeHtml(t('continueToSignIn')) + '</a>' +
            '</div>';
        } else {
          loginPanelHtml = loginHead +
            '<form id="approvefy-otp-login-form" class="approvefy-login-form" novalidate>' +
              '<div class="custom-form-field">' +
                '<label for="approvefy-login-email">' + escapeHtml(tLocalized('emailAddress', 'email')) + ' <span class="required" aria-hidden="true">*</span></label>' +
                '<input id="approvefy-login-email" name="login_email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="' + escapeHtml(tOr('email', 'Email')) + '" aria-describedby="approvefy-login-error" required />' +
                '<div id="approvefy-login-error" class="custom-field-error" role="alert" hidden></div>' +
              '</div>' +
              '<button type="submit" class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1">' + escapeHtml(t('continueToSignIn')) + '</button>' +
            '</form>' +
            '</div>';
        }
      }
    }

    const formHTML = '<div id="custom-registration-container" class="approvefy-registration ap-w-full" data-approvefy-registration-root="">' +
      authTabsHtml + loginPanelHtml +
      '<div id="approvefy-panel-register" role="tabpanel" aria-labelledby="approvefy-tab-register"' + (showAuthTabs && initialTab === 'login' ? ' hidden' : '') + '>' +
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
      stripRegistrationPasswordFields(liquidContainer);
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
      insertMissingPasswordField(getRegistrationFormElement(liquidContainer), config);
      mountLiquidAuthTabs(
        liquidContainer,
        authTabsHtml,
        loginPanelHtml,
        showAuthTabs && initialTab === 'login',
      );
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
    stripRegistrationPasswordFields(
      (isInline && inlineRoot ? getRegistrationContainerElement(inlineRoot) : null) ||
        getRegistrationContainerElement(),
    );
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
        loggedIn: !!cfg.customerLoggedIn,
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
      syncRegisterPageVisibility(existingRegisterForm);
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
      var hidCid = form.querySelector('input[type="hidden"][name="loggedInShopifyCustomerId"]');
      if (!hidCid) {
        hidCid = document.createElement('input');
        hidCid.type = 'hidden';
        hidCid.name = 'loggedInShopifyCustomerId';
        form.appendChild(hidCid);
      }
      hidCid.value = String(cfg.shopifyLoggedInCustomerId);
    }

    if (form.getAttribute('data-approvefy-edit-clear-bound') !== '1') {
      form.setAttribute('data-approvefy-edit-clear-bound', '1');
      var clearFieldErrorOnEdit = function(e) {
        if (e && e.isTrusted) form._approvefyUserTouched = true;
        var wrap = e.target && e.target.closest ? e.target.closest('.custom-form-field') : null;
        if (wrap) {
          wrap.classList.remove('has-field-error');
          var err = wrap.querySelector('.custom-field-error');
          if (err) { err.style.display = 'none'; err.textContent = ''; }
        }
      };
      form.addEventListener('input', clearFieldErrorOnEdit);
      form.addEventListener('change', clearFieldErrorOnEdit);
    }

    function validateScopeRequiredInputs(scope, reqMsg, stepNum) {
      function inStep(el) {
        return stepNum == null || scope !== form || String(el.getAttribute('data-step') || '') === String(stepNum);
      }
      var reqEls = scope.querySelectorAll('input[required]:not([type="hidden"]), textarea[required], select[required]');
      for (var ri = 0; ri < reqEls.length; ri++) {
        var inp = reqEls[ri];
        if (!inStep(inp) || isCondSkippedEl(inp) || inp.type === 'radio' || (inp.type === 'checkbox' && inp.closest('.custom-options-group'))) continue;
        var empty = inp.type === 'checkbox' ? !inp.checked : !(inp.value && String(inp.value).trim());
        if (empty) {
          if (!displayInlineFieldError(inp, reqMsg)) showMessage(reqMsg, 'error');
          return false;
        }
      }
      var reqHid = scope.querySelectorAll('input[type="hidden"][required]');
      for (var rh = 0; rh < reqHid.length; rh++) {
        var hid = reqHid[rh];
        if (!inStep(hid) || isCondSkippedEl(hid)) continue;
        if (!(hid.value && String(hid.value).trim())) {
          var hWrap = hid.closest('.custom-form-field');
          var focusEl = (hWrap && hWrap.querySelector('[tabindex="0"]')) || hid;
          if (!displayInlineFieldError(focusEl, reqMsg)) showMessage(reqMsg, 'error');
          return false;
        }
      }
      var checkedRadioNames = Object.create(null);
      var radios = scope.querySelectorAll('input[type="radio"][required]');
      for (var rg = 0; rg < radios.length; rg++) {
        var r = radios[rg];
        if (!inStep(r) || isCondSkippedEl(r) || !r.name || checkedRadioNames[r.name]) continue;
        checkedRadioNames[r.name] = true;
        if (!scope.querySelector('input[type="radio"][name="' + r.name.replace(/"/g, '\\"') + '"]:checked')) {
          if (!displayInlineFieldError(r, reqMsg)) showMessage(reqMsg, 'error');
          return false;
        }
      }
      return true;
    }

    function validateScopeCheckboxGroups(scope) {
      var cbGroups = scope.querySelectorAll('.custom-options-group[data-min-required]');
      for (var cg = 0; cg < cbGroups.length; cg++) {
        var grp = cbGroups[cg];
        if (isCondSkippedEl(grp)) continue;
        var minReq = parseInt(grp.getAttribute('data-min-required'), 10) || 0;
        if (minReq >= 1 && grp.querySelectorAll('input[type="checkbox"]:checked').length < minReq) {
          var gWrap = grp.closest('.custom-form-field');
          var cbErr = gWrap && gWrap.querySelector('.custom-checkbox-error');
          var msgKey = t('checkboxMinRequired');
          var cbMsg = ((msgKey && msgKey !== 'checkboxMinRequired') ? msgKey : 'Please select at least {min} option(s) for "{label}".')
            .replace('{min}', String(minReq)).replace('{label}', grp.getAttribute('data-field-label') || t('thisField'));
          if (cbErr) { cbErr.textContent = cbMsg; cbErr.style.display = 'block'; } else showMessage(cbMsg, 'error');
          var firstCb = grp.querySelector('input[type="checkbox"]');
          if (firstCb) firstCb.focus();
          return false;
        }
      }
      return true;
    }

    try {
      var condFields =
        typeof config !== 'undefined' && config && Array.isArray(config.fields)
          ? config.fields
          : [];
      initConditionalLogic(form, condFields);
    } catch (condErr) {
      console.warn('[Approvefy] conditional logic init skipped', condErr);
    }
    linkFieldLabels(form);
    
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
          if (!validateScopeRequiredInputs(stepScope, t('requiredField') || 'This field is required.', currentStep)) return;
          if (!validateScopeCheckboxGroups(stepScope)) return;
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
      var url = typeof window.__APPROVEFY_UPLOAD_JS_URL === 'string' ? window.__APPROVEFY_UPLOAD_JS_URL.trim() : '';
      if (!url) return Promise.reject(new Error('upload_module_url_missing'));
      approvefyDirectUploadModulePromise = approvefyLoadScriptOnce(url).then(function (ok) {
        if (!ok) {
          approvefyDirectUploadModulePromise = null;
          throw new Error('upload_module_load_failed');
        }
        var impl = approvefyInstantiateDirectUploadImpl();
        if (!impl) throw new Error('upload_factory_missing');
        return impl;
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
        if (zone.getAttribute('data-approvefy-fz-bound') === '1') return;
        zone.setAttribute('data-approvefy-fz-bound', '1');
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
        nameSpan.title = file.name;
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
      return !!(el && el.closest && el.closest('.custom-dropdown-search,.custom-country-select-search,.custom-dropdown-panel,.custom-country-select-list,.custom-select-list'));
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
      ['position','top','left','right','bottom','width','minWidth','maxWidth','maxHeight','overflowY','visibility','display','zIndex','inset','margin'].forEach(function (p) { list.style[p] = ''; });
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
        (spaceBelow >= minOpen && spaceBelow >= spaceAbove) ||
        (spaceBelow >= 96 && spaceBelow >= spaceAbove);
      var usable = placeBelow ? spaceBelow : spaceAbove;
      var vpSpan = Math.max(120, vv.height - margin * 2);
      var maxH = usable >= 96
        ? Math.floor(Math.min(naturalHeight, usable, preferredMaxH, vpSpan))
        : Math.max(72, Math.floor(Math.min(naturalHeight, preferredMaxH, vpSpan)));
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
        approvefyAnchoredListenersBound = false;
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
      // Native phone <select> stays in place; only the padded country list is portaled.
      if (
        !(list && list.classList && list.classList.contains('custom-phone-country-list')) &&
        (
          (trigger && trigger.closest && trigger.closest('[data-approvefy-phone-field], .custom-phone-field')) ||
          (list && list.closest && list.closest('[data-approvefy-phone-field], .custom-phone-field'))
        )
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
      // Shared select/country/phone lists portal to the visual viewport while open.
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
        flagImg.src = approvefyFlagSrc(code);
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

    function bindPhoneCountryList(phoneField, selectEl) {
      if (!phoneField || !selectEl || selectEl.getAttribute('data-approvefy-phone-list') === '1') return;
      var wrap = phoneField.querySelector('.custom-phone-wrapper') || selectEl.parentNode;
      if (!wrap) return;
      var list = document.createElement('div');
      list.className = 'custom-phone-country-list custom-dropdown-panel';
      list.setAttribute('role', 'listbox');
      var inner = document.createElement('div');
      inner.className = 'custom-dropdown-list-inner';
      list.appendChild(inner);
      (selectEl.parentNode || wrap).appendChild(list);
      phoneField._approvefyPhoneList = list;
      selectEl.setAttribute('data-approvefy-phone-list', '1');
      selectEl.setAttribute('aria-haspopup', 'listbox');
      selectEl.setAttribute('aria-expanded', 'false');

      function fillList() {
        var html = '';
        var selected = String(selectEl.value || '').toUpperCase();
        var i;
        for (i = 0; i < selectEl.options.length; i++) {
          var iso = String(selectEl.options[i].value || '').toUpperCase();
          var on = iso === selected;
          html += '<div class="custom-country-select-item' + (on ? ' active' : '') + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '" data-value="' + iso + '"><span class="custom-country-select-flag-wrap"><img src="' + approvefyFlagSrc(iso) + '" alt="" class="custom-country-select-flag" width="20" height="15" loading="lazy"></span><span class="custom-country-select-item-name"></span></div>';
        }
        inner.innerHTML = html;
        var names = inner.querySelectorAll('.custom-country-select-item-name');
        for (i = 0; i < names.length; i++) names[i].textContent = selectEl.options[i].textContent || '';
      }
      function closeList(focusSelect) {
        if (!list.classList.contains('open')) return;
        approvefyUnportDropdown(list);
        selectEl.setAttribute('aria-expanded', 'false');
        if (focusSelect) { try { selectEl.focus(); } catch (eFocus) { void eFocus; } }
      }
      function revealActivePhoneCountry() {
        var active = inner.querySelector('.custom-country-select-item.active');
        if (!active) return;
        list.style.overflow = 'hidden';
        list.style.overflowY = 'hidden';
        var top = active.offsetTop - 8;
        var bottom = active.offsetTop + active.offsetHeight + 8;
        if (top < inner.scrollTop) inner.scrollTop = Math.max(0, top);
        else if (bottom > inner.scrollTop + inner.clientHeight) inner.scrollTop = bottom - inner.clientHeight;
      }
      function openList() {
        fillList();
        closeOpenDdByKind('phone-country', form);
        approvefyArmDropdownCloseGuard(500);
        selectEl.setAttribute('aria-expanded', 'true');
        approvefyPortDropdown(list, wrap, { matchTrigger: true, minWidth: 280, maxHeight: 288 });
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function() { requestAnimationFrame(revealActivePhoneCountry); });
        } else {
          revealActivePhoneCountry();
        }
      }
      function pickItem(item) {
        if (!item) return;
        selectEl.value = item.getAttribute('data-value') || selectEl.value;
        try { selectEl.dispatchEvent(new Event('change', { bubbles: true })); } catch (eChange) { void eChange; }
        closeList(true);
      }
      function toggleFromPointer(e) {
        if (e.pointerType === 'mouse' && e.button) return;
        e.preventDefault();
        e.stopPropagation();
        try { selectEl.focus(); } catch (eFocus2) { void eFocus2; }
        if (list.classList.contains('open')) closeList(false); else openList();
      }
      if (window.PointerEvent) selectEl.addEventListener('pointerdown', toggleFromPointer);
      else selectEl.addEventListener('mousedown', toggleFromPointer);
      selectEl.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); });
      selectEl.addEventListener('keydown', function(e) {
        var open = list.classList.contains('open');
        if (e.key === 'Escape' && open) { e.preventDefault(); closeList(true); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          if (!open) openList();
          else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') pickItem(inner.querySelector('.custom-country-select-item.kb-focus') || inner.querySelector('.custom-country-select-item.active'));
          else moveKbListFocus(list, inner.querySelectorAll('.custom-country-select-item'), e.key === 'ArrowDown' ? 1 : -1, selectEl);
        } else if (e.key === 'Tab' && open) closeList(false);
      });
      inner.addEventListener('click', function(e) {
        var item = e.target && e.target.closest && e.target.closest('.custom-country-select-item');
        if (!item) return;
        e.preventDefault();
        pickItem(item);
      });
      bindStopPropEvents(list, function(e) { if (e) e.stopPropagation(); });
    }

    function initPhoneCountrySelects() {
      var fields = form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field');
      if (!approvefyInstanceGlobals.__approvefyPhoneCountryListGlobalsBound) {
        approvefyInstanceGlobals.__approvefyPhoneCountryListGlobalsBound = true;
        bindOutsideDdClick('phone-country');
      }
      form._approvefyPhoneCleanup = function() {
        form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field').forEach(function(pf) {
          pf.removeAttribute('data-approvefy-phone-ready');
          var sel = pf.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
          if (sel) {
            sel.removeAttribute('data-approvefy-phone-localized');
            sel.removeAttribute('data-approvefy-phone-list');
          }
          var openList = pf._approvefyPhoneList;
          if (openList) {
            approvefyUnportDropdown(openList);
            if (openList.parentNode) openList.parentNode.removeChild(openList);
            pf._approvefyPhoneList = null;
          }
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
        bindPhoneCountryList(phoneField, selectEl);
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
        if (phoneInput.getAttribute('data-approvefy-phone-sync') === '1') return;
        phoneInput.setAttribute('data-approvefy-phone-sync', '1');
        function syncFromValue() { enforcePhoneNationalFormat(phoneInput); }
        phoneInput.addEventListener('input', syncFromValue);
        phoneInput.addEventListener('blur', syncFromValue);
        phoneInput.addEventListener('paste', function() { setTimeout(syncFromValue, 0); });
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
      if (!phoneInput || !errorEl || phoneInput.getAttribute('data-approvefy-phone-check') === '1') return;
      phoneInput.setAttribute('data-approvefy-phone-check', '1');
      var checkTimeout = null;
      var phoneCheckAbort = null;
      function clearPhoneErr() {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
        phoneInput.removeAttribute('data-phone-taken');
      }
      function doCheck() {
        if (validatePhoneInput(phoneInput)) { clearPhoneErr(); return; }
        var full = getFullPhoneValue();
        if (!full || full.replace(/\D/g, '').length < 2) { clearPhoneErr(); return; }
        var shop = window.Shopify && window.Shopify.shop ? window.Shopify.shop : (typeof shopDomain !== 'undefined' ? shopDomain : '');
        if (!shop) { errorEl.style.display = 'none'; return; }
        if (phoneCheckAbort) phoneCheckAbort.abort();
        phoneCheckAbort = typeof AbortController === 'function' ? new AbortController() : null;
        fetch(approvefyAppProxyUrl('check-phone', '?shop=' + encodeURIComponent(shop) + '&phone=' + encodeURIComponent(full)), {
          method: 'GET',
          signal: phoneCheckAbort ? phoneCheckAbort.signal : undefined
        })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            if (data && data.taken) {
              errorEl.textContent = t('phoneAlreadyRegistered');
              errorEl.style.display = 'block';
              phoneInput.setAttribute('data-phone-taken', 'true');
            } else {
              clearPhoneErr();
            }
          })
          .catch(function(err) {
            if (!err || err.name !== 'AbortError') clearPhoneErr();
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
        clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, 600);
      });
      phoneInput.addEventListener('input', function() {
        clearPhoneErr();
        clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, 600);
      });
      approvefyInstance.addRenderCleanup(function () {
        clearTimeout(checkTimeout);
        if (phoneCheckAbort) phoneCheckAbort.abort();
      });
    }

    function bindStopPropEvents(el, fn) {
      ['pointerdown', 'touchstart', 'mousedown', 'click'].forEach(function (ev) {
        el.addEventListener(ev, fn, ev === 'touchstart' ? { passive: true } : false);
      });
    }

    function closeOpenDdByKind(kind, trigScope) {
      document.querySelectorAll('.custom-' + kind + '-list.open').forEach(approvefyUnportDropdown);
      (trigScope || document).querySelectorAll('.custom-' + kind + '-trigger.open').forEach(function (t) {
        t.classList.remove('open');
        t.setAttribute('aria-expanded', 'false');
      });
    }

    function bindOutsideDdClick(kind) {
      document.addEventListener('click', function (e) {
        if (approvefyDropdownCloseGuardActive() || approvefyIsDropdownSearchTarget(e.target)) return;
        if (!e.target.closest('.custom-' + kind + '-dropdown,.custom-' + kind + '-list')) {
          closeOpenDdByKind(kind, document);
        }
      });
    }

    function bindDdTriggerInteractions(trigger, list, getItems, open, close, onConfirm, hasSearch) {
      trigger.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (list.classList.contains('open')) close(false); else open();
      });
      trigger.addEventListener('keydown', function (e) {
        var isOpen = list.classList.contains('open');
        if (e.key === 'Escape') {
          if (isOpen) { e.preventDefault(); close(true); }
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          var step = e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : (e.key === 'ArrowDown' ? 1 : -1);
          if (!isOpen) open(); else moveKbListFocus(list, getItems(), step, trigger);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!isOpen) open(); else onConfirm();
        } else if (e.key === 'Tab' && isOpen && !hasSearch) close(false);
      });
    }

    function initCustomSelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-select-dropdown');
      if (!dropdowns.length) return;
      // Phase 13I: singleton document/window listeners once per block instance.
      if (!approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound = true;
        bindOutsideDdClick('select');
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
          clearKbFocus(list);
          trigger.removeAttribute('aria-activedescendant');
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (focusTrigger) trigger.focus();
        }

        function open() {
          closeOpenDdByKind('select', form);
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-select-item.active') || list.querySelector('.custom-select-item');
          clearKbFocus(list);
          focusKbOption(act, trigger);
        }

        bindDdTriggerInteractions(trigger, list, selectItems, open, close, function () {
          var kb = list.querySelector('.custom-select-item.kb-focus');
          if (kb) setCustomSelectDropdownUI(dd, kb.getAttribute('data-value'), true);
          close(true);
        }, false);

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
      if (!approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound = true;
        bindOutsideDdClick('country-select');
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
          var items = (listInner || list).querySelectorAll('.custom-country-select-item');
          var visibleCount = 0;
          var firstVis = null;
          items.forEach(function(item) {
            item.classList.remove('kb-focus');
            var show = !q || (item.getAttribute('data-search') || '').indexOf(q) !== -1;
            item.setAttribute('data-filter-hidden', show ? 'false' : 'true');
            if (show) { visibleCount++; if (!firstVis) firstVis = item; }
          });
          if (q && firstVis) focusKbOption(firstVis, searchInput);
          if (noResults) noResults.classList.toggle('visible', visibleCount === 0);
        }

        function close(focusTrigger) {
          clearKbFocus(list);
          trigger.removeAttribute('aria-activedescendant');
          if (searchInput) searchInput.removeAttribute('aria-activedescendant');
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (searchInput) { searchInput.value = ''; filterList(''); }
          if (focusTrigger) trigger.focus();
        }

        function selectCountryItem(item) {
          if (!item || item.getAttribute('data-filter-hidden') === 'true') return;
          setCountrySelectDropdownUI(dd, item.getAttribute('data-value'), true);
          close(true);
          syncAllCompanyTaxBlocks(form);
        }

        function open() {
          closeOpenDdByKind('country-select', form);
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (searchInput) { searchInput.value = ''; filterList(''); }
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-country-select-item.active') || list.querySelector('.custom-country-select-item');
          if (act) {
            focusKbOption(act, trigger);
            if (act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
          }
          if (searchInput && !approvefyIsCoarsePointer()) searchInput.focus();
        }

        function confirmFocusedCountry() {
          selectCountryItem(list.querySelector('.custom-country-select-item.kb-focus:not([data-filter-hidden="true"])') || visibleCountryItems()[0]);
        }

        bindDdTriggerInteractions(trigger, list, visibleCountryItems, open, close, confirmFocusedCountry, !!searchInput);

        if (searchInput) {
          bindStopPropEvents(searchInput, function (e) {
            if (e) e.stopPropagation();
            approvefyArmDropdownCloseGuard(1200);
          });
          searchInput.addEventListener('focus', function() {
            approvefyArmDropdownCloseGuard(1200);
            approvefyRepositionOpenDropdowns();
          });
          searchInput.addEventListener('input', function() { filterList(this.value); });
          searchInput.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { close(true); e.preventDefault(); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              moveKbListFocus(list, visibleCountryItems(), e.key === 'ArrowDown' ? 1 : -1, searchInput);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              confirmFocusedCountry();
            } else if (e.key === 'Tab') close(false);
          });
        }

        bindStopPropEvents(list, function(e) { e.stopPropagation(); });
        (listInner || list).querySelectorAll('.custom-country-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) { e.preventDefault(); selectCountryItem(item); });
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
      if (ctiZip) toggleDynamicRequiredInput(ctiZip, !!(selected && (NO_POSTAL_ISO[selected] || CTI_OPT_POSTAL_ISO[selected])));
      var countries = Array.isArray(cfg.countries) ? cfg.countries : [];
      var match = null;
      for (var i = 0; i < countries.length; i++) {
        if (String(countries[i].countryCode || '').toUpperCase() === selected) {
          match = countries[i];
          break;
        }
      }
      var syncedCountry = String(mount.getAttribute('data-cti-synced-country') || '').toUpperCase();
      if (syncedCountry && syncedCountry === selected && mount.querySelector('[data-cti-dynamic-input="true"]')) {
        return;
      }
      // Clear previous dynamic fields so they are never submitted.
      mount.innerHTML = '';
      mount.removeAttribute('data-cti-synced-country');
      if (!match || !Array.isArray(match.fields) || match.fields.length === 0) return;

      var html = '';
      match.fields.forEach(function(f) {
        if (!f || typeof f !== 'object') return;
        var rawLabel = String(f.label || 'Field');
        var tk = f.translationKey && String(f.translationKey).trim();
        if (!tk && f.id) {
          tk = 'custom_field_cti' + String(f.id).replace(/[^a-z0-9]/gi, '').slice(0, 16);
        }
        var label = translateLabel(rawLabel, tk, null);
        if (label == null || (label === '' && explicitTrans(tk) === null)) label = rawLabel;
        var key = String(f.key || '').trim();
        var name = getCompanyTaxSubmitName(key, selected);
        var required = f.required === true;
        var ph = translateFieldPlaceholder(
          { translationKey: tk, type: f.type, placeholder: f.placeholder },
          String(f.placeholder || '')
        );
        var help = '';
        if (f.helpText) {
          help = translateFieldHelpText({ translationKey: tk, type: f.type, helpText: f.helpText });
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
      if (selected) mount.setAttribute('data-cti-synced-country', selected);
      linkFieldLabels(mount);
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
        if (wrap.getAttribute('data-approvefy-dp-bound') === '1') return;
        var input = wrap.querySelector('input[data-date-format]');
        var btn = wrap.querySelector('.custom-date-picker-btn');
        var pickerEl = wrap.querySelector('.custom-date-picker');
        var formatKey = wrap.getAttribute('data-date-format');
        if (!input || !pickerEl || !formatKey) return;
        wrap.setAttribute('data-approvefy-dp-bound', '1');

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
          function dpCell(other, y, m, d) {
            return '<td class="custom-date-picker-day' + (other ? ' other-month' : '') + '"><button type="button" data-year="' + y + '" data-month="' + m + '" data-day="' + d + '">' + d + '</button></td>';
          }
          var html = '<div class="custom-date-picker-header">' +
            '<button type="button" class="custom-date-picker-prev" aria-label="Previous month">&lsaquo;</button>' +
            '<span class="custom-date-picker-title">' + monthNames[month] + ' ' + year + '</span>' +
            '<button type="button" class="custom-date-picker-next" aria-label="Next month">&rsaquo;</button>' +
            '</div><table class="custom-date-picker-table"><thead><tr>' +
            ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(function(w) { return '<th scope="col">' + w + '</th>'; }).join('') +
            '</tr></thead><tbody><tr>';
          var dayCount = 0;
          for (var i = 0; i < startDay; i++, dayCount++) {
            html += dpCell(true, prevYear, prevMonth + 1, prevDays - startDay + i + 1);
          }
          for (var dayNum = 1; dayNum <= daysInMonth; dayNum++, dayCount++) {
            if (dayCount > 0 && dayCount % 7 === 0) html += '</tr><tr>';
            html += dpCell(false, year, month + 1, dayNum);
          }
          for (var nextMonthStart = 1; dayCount % 7 !== 0; nextMonthStart++, dayCount++) {
            html += dpCell(true, month === 11 ? year + 1 : year, month === 11 ? 1 : month + 2, nextMonthStart);
          }
          html += '</tr></tbody></table>';
          pickerEl.innerHTML = html;

          function shiftMonth(delta) {
            return function(e) {
              e.preventDefault();
              month += delta;
              if (month < 0) { month = 11; year--; } else if (month > 11) { month = 0; year++; }
              renderCalendar(year, month);
            };
          }
          pickerEl.querySelector('.custom-date-picker-prev').addEventListener('click', shiftMonth(-1));
          pickerEl.querySelector('.custom-date-picker-next').addEventListener('click', shiftMonth(1));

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
              emitHiddenFieldEvents(input, form);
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
      initCustomSelectDropdowns();
      initCountrySelectDropdowns();
      initDatePickers();
      initCompanyTaxInformation(form);
      maybeInitAddressAutocomplete(form, config);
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
          PLAN_LIMIT_DEFAULT_MSG;
        showMessage(limitMsg, 'warning');
        return;
      }

      hideGlobalFormMessage();
      clearAllInlineFieldErrors(form);

      var requiredMsg = tOr('fieldRequired', 'This field is required.');
      form.querySelectorAll('.custom-phone-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      if (!validateScopeRequiredInputs(form, requiredMsg)) return;

      var emailInputForValidation = form.querySelector('input[name="email"]');
      var emailWrap = emailInputForValidation ? emailInputForValidation.closest('.custom-form-field') : null;
      var emailErrEl = emailWrap ? emailWrap.querySelector('.custom-field-error') : null;
      var emailValueForValidation = emailInputForValidation ? (emailInputForValidation.value || '') : '';
      if (!emailInputForValidation) {
        var hiddenEmailInput = form.querySelector('input[type="hidden"][name="email"]');
        emailValueForValidation = hiddenEmailInput ? (hiddenEmailInput.value || '') : '';
      }
      if (emailValueForValidation && !isApprovefyValidEmailSyntax(emailValueForValidation)) {
        var invalidEmailMsg = tOr('invalidEmailFormat', 'Please enter a valid email address.');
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
        showMessage(tOr('uploadIncompleteBlock', 'Please wait for file uploads to finish before submitting.'), 'error');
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
          if (errorDiv) { errorDiv.textContent = tOr('fileRequired', 'This file is required.'); errorDiv.style.display = 'block'; }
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
          var dateErrMsg = tOr('invalidDateFormat', 'Please enter the date in the correct format.');
          if (!displayInlineFieldError(dateInp, dateErrMsg)) showMessage(dateErrMsg, 'error');
          return;
        }
      }

      if (showTextFormatErrorNearField(form, config && config.fields, null)) return;
      if (showAdvancedValidationErrorNearField(form, config && config.fields, null)) return;

      form.querySelectorAll('.custom-checkbox-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      if (!validateScopeCheckboxGroups(form)) return;

      var zipInput = form.querySelector('input[name="zipCode"]');
      if (zipInput && !isCondSkippedEl(zipInput)) {
        var rawZip = (zipInput.value && zipInput.value.trim()) || '';
        if (rawZip) {
          var countryCode = readSelectedCountryCode(form) || String(shopCountryCode || '').toUpperCase();
          var zipErrMsg = '';
          if (countryCode === 'LK' && rawZip.replace(/\D/g, '').length !== 5) zipErrMsg = 'Postal code must be 5 digits.';
          else if (countryCode === 'US' && !/^\d{5}(-\d{4})?$/.test(rawZip)) zipErrMsg = 'Enter a valid US ZIP code (e.g. 90210).';
          else if (countryCode === 'CA' && !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i.test(rawZip)) zipErrMsg = 'Enter a valid Canadian postal code.';
          else if (countryCode === 'IE' && !/^(?:[AC-FHKNPRTV-Y]\d{2}|D6W)[ -]?[0-9AC-FHKNPRTV-Y]{4}$/i.test(rawZip)) zipErrMsg = 'Enter a valid Irish Eircode (e.g. D02 X285).';
          else if (/^(FR|RE|DE|IT|ES)$/.test(countryCode) && !/^\d{5}$/.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (/^(AU|NZ|AT|BE|CH)$/.test(countryCode) && !/^\d{4}$/.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (countryCode === 'NL' && !/^\d{4}\s?[A-Z]{2}$/i.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (countryCode === 'GB' && !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(rawZip)) zipErrMsg = t('invalidPostalCode');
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

        guardPasswordSubmission(formData);

        const shop = window.Shopify?.shop || (cfg.shop || '');
        
        const response = await fetch(approvefyAppProxyUrl('register', '?shop=' + encodeURIComponent(shop)), {
          method: 'POST',
          body: formData
        });
        
        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          data = { error: tOr('invalidResponse', 'Invalid response from server') };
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
          registrationSucceeded = true;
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
          } else {
          // Prefer server copy (auto vs manual, custom success text); do not let generic t('success_message') override API message.
          var serverLine =
            (typeof data.successMessage === 'string' && data.successMessage.trim()) ||
            (typeof data.message === 'string' && data.message.trim()) ||
            '';
          var trOk = tOr('success_message', '');
          var trReg = tOr('registrationSuccess', '');
          var successMsg = serverLine || trOk || trReg || 'Registration successful!';
          var isAutoApproved = data.approved === true || data.approvalMode === 'auto';
          // Hide all fields / tabs / submit and show a large success card only.
          // Auto-approval: include Log in button so the customer can sign in immediately.
          clearStoredApprovalConfigCache();
          // Optional password left blank: show the standard activation instructions.
          if (!formData.get('password')) collectRegistrationPasswordFlag = false;
          mountLoggedInPendingHtml(
            buildGuestRegistrationSuccessHtml(successMsg, { showLogin: isAutoApproved }),
          );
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
              errMsg = tOr('emailAlreadyPendingRegistration', 'This customer is already registered. Approval is pending.');
            } else if (isRejectedRegistration) {
              errMsg = buildRejectedRegistrationMessageHtml();
              useHtmlMessage = true;
            } else if (isApprovalRemovedContactSupport) {
              errMsg = buildApprovalRemovedSupportMessageHtml();
              useHtmlMessage = true;
            } else if (isPlanLimitReached) {
              errMsg =
                (typeof data.message === 'string' && data.message.trim()) ||
                PLAN_LIMIT_DEFAULT_MSG;
            } else if (isFormNotFound) {
              errMsg = t('formUnavailable');
            } else {
              errMsg = translateError(rawTrim);
            }
          } else {
            errMsg = tOr('registrationFailed', 'Registration failed. Please try again.');
          }
          // Password collection changed after this form loaded; drop the stale cached config.
          if (response.status === 409) clearStoredApprovalConfigCache();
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
        if (!registrationSucceeded) showMessage(tOr('errorOccurred', 'An error occurred. Please try again.') + ' ' + (error.message || ''), 'error');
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
        PLAN_LIMIT_DEFAULT_MSG;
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
      return remountAndInit();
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
    // /account/register: enhance the Liquid block form in place when it exists.
    // Fall back to one page-level instance only when the theme has no Registration Form block.
    if (!blocks.length) {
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
      if (result.failed && !result.booted) throw new Error('Approvefy boot failed');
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