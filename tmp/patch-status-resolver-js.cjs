const fs = require("fs");
const path = "extensions-src/registration-form/registration-form.js";
let src = fs.readFileSync(path, "utf8");

const START = "    function resolvePendingCopy(successMsgOverride) {";
const END = "    function classifyStatusFromConfig(cfgObj) {";
const startIdx = src.indexOf(START);
const endIdx = src.indexOf(END);
if (startIdx < 0 || endIdx < 0) {
  throw new Error("markers not found: " + startIdx + " " + endIdx);
}

const REPLACEMENT = `    /**
     * Authoritative status presentation — heading/body/actions share one lifecycle state.
     * Never reuse pending/successMessage copy for approved, rejected, or processing.
     */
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
      registrationPendingMessage: [
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
        "Thank you for registering. We're reviewing your application and will update you once a decision has been made."
      ],
      pendingSubmittedAccountMessage: [
        'Your account is currently pending approval. Please check your email for updates and further instructions.',
        "Thank you for registering. We're reviewing your application and will update you once a decision has been made."
      ],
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
      var fromT = t(uiKey);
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
    function resolveStatusPresentation(status, opts) {
      opts = opts || {};
      var cas = (config && config.customerApprovalSettings) || {};
      var pendingTitle =
        typeof cas.pendingRegistrationScreenTitle === 'string'
          ? cas.pendingRegistrationScreenTitle.trim()
          : '';
      var pendingMsg =
        typeof cas.pendingRegistrationScreenMessage === 'string'
          ? cas.pendingRegistrationScreenMessage.trim()
          : '';
      var successOverride =
        opts.successMessage && String(opts.successMessage).trim()
          ? String(opts.successMessage).trim()
          : '';

      if (status === 'approved' || status === 'guest_auto_approved') {
        return {
          status: status,
          heading: resolveStatusLine(
            'approvedAccountHeading',
            'Your account is approved',
            [],
          ),
          body: resolveStatusLine(
            'approvedAccountMessage',
            'Your registration has been approved. You can now access your customer account.',
            [],
          ),
          bodyHtml: '',
          primaryHref:
            status === 'guest_auto_approved'
              ? shopifyLoginHref
              : storefrontCustomerAccountHref(),
          primaryLabel:
            status === 'guest_auto_approved'
              ? resolveStatusLine('logInTab', 'Log in', [])
              : resolveStatusLine('myAccount', 'My account', []),
          primaryLoginAttr: true,
          secondaryMode: null,
          secondaryLabel: null,
        };
      }

      if (status === 'rejected') {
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
        return {
          status: 'rejected',
          heading: resolveStatusLine(
            'applicationRejectedHeading',
            'Application not approved',
            [],
          ),
          body: resolveStatusLine(
            'emailRegistrationRejected',
            'We have rejected this email. Please contact us.',
            [tOr('emailApprovalRemovedContactSupport', '')],
          ),
          bodyHtml: '',
          primaryHref: hasContact ? contactHref : '',
          primaryLabel: hasContact
            ? resolveStatusLine('contactUs', 'Contact us', [])
            : '',
          primaryLoginAttr: false,
          secondaryMode: null,
          secondaryLabel: null,
        };
      }

      if (status === 'processing') {
        return {
          status: 'processing',
          heading: resolveStatusLine(
            'applicationProcessingHeading',
            'Application under review',
            [tOr('registrationPendingHeading', '')],
          ),
          body: resolveStatusLine(
            'applicationProcessingMessage',
            'Your application is still being processed. Please check back later.',
            [],
          ),
          bodyHtml: '',
          primaryHref: storefrontHomeHref(),
          primaryLabel: resolveStatusLine('continueShopping', 'Continue shopping', []),
          primaryLoginAttr: false,
          secondaryMode: 'refresh',
          secondaryLabel: resolveStatusLine(
            'checkApplicationStatus',
            'Check application status',
            [],
          ),
        };
      }

      var pendingHeading = resolveStatusLine(
        'registrationPendingHeading',
        'Application under review',
        [pendingTitle],
      );
      var pendingBody = resolveStatusLine(
        'registrationPendingMessage',
        'Thank you for registering. Your application is currently under review.',
        [
          successOverride,
          pendingMsg,
          tOr('pendingSubmittedAccountMessage', ''),
          tOr('registrationPendingMessage', ''),
          tOr('success_message', ''),
        ],
      );
      return {
        status: status === 'guest_submitted' ? 'guest_submitted' : 'pending',
        heading: pendingHeading,
        body: pendingBody,
        bodyHtml: '',
        primaryHref: storefrontHomeHref(),
        primaryLabel: resolveStatusLine('continueShopping', 'Continue shopping', []),
        primaryLoginAttr: false,
        secondaryMode: status === 'guest_submitted' ? 'login' : 'refresh',
        secondaryHref: status === 'guest_submitted' ? shopifyLoginHref : '',
        secondaryLabel: resolveStatusLine(
          'checkApplicationStatus',
          'Check application status',
          [],
        ),
      };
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

`;

