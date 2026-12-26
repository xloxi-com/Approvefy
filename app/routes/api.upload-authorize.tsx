/**
 * Phase 13H.2 — Authorize a direct storefront file upload (app proxy).
 * Path: /apps/customer-approval/upload-authorize → /api/upload-authorize
 */
import type { ActionFunctionArgs } from "react-router";
import { getMerchantPlanForShop } from "../lib/merchant-plan.server";
import { planAllowsFileUpload } from "../lib/plan-limits.server";
import {
  authorizeDirectUpload,
  isDirectUploadEnabled,
  maybeLazyCleanupUploads,
} from "../lib/upload-intent.server";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import { resolveAppProxyBaseFromRequest } from "../lib/app-proxy-path.server";
import {
  authenticateUploadAppProxy,
  loadFormConfigForUpload,
  matchFileUploadField,
  parseUploadJsonBody,
  readAttemptToken,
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
    const fieldKey = String(parsed.data.fieldKey ?? "").trim();
    const declaredMimeType = String(parsed.data.declaredMimeType ?? "").trim();
    const originalFilename = String(parsed.data.originalFilename ?? "").trim();
    const declaredByteSize = Math.floor(Number(parsed.data.declaredByteSize) || 0);
    const attemptToken = readAttemptToken(request, parsed.data);

    if (!formId || !fieldKey || !declaredMimeType || !originalFilename || !attemptToken) {
      return uploadJson(400, { ok: false, error: "invalid_payload" });
    }

    const formRow = await loadFormConfigForUpload(auth.shop, formId);
    if (!formRow) {
      return uploadJson(404, { ok: false, error: "form_not_found" });
    }

    const matched = matchFileUploadField(
      Array.isArray(formRow.fields) ? formRow.fields : [],
      formRow.formType,
      fieldKey,
    );
    if (!matched) {
      return uploadJson(400, { ok: false, error: "invalid_file_field" });
    }

    const merchantPlan = await getMerchantPlanForShop(auth.shop);
    if (!planAllowsFileUpload(merchantPlan)) {
      return uploadJson(403, {
        ok: false,
        error: "plan_limit_reached",
        message:
          "File uploads require the Premium plan. Remove file fields from your form or upgrade under Pricing.",
      });
    }

    scheduleBackgroundTask(maybeLazyCleanupUploads(auth.shop));

    const result = await authorizeDirectUpload({
      shop: auth.shop,
      formId,
      fieldKey: matched.stableFieldKey,
      declaredMimeType,
      declaredByteSize,
      originalFilename,
      attemptToken,
      merchantPlan,
      fieldMaxBytes: matched.fieldMaxBytes,
      fieldEnabled: matched.fieldEnabled,
      appProxyBase: resolveAppProxyBaseFromRequest(request),
    });

    if (!result.ok) {
      return uploadJson(result.status, { ok: false, error: result.error });
    }

    return uploadJson(200, {
      ok: true,
      intentId: result.intentId,
      transport: result.transport,
      uploadPath: result.uploadPath,
      signedUrl: result.signedUrl,
      token: result.token,
      path: result.path,
      expiresAt: result.expiresAt,
      tokenValidUntil: result.tokenValidUntil,
      declaredByteSize: result.declaredByteSize,
    });
  } catch (err) {
    console.warn(
      "[api.upload-authorize] error:",
      err instanceof Error ? err.message : "error",
    );
    return uploadJson(503, { ok: false, error: "unavailable" });
  }
};