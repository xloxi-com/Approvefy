  function resolveApprovefyInitialAuthTab() {
    try {
      var t = String(new URLSearchParams(window.location.search || '').get('tab') || '').toLowerCase();
      if (t === 'register' || t === 'signup' || t === 'sign-up') return 'register';
    } catch (eTab) {}
    return 'login';
  }

  function resolveLoggedInAccountTab() {
    try {
      var t = String(new URLSearchParams(window.location.search || '').get('tab') || '').toLowerCase();
      if (t === 'account' || t === 'login') return 'login';
    } catch (eAcctTab) {}
    return 'register';
  }

  function mountLiquidAuthTabs(rootEl, tabsHtml, loginPanelHtml, startOnLogin) {
    if (!rootEl || !tabsHtml) return;
    if (rootEl.querySelector('.approvefy-auth-tabs') && !rootEl.querySelector('[id^="approvefy-panel-login"]') && loginPanelHtml) {
      var loggedRegister = document.createElement('div');
      loggedRegister.id = 'approvefy-panel-register';
      loggedRegister.setAttribute('role', 'tabpanel');
      if (startOnLogin) loggedRegister.hidden = true;
      var loggedTabs = rootEl.querySelector('.approvefy-auth-tabs');
      while (loggedTabs.nextSibling) loggedRegister.appendChild(loggedTabs.nextSibling);
      loggedTabs.insertAdjacentHTML('afterend', loginPanelHtml);
      rootEl.appendChild(loggedRegister);
      return;
    }
    if (rootEl.querySelector('.approvefy-auth-tabs') && rootEl.querySelector('[id^="approvefy-panel-login"]')) {
      var existingRegister = rootEl.querySelector('[id^="approvefy-panel-register"]');
      if (existingRegister) existingRegister.hidden = !!startOnLogin;
      var existingLogin = rootEl.querySelector('[id^="approvefy-panel-login"]');
      if (existingLogin) existingLogin.hidden = !startOnLogin;
      var loginTabBtn = rootEl.querySelector('[data-approvefy-tab="login"]');
      var registerTabBtn = rootEl.querySelector('[data-approvefy-tab="register"]');
      if (loginTabBtn) {
        loginTabBtn.classList.toggle('approvefy-auth-tab--active', !!startOnLogin);
        loginTabBtn.setAttribute('aria-selected', startOnLogin ? 'true' : 'false');
      }
      if (registerTabBtn) {
        registerTabBtn.classList.toggle('approvefy-auth-tab--active', !startOnLogin);
        registerTabBtn.setAttribute('aria-selected', startOnLogin ? 'false' : 'true');
      }
      try { document.documentElement.removeAttribute('data-afy-reg'); } catch (eAfyReg) { void eAfyReg; }
      return;
    }
    if (loginPanelHtml) {
      var registerPanel = document.createElement('div');
      registerPanel.id = 'approvefy-panel-register';
      registerPanel.setAttribute('role', 'tabpanel');
      registerPanel.setAttribute('aria-labelledby', 'approvefy-tab-register');
      if (startOnLogin) registerPanel.hidden = true;
      while (rootEl.firstChild) registerPanel.appendChild(rootEl.firstChild);
      rootEl.appendChild(registerPanel);
    }
    (rootEl.querySelector('[data-approvefy-eligibility-form]') || rootEl).insertAdjacentHTML('afterbegin', tabsHtml + (loginPanelHtml || ''));
  }

  function bindApprovefyAuthTabsAndLogin(rootEl, authOpts) {
    if (!rootEl || rootEl.getAttribute('data-approvefy-auth-tabs-bound') === '1') return;
    rootEl.setAttribute('data-approvefy-auth-tabs-bound', '1');

    var tabButtons = Array.prototype.slice.call(rootEl.querySelectorAll('[role="tab"][data-approvefy-tab]'));
    var loginPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-login');
    var registerPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-register');

    function activateTab(tabName, moveFocus) {
      tabButtons.forEach(function (btn) {
        var isActive = btn.getAttribute('data-approvefy-tab') === tabName;
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        btn.setAttribute('tabindex', isActive ? '0' : '-1');
        btn.classList.toggle('approvefy-auth-tab--active', isActive);
        if (isActive && moveFocus && typeof btn.focus === 'function') {
          btn.focus();
        }
      });
      if (loginPanel) loginPanel.hidden = tabName !== 'login';
      if (registerPanel) registerPanel.hidden = tabName !== 'register';
    }
    function writeAuthTabQuery(tabName) {
      try {
        var n = tabName === 'register' ? 'register' : (authOpts && authOpts.loggedIn ? 'account' : 'login');
        var p = new URLSearchParams(window.location.search);
        if (p.get('tab') === n) return;
        p.set('tab', n);
        history.replaceState(0, '', window.location.pathname + '?' + p + window.location.hash);
      } catch (eTabWrite) {}
    }

    var completeBtn = rootEl.querySelector('[data-approvefy-complete-registration="1"]');
    if (completeBtn && !completeBtn.__approvefyCompleteBound) {
      completeBtn.__approvefyCompleteBound = true;
      completeBtn.addEventListener('click', function () {
        activateTab('register', false);
        writeAuthTabQuery('register');
      });
    }

    tabButtons.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-approvefy-tab');
        activateTab(nextTab, false);
        writeAuthTabQuery(nextTab);
      });
      btn.addEventListener('keydown', function (e) {
        var k = e.key;
        if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
        e.preventDefault();
        var n = tabButtons.length;
        var nextIdx = k === 'Home' ? 0 : k === 'End' ? n - 1 : (idx + (k === 'ArrowRight' ? 1 : n - 1)) % n;
        var keyTab = tabButtons[nextIdx].getAttribute('data-approvefy-tab');
        activateTab(keyTab, true);
        writeAuthTabQuery(keyTab);
      });
    });

    var otpForm = approvefyFindScopedId(rootEl, 'approvefy-otp-login-form');
    if (otpForm) {
      var emailInput = approvefyFindScopedId(otpForm, 'approvefy-login-email');
      var errBox = approvefyFindScopedId(otpForm, 'approvefy-login-error');
      var submitBtn = otpForm.querySelector('button[type="submit"]');
      var setEmailError = function (msg) {
        if (errBox) {
          errBox.textContent = msg;
          errBox.hidden = !msg;
        }
        if (!emailInput) return;
        if (msg) emailInput.setAttribute('aria-invalid', 'true');
        else emailInput.removeAttribute('aria-invalid');
        var field = emailInput.closest && emailInput.closest('.custom-form-field');
        if (field) field.classList.toggle('has-field-error', !!msg);
      };
      var setBusy = function (busy) {
        if (!submitBtn) return;
        submitBtn.disabled = busy;
        var spinner = submitBtn.querySelector('.custom-btn-spinner');
        if (busy) {
          submitBtn.setAttribute('aria-busy', 'true');
          if (!spinner) submitBtn.insertAdjacentHTML('afterbegin', '<span class="custom-btn-spinner" aria-hidden="true"></span>');
        } else {
          submitBtn.removeAttribute('aria-busy');
          if (spinner) spinner.remove();
        }
      };
      if (emailInput) {
        emailInput.addEventListener('input', function () {
          if (errBox && !errBox.hidden) setEmailError('');
        });
      }
      otpForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (submitBtn && submitBtn.disabled) return;
        var rawEmail = emailInput ? String(emailInput.value || '').trim() : '';
        if (!isApprovefyValidEmailSyntax(rawEmail)) {
          setEmailError(
            (authOpts && typeof authOpts.getInvalidEmailMessage === 'function'
              ? authOpts.getInvalidEmailMessage()
              : '') || 'Please enter a valid email address.'
          );
          if (emailInput && typeof emailInput.focus === 'function') emailInput.focus();
          return;
        }
        setEmailError('');
        if (submitBtn && typeof authOpts.listenWindow === 'function') {
          setBusy(true);
          authOpts.listenWindow('pageshow', function () { setBusy(false); }, { once: true });
        }
        var targetUrl = buildApprovefyShopifyLoginHref({
          accountVersion: authOpts.accountVersion,
          email: rawEmail,
          returnTo: authOpts.returnTo,
          storefrontLoginUrl: authOpts.storefrontLoginUrl,
          accountLoginUrl: authOpts.accountLoginUrl,
          localePrefix: authOpts.localePrefix,
        });
        try {
          var pendingRt = new URL(targetUrl, window.location.origin).searchParams.get('return_to');
          if (pendingRt) markApprovefyPendingPostLogin(pendingRt);
        } catch (ePending) {
          if (authOpts.returnTo) markApprovefyPendingPostLogin(authOpts.returnTo);
          void ePending;
        }
        window.__approvefyBypassGuestCheckoutGuard = true;
        if (typeof authOpts.onNavigate === 'function') {
          authOpts.onNavigate(targetUrl);
        } else {
          window.location.assign(targetUrl);
        }
      });
    }
  }

