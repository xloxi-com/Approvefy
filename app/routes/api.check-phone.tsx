import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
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
    const { admin, session } = await authenticate.public.appProxy(request);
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

    const taken = await checkPhoneExists(session.shop, phone, admin);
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
