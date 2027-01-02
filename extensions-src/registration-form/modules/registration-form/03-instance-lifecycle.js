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

