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

  var HOST_SELS = [
    '.price',
    'product-price',
    '.product-price',
    '.price-list',
    '[data-product-price]',
    '[data-price]',
    '.cart-item__price-wrapper',
    '.cart-item__price',
    '.cart-items__price',
    '.predictive-search__item-price',
    '.totals__total-value',
    '.totals__subtotal-value',
    '.cart__total-value',
    '.cart-totals__total-value',
    '.ProductItem__Price',
    '.ProductMeta__Price',
    '.grid-product__price',
    '.product__price',
    '.product-item__price',
    '.xfc-price',
    '.xcg-price',
    '.xfc-unit-price',
    '.xcp-unit-price'
  ];
  var CARD_SELS_BUILTIN = [
    'product-card',
    '.product-card',
    '.resource-card',
    'product-component',
    'product-card-link',
    '.card-wrapper',
    '.product-card-wrapper',
    '.cart-item',
    '.cart-items__table-row',
    '.predictive-search__item',
    '.predictive-search__list-item',
    '.product-item',
    '.grid-product',
    '.ProductItem',
    '.xfc-card'
  ];

  var SUMMARY_SEL = [
    '.totals__total-value',
    '.totals__subtotal-value',
    '.cart__total-value',
    '.cart-totals__total-value'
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

  var PRICE_SELS = HOST_SELS.concat(splitSelectors(cfg.customPriceSelectors));
  var CARD_SELS = CARD_SELS_BUILTIN.concat(splitSelectors(cfg.customCardSelectors));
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
    if (extras && extras.returnTo && kept.join('&').indexOf('return_to=') === -1 && kept.join('&').indexOf('return_url=') === -1) {
      kept.push('return_to=' + encodeURIComponent(safePath(extras.returnTo)));
    }
    return withLocale(path) + (kept.length ? '?' + kept.join('&') : '') + hash;
  }

  function localeCode() {
    var lang = '';
    try {
      var pathMatch = String(window.location.pathname || '').match(/^\/([a-z]{2})(?:-[a-z]{2})?(?=\/|$)/i);
      if (pathMatch) lang = pathMatch[1];
    } catch (ePath) { lang = ''; }
    if (!lang) {
      try {
        var sl = window.Shopify && window.Shopify.locale;
        lang = String(typeof sl === 'string' ? sl : (sl && (sl.iso_code || sl.isoCode || sl.language)) || '');
      } catch (eSl) { lang = ''; }
    }
    if (!lang) {
      try {
        lang = String((document.documentElement && document.documentElement.lang) || cfg.locale || 'en');
      } catch (eLang) {
        lang = 'en';
      }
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
    if (summary) {
      if (kind === 'register') return loc.viewRegister;
      if (kind === 'pending') return loc.viewPending;
      if (kind === 'rejected' || kind === 'restricted') return loc.viewRejected;
      if (kind === 'b2b') return loc.viewB2b;
      if (kind === 'unavailable') return loc.viewUnavailable;
      return loc.view;
    }
    if (!builtinCopy(kind === 'restricted' ? 'rejected' : kind, cfgKey)) return String(cfgKey).trim();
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
    if (!el || !selectors || !selectors.length) return false;
    try {
      if (el.matches) return el.matches(selectors.join(','));
    } catch (eJoin) {
      /* Fall back to per-selector matching when a joined list is invalid. */
    }
    for (var i = 0; i < selectors.length; i++) {
      if (matchesOne(el, selectors[i])) return true;
    }
    return false;
  }

  function queryAny(scope, selectors) {
    var out = [];
    var i;
    var j;
    var found;
    if (!scope || !scope.querySelectorAll) return out;
    if (selectors && selectors.length) {
      try {
        found = scope.querySelectorAll(selectors.join(','));
        for (j = 0; j < found.length; j++) out.push(found[j]);
        return out;
      } catch (eJoin) {
        /* Fall back to per-selector queries when a joined list is invalid. */
      }
    }
    for (i = 0; i < selectors.length; i++) {
      try {
        found = scope.querySelectorAll(selectors[i]);
      } catch (eQuery) {
        continue;
      }
      for (j = 0; j < found.length; j++) {
        if (out.indexOf(found[j]) === -1) out.push(found[j]);
      }
    }
    return out;
  }

  function isOwnMutationNode(node) {
    if (!node) return false;
    if (node.nodeType === 3) return true;
    if (node.nodeType !== 1) return true;
    if (isCta(node)) return true;
    if (classHas(node, 'approvefy-bin-guard-cover')) return true;
    if (node.id === 'approvefy-pv-summary-css' || node.id === 'approvefy-bin-guard-style') return true;
    return false;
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

  function hostHasCta(el) {
    if (!el || !el.querySelector) return false;
    try {
      return !!el.querySelector('.approvefy-price-cta');
    } catch (eCta) {
      return false;
    }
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
    if (!anchor || !anchor.appendChild) {
      removeNode(keep);
      return null;
    }
    if (keep) {
      keep = syncCta(keep, desired) || keep;
      if (keep.parentNode !== anchor) anchor.appendChild(keep);
      return keep;
    }
    anchor.appendChild(desired);
    return desired;
  }

  function collapseHost(host) {
    if (!host || hostHasControls(host) || isCta(host) || hostHasCta(host)) return;
    addClass(host, 'approvefy-pv-off');
  }

  function onlyResidue(el) {
    if (!el || !el.childNodes) return false;
    if (hostHasCta(el)) return false;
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
      if (hostHasCta(p) || !onlyResidue(p)) break;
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
      'html.approvefy-pv-restrict .approvefy-price-cta{display:inline-flex!important;align-items:center;box-sizing:border-box;margin:0;padding:0;border:0;font-family:inherit;font-size:.875rem;font-weight:600;line-height:1.4}' +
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
    var placed = ensureCta(listCtas(card).concat(nearbyCtas(anchor)), anchor, summary);
    for (var i = 0; i < cardHosts.length; i++) {
      if (placed) addClass(cardHosts[i], 'approvefy-pv-replaced');
      if (cardHosts[i] !== anchor) continue;
      collapseHost(cardHosts[i]);
      collapseEmptyAncestors(cardHosts[i]);
    }
  }

  function scopeAlreadyProtected(scope) {
    if (!scope || scope === document || !scope.querySelectorAll) return false;
    var hosts = collectHosts(scope);
    if (!hosts.length) return false;
    for (var i = 0; i < hosts.length; i++) {
      if (!classHas(hosts[i], 'approvefy-pv-replaced') && !hostHasCta(hosts[i])) return false;
    }
    return true;
  }

  function decorate(root) {
    var scope = root && root.querySelectorAll ? root : document;
    if (scopeAlreadyProtected(scope)) return;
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
        if (hostHasCta(card) && classHas(host, 'approvefy-pv-replaced')) continue;
        decorateCard(card, host);
      } else {
        if (nearbyCtas(host).length && classHas(host, 'approvefy-pv-replaced')) continue;
        var summary = isSummaryHost(host);
        var placed = ensureCta(nearbyCtas(host), host, summary);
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
    if (isOwnMutationNode(node) || isCta(node)) return false;
    if (matchesAny(node, PRICE_SELS) || matchesAny(node, CARD_SELS)) return true;
    try {
      if (node.closest && (node.closest(CARD_SEL) || node.closest(PRICE_SEL))) return true;
    } catch (eClosest) {
      for (var i = 0; i < CARD_SELS.length; i++) {
        try {
          if (node.closest && node.closest(CARD_SELS[i])) return true;
        } catch (eCard) {}
      }
    }
    if (node.childNodes && node.childNodes.length) {
      try {
        if (node.getElementsByClassName) {
          if (node.getElementsByClassName('price').length) return true;
          if (node.getElementsByClassName('product-price').length) return true;
          if (node.getElementsByClassName('card-wrapper').length) return true;
        }
        if (node.getElementsByTagName) {
          if (node.getElementsByTagName('product-price').length) return true;
          if (node.getElementsByTagName('product-card').length) return true;
        }
      } catch (eCheap) {
        return true;
      }
      if (queryAny(node, PRICE_SELS).length || queryAny(node, CARD_SELS).length) return true;
    }
    return false;
  }

  function mutationTargetTouchesPrices(rec) {
    if (!rec) return false;
    if (rec.type === 'characterData') return nodeTouchesPrices(rec.target);
    if (rec.type === 'attributes') {
      var attr = String(rec.attributeName || '');
      if (
        attr &&
        attr !== 'class' &&
        attr !== 'id' &&
        attr !== 'hidden' &&
        attr !== 'data-price' &&
        attr !== 'data-product-price' &&
        attr.indexOf('data-price') !== 0
      ) {
        return false;
      }
      return nodeTouchesPrices(rec.target);
    }
    return false;
  }

  function mutationsNeedDecorate(records) {
    if (!records || !records.length) return true;
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (!rec) continue;
      if (rec.type === 'attributes' || rec.type === 'characterData') {
        if (mutationTargetTouchesPrices(rec)) return true;
        continue;
      }
      if (rec.type !== 'childList') continue;
      var added = rec.addedNodes || [];
      for (var a = 0; a < added.length; a++) {
        if (isOwnMutationNode(added[a])) continue;
        if (nodeTouchesPrices(added[a])) return true;
      }
      var removed = rec.removedNodes || [];
      for (var r = 0; r < removed.length; r++) {
        var gone = removed[r];
        if (!gone || gone.nodeType !== 1 || isOwnMutationNode(gone) || isCta(gone)) continue;
        if (matchesAny(gone, PRICE_SELS) || matchesAny(gone, CARD_SELS)) return true;
        if (queryAny(gone, PRICE_SELS).length || queryAny(gone, CARD_SELS).length) return true;
      }
    }
    return false;
  }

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
  document.addEventListener('variant:change', function (event) {
    var target = event && event.target;
    var scope = document;
    try {
      if (target && target.closest) scope = target.closest(CARD_SEL) || target;
    } catch (eVariant) {
      scope = target || document;
    }
    decorate(scope || document);
  });
  function decorateCartOrDocument() {
    var cartRoot = null;
    try {
      cartRoot = document.querySelector(
        'cart-drawer, #CartDrawer, #cart-drawer, .cart-drawer, cart-items, form[action="/cart"], form[action$="/cart"]'
      );
    } catch (eCart) {
      cartRoot = null;
    }
    if (cartRoot) decorate(cartRoot);
    else run();
  }
  document.addEventListener('cart:updated', decorateCartOrDocument);
  document.addEventListener('cart:refresh', decorateCartOrDocument);
  document.addEventListener('cart:update', decorateCartOrDocument);

  var observer = null;
  var scheduled = false;
  var pendingRecords = [];

  function flushMutations() {
    scheduled = false;
    var records = pendingRecords;
    pendingRecords = [];
    if (!mutationsNeedDecorate(records)) return;
    var scoped = false;
    var handledScopes = [];
    function alreadyScoped(scope) {
      for (var s = 0; s < handledScopes.length; s++) if (handledScopes[s] === scope) return true;
      return false;
    }
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var nodes = [];
      if (rec && (rec.type === 'attributes' || rec.type === 'characterData')) {
        nodes.push(rec.target && rec.target.nodeType === 3 ? rec.target.parentNode : rec.target);
      } else {
        var added = (rec && rec.addedNodes) || [];
        for (var a = 0; a < added.length; a++) nodes.push(added[a]);
      }
      for (var a2 = 0; a2 < nodes.length; a2++) {
        var node = nodes[a2];
        if (!node || node.nodeType !== 1 || isOwnMutationNode(node) || isCta(node)) continue;
        if (!nodeTouchesPrices(node)) continue;
        var scope = node;
        try {
          if (!isPriceHost(node) && node.closest) {
            scope = node.closest(CARD_SEL) || node.closest(PRICE_SEL) || node;
          }
        } catch (eScope) {
          scope = node;
        }
        if (alreadyScoped(scope)) continue;
        handledScopes.push(scope);
        decorate(scope);
        scoped = true;
      }
    }
    if (!scoped) run();
  }

  function startObserver() {
    if (!window.MutationObserver || observer) return;
    observer = new MutationObserver(function (records) {
      if (records && records.length) {
        for (var i = 0; i < records.length; i++) pendingRecords.push(records[i]);
        if (pendingRecords.length > 250) {
          pendingRecords = [{ type: 'childList', addedNodes: [document.documentElement], removedNodes: [] }];
        }
      }
      if (scheduled) return;
      scheduled = true;
      if (window.requestAnimationFrame) window.requestAnimationFrame(flushMutations);
      else if (window.queueMicrotask) window.queueMicrotask(flushMutations);
      else flushMutations();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'id', 'hidden', 'data-price', 'data-product-price'],
      characterData: true,
    });
  }

  function teardown() {
    if (observer) observer.disconnect();
    observer = null;
    scheduled = false;
    pendingRecords = [];
  }

  // The existing signed config/guard request can correct an older Liquid status.
  // Never reveal a price or alter native checkout eligibility from this event.
  function reconcileCustomerMessage(event) {
    var previous = cfg.cta;
    if (['register', 'pending', 'rejected', 'unavailable'].indexOf(previous) === -1) return;
    var state = event && event.detail && event.detail.state;
    var next = 'unavailable';
    if (state === 'authenticated_unregistered') next = 'register';
    else if (state === 'registration_pending' || state === 'manual_review_required' || state === 'approval_processing' || state === 'revocation_incomplete') next = 'pending';
    else if (state === 'rejected') next = 'rejected';
    else if (state === 'approved_wholesale' || state === 'approved_b2b_verified') return; // Fresh Liquid required to show native prices.
    if (next === previous) return;
    cfg.cta = next;
    var root = document.documentElement;
    root.classList.remove('approvefy-pv-cta-' + previous);
    root.classList.add('approvefy-pv-cta-' + next);
    root.style.setProperty('--approvefy-pv-copy', JSON.stringify(messageFor(next, false)), 'important');
    root.style.setProperty('--approvefy-pv-summary', JSON.stringify(messageFor(next, true)), 'important');
    var existing = [];
    try {
      if (document.querySelectorAll) existing = document.querySelectorAll('.approvefy-price-cta');
    } catch (eExisting) {
      existing = [];
    }
    for (var c = 0; c < existing.length; c++) {
      var keep = existing[c];
      var desired = ctaNode(classHas(keep, 'approvefy-price-cta--summary'));
      if (desired) syncCta(keep, desired);
    }
    run();
  }
  document.addEventListener('approvefy:customer-experience', reconcileCustomerMessage);

  startObserver();
  run();
  window.addEventListener('pagehide', teardown);
  window.addEventListener('pageshow', function (event) {
    var restore = !observer || (event && event.persisted);
    startObserver();
    if (restore) run();
  });
})();

