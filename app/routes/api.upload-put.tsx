/**
 * Phase 13H.2 — Local transport PUT body for an authorized upload (app proxy).
 * Path: /apps/customer-approval/upload-put → /api/upload-put
 */
import { Buffer } from "node:buffer";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  RequestBodyTooLargeError,
  readRequestBodyWithLimit,
} from "../lib/registration-abuse";
import {
  getLocalStorageRoot,
  isDirectUploadEnabled,
  putLocalAuthorizedUpload,
} from "../lib/upload-intent.server";
import {
  ATTEMPT_TOKEN_HEADER,
  authenticateUploadAppProxy,
  readIntentId,
  uploadJson,
  uploadJsonHeaders,
} from "../lib/upload-proxy-api.server";

async function handleUploadPut(request: Request) {
  if (!isDirectUploadEnabled()) {
    return uploadJson(403, { ok: false, error: "direct_upload_disabled" });
  }
  if (!getLocalStorageRoot()) {
    return uploadJson(503, { ok: false, error: "local_upload_unavailable" });
  }

  const auth = await authenticateUploadAppProxy(request);
  if (!auth.ok) return auth.response;

  const bag: Record<string, unknown> = {};
  const url = new URL(request.url);
  const intentId = readIntentId(request, bag);
  const attemptToken =
    (request.headers.get(ATTEMPT_TOKEN_HEADER) || url.searchParams.get("attemptToken") || "").trim();

  if (!intentId || !attemptToken) {
    return uploadJson(400, { ok: false, error: "invalid_payload" });
  }

  const intent = await prisma.registrationUploadIntent.findFirst({
    where: { id: intentId, shop: auth.shop },
    select: { declaredByteSize: true, formId: true },
  });
  if (!intent) {
    return uploadJson(404, { ok: false, error: "upload_not_found" });
  }

  const maxBytes = Math.max(1, Math.min(intent.declaredByteSize, 25 * 1024 * 1024));
  let bodyBytes: Uint8Array;
  try {
    bodyBytes = await readRequestBodyWithLimit(request, maxBytes);
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) {
      return uploadJson(413, { ok: false, error: err.message || "payload_too_large" });
    }
    throw err;
  }

  const result = await putLocalAuthorizedUpload({
    shop: auth.shop,
    intentId,
    attemptToken,
    body: Buffer.from(bodyBytes),
  });

  if (!result.ok) {
    return uploadJson(result.status, { ok: false, error: result.error });
  }

  return uploadJson(200, { ok: true, byteSize: result.byteSize });
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...uploadJsonHeaders,
        Allow: "POST, PUT, OPTIONS",
      },
    });
  }
  if (request.method === "PUT") {
    try {
      return await handleUploadPut(request);
    } catch (err) {
      console.warn(
        "[api.upload-put] error:",
        err instanceof Error ? err.message : "error",
      );
      return uploadJson(503, { ok: false, error: "unavailable" });
    }
  }
  return uploadJson(405, { ok: false, error: "method_not_allowed" });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...uploadJsonHeaders,
        Allow: "POST, PUT, OPTIONS",
      },
    });
  }
  if (request.method !== "POST" && request.method !== "PUT") {
    return uploadJson(405, { ok: false, error: "method_not_allowed" });
  }

  try {
    return await handleUploadPut(request);
  } catch (err) {
    console.warn(
      "[api.upload-put] error:",
      err instanceof Error ? err.message : "error",
    );
    return uploadJson(503, { ok: false, error: "unavailable" });
  }
};