import {
  checkoutGuardPayloadFromSettings,
  type CheckoutGuardMetafieldValue,
} from "./checkout-guard-metafield.server";
import { putThemeAssetViaRest } from "./theme-rest-asset.server";
import { liquidStringExpression, serializeJsonForLiquidInlineScript } from "./theme-liquid-serialize.server";
import {
  getMainThemeId,
  readThemeFile,
  upsertThemeFileByFilename,
} from "./theme-registration-template.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

const SNIPPET_FILE = "snippets/approvefy-checkout-guard.liquid";
const LAYOUT_FILES = ["layout/theme.liquid", "layout/password.liquid"] as const;

const MARKER_BEGIN = "{% comment %}approvefy-checkout-guard-begin{% endcomment %}";
const MARKER_END = "{% comment %}approvefy-checkout-guard-end{% endcomment %}";
const RENDER_TAG = "{% render 'approvefy-checkout-guard' %}";

const INCLUDE_BLOCK = `${MARKER_BEGIN}\n${RENDER_TAG}\n${MARKER_END}\n`;

const STRIP_BLOCK_RE =
  /{%\s*comment\s*%}\s*approvefy-checkout-guard-begin\s*{%\s*endcomment\s*%}[\s\S]*?{%\s*comment\s*%}\s*approvefy-checkout-guard-end\s*{%\s*endcomment\s*%}\s*/gi;
