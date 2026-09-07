(function () {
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
    var path = String(window.location.pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
    var localeMatch = path.toLowerCase().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(\/.*|$)/);
    if (localeMatch && localeMatch[1] && localeMatch[1].length <= 6) {
      path = localeMatch[2] && localeMatch[2].length > 0 ? localeMatch[2] : '/';
    }
    return /\/pages\/customer-registration\/?$/i.test(path);
  }

  function hasApprovefyMountOrRegisterPage() {
    if (window.location.pathname.indexOf('/account/register') !== -1) return true;
    if (document.querySelector('[data-approvefy-registration-block]')) return true;
    if (isShopifyDesignModeEarly() && isCustomerRegistrationPathEarly()) return true;
    return false;
  }

  function bootApprovefyRegistrationRuntime() {
    if (window.__approvefyRegistrationScriptLoaded) return;
    if (!window.__APPROVEFY_APP_EMBED_ENABLED) return;
    if (window.__APPROVEFY_REGISTRATION_FORM_ENABLED === false) return;
    if (!hasApprovefyMountOrRegisterPage()) return;
    window.__approvefyRegistrationScriptLoaded = true;

    /* Stabilize layout before form paint (locale change / refresh scrollbar jump). */
    try {
      if (document.documentElement && document.documentElement.style) {
        document.documentElement.style.scrollbarGutter = 'stable';
      }
    } catch (eGutter) {
      void eGutter;
    }

  /** Same rules as app/lib/safe-registration-redirect.ts */
  function isAllowedStorefrontAccountRedirectPath(pathLower) {
    var p = pathLower.indexOf('/') === 0 ? pathLower : '/' + pathLower;
    return /\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?account\/(?:login|register)(?:\/|\?|$)/.test(p);
  }
  function isUnsafeRegistrationRedirectUrl(raw) {
    var t = (raw && String(raw).trim()) || '';
    if (!t) return true;
    var lower = t.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('data:') === 0 || lower.indexOf('vbscript:') === 0) return true;
    try {
      if (lower.indexOf('http://') === 0 || lower.indexOf('https://') === 0 || lower.indexOf('//') === 0) {
        var u = new URL(lower.indexOf('//') === 0 ? 'https:' + lower : t);
        var host = (u.hostname || '').toLowerCase();
        if (host === 'shopify.com' || host === 'www.shopify.com') return true;
        var urlPath = (u.pathname || '/').toLowerCase();
        if (isAllowedStorefrontAccountRedirectPath(urlPath)) return false;
        if (urlPath === '/account' || urlPath.indexOf('/account/') === 0) return true;
        return false;
      }
      var pathPart = t.split('?')[0];
      var relPath = (pathPart.indexOf('/') === 0 ? pathPart : '/' + pathPart).toLowerCase();
      if (isAllowedStorefrontAccountRedirectPath(relPath)) return false;
      if (relPath === '/account' || relPath.indexOf('/account/') === 0) return true;
      return false;
    } catch (e) {
      return true;
    }
  }

  function isShopifyDesignMode() {
    try {
      return !!(typeof window !== 'undefined' && window.Shopify && window.Shopify.designMode);
    } catch (eDesign) {
      void eDesign;
      return false;
    }
  }

  // Detect locale: from html lang attribute or URL path (e.g. /fr/, /de/, /es/)
  var locale = (document.documentElement.lang || '').toLowerCase().split('-')[0];
  if (!locale) {
    var pathMatch = window.location.pathname.match(/^\/([a-z]{2})(\/|$)/);
    locale = pathMatch ? pathMatch[1].toLowerCase() : 'en';
  }
  if (!locale) locale = 'en';

  function readRegistrationFormConfig() {
    return window.__REGISTRATION_FORM_CONFIG__ || {};
  }
  function readEmbedFormId() {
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

  function fetchConfigWithTimeout(url, fetchOpts, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('Approvefy config timed out after ' + ms + 'ms'));
      }, ms);
      fetch(url, fetchOpts || { cache: 'default', credentials: 'same-origin' })
        .then(function (r) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (!r.ok) {
            reject(new Error('Approvefy config failed (HTTP ' + r.status + '). Check App proxy URL / deploy.'));
            return;
          }
          resolve(r);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        });
    }).then(function (r) {
      return r.json();
    });
  }

  function withConfigTimeout(promise, timeoutMs) {
    var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : CONFIG_FETCH_TIMEOUT_MS;
    return Promise.race([
      promise,
      new Promise(function (_resolve, reject) {
        setTimeout(function () {
          reject(new Error('Approvefy config timed out after ' + ms + 'ms'));
        }, ms);
      }),
    ]);
  }

  // Backend translations (from Settings) - set after config fetch. When set, these override fallbacks.
  var backendTranslations = null;
  // eslint-disable-next-line no-unused-vars -- stored from config.availableLocales for future use
  var backendAvailableLocales = ['en'];
  // Custom CSS coming from app backend Appearance tab
  var backendCustomCss = '';

  // Map frontend t() keys to backend translation keys (snake_case)
  var UI_KEY_TO_BACKEND = {
    loading: 'loading_form',
    createAccount: 'create_account_btn',
    processing: 'processing',
    previous: 'step_previous',
    next: 'step_next',
    stepOf: 'step_label',
    of: 'step_of',
    submit: 'submit',
    createYourAccount: 'create_your_account',
    formDescription: 'form_description',
    b2bCompanyHeading: 'b2b_company_heading',
    b2bCompanyDescription: 'b2b_company_description',
    formNotConfigured: 'form_not_configured',
    enterPrefix: 'enter_prefix',
    enterYour: 'enter_your',
    selectPlaceholder: 'select_placeholder',
    selectCountry: 'select_country',
    searchCountry: 'search_country',
    phonePlaceholder: 'phone_placeholder',
    addressPlaceholder: 'address_placeholder',
    uploadClickOrDrag: 'upload_click_or_drag',
    uploadHint: 'upload_hint',
    fileRequired: 'file_required',
    fileTypeError: 'file_type_error',
    fileSizeError: 'file_size_error',
    fileCountError: 'file_count_error',
    uploadProgress: 'upload_progress',
    filesSelected: 'files_selected',
    registrationSuccess: 'registration_success',
    success_message: 'success_message',
    registrationFailed: 'error_message',
    errorOccurred: 'error_occurred',
    invalidResponse: 'invalid_response',
    heading: 'heading',
    phoneAlreadyRegistered: 'phone_already_registered',
    openCalendar: 'open_calendar',
    chooseDate: 'choose_date',
    invalidDateFormat: 'invalid_date_format',
    invalidTextFormat: 'invalid_text_format',
    checkboxMinRequired: 'checkbox_min_required',
    thisField: 'this_field',
    uploadHintMax: 'upload_hint_max',
    fieldRequired: 'field_required',
    invalidEmailFormat: 'invalid_email_format',
    newsletterOptionYes: 'newsletter_option_yes',
    newsletterOptionEmail: 'newsletter_option_email',
    newsletterOptionSms: 'newsletter_option_sms',
    newsletterOptionWhatsapp: 'newsletter_option_whatsapp',
    approvedAccountHeading: 'approved_account_heading',
    approvedAccountMessage: 'approved_account_message',
    registrationPendingHeading: 'registration_pending_heading',
    registrationPendingMessage: 'registration_pending_message',
    pendingNoticeLine1: 'pending_notice_line1',
    pendingNoticeLine2: 'pending_notice_line2',
    pendingSubmittedAccountMessage: 'pending_submitted_account_message',
    myAccount: 'my_account',
    progressComplete: 'progress_complete',
    signUpTab: 'sign_up_tab',
    logInTab: 'log_in_tab',
    logInHeading: 'log_in_heading',
    logInDescription: 'log_in_description',
    logInBtn: 'log_in_btn',
    forgotPassword: 'forgot_password',
    emailPendingApproval: 'email_pending_approval',
    emailAlreadyRegistered: 'email_already_registered',
    emailAlreadyPendingRegistration: 'email_already_pending_registration',
    emailRegistrationRejected: 'email_registration_rejected',
    emailRegistrationRejectedLead: 'email_registration_rejected_lead',
    emailApprovalRemovedContactSupport: 'email_approval_removed_contact_support',
    emailApprovalRemovedLead: 'email_approval_removed_lead',
    contactSupport: 'contact_support',
    contactUs: 'contact_us'
  };
  // Map API field label (English) to backend translation key for field labels
  var LABEL_TO_KEY = {
    'First Name': 'first_name', 'Last Name': 'last_name', 'Email': 'email', 'Password': 'password',
    'Phone Number': 'phone', 'Phone': 'phone', 'Company Name': 'company', 'Company': 'company',
    'Company ID': 'company_id', 'Tax ID': 'tax_id',
    'Address': 'address', 'City': 'city', 'State / Province': 'state', 'State': 'state',
    'Country': 'country', 'Zip / Postal Code': 'zip_code', 'Zip Code': 'zip_code',
    'Preferred Language': 'language', 'Street address': 'street_address',
    'Subscribe to newsletter': 'newsletter_label'
  };

  var TRANSLATIONS = {
    en: {
      loading: 'Loading form...',
      createAccount: 'Create Account',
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
      enterPrefix: 'Enter ',
      enterYour: 'Enter your',
      selectPlaceholder: 'Select...',
      selectCountry: 'Select country',
      searchCountry: 'Search country...',
      phonePlaceholder: 'Phone number',
      addressPlaceholder: 'Enter your address',
      uploadClickOrDrag: 'Click or drag to upload',
      uploadProgress: 'Uploading',
      filesSelected: 'files selected',
      registrationSuccess: 'Registration successful! Redirecting...',
      success_message: 'Registration successful! Your account is pending approval. You will receive an email once approved.',
      registrationFailed: 'Registration failed. Please try again.',
      errorOccurred: 'An error occurred. Please try again.',
      invalidResponse: 'Invalid response from server',
      heading: 'Heading',
      phoneAlreadyRegistered: 'This phone number is already registered. Please use a different number.',
      openCalendar: 'Choose date',
      chooseDate: 'Choose date',
      invalidDateFormat: 'Please enter the date in the correct format.',
      invalidTextFormat: 'Please enter a value in the correct format.',
      checkboxMinRequired: 'Please select at least {min} option(s) for "{label}".',
      fileRequired: 'This file is required.',
      fileTypeError: 'Only JPG, PNG, and PDF files are allowed.',
      fileSizeError: 'File size must be under {max} MB.',
      fileCountError: 'You can upload a maximum of {max} file(s).',
      thisField: 'This field',
      uploadHintMax: 'JPG, PNG, PDF — Max {max} MB',
      fieldRequired: 'This field is required.',
      invalidEmailFormat: 'Please enter a valid email address.',
      approvedAccountHeading: 'Account already approved',
      approvedAccountMessage: 'Your account creation was successful and already approved. You can now check your orders in My Account.',
      registrationPendingHeading: 'Your registration has been submitted successfully.',
      registrationPendingMessage:
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
      pendingNoticeLine1: 'Already submitted',
      pendingNoticeLine2: 'Please wait for your approval',
      pendingSubmittedAccountMessage:
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
      myAccount: 'My Account',
      progressComplete: '{pct}% complete',
      signUpTab: 'Sign up',
      logInTab: 'Log in',
      logInHeading: 'Log in to your account',
      logInDescription: 'Enter your email and password to continue.',
      logInBtn: 'Log in',
      forgotPassword: 'Forgot password?',
      emailPendingApproval:
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
      emailAlreadyPendingRegistration: 'This customer is already registered. Approval is pending.',
      emailRegistrationRejected: 'We have rejected this email. Please contact us.',
      emailRegistrationRejectedLead: 'We have rejected this email. Please',
      emailApprovalRemovedContactSupport:
        'Your account no longer shows as approved. Please contact support.',
      emailApprovalRemovedLead:
        'Your account no longer shows as approved in our records. Please',
      contactSupport: 'Contact support',
      contactUs: 'Contact us',
      emailAlreadyRegistered: 'This email is already registered. Please log in with your existing account.'
    },
    fr: {
      loading: 'Chargement du formulaire...',
      createAccount: 'Cr\u00e9er un compte',
      processing: 'Traitement en cours...',
      previous: '\u00c9tape pr\u00e9c\u00e9dente',
      next: '\u00c9tape suivante',
      submit: 'Soumettre',
      stepOf: '\u00c9tape',
      of: 'sur',
      createYourAccount: 'Cr\u00e9ez votre compte',
      formDescription: 'Veuillez remplir les informations ci-dessous. Votre inscription sera examin\u00e9e par notre \u00e9quipe.',
      b2bCompanyHeading: 'Entreprise B2B',
      b2bCompanyDescription:
        'Veuillez remplir les informations ci-dessous pour enregistrer votre entreprise. Votre demande sera examin\u00e9e par notre \u00e9quipe.',
      formNotConfigured: "Le formulaire d'inscription n'est pas encore configur\u00e9. Veuillez contacter le propri\u00e9taire de la boutique.",
      enterPrefix: 'Saisir ',
      selectPlaceholder: 'S\u00e9lectionner...',
      selectCountry: 'Choisir un pays',
      phonePlaceholder: 'Num\u00e9ro de t\u00e9l\u00e9phone',
      addressPlaceholder: 'Saisissez votre adresse',
      registrationSuccess: 'Inscription r\u00e9ussie ! Redirection...',
      success_message: 'Inscription r\u00e9ussie ! Votre compte est en attente d\'approbation. Vous recevrez un e-mail une fois approuv\u00e9.',
      registrationFailed: "L'inscription a \u00e9chou\u00e9. Veuillez r\u00e9essayer.",
      errorOccurred: "Une erreur s'est produite. Veuillez r\u00e9essayer.",
      invalidResponse: 'R\u00e9ponse invalide du serveur',
      heading: 'Titre',
      phoneAlreadyRegistered: 'Ce num\u00e9ro de t\u00e9l\u00e9phone est d\u00e9j\u00e0 enregistr\u00e9. Veuillez en utiliser un autre.',
      enterYour: 'Saisissez votre',
      searchCountry: 'Rechercher un pays...',
      uploadClickOrDrag: 'Cliquez ou glissez pour t\u00e9l\u00e9verser',
      uploadProgress: 'T\u00e9l\u00e9versement',
      filesSelected: 'fichier(s) s\u00e9lectionn\u00e9(s)',
      openCalendar: 'Choisir une date',
      chooseDate: 'Choisir une date',
      invalidDateFormat: 'Veuillez saisir la date au format correct.',
      invalidTextFormat: 'Veuillez saisir une valeur au format correct.',
      checkboxMinRequired: 'Veuillez s\u00e9lectionner au moins {min} option(s) pour "{label}".',
      fileRequired: 'Ce fichier est obligatoire.',
      fileTypeError: 'Seuls les fichiers JPG, PNG et PDF sont accept\u00e9s.',
      fileSizeError: 'La taille du fichier doit \u00eatre inf\u00e9rieure \u00e0 {max} Mo.',
      fileCountError: 'Vous pouvez t\u00e9l\u00e9verser au maximum {max} fichier(s).',
      thisField: 'Ce champ',
      uploadHintMax: 'JPG, PNG, PDF \u2014 Max {max} Mo',
      fieldRequired: 'Ce champ est obligatoire.',
      invalidEmailFormat: 'Veuillez saisir une adresse e-mail valide.',
      approvedAccountHeading: 'Compte deja approuve',
      approvedAccountMessage: 'La creation de votre compte est reussie et deja approuvee. Vous pouvez maintenant consulter vos commandes dans Mon compte.',
      registrationPendingHeading: 'Inscription envoyee',
      registrationPendingMessage: 'Votre inscription a ete envoyee et est en attente d\'approbation.',
      pendingNoticeLine1: 'Deja soumis',
      pendingNoticeLine2: 'Veuillez patienter pour votre approbation',
      pendingSubmittedAccountMessage:
        'Vous avez deja soumis votre compte pour approbation. Veuillez patienter et consulter vos e-mails.',
      myAccount: 'Mon compte',
      progressComplete: '{pct} % termin\u00e9',
      signUpTab: 'Inscription',
      logInTab: 'Connexion',
      logInHeading: 'Connectez-vous \u00e0 votre compte',
      logInDescription: 'Saisissez votre e-mail et votre mot de passe pour continuer.',
      logInBtn: 'Connexion',
      forgotPassword: 'Mot de passe oubli\u00e9 ?',
      emailPendingApproval: 'Votre inscription a ete envoyee et est en attente d\'approbation.',
      emailAlreadyPendingRegistration: 'Ce client est deja enregistre. L\'approbation est en attente.',
      emailRegistrationRejected:
        'Nous avons refus\u00e9 cette adresse e-mail. Veuillez nous contacter.',
      emailRegistrationRejectedLead: 'Nous avons refus\u00e9 cette adresse e-mail. Veuillez',
      contactUs: 'nous contacter',
      emailApprovalRemovedContactSupport:
        'Votre compte n\'apparaît plus comme approuvé. Veuillez contacter le support.',
      emailApprovalRemovedLead:
        'Votre compte n\'apparaît plus comme approuvé dans nos dossiers. Veuillez',
      contactSupport: 'contacter le support',
      emailAlreadyRegistered: 'Cette adresse e-mail est deja enregistree. Veuillez vous connecter avec votre compte existant.',
      newsletterOptionYes: 'Oui, je souhaite recevoir des e-mails'
    }
  };
  var FIELD_LABEL_FR = {
    'First Name': 'Pr\u00e9nom',
    'Last Name': 'Nom',
    'Email': 'E-mail',
    'Password': 'Mot de passe',
    'Phone': 'T\u00e9l\u00e9phone',
    'Company': 'Entreprise',
    'Company Name': 'Nom de l\'entreprise',
    'Company ID': 'ID entreprise',
    'Tax ID': 'Num\u00e9ro de TVA',
    'Address': 'Adresse',
    'City': 'Ville',
    'State': '\u00c9tat / R\u00e9gion',
    'Country': 'Pays',
    'Zip Code': 'Code postal'
  };
  /** Bootstrap labels when API translations are not loaded yet (same English keys as the form schema). */
  var FIELD_LABEL_DE = {
    'First Name': 'Vorname',
    'Last Name': 'Nachname',
    'Email': 'E-Mail',
    'Password': 'Passwort',
    'Phone': 'Telefon',
    'Phone Number': 'Telefonnummer',
    'Company': 'Firma',
    'Company Name': 'Firmenname',
    'Company ID': 'Firmen-ID',
    'Tax ID': 'Steuer-ID',
    'Address': 'Adresse',
    'City': 'Stadt',
    'State': 'Bundesland / Region',
    'Country': 'Land',
    'Zip Code': 'PLZ',
    'Preferred Language': 'Bevorzugte Sprache',
    'Street address': 'Straße und Hausnummer',
    'Subscribe to newsletter': 'Newsletter abonnieren'
  };
  var FIELD_LABEL_ES = {
    'First Name': 'Nombre',
    'Last Name': 'Apellido',
    'Email': 'Correo electrónico',
    'Password': 'Contraseña',
    'Phone': 'Teléfono',
    'Phone Number': 'Número de teléfono',
    'Company': 'Empresa',
    'Company Name': 'Nombre de la empresa',
    'Company ID': 'ID de empresa',
    'Tax ID': 'NIF / CIF',
    'Address': 'Dirección',
    'City': 'Ciudad',
    'State': 'Estado / Provincia',
    'Country': 'País',
    'Zip Code': 'Código postal',
    'Preferred Language': 'Idioma preferido',
    'Street address': 'Dirección',
    'Subscribe to newsletter': 'Suscribirse al boletín'
  };
  var FIELD_LABEL_IT = {
    'First Name': 'Nome',
    'Last Name': 'Cognome',
    'Email': 'Email',
    'Password': 'Password',
    'Phone': 'Telefono',
    'Phone Number': 'Numero di telefono',
    'Company': 'Azienda',
    'Company Name': 'Nome azienda',
    'Company ID': 'ID azienda',
    'Tax ID': 'Partita IVA / Codice fiscale',
    'Address': 'Indirizzo',
    'City': 'Città',
    'State': 'Stato / Provincia',
    'Country': 'Paese',
    'Zip Code': 'CAP',
    'Preferred Language': 'Lingua preferita',
    'Street address': 'Indirizzo',
    'Subscribe to newsletter': 'Iscriviti alla newsletter'
  };
  var FIELD_LABEL_NL = {
    'First Name': 'Voornaam',
    'Last Name': 'Achternaam',
    'Email': 'E-mail',
    'Password': 'Wachtwoord',
    'Phone': 'Telefoon',
    'Phone Number': 'Telefoonnummer',
    'Company': 'Bedrijf',
    'Company Name': 'Bedrijfsnaam',
    'Company ID': 'Bedrijfs-ID',
    'Tax ID': 'BTW-nummer',
    'Address': 'Adres',
    'City': 'Plaats',
    'State': 'Provincie / Regio',
    'Country': 'Land',
    'Zip Code': 'Postcode',
    'Preferred Language': 'Voorkeurstaal',
    'Street address': 'Adres',
    'Subscribe to newsletter': 'Inschrijven voor nieuwsbrief'
  };
  var FIELD_LABEL_PL = {
    'First Name': 'Imię',
    'Last Name': 'Nazwisko',
    'Email': 'E-mail',
    'Password': 'Hasło',
    'Phone': 'Telefon',
    'Phone Number': 'Numer telefonu',
    'Company': 'Firma',
    'Company Name': 'Nazwa firmy',
    'Company ID': 'ID firmy',
    'Tax ID': 'NIP / REGON',
    'Address': 'Adres',
    'City': 'Miasto',
    'State': 'Województwo / Region',
    'Country': 'Kraj',
    'Zip Code': 'Kod pocztowy',
    'Preferred Language': 'Preferowany język',
    'Street address': 'Adres',
    'Subscribe to newsletter': 'Zapisz się do newslettera'
  };
  var FIELD_LABEL_PT = {
    'First Name': 'Nome',
    'Last Name': 'Sobrenome',
    'Email': 'E-mail',
    'Password': 'Senha',
    'Phone': 'Telefone',
    'Phone Number': 'Número de telefone',
    'Company': 'Empresa',
    'Company Name': 'Nome da empresa',
    'Company ID': 'ID da empresa',
    'Tax ID': 'NIF',
    'Address': 'Endereço',
    'City': 'Cidade',
    'State': 'Estado / Província',
    'Country': 'País',
    'Zip Code': 'Código postal',
    'Preferred Language': 'Idioma preferido',
    'Street address': 'Endereço',
    'Subscribe to newsletter': 'Subscrever a newsletter'
  };
  var FIELD_LABEL_BY_LOCALE = {
    fr: FIELD_LABEL_FR,
    de: FIELD_LABEL_DE,
    es: FIELD_LABEL_ES,
    it: FIELD_LABEL_IT,
    nl: FIELD_LABEL_NL,
    pl: FIELD_LABEL_PL,
    pt: FIELD_LABEL_PT
  };
  var LOADING_FALLBACK_BY_LOCALE = {
    de: 'Formular wird geladen...',
    es: 'Cargando formulario...',
    it: 'Caricamento modulo...',
    nl: 'Formulier laden...',
    pl: '\u0141adowanie formularza...',
    pt: 'A carregar formul\u00e1rio...'
  };
  function t(key) {
    if (backendTranslations) {
      var backKey = UI_KEY_TO_BACKEND[key] || key;
      var val = backendTranslations[backKey] || backendTranslations[key];
      var str = val != null ? String(val).trim() : '';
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
    if (key === 'loading' && LOADING_FALLBACK_BY_LOCALE[locale]) return LOADING_FALLBACK_BY_LOCALE[locale];
    return TRANSLATIONS.en[key] || key;
  }
  // If server sends an error key (snake_case or camelCase), return translated message; else return msg as-is
  function translateError(msg) {
    if (!msg || typeof msg !== 'string') return msg;
    var trimmed = msg.trim();
    var uiKey = null;
    if (TRANSLATIONS.en[trimmed]) uiKey = trimmed;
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
  function translateLabel(label, translationKey, fieldType) {
    if (!label && !translationKey && !fieldType) return '';
    var trimmed = String(label || '').trim();
    if (backendTranslations) {
      var customKey = translationKey && String(translationKey).trim();
      if (customKey) {
        var customVal = backendTranslations[customKey];
        if (customVal != null && String(customVal).trim() !== '') return String(customVal).trim();
      }
      // Prefer field type key so Form Builder label edits (synced to translations) always apply.
      var typeKey = fieldType && String(fieldType).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey && backendTranslations[typeKey] != null && String(backendTranslations[typeKey]).trim() !== '') {
        return String(backendTranslations[typeKey]).trim();
      }
      var key = LABEL_TO_KEY[trimmed] || LABEL_TO_KEY[label];
      if (key) {
        var val = backendTranslations[key];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
    }
    var locLabels = FIELD_LABEL_BY_LOCALE[locale];
    if (locLabels) {
      var mapped = locLabels[trimmed] || locLabels[label];
      if (mapped) return mapped;
    }
    return label;
  }

  function translateFieldHelpText(field) {
    if (!field) return '';
    var help = field.helpText != null ? String(field.helpText).trim() : '';
    if (!help) return '';
    if (backendTranslations) {
      var tk = field.translationKey && String(field.translationKey).trim();
      if (tk) {
        var helpKey = tk + '_help';
        var val = backendTranslations[helpKey];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
      var typeKey = field.type && String(field.type).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey) {
        var builtinHelp = backendTranslations[typeKey + '_help'];
        if (builtinHelp != null && String(builtinHelp).trim() !== '') return String(builtinHelp).trim();
      }
    }
    return help;
  }

  function translateFieldPlaceholder(field, fallback) {
    var ph = field && field.placeholder != null ? String(field.placeholder).trim() : '';
    if (backendTranslations) {
      var tk = field && field.translationKey && String(field.translationKey).trim();
      if (tk) {
        var phKey = tk + '_placeholder';
        var val = backendTranslations[phKey];
        if (val != null && String(val).trim() !== '') return String(val).trim();
      }
      var typeKey = field && field.type && String(field.type).trim().toLowerCase().replace(/\s+/g, '_');
      if (typeKey === 'newsletter') typeKey = 'newsletter_label';
      if (typeKey) {
        var builtinPh = backendTranslations[typeKey + '_placeholder'];
        if (builtinPh != null && String(builtinPh).trim() !== '') return String(builtinPh).trim();
      }
    }
    if (ph) return ph;
    return fallback || '';
  }
  const shop = window.Shopify?.shop || (cfg.shop || '');
  var shopCountryCode = (cfg.shopCountryCode || 'US');

  function resolveLoggedInShopifyCustomerIdForConfig() {
    if (
      cfg.shopifyLoggedInCustomerId != null &&
      String(cfg.shopifyLoggedInCustomerId).trim() !== ''
    ) {
      return String(cfg.shopifyLoggedInCustomerId).trim();
    }
    try {
      var analyticsId =
        window.ShopifyAnalytics &&
        window.ShopifyAnalytics.meta &&
        window.ShopifyAnalytics.meta.page &&
        window.ShopifyAnalytics.meta.page.customerId;
      if (analyticsId != null && String(analyticsId).trim() !== '') {
        return String(analyticsId).trim();
      }
    } catch (eAnalytics) {
      void eAnalytics;
    }
    return '';
  }

  var resolvedLoggedInCustomerId = resolveLoggedInShopifyCustomerIdForConfig();
  if (resolvedLoggedInCustomerId) {
    cfg.customerLoggedIn = true;
    cfg.shopifyLoggedInCustomerId = resolvedLoggedInCustomerId;
    window.__REGISTRATION_FORM_CONFIG__ = cfg;
  }

  // Config caching: short TTL so Appearance / form saves show on storefront immediately after refresh.
  var loggedInCustIdForCache = resolvedLoggedInCustomerId || '0';
  var CACHE_SCHEMA_VERSION = 'v21';
  var CONFIG_CACHE_KEY = function () {
    return (
      'customer_approval_config_' +
      CACHE_SCHEMA_VERSION +
      '_' +
      shop +
      '_' +
      (readEmbedFormId() || '') +
      '_' +
      locale +
      '_' +
      loggedInCustIdForCache
    );
  };
  var CONFIG_CACHE_TTL_MS = 15 * 1000; // 15s — instant paint, then network reconcile picks up admin saves
  var FORM_HTML_CACHE_KEY = function () {
    return (
      'customer_approval_rendered_form_' +
      CACHE_SCHEMA_VERSION +
      '_' +
      shop +
      '_' +
      (readEmbedFormId() || '') +
      '_' +
      locale +
      '_' +
      loggedInCustIdForCache
    );
  };
  var FORM_HTML_CACHE_TTL_MS = 30 * 60 * 1000;

  function parseCachedConfigPayload(raw) {
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.ts && (Date.now() - parsed.ts) > CONFIG_CACHE_TTL_MS) return null;
    if (!parsed.data || typeof parsed.data !== 'object') return null;
    return parsed.data;
  }

  function readCachedConfigFromStorage(storage) {
    if (!storage) return null;
    try {
      var raw = storage.getItem(CONFIG_CACHE_KEY());
      if (raw) {
        var direct = parseCachedConfigPayload(raw);
        if (direct) return direct;
      }
      var legacyPrefix =
        'customer_approval_config_v15_' +
        shop +
        '_' +
        (readEmbedFormId() || '') +
        '_' +
        locale +
        '_' +
        loggedInCustIdForCache +
        '_';
      for (var i = 0; i < storage.length; i++) {
        var key = storage.key(i);
        if (key && key.indexOf(legacyPrefix) === 0) {
          var legacy = parseCachedConfigPayload(storage.getItem(key));
          if (legacy) return legacy;
        }
      }
    } catch (eStorageRead) {
      void eStorageRead;
    }
    return null;
  }

  function readCachedConfig() {
    try {
      var fromSession = readCachedConfigFromStorage(window.sessionStorage);
      if (fromSession) {
        var cas = fromSession.customerApprovalSettings;
        if (cas && typeof cas === 'object' && cas.blockLoggedInWithoutApprovedTag === true) {
          var storedRev = null;
          try {
            if (window.sessionStorage) {
              storedRev = sessionStorage.getItem('approvefy_settings_revision_' + shop);
            }
          } catch (eRev) {
            void eRev;
          }
          var cachedRev =
            fromSession.settingsUpdatedAt && String(fromSession.settingsUpdatedAt).trim()
              ? String(fromSession.settingsUpdatedAt).trim()
              : '';
          if (storedRev && cachedRev && storedRev !== cachedRev) {
            return null;
          }
        }
        return fromSession;
      }
      var fromLocal = readCachedConfigFromStorage(window.localStorage);
      if (!fromLocal) return null;
      var casLocal = fromLocal.customerApprovalSettings;
      if (casLocal && typeof casLocal === 'object' && casLocal.blockLoggedInWithoutApprovedTag === true) {
        var storedRevLocal = null;
        try {
          if (window.sessionStorage) {
            storedRevLocal = sessionStorage.getItem('approvefy_settings_revision_' + shop);
          }
        } catch (eRevLocal) {
          void eRevLocal;
        }
        var cachedRevLocal =
          fromLocal.settingsUpdatedAt && String(fromLocal.settingsUpdatedAt).trim()
            ? String(fromLocal.settingsUpdatedAt).trim()
            : '';
        if (storedRevLocal && cachedRevLocal && storedRevLocal !== cachedRevLocal) {
          return null;
        }
      }
      return fromLocal;
    } catch (e) {
      return null;
    }
  }

  function writeCachedConfig(cfg) {
    try {
      var payload = { ts: Date.now(), data: cfg };
      var json = JSON.stringify(payload);
      if (window.sessionStorage) sessionStorage.setItem(CONFIG_CACHE_KEY(), json);
      if (window.sessionStorage && readEmbedFormId()) {
        sessionStorage.setItem('approvefy_config_' + readEmbedFormId(), json);
      }
    } catch (e) {
      // ignore quota / privacy mode
    }
  }

  function clearStoredApprovalConfigCache() {
    try {
      if (window.sessionStorage) sessionStorage.removeItem(CONFIG_CACHE_KEY());
      if (window.localStorage) localStorage.removeItem(CONFIG_CACHE_KEY());
    } catch (eClr) {
      void eClr;
    }
  }

  function clearStoredRenderedFormCache() {
    try {
      if (window.sessionStorage) sessionStorage.removeItem(FORM_HTML_CACHE_KEY());
      if (window.localStorage) localStorage.removeItem(FORM_HTML_CACHE_KEY());
      var mount = document.querySelector('[data-approvefy-registration-block] .approvefy-registration-mount');
      if (mount) mount.removeAttribute('data-approvefy-prepainted');
    } catch (eClr) {
      void eClr;
    }
  }

  function readCachedRenderedFormHtml() {
    try {
      var raw = null;
      if (window.sessionStorage) raw = sessionStorage.getItem(FORM_HTML_CACHE_KEY());
      if (!raw && window.localStorage) raw = localStorage.getItem(FORM_HTML_CACHE_KEY());
      if (!raw) return '';
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return '';
      if (parsed.ts && (Date.now() - parsed.ts) > FORM_HTML_CACHE_TTL_MS) return '';
      if (typeof parsed.html !== 'string' || !parsed.html.trim()) return '';
      return parsed.html;
    } catch (e) {
      return '';
    }
  }

  function writeCachedRenderedFormHtml(html) {
    try {
      if (typeof html !== 'string' || !html.trim()) return;
      var payload = JSON.stringify({ ts: Date.now(), html: html });
      if (window.sessionStorage) sessionStorage.setItem(FORM_HTML_CACHE_KEY(), payload);
      if (window.localStorage) localStorage.setItem(FORM_HTML_CACHE_KEY(), payload);
    } catch (e) {
      // ignore quota/privacy mode
    }
  }

  // Config URL must match inline prefetch in registration-form-embed.liquid when locale/formId/customer id align.
  var customerShopifyIdParam = resolvedLoggedInCustomerId
    ? '&customerShopifyId=' + encodeURIComponent(resolvedLoggedInCustomerId)
    : '';
  var customerEmailParam =
    resolvedLoggedInCustomerId && cfg.customerEmail && String(cfg.customerEmail).trim() !== ''
      ? '&customerEmail=' + encodeURIComponent(String(cfg.customerEmail).trim())
      : '';
  var configUrl =
    '/apps/customer-approval/config?shop=' +
    encodeURIComponent(shop) +
    '&locale=' +
    encodeURIComponent(locale) +
    buildFormIdParam() +
    themeEditorPreviewParam +
    customerShopifyIdParam +
    customerEmailParam;

  // Module-level cache for the config fetch.
  //
  // The actual network request fires once per page during initial parse — either by the
  // inline preload in registration-form-embed.liquid (which sets `__approvefyConfigPromise`
  // before this script loads) or by the fallback `fetch()` below. Either way the resolved
  // promise is shared with every later caller via `window.__approvefyConfigPromise` and the
  // local `configPromise`, so opening and closing the form repeatedly on the same page does
  // NOT cause a refetch. Refresh logic (visibilitychange after 5 min) explicitly resets it.
  var configPromise;
  function wireConfigPromise(p) {
    return p.then(function (cfg) {
      writeCachedConfig(cfg);
      return cfg;
    });
  }
  function rebuildConfigPromise() {
    var nextUrl =
      '/apps/customer-approval/config?shop=' +
      encodeURIComponent(shop) +
      '&locale=' +
      encodeURIComponent(locale) +
      buildFormIdParam() +
      themeEditorPreviewParam +
      customerShopifyIdParam +
      customerEmailParam;
    window.__approvefyConfigPrefetchUrl = nextUrl;
    var nextPromise = wireConfigPromise(
      withConfigTimeout(
        fetchConfigWithTimeout(nextUrl, { credentials: 'same-origin' }, CONFIG_FETCH_TIMEOUT_MS),
        CONFIG_FETCH_TIMEOUT_MS
      )
    );
    window.__approvefyConfigPromise = nextPromise;
    configPromise = nextPromise;
    return nextPromise;
  }
  var seededConfig = readCachedConfig();
  var prefetchHadCustomerId =
    window.__approvefyConfigPrefetchUrl &&
    String(window.__approvefyConfigPrefetchUrl).indexOf('customerShopifyId=') !== -1;
  var canReusePrefetch =
    window.__approvefyConfigPrefetchUrl === configUrl &&
    window.__approvefyConfigPromise &&
    (!resolvedLoggedInCustomerId || prefetchHadCustomerId);
  if (canReusePrefetch) {
    configPromise = wireConfigPromise(withConfigTimeout(window.__approvefyConfigPromise, CONFIG_FETCH_TIMEOUT_MS));
    window.__approvefyConfigPromise = configPromise;
  } else if (seededConfig) {
    configPromise = wireConfigPromise(Promise.resolve(seededConfig));
    window.__approvefyConfigPrefetchUrl = configUrl;
    window.__approvefyConfigPromise = configPromise;
    if (!canReusePrefetch) {
      // Always revalidate against origin so admin Appearance saves aren't stuck behind CDN/browser cache.
      fetchConfigWithTimeout(
        configUrl + '&_t=' + Date.now(),
        { cache: 'no-store', credentials: 'same-origin' },
        CONFIG_FETCH_TIMEOUT_MS
      )
        .then(function (fresh) {
          writeCachedConfig(fresh);
        })
        .catch(function () {});
    }
  } else {
    configPromise = wireConfigPromise(
      fetchConfigWithTimeout(
        configUrl,
        { cache: 'no-store', credentials: 'same-origin' },
        CONFIG_FETCH_TIMEOUT_MS
      )
    );
    window.__approvefyConfigPrefetchUrl = configUrl;
    window.__approvefyConfigPromise = configPromise;
  }

  function fetchFreshConfig() {
    clearStoredApprovalConfigCache();
    var fresh = fetchConfigWithTimeout(
      configUrl + '&_t=' + Date.now(),
      { cache: 'reload', credentials: 'same-origin' },
      CONFIG_FETCH_TIMEOUT_MS,
    )
      .then(function (cfg) {
        writeCachedConfig(cfg);
        return cfg;
      });
    configPromise = fresh;
    window.__approvefyConfigPromise = fresh;
    window.__approvefyConfigPrefetchUrl = configUrl;
    return configPromise;
  }

  /** Always hits the network — used to reconcile stale sessionStorage config after a fast cache render. */
  function fetchLatestConfigFromNetwork() {
    return fetchConfigWithTimeout(
      configUrl + '&_t=' + Date.now(),
      { cache: 'no-store', credentials: 'same-origin' },
      CONFIG_FETCH_TIMEOUT_MS,
    )
      .then(function (cfg) {
        if (cfg && typeof cfg === 'object') writeCachedConfig(cfg);
        return cfg;
      })
      .catch(function () {
        return null;
      });
  }

  function reconcileCachedConfigWithNetwork(cachedConfig, initSeq) {
    fetchLatestConfigFromNetwork().then(function (latestConfig) {
      try {
        if (initSeq !== approvefyInitSeq) return;
        if (!latestConfig || typeof latestConfig !== 'object') return;
        var cachedFingerprint = configStructureFingerprint(cachedConfig);
        var latestFingerprint = configStructureFingerprint(latestConfig);
        if (cachedFingerprint === latestFingerprint) return;
        if (isRegistrationFormDirty()) return;
        clearStoredRenderedFormCache();
        refreshConfigAndForm();
      } catch (bgErr) {
        void bgErr;
      }
    });
  }

  var approvefyInitSeq = 0;

  function getRegistrationFormElement() {
    return document.getElementById('custom-registration-form');
  }

  /** True when the shopper has started filling the form (or is focused in it). */
  function isRegistrationFormDirty() {
    var form = getRegistrationFormElement();
    if (!form) return false;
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
      if (String(el.value || '').trim() !== '') return true;
    }
    if (form.querySelector('input[type="checkbox"]:checked, input[type="radio"]:checked')) return true;
    return false;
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
        el.value = inputs[name];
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
    if (
      trimmed.indexOf('#custom-registration-container') !== -1 ||
      trimmed.indexOf('[data-approvefy-registration-block]') !== -1
    ) {
      return trimmed;
    }
    return (
      '#custom-registration-container,\n' +
      '[data-approvefy-registration-block] #custom-registration-container {\n' +
      trimmed +
      '\n}'
    );
  }

  function setApprovefyFormActiveState(active, inlineRoot) {
    if (active) {
      if (inlineRoot) {
        inlineRoot.classList.add('approvefy-form-active');
        var inlineContainer = inlineRoot.querySelector('#custom-registration-container');
        if (inlineContainer) inlineContainer.classList.add('approvefy-form-active');
        return;
      }
      var registerContainer = document.getElementById('custom-registration-container');
      if (registerContainer) registerContainer.classList.add('approvefy-form-active');
      return;
    }
    if (inlineRoot) {
      inlineRoot.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
      var inlineContainerOff = inlineRoot.querySelector('#custom-registration-container');
      if (inlineContainerOff) inlineContainerOff.classList.remove('approvefy-form-active');
      return;
    }
    document.querySelectorAll('[data-approvefy-registration-block], #custom-registration-container').forEach(function (el) {
      el.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
    });
  }

  function clearAllApprovefyFormActiveState() {
    document.querySelectorAll('[data-approvefy-registration-block], #custom-registration-container').forEach(function (el) {
      el.classList.remove('approvefy-form-active', 'approvefy-post-submit-success');
    });
    document.body.classList.remove('approvefy-post-submit-success');
  }

  function isApprovefyHeaderSection(section) {
    if (!section || !section.classList) return false;
    if (section.classList.contains('shopify-section-group-header-group')) return true;
    var sectionId = String(section.id || '').toLowerCase();
    if (sectionId.indexOf('header') !== -1 || sectionId.indexOf('announcement') !== -1) return true;
    if (section.querySelector('header, sticky-header, .header-wrapper, .shopify-section-header')) return true;
    return false;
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
      var inlineBlock = document.querySelector('[data-approvefy-registration-block]');
      if (inlineBlock) inlineBlock.removeAttribute('data-approvefy-mounted');
      window.__approvefyRegistrationFormMounted = false;
      init(shop);
    });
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
    refreshConfigAndForm();
  });
  window.addEventListener('pageshow', function (ev) {
    if (ev.persisted) refreshConfigAndForm();
  });

  var COUNTRY_PHONES = [
    {c:'AF',d:'+93',n:'Afghanistan'},{c:'AL',d:'+355',n:'Albania'},{c:'DZ',d:'+213',n:'Algeria'},{c:'AD',d:'+376',n:'Andorra'},{c:'AO',d:'+244',n:'Angola'},{c:'AG',d:'+1268',n:'Antigua'},{c:'AR',d:'+54',n:'Argentina'},{c:'AM',d:'+374',n:'Armenia'},{c:'AU',d:'+61',n:'Australia'},{c:'AT',d:'+43',n:'Austria'},{c:'AZ',d:'+994',n:'Azerbaijan'},
    {c:'BS',d:'+1242',n:'Bahamas'},{c:'BH',d:'+973',n:'Bahrain'},{c:'BD',d:'+880',n:'Bangladesh'},{c:'BB',d:'+1246',n:'Barbados'},{c:'BY',d:'+375',n:'Belarus'},{c:'BE',d:'+32',n:'Belgium'},{c:'BZ',d:'+501',n:'Belize'},{c:'BJ',d:'+229',n:'Benin'},{c:'BT',d:'+975',n:'Bhutan'},{c:'BO',d:'+591',n:'Bolivia'},{c:'BA',d:'+387',n:'Bosnia'},{c:'BW',d:'+267',n:'Botswana'},
    {c:'BR',d:'+55',n:'Brazil'},{c:'BN',d:'+673',n:'Brunei'},{c:'BG',d:'+359',n:'Bulgaria'},{c:'BF',d:'+226',n:'Burkina Faso'},{c:'BI',d:'+257',n:'Burundi'},{c:'KH',d:'+855',n:'Cambodia'},{c:'CM',d:'+237',n:'Cameroon'},{c:'CA',d:'+1',n:'Canada'},{c:'CV',d:'+238',n:'Cape Verde'},{c:'CF',d:'+236',n:'Central African Rep'},{c:'TD',d:'+235',n:'Chad'},{c:'CL',d:'+56',n:'Chile'},
    {c:'CN',d:'+86',n:'China'},{c:'CO',d:'+57',n:'Colombia'},{c:'KM',d:'+269',n:'Comoros'},{c:'CG',d:'+242',n:'Congo'},{c:'CD',d:'+243',n:'DR Congo'},{c:'CR',d:'+506',n:'Costa Rica'},{c:'CI',d:'+225',n:'Ivory Coast'},{c:'HR',d:'+385',n:'Croatia'},{c:'CU',d:'+53',n:'Cuba'},{c:'CY',d:'+357',n:'Cyprus'},{c:'CZ',d:'+420',n:'Czech Republic'},
    {c:'DK',d:'+45',n:'Denmark'},{c:'DJ',d:'+253',n:'Djibouti'},{c:'DM',d:'+1767',n:'Dominica'},{c:'DO',d:'+1809',n:'Dominican Rep'},{c:'EC',d:'+593',n:'Ecuador'},{c:'EG',d:'+20',n:'Egypt'},{c:'SV',d:'+503',n:'El Salvador'},{c:'GQ',d:'+240',n:'Equatorial Guinea'},{c:'ER',d:'+291',n:'Eritrea'},{c:'EE',d:'+372',n:'Estonia'},{c:'SZ',d:'+268',n:'Eswatini'},{c:'ET',d:'+251',n:'Ethiopia'},
    {c:'FJ',d:'+679',n:'Fiji'},{c:'FI',d:'+358',n:'Finland'},{c:'FR',d:'+33',n:'France'},{c:'GA',d:'+241',n:'Gabon'},{c:'GM',d:'+220',n:'Gambia'},{c:'GE',d:'+995',n:'Georgia'},{c:'DE',d:'+49',n:'Germany'},{c:'GH',d:'+233',n:'Ghana'},{c:'GR',d:'+30',n:'Greece'},{c:'GD',d:'+1473',n:'Grenada'},{c:'GT',d:'+502',n:'Guatemala'},{c:'GN',d:'+224',n:'Guinea'},{c:'GW',d:'+245',n:'Guinea-Bissau'},{c:'GY',d:'+592',n:'Guyana'},
    {c:'HT',d:'+509',n:'Haiti'},{c:'HN',d:'+504',n:'Honduras'},{c:'HK',d:'+852',n:'Hong Kong'},{c:'HU',d:'+36',n:'Hungary'},{c:'IS',d:'+354',n:'Iceland'},{c:'IN',d:'+91',n:'India'},{c:'ID',d:'+62',n:'Indonesia'},{c:'IR',d:'+98',n:'Iran'},{c:'IQ',d:'+964',n:'Iraq'},{c:'IE',d:'+353',n:'Ireland'},{c:'IL',d:'+972',n:'Israel'},{c:'IT',d:'+39',n:'Italy'},
    {c:'JM',d:'+1876',n:'Jamaica'},{c:'JP',d:'+81',n:'Japan'},{c:'JO',d:'+962',n:'Jordan'},{c:'KZ',d:'+7',n:'Kazakhstan'},{c:'KE',d:'+254',n:'Kenya'},{c:'KI',d:'+686',n:'Kiribati'},{c:'KP',d:'+850',n:'North Korea'},{c:'KR',d:'+82',n:'South Korea'},{c:'KW',d:'+965',n:'Kuwait'},{c:'KG',d:'+996',n:'Kyrgyzstan'},{c:'LA',d:'+856',n:'Laos'},{c:'LV',d:'+371',n:'Latvia'},{c:'LB',d:'+961',n:'Lebanon'},{c:'LS',d:'+266',n:'Lesotho'},{c:'LR',d:'+231',n:'Liberia'},{c:'LY',d:'+218',n:'Libya'},{c:'LI',d:'+423',n:'Liechtenstein'},{c:'LT',d:'+370',n:'Lithuania'},{c:'LU',d:'+352',n:'Luxembourg'},
    {c:'MO',d:'+853',n:'Macau'},{c:'MG',d:'+261',n:'Madagascar'},{c:'MW',d:'+265',n:'Malawi'},{c:'MY',d:'+60',n:'Malaysia'},{c:'MV',d:'+960',n:'Maldives'},{c:'ML',d:'+223',n:'Mali'},{c:'MT',d:'+356',n:'Malta'},{c:'MH',d:'+692',n:'Marshall Islands'},{c:'MR',d:'+222',n:'Mauritania'},{c:'MU',d:'+230',n:'Mauritius'},{c:'MX',d:'+52',n:'Mexico'},{c:'FM',d:'+691',n:'Micronesia'},{c:'MD',d:'+373',n:'Moldova'},{c:'MC',d:'+377',n:'Monaco'},{c:'MN',d:'+976',n:'Mongolia'},{c:'ME',d:'+382',n:'Montenegro'},{c:'MA',d:'+212',n:'Morocco'},{c:'MZ',d:'+258',n:'Mozambique'},{c:'MM',d:'+95',n:'Myanmar'},
    {c:'NA',d:'+264',n:'Namibia'},{c:'NR',d:'+674',n:'Nauru'},{c:'NP',d:'+977',n:'Nepal'},{c:'NL',d:'+31',n:'Netherlands'},{c:'NZ',d:'+64',n:'New Zealand'},{c:'NI',d:'+505',n:'Nicaragua'},{c:'NE',d:'+227',n:'Niger'},{c:'NG',d:'+234',n:'Nigeria'},{c:'MK',d:'+389',n:'North Macedonia'},{c:'NO',d:'+47',n:'Norway'},{c:'OM',d:'+968',n:'Oman'},{c:'PK',d:'+92',n:'Pakistan'},{c:'PW',d:'+680',n:'Palau'},{c:'PA',d:'+507',n:'Panama'},{c:'PG',d:'+675',n:'Papua New Guinea'},{c:'PY',d:'+595',n:'Paraguay'},{c:'PE',d:'+51',n:'Peru'},{c:'PH',d:'+63',n:'Philippines'},{c:'PL',d:'+48',n:'Poland'},{c:'PT',d:'+351',n:'Portugal'},{c:'PR',d:'+1787',n:'Puerto Rico'},{c:'QA',d:'+974',n:'Qatar'},
    {c:'RO',d:'+40',n:'Romania'},{c:'RU',d:'+7',n:'Russia'},{c:'RW',d:'+250',n:'Rwanda'},{c:'KN',d:'+1869',n:'Saint Kitts'},{c:'LC',d:'+1758',n:'Saint Lucia'},{c:'VC',d:'+1784',n:'Saint Vincent'},{c:'WS',d:'+685',n:'Samoa'},{c:'SM',d:'+378',n:'San Marino'},{c:'ST',d:'+239',n:'Sao Tome'},{c:'SA',d:'+966',n:'Saudi Arabia'},{c:'SN',d:'+221',n:'Senegal'},{c:'RS',d:'+381',n:'Serbia'},{c:'SC',d:'+248',n:'Seychelles'},{c:'SL',d:'+232',n:'Sierra Leone'},{c:'SG',d:'+65',n:'Singapore'},{c:'SK',d:'+421',n:'Slovakia'},{c:'SI',d:'+386',n:'Slovenia'},{c:'SB',d:'+677',n:'Solomon Islands'},{c:'SO',d:'+252',n:'Somalia'},{c:'ZA',d:'+27',n:'South Africa'},{c:'SS',d:'+211',n:'South Sudan'},{c:'ES',d:'+34',n:'Spain'},{c:'LK',d:'+94',n:'Sri Lanka'},{c:'SD',d:'+249',n:'Sudan'},{c:'SR',d:'+597',n:'Suriname'},{c:'SE',d:'+46',n:'Sweden'},{c:'CH',d:'+41',n:'Switzerland'},{c:'SY',d:'+963',n:'Syria'},
    {c:'TW',d:'+886',n:'Taiwan'},{c:'TJ',d:'+992',n:'Tajikistan'},{c:'TZ',d:'+255',n:'Tanzania'},{c:'TH',d:'+66',n:'Thailand'},{c:'TL',d:'+670',n:'Timor-Leste'},{c:'TG',d:'+228',n:'Togo'},{c:'TO',d:'+676',n:'Tonga'},{c:'TT',d:'+1868',n:'Trinidad'},{c:'TN',d:'+216',n:'Tunisia'},{c:'TR',d:'+90',n:'Turkey'},{c:'TM',d:'+993',n:'Turkmenistan'},{c:'TV',d:'+688',n:'Tuvalu'},{c:'UG',d:'+256',n:'Uganda'},{c:'UA',d:'+380',n:'Ukraine'},{c:'AE',d:'+971',n:'UAE'},{c:'GB',d:'+44',n:'United Kingdom'},{c:'US',d:'+1',n:'United States'},{c:'UY',d:'+598',n:'Uruguay'},{c:'UZ',d:'+998',n:'Uzbekistan'},{c:'VU',d:'+678',n:'Vanuatu'},{c:'VA',d:'+379',n:'Vatican'},{c:'VE',d:'+58',n:'Venezuela'},{c:'VN',d:'+84',n:'Vietnam'},{c:'YE',d:'+967',n:'Yemen'},{c:'ZM',d:'+260',n:'Zambia'},{c:'ZW',d:'+263',n:'Zimbabwe'},{c:'XK',d:'+383',n:'Kosovo'}
  ];

  var FLAG_CDN = 'https://flagcdn.com/24x18/';

  /** ISO codes from Shopify Markets (`localization.available_countries` / config API). */
  var marketCountryCodes = null;

  function normalizeMarketCountryCodes(raw) {
    if (!raw || !Array.isArray(raw) || raw.length === 0) return null;
    var seen = {};
    var out = [];
    raw.forEach(function(code) {
      var c = String(code || '').trim().toUpperCase();
      if (c.length === 2 && !seen[c]) {
        seen[c] = true;
        out.push(c);
      }
    });
    return out.length > 0 ? out : null;
  }

  function getCountryOptionsForAddressField(field) {
    if (field && field.showAllCountries === true) return COUNTRY_PHONES;
    var markets = marketCountryCodes;
    if (!markets || !markets.length) {
      try {
        var embedCfg = window.__REGISTRATION_FORM_CONFIG__ || {};
        markets = normalizeMarketCountryCodes(embedCfg.marketCountryCodes);
        if (markets && markets.length) marketCountryCodes = markets;
      } catch (e) { /* ignore */ }
    }
    if (!markets || !markets.length) return COUNTRY_PHONES;
    var allowed = {};
    markets.forEach(function(c) { allowed[c] = true; });
    var filtered = COUNTRY_PHONES.filter(function(cp) { return allowed[cp.c]; });
    return filtered.length > 0 ? filtered : COUNTRY_PHONES;
  }

  function pickDefaultCountryForField(field) {
    var options = getCountryOptionsForAddressField(field);
    var preferred = (field.phoneCountryCode && String(field.phoneCountryCode).trim())
      ? field.phoneCountryCode
      : shopCountryCode;
    var dc = String(preferred || 'US').toUpperCase();
    for (var ci = 0; ci < options.length; ci++) {
      if (options[ci].c === dc) return options[ci];
    }
    return options[0] || COUNTRY_PHONES[0];
  }

  marketCountryCodes = normalizeMarketCountryCodes(cfg.marketCountryCodes);

  /**
   * National significant number (NSN) length by ISO country code.
   * Digits after the selected country dial code, without a leading trunk "0"
   * (e.g. Sri Lanka 0763798551 → 763798551 = 9 digits with +94).
   */
  var PHONE_NSN_LENGTH = {
    AF:{min:9,max:9},AL:{min:8,max:9},DZ:{min:8,max:9},AD:{min:6,max:9},AO:{min:9,max:9},AG:{min:7,max:7},AR:{min:10,max:10},AM:{min:8,max:8},AU:{min:9,max:9},AT:{min:10,max:13},AZ:{min:9,max:9},
    BS:{min:7,max:7},BH:{min:8,max:8},BD:{min:8,max:10},BB:{min:7,max:7},BY:{min:9,max:9},BE:{min:8,max:9},BZ:{min:7,max:7},BJ:{min:8,max:8},BT:{min:7,max:8},BO:{min:8,max:8},BA:{min:8,max:8},BW:{min:7,max:8},
    BR:{min:10,max:11},BN:{min:7,max:7},BG:{min:8,max:9},BF:{min:8,max:8},BI:{min:8,max:8},KH:{min:8,max:9},CM:{min:8,max:9},CA:{min:10,max:10},CV:{min:7,max:7},CF:{min:8,max:8},TD:{min:8,max:8},CL:{min:9,max:9},
    CN:{min:11,max:11},CO:{min:10,max:10},KM:{min:7,max:7},CG:{min:9,max:9},CD:{min:9,max:9},CR:{min:8,max:8},CI:{min:8,max:10},HR:{min:8,max:9},CU:{min:8,max:8},CY:{min:8,max:8},CZ:{min:9,max:9},
    DK:{min:8,max:8},DJ:{min:8,max:8},DM:{min:7,max:7},DO:{min:7,max:7},EC:{min:9,max:9},EG:{min:9,max:10},SV:{min:8,max:8},GQ:{min:9,max:9},ER:{min:7,max:7},EE:{min:7,max:8},SZ:{min:8,max:8},ET:{min:9,max:9},
    FJ:{min:7,max:7},FI:{min:9,max:10},FR:{min:9,max:9},GA:{min:7,max:8},GM:{min:7,max:7},GE:{min:9,max:9},DE:{min:10,max:11},GH:{min:9,max:9},GR:{min:10,max:10},GD:{min:7,max:7},GT:{min:8,max:8},GN:{min:8,max:9},GW:{min:7,max:7},GY:{min:7,max:7},
    HT:{min:8,max:8},HN:{min:8,max:8},HK:{min:8,max:8},HU:{min:8,max:9},IS:{min:7,max:7},IN:{min:10,max:10},ID:{min:9,max:12},IR:{min:10,max:10},IQ:{min:10,max:10},IE:{min:9,max:9},IL:{min:8,max:9},IT:{min:9,max:10},
    JM:{min:7,max:7},JP:{min:10,max:10},JO:{min:8,max:9},KZ:{min:10,max:10},KE:{min:9,max:9},KI:{min:5,max:8},KP:{min:6,max:10},KR:{min:9,max:10},KW:{min:8,max:8},KG:{min:9,max:9},LA:{min:8,max:10},LV:{min:8,max:8},LB:{min:7,max:8},LS:{min:8,max:8},LR:{min:7,max:9},LY:{min:9,max:9},LI:{min:7,max:9},LT:{min:8,max:8},LU:{min:9,max:9},
    MO:{min:8,max:8},MG:{min:9,max:9},MW:{min:7,max:9},MY:{min:9,max:10},MV:{min:7,max:7},ML:{min:8,max:8},MT:{min:8,max:8},MH:{min:7,max:7},MR:{min:8,max:8},MU:{min:7,max:8},MX:{min:10,max:10},FM:{min:7,max:7},MD:{min:8,max:8},MC:{min:8,max:9},MN:{min:8,max:8},ME:{min:8,max:8},MA:{min:9,max:9},MZ:{min:9,max:9},MM:{min:8,max:10},
    NA:{min:9,max:9},NR:{min:7,max:7},NP:{min:10,max:10},NL:{min:9,max:9},NZ:{min:8,max:10},NI:{min:8,max:8},NE:{min:8,max:8},NG:{min:8,max:10},MK:{min:8,max:8},NO:{min:8,max:8},OM:{min:8,max:8},PK:{min:10,max:10},PW:{min:7,max:7},PA:{min:7,max:8},PG:{min:7,max:8},PY:{min:9,max:9},PE:{min:9,max:9},PH:{min:10,max:10},PL:{min:9,max:9},PT:{min:9,max:9},PR:{min:7,max:7},QA:{min:8,max:8},
    RO:{min:9,max:9},RU:{min:10,max:10},RW:{min:9,max:9},KN:{min:7,max:7},LC:{min:7,max:7},VC:{min:7,max:7},WS:{min:5,max:7},SM:{min:6,max:10},ST:{min:7,max:7},SA:{min:9,max:9},SN:{min:9,max:9},RS:{min:8,max:9},SC:{min:7,max:7},SL:{min:8,max:8},SG:{min:8,max:8},SK:{min:9,max:9},SI:{min:8,max:8},SB:{min:7,max:7},SO:{min:7,max:9},ZA:{min:9,max:9},SS:{min:9,max:9},ES:{min:9,max:9},LK:{min:9,max:9},SD:{min:9,max:9},SR:{min:6,max:7},SE:{min:7,max:9},CH:{min:9,max:9},SY:{min:8,max:9},
    TW:{min:9,max:9},TJ:{min:9,max:9},TZ:{min:9,max:9},TH:{min:9,max:9},TL:{min:7,max:8},TG:{min:8,max:8},TO:{min:5,max:7},TT:{min:7,max:7},TN:{min:8,max:8},TR:{min:10,max:10},TM:{min:8,max:8},TV:{min:5,max:6},UG:{min:9,max:9},UA:{min:9,max:9},AE:{min:9,max:9},GB:{min:10,max:10},US:{min:10,max:10},UY:{min:8,max:8},UZ:{min:9,max:9},VU:{min:5,max:7},VA:{min:6,max:10},VE:{min:10,max:10},VN:{min:9,max:10},YE:{min:9,max:9},ZM:{min:9,max:9},ZW:{min:9,max:9},XK:{min:8,max:8}
  };

  function getPhoneNsnRule(countryCode, dialCode) {
    var code = String(countryCode || '').toUpperCase();
    if (code && PHONE_NSN_LENGTH[code]) return PHONE_NSN_LENGTH[code];
    var dialDigits = String(dialCode || '').replace(/\D/g, '');
    var maxByE164 = Math.max(4, 15 - dialDigits.length);
    return { min: Math.min(7, maxByE164), max: maxByE164 };
  }

  function getNationalPhoneDigits(value) {
    return String(value || '').replace(/\D/g, '').replace(/^0+/, '');
  }

  /** Dial codes sorted by length descending so +353 matches before +33, +33 before +3 */
  var COUNTRY_PHONES_BY_DIAL_LENGTH = COUNTRY_PHONES.slice().sort(function(a, b) { return (b.d.length - a.d.length); });

  /**
   * If value starts with + and matches a country dial code, return { country, nationalNumber }.
   * nationalNumber is the rest of the value after the dial code (digits/spaces only, trimmed).
   */
  function parsePhoneWithCountryCode(value) {
    if (!value || typeof value !== 'string') return null;
    var raw = value.trim();
    if (raw.charAt(0) !== '+') return null;
    var digitsAfterPlus = raw.slice(1).replace(/\D/g, '');
    var normalized = '+' + digitsAfterPlus;
    for (var i = 0; i < COUNTRY_PHONES_BY_DIAL_LENGTH.length; i++) {
      var cp = COUNTRY_PHONES_BY_DIAL_LENGTH[i];
      if (normalized === cp.d || (normalized.length > cp.d.length && normalized.indexOf(cp.d) === 0)) {
        var rest = raw.slice(cp.d.length).replace(/^\s+/, '').trim();
        return { country: cp, nationalNumber: rest };
      }
    }
    return null;
  }

  /** Build custom dropdown: closed = flag + "+33", open list = flag + dial + country name */
  function buildCountryCodeDropdownHTML(defaultCountry, uniqueId) {
    var dc = (defaultCountry || 'US').toUpperCase();
    var selected = null;
    for (var i = 0; i < COUNTRY_PHONES.length; i++) {
      if (COUNTRY_PHONES[i].c === dc) { selected = COUNTRY_PHONES[i]; break; }
    }
    selected = selected || COUNTRY_PHONES[0];
    var triggerText = selected.d;
    var listHtml = '';
    COUNTRY_PHONES.forEach(function(cp) {
      var activeClass = cp.c === selected.c ? ' active' : '';
      var codeLower = cp.c.toLowerCase();
      listHtml += '<div class="custom-phone-country-item' + activeClass + '" data-dial="' + escapeHtml(cp.d) + '" data-code="' + cp.c + '" data-name="' + escapeHtml(cp.n) + '" data-search="' + escapeHtml((cp.d + ' ' + cp.c + ' ' + cp.n).toLowerCase()) + '">' +
        '<span class="custom-phone-country-flag-wrap"><img src="' + FLAG_CDN + codeLower + '.png" alt="" class="custom-phone-country-flag" role="presentation"></span>' +
        '<span class="custom-phone-country-item-dial">' + escapeHtml(cp.d) + '</span>' +
        '<span class="custom-phone-country-item-name">' + escapeHtml(cp.n) + '</span>' +
      '</div>';
    });
    return '<div class="custom-phone-country-dropdown" data-unique="' + uniqueId + '">' +
      '<div class="custom-phone-country-trigger" tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox">' +
        '<span class="custom-phone-country-trigger-flag"><img src="' + FLAG_CDN + selected.c.toLowerCase() + '.png" alt="" role="presentation"></span>' +
        '<span class="custom-phone-country-trigger-text">' + triggerText + '</span>' +
        '<svg class="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"/></svg>' +
      '</div>' +
      '<div class="custom-phone-country-list custom-dropdown-panel" role="listbox">' +
        '<div class="custom-dropdown-search-wrap">' +
          '<input type="text" class="custom-phone-country-search custom-dropdown-search" placeholder="' + escapeHtml(t('searchCountry') || 'Search country...') + '" autocomplete="off" aria-label="' + escapeHtml(t('searchCountry') || 'Search country') + '">' +
        '</div>' +
        '<div class="custom-phone-country-no-results custom-dropdown-no-results">No country found</div>' +
        '<div class="custom-phone-country-list-inner custom-dropdown-list-inner">' + listHtml + '</div>' +
      '</div>' +
      '<input type="hidden" name="phoneCountryCode" value="' + escapeHtml(selected.d) + '">' +
    '</div>';
  }

  // Map Form Builder field types to HTML input types
  function getInputType(fieldType) {
    const k = String(fieldType || '').trim().toLowerCase();
    const map = {
      first_name: 'text',
      last_name: 'text',
      text: 'text',
      textarea: 'text',
      email: 'email',
      password: 'password',
      phone: 'tel',
      number: 'number',
      company: 'text',
      company_id: 'text',
      tax_id: 'text',
      date: 'date',
      address: 'text',
      zip_code: 'text',
      city: 'text',
      state: 'text',
      country: 'text'
    };
    return map[k] || 'text';
  }
  
  // Map field type to backend API input name
  function getFieldName(field, index) {
    const t = String(field && field.type != null ? field.type : '').trim().toLowerCase();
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
      zip_code: 'zipCode',
      city: 'city',
      state: 'state',
      country: 'country'
    };
    if (backendMap[t]) return backendMap[t];
    if (t === 'company_tax_information') return 'companyTaxInformation';
    return 'custom_' + String(field.label || '').toLowerCase().replace(/\s+/g, '_') + '_' + index;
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
    var displayLabel = translateLabel(field.label, field.translationKey, field.type) || field.label || 'Company Tax Information';
    var widthClass = 'field-w-' + (field.width || '100');
    var cfg = sanitizeCompanyTaxConfig(field.companyTaxInformation || field);
    var html = '<div class="custom-form-field field-w-100 company-tax-information-block" data-field-type="company_tax_information" data-field-index="' + index + '" data-cti-address-enabled="' + (cfg.address.enabled ? 'true' : 'false') + '" data-cti-country-source="' + escapeHtml(cfg.address.countrySource) + '" data-cti-show-company="' + (cfg.showCompany ? 'true' : 'false') + '">';
    html += '<div class="custom-heading-h3">' + escapeHtml(displayLabel) + '</div>';
    if (field.helpText) {
      html += '<p class="custom-help-text">' + escapeHtml(translateFieldHelpText(field) || field.helpText) + '</p>';
    }

    if (cfg.showCompany) {
      var companyLabel = translateLabel('Company', null, 'company') || 'Company';
      var companyPh = translateFieldPlaceholder({ type: 'company', placeholder: '' }, companyLabel) || companyLabel;
      html += '<div class="custom-form-field field-w-100 company-tax-company-field"><label>' + escapeHtml(companyLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="company" data-field-type="company" data-cti-company="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(companyPh) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
    }

    if (cfg.address.enabled) {
      html += '<div class="company-tax-address-fields form-fields-grid">';
      var addr1Label = translateLabel('Address', null, 'address') || 'Address Line 1';
      var addr2Label = (backendTranslations && backendTranslations.address_line_2) || 'Address Line 2';
      var cityLabel = translateLabel('City', null, 'city') || 'City';
      var zipLabel = translateLabel('Zip / Postal Code', null, 'zip_code') || 'Postal Code';
      html += '<div class="custom-form-field field-w-100"><label>' + escapeHtml(addr1Label) + ' <span class="required">*</span></label>' +
        '<input type="text" name="address" data-field-type="address" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(addr1Label) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-100"><label>' + escapeHtml(String(addr2Label)) + '</label>' +
        '<input type="text" name="address2" data-field-type="address2" data-cti-address="1" data-step="' + (field.step || 1) + '" placeholder="' + escapeHtml(String(addr2Label)) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-50"><label>' + escapeHtml(cityLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="city" data-field-type="city" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(cityLabel) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '<div class="custom-form-field field-w-50"><label>' + escapeHtml(zipLabel) + ' <span class="required">*</span></label>' +
        '<input type="text" name="zipCode" data-field-type="zip_code" data-cti-address="1" data-step="' + (field.step || 1) + '" required placeholder="' + escapeHtml(zipLabel) + '">' +
        '<div class="custom-field-error" style="display:none;"></div></div>';
      html += '</div>';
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

  var DATE_FORMAT_PLACEHOLDERS = {
    dd_slash_mm_yyyy: '05/03/2026',
    mm_slash_dd_yyyy: '03/05/2026',
    yyyy_slash_mm_dd: '2026/03/05',
    yyyy_dash_mm_dd: '2026-03-05',
    dd_dash_mm_yyyy: '05-03-2026',
    mm_dash_dd_yy: '03-05-26',
    dd_dot_mm_yyyy: '05.03.2026',
    yyyymmdd: '20260305',
    dd_short_month_yyyy: '05 Mar 2026',
    d_short_month_yyyy: '5 Mar 2026',
    short_month_dd_yyyy: 'Mar 05, 2026',
    short_month_d_yyyy: 'Mar 5, 2026',
    dd_dash_short_month_yyyy: '05-Mar-2026',
    dd_full_month_yyyy: '05 March 2026',
    full_month_dd_yyyy: 'March 05, 2026',
    d_ordinal_full_month_yyyy: '5th March 2026',
    weekday_full_month_d_yyyy: 'Thursday, March 5, 2026'
  };

  var MONTH_NAMES_SHORT = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  var MONTH_NAMES_FULL = ['january','february','march','april','may','june','july','august','september','october','november','december'];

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

  var TEXT_FORMAT_ERROR_MESSAGES = {
    numbers: 'Please enter numbers only (0-9).',
    alphanumeric_no_spaces: 'Please enter a valid value (e.g. Abc123).',
    alphanumeric_with_spaces: 'Please enter a valid value (e.g. Abc 123).',
    alphanumeric_hyphen_underscore: 'Please enter a valid value (e.g. Abc-12_x).',
    alphabets_no_spaces: 'Please enter a valid value (e.g. Hello).',
    alphabets_with_spaces: 'Please enter a valid value (e.g. Hello World).'
  };

  function getTextFormatSample(formatKey) {
    var fmt = formatKey || 'text';
    return TEXT_FORMAT_SAMPLES[fmt] || null;
  }

  function getTextFormatPlaceholder(formatKey) {
    var sample = getTextFormatSample(formatKey);
    if (!sample || !formatKey || formatKey === 'text') return null;
    return 'e.g. ' + sample;
  }

  function resolveTextFieldPlaceholder(field, displayLabel) {
    var translatedPh = translateFieldPlaceholder(field, '');
    if (translatedPh) return translatedPh;
    var formatPh = getTextFormatPlaceholder(field.textFormat);
    if (formatPh) return formatPh;
    return displayLabel;
  }

  function validateTextFormatValue(value, formatKey) {
    var fmt = formatKey || 'text';
    if (fmt === 'text' || !value) return true;
    var pattern = TEXT_FORMAT_PATTERNS[fmt];
    if (!pattern) return true;
    return pattern.test(value);
  }

  function getTextFormatErrorMessage(formatKey) {
    return TEXT_FORMAT_ERROR_MESSAGES[formatKey] || null;
  }

  function getEnabledFormFields(fields) {
    if (!fields || !Array.isArray(fields)) return [];
    return fields.filter(function(f) {
      if (f && String(f.type || '').toLowerCase() === 'password') return true;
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
    wrap.classList.add('has-field-error');
    errEl.textContent = msg;
    errEl.style.display = 'block';
    hideGlobalFormMessage();
    try {
      wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (scrollErr) {
      try { wrap.scrollIntoView(); } catch (e2) { void e2; }
    }
    try {
      input.focus({ preventScroll: true });
    } catch (focusErr) {
      input.focus();
    }
    return true;
  }

  function showTextFormatErrorNearField(formEl, fieldsConfig, messageOverride) {
    if (!formEl) return false;
    var enabledFields = fieldsConfig ? getEnabledFormFields(fieldsConfig) : [];
    for (var i = 0; i < enabledFields.length; i++) {
      var field = enabledFields[i];
      var type = String(field.type || '').toLowerCase();
      if (type !== 'text' && type !== 'textarea') continue;
      var fmt = field.textFormat || 'text';
      if (fmt === 'text') continue;
      var input = findFormInputByField(formEl, field, i);
      if (!input) continue;
      var val = (input.value && input.value.trim()) || '';
      if (!val) continue;
      if (validateTextFormatValue(val, fmt)) continue;
      var msg = messageOverride || getTextFormatErrorMessage(fmt);
      if (!msg) msg = 'Please enter a value in the correct format.';
      return displayInlineFieldError(input, msg);
    }

    var inputs = formEl.querySelectorAll('input[data-text-format], textarea[data-text-format]');
    for (var j = 0; j < inputs.length; j++) {
      var inp = inputs[j];
      var attrFmt = inp.getAttribute('data-text-format') || 'text';
      if (attrFmt === 'text') continue;
      var attrVal = (inp.value && inp.value.trim()) || '';
      if (!attrVal || validateTextFormatValue(attrVal, attrFmt)) continue;
      var attrMsg = messageOverride || getTextFormatErrorMessage(attrFmt);
      if (!attrMsg) attrMsg = 'Please enter a value in the correct format.';
      return displayInlineFieldError(inp, attrMsg);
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

  function parseDateByFormat(str, formatKey) {
    if (!str || typeof str !== 'string') return null;
    var s = str.trim();
    if (!s) return null;
    var d, m, y;
    var parts, monthIdx;

    switch (formatKey) {
      case 'dd_slash_mm_yyyy':
        parts = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'mm_slash_dd_yyyy':
        parts = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (parts) { m = parts[1]; d = parts[2]; y = parts[3]; }
        break;
      case 'yyyy_slash_mm_dd':
        parts = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'yyyy_dash_mm_dd':
        parts = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'dd_dash_mm_yyyy':
        parts = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'mm_dash_dd_yy':
        parts = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2})$/);
        if (parts) { m = parts[1]; d = parts[2]; y = parts[3]; y = parseInt(y, 10) < 50 ? '20' + y : '19' + y; }
        break;
      case 'dd_dot_mm_yyyy':
        parts = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
        if (parts) { d = parts[1]; m = parts[2]; y = parts[3]; }
        break;
      case 'yyyymmdd':
        parts = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (parts) { y = parts[1]; m = parts[2]; d = parts[3]; }
        break;
      case 'dd_short_month_yyyy':
      case 'd_short_month_yyyy':
        parts = s.match(/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_SHORT.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'short_month_dd_yyyy':
      case 'short_month_d_yyyy':
        parts = s.match(/^([a-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_SHORT.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      case 'dd_dash_short_month_yyyy':
        parts = s.match(/^(\d{1,2})-([a-z]{3})-(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_SHORT.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'dd_full_month_yyyy':
        parts = s.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_FULL.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'full_month_dd_yyyy':
        parts = s.match(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_FULL.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      case 'd_ordinal_full_month_yyyy':
        parts = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+(\d{4})$/i);
        if (parts) { d = parts[1]; y = parts[3]; monthIdx = MONTH_NAMES_FULL.indexOf(parts[2].toLowerCase()); if (monthIdx >= 0) m = String(monthIdx + 1); }
        break;
      case 'weekday_full_month_d_yyyy':
        parts = s.match(/^[a-z]+,\s+([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
        if (parts) { monthIdx = MONTH_NAMES_FULL.indexOf(parts[1].toLowerCase()); if (monthIdx >= 0) { m = String(monthIdx + 1); d = parts[2]; y = parts[3]; } }
        break;
      default:
        return null;
    }

    if (d == null || m == null || y == null) return null;
    var dd = parseInt(d, 10);
    var mm = parseInt(m, 10);
    var yy = parseInt(y, 10);
    if (isNaN(dd) || isNaN(mm) || isNaN(yy) || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    var yStr = String(yy);
    if (yStr.length === 2) yStr = (yy < 50 ? '20' : '19') + yStr;
    var mStr = mm < 10 ? '0' + mm : String(mm);
    var dStr = dd < 10 ? '0' + dd : String(dd);
    return yStr + '-' + mStr + '-' + dStr;
  }

  function formatDateToDisplay(isoYyyyMmDd, formatKey) {
    if (!isoYyyyMmDd || typeof isoYyyyMmDd !== 'string') return '';
    var parts = isoYyyyMmDd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!parts) return '';
    var y = parts[1];
    var m = parts[2];
    var d = parts[3];
    var mm = parseInt(m, 10);
    var dd = parseInt(d, 10);
    var monthShort = MONTH_NAMES_SHORT[mm - 1] ? (MONTH_NAMES_SHORT[mm - 1].charAt(0).toUpperCase() + MONTH_NAMES_SHORT[mm - 1].slice(1)) : '';
    var monthFull = MONTH_NAMES_FULL[mm - 1] ? (MONTH_NAMES_FULL[mm - 1].charAt(0).toUpperCase() + MONTH_NAMES_FULL[mm - 1].slice(1)) : '';
    var ord = (n) => { var j = n % 10, k = n % 100; return n + (j === 1 && k !== 11 ? 'st' : j === 2 && k !== 12 ? 'nd' : j === 3 && k !== 13 ? 'rd' : 'th'); };
    var weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var dateObj = new Date(parseInt(parts[1], 10), mm - 1, dd);
    var weekday = weekdays[dateObj.getDay()];
    switch (formatKey) {
      case 'dd_slash_mm_yyyy': return d + '/' + m + '/' + y;
      case 'mm_slash_dd_yyyy': return m + '/' + d + '/' + y;
      case 'yyyy_slash_mm_dd': return y + '/' + m + '/' + d;
      case 'yyyy_dash_mm_dd': return y + '-' + m + '-' + d;
      case 'dd_dash_mm_yyyy': return d + '-' + m + '-' + y;
      case 'mm_dash_dd_yy': return m + '-' + d + '-' + y.slice(2);
      case 'dd_dot_mm_yyyy': return d + '.' + m + '.' + y;
      case 'yyyymmdd': return y + m + d;
      case 'dd_short_month_yyyy': return d + ' ' + monthShort + ' ' + y;
      case 'd_short_month_yyyy': return String(dd) + ' ' + monthShort + ' ' + y;
      case 'short_month_dd_yyyy': return monthShort + ' ' + d + ', ' + y;
      case 'short_month_d_yyyy': return monthShort + ' ' + dd + ', ' + y;
      case 'dd_dash_short_month_yyyy': return d + '-' + monthShort + '-' + y;
      case 'dd_full_month_yyyy': return d + ' ' + monthFull + ' ' + y;
      case 'full_month_dd_yyyy': return monthFull + ' ' + d + ', ' + y;
      case 'd_ordinal_full_month_yyyy': return ord(dd) + ' ' + monthFull + ' ' + y;
      case 'weekday_full_month_d_yyyy': return weekday + ', ' + monthFull + ' ' + dd + ', ' + y;
      default: return isoYyyyMmDd;
    }
  }
  
  // Build single field HTML (uses translated labels when locale is French)
  function buildFieldHTML(field, index) {
    if (String(field && field.type || '').toLowerCase() === 'company_tax_information') {
      return buildCompanyTaxInformationHTML(field, index);
    }
    var displayLabel = translateLabel(field.label, field.translationKey, field.type) || field.label;
    const inputType = getInputType(field.type);
    const name = getFieldName(field, index);
    const requiredAttr = field.required ? ' required' : '';
    const requiredStar = field.required ? ' <span class="required">*</span>' : '';

    var translatedHelp = translateFieldHelpText(field);
    var helpHtml = translatedHelp ? '<p class="custom-help-text">' + escapeHtml(translatedHelp) + '</p>' : '';
    var phPhone = translateFieldPlaceholder(field, t('phonePlaceholder'));
    var widthClass = 'field-w-' + (field.width || '100');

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
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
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
        '</div>' +
        '<div class="custom-file-upload-error" id="' + zoneId + '-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'phone') {
      var defaultPhoneCountry = (field.phoneCountryCode && String(field.phoneCountryCode).trim()) ? field.phoneCountryCode : shopCountryCode;
      var phoneDropdownId = 'phone-dd-' + index;
      var phoneDropdownHtml = buildCountryCodeDropdownHTML(defaultPhoneCountry, phoneDropdownId);
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-phone-wrapper">' +
          phoneDropdownHtml +
          '<input type="tel" name="' + name + '" data-field-type="phone" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(phPhone) + '">' +
        '</div>' +
        '<div class="custom-phone-error" id="phone-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'heading') {
      return '';
    }

    if (field.type === 'dropdown') {
      var opts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var placeholder = translateFieldPlaceholder(field, t('selectPlaceholder'));
      var listHtml = '';
      opts.forEach(function(o) {
        listHtml += '<div class="custom-select-item" data-value="' + escapeHtml(o) + '">' + escapeHtml(o) + '</div>';
      });
      var ddId = 'custom-dd-' + index;
      var reqDataAttr = field.required ? ' data-required="true"' : '';
      var reqInputAttr = field.required ? ' required' : '';
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-select-dropdown" id="' + ddId + '" data-field-name="' + name + '" data-field-type="dropdown" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + reqDataAttr + '>' +
          '<div class="custom-select-trigger" tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox">' +
            '<span class="custom-select-trigger-text placeholder">' + escapeHtml(placeholder) + '</span>' +
            '<svg class="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"/></svg>' +
          '</div>' +
          '<div class="custom-select-list" role="listbox">' + listHtml + '</div>' +
          '<input type="hidden" name="' + name + '" value=""' + reqInputAttr + '>' +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'radio') {
      var radioOpts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var radioHtml = '';
      radioOpts.forEach(function(o) {
        radioHtml += '<label class="custom-radio-item"><input type="radio" name="' + name + '" value="' + escapeHtml(o) + '" data-field-type="radio" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + '><span class="custom-option-label-text">' + escapeHtml(o) + '</span></label>';
      });
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-options-group">' + radioHtml + '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'checkbox') {
      var checkOpts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
      var minReq = field.minRequired != null ? field.minRequired : (field.required ? 1 : 0);
      var checkboxRequiredStar = (field.required || (field.minRequired != null && field.minRequired >= 1)) ? ' <span class="required">*</span>' : '';
      var checkHtml = '';
      checkOpts.forEach(function(o, idx) {
        var reqAttr = (minReq >= 1 && idx === 0) ? ' required' : '';
        checkHtml += '<label class="custom-checkbox-item"><input type="checkbox" name="' + name + '" value="' + escapeHtml(o) + '" data-field-type="checkbox" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + reqAttr + '><span class="custom-option-label-text">' + escapeHtml(o) + '</span></label>';
      });
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + checkboxRequiredStar + '</label>' +
        helpHtml +
        '<div class="custom-options-group" data-min-required="' + minReq + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' + checkHtml + '</div>' +
        '<div class="custom-checkbox-error" style="display:none;"></div>' +
      '</div>';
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
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + (newsletterRequired ? ' <span class="required">*</span>' : '') + '</label>' +
        helpHtml +
        '<div class="custom-options-group" data-min-required="' + newsletterRequired + '" data-field-name="' + escapeHtml(name) + '" data-field-label="' + escapeHtml(field.label) + '">' +
          newsletterCheckHtml +
        '</div>' +
        '<div class="custom-checkbox-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'textarea') {
      var ph = resolveTextFieldPlaceholder(field, displayLabel);
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<textarea name="' + name + '" rows="4" data-field-type="textarea" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(ph) + '"></textarea>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    var isAddressField = field.type === 'address' || LABEL_TO_KEY[field.label] === 'address';
    if (isAddressField) {
      var addressPh = translateFieldPlaceholder(field, t('addressPlaceholder') || 'Enter your address');
      return '<div class="custom-form-field ' + widthClass + ' address-autocomplete-wrap">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<input type="text" name="' + name + '" data-field-type="address" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '" autocomplete="off"' + requiredAttr + ' placeholder="' + escapeHtml(addressPh) + '">' +
        '<ul class="address-autocomplete-list" role="listbox" aria-label="Address suggestions" style="display:none;"></ul>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'country') {
      var countryOptions = getCountryOptionsForAddressField(field);
      var selectedCountry = pickDefaultCountryForField(field);
      var selectCountryLabel = t('selectCountry');
      var triggerText = selectedCountry ? selectedCountry.n : selectCountryLabel;
      var triggerPlaceholder = !selectedCountry;
      var listItemsHtml = '';
      countryOptions.forEach(function(cp) {
        var activeClass = cp.c === (selectedCountry && selectedCountry.c) ? ' active' : '';
        var searchText = (cp.c + ' ' + cp.n).toLowerCase();
        var codeLower = cp.c.toLowerCase();
        listItemsHtml += '<div class="custom-country-select-item' + activeClass + '" data-value="' + escapeHtml(cp.c) + '" data-name="' + escapeHtml(cp.n) + '" data-search="' + escapeHtml(searchText) + '">' +
          '<span class="custom-country-select-flag-wrap"><img src="' + FLAG_CDN + codeLower + '.png" alt="" class="custom-country-select-flag" role="presentation"></span>' +
          '<span class="custom-country-select-item-name">' + escapeHtml(cp.n) + '</span>' +
        '</div>';
      });
      var triggerFlagSrc = selectedCountry ? FLAG_CDN + selectedCountry.c.toLowerCase() + '.png' : '';
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-country-select-dropdown" data-field-type="country" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '">' +
          '<div class="custom-country-select-trigger" tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox">' +
            (triggerFlagSrc ? '<span class="custom-country-select-trigger-flag"><img src="' + triggerFlagSrc + '" alt="" role="presentation"></span>' : '') +
            '<span class="custom-country-select-trigger-text' + (triggerPlaceholder ? ' placeholder' : '') + '">' + escapeHtml(triggerText) + '</span>' +
            '<svg class="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"/></svg>' +
          '</div>' +
          '<div class="custom-country-select-list custom-dropdown-panel" role="listbox">' +
            '<div class="custom-dropdown-search-wrap">' +
              '<input type="text" class="custom-country-select-search custom-dropdown-search" placeholder="' + escapeHtml(t('searchCountry') || 'Search country...') + '" autocomplete="off" aria-label="' + escapeHtml(t('searchCountry') || 'Search country') + '">' +
            '</div>' +
            '<div class="custom-country-select-no-results custom-dropdown-no-results">No country found</div>' +
            '<div class="custom-country-select-list-inner custom-dropdown-list-inner">' + listItemsHtml + '</div>' +
          '</div>' +
          '<input type="hidden" name="' + name + '" value="' + escapeHtml(selectedCountry ? selectedCountry.c : '') + '"' + requiredAttr + '>' +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    if (field.type === 'date' && field.dateFormat) {
      var datePh = translateFieldPlaceholder(field, DATE_FORMAT_PLACEHOLDERS[field.dateFormat] || 'YYYY-MM-DD');
      var dateWrapId = 'custom-date-wrap-' + index;
      return '<div class="custom-form-field ' + widthClass + '">' +
        '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
        helpHtml +
        '<div class="custom-date-input-wrap" id="' + dateWrapId + '" data-date-format="' + escapeHtml(field.dateFormat) + '">' +
          '<input type="text" name="' + name + '" data-field-type="date" data-date-format="' + escapeHtml(field.dateFormat) + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(datePh) + '" autocomplete="off">' +
          '<button type="button" class="custom-date-picker-btn" aria-label="' + escapeHtml(t('openCalendar') || 'Choose date') + '" tabindex="-1">' +
            '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clip-rule="evenodd"/></svg>' +
          '</button>' +
          '<div class="custom-date-picker" role="dialog" aria-label="' + escapeHtml(t('chooseDate') || 'Choose date') + '" style="display:none;"></div>' +
        '</div>' +
        '<div class="custom-field-error" style="display:none;"></div>' +
      '</div>';
    }

    var inputPlaceholder = resolveTextFieldPlaceholder(field, displayLabel);
    return '<div class="custom-form-field ' + widthClass + '">' +
      '<label>' + escapeHtml(displayLabel) + requiredStar + '</label>' +
      helpHtml +
      '<input type="' + inputType + '" name="' + name + '" data-field-type="' + escapeHtml(field.type) + '" data-text-format="' + escapeHtml(field.textFormat || 'text') + '" data-field-label="' + escapeHtml(field.label) + '" data-step="' + (field.step || 1) + '"' + requiredAttr + ' placeholder="' + escapeHtml(inputPlaceholder) + '">' +
      '<div class="custom-field-error" style="display:none;"></div>' +
    '</div>';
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
  // Password: always render when the field exists in config (ignores the visibility toggle) so the storefront
  // matches the live preview. Remove the field in the app if you do not want a password on the form.
  function buildFormFieldsHTML(fields) {
    if (!fields || fields.length === 0) return { html: '', steps: 1 };
    const enabledFields = fields.filter(function(f) {
      if (f && String(f.type || '').toLowerCase() === 'password') return true;
      return f.enabled !== false;
    });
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
    const stepCount = maxStep;
    if (stepCount > 1) {
      for (let s = 1; s <= stepCount; s++) {
        const stepFields = steps[s] || [];
        html += '<div class="form-step form-fields-grid" data-step="' + s + '"' + (s > 1 ? ' style="display:none"' : '') + '>';
        stepFields.forEach(function(item) {
          if (skipStandaloneCompany && String(item.field.type || '').toLowerCase() === 'company') return;
          html += buildFieldHTML(item.field, item.index);
        });
        html += '</div>';
      }
    } else {
      html += '<div class="form-fields-grid">';
      enabledFields.forEach(function(field, index) {
        if (skipStandaloneCompany && String(field.type || '').toLowerCase() === 'company') return;
        html += buildFieldHTML(field, index);
      });
      html += '</div>';
    }
    return { html: html, steps: stepCount };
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

  function buildRejectedRegistrationMessageHtml() {
    var href = escapeHtml(resolveStorefrontContactHref());
    var lead = t('emailRegistrationRejectedLead');
    if (!lead || lead === 'emailRegistrationRejectedLead') {
      lead = 'We have rejected this email. Please';
    }
    lead = String(lead).replace(/\s+$/, '');
    var cta = t('contactUs');
    if (!cta || cta === 'contactUs') cta = 'Contact us';
    return (
      '<span class="approvefy-rejected-msg">' +
      escapeHtml(lead) +
      '</span> <a href="' +
      href +
      '" class="approvefy-contact-link">' +
      escapeHtml(cta) +
      '</a><span class="approvefy-rejected-msg-tail">.</span>'
    );
  }

  function buildApprovalRemovedSupportMessageHtml() {
    var href = escapeHtml(resolveStorefrontContactHref());
    var lead = t('emailApprovalRemovedLead');
    if (!lead || lead === 'emailApprovalRemovedLead') {
      lead = 'Your account no longer shows as approved in our records. Please';
    }
    lead = String(lead).replace(/\s+$/, '');
    var cta = t('contactSupport');
    if (!cta || cta === 'contactSupport') cta = 'Contact support';
    return (
      '<span class="approvefy-rejected-msg">' +
      escapeHtml(lead) +
      '</span> <a href="' +
      href +
      '" class="approvefy-contact-link">' +
      escapeHtml(cta) +
      '</a><span class="approvefy-rejected-msg-tail">.</span>'
    );
  }

  /** Logged-in customer has at least one Customer-approval "approved" tag (same rules as checkout guard). */
  function customerHasApprovedTagFromSettings(cas) {
    var raw = cas && cas.approvedTag;
    if (!raw || typeof raw !== 'string') {
      return false;
    }
    var parts = raw.split(',').map(function (s) {
      return String(s || '').trim().toLowerCase();
    }).filter(Boolean);
    if (!parts.length) {
      return false;
    }
    var tags = cfg.customerTags;
    if (!Array.isArray(tags)) {
      return false;
    }
    var i;
    var j;
    for (i = 0; i < tags.length; i++) {
      var ct = String(tags[i] == null ? '' : tags[i]).trim().toLowerCase();
      if (!ct) continue;
      for (j = 0; j < parts.length; j++) {
        if (ct === parts[j]) {
          return true;
        }
      }
    }
    return false;
  }

  /** Pre-fill email (and name) when logged in and not yet carrying the approved tag. */
  function shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig) {
    if (!cfg.customerLoggedIn) {
      return false;
    }
    var cas = formConfig && formConfig.customerApprovalSettings;
    if (!cas || !cas.approvedTag || !String(cas.approvedTag).trim()) {
      return true;
    }
    return !customerHasApprovedTagFromSettings(cas);
  }

  function prefillLoggedInCustomerRegistrationFields(formEl, formConfig) {
    if (!formEl || !shouldPrefillLoggedInCustomerWithoutApprovedTag(formConfig)) {
      return;
    }
    var email = typeof cfg.customerEmail === 'string' ? cfg.customerEmail.trim() : '';
    if (!email) {
      return;
    }
    var emailInput = formEl.querySelector('input[name="email"]');
    if (emailInput && !String(emailInput.value || '').trim()) {
      emailInput.value = email;
      try {
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        emailInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (evErr) {
        void evErr;
      }
    }
    var fn = typeof cfg.customerFirstName === 'string' ? cfg.customerFirstName.trim() : '';
    var ln = typeof cfg.customerLastName === 'string' ? cfg.customerLastName.trim() : '';
    if (fn) {
      var firstInp = formEl.querySelector('input[name="firstName"]');
      if (firstInp && !String(firstInp.value || '').trim()) {
        firstInp.value = fn;
      }
    }
    if (ln) {
      var lastInp = formEl.querySelector('input[name="lastName"]');
      if (lastInp && !String(lastInp.value || '').trim()) {
        lastInp.value = ln;
      }
    }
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

  function isValidEmailAddress(value) {
    var email = String(value || '').trim();
    if (!email || email.length > 254) return false;
    if (email.indexOf(' ') !== -1) return false;
    if (email.indexOf('@') <= 0 || email.lastIndexOf('@') !== email.indexOf('@')) return false;
    var parts = email.split('@');
    if (parts.length !== 2) return false;
    var local = parts[0];
    var domain = parts[1];
    if (!local || !domain) return false;
    if (local.length > 64) return false;
    if (domain.indexOf('.') === -1) return false;
    if (domain.startsWith('.') || domain.endsWith('.')) return false;
    if (domain.indexOf('..') !== -1 || local.indexOf('..') !== -1) return false;
    if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
    if (!/^[A-Za-z0-9.-]+$/.test(domain)) return false;
    if (!/[A-Za-z]{2,}$/.test(domain.split('.').pop() || '')) return false;
    return true;
  }

  function pathWithoutLocaleForRegistration(pathname) {
    var p = pathname || '/';
    var m = p.toLowerCase().match(/^(\/[a-z]{2}(?:-[a-z]{2})?)(\/.*|$)/);
    if (m && m[1] && m[1].length <= 6) {
      return m[2] && m[2].length > 0 ? m[2] : '/';
    }
    return p;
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

  /** App embed injects the form on /account/register — hide duplicate section-block loaders. */
  function reconcileRegisterPageSectionBlocks() {
    if (!isAccountRegisterPagePath()) return;
    document.querySelectorAll('[data-approvefy-registration-block]').forEach(function (block) {
      var section = block.closest('.shopify-section');
      var target = section || block;
      target.style.setProperty('display', 'none', 'important');
      target.setAttribute('data-approvefy-hidden-on-register', '1');
      var mount = block.querySelector('.approvefy-registration-mount');
      if (mount) {
        var loading = mount.querySelector('.approvefy-form-loading');
        if (loading && loading.parentNode) loading.parentNode.removeChild(loading);
      }
    });
  }

  function isDedicatedRegistrationPagePath(cas) {
    var current = normalizeComparePathForRegistration(window.location.pathname);
    if (/\/pages\/customer-registration\/?$/i.test(current)) {
      return true;
    }
    var candidates = ['/pages/customer-registration'];
    if (cfg && cfg.registrationPagePath) {
      candidates.push(cfg.registrationPagePath);
    }
    if (cas && cas.registrationPagePath) {
      candidates.push(cas.registrationPagePath);
    }
    var i;
    for (i = 0; i < candidates.length; i++) {
      if (normalizeComparePathForRegistration(candidates[i]) === current) {
        return true;
      }
    }
    return false;
  }

  function storefrontHomeHref() {
    try {
      if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
        return window.Shopify.routes.root;
      }
    } catch (eHome) {
      void eHome;
    }
    return '/';
  }

  function markInlineRegistrationMounted(inlineBlock) {
    if (!inlineBlock) return;
    inlineBlock.setAttribute('data-approvefy-mounted', '1');
    inlineBlock.setAttribute('data-approvefy-mounted-form-id', readEmbedFormId());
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
  
  async function init(shopDomain) {
    var initSeq = ++approvefyInitSeq;
    var inlineRoot = document.querySelector('[data-approvefy-registration-block]');
    var isRegisterPage = isAccountRegisterPagePath();
    var isInline = !!(inlineRoot && !isRegisterPage);
    var onDedicatedRegistrationPage = isDedicatedRegistrationPagePath(null);
    var floatingLoaderId = 'approvefy-inline-floating-loader';
    var clearFloatingInlineLoader = function () {
      var floating = document.getElementById(floatingLoaderId);
      if (floating && floating.parentNode) floating.parentNode.removeChild(floating);
    };
    var registerLoaderId = 'approvefy-register-spinner-loader';
    var clearRegisterSpinnerLoader = function () {
      var loader = document.getElementById(registerLoaderId);
      if (loader && loader.parentNode) loader.parentNode.removeChild(loader);
    };

    if (isInline && inlineRoot) {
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
        window.__approvefyRegistrationFormMounted = false;
        clearStoredRenderedFormCache();
        clearStoredApprovalConfigCache();
        rebuildConfigPromise();
      }
    }
    if (!isInline && window.__approvefyRegistrationFormMounted && getRegistrationFormElement()) {
      if (isRegistrationFormDirty()) return;
    }

    /** Page title first, Registration Form app block below — never inject into Page section. */
    if (onDedicatedRegistrationPage && !inlineRoot) {
      var staleInjected = document.getElementById('custom-registration-container');
      if (staleInjected && staleInjected.parentNode) {
        staleInjected.parentNode.removeChild(staleInjected);
      }
      clearAllApprovefyFormActiveState();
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

    if (isInline && inlineRoot && !readEmbedFormId()) {
      var cachedFormHtml = readCachedRenderedFormHtml();
      if (cachedFormHtml) {
        var mountCached = inlineRoot.querySelector('.approvefy-registration-mount');
        if (mountCached) {
          mountCached.innerHTML = cachedFormHtml;
          setApprovefyFormActiveState(true, inlineRoot);
        }
      }
    }

    if (onDedicatedRegistrationPage && !isShopifyDesignMode()) {
      var gateCfgCached = readCachedConfig();
      if (
        gateCfgCached &&
        gateCfgCached.customerApprovalSettings &&
        gateCfgCached.customerApprovalSettings.redirectSignInLinksToFormPage === false
      ) {
        clearStoredApprovalConfigCache();
        clearStoredRenderedFormCache();
        var homeGateCached = storefrontHomeHref();
        if (
          normalizeComparePathForRegistration(window.location.pathname) !==
          normalizeComparePathForRegistration(homeGateCached)
        ) {
          window.location.replace(homeGateCached);
          return;
        }
      }
      configPromise
        .then(function (gateConfig) {
          if (initSeq !== approvefyInitSeq) return;
          if (!gateConfig || typeof gateConfig !== 'object') return;
          writeCachedConfig(gateConfig);
          var gateCas = gateConfig.customerApprovalSettings;
          if (gateCas && gateCas.redirectSignInLinksToFormPage === false) {
            clearStoredApprovalConfigCache();
            clearStoredRenderedFormCache();
            var homeGate = storefrontHomeHref();
            if (
              normalizeComparePathForRegistration(window.location.pathname) !==
              normalizeComparePathForRegistration(homeGate)
            ) {
              window.location.replace(homeGate);
            }
          }
        })
        .catch(function (gateErr) {
          void gateErr;
        });
    }

    try {
      // Fast path: render immediately from cache on reload (skip when theme embed pins a specific form ID).
      var embedFormIdForCache = readEmbedFormId();
      var cachedConfig = embedFormIdForCache ? null : readCachedConfig();
      if (cachedConfig && typeof cachedConfig === 'object') {
        config = cachedConfig;
        // Background sync: skip in theme editor — section reloads are frequent and heavy.
        if (!isShopifyDesignMode()) {
          reconcileCachedConfigWithNetwork(cachedConfig, initSeq);
        }
      } else {
        config = await configPromise;
      }
      if (!config) throw new Error('Approvefy config unavailable');
      if (config.error) {
        console.warn('[Approvefy] Config API error:', config.error);
      }
      var embedFormId = readEmbedFormId();
      if (config.formPlanLocked || (config.formNotFound && embedFormId)) {
        window.__approvefyFormPlanLockedMessage =
          (typeof config.formPlanLockedMessage === 'string' && config.formPlanLockedMessage.trim()) ||
          'This registration form is not available on your current plan. Clear Form to display in the theme editor or use your active form ID.';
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
        backendTranslations = config.translations;
      }
      if (config.availableLocales && Array.isArray(config.availableLocales) && config.availableLocales.length > 0) {
        backendAvailableLocales = config.availableLocales;
      }
      if (typeof config.customCss === 'string' && config.customCss.trim().length > 0) {
        backendCustomCss = String(config.customCss);
      }
      if (config.fields && Array.isArray(config.fields) && config.fields.length > 0) {
        if (!(config.formPlanLocked || (config.formNotFound && embedFormId))) {
          var formType = (config.formType || '').toLowerCase();
          const formResult = buildFormFieldsHTML(config.fields);
          formFieldsHTML = formResult.html;
          hasConfig = formFieldsHTML.length > 0;
          window.__registrationFormSteps = formResult.steps;
          window.__registrationFormType = formType;
        }
      }
    } catch (e) {
      console.warn('[Approvefy] Could not load form config:', e);
    } finally {
      clearFloatingInlineLoader();
      clearRegisterSpinnerLoader();
      reconcileRegisterPageSectionBlocks();
    }

    if (initSeq !== approvefyInitSeq) return;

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
        redirectSignInLinksToFormPage: true
      };
      if (!cas0 || typeof cas0 !== 'object' || Array.isArray(cas0)) {
        config.customerApprovalSettings = casDefaults;
      } else {
        config.customerApprovalSettings = Object.assign({}, casDefaults, cas0);
        if (typeof cas0.redirectGuestsFromCheckout === 'boolean') {
          config.customerApprovalSettings.redirectGuestsFromCheckout = cas0.redirectGuestsFromCheckout;
        }
        if (typeof cas0.blockLoggedInWithoutApprovedTag === 'boolean') {
          config.customerApprovalSettings.blockLoggedInWithoutApprovedTag = cas0.blockLoggedInWithoutApprovedTag;
        }
        if (typeof cas0.redirectSignInLinksToFormPage === 'boolean') {
          config.customerApprovalSettings.redirectSignInLinksToFormPage = cas0.redirectSignInLinksToFormPage;
        }
        if (typeof cas0.showAuthTabsOnRegistration === 'boolean') {
          config.customerApprovalSettings.showAuthTabsOnRegistration = cas0.showAuthTabsOnRegistration;
        }
        if (!String(config.customerApprovalSettings.approvedTag || '').trim()) {
          config.customerApprovalSettings.approvedTag = casDefaults.approvedTag;
        }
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

    if (
      !isShopifyDesignMode() &&
      config &&
      config.customerApprovalSettings &&
      isDedicatedRegistrationPagePath(config.customerApprovalSettings) &&
      config.customerApprovalSettings.redirectSignInLinksToFormPage === false
    ) {
      var homeHref = storefrontHomeHref();
      if (normalizeComparePathForRegistration(window.location.pathname) !== normalizeComparePathForRegistration(homeHref)) {
        window.location.replace(homeHref);
      }
      return;
    }

    // If there is no active configuration, leave the native Shopify form as-is (register page), or show a message in the section block.
    if (!hasConfig) {
      setApprovefyFormActiveState(false, inlineRoot);
      if (isRegisterPage) {
        reconcileRegisterPageSectionBlocks();
      }
      if (isInline && inlineRoot) {
        var mountEmpty = inlineRoot.querySelector('.approvefy-registration-mount');
        if (mountEmpty) {
          var planLockedMsg =
            window.__approvefyFormPlanLockedMessage ||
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

    // We have a configured form: build markup, then activate scoped form state after mount.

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
    function readLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage && cfg.customerLoggedIn) {
          var v = sessionStorage.getItem(getLoggedInPendingSessionKey());
          return v === '1' || v === 'true';
        }
      } catch (eRead) {
        void eRead;
      }
      return false;
    }
    function clearLoggedInPendingSubmittedSession() {
      try {
        if (window.sessionStorage) sessionStorage.removeItem(getLoggedInPendingSessionKey());
      } catch (eClr) {
        void eClr;
      }
    }

    const stepCount = window.__registrationFormSteps || 1;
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
    
    var headingFromApi = config ? config.storefrontHeading : null;
    var descFromApi = config ? config.storefrontDescription : null;
    var submitFromApi = config ? config.storefrontSubmitButtonText : null;
    /** Explicit empty string from Form Builder = hide; null/undefined = use defaults. */
    var headingCleared = headingFromApi === '';
    var descCleared = descFromApi === '';
    var cfgHeading =
      !headingCleared && typeof headingFromApi === 'string' ? String(headingFromApi).trim() : '';
    var cfgDesc =
      !descCleared && typeof descFromApi === 'string' ? String(descFromApi).trim() : '';
    var cfgSubmitBtn = typeof submitFromApi === 'string' ? String(submitFromApi).trim() : '';
    var blockHeading =
      isInline && inlineRoot && inlineRoot.getAttribute('data-heading')
        ? String(inlineRoot.getAttribute('data-heading') || '').trim()
        : '';
    var blockDescription =
      isInline && inlineRoot && inlineRoot.getAttribute('data-description')
        ? String(inlineRoot.getAttribute('data-description') || '').trim()
        : '';
    function isCustomerRegistrationPagePath() {
      try {
        var path = (window.location.pathname || '').replace(/\/+$/, '') || '/';
        if (/\/pages\/customer-registration$/i.test(path)) return true;
        var regPath = cfg && cfg.registrationPagePath;
        if (typeof regPath === 'string' && regPath.trim()) {
          var norm = regPath.trim().replace(/\/+$/, '') || '/';
          if (path === norm || path.endsWith(norm)) return true;
        }
      } catch (ePath) {
        void ePath;
      }
      return false;
    }
    var hasBuilderStorefrontCopy = !!(cfgHeading || cfgDesc);
    var hasThemeBlockCopy = !!(blockHeading || blockDescription);
    var skipFormHeader =
      isInline && isCustomerRegistrationPagePath() && !hasBuilderStorefrontCopy && hasThemeBlockCopy;
    var isCompanyForm = (config && config.formType || window.__registrationFormType || '').toLowerCase() === 'company';
    var BUILTIN_EN_COMPANY_HEADING = 'B2B Company';
    var BUILTIN_EN_COMPANY_DESC =
      'Please fill out the information below to register your company. Your application will be reviewed by our team.';
    var BUILTIN_EN_COMPANY_DESC_SHORT = 'Complete the form below to register your company.';
    var BUILTIN_EN_ACCOUNT_HEADING = 'Create Your Account';
    var BUILTIN_EN_FORM_DESC =
      'Please fill out the information below to create your account. Your registration will be reviewed by our team.';
    /** Map any-language built-in heading/description/submit → t() key (so FR saved copy still localizes on /en/). */
    var BUILTIN_HEADING_TO_KEY = {};
    var BUILTIN_DESC_TO_KEY = {};
    var BUILTIN_SUBMIT_LABELS = { Submit: true };
    (function buildBuiltinCopyMaps() {
      function addHeading(text, key) {
        var v = String(text || '').trim();
        if (v) BUILTIN_HEADING_TO_KEY[v] = key;
      }
      function addDesc(text, key) {
        var v = String(text || '').trim();
        if (v) BUILTIN_DESC_TO_KEY[v] = key;
      }
      function addSubmit(text) {
        var v = String(text || '').trim();
        if (v) BUILTIN_SUBMIT_LABELS[v] = true;
      }
      addHeading(BUILTIN_EN_ACCOUNT_HEADING, 'createYourAccount');
      addHeading(BUILTIN_EN_COMPANY_HEADING, 'b2bCompanyHeading');
      addDesc(BUILTIN_EN_FORM_DESC, 'formDescription');
      addDesc(BUILTIN_EN_COMPANY_DESC, 'b2bCompanyDescription');
      addDesc(BUILTIN_EN_COMPANY_DESC_SHORT, 'b2bCompanyDescription');
      addDesc('Remplissez le formulaire ci-dessous pour enregistrer votre entreprise.', 'b2bCompanyDescription');
      Object.keys(TRANSLATIONS).forEach(function (lang) {
        var pack = TRANSLATIONS[lang] || {};
        addHeading(pack.createYourAccount, 'createYourAccount');
        addHeading(pack.b2bCompanyHeading, 'b2bCompanyHeading');
        addDesc(pack.formDescription, 'formDescription');
        addDesc(pack.b2bCompanyDescription, 'b2bCompanyDescription');
        addSubmit(pack.submit);
      });
      if (backendTranslations) {
        addHeading(backendTranslations.create_your_account, 'createYourAccount');
        addHeading(backendTranslations.b2b_company_heading, 'b2bCompanyHeading');
        addDesc(backendTranslations.form_description, 'formDescription');
        addDesc(backendTranslations.b2b_company_description, 'b2bCompanyDescription');
        addSubmit(backendTranslations.submit);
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
    var h2Text = '';
    if (headingCleared) {
      h2Text = '';
    } else if (cfgHeading && !isBuiltinStorefrontHeading(cfgHeading)) {
      h2Text = escapeHtml(cfgHeading);
    } else if (!skipFormHeader) {
      h2Text = blockHeading
        ? escapeHtml(blockHeading)
        : escapeHtml(translateBuiltinHeading(cfgHeading));
    }
    var descText = '';
    if (descCleared) {
      descText = '';
    } else if (cfgDesc && !isBuiltinStorefrontDescription(cfgDesc)) {
      descText = escapeHtml(cfgDesc);
    } else if (!skipFormHeader) {
      descText = blockDescription
        ? escapeHtml(blockDescription)
        : escapeHtml(translateBuiltinDescription(cfgDesc));
    }
    function isBuiltinSubmitButton(text) {
      var v = (text || '').trim();
      return !v || !!BUILTIN_SUBMIT_LABELS[v];
    }
    var submitLabel = isBuiltinSubmitButton(cfgSubmitBtn) ? (t('submit') || 'Submit') : cfgSubmitBtn;
    var formHeaderHtml = '';
    if (!skipFormHeader && (h2Text || descText)) {
      formHeaderHtml =
        (h2Text ? '<h2 class="approvefy-form-title">' + h2Text + '</h2>' : '') +
        (descText ? '<p class="approvefy-form-description form-description">' + descText + '</p>' : '');
    }
    var customerAlreadyApproved = cfg.customerLoggedIn && customerHasApprovedTagFromSettings(config && config.customerApprovalSettings);

    function storefrontAccountPath(segment) {
      var path = window.location.pathname || '';
      var regMarker = '/account/register';
      var regIdx = path.indexOf(regMarker);
      if (regIdx !== -1) {
        return path.slice(0, regIdx) + '/account/' + segment + path.slice(regIdx + regMarker.length);
      }
      var loginMarker = '/account/login';
      var loginIdx = path.indexOf(loginMarker);
      if (loginIdx !== -1) {
        return path.slice(0, loginIdx) + '/account/' + segment + path.slice(loginIdx + loginMarker.length);
      }
      var pref = path.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + '/account/' + segment;
      return '/account/' + segment;
    }
    function storefrontCustomerAccountHref() {
      var path = window.location.pathname || '';
      var regMarker = '/account/register';
      var regIdx = path.indexOf(regMarker);
      if (regIdx !== -1) {
        return path.slice(0, regIdx) + '/account' + path.slice(regIdx + regMarker.length);
      }
      var loginMarker = '/account/login';
      var loginIdx = path.indexOf(loginMarker);
      if (loginIdx !== -1) {
        return path.slice(0, loginIdx) + '/account' + path.slice(loginIdx + loginMarker.length);
      }
      var pref = path.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\//);
      if (pref) return pref[1] + '/account';
      return '/account';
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

    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var showLogin = !!(opts && opts.showLogin);
      var cardTitle = showLogin
        ? 'Registration successful!'
        : t('registrationPendingHeading');
      if (!showLogin && (!cardTitle || cardTitle === 'registrationPendingHeading')) {
        cardTitle = 'Your registration has been submitted successfully.';
      }
      var bodyMsg = (successMsg && String(successMsg).trim()) || '';
      if (!bodyMsg) {
        if (showLogin) {
          bodyMsg =
            'Thank you for registering! Your account is ready. You can log in and start browsing and ordering products.';
        } else {
          var trOk = t('success_message');
          bodyMsg =
            trOk && trOk !== 'success_message'
              ? trOk
              : 'Registration successful! Your account is pending approval. You will receive an email once approved.';
        }
      }
      var successCardIcon =
        '<svg class="approvefy-approved-card__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
        '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.65"/>' +
        '<path d="m8.25 12.25 2.25 2.25L15.75 9" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
      var loginLabel = t('logInTab');
      if (!loginLabel || loginLabel === 'logInTab') loginLabel = 'Log in';
      var loginCtaHtml = showLogin
        ? '<a href="' +
          escapeHtml(shopifyLoginHref) +
          '" class="custom-submit-btn approvefy-approved-cta approvefy-approved-cta--modern" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;">' +
          escapeHtml(loginLabel) +
          '</a>'
        : '';
      return (
        '<div id="custom-registration-container" class="approvefy-approved-screen approvefy-success-screen">' +
          '<div class="approvefy-approved-notice approvefy-approved-notice--modern" role="status">' +
            '<div class="approvefy-approved-card">' +
              '<div class="approvefy-approved-card__accent" aria-hidden="true"></div>' +
              '<div class="approvefy-approved-card__icon-wrap">' +
                successCardIcon +
              '</div>' +
              '<h3 class="approvefy-approved-card__title">' + escapeHtml(cardTitle) + '</h3>' +
              '<p class="approvefy-approved-card__body">' + escapeHtml(bodyMsg) + '</p>' +
            '</div>' +
          '</div>' +
          loginCtaHtml +
        '</div>'
      );
    }

    function buildLoggedInPendingSubmittedHtml() {
      var casPending = config && config.customerApprovalSettings;
      var backendPendingTitle =
        casPending && typeof casPending.pendingRegistrationScreenTitle === 'string'
          ? String(casPending.pendingRegistrationScreenTitle).trim()
          : '';
      var backendPendingMsg =
        casPending && typeof casPending.pendingRegistrationScreenMessage === 'string'
          ? String(casPending.pendingRegistrationScreenMessage).trim()
          : '';
      var bodyMsg = backendPendingMsg || t('pendingSubmittedAccountMessage');
      if (!bodyMsg || bodyMsg === 'pendingSubmittedAccountMessage') {
        bodyMsg = t('registrationPendingMessage');
      }
      var cardTitle = backendPendingTitle || t('registrationPendingHeading');
      if (!cardTitle || cardTitle === 'registrationPendingHeading') {
        cardTitle = t('registrationPendingHeading');
      }
      var pendingCardIcon =
        '<svg class="approvefy-pending-card__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
          '<rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.75"/>' +
          '<path d="M3 7l9 6 9-6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
      return (
        '<div id="custom-registration-container">' +
          '<div class="approvefy-pending-notice approvefy-pending-notice--modern" role="status">' +
            '<div class="approvefy-pending-card">' +
              '<div class="approvefy-pending-card__accent" aria-hidden="true"></div>' +
              '<div class="approvefy-pending-card__icon-wrap">' +
                pendingCardIcon +
              '</div>' +
              '<h3 class="approvefy-pending-card__title">' + escapeHtml(cardTitle) + '</h3>' +
              '<p class="approvefy-pending-card__body">' + escapeHtml(bodyMsg) + '</p>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    /** Hide theme page title/description (e.g. main-page "Customer Registration") after submit. */
    function hideThemePageIntroForPostSubmit() {
      try {
        var regBlock = document.querySelector('[data-approvefy-registration-block]');
        if (regBlock) regBlock.classList.add('approvefy-post-submit-success');
        else document.body.classList.add('approvefy-post-submit-success');
        var regSection = regBlock && regBlock.closest ? regBlock.closest('.shopify-section') : null;
        if (regSection) {
          var prev = regSection.previousElementSibling;
          while (prev) {
            if (prev.classList && prev.classList.contains('shopify-section')) {
              prev.setAttribute('data-approvefy-hidden-for-success', '1');
              prev.style.setProperty('display', 'none', 'important');
              break;
            }
            prev = prev.previousElementSibling;
          }
        }
        var mainEl =
          document.getElementById('MainContent') ||
          document.querySelector('main') ||
          document.querySelector('[role="main"]');
        var scope = mainEl || document;
        scope.querySelectorAll('.main-page-title, h1.main-page-title, .page-title, .main-page-content').forEach(function(el) {
          var section = el.closest ? el.closest('.shopify-section') : null;
          if (section && isApprovefyHeaderSection(section)) return;
          if (section && section.querySelector('[data-approvefy-registration-block], #custom-registration-container')) {
            return;
          }
          if (section) {
            section.setAttribute('data-approvefy-hidden-for-success', '1');
            section.style.setProperty('display', 'none', 'important');
          } else {
            el.setAttribute('data-approvefy-hidden-for-success', '1');
            el.style.setProperty('display', 'none', 'important');
          }
        });
      } catch (eHideIntro) {
        void eHideIntro;
      }
    }

    function mountLoggedInPendingHtml(htmlStr) {
      if (isInline && inlineRoot) {
        var pm = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!pm) {
          console.warn('[Approvefy] Missing .approvefy-registration-mount inside registration block');
          return;
        }
        pm.innerHTML = htmlStr;
        writeCachedRenderedFormHtml(htmlStr);
        markInlineRegistrationMounted(inlineRoot);
      } else {
        var ctn = document.getElementById('custom-registration-container');
        if (!ctn) {
          ctn = document.createElement('div');
          ctn.id = 'custom-registration-container';
          if (existingRegisterForm && existingRegisterForm.parentNode) {
            existingRegisterForm.parentNode.insertBefore(ctn, existingRegisterForm);
          } else {
            mainContent.insertBefore(ctn, mainContent.firstChild);
          }
        }
        ctn.outerHTML = htmlStr;
      }
      if (existingRegisterForm) {
        existingRegisterForm.style.display = 'none';
      }
      hideThemePageIntroForPostSubmit();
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
      var approvedAccountHref = escapeHtml(storefrontCustomerAccountHref());
      var casApproved = config && config.customerApprovalSettings;
      var successMsgRaw =
        casApproved && typeof casApproved.successMessage === 'string' ? casApproved.successMessage.trim() : '';
      var approvedMessageInner = successMsgRaw
        ? '<div class="approvefy-approved-card__message approvefy-approved-message-html">' + successMsgRaw + '</div>'
        : '<p class="approvefy-approved-card__body">' + escapeHtml(t('approvedAccountMessage')) + '</p>';
      var approvedCardIcon =
        '<svg class="approvefy-approved-card__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
        '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.65"/>' +
        '<path d="m8.25 12.25 2.25 2.25L15.75 9" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
      var approvedHTML =
        '<div id="custom-registration-container" class="approvefy-approved-screen">' +
        '<div class="approvefy-approved-notice approvefy-approved-notice--modern" role="status">' +
        '<div class="approvefy-approved-card">' +
        '<div class="approvefy-approved-card__accent" aria-hidden="true"></div>' +
        '<div class="approvefy-approved-card__icon-wrap">' +
        approvedCardIcon +
        '</div>' +
        '<h3 class="approvefy-approved-card__title">' +
        escapeHtml(t('approvedAccountHeading')) +
        '</h3>' +
        approvedMessageInner +
        '</div>' +
        '</div>' +
        '<a href="' +
        approvedAccountHref +
        '" class="custom-submit-btn approvefy-approved-cta approvefy-approved-cta--modern" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;">' +
        escapeHtml(t('myAccount')) +
        '</a>' +
        '</div>';

      if (isInline && inlineRoot) {
        var approvedMount = inlineRoot.querySelector('.approvefy-registration-mount');
        if (!approvedMount) {
          console.warn('[Approvefy] Missing .approvefy-registration-mount inside registration block');
          return;
        }
        approvedMount.innerHTML = approvedHTML;
        writeCachedRenderedFormHtml(approvedHTML);
        markInlineRegistrationMounted(inlineRoot);
      } else {
        if (!container) {
          container = document.createElement('div');
          container.id = 'custom-registration-container';
          if (existingRegisterForm && existingRegisterForm.parentNode) {
            existingRegisterForm.parentNode.insertBefore(container, existingRegisterForm);
          } else {
            mainContent.insertBefore(container, mainContent.firstChild);
          }
        }
        container.outerHTML = approvedHTML;
      }

      if (existingRegisterForm) {
        existingRegisterForm.style.display = 'none';
      }
      hideThemePageIntroForPostSubmit();
      return;
    }

    // Do not treat Shopify tag `status:pending` alone as "form already submitted": the
    // customers_create webhook tags new accounts before they fill this form, which would
    // hide the form prematurely. Show this screen when Approvefy has a pending DB row for
    // this logged-in customer (config) and/or the session flag right after POST. If the
    // merchant removed the pending application in the app, the server returns false — then
    // clear the session flag so the registration form shows again (not a stuck pending card).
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
      !customerHasApprovedTagFromSettings(casPendingGate) &&
      (pendingFromServer === true ||
        (pendingFromServer !== false && readLoggedInPendingSubmittedSession()));
    if (showLoggedInPendingSubmittedView) {
      mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
      return;
    }

    var showAuthTabs =
      !!(casPendingGate && casPendingGate.showAuthTabsOnRegistration !== false);
    var authTabsHtml = '';
    if (showAuthTabs) {
      var authTabsNavHref = cfg.customerLoggedIn ? storefrontCustomerAccountHref() : shopifyLoginHref;
      var authTabsNavLabel = cfg.customerLoggedIn ? t('myAccount') : t('logInTab');
      var authTabsAriaLabel = cfg.customerLoggedIn
        ? escapeHtml(t('myAccount') + ' / ' + t('signUpTab'))
        : escapeHtml(t('logInTab') + ' / ' + t('signUpTab'));
      authTabsHtml =
        '<div class="approvefy-auth-tabs" aria-label="' + authTabsAriaLabel + '">' +
          '<a class="approvefy-auth-tab approvefy-auth-tab--link" href="' + escapeHtml(authTabsNavHref) + '">' + escapeHtml(authTabsNavLabel) + '</a>' +
          '<span class="approvefy-auth-tab approvefy-auth-tab--active" aria-current="page">' + escapeHtml(t('signUpTab')) + '</span>' +
        '</div>';
    }

    const formHTML = `
      <div id="custom-registration-container">
        ${authTabsHtml}
        ${formHeaderHtml}
        <form id="custom-registration-form" novalidate>
          ${formFieldsHTML}
          ${stepNavHTML}
          <button type="submit" class="custom-submit-btn form-final-step" id="custom-submit-btn" ${stepCount > 1 ? 'style="display:none"' : ''}>
            <span id="btn-text">${escapeHtml(submitLabel)}</span>
            <span id="btn-loading" class="custom-btn-loading" style="display:none;">
              <span class="custom-btn-spinner" aria-hidden="true"></span>
              <span>${escapeHtml(t('processing'))}</span>
            </span>
          </button>
        </form>
        <div class="custom-message approvefy-form-footer-message" id="custom-message"></div>
      </div>
    `;
    
    // Apply appearance styles before mount so cold loads do not flash/rescale after first paint.
    var existingThemeStyle = document.getElementById('customer-approval-theme-style');
    if (existingThemeStyle) existingThemeStyle.remove();
    if (backendCustomCss && typeof backendCustomCss === 'string' && backendCustomCss.trim().length > 0) {
      try {
        var styleEl = document.createElement('style');
        styleEl.id = 'customer-approval-theme-style';
        styleEl.type = 'text/css';
        styleEl.appendChild(document.createTextNode(scopeThemeCssToForm(backendCustomCss)));
        document.head.appendChild(styleEl);
      } catch (e) {
        console.warn('[Approvefy] Failed to apply custom CSS from settings:', e);
      }
    }

    function injectGoogleFontDeferred() {
      var existingFontLink = document.getElementById('customer-approval-google-font');
      if (existingFontLink) existingFontLink.remove();
      if (!(config.googleFont && typeof config.googleFont === 'string' && config.googleFont.trim().length > 0)) return;
      try {
        var fontFamilyParam = config.googleFont.trim().replace(/\s+/g, '+');
        var fontLink = document.createElement('link');
        fontLink.id = 'customer-approval-google-font';
        fontLink.rel = 'stylesheet';
        fontLink.href = 'https://fonts.googleapis.com/css2?family=' + fontFamilyParam + ':wght@400;500;600;700&display=swap';
        document.head.appendChild(fontLink);
      } catch (e) {
        console.warn('[Approvefy] Failed to load Google Font:', e);
      }
    }

    if (initSeq !== approvefyInitSeq) return;

    var preservedFormValues = captureRegistrationFormFieldValues();

    if (isInline && inlineRoot) {
      var mountPt = inlineRoot.querySelector('.approvefy-registration-mount');
      if (!mountPt) {
        console.warn('[Approvefy] Missing .approvefy-registration-mount inside registration block');
        return;
      }
      mountPt.innerHTML = formHTML;
      writeCachedRenderedFormHtml(formHTML);
      markInlineRegistrationMounted(inlineRoot);
    } else {
      // If no container exists yet, create one now at the right place
      if (!container) {
        container = document.createElement('div');
        container.id = 'custom-registration-container';
        if (existingRegisterForm && existingRegisterForm.parentNode) {
          existingRegisterForm.parentNode.insertBefore(container, existingRegisterForm);
        } else {
          mainContent.insertBefore(container, mainContent.firstChild);
        }
      }

      container.outerHTML = formHTML;
    }
    setApprovefyFormActiveState(true, isInline ? inlineRoot : null);
    if (isRegisterPage) {
      reconcileRegisterPageSectionBlocks();
    }
    window.__approvefyRegistrationFormMounted = true;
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
    
    const form = document.getElementById('custom-registration-form');
    if (!form) return;
    if (initSeq !== approvefyInitSeq) return;

    prefillLoggedInCustomerRegistrationFields(form, config);
    lockLoggedInCustomerEmailField(form);
    if (preservedFormValues) restoreRegistrationFormFieldValues(preservedFormValues);

    if (cfg.customerLoggedIn && cfg.shopifyLoggedInCustomerId != null && String(cfg.shopifyLoggedInCustomerId) !== '') {
      var hidCid = document.createElement('input');
      hidCid.type = 'hidden';
      hidCid.name = 'loggedInShopifyCustomerId';
      hidCid.value = String(cfg.shopifyLoggedInCustomerId);
      form.appendChild(hidCid);
    }

    form.addEventListener('input', function(e) {
      var target = e.target;
      var wrap = target.closest('.custom-form-field');
      if (wrap) {
        wrap.classList.remove('has-field-error');
        var err = wrap.querySelector('.custom-field-error');
        if (err) { err.style.display = 'none'; err.textContent = ''; }
      }
    });
    form.addEventListener('change', function(e) {
      var target = e.target;
      var wrap = target.closest('.custom-form-field');
      if (wrap) {
        wrap.classList.remove('has-field-error');
        var err = wrap.querySelector('.custom-field-error');
        if (err) { err.style.display = 'none'; err.textContent = ''; }
      }
    });
    
    const currentStepCount = window.__registrationFormSteps || 1;
    var updateStepUI;
    if (currentStepCount > 1) {
      let currentStep = 1;
      const steps = form.querySelectorAll('.form-step');
      const prevBtn = document.getElementById('step-prev-btn');
      const nextBtn = document.getElementById('step-next-btn');
      const stepIndicator = document.getElementById('step-indicator');
      const stepProgressBar = document.getElementById('step-progress-bar');
      const stepProgressTrack = document.getElementById('step-progress-track');
      const stepProgressText = document.getElementById('step-progress-text');
      const stepProgressRoot = document.getElementById('step-progress-root');
      var finalElements = form.querySelectorAll('.form-final-step');
      var applyProgressBarColors = function() {
        if (stepProgressTrack) {
          stepProgressTrack.style.setProperty('background-color', '#e5e7eb', 'important');
          stepProgressTrack.style.setProperty('background-image', 'none', 'important');
        }
        if (stepProgressBar) {
          stepProgressBar.style.setProperty('display', 'block', 'important');
          stepProgressBar.style.setProperty('min-height', '10px', 'important');
          stepProgressBar.style.setProperty('height', '100%', 'important');
          stepProgressBar.style.setProperty('background-color', '#2563eb', 'important');
          stepProgressBar.style.setProperty('background-image', 'linear-gradient(90deg, #1d4ed8, #6366f1)', 'important');
          stepProgressBar.style.setProperty('box-shadow', 'inset 0 0 0 1px rgba(255,255,255,0.2)', 'important');
        }
      };
      updateStepUI = function() {
        steps.forEach(function(el, idx) { el.style.display = (idx + 1) === currentStep ? 'block' : 'none'; });
        if (prevBtn) prevBtn.disabled = currentStep <= 1;
        if (nextBtn) { nextBtn.textContent = currentStep >= currentStepCount ? (t('submit') || 'Submit') : t('next'); nextBtn.type = currentStep >= currentStepCount ? 'submit' : 'button'; }
        if (stepIndicator) stepIndicator.textContent = t('stepOf') + ' ' + currentStep + ' ' + t('of') + ' ' + currentStepCount;
        var pct = Math.min(100, Math.round((currentStep / currentStepCount) * 100));
        var pctMsg = (t('progressComplete') || '{pct}% complete').replace('{pct}', String(pct));
        applyProgressBarColors();
        if (stepProgressBar) stepProgressBar.style.setProperty('width', pct + '%', 'important');
        if (stepProgressText) stepProgressText.textContent = pctMsg;
        if (stepProgressRoot) {
          stepProgressRoot.setAttribute('aria-valuenow', String(pct));
          stepProgressRoot.setAttribute('aria-label', pctMsg);
        }
        finalElements.forEach(function(el) { el.style.display = currentStep >= currentStepCount ? 'block' : 'none'; });
      };
      if (prevBtn) prevBtn.addEventListener('click', function() { if (currentStep > 1) { currentStep--; updateStepUI(); } });
      if (nextBtn) nextBtn.addEventListener('click', function(e) { if (currentStep < currentStepCount) { e.preventDefault(); currentStep++; updateStepUI(); } });
      updateStepUI();
    }
    
    var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
    var ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.pdf'];
    var fileDataMap = {};

    function initFileUploadZones() {
      var zones = form.querySelectorAll('.custom-file-upload-zone');
      zones.forEach(function(zone) {
        var input = zone.querySelector('input[type="file"]');
        var fieldName = zone.getAttribute('data-field-name');
        var maxCount = parseInt(zone.getAttribute('data-max-file-count'), 10) || 1;
        var maxFileSizeMb = parseInt(zone.getAttribute('data-max-file-size-mb'), 10) || 5;
        var maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
        var errorDiv = document.getElementById(zone.id + '-error');

        zone.addEventListener('click', function(e) {
          if (e.target === input) return;
          input.click();
        });

        zone.addEventListener('dragover', function(e) {
          e.preventDefault();
          zone.classList.add('dragover');
        });

        zone.addEventListener('dragleave', function() {
          zone.classList.remove('dragover');
        });

        zone.addEventListener('drop', function(e) {
          e.preventDefault();
          zone.classList.remove('dragover');
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            var existing = fileDataMap[fieldName];
            var existingCount = Array.isArray(existing) ? existing.length : (existing ? 1 : 0);
            var incomingCount = e.dataTransfer.files.length;
            if (existingCount >= maxCount || existingCount + incomingCount > maxCount) {
              if (errorDiv) {
                var countErrorMsg = t('fileCountError');
        if (!countErrorMsg || countErrorMsg === 'fileCountError') countErrorMsg = 'You can upload a maximum of {max} file(s).';
                if (countErrorMsg.indexOf('{max}') === -1) countErrorMsg = 'You can upload a maximum of {max} file(s).';
                errorDiv.textContent = countErrorMsg.replace('{max}', String(maxCount));
                errorDiv.style.display = 'block';
              }
              return;
            }
            var allowed = Math.min(maxCount - existingCount, incomingCount);
            var files = Array.prototype.slice.call(e.dataTransfer.files, 0, allowed);
            handleFileSelect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });

        input.addEventListener('change', function() {
          if (input.files && input.files.length > 0) {
            var existing = fileDataMap[fieldName];
            var existingCount = Array.isArray(existing) ? existing.length : (existing ? 1 : 0);
            var incomingCount = input.files.length;
            if (existingCount >= maxCount || existingCount + incomingCount > maxCount) {
              if (errorDiv) {
                var countErrorMsg = t('fileCountError');
        if (!countErrorMsg || countErrorMsg === 'fileCountError') countErrorMsg = 'You can upload a maximum of {max} file(s).';
                if (countErrorMsg.indexOf('{max}') === -1) countErrorMsg = 'You can upload a maximum of {max} file(s).';
                errorDiv.textContent = countErrorMsg.replace('{max}', String(maxCount));
                errorDiv.style.display = 'block';
              }
              input.value = '';
              return;
            }
            var allowed = Math.min(maxCount - existingCount, incomingCount);
            var files = Array.prototype.slice.call(input.files, 0, allowed);
            handleFileSelect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });
      });
    }

    function handleFileSelect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      if (errorDiv) { errorDiv.style.display = 'none'; errorDiv.textContent = ''; }
      if (!files || files.length === 0) return;
      maxCount = maxCount || 1;
      maxFileSizeBytes = maxFileSizeBytes || (5 * 1024 * 1024);
      var fileList = files.length ? Array.isArray(files) ? files : [files] : [];
      var existing = fileDataMap[fieldName];
      var existingCount = Array.isArray(existing) ? existing.length : (existing ? 1 : 0);
      if (existingCount + fileList.length > maxCount) {
        if (errorDiv) {
          var countErrorMsg = t('fileCountError');
        if (!countErrorMsg || countErrorMsg === 'fileCountError') countErrorMsg = 'You can upload a maximum of {max} file(s).';
          if (countErrorMsg.indexOf('{max}') === -1) countErrorMsg = 'You can upload a maximum of {max} file(s).';
          errorDiv.textContent = countErrorMsg.replace('{max}', String(maxCount));
          errorDiv.style.display = 'block';
        }
        return;
      }
      var hasError = false;
      var results = [];
      var pending = fileList.length;
      var maxMb = Math.round(maxFileSizeBytes / (1024 * 1024));
      var progressWrap = zone.querySelector('.custom-file-upload-progress');
      var progressBar = zone.querySelector('.custom-file-upload-progress-bar');
      var progressText = zone.querySelector('.custom-file-upload-progress-text');
      var totalBytes = 0;
      fileList.forEach(function(f) { totalBytes += f.size; });
      var loadedByIndex = {};
      function updateProgress() {
        if (!progressBar || !progressText) return;
        var loaded = 0;
        for (var k in loadedByIndex) loaded += loadedByIndex[k];
        var pct = totalBytes ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0;
        progressBar.style.width = pct + '%';
        var label = t('uploadProgress') || 'Uploading';
        progressText.textContent = label + ' ' + pct + '%';
      }
      var readersStarted = 0;
      if (progressWrap && progressBar && progressText) {
        progressWrap.style.display = 'block';
        progressBar.style.width = '0%';
        var startLabel = t('uploadProgress') || 'Uploading';
        progressText.textContent = startLabel + ' 0%';
      }
      fileList.forEach(function(file, idx) {
        var ext = '.' + file.name.split('.').pop().toLowerCase();
        if (ALLOWED_EXT.indexOf(ext) === -1 && ALLOWED_TYPES.indexOf(file.type) === -1) {
          var typeErr = t('fileTypeError');
          if (errorDiv) { errorDiv.textContent = (typeErr && typeErr !== 'fileTypeError') ? typeErr : 'Only JPG, PNG, and PDF files are allowed.'; errorDiv.style.display = 'block'; }
          hasError = true;
          return;
        }
        if (file.size > maxFileSizeBytes) {
          if (errorDiv) {
            var sizeErrorMsg = t('fileSizeError');
            if (!sizeErrorMsg || sizeErrorMsg === 'fileSizeError') sizeErrorMsg = 'File size must be under {max} MB.';
            if (sizeErrorMsg.indexOf('{max}') === -1) sizeErrorMsg = 'File size must be under {max} MB.';
            errorDiv.textContent = sizeErrorMsg.replace('{max}', String(maxMb));
            errorDiv.style.display = 'block';
          }
          hasError = true;
          return;
        }
        readersStarted++;
        var reader = new FileReader();
        reader.onprogress = function(e) {
          loadedByIndex[idx] = (e && e.lengthComputable && e.loaded != null) ? e.loaded : file.size;
          updateProgress();
        };
        reader.onload = function() {
          if (hasError) return;
          loadedByIndex[idx] = file.size;
          updateProgress();
          results.push({ name: file.name, type: file.type, size: file.size, data: reader.result });
          pending--;
          if (pending === 0) {
            if (progressWrap && progressBar && progressText) {
              progressWrap.style.display = 'none';
              progressBar.style.width = '0%';
            }
            var existingArr = Array.isArray(existing) ? existing.slice() : (existing ? [existing] : []);
            var combined = existingArr.concat(results).slice(0, maxCount);
            if (combined.length === 1) {
              fileDataMap[fieldName] = combined[0];
            } else {
              fileDataMap[fieldName] = combined;
            }
            renderFileList(zone, fieldName);
          }
        };
        reader.readAsDataURL(file);
      });
      if (readersStarted === 0 && progressWrap) progressWrap.style.display = 'none';
    }

    function renderFileList(zone, fieldName) {
      var list = zone.querySelector('.custom-file-upload-list');
      var textEl = zone.querySelector('.custom-file-upload-text');
      var hintEl = zone.querySelector('.custom-file-upload-hint');
      if (!list) return;
      list.innerHTML = '';
      var value = fileDataMap[fieldName];
      var files = Array.isArray(value) ? value.slice() : (value ? [value] : []);
      if (!files.length) {
        zone.classList.remove('has-file');
        if (textEl) textEl.textContent = t('uploadClickOrDrag');
        if (hintEl) { var mb = zone.getAttribute('data-max-file-size-mb') || '5'; var h = t('uploadHintMax'); hintEl.textContent = (h && h !== 'uploadHintMax') ? h.replace('{max}', mb) : 'JPG, PNG, PDF \u2014 Max ' + mb + ' MB'; }
        return;
      }
      files.forEach(function(file, idx) {
        var row = document.createElement('div');
        row.className = 'custom-file-item';
        var nameSpan = document.createElement('span');
        nameSpan.className = 'custom-file-item-name';
        nameSpan.textContent = file.name;
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'custom-file-item-remove';
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          var current = fileDataMap[fieldName];
          var arr = Array.isArray(current) ? current.slice() : (current ? [current] : []);
          arr.splice(idx, 1);
          if (!arr.length) {
            delete fileDataMap[fieldName];
          } else if (arr.length === 1) {
            fileDataMap[fieldName] = arr[0];
          } else {
            fileDataMap[fieldName] = arr;
          }
          var input = zone.querySelector('input[type="file"]');
          if (input) input.value = '';
          renderFileList(zone, fieldName);
        });
        row.appendChild(nameSpan);
        row.appendChild(removeBtn);
        list.appendChild(row);
      });
      zone.classList.add('has-file');
      if (files.length === 1) {
        if (textEl) textEl.textContent = files[0].name;
        if (hintEl) hintEl.textContent = (files[0].size / 1024).toFixed(1) + ' KB';
      } else {
        if (textEl) textEl.textContent = files.length + ' ' + (t('filesSelected') || 'files selected');
        if (hintEl) hintEl.textContent = '';
      }
    }

    /**
     * Move open dropdown panels to document.body so they paint above later
     * theme sections (newsletter/footer) without raising the form section
     * z-index (which would cover sticky headers).
     */
    /** Ignore outside-click / scroll / resize close right after open (mobile focus+keyboard). */
    var approvefyDropdownCloseGuardUntil = 0;
    function approvefyArmDropdownCloseGuard(ms) {
      approvefyDropdownCloseGuardUntil = Date.now() + (typeof ms === 'number' ? ms : 500);
    }
    function approvefyDropdownCloseGuardActive() {
      return Date.now() < approvefyDropdownCloseGuardUntil;
    }
    function approvefyIsCoarsePointer() {
      try {
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
      } catch (eCoarse) {
        void eCoarse;
      }
      return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    }
    function approvefyIsDropdownSearchTarget(el) {
      if (!el || !el.closest) return false;
      return !!(
        el.closest('.custom-dropdown-search') ||
        el.closest('.custom-phone-country-search') ||
        el.closest('.custom-country-select-search') ||
        el.closest('.custom-dropdown-panel') ||
        el.closest('.custom-phone-country-list') ||
        el.closest('.custom-country-select-list') ||
        el.closest('.custom-select-list')
      );
    }
    function approvefyDropdownSearchIsFocused() {
      var ae = document.activeElement;
      return !!(ae && ae.classList && (
        ae.classList.contains('custom-dropdown-search') ||
        ae.classList.contains('custom-phone-country-search') ||
        ae.classList.contains('custom-country-select-search')
      ));
    }
    function approvefyRepositionOpenDropdowns() {
      document.querySelectorAll('.approvefy-dropdown-ported.open').forEach(function(list) {
        var trigger = list._approvefyTrigger;
        if (trigger) approvefyPositionPortedDropdown(list, trigger, list._approvefyOpts || {});
      });
    }

    function approvefyPortDropdown(list, trigger, opts) {
      if (!list || !trigger) return;
      if (!list._approvefyHome) {
        list._approvefyHome = { parent: list.parentNode, next: list.nextSibling };
      }
      list._approvefyTrigger = trigger;
      list._approvefyOpts = opts || {};
      if (list.parentNode !== document.body) {
        document.body.appendChild(list);
      }
      list.classList.add('approvefy-dropdown-ported', 'open');
      approvefyPositionPortedDropdown(list, trigger, opts);
    }

    function approvefyPositionPortedDropdown(list, trigger, opts) {
      if (!list || !trigger) return;
      var rect = trigger.getBoundingClientRect();
      var gap = 6;
      var width = (opts && opts.matchTrigger)
        ? rect.width
        : Math.max(rect.width, (opts && opts.minWidth) || 300);
      list.style.position = 'fixed';
      list.style.left = Math.round(rect.left) + 'px';
      list.style.width = Math.round(width) + 'px';
      list.style.minWidth = Math.round(width) + 'px';
      list.style.right = 'auto';
      list.style.zIndex = '10050';
      list.style.top = Math.round(rect.bottom + gap) + 'px';
      var listHeight = list.offsetHeight || 320;
      if (rect.bottom + gap + listHeight > window.innerHeight && rect.top > listHeight + gap) {
        list.style.top = Math.round(rect.top - gap - listHeight) + 'px';
      }
    }

    function approvefyUnportDropdown(list) {
      if (!list) return;
      list.classList.remove('open', 'approvefy-dropdown-ported');
      list.style.position = '';
      list.style.top = '';
      list.style.left = '';
      list.style.width = '';
      list.style.minWidth = '';
      list.style.right = '';
      list.style.zIndex = '';
      var home = list._approvefyHome;
      if (home && home.parent) {
        if (home.next && home.next.parentNode === home.parent) {
          home.parent.insertBefore(list, home.next);
        } else {
          home.parent.appendChild(list);
        }
      }
    }

    function initPhoneCountryDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-phone-country-dropdown');
      function closeAll() {
        document.querySelectorAll('.custom-phone-country-list.open').forEach(function(l) {
          approvefyUnportDropdown(l);
        });
        form.querySelectorAll('.custom-phone-country-trigger.open').forEach(function(t) {
          t.classList.remove('open');
          t.setAttribute('aria-expanded', 'false');
        });
      }
      document.addEventListener('click', function(e) {
        if (approvefyDropdownCloseGuardActive()) return;
        if (approvefyIsDropdownSearchTarget(e.target)) return;
        if (!e.target.closest('.custom-phone-country-dropdown') &&
            !e.target.closest('.custom-phone-country-list')) {
          closeAll();
        }
      });
      // Keyboard open/scroll must not close — reposition instead so search stays usable on mobile.
      window.addEventListener('resize', function() {
        if (document.querySelector('.custom-phone-country-list.open')) {
          approvefyRepositionOpenDropdowns();
          return;
        }
      });
      window.addEventListener('scroll', function(e) {
        if (approvefyDropdownCloseGuardActive() || approvefyDropdownSearchIsFocused()) {
          approvefyRepositionOpenDropdowns();
          return;
        }
        if (e.target && e.target.closest && e.target.closest('.custom-phone-country-list')) return;
        if (document.querySelector('.custom-phone-country-list.open')) {
          // Page scroll while open: keep panel aligned to trigger (don't close).
          approvefyRepositionOpenDropdowns();
        }
      }, true);
      dropdowns.forEach(function(dd) {
        var trigger = dd.querySelector('.custom-phone-country-trigger');
        var list = dd.querySelector('.custom-phone-country-list');
        var listInner = dd.querySelector('.custom-phone-country-list-inner');
        var searchInput = dd.querySelector('.custom-phone-country-search');
        var noResults = dd.querySelector('.custom-phone-country-no-results');
        var hidden = dd.querySelector('input[name="phoneCountryCode"]');
        if (!trigger || !list || !hidden) return;

        function filterList(query) {
          var q = (query || '').toLowerCase().trim();
          var items = listInner ? listInner.querySelectorAll('.custom-phone-country-item') : list.querySelectorAll('.custom-phone-country-item');
          var visibleCount = 0;
          items.forEach(function(item) {
            var searchText = item.getAttribute('data-search') || (item.getAttribute('data-dial') + ' ' + item.getAttribute('data-code') + ' ' + item.getAttribute('data-name')).toLowerCase();
            var show = !q || searchText.indexOf(q) !== -1;
            item.setAttribute('data-filter-hidden', show ? 'false' : 'true');
            if (show) visibleCount++;
          });
          if (noResults) noResults.classList.toggle('visible', visibleCount === 0);
        }

        function close() {
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (searchInput) { searchInput.value = ''; filterList(''); }
        }

        function open() {
          closeAll();
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (searchInput) { searchInput.value = ''; filterList(''); }
          approvefyPortDropdown(list, trigger, { minWidth: 300 });
          // Autofocus opens the mobile keyboard and scrolls/resizes → instant close.
          if (searchInput && !approvefyIsCoarsePointer()) searchInput.focus();
        }

        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          var isOpen = list.classList.contains('open');
          if (isOpen) close(); else open();
        });

        if (searchInput) {
          function keepPhoneSearchOpen(e) {
            if (e) e.stopPropagation();
            approvefyArmDropdownCloseGuard(1200);
          }
          searchInput.addEventListener('pointerdown', keepPhoneSearchOpen);
          searchInput.addEventListener('touchstart', keepPhoneSearchOpen, { passive: true });
          searchInput.addEventListener('mousedown', keepPhoneSearchOpen);
          searchInput.addEventListener('click', keepPhoneSearchOpen);
          searchInput.addEventListener('focus', function() {
            approvefyArmDropdownCloseGuard(1200);
            approvefyRepositionOpenDropdowns();
          });
          searchInput.addEventListener('input', function() { filterList(this.value); });
          searchInput.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { close(); e.preventDefault(); }
          });
        }

        list.addEventListener('pointerdown', function(e) { e.stopPropagation(); });
        list.addEventListener('touchstart', function(e) { e.stopPropagation(); }, { passive: true });
        list.addEventListener('mousedown', function(e) { e.stopPropagation(); });
        list.addEventListener('click', function(e) { e.stopPropagation(); });

        var itemsContainer = listInner || list;
        itemsContainer.querySelectorAll('.custom-phone-country-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            if (item.getAttribute('data-filter-hidden') === 'true') return;
            var dial = item.getAttribute('data-dial');
            var code = item.getAttribute('data-code');
            hidden.value = dial;
            var triggerTextEl = trigger.querySelector('.custom-phone-country-trigger-text');
            if (triggerTextEl) triggerTextEl.textContent = dial;
            var triggerFlagImg = trigger.querySelector('.custom-phone-country-trigger-flag img');
            if (triggerFlagImg && code) triggerFlagImg.src = FLAG_CDN + code.toLowerCase() + '.png';
            list.querySelectorAll('.custom-phone-country-item').forEach(function(i) { i.classList.remove('active'); });
            item.classList.add('active');
            close();
            var phoneInput = dd.closest('.custom-phone-wrapper') &&
              dd.closest('.custom-phone-wrapper').querySelector('input[type="tel"], input[name="phone"], input[data-field-type="phone"]');
            if (phoneInput) {
              enforcePhoneNationalFormat(phoneInput);
              var fmtErr = validatePhoneInput(phoneInput);
              var phoneErrorEl = document.getElementById('phone-field-error');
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
        });
      });
    }

    function getSelectedPhoneCountry(phoneInput) {
      var wrapper = phoneInput && phoneInput.closest('.custom-phone-wrapper');
      var dd = wrapper && wrapper.querySelector('.custom-phone-country-dropdown');
      if (!dd) return null;
      var active = dd.querySelector('.custom-phone-country-item.active');
      if (active) {
        return {
          c: active.getAttribute('data-code') || '',
          d: active.getAttribute('data-dial') || '',
          n: active.getAttribute('data-name') || '',
        };
      }
      var hidden = dd.querySelector('input[name="phoneCountryCode"]');
      var dial = hidden && hidden.value ? String(hidden.value).trim() : '';
      for (var i = 0; i < COUNTRY_PHONES.length; i++) {
        if (COUNTRY_PHONES[i].d === dial) return COUNTRY_PHONES[i];
      }
      return dial ? { c: '', d: dial, n: '' } : null;
    }

    /** Digits-only national number, no leading 0, capped to selected country max length. */
    function enforcePhoneNationalFormat(phoneInput) {
      if (!phoneInput) return;
      var val = phoneInput.value || '';
      var startsWithPlus = val.replace(/\s/g, '').charAt(0) === '+';
      if (startsWithPlus) {
        var parsed = parsePhoneWithCountryCode(val.replace(/\s/g, ''));
        if (parsed) {
          var wrapper = phoneInput.closest('.custom-phone-wrapper');
          var dd = wrapper && wrapper.querySelector('.custom-phone-country-dropdown');
          var hidden = dd && dd.querySelector('input[name="phoneCountryCode"]');
          var trigger = dd && dd.querySelector('.custom-phone-country-trigger');
          var list = (dd && dd.querySelector('.custom-phone-country-list')) ||
            document.querySelector('.custom-phone-country-list.approvefy-dropdown-ported');
          var cp = parsed.country;
          if (hidden) hidden.value = cp.d;
          var triggerText = trigger && trigger.querySelector('.custom-phone-country-trigger-text');
          if (triggerText) triggerText.textContent = cp.d;
          var triggerFlagImg = trigger && trigger.querySelector('.custom-phone-country-trigger-flag img');
          if (triggerFlagImg && cp.c) triggerFlagImg.src = FLAG_CDN + cp.c.toLowerCase() + '.png';
          if (list) {
            list.querySelectorAll('.custom-phone-country-item').forEach(function(i) {
              i.classList.toggle('active', i.getAttribute('data-dial') === cp.d);
            });
          }
          val = parsed.nationalNumber;
        }
      }
      var digits = getNationalPhoneDigits(val);
      var country = getSelectedPhoneCountry(phoneInput);
      var rule = getPhoneNsnRule(country && country.c, country && country.d);
      if (digits.length > rule.max) digits = digits.slice(0, rule.max);
      phoneInput.value = digits;
      phoneInput.setAttribute('maxlength', String(rule.max));
      phoneInput.setAttribute('inputmode', 'numeric');
      phoneInput.setAttribute('pattern', '[0-9]*');
      if (rule.min === rule.max) {
        phoneInput.setAttribute('data-phone-nsn-len', String(rule.max));
      } else {
        phoneInput.setAttribute('data-phone-nsn-len', rule.min + '-' + rule.max);
      }
    }

    /** When user types a number starting with + (e.g. +33), sync country dropdown and show only national number in input */
    function initPhoneInputSyncCountryCode() {
      var phoneInputs = form.querySelectorAll('.custom-phone-wrapper input[type="tel"], .custom-phone-wrapper input[name="phone"], .custom-phone-wrapper input[data-field-type="phone"]');
      phoneInputs.forEach(function(phoneInput) {
        enforcePhoneNationalFormat(phoneInput);
        function syncFromValue() {
          enforcePhoneNationalFormat(phoneInput);
        }
        phoneInput.addEventListener('input', syncFromValue);
        phoneInput.addEventListener('blur', syncFromValue);
        phoneInput.addEventListener('paste', function() {
          setTimeout(syncFromValue, 0);
        });
      });
    }

    function initAddressAutocomplete(formEl) {
      // Use OpenStreetMap Nominatim for free address suggestions (fair-use, not guaranteed unlimited)
      var NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
      var DEBOUNCE_MS = 280;
      var wrappers = formEl.querySelectorAll('.address-autocomplete-wrap');
      if (!wrappers.length) return;
      var debounceTimer = null;
      var currentAbort = null;

      function setFormAddress(feature) {
        var props = feature.properties || feature || {};
        var addr = feature.address || {};
        var street = [
          addr.road || props.street,
          addr.house_number || props.housenumber
        ].filter(Boolean).join(' ') || addr.name || props.name || '';
        var city = addr.city || addr.town || addr.village || props.city || '';
        var state = addr.state || props.state || '';
        var postcode = addr.postcode || props.postcode || '';
        var countryCode = (addr.country_code || props.countrycode || '').toUpperCase();
        var addressInput = formEl.querySelector('input[name="address"], input[data-field-type="address"]');
        var cityInput = formEl.querySelector('input[name="city"], input[data-field-type="city"]');
        var stateInput = formEl.querySelector('input[name="state"], input[data-field-type="state"]');
        var zipInput = formEl.querySelector('input[name="zipCode"], input[data-field-type="zip_code"]');
        var countrySelect = formEl.querySelector('select[name="country"]');
        var countryHidden = formEl.querySelector('.custom-country-select-dropdown input[name="country"]');
        if (addressInput) addressInput.value = street;
        if (cityInput) cityInput.value = city;
        if (stateInput) stateInput.value = state;
        if (zipInput) zipInput.value = postcode;
        if (countryCode) {
          if (countrySelect) {
            var opt = countrySelect.querySelector('option[value="' + countryCode + '"]');
            if (opt) countrySelect.value = countryCode;
          }
          if (countryHidden) {
            countryHidden.value = countryCode;
            var dd = countryHidden.closest('.custom-country-select-dropdown');
            var item = dd && dd.querySelector('.custom-country-select-item[data-value="' + countryCode + '"]');
            if (item && dd) {
              var triggerTextEl = dd.querySelector('.custom-country-select-trigger-text');
              if (triggerTextEl) {
                var itemName = (item.getAttribute('data-name') || item.textContent || '').trim();
                triggerTextEl.textContent = itemName;
                triggerTextEl.classList.remove('placeholder');
              }
              var triggerFlagWrap = dd.querySelector('.custom-country-select-trigger-flag');
              if (triggerFlagWrap) {
                var flagImg = triggerFlagWrap.querySelector('img');
                if (flagImg && countryCode) {
                  flagImg.src = FLAG_CDN + countryCode.toLowerCase() + '.png';
                  flagImg.style.display = '';
                }
              }
              dd.querySelectorAll('.custom-country-select-item').forEach(function(i) { i.classList.remove('active'); });
              item.classList.add('active');
            }
          }
          if (typeof syncAllCompanyTaxBlocks === 'function') {
            syncAllCompanyTaxBlocks(formEl);
          }
        }
      }

      function hideAllLists() {
        formEl.querySelectorAll('.address-autocomplete-list').forEach(function(list) {
          list.style.display = 'none';
          list.innerHTML = '';
        });
      }

      wrappers.forEach(function(wrap) {
        var input = wrap.querySelector('input[data-field-type="address"]');
        var list = wrap.querySelector('.address-autocomplete-list');
        if (!input || !list) return;

        function showSuggestions(features) {
          list.innerHTML = '';
          if (!features || features.length === 0) {
            list.style.display = 'none';
            return;
          }
          features.forEach(function(f) {
            var p = f.properties || f || {};
            var a = f.address || {};
            var street = [
              a.road || p.street,
              a.house_number || p.housenumber
            ].filter(Boolean).join(' ') || a.name || p.name || '';
            var city = a.city || a.town || a.village || p.city || '';
            var state = a.state || p.state || '';
            var postcode = a.postcode || p.postcode || '';
            var country = a.country || p.country || '';
            var parts = [street, city, state, postcode, country].filter(Boolean);
            var text = parts.join(', ');
            var li = document.createElement('li');
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            li.textContent = text;
            li.addEventListener('click', function() {
              setFormAddress(f);
              input.value = street;
              hideAllLists();
              input.focus();
            });
            list.appendChild(li);
          });
          list.style.display = 'block';
        }

        function fetchSuggestions(q) {
          if (currentAbort) currentAbort.abort();
          var query = (q || '').trim();
          if (query.length < 2) {
            hideAllLists();
            return;
          }
          currentAbort = new AbortController();
          var url = NOMINATIM_URL + '?q=' + encodeURIComponent(query) + '&format=json&addressdetails=1&limit=6';
          fetch(url, {
            signal: currentAbort.signal,
            headers: {
              'Accept-Language': (typeof locale !== 'undefined' && locale) ? locale : 'en',
              'User-Agent': 'customer-approval-app'
            }
          })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            var features = Array.isArray(data) ? data : (data && data.features) ? data.features : [];
            showSuggestions(features);
          })
          .catch(function(err) {
            if (err.name !== 'AbortError') hideAllLists();
          });
        }

        input.addEventListener('input', function() {
          clearTimeout(debounceTimer);
          debounceTimer = setTimeout(function() {
            fetchSuggestions(input.value);
          }, DEBOUNCE_MS);
        });

        input.addEventListener('focus', function() {
          if (list.children.length > 0) list.style.display = 'block';
        });

        input.addEventListener('blur', function() {
          setTimeout(hideAllLists, 180);
        });

        input.addEventListener('keydown', function(e) {
          var items = list.querySelectorAll('li');
          if (e.key === 'Escape') {
            hideAllLists();
            return;
          }
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
          e.preventDefault();
          if (items.length === 0) return;
          var current = list.querySelector('li[aria-selected="true"]');
          var idx = current ? Array.prototype.indexOf.call(items, current) : -1;
          if (e.key === 'ArrowDown') {
            idx = idx < items.length - 1 ? idx + 1 : 0;
          } else if (e.key === 'ArrowUp') {
            idx = idx <= 0 ? items.length - 1 : idx - 1;
          } else if (e.key === 'Enter' && current) {
            current.click();
            return;
          }
          items.forEach(function(item, i) {
            item.setAttribute('aria-selected', i === idx ? 'true' : 'false');
          });
          if (items[idx]) items[idx].scrollIntoView({ block: 'nearest' });
        });
      });

      document.addEventListener('click', function(e) {
        if (!e.target.closest('.address-autocomplete-wrap')) hideAllLists();
      });
    }

    function getFullPhoneValue() {
      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (!phoneInput || !phoneInput.value.replace(/\s/g, '').length) return '';
      var wrapper = phoneInput.closest('.custom-phone-wrapper');
      var codeInput = wrapper && wrapper.querySelector('input[name="phoneCountryCode"]');
      var code = (codeInput && codeInput.value) ? String(codeInput.value).replace(/\s/g, '') : '';
      var num = getNationalPhoneDigits(phoneInput.value);
      return code ? code + num : num;
    }

    /**
     * Validate phone using selected country NSN length/format.
     * Leading trunk "0" is not counted (country code is selected separately).
     */
    function validatePhoneInput(phoneInput) {
      if (!phoneInput) return null;
      var nationalDigits = getNationalPhoneDigits(phoneInput.value);
      if (!nationalDigits) return null;
      var country = getSelectedPhoneCountry(phoneInput);
      var countryName = (country && country.n) || 'the selected country';
      var dial = (country && country.d) || '';
      var dialDigits = dial.replace(/\D/g, '');
      var rule = getPhoneNsnRule(country && country.c, dial);
      var len = nationalDigits.length;

      if (len > rule.max) {
        return 'Enter a valid ' + (rule.min === rule.max ? rule.max : rule.min + '–' + rule.max) +
          '-digit phone number for ' + countryName + ' (without the leading 0).';
      }
      if (len < rule.min) {
        return 'Enter a valid ' + (rule.min === rule.max ? rule.min : rule.min + '–' + rule.max) +
          '-digit phone number for ' + countryName + ' (without the leading 0).';
      }

      // NANP (+1 US/CA and territories with 10-digit NSN): area/exchange cannot start with 0/1.
      if (dialDigits === '1' && rule.max === 10) {
        if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(nationalDigits)) {
          return 'Enter a valid phone number for ' + countryName + ' (10 digits: area code + local number).';
        }
      }
      // India mobiles start with 6–9.
      if ((country && country.c) === 'IN' && !/^[6-9]\d{9}$/.test(nationalDigits)) {
        return 'Enter a valid 10-digit mobile number for India.';
      }
      // Sri Lanka mobiles start with 7 (e.g. 763798551 from 0763798551).
      if ((country && country.c) === 'LK' && !/^7\d{8}$/.test(nationalDigits)) {
        return 'Enter a valid 9-digit phone number for Sri Lanka (e.g. 763798551).';
      }

      var totalDigits = dialDigits.length + len;
      if (totalDigits < 8 || totalDigits > 15) {
        return 'Phone number must be between 8 and 15 digits (including country code).';
      }
      return null;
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
      if (!phoneInput || !errorEl) return;
      var checkTimeout = null;
      var PHONE_CHECK_DEBOUNCE_MS = 600;
      function doCheck() {
        if (validatePhoneInput(phoneInput)) {
          errorEl.style.display = 'none';
          errorEl.textContent = '';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        var full = getFullPhoneValue();
        if (!full || full.replace(/\D/g, '').length < 8) {
          errorEl.style.display = 'none';
          errorEl.textContent = '';
          phoneInput.removeAttribute('data-phone-taken');
          return;
        }
        var shop = window.Shopify && window.Shopify.shop ? window.Shopify.shop : (typeof shopDomain !== 'undefined' ? shopDomain : '');
        if (!shop) { errorEl.style.display = 'none'; return; }
        fetch('/apps/customer-approval/check-phone?shop=' + encodeURIComponent(shop) + '&phone=' + encodeURIComponent(full), { method: 'GET' })
          .then(function(r) { return r.json(); })
          .then(function(data) {
            if (data.taken) {
              errorEl.textContent = t('phoneAlreadyRegistered');
              errorEl.style.display = 'block';
              phoneInput.setAttribute('data-phone-taken', 'true');
            } else {
              errorEl.style.display = 'none';
              errorEl.textContent = '';
              phoneInput.removeAttribute('data-phone-taken');
            }
          })
          .catch(function() {
            errorEl.style.display = 'none';
            phoneInput.removeAttribute('data-phone-taken');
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
        if (checkTimeout) clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, PHONE_CHECK_DEBOUNCE_MS);
      });
      phoneInput.addEventListener('input', function() {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
        phoneInput.removeAttribute('data-phone-taken');
        if (checkTimeout) clearTimeout(checkTimeout);
        checkTimeout = setTimeout(doCheck, PHONE_CHECK_DEBOUNCE_MS);
      });
    }

    function initCustomSelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-select-dropdown');
      function closeAllSelect() {
        document.querySelectorAll('.custom-select-list.open').forEach(function(l) {
          approvefyUnportDropdown(l);
        });
        form.querySelectorAll('.custom-select-trigger.open').forEach(function(t) {
          t.classList.remove('open');
          t.setAttribute('aria-expanded', 'false');
        });
      }
      document.addEventListener('click', function(e) {
        if (approvefyDropdownCloseGuardActive()) return;
        if (approvefyIsDropdownSearchTarget(e.target)) return;
        if (!e.target.closest('.custom-select-dropdown') &&
            !e.target.closest('.custom-select-list')) {
          closeAllSelect();
        }
      });
      window.addEventListener('resize', function() {
        if (document.querySelector('.custom-select-list.open')) {
          approvefyRepositionOpenDropdowns();
        }
      });
      window.addEventListener('scroll', function(e) {
        if (approvefyDropdownCloseGuardActive()) {
          approvefyRepositionOpenDropdowns();
          return;
        }
        if (e.target && e.target.closest && e.target.closest('.custom-select-list')) return;
        if (document.querySelector('.custom-select-list.open')) {
          approvefyRepositionOpenDropdowns();
        }
      }, true);
      dropdowns.forEach(function(dd) {
        var trigger = dd.querySelector('.custom-select-trigger');
        var list = dd.querySelector('.custom-select-list');
        var hidden = dd.querySelector('input[type="hidden"]');
        var triggerText = trigger && trigger.querySelector('.custom-select-trigger-text');
        if (!trigger || !list || !hidden || !triggerText) return;

        function close() {
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
        }

        function open() {
          closeAllSelect();
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
        }

        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          var isOpen = list.classList.contains('open');
          if (isOpen) close(); else open();
        });

        trigger.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            var isOpen = list.classList.contains('open');
            if (isOpen) close(); else open();
          }
        });

        list.querySelectorAll('.custom-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            var val = item.getAttribute('data-value');
            hidden.value = val;
            triggerText.textContent = val;
            triggerText.classList.remove('placeholder');
            list.querySelectorAll('.custom-select-item').forEach(function(i) { i.classList.remove('active'); });
            item.classList.add('active');
            close();
          });
        });
      });
    }

    function initCountrySelectDropdowns() {
      var dropdowns = form.querySelectorAll('.custom-country-select-dropdown');
      function closeAll() {
        document.querySelectorAll('.custom-country-select-list.open').forEach(function(l) {
          approvefyUnportDropdown(l);
        });
        form.querySelectorAll('.custom-country-select-trigger.open').forEach(function(t) {
          t.classList.remove('open');
          t.setAttribute('aria-expanded', 'false');
        });
      }
      document.addEventListener('click', function(e) {
        if (approvefyDropdownCloseGuardActive()) return;
        if (approvefyIsDropdownSearchTarget(e.target)) return;
        if (!e.target.closest('.custom-country-select-dropdown') &&
            !e.target.closest('.custom-country-select-list')) {
          closeAll();
        }
      });
      window.addEventListener('resize', function() {
        if (document.querySelector('.custom-country-select-list.open')) {
          approvefyRepositionOpenDropdowns();
        }
      });
      window.addEventListener('scroll', function(e) {
        if (approvefyDropdownCloseGuardActive() || approvefyDropdownSearchIsFocused()) {
          approvefyRepositionOpenDropdowns();
          return;
        }
        if (e.target && e.target.closest && e.target.closest('.custom-country-select-list')) return;
        if (document.querySelector('.custom-country-select-list.open')) {
          approvefyRepositionOpenDropdowns();
        }
      }, true);
      dropdowns.forEach(function(dd) {
        var trigger = dd.querySelector('.custom-country-select-trigger');
        var list = dd.querySelector('.custom-country-select-list');
        var listInner = dd.querySelector('.custom-country-select-list-inner');
        var searchInput = dd.querySelector('.custom-country-select-search');
        var noResults = dd.querySelector('.custom-country-select-no-results');
        var hidden = dd.querySelector('input[type="hidden"]');
        if (!trigger || !list || !hidden) return;

        function filterList(query) {
          var q = (query || '').toLowerCase().trim();
          var items = listInner ? listInner.querySelectorAll('.custom-country-select-item') : list.querySelectorAll('.custom-country-select-item');
          var visibleCount = 0;
          items.forEach(function(item) {
            var searchText = item.getAttribute('data-search') || '';
            var show = !q || searchText.indexOf(q) !== -1;
            item.setAttribute('data-filter-hidden', show ? 'false' : 'true');
            if (show) visibleCount++;
          });
          if (noResults) noResults.classList.toggle('visible', visibleCount === 0);
        }

        function close() {
          trigger.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          approvefyUnportDropdown(list);
          if (searchInput) { searchInput.value = ''; filterList(''); }
        }

        function open() {
          closeAll();
          approvefyArmDropdownCloseGuard(500);
          trigger.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (searchInput) { searchInput.value = ''; filterList(''); }
          approvefyPortDropdown(list, trigger, { matchTrigger: true });
          // Autofocus opens the mobile keyboard and scrolls/resizes → instant close.
          if (searchInput && !approvefyIsCoarsePointer()) searchInput.focus();
        }

        trigger.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          var isOpen = list.classList.contains('open');
          if (isOpen) close(); else open();
        });

        if (searchInput) {
          function keepCountrySearchOpen(e) {
            if (e) e.stopPropagation();
            approvefyArmDropdownCloseGuard(1200);
          }
          searchInput.addEventListener('pointerdown', keepCountrySearchOpen);
          searchInput.addEventListener('touchstart', keepCountrySearchOpen, { passive: true });
          searchInput.addEventListener('mousedown', keepCountrySearchOpen);
          searchInput.addEventListener('click', keepCountrySearchOpen);
          searchInput.addEventListener('focus', function() {
            approvefyArmDropdownCloseGuard(1200);
            approvefyRepositionOpenDropdowns();
          });
          searchInput.addEventListener('input', function() { filterList(this.value); });
          searchInput.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { close(); e.preventDefault(); }
          });
        }

        list.addEventListener('pointerdown', function(e) { e.stopPropagation(); });
        list.addEventListener('touchstart', function(e) { e.stopPropagation(); }, { passive: true });
        list.addEventListener('mousedown', function(e) { e.stopPropagation(); });
        list.addEventListener('click', function(e) { e.stopPropagation(); });

        var itemsContainer = listInner || list;
        itemsContainer.querySelectorAll('.custom-country-select-item').forEach(function(item) {
          item.addEventListener('click', function(e) {
            e.preventDefault();
            if (item.getAttribute('data-filter-hidden') === 'true') return;
            var val = item.getAttribute('data-value');
            var text = (item.getAttribute('data-name') || item.textContent || '').trim();
            hidden.value = val || '';
            var triggerTextEl = trigger.querySelector('.custom-country-select-trigger-text');
            if (triggerTextEl) {
              triggerTextEl.textContent = text || (t('selectCountry') || 'Select country');
              triggerTextEl.classList.toggle('placeholder', !val);
            }
            var triggerFlagWrap = trigger.querySelector('.custom-country-select-trigger-flag');
            if (triggerFlagWrap) {
              var flagImg = triggerFlagWrap.querySelector('img');
              if (flagImg && val) {
                flagImg.src = FLAG_CDN + val.toLowerCase() + '.png';
                flagImg.style.display = '';
              } else if (flagImg) flagImg.style.display = 'none';
            } else if (val) {
              var wrap = document.createElement('span');
              wrap.className = 'custom-country-select-trigger-flag';
              var img = document.createElement('img');
              img.src = FLAG_CDN + val.toLowerCase() + '.png';
              img.alt = '';
              img.setAttribute('role', 'presentation');
              wrap.appendChild(img);
              trigger.insertBefore(wrap, triggerTextEl);
            }
            list.querySelectorAll('.custom-country-select-item').forEach(function(i) { i.classList.remove('active'); });
            item.classList.add('active');
            close();
            syncAllCompanyTaxBlocks(form);
          });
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
      var selected = readSelectedCountryCode(formEl);
      var countries = Array.isArray(cfg.countries) ? cfg.countries : [];
      var match = null;
      for (var i = 0; i < countries.length; i++) {
        if (String(countries[i].countryCode || '').toUpperCase() === selected) {
          match = countries[i];
          break;
        }
      }
      // Clear previous dynamic fields so they are never submitted.
      mount.innerHTML = '';
      if (!match || !Array.isArray(match.fields) || match.fields.length === 0) return;

      var sectionHeading =
        translateLabel('Company Tax Information', null, 'company_tax_information') ||
        'Company Tax Information';
      var html = '<div class="custom-heading-h4">' + escapeHtml(sectionHeading) + '</div>';
      match.fields.forEach(function(f) {
        if (!f || typeof f !== 'object') return;
        var rawLabel = String(f.label || 'Field');
        var tk = f.translationKey && String(f.translationKey).trim();
        if (!tk && f.id) {
          tk = 'custom_field_cti' + String(f.id).replace(/[^a-z0-9]/gi, '').slice(0, 16);
        }
        var label = translateLabel(rawLabel, tk, null) || rawLabel;
        var key = String(f.key || '').trim();
        var name = getCompanyTaxSubmitName(key, selected);
        var required = f.required === true;
        var ph = translateFieldPlaceholder(
          { translationKey: tk, type: f.type, placeholder: f.placeholder },
          String(f.placeholder || '')
        );
        var help = '';
        if (f.helpText) {
          help = translateFieldHelpText({ translationKey: tk, type: f.type, helpText: f.helpText }) || String(f.helpText || '');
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
      var monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var openPicker = null;

      function closeAllPickers() {
        if (openPicker) {
          openPicker.querySelector('.custom-date-picker').style.display = 'none';
          openPicker = null;
        }
      }

      wraps.forEach(function(wrap) {
        var input = wrap.querySelector('input[data-date-format]');
        var btn = wrap.querySelector('.custom-date-picker-btn');
        var pickerEl = wrap.querySelector('.custom-date-picker');
        var formatKey = wrap.getAttribute('data-date-format');
        if (!input || !pickerEl || !formatKey) return;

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
          var html = '<div class="custom-date-picker-header">' +
            '<button type="button" class="custom-date-picker-prev" aria-label="Previous month">&lsaquo;</button>' +
            '<span class="custom-date-picker-title">' + monthNames[month] + ' ' + year + '</span>' +
            '<button type="button" class="custom-date-picker-next" aria-label="Next month">&rsaquo;</button>' +
            '</div><table class="custom-date-picker-table"><thead><tr>' +
            '<th scope="col">Su</th><th scope="col">Mo</th><th scope="col">Tu</th><th scope="col">We</th><th scope="col">Th</th><th scope="col">Fr</th><th scope="col">Sa</th>' +
            '</tr></thead><tbody><tr>';
          var dayCount = 0;
          for (var i = 0; i < startDay; i++) {
            var d = prevDays - startDay + i + 1;
            html += '<td class="custom-date-picker-day other-month"><button type="button" data-year="' + prevYear + '" data-month="' + (prevMonth + 1) + '" data-day="' + d + '">' + d + '</button></td>';
            dayCount++;
          }
          for (var dayNum = 1; dayNum <= daysInMonth; dayNum++) {
            if (dayCount > 0 && dayCount % 7 === 0) html += '</tr><tr>';
            html += '<td class="custom-date-picker-day"><button type="button" data-year="' + year + '" data-month="' + (month + 1) + '" data-day="' + dayNum + '">' + dayNum + '</button></td>';
            dayCount++;
          }
          var nextMonthStart = 1;
          while (dayCount % 7 !== 0) {
            html += '<td class="custom-date-picker-day other-month"><button type="button" data-year="' + (month === 11 ? year + 1 : year) + '" data-month="' + (month === 11 ? 1 : month + 2) + '" data-day="' + nextMonthStart + '">' + nextMonthStart + '</button></td>';
            nextMonthStart++;
            dayCount++;
          }
          html += '</tr></tbody></table>';
          pickerEl.innerHTML = html;

          pickerEl.querySelector('.custom-date-picker-prev').addEventListener('click', function(e) {
            e.preventDefault();
            if (month === 0) { month = 11; year--; } else month--;
            renderCalendar(year, month);
          });
          pickerEl.querySelector('.custom-date-picker-next').addEventListener('click', function(e) {
            e.preventDefault();
            if (month === 11) { month = 0; year++; } else month++;
            renderCalendar(year, month);
          });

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

      document.addEventListener('click', function(e) {
        if (openPicker && !openPicker.contains(e.target)) closeAllPickers();
      });
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') closeAllPickers();
      });
    }

    function runApprovefyFieldEnhancements() {
      if (form.querySelector('.custom-file-upload-zone')) {
        initFileUploadZones();
      }
      initPhoneCountryDropdowns();
      initPhoneInputSyncCountryCode();
      initAddressAutocomplete(form);
      initPhoneAlreadyRegisteredCheck();
      initCustomSelectDropdowns();
      initCountrySelectDropdowns();
      initDatePickers();
      initCompanyTaxInformation(form);
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(runApprovefyFieldEnhancements);
      });
    } else {
      setTimeout(runApprovefyFieldEnhancements, 0);
    }

    const submitBtn = document.getElementById('custom-submit-btn');
    const btnText = document.getElementById('btn-text');
    const btnLoading = document.getElementById('btn-loading');
    const messageDiv = document.getElementById('custom-message');
    
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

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
          'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
        showMessage(limitMsg, 'warning');
        return;
      }

      hideGlobalFormMessage();
      clearAllInlineFieldErrors(form);

      var requiredMsg = t('fieldRequired');
      if (!requiredMsg || requiredMsg === 'fieldRequired') requiredMsg = 'This field is required.';
      form.querySelectorAll('.custom-phone-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });

      var requiredInputs = form.querySelectorAll('input[required]:not([type="hidden"]), textarea[required]');
      for (var ri = 0; ri < requiredInputs.length; ri++) {
        var inp = requiredInputs[ri];
        var val = (inp.value && inp.value.trim()) || '';
        if (!val) {
          displayInlineFieldError(inp, requiredMsg);
          return;
        }
      }
      var requiredHidden = form.querySelectorAll('input[type="hidden"][required]');
      for (var rh = 0; rh < requiredHidden.length; rh++) {
        var hid = requiredHidden[rh];
        var hVal = (hid.value && hid.value.trim()) || '';
        if (!hVal) {
          var trigger = hid.closest('.custom-form-field');
          var focusEl = trigger ? trigger.querySelector('[tabindex="0"]') : null;
          if (focusEl) {
            displayInlineFieldError(focusEl, requiredMsg);
          } else {
            displayInlineFieldError(hid, requiredMsg);
          }
          return;
        }
      }
      var radioGroups = form.querySelectorAll('input[type="radio"][required]');
      for (var rg = 0; rg < radioGroups.length; rg++) {
        var r = radioGroups[rg];
        var name = r.getAttribute('name');
        var checked = form.querySelector('input[type="radio"][name="' + name.replace(/"/g, '\\"') + '"]:checked');
        if (!checked) {
          displayInlineFieldError(r, requiredMsg);
          return;
        }
      }

      var emailInputForValidation = form.querySelector('input[name="email"]');
      var emailWrap = emailInputForValidation ? emailInputForValidation.closest('.custom-form-field') : null;
      var emailErrEl = emailWrap ? emailWrap.querySelector('.custom-field-error') : null;
      var emailValueForValidation = emailInputForValidation ? (emailInputForValidation.value || '') : '';
      if (!emailInputForValidation) {
        var hiddenEmailInput = form.querySelector('input[type="hidden"][name="email"]');
        emailValueForValidation = hiddenEmailInput ? (hiddenEmailInput.value || '') : '';
      }
      if (emailValueForValidation && !isValidEmailAddress(emailValueForValidation)) {
        var invalidEmailMsg = t('invalidEmailFormat');
        if (!invalidEmailMsg || invalidEmailMsg === 'invalidEmailFormat') invalidEmailMsg = 'Please enter a valid email address.';
        if (emailErrEl) {
          emailErrEl.textContent = invalidEmailMsg;
          emailErrEl.style.display = 'block';
        } else {
          showMessage(invalidEmailMsg, 'error');
        }
        if (emailInputForValidation) emailInputForValidation.focus();
        return;
      }

      var fileZones = form.querySelectorAll('.custom-file-upload-zone');
      var fileError = false;
      fileZones.forEach(function(zone) {
        var fieldName = zone.getAttribute('data-field-name');
        var isRequired = zone.getAttribute('data-required') === 'true';
        var errorDiv = document.getElementById(zone.id + '-error');
        var value = fileDataMap[fieldName];
        var isEmpty = value == null || (Array.isArray(value) ? value.length === 0 : false);
        if (isRequired && isEmpty) {
          var reqMsg = t('fileRequired');
          if (errorDiv) { errorDiv.textContent = (reqMsg && reqMsg !== 'fileRequired') ? reqMsg : 'This file is required.'; errorDiv.style.display = 'block'; }
          fileError = true;
        }
      });
      if (fileError) return;

      var dateFormatInputsCheck = form.querySelectorAll('input[data-date-format]');
      for (var di = 0; di < dateFormatInputsCheck.length; di++) {
        var dateInp = dateFormatInputsCheck[di];
        var rawVal = (dateInp.value && dateInp.value.trim()) || '';
        if (rawVal) {
          var fmt = dateInp.getAttribute('data-date-format');
          if (!parseDateByFormat(rawVal, fmt)) {
            var dateErrMsg = t('invalidDateFormat');
            if (!dateErrMsg || dateErrMsg === 'invalidDateFormat') dateErrMsg = 'Please enter the date in the correct format.';
            if (!displayInlineFieldError(dateInp, dateErrMsg)) {
              showMessage(dateErrMsg, 'error');
            }
            return;
          }
        }
      }

      if (showTextFormatErrorNearField(form, config && config.fields, null)) {
        return;
      }

      form.querySelectorAll('.custom-checkbox-error').forEach(function(el) { el.style.display = 'none'; el.textContent = ''; });
      var checkboxGroups = form.querySelectorAll('.custom-options-group[data-min-required]');
      for (var cg = 0; cg < checkboxGroups.length; cg++) {
        var group = checkboxGroups[cg];
        var minRequired = parseInt(group.getAttribute('data-min-required'), 10) || 0;
        if (minRequired < 1) continue;
        var checkedCount = group.querySelectorAll('input[type="checkbox"]:checked').length;
        if (checkedCount < minRequired) {
          var label = group.getAttribute('data-field-label') || t('thisField');
          var msgKey = t('checkboxMinRequired');
          var cbMsg = (msgKey && msgKey !== 'checkboxMinRequired') ? msgKey : 'Please select at least {min} option(s) for "{label}".';
          cbMsg = cbMsg.replace('{min}', String(minRequired)).replace('{label}', label);
          var fieldWrap = group.closest('.custom-form-field');
          var cbErrEl = fieldWrap ? fieldWrap.querySelector('.custom-checkbox-error') : null;
          if (cbErrEl) {
            cbErrEl.textContent = cbMsg;
            cbErrEl.style.display = 'block';
          } else {
            showMessage(cbMsg, 'error');
          }
          var firstCb = group.querySelector('input[type="checkbox"]');
          if (firstCb) firstCb.focus();
          return;
        }
      }

      // Zip / Postal Code validation (country-specific)
      var zipInput = form.querySelector('input[name="zipCode"]');
      if (zipInput) {
        var rawZip = (zipInput.value && zipInput.value.trim()) || '';
        if (rawZip) {
          var countrySelectEl = form.querySelector('select[name="country"]');
          var countryHiddenEl = form.querySelector('.custom-country-select-dropdown input[name="country"]');
          var countryCode = (countryHiddenEl && countryHiddenEl.value) || (countrySelectEl && countrySelectEl.value) || (typeof shopCountryCode !== 'undefined' ? shopCountryCode : '');
          countryCode = (countryCode || '').toUpperCase();

          // For Sri Lanka (LK) require exactly 5 numeric digits
          if (countryCode === 'LK') {
            var zipDigits = rawZip.replace(/\D/g, '');
            if (zipDigits.length !== 5) {
              var zipMsg = 'Postal code must be 5 digits.';
              if (!displayInlineFieldError(zipInput, zipMsg)) {
                showMessage(zipMsg, 'error');
              }
              return;
            }
          }
        }
      }

      var phoneInput = form.querySelector('input[name="phone"], input[data-field-type="phone"]');
      if (phoneInput) {
        var phoneFmtErr = validatePhoneInput(phoneInput);
        if (phoneFmtErr) {
          showPhoneValidationError(phoneInput, phoneFmtErr);
          return;
        }
      }
      if (phoneInput && phoneInput.getAttribute('data-phone-taken') === 'true') {
        var phoneErr = document.getElementById('phone-field-error');
        var phoneMsg = t('phoneAlreadyRegistered');
        if (phoneErr) { phoneErr.style.display = 'block'; phoneErr.textContent = (phoneMsg && phoneMsg !== 'phoneAlreadyRegistered') ? phoneMsg : 'This phone number is already registered. Please use a different number.'; }
        phoneInput.focus();
        return;
      }
      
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
          var phoneWrapper = phoneInput.closest('.custom-phone-wrapper');
          var phoneCodeInput = phoneWrapper && phoneWrapper.querySelector('input[name="phoneCountryCode"]');
          if (phoneCodeInput && phoneInput.value) {
            var codePart = String(phoneCodeInput.value || '').replace(/\s/g, '');
            var numPart = String(phoneInput.value || '').replace(/^\+/, '').replace(/\s/g, '');
            formData.set('phone', codePart + numPart);
          }
        }
        formData.delete('phoneCountryCode');

        for (var fk in fileDataMap) {
          if (Object.prototype.hasOwnProperty.call(fileDataMap, fk)) {
            formData.append(fk, JSON.stringify(fileDataMap[fk]));
          }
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

        const shop = window.Shopify?.shop || (cfg.shop || '');
        
        const response = await fetch(`/apps/customer-approval/register?shop=${shop}`, {
          method: 'POST',
          body: formData
        });
        
        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          var invResp = t('invalidResponse');
          data = { error: (invResp && invResp !== 'invalidResponse') ? invResp : 'Invalid response from server' };
        }
        
        var okSuccess = response.ok && (data.success === true || data.success === 'true');
        if (okSuccess) {
          var afterSubmit = (data.afterSubmit === 'redirect') ? 'redirect' : 'message';
          var redirectUrl = (data.redirectUrl && String(data.redirectUrl).trim()) ? String(data.redirectUrl).trim() : '';
          if (afterSubmit === 'redirect' && redirectUrl && !isUnsafeRegistrationRedirectUrl(redirectUrl)) {
            window.location.href = redirectUrl;
            return;
          }
          if (cfg.customerLoggedIn) {
            setLoggedInPendingSubmittedSession();
            clearStoredApprovalConfigCache();
            mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
            registrationSucceeded = true;
          } else {
          // Prefer server copy (auto vs manual, custom success text); do not let generic t('success_message') override API message.
          var serverLine =
            (typeof data.successMessage === 'string' && data.successMessage.trim()) ||
            (typeof data.message === 'string' && data.message.trim()) ||
            '';
          var trOk = t('success_message');
          if (!trOk || trOk === 'success_message') trOk = '';
          var trReg = t('registrationSuccess');
          if (!trReg || trReg === 'registrationSuccess') trReg = '';
          var successMsg = serverLine || trOk || trReg || 'Registration successful!';
          var isAutoApproved = data.approved === true || data.approvalMode === 'auto';
          // Hide all fields / tabs / submit and show a large success card only.
          // Auto-approval: include Log in button so the customer can sign in immediately.
          clearStoredApprovalConfigCache();
          mountLoggedInPendingHtml(
            buildGuestRegistrationSuccessHtml(successMsg, { showLogin: isAutoApproved }),
          );
          registrationSucceeded = true;
          try {
            var successRoot =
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
          var errMsg = '';
          var useHtmlMessage = false;
          if (rawTrim) {
            if (isPendingDuplicate) {
              var penDup = t('emailAlreadyPendingRegistration');
              errMsg =
                penDup && penDup !== 'emailAlreadyPendingRegistration'
                  ? penDup
                  : 'This customer is already registered. Approval is pending.';
            } else if (isRejectedRegistration) {
              errMsg = buildRejectedRegistrationMessageHtml();
              useHtmlMessage = true;
            } else if (isApprovalRemovedContactSupport) {
              errMsg = buildApprovalRemovedSupportMessageHtml();
              useHtmlMessage = true;
            } else if (isPlanLimitReached) {
              errMsg =
                (typeof data.message === 'string' && data.message.trim()) ||
                'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
            } else {
              errMsg = translateError(rawTrim);
            }
          } else {
            errMsg =
              t('registrationFailed') !== 'registrationFailed'
                ? t('registrationFailed')
                : 'Registration failed. Please try again.';
          }
          if (cfg.customerLoggedIn && isPendingDuplicate) {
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
        var errOccurred = t('errorOccurred');
        showMessage((errOccurred && errOccurred !== 'errorOccurred' ? errOccurred : 'An error occurred. Please try again.') + ' ' + (error.message || ''), 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = !!registrationSucceeded;
        }
        if (btnText) btnText.style.display = 'inline';
        if (btnLoading) btnLoading.style.display = 'none';
      }
    });
    
    function showMessage(msg, type) {
      var el = messageDiv && messageDiv.isConnected ? messageDiv : document.getElementById('custom-message');
      if (!el) {
        console.warn('[Approvefy] Missing #custom-message; cannot show message.');
        return;
      }
      el.textContent = msg;
      el.className = 'custom-message ' + (type || 'error');
      el.style.display = 'block';
    }

    function showMessageHtml(html, type) {
      var el = messageDiv && messageDiv.isConnected ? messageDiv : document.getElementById('custom-message');
      if (!el) {
        console.warn('[Approvefy] Missing #custom-message; cannot show message.');
        return;
      }
      el.innerHTML = html;
      el.className = 'custom-message ' + (type || 'error');
      el.style.display = 'block';
    }

    if (config && config.registrationClosed) {
      var planClosedMsg =
        (typeof config.registrationClosedMessage === 'string' && config.registrationClosedMessage.trim()) ||
        'Registration is temporarily unavailable. The store has reached its monthly limit on the Basic plan.';
      showMessage(planClosedMsg, 'warning');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-disabled', 'true');
      }
    }
  }

  var approvefyDesignMountTimer = null;
  function scheduleDesignPreviewInit() {
    clearTimeout(approvefyDesignMountTimer);
    approvefyDesignMountTimer = setTimeout(function () {
      var pendingMount = document.querySelector(
        '[data-approvefy-registration-block]:not([data-approvefy-mounted="1"])'
      );
      if (pendingMount) init(shop);
    }, 250);
  }

  if (isShopifyDesignMode()) {
    document.addEventListener('shopify:section:load', scheduleDesignPreviewInit);
    var approvefyDesignMountObserver = new MutationObserver(scheduleDesignPreviewInit);
    var observeRoot =
      document.querySelector('[data-approvefy-registration-block]') ||
      document.getElementById('MainContent') ||
      document.body ||
      document.documentElement;
    if (observeRoot) {
      approvefyDesignMountObserver.observe(observeRoot, { childList: true, subtree: true });
    }
  }

  }

  if (!hasApprovefyMountOrRegisterPage() && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootApprovefyRegistrationRuntime, { once: true });
  } else {
    bootApprovefyRegistrationRuntime();
  }
})();