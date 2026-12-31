/* Address autocomplete for the existing Address input. Loaded only when enabled. */
(function (global) {
  var STYLE_ID = 'approvefy-address-autocomplete-style';
  var COPY = {
    en: { list: 'Address suggestions', empty: 'No address suggestions', maps: 'Google Maps' },
    fr: { list: 'Suggestions d\'adresse', empty: 'Aucune suggestion d\'adresse', maps: 'Google Maps' },
    de: { list: 'Adressvorschlaege', empty: 'Keine Adressvorschlaege', maps: 'Google Maps' },
    es: { list: 'Sugerencias de direccion', empty: 'No hay sugerencias de direccion', maps: 'Google Maps' },
    it: { list: 'Suggerimenti di indirizzo', empty: 'Nessun suggerimento di indirizzo', maps: 'Google Maps' },
    nl: { list: 'Adressuggesties', empty: 'Geen adressuggesties', maps: 'Google Maps' },
    pl: { list: 'Podpowiedzi adresu', empty: 'Brak podpowiedzi adresu', maps: 'Google Maps' },
    pt: { list: 'Sugestoes de endereco', empty: 'Sem sugestoes de endereco', maps: 'Google Maps' }
  };

  function langOf(opts) {
    var raw = String((opts && opts.language) || document.documentElement.lang || 'en').toLowerCase();
    return COPY[raw.slice(0, 2)] ? raw.slice(0, 2) : 'en';
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = '.approvefy-ac{position:relative;width:100%;min-width:0}.approvefy-ac-list{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:40;margin:0;padding:4px;list-style:none;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 8px 20px -12px rgba(15,23,42,.35);max-height:220px;overflow:auto}.approvefy-ac-item{display:block;width:100%;margin:0;padding:8px 10px;border:0;border-radius:6px;background:transparent;color:#0f172a;font:inherit;font-size:13.5px;line-height:1.35;text-align:left;cursor:pointer}.approvefy-ac-item[aria-selected="true"],.approvefy-ac-item:hover{background:#f1f5f9}.approvefy-ac-sec{display:block;color:#64748b;font-size:12px}.approvefy-ac-attr{padding:6px 10px 4px;color:#64748b;font-size:11px;text-align:right}';
    document.head.appendChild(style);
  }

  function token() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function proxyBase() {
    var fallback = '/apps/customer-approval';
    var raw = '';
    try {
      raw = String(global.__APPROVEFY_APP_PROXY_BASE__ || '').trim();
    } catch (eProxy) {
      raw = '';
    }
    if (!raw) return fallback;
    if (raw.charAt(0) !== '/') raw = '/' + raw;
    if (raw.length > 42 || raw.length < 4) return fallback;
    if (raw.indexOf('//') !== -1 || raw.indexOf('..') !== -1 || raw.indexOf('?') !== -1 || raw.indexOf('#') !== -1) {
      return fallback;
    }
    if (!/^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}$/.test(raw)) return fallback;
    return raw;
  }

  function shopDomain(opts) {
    var fromOpts = opts && opts.shop ? String(opts.shop).trim() : '';
    if (fromOpts) return fromOpts;
    try {
      return String((global.Shopify && global.Shopify.shop) || '').trim();
    } catch (eShop) {
      return '';
    }
  }

  function autocompleteUrl(opts) {
    var shop = shopDomain(opts);
    var path = proxyBase() + '/address-autocomplete';
    return shop ? path + '?shop=' + encodeURIComponent(shop) : path;
  }

  function fieldValue(form, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var el = form.querySelector(selectors[i]);
      if (el && typeof el.value === 'string' && el.value.trim()) return el.value.trim();
    }
    return '';
  }

  function setIfPresent(form, selectors, value) {
    if (!value) return;
    for (var i = 0; i < selectors.length; i++) {
      var el = form.querySelector(selectors[i]);
      if (!el) continue;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  function selectedCountry(form) {
    return fieldValue(form, ['input[name="country"]', 'select[name="country"]', '[data-field-type="country"] input[type="hidden"]']);
  }

  function hasAddress2(form) {
    return Boolean(form.querySelector('input[name="address2"], input[data-field-type="address2"]'));
  }

  function bindInput(input, opts) {
    if (!input || input.getAttribute('data-afy-ac') === '1') return;
    input.setAttribute('data-afy-ac', '1');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');

    var wrap = document.createElement('div');
    wrap.className = 'approvefy-ac';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    var list = document.createElement('ul');
    list.className = 'approvefy-ac-list';
    list.id = 'approvefy-ac-' + Math.random().toString(36).slice(2, 8);
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    wrap.appendChild(list);
    input.setAttribute('aria-controls', list.id);

    var copy = COPY[langOf(opts)];
    list.setAttribute('aria-label', copy.list);

    var session = token();
    var timer = 0;
    var seq = 0;
    var abort = null;
    var active = -1;
    var items = [];

    function close() {
      list.hidden = true;
      list.innerHTML = '';
      input.setAttribute('aria-expanded', 'false');
      active = -1;
      items = [];
    }

    function render(suggestions) {
      items = suggestions || [];
      list.innerHTML = '';
      if (!items.length) {
        close();
        return;
      }
      items.forEach(function (row, idx) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.id = list.id + '-' + idx;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'approvefy-ac-item';
        btn.setAttribute('aria-selected', 'false');
        btn.innerHTML = '';
        btn.appendChild(document.createTextNode(row.label || ''));
        if (row.secondary) {
          var sec = document.createElement('span');
          sec.className = 'approvefy-ac-sec';
          sec.textContent = row.secondary;
          btn.appendChild(sec);
        }
        btn.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        btn.addEventListener('click', function () { choose(idx); });
        li.appendChild(btn);
        list.appendChild(li);
      });
      var attr = document.createElement('li');
      attr.className = 'approvefy-ac-attr';
      attr.textContent = copy.maps;
      list.appendChild(attr);
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }

    function highlight(next) {
      var buttons = list.querySelectorAll('.approvefy-ac-item');
      if (!buttons.length) return;
      active = (next + buttons.length) % buttons.length;
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute('aria-selected', i === active ? 'true' : 'false');
      }
      input.setAttribute('aria-activedescendant', list.id + '-' + active);
    }

    function post(body) {
      if (abort) abort.abort();
      abort = typeof AbortController === 'function' ? new AbortController() : null;
      var timerId = 0;
      if (abort) {
        timerId = setTimeout(function () { abort.abort(); }, 4000);
      }
      return fetch(autocompleteUrl(opts), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: abort ? abort.signal : undefined
      }).then(function (res) { return res.json().catch(function () { return {}; }); }).then(function (data) {
        if (timerId) clearTimeout(timerId);
        return data;
      }, function (err) {
        if (timerId) clearTimeout(timerId);
        throw err;
      });
    }

    function choose(idx) {
      var row = items[idx];
      if (!row) return;
      var form = input.form || input.closest('form');
      close();
      post({
        intent: 'details',
        placeId: row.placeId,
        sessionToken: session,
        country: form ? selectedCountry(form) : '',
        language: langOf(opts)
      }).then(function (data) {
        session = token();
        var address = data && data.address;
        if (!form || !address) {
          if (row.label) input.value = row.label;
          return;
        }
        if (address.address1) input.value = address.address1;
        else if (row.label) input.value = row.label;
        if (hasAddress2(form) && address.address2) {
          setIfPresent(form, ['input[name="address2"]', 'input[data-field-type="address2"]'], address.address2);
        }
        setIfPresent(form, ['input[name="city"]', 'input[data-field-type="city"]'], address.city);
        setIfPresent(form, ['input[name="zipCode"]', 'input[data-field-type="zip_code"]'], address.zip);
        if (address.province) {
          setIfPresent(form, ['input[name="state"]', 'input[data-field-type="state"]', 'select[name="state"]'], address.province);
        }
        if (address.countryCode) {
          setIfPresent(form, ['input[name="country"]', 'select[name="country"]'], address.countryCode);
        }
      }).catch(function () {
        session = token();
      });
    }

    function request() {
      var q = String(input.value || '').trim();
      if (q.length < 3) {
        close();
        return;
      }
      var my = ++seq;
      var form = input.form || input.closest('form');
      post({
        intent: 'suggest',
        input: q,
        sessionToken: session,
        country: form ? selectedCountry(form) : '',
        language: langOf(opts)
      }).then(function (data) {
        if (my !== seq) return;
        render(data && Array.isArray(data.suggestions) ? data.suggestions.slice(0, 5) : []);
      }).catch(function () {
        if (my !== seq) return;
        close();
      });
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(request, 350);
    });
    input.addEventListener('keydown', function (ev) {
      if (list.hidden) return;
      if (ev.key === 'ArrowDown') { ev.preventDefault(); highlight(active + 1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); highlight(active - 1); }
      else if (ev.key === 'Enter' && active >= 0) { ev.preventDefault(); choose(active); }
      else if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    });
    input.addEventListener('blur', function () { setTimeout(close, 120); });
    document.addEventListener('mousedown', function (ev) {
      if (!wrap.contains(ev.target)) close();
    });
  }

  function init(root, opts) {
    var scope = root || document;
    var fields = (opts && opts.fields) || [];
    var enabled = false;
    for (var i = 0; i < fields.length; i++) {
      if (fields[i] && String(fields[i].type || '').toLowerCase() === 'address' && fields[i].addressAutocomplete === true) {
        enabled = true;
        break;
      }
    }
    if (!enabled) return;
    ensureStyle();
    var inputs = scope.querySelectorAll('input[name="address"], input[data-field-type="address"]');
    for (var j = 0; j < inputs.length; j++) bindInput(inputs[j], opts || {});
  }

  global.ApprovefyAddressAutocomplete = { init: init };
})(window);
