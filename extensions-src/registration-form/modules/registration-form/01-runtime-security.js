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