const STRIP_RENDER_RE = /{%\s*render\s+['"]approvefy-checkout-guard['"]\s*%}\s*/gi;

function stripCheckoutGuardInclude(liquid: string): string {
  return liquid.replace(STRIP_BLOCK_RE, "").replace(STRIP_RENDER_RE, "");
}

function ensureCheckoutGuardInclude(liquid: string): string {
  const stripped = stripCheckoutGuardInclude(liquid);
  if (/\{\{-?\s*content_for_header\s*-?\}\}/.test(stripped)) {
    return stripped.replace(/(\{\{-?\s*content_for_header\s*-?\}\})/, `$1\n${INCLUDE_BLOCK}`);
  }
  if (/<\/head>/i.test(stripped)) {
    return stripped.replace(/<\/head>/i, `${INCLUDE_BLOCK}</head>`);
  }
  return `${INCLUDE_BLOCK}${stripped}`;
}

export function enabledSnippet(payload: CheckoutGuardMetafieldValue): string {
  const json = serializeJsonForLiquidInlineScript(payload);
  const approvedTag = liquidStringExpression(payload.approvedTag || "status:approved");
  return `{% comment %}Approvefy checkout / Buy it now guard. Follows shop.metafields.approvefy.checkout_guard.{% endcomment %}
{% liquid
  assign approvefy_guard = shop.metafields.approvefy.checkout_guard.value
  assign approvefy_redirect_guests = false
  assign approvefy_block_logged_in = false
  assign approvefy_approved_tag = ${approvedTag}
  if approvefy_guard != blank
    if approvefy_guard.redirectGuestsFromCheckout == true or approvefy_guard.redirectGuestsFromCheckout == 'true'
      assign approvefy_redirect_guests = true
    endif
    if approvefy_guard.blockLoggedInWithoutApprovedTag == true or approvefy_guard.blockLoggedInWithoutApprovedTag == 'true'
      assign approvefy_block_logged_in = true
    endif
    if approvefy_guard.approvedTag != blank
      assign approvefy_approved_tag = approvefy_guard.approvedTag
    endif
  endif
  assign approvefy_inject_guard = false
  if customer == blank and approvefy_redirect_guests
    assign approvefy_inject_guard = true
  endif
  assign approvefy_has_approved = false
  if customer and approvefy_approved_tag != blank
    assign approvefy_approved_parts = approvefy_approved_tag | downcase | split: ','
    for tag in customer.tags
      assign approvefy_tag_norm = tag | strip | downcase
      for part in approvefy_approved_parts
        assign approvefy_part_norm = part | strip
        if approvefy_part_norm != blank and approvefy_tag_norm == approvefy_part_norm
          assign approvefy_has_approved = true
        endif
      endfor
    endfor
  endif
  if customer and approvefy_block_logged_in and approvefy_has_approved == false
    assign approvefy_inject_guard = true
  endif
%}
{% if approvefy_inject_guard %}
<style id="approvefy-bin-guard-style">
[data-shopify="payment-button"],
.shopify-payment-button,
shopify-accelerated-checkout,
shopify-buy-it-now-button,
shopify-accelerated-checkout-button {
  position: relative !important;
}
.approvefy-bin-guard-cover {
  position: absolute;
  inset: 0;
  z-index: 2147483000;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}
</style>
<script>
(function () {
  try { if (window.Shopify && window.Shopify.designMode) return; } catch (eDm) {}
  window.__APPROVEFY_CHECKOUT_GUARD__ = ${json};
  window.__APPROVEFY_CHECKOUT_GUARD_INJECTED__ = true;
  if (window.__approvefyEarlyCheckoutGuard) return;
  window.__approvefyEarlyCheckoutGuard = true;
  var g = window.__APPROVEFY_CHECKOUT_GUARD__ || {};
  var dest = String(g.guestCheckoutRedirectUrl || '/pages/customer-registration').trim();
  var message = String(g.loggedInCheckoutBlockedMessage || '').trim() ||
    'Please complete the registration form after your order.';
  var PAYMENT_BUTTON_HOSTS =
    '[data-shopify="payment-button"], .shopify-payment-button, shopify-accelerated-checkout, shopify-buy-it-now-button, shopify-accelerated-checkout-button';
  var BIN = PAYMENT_BUTTON_HOSTS +
    ', .shopify-payment-button__button, .dynamic-checkout__content, .additional-checkout-buttons';
  var BIN_TAGS = {
    'SHOPIFY-ACCELERATED-CHECKOUT': 1,
    'SHOPIFY-ACCELERATED-CHECKOUT-BUTTON': 1,
    'SHOPIFY-BUY-IT-NOW-BUTTON': 1,
    'SHOPIFY-ACCELERATED-CHECKOUT-CART': 1
  };
  function looksCheckout(href) {
    try {
      var u = new URL(href, window.location.origin);
      var p = (u.pathname || '').toLowerCase();
      if (p.indexOf('/checkout') !== -1 || p.indexOf('/checkouts/') !== -1) return true;
      if (u.searchParams.get('checkout')) return true;
    } catch (e) {}
    return false;
  }
  function isCheckoutEvent(e) {
    var path = e.composedPath ? e.composedPath() : [];
    var i, n, href;
    if (!path.length) {
      n = e.target;
      while (n) { path.push(n); n = n.parentNode || (n.host && n.host); }
    }
    for (i = 0; i < path.length; i++) {
      n = path[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.classList && n.classList.contains('approvefy-bin-guard-cover')) return true;
      if (n.nodeName && BIN_TAGS[n.nodeName]) return true;
      if (n.closest && n.closest(BIN)) return true;
      if (n.nodeName === 'A' && n.href && looksCheckout(n.getAttribute('href') || n.href)) return true;
      if ((n.nodeName === 'BUTTON' || n.nodeName === 'INPUT') && n.getAttribute && n.getAttribute('name') === 'checkout') return true;
      if (n.nodeName === 'FORM') {
        href = n.getAttribute('action') || n.action || '';
        if (looksCheckout(href) || (n.querySelector && n.querySelector('[name="checkout"]'))) return true;
      }
    }
    return false;
  }
  function go() {
    if (!dest) return;
    var trimmed = String(dest).trim();
    if (!trimmed || trimmed.indexOf('//') === 0 || trimmed.indexOf('/\\\\') === 0) return;
    if (trimmed.indexOf('http://') === 0 || trimmed.indexOf('https://') === 0) {
      try {
        var parsedDest = new URL(trimmed);
        if (parsedDest.protocol === 'https:' || parsedDest.protocol === 'http:') {
          window.location.href = parsedDest.href;
        }
      } catch (_err) {}
      return;
    }
    if (trimmed.indexOf(':') !== -1 && trimmed.indexOf('/') !== 0) return;
    window.location.href = trimmed.indexOf('/') === 0 ? trimmed : '/' + trimmed;
  }
  function showModal() {
    if (typeof window.__approvefyHandleCheckoutIntercept === 'function') {
      window.__approvefyHandleCheckoutIntercept();
      return;
    }
    window.__approvefyPendingCheckoutIntercept = true;
    if (document.getElementById('approvefy-checkout-block-modal')) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', showModal, { once: true });
      return;
    }
    var overlay = document.createElement('div');
    overlay.id = 'approvefy-checkout-block-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(15,23,42,.55)';
    var panel = document.createElement('div');
    panel.style.cssText = 'width:100%;max-width:420px;padding:28px 24px 24px;background:#fff;border-radius:16px;font-family:system-ui,sans-serif';
    var msg = document.createElement('p');
    msg.style.cssText = 'margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;white-space:pre-wrap';
    msg.textContent = message;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Continue';
    btn.style.cssText = 'min-height:44px;padding:0 22px;border:none;border-radius:999px;background:#22c55e;font-weight:600;cursor:pointer';
    btn.addEventListener('click', function () { overlay.remove(); go(); });
    panel.appendChild(msg);
    panel.appendChild(btn);
    overlay.appendChild(panel);
    overlay.addEventListener('click', function (ev) { if (ev.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
  }
  function block(e) {
    if (window.__approvefyCheckoutGuardAllowNative) return;
    if (window.__approvefyCheckoutGuardDisabled) return;
    if (window.__approvefyBypassGuestCheckoutGuard) return;
    if (!isCheckoutEvent(e)) return;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    e.stopPropagation();
    if (e.type === 'click' || e.type === 'submit' || e.type === 'pointerup') showModal();
  }
  function makeCover() {
    var cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'approvefy-bin-guard-cover';
    cover.setAttribute('aria-label', 'Buy it now');
    cover.addEventListener('pointerdown', block, true);
    cover.addEventListener('click', block, true);
    return cover;
  }
  function coverPaymentButtons() {
    var hosts = document.querySelectorAll(PAYMENT_BUTTON_HOSTS);
    var i, host, box;
    for (i = 0; i < hosts.length; i++) {
      host = hosts[i];
      if (!host || host.nodeType !== 1) continue;
      box = host.closest ? host.closest('[data-shopify="payment-button"], .shopify-payment-button') : null;
      if (box) {
        if (box.querySelector && box.querySelector('.approvefy-bin-guard-cover')) continue;
        try { box.appendChild(makeCover()); } catch (e1) {}
        continue;
      }
      var parent = host.parentNode;
      if (!parent) continue;
      if (host.nextElementSibling && host.nextElementSibling.classList &&
          host.nextElementSibling.classList.contains('approvefy-bin-guard-cover')) continue;
      var cover = makeCover();
      cover.style.position = 'absolute';
      cover.style.top = host.offsetTop + 'px';
      cover.style.left = host.offsetLeft + 'px';
      cover.style.width = (host.offsetWidth || 0) + 'px';
      cover.style.height = (host.offsetHeight || 0) + 'px';
      try {
        if (window.getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      } catch (e2) { parent.style.position = 'relative'; }
      if (host.nextSibling) parent.insertBefore(cover, host.nextSibling);
      else parent.appendChild(cover);
    }
  }
  document.addEventListener('pointerdown', block, true);
  document.addEventListener('click', block, true);
  document.addEventListener('submit', block, true);
  coverPaymentButtons();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', coverPaymentButtons);
  }
  if (typeof MutationObserver === 'function') {
    new MutationObserver(coverPaymentButtons).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
</script>
{% endif %}
`;
}

async function writeThemeAsset(
  admin: AdminGraphqlClient,
  themeId: string,
  filename: string,
  body: string,
  opts?: { shop?: string; accessToken?: string },
): Promise<boolean> {
  const upsert = await upsertThemeFileByFilename(admin, themeId, filename, body, {
    skipJobWait: true,
  });
  if (upsert.ok) return true;
  const shop = opts?.shop?.trim();
  const token = opts?.accessToken?.trim();
  if (!shop || !token) return false;
  const rest = await putThemeAssetViaRest(shop, token, themeId, filename, body);
  return rest.ok;
}

/**
 * Enable: write snippets/approvefy-checkout-guard.liquid and include it in theme layouts.
 * Disable: remove the include and leave an empty snippet so Buy it now is not blocked.
 */
export async function syncCheckoutGuardThemeFiles(
  admin: AdminGraphqlClient,
  customerApprovalSettings: unknown,
  opts?: { shop?: string; accessToken?: string },
): Promise<void> {
  const payload = checkoutGuardPayloadFromSettings(customerApprovalSettings);
  const enabled =
    payload.redirectGuestsFromCheckout === true || payload.blockLoggedInWithoutApprovedTag === true;

  const themeId = await getMainThemeId(admin);
  if (!themeId) {
    console.warn("[CheckoutGuardTheme] main theme id missing");
    return;
  }

  const snippetOk = await writeThemeAsset(
    admin,
    themeId,
    SNIPPET_FILE,
    enabledSnippet(payload),
    opts,
  );
  if (!snippetOk) {
    console.warn("[CheckoutGuardTheme] snippet write failed");
  }

  for (const filename of LAYOUT_FILES) {
    const raw = await readThemeFile(admin, themeId, filename);
    if (!raw) continue;
    const next = enabled ? ensureCheckoutGuardInclude(raw) : stripCheckoutGuardInclude(raw);
    if (next === raw) continue;
    const ok = await writeThemeAsset(admin, themeId, filename, next, opts);
    if (!ok) {
      console.warn("[CheckoutGuardTheme] layout write failed:", filename);
    }
  }
}
