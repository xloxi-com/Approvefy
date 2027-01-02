    var approvefyDropdownCloseGuardUntil = 0;
    var approvefyAnchoredListenersBound = false;
    var approvefyAnchoredRaf = 0;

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
    function approvefyGetVisualViewportBox() {
      var vv = window.visualViewport;
      if (vv && typeof vv.width === 'number') {
        return {
          width: vv.width,
          height: vv.height,
          offsetTop: vv.offsetTop || 0,
          offsetLeft: vv.offsetLeft || 0,
        };
      }
      return { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0 };
    }
    function approvefyStickyTopInset() {
      var inset = 0;
      try {
        var nodes = document.querySelectorAll(
          'sticky-header, .shopify-section-header-sticky, .header-wrapper, header[data-sticky], [data-sticky-header], .announcement-bar',
        );
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          var style = window.getComputedStyle(el);
          var pos = style.position;
          if (pos !== 'fixed' && pos !== 'sticky') continue;
          var r = el.getBoundingClientRect();
          if (r.bottom > 0 && r.top < 120 && r.height > 0 && r.height < 220) {
            inset = Math.max(inset, Math.round(r.bottom));
          }
        }
      } catch (eSticky) {
        void eSticky;
      }
      return inset;
    }
    function approvefyIsDropdownSearchTarget(el) {
      return !!(el && el.closest && el.closest('.custom-dropdown-search,.custom-country-select-search,.custom-dropdown-panel,.custom-country-select-list,.custom-select-list'));
    }
    function approvefyThemeOverlayActive() {
      try {
        return !!(
          document.querySelector('cart-drawer[open], .cart-drawer.active, .menu-drawer.active, details[open].menu-opening, .modal[aria-hidden="false"], .shopify-pc__banner')
        );
      } catch (eOverlay) {
        return false;
      }
    }
    function approvefyClearAnchoredStyles(list) {
      if (!list) return;
      ['position','top','left','right','bottom','width','minWidth','maxWidth','maxHeight','overflowY','visibility','display','zIndex','inset','margin'].forEach(function (p) { list.style[p] = ''; });
    }
    function approvefyPositionAnchoredPanel(list, trigger, opts) {
      if (!list || !trigger || !trigger.isConnected) return;
      var gap = 6;
      var margin = 12;
      var preferredW = (opts && opts.minWidth) || 320;
      var preferredMaxH = (opts && opts.maxHeight) || 320;
      var panelDisplay = list.classList.contains('custom-dropdown-panel') ? 'flex' : 'block';
      var vv = approvefyGetVisualViewportBox();
      var stickyTop = approvefyStickyTopInset();
      var rect = trigger.getBoundingClientRect();
      var width = (opts && opts.matchTrigger)
        ? rect.width
        : Math.max(rect.width, preferredW);
      width = Math.min(width, Math.max(180, vv.width - margin * 2));
      var left = Math.max(
        vv.offsetLeft + margin,
        Math.min(Math.round(rect.left), Math.round(vv.offsetLeft + vv.width - width - margin)),
      );

      list.style.visibility = 'hidden';
      list.style.display = panelDisplay;
      list.classList.remove('approvefy-inline-expand');
      list.style.position = 'fixed';
      list.style.left = left + 'px';
      list.style.width = Math.round(width) + 'px';
      list.style.minWidth = Math.round(Math.min(width, preferredW)) + 'px';
      list.style.maxWidth = Math.round(width) + 'px';
      list.style.right = 'auto';
      list.style.bottom = 'auto';
      list.style.top = Math.round(rect.bottom + gap) + 'px';
      list.style.maxHeight = '';
      list.style.overflowY = '';

      var naturalHeight = Math.min(list.scrollHeight || preferredMaxH, preferredMaxH);
      var spaceBelow = Math.max(0, vv.offsetTop + vv.height - rect.bottom - gap - margin);
      var spaceAbove = Math.max(0, rect.top - stickyTop - gap - margin);
      var minOpen = 140;
      var placeBelow =
        spaceBelow >= naturalHeight ||
        (spaceBelow >= minOpen && spaceBelow >= spaceAbove) ||
        (spaceBelow >= 96 && spaceBelow >= spaceAbove);
      var usable = placeBelow ? spaceBelow : spaceAbove;
      var vpSpan = Math.max(120, vv.height - margin * 2);
      var maxH = usable >= 96
        ? Math.floor(Math.min(naturalHeight, usable, preferredMaxH, vpSpan))
        : Math.max(72, Math.floor(Math.min(naturalHeight, preferredMaxH, vpSpan)));
      list.style.maxHeight = maxH + 'px';
      list.style.overflowY = 'auto';
      var topPx = placeBelow ? Math.round(rect.bottom + gap) : Math.round(rect.top - gap - maxH);
      var minTop = Math.round(vv.offsetTop + Math.min(stickyTop, vv.height * 0.25) + margin);
      var maxTop = Math.round(vv.offsetTop + vv.height - maxH - margin);
      if (topPx > maxTop) topPx = Math.max(minTop, maxTop);
      if (topPx < minTop) topPx = minTop;
      list.style.top = topPx + 'px';
      list.style.visibility = 'visible';
    }
    function approvefyBindAnchoredListeners() {
      if (approvefyAnchoredListenersBound) return;
      approvefyAnchoredListenersBound = true;
      var schedule = function() {
        if (approvefyAnchoredRaf) return;
        approvefyAnchoredRaf = requestAnimationFrame(function() {
          approvefyAnchoredRaf = 0;
          approvefyRepositionOpenDropdowns();
        });
      };
      approvefyInstance.listenRenderWindow('resize', schedule);
      approvefyInstance.listenRenderWindow('scroll', schedule, true);
      var viewport = window.visualViewport;
      if (viewport) {
        viewport.addEventListener('resize', schedule);
        viewport.addEventListener('scroll', schedule);
      }
      approvefyInstance.addRenderCleanup(function () {
        approvefyAnchoredListenersBound = false;
        if (approvefyAnchoredRaf) {
          cancelAnimationFrame(approvefyAnchoredRaf);
          approvefyAnchoredRaf = 0;
        }
        if (viewport) {
          viewport.removeEventListener('resize', schedule);
          viewport.removeEventListener('scroll', schedule);
        }
        document.querySelectorAll('.approvefy-anchored-open').forEach(function (panel) {
          var home = panel._approvefyHome;
          if (!instanceRoot || (home && home.parent && instanceRoot.contains(home.parent))) {
            approvefyCloseAnchoredPanel(panel);
          }
        });
      });
      approvefyInstance.listenRenderDocument('toggle', function() {
        // Close when a theme modal/details overlay opens.
        if (approvefyThemeOverlayActive()) {
          document.querySelectorAll('.approvefy-anchored-open').forEach(function(panel) {
            approvefyCloseAnchoredPanel(panel);
          });
        }
      }, true);
    }
    function approvefyOpenAnchoredPanel(list, trigger, opts) {
      if (!list || !trigger) return;
      // Native phone <select> stays in place; only the padded country list is portaled.
      if (
        !(list && list.classList && list.classList.contains('custom-phone-country-list')) &&
        (
          (trigger && trigger.closest && trigger.closest('[data-approvefy-phone-field], .custom-phone-field')) ||
          (list && list.closest && list.closest('[data-approvefy-phone-field], .custom-phone-field'))
        )
      ) {
        return;
      }
      approvefyBindAnchoredListeners();
      if (!list._approvefyHome) {
        list._approvefyHome = { parent: list.parentNode, next: list.nextSibling };
      }
      list._approvefyTrigger = trigger;
      list._approvefyOpts = opts || {};
      list.hidden = false;
      list.removeAttribute('hidden');
      // Shared select/country/phone lists portal to the visual viewport while open.
      list.classList.add('open', 'approvefy-anchored-open', 'approvefy-dropdown-ported');
      list._approvefyUsesPopover = false;
      if (list.parentNode !== document.body) {
        document.body.appendChild(list);
      }

      var run = function() {
        if (!trigger.isConnected) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        if (approvefyThemeOverlayActive()) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        approvefyPositionAnchoredPanel(list, trigger, opts || {});
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function() {
          requestAnimationFrame(run);
        });
      } else {
        run();
      }
    }
    function approvefyCloseAnchoredPanel(list) {
      if (!list) return;
      var trigger = list._approvefyTrigger;
      if (trigger) {
        trigger.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      }
      list.classList.remove('open', 'approvefy-anchored-open', 'approvefy-dropdown-ported', 'approvefy-inline-expand');
      approvefyClearAnchoredStyles(list);
      list.hidden = true;
      list.setAttribute('hidden', '');
      var home = list._approvefyHome;
      if (home && home.parent && list.parentNode !== home.parent) {
        if (home.next && home.next.parentNode === home.parent) {
          home.parent.insertBefore(list, home.next);
        } else {
          home.parent.appendChild(list);
        }
      }
    }
    function approvefyRepositionOpenDropdowns() {
      document.querySelectorAll('.approvefy-anchored-open.open, .approvefy-dropdown-ported.open').forEach(function(list) {
        var trigger = list._approvefyTrigger;
        if (!trigger || !trigger.isConnected) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        var rect = trigger.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          approvefyCloseAnchoredPanel(list);
          return;
        }
        approvefyPositionAnchoredPanel(list, trigger, list._approvefyOpts || {});
      });
    }
    /** Back-compat aliases used by select/country dropdowns. */
    function approvefyPortDropdown(list, trigger, opts) {
      approvefyOpenAnchoredPanel(list, trigger, opts);
    }
    function approvefyUnportDropdown(list) {
      approvefyCloseAnchoredPanel(list);
    }

