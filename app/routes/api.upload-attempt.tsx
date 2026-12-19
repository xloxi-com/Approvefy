/**
 * Phase 13H.2 — Mint registration upload attempt token (app proxy).
 * Path: /apps/customer-approval/upload-attempt → /api/upload-attempt
 */
import type { ActionFunctionArgs } from "react-router";
import {
  isDirectUploadEnabled,
  mintRegistrationAttemptToken,
} from "../lib/upload-intent.server";
import {
  authenticateUploadAppProxy,
  loadFormConfigForUpload,
  parseUploadJsonBody,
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

    const formId = String(parsed.data.formId ?? "").trim();
    if (!formId) {
      return uploadJson(400, { ok: false, error: "form_id_required" });
    }

    const formRow = await loadFormConfigForUpload(auth.shop, formId);
    if (!formRow) {
      return uploadJson(404, { ok: false, error: "form_not_found" });
    }

    const { token, expiresAt } = mintRegistrationAttemptToken({
      shop: auth.shop,
      formId,
    });

    return uploadJson(200, {
      ok: true,
      attemptToken: token,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    console.warn(
      "[api.upload-attempt] error:",
      err instanceof Error ? err.message : "error",
    );
    return uploadJson(503, { ok: false, error: "unavailable" });
  }
};