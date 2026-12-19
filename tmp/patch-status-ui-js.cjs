/**
 * Replace legacy multi-card status builders with one unified status panel
 * in extensions-src/registration-form/registration-form.js
 */
const fs = require("fs");
const path = "extensions-src/registration-form/registration-form.js";
let src = fs.readFileSync(path, "utf8");

// --- 1) Extend UI_KEY_TO_BACKEND ---
if (!src.includes("continueShopping: 'continue_shopping'")) {
  src = src.replace(
    "    contactUs: 'contact_us'\n  };",
    `    contactUs: 'contact_us',
    continueShopping: 'continue_shopping',
    checkApplicationStatus: 'check_application_status',
    applicationProcessingHeading: 'application_processing_heading',
    applicationProcessingMessage: 'application_processing_message',
    applicationRejectedHeading: 'application_rejected_heading',
    statusRefreshChecking: 'status_refresh_checking',
    statusRefreshError: 'status_refresh_error',
    statusRefreshUnchanged: 'status_refresh_unchanged'
  };`,
  );
}

// --- 2) Update EN fallbacks + add new keys ---
src = src.replace(
  /approvedAccountHeading: 'Account already approved',[\s\S]*?contactUs: 'Contact us',\n      emailAlreadyRegistered:/,
  `approvedAccountHeading: 'Your account is approved',
      approvedAccountMessage: 'Welcome! Your application has been approved.',
      registrationPendingHeading: 'Application under review',
      registrationPendingMessage:
        'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.',
      pendingNoticeLine1: 'Already submitted',
      pendingNoticeLine2: 'Please wait for your approval',
      pendingSubmittedAccountMessage:
        'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.',
      myAccount: 'Go to my account',
      continueShopping: 'Continue shopping',
      checkApplicationStatus: 'Check application status',
      applicationProcessingHeading: 'Application processing',
      applicationProcessingMessage:
        'Your application is being processed. Please check back shortly.',
      applicationRejectedHeading: 'Application not approved',
      statusRefreshChecking: 'Checking status…',
      statusRefreshError: 'We could not refresh your status. Please try again.',
      statusRefreshUnchanged: 'Your application is still under review.',
      progressComplete: '{pct}% complete',
      signUpTab: 'Sign up',
      logInTab: 'Log in',
      logInHeading: 'Log in to your account',
      logInDescription: 'Enter your email and password to continue.',
      logInBtn: 'Log in',
      continueToSignIn: 'Continue to Sign In',
      loginClassicDescription: 'Sign in securely using your store customer account on Shopify.',
      loginOtpDescription: 'Enter your email address to sign in with a secure one-time verification code sent by Shopify.',
      forgotPassword: 'Forgot password?',
      emailPendingApproval:
        'Your application is currently under review. Please check back for updates.',
      emailAlreadyPendingRegistration: 'This customer is already registered. Approval is pending.',
      emailRegistrationRejected: 'We have rejected this email. Please contact us.',
      emailRegistrationRejectedLead: 'We have rejected this email. Please',
      emailApprovalRemovedContactSupport:
        'Your account no longer shows as approved. Please contact support.',
      emailApprovalRemovedLead:
        'Your account no longer shows as approved in our records. Please',
      contactSupport: 'Contact support',
      contactUs: 'Contact us',
      emailAlreadyRegistered:`,
);

// Also update success_message EN fallback (no email promise)
src = src.replace(
  "success_message: 'Registration successful! Your account is pending approval. You will receive an email once approved.',",
  "success_message: 'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.',",
);

