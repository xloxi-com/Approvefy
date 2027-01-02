  var approvefyInitSeq = 0;

  function isInsideApprovefyRegistrationBlock(el) {
    return !!(el && el.closest && el.closest('[data-approvefy-registration-block]'));
  }

  function getPageLevelRegistrationContainer() {
    var byId = document.getElementById('custom-registration-container');
    if (byId && !isInsideApprovefyRegistrationBlock(byId)) return byId;
    var nodes = document.querySelectorAll(
      '[data-approvefy-registration-root], [data-approvefy-liquid-rendered="1"], [id^="custom-registration-container"]',
    );
    for (var i = 0; i < nodes.length; i++) {
      if (!isInsideApprovefyRegistrationBlock(nodes[i])) return nodes[i];
    }
    return null;
  }

  function getRegistrationFormElement(rootEl) {
    if (!(rootEl && rootEl.querySelector) && isAccountRegisterPagePath()) {
      var pageContainer = getPageLevelRegistrationContainer();
      if (pageContainer) {
        var pageForm =
          pageContainer.querySelector('form[data-approvefy-liquid-form]') ||
          pageContainer.querySelector('form.custom-registration-form-el') ||
          pageContainer.querySelector('form[id^="custom-registration-form"]');
        if (pageForm) return pageForm;
      }
    }
    var scope = rootEl && rootEl.querySelector ? rootEl : document;
    return (
      scope.querySelector('form[data-approvefy-liquid-form]') ||
      scope.querySelector('form.custom-registration-form-el') ||
      scope.querySelector('form[id^="custom-registration-form"]') ||
      document.getElementById('custom-registration-form')
    );
  }

  function getRegistrationContainerElement(rootEl) {
    if (!(rootEl && rootEl.querySelector) && isAccountRegisterPagePath()) {
      var pageLevel = getPageLevelRegistrationContainer();
      if (pageLevel) return pageLevel;
    }
    var scope = rootEl && rootEl.querySelector ? rootEl : document;
    return (
      scope.querySelector('[data-approvefy-registration-root]') ||
      scope.querySelector('[data-approvefy-liquid-rendered="1"]') ||
      scope.querySelector('[id^="custom-registration-container"]') ||
      document.getElementById('custom-registration-container')
    );
  }

  function readLiquidStorefrontSnapshot() {
    try {
      var el =
        document.querySelector('[data-approvefy-storefront-snapshot]') ||
        document.getElementById('approvefy-storefront-snapshot');
      if (!el || !el.textContent) return null;
      var parsed = JSON.parse(el.textContent);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.fields)) return null;
      return parsed;
    } catch (eSnap) {
      return null;
    }
  }

  function configFromLiquidSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    var localePack = null;
    if (snap.translations && typeof snap.translations === 'object') {
      localePack =
        snap.translations[locale] ||
        snap.translations[snap.defaultLanguage] ||
        snap.translations.en ||
        null;
    }
    return {
      id: snap.formId,
      fields: snap.fields,
      formId: snap.formId,
      formType: snap.formType,
      totalSteps: snap.totalSteps || 1,
      showProgressBar: snap.showProgressBar !== false,
      storefrontHeading: snap.heading,
      storefrontDescription: snap.description,
      storefrontSubmitButtonText: snap.submitButtonText,
      customCss: snap.appearanceCss || '',
      cardLayout: snap.cardLayout === 'borderless' ? 'borderless' : 'card',
      translations: localePack || {},
      locale: snap.defaultLanguage || locale,
      availableLocales: Array.isArray(snap.languages) ? snap.languages : [],
      settingsUpdatedAt: snap.revision,
      customerApprovalSettings: {
        showAuthTabsOnRegistration: snap.showAuthTabs !== false,
        successMessage: (snap.messages && snap.messages.successMessage) || '',
        pendingRegistrationScreenTitle: (snap.messages && snap.messages.pendingTitle) || '',
        pendingRegistrationScreenMessage: (snap.messages && snap.messages.pendingMessage) || '',
      },
      customerAuth:
        snap.customerAuth && typeof snap.customerAuth === 'object'
          ? {
              accountVersion: snap.customerAuth.accountVersion || '',
              collectRegistrationPassword: snap.customerAuth.collectRegistrationPassword === true,
            }
          : undefined,
      __fromLiquidSnapshot: true,
      __snapshotRevision: snap.revision,
    };
  }

  function enableLiquidSubmitWhenReady(formEl) {
    if (!formEl) return;
    var btn =
      approvefyFindScopedId(formEl, 'custom-submit-btn') ||
      formEl.querySelector('[data-approvefy-submit]');
    if (!btn) return;
    btn.removeAttribute('disabled');
    btn.removeAttribute('aria-disabled');
    btn.disabled = false;
  }

  /** True when the shopper has started filling the form (or is focused in it). */
  function isRegistrationFormDirty() {
    var form = getRegistrationFormElement();
    if (!form) return false;
    if (form._approvefyUserTouched === true) return true;
    try {
      if (document.activeElement && form.contains(document.activeElement)) return true;
    } catch (focusErr) {
      void focusErr;
    }
    var els = form.querySelectorAll(
      'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select'
    );
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.disabled || el.readOnly) continue;
      if (el.type === 'file') continue;
      if (el.classList && el.classList.contains('custom-phone-country-select')) continue;
      if (String(el.value || '').trim() !== '') return true;
    }
    var hids = form.querySelectorAll('.custom-country-select-dropdown input[type="hidden"], .custom-select-dropdown input[type="hidden"]');
    for (var h = 0; h < hids.length; h++) {
      var hid = hids[h];
      var initVal = hid.getAttribute('data-initial-value');
      if (initVal != null && String(hid.value || '') !== initVal) return true;
    }
    if (form.querySelector('input[type="checkbox"]:checked, input[type="radio"]:checked')) return true;
    return false;
  }

  function emitHiddenFieldEvents(hidden, formEl) {
    if (!hidden) return;
    if (formEl) formEl._approvefyUserTouched = true;
    try {
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (eEv) { void eEv; }
  }

  function isCondSkippedEl(el) {
    if (!el || el.disabled || el.getAttribute('data-approvefy-cond-skip') === '1') return true;
    var w = el.closest && el.closest('.custom-form-field');
    return !!(w && (w.classList.contains('approvefy-cond-hidden') || w.getAttribute('data-approvefy-cond-skip') === '1'));
  }

  var kbOptionUid = 0;
  function focusKbOption(el, hostEl) {
    if (!el) return;
    el.classList.add('kb-focus');
    if (!el.id) el.id = 'afy-opt-' + (++kbOptionUid);
    if (hostEl && hostEl.setAttribute) hostEl.setAttribute('aria-activedescendant', el.id);
  }
  function clearKbFocus(list) {
    list.querySelectorAll('.kb-focus').forEach(function (it) { it.classList.remove('kb-focus'); });
  }
  function moveKbListFocus(list, items, delta, hostEl) {
    if (!items.length) return;
    var cur = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].classList.contains('kb-focus')) { cur = items[i]; break; }
      if (!cur && items[i].classList.contains('active')) cur = items[i];
    }
    var idx = delta === 'first'
      ? 0
      : delta === 'last'
        ? items.length - 1
        : (cur ? items.indexOf(cur) + delta : (delta > 0 ? 0 : items.length - 1));
    if (idx < 0) idx = items.length - 1;
    if (idx >= items.length) idx = 0;
    clearKbFocus(list);
    var target = items[idx];
    focusKbOption(target, hostEl);
    if (target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
  }

  function setCustomSelectDropdownUI(dd, val, fireEvents) {
    if (!dd) return;
    var hidden = dd.querySelector('input[type="hidden"]');
    var triggerText = dd.querySelector('.custom-select-trigger-text');
    var strVal = val == null ? '' : String(val);
    if (hidden) hidden.value = strVal;
    var matchedLabel = strVal;
    dd.querySelectorAll('.custom-select-item').forEach(function (item) {
      var isMatch = strVal !== '' && item.getAttribute('data-value') === strVal;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      if (isMatch) matchedLabel = (item.textContent || strVal).trim();
    });
    if (triggerText) {
      triggerText.textContent = strVal ? matchedLabel : (t('selectPlaceholder') || 'Select…');
      triggerText.classList.toggle('placeholder', !strVal);
    }
    if (fireEvents) emitHiddenFieldEvents(hidden, dd.closest('form'));
  }

  function bindCountryFlagFallback(img, code) {
    if (!img || img._approvefyFlagErr) return;
    img._approvefyFlagErr = true;
    img.addEventListener('error', function () {
      var iso = String(img.getAttribute('data-iso') || code || '').toUpperCase();
      var wrap = img.parentNode;
      img.style.display = 'none';
      if (wrap && !wrap.querySelector('.approvefy-flag-fb')) {
        var fb = document.createElement('span');
        fb.className = 'approvefy-flag-fb';
        fb.textContent = isoToFlagEmoji(iso) || iso;
        wrap.appendChild(fb);
      }
    });
  }

  function setCountrySelectDropdownUI(dd, isoRaw, fireEvents) {
    if (!dd) return false;
    var hidden = dd.querySelector('input[type="hidden"]');
    var trigger = dd.querySelector('.custom-country-select-trigger');
    var triggerText = trigger && trigger.querySelector('.custom-country-select-trigger-text');
    var val = String(isoRaw || '').trim().toUpperCase();
    var matchedItem = null;
    var allItems = dd.querySelectorAll('.custom-country-select-item');
    allItems.forEach(function (item) {
      var isMatch = val !== '' && String(item.getAttribute('data-value') || '').toUpperCase() === val;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      if (isMatch) matchedItem = item;
    });
    if (val && allItems.length > 0 && !matchedItem) return false;
    var prevVal = hidden ? String(hidden.value || '').toUpperCase() : '';
    if (hidden) hidden.value = val;
    if (triggerText) {
      triggerText.textContent = val
        ? ((matchedItem && (matchedItem.getAttribute('data-name') || matchedItem.textContent || '').trim()) || getLocalizedCountryName(val, val))
        : (t('selectCountry') || 'Select country');
      triggerText.classList.toggle('placeholder', !val);
    }
    if (trigger) {
      var flagWrap = trigger.querySelector('.custom-country-select-trigger-flag');
      if (val) {
        if (!flagWrap) {
          flagWrap = document.createElement('span');
          flagWrap.className = 'custom-country-select-trigger-flag';
          flagWrap.innerHTML = '<img alt="" role="presentation">';
          trigger.insertBefore(flagWrap, triggerText);
        }
        var fbOld = flagWrap.querySelector('.approvefy-flag-fb');
        if (fbOld) fbOld.remove();
        var fImg = flagWrap.querySelector('img');
        if (fImg) {
          fImg.setAttribute('data-iso', val);
          fImg.style.display = '';
          fImg.src = approvefyFlagSrc(val);
          bindCountryFlagFallback(fImg, val);
        }
      } else if (flagWrap) {
        flagWrap.style.display = 'none';
      }
    }
    var formEl = dd.closest('form');
    if (formEl && hidden && hidden.name === 'country') {
      syncAddressFieldsForCountry(formEl, val, fireEvents && prevVal !== '' && prevVal !== val);
    }
    if (fireEvents) emitHiddenFieldEvents(hidden, formEl);
    return true;
  }

  function captureRegistrationFormFieldValues() {
    var form = getRegistrationFormElement();
    if (!form) return null;
    var snapshot = { inputs: {}, checkboxes: {}, radios: {} };
    form.querySelectorAll('input, textarea, select').forEach(function (el) {
      var name = el.name;
      if (!name || el.disabled) return;
      if (el.type === 'checkbox') {
        if (!el.checked) return;
        if (!snapshot.checkboxes[name]) snapshot.checkboxes[name] = [];
        snapshot.checkboxes[name].push(el.value);
      } else if (el.type === 'radio') {
        if (el.checked) snapshot.radios[name] = el.value;
      } else if (el.type === 'file') {
        return;
      } else {
        snapshot.inputs[name] = el.value;
      }
    });
    return snapshot;
  }

  function restoreRegistrationFormFieldValues(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    var form = getRegistrationFormElement();
    if (!form) return;
    var inputs = snapshot.inputs || {};
    Object.keys(inputs).forEach(function (name) {
      var els = form.querySelectorAll('[name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') continue;
        var countryDd = el.closest && el.closest('.custom-country-select-dropdown');
        var selectDd = !countryDd && el.closest && el.closest('.custom-select-dropdown');
        if (countryDd) {
          setCountrySelectDropdownUI(countryDd, inputs[name], false);
        } else if (selectDd) {
          setCustomSelectDropdownUI(selectDd, inputs[name], false);
        } else {
          el.value = inputs[name];
        }
        break;
      }
    });
    var radios = snapshot.radios || {};
    Object.keys(radios).forEach(function (name) {
      var val = radios[name];
      var radio = form.querySelector(
        'input[type="radio"][name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"][value="' + String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]'
      );
      if (radio) radio.checked = true;
    });
    var checkboxes = snapshot.checkboxes || {};
    Object.keys(checkboxes).forEach(function (name) {
      var values = checkboxes[name];
      if (!Array.isArray(values)) return;
      form.querySelectorAll('input[type="checkbox"][name="' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]').forEach(function (cb) {
        cb.checked = values.indexOf(cb.value) !== -1;
      });
    });
  }

  function scopeThemeCssToForm(cssText) {
    if (typeof cssText !== 'string' || !cssText.trim()) return '';
    var trimmed = cssText.trim();
    /* Already uses the shared Admin/storefront root contract — leave as-is. */
    if (
      trimmed.indexOf('[data-approvefy-registration-root]') !== -1 &&
      trimmed.indexOf('[id^="custom-registration-container-"]') !== -1
    ) {
      return trimmed;
    }
    if (
      trimmed.indexOf('#custom-registration-container') !== -1 ||
      trimmed.indexOf('[data-approvefy-registration-block]') !== -1
    ) {
      return trimmed;
    }
    return (
      '#custom-registration-container,\n' +
      '[id^="custom-registration-container-"],\n' +
      '[data-approvefy-registration-root],\n' +
      '[data-approvefy-registration-block] #custom-registration-container,\n' +
      '[data-approvefy-registration-block] [data-approvefy-registration-root] {\n' +
      trimmed +
      '\n}'
    );
  }

  function resolveApprovefyCardLayout(config, snap) {
    var v = (config && config.cardLayout) || (snap && snap.cardLayout) || (config && config.themeSettings && config.themeSettings.cardLayout);
    if (v === 'borderless' || v === 'card') return v;
    var css = (config && typeof config.customCss === 'string' && config.customCss) || (snap && typeof snap.appearanceCss === 'string' && snap.appearanceCss) || '';
    return css.indexOf('--approvefy-card-border-width: 0px') !== -1 ? 'borderless' : 'card';
  }

  function syncApprovefyCardLayout(root, layout) {
    if (!root || !root.classList) return;
    var borderless = layout === 'borderless';
    if (borderless) root.classList.add('approvefy-card-layout--borderless');
    else root.classList.remove('approvefy-card-layout--borderless');
    if (root.setAttribute) {
      root.setAttribute('data-approvefy-card-layout', borderless ? 'borderless' : 'card');
    }
  }

  function refreshThemeCssFromConfig(cssText) {
    if (typeof cssText !== 'string' || !cssText.trim()) return;
    var scopedCss = scopeThemeCssToForm(cssText);
    /* Only refresh when CSS targets block-suffixed + data-root (parity contract). */
    if (
      scopedCss.indexOf('[data-approvefy-registration-root]') === -1 ||
      scopedCss.indexOf('[id^="custom-registration-container-"]') === -1
    ) {
      return;
    }
    upsertPageThemeCss(scopedCss);
  }

  /** Appearance CSS is shop-level: one <style> in <head> serves every block and outlives block unloads. */
  function upsertPageThemeCss(scopedCss) {
    var styleEl = document.getElementById('customer-approval-theme-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'customer-approval-theme-style';
    }
    if (styleEl.textContent !== scopedCss) styleEl.textContent = scopedCss;
    styleEl.setAttribute('data-approvefy-appearance-source', 'network');
    if (styleEl.parentNode !== document.head) document.head.appendChild(styleEl);
  }

  function setApprovefyFormActiveState(active, inlineRoot) {
    if (active) {
      if (inlineRoot) {
        inlineRoot.classList.add('approvefy-form-active');
        var inlineContainer = getRegistrationContainerElement(inlineRoot);
        if (inlineContainer) inlineContainer.classList.add('approvefy-form-active');
        return;
      }
      var registerContainer = getRegistrationContainerElement();
      if (registerContainer) registerContainer.classList.add('approvefy-form-active');
      return;
    }
    if (inlineRoot) {
      inlineRoot.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
      var inlineContainerOff = getRegistrationContainerElement(inlineRoot);
      if (inlineContainerOff) inlineContainerOff.classList.remove('approvefy-form-active');
      return;
    }
    document
      .querySelectorAll(
        '[data-approvefy-registration-block], #custom-registration-container, [data-approvefy-registration-root], [id^="custom-registration-container"]',
      )
      .forEach(function (el) {
        el.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
      });
    document.body.classList.remove('approvefy-post-submit-success');
  }

  function configStructureFingerprint(cfg) {
    if (!cfg || typeof cfg !== 'object') return '';
    return JSON.stringify({
      fields: cfg.fields || [],
      customerApprovalSettings: cfg.customerApprovalSettings || null,
      customCss: cfg.customCss || '',
      translations: cfg.translations || {},
      availableLocales: cfg.availableLocales || [],
      storefrontHeading: cfg.storefrontHeading || '',
      storefrontDescription: cfg.storefrontDescription || '',
      storefrontSubmitButtonText: cfg.storefrontSubmitButtonText || '',
      formConfigUpdatedAt: cfg.formConfigUpdatedAt || '',
      settingsUpdatedAt: cfg.settingsUpdatedAt || '',
      showProgressBar: cfg.showProgressBar !== false
    });
  }

  function refreshConfigAndForm() {
    if (isRegistrationFormDirty()) return;
    fetchFreshConfig().then(function () {
      if (isRegistrationFormDirty()) return;
      remountAndInit();
    });
  }

  function registrationMountNode() {
    return document.querySelector('[data-approvefy-registration-block] .approvefy-registration-mount, [data-approvefy-registration-root]');
  }

  function registrationIdentityIsStable() {
    var stamped = String(loggedInCustIdForCache || '0');
    var liveId = resolveLoggedInShopifyCustomerIdForConfig() || '0';
    var liveCfg = window.__REGISTRATION_FORM_CONFIG__ || {};
    if (liveCfg.shopifyLoggedInCustomerId != null && String(liveCfg.shopifyLoggedInCustomerId).trim()) {
      liveId = String(liveCfg.shopifyLoggedInCustomerId).trim();
    } else if (liveCfg.customerLoggedIn === false) liveId = '0';
    try {
      var analyticsId = (((window.ShopifyAnalytics || {}).meta || {}).page || {}).customerId;
      var analytics = analyticsId != null ? String(analyticsId).trim() : '';
      if (analytics && analytics !== '0') {
        if (liveId !== '0' && analytics !== String(liveId)) return false;
        if (liveId === '0') liveId = analytics;
      } else if (analytics === '0' && stamped !== '0') return false;
    } catch (eAnalyticsId) {
      /* ignore */
    }
    if (String(liveId) !== stamped || (cfg.customerLoggedIn && liveId === '0')) return false;
    var mount = registrationMountNode();
    if (!mount) return true;
    var resolvedShop = mount.getAttribute('data-approvefy-resolved-shop');
    var resolvedCustomer = mount.getAttribute('data-approvefy-resolved-customer');
    return !(resolvedShop && resolvedShop !== shop) && !(resolvedCustomer && resolvedCustomer !== stamped);
  }

  function liquidRegistrationRoot(scope) {
    if (!scope) return null;
    if (scope.getAttribute && scope.getAttribute('data-approvefy-liquid-rendered') === '1') return scope;
    return scope.querySelector ? scope.querySelector('[data-approvefy-liquid-rendered="1"]') : null;
  }
  function setRegHidden(el, hide) {
    if (!el) return;
    if (hide) {
      el.setAttribute('hidden', 'hidden');
      el.style.setProperty('display', 'none', 'important');
    } else {
      el.removeAttribute('hidden');
      el.style.removeProperty('display');
    }
  }
  function hideCustomerStateChrome(scope, keepFallback) {
    if (!scope || !scope.querySelector) return;
    var loading = scope.querySelector('[data-approvefy-eligibility-loading]');
    setRegHidden(loading, true);
    if (loading) loading.setAttribute('aria-busy', 'false');
    if (!keepFallback) setRegHidden(scope.querySelector('[data-approvefy-eligibility-fallback]'), true);
  }
  function hideStatusSlot(scope) {
    var slot = scope && scope.querySelector('[data-approvefy-customer-state]');
    if (!slot) return;
    slot.innerHTML = '';
    setRegHidden(slot, true);
  }
  function setFormHoldHidden(scope, hide) {
    if (!scope || !scope.querySelector) return;
    var hold = scope.querySelector('[data-approvefy-eligibility-form]');
    var form = scope.querySelector('.custom-registration-form-el, [data-approvefy-liquid-form]');
    if (hold) {
      setRegHidden(hold, hide);
      if (hide) hold.setAttribute('aria-hidden', 'true');
      else hold.removeAttribute('aria-hidden');
    }
    if (form && (!hold || !hold.contains(form))) setRegHidden(form, hide);
  }
  function clearLiquidStatusMode(root) {
    if (!root || !root.classList) return;
    Array.prototype.slice.call(root.classList).forEach(function (name) {
      if (name === 'approvefy-status-mode' || name === 'approvefy-status-panel' || name.indexOf('approvefy-status-panel--') === 0) {
        root.classList.remove(name);
      }
    });
    root.removeAttribute('data-approvefy-status');
    root.removeAttribute('data-approvefy-status-mode');
    if (root.getAttribute('role') === 'status') root.removeAttribute('role');
  }

  function stampResolvedRegistrationUi(state) {
    var mount = registrationMountNode();
    if (!mount || !state) return;
    mount.setAttribute('data-approvefy-resolved-state', state);
    mount.setAttribute('data-approvefy-resolved-shop', shop);
    mount.setAttribute('data-approvefy-resolved-customer', String(loggedInCustIdForCache || '0'));
    mount.removeAttribute('data-approvefy-awaiting-eligibility');
    var root = liquidRegistrationRoot(mount);
    if (root) root.removeAttribute('data-approvefy-awaiting-eligibility');
    hideCustomerStateChrome(mount, state === 'loading_error');
    setFormHoldHidden(mount, state !== 'eligible' && state !== 'unauthenticated');
    if (state === 'eligible' || state === 'unauthenticated' || state === 'loading_error') {
      clearLiquidStatusMode(root);
      hideStatusSlot(mount);
    }
  }

  var approvefyRevalidateInFlight = false;
  function revalidatePreservingResolvedUi() {
    if (isRegistrationFormDirty() || approvefyRevalidateInFlight) return;
    var mount = registrationMountNode();
    var preservedState = mount ? mount.getAttribute('data-approvefy-resolved-state') || '' : '';
    if (!registrationIdentityIsStable()) {
      if (mount) {
        mount.removeAttribute('data-approvefy-resolved-state');
        mount.removeAttribute('data-approvefy-resolved-customer');
        mount.removeAttribute('data-approvefy-resolved-shop');
        var staleRoot = liquidRegistrationRoot(mount);
        if (staleRoot) {
          clearLiquidStatusMode(staleRoot);
          hideStatusSlot(staleRoot);
        } else {
          mount.innerHTML = '';
        }
      }
      approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
      paintRegistrationInitializing(null);
      refreshConfigAndForm();
      return;
    }
    if (!cfg.customerLoggedIn && preservedState === 'guest_submitted') return;
    if (!preservedState) {
      refreshConfigAndForm();
      return;
    }
    approvefyRevalidateInFlight = true;
    var revalidateSeq = approvefyInitSeq;
    fetchFreshConfig()
      .then(function (fresh) {
        if (revalidateSeq !== approvefyInitSeq || !fresh || typeof fresh !== 'object') return;
        if (!registrationIdentityIsStable()) {
          approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
          refreshConfigAndForm();
          return;
        }
        var nextState = resolveAuthoritativeRegistrationState(fresh, !!cfg.customerLoggedIn);
        if (nextState === preservedState && nextState !== 'loading_error') {
          stampResolvedRegistrationUi(preservedState);
          return;
        }
        approvefyInstanceGlobals.__approvefyPreserveResolvedUi = nextState !== 'loading_error';
        configPromise = Promise.resolve(fresh);
        publishPageConfigPromise(null, configPromise);
        return remountAndInit();
      })
      .catch(function (err) {
        if (/HTTP 401|HTTP 403/.test(String((err && err.message) || '')) || !registrationIdentityIsStable()) {
          approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
          paintRegistrationLoadError(document.querySelector('[data-approvefy-registration-block]'));
        }
      })
      .then(function () {
        approvefyRevalidateInFlight = false;
        approvefyInstanceGlobals.__approvefyPreserveResolvedUi = false;
      });
  }

  var approvefyRevalidateTimer = 0;
  function scheduleRegistrationRevalidation() {
    if (approvefyRevalidateTimer) return;
    approvefyRevalidateTimer = setTimeout(function () {
      approvefyRevalidateTimer = 0;
      revalidatePreservingResolvedUi();
    }, 30);
  }

  function clearCachesForLocaleCode(localeCode) {
    var previous = locale;
    locale = localeCode || previous;
    clearStoredApprovalConfigCache();
    locale = previous;
  }
  /**
   * Theme localization form / Markets may update html[lang] or the URL without a full
   * navigation our script reloads for. Refresh the translation pack for the new locale
   * while preserving shopper field values. No DeepL; no polling.
   */
  function refreshForStorefrontLocaleChange(nextRaw) {
    var next = normalizeStorefrontLocalePrimary(nextRaw) || detectStorefrontLocale();
    if (!next || next === locale) return;
    var previousLocale = locale;
    var snapshot = captureRegistrationFormFieldValues();
    clearCachesForLocaleCode(previousLocale);
    locale = next;
    approvefyLoadI18nModule();
    clearCachesForLocaleCode(next);
    configUrl = buildApprovefyConfigUrl(locale, false);
    var refreshPromise = Promise.all([
      approvefyLoadI18nModule(),
      rebuildConfigPromise({ cacheBust: true }),
    ]).then(function (pair) {
      return pair[1];
    });
    var requestId = localeConfigRequestId;
    approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore = {
      requestId: requestId,
      snapshot: snapshot,
    };
    refreshPromise
      .then(function (cfg) {
        if (requestId !== localeConfigRequestId) return null;
        if (
          cfg &&
          cfg.locale &&
          normalizeStorefrontLocalePrimary(cfg.locale) &&
          normalizeStorefrontLocalePrimary(cfg.locale) !== locale
        ) {
          return null;
        }
        return remountAndInit();
      })
      .catch(function () {
        void 0;
      })
      .then(function () {
        if (requestId !== localeConfigRequestId) return;
        var pending = approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore;
        if (!pending || pending.requestId !== requestId) return;
        approvefyInstanceGlobals.__approvefyPendingLocaleFieldRestore = null;
        if (pending.snapshot) {
          try {
            restoreRegistrationFormFieldValues(pending.snapshot);
          } catch (eRestore) {
            void eRestore;
          }
        }
      });
  }
  function syncStorefrontLocaleFromEnvironment() {
    refreshForStorefrontLocaleChange(detectStorefrontLocale());
  }
  // When merchant saves in admin then returns to the storefront tab, refresh promptly.
  var lastTabHiddenAt = 0;
  var VISIBILITY_REFRESH_MIN_HIDDEN_MS = 2 * 1000;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      lastTabHiddenAt = Date.now();
      return;
    }
    if (lastTabHiddenAt <= 0) return;
    var hiddenFor = Date.now() - lastTabHiddenAt;
    lastTabHiddenAt = 0;
    if (hiddenFor < VISIBILITY_REFRESH_MIN_HIDDEN_MS) return;
    syncStorefrontLocaleFromEnvironment();
    scheduleRegistrationRevalidation();
  });
  approvefyInstance.listenWindow('pageshow', function (ev) {
    if (ev.persisted) {
      syncStorefrontLocaleFromEnvironment();
      scheduleRegistrationRevalidation();
    }
  });
  approvefyInstance.listenWindow('popstate', function () {
    syncStorefrontLocaleFromEnvironment();
  });
  // Block mount/dispose on shopify:section:load / unload is owned by the page-level instance registry.
  document.addEventListener(
    'shopify:section:load',
    function () {
      syncStorefrontLocaleFromEnvironment();
    },
    false
  );
  try {
    var htmlLangObserver = new MutationObserver(function () {
      syncStorefrontLocaleFromEnvironment();
    });
    htmlLangObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    });
    approvefyInstance.cleanups.push(function () {
      htmlLangObserver.disconnect();
    });
  } catch (eObs) {
    void eObs;
  }
  // Official {% form 'localization' %} — language_code changes / submit.
  document.addEventListener(
    'change',
    function (ev) {
      var t = ev && ev.target;
      if (!t || !t.name) return;
      if (t.name !== 'locale_code' && t.name !== 'language_code') return;
      var next = t.value || detectStorefrontLocale();
      refreshForStorefrontLocaleChange(next);
    },
    true
  );
  document.addEventListener(
    'submit',
    function (ev) {
      var form = ev && ev.target;
      if (!form || !form.getAttribute) return;
      var isLocalization =
        (form.getAttribute('action') || '').indexOf('/localization') !== -1 ||
        form.classList.contains('shopify-localization-form') ||
        (form.querySelector && form.querySelector('input[name="language_code"], input[name="locale_code"]'));
      if (!isLocalization) return;
      var langInput =
        form.querySelector('input[name="language_code"]') ||
        form.querySelector('input[name="locale_code"]') ||
        form.querySelector('select[name="language_code"]') ||
        form.querySelector('select[name="locale_code"]');
      var next = langInput && langInput.value ? langInput.value : detectStorefrontLocale();
      // Optimistic refresh; full navigation still wins if the theme posts.
      refreshForStorefrontLocaleChange(next);
    },
    true
  );
  // Localized path changes via History API (Markets / some language pickers); wrapped once per page.
  approvefyInstance.cleanups.push(approvefyOnHistoryChange(syncStorefrontLocaleFromEnvironment));

