/**
 * Phase 13H.2 — Cancel an outstanding upload intent (app proxy).
 * Path: /apps/customer-approval/upload-cancel → /api/upload-cancel
 */
import type { ActionFunctionArgs } from "react-router";
import { cancelDirectUpload, isDirectUploadEnabled } from "../lib/upload-intent.server";
import {
  authenticateUploadAppProxy,
  parseUploadJsonBody,
  readAttemptToken,
  readIntentId,
  uploadJson,
  uploadLoaderMethodNotAllowed,
} from "../lib/upload-proxy-api.server";

export const loader = uploadLoaderMethodNotAllowed("POST, OPTIONS");

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return uploadJson(405, { ok: false, error: "method_not_allowed" });
  }

  if (!isDirectUploadEnabled()) {
    return uploadJson(403, { ok: false, error: "direct_upload_disabled" });
  }

  try {
    const auth = await authenticateUploadAppProxy(request);
    if (!auth.ok) return auth.response;

    const parsed = await parseUploadJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const intentId = readIntentId(request, parsed.data);
    const attemptToken = readAttemptToken(request, parsed.data);
    if (!intentId || !attemptToken) {
      return uploadJson(400, { ok: false, error: "invalid_payload" });
    }

    const result = await cancelDirectUpload({
      shop: auth.shop,
      intentId,
      attemptToken,
    });

    if (!result.ok) {
      return uploadJson(result.status, { ok: false, error: result.error });
    }

    return uploadJson(200, { ok: true });
  } catch (err) {
    console.warn(
      "[api.upload-cancel] error:",
      err instanceof Error ? err.message : "error",
    );
    return uploadJson(503, { ok: false, error: "unavailable" });
  }
};