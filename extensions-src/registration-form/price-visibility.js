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

  var COPY = {
    en: {
      login: 'Log in to see price',
      register: 'Register to see price',
      pending: 'Pending account approval',
      rejected: 'Account not approved',
      b2b: 'B2B access required',
      unavailable: 'Price unavailable',
      view: 'View price',
      viewRegister: 'Register',
      viewPending: 'Pending approval',
      viewRejected: 'Not approved',
      viewB2b: 'B2B access required',
      viewUnavailable: 'Unavailable'
    },
    fr: {
      login: 'Connectez-vous pour voir le prix',
      register: 'Inscrivez-vous pour voir le prix',
      pending: 'En attente d’approbation',
      rejected: 'Compte non approuvé',
      b2b: 'Accès B2B requis',
      unavailable: 'Prix indisponible',
      view: 'Voir le prix',
      viewRegister: 'S’inscrire',
      viewPending: 'En attente',
      viewRejected: 'Non approuvé',
      viewB2b: 'Accès B2B requis',
      viewUnavailable: 'Indisponible'
    },
    de: {
      login: 'Anmelden, um den Preis zu sehen',
      register: 'Registrieren, um den Preis zu sehen',
      pending: 'Kontofreigabe ausstehend',
      rejected: 'Konto nicht genehmigt',
      b2b: 'B2B-Zugang erforderlich',
      unavailable: 'Preis nicht verfügbar',
      view: 'Preis ansehen',
      viewRegister: 'Registrieren',
      viewPending: 'Ausstehend',
      viewRejected: 'Nicht genehmigt',
      viewB2b: 'B2B-Zugang erforderlich',
      viewUnavailable: 'Nicht verfügbar'
    },
    es: {
      login: 'Inicie sesión para ver el precio',
      register: 'Regístrese para ver el precio',
      pending: 'Pendiente de aprobación',
      rejected: 'Cuenta no aprobada',
      b2b: 'Acceso B2B requerido',
      unavailable: 'Precio no disponible',
      view: 'Ver precio',
      viewRegister: 'Registrarse',
      viewPending: 'Pendiente',
      viewRejected: 'No aprobada',
      viewB2b: 'Acceso B2B requerido',
      viewUnavailable: 'No disponible'
    },
    it: {
      login: 'Accedi per vedere il prezzo',
      register: 'Registrati per vedere il prezzo',
      pending: 'In attesa di approvazione',
      rejected: 'Account non approvato',
      b2b: 'Accesso B2B richiesto',
      unavailable: 'Prezzo non disponibile',
      view: 'Vedi prezzo',
      viewRegister: 'Registrati',
      viewPending: 'In attesa',
      viewRejected: 'Non approvato',
      viewB2b: 'Accesso B2B richiesto',
      viewUnavailable: 'Non disponibile'
    },
    nl: {
      login: 'Log in om de prijs te zien',
      register: 'Registreer om de prijs te zien',
      pending: 'In afwachting van goedkeuring',
      rejected: 'Account niet goedgekeurd',
      b2b: 'B2B-toegang vereist',
      unavailable: 'Prijs niet beschikbaar',
      view: 'Prijs bekijken',
      viewRegister: 'Registreren',
      viewPending: 'In behandeling',
      viewRejected: 'Niet goedgekeurd',
      viewB2b: 'B2B-toegang vereist',
      viewUnavailable: 'Niet beschikbaar'
    },
    pl: {
      login: 'Zaloguj się, aby zobaczyć cenę',
      register: 'Zarejestruj się, aby zobaczyć cenę',
      pending: 'Oczekiwanie na zatwierdzenie',
      rejected: 'Konto niezatwierdzone',
      b2b: 'Wymagany dostęp B2B',
      unavailable: 'Cena niedostępna',
      view: 'Zobacz cenę',
      viewRegister: 'Zarejestruj się',
      viewPending: 'Oczekuje',
      viewRejected: 'Niezatwierdzone',
      viewB2b: 'Wymagany dostęp B2B',
      viewUnavailable: 'Niedostępna'
    },
    pt: {
      login: 'Inicie sessão para ver o preço',
      register: 'Registe-se para ver o preço',
      pending: 'A aguardar aprovação',
      rejected: 'Conta não aprovada',
      b2b: 'Acesso B2B necessário',
      unavailable: 'Preço indisponível',
      view: 'Ver preço',
      viewRegister: 'Registar',
      viewPending: 'Em espera',
      viewRejected: 'Não aprovada',
      viewB2b: 'Acesso B2B necessário',
      viewUnavailable: 'Indisponível'
    }
  };

  var BUILTIN = {
    login: ['Log in to see price', 'Login to see price'],
    register: ['Register to see price'],
    pending: [
      'Pending account approval',
      'Your registration is pending approval. Prices will appear after your account is approved.'
    ],
    rejected: ['Account not approved', 'Access restricted'],
    b2b: ['B2B access required'],
    unavailable: ['Price unavailable', 'Access restricted']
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
        '.compare-at-price',
        '.xfc-price',
        '.xcg-price'
      ],
      card: [
        'product-card',
        '.product-card',
        '.resource-card',
        'product-component',
        'product-card-link',
        '.cart-items__table-row',
        '.xfc-card'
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
        '.compare-at-price',
        '.xfc-price',
        '.xcg-price'
      ],
      card: [
        'product-card',
        '.product-card',
        '.resource-card',
        '.card-wrapper',
        '.cart-item',
        '.cart-items__table-row',
        '.xfc-card'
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
    try {
      if (!theme && window.Shopify && window.Shopify.theme) {
        theme = String(window.Shopify.theme.schema_name || window.Shopify.theme.name || '').toLowerCase();
      }
    } catch (eTheme) {
      theme = theme;
    }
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

  function localeRoot() {
    var root = '';
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        root = String(window.Shopify.routes.root || '');
      }
    } catch (eRoot) {
      root = '';
    }
    if (!root || root === '/') {
      var path = String((cfg && cfg.returnPath) || '');
      var match = /^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i.exec(path);
      root = match ? '/' + match[1] : '';
    }
    root = String(root || '').replace(/\/+$/, '');
    if (!root || root === '/' || root.indexOf('//') !== -1 || root.charAt(0) !== '/') return '';
    return root.toLowerCase();
  }

  function withLocale(path) {
    var p = String(path || '/');
    var root = localeRoot();
    if (!root) return p;
    if (p === root || p.indexOf(root + '/') === 0 || p.indexOf(root + '?') === 0) return p;
    return root + p;
  }

  function withQuery(dest, extras) {
    var d = String(dest || '').trim();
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
    var skip = extras && extras.tab ? true : false;
    for (i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (skip && (part === 'tab' || part.indexOf('tab=') === 0)) continue;
      kept.push(part);
    }
    if (extras && extras.tab) kept.push('tab=' + encodeURIComponent(extras.tab));
    var joined = kept.join('&');
    if (extras && extras.returnTo && kept.join('&').indexOf('return_to=') === -1 && kept.join('&').indexOf('return_url=') === -1) {
      kept.push('return_to=' + encodeURIComponent(safePath(extras.returnTo)));
    }
    return withLocale(path) + (kept.length ? '?' + kept.join('&') : '') + hash;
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

  function pack() {
    return COPY[localeCode()] || COPY.en;
  }

  function builtinCopy(kind, value) {
    var text = String(value || '').trim();
    var list = BUILTIN[kind] || [];
    if (!text) return true;
    for (var i = 0; i < list.length; i++) if (text === list[i]) return true;
    return false;
  }

  function messageFor(kind, summary) {
    var loc = pack();
    var cfgKey =
      kind === 'register'
        ? cfg.registerText
        : kind === 'pending'
          ? cfg.pendingMessage
          : kind === 'rejected' || kind === 'restricted'
            ? cfg.rejectedMessage || cfg.restrictedMessage
            : kind === 'b2b'
              ? cfg.b2bMessage
              : kind === 'unavailable'
                ? cfg.unavailableMessage
                : cfg.loginText;
    if (!builtinCopy(kind === 'restricted' ? 'rejected' : kind, cfgKey)) return String(cfgKey).trim();
    if (summary) {
      if (kind === 'register') return loc.viewRegister;
      if (kind === 'pending') return loc.viewPending;
      if (kind === 'rejected' || kind === 'restricted') return loc.viewRejected;
      if (kind === 'b2b') return loc.viewB2b;
      if (kind === 'unavailable') return loc.viewUnavailable;
      return loc.view;
    }
    if (kind === 'register') return loc.register;
    if (kind === 'pending') return loc.pending;
    if (kind === 'rejected' || kind === 'restricted') return loc.rejected;
    if (kind === 'b2b') return loc.b2b;
    if (kind === 'unavailable') return loc.unavailable;
    return loc.login;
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
    var prev = host && host.previousElementSibling;
    while (prev && isCta(prev)) {
      found.push(prev);
      prev = prev.previousElementSibling;
    }
    var inner = host ? listCtas(host) : [];
    for (var i = 0; i < inner.length; i++) found.push(inner[i]);
    return found;
  }

  function removeNode(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function isSummaryHost(el) {
    return matchesAny(el, SUMMARY_SEL);
  }

  function onlyPriceContent(el) {
    if (!el || !el.childNodes) return false;
    if (matchesAny(el, CARD_SELS)) return false;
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
      if (matchesAny(node, CARD_SELS)) return false;
      if (isCta(node) || classHas(node, 'approvefy-pv-off') || isPriceHost(node) || onlyPriceContent(node)) {
        saw = true;
        continue;
      }
      return false;
    }
    return saw;
  }

  function visibleInsertPoint(anchor) {
    var point = anchor;
    var parent = anchor && anchor.parentNode;
    var hops = 0;
    while (parent && parent.nodeType === 1 && hops < 4) {
      if (parent === document.body || parent === document.documentElement) break;
      if (matchesAny(parent, CARD_SELS) || hostHasControls(parent)) break;
      if (classHas(parent, 'xm-price-row') || classHas(parent, 'price-row')) break;
      if (!onlyPriceContent(parent)) break;
      point = parent;
      parent = parent.parentNode;
      hops += 1;
    }
    return point;
  }

  function ctaNode(summary) {
    var kind = cfg.cta || 'unavailable';
    if (kind === 'none' || kind === 'hidden') return null;
    var text = messageFor(kind, summary);
    var statusOnly = kind === 'b2b' || kind === 'unavailable';
    var statusLink = kind === 'pending' || kind === 'rejected' || kind === 'restricted';
    var kindClass =
      kind === 'register'
        ? 'register'
        : kind === 'pending'
          ? 'pending'
          : kind === 'rejected' || kind === 'restricted'
            ? 'rejected'
            : kind === 'b2b'
              ? 'b2b'
              : kind === 'unavailable'
                ? 'unavailable'
                : 'login';
    if (statusOnly) {
      var span = document.createElement('span');
      span.className = 'approvefy-price-cta approvefy-price-cta--' + kindClass;
      if (summary) span.className += ' approvefy-price-cta--summary';
      span.setAttribute('role', 'status');
      span.textContent = text;
      return span;
    }
    var a = document.createElement('a');
    a.className =
      (summary ? 'approvefy-price-cta approvefy-price-cta--summary' : 'approvefy-price-cta') +
      ' approvefy-price-cta--' +
      kindClass;
    if (statusLink) {
      a.href = withQuery(cfg.registerUrl || '/pages/customer-registration', {
        returnTo: cfg.returnPath || ''
      });
    } else if (kind === 'register') {
      a.href = withQuery(cfg.registerUrl || '/pages/customer-registration', {
        tab: 'register',
        returnTo: cfg.returnPath || ''
      });
    } else {
      a.href = withQuery(cfg.registerUrl || '/pages/customer-registration', {
        tab: 'login',
        returnTo: cfg.returnPath || ''
      });
    }
    a.textContent = text;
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
    if (desired.getAttribute && desired.getAttribute('role')) {
      keep.setAttribute('role', desired.getAttribute('role'));
    }
    if (desired.tagName === 'A') {
      var href = desired.getAttribute('href');
      if (keep.getAttribute('href') !== href) keep.setAttribute('href', href);
    }
    return keep;
  }

  function ensureCta(existing, anchor, summary) {
    var desired = ctaNode(summary);
    var keep = existing.length ? existing[0] : null;
    for (var i = 1; i < existing.length; i++) removeNode(existing[i]);
    if (!desired) {
      removeNode(keep);
      return null;
    }
    var point = visibleInsertPoint(anchor);
    if (keep) {
      keep = syncCta(keep, desired) || keep;
      if (point && point.parentNode) {
        var alreadyPlaced = keep.parentNode === point.parentNode;
        if (alreadyPlaced) {
          var sib = keep.nextSibling;
          while (sib && sib.nodeType === 3) sib = sib.nextSibling;
          alreadyPlaced = sib === point;
        }
        if (!alreadyPlaced) point.parentNode.insertBefore(keep, point);
      }
      return keep;
    }
    if (point && point.parentNode) point.parentNode.insertBefore(desired, point);
    return desired;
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
      if (isCta(node)) return false;
      if (classHas(node, 'approvefy-pv-off') || isPriceHost(node)) {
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
        var hasCard = false;
        try {
          hasCard = !!(p.querySelector && CARD_SEL && p.querySelector(CARD_SEL));
        } catch (eCard) {
          hasCard = false;
        }
        if (!hasCard && p !== document.body && p !== document.documentElement) {
          addClass(p, 'approvefy-pv-summary-row');
        }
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
    if (document.querySelector && document.querySelector('link[href*="price-visibility.css"]')) return;
    var style = document.createElement('style');
    style.setAttribute('id', 'approvefy-pv-summary-css');
    style.textContent =
      'html.approvefy-pv-restrict .approvefy-price-cta{display:inline-flex!important;align-items:center;margin:.15em 0;font:inherit;font-weight:600;line-height:inherit}' +
      'html.approvefy-pv-restrict a.approvefy-price-cta--login,html.approvefy-pv-restrict a.approvefy-price-cta--register{color:var(--color-link,#2B3791)!important;text-decoration:underline!important}' +
      'html.approvefy-pv-restrict .approvefy-price-cta--pending{color:#A66B08!important;text-decoration:none!important;font-weight:600}' +
      'html.approvefy-pv-restrict .approvefy-price-cta--rejected{color:#B42318!important;text-decoration:none!important;font-weight:600}' +
      'html.approvefy-pv-restrict .approvefy-price-cta--b2b,html.approvefy-pv-restrict .approvefy-price-cta--unavailable{text-decoration:none}' +
      'html.approvefy-pv-restrict a.approvefy-price-cta:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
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
    var placed = ensureCta(listCtas(card).concat(nearbyCtas(visibleInsertPoint(anchor))), anchor, summary);
    for (var i = 0; i < cardHosts.length; i++) {
      if (placed) addClass(cardHosts[i], 'approvefy-pv-replaced');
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
        var point = visibleInsertPoint(host);
        var placed = ensureCta(nearbyCtas(point).concat(nearbyCtas(host)), host, summary);
        if (placed) addClass(host, 'approvefy-pv-replaced');
        collapseHost(host);
        collapseEmptyAncestors(host);
      }
    }
  }

  function run() {
    decorate(document);
    try {
      document.documentElement.classList.add('approvefy-pv-hydrated');
    } catch (eHydrated) {
      /* Hydration class is progressive enhancement after CTA insertion. */
    }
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

  run();
  if (document.readyState === 'loading') {
    document.addEventListener('readystatechange', function onReady() {
      if (document.readyState === 'loading') return;
      document.removeEventListener('readystatechange', onReady);
      run();
    });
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
