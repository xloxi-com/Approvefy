import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { shopHasActiveAppSubscription } from "../lib/app-subscription.server";
import { checkPhoneExists } from "../models/approval.server";
import { normalizeRegistrationPhone } from "../lib/registration-phone";
import { checkRateLimit, extractClientIp, sanitizeErrorForLog } from "../lib/security.server";

const CHECK_PHONE_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "private, no-store, max-age=0",
} as const;

/**
 * GET /api/check-phone?shop=xxx&phone=yyy
 * Used by registration form to show "already registered" at the phone field.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  try {
    const { admin, session } = await authenticate.public.appProxy(request);
    if (!admin || !session?.shop) {
      return new Response(
        JSON.stringify({ taken: false, error: "Unauthorized" }),
        {
          status: 200,
          headers: CHECK_PHONE_HEADERS,
        }
      );
    }

    const rate = checkRateLimit(`check-phone:${session.shop}:${extractClientIp(request)}`, 30, 60_000);
    if (!rate.allowed) {
      return new Response(JSON.stringify({ taken: false, error: "Too many requests" }), {
        status: 429,
        headers: {
          ...CHECK_PHONE_HEADERS,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      });
    }

    if (!(await shopHasActiveAppSubscription(admin, session.shop))) {
      return new Response(JSON.stringify({ taken: false, subscriptionRequired: true }), {
        status: 403,
        headers: CHECK_PHONE_HEADERS,
      });
    }

    const url = new URL(request.url);
    const phone = normalizeRegistrationPhone(url.searchParams.get("phone") || "");
    if (!phone) {
      return new Response(JSON.stringify({ taken: false }), {
        status: 200,
        headers: CHECK_PHONE_HEADERS,
      });
    }

    const taken = await checkPhoneExists(session.shop, phone, admin);
    return new Response(JSON.stringify({ taken }), {
      status: 200,
      headers: CHECK_PHONE_HEADERS,
    });
  } catch (e) {
    console.error("Check phone error:", sanitizeErrorForLog(e));
    return new Response(JSON.stringify({ taken: false }), {
      status: 200,
      headers: CHECK_PHONE_HEADERS,
    });
  }
};
