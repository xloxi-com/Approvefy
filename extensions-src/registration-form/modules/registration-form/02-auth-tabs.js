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

  // Keep the existing auth intent/URL contract; only the destination action is visible.
  // The localized prompts mirror the Liquid first-paint copy (no config round trip).
  function buildApprovefyAuthLinksHtml(loggedIn, loginSelected, locale, t, escapeHtml) {
    var hints = {
      en: ["Already have an account?", "Don't have an account?"],
      fr: ["Déjà un compte ?", "Pas encore de compte ?"],
      de: ["Schon ein Konto?", "Noch kein Konto?"],
      es: ["¿Ya tienes cuenta?", "¿No tienes cuenta?"],
      it: ["Hai già un account?", "Non hai un account?"],
      nl: ["Al een account?", "Nog geen account?"],
      pl: ["Masz już konto?", "Nie masz konta?"],
      pt: ["Já tem conta?", "Ainda não tem conta?"],
    };
    var copy = !loggedIn && hints[locale] || ['', ''];
    function action(tab, active, hint, label) {
      return '<button type="button" id="approvefy-tab-' + tab + '" class="approvefy-auth-tab' +
        (active ? ' approvefy-auth-tab--active' : '') + '" data-approvefy-tab="' + tab + '">' +
        (hint ? escapeHtml(hint) + ' ' : '') + '<strong>' + escapeHtml(label) + '</strong></button>';
    }
    return '<div class="approvefy-auth-tabs">' +
      action('login', loginSelected, copy[0], t(loggedIn ? 'myAccount' : 'logInTab')) +
      action('register', !loginSelected, copy[1], t('signUpTab')) + '</div>';
  }

  function mountLiquidAuthTabs(rootEl, tabsHtml, loginPanelHtml, startOnLogin) {
    if (!rootEl || !tabsHtml) return;
    var footer = rootEl.querySelector('.approvefy-auth-tabs');
    if (footer && !rootEl.querySelector('[id^="approvefy-panel-login"]') && loginPanelHtml) {
      // Trusted unregistered Liquid markup has the form followed by the footer.
      // Move existing nodes, never rebuild the form or discard typed values.
      var loggedRegister = document.createElement('div');
      loggedRegister.id = 'approvefy-panel-register';
      while (rootEl.firstChild && rootEl.firstChild !== footer) loggedRegister.appendChild(rootEl.firstChild);
      footer.insertAdjacentHTML('beforebegin', loginPanelHtml);
      rootEl.insertBefore(loggedRegister, footer);
    }
    if (footer && rootEl.querySelector('[id^="approvefy-panel-login"]')) {
      var existingRegister = rootEl.querySelector('[id^="approvefy-panel-register"]');
      if (existingRegister) existingRegister.hidden = !!startOnLogin;
      var existingLogin = rootEl.querySelector('[id^="approvefy-panel-login"]');
      if (existingLogin) existingLogin.hidden = !startOnLogin;
      var loginTabBtn = rootEl.querySelector('[data-approvefy-tab="login"]');
      var registerTabBtn = rootEl.querySelector('[data-approvefy-tab="register"]');
      if (loginTabBtn) loginTabBtn.classList.toggle('approvefy-auth-tab--active', !!startOnLogin);
      if (registerTabBtn) registerTabBtn.classList.toggle('approvefy-auth-tab--active', !startOnLogin);
      try { document.documentElement.removeAttribute('data-afy-reg'); } catch (eAfyReg) { void eAfyReg; }
      return;
    }
    if (loginPanelHtml) {
      var registerPanel = document.createElement('div');
      registerPanel.id = 'approvefy-panel-register';
      if (startOnLogin) registerPanel.hidden = true;
      while (rootEl.firstChild) registerPanel.appendChild(rootEl.firstChild);
      rootEl.appendChild(registerPanel);
      rootEl.insertAdjacentHTML('afterbegin', loginPanelHtml);
    }
    rootEl.insertAdjacentHTML('beforeend', tabsHtml);
  }

  function bindApprovefyAuthTabsAndLogin(rootEl, authOpts) {
    if (!rootEl || rootEl.getAttribute('data-approvefy-auth-tabs-bound') === '1') return;
    rootEl.setAttribute('data-approvefy-auth-tabs-bound', '1');

    var tabButtons = Array.prototype.slice.call(rootEl.querySelectorAll('[data-approvefy-tab]'));
    var loginPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-login');
    var registerPanel = approvefyFindScopedId(rootEl, 'approvefy-panel-register');

    function activateTab(tabName, moveFocus) {
      tabButtons.forEach(function (btn) {
        btn.classList.toggle('approvefy-auth-tab--active', btn.getAttribute('data-approvefy-tab') === tabName);
      });
      if (loginPanel) loginPanel.hidden = tabName !== 'login';
      if (registerPanel) registerPanel.hidden = tabName !== 'register';
      var shown = tabName === 'login' ? loginPanel : registerPanel;
      if (moveFocus && shown) {
        var target = shown.querySelector('h2, h3, h4') || shown;
        target.setAttribute('tabindex', '-1');
        target.focus();
      }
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
        activateTab('register', true);
        writeAuthTabQuery('register');
      });
    }

    tabButtons.forEach(function (btn) {
      var controlled = btn.getAttribute('data-approvefy-tab') === 'login' ? loginPanel : registerPanel;
      if (controlled && controlled.id) btn.setAttribute('aria-controls', controlled.id);
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-approvefy-tab');
        activateTab(nextTab, true);
        writeAuthTabQuery(nextTab);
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

