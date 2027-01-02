  /** Live runtime instances: one per Registration Form block, or one page-level instance. */
  var approvefyInstances = [];
  var approvefyInstanceSeq = 0;

  function approvefyRuntimeAllowed() {
    if (!window.__APPROVEFY_APP_EMBED_ENABLED) return false;
    if (window.__APPROVEFY_REGISTRATION_FORM_ENABLED === false) return false;
    if (window.__approvefyRegistrationAssetsEnabled === false) return false;
    return hasApprovefyMountOrRegisterPage();
  }

  function disposeApprovefyInstance(inst) {
    try {
      inst.dispose();
    } catch (eDispose) {
      void eDispose;
    }
    if (inst.root && inst.root.__approvefyRuntimeInstance === inst) inst.root.__approvefyRuntimeInstance = null;
  }

  function pruneApprovefyInstances(shouldDispose) {
    approvefyInstances = approvefyInstances.filter(function (inst) {
      var drop = (inst.root && !inst.root.isConnected) || (shouldDispose && shouldDispose(inst));
      if (drop) disposeApprovefyInstance(inst);
      return !drop;
    });
  }

  function showApprovefyBlockFallback(block) {
    try {
      var loading = block && block.querySelector('[data-approvefy-eligibility-loading]');
      if (loading) loading.setAttribute('hidden', 'hidden');
      var fallback = block && block.querySelector('[data-approvefy-eligibility-fallback]');
      if (fallback) fallback.removeAttribute('hidden');
    } catch (eBlockFallback) {
      void eBlockFallback;
    }
  }

  function bootApprovefyInstance(root) {
    var hasPrimary = approvefyInstances.some(function (inst) {
      return inst.primary;
    });
    var inst = bootApprovefyRegistrationRuntime(root, root ? 'afy' + ++approvefyInstanceSeq : '', !hasPrimary);
    approvefyInstances.push(inst);
    if (root) root.__approvefyRuntimeInstance = inst;
    return inst;
  }

  /** Boots every unmounted block (or the page-level instance) and disposes instances whose block is gone. */
  function mountApprovefyRegistrationInstances() {
    pruneApprovefyInstances(null);
    var blocks = Array.prototype.slice.call(document.querySelectorAll('[data-approvefy-registration-block]'));
    // /account/register: enhance the Liquid block form in place when it exists.
    // Fall back to one page-level instance only when the theme has no Registration Form block.
    if (!blocks.length) {
      if (!approvefyInstances.length) bootApprovefyInstance(null);
      return { booted: 1, failed: 0 };
    }
    pruneApprovefyInstances(function (inst) {
      return !inst.root;
    });
    var booted = 0;
    var failed = 0;
    blocks.forEach(function (block) {
      var existing = block.__approvefyRuntimeInstance;
      if (existing && approvefyInstances.indexOf(existing) !== -1) return;
      try {
        bootApprovefyInstance(block);
        booted++;
      } catch (eBlockBoot) {
        failed++;
        showApprovefyBlockFallback(block);
      }
    });
    return { booted: booted, failed: failed };
  }

  var approvefyDesignMountTimer = null;
  function scheduleDesignPreviewInit() {
    clearTimeout(approvefyDesignMountTimer);
    approvefyDesignMountTimer = setTimeout(function () {
      try {
        mountApprovefyRegistrationInstances();
      } catch (eDesignMount) {
        void eDesignMount;
      }
    }, 250);
  }

  function bindApprovefyInstanceLifecycle() {
    document.addEventListener('shopify:section:unload', function (ev) {
      var section = ev && ev.target;
      if (!section || !section.contains) return;
      pruneApprovefyInstances(function (inst) {
        return !!(inst.root && section.contains(inst.root));
      });
    });
    document.addEventListener('shopify:section:load', function (ev) {
      var section = ev && ev.target;
      if (!section || !section.querySelector || !section.querySelector('[data-approvefy-registration-block]')) return;
      mountApprovefyRegistrationInstances();
    });
    if (isShopifyDesignModeEarly() && typeof MutationObserver === 'function') {
      var approvefyDesignMountObserver = new MutationObserver(scheduleDesignPreviewInit);
      var observeRoot = document.getElementById('MainContent') || document.body || document.documentElement;
      if (observeRoot) {
        approvefyDesignMountObserver.observe(observeRoot, { childList: true, subtree: true });
      }
    }
  }

  function runApprovefyRegistrationBoot() {
    try {
      if (window.__approvefyRegistrationScriptLoaded || !approvefyRuntimeAllowed()) return;
      window.__approvefyRegistrationScriptLoaded = true;
      var result = mountApprovefyRegistrationInstances();
      bindApprovefyInstanceLifecycle();
      if (result.failed && !result.booted) throw new Error('Approvefy boot failed');
      window.__approvefyRegistrationRuntimeReady = true;
    } catch (eBoot) {
      window.__approvefyRegistrationScriptLoaded = window.__approvefyRegistrationRuntimeReady = false;
      try {
        if (window.__approvefyShowEligibilityFallback) window.__approvefyShowEligibilityFallback();
      } catch (eFallback) {
        /* ignore */
      }
    }
  }

  if (!hasApprovefyMountOrRegisterPage() && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runApprovefyRegistrationBoot, { once: true });
  } else {
    runApprovefyRegistrationBoot();
  }
})();