/**
 * Lightweight CTA insertion for Liquid-hidden prices.
 * Never fetches product prices, never polls, never grants checkout access.
 */
(function () {
  'use strict';
  try {
    if (window.Shopify && window.Shopify.designMode) return;
  } catch (eDm) {
    /* Theme editor detection is optional. */
  }
  var cfg = window.__APPROVEFY_PRICE_VISIBILITY__;
  if (!cfg || cfg.enabled !== true || cfg.showPrice === true) return;
  if (window.__approvefyPriceVisibilityLoaded) return;
  window.__approvefyPriceVisibilityLoaded = true;

  var ADAPTERS = {
    dawn: {
      price: [
        '.price',
        '.price-item',
        '.price-list',
        '[data-product-price]',
        '[data-price]',
        '.cart-item__price-wrapper',
        '.cart-item__price',
        '.cart-item__totals',
        '.cart-item__details > .product-option',
        '.predictive-search__item-price',
        '.totals__total-value',
        '.totals__subtotal-value'
      ],
      card: [
        '.card-wrapper',
        '.product-card-wrapper',
        '.cart-item',
        '.predictive-search__item',
        '.predictive-search__list-item'
      ]
    },
    horizon: {
      price: [
        'product-price',
        '.price',
        '.price-item__group',
        '.cart-items__price',
        '.cart-items__unit-price-wrapper',
        '.cart__total-value',
        '.cart-totals__total-value',
        '.cart-totals__original-value'
      ],
      card: [
        'product-card',
        '.product-card',
        '.resource-card',
        'product-component',
        'product-card-link',
        '.cart-items__table-row'
      ]
    },
    trade: {
      price: [
        '.price',
        '.price-item',
        '.product-price',
        '[data-product-price]',
        '.cart-item__price-wrapper',
        '.cart-item__price',
        '.cart-item__totals',
        '.cart-item__details > .product-option',
        '.predictive-search__item-price',
        '.totals__total-value',
        '.totals__subtotal-value'
      ],
      card: ['.product-card', '.card-wrapper', '.cart-item', '.product-item', '.predictive-search__item']
    },
    generic: {
      price: [
        '.price',
        '[data-product-price]',
        '[data-price]',
        'product-price',
        '.product-price',
        '.cart-item__price-wrapper',
        '.cart-item__price',
        '.cart-items__price',
        '.cart-totals__total-value',
        '.totals__total-value',
        '.totals__subtotal-value'
      ],
      card: [
        'product-card',
        '.product-card',
        '.resource-card',
        '.card-wrapper',
        '.cart-item',
        '.cart-items__table-row'
      ]
    }
  };

  function splitSelectors(raw) {
    var out = [];
    var parts = String(raw || '').split(',');
    for (var i = 0; i < parts.length; i++) {
      var sel = parts[i].replace(/^\s+|\s+$/g, '');
      if (!sel) continue;
      if (/[{}<>]|url\(|javascript:/i.test(sel)) continue;
      if (/^(\*|html|body|:root)$/i.test(sel)) continue;
      out.push(sel);
    }
    return out;
  }

  function detectAdapter() {
    var named = String(cfg.adapter || '').toLowerCase();
    if (ADAPTERS[named] && named !== 'generic') return named;
    var theme = String(cfg.themeName || '').toLowerCase();
    if (theme.indexOf('horizon') !== -1) return 'horizon';
    if (theme.indexOf('dawn') !== -1) return 'dawn';
    if (theme.indexOf('trade') !== -1) return 'trade';
    try {
      if (
        document.querySelector(
          'product-price, product-card, cart-drawer-component, product-component, product-card-link'
        )
      ) {
        return 'horizon';
      }
      if (document.querySelector('.price__container, cart-drawer, .card-wrapper')) return 'dawn';
    } catch (eDet) {
      /* Adapter detection falls back to generic. */
    }
    return 'generic';
  }

  var adapter = ADAPTERS[detectAdapter()] || ADAPTERS.generic;
  var PRICE_SEL = adapter.price.concat(splitSelectors(cfg.customPriceSelectors)).join(',');
  var CARD_SEL = adapter.card.concat(splitSelectors(cfg.customCardSelectors)).join(',');

  function safePath(raw) {
    var path = String(raw || '/');
    if (path.charAt(0) !== '/' || path.indexOf('//') === 0) return '/';
    if (path.indexOf('\\') !== -1) return '/';
    return path.split('#')[0] || '/';
  }

  function withAuthTabQuery(dest, tab) {
    var d = String(dest || '').trim();
    var wanted = String(tab || '').trim().toLowerCase();
    if (!d || !wanted) return d;
    if (d.charAt(0) !== '/' || d.indexOf('//') === 0 || d.indexOf('\\') !== -1) {
      d = '/pages/customer-registration';
    }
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

  function loginHref() {
    var storefrontLogin = String(cfg.loginUrl || '');
    var accountLogin = String(cfg.accountLoginUrl || '/account/login');
    var ret = encodeURIComponent(safePath(cfg.returnPath));
    // Native new customer accounts: storefront_login_url already returns to the originating page.
    if (storefrontLogin && storefrontLogin !== accountLogin) {
      return storefrontLogin;
    }
    var base = storefrontLogin || accountLogin;
    if (base.indexOf('return_to=') !== -1 || base.indexOf('return_url=') !== -1) return base;
    if (base.indexOf('/customer_authentication/') !== -1) {
      return base + (base.indexOf('?') === -1 ? '?' : '&') + 'return_to=' + ret;
    }
    return base + (base.indexOf('?') === -1 ? '?' : '&') + 'return_url=' + ret;
  }

  function matchesSel(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    if (el.matches) return el.matches(sel);
    if (el.msMatchesSelector) return el.msMatchesSelector(sel);
    return false;
  }

  function isCta(el) {
    return !!(el && el.className && String(el.className).indexOf('approvefy-price-cta') !== -1);
  }

  function hasPriceAncestor(el) {
    var p = el && el.parentNode;
    while (p && p.nodeType === 1) {
      if (matchesSel(p, PRICE_SEL)) return true;
      p = p.parentNode;
    }
    return false;
  }

  function listCtas(scope) {
    var out = [];
    if (!scope || !scope.querySelectorAll) return out;
    var nodes = scope.querySelectorAll('.approvefy-price-cta');
    for (var i = 0; i < nodes.length; i++) out.push(nodes[i]);
    return out;
  }

  function nearbyCtas(host) {
    var found = [];
    var prev = host.previousElementSibling;
    while (prev && isCta(prev)) {
      found.push(prev);
      prev = prev.previousElementSibling;
    }
    var inner = listCtas(host);
    for (var i = 0; i < inner.length; i++) found.push(inner[i]);
    return found;
  }

  function removeNode(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function displayCopy(value, legacy, fallback) {
    var text = String(value || '').trim();
    if (!text || text === legacy) return fallback;
    return text;
  }

  function ctaNode() {
    var kind = cfg.cta || 'hidden';
    if (kind === 'none' || kind === 'hidden') return null;
    if (kind === 'pending' || kind === 'restricted') {
      var span = document.createElement('span');
      span.className =
        'approvefy-price-cta approvefy-price-cta--' + (kind === 'pending' ? 'pending' : 'restricted');
      span.textContent =
        kind === 'pending'
          ? displayCopy(
              cfg.pendingMessage,
              'Your registration is pending approval. Prices will appear after your account is approved.',
              'Approval pending'
            )
          : cfg.restrictedMessage || 'Access restricted';
      return span;
    }
    var a = document.createElement('a');
    a.className = 'approvefy-price-cta';
    if (kind === 'register') {
      a.href = withAuthTabQuery(cfg.registerUrl || '/pages/customer-registration', 'register');
      a.textContent = displayCopy(cfg.registerText, 'Register to see price', 'Apply for wholesale access');
    } else {
      a.href = loginHref();
      a.rel = 'nofollow';
      a.textContent = displayCopy(cfg.loginText, 'Login to see price', 'Log in to see price');
    }
    return a;
  }

  function syncCta(keep, desired) {
    if (!keep || !desired) return desired;
    if (keep.tagName !== desired.tagName) {
      if (keep.parentNode) keep.parentNode.replaceChild(desired, keep);
      return desired;
    }
    if (keep.className !== desired.className) keep.className = desired.className;
    if (keep.textContent !== desired.textContent) keep.textContent = desired.textContent;
    if (desired.tagName === 'A') {
      var href = desired.getAttribute('href');
      if (keep.getAttribute('href') !== href) keep.setAttribute('href', href);
      if (desired.rel) keep.setAttribute('rel', desired.rel);
    }
    return keep;
  }

  function ensureCta(existing, anchor) {
    var desired = ctaNode();
    var keep = existing.length ? existing[0] : null;
    for (var i = 1; i < existing.length; i++) removeNode(existing[i]);
    if (!desired) {
      removeNode(keep);
      return;
    }
    if (keep) {
      syncCta(keep, desired);
      return;
    }
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(desired, anchor);
    }
  }

  function collectHosts(scope) {
    var hosts = [];
    var nodes = [];
    if (scope && scope.nodeType === 1 && matchesSel(scope, PRICE_SEL)) nodes.push(scope);
    if (scope && scope.querySelectorAll) {
      var found = scope.querySelectorAll(PRICE_SEL);
      for (var i = 0; i < found.length; i++) nodes.push(found[i]);
    }
    for (var j = 0; j < nodes.length; j++) {
      var el = nodes[j];
      if (!el || isCta(el)) continue;
      if (el.closest && el.closest('.approvefy-price-cta')) continue;
      if (hasPriceAncestor(el)) continue;
      hosts.push(el);
    }
    return hosts;
  }

  function decorate(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var hosts = collectHosts(scope);
    var handled = [];
    function already(card) {
      for (var i = 0; i < handled.length; i++) if (handled[i] === card) return true;
      return false;
    }
    for (var h = 0; h < hosts.length; h++) {
      var host = hosts[h];
      var card = host.closest ? host.closest(CARD_SEL) : null;
      if (card) {
        if (already(card)) continue;
        handled.push(card);
        var cardHosts = collectHosts(card);
        var anchor = cardHosts.length ? cardHosts[0] : host;
        ensureCta(listCtas(card), anchor);
      } else {
        ensureCta(nearbyCtas(host), host);
      }
    }
  }

  function run() {
    decorate(document);
  }

  function nodeTouchesPrices(node) {
    if (!node) return false;
    if (node.nodeType === 3) node = node.parentNode;
    if (!node || node.nodeType !== 1) return false;
    if (isCta(node)) return false;
    try {
      if (matchesSel(node, PRICE_SEL) || matchesSel(node, CARD_SEL)) return true;
      if (node.querySelector && (node.querySelector(PRICE_SEL) || node.querySelector(CARD_SEL))) return true;
      if (node.closest && (node.closest(PRICE_SEL) || node.closest(CARD_SEL))) return true;
    } catch (eScan) {
      /* Invalid theme selectors fall back to a decorate pass. */
      return true;
    }
    return false;
  }

  function mutationsNeedDecorate(records) {
    if (!records || !records.length) return true;
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (!rec || rec.type !== 'childList') continue;
      var added = rec.addedNodes || [];
      for (var a = 0; a < added.length; a++) {
        if (nodeTouchesPrices(added[a])) return true;
      }
      var removed = rec.removedNodes || [];
      for (var r = 0; r < removed.length; r++) {
        var gone = removed[r];
        if (!gone || gone.nodeType !== 1 || isCta(gone)) continue;
        try {
          if (matchesSel(gone, PRICE_SEL) || matchesSel(gone, CARD_SEL)) return true;
          if (gone.querySelector && (gone.querySelector(PRICE_SEL) || gone.querySelector(CARD_SEL))) return true;
        } catch (eRemoved) {
          /* Invalid theme selectors fall back to a decorate pass. */
          return true;
        }
      }
    }
    return false;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }

  document.addEventListener('shopify:section:load', function (event) {
    decorate(event.target || document);
  });
  document.addEventListener('cart:updated', run);
  document.addEventListener('cart:refresh', run);
  document.addEventListener('cart:update', run);

  var observer = null;
  var scheduled = false;
  var pendingRecords = [];

  function flushMutations() {
    scheduled = false;
    var records = pendingRecords;
    pendingRecords = [];
    if (mutationsNeedDecorate(records)) run();
  }

  function startObserver() {
    if (!window.MutationObserver || observer) return;
    observer = new MutationObserver(function (records) {
      if (records && records.length) {
        for (var i = 0; i < records.length; i++) pendingRecords.push(records[i]);
      }
      if (scheduled) return;
      scheduled = true;
      setTimeout(flushMutations, 50);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function teardown() {
    if (observer) observer.disconnect();
    observer = null;
    scheduled = false;
    pendingRecords = [];
  }

  startObserver();
  window.addEventListener('pagehide', teardown);
  window.addEventListener('pageshow', function (event) {
    var restore = !observer || (event && event.persisted);
    startObserver();
    if (restore) run();
  });
})();
