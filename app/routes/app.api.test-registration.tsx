/**
 * Authenticated admin-only Test Registration Mode endpoint.
 * Separated from public `api.register` — never persists submissions or calls Shopify writes.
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
  runTestRegistration,
  TEST_REGISTRATION_MAX_JSON_BYTES,
  type TestRegistrationRunResult,
} from "../lib/test-registration-mode";
import { validateConditionalGraph } from "../lib/conditional-logic";
import { validateFieldValidationConfigs } from "../lib/field-validation";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { sanitizeFormFieldsJsonForPlan } from "../lib/merchant-plan";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const loader = async () => json({ error: "Method not allowed", code: "methodNotAllowed" }, 405);

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") return json({ error: "Method not allowed", code: "methodNotAllowed" }, 405);

  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return json({ error: "Expected application/json body.", code: "invalidRequest" }, 400);
  }

  const rawText = await request.text();
  if (rawText.length > TEST_REGISTRATION_MAX_JSON_BYTES) {
    return json({ error: "Request body too large.", code: "invalidRequest" }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON.", code: "invalidRequest" }, 400);
  }

  // Reject forged control flags that could confuse with live registration.
  if (body.persist === true || body.createCustomer === true || body.emitFlow === true) {
    return json({ error: "Invalid test request.", code: "invalidRequest" }, 400);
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
        { error: "This form is locked on Basic. Upgrade on Pricing to test additional forms.", code: "formLocked" },
        403,
      );
    }
    const owned = await prisma.formConfig.findFirst({
      where: { id: formId, shop },
      select: { id: true },
    });
    if (!owned) return json({ error: "Form not found.", code: "formNotFound" }, 404);
  }

  let fields: unknown[] = [];
  let customerTags: unknown = [];
  let showProgressBar = true;

  if (source === "saved") {
    if (!formId) return json({ error: "formId is required for saved configuration tests.", code: "formIdRequired" }, 400);
    const row = await prisma.formConfig.findFirst({ where: { id: formId, shop } });
    if (!row) return json({ error: "Form not found.", code: "formNotFound" }, 404);
    fields = Array.isArray(row.fields) ? (row.fields as unknown[]) : [];
    customerTags = row.customerTags;
    showProgressBar = row.showProgressBar !== false;
  } else {
    if (!Array.isArray(body.fields)) {
      return json({ error: "Draft fields array is required.", code: "draftFieldsRequired" }, 400);
    }
    fields = body.fields;
    customerTags = body.customerTags;
    showProgressBar = body.showProgressBar !== false;

    // Validate draft with the same authoritative config validators used on save.
    const planFiltered = filterFieldsForFormType(
      sanitizeFormFieldsJsonForPlan(fields, merchantPlan),
      formType,
    ) as unknown[];
    const graph = validateConditionalGraph(
      planFiltered.map((f) => {
        const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
        return {
          type: String(o.type || ""),
          sortKey: String(o.sortKey || ""),
          translationKey: String(o.translationKey || ""),
          label: String(o.label || ""),
          step: Number(o.step) || 1,
          enabled: o.enabled !== false,
          required: o.required === true,
          conditionalLogic: o.conditionalLogic,
          options: o.options,
        };
      }),
    );
    if (!graph.ok) {
      return json(
        {
          error: "Draft configuration has invalid conditional logic.",
          code: "draftConditionalInvalid",
          issues: graph.issues,
        },
        400,
      );
    }
    const valErrors = validateFieldValidationConfigs(planFiltered as never[]);
    if (valErrors.length) {
      return json({ error: valErrors[0], code: "draftValidationInvalid" }, 400);
    }
    fields = planFiltered;
  }

  const values =
    body.values && typeof body.values === "object" && !Array.isArray(body.values)
      ? (body.values as Record<string, unknown>)
      : {};

  const approval = await getRegistrationAfterSubmitSettings(shop).catch(() => ({
    approvalMode: "manual" as const,
    automaticApprovalRules: null as unknown,
  }));

  const result: TestRegistrationRunResult = runTestRegistration({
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
    values: {
      email: typeof values.email === "string" ? values.email : "",
      firstName: typeof values.firstName === "string" ? values.firstName : "",
      lastName: typeof values.lastName === "string" ? values.lastName : "",
      phone: typeof values.phone === "string" ? values.phone : "",
      company: typeof values.company === "string" ? values.company : "",
      companyId: typeof values.companyId === "string" ? values.companyId : "",
      taxId: typeof values.taxId === "string" ? values.taxId : "",
      address: typeof values.address === "string" ? values.address : "",
      address2: typeof values.address2 === "string" ? values.address2 : "",
      city: typeof values.city === "string" ? values.city : "",
      state: typeof values.state === "string" ? values.state : "",
      zipCode: typeof values.zipCode === "string" ? values.zipCode : "",
      country: typeof values.country === "string" ? values.country : "",
      customFields:
        values.customFields && typeof values.customFields === "object"
          ? Object.fromEntries(
              Object.entries(values.customFields as Record<string, unknown>).map(([k, v]) => [
                k,
                String(v ?? ""),
              ]),
            )
          : {},
    },
    fileMeta: sanitizeFileMeta(body.fileMeta),
  });

  // Never log raw values / full body.
  return json({
    success: true,
    result: {
      ok: result.ok,
      source: result.source,
      issues: result.issues,
      categories: result.categories,
      visibility: result.visibility,
      sampleHints: result.sampleHints,
      sideEffects: result.sideEffects,
    },
  });
};

type TestRegistrationRunInputFileMeta = Array<{
  fieldKey: string;
  files: Array<{ name: string; size: number; type: string }>;
}>;

function sanitizeFileMeta(raw: unknown): TestRegistrationRunInputFileMeta | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: TestRegistrationRunInputFileMeta = [];
  for (const entry of raw.slice(0, 80)) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as { fieldKey?: unknown; files?: unknown };
    if (typeof rec.fieldKey !== "string" || !rec.fieldKey.trim()) continue;
    const files = Array.isArray(rec.files)
      ? rec.files.slice(0, 20).flatMap((f) => {
          if (!f || typeof f !== "object") return [];
          const file = f as { name?: unknown; size?: unknown; type?: unknown };
          return [
            {
              name: String(file.name ?? "").slice(0, 200),
              size: Number.isFinite(Number(file.size)) ? Math.max(0, Number(file.size)) : 0,
              type: String(file.type ?? "").slice(0, 100),
            },
          ];
        })
      : [];
    out.push({ fieldKey: rec.fieldKey.trim(), files });
  }
  return out;
}
