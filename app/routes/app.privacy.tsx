/**
 * Legacy Privacy & Data Requests path.
 * Merchant UI lives under Settings → Legal. This route redirects GET traffic and
 * keeps DPA / DSAR POST handlers for compatibility (no retention cleanup UI).
 *
 * GDPR webhook handlers remain in webhooks + gdpr-compliance.server.ts.
 */
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import {
  downloadDsarPackageForMerchant,
} from "../lib/gdpr-data-request.server";
import {
  getMerchantDpaAcceptanceStatus,
  recordMerchantDpaAcceptance,
} from "../lib/merchant-agreement.server";

function settingsLegalRedirect(request: Request): string {
  const url = new URL(request.url);
  const params = new URLSearchParams(url.searchParams);
  params.set("section", "legal");
  const qs = params.toString();
  const hash = url.hash && url.hash !== "#" ? url.hash : "#merchant-dpa";
  return qs ? `/app/settings?${qs}${hash}` : `/app/settings?section=legal${hash}`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  throw redirect(settingsLegalRedirect(request));
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim() || "";
  if (!shop) return { ok: false, error: "Unauthorized" };
  const form = await request.formData();
  const intent = String(form.get("intent") || "");

  if (intent === "acceptDpa") {
    const confirmed = form.get("confirmDpa") === "on" || form.get("confirmDpa") === "true";
    if (!confirmed) {
      return { ok: false, intent, error: "Confirm the checkbox to accept the current DPA version." };
    }
    const result = await recordMerchantDpaAcceptance({
      shop,
      actorId: session?.id ?? null,
      metadata: { source: "settings_legal", ui: "explicit_accept" },
    });
    if (!result.ok) {
      return { ok: false, intent, error: result.errorCode || "ACCEPT_FAILED" };
    }
    const dpa = await getMerchantDpaAcceptanceStatus(shop);
    return { ok: true, intent, dpa, alreadyAccepted: result.alreadyAccepted };
  }

  if (intent === "downloadDsar") {
    const deliveryId = String(form.get("deliveryId") || "").trim();
    const result = await downloadDsarPackageForMerchant({
      shop,
      deliveryId,
      actorId: session?.id ?? null,
    });
    if (!result.ok || !result.json) {
      return { ok: false, error: result.errorCode || "DOWNLOAD_FAILED", intent };
    }
    return {
      ok: true,
      intent,
      deliveryId,
      packageJson: result.json,
    };
  }

  // Merchant retention editors and cleanup controls live outside this redirect route.
  return { ok: false, error: "Unknown intent" };
};

/** No standalone page — loader always redirects. */
export default function PrivacyRedirectPage() {
  return null;
}