// FR fallbacks for new keys (append before closing of fr pack if missing)
if (!src.includes("continueShopping: 'Continuer vos achats'")) {
  src = src.replace(
    "      newsletterOptionYes: 'Oui, je souhaite recevoir des e-mails'\n    }\n  };",
    `      newsletterOptionYes: 'Oui, je souhaite recevoir des e-mails',
      continueShopping: 'Continuer vos achats',
      checkApplicationStatus: 'V\\u00e9rifier le statut de la demande',
      applicationProcessingHeading: 'Traitement de la demande',
      applicationProcessingMessage: 'Votre demande est en cours de traitement. Veuillez revenir sous peu.',
      applicationRejectedHeading: 'Demande non approuv\\u00e9e',
      statusRefreshChecking: 'V\\u00e9rification du statut\\u2026',
      statusRefreshError: 'Impossible d\\'actualiser votre statut. Veuillez r\\u00e9essayer.',
      statusRefreshUnchanged: 'Votre demande est toujours en cours d\\'examen.',
      approvedAccountHeading: 'Votre compte est approuv\\u00e9',
      approvedAccountMessage: 'Bienvenue ! Votre demande a \\u00e9t\\u00e9 approuv\\u00e9e.',
      registrationPendingHeading: 'Demande en cours d\\'examen',
      registrationPendingMessage: 'Merci pour votre inscription. Nous examinons votre demande et vous informerons une fois qu\\'une d\\u00e9cision aura \\u00e9t\\u00e9 prise.',
      pendingSubmittedAccountMessage: 'Merci pour votre inscription. Nous examinons votre demande et vous informerons une fois qu\\'une d\\u00e9cision aura \\u00e9t\\u00e9 prise.',
      myAccount: 'Acc\\u00e9der \\u00e0 mon compte'
    }
  };`,
  );
}

const MARKER_START = "    function buildGuestRegistrationSuccessHtml(successMsg, opts) {";
const MARKER_END = "    var preferLoginTab =";

const startIdx = src.indexOf(MARKER_START);
const endIdx = src.indexOf(MARKER_END);
if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
  throw new Error("Could not locate status builder block to replace");
}

