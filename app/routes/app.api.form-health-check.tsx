/**
 * Authenticated admin-only Form Health Check endpoint.
 * Side-effect-free: never saves, publishes, or mutates Shopify/customers.
 */
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import { getRegistrationAfterSubmitSettings } from "../lib/customer-approval-settings.server";
import {
  isFormIdAllowedForPlan,
  enforceFormPlanLimitsForShop,
} from "../lib/enforce-plan-limits.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import {
  FORM_HEALTH_MAX_JSON_BYTES,
  runFormHealthCheck,
} from "../lib/form-health-check";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { sanitizeFormFieldsJsonForPlan } from "../lib/merchant-plan";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const loader = async () => json({ error: "Method not allowed" }, 405);

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return json({ error: "Expected application/json body." }, 400);
  }

  const rawText = await request.text();
  if (rawText.length > FORM_HEALTH_MAX_JSON_BYTES) {
    return json({ error: "Request body too large." }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  if (body.persist === true || body.publish === true || body.createCustomer === true) {
    return json({ error: "Invalid health-check request." }, 400);
  }

  const formId = typeof body.formId === "string" ? body.formId.trim() : "";
  const source = body.source === "saved" ? "saved" : "draft";
  const formType =
    typeof body.formType === "string" ? body.formType.trim() : "wholesale";

  const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
  const allowedFormId = planAllowsMultipleForms(merchantPlan)
    ? null
    : await enforceFormPlanLimitsForShop(shop, merchantPlan);

  if (formId) {
    if (allowedFormId && !isFormIdAllowedForPlan(merchantPlan, formId, allowedFormId)) {
      return json(
        { error: "This form is locked on Basic. Upgrade on Pricing to check additional forms." },
        403,
      );
    }
    const owned = await prisma.formConfig.findFirst({
      where: { id: formId, shop },
      select: { id: true },
    });
    if (!owned) return json({ error: "Form not found." }, 404);
  }

  let fields: unknown[] = [];
  let customerTags: unknown = [];
  let showProgressBar = true;
  let snapshotHint: {
    published?: boolean | null;
    error?: string | null;
    known?: boolean;
  } = { known: false };

  if (source === "saved") {
    if (!formId) return json({ error: "formId is required for saved configuration checks." }, 400);
    const row = await prisma.formConfig.findFirst({ where: { id: formId, shop } });
    if (!row) return json({ error: "Form not found." }, 404);
    fields = Array.isArray(row.fields) ? (row.fields as unknown[]) : [];
    customerTags = row.customerTags;
    showProgressBar = row.showProgressBar !== false;
  } else {
    if (!Array.isArray(body.fields)) {
      return json({ error: "Draft fields array is required." }, 400);
    }
    fields = filterFieldsForFormType(
      sanitizeFormFieldsJsonForPlan(body.fields, merchantPlan),
      formType,
    ) as unknown[];
    customerTags = body.customerTags;
    showProgressBar = body.showProgressBar !== false;
    if (body.snapshotHint && typeof body.snapshotHint === "object") {
      const h = body.snapshotHint as Record<string, unknown>;
      snapshotHint = {
        known: h.known === true,
        published: typeof h.published === "boolean" ? h.published : null,
        error: typeof h.error === "string" ? h.error : null,
      };
    }
  }

  const approval = await getRegistrationAfterSubmitSettings(shop).catch(() => ({
    approvalMode: "manual" as const,
    automaticApprovalRules: null as unknown,
  }));

  const result = runFormHealthCheck({
    fields,
    formType,
    showProgressBar,
    source,
    merchantPlan,
    customerTags,
    approvalMode:
      approval.approvalMode === "auto"
        ? "auto"
        : approval.approvalMode === "conditional"
          ? "conditional"
          : "manual",
    automaticApprovalRules: approval.automaticApprovalRules,
    snapshotHint,
  });

  // Never log raw field values / full body.
  return json({
    success: true,
    result: {
      overallStatus: result.overallStatus,
      source: result.source,
      counts: result.counts,
      diagnostics: result.diagnostics,
      durationMs: result.durationMs,
      sideEffects: result.sideEffects,
    },
  });
};
