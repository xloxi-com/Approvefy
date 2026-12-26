import { useEffect, useState } from "react";

import { needsEmbeddedSessionRecovery, shopifyBoundaryHtml } from "../lib/route-error";
import {
  EMBED_RECOVERY_STORAGE_KEY,
  buildEmbeddedReloadUrl,
  readShopifyBridgeHost,
  readStoredEmbedHost,
  shouldAttemptEmbeddedRecovery,
} from "../lib/shopify-embed-navigation";

function readShopifyBridgeShop(): string {
  try {
    const shop = (window as Window & { shopify?: { config?: { shop?: string } } }).shopify?.config
      ?.shop;
    return typeof shop === "string" ? shop.trim() : "";
  } catch {
    return "";
  }
}

/**
 * Renders Shopify auth responses (App Bridge bounce HTML, 401 re-auth) caught by a route.
 * Scripts inside client-rendered HTML never execute, so after hydration or a client
 * navigation the page reloads once through Shopify's bounce flow instead.
 */
export function ShopifyAuthBoundary({ error }: { error: unknown }) {
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);

  useEffect(() => {
    if (!needsEmbeddedSessionRecovery(error)) return;
    const target = buildEmbeddedReloadUrl({
      pathname: window.location.pathname,
      search: window.location.search,
      bridgeShop: readShopifyBridgeShop(),
      bridgeHost: readShopifyBridgeHost(),
      storedHost: readStoredEmbedHost(),
    });
    if (!target) return;
    let previous: string | null = null;
    try {
      previous = sessionStorage.getItem(EMBED_RECOVERY_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    const now = Date.now();
    if (!shouldAttemptEmbeddedRecovery(target, previous, now)) {
      setRecoveryBlocked(true);
      return;
    }
    try {
      sessionStorage.setItem(EMBED_RECOVERY_STORAGE_KEY, JSON.stringify({ target, at: now }));
    } catch {
      /* storage unavailable */
    }
    window.location.replace(target);
  }, [error]);

  if (recoveryBlocked) {
    return <p>Your Shopify session could not be refreshed. Reopen Approvefy from Shopify admin.</p>;
  }
  return <div dangerouslySetInnerHTML={{ __html: shopifyBoundaryHtml(error) }} />;
}
