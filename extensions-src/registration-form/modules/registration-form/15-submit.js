    const submitBtn =
      form.querySelector('[data-approvefy-submit]') ||
      form.querySelector('button.custom-submit-btn, button[id^="custom-submit-btn"]') ||
      document.getElementById('custom-submit-btn');
    const btnText =
      (submitBtn && submitBtn.querySelector('.approvefy-btn-text, #btn-text, [id^="btn-text"]')) ||
      form.querySelector('.approvefy-btn-text, #btn-text') ||
      document.getElementById('btn-text');
    const btnLoading =
      (submitBtn && submitBtn.querySelector('.approvefy-btn-loading, #btn-loading, [id^="btn-loading"]')) ||
      form.querySelector('.approvefy-btn-loading, #btn-loading') ||
      document.getElementById('btn-loading');
    const messageDiv =
      form.querySelector('[data-approvefy-form-message]') ||
      form.querySelector('.approvefy-form-footer-message, [id^="custom-message"]') ||
      document.getElementById('custom-message');

    // Optional consented analytics — never blocks field enhancements or submit.
    try {
      initApprovefyAnalyticsTracking(form, config);
    } catch (eAnalyticsInit) {
      void eAnalyticsInit;
    }
    
    if (form.getAttribute('data-approvefy-submit-bound') === '1') {
      return;
    }
    form.setAttribute('data-approvefy-submit-bound', '1');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form._approvefySubmitInFlight) return;

      if (isShopifyDesignMode()) {
        showMessage(
          'Theme editor preview only. Save the theme, then test registration on your live storefront.',
          'warning'
        );
        return;
      }

      if (config && config.registrationClosed) {
        var limitMsg =
          (typeof config.registrationClosedMessage === 'string' && config.registrationClosedMessage.trim()) ||
          PLAN_LIMIT_DEFAULT_MSG;
        showMessage(limitMsg, 'warning');
        return;
      }

      hideGlobalFormMessage();
      clearAllInlineFieldErrors(form);

      var requiredMsg = tOr('fieldRequired', 'This field is required.');
      form.querySelectorAll('.custom-phone-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      if (!validateScopeRequiredInputs(form, requiredMsg)) return;

      var emailInputForValidation = form.querySelector('input[name="email"]');
      var emailWrap = emailInputForValidation ? emailInputForValidation.closest('.custom-form-field') : null;
      var emailErrEl = emailWrap ? emailWrap.querySelector('.custom-field-error') : null;
      var emailValueForValidation = emailInputForValidation ? (emailInputForValidation.value || '') : '';
      if (!emailInputForValidation) {
        var hiddenEmailInput = form.querySelector('input[type="hidden"][name="email"]');
        emailValueForValidation = hiddenEmailInput ? (hiddenEmailInput.value || '') : '';
      }
      if (emailValueForValidation && !isApprovefyValidEmailSyntax(emailValueForValidation)) {
        var invalidEmailMsg = tOr('invalidEmailFormat', 'Please enter a valid email address.');
        if (emailErrEl) {
          emailErrEl.textContent = invalidEmailMsg;
          emailErrEl.style.display = 'block';
        } else {
          showMessage(invalidEmailMsg, 'error');
        }
        if (emailInputForValidation) emailInputForValidation.focus();
        return;
      }

      if (approvefyHasBlockingUploads()) {
        showMessage(tOr('uploadIncompleteBlock', 'Please wait for file uploads to finish before submitting.'), 'error');
        return;
      }

      var fileZones = form.querySelectorAll('.custom-file-upload-zone');
      var fileError = false;
      fileZones.forEach(function(zone) {
        if (zone.getAttribute('data-approvefy-cond-skip') === '1') return;
        var fieldName = zone.getAttribute('data-field-name');
        var isRequired = zone.getAttribute('data-required') === 'true';
        var errorDiv = document.getElementById(zone.id + '-error');
        var value = fileDataMap[fieldName];
        var isEmpty = approvefyFileFieldValueEmpty(value);
        if (isRequired && isEmpty) {
          if (errorDiv) { errorDiv.textContent = tOr('fileRequired', 'This file is required.'); errorDiv.style.display = 'block'; }
          fileError = true;
        }
      });
      if (fileError) return;

      var dateFormatInputsCheck = form.querySelectorAll('input[data-date-format]');
      for (var di = 0; di < dateFormatInputsCheck.length; di++) {
        var dateInp = dateFormatInputsCheck[di];
        if (isCondSkippedEl(dateInp)) continue;
        var rawVal = (dateInp.value && dateInp.value.trim()) || '';
        if (rawVal && !parseDateByFormat(rawVal, dateInp.getAttribute('data-date-format'))) {
          var dateErrMsg = tOr('invalidDateFormat', 'Please enter the date in the correct format.');
          if (!displayInlineFieldError(dateInp, dateErrMsg)) showMessage(dateErrMsg, 'error');
          return;
        }
      }

      if (showTextFormatErrorNearField(form, config && config.fields, null)) return;
      if (showAdvancedValidationErrorNearField(form, config && config.fields, null)) return;

      form.querySelectorAll('.custom-checkbox-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      if (!validateScopeCheckboxGroups(form)) return;

      var zipInput = form.querySelector('input[name="zipCode"]');
      if (zipInput && !isCondSkippedEl(zipInput)) {
        var rawZip = (zipInput.value && zipInput.value.trim()) || '';
        if (rawZip) {
          var countryCode = readSelectedCountryCode(form) || String(shopCountryCode || '').toUpperCase();
          var zipErrMsg = '';
          if (countryCode === 'LK' && rawZip.replace(/\D/g, '').length !== 5) zipErrMsg = 'Postal code must be 5 digits.';
          else if (countryCode === 'US' && !/^\d{5}(-\d{4})?$/.test(rawZip)) zipErrMsg = 'Enter a valid US ZIP code (e.g. 90210).';
          else if (countryCode === 'CA' && !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i.test(rawZip)) zipErrMsg = 'Enter a valid Canadian postal code.';
          else if (countryCode === 'IE' && !/^(?:[AC-FHKNPRTV-Y]\d{2}|D6W)[ -]?[0-9AC-FHKNPRTV-Y]{4}$/i.test(rawZip)) zipErrMsg = 'Enter a valid Irish Eircode (e.g. D02 X285).';
          else if (/^(FR|RE|DE|IT|ES)$/.test(countryCode) && !/^\d{5}$/.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (/^(AU|NZ|AT|BE|CH)$/.test(countryCode) && !/^\d{4}$/.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (countryCode === 'NL' && !/^\d{4}\s?[A-Z]{2}$/i.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (countryCode === 'GB' && !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(rawZip)) zipErrMsg = t('invalidPostalCode');
          else if (!advMatchFormat(rawZip, 'postal_code')) zipErrMsg = 'Enter a valid postal code.';
          if (zipErrMsg) {
            if (!displayInlineFieldError(zipInput, zipErrMsg)) showMessage(zipErrMsg, 'error');
            return;
          }
        }
      }

      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (phoneInput && !isCondSkippedEl(phoneInput)) {
        var phoneFmtErr = validatePhoneInputRequired(phoneInput, phoneInput.hasAttribute('required'));
        if (phoneFmtErr) { showPhoneValidationError(phoneInput, phoneFmtErr); return; }
        if (phoneInput.getAttribute('data-phone-taken') === 'true') {
          var phWrap = phoneInput.closest('.custom-form-field');
          var phoneErr = document.getElementById('phone-field-error') || (phWrap && phWrap.querySelector('.custom-phone-error'));
          var phoneMsg = t('phoneAlreadyRegistered');
          if (phoneErr) { phoneErr.style.display = 'block'; phoneErr.textContent = (phoneMsg && phoneMsg !== 'phoneAlreadyRegistered') ? phoneMsg : 'This phone number is already registered. Please use a different number.'; }
          phoneInput.focus();
          return;
        }
      }
      
      if (form._approvefySubmitInFlight) return;
      form._approvefySubmitInFlight = true;
      submitBtn.disabled = true;
      btnText.style.display = 'none';
      btnLoading.style.display = 'inline-flex';

      var registrationSucceeded = false;

      try {
        const formData = new FormData(form);

        // Disabled fields are omitted from FormData; always send locked logged-in account email.
        var hiddenLockedEmail = form.querySelector(
          'input[type="hidden"][name="email"][data-email-locked-hidden="true"]'
        );
        var lockedEmailDisplay = form.querySelector('input[data-email-locked="true"]');
        var emailForSubmit =
          (hiddenLockedEmail && String(hiddenLockedEmail.value || '').trim()) ||
          (lockedEmailDisplay && String(lockedEmailDisplay.value || '').trim()) ||
          (typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '');
        if (emailForSubmit) {
          formData.set('email', emailForSubmit);
        }

        var dateFormatInputs = form.querySelectorAll('input[data-date-format]');
        dateFormatInputs.forEach(function(inp) {
          var formatKey = inp.getAttribute('data-date-format');
          var raw = (inp.value && inp.value.trim()) || '';
          if (raw) {
            var normalized = parseDateByFormat(raw, formatKey);
            if (normalized) formData.set(inp.name, normalized);
          }
        });

        if (phoneInput) {
          var composedPhone = getFullPhoneValue();
          if (composedPhone) formData.set('phone', composedPhone);
        }
        formData.delete('phoneCountryCode');
        formData.delete('phoneCountryIso');

        for (var fk in fileDataMap) {
          if (!Object.prototype.hasOwnProperty.call(fileDataMap, fk)) continue;
          var skipZone = form.querySelector(
            '.custom-file-upload-zone[data-field-name="' + fk.replace(/"/g, '') + '"][data-approvefy-cond-skip="1"]',
          );
          if (skipZone) continue;
          formData.append(fk, JSON.stringify(approvefySerializeFileFieldValue(fileDataMap[fk])));
        }

        formData.delete('');
        var keysToRemove = [];
        for (var pair of formData.entries()) {
          if (pair[1] instanceof File) keysToRemove.push(pair[0]);
        }
        keysToRemove.forEach(function(k) { formData.delete(k); });

        if (cfg.customerLoggedIn && cfg.shopifyLoggedInCustomerId != null && String(cfg.shopifyLoggedInCustomerId) !== '') {
          var cidSubmit = String(cfg.shopifyLoggedInCustomerId);
          if (!formData.get('loggedInShopifyCustomerId')) {
            formData.set('loggedInShopifyCustomerId', cidSubmit);
          }
        }

        var submitFormId =
          (config && config.id && String(config.id).trim()) ||
          (typeof readEmbedFormId() === 'string' ? readEmbedFormId() : '');
        if (submitFormId) {
          formData.set('formId', submitFormId);
        }

        if (approvefyDirectUploadLiveEnabled()) {
          var uploadImplForSubmit =
            typeof approvefyInstantiateDirectUploadImpl === 'function'
              ? approvefyInstantiateDirectUploadImpl()
              : null;
          var attemptTok =
            uploadImplForSubmit && typeof uploadImplForSubmit.getAttemptToken === 'function'
              ? uploadImplForSubmit.getAttemptToken()
              : '';
          if (attemptTok) formData.set('afy_attempt_token', attemptTok);
        }

        // Consent withdrawal / deny: never attribute submissions without analytics consent.
        if (
          form &&
          form._approvefyAnalyticsSessionKey &&
          typeof approvefyAnalyticsProcessingAllowed === 'function' &&
          approvefyAnalyticsProcessingAllowed()
        ) {
          formData.set('analyticsSessionKey', String(form._approvefyAnalyticsSessionKey));
        }

        guardPasswordSubmission(formData);

        var statusModuleReady = approvefyLoadStatusModule();

        const shop = window.Shopify?.shop || (cfg.shop || '');
        
        const response = await fetch(approvefyAppProxyUrl('register', '?shop=' + encodeURIComponent(shop)), {
          method: 'POST',
          body: formData
        });
        
        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          data = { error: tOr('invalidResponse', 'Invalid response from server') };
        }
        
        var persistedRegistrationId =
          data && data.registrationId != null ? String(data.registrationId).trim() : '';
        if (
          response.ok &&
          (data.success === true || data.success === 'true') &&
          !persistedRegistrationId
        ) {
          data.error = 'registration_save_failed';
        }
        var okSuccess =
          response.ok &&
          (data.success === true || data.success === 'true') &&
          persistedRegistrationId.length > 0;
        if (okSuccess) {
          registrationSucceeded = true;
          // First-sign-in form: honor Shopify's absolute continue URL when present.
          var shopifyContinue =
            typeof window.__approvefyShopifyFirstSignInContinueUrl === 'string'
              ? window.__approvefyShopifyFirstSignInContinueUrl
              : null;
          if (shopifyContinue) {
            window.location.href = shopifyContinue;
            return;
          }
          var afterSubmit = (data.afterSubmit === 'redirect') ? 'redirect' : 'message';
          var redirectUrl = (data.redirectUrl && String(data.redirectUrl).trim()) ? String(data.redirectUrl).trim() : '';
          if (afterSubmit === 'redirect' && redirectUrl && !isUnsafeRegistrationRedirectUrl(redirectUrl)) {
            window.location.href = redirectUrl;
            return;
          }
          await statusModuleReady;
          if (cfg.customerLoggedIn) {
            setLoggedInPendingSubmittedSession();
            clearStoredApprovalConfigCache();
            mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
          } else {
          // Prefer server copy (auto vs manual, custom success text); do not let generic t('success_message') override API message.
          var serverLine =
            (typeof data.successMessage === 'string' && data.successMessage.trim()) ||
            (typeof data.message === 'string' && data.message.trim()) ||
            '';
          var trOk = tOr('success_message', '');
          var trReg = tOr('registrationSuccess', '');
          var successMsg = serverLine || trOk || trReg || 'Registration successful!';
          var isAutoApproved = data.approved === true || data.approvalMode === 'auto';
          // Hide all fields / tabs / submit and show a large success card only.
          // Auto-approval: include Log in button so the customer can sign in immediately.
          clearStoredApprovalConfigCache();
          // Optional password left blank: show the standard activation instructions.
          if (!formData.get('password')) collectRegistrationPasswordFlag = false;
          mountLoggedInPendingHtml(
            buildGuestRegistrationSuccessHtml(successMsg, { showLogin: isAutoApproved }),
          );
          try {
            var successRoot =
              document.querySelector('.approvefy-status-panel') ||
              document.querySelector('.approvefy-success-screen') ||
              document.getElementById('custom-registration-container');
            if (successRoot && successRoot.scrollIntoView) {
              successRoot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          } catch (scrollErr) { /* ignore */ }
          }
        } else {
          const rawErr = data.error || data.message || (data.details && data.details.map(function(d){ return d.message; }).join(', ')) || '';
          var rawTrim = typeof rawErr === 'string' ? rawErr.trim() : '';
          var isPendingDuplicate =
            rawTrim === 'email_already_pending_registration' || rawTrim === 'email_pending_approval';
          var isRejectedRegistration = rawTrim === 'email_registration_rejected';
          var isApprovalRemovedContactSupport =
            rawTrim === 'email_approval_removed_contact_support';
          var isPlanLimitReached = rawTrim === 'plan_limit_reached';
          var isFormNotFound = rawTrim === 'form_not_found';
          var errMsg = '';
          var useHtmlMessage = false;
          if (rawTrim) {
            if (isPendingDuplicate) {
              errMsg = tOr('emailAlreadyPendingRegistration', 'This customer is already registered. Approval is pending.');
            } else if (isRejectedRegistration) {
              errMsg = buildRejectedRegistrationMessageHtml();
              useHtmlMessage = true;
            } else if (isApprovalRemovedContactSupport) {
              errMsg = buildApprovalRemovedSupportMessageHtml();
              useHtmlMessage = true;
            } else if (isPlanLimitReached) {
              errMsg =
                (typeof data.message === 'string' && data.message.trim()) ||
                PLAN_LIMIT_DEFAULT_MSG;
            } else if (isFormNotFound) {
              errMsg = t('formUnavailable');
            } else {
              errMsg = translateError(rawTrim);
            }
          } else {
            errMsg = tOr('registrationFailed', 'Registration failed. Please try again.');
          }
          // Password collection changed after this form loaded; drop the stale cached config.
          if (response.status === 409) clearStoredApprovalConfigCache();
          if (cfg.customerLoggedIn && isPendingDuplicate) {
            await statusModuleReady;
            setLoggedInPendingSubmittedSession();
            clearStoredApprovalConfigCache();
            mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
          } else if (useHtmlMessage) {
            showMessageHtml(errMsg, 'error');
          } else if (showTextFormatErrorNearField(form, config && config.fields, errMsg)) {
            hideGlobalFormMessage();
          } else {
            showMessage(errMsg, isPendingDuplicate ? 'warning' : 'error');
          }
        }
      } catch (error) {
        if (!registrationSucceeded) showMessage(tOr('errorOccurred', 'An error occurred. Please try again.') + ' ' + (error.message || ''), 'error');
      } finally {
        if (!registrationSucceeded) form._approvefySubmitInFlight = false;
        if (submitBtn) {
          submitBtn.disabled = !!registrationSucceeded;
        }
        if (btnText) btnText.style.display = 'inline';
        if (btnLoading) btnLoading.style.display = 'none';
      }
    });
    
    function renderMessage(content, type, asHtml) {
      var el = messageDiv && messageDiv.isConnected ? messageDiv : document.getElementById('custom-message');
      if (!el) return;
      if (asHtml) el.innerHTML = content;
      else el.textContent = content;
      el.className = 'custom-message ' + (type || 'error');
      el.style.display = 'block';
    }
    function showMessage(msg, type) {
      renderMessage(msg, type, false);
    }
    function showMessageHtml(html, type) {
      renderMessage(html, type, true);
    }

    if (config && config.registrationClosed) {
      var planClosedMsg =
        (typeof config.registrationClosedMessage === 'string' && config.registrationClosedMessage.trim()) ||
        PLAN_LIMIT_DEFAULT_MSG;
      showMessage(planClosedMsg, 'warning');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-disabled', 'true');
      }
    }
  }

  return {
    root: instanceRoot || null,
    primary: !!isPrimaryInstance,
    reinit: function () {
      return remountAndInit();
    },
    dispose: function () {
      // Bumping both sequences makes every pending init / config continuation of this block a no-op.
      approvefyInitSeq++;
      localeConfigRequestId++;
      try {
        if (approvefyConfigAbort) approvefyConfigAbort.abort();
      } catch (eAbortDispose) {
        void eAbortDispose;
      }
      if (approvefyRevalidateTimer) clearTimeout(approvefyRevalidateTimer);
      approvefyRevalidateTimer = 0;
      // Open dropdown panels are ported to <body>; drop the ones whose home was inside this block.
      if (instanceRoot) {
        document.querySelectorAll('.approvefy-dropdown-ported').forEach(function (list) {
          var home = list._approvefyHome;
          if (home && home.parent && instanceRoot.contains(home.parent) && list.parentNode) {
            list.parentNode.removeChild(list);
          }
        });
      }
      approvefyInstance.resetRenderListeners();
      approvefyInstance.cleanups.splice(0).forEach(function (cleanup) {
        try {
          cleanup();
        } catch (eCleanup) {
          void eCleanup;
        }
      });
    },
  };
  }

