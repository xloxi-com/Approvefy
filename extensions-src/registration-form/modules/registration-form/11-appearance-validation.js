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
      var liquidFormEl = getRegistrationFormElement(liquidContainer);
      if (
        liquidFormEl &&
        configShowsPasswordField(config) &&
        !liquidFormEl.querySelector('input[name="password"]')
      ) {
        await approvefyEnsureFieldsModule();
      }
      insertMissingPasswordField(liquidFormEl, config);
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
