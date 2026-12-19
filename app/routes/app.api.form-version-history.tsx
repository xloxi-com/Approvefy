/**
 * Authenticated admin-only Form Version History API.
 * list | get | compare | restorePreview — never mutates FormConfig or publishes storefront.
 */
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import {
  enforceFormPlanLimitsForShop,
  isFormIdAllowedForPlan,
} from "../lib/enforce-plan-limits.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import {
  compareFormConfigRevisions,
  getFormConfigRevision,
  listFormConfigRevisions,
} from "../lib/form-config-revision.server";
import { runFormHealthCheck } from "../lib/form-health-check";
import { getRegistrationAfterSubmitSettings } from "../lib/customer-approval-settings.server";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { sanitizeFormFieldsJsonForPlan } from "../lib/merchant-plan";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const loader = async () => json({ error: "Method not allowed" }, 405);

async function assertFormAccess(
  shop: string,
  formId: string,
  merchantPlan: string,
  allowedFormId: string | null,
) {
  if (allowedFormId && !isFormIdAllowedForPlan(merchantPlan as never, formId, allowedFormId)) {
    return { ok: false as const, status: 403, error: "This form is locked on Basic." };
  }
  const owned = await prisma.formConfig.findFirst({
    where: { id: formId, shop },
    select: { id: true },
  });
  if (!owned) return { ok: false as const, status: 404, error: "Form not found." };
  return { ok: true as const };
}

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return json({ error: "Expected application/json body." }, 400);
  }

  const rawText = await request.text();
  if (rawText.length > 200_000) return json({ error: "Request body too large." }, 413);

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  // Hard reject mutating / publishing intents — this endpoint is read-only + draft preview.
  if (
    body.persist === true ||
    body.publish === true ||
    body.save === true ||
    body.activate === true ||
    body.setDefault === true
  ) {
    return json({ error: "Invalid version-history request." }, 400);
  }

  const intent = String(body.intent || "").trim();
  const formId = typeof body.formId === "string" ? body.formId.trim() : "";
  if (!formId) return json({ error: "formId is required." }, 400);

  const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
  const allowedFormId = planAllowsMultipleForms(merchantPlan)
    ? null
    : await enforceFormPlanLimitsForShop(shop, merchantPlan);

  const access = await assertFormAccess(shop, formId, merchantPlan, allowedFormId);
  if (!access.ok) return json({ error: access.error }, access.status);

  if (intent === "list") {
    const cursor =
      typeof body.cursor === "number"
        ? body.cursor
        : typeof body.cursor === "string" && body.cursor.trim()
          ? Number(body.cursor)
          : null;
    const limit =
      typeof body.limit === "number"
        ? body.limit
        : typeof body.limit === "string"
          ? Number(body.limit)
          : 10;
    const result = await listFormConfigRevisions({
      shop,
      formId,
      cursor: cursor != null && !Number.isNaN(cursor) ? cursor : null,
      limit,
    });
    if (!result.ok) return json({ error: result.error }, 404);
    return json(result);
  }

  if (intent === "get") {
    const revisionId = typeof body.revisionId === "string" ? body.revisionId.trim() : "";
    if (!revisionId) return json({ error: "revisionId is required." }, 400);
    const result = await getFormConfigRevision({ shop, formId, revisionId });
    if (!result.ok) return json({ error: result.error }, 404);
    return json(result);
  }

  if (intent === "compare") {
    const leftRevisionId =
      typeof body.leftRevisionId === "string" ? body.leftRevisionId.trim() : "";
    const rightRevisionId =
      typeof body.rightRevisionId === "string" ? body.rightRevisionId.trim() : "";
    if (!leftRevisionId || !rightRevisionId) {
      return json({ error: "leftRevisionId and rightRevisionId are required." }, 400);
    }
    const result = await compareFormConfigRevisions({
      shop,
      formId,
      leftRevisionId,
      rightRevisionId,
    });
    if (!result.ok) return json({ error: result.error }, 404);
    return json(result);
  }

  if (intent === "restorePreview") {
    const revisionId = typeof body.revisionId === "string" ? body.revisionId.trim() : "";
    if (!revisionId) return json({ error: "revisionId is required." }, 400);
    const result = await getFormConfigRevision({ shop, formId, revisionId });
    if (!result.ok) return json({ error: result.error }, 404);

    const snap = result.revision.snapshot;
    const fields = filterFieldsForFormType(
      sanitizeFormFieldsJsonForPlan(
        Array.isArray(snap.fields) ? (snap.fields as unknown[]) : [],
        merchantPlan,
      ),
      snap.formType,
    );

    const approval = await getRegistrationAfterSubmitSettings(shop).catch(() => ({
      approvalMode: "manual" as const,
      automaticApprovalRules: null as unknown,
    }));
    const health = runFormHealthCheck({
      fields,
      formType: snap.formType,
      source: "draft",
      merchantPlan,
      approvalMode:
        approval.approvalMode === "auto"
          ? "auto"
          : approval.approvalMode === "conditional"
            ? "conditional"
            : "manual",
      automaticApprovalRules: approval.automaticApprovalRules,
      showProgressBar: snap.showProgressBar,
      customerTags: snap.customerTags,
    });

    // Restore-as-draft payload only — never writes DB / never publishes.
    return json({
      ok: true,
      revision: {
        id: result.revision.id,
        version: result.revision.version,
        createdAt: result.revision.createdAt,
        changeSource: result.revision.changeSource,
        changeSummary: result.revision.changeSummary,
        restoredFromVersion: result.revision.restoredFromVersion,
      },
      draft: {
        name: snap.name,
        formType: snap.formType,
        // Do not auto-activate / set default from historical flags.
        enabled: false,
        isDefault: false,
        showProgressBar: snap.showProgressBar,
        storefrontHeading: snap.storefrontHeading ?? "",
        storefrontDescription: snap.storefrontDescription ?? "",
        storefrontSubmitButtonText: snap.storefrontSubmitButtonText ?? "",
        customerTags: (snap.customerTags || []).join(", "),
        fields,
      },
      health,
      saveGeneration: result.saveGeneration,
      sideEffects: {
        persisted: false,
        published: false,
        activated: false,
        defaultChanged: false,
      },
    });
  }

  return json({ error: "Unknown intent." }, 400);
};
