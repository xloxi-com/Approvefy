    function syncPhoneCountryFace(phoneField, cp) {
      if (!phoneField || !cp) return;
      var dialDisplay = phoneField.querySelector('[data-approvefy-phone-dial-display]');
      if (dialDisplay) dialDisplay.textContent = String(cp.d || '');
      var flagImg = phoneField.querySelector('[data-approvefy-phone-flag]');
      var flagFallback = phoneField.querySelector('[data-approvefy-phone-flag-fallback]');
      var code = String(cp.c || '').toUpperCase();
      if (flagImg && code) {
        flagImg.src = approvefyFlagSrc(code);
        flagImg.hidden = false;
        if (flagFallback) {
          flagFallback.textContent = isoToFlagEmoji(code);
          flagFallback.hidden = true;
        }
      } else if (flagFallback) {
        flagFallback.textContent = isoToFlagEmoji(code) || code;
        flagFallback.hidden = false;
        if (flagImg) flagImg.hidden = true;
      }
    }

    function syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField) {
      if (!selectEl) return null;
      var iso = String(selectEl.value || '').toUpperCase();
      var opt = selectEl.options[selectEl.selectedIndex];
      var dial =
        (opt && opt.getAttribute('data-dial')) ||
        (resolvePhoneCountrySelection(iso).d);
      if (dialInput) dialInput.value = dial;
      if (phoneInput && iso) phoneInput.setAttribute('data-phone-country', iso);
      var cp = COUNTRY_PHONES_BY_ISO[iso] || { c: iso, d: dial, n: '' };
      syncPhoneCountryFace(phoneField || (selectEl.closest && selectEl.closest('[data-approvefy-phone-field], .custom-phone-field')), cp);
      return cp;
    }

    function localizePhoneCountrySelectOptions(selectEl) {
      if (!selectEl || selectEl.getAttribute('data-approvefy-phone-localized') === '1') return;
      var lang = getPhoneCountrySelectLocale();
      var selectedIso = String(selectEl.value || '').toUpperCase();
      var opts = Array.prototype.slice.call(selectEl.options);
      for (var i = 0; i < opts.length; i++) {
        var opt = opts[i];
        var iso = String(opt.value || '').toUpperCase();
        var dial = opt.getAttribute('data-dial') || '';
        var cp = COUNTRY_PHONES_BY_ISO[iso] || { c: iso, d: dial, n: iso };
        opt.textContent = formatPhoneCountryOptionLabel(cp);
      }
      opts.sort(function(a, b) {
        return comparePhoneCountryLabels(a.textContent, b.textContent, lang);
      });
      for (var k = 0; k < opts.length; k++) {
        selectEl.appendChild(opts[k]);
      }
      if (selectedIso) selectEl.value = selectedIso;
      selectEl.setAttribute('data-approvefy-phone-localized', '1');
    }

    function bindPhoneCountryList(phoneField, selectEl) {
      if (!phoneField || !selectEl || selectEl.getAttribute('data-approvefy-phone-list') === '1') return;
      var wrap = phoneField.querySelector('.custom-phone-wrapper') || selectEl.parentNode;
      if (!wrap) return;
      var list = document.createElement('div');
      list.className = 'custom-phone-country-list custom-dropdown-panel';
      list.setAttribute('role', 'listbox');
      var inner = document.createElement('div');
      inner.className = 'custom-dropdown-list-inner';
      list.appendChild(inner);
      (selectEl.parentNode || wrap).appendChild(list);
      phoneField._approvefyPhoneList = list;
      selectEl.setAttribute('data-approvefy-phone-list', '1');
      selectEl.setAttribute('aria-haspopup', 'listbox');
      selectEl.setAttribute('aria-expanded', 'false');

      function fillList() {
        var html = '';
        var selected = String(selectEl.value || '').toUpperCase();
        var i;
        for (i = 0; i < selectEl.options.length; i++) {
          var iso = String(selectEl.options[i].value || '').toUpperCase();
          var on = iso === selected;
          html += '<div class="custom-country-select-item' + (on ? ' active' : '') + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '" data-value="' + iso + '"><span class="custom-country-select-flag-wrap"><img src="' + approvefyFlagSrc(iso) + '" alt="" class="custom-country-select-flag" width="20" height="15" loading="lazy"></span><span class="custom-country-select-item-name"></span></div>';
        }
        inner.innerHTML = html;
        var names = inner.querySelectorAll('.custom-country-select-item-name');
        for (i = 0; i < names.length; i++) names[i].textContent = selectEl.options[i].textContent || '';
      }
      function closeList(focusSelect) {
        if (!list.classList.contains('open')) return;
        approvefyUnportDropdown(list);
        selectEl.setAttribute('aria-expanded', 'false');
        if (focusSelect) { try { selectEl.focus(); } catch (eFocus) { void eFocus; } }
      }
      function revealActivePhoneCountry() {
        var active = inner.querySelector('.custom-country-select-item.active');
        if (!active) return;
        list.style.overflow = 'hidden';
        list.style.overflowY = 'hidden';
        var top = active.offsetTop - 8;
        var bottom = active.offsetTop + active.offsetHeight + 8;
        if (top < inner.scrollTop) inner.scrollTop = Math.max(0, top);
        else if (bottom > inner.scrollTop + inner.clientHeight) inner.scrollTop = bottom - inner.clientHeight;
      }
      function openList() {
        fillList();
        closeOpenDdByKind('phone-country', form);
        approvefyArmDropdownCloseGuard(500);
        selectEl.setAttribute('aria-expanded', 'true');
        approvefyPortDropdown(list, wrap, { matchTrigger: true, minWidth: 280, maxHeight: 288 });
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function() { requestAnimationFrame(revealActivePhoneCountry); });
        } else {
          revealActivePhoneCountry();
        }
      }
      function pickItem(item) {
        if (!item) return;
        selectEl.value = item.getAttribute('data-value') || selectEl.value;
        try { selectEl.dispatchEvent(new Event('change', { bubbles: true })); } catch (eChange) { void eChange; }
        closeList(true);
      }
      function toggleFromPointer(e) {
        if (e.pointerType === 'mouse' && e.button) return;
        e.preventDefault();
        e.stopPropagation();
        try { selectEl.focus(); } catch (eFocus2) { void eFocus2; }
        if (list.classList.contains('open')) closeList(false); else openList();
      }
      if (window.PointerEvent) selectEl.addEventListener('pointerdown', toggleFromPointer);
      else selectEl.addEventListener('mousedown', toggleFromPointer);
      selectEl.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); });
      selectEl.addEventListener('keydown', function(e) {
        var open = list.classList.contains('open');
        if (e.key === 'Escape' && open) { e.preventDefault(); closeList(true); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          if (!open) openList();
          else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') pickItem(inner.querySelector('.custom-country-select-item.kb-focus') || inner.querySelector('.custom-country-select-item.active'));
          else moveKbListFocus(list, inner.querySelectorAll('.custom-country-select-item'), e.key === 'ArrowDown' ? 1 : -1, selectEl);
        } else if (e.key === 'Tab' && open) closeList(false);
      });
      inner.addEventListener('click', function(e) {
        var item = e.target && e.target.closest && e.target.closest('.custom-country-select-item');
        if (!item) return;
        e.preventDefault();
        pickItem(item);
      });
      bindStopPropEvents(list, function(e) { if (e) e.stopPropagation(); });
    }

    function initPhoneCountrySelects() {
      var fields = form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field');
      if (!approvefyInstanceGlobals.__approvefyPhoneCountryListGlobalsBound) {
        approvefyInstanceGlobals.__approvefyPhoneCountryListGlobalsBound = true;
        bindOutsideDdClick('phone-country');
      }
      form._approvefyPhoneCleanup = function() {
        form.querySelectorAll('[data-approvefy-phone-field], .custom-phone-field').forEach(function(pf) {
          pf.removeAttribute('data-approvefy-phone-ready');
          var sel = pf.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
          if (sel) {
            sel.removeAttribute('data-approvefy-phone-localized');
            sel.removeAttribute('data-approvefy-phone-list');
          }
          var openList = pf._approvefyPhoneList;
          if (openList) {
            approvefyUnportDropdown(openList);
            if (openList.parentNode) openList.parentNode.removeChild(openList);
            pf._approvefyPhoneList = null;
          }
        });
      };
      fields.forEach(function(phoneField) {
        if (phoneField.getAttribute('data-approvefy-phone-ready') === '1') return;
        var selectEl = phoneField.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
        var dialInput = phoneField.querySelector('input[name="phoneCountryCode"][data-approvefy-phone-dial], input[name="phoneCountryCode"]');
        var phoneInput = phoneField.querySelector('input[type="tel"], input[name="phone"], input[data-field-type="phone"]');
        if (!selectEl || !dialInput) return;
        phoneField.setAttribute('data-approvefy-phone-ready', '1');
        // Ensure compact face chrome exists (Liquid-first or legacy upgrade).
        var countryWrap = selectEl.closest('.custom-phone-country');
        if (!countryWrap) {
          countryWrap = document.createElement('div');
          countryWrap.className = 'custom-phone-country';
          selectEl.parentNode.insertBefore(countryWrap, selectEl);
          countryWrap.appendChild(selectEl);
          if (dialInput && dialInput.parentNode !== countryWrap) countryWrap.appendChild(dialInput);
        }
        if (!countryWrap.querySelector('.custom-phone-country-face')) {
          var initialCp = resolvePhoneCountrySelection(selectEl.value || shopCountryCode || 'US');
          countryWrap.insertAdjacentHTML('afterbegin', buildPhoneCountryFaceHTML(initialCp));
        }
        var flagImg = countryWrap.querySelector('[data-approvefy-phone-flag]');
        if (flagImg && flagImg.getAttribute('data-approvefy-flag-bound') !== '1') {
          flagImg.setAttribute('data-approvefy-flag-bound', '1');
          flagImg.addEventListener('error', function() {
            flagImg.hidden = true;
            var fb = countryWrap.querySelector('[data-approvefy-phone-flag-fallback]');
            if (fb) {
              if (!(fb.textContent || '').trim()) {
                fb.textContent = isoToFlagEmoji(String(selectEl.value || '').toUpperCase()) || String(selectEl.value || '').toUpperCase();
              }
              fb.hidden = false;
            }
          });
        }
        localizePhoneCountrySelectOptions(selectEl);
        syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField);
        selectEl.addEventListener('change', function() {
          syncPhoneCountryDialFromSelect(selectEl, dialInput, phoneInput, phoneField);
          if (phoneInput) {
            // Preserve national digits; re-cap to remaining E.164 budget for the new dial.
            enforcePhoneNationalFormat(phoneInput);
            var fmtErr = validatePhoneInput(phoneInput);
            var phoneErrorEl = phoneField.parentElement
              ? phoneField.parentElement.querySelector('.custom-phone-error')
              : document.getElementById('phone-field-error');
            if (phoneErrorEl) {
              if (fmtErr && phoneInput.value.replace(/\D/g, '')) {
                phoneErrorEl.textContent = fmtErr;
                phoneErrorEl.style.display = 'block';
              } else {
                phoneErrorEl.style.display = 'none';
                phoneErrorEl.textContent = '';
              }
            }
          }
        });
        // First-letter cycle when keydown reaches the select; Enter must not submit.
        bindPhoneCountryList(phoneField, selectEl);
        selectEl.addEventListener('keydown', function(e) {
          handlePhoneCountryTypeaheadKeydown(selectEl, e);
        });
      });
    }

    function getSelectedPhoneCountry(phoneInput) {
      var wrapper = phoneInput && phoneInput.closest('.custom-phone-wrapper');
      var phoneField =
        wrapper &&
        (wrapper.closest('[data-approvefy-phone-field], .custom-phone-field') || wrapper.parentElement);
      var selectEl =
        (wrapper && wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select')) ||
        (phoneField && phoneField.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select'));
      if (selectEl && selectEl.value) {
        var iso = String(selectEl.value).toUpperCase();
        if (COUNTRY_PHONES_BY_ISO[iso]) return COUNTRY_PHONES_BY_ISO[iso];
        var opt = selectEl.options[selectEl.selectedIndex];
        var dialFromOpt = opt && opt.getAttribute('data-dial');
        if (dialFromOpt) return { c: iso, d: dialFromOpt, n: iso };
      }
      var hidden =
        (wrapper && wrapper.querySelector('input[name="phoneCountryCode"]')) ||
        (phoneField && phoneField.querySelector('input[name="phoneCountryCode"]'));
      var dial = hidden && hidden.value ? String(hidden.value).trim() : '';
      // Prefer ISO match when multiple countries share a dial (e.g. US/CA +1).
      var dataIso = phoneInput && phoneInput.getAttribute('data-phone-country');
      if (dataIso) {
        var preferred = String(dataIso).toUpperCase();
        if (COUNTRY_PHONES_BY_ISO[preferred]) return COUNTRY_PHONES_BY_ISO[preferred];
      }
      for (var d = 0; d < COUNTRY_PHONES.length; d++) {
        if (COUNTRY_PHONES[d].d === dial) return COUNTRY_PHONES[d];
      }
      return dial ? { c: '', d: dial, n: '' } : null;
    }

    /**
     * Normalize national phone input: peel pasted +E.164, strip duplicate dial,
     * allow formatting chars while typing, cap so dial+national ≤ 15 digits.
     * Does not apply country-specific subscriber patterns.
     */
    function enforcePhoneNationalFormat(phoneInput) {
      if (!phoneInput) return;
      var val = phoneInput.value || '';
      if (phoneHasInvalidCharacters(val) && val.replace(/\s/g, '').charAt(0) !== '+') {
        // Keep raw so validatePhoneInput can surface invalid; strip letters from value for UX.
        var cleanedKeep = val.replace(/[A-Za-z]/g, '');
        if (cleanedKeep !== val) phoneInput.value = cleanedKeep;
        val = phoneInput.value || '';
      }
      var startsWithPlus = val.replace(/\s/g, '').charAt(0) === '+';
      if (startsWithPlus) {
        var parsed = parsePhoneWithCountryCode(val.replace(/\s/g, ''));
        if (parsed) {
          var wrapper = phoneInput.closest('.custom-phone-wrapper');
          var selectEl = wrapper && wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
          var hidden = wrapper && wrapper.querySelector('input[name="phoneCountryCode"]');
          var cp = parsed.country;
          if (selectEl && cp.c) {
            selectEl.value = cp.c;
            if (selectEl.value !== cp.c) {
              var curOpt = selectEl.options[selectEl.selectedIndex];
              var curDial = curOpt && curOpt.getAttribute('data-dial');
              if (curDial !== cp.d) selectEl.value = cp.c;
            }
          }
          if (hidden) hidden.value = cp.d;
          if (cp.c) phoneInput.setAttribute('data-phone-country', cp.c);
          var phoneFieldForFace =
            wrapper &&
            (wrapper.closest('[data-approvefy-phone-field], .custom-phone-field') || wrapper.parentElement);
          syncPhoneCountryFace(phoneFieldForFace, cp);
          val = parsed.nationalNumber;
        }
      }
      var country = getSelectedPhoneCountry(phoneInput);
      var dialDigits = phoneDigitsOnly((country && country.d) || '');
      var digits = stripDuplicateDialPrefix(phoneDigitsOnly(val).replace(/^0+/, ''), dialDigits);
      var maxNational = Math.max(1, PHONE_MAX_DIGITS - (dialDigits.length || 0));
      // Soft cap only — prevent exceeding E.164 total; do not invent validity via truncation of shorter invalid patterns.
      if (digits.length > maxNational) digits = digits.slice(0, maxNational);
      // Preserve user formatting when possible; prefer digits for stable submit payload.
      phoneInput.value = digits;
      phoneInput.setAttribute('maxlength', String(maxNational + 8)); // room for formatting if re-enabled
      phoneInput.setAttribute('inputmode', 'tel');
      phoneInput.removeAttribute('pattern');
      phoneInput.removeAttribute('data-phone-nsn-len');
      phoneInput.setAttribute('data-phone-max-digits', String(PHONE_MAX_DIGITS));
    }

    /** When user types a number starting with + (e.g. +33), sync country dropdown and show only national number in input */
    function initPhoneInputSyncCountryCode() {
      var phoneInputs = form.querySelectorAll('.custom-phone-wrapper input[type="tel"], .custom-phone-wrapper input[name="phone"], .custom-phone-wrapper input[data-field-type="phone"]');
      phoneInputs.forEach(function(phoneInput) {
        enforcePhoneNationalFormat(phoneInput);
        if (phoneInput.getAttribute('data-approvefy-phone-sync') === '1') return;
        phoneInput.setAttribute('data-approvefy-phone-sync', '1');
        function syncFromValue() { enforcePhoneNationalFormat(phoneInput); }
        phoneInput.addEventListener('input', syncFromValue);
        phoneInput.addEventListener('blur', syncFromValue);
        phoneInput.addEventListener('paste', function() { setTimeout(syncFromValue, 0); });
      });
    }

    function getFullPhoneValue() {
      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (!phoneInput || !phoneInput.value.replace(/\s/g, '').length) return '';
      var wrapper = phoneInput.closest('.custom-phone-wrapper');
      var codeInput = wrapper && wrapper.querySelector('input[name="phoneCountryCode"]');
      var code = (codeInput && codeInput.value) ? String(codeInput.value).replace(/\s/g, '') : '';
      var dialDigits = phoneDigitsOnly(code);
      var num = stripDuplicateDialPrefix(phoneDigitsOnly(phoneInput.value).replace(/^0+/, ''), dialDigits);
      if (!num) return '';
      return dialDigits ? ('+' + dialDigits + num) : ('+' + num);
    }

    /**
     * Universal international phone validation (format only).
     * Same contract as app/lib/registration-phone.ts — no country-specific NSN rules.
     */
    function validatePhoneInput(phoneInput) {
      if (!phoneInput) return null;
      var raw = phoneInput.value || '';
      if (!String(raw).replace(/\s/g, '').length) return null;
      if (phoneHasInvalidCharacters(raw)) return phoneMsgInvalid();

      var country = getSelectedPhoneCountry(phoneInput);
      var dialDigits = phoneDigitsOnly((country && country.d) || '');
      var nationalDigits = stripDuplicateDialPrefix(
        phoneDigitsOnly(raw).replace(/^0+/, ''),
        dialDigits,
      );
      if (!nationalDigits) return null;

      if (!dialDigits) return phoneMsgInvalid();
      var total = dialDigits.length + nationalDigits.length;
      if (total > PHONE_MAX_DIGITS) return phoneMsgTooLong();
      return null;
    }

    /** Required-field check for phone (submit path). */
    function validatePhoneInputRequired(phoneInput, isRequired) {
      if (!phoneInput) return isRequired ? phoneMsgRequired() : null;
      var raw = phoneInput.value || '';
      var nationalDigits = phoneDigitsOnly(raw);
      if (!nationalDigits) return isRequired ? phoneMsgRequired() : null;
      return validatePhoneInput(phoneInput);
    }

    function showPhoneValidationError(phoneInput, message) {
      var phoneErrorEl = document.getElementById('phone-field-error');
      if (!phoneInput || !phoneErrorEl) return;
      if (message) {
        phoneErrorEl.textContent = message;
        phoneErrorEl.style.display = 'block';
        phoneInput.focus();
      } else {
        phoneErrorEl.style.display = 'none';
        phoneErrorEl.textContent = '';
      }
    }

    function initPhoneAlreadyRegisteredCheck() {
      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      var errorEl = document.getElementById('phone-field-error');
      if (!phoneInput || !errorEl || phoneInput.getAttribute('data-approvefy-phone-check') === '1') return;
      phoneInput.setAttribute('data-approvefy-phone-check', '1');
      var checkTimeout = null;
      var phoneCheckAbort = null;
      function clearPhoneErr() {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
        phoneInput.removeAttribute('data-phone-taken');
      }
      function doCheck() {
        if (validatePhoneInput(phoneInput)) { clearPhoneErr(); return; }
        var full = getFullPhoneValue();
        if (!full || full.replace(/\D/g, '').length < 2) { clearPhoneErr(); return; }
        var shop = window.Shopify && window.Shopify.shop ? window.Shopify.shop : (typeof shopDomain !== 'undefined' ? shopDomain : '');
        if (!shop) { errorEl.style.display = 'none'; return; }
        if (phoneCheckAbort) phoneCheckAbort.abort();
        phoneCheckAbort = typeof AbortController === 'function' ? new AbortController() : null;
        fetch(approvefyAppProxyUrl('check-phone', '?shop=' + encodeURIComponent(shop) + '&phone=' + encodeURIComponent(full)), {
          method: 'GET',
          signal: phoneCheckAbort ? phoneCheckAbort.signal : undefined
        })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            if (data && data.taken) {
              errorEl.textContent = t('phoneAlreadyRegistered');
              errorEl.style.display = 'block';
              phoneInput.setAttribute('data-phone-taken', 'true');
            } else {
              clearPhoneErr();
            }
          })
          .catch(function(err) {
            if (!err || err.name !== 'AbortError') clearPhoneErr();
          });
      }
      phoneInput.addEventListener('blur', function() {
        var fmtErr = validatePhoneInput(phoneInput);
        if (fmtErr) {
          errorEl.textContent = fmtErr;
          errorEl.style.display = 'block';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, 600);
      });
      phoneInput.addEventListener('input', function() {
        clearPhoneErr();
        clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, 600);
      });
      approvefyInstance.addRenderCleanup(function () {
        clearTimeout(checkTimeout);
        if (phoneCheckAbort) phoneCheckAbort.abort();
      });
    }

    function bindStopPropEvents(el, fn) {
      ['pointerdown', 'touchstart', 'mousedown', 'click'].forEach(function (ev) {
        el.addEventListener(ev, fn, ev === 'touchstart' ? { passive: true } : false);
      });
    }

    function closeOpenDdByKind(kind, trigScope) {
      document.querySelectorAll('.custom-' + kind + '-list.open').forEach(approvefyUnportDropdown);
      (trigScope || document).querySelectorAll('.custom-' + kind + '-trigger.open').forEach(function (t) {
        t.classList.remove('open');
        t.setAttribute('aria-expanded', 'false');
      });
    }

    function bindOutsideDdClick(kind) {
      document.addEventListener('click', function (e) {
        if (approvefyDropdownCloseGuardActive() || approvefyIsDropdownSearchTarget(e.target)) return;
        if (!e.target.closest('.custom-' + kind + '-dropdown,.custom-' + kind + '-list')) {
          closeOpenDdByKind(kind, document);
        }
      });
    }

    function bindDdTriggerInteractions(trigger, list, getItems, open, close, onConfirm, hasSearch) {
      trigger.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (list.classList.contains('open')) close(false); else open();
      });
      trigger.addEventListener('keydown', function (e) {
        var isOpen = list.classList.contains('open');
        if (e.key === 'Escape') {
          if (isOpen) { e.preventDefault(); close(true); }
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          var step = e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : (e.key === 'ArrowDown' ? 1 : -1);
          if (!isOpen) open(); else moveKbListFocus(list, getItems(), step, trigger);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!isOpen) open(); else onConfirm();
        } else if (e.key === 'Tab' && isOpen && !hasSearch) close(false);
      });
    }

    function initCustomSelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-select-dropdown');
      if (!dropdowns.length) return;
      // Phase 13I: singleton document/window listeners once per block instance.
      if (!approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefySelectDropdownGlobalsBound = true;
        bindOutsideDdClick('select');
      }
      dropdowns.forEach(function(dd) {
        if (dd.getAttribute('data-approvefy-dd-bound') === '1') return;
        var trigger = dd.querySelector('.custom-select-trigger');
        var list = dd.querySelector('.custom-select-list');
        var hidden = dd.querySelector('input[type="hidden"]');
        var triggerText = trigger && trigger.querySelector('.custom-select-trigger-text');
        if (!trigger || !list || !hidden || !triggerText) return;
        dd.setAttribute('data-approvefy-dd-bound', '1');
        if (hidden.value) setCustomSelectDropdownUI(dd, hidden.value, false);
        function selectItems() { return Array.prototype.slice.call(list.querySelectorAll('.custom-select-item')); }

        function close(focusTrigger) {
          clearKbFocus(list);
          trigger.removeAttribute('aria-activedescendant');
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (focusTrigger) trigger.focus();
        }

        function open() {
          closeOpenDdByKind('select', form);
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-select-item.active') || list.querySelector('.custom-select-item');
          clearKbFocus(list);
          focusKbOption(act, trigger);
        }

        bindDdTriggerInteractions(trigger, list, selectItems, open, close, function () {
          var kb = list.querySelector('.custom-select-item.kb-focus');
          if (kb) setCustomSelectDropdownUI(dd, kb.getAttribute('data-value'), true);
          close(true);
        }, false);

        list.querySelectorAll('.custom-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            setCustomSelectDropdownUI(dd, item.getAttribute('data-value'), true);
            close(true);
          });
        });
      });
    }

    function initCountrySelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-country-select-dropdown');
      if (!dropdowns.length) return;
      if (!approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound) {
        approvefyInstanceGlobals.__approvefyCountryDropdownGlobalsBound = true;
        bindOutsideDdClick('country-select');
      }
      dropdowns.forEach(function(dd) {
        if (dd.getAttribute('data-approvefy-dd-bound') === '1') return;
        var trigger = dd.querySelector('.custom-country-select-trigger');
        var list = dd.querySelector('.custom-country-select-list');
        var listInner = dd.querySelector('.custom-country-select-list-inner');
        var searchInput = dd.querySelector('.custom-country-select-search');
        var noResults = dd.querySelector('.custom-country-select-no-results');
        var hidden = dd.querySelector('input[type="hidden"]');
        if (trigger) {
          var trigImg = trigger.querySelector('.custom-country-select-trigger-flag img');
          if (trigImg) bindCountryFlagFallback(trigImg, hidden && hidden.value);
        }
        if (!trigger || !list || !hidden) return;
        dd.setAttribute('data-approvefy-dd-bound', '1');
        list.querySelectorAll('.custom-country-select-flag').forEach(function (img) {
          bindCountryFlagFallback(img, img.getAttribute('data-iso'));
        });
        if (hidden.value) setCountrySelectDropdownUI(dd, hidden.value, false);

        function visibleCountryItems() {
          return Array.prototype.slice.call((listInner || list).querySelectorAll('.custom-country-select-item')).filter(function (it) {
            return it.getAttribute('data-filter-hidden') !== 'true';
          });
        }

        function filterList(query) {
          var q = (query || '').toLowerCase().trim();
          var items = (listInner || list).querySelectorAll('.custom-country-select-item');
          var visibleCount = 0;
          var firstVis = null;
          items.forEach(function(item) {
            item.classList.remove('kb-focus');
            var show = !q || (item.getAttribute('data-search') || '').indexOf(q) !== -1;
            item.setAttribute('data-filter-hidden', show ? 'false' : 'true');
            if (show) { visibleCount++; if (!firstVis) firstVis = item; }
          });
          if (q && firstVis) focusKbOption(firstVis, searchInput);
          if (noResults) noResults.classList.toggle('visible', visibleCount === 0);
        }

        function close(focusTrigger) {
          clearKbFocus(list);
          trigger.removeAttribute('aria-activedescendant');
          if (searchInput) searchInput.removeAttribute('aria-activedescendant');
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (searchInput) { searchInput.value = ''; filterList(''); }
          if (focusTrigger) trigger.focus();
        }

        function selectCountryItem(item) {
          if (!item || item.getAttribute('data-filter-hidden') === 'true') return;
          setCountrySelectDropdownUI(dd, item.getAttribute('data-value'), true);
          close(true);
          syncAllCompanyTaxBlocks(form);
        }

        function open() {
          closeOpenDdByKind('country-select', form);
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (searchInput) { searchInput.value = ''; filterList(''); }
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          var act = list.querySelector('.custom-country-select-item.active') || list.querySelector('.custom-country-select-item');
          if (act) {
            focusKbOption(act, trigger);
            if (act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
          }
          if (searchInput && !approvefyIsCoarsePointer()) searchInput.focus();
        }

        function confirmFocusedCountry() {
          selectCountryItem(list.querySelector('.custom-country-select-item.kb-focus:not([data-filter-hidden="true"])') || visibleCountryItems()[0]);
        }

        bindDdTriggerInteractions(trigger, list, visibleCountryItems, open, close, confirmFocusedCountry, !!searchInput);

        if (searchInput) {
          bindStopPropEvents(searchInput, function (e) {
            if (e) e.stopPropagation();
            approvefyArmDropdownCloseGuard(1200);
          });
          searchInput.addEventListener('focus', function() {
            approvefyArmDropdownCloseGuard(1200);
            approvefyRepositionOpenDropdowns();
          });
          searchInput.addEventListener('input', function() { filterList(this.value); });
          searchInput.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { close(true); e.preventDefault(); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              moveKbListFocus(list, visibleCountryItems(), e.key === 'ArrowDown' ? 1 : -1, searchInput);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              confirmFocusedCountry();
            } else if (e.key === 'Tab') close(false);
          });
        }

        bindStopPropEvents(list, function(e) { e.stopPropagation(); });
        (listInner || list).querySelectorAll('.custom-country-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) { e.preventDefault(); selectCountryItem(item); });
        });
      });
    }

    function readSelectedCountryCode(formEl) {
      var hidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]') ||
        formEl.querySelector('input[name="country"]') ||
        formEl.querySelector('select[name="country"]');
      return hidden ? String(hidden.value || '').trim().toUpperCase() : '';
    }

    function syncCompanyTaxBlock(block) {
      if (!block) return;
      var jsonEl = block.querySelector('.company-tax-config-json');
      var mount = block.querySelector('[data-cti-dynamic="true"]');
      if (!jsonEl || !mount) return;
      var cfg;
      try {
        cfg = JSON.parse(jsonEl.textContent || '{}');
      } catch (e) {
        cfg = { countries: [] };
      }
      var formEl = block.closest('form') || form;
      var ctiCountryHid = block.querySelector('.company-tax-country-field input[type="hidden"]');
      var selected = ctiCountryHid && ctiCountryHid.value
        ? String(ctiCountryHid.value).trim().toUpperCase()
        : readSelectedCountryCode(formEl);
      var ctiZip = block.querySelector('input[name="zipCode"]');
      if (ctiZip) toggleDynamicRequiredInput(ctiZip, !!(selected && (NO_POSTAL_ISO[selected] || CTI_OPT_POSTAL_ISO[selected])));
      var countries = Array.isArray(cfg.countries) ? cfg.countries : [];
      var match = null;
      for (var i = 0; i < countries.length; i++) {
        if (String(countries[i].countryCode || '').toUpperCase() === selected) {
          match = countries[i];
          break;
        }
      }
      var syncedCountry = String(mount.getAttribute('data-cti-synced-country') || '').toUpperCase();
      if (syncedCountry && syncedCountry === selected && mount.querySelector('[data-cti-dynamic-input="true"]')) {
        return;
      }
      // Clear previous dynamic fields so they are never submitted.
      mount.innerHTML = '';
      mount.removeAttribute('data-cti-synced-country');
      if (!match || !Array.isArray(match.fields) || match.fields.length === 0) return;

      var html = '';
      match.fields.forEach(function(f) {
        if (!f || typeof f !== 'object') return;
        var rawLabel = String(f.label || 'Field');
        var tk = f.translationKey && String(f.translationKey).trim();
        if (!tk && f.id) {
          tk = 'custom_field_cti' + String(f.id).replace(/[^a-z0-9]/gi, '').slice(0, 16);
        }
        var label = translateLabel(rawLabel, tk, null);
        if (label == null || (label === '' && explicitTrans(tk) === null)) label = rawLabel;
        var key = String(f.key || '').trim();
        var name = getCompanyTaxSubmitName(key, selected);
        var required = f.required === true;
        var ph = translateFieldPlaceholder(
          { translationKey: tk, type: f.type, placeholder: f.placeholder },
          String(f.placeholder || '')
        );
        var help = '';
        if (f.helpText) {
          help = translateFieldHelpText({ translationKey: tk, type: f.type, helpText: f.helpText });
        }
        var inputType = f.type === 'number' ? 'number' : 'text';
        var textFormat = f.type === 'number' ? 'numbers' : String(f.textFormat || 'text');
        html += '<div class="custom-form-field field-w-100" data-cti-field="true">';
        html += '<label>' + escapeHtml(label) + (required ? ' <span class="required">*</span>' : '') + '</label>';
        if (help) html += '<p class="custom-help-text">' + escapeHtml(help) + '</p>';
        if (f.type === 'textarea') {
          html += '<textarea name="' + escapeHtml(name) + '" rows="3" data-field-type="company_tax_field" data-text-format="' +
            escapeHtml(textFormat) + '" data-cti-dynamic-input="true"' + (required ? ' required' : '') +
            ' placeholder="' + escapeHtml(ph) + '"></textarea>';
        } else {
          html += '<input type="' + inputType + '" name="' + escapeHtml(name) +
            '" data-field-type="company_tax_field" data-text-format="' + escapeHtml(textFormat) +
            '" data-cti-dynamic-input="true"' + (required ? ' required' : '') +
            ' placeholder="' + escapeHtml(ph) + '">';
        }
        html += '<div class="custom-field-error" style="display:none;"></div></div>';
      });
      mount.innerHTML = html;
      if (selected) mount.setAttribute('data-cti-synced-country', selected);
      linkFieldLabels(mount);
    }

    function syncAllCompanyTaxBlocks(formEl) {
      if (!formEl) return;
      formEl.querySelectorAll('.company-tax-information-block').forEach(function(block) {
        syncCompanyTaxBlock(block);
      });
    }

    function initCompanyTaxInformation(formEl) {
      syncAllCompanyTaxBlocks(formEl);
      var countryHidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]');
      if (countryHidden && !countryHidden._approvefyCtiHooked) {
        countryHidden._approvefyCtiHooked = true;
        countryHidden.addEventListener('change', function() {
          syncAllCompanyTaxBlocks(formEl);
        });
      }
    }

    function initDatePickers() {
      var wraps = form.querySelectorAll('.custom-date-input-wrap');
      if (!wraps.length) return;
      var monthNames = MONTH_NAMES_FULL.map(function (m) { return m.charAt(0).toUpperCase() + m.slice(1); });
      var openPicker = null;

      function closeAllPickers() {
        if (openPicker) {
          openPicker.querySelector('.custom-date-picker').style.display = 'none';
          openPicker = null;
        }
      }

      wraps.forEach(function(wrap) {
        if (wrap.getAttribute('data-approvefy-dp-bound') === '1') return;
        var input = wrap.querySelector('input[data-date-format]');
        var btn = wrap.querySelector('.custom-date-picker-btn');
        var pickerEl = wrap.querySelector('.custom-date-picker');
        var formatKey = wrap.getAttribute('data-date-format');
        if (!input || !pickerEl || !formatKey) return;
        wrap.setAttribute('data-approvefy-dp-bound', '1');

        function getDisplayYearMonth() {
          var raw = (input.value && input.value.trim()) || '';
          var iso = raw ? parseDateByFormat(raw, formatKey) : null;
          if (iso) {
            var p = iso.match(/^(\d{4})-(\d{2})/);
            if (p) return { year: parseInt(p[1], 10), month: parseInt(p[2], 10) - 1 };
          }
          var now = new Date();
          return { year: now.getFullYear(), month: now.getMonth() };
        }

        function renderCalendar(year, month) {
          var first = new Date(year, month, 1);
          var last = new Date(year, month + 1, 0);
          var startDay = first.getDay();
          var daysInMonth = last.getDate();
          var prevMonth = month === 0 ? 11 : month - 1;
          var prevYear = month === 0 ? year - 1 : year;
          var prevLast = new Date(prevYear, prevMonth + 1, 0);
          var prevDays = prevLast.getDate();
          function dpCell(other, y, m, d) {
            return '<td class="custom-date-picker-day' + (other ? ' other-month' : '') + '"><button type="button" data-year="' + y + '" data-month="' + m + '" data-day="' + d + '">' + d + '</button></td>';
          }
          var html = '<div class="custom-date-picker-header">' +
            '<button type="button" class="custom-date-picker-prev" aria-label="Previous month">&lsaquo;</button>' +
            '<span class="custom-date-picker-title">' + monthNames[month] + ' ' + year + '</span>' +
            '<button type="button" class="custom-date-picker-next" aria-label="Next month">&rsaquo;</button>' +
            '</div><table class="custom-date-picker-table"><thead><tr>' +
            ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(function(w) { return '<th scope="col">' + w + '</th>'; }).join('') +
            '</tr></thead><tbody><tr>';
          var dayCount = 0;
          for (var i = 0; i < startDay; i++, dayCount++) {
            html += dpCell(true, prevYear, prevMonth + 1, prevDays - startDay + i + 1);
          }
          for (var dayNum = 1; dayNum <= daysInMonth; dayNum++, dayCount++) {
            if (dayCount > 0 && dayCount % 7 === 0) html += '</tr><tr>';
            html += dpCell(false, year, month + 1, dayNum);
          }
          for (var nextMonthStart = 1; dayCount % 7 !== 0; nextMonthStart++, dayCount++) {
            html += dpCell(true, month === 11 ? year + 1 : year, month === 11 ? 1 : month + 2, nextMonthStart);
          }
          html += '</tr></tbody></table>';
          pickerEl.innerHTML = html;

          function shiftMonth(delta) {
            return function(e) {
              e.preventDefault();
              month += delta;
              if (month < 0) { month = 11; year--; } else if (month > 11) { month = 0; year++; }
              renderCalendar(year, month);
            };
          }
          pickerEl.querySelector('.custom-date-picker-prev').addEventListener('click', shiftMonth(-1));
          pickerEl.querySelector('.custom-date-picker-next').addEventListener('click', shiftMonth(1));

          pickerEl.querySelectorAll('.custom-date-picker-day button').forEach(function(bt) {
            bt.addEventListener('click', function(e) {
              e.preventDefault();
              var y = parseInt(bt.getAttribute('data-year'), 10);
              var m = parseInt(bt.getAttribute('data-month'), 10);
              var d = parseInt(bt.getAttribute('data-day'), 10);
              var mStr = m < 10 ? '0' + m : String(m);
              var dStr = d < 10 ? '0' + d : String(d);
              var iso = y + '-' + mStr + '-' + dStr;
              input.value = formatDateToDisplay(iso, formatKey);
              emitHiddenFieldEvents(input, form);
              pickerEl.style.display = 'none';
              openPicker = null;
              input.focus();
            });
          });
        }

        function showPicker() {
          closeAllPickers();
          openPicker = wrap;
          var dm = getDisplayYearMonth();
          renderCalendar(dm.year, dm.month);
          pickerEl.style.display = 'block';
        }

        btn.addEventListener('click', function(e) {
          e.preventDefault();
          if (pickerEl.style.display === 'block') { closeAllPickers(); return; }
          showPicker();
        });
        input.addEventListener('focus', function() { showPicker(); });
        input.addEventListener('click', function() { showPicker(); });
      });

      approvefyInstance.listenRenderDocument('click', function(e) {
        if (openPicker && !openPicker.contains(e.target)) closeAllPickers();
      });
      approvefyInstance.listenRenderDocument('keydown', function(e) {
        if (e.key === 'Escape') closeAllPickers();
      });
    }

    /** Ensure Liquid phone fields have a complete native <select> without rebuilding the form. */
    function hydrateLiquidPhoneCountrySelects() {
      form.querySelectorAll('.custom-phone-wrapper').forEach(function(wrapper, idx) {
        var phoneField = wrapper.closest('[data-approvefy-phone-field], .custom-phone-field');
        if (!phoneField) {
          phoneField = document.createElement('div');
          phoneField.className = 'custom-phone-field';
          phoneField.setAttribute('data-approvefy-phone-field', '1');
          wrapper.parentNode.insertBefore(phoneField, wrapper);
          phoneField.appendChild(wrapper);
        }
        var existing = wrapper.querySelector('select[data-approvefy-phone-country], select.custom-phone-country-select');
        if (existing && existing.options && existing.options.length > 1) {
          return;
        }
        var tel = wrapper.querySelector('input[type="tel"], input[name="phone"], input[data-field-type="phone"]');
        var defaultCountry =
          (existing && existing.value) ||
          (tel && tel.getAttribute('data-phone-country')) ||
          shopCountryCode ||
          'US';
        var uniqueId =
          (existing && existing.getAttribute('data-unique')) ||
          'phone-cc-liquid-' + idx;
        var labelEl = phoneField.parentElement && phoneField.parentElement.querySelector('label');
        var built = buildPhoneNativeSelectHTML(defaultCountry, uniqueId, labelEl ? labelEl.textContent : '');
        var tmp = document.createElement('div');
        tmp.innerHTML = built.html;
        if (existing) {
          while (tmp.firstChild) wrapper.insertBefore(tmp.firstChild, existing);
          wrapper.removeChild(existing);
          var oldDial = wrapper.querySelectorAll('input[name="phoneCountryCode"]');
          if (oldDial.length > 1) {
            for (var oi = 0; oi < oldDial.length - 1; oi++) {
              if (oldDial[oi].parentNode) oldDial[oi].parentNode.removeChild(oldDial[oi]);
            }
          }
        } else if (tel) {
          while (tmp.firstChild) wrapper.insertBefore(tmp.firstChild, tel);
        }
      });
    }

    function findMatchingCfgField(cfgFields, type, fKey, name) {
      for (var i = 0; i < cfgFields.length; i++) {
        var cf = cfgFields[i];
        if (cf && String(cf.type || '').toLowerCase() === type && (getConditionalFieldKey(cf) === fKey || getFieldName(cf, i) === name)) return cf;
      }
      return null;
    }

    function hydrateLiquidCountrySelects() {
      var cfgFields = (config && Array.isArray(config.fields)) ? config.fields : [];
      form.querySelectorAll('.custom-country-select-dropdown').forEach(function (dd) {
        if (dd.querySelector('.custom-country-select-list') || dd.getAttribute('data-single-option') === 'true') return;
        var hidden = dd.querySelector('input[type="hidden"]');
        var trigger = dd.querySelector('.custom-country-select-trigger');
        if (!hidden || !trigger) return;
        var wrap = dd.closest('.custom-form-field');
        var fieldSpec = findMatchingCfgField(cfgFields, 'country', wrap && wrap.getAttribute('data-field-key'), hidden.name) || {
          type: 'country',
          showAllCountries: dd.getAttribute('data-show-all-countries') === 'true',
          phoneCountryCode: dd.getAttribute('data-default-country') || ''
        };
        var opts = getCountryOptionsForAddressField(fieldSpec);
        var curVal = String(hidden.value || '').trim().toUpperCase();
        var selCp = curVal ? { c: curVal } : (!form._approvefyUserTouched ? pickDefaultCountryForField(fieldSpec) : null);
        var selIso = selCp ? selCp.c : '';
        if (opts.length <= 1) {
          dd.setAttribute('data-single-option', 'true');
          ['tabindex', 'role', 'aria-expanded', 'aria-haspopup'].forEach(function (a) { trigger.removeAttribute(a); });
          var chev = trigger.querySelector('.custom-dropdown-chevron');
          if (chev) chev.remove();
        } else {
          var panel = document.createElement('div');
          panel.className = 'custom-country-select-list custom-dropdown-panel';
          panel.setAttribute('role', 'listbox');
          panel.innerHTML = buildCountryPanelInnerHtml(opts, selIso);
          dd.insertBefore(panel, hidden);
        }
        if (!curVal && selIso) hidden.setAttribute('data-initial-value', selIso);
        if (curVal || selIso) setCountrySelectDropdownUI(dd, curVal || selIso, false);
      });
    }

    function hydrateLiquidDateFields() {
      var cfgFields = (config && Array.isArray(config.fields)) ? config.fields : [];
      if (!cfgFields.length) return;
      form.querySelectorAll('input[data-field-type="date"]:not([data-date-format])').forEach(function (inp, dIdx) {
        var wrap = inp.closest('.custom-form-field');
        var matched = findMatchingCfgField(cfgFields, 'date', wrap && wrap.getAttribute('data-field-key'), inp.name);
        if (!matched || !matched.dateFormat || inp.closest('.custom-date-input-wrap')) return;
        var fmt = matched.dateFormat;
        inp.setAttribute('data-date-format', fmt);
        inp.setAttribute('autocomplete', 'off');
        if (!matched.placeholderEmpty && !matched.placeholder) inp.placeholder = DATE_FORMAT_PLACEHOLDERS[fmt] || 'YYYY-MM-DD';
        var dWrap = document.createElement('div');
        dWrap.className = 'custom-date-input-wrap';
        dWrap.id = (form.id || 'afy') + '-dw-' + dIdx;
        dWrap.setAttribute('data-date-format', fmt);
        inp.parentNode.insertBefore(dWrap, inp);
        dWrap.appendChild(inp);
        dWrap.insertAdjacentHTML('beforeend', buildDatePickerTailHtml());
      });
    }

    function runApprovefyFieldEnhancements() {
      if (typeof form._approvefyPhoneCleanup === 'function') {
        try { form._approvefyPhoneCleanup(); } catch (ePhoneClean) { void ePhoneClean; }
      }
      if (form.querySelector('.custom-file-upload-zone')) {
        initFileUploadZones();
      }
      if (form.querySelector('[data-approvefy-phone-field], .custom-phone-field, input[data-field-type="phone"], input[name="phone"]')) {
        hydrateLiquidPhoneCountrySelects();
        initPhoneCountrySelects();
        initPhoneInputSyncCountryCode();
        initPhoneAlreadyRegisteredCheck();
      }
      hydrateLiquidCountrySelects();
      hydrateLiquidDateFields();
      initCustomSelectDropdowns();
      initCountrySelectDropdowns();
      initDatePickers();
      initCompanyTaxInformation(form);
      maybeInitAddressAutocomplete(form, config);
      var initCountry = readSelectedCountryCode(form);
      if (initCountry) syncAddressFieldsForCountry(form, initCountry, false);
      try {
        if (config && Array.isArray(config.fields)) applyConditionalVisibility(form, config.fields);
      } catch (eCondSync) { void eCondSync; }
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(runApprovefyFieldEnhancements);
      });
    } else {
      setTimeout(runApprovefyFieldEnhancements, 0);
    }

