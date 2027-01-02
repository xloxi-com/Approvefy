    // We have a configured form: build markup, then activate scoped form state after mount.
    // Liquid-first mode keeps Shopify HTML and only binds progressive enhancement below.

    function getLoggedInPendingSessionKey() {
      var id = cfg.shopifyLoggedInCustomerId;
      var suf = id != null && String(id) !== '' ? String(id) : '0';
      return 'approvefy_logged_in_pending_submit_' + suf;
    }
    function setLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage && cfg.customerLoggedIn) {
          sessionStorage.setItem(getLoggedInPendingSessionKey(), '1');
        }
      } catch (eSess) {
        void eSess;
      }
    }
    function clearLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage) sessionStorage.removeItem(getLoggedInPendingSessionKey());
      } catch (eClr) {
        void eClr;
      }
    }

    const stepCount = approvefyInstanceGlobals.__registrationFormSteps || 1;
    var initialStepPct = stepCount > 1 ? Math.min(100, Math.round((1 / stepCount) * 100)) : 0;
    var showStorefrontStepProgress = stepCount > 1 && config && config.showProgressBar !== false;
    var stepNavHTML = '';
    if (stepCount > 1) {
      var pctLabel0 = (t('progressComplete') || '{pct}% complete').replace('{pct}', String(initialStepPct));
      var progressBlock = showStorefrontStepProgress
        ? '<div class="approvefy-step-progress" id="step-progress-root" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + initialStepPct + '" aria-label="' + escapeHtml(pctLabel0) + '">' +
          '<div class="approvefy-step-progress-track" id="step-progress-track">' +
          '<div class="approvefy-step-progress-bar" id="step-progress-bar" style="width:' + initialStepPct + '%"></div>' +
          '</div>' +
          '<span class="approvefy-step-progress-text" id="step-progress-text">' + escapeHtml(pctLabel0) + '</span>' +
          '</div>'
        : '';
      stepNavHTML =
        '<div class="approvefy-step-nav-wrap">' +
        progressBlock +
        '<div class="form-step-nav" style="display:flex;justify-content:space-between;align-items:center;margin:20px 0;flex-wrap:wrap;gap:12px">' +
        '<button type="button" class="step-prev-btn custom-submit-btn" style="max-width:140px" id="step-prev-btn" disabled>' + escapeHtml(t('previous')) + '</button>' +
        '<span id="step-indicator">' + escapeHtml(t('stepOf')) + ' 1 ' + t('of') + ' ' + stepCount + '</span>' +
        '<button type="button" class="step-next-btn custom-submit-btn" style="max-width:140px" id="step-next-btn">' + escapeHtml(t('next')) + '</button>' +
        '</div></div>';
    }
    
    var headingPack = chromeOverrideFromPack(backendTranslations, 'storefront_heading');
    var descPack = chromeOverrideFromPack(backendTranslations, 'storefront_description');
    var submitPack = chromeOverrideFromPack(backendTranslations, 'storefront_submit');
    var headingFromApi = headingPack !== null ? headingPack : (config ? config.storefrontHeading : null);
    var descFromApi = descPack !== null ? descPack : (config ? config.storefrontDescription : null);
    var submitFromApi = submitPack !== null ? submitPack : (config ? config.storefrontSubmitButtonText : null);
    /** Explicit empty string from Form Builder = hide; null/undefined = use defaults. */
    var headingCleared = headingFromApi === '';
    var descCleared = descFromApi === '';
    var cfgHeading =
      !headingCleared && typeof headingFromApi === 'string' ? String(headingFromApi).trim() : '';
    var cfgDesc =
      !descCleared && typeof descFromApi === 'string' ? String(descFromApi).trim() : '';
    var submitCleared = submitFromApi === '';
    var cfgSubmitBtn = typeof submitFromApi === 'string' ? String(submitFromApi).trim() : '';
    var blockHeading =
      isInline && inlineRoot && inlineRoot.getAttribute('data-heading')
        ? String(inlineRoot.getAttribute('data-heading') || '').trim()
        : '';
    var blockDescription =
      isInline && inlineRoot && inlineRoot.getAttribute('data-description')
        ? String(inlineRoot.getAttribute('data-description') || '').trim()
        : '';
    var hasBuilderStorefrontCopy = !!(cfgHeading || cfgDesc);
    var hasThemeBlockCopy = !!(blockHeading || blockDescription);
    var skipFormHeader =
      isInline && isDedicatedRegistrationPagePath(config && config.customerApprovalSettings) && !hasBuilderStorefrontCopy && hasThemeBlockCopy;
    var isCompanyForm = (config && config.formType || approvefyInstanceGlobals.__registrationFormType || '').toLowerCase() === 'company';
    var BUILTIN_HEADING_TO_KEY = {};
    var BUILTIN_DESC_TO_KEY = {};
    var BUILTIN_SUBMIT_LABELS = { Submit: true };
    (function buildBuiltinCopyMaps() {
      function addMap(map, text, val) {
        var v = String(text || '').trim();
        if (v) map[v] = val;
      }
      addMap(BUILTIN_DESC_TO_KEY, 'Please fill out the information below to create your account. Your registration will be reviewed by our team.', 'formDescription');
      addMap(BUILTIN_DESC_TO_KEY, 'Complete the form below to register your company.', 'b2bCompanyDescription');
      addMap(BUILTIN_DESC_TO_KEY, 'Remplissez le formulaire ci-dessous pour enregistrer votre entreprise.', 'b2bCompanyDescription');
      Object.keys(TRANSLATIONS).forEach(function (lang) {
        var pack = TRANSLATIONS[lang] || {};
        addMap(BUILTIN_HEADING_TO_KEY, pack.createYourAccount, 'createYourAccount');
        addMap(BUILTIN_HEADING_TO_KEY, pack.b2bCompanyHeading, 'b2bCompanyHeading');
        addMap(BUILTIN_DESC_TO_KEY, pack.formDescription, 'formDescription');
        addMap(BUILTIN_DESC_TO_KEY, pack.b2bCompanyDescription, 'b2bCompanyDescription');
        addMap(BUILTIN_SUBMIT_LABELS, pack.submit, true);
      });
      if (backendTranslations) {
        addMap(BUILTIN_HEADING_TO_KEY, backendTranslations.create_your_account, 'createYourAccount');
        addMap(BUILTIN_HEADING_TO_KEY, backendTranslations.b2b_company_heading, 'b2bCompanyHeading');
        addMap(BUILTIN_DESC_TO_KEY, backendTranslations.form_description, 'formDescription');
        addMap(BUILTIN_DESC_TO_KEY, backendTranslations.b2b_company_description, 'b2bCompanyDescription');
        addMap(BUILTIN_SUBMIT_LABELS, backendTranslations.submit, true);
      }
    })();
    function isBuiltinStorefrontHeading(text) {
      var v = (text || '').trim();
      if (!v) return true;
      return !!BUILTIN_HEADING_TO_KEY[v];
    }
    function isBuiltinStorefrontDescription(text) {
      var v = (text || '').trim();
      if (!v) return true;
      return !!BUILTIN_DESC_TO_KEY[v];
    }
    function translateBuiltinHeading(text) {
      var v = (text || '').trim();
      var key = BUILTIN_HEADING_TO_KEY[v];
      if (key) return t(key);
      return isCompanyForm ? t('b2bCompanyHeading') : t('createYourAccount');
    }
    function translateBuiltinDescription(text) {
      var v = (text || '').trim();
      var key = BUILTIN_DESC_TO_KEY[v];
      if (key) return t(key);
      return isCompanyForm ? t('b2bCompanyDescription') : t('formDescription');
    }
    // Priority: Form Builder API copy (custom or builtin/localized) > theme block
    // data-heading/description. Theme block values are page-title fallbacks only when
    // the builder did not send storefront heading/description for this form.
    var h2Text = '';
    if (headingCleared) {
      h2Text = '';
    } else if (cfgHeading) {
      h2Text = isBuiltinStorefrontHeading(cfgHeading)
        ? escapeHtml(translateBuiltinHeading(cfgHeading))
        : escapeHtml(cfgHeading);
    } else if (!skipFormHeader && blockHeading) {
      h2Text = escapeHtml(blockHeading);
    } else if (!skipFormHeader) {
      h2Text = escapeHtml(translateBuiltinHeading(''));
    }
    var descText = '';
    if (descCleared) {
      descText = '';
    } else if (cfgDesc) {
      descText = isBuiltinStorefrontDescription(cfgDesc)
        ? escapeHtml(translateBuiltinDescription(cfgDesc))
        : escapeHtml(cfgDesc);
    } else if (!skipFormHeader && blockDescription) {
      descText = escapeHtml(blockDescription);
    } else if (!skipFormHeader) {
      descText = escapeHtml(translateBuiltinDescription(''));
    }
    function isBuiltinSubmitButton(text) {
      var v = (text || '').trim();
      return !v || !!BUILTIN_SUBMIT_LABELS[v];
    }
    var submitLabel = submitCleared
      ? ''
      : isBuiltinSubmitButton(cfgSubmitBtn)
        ? (t('submit') || 'Submit')
        : cfgSubmitBtn;
    var formHeaderHtml = '';
    if (!skipFormHeader && (h2Text || descText)) {
      formHeaderHtml =
        (h2Text ? '<h2 class="approvefy-form-title">' + h2Text + '</h2>' : '') +
        (descText ? '<p class="approvefy-form-description form-description">' + descText + '</p>' : '');
    }
    var registrationUiState = resolveAuthoritativeRegistrationState(config, !!cfg.customerLoggedIn);
    var customerAlreadyApproved =
      cfg.customerLoggedIn && registrationUiState === 'approved';

    function storefrontAccountPath(segment) {
      var suffix = segment ? '/account/' + segment : '/account';
      var path = window.location.pathname || '';
      var regMarker = '/account/register';
      var regIdx = path.indexOf(regMarker);
      if (regIdx !== -1) {
        return path.slice(0, regIdx) + suffix + path.slice(regIdx + regMarker.length);
      }
      var loginMarker = '/account/login';
      var loginIdx = path.indexOf(loginMarker);
      if (loginIdx !== -1) {
        return path.slice(0, loginIdx) + suffix + path.slice(loginIdx + loginMarker.length);
      }
      var pref = path.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + suffix;
      return suffix;
    }
    function storefrontCustomerAccountHref() {
      return storefrontAccountPath('');
    }

    var shopifyLoginHref = storefrontAccountPath('login');
    try {
      var spLoginEarly = new URLSearchParams(window.location.search || '');
      spLoginEarly.delete('view');
      var restLoginEarly = spLoginEarly.toString();
      if (restLoginEarly) shopifyLoginHref += '?' + restLoginEarly;
    } catch (eLoginHref) {
      void eLoginHref;
    }

    var approvefyStatusRefreshSeq = 0;
    var approvefyStatusRefreshInFlight = false;

    function storefrontHomeHref() {
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
          return String(window.Shopify.routes.root);
        }
      } catch (eHome) {
        void eHome;
      }
      var pref = (window.location.pathname || '').match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + '/';
      return '/';
    }

    function storefrontLogoutHref() {
      return storefrontAccountPath('logout');
    }

    function storefrontReturnHref() {
      var fallback = storefrontHomeHref();
      try {
        var raw = String(new URLSearchParams(window.location.search || '').get('return_to') || '').trim();
        if (raw) return sanitizeApprovefyReturnTo(raw, fallback);
      } catch (eRet) {
        void eRet;
      }
      return fallback;
    }

    /**
     * Unified customer registration status panel (Liquid-first + JS hydrate share markup).
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
    var approvefyStatusApiCache = null;
    function approvefyStatusApi() {
      if (approvefyStatusApiCache) return approvefyStatusApiCache;
      if (typeof window.__approvefyStatusFactory !== 'function') return null;
      approvefyStatusApiCache = window.__approvefyStatusFactory({
        t: t,
        tOr: tOr,
        escapeHtml: escapeHtml,
        getConfig: function () { return config; },
        getCfg: function () { return cfg; },
        storefrontReturnHref: storefrontReturnHref,
        storefrontLogoutHref: storefrontLogoutHref,
        storefrontCustomerAccountHref: storefrontCustomerAccountHref,
        getShopifyLoginHref: function () { return shopifyLoginHref; },
        isClassicCustomerAccountsConfig: isClassicCustomerAccountsConfig,
        getCollectPassword: function () { return collectRegistrationPasswordFlag; },
        classicPending: CLASSIC_PENDING_DEFAULT_MSG,
        classicApproved: CLASSIC_APPROVED_DEFAULT_MSG,
        classicPasswordPending: CLASSIC_PASSWORD_PENDING_DEFAULT_MSG,
        classicPasswordApproved: CLASSIC_PASSWORD_APPROVED_DEFAULT_MSG,
        underReviewMsg: UNDER_REVIEW_DEFAULT_MSG,
        underReviewHeading: APP_UNDER_REVIEW_HEADING
      });
      return approvefyStatusApiCache;
    }
    function buildCustomerStatusPanelHtml(opts) {
      var api = approvefyStatusApi();
      return api ? api.buildCustomerStatusPanelHtml(opts) : '';
    }
    function resolveStatusPresentation(status, opts) {
      var api = approvefyStatusApi();
      return api ? api.resolveStatusPresentation(status, opts) : { status: status || 'pending', heading: '', body: '', bodyHtml: '', primaryHref: '', primaryLabel: '', primaryLoginAttr: false, secondaryMode: null, secondaryHref: '', secondaryLabel: null };
    }
    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var api = approvefyStatusApi();
      return api ? api.buildGuestRegistrationSuccessHtml(successMsg, opts) : '';
    }
    function buildLoggedInPendingSubmittedHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildLoggedInPendingSubmittedHtml() : '';
    }
    function buildApprovedStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildApprovedStatusHtml() : '';
    }
    function buildRejectedStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildRejectedStatusHtml() : '';
    }
    function buildRevokedStatusHtml() {
      var api = approvefyStatusApi();
      return api && api.buildRevokedStatusHtml ? api.buildRevokedStatusHtml() : buildRejectedStatusHtml();
    }
    function buildProcessingStatusHtml() {
      var api = approvefyStatusApi();
      return api ? api.buildProcessingStatusHtml() : '';
    }
    function classifyStatusFromConfig(cfgObj) {
      var auth = (cfgObj && cfgObj.customerAuth) || {};
      var state = String(auth.experienceState || '').toLowerCase();
      if (
        state === 'approved_wholesale' ||
        state === 'approved_b2b_verified'
      ) {
        return 'approved';
      }
      if (state === 'revoked') return 'revoked';
      if (state === 'rejected') return 'rejected';
      if (state === 'approval_processing' || state === 'revocation_incomplete') {
        return 'processing';
      }
      if (state === 'manual_review_required' || state === 'registration_pending') {
        return 'pending';
      }
      if (cfgObj && cfgObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      if (state === 'authenticated_unregistered') return 'eligible';
      return 'loading_error';
    }

    function wireStatusRefreshHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var btn = scope.querySelector('[data-approvefy-status-refresh="1"]');
      if (!btn || btn.__approvefyStatusRefreshBound) return;
      btn.__approvefyStatusRefreshBound = true;
      btn.addEventListener('click', function () {
        if (approvefyStatusRefreshInFlight || btn.disabled) return;
        if (!cfg.customerLoggedIn) {
          window.location.assign(shopifyLoginHref);
          return;
        }
        var msgEl =
          scope.querySelector('[data-approvefy-status-refresh-msg]') ||
          document.querySelector('[data-approvefy-status-refresh-msg]');
        var panel =
          scope.closest
            ? scope.closest('[data-approvefy-status]') || scope
            : document.querySelector('[data-approvefy-status]');
        var previousStatus =
          (panel && panel.getAttribute && panel.getAttribute('data-approvefy-status')) ||
          'pending';
        approvefyStatusRefreshInFlight = true;
        var seq = ++approvefyStatusRefreshSeq;
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        btn.setAttribute('aria-label', t('statusRefreshChecking'));
        if (!btn.querySelector('.custom-btn-spinner')) {
          btn.insertAdjacentHTML('afterbegin', '<span class="custom-btn-spinner" aria-hidden="true"></span>');
        }
        if (msgEl) {
          msgEl.hidden = true;
          msgEl.textContent = '';
        }
        fetchLatestConfigFromNetwork()
          .then(function (latest) {
            if (seq !== approvefyStatusRefreshSeq) return;
            if (!latest || typeof latest !== 'object') {
              throw new Error('refresh_failed');
            }
            if (latest.translations && typeof latest.translations === 'object') {
              backendTranslations = latest.translations;
            }
            config = latest;
            var next = classifyStatusFromConfig(latest);
            try {
              var expNow = latest.customerAuth && latest.customerAuth.experienceState;
              if (expNow) {
                document.dispatchEvent(new CustomEvent('approvefy:customer-experience', { detail: { state: String(expNow) } }));
              }
            } catch (eExp) { void eExp; }
            if (next === 'approved') {
              clearLoggedInPendingSubmittedSession();
              try {
                window.__APPROVEFY_CUSTOMER_STATUS__ = {
                  loggedIn: true,
                  b2b: !!(latest.customerAuth && latest.customerAuth.b2b),
                  src: 'approvefy',
                  st: 'approved',
                  ok: true,
                };
              } catch (eSt) { void eSt; }
              mountLoggedInPendingHtml(buildApprovedStatusHtml());
              return;
            }
            if (next === 'rejected' || next === 'revoked') {
              clearLoggedInPendingSubmittedSession();
              mountLoggedInPendingHtml(next === 'revoked' ? buildRevokedStatusHtml() : buildRejectedStatusHtml());
              return;
            }
            if (next === 'processing') {
              mountLoggedInPendingHtml(buildProcessingStatusHtml());
              return;
            }
            if (next === 'eligible') {
              revealEligibleRegistrationForm(inlineRoot);
              stampResolvedRegistrationUi('eligible');
              return;
            }
            if (next === 'loading_error' || next === 'verifying' || next === 'unknown') {
              throw new Error('refresh_unverified');
            }
            if (next === 'pending') {
              mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
              if (msgEl && previousStatus === 'pending') {
                var unchanged = document.querySelector('[data-approvefy-status-refresh-msg]');
                if (unchanged) {
                  unchanged.hidden = false;
                  unchanged.textContent = t('statusRefreshUnchanged');
                }
              }
              return;
            }
            if (msgEl) {
              msgEl.hidden = false;
              msgEl.textContent = t('statusRefreshUnchanged');
            }
          })
          .catch(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            var errEl = document.querySelector('[data-approvefy-status-refresh-msg]');
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = t('statusRefreshError');
            }
          })
          .then(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            approvefyStatusRefreshInFlight = false;
            var liveBtn = document.querySelector('[data-approvefy-status-refresh="1"]');
            if (liveBtn) {
              liveBtn.disabled = false;
              liveBtn.removeAttribute('aria-busy');
              liveBtn.removeAttribute('aria-label');
              var spin = liveBtn.querySelector('.custom-btn-spinner');
              if (spin) spin.remove();
            }
            wireStatusRefreshHandlers(document);
          });
      });
    }

    /** Keep merchant sections visible. Status cards stay inside the registration block. */
    function hideThemePageIntroForPostSubmit() {
      try {
        var regBlock = document.querySelector('[data-approvefy-registration-block]');
        if (regBlock) regBlock.classList.add('approvefy-post-submit-success');
        else document.body.classList.add('approvefy-post-submit-success');
      } catch (eHideIntro) {
        void eHideIntro;
      }
    }

    function mountLoggedInPendingHtml(htmlStr) {
      if (!htmlStr) {
        approvefyLoadStatusModule().then(function (ok) {
          if (!ok || !approvefyStatusApi()) return;
          var next = classifyStatusFromConfig(config);
          if (next === 'approved') mountLoggedInPendingHtml(buildApprovedStatusHtml());
          else if (next === 'rejected' || next === 'revoked') mountLoggedInPendingHtml(next === 'revoked' ? buildRevokedStatusHtml() : buildRejectedStatusHtml());
          else if (next === 'processing') mountLoggedInPendingHtml(buildProcessingStatusHtml());
          else if (next === 'pending') mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
          else paintRegistrationLoadError(inlineRoot);
        });
        return;
      }
      var uiKind = htmlStr.indexOf('approvefy-status-panel--approved') !== -1
        ? 'approved'
        : htmlStr.indexOf('approvefy-status-panel--rejected') !== -1
          ? 'rejected'
          : htmlStr.indexOf('approvefy-status-panel--processing') !== -1
            ? 'processing'
            : htmlStr.indexOf('approvefy-status-panel--verifying') !== -1
              ? 'verifying'
              : 'pending';
      if (isInline && inlineRoot) {
        var pm = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!pm) return;
        paintStatusIntoMount(pm, htmlStr);
        markInlineRegistrationMounted(inlineRoot);
      } else {
        var ctn = document.getElementById('custom-registration-container');
        if (!ctn) {
          ctn = document.createElement('div');
          ctn.id = 'custom-registration-container';
          approvefyEnsureRegistrationRootClass(ctn);
          if (existingRegisterForm && existingRegisterForm.parentNode) {
            existingRegisterForm.parentNode.insertBefore(ctn, existingRegisterForm);
          } else {
            mainContent.insertBefore(ctn, mainContent.firstChild);
          }
        }
        ctn.outerHTML = htmlStr;
      }
      stampResolvedRegistrationUi(cfg.customerLoggedIn ? uiKind : 'guest_submitted');
      syncRegisterPageVisibility(existingRegisterForm);
      hideThemePageIntroForPostSubmit();
      try { wireStatusRefreshHandlers(document); } catch (eWire) { void eWire; }
      try { wireStatusLogoutHandlers(document); } catch (eOut) { void eOut; }
    }

    function wireStatusLogoutHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var link = scope.querySelector('[data-approvefy-status-logout="1"]');
      if (!link || link.__approvefyStatusLogoutBound) return;
      link.__approvefyStatusLogoutBound = true;
      link.addEventListener('click', function () {
        try { clearStoredApprovalConfigCache(); } catch (eCache) { void eCache; }
        try { clearLoggedInPendingSubmittedSession(); } catch (ePend) { void ePend; }
        try { clearApprovefyPendingPostLogin(); } catch (ePost) { void ePost; }
      });
    }

    var preferLoginTab =
      typeof window !== 'undefined' &&
      window.location.search &&
      /[?&](?:view=login|show=login|login=1)(?:&|$)/i.test(window.location.search);
    if (preferLoginTab && isRegisterPage && !isInline && !cfg.customerLoggedIn) {
      window.location.assign(shopifyLoginHref);
      return;
    }

    if (customerAlreadyApproved) {
      clearLoggedInPendingSubmittedSession();
      var approvedHTML = buildApprovedStatusHtml();
      if (isInline && inlineRoot) {
        var approvedMount = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!approvedMount) return;
        paintStatusIntoMount(approvedMount, approvedHTML);
        markInlineRegistrationMounted(inlineRoot);
        stampResolvedRegistrationUi('approved');
        syncRegisterPageVisibility(existingRegisterForm);
        hideThemePageIntroForPostSubmit();
        try { wireStatusRefreshHandlers(document); } catch (eApprWire) { void eApprWire; }
        try { wireStatusLogoutHandlers(document); } catch (eApprOut) { void eApprOut; }
        return;
      }
      mountLoggedInPendingHtml(approvedHTML);
      return;
    }

    // Do not treat Shopify tag `status:pending` alone as "form already submitted": the
    // customers_create webhook tags new accounts before they fill this form, which would
    // hide the form prematurely. Show this screen only when the server authoritatively
    // reports a pending registration for this logged-in customer. Browser session flags
    // must never paint "Application under review" after refresh.
    var casPendingGate = config && config.customerApprovalSettings;
    var pendingFromServer =
      config && Object.prototype.hasOwnProperty.call(config, 'loggedInCustomerHasPendingRegistration')
        ? config.loggedInCustomerHasPendingRegistration
        : undefined;
    if (cfg.customerLoggedIn && pendingFromServer === false) {
      clearLoggedInPendingSubmittedSession();
    }
    var showLoggedInPendingSubmittedView =
      cfg.customerLoggedIn &&
      registrationUiState !== 'approved' &&
      registrationUiState !== 'rejected' &&
      registrationUiState !== 'processing' &&
      (registrationUiState === 'pending' || pendingFromServer === true);
    if (showLoggedInPendingSubmittedView) {
      mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
      return;
    }

    var customerAuthMeta = (config && config.customerAuth) || {};
    var accountVersion = String(customerAuthMeta.accountVersion || 'unknown').toLowerCase();
    var experienceState = String(
      customerAuthMeta.experienceState || (cfg.customerLoggedIn ? '' : 'guest')
    );
    if (cfg.customerLoggedIn && !experienceState) {
      paintRegistrationLoadError(inlineRoot);
      return;
    }
    var shopifyFirstSignInContinueUrl = readShopifyFirstSignInContinueUrl();
    var rawQueryReturnTo = '';
    try {
      rawQueryReturnTo = String(new URLSearchParams(window.location.search || '').get('return_to') || '').trim();
    } catch (eRtRead) {
      rawQueryReturnTo = '';
    }
    // Prefer relative storefront return_to; never treat Shopify's absolute continue URL as login return_to.
    var relativeQueryReturnTo =
      rawQueryReturnTo && rawQueryReturnTo.indexOf('/') === 0 && rawQueryReturnTo.indexOf('//') !== 0
        ? rawQueryReturnTo
        : '';
    var postLoginReturnTo = stripApprovefyLocalePrefix(
      sanitizeApprovefyReturnTo(
        relativeQueryReturnTo || customerAuthMeta.postLoginRedirectPath || '/',
        customerAuthMeta.postLoginRedirectPath || '/',
      ),
      customerAuthMeta.postLoginRedirectPath || '/',
    );
    window.__approvefyShopifyFirstSignInContinueUrl = shopifyFirstSignInContinueUrl;
    if (cfg.customerLoggedIn) {
      clearApprovefyPendingPostLogin();
    }

    // Authoritative server-side authenticated customer status views (when logged in)
    if (
      cfg.customerLoggedIn &&
      (experienceState === 'approval_processing' ||
        experienceState === 'manual_review_required' ||
        experienceState === 'rejected' ||
        experienceState === 'revoked' ||
        experienceState === 'revocation_incomplete' ||
        experienceState === 'approved_b2b_verified' ||
        experienceState === 'approved_wholesale' ||
        experienceState === 'registration_pending')
    ) {
      var statusHtml = '';
      if (
        experienceState === 'approved_b2b_verified' ||
        experienceState === 'approved_wholesale'
      ) {
        statusHtml = buildApprovedStatusHtml();
      } else if (experienceState === 'revoked') {
        statusHtml = buildRevokedStatusHtml();
      } else if (experienceState === 'rejected') {
        statusHtml = buildRejectedStatusHtml();
      } else if (
        experienceState === 'approval_processing' ||
        experienceState === 'revocation_incomplete'
      ) {
        statusHtml = buildProcessingStatusHtml();
      } else {
        // manual_review_required + registration_pending
        statusHtml = buildLoggedInPendingSubmittedHtml();
      }
      if (statusHtml) {
        mountLoggedInPendingHtml(statusHtml);
        return;
      }
    }

    if (cfg.customerLoggedIn && registrationUiState !== 'eligible') {
      paintRegistrationLoadError(inlineRoot);
      return;
    }
    if (cfg.customerLoggedIn) {
      revealEligibleRegistrationForm(inlineRoot);
      stampResolvedRegistrationUi('eligible');
    }

    var showAuthTabs =
      !!(casPendingGate && casPendingGate.showAuthTabsOnRegistration !== false);
    var authTabsHtml = '';
    var loginPanelHtml = '';
    var initialTab = !cfg.customerLoggedIn ? resolveApprovefyInitialAuthTab() : resolveLoggedInAccountTab();

    if (showAuthTabs) {
      if (cfg.customerLoggedIn) {
        var accountSelected = initialTab === 'login';
        var accountEmail = typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '';
        authTabsHtml =
          '<div class="approvefy-auth-tabs" role="tablist">' +
            '<button type="button" role="tab" id="approvefy-tab-login" class="approvefy-auth-tab' + (accountSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (accountSelected ? 'true' : 'false') + '" data-approvefy-tab="login">' + escapeHtml(t('myAccount')) + '</button>' +
            '<button type="button" role="tab" id="approvefy-tab-register" class="approvefy-auth-tab' + (!accountSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (!accountSelected ? 'true' : 'false') + '" data-approvefy-tab="register">' + escapeHtml(t('signUpTab')) + '</button>' +
          '</div>';
        loginPanelHtml =
          '<div id="approvefy-panel-login" class="approvefy-account-panel" role="tabpanel"' + (accountSelected ? '' : ' hidden') + '>' +
            '<h2 class="approvefy-account-panel__title">' + escapeHtml(t('yourAccountHeading')) + '</h2>' +
            '<p class="approvefy-account-panel__status">' + escapeHtml(t('accountSignedInSuccess')) + '</p>' +
            '<p class="approvefy-status-panel__kicker">' + escapeHtml(t('statusAccountLabel')) + '</p>' +
            '<p class="approvefy-status-panel__meta">' + escapeHtml(accountEmail) + '</p>' +
            '<p class="approvefy-status-panel__kicker">' + escapeHtml(t('accountApplicationLabel')) + '</p>' +
            '<p class="approvefy-status-panel__meta">' + escapeHtml(t('accountApplicationNotSubmitted')) + '</p>' +
            '<p class="approvefy-account-panel__status">' + escapeHtml(t('accountUnregisteredDescription')) + '</p>' +
            '<div class="approvefy-account-panel__actions">' +
              '<button type="button" class="custom-submit-btn" data-approvefy-complete-registration="1">' + escapeHtml(t('completeB2bRegistration')) + '</button>' +
              '<a class="approvefy-status-panel__logout approvefy-account-panel__logout" href="' + escapeHtml(storefrontLogoutHref()) + '" data-approvefy-status-logout="1">' + escapeHtml(t('accountLogout')) + '</a>' +
            '</div>' +
          '</div>';
      } else {
        var loginSelected = initialTab === 'login';
        var tabsAria = escapeHtml(t('logInTab') + ' / ' + t('signUpTab'));
        var loginHrefClassic = buildApprovefyShopifyLoginHref({
          accountVersion: 'classic',
          returnTo: postLoginReturnTo,
          accountLoginUrl: cfg.accountLoginUrl,
          localePrefix: extractApprovefyLocalePrefix(window.location.pathname || '/'),
        });
        authTabsHtml =
          '<div class="approvefy-auth-tabs" role="tablist" aria-label="' + tabsAria + '">' +
            '<button type="button" role="tab" id="approvefy-tab-login" class="approvefy-auth-tab' + (loginSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (loginSelected ? 'true' : 'false') + '" aria-controls="approvefy-panel-login" tabindex="' + (loginSelected ? '0' : '-1') + '" data-approvefy-tab="login">' + escapeHtml(t('logInTab')) + '</button>' +
            '<button type="button" role="tab" id="approvefy-tab-register" class="approvefy-auth-tab' + (!loginSelected ? ' approvefy-auth-tab--active' : '') + '" aria-selected="' + (!loginSelected ? 'true' : 'false') + '" aria-controls="approvefy-panel-register" tabindex="' + (!loginSelected ? '0' : '-1') + '" data-approvefy-tab="register">' + escapeHtml(t('signUpTab')) + '</button>' +
          '</div>';

        var loginHead =
          '<div id="approvefy-panel-login" class="approvefy-login-panel" role="tabpanel" aria-labelledby="approvefy-tab-login"' + (loginSelected ? '' : ' hidden') + '>' +
            '<h2 class="approvefy-login-panel__title">' + escapeHtml(t('logInHeading')) + '</h2>' +
            '<p class="approvefy-login-panel__desc">' + escapeHtml(t(accountVersion === 'classic' ? 'loginClassicDescription' : 'loginOtpDescription')) + '</p>';
        if (accountVersion === 'classic') {
          loginPanelHtml = loginHead +
            '<a class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1" href="' + escapeHtml(loginHrefClassic) + '">' + escapeHtml(t('continueToSignIn')) + '</a>' +
            '</div>';
        } else {
          loginPanelHtml = loginHead +
            '<form id="approvefy-otp-login-form" class="approvefy-login-form" novalidate>' +
              '<div class="custom-form-field">' +
                '<label for="approvefy-login-email">' + escapeHtml(tLocalized('emailAddress', 'email')) + ' <span class="required" aria-hidden="true">*</span></label>' +
                '<input id="approvefy-login-email" name="login_email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="' + escapeHtml(tOr('email', 'Email')) + '" aria-describedby="approvefy-login-error" required />' +
                '<div id="approvefy-login-error" class="custom-field-error" role="alert" hidden></div>' +
              '</div>' +
              '<button type="submit" class="custom-submit-btn approvefy-login-panel__cta" data-approvefy-intentional-login="1">' + escapeHtml(t('continueToSignIn')) + '</button>' +
            '</form>' +
            '</div>';
        }
      }
    }

    const formHTML = '<div id="custom-registration-container" class="approvefy-registration ap-w-full" data-approvefy-registration-root="">' +
      authTabsHtml + loginPanelHtml +
      '<div id="approvefy-panel-register" role="tabpanel" aria-labelledby="approvefy-tab-register"' + (showAuthTabs && initialTab === 'login' ? ' hidden' : '') + '>' +
      formHeaderHtml +
      '<form id="custom-registration-form" class="custom-registration-form-el" novalidate>' +
      '<div class="afy-hp" aria-hidden="true" inert style="position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);opacity:0;pointer-events:none">' +
      '<label for="afy_hp_extra">Company website</label>' +
      '<input type="text" id="afy_hp_extra" name="afy_hp_extra" value="" tabindex="-1" autocomplete="new-password" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="none" />' +
      '<input type="hidden" name="afy_form_rendered_at" value="' + Date.now() + '" /></div>' +
      formFieldsHTML + stepNavHTML +
      '<button type="submit" class="custom-submit-btn form-final-step" id="custom-submit-btn" ' + (stepCount > 1 ? 'style="display:none"' : '') + '>' +
      '<span id="btn-text">' + escapeHtml(submitLabel) + '</span>' +
      '<span id="btn-loading" class="custom-btn-loading" style="display:none;"><span class="custom-btn-spinner" aria-hidden="true"></span><span>' + escapeHtml(t('processing')) + '</span></span>' +
      '</button></form><div class="custom-message approvefy-form-footer-message" id="custom-message"></div></div></div>';
    
    // Apply appearance styles before mount so cold loads do not flash/rescale after first paint.
    // Liquid-first: refresh only when api.config returns the shared root selector contract
    // (fixes legacy exact-id CSS without restoring obsolete card chrome).
    if (liquidEnhanceOnly) {
      try {
        if (backendCustomCss && typeof backendCustomCss === 'string' && backendCustomCss.trim().length > 0) {
          refreshThemeCssFromConfig(backendCustomCss);
        }
      } catch (eRefreshCss) {
        /* ignore */
      }
    } else {
      try {
        if (backendCustomCss && typeof backendCustomCss === 'string' && backendCustomCss.trim().length > 0) {
          upsertPageThemeCss(scopeThemeCssToForm(backendCustomCss));
        } else {
          var existingThemeStyle = document.getElementById('customer-approval-theme-style');
          if (existingThemeStyle) existingThemeStyle.remove();
        }
      } catch (e) {
        /* ignore */
      }
    }