const UNIFIED = `    var approvefyStatusRefreshSeq = 0;
    var approvefyStatusRefreshInFlight = false;

    function storefrontHomeHref() {
      try {
        if (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) {
          return String(window.Shopify.routes.root);
        }
      } catch (eHome) {
        void eHome;
      }
      var pref = (window.location.pathname || '').match(/^(\\/[a-z]{2}(?:-[a-z]{2})?)\\//);
      if (pref) return pref[1] + '/';
      return '/';
    }

    function statusIconSvg(kind) {
      if (kind === 'approved') {
        return (
          '<svg class="approvefy-status-panel__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
          '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.5"/>' +
          '<path d="m8.25 12.25 2.25 2.25L15.75 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '</svg>'
        );
      }
      if (kind === 'rejected') {
        return (
          '<svg class="approvefy-status-panel__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
          '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.5"/>' +
          '<path d="m9 9 6 6M15 9l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
          '</svg>'
        );
      }
      // pending / processing — neutral clock
      return (
        '<svg class="approvefy-status-panel__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">' +
        '<path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" stroke="currentColor" stroke-width="1.5"/>' +
        '<path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>'
      );
    }

    function tOr(key, fallback) {
      var v = t(key);
      if (!v || v === key) return fallback;
      return v;
    }

    /**
     * Unified customer registration status panel (Liquid-first + JS hydrate share markup).
     * opts: {
     *   status: 'pending'|'processing'|'approved'|'rejected'|'guest_submitted'|'guest_auto_approved',
     *   heading, body, bodyHtml,
     *   primaryHref, primaryLabel, primaryLoginAttr,
     *   secondaryMode: 'refresh'|'login'|null,
     *   secondaryLabel, secondaryHref
     * }
     */
    function buildCustomerStatusPanelHtml(opts) {
      opts = opts || {};
      var status = String(opts.status || 'pending');
      var iconKind =
        status === 'approved' || status === 'guest_auto_approved'
          ? 'approved'
          : status === 'rejected'
            ? 'rejected'
            : 'pending';
      var heading = String(opts.heading || '').trim();
      var body = String(opts.body || '').trim();
      var bodyHtml = typeof opts.bodyHtml === 'string' ? opts.bodyHtml : '';
      var bodyBlock = bodyHtml
        ? '<div class="approvefy-status-panel__body approvefy-status-panel__body--html">' + bodyHtml + '</div>'
        : '<p class="approvefy-status-panel__body">' + escapeHtml(body) + '</p>';

      var actions = '';
      if (opts.primaryHref && opts.primaryLabel) {
        var loginAttr = opts.primaryLoginAttr
          ? ' data-approvefy-intentional-login="1"'
          : '';
        actions +=
          '<a href="' +
          escapeHtml(opts.primaryHref) +
          '" class="custom-submit-btn approvefy-status-panel__btn"' +
          loginAttr +
          ' style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;">' +
          escapeHtml(opts.primaryLabel) +
          '</a>';
      }
      if (opts.secondaryMode === 'refresh') {
        actions +=
          '<button type="button" class="approvefy-status-panel__secondary" data-approvefy-status-refresh="1">' +
          escapeHtml(opts.secondaryLabel || tOr('checkApplicationStatus', 'Check application status')) +
          '</button>';
      } else if (opts.secondaryMode === 'login' && opts.secondaryHref) {
        actions +=
          '<a href="' +
          escapeHtml(opts.secondaryHref) +
          '" class="approvefy-status-panel__secondary" data-approvefy-intentional-login="1">' +
          escapeHtml(opts.secondaryLabel || tOr('checkApplicationStatus', 'Check application status')) +
          '</a>';
      }

      return (
        '<div id="custom-registration-container" class="approvefy-registration ap-w-full approvefy-status-panel approvefy-status-panel--' +
        escapeHtml(status) +
        '" data-approvefy-registration-root="" data-approvefy-status="' +
        escapeHtml(status) +
        '" role="status">' +
        '<div class="approvefy-status-panel__inner ap-mx-auto ap-w-full ap-max-w-xl ap-px-4 ap-py-8 ap-text-center">' +
        '<div class="approvefy-status-panel__icon" aria-hidden="true">' +
        statusIconSvg(iconKind) +
        '</div>' +
        '<h2 class="approvefy-status-panel__title">' +
        escapeHtml(heading) +
        '</h2>' +
        bodyBlock +
        (actions
          ? '<div class="approvefy-status-panel__actions">' + actions + '</div>'
          : '') +
        '<p class="approvefy-status-panel__refresh-msg" data-approvefy-status-refresh-msg hidden></p>' +
        '</div></div>'
      );
    }

    function resolvePendingCopy(successMsgOverride) {
      var casPending = config && config.customerApprovalSettings;
      var backendPendingTitle =
        casPending && typeof casPending.pendingRegistrationScreenTitle === 'string'
          ? String(casPending.pendingRegistrationScreenTitle).trim()
          : '';
      var backendPendingMsg =
        casPending && typeof casPending.pendingRegistrationScreenMessage === 'string'
          ? String(casPending.pendingRegistrationScreenMessage).trim()
          : '';
      var heading =
        backendPendingTitle ||
        tOr('registrationPendingHeading', 'Application under review');
      var body =
        (successMsgOverride && String(successMsgOverride).trim()) ||
        backendPendingMsg ||
        tOr(
          'pendingSubmittedAccountMessage',
          tOr(
            'registrationPendingMessage',
            "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
          ),
        );
      return { heading: heading, body: body };
    }

    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var showLogin = !!(opts && opts.showLogin);
      if (showLogin) {
        var loginLabel = tOr('logInTab', 'Log in');
        return buildCustomerStatusPanelHtml({
          status: 'guest_auto_approved',
          heading: tOr('approvedAccountHeading', 'Your account is approved'),
          body:
            (successMsg && String(successMsg).trim()) ||
            tOr('approvedAccountMessage', 'Welcome! Your application has been approved.'),
          primaryHref: shopifyLoginHref,
          primaryLabel: loginLabel,
          primaryLoginAttr: true,
        });
      }
      var copy = resolvePendingCopy(successMsg);
      return buildCustomerStatusPanelHtml({
        status: 'guest_submitted',
        heading: copy.heading,
        body: copy.body,
        primaryHref: storefrontHomeHref(),
        primaryLabel: tOr('continueShopping', 'Continue shopping'),
        secondaryMode: 'login',
        secondaryHref: shopifyLoginHref,
        secondaryLabel: tOr('checkApplicationStatus', 'Check application status'),
      });
    }

    function buildLoggedInPendingSubmittedHtml() {
      var copy = resolvePendingCopy('');
      return buildCustomerStatusPanelHtml({
        status: 'pending',
        heading: copy.heading,
        body: copy.body,
        primaryHref: storefrontHomeHref(),
        primaryLabel: tOr('continueShopping', 'Continue shopping'),
        secondaryMode: 'refresh',
        secondaryLabel: tOr('checkApplicationStatus', 'Check application status'),
      });
    }

    function buildApprovedStatusHtml(messageHtmlOrText, allowHtml) {
      var bodyHtml = '';
      var body = '';
      if (allowHtml && messageHtmlOrText) {
        bodyHtml = String(messageHtmlOrText);
      } else {
        body =
          (messageHtmlOrText && String(messageHtmlOrText).trim()) ||
          tOr('approvedAccountMessage', 'Welcome! Your application has been approved.');
      }
      return buildCustomerStatusPanelHtml({
        status: 'approved',
        heading: tOr('approvedAccountHeading', 'Your account is approved'),
        body: body,
        bodyHtml: bodyHtml,
        primaryHref: storefrontCustomerAccountHref(),
        primaryLabel: tOr('myAccount', 'Go to my account'),
        primaryLoginAttr: true,
      });
    }

    function buildRejectedStatusHtml() {
      var body =
        tOr('emailRegistrationRejected', '') ||
        tOr(
          'emailApprovalRemovedContactSupport',
          'Your wholesale registration was not approved. Contact the store if you believe this is an error.',
        );
      var contactHref = '';
      try {
        contactHref = resolveStorefrontContactHref();
      } catch (eContact) {
        contactHref = '';
      }
      var hasContact =
        typeof contactHref === 'string' &&
        contactHref.trim() !== '' &&
        contactHref !== '#' &&
        contactHref.toLowerCase() !== 'javascript:void(0)';
      return buildCustomerStatusPanelHtml({
        status: 'rejected',
        heading: tOr('applicationRejectedHeading', 'Application not approved'),
        body: body,
        primaryHref: hasContact ? contactHref : '',
        primaryLabel: hasContact ? tOr('contactUs', 'Contact us') : '',
      });
    }

    function buildProcessingStatusHtml() {
      return buildCustomerStatusPanelHtml({
        status: 'processing',
        heading: tOr('applicationProcessingHeading', 'Application processing'),
        body: tOr(
          'applicationProcessingMessage',
          'Your application is being processed. Please check back shortly.',
        ),
        primaryHref: storefrontHomeHref(),
        primaryLabel: tOr('continueShopping', 'Continue shopping'),
        secondaryMode: 'refresh',
        secondaryLabel: tOr('checkApplicationStatus', 'Check application status'),
      });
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
      if (state === 'rejected') return 'rejected';
      if (state === 'approval_processing' || state === 'revocation_incomplete') {
        return 'processing';
      }
      if (state === 'manual_review_required' || state === 'registration_pending') {
        return 'pending';
      }
      var cas = cfgObj && cfgObj.customerApprovalSettings;
      if (customerHasApprovedTagFromSettings(cas)) return 'approved';
      if (cfgObj && cfgObj.loggedInCustomerHasPendingRegistration === true) return 'pending';
      return state || 'pending';
    }

    function wireStatusRefreshHandlers(rootEl) {
      var scope = rootEl && rootEl.querySelector ? rootEl : document;
      var btn = scope.querySelector('[data-approvefy-status-refresh="1"]');
      if (!btn || btn.__approvefyStatusRefreshBound) return;
      btn.__approvefyStatusRefreshBound = true;
      btn.addEventListener('click', function () {
        if (approvefyStatusRefreshInFlight) return;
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
        if (msgEl) {
          msgEl.hidden = false;
          msgEl.textContent = tOr('statusRefreshChecking', 'Checking status…');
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
            if (next === 'approved') {
              clearLoggedInPendingSubmittedSession();
              var casApproved = latest.customerApprovalSettings;
              var successMsgRaw =
                casApproved && typeof casApproved.successMessage === 'string'
                  ? casApproved.successMessage.trim()
                  : '';
              var approvedHtml = successMsgRaw
                ? buildApprovedStatusHtml(successMsgRaw, true)
                : buildApprovedStatusHtml('', false);
              mountLoggedInPendingHtml(approvedHtml);
              return;
            }
            if (next === 'rejected') {
              clearLoggedInPendingSubmittedSession();
              mountLoggedInPendingHtml(buildRejectedStatusHtml());
              return;
            }
            if (next === 'processing') {
              mountLoggedInPendingHtml(buildProcessingStatusHtml());
              return;
            }
            if (next === 'pending') {
              mountLoggedInPendingHtml(buildLoggedInPendingSubmittedHtml());
              if (msgEl && previousStatus === 'pending') {
                var unchanged = document.querySelector('[data-approvefy-status-refresh-msg]');
                if (unchanged) {
                  unchanged.hidden = false;
                  unchanged.textContent = tOr(
                    'statusRefreshUnchanged',
                    'Your application is still under review.',
                  );
                }
              }
              return;
            }
            if (msgEl) {
              msgEl.hidden = false;
              msgEl.textContent = tOr(
                'statusRefreshUnchanged',
                'Your application is still under review.',
              );
            }
          })
          .catch(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            var errEl = document.querySelector('[data-approvefy-status-refresh-msg]');
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = tOr(
                'statusRefreshError',
                'We could not refresh your status. Please try again.',
              );
            }
          })
          .then(function () {
            if (seq !== approvefyStatusRefreshSeq) return;
            approvefyStatusRefreshInFlight = false;
            var liveBtn = document.querySelector('[data-approvefy-status-refresh="1"]');
            if (liveBtn) liveBtn.disabled = false;
            wireStatusRefreshHandlers(document);
          });
      });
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
          approvefyEnsureRegistrationRootClass(ctn);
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
      try {
        wireStatusRefreshHandlers(document);
      } catch (eWire) {
        void eWire;
      }
    }

`;

