import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { appProxyRejection } from "../lib/app-proxy-rejection";
import { shopHasActiveAppSubscription } from "../lib/app-subscription.server";
import { checkPhoneExists } from "../models/approval.server";
import { normalizeRegistrationPhone } from "../lib/registration-phone";
import { checkPhoneRateLimits } from "../lib/rate-limit-durable.server";

/**
 * GET /api/check-phone?phone=yyy (via authenticated Shopify App Proxy)
 * Used by registration form to show "already registered" at the phone field.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const noCacheHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-cache, no-store, must-revalidate",
    "CDN-Cache-Control": "no-store",
    "Vercel-CDN-Cache-Control": "no-store",
  };
  try {
    const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
      const rejected = appProxyRejection(error, { taken: false, error: "Unauthorized" }, noCacheHeaders);
      if (rejected) return rejected;
      throw error;
    });
    if (auth instanceof Response) return auth;
    const { admin, session } = auth;
    if (!admin || !session?.shop) {
      return new Response(
        JSON.stringify({ taken: false, error: "Unauthorized" }),
        {
          status: 401,
          headers: noCacheHeaders,
        }
      );
    }

    const url = new URL(request.url);
    const phone = normalizeRegistrationPhone(url.searchParams.get("phone") || "");

    const rate = await checkPhoneRateLimits({
      shop: session.shop,
      phoneNormalized: phone,
    });
    if (!rate.allowed) {
      const status = rate.reason === "unavailable" ? 503 : 429;
      return new Response(
        JSON.stringify({
          taken: false,
          error: status === 503 ? "Temporarily unavailable" : "Too many requests",
        }),
        {
          status,
          headers: {
            ...noCacheHeaders,
            "Retry-After": String(rate.retryAfterSeconds || 30),
          },
        }
      );
    }

    if (!(await shopHasActiveAppSubscription(admin, session.shop))) {
      return new Response(JSON.stringify({ taken: false, subscriptionRequired: true }), {
        status: 403,
        headers: noCacheHeaders,
      });
    }

    if (!phone) {
      return new Response(JSON.stringify({ taken: false }), {
        status: 200,
        headers: noCacheHeaders,
      });
    }

    // Identity comes only from the signed App Proxy customer id — never from client fields.
    const signedLoggedInCustomerId = (url.searchParams.get("logged_in_customer_id") || "").trim();
    const owningCustomerGid = /^\d{1,20}$/.test(signedLoggedInCustomerId)
      ? `gid://shopify/Customer/${signedLoggedInCustomerId}`
      : null;

    const taken = await checkPhoneExists(session.shop, phone, admin, {
      owningCustomerGid,
    });
    return new Response(JSON.stringify({ taken }), {
      status: 200,
      headers: noCacheHeaders,
    });
  } catch {
    return new Response(JSON.stringify({ taken: false }), {
      status: 200,
      headers: noCacheHeaders,
    });
  }
};
