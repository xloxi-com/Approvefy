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

  var VIEW_PRICE = {
    en: 'View price',
    fr: 'Voir le prix',
    de: 'Preis ansehen',
    es: 'Ver precio',
    it: 'Vedi prezzo',
    nl: 'Prijs bekijken',
    pl: 'Zobacz cenę',
    pt: 'Ver preço'
  };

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
        '.cart-item__discounted-prices',
        '.predictive-search__item-price',
        '.totals__total-value',
        '.totals__subtotal-value',
        '.cart-discounts__value',
        '.unit-price',
        '.compare-at-price'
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
        '.cart-totals__original-value',
        '.cart-discounts__value',
        '.compare-at-price'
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
        '.totals__subtotal-value',
        '.cart-discounts__value',
        '.unit-price',
        '.compare-at-price'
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
        '.totals__subtotal-value',
        '.cart__total-value',
        '.cart-discounts__value',
        '.unit-price',
        '.compare-at-price'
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

  var SUMMARY_SEL = [
    '.totals__total-value',
    '.totals__subtotal-value',
    '.cart__total-value',
    '.cart-totals__total-value',
    '.cart-totals__original-value',
    '.cart-discounts__value'
  ];

  function splitSelectors(raw) {
    var out = [];
    var parts = String(raw || '').split(',');
    for (var i = 0; i < parts.length; i++) {
      var sel = parts[i].replace(/^\s+|\s+$/g, '');
      if (!sel) continue;
      if (/[{}<>\\]|url\(|expression\(|javascript:|@/i.test(sel)) continue;
      if (/^(\*|html|body|:root)$/i.test(sel)) continue;
      try {
        if (document.querySelector) document.querySelector(sel);
      } catch (eSel) {
        continue;
      }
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
  var PRICE_SELS = adapter.price.concat(splitSelectors(cfg.customPriceSelectors));
  var CARD_SELS = adapter.card.concat(splitSelectors(cfg.customCardSelectors));
  var PRICE_SEL = PRICE_SELS.join(',');
  var CARD_SEL = CARD_SELS.join(',');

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

  function localeCode() {
    var lang = '';
    try {
      lang = String((document.documentElement && document.documentElement.lang) || cfg.locale || 'en');
    } catch (eLang) {
      lang = 'en';
    }
    return lang.toLowerCase().split('-')[0] || 'en';
  }

  function viewPriceText() {
    var fromCfg = String(cfg.viewPriceText || '').trim();
    if (fromCfg) return fromCfg;
    var pack = cfg.i18n && cfg.i18n[localeCode()];
    if (pack && pack.view) return String(pack.view);
    return VIEW_PRICE[localeCode()] || VIEW_PRICE.en;
  }

  function matchesOne(el, sel) {
    if (!el || el.nodeType !== 1 || !sel) return false;
    try {
      if (el.matches) return el.matches(sel);
      if (el.msMatchesSelector) return el.msMatchesSelector(sel);
    } catch (eMatch) {
      return false;
    }
    return false;
  }

  function matchesAny(el, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      if (matchesOne(el, selectors[i])) return true;
    }
    return false;
  }

  function queryAny(scope, selectors) {
    var out = [];
    if (!scope || !scope.querySelectorAll) return out;
    for (var i = 0; i < selectors.length; i++) {
      var found;
      try {
        found = scope.querySelectorAll(selectors[i]);
      } catch (eQuery) {
        continue;
      }
      for (var j = 0; j < found.length; j++) {
        if (out.indexOf(found[j]) === -1) out.push(found[j]);
      }
    }
    return out;
  }

  function isCta(el) {
    return !!(el && el.className && String(el.className).indexOf('approvefy-price-cta') !== -1);
  }

  function classHas(el, name) {
    return !!(el && el.className && (' ' + String(el.className) + ' ').indexOf(' ' + name + ' ') !== -1);
  }

  function addClass(el, name) {
    if (!el || classHas(el, name)) return;
    el.className = el.className ? el.className + ' ' + name : name;
  }

  function hostHasControls(el) {
    if (!el || !el.querySelector) return false;
    try {
      return !!el.querySelector(
        'input, select, textarea, button, quantity-input, .quantity, [name="quantity"]'
      );
    } catch (eCtrl) {
      return false;
    }
  }

  function isPriceHost(el) {
    if (!el || isCta(el) || classHas(el, 'approvefy-price-cta')) return false;
    if (!matchesAny(el, PRICE_SELS) && !classHas(el, 'approvefy-pv-off')) return false;
    if (hostHasControls(el)) return false;
    return true;
  }

  function hasPriceAncestor(el) {
    var p = el && el.parentNode;
    while (p && p.nodeType === 1) {
      if (isPriceHost(p)) return true;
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

  function isSummaryHost(el) {
    return matchesAny(el, SUMMARY_SEL);
  }

  function ctaNode(summary) {
    var kind = cfg.cta || 'hidden';
    if (kind === 'none' || kind === 'hidden') return null;
    if (kind === 'pending' || kind === 'restricted') {
      var span = document.createElement('span');
      span.className =
        'approvefy-price-cta approvefy-price-cta--' + (kind === 'pending' ? 'pending' : 'restricted');
      if (summary) span.className += ' approvefy-price-cta--summary';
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
    a.className = summary ? 'approvefy-price-cta approvefy-price-cta--summary' : 'approvefy-price-cta';
    if (kind === 'register') {
      a.href = withAuthTabQuery(cfg.registerUrl || '/pages/customer-registration', 'register');
      a.textContent = summary
        ? viewPriceText()
        : displayCopy(cfg.registerText, 'Register to see price', 'Apply for wholesale access');
    } else if (summary) {
      a.href = withAuthTabQuery(cfg.registerUrl || '/pages/customer-registration', 'login');
      a.textContent = viewPriceText();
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

  function ensureCta(existing, anchor, summary) {
    var desired = ctaNode(summary);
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

  function collapseHost(host) {
    if (!host || hostHasControls(host) || isCta(host)) return;
    addClass(host, 'approvefy-pv-off');
  }

  function onlyResidue(el) {
    if (!el || !el.childNodes) return false;
    var kids = el.childNodes;
    var saw = false;
    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      if (!node) continue;
      if (node.nodeType === 3) {
        if (String(node.textContent || '').replace(/^\s+|\s+$/g, '')) return false;
        continue;
      }
      if (node.nodeType !== 1) continue;
      if (isCta(node) || classHas(node, 'approvefy-pv-off') || isPriceHost(node)) {
        saw = true;
        continue;
      }
      return false;
    }
    return saw;
  }

  function collapseEmptyAncestors(host) {
    var p = host && host.parentNode;
    var hops = 0;
    while (p && p.nodeType === 1 && hops < 3) {
      if (p === document.body || p === document.documentElement) break;
      if (matchesAny(p, CARD_SELS) || hostHasControls(p)) break;
      if (isSummaryHost(host) && hops === 0) {
        addClass(p, 'approvefy-pv-summary-row');
        break;
      }
      if (!onlyResidue(p)) break;
      addClass(p, 'approvefy-pv-off');
      p = p.parentNode;
      hops += 1;
    }
  }

  function ensureSummaryLayout() {
    if (!document.getElementById) return;
    if (document.getElementById('approvefy-pv-summary-css')) return;
    var style = document.createElement('style');
    style.setAttribute('id', 'approvefy-pv-summary-css');
    style.textContent =
      'html.approvefy-pv-restrict .approvefy-pv-summary-row{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}' +
      'html.approvefy-pv-restrict .approvefy-price-cta--summary{margin:0 0 0 auto;flex:0 1 auto;white-space:nowrap}';
    var root = document.head || document.documentElement;
    if (root && root.appendChild) root.appendChild(style);
  }

  function collectHosts(scope) {
    var hosts = [];
    var nodes = [];
    if (scope && scope.nodeType === 1 && isPriceHost(scope)) nodes.push(scope);
    var found = queryAny(scope, PRICE_SELS);
    for (var i = 0; i < found.length; i++) nodes.push(found[i]);
    for (var j = 0; j < nodes.length; j++) {
      var el = nodes[j];
      if (!isPriceHost(el)) continue;
      if (el.closest && el.closest('.approvefy-price-cta')) continue;
      if (hasPriceAncestor(el)) continue;
      if (hosts.indexOf(el) === -1) hosts.push(el);
    }
    return hosts;
  }

  function decorateCard(card, fallbackHost) {
    var cardHosts = collectHosts(card);
    var anchor = cardHosts.length ? cardHosts[0] : fallbackHost;
    var summary = isSummaryHost(anchor);
    ensureCta(listCtas(card), anchor, summary);
    for (var i = 0; i < cardHosts.length; i++) {
      collapseHost(cardHosts[i]);
      collapseEmptyAncestors(cardHosts[i]);
    }
  }

  function decorate(root) {
    var scope = root && root.querySelectorAll ? root : document;
    ensureSummaryLayout();
    var hosts = collectHosts(scope);
    var handled = [];
    function already(card) {
      for (var i = 0; i < handled.length; i++) if (handled[i] === card) return true;
      return false;
    }
    for (var h = 0; h < hosts.length; h++) {
      var host = hosts[h];
      var card = null;
      try {
        card = host.closest ? host.closest(CARD_SEL) : null;
      } catch (eCard) {
        card = null;
        for (var c = 0; c < CARD_SELS.length; c++) {
          if (host.closest && host.closest(CARD_SELS[c])) {
            card = host.closest(CARD_SELS[c]);
            break;
          }
        }
      }
      if (card) {
        if (already(card)) continue;
        handled.push(card);
        decorateCard(card, host);
      } else {
        var summary = isSummaryHost(host);
        ensureCta(nearbyCtas(host), host, summary);
        collapseHost(host);
        collapseEmptyAncestors(host);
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
    if (matchesAny(node, PRICE_SELS) || matchesAny(node, CARD_SELS)) return true;
    if (queryAny(node, PRICE_SELS).length || queryAny(node, CARD_SELS).length) return true;
    try {
      if (node.closest && (node.closest(PRICE_SEL) || node.closest(CARD_SEL))) return true;
    } catch (eClosest) {
      for (var i = 0; i < PRICE_SELS.length; i++) {
        try {
          if (node.closest && node.closest(PRICE_SELS[i])) return true;
        } catch (eOne) {}
      }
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
        if (matchesAny(gone, PRICE_SELS) || matchesAny(gone, CARD_SELS)) return true;
        if (queryAny(gone, PRICE_SELS).length || queryAny(gone, CARD_SELS).length) return true;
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
      if (window.queueMicrotask) window.queueMicrotask(flushMutations);
      else flushMutations();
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
