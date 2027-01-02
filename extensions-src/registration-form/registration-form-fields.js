/**
 * Lazy-loaded registration field HTML builders.
 * Loaded only when JS must render, upgrade, or reconcile form fields.
 */
(function () {
  window.__approvefyFieldsFactory = function (d) {
    d = d || {};
    var sanitizeCompanyTaxConfig = d.sanitizeCompanyTaxConfig;
    var getConditionalFieldKey = d.getConditionalFieldKey;
    var escapeHtml = d.escapeHtml;
    var translateFieldHelpText = d.translateFieldHelpText;
    var translateLabel = d.translateLabel;
    var translateFieldPlaceholder = d.translateFieldPlaceholder;
    var explicitTrans = d.explicitTrans;
    var translateFieldOption = d.translateFieldOption;
    var getInputType = d.getInputType;
    var getFieldName = d.getFieldName;
    var t = d.t;
    var shopCountryCode = '';
    var buildPhoneNativeSelectHTML = d.buildPhoneNativeSelectHTML;
    var readOptionParts = d.readOptionParts;
    var CHEVRON_SVG_HTML = d.CHEVRON_SVG_HTML;
    var resolveTextFieldPlaceholder = d.resolveTextFieldPlaceholder;
    var getCountryOptionsForAddressField = d.getCountryOptionsForAddressField;
    var pickDefaultCountryForField = d.pickDefaultCountryForField;
    var getLocalizedCountryName = d.getLocalizedCountryName;
    var approvefyFlagSrc = d.approvefyFlagSrc;
    var buildCountryPanelInnerHtml = d.buildCountryPanelInnerHtml;
    var DATE_FORMAT_PLACEHOLDERS = d.DATE_FORMAT_PLACEHOLDERS;
    var buildDatePickerTailHtml = d.buildDatePickerTailHtml;
    var LABEL_TO_KEY = d.LABEL_TO_KEY;
    var getEnabledFormFields = d.getEnabledFormFields;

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
        var defaultPhoneCountry = (field.phoneCountryCode && String(field.phoneCountryCode).trim()) ? field.phoneCountryCode : d.shopCountryCode;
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

    return {
      buildCompanyTaxInformationHTML: buildCompanyTaxInformationHTML,
      buildFieldHTML: buildFieldHTML,
      formHasCtiShowCompany: formHasCtiShowCompany,
      buildFormFieldsHTML: buildFormFieldsHTML
    };
  };
})();
