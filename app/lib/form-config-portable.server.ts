/**
 * Server-side FormConfig export / import-as-draft.
 */

import prisma from "../db.server";
import { getAppearanceTemplateId } from "./appearance-templates";
import { getCachedAppSettings } from "./cached-settings.server";
import {
  allocateUniqueFormNameFromList,
  countFormsForShop,
  customerTagsWithIdempotency,
  findFormByIdempotencyKey,
  listFormNamesForShop,
  withShopFormCreateLock,
} from "./form-create-concurrency.server";
import {
  assertExportAllowlist,
  buildFormExportDocument,
  exportFilenameForForm,
  normalizeImportedFormConfig,
  type ApproveyFormExportDocument,
  type ImportNormalizeResult,
  type ImportPreviewSummary,
} from "./form-config-portable";
import type { MerchantPlanId } from "./merchant-plan";
import { sanitizeFormFieldsJsonForPlan } from "./merchant-plan";
import { planAllowsFileUpload, planAllowsMultipleForms, planAllowsMultiStepForm } from "./plan-limits";
import { filterFieldsForFormType, readShowProgressBarForForm } from "./default-form-config";
import { createFormConfigWithRevision } from "./form-config-revision.server";

export async function exportFormConfigForShop(opts: {
  shop: string;
  formId: string;
}): Promise<
  | { ok: true; filename: string; document: ApproveyFormExportDocument; json: string }
  | { ok: false; error: string; code?: string }
> {
  const shop = String(opts.shop || "").trim();
  const formId = String(opts.formId || "").trim();
  if (!shop || !formId) return { ok: false, error: "Missing form.", code: "INVALID" };

  const form = await prisma.formConfig.findFirst({ where: { id: formId, shop } });
  if (!form) return { ok: false, error: "Form not found.", code: "NOT_FOUND" };

  const settings = await getCachedAppSettings(shop).catch(() => null);
  const cas =
    settings?.customerApprovalSettings && typeof settings.customerApprovalSettings === "object"
      ? (settings.customerApprovalSettings as Record<string, unknown>)
      : undefined;

  const document = buildFormExportDocument({
    name: form.name,
    formType: form.formType,
    fields: form.fields,
    showProgressBar: form.showProgressBar,
    storefrontHeading: form.storefrontHeading,
    storefrontDescription: form.storefrontDescription,
    storefrontSubmitButtonText: form.storefrontSubmitButtonText,
    customerTags: form.customerTags,
    themeSettings: settings?.themeSettings,
    appearanceTemplateId: cas?.appearanceTemplateId ?? getAppearanceTemplateId(undefined),
    formTranslations: settings?.formTranslations,
  });

  const banned = assertExportAllowlist(document);
  if (banned.length) {
    console.warn("[exportFormConfigForShop] allowlist hit", banned.join(","));
    return { ok: false, error: "Export blocked: sensitive properties detected.", code: "ALLOWLIST" };
  }

  const json = `${JSON.stringify(document, null, 2)}\n`;
  return {
    ok: true,
    filename: exportFilenameForForm(form.name, form.formType),
    document,
    json,
  };
}

export function previewImportedFormConfig(
  rawText: string,
  merchantPlan: MerchantPlanId,
): ImportNormalizeResult {
  const result = normalizeImportedFormConfig(rawText);
  if (!result.ok) return result;

  const planNotes: string[] = [];
  const hasFile = result.remappedFields.some((f) => String(f.type) === "file_upload");
  if (hasFile && !planAllowsFileUpload(merchantPlan)) {
    planNotes.push("This import includes document upload fields that require Premium.");
  }
  if (
    (result.formType === "multi_step" || result.preview.multiStep) &&
    !planAllowsMultiStepForm(merchantPlan)
  ) {
    planNotes.push("Multi-step layout requires Standard or higher.");
  }
  result.preview.planNotes = planNotes;
  if (planNotes.length) {
    result.preview.warnings = [...result.preview.warnings, ...planNotes];
  }
  return result;
}

export type ImportFormDraftResult =
  | { ok: true; formId: string; deduped?: boolean; preview: ImportPreviewSummary }
  | { ok: false; error: string; code?: string; preview?: ImportPreviewSummary };