src = src.slice(0, startIdx) + REPLACEMENT + src.slice(endIdx);

// Approved refresh path — drop successMessage body
src = src.replace(
  /var casApproved = latest\.customerApprovalSettings;\r?\n\s*var successMsgRaw =\r?\n\s*casApproved && typeof casApproved\.successMessage === 'string'\r?\n\s*\? casApproved\.successMessage\.trim\(\)\r?\n\s*: '';\r?\n\s*var approvedHtml = successMsgRaw\r?\n\s*\? buildApprovedStatusHtml\(successMsgRaw, true\)\r?\n\s*: buildApprovedStatusHtml\('', false\);/,
  "var approvedHtml = buildApprovedStatusHtml();",
);

src = src.replace(
  /clearLoggedInPendingSubmittedSession\(\);\r?\n\s*var casApproved = config && config\.customerApprovalSettings;\r?\n\s*var successMsgRaw =\r?\n\s*casApproved && typeof casApproved\.successMessage === 'string' \? casApproved\.successMessage\.trim\(\) : '';\r?\n\s*var approvedHTML = successMsgRaw\r?\n\s*\? buildApprovedStatusHtml\(successMsgRaw, true\)\r?\n\s*: buildApprovedStatusHtml\('', false\);/,
  "clearLoggedInPendingSubmittedSession();\n      var approvedHTML = buildApprovedStatusHtml();",
);

src = src.replace(
  /var casOk = config && config\.customerApprovalSettings;\r?\n\s*var okMsg =\r?\n\s*casOk && typeof casOk\.successMessage === 'string' \? casOk\.successMessage\.trim\(\) : '';\r?\n\s*statusHtml = okMsg\r?\n\s*\? buildApprovedStatusHtml\(okMsg, true\)\r?\n\s*: buildApprovedStatusHtml\('', false\);/,
  "statusHtml = buildApprovedStatusHtml();",
);

// EN fallbacks
const enReplacements = [
  [
    "approvedAccountMessage: 'Welcome! Your application has been approved.'",
    "approvedAccountMessage: 'Your registration has been approved. You can now access your customer account.'",
  ],
  ["myAccount: 'Go to my account'", "myAccount: 'My account'"],
  [
    "registrationPendingMessage:\n        'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.'",
    "registrationPendingMessage:\n        'Thank you for registering. Your application is currently under review.'",
  ],
  [
    "pendingSubmittedAccountMessage:\n        'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.'",
    "pendingSubmittedAccountMessage:\n        'Thank you for registering. Your application is currently under review.'",
  ],
  [
    "success_message: 'Thank you for registering. We\\'re reviewing your application and will update you once a decision has been made.'",
    "success_message: 'Thank you for registering. Your application is currently under review.'",
  ],
  [
    "applicationProcessingHeading: 'Application processing'",
    "applicationProcessingHeading: 'Application under review'",
  ],
  [
    "applicationProcessingMessage:\n        'Your application is being processed. Please check back shortly.'",
    "applicationProcessingMessage:\n        'Your application is still being processed. Please check back later.'",
  ],
];
for (const [a, b] of enReplacements) {
  if (src.includes(a)) src = src.split(a).join(b);
}

if (src.includes("buildApprovedStatusHtml(successMsgRaw")) {
  throw new Error("approved still receives successMessage");
}
if (src.includes("buildApprovedStatusHtml(okMsg")) {
  throw new Error("approved still receives okMsg from successMessage");
}
if (src.includes("function resolvePendingCopy")) {
  throw new Error("legacy resolvePendingCopy still present");
}

fs.writeFileSync(path, src);
console.log("status resolver JS patched ok");
