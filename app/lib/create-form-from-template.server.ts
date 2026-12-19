/**
 * Authoritative server-side creation of FormConfig rows from built-in templates.
 * Never trusts client-supplied field configurations for built-in templates.
 */

import {
  filterFieldsForFormType,
  readShowProgressBarForForm,
} from "./default-form-config";
import type { MerchantPlanId } from "./merchant-plan";
import { sanitizeFormFieldsJsonForPlan } from "./merchant-plan";
import { planAllowsMultipleForms } from "./plan-limits";
import {
  allocateUniqueFormNameFromList,
  countFormsForShop,
  customerTagsWithIdempotency,
  findFormByIdempotencyKey,
  listFormNamesForShop,
  withShopFormCreateLock,
} from "./form-create-concurrency.server";
import {
  evaluateTemplatePlanAccess,
  instantiateRegistrationFormTemplate,
} from "./registration-form-templates";
import { createFormConfigWithRevision } from "./form-config-revision.server";

/** @deprecated In-process map retained for unit tests / soft dedupe only — durable path uses DB tags + advisory locks. */
const recentCreates = new Map<string, { formId: string; expiresAt: number }>();
const IDEMPOTENCY_TTL_MS = 60_000;

function pruneIdempotency(now = Date.now()): void {
  for (const [key, value] of recentCreates) {
    if (value.expiresAt <= now) recentCreates.delete(key);
  }
}

export function rememberTemplateCreateIdempotency(
  shop: string,
  key: string,
  formId: string,
): void {
  const k = `${shop}::${key}`;
  recentCreates.set(k, { formId, expiresAt: Date.now() + IDEMPOTENCY_TTL_MS });
  pruneIdempotency();
}

export function lookupTemplateCreateIdempotency(
  shop: string,
  key: string,
): string | null {
  pruneIdempotency();
  const hit = recentCreates.get(`${shop}::${key}`);
  return hit?.formId ?? null;
}

export async function allocateUniqueFormName(shop: string, baseName: string): Promise<string> {
  const prisma = (await import("../db.server")).default;
  const rows = await prisma.formConfig.findMany({ where: { shop }, select: { name: true } });
  return allocateUniqueFormNameFromList(
    baseName,
    rows.map((r) => (r.name || "").trim()),
  );
}

export type CreateFormFromTemplateResult =
  | { ok: true; formId: string; deduped?: boolean }
  | { ok: false; error: string; code?: string };

/**
 * Create a disabled, non-default form from a built-in template ID.
 * Resolves the template only from the server catalog — ignores client field payloads.
 */
export async function createFormFromTemplate(opts: {
  shop: string;
  templateId: string;
  merchantPlan: MerchantPlanId;
  idempotencyKey?: string | null;
}): Promise<CreateFormFromTemplateResult> {
  const shop = String(opts.shop || "").trim();
  const templateId = String(opts.templateId || "").trim();
  if (!shop || !templateId) {
    return { ok: false, error: "Missing shop or template.", code: "INVALID" };
  }

  const planGate = evaluateTemplatePlanAccess(templateId, opts.merchantPlan);
  if (!planGate.ok) {
    return { ok: false, error: planGate.message, code: planGate.code };
  }

  const draft = instantiateRegistrationFormTemplate(templateId);
  if (!draft.ok) {
    return { ok: false, error: draft.error, code: "INSTANTIATE" };
  }

  const idem = String(opts.idempotencyKey || "").trim().slice(0, 80);

  try {
    return await withShopFormCreateLock(shop, async (tx) => {
      if (idem) {
        const existingId = await findFormByIdempotencyKey(tx, shop, idem);
        if (existingId) {
          rememberTemplateCreateIdempotency(shop, idem, existingId);
          return { ok: true as const, formId: existingId, deduped: true };
        }
        const soft = lookupTemplateCreateIdempotency(shop, idem);
        if (soft) {
          const still = await tx.formConfig.findFirst({
            where: { id: soft, shop },
            select: { id: true },
          });
          if (still) return { ok: true as const, formId: still.id, deduped: true };
        }
      }

      const formCount = await countFormsForShop(tx, shop);
      if (!planAllowsMultipleForms(opts.merchantPlan) && formCount >= 1) {
        return {
          ok: false as const,
          error: "Basic includes one registration form. Upgrade on Pricing to add more.",
          code: "FORM_LIMIT",
        };
      }

      const names = await listFormNamesForShop(tx, shop);
      const uniqueName = allocateUniqueFormNameFromList(draft.config.name, names);
      const inst = instantiateRegistrationFormTemplate(templateId, { uniqueName });
      if (!inst.ok) {
        return { ok: false as const, error: inst.error, code: "INSTANTIATE" };
      }

      const safeFields = filterFieldsForFormType(
        sanitizeFormFieldsJsonForPlan(
          JSON.parse(JSON.stringify(inst.config.fields)) as unknown[],
          opts.merchantPlan,
        ),
        inst.config.formType,
      );

      const created = await createFormConfigWithRevision({
        shop,
        tx,
        changeSource: "template",
        changeSummary: "Created from template",
        data: {
          name: uniqueName,
          formType: inst.config.formType,
          fields: safeFields,
          isDefault: false,
          enabled: false,
          showProgressBar: readShowProgressBarForForm(
            inst.config.formType,
            inst.config.showProgressBar,
          ),
          customerTags: customerTagsWithIdempotency([], idem),
        },
      });
      if (!created.ok) {
        return { ok: false as const, error: created.error, code: "DB" };
      }

      if (idem) rememberTemplateCreateIdempotency(shop, idem, created.formId);
      return { ok: true as const, formId: created.formId };
    });
  } catch (e) {
    console.error("[createFormFromTemplate] failed:", e);
    return { ok: false, error: "Failed to create form from template.", code: "DB" };
  }
}

/** Preview helper: no DB writes. */
export function previewHasNoSideEffects(): true {
  return true;
}
