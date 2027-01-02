/**
 * Shared helpers for Phase 13H.2 app-proxy upload routes.
 */

import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { appProxyAuthFailure } from "./app-proxy-rejection";
import { resolveStorefrontBillingAccess } from "./app-subscription.server";
import {
  assertContentLengthAllowed,
  readRequestBodyWithLimit,
} from "./registration-abuse";
import { getCachedFormConfig } from "./cached-settings.server";
import { filterFieldsForFormType } from "./default-form-config";
import { normalizeFieldTypeKey, resolveFieldKey } from "./conditional-logic";
import { resolveSubmitNameForRegistrationField } from "./registration-validation";
import { MAX_UPLOAD_BYTES } from "./security.server";

export const UPLOAD_API_MAX_JSON_BYTES = 32 * 1024;
export const ATTEMPT_TOKEN_HEADER = "X-Approvefy-Attempt-Token";
export const UPLOAD_INTENT_ID_HEADER = "X-Approvefy-Upload-Intent-Id";

export const uploadJsonHeaders = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "private, no-store",
} as const;

export function uploadJson(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: uploadJsonHeaders });
}

export function uploadOptionsResponse(allow: string) {
  return new Response(null, {
    status: 204,
    headers: {
      ...uploadJsonHeaders,
      Allow: allow,
    },
  });
}

export function uploadLoaderMethodNotAllowed(allow: string) {
  return ({ request }: LoaderFunctionArgs) => {
    if (request.method === "OPTIONS") {
      return uploadOptionsResponse(allow);
    }
    return uploadJson(405, { ok: false, error: "method_not_allowed" });
  };
}

export async function authenticateUploadAppProxy(request: Request) {
  const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
    const rejected = appProxyAuthFailure(
      error,
      {
        unauthorized: { ok: false, error: "unauthorized" },
        unavailable: { ok: false, error: "unavailable" },
      },
      uploadJsonHeaders,
    );
    if (rejected) {
      if (error instanceof Response && error.status >= 500) {
        console.error("Upload auth error: offline session refresh failed: Response", error.status);
      }
      return rejected;
    }
    throw error;
  });
  if (auth instanceof Response) {
    return { ok: false as const, response: auth };
  }
  const { admin, session } = auth;
  const shop = session?.shop ? String(session.shop).trim() : "";
  if (!admin) {
    return {
      ok: false as const,
      response: uploadJson(403, { ok: false, error: "app_not_installed" }),
    };
  }
  if (!shop) {
    return {
      ok: false as const,
      response: uploadJson(403, { ok: false, error: "unauthorized" }),
    };
  }
  const billingAccess = await resolveStorefrontBillingAccess(admin, shop);
  if (billingAccess !== "active") {
    const unverified = billingAccess === "unverified";
    return {
      ok: false as const,
      response: uploadJson(unverified ? 503 : 403, {
        ok: false,
        error: unverified ? "billing_lookup_failed" : "subscription_required",
        message: unverified
          ? "Upload is unavailable because the subscription could not be verified."
          : "Choose a subscription plan in Approvefy admin (Pricing) before uploading files.",
      }),
    };
  }
  return { ok: true as const, admin, shop };
}

export function readAttemptToken(
  request: Request,
  bag: Record<string, unknown>,
): string {
  const header = request.headers.get(ATTEMPT_TOKEN_HEADER);
  if (header && header.trim()) return header.trim();
  const body = bag.attemptToken;
  return typeof body === "string" ? body.trim() : "";
}

export function readIntentId(
  request: Request,
  bag: Record<string, unknown>,
): string {
  const header = request.headers.get(UPLOAD_INTENT_ID_HEADER);
  if (header && header.trim()) return header.trim();
  const fromBody = bag.intentId;
  if (typeof fromBody === "string" && fromBody.trim()) return fromBody.trim();
  const url = new URL(request.url);
  return (url.searchParams.get("intentId") || "").trim();
}

export async function parseUploadJsonBody(
  request: Request,
  maxBytes = UPLOAD_API_MAX_JSON_BYTES,
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  const bodyGate = assertContentLengthAllowed(request.headers.get("content-length"), maxBytes);
  if (!bodyGate.ok) {
    return { ok: false, response: uploadJson(bodyGate.status, { ok: false, error: "payload_too_large" }) };
  }

  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const rawText = await request.text();
    if (rawText.length > maxBytes) {
      return { ok: false, response: uploadJson(413, { ok: false, error: "payload_too_large" }) };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return { ok: false, response: uploadJson(400, { ok: false, error: "invalid_json" }) };
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, response: uploadJson(400, { ok: false, error: "invalid_payload" }) };
    }
    return { ok: true, data: payload as Record<string, unknown> };
  }

  if (
    ct.includes("multipart/form-data") ||
    ct.includes("application/x-www-form-urlencoded")
  ) {
    const bytes = await readRequestBodyWithLimit(request, maxBytes);
    const headers = new Headers();
    if (request.headers.get("content-type")) {
      headers.set("content-type", request.headers.get("content-type")!);
    }
    const ab = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(ab).set(bytes);
    const rebuilt = new Request(request.url, { method: "POST", headers, body: ab });
    const formData = await rebuilt.formData();
    const data: Record<string, unknown> = {};
    for (const [key, value] of formData.entries()) {
      if (typeof value === "string") data[key] = value;
    }
    return { ok: true, data };
  }

  return { ok: false, response: uploadJson(415, { ok: false, error: "unsupported_media_type" }) };
}

export type MatchedFileUploadField = {
  stableFieldKey: string;
  fieldMaxBytes: number;
  fieldEnabled: boolean;
};

export function matchFileUploadField(
  fields: unknown[],
  formType: string,
  clientFieldKey: string,
): MatchedFileUploadField | null {
  const want = String(clientFieldKey || "").trim();
  if (!want) return null;
  const list = filterFieldsForFormType(Array.isArray(fields) ? fields : [], formType);
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== "object") continue;
    const field = raw as Record<string, unknown>;
    if (normalizeFieldTypeKey(String(field.type || "")) !== "file_upload") continue;

    const meta = {
      type: String(field.type || ""),
      sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
      translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
      label: typeof field.label === "string" ? field.label : null,
    };
    const stableFieldKey = resolveFieldKey(meta);
    const submitName = resolveSubmitNameForRegistrationField(field, i);
    const translationKey = String(field.translationKey || "").trim();
    const sortKey = String(field.sortKey || "").trim();

    const aliases = new Set(
      [stableFieldKey, submitName, translationKey, sortKey].filter(Boolean),
    );
    if (!aliases.has(want)) continue;

    let fieldMaxBytes = MAX_UPLOAD_BYTES;
    const rawMb = field.maxFileSizeMb;
    if (typeof rawMb === "number" && Number.isFinite(rawMb) && rawMb > 0) {
      fieldMaxBytes = Math.min(MAX_UPLOAD_BYTES, Math.floor(rawMb * 1024 * 1024));
    }

    return {
      stableFieldKey,
      fieldMaxBytes,
      fieldEnabled: field.enabled !== false,
    };
  }
  return null;
}

export async function loadFormConfigForUpload(shop: string, formId: string) {
  const trimmed = String(formId || "").trim();
  if (!trimmed) return null;
  const row = await getCachedFormConfig(shop, { formId: trimmed });
  if (!row || !row.enabled) return null;
  return row;
}