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

