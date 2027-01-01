/**
 * Lazy-loaded customer approval status card renderer.
 * Loaded from the main registration-form bundle when a status view is required.
 */
(function () {
  window.__approvefyStatusFactory = function (d) {
    d = d || {};
    function verifiedCustomerEmail() {
      var email = typeof d.getCfg().customerEmail === 'string' ? d.getCfg().customerEmail.trim() : '';
      return email;
    }

    function statusBadgeLabel(status) {
      if (status === 'approved' || status === 'guest_auto_approved') return d.t('statusBadgeApproved');
      if (status === 'rejected' || status === 'revoked') return d.t('statusBadgeRejected');
      if (status === 'processing') return d.t('statusBadgeProcessing');
      if (status === 'verifying') return d.t('statusBadgeVerifying');
      return d.t('statusBadgePending');
    }

    function statusStepClass(status, step) {
      if (status === 'approved' || status === 'guest_auto_approved') return 'is-done';
      if (status === 'verifying') return step === 1 ? 'is-done' : 'is-wait';
      if (step < 3) return 'is-done';
      if (status === 'rejected' || status === 'revoked') return 'is-bad';
      return 'is-wait';
    }

    function buildCustomerStatusPanelHtml(opts) {
      opts = opts || {};
      var status = String(opts.status || 'pending');
      var heading = String(opts.heading || '').trim();
      var body = String(opts.body || '').trim();
      var bodyHtml = typeof opts.bodyHtml === 'string' ? opts.bodyHtml : '';
      var p = 'approvefy-status-panel__';
      var bodyBlock = bodyHtml
        ? '<div class="' + p + 'body ' + p + 'body--html">' + bodyHtml + '</div>'
        : '<p class="' + p + 'body">' + d.escapeHtml(body) + '</p>';
      var email = verifiedCustomerEmail();
      var approved = status === 'approved' || status === 'guest_auto_approved';
      var guest = status === 'guest_submitted' || status === 'guest_auto_approved';
      var actions = '';
      if (opts.primaryHref && opts.primaryLabel) {
        actions += '<a href="' + d.escapeHtml(opts.primaryHref) + '" class="custom-submit-btn ' + p + 'btn"' +
          (opts.primaryLoginAttr ? ' data-approvefy-intentional-login="1"' : '') + '>' +
          d.escapeHtml(opts.primaryLabel) + '</a>';
      }
      if (!guest) {
        actions += '<button type="button" class="' + p + 'refresh" data-approvefy-status-refresh="1">' +
          d.escapeHtml(d.t('refreshStatus')) + '</button>' +
          '<a href="' + d.escapeHtml(d.storefrontLogoutHref()) + '" class="' + p + 'logout" data-approvefy-status-logout="1">' +
          d.escapeHtml(d.t('accountLogout')) + '</a>';
      } else if (opts.secondaryMode === 'login' && opts.secondaryHref) {
        actions += '<a href="' + d.escapeHtml(opts.secondaryHref) + '" class="' + p + 'refresh" data-approvefy-intentional-login="1">' +
          d.escapeHtml(opts.secondaryLabel || d.tOr('logInTab', 'Log in')) + '</a>';
      }
      return '<div id="custom-registration-container" class="approvefy-registration ap-w-full approvefy-status-mode approvefy-status-panel approvefy-status-panel--' +
        d.escapeHtml(status) + '" data-approvefy-registration-root="" data-approvefy-status="' + d.escapeHtml(status) +
        '" data-approvefy-status-mode="1" role="status"><div class="' + p + 'inner" data-approvefy-liquid-status="' +
        d.escapeHtml(status) + '"><div class="' + p + 'top"><span class="' + p + 'icon" aria-hidden="true"></span><span class="' +
        p + 'badge">' + d.escapeHtml(statusBadgeLabel(status)) + '</span></div><h2 class="' + p + 'title">' +
        d.escapeHtml(heading) + '</h2>' + bodyBlock + '<ol class="' + p + 'steps"><li class="' + statusStepClass(status, 1) +
        '">' + d.escapeHtml(d.t('statusStepSignedIn')) + '</li><li class="' + statusStepClass(status, 2) +
        '">' + d.escapeHtml(d.t('statusStepSubmitted')) + '</li><li class="' + statusStepClass(status, 3) +
        '">' + d.escapeHtml(d.t('statusStepValidation')) + '</li></ol>' +
        (email && !guest ? '<p class="' + p + 'meta">' + d.escapeHtml(d.t('statusAccountLabel')) + ': ' + d.escapeHtml(email) + '</p>' : '') +
        '<p class="' + p + 'meta">' + d.escapeHtml(approved ? d.t('statusB2bAuthorized') : d.t('statusB2bRestricted')) +
        '</p>' + (actions ? '<div class="' + p + 'actions">' + actions + '</div>' : '') +
        '<p class="' + p + 'refresh-msg" data-approvefy-status-refresh-msg hidden></p></div></div>';
    }

    /**
     * Authoritative status presentation — heading/body/actions share one lifecycle state.
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
    var OBSOLETE_PENDING_MSGS = [
      'Your account is currently pending approval. Please check your email for updates and further instructions.',
      "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
      'Thank you for registering. Your application is currently under review.'
    ];
    var OBSOLETE_STATUS_STOCK_EN = {
      approvedAccountHeading: ['Account already approved'],
      approvedAccountMessage: [
        'Your account creation was successful and already approved. You can now check your orders in My Account.',
        'Welcome! Your application has been approved.'
      ],
      myAccount: ['My Account', 'Go to my account'],
      success_message: [
        'Registration successful! Your account is pending approval. You will receive an email once approved.'
      ],
      registrationPendingHeading: ['Your registration has been submitted successfully.'],
      registrationPendingMessage: OBSOLETE_PENDING_MSGS,
      pendingSubmittedAccountMessage: OBSOLETE_PENDING_MSGS,
      applicationProcessingHeading: ['Application processing'],
      applicationProcessingMessage: [
        'Your application is being processed. Please check back shortly.'
      ]
    };

    function isObsoleteStatusStock(key, value) {
      var trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed) return false;
      var list = OBSOLETE_STATUS_STOCK_EN[key];
      if (!list) return false;
      for (var i = 0; i < list.length; i++) {
        if (list[i] === trimmed) return true;
      }
      return false;
    }

    function isPendingLifecycleMessage(value) {
      var trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed) return false;
      if (/pending approval/i.test(trimmed)) return true;
      if (/you will receive an email/i.test(trimmed)) return true;
      if (/under review/i.test(trimmed) && /thank you for registering/i.test(trimmed)) return true;
      if (/has been recorded/i.test(trimmed) && /reviewing your information/i.test(trimmed)) return true;
      if (isObsoleteStatusStock('success_message', trimmed)) return true;
      if (isObsoleteStatusStock('registrationPendingMessage', trimmed)) return true;
      if (isObsoleteStatusStock('pendingSubmittedAccountMessage', trimmed)) return true;
      return false;
    }

    function resolveStatusLine(uiKey, fallback, candidates) {
      var list = candidates || [];
      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (typeof raw !== 'string') continue;
        var trimmed = raw.trim();
        if (!trimmed) continue;
        if (isObsoleteStatusStock(uiKey, trimmed)) continue;
        if (/you will receive an email/i.test(trimmed)) continue;
        return trimmed;
      }
      var fromT = d.t(uiKey);
      if (
        fromT &&
        fromT !== uiKey &&
        !isObsoleteStatusStock(uiKey, fromT) &&
        !/you will receive an email/i.test(fromT)
      ) {
        return fromT;
      }
      return fallback;
    }

    /**
     * One resolver for Liquid-hydrate + JS mounts + status refresh.
     * opts.successMessage — ONLY consumed for pending/guest_submitted
     */
    function mkStatusPres(status, heading, body, primaryHref, primaryLabel, primaryLoginAttr, secondaryMode, secondaryHref, secondaryLabel) {
      return {
        status: status,
        heading: heading,
        body: body,
        bodyHtml: '',
        primaryHref: primaryHref,
        primaryLabel: primaryLabel,
        primaryLoginAttr: !!primaryLoginAttr,
        secondaryMode: secondaryMode || null,
        secondaryHref: secondaryHref || '',
        secondaryLabel: secondaryLabel || null,
      };
    }

    function resolveStatusPresentation(status, opts) {
      opts = opts || {};
      var cas = (d.getConfig() && d.getConfig().customerApprovalSettings) || {};
      var pendingTitle = typeof cas.pendingRegistrationScreenTitle === 'string' ? cas.pendingRegistrationScreenTitle.trim() : '';
      var pendingMsg = typeof cas.pendingRegistrationScreenMessage === 'string' ? cas.pendingRegistrationScreenMessage.trim() : '';
      var successOverride = opts.successMessage && String(opts.successMessage).trim() ? String(opts.successMessage).trim() : '';

      if (status === 'approved' || status === 'guest_auto_approved') {
        if (successOverride && isPendingLifecycleMessage(successOverride)) successOverride = '';
        var isGuestAuto = status === 'guest_auto_approved';
        var classicActivation = d.isClassicCustomerAccountsConfig(d.getConfig());
        return mkStatusPres(
          status,
          resolveStatusLine('approvedAccountHeading', 'Your account is approved', []),
          resolveStatusLine(
            'approvedAccountMessage',
            classicActivation
              ? d.getCollectPassword()
                ? d.classicPasswordApproved
                : d.classicApproved
              : 'Your registration has been approved. You can now access your customer account.',
            [],
          ),
          isGuestAuto ? d.getShopifyLoginHref() : d.storefrontCustomerAccountHref(),
          isGuestAuto ? resolveStatusLine('logInTab', 'Log in', []) : resolveStatusLine('myAccount', 'My account', []),
          true
        );
      }

      if (status === 'rejected') {
        return mkStatusPres(
          'rejected',
          resolveStatusLine('applicationRejectedHeading', 'Application not approved', []),
          resolveStatusLine('emailRegistrationRejected', 'We have rejected this email. Please contact us.', [d.tOr('emailApprovalRemovedContactSupport', '')]),
          d.storefrontReturnHref(),
          resolveStatusLine('returnToStore', 'Return to store', []),
          false,
          'refresh',
          '',
          resolveStatusLine('refreshStatus', 'Refresh status', [])
        );
      }

      var chkLbl = resolveStatusLine('refreshStatus', 'Refresh status', [d.tOr('checkApplicationStatus', '')]);
      var contLbl = resolveStatusLine('returnToStore', 'Return to store', []);
      if (status === 'processing') {
        return mkStatusPres(
          'processing',
          resolveStatusLine('applicationProcessingHeading', d.underReviewHeading, [d.tOr('registrationPendingHeading', '')]),
          resolveStatusLine('applicationProcessingMessage', 'Your application is still being processed. Please check back later.', []),
          d.storefrontReturnHref(),
          contLbl,
          false,
          'refresh',
          '',
          chkLbl
        );
      }

      var isGuestSub = status === 'guest_submitted';
      var classicPending = d.isClassicCustomerAccountsConfig(d.getConfig());
      return mkStatusPres(
        isGuestSub ? 'guest_submitted' : 'pending',
        resolveStatusLine('registrationPendingHeading', d.underReviewHeading, [pendingTitle]),
        resolveStatusLine(
          'registrationPendingMessage',
          classicPending
            ? d.getCollectPassword()
              ? d.classicPasswordPending
              : d.classicPending
            : d.underReviewMsg,
          [
            successOverride,
            pendingMsg,
            d.tOr('pendingSubmittedAccountMessage', ''),
            d.tOr('registrationPendingMessage', ''),
            d.tOr('success_message', ''),
          ],
        ),
        d.storefrontReturnHref(),
        contLbl,
        false,
        isGuestSub && !classicPending ? 'login' : 'refresh',
        isGuestSub && !classicPending ? d.getShopifyLoginHref() : '',
        chkLbl
      );
    }

    function buildStatusHtmlFromPresentation(pres) {
      return buildCustomerStatusPanelHtml({
        status: pres.status,
        heading: pres.heading,
        body: pres.body,
        bodyHtml: pres.bodyHtml || '',
        primaryHref: pres.primaryHref,
        primaryLabel: pres.primaryLabel,
        primaryLoginAttr: !!pres.primaryLoginAttr,
        secondaryMode: pres.secondaryMode,
        secondaryHref: pres.secondaryHref,
        secondaryLabel: pres.secondaryLabel,
      });
    }

    function buildGuestRegistrationSuccessHtml(successMsg, opts) {
      var showLogin = !!(opts && opts.showLogin);
      if (showLogin) {
        return buildStatusHtmlFromPresentation(
          resolveStatusPresentation('guest_auto_approved', {}),
        );
      }
      return buildStatusHtmlFromPresentation(
        resolveStatusPresentation('guest_submitted', { successMessage: successMsg }),
      );
    }

    function buildLoggedInPendingSubmittedHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('pending', {}));
    }

    function buildApprovedStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('approved', {}));
    }

    function buildRejectedStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('rejected', {}));
    }

    function buildProcessingStatusHtml() {
      return buildStatusHtmlFromPresentation(resolveStatusPresentation('processing', {}));
    }

    function buildVerifyingStatusHtml() {
      return buildCustomerStatusPanelHtml({
        status: 'verifying',
        heading: d.t('statusVerificationHeading'),
        body: d.t('statusVerificationMessage'),
        primaryHref: d.storefrontReturnHref(),
        primaryLabel: d.t('returnToStore'),
      });
    }

    return {
      buildCustomerStatusPanelHtml: buildCustomerStatusPanelHtml,
      resolveStatusPresentation: resolveStatusPresentation,
      buildGuestRegistrationSuccessHtml: buildGuestRegistrationSuccessHtml,
      buildLoggedInPendingSubmittedHtml: buildLoggedInPendingSubmittedHtml,
      buildApprovedStatusHtml: buildApprovedStatusHtml,
      buildRejectedStatusHtml: buildRejectedStatusHtml,
      buildProcessingStatusHtml: buildProcessingStatusHtml,
      buildVerifyingStatusHtml: buildVerifyingStatusHtml,
      isPendingLifecycleMessage: isPendingLifecycleMessage
    };
  };
})();
