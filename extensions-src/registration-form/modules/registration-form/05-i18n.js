  function normalizeStorefrontLocalePrimary(raw) {
    var code = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/_/g, '-');
    if (!code) return '';
    var primary = code.split('-')[0] || '';
    return /^[a-z]{2}$/.test(primary) ? primary : '';
  }
  function detectStorefrontLocale() {
    try {
      var pathMatch = window.location.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i);
      var fromPath = pathMatch && normalizeStorefrontLocalePrimary(pathMatch[1]);
      if (fromPath) return fromPath;
    } catch (ePath) { void ePath; }
    try {
      var sl = window.Shopify && window.Shopify.locale;
      var fromSl = normalizeStorefrontLocalePrimary(
        typeof sl === 'string' ? sl : (sl && (sl.active || sl.iso_code || sl.isoCode || sl.language))
      );
      if (fromSl) return fromSl;
    } catch (eShopifyLoc) { void eShopifyLoc; }
    try {
      return normalizeStorefrontLocalePrimary(document.documentElement.lang) || 'en';
    } catch (eHtml) { return 'en'; }
  }
  var locale = detectStorefrontLocale();
  var localeConfigRequestId = 0;

  function readRegistrationFormConfig() {
    return window.__REGISTRATION_FORM_CONFIG__ || {};
  }
  function readEmbedFormId() {
    // The block this runtime mounts owns the selection; the page global is last-block-wins.
    var block = document.querySelector('[data-approvefy-registration-block]');
    if (block && block.hasAttribute('data-approvefy-form-id-setting')) {
      return String(block.getAttribute('data-approvefy-form-id-setting') || '').trim();
    }
    var id = readRegistrationFormConfig().embedFormId;
    return typeof id === 'string' ? id.trim() : '';
  }
  function buildFormIdParam() {
    var id = readEmbedFormId();
    return id ? '&formId=' + encodeURIComponent(id) : '';
  }
  var cfg = readRegistrationFormConfig();
  var themeEditorPreviewParam =
    (typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode) ? '&themeEditorPreview=1' : '';
  var CONFIG_FETCH_TIMEOUT_MS = 12000;

  var approvefyConfigAbort = null;
  function nextConfigAbortSignal() {
    try {
      if (approvefyConfigAbort) approvefyConfigAbort.abort();
    } catch (eAbortPrev) {
      void eAbortPrev;
    }
    approvefyConfigAbort = typeof AbortController === 'function' ? new AbortController() : null;
    return approvefyConfigAbort ? approvefyConfigAbort.signal : undefined;
  }
  function fetchConfigWithTimeout(url, fetchOpts, timeoutMs) {
    var opts = fetchOpts || {};
    var signal = opts.signal;
    var key = approvefyConfigInflightKey(url);
    var shared = approvefyConfigInflight[key];
    if (!shared) {
      // The shared request never takes a caller's AbortSignal: aborting one block must not cancel another's.
      shared = fetchConfigNetworkWithTimeout(
        url,
        { cache: opts.cache || 'no-store', credentials: opts.credentials || 'same-origin' },
        timeoutMs
      );
      approvefyConfigInflight[key] = shared;
      var release = function () {
        if (approvefyConfigInflight[key] === shared) delete approvefyConfigInflight[key];
      };
      shared.then(release, release);
    }
    var own = shared.then(approvefyCloneConfig);
    if (!signal) return own;
    return new Promise(function (resolve, reject) {
      function onAbort() {
        var abortErr = new Error('Approvefy config request aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      }
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      own.then(
        function (data) {
          signal.removeEventListener('abort', onAbort);
          resolve(data);
        },
        function (err) {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  }
  function fetchConfigNetworkWithTimeout(url, fetchOpts, timeoutMs) {
    return withConfigTimeout(
      fetch(url, fetchOpts || { cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('Approvefy config failed');
        return r.json();
      }),
      timeoutMs,
    );
  }

  function withConfigTimeout(promise, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    var timer = 0;
    return Promise.race([
      promise,
      new Promise(function (_resolve, reject) {
        timer = setTimeout(function () {
          reject(new Error('Approvefy timeout'));
        }, ms);
      }),
    ]).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  // Backend translations (from Settings) - set after config fetch. When set, these override fallbacks.
  var backendTranslations = null;
  // Custom CSS coming from app backend Appearance tab
  var backendCustomCss = '';
  /* Classic Customer Accounts only — updated when api.config customerAuth loads. Fail closed. */
  var collectRegistrationPasswordFlag = false;
  var passwordPolicyConfig = null;

  // Map frontend t() keys to backend translation keys (snake_case)
  var UI_KEY_TO_BACKEND = {
    previous: 'step_previous',
    next: 'step_next',
    stepOf: 'step_label',
    of: 'step_of',
    registrationFailed: 'error_message',
    uploadHint: 'upload_hint',
    newsletterOptionYes: 'newsletter_option_yes',
    newsletterOptionEmail: 'newsletter_option_email',
    newsletterOptionSms: 'newsletter_option_sms',
    newsletterOptionWhatsapp: 'newsletter_option_whatsapp',
    registrationSaveFailed: 'registration_save_failed'
  };
  // Map API field label (English) to backend translation key for field labels
  var LABEL_TO_KEY = {
    'First Name': 'first_name', 'Last Name': 'last_name', 'Email': 'email', 'Password': 'password',
    'Phone Number': 'phone', 'Phone': 'phone', 'Company Name': 'company', 'Company': 'company',
    'Company ID': 'company_id', 'Tax ID': 'tax_id',
    'Address': 'address', 'Address Line 2': 'address_line_2', 'City': 'city', 'State / Province': 'state', 'State': 'state',
    'Country': 'country', 'Zip / Postal Code': 'zip_code', 'Zip Code': 'zip_code',
    'Preferred Language': 'language', 'Street address': 'street_address',
    'Subscribe to newsletter': 'newsletter_label'
  };

  var UNDER_REVIEW_DEFAULT_MSG = 'Thank you for registering. Our team is reviewing your business information. You can refresh this page to check for updates.';
  var CLASSIC_PENDING_DEFAULT_MSG =
    'Thank you for registering. Your application is under review. You cannot log in until the store approves your account. After approval, check your email and select Activate Account & Set Password, then log in with the password you create.';
  var CLASSIC_APPROVED_DEFAULT_MSG =
    'Your registration has been approved. Check your email, select Activate Account & Set Password, then log in with the password you create.';
  var CLASSIC_PASSWORD_PENDING_DEFAULT_MSG =
    'Thank you for registering. Your application is under review. You cannot log in until the store approves your account.';
  var CLASSIC_PASSWORD_APPROVED_DEFAULT_MSG =
    'Your registration has been approved. You can log in with your email and password.';
  var APP_UNDER_REVIEW_HEADING = 'Application under review';
  var PLAN_LIMIT_DEFAULT_MSG = 'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
  var TRANSLATIONS = {
    en: {
      processing: 'Processing...',
      previous: 'Previous step',
      next: 'Next step',
      submit: 'Submit',
      stepOf: 'Step',
      of: 'of',
      createYourAccount: 'Create Your Account',
      formDescription: 'Please fill out the information below. Your registration will be reviewed by our team.',
      b2bCompanyHeading: 'B2B Company',
      b2bCompanyDescription:
        'Please fill out the information below to register your company. Your application will be reviewed by our team.',
      formNotConfigured: 'Registration form is not configured yet. Please contact the store owner.',
      formUnavailable: 'This registration form is no longer available.',
      selectPlaceholder: 'Select...',
      selectCountry: 'Select country',
      searchCountry: 'Search country...',
      phonePlaceholder: 'Phone number',
      addressPlaceholder: 'Enter your address',
      uploadClickOrDrag: 'Click or drag to upload',
      uploadProgress: 'Uploading',
      uploadComplete: 'Upload complete',
      uploadVerifying: 'Verifying upload…',
      uploadVerifyFailed: 'Upload verification failed.',
      uploadRetry: 'Retry',
      uploadRemove: 'Remove',
      uploadIncompleteBlock: 'Please wait for file uploads to finish before submitting.',
      selectFile: 'Click or drag to upload',
      filesSelected: 'files selected',
      registrationSuccess: 'Registration successful! Redirecting...',
      success_message: UNDER_REVIEW_DEFAULT_MSG,
      registrationFailed: 'Registration failed. Please try again.',
      errorOccurred: 'An error occurred. Please try again.',
      invalidResponse: 'Invalid response from server',
      heading: 'Heading',
      phoneAlreadyRegistered: 'This phone number is already registered. Please use a different number.',
      registrationSaveFailed: 'Unable to save your application. Please contact the store for help.',
      phoneRequired: 'Phone number is required.',
      invalidPhone: 'Enter a valid phone number.',
      phoneTooLong: 'Phone number cannot exceed 15 digits.',
      openCalendar: 'Choose date',
      chooseDate: 'Choose date',
      invalidDateFormat: 'Please enter the date in the correct format.',
      checkboxMinRequired: 'Please select at least {min} option(s) for "{label}".',
      fileRequired: 'This file is required.',
      fileTypeError: 'Only JPG, PNG, and PDF files are allowed.',
      fileSizeError: 'File size must be under {max} MB.',
      fileCountError: 'You can upload a maximum of {max} file(s).',
      thisField: 'This field',
      uploadHintMax: 'JPG, PNG, PDF — Max {max} MB',
      fieldRequired: 'This field is required.',
      invalidEmailFormat: 'Please enter a valid email address.',
      invalidPostalCode: 'Enter a valid postal code for the selected country.',
      approvedAccountHeading: 'Your account is approved',
      approvedAccountMessage: 'Your registration has been approved. You can now access your customer account.',
      registrationPendingHeading: APP_UNDER_REVIEW_HEADING,
      registrationPendingMessage: UNDER_REVIEW_DEFAULT_MSG,
      pendingSubmittedAccountMessage: UNDER_REVIEW_DEFAULT_MSG,
      myAccount: 'My account',
      continueShopping: 'Continue shopping',
      checkApplicationStatus: 'Check application status',
      returnToStore: 'Return to store',
      refreshStatus: 'Refresh status',
      accountLogout: 'Log out',
      statusBadgePending: 'Under review',
      statusBadgeProcessing: 'Processing',
      statusBadgeApproved: 'Approved',
      statusBadgeRejected: 'Rejected',
      statusBadgeRevoked: 'Revoked',
      statusBadgeVerifying: 'Verifying',
      statusStepSignedIn: 'Account signed in',
      statusStepSubmitted: 'Application submitted',
      statusStepValidation: 'Application review',
      statusStepComplete: 'Complete',
      statusStepCurrent: 'In progress',
      statusStepUpcoming: 'Upcoming',
      statusAccountLabel: 'Registered account',
      statusSignedIn: 'Signed in',
      statusB2bLabel: 'B2B access',
      statusB2bAfterApproval: 'Available after approval',
      statusB2bRestricted: 'B2B access not authorized',
      statusB2bAuthorized: 'B2B access authorized',
      emailApprovalRemovedContactSupport: 'Your account no longer shows as approved. Please contact support.',
      statusVerificationHeading: 'Verifying your account',
      statusVerificationMessage: 'We are verifying your account status. Please wait or try again.',
      yourAccountHeading: 'Your account',
      accountSignedInSuccess: 'Successfully signed in',

      accountApplicationLabel: 'B2B application',
      accountApplicationNotSubmitted: 'Not submitted',
      accountUnregisteredDescription: 'Complete your B2B registration to access wholesale prices.',

      completeB2bRegistration: 'Complete B2B registration',
      verificationUnavailableHeading: 'Unable to verify your account.',
      verificationUnavailableMessage:
        'Account status could not be verified. Access stays restricted.',

      applicationProcessingHeading: APP_UNDER_REVIEW_HEADING,
      applicationProcessingMessage:
        'Your application is still being processed. Please check back later.',
      applicationRejectedHeading: 'Application not approved',
      statusRefreshChecking: 'Checking status…',
      statusRefreshError: 'We could not refresh your status. Please try again.',
      statusRefreshUnchanged: 'Your application is still under review.',
      progressComplete: '{pct}% complete',
      signUpTab: 'Sign up',
      logInTab: 'Log in',
      logInHeading: 'Welcome back',
      continueToSignIn: 'Continue to sign in',
      loginClassicDescription: 'Sign in securely using your store customer account on Shopify.',
      loginOtpDescription: 'Enter your email address to receive a secure one-time verification code.',
      emailAddress: 'Email address',
      email: 'Email',
      emailAlreadyPendingRegistration: 'This customer is already registered. Approval is pending.',
      emailRegistrationRejected: 'We have rejected this email. Please contact us.',
      emailRegistrationRejectedLead: 'We have rejected this email. Please',
      emailApprovalRemovedContactSupport:
        'Your account no longer shows as approved. Please contact support.',
      emailApprovalRemovedLead:
        'Your account no longer shows as approved in our records. Please',
      contactSupport: 'Contact support',
      contactUs: 'Contact us'
    }
  };
  Object.keys(TRANSLATIONS.en).forEach(function (k) {
    if (!UI_KEY_TO_BACKEND[k]) UI_KEY_TO_BACKEND[k] = k.replace(/[A-Z]/g, function (c) { return '_' + c.toLowerCase(); });
  });

  var FIELD_LABEL_BY_LOCALE = {};
  var approvefyI18nModulePromise = null;
  function approvefyApplyLazyI18nPack() {
    var pack = window.__approvefyStorefrontI18n;
    if (!pack || typeof pack !== 'object') return;
    if (pack.translations && typeof pack.translations === 'object') {
      Object.assign(TRANSLATIONS, pack.translations);
    }
    if (pack.fieldLabelsByLocale && typeof pack.fieldLabelsByLocale === 'object') {
      FIELD_LABEL_BY_LOCALE = pack.fieldLabelsByLocale;
    }
  }
  function approvefyLoadI18nModule() {
    if (locale === 'en' && !(cfg && cfg.locale && String(cfg.locale).toLowerCase().indexOf('en') !== 0)) {
      return Promise.resolve();
    }
    if (TRANSLATIONS[locale] && FIELD_LABEL_BY_LOCALE[locale]) return Promise.resolve();
    if (approvefyI18nModulePromise) return approvefyI18nModulePromise;
    var url = typeof window.__APPROVEFY_I18N_JS_URL === 'string' ? window.__APPROVEFY_I18N_JS_URL.trim() : '';
    if (!url) return Promise.resolve();
    approvefyI18nModulePromise = approvefyLoadScriptOnce(url).then(function (loaded) {
      if (loaded) approvefyApplyLazyI18nPack();
      else approvefyI18nModulePromise = null;
    });
    return approvefyI18nModulePromise;
  }

  function approvefyStatusModuleUrl() {
    var src = '';
    try {
      var nodes = document.querySelectorAll('script[src]');
      for (var i = nodes.length - 1; i >= 0; i--) {
        var href = String(nodes[i].src || '');
        if (
          /registration-form\.js(?:\?|$)/.test(href) &&
          href.indexOf('registration-form-i18n') === -1 &&
          href.indexOf('registration-form-upload') === -1 &&
          href.indexOf('registration-form-status') === -1 &&
          href.indexOf('registration-form-fields') === -1
        ) {
          src = href;
          break;
        }
      }
    } catch (eStatusUrl) {
      void eStatusUrl;
    }
    return src ? src.replace(/registration-form\.js/, 'registration-form-status.js') : '';
  }
  var approvefyStatusModulePromise = null;
  function approvefyLoadStatusModule() {
    if (typeof window.__approvefyStatusFactory === 'function') return Promise.resolve(true);
    if (approvefyStatusModulePromise) return approvefyStatusModulePromise;
    var url = approvefyStatusModuleUrl();
    if (!url) return Promise.resolve(false);
    approvefyStatusModulePromise = approvefyLoadScriptOnce(url).then(function (loaded) {
      if (!loaded || typeof window.__approvefyStatusFactory !== 'function') {
        approvefyStatusModulePromise = null;
        return false;
      }
      return true;
    });
    return approvefyStatusModulePromise;
  }

  function approvefyFieldsModuleUrl() {
    var src = '';
    try {
      var nodes = document.querySelectorAll('script[src]');
      for (var i = nodes.length - 1; i >= 0; i--) {
        var href = String(nodes[i].src || '');
        if (
          /registration-form\.js(?:\?|$)/.test(href) &&
          href.indexOf('registration-form-i18n') === -1 &&
          href.indexOf('registration-form-upload') === -1 &&
          href.indexOf('registration-form-status') === -1 &&
          href.indexOf('registration-form-fields') === -1
        ) {
          src = href;
          break;
        }
      }
    } catch (eFieldsUrl) {
      void eFieldsUrl;
    }
    return src ? src.replace(/registration-form\.js/, 'registration-form-fields.js') : '';
  }
  var approvefyFieldsModulePromise = null;
  function approvefyLoadFieldsModule() {
    if (typeof window.__approvefyFieldsFactory === 'function') return Promise.resolve(true);
    if (approvefyFieldsModulePromise) return approvefyFieldsModulePromise;
    var url = approvefyFieldsModuleUrl();
    if (!url) return Promise.resolve(false);
    approvefyFieldsModulePromise = approvefyLoadScriptOnce(url).then(function (loaded) {
      if (!loaded || typeof window.__approvefyFieldsFactory !== 'function') {
        approvefyFieldsModulePromise = null;
        return false;
      }
      return true;
    });
    return approvefyFieldsModulePromise;
  }
  var approvefyFieldsApiCache = null;
  function approvefyFieldsApi() {
    if (approvefyFieldsApiCache) return approvefyFieldsApiCache;
    if (typeof window.__approvefyFieldsFactory !== 'function') return null;
    approvefyFieldsApiCache = window.__approvefyFieldsFactory({
      sanitizeCompanyTaxConfig: sanitizeCompanyTaxConfig,
      getConditionalFieldKey: getConditionalFieldKey,
      escapeHtml: escapeHtml,
      translateFieldHelpText: translateFieldHelpText,
      translateLabel: translateLabel,
      translateFieldPlaceholder: translateFieldPlaceholder,
      explicitTrans: explicitTrans,
      translateFieldOption: translateFieldOption,
      getInputType: getInputType,
      getFieldName: getFieldName,
      t: t,
      get shopCountryCode() { return shopCountryCode; },
      buildPhoneNativeSelectHTML: buildPhoneNativeSelectHTML,
      readOptionParts: readOptionParts,
      CHEVRON_SVG_HTML: CHEVRON_SVG_HTML,
      resolveTextFieldPlaceholder: resolveTextFieldPlaceholder,
      getCountryOptionsForAddressField: getCountryOptionsForAddressField,
      pickDefaultCountryForField: pickDefaultCountryForField,
      getLocalizedCountryName: getLocalizedCountryName,
      approvefyFlagSrc: approvefyFlagSrc,
      buildCountryPanelInnerHtml: buildCountryPanelInnerHtml,
      DATE_FORMAT_PLACEHOLDERS: DATE_FORMAT_PLACEHOLDERS,
      buildDatePickerTailHtml: buildDatePickerTailHtml,
      LABEL_TO_KEY: LABEL_TO_KEY,
      getEnabledFormFields: getEnabledFormFields
    });
    return approvefyFieldsApiCache;
  }
  async function approvefyEnsureFieldsModule() {
    var loaded = await approvefyLoadFieldsModule();
    return !!(loaded && approvefyFieldsApi());
  }

  approvefyLoadI18nModule();
  function chromeOverrideFromPack(pack, key) {
    if (pack && Object.prototype.hasOwnProperty.call(pack, key) && pack[key] != null) {
      return String(pack[key]);
    }
    return null;
  }
  function t(key) {
    if (backendTranslations) {
      var backKey = UI_KEY_TO_BACKEND[key] || key;
      var hasExplicit =
        Object.prototype.hasOwnProperty.call(backendTranslations, backKey) ||
        Object.prototype.hasOwnProperty.call(backendTranslations, key);
      var val = Object.prototype.hasOwnProperty.call(backendTranslations, backKey)
        ? backendTranslations[backKey]
        : backendTranslations[key];
      var str = val != null ? String(val).trim() : '';
      if (hasExplicit && str === '') return '';
      if (str !== '' && str !== key && str !== backKey) {
        // Skip English built-ins wrongly stored in non-English translation packs.
        var enLine = TRANSLATIONS.en && TRANSLATIONS.en[key];
        if (!(locale !== 'en' && enLine && str === enLine)) {
          return str;
        }
      }
    }
    var locLine = TRANSLATIONS[locale] && TRANSLATIONS[locale][key];
    if (locLine) return locLine;
    return TRANSLATIONS.en[key] || key;
  }
  function tOr(key, fallback) {
    var v = t(key);
    return (!v || v === key) ? fallback : v;
  }

  /** Newer copy keys: untranslated non-English locales use `fallbackKey` (or nothing) instead of English. */
  function tLocalized(key, fallbackKey) {
    var value = t(key);
    if (locale !== 'en' && value === TRANSLATIONS.en[key]) return fallbackKey ? t(fallbackKey) : '';
    return value;
  }
  // If server sends an error key (snake_case or camelCase), return translated message; else return msg as-is
  function translateError(msg) {
    if (!msg || typeof msg !== 'string') return msg;
    var trimmed = msg.trim();
    var uiKey = null;
    if (trimmed === TRANSLATIONS.en.registrationSaveFailed) {
      uiKey = 'registrationSaveFailed';
    } else if (TRANSLATIONS.en[trimmed]) uiKey = trimmed;
    else {
      for (var k in UI_KEY_TO_BACKEND) { if (UI_KEY_TO_BACKEND[k] === trimmed) { uiKey = k; break; } }
    }
    if (uiKey) {
      var out = t(uiKey);
      if (out && out !== uiKey && out !== trimmed) return out;
      var locLine = TRANSLATIONS[locale] && TRANSLATIONS[locale][uiKey];
      if (locLine && locLine !== uiKey) return locLine;
      var enLine = TRANSLATIONS.en && TRANSLATIONS.en[uiKey];
      if (enLine && enLine !== uiKey) return enLine;
      return trimmed;
    }
    return trimmed;
  }
  function explicitTrans(key) {
    if (!backendTranslations || !key || !Object.prototype.hasOwnProperty.call(backendTranslations, key)) return null;
    return backendTranslations[key] == null ? '' : String(backendTranslations[key]);
  }
  function normTransTypeKey(ft) {
    var k = ft && String(ft).trim().toLowerCase().replace(/\s+/g, '_');
    return k === 'newsletter' ? 'newsletter_label' : (k || '');
  }
  function translateLabel(label, translationKey, fieldType) {
    if (!label && !translationKey && !fieldType) return '';
    var trimmed = String(label || '').trim();
    if (backendTranslations) {
      var typeKey = normTransTypeKey(fieldType);
      var hit = explicitTrans(translationKey && String(translationKey).trim());
      if (hit === null) hit = explicitTrans(typeKey);
      if (hit === null && typeKey === 'address2') hit = explicitTrans('address_line_2');
      if (hit === null && !fieldType) hit = explicitTrans(LABEL_TO_KEY[trimmed] || LABEL_TO_KEY[label]);
      if (hit !== null) return hit;
    }
    var locLabels = FIELD_LABEL_BY_LOCALE[locale];
    if (locLabels && LABEL_TO_KEY[trimmed]) {
      var mapped = locLabels[trimmed] || locLabels[label];
      if (mapped) return mapped;
    }
    return label;
  }

  function lookupFieldTransSuffix(field, suffix) {
    if (!backendTranslations || !field) return null;
    var tk = field.translationKey && String(field.translationKey).trim();
    var keyed = tk ? explicitTrans(tk + suffix) : null;
    if (keyed !== null) return keyed;
    var typeKey = normTransTypeKey(field.type);
    return typeKey ? explicitTrans(typeKey + suffix) : null;
  }

  function translateFieldHelpText(field) {
    if (!field) return '';
    var help = field.helpText != null ? String(field.helpText).trim() : '';
    if (!help) return '';
    var translatedHelp = lookupFieldTransSuffix(field, '_help');
    return translatedHelp !== null ? translatedHelp : help;
  }

  function readOptionParts(opt, optionIndex) {
    if (opt && typeof opt === 'object') {
      var text = opt.label != null ? String(opt.label) : (opt.text != null ? String(opt.text) : (opt.value != null ? String(opt.value) : ''));
      var id = opt.id != null ? String(opt.id).trim() : '';
      return { text: text, id: id, index: optionIndex };
    }
    return { text: opt != null ? String(opt) : '', id: '', index: optionIndex };
  }

  function translateFieldOption(field, opt, optionIndex) {
    var parts = readOptionParts(opt, optionIndex);
    var raw = parts.text;
    if (!backendTranslations) return raw;
    var tk = field && field.translationKey && String(field.translationKey).trim();
    var byId = tk && parts.id ? explicitTrans(tk + '_opt_' + parts.id) : null;
    if (byId !== null) return byId;
    var byIndex = tk && parts.index != null ? explicitTrans(tk + '_option_' + parts.index) : null;
    return byIndex !== null ? byIndex : raw;
  }

  function translateFieldPlaceholder(field, fallback) {
    if (field && field.placeholderEmpty === true) return '';
    var translatedPh = lookupFieldTransSuffix(field, '_placeholder');
    if (translatedPh !== null) return translatedPh;
    var ph = field && field.placeholder != null ? String(field.placeholder).trim() : '';
    return ph || fallback || '';
  }
