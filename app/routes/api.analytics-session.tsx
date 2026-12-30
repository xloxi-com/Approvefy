/**
 * Phase 13F.2 — App Proxy ingest for consented form_view / form_start.
 * Path: /apps/customer-approval/analytics-session → /api/analytics-session
 */
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { appProxyAuthFailure } from "../lib/app-proxy-rejection";
import { assertContentLengthAllowed } from "../lib/registration-abuse";
import {
  ANALYTICS_INGEST_MAX_BODY_BYTES,
  ingestAnalyticsEvent,
  isAnalyticsCollectionEnabled,
  isAnalyticsEventType,
} from "../lib/registration-analytics-session.server";

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-store",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export const loader = async (_args: LoaderFunctionArgs) => {
  return json(405, { ok: false, error: "method_not_allowed" });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return json(405, { ok: false, error: "method_not_allowed" });
  }

  // Soft-disable: acknowledge without writing when collection flag is off.
  if (!isAnalyticsCollectionEnabled()) {
    return json(200, { ok: true, collected: false });
  }

  try {
    const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
      const rejected = appProxyAuthFailure(
        error,
        {
          unauthorized: { ok: false, error: "unauthorized" },
          unavailable: { ok: false, error: "unavailable" },
        },
        JSON_HEADERS,
      );
      if (rejected) return rejected;
      throw error;
    });
    if (auth instanceof Response) return auth;
    const { session } = auth;
    const shop = session?.shop ? String(session.shop).trim() : "";
    if (!shop) {
      return json(401, { ok: false, error: "unauthorized" });
    }

    const bodyGate = assertContentLengthAllowed(
      request.headers.get("content-length"),
      ANALYTICS_INGEST_MAX_BODY_BYTES,
    );
    if (!bodyGate.ok) {
      return json(413, { ok: false, error: "payload_too_large" });
    }

    const rawText = await request.text();
    if (rawText.length > ANALYTICS_INGEST_MAX_BODY_BYTES) {
      return json(413, { ok: false, error: "payload_too_large" });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return json(400, { ok: false, error: "invalid_json" });
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return json(400, { ok: false, error: "invalid_payload" });
    }

    const obj = payload as Record<string, unknown>;
    // Reject arbitrary metadata / client-supplied shop.
    const allowedKeys = new Set(["formId", "event", "sessionKey", "clientTs"]);
    for (const key of Object.keys(obj)) {
      if (!allowedKeys.has(key)) {
        return json(400, { ok: false, error: "invalid_payload" });
      }
    }
    if (Object.prototype.hasOwnProperty.call(obj, "shop")) {
      return json(400, { ok: false, error: "invalid_payload" });
    }

    const event = obj.event;
    if (!isAnalyticsEventType(event)) {
      return json(400, { ok: false, error: "unsupported_event" });
    }

    const result = await ingestAnalyticsEvent({
      shop,
      formId: String(obj.formId ?? ""),
      event,
      sessionKey: String(obj.sessionKey ?? ""),
      clientTs:
        obj.clientTs == null || obj.clientTs === ""
          ? null
          : Number(obj.clientTs),
    });

    if (!result.ok) {
      if (result.error === "collection_disabled") {
        return json(200, { ok: true, collected: false });
      }
      if (result.error === "rate_limited") {
        return json(429, { ok: false, error: "rate_limited" });
      }
      if (result.error === "form_not_found") {
        return json(404, { ok: false, error: "form_not_found" });
      }
      if (result.error === "unavailable") {
        return json(503, { ok: false, error: "unavailable" });
      }
      return json(result.status || 400, { ok: false, error: result.error });
    }

    return json(200, { ok: true, deduped: result.deduped });
  } catch (err) {
    console.warn(
      "[api.analytics-session] error:",
      err instanceof Error ? err.message : "error",
    );
    // Soft-fail: never surface stack; registration path is independent.
    return json(200, { ok: true, collected: false });
  }
};