src = src.slice(0, startIdx) + UNIFIED + src.slice(endIdx);

// --- Replace approved HTML block ---
const approvedStart = src.indexOf("    if (customerAlreadyApproved) {");
const approvedEnd = src.indexOf(
  "    // Do not treat Shopify tag `status:pending` alone as \"form already submitted\"",
);
if (approvedStart < 0 || approvedEnd < 0) {
  throw new Error("Could not locate approved block");
}

const APPROVED_BLOCK = `    if (customerAlreadyApproved) {
      clearLoggedInPendingSubmittedSession();
      var casApproved = config && config.customerApprovalSettings;
      var successMsgRaw =
        casApproved && typeof casApproved.successMessage === 'string' ? casApproved.successMessage.trim() : '';
      var approvedHTML = successMsgRaw
        ? buildApprovedStatusHtml(successMsgRaw, true)
        : buildApprovedStatusHtml('', false);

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
          approvefyEnsureRegistrationRootClass(container);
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
      try { wireStatusRefreshHandlers(document); } catch (eWireApproved) { void eWireApproved; }
      return;
    }

`;

src = src.slice(0, approvedStart) + APPROVED_BLOCK + src.slice(approvedEnd);

// --- Replace experienceState statusMap block ---
const expStart = src.indexOf(
  "    // Phase 06: Verified server-side authenticated customer status views (when logged in)",
);
const expEnd = src.indexOf("    var showAuthTabs =");
if (expStart < 0 || expEnd < 0) {
  throw new Error("Could not locate experienceState status block");
}

const EXP_BLOCK = `    // Authoritative server-side authenticated customer status views (when logged in)
    if (
      cfg.customerLoggedIn &&
      !isShopifyDesignMode() &&
      (experienceState === 'approval_processing' ||
        experienceState === 'manual_review_required' ||
        experienceState === 'rejected' ||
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
        var casOk = config && config.customerApprovalSettings;
        var okMsg =
          casOk && typeof casOk.successMessage === 'string' ? casOk.successMessage.trim() : '';
        statusHtml = okMsg
          ? buildApprovedStatusHtml(okMsg, true)
          : buildApprovedStatusHtml('', false);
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

`;

src = src.slice(0, expStart) + EXP_BLOCK + src.slice(expEnd);

// Success scroll selector update
src = src.replace(
  "document.querySelector('.approvefy-success-screen') ||",
  "document.querySelector('.approvefy-status-panel') ||\n              document.querySelector('.approvefy-success-screen') ||",
);

fs.writeFileSync(path, src);
console.log("registration-form.js status UI patched");