export async function importFormConfigAsDraft(opts: {
  shop: string;
  merchantPlan: MerchantPlanId;
  rawJson: string;
  idempotencyKey?: string | null;
  /** When true, merge remapped translations into AppSettings.formTranslations. */
  mergeTranslations?: boolean;
}): Promise<ImportFormDraftResult> {
  const shop = String(opts.shop || "").trim();
  if (!shop) return { ok: false, error: "Missing shop.", code: "INVALID" };

  const normalized = previewImportedFormConfig(opts.rawJson, opts.merchantPlan);
  if (!normalized.ok) {
    return {
      ok: false,
      error: normalized.errors[0] || "Invalid import.",
      code: "VALIDATION",
      preview: normalized.preview,
    };
  }

  const hasFile = normalized.remappedFields.some((f) => String(f.type) === "file_upload");
  if (hasFile && !planAllowsFileUpload(opts.merchantPlan)) {
    return {
      ok: false,
      error: "This import requires Premium for secure document uploads.",
      code: "PLAN_FILE_UPLOAD",
      preview: normalized.preview,
    };
  }
  if (
    (normalized.formType === "multi_step" || normalized.preview.multiStep) &&
    !planAllowsMultiStepForm(opts.merchantPlan)
  ) {
    return {
      ok: false,
      error: "Multi-step forms require Standard or higher.",
      code: "PLAN_MULTISTEP",
      preview: normalized.preview,
    };
  }

  const idem = String(opts.idempotencyKey || "").trim().slice(0, 80);

  try {
    const created = await withShopFormCreateLock(shop, async (tx) => {
      if (idem) {
        const existingId = await findFormByIdempotencyKey(tx, shop, idem);
        if (existingId) {
          return { formId: existingId, deduped: true as const };
        }
      }

      const formCount = await countFormsForShop(tx, shop);
      if (!planAllowsMultipleForms(opts.merchantPlan) && formCount >= 1) {
        throw Object.assign(new Error("FORM_LIMIT"), { code: "FORM_LIMIT" });
      }

      const names = await listFormNamesForShop(tx, shop);
      const uniqueName = allocateUniqueFormNameFromList(normalized.name, names);
      const safeFields = filterFieldsForFormType(
        sanitizeFormFieldsJsonForPlan(
          JSON.parse(JSON.stringify(normalized.remappedFields)) as unknown[],
          opts.merchantPlan,
        ),
        normalized.formType,
      );

      const row = await createFormConfigWithRevision({
        shop,
        tx,
        changeSource: "import",
        changeSummary: "Created from import",
        data: {
          name: uniqueName,
          formType: normalized.formType,
          fields: safeFields,
          isDefault: false,
          enabled: false,
          showProgressBar: readShowProgressBarForForm(
            normalized.formType,
            normalized.showProgressBar,
          ),
          storefrontHeading: normalized.storefrontHeading,
          storefrontDescription: normalized.storefrontDescription,
          storefrontSubmitButtonText: normalized.storefrontSubmitButtonText,
          customerTags: customerTagsWithIdempotency(normalized.customerTags, idem),
        },
      });
      if (!row.ok) {
        throw Object.assign(new Error(row.error), { code: row.code });
      }

      if (opts.mergeTranslations && Object.keys(normalized.remappedTranslations).length) {
        const settings = await tx.appSettings.findUnique({ where: { shop } });
        const existing =
          settings?.formTranslations && typeof settings.formTranslations === "object"
            ? (settings.formTranslations as Record<string, Record<string, string>>)
            : {};
        const merged: Record<string, Record<string, string>> = { ...existing };
        for (const [lang, pack] of Object.entries(normalized.remappedTranslations)) {
          merged[lang] = { ...(merged[lang] || {}), ...pack };
        }
        await tx.appSettings.upsert({
          where: { shop },
          create: {
            shop,
            formTranslations: merged,
          } as never,
          update: { formTranslations: merged } as never,
        });
      }

      return { formId: row.formId, deduped: false as const };
    });

    return {
      ok: true,
      formId: created.formId,
      deduped: created.deduped,
      preview: normalized.preview,
    };
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code: string }).code) : "";
    if (code === "FORM_LIMIT") {
      return {
        ok: false,
        error: "Basic includes one registration form. Upgrade on Pricing to add more.",
        code: "FORM_LIMIT",
        preview: normalized.preview,
      };
    }
    console.error("[importFormConfigAsDraft] failed:", e);
    return { ok: false, error: "Failed to import form.", code: "DB", preview: normalized.preview };
  }
}
