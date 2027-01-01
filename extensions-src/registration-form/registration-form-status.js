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
      if (status === 'revoked') return d.tOr('statusBadgeRevoked', d.t('statusBadgeRejected'));
      if (status === 'rejected') return d.t('statusBadgeRejected');
      if (status === 'processing') return d.t('statusBadgeProcessing');
      if (status === 'verifying') return d.t('statusBadgeVerifying');
      return d.t('statusBadgePending');
    }

    function statusStepClass(status, step) {
      if (status === 'approved' || status === 'guest_auto_approved') return 'is-done';
      if (status === 'verifying') return step === 1 ? 'is-done' : step === 2 ? 'is-wait' : '';
      if (step < 3) return 'is-done';
      if (status === 'rejected' || status === 'revoked') return 'is-bad';
      return 'is-wait';
    }

    function svgIcon(kind) {
      var open = '<svg class="approvefy-status-panel__svg" viewBox="0 0 24 24" aria-hidden="true">';
      if (kind === 'check') return open + '<circle cx="12" cy="12" r="9"/><path d="M8 12.2l2.4 2.4L16.2 9"/></svg>';
      if (kind === 'x') return open + '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>';
      if (kind === 'shield') return open + '<path d="M12 3.5l7 2.6v5.2c0 4.3-2.8 7.4-7 8.7-4.2-1.3-7-4.4-7-8.7V6.1L12 3.5z"/><path d="M9.2 12.1l1.9 1.9 3.8-3.8"/></svg>';
      if (kind === 'alert') return open + '<path d="M12 4.2L21 19.2H3L12 4.2z"/><path d="M12 10v4.2"/><circle cx="12" cy="16.6" r=".7" fill="currentColor" stroke="none"/></svg>';
      if (kind === 'user') return open + '<circle cx="12" cy="8" r="3.2"/><path d="M5.5 18.5c1.4-2.6 3.6-4 6.5-4s5.1 1.4 6.5 4"/></svg>';
      if (kind === 'lock') return open + '<rect x="6" y="11" width="12" height="8.5" rx="1.6"/><path d="M8.4 11V8.6a3.6 3.6 0 017.2 0V11"/></svg>';
      if (kind === 'home') return open + '<path d="M4 11.2L12 4.8l8 6.4"/><path d="M7 10.8V19h10v-8.2"/></svg>';
      if (kind === 'refresh') return open + '<path d="M19.2 12a7.2 7.2 0 11-2.1-5.1"/><path d="M19.2 5.6V9h-3.4"/></svg>';
      if (kind === 'logout') return open + '<path d="M10 7V5.8A1.8 1.8 0 0111.8 4h6.4A1.8 1.8 0 0120 5.8v12.4A1.8 1.8 0 0118.2 20h-6.4A1.8 1.8 0 0110 18.2V17"/><path d="M4 12h10M11 9l3 3-3 3"/></svg>';
      return open + '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>';
    }

    function headerIconKind(status) {
      if (status === 'approved' || status === 'guest_auto_approved') return 'check';
      if (status === 'revoked') return 'shield';
      if (status === 'rejected') return 'x';
      if (status === 'verifying') return 'alert';
      return 'clock';
    }

    function stepCaption(status, step) {
      var cls = statusStepClass(status, step);
      if (cls === 'is-done') return d.tOr('statusStepComplete', 'Complete');
      if (cls === 'is-bad') return statusBadgeLabel(status);
      if (cls === 'is-wait' && (status === 'verifying' ? step === 2 : step === 3)) {
        return d.tOr('statusStepCurrent', 'In progress');
      }
      return d.tOr('statusStepUpcoming', 'Upcoming');
    }

    function b2bHint(status) {
      if (status === 'approved' || status === 'guest_auto_approved') return d.t('statusB2bAuthorized');
      if (status === 'pending' || status === 'processing' || status === 'guest_submitted') {
        return d.tOr('statusB2bAfterApproval', d.t('statusB2bRestricted'));
      }
      return d.t('statusB2bRestricted');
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
      var guest = status === 'guest_submitted' || status === 'guest_auto_approved';
      var badge = statusBadgeLabel(status);
      function stepItem(step, label) {
        return '<li class="' + statusStepClass(status, step) + '"><span class="' + p + 'dot" aria-hidden="true"></span><span class="' +
          p + 'step">' + d.escapeHtml(label) + '</span></li>';
      }
      var info = '<div class="' + p + 'info">';
      if (email && !guest) {
        info += '<div class="' + p + 'row"><span class="' + p + 'glyph" aria-hidden="true">' + svgIcon('user') +
          '</span><div class="' + p + 'copy"><span class="' + p + 'kicker">' + d.escapeHtml(d.t('statusAccountLabel')) +
          '</span><span class="' + p + 'meta">' + d.escapeHtml(email) + '</span></div><span class="' + p + 'chip">' +
          d.escapeHtml(d.tOr('statusSignedIn', 'Signed in')) + '</span></div>';
      }
      info += '<div class="' + p + 'row"><span class="' + p + 'glyph" aria-hidden="true">' + svgIcon('lock') +
        '</span><div class="' + p + 'copy"><span class="' + p + 'kicker">' + d.escapeHtml(d.tOr('statusB2bLabel', 'B2B access')) +
        '</span><span class="' + p + 'meta">' + d.escapeHtml(b2bHint(status)) + '</span></div><span class="' + p + 'chip">' +
        d.escapeHtml(badge) + '</span></div></div>';
      var actions = '';
      if (opts.primaryHref && opts.primaryLabel) {
        actions += '<a href="' + d.escapeHtml(opts.primaryHref) + '" class="custom-submit-btn ' + p + 'btn"' +
          (opts.primaryLoginAttr ? ' data-approvefy-intentional-login="1"' : '') + '>' +
          svgIcon('home') + d.escapeHtml(opts.primaryLabel) + '</a>';
      }
      var secondary = '';
      if (!guest) {
        secondary += '<button type="button" class="' + p + 'refresh" data-approvefy-status-refresh="1">' +
          svgIcon('refresh') + d.escapeHtml(d.t('refreshStatus')) + '</button>' +
          '<a href="' + d.escapeHtml(d.storefrontLogoutHref()) + '" class="' + p + 'logout" data-approvefy-status-logout="1">' +
          svgIcon('logout') + d.escapeHtml(d.t('accountLogout')) + '</a>';
      } else if (opts.secondaryMode === 'login' && opts.secondaryHref) {
        secondary += '<a href="' + d.escapeHtml(opts.secondaryHref) + '" class="' + p + 'refresh" data-approvefy-intentional-login="1">' +
          d.escapeHtml(opts.secondaryLabel || d.tOr('logInTab', 'Log in')) + '</a>';
      }
      if (secondary) actions += '<div class="' + p + 'secondary">' + secondary + '</div>';
      return '<div id="custom-registration-container" class="approvefy-registration ap-w-full approvefy-status-mode approvefy-status-panel approvefy-status-panel--' +
        d.escapeHtml(status) + '" data-approvefy-registration-root="" data-approvefy-status="' + d.escapeHtml(status) +
        '" data-approvefy-status-mode="1" role="status"><div class="' + p + 'inner" data-approvefy-liquid-status="' +
        d.escapeHtml(status) + '"><div class="' + p + 'head"><span class="' + p + 'icon" aria-hidden="true">' +
        svgIcon(headerIconKind(status)) + '</span><span class="' + p + 'badge">' + d.escapeHtml(badge) +
        '</span><h2 class="' + p + 'title">' + d.escapeHtml(heading) + '</h2>' + bodyBlock + '</div><ol class="' + p + 'steps">' +
        stepItem(1, d.t('statusStepSignedIn')) + stepItem(2, d.t('statusStepSubmitted')) +
        stepItem(3, d.t('statusStepValidation')) + '</ol>' + info +
        (actions ? '<div class="' + p + 'actions">' + actions + '</div>' : '') +
        '<p class="' + p + 'refresh-msg" data-approvefy-status-refresh-msg hidden></p></div></div>';
    }

    /**
     * Authoritative status presentation — heading/body/actions share one lifecycle state.
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
    var OBSOLETE_PENDING_MSGS = [
      'Your account is currently pending approval. Please check your email for updates and further instructions.',
      "Thank you for registering. We're reviewing your application and will update you once a decision has been made.",
      'Thank you for registering. Your application is currently under review.',
      'Your registration has been recorded. Our team is reviewing your information. You will be notified when your account is approved.'
    ];
    var OBSOLETE_STATUS_STOCK_EN = {
      approvedAccountHeading: ['Account already approved'],
      approvedAccountMessage: [
        'Your account creation was successful and already approved. You can now check your orders in My Account.',
        'Welcome! Your application has been approved.'
      ],
      myAccount: ['My Account', 'Go to my account'],
      success_message: [
        'Registration successful! Your account is pending approval. You will receive an email once approved.',
        'Your registration has been recorded. Our team is reviewing your information. You will be notified when your account is approved.'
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
      if (/thank you for registering/i.test(trimmed) && /reviewing your business information/i.test(trimmed)) return true;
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

    function buildRevokedStatusHtml() {
      return buildCustomerStatusPanelHtml({
        status: 'revoked',
        heading: resolveStatusLine('applicationRejectedHeading', 'Application not approved', []),
        body: resolveStatusLine(
          'emailApprovalRemovedContactSupport',
          'Your account no longer shows as approved. Please contact support.',
          [d.tOr('emailApprovalRemovedContactSupport', '')],
        ),
        primaryHref: d.storefrontReturnHref(),
        primaryLabel: d.t('returnToStore'),
      });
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
      buildRevokedStatusHtml: buildRevokedStatusHtml,
      buildProcessingStatusHtml: buildProcessingStatusHtml,
      buildVerifyingStatusHtml: buildVerifyingStatusHtml,
      isPendingLifecycleMessage: isPendingLifecycleMessage
    };
  };
})();
