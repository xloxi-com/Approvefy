// Form Configuration page - lists forms (Form ID, Name, Form type, Status, Actions)
import { useState, useCallback, useEffect, useMemo, useRef, Suspense } from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import {
    formTypeLabelFromConfig,
    getFormConfigUiStrings,
} from "../lib/form-config-ui-i18n";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { Await, useLoaderData, useNavigate, useSubmit, useRevalidator, useActionData, useNavigation, useFetcher, useSearchParams } from "react-router";
import { mergeEmbedParamsForAppHref } from "../lib/shopify-embed-navigation";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { resolveMerchantPlanForAdmin, type MerchantPlanId } from "../lib/merchant-plan.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import {
    enforceFormPlanLimitsForShop,
    invalidateFormConfigCaches,
} from "../lib/enforce-plan-limits.server";
import { ensureRegistrationStorefrontPage } from "../lib/registration-page.server";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import { DEFAULT_COMPANY_B2B_FORM_NAME, readShowProgressBarForForm } from "../lib/default-form-config";
import { normalizeFormCustomerTagsFromDb } from "../lib/form-customer-tags.server";
import { createFormFromTemplate } from "../lib/create-form-from-template.server";
import {
    createFormConfigWithRevision,
    updateFormConfigWithRevision,
} from "../lib/form-config-revision.server";
import { publishStorefrontFormSnapshotSafe } from "../lib/storefront-form-snapshot.server";
import { readPolarisCheckboxChecked } from "../lib/polaris-field-events";
import {
    exportFormConfigForShop,
    importFormConfigAsDraft,
    previewImportedFormConfig,
} from "../lib/form-config-portable.server";
import { PORTABLE_FORM_MAX_BYTES } from "../lib/form-config-portable";
import { getFormConfigIoUiStrings } from "../lib/form-config-io-ui-i18n";
import {
    evaluateTemplatePlanAccess,
    getTemplateCatalogSummaries,
} from "../lib/registration-form-templates";
import { getTemplateGalleryUiStrings } from "../lib/registration-form-template-ui-i18n";
import { RegistrationFormTemplateGallery } from "../components/RegistrationFormTemplateGallery";
import { ImportFormModal } from "../components/ImportFormModal";
import type { ImportPreviewSummary } from "../lib/form-config-portable";

type OverlayModalElement = HTMLElement & {
    showOverlay?: () => void;
    hideOverlay?: () => void;
};

export const FORM_TYPES = [
    { value: "wholesale", label: "Wholesale registration form", description: "Wholesale registration form helps streamline the registration process for companies that sell products to retailers or distributors.", displayCondition: "This form can show on all pages of the store-front." },
    { value: "multi_step", label: "Multi-step form", description: "Multi-step form helps gather detailed information about potential partners or distributors step by step.", displayCondition: "This form can only show on Customer Account Page after login." },
] as const;

interface FormConfigItem {
    id: string;
    shop: string;
    name: string;
    formType: string;
    status: "enabled" | "disabled";
    fieldsCount: number;
    isDefault: boolean;
    createdAt: string;
    lockedByPlan: boolean;
    [key: string]: unknown;
}

type FormConfigListRow = {
    id: string;
    shop: string;
    name: string | null;
    formType: string | null;
    enabled: boolean | null;
    isDefault: boolean | null;
    createdAt: Date;
    fieldsCount: number | bigint;
};

/** List query only — avoids loading large `fields` JSON into Node (big win for heavy forms). */
async function fetchFormsForShop(shop: string, allowedFormId: string | null): Promise<FormConfigItem[]> {
    try {
        const rows = await prisma.$queryRaw<FormConfigListRow[]>`
            SELECT
                fc."id",
                fc."shop",
                fc."name",
                fc."formType",
                fc."enabled",
                fc."isDefault",
                fc."createdAt",
                CASE
                    WHEN jsonb_typeof(fc."fields") = 'array' THEN jsonb_array_length(fc."fields")
                    ELSE 0
                END AS "fieldsCount"
            FROM "FormConfig" fc
            WHERE fc."shop" = ${shop}
            ORDER BY fc."createdAt" ASC
        `;
        return rows.map((row) => {
            const enabled = row.enabled !== false;
            const lockedByPlan = !!allowedFormId && row.id !== allowedFormId;
            return {
                id: row.id,
                shop: row.shop,
                name: (row.name ?? "").trim() || DEFAULT_COMPANY_B2B_FORM_NAME,
                formType: row.formType ?? "wholesale",
                status: lockedByPlan ? "disabled" : enabled ? "enabled" : "disabled",
                fieldsCount: Number(row.fieldsCount),
                isDefault: row.isDefault ?? false,
                createdAt: row.createdAt.toISOString(),
                lockedByPlan,
            };
        });
    } catch (e) {
        console.warn("Form config fetch failed:", e);
        return [];
    }
}

export type FormConfigLoaderData = {
    themeEditorUrl: string;
    merchantPlan: MerchantPlanId;
    allowedFormId: string | null;
    /** Used to disable Create before the full form list resolves. */
    formCount: number;
    /** Resolved progressively — wrap in `<Await>` + `<Suspense>` with a skeleton fallback. */
    forms: Promise<FormConfigItem[]>;
    /** Built-in template catalog summaries (no merchant data). */
    templateCatalog: ReturnType<typeof getTemplateCatalogSummaries>;
};

export const loader = async ({ request }: LoaderFunctionArgs): Promise<FormConfigLoaderData> => {
    const { session, admin } = await authenticate.admin(request);
    const shop = session.shop;

    const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
    const themeEditorUrl = `https://admin.shopify.com/store/${storeHandle}/themes/current/editor?template=customers/register&context=apps`;
    const [merchantPlan, formCount] = await Promise.all([
        resolveMerchantPlanForAdmin(admin, shop),
        prisma.formConfig.count({ where: { shop } }),
    ]);
    const allowedFormId = planAllowsMultipleForms(merchantPlan)
        ? null
        : await enforceFormPlanLimitsForShop(shop, merchantPlan);

    const templateCatalog = getTemplateCatalogSummaries();

    return {
        themeEditorUrl,
        merchantPlan,
        allowedFormId,
        formCount,
        forms: fetchFormsForShop(shop, allowedFormId),
        templateCatalog,
    };
};

export const action = async ({ request }: ActionFunctionArgs) => {
    const { session, admin } = await authenticate.admin(request);
    const shop = session.shop;
    const formData = await request.formData();
    const intent = formData.get("intent");
    if (intent === "setFormsEnabled") {
        const enabledRaw = String(formData.get("enabled") || "").trim().toLowerCase();
        const enabled = enabledRaw === "true" || enabledRaw === "1";
        let formIds: string[] = [];
        try {
            const parsed = JSON.parse(String(formData.get("formIds") || "[]"));
            if (Array.isArray(parsed)) {
                formIds = parsed.map((id) => String(id || "").trim()).filter(Boolean);
            }
        } catch {
            return { success: false, error: "Invalid form selection." };
        }
        formIds = Array.from(new Set(formIds)).slice(0, 50);
        if (!formIds.length) return { success: false, error: "Select at least one form." };

        try {
            const plan = await resolveMerchantPlanForAdmin(admin, shop);
            const allowedFormId = planAllowsMultipleForms(plan)
                ? null
                : await enforceFormPlanLimitsForShop(shop, plan);

            const rows = await prisma.formConfig.findMany({
                where: { shop, id: { in: formIds } },
                select: {
                    id: true,
                    name: true,
                    formType: true,
                    fields: true,
                    isDefault: true,
                    enabled: true,
                    showProgressBar: true,
                    storefrontHeading: true,
                    storefrontDescription: true,
                    storefrontSubmitButtonText: true,
                    customerTags: true,
                },
            });
            if (!rows.length) return { success: false, error: "Form not found" };

            let updatedCount = 0;
            for (const row of rows) {
                if (allowedFormId && row.id !== allowedFormId) continue;
                if ((row.enabled !== false) === enabled) continue;
                const persist = await updateFormConfigWithRevision({
                    shop,
                    formId: row.id,
                    changeSource: "save",
                    changeSummary: enabled ? "Enabled from form list" : "Disabled from form list",
                    skipIfUnchanged: true,
                    data: {
                        name: row.name,
                        formType: row.formType,
                        fields: row.fields,
                        isDefault: row.isDefault === true,
                        enabled,
                        showProgressBar: readShowProgressBarForForm(
                            row.formType,
                            row.showProgressBar,
                        ),
                        storefrontHeading: row.storefrontHeading,
                        storefrontDescription: row.storefrontDescription,
                        storefrontSubmitButtonText: row.storefrontSubmitButtonText,
                        customerTags: normalizeFormCustomerTagsFromDb(row.customerTags),
                    },
                });
                if (persist.ok && !persist.unchanged) updatedCount += 1;
            }
            invalidateFormConfigCaches(shop, rows.map((row) => row.id));

            const snapshotPublish = await publishStorefrontFormSnapshotSafe(admin, shop, {});
            if (!snapshotPublish.ok) {
                console.warn(
                    "[FormConfig] storefront snapshot publish after setFormsEnabled failed:",
                    snapshotPublish.error,
                );
            }

            return {
                success: true,
                formsEnabledUpdated: true,
                enabled,
                updatedCount,
            };
        } catch (e) {
            console.error("setFormsEnabled failed:", e);
            return { success: false, error: "Failed to update form status" };
        }
    }
    if (intent === "delete") {
        let formIds: string[] = [];
        const singleId = String(formData.get("formId") || "").trim();
        if (singleId) formIds = [singleId];
        try {
            const parsed = JSON.parse(String(formData.get("formIds") || "[]"));
            if (Array.isArray(parsed)) {
                formIds = [
                    ...formIds,
                    ...parsed.map((id) => String(id || "").trim()).filter(Boolean),
                ];
            }
        } catch {
            if (!singleId) return { success: false, error: "Invalid form selection." };
        }
        formIds = Array.from(new Set(formIds)).slice(0, 50);
        if (!formIds.length) return { success: false, error: "Missing form ID" };
        try {
            const result = await prisma.formConfig.deleteMany({
                where: { id: { in: formIds }, shop },
            });
            if (result.count === 0) {
                return { success: false, error: "Form not found" };
            }
            invalidateFormConfigCaches(shop, formIds);
            try {
                const { deleteAnalyticsSessionsForForm } = await import(
                    "../lib/registration-analytics-session.server"
                );
                for (const formId of formIds) {
                    await deleteAnalyticsSessionsForForm({ shop, formId });
                }
            } catch (analyticsDelErr) {
                console.warn(
                    "[form-config] analytics session cleanup after form delete skipped:",
                    analyticsDelErr instanceof Error ? analyticsDelErr.message : "error",
                );
            }
            try {
                await publishStorefrontFormSnapshotSafe(admin, shop, {});
            } catch (publishErr) {
                console.warn(
                    "[form-config] storefront snapshot publish after delete skipped:",
                    publishErr instanceof Error ? publishErr.message : "error",
                );
            }
            return { success: true, deleted: true, deletedCount: result.count };
        } catch (e) {
            console.error("Form delete failed:", e);
            return { success: false, error: "Failed to delete form" };
        }
    }
    if (intent === "clone") {
        const formId = formData.get("formId") as string | null;
        if (!formId) return { success: false, error: "Missing form ID" };
        try {
            const plan = await resolveMerchantPlanForAdmin(admin, shop);
            const existingCount = await prisma.formConfig.count({ where: { shop } });
            if (!planAllowsMultipleForms(plan) && existingCount >= 1) {
                return {
                    success: false,
                    error: "Basic includes one registration form. Upgrade on Pricing to duplicate or add more.",
                };
            }
            const source = await prisma.formConfig.findFirst({ where: { id: formId, shop } });
            if (!source) return { success: false, error: "Form not found" };
            const row = source as {
                name?: string;
                formType?: string;
                fields?: unknown;
                enabled?: boolean;
                showProgressBar?: boolean;
                customerTags?: unknown;
            };
            const name = (row.name ?? "Registration Form").trim();
            const copyName = name.length > 0 ? `${name} (Copy)` : "Registration Form (Copy)";
            const newForm = await createFormConfigWithRevision({
                shop,
                changeSource: "clone",
                changeSummary: "Created from clone",
                data: {
                    name: copyName,
                    formType: row.formType ?? "wholesale",
                    fields: row.fields ?? [],
                    isDefault: false,
                    enabled: row.enabled !== false,
                    showProgressBar: readShowProgressBarForForm(row.formType, row.showProgressBar),
                    customerTags: normalizeFormCustomerTagsFromDb(row.customerTags),
                },
            });
            if (!newForm.ok) {
                return { success: false, error: newForm.error };
            }
            scheduleBackgroundTask(ensureRegistrationStorefrontPage(admin, shop), (err) => {
                console.warn("[FormConfig] ensureRegistrationStorefrontPage after clone failed:", err);
            });
            return { success: true, clonedFormId: newForm.formId };
        } catch (e) {
            console.error("Form clone failed:", e);
            return { success: false, error: "Failed to clone form" };
        }
    }
    if (intent === "createFromTemplate") {
        const templateId = String(formData.get("templateId") || "").trim();
        const idempotencyKey = String(formData.get("idempotencyKey") || "").trim();
        // Reject forged client field payloads — only the template ID is trusted.
        if (formData.has("fields") || formData.has("config") || formData.has("templateConfig")) {
            return { success: false, error: "Invalid template create request." };
        }
        try {
            const plan = await resolveMerchantPlanForAdmin(admin, shop);
            const result = await createFormFromTemplate({
                shop,
                templateId,
                merchantPlan: plan,
                idempotencyKey: idempotencyKey || null,
            });
            if (!result.ok) {
                return { success: false, error: result.error, code: result.code };
            }
            // Ensure registration page exists; do not enable or publish the new form.
            scheduleBackgroundTask(ensureRegistrationStorefrontPage(admin, shop), (err) => {
                console.warn(
                    "[FormConfig] ensureRegistrationStorefrontPage after template create failed:",
                    err,
                );
            });
            return {
                success: true,
                createdFormId: result.formId,
                deduped: result.deduped === true,
            };
        } catch (e) {
            console.error("Template form create failed:", e);
            return { success: false, error: "Failed to create form from template" };
        }
    }
    if (intent === "export") {
        const formId = String(formData.get("formId") || "").trim();
        if (!formId) return { success: false, error: "Missing form ID" };
        try {
            const result = await exportFormConfigForShop({ shop, formId });
            if (!result.ok) return { success: false, error: result.error, code: result.code };
            return {
                success: true,
                exported: true,
                exportFilename: result.filename,
                exportJson: result.json,
            };
        } catch (e) {
            console.error("Form export failed:", e);
            return { success: false, error: "Failed to export form" };
        }
    }
    if (intent === "previewImport") {
        const rawJson = String(formData.get("rawJson") || "");
        if (!rawJson) return { success: false, error: "Missing import file contents." };
        if (rawJson.length > PORTABLE_FORM_MAX_BYTES) {
            return { success: false, error: "Import file is too large." };
        }
        try {
            const plan = await resolveMerchantPlanForAdmin(admin, shop);
            const preview = previewImportedFormConfig(rawJson, plan);
            if (!preview.ok) {
                return {
                    success: false,
                    error: preview.errors[0] || "Invalid import file.",
                    importPreview: preview.preview ?? null,
                    importErrors: preview.errors,
                };
            }
            return {
                success: true,
                importPreviewReady: true,
                importPreview: preview.preview,
                importRawJson: rawJson,
            };
        } catch (e) {
            console.error("Import preview failed:", e);
            return { success: false, error: "Failed to preview import" };
        }
    }
    if (intent === "importForm") {
        const rawJson = String(formData.get("rawJson") || "");
        const idempotencyKey = String(formData.get("idempotencyKey") || "").trim();
        const mergeTranslations = formData.get("mergeTranslations") === "1";
        if (!rawJson) return { success: false, error: "Missing import file contents." };
        if (rawJson.length > PORTABLE_FORM_MAX_BYTES) {
            return { success: false, error: "Import file is too large." };
        }
        if (formData.has("fields") || formData.has("config")) {
            return { success: false, error: "Invalid import request." };
        }
        try {
            const plan = await resolveMerchantPlanForAdmin(admin, shop);
            const result = await importFormConfigAsDraft({
                shop,
                merchantPlan: plan,
                rawJson,
                idempotencyKey: idempotencyKey || null,
                mergeTranslations,
            });
            if (!result.ok) {
                return {
                    success: false,
                    error: result.error,
                    code: result.code,
                    importPreview: result.preview ?? null,
                };
            }
            scheduleBackgroundTask(ensureRegistrationStorefrontPage(admin, shop), (err) => {
                console.warn(
                    "[FormConfig] ensureRegistrationStorefrontPage after import failed:",
                    err,
                );
            });
            return {
                success: true,
                importedFormId: result.formId,
                deduped: result.deduped === true,
                importPreview: result.preview,
            };
        } catch (e) {
            console.error("Form import failed:", e);
            return { success: false, error: "Failed to import form" };
        }
    }
    return { success: false };
};

function formBuilderPath(formId: string, searchParams: URLSearchParams): string {
    return mergeEmbedParamsForAppHref(
        `/app/form-builder?formId=${encodeURIComponent(formId)}`,
        searchParams,
    );
}

function FormUpgradeBanner({
    requiredPlan,
    message,
    ui,
}: {
    requiredPlan: "Standard" | "Enterprise";
    message: string;
    ui: ReturnType<typeof getFormConfigUiStrings>;
}) {
    const navigate = useNavigate();
    return (
        <s-section>
            <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="base">
                <s-stack gap="small-200">
                    <s-stack direction="inline" gap="small" alignItems="center">
                        <s-heading>{ui.unlockFeatures}</s-heading>
                        <s-badge tone="info">{requiredPlan}+</s-badge>
                    </s-stack>
                    <s-paragraph color="subdued">{message}</s-paragraph>
                </s-stack>
                <s-button
                    variant="secondary"
                    onClick={() => navigate("/app/pricing")}
                >
                    {ui.upgradePlan}
                </s-button>
            </s-stack>
        </s-section>
    );
}

function FormConfigListLoading({ ui }: { ui: ReturnType<typeof getFormConfigUiStrings> }) {
    return (
        <s-section>
            <s-stack direction="inline" gap="small" alignItems="center">
                <s-spinner accessibilityLabel={ui.loadingForms} />
                <s-text color="subdued">{ui.loadingForms}</s-text>
            </s-stack>
        </s-section>
    );
}

type FormConfigDataViewProps = {
    forms: FormConfigItem[];
    themeEditorUrl: string;
    merchantPlan: MerchantPlanId;
    navigate: ReturnType<typeof useNavigate>;
    onCopyFormId: (formId: string) => void;
    onDeleteClick: (form: FormConfigItem) => void;
    onBulkDeleteClick: (forms: FormConfigItem[]) => void;
    onCloneForm: (form: FormConfigItem) => void;
    onExportForm: (form: FormConfigItem) => void;
    onOpenCreate: () => void;
    onSetFormsEnabled: (formIds: string[], enabled: boolean) => void;
    settingFormsEnabled: boolean;
    selectionResetKey: number;
    basicBlocksNewForm: boolean;
    ui: ReturnType<typeof getFormConfigUiStrings>;
    ioUi: ReturnType<typeof getFormConfigIoUiStrings>;
};

function FormConfigDataView({
    forms,
    themeEditorUrl,
    merchantPlan,
    navigate,
    onCopyFormId,
    onDeleteClick,
    onBulkDeleteClick,
    onCloneForm,
    onExportForm,
    onOpenCreate,
    onSetFormsEnabled,
    settingFormsEnabled,
    selectionResetKey,
    basicBlocksNewForm,
    ui,
    ioUi,
}: FormConfigDataViewProps) {
    const [searchParams] = useSearchParams();
    const formBuilderHref = useCallback(
        (formId: string) => formBuilderPath(formId, searchParams),
        [searchParams],
    );
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const selectableIds = useMemo(
        () => forms.filter((f) => !f.lockedByPlan).map((f) => f.id),
        [forms],
    );
    const allPageSelected =
        selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));
    const somePageSelected =
        selectableIds.some((id) => selectedIds.has(id)) && !allPageSelected;
    const selectedResources = useMemo(() => [...selectedIds], [selectedIds]);

    useEffect(() => {
        const allowed = new Set(selectableIds);
        setSelectedIds((prev) => {
            const next = new Set([...prev].filter((id) => allowed.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [selectableIds]);

    useEffect(() => {
        if (selectionResetKey > 0) setSelectedIds(new Set());
    }, [selectionResetKey]);

    const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

    const toggleRowSelected = useCallback((id: string, checked: boolean) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
        });
    }, []);

    const handleSelectAllOnPage = useCallback(
        (checked: boolean) => {
            setSelectedIds(checked ? new Set(selectableIds) : new Set());
        },
        [selectableIds],
    );

    return (
        <s-stack gap="base">
            {merchantPlan === "basic" && forms.length >= 1 && (
                <FormUpgradeBanner
                    requiredPlan="Standard"
                    message={ui.upgradeMoreFormsBody}
                    ui={ui}
                />
            )}
            {forms.length > 0 && (
                <s-banner tone="info">
                    <s-stack gap="small">
                        <s-paragraph>{ui.themeBannerBody}</s-paragraph>
                        <s-stack direction="inline" gap="small">
                            <s-button href={themeEditorUrl} target="_blank">
                                {ui.customizeTheme}
                            </s-button>
                        </s-stack>
                    </s-stack>
                </s-banner>
            )}
            {!forms.length ? (
                <s-section>
                    <s-stack gap="base" alignItems="center">
                        <s-heading>{ui.noForms}</s-heading>
                        <s-paragraph color="subdued">{ui.noFormsBody}</s-paragraph>
                        <s-button variant="primary" disabled={basicBlocksNewForm} onClick={onOpenCreate}>
                            {ui.createForm}
                        </s-button>
                        {basicBlocksNewForm && (
                            <FormUpgradeBanner
                                requiredPlan="Standard"
                                message={ui.basicOneFormBanner}
                                ui={ui}
                            />
                        )}
                    </s-stack>
                </s-section>
            ) : (
                <s-section padding="none">
                    <s-table>
                        <s-table-header-row>
                            <s-table-header listSlot="primary">
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-checkbox
                                        label={ui.selectAllFormsAria}
                                        labelAccessibilityVisibility="exclusive"
                                        checked={allPageSelected}
                                        indeterminate={somePageSelected}
                                        disabled={
                                            selectableIds.length === 0 || settingFormsEnabled
                                        }
                                        onChange={(e: Event) => {
                                            handleSelectAllOnPage(readPolarisCheckboxChecked(e));
                                        }}
                                    />
                                    {selectedResources.length > 0 ? (
                                        <>
                                            <s-text type="strong">
                                                {ui.selectedCount.replace(
                                                    "{count}",
                                                    String(selectedResources.length),
                                                )}
                                            </s-text>
                                            <s-button
                                                type="button"
                                                variant="tertiary"
                                                icon="chevron-down"
                                                commandFor="form-bulk-actions-menu"
                                                accessibilityLabel={ui.bulkActionsAria}
                                                loading={settingFormsEnabled}
                                                disabled={settingFormsEnabled}
                                            />
                                            <s-menu
                                                id="form-bulk-actions-menu"
                                                accessibilityLabel={ui.bulkActionsAria}
                                            >
                                                <s-button
                                                    type="button"
                                                    icon="check-circle"
                                                    disabled={settingFormsEnabled}
                                                    onClick={() =>
                                                        onSetFormsEnabled(selectedResources, true)
                                                    }
                                                >
                                                    {ui.enableSelected}
                                                </s-button>
                                                <s-button
                                                    type="button"
                                                    icon="x-circle"
                                                    disabled={settingFormsEnabled}
                                                    onClick={() =>
                                                        onSetFormsEnabled(selectedResources, false)
                                                    }
                                                >
                                                    {ui.disableSelected}
                                                </s-button>
                                                <s-button
                                                    type="button"
                                                    icon="delete"
                                                    tone="critical"
                                                    disabled={settingFormsEnabled}
                                                    onClick={() => {
                                                        const selectedForms = forms.filter((f) =>
                                                            selectedIds.has(f.id),
                                                        );
                                                        if (selectedForms.length) {
                                                            onBulkDeleteClick(selectedForms);
                                                        }
                                                    }}
                                                >
                                                    {ui.deleteSelected}
                                                </s-button>
                                                <s-button
                                                    type="button"
                                                    icon="x"
                                                    disabled={settingFormsEnabled}
                                                    onClick={clearSelection}
                                                >
                                                    {ui.clearSelection}
                                                </s-button>
                                            </s-menu>
                                        </>
                                    ) : (
                                        <s-text>{ui.colName}</s-text>
                                    )}
                                </s-stack>
                            </s-table-header>
                            <s-table-header listSlot="labeled">{ui.colFormId}</s-table-header>
                            <s-table-header listSlot="labeled">{ui.colFormType}</s-table-header>
                            <s-table-header listSlot="secondary">{ui.colStatus}</s-table-header>
                            <s-table-header listSlot="inline">{ui.colActions}</s-table-header>
                        </s-table-header-row>
                        <s-table-body>
                            {forms.map((form) => {
                                const checkboxId = `form-select-${form.id}`;
                                const rowSelected = selectedIds.has(form.id);
                                return (
                                    <s-table-row
                                        key={form.id}
                                        clickDelegate={form.lockedByPlan ? undefined : checkboxId}
                                    >
                                        <s-table-cell>
                                            <s-stack
                                                direction="inline"
                                                gap="small"
                                                alignItems="center"
                                            >
                                                <s-checkbox
                                                    id={checkboxId}
                                                    label={ui.selectFormAria.replace(
                                                        "{name}",
                                                        form.name,
                                                    )}
                                                    labelAccessibilityVisibility="exclusive"
                                                    checked={rowSelected}
                                                    disabled={
                                                        form.lockedByPlan || settingFormsEnabled
                                                    }
                                                    onChange={(e: Event) => {
                                                        toggleRowSelected(
                                                            form.id,
                                                            readPolarisCheckboxChecked(e),
                                                        );
                                                    }}
                                                />
                                                {form.lockedByPlan ? (
                                                    <s-text>{form.name}</s-text>
                                                ) : (
                                                    <s-link
                                                        href={formBuilderHref(form.id)}
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            navigate(formBuilderHref(form.id));
                                                        }}
                                                    >
                                                        {form.name}
                                                    </s-link>
                                                )}
                                            </s-stack>
                                        </s-table-cell>
                                        <s-table-cell>
                                            <s-stack
                                                direction="inline"
                                                gap="small-200"
                                                alignItems="center"
                                            >
                                                <s-text color="subdued">{form.id}</s-text>
                                                <s-button
                                                    variant="tertiary"
                                                    icon="clipboard"
                                                    accessibilityLabel={ui.copyFormIdAria}
                                                    onClick={() => onCopyFormId(form.id)}
                                                />
                                            </s-stack>
                                        </s-table-cell>
                                        <s-table-cell>
                                            <s-badge tone="info">
                                                {formTypeLabelFromConfig(form.formType, ui)}
                                            </s-badge>
                                        </s-table-cell>
                                        <s-table-cell>
                                            {form.lockedByPlan ? (
                                                <s-badge tone="warning">{ui.lockedBasic}</s-badge>
                                            ) : (
                                                <s-badge
                                                    tone={
                                                        form.status === "enabled"
                                                            ? "success"
                                                            : "info"
                                                    }
                                                >
                                                    {form.status === "enabled"
                                                        ? ui.enabled
                                                        : ui.disabled}
                                                </s-badge>
                                            )}
                                        </s-table-cell>
                                        <s-table-cell>
                                            <s-stack
                                                direction="inline"
                                                gap="small-200"
                                                alignItems="center"
                                            >
                                                <s-button
                                                    variant="tertiary"
                                                    icon="edit"
                                                    accessibilityLabel={
                                                        form.lockedByPlan
                                                            ? ui.editFormUpgradeAria
                                                            : ui.editFormAria
                                                    }
                                                    disabled={form.lockedByPlan}
                                                    onClick={() => navigate(formBuilderHref(form.id))}
                                                />
                                                <s-button
                                                    variant="tertiary"
                                                    icon="duplicate"
                                                    accessibilityLabel={
                                                        basicBlocksNewForm
                                                            ? ui.cloneFormUpgradeAria
                                                            : ui.cloneFormAria
                                                    }
                                                    disabled={basicBlocksNewForm}
                                                    onClick={() => onCloneForm(form)}
                                                />
                                                <s-button
                                                    variant="tertiary"
                                                    icon="export"
                                                    accessibilityLabel={ioUi.exportFormAria}
                                                    disabled={form.lockedByPlan}
                                                    onClick={() => onExportForm(form)}
                                                />
                                                <s-button
                                                    variant="tertiary"
                                                    icon="delete"
                                                    tone="critical"
                                                    accessibilityLabel={ui.deleteFormAria}
                                                    onClick={() => onDeleteClick(form)}
                                                />
                                            </s-stack>
                                        </s-table-cell>
                                    </s-table-row>
                                );
                            })}
                        </s-table-body>
                    </s-table>
                </s-section>
            )}
        </s-stack>
    );
}

export default function FormConfig() {
    const adminUi = useAdminUiStrings();
    const adminUiLanguage = useAdminUiLanguage();
    const fcUi = getFormConfigUiStrings(adminUiLanguage);
    const templateUi = getTemplateGalleryUiStrings(adminUiLanguage);
    const ioUi = getFormConfigIoUiStrings(adminUiLanguage);
    const { forms, themeEditorUrl, merchantPlan, formCount, templateCatalog } =
        useLoaderData<FormConfigLoaderData>();
    const previewFetcher = useFetcher<{ ok?: boolean; id?: string; fields?: Array<{
        key: string;
        type: string;
        label: string;
        required: boolean;
        step: number;
        hasValidation: boolean;
        hasConditional: boolean;
        options?: string[];
        placeholder?: string;
        helpText?: string;
        width?: "30" | "50" | "100";
    }> }>();
    const [templatePreviews, setTemplatePreviews] = useState<Record<string, { fields: NonNullable<typeof previewFetcher.data>["fields"] }>>({});
    const actionData = useActionData<{
        success?: boolean;
        clonedFormId?: string;
        createdFormId?: string;
        importedFormId?: string;
        exported?: boolean;
        exportFilename?: string;
        exportJson?: string;
        importPreviewReady?: boolean;
        importPreview?: ImportPreviewSummary | null;
        importRawJson?: string;
        importErrors?: string[];
        deduped?: boolean;
        deleted?: boolean;
        deletedCount?: number;
        formsEnabledUpdated?: boolean;
        enabled?: boolean;
        updatedCount?: number;
        error?: string;
        code?: string;
    }>();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const searchParamsRef = useRef(searchParams);
    searchParamsRef.current = searchParams;
    const submit = useSubmit();
    const navigation = useNavigation();
    const revalidator = useRevalidator();
    const shopify = useAppBridge();

    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>("blank");
    const [previewTemplateId, setPreviewTemplateId] = useState<string | null>(null);
    useEffect(() => {
        if (!previewTemplateId || previewTemplateId === "blank") return;
        if (templatePreviews[previewTemplateId]) return;
        previewFetcher.load(`/app/api/form-template-preview?id=${encodeURIComponent(previewTemplateId)}`);
        // Fetch the selected template preview only when the merchant opens it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [previewTemplateId]);
    useEffect(() => {
        const payload = previewFetcher.data;
        if (!payload?.ok || !payload.id || !payload.fields) return;
        setTemplatePreviews((current) =>
            current[payload.id!] ? current : { ...current, [payload.id!]: { fields: payload.fields } },
        );
    }, [previewFetcher.data]);
    const [formSelectionResetKey, setFormSelectionResetKey] = useState(0);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [formsToDelete, setFormsToDelete] = useState<FormConfigItem[]>([]);
    const [importPreview, setImportPreview] = useState<ImportPreviewSummary | null>(null);
    const [importRawJson, setImportRawJson] = useState<string>("");
    const [importFileName, setImportFileName] = useState<string>("");
    const [importFileSizeBytes, setImportFileSizeBytes] = useState<number | null>(null);
    const [importErrors, setImportErrors] = useState<string[]>([]);
    const createInFlightRef = useRef(false);
    const importInFlightRef = useRef(false);
    const lastIdempotencyKeyRef = useRef<string | null>(null);
    const lastImportIdempotencyKeyRef = useRef<string | null>(null);

    const createModalRef = useRef<OverlayModalElement | null>(null);
    const deleteModalRef = useRef<OverlayModalElement | null>(null);
    const creatingFromTemplate =
        navigation.state !== "idle" &&
        navigation.formData?.get("intent") === "createFromTemplate";
    const importingForm =
        navigation.state !== "idle" && navigation.formData?.get("intent") === "importForm";
    const previewingImport =
        navigation.state !== "idle" && navigation.formData?.get("intent") === "previewImport";
    const settingFormsEnabled =
        navigation.state !== "idle" &&
        navigation.formData?.get("intent") === "setFormsEnabled";

    useEffect(() => {
        const el = createModalRef.current;
        if (!el) return;
        if (createModalOpen) el.showOverlay?.();
        else el.hideOverlay?.();
    }, [createModalOpen]);

    useEffect(() => {
        const el = deleteModalRef.current;
        if (!el) return;
        if (deleteModalOpen) el.showOverlay?.();
        else el.hideOverlay?.();
    }, [deleteModalOpen]);

    const handleBack = useCallback(() => {
        if (window.history.length > 1) {
            navigate(-1);
        } else {
            navigate("/app/customers");
        }
    }, [navigate]);

    const handleCopyFormId = useCallback(
        (formId: string) => {
            void navigator.clipboard.writeText(formId).then(() => {
                shopify.toast.show(fcUi.formIdCopiedToast);
            });
        },
        [shopify, fcUi.formIdCopiedToast],
    );

    const handleDeleteClick = useCallback((form: FormConfigItem) => {
        setFormsToDelete([form]);
        setDeleteModalOpen(true);
    }, []);

    const handleBulkDeleteClick = useCallback((forms: FormConfigItem[]) => {
        if (!forms.length) return;
        setFormsToDelete(forms);
        setDeleteModalOpen(true);
    }, []);

    const handleDeleteConfirm = useCallback(() => {
        if (!formsToDelete.length) return;
        const fd = new FormData();
        fd.set("intent", "delete");
        if (formsToDelete.length === 1) {
            fd.set("formId", formsToDelete[0].id);
        } else {
            fd.set("formIds", JSON.stringify(formsToDelete.map((f) => f.id)));
        }
        submit(fd, { method: "post" });
        setDeleteModalOpen(false);
        setFormsToDelete([]);
    }, [formsToDelete, submit]);

    const handleCloneForm = useCallback(
        (form: FormConfigItem) => {
            const fd = new FormData();
            fd.set("intent", "clone");
            fd.set("formId", form.id);
            submit(fd, { method: "post" });
        },
        [submit],
    );

    useEffect(() => {
        if (actionData?.success && actionData?.clonedFormId) {
            revalidator.revalidate();
            shopify.toast.show(fcUi.formClonedToast);
        } else if (actionData?.success && actionData?.deleted) {
            setFormSelectionResetKey((k) => k + 1);
            revalidator.revalidate();
            const deletedCount = Number(actionData.deletedCount || 1);
            shopify.toast.show(
                deletedCount > 1
                    ? fcUi.formsDeletedToast.replace("{count}", String(deletedCount))
                    : fcUi.formDeletedToast,
            );
        } else if (actionData?.success && actionData?.formsEnabledUpdated) {
            setFormSelectionResetKey((k) => k + 1);
            revalidator.revalidate();
            const count = Number(actionData.updatedCount || 0);
            const toast =
                actionData.enabled === false
                    ? fcUi.formsDisabledToast.replace("{count}", String(count))
                    : fcUi.formsEnabledToast.replace("{count}", String(count));
            shopify.toast.show(toast);
        } else if (actionData?.success && actionData?.createdFormId) {
            createInFlightRef.current = false;
            lastIdempotencyKeyRef.current = null;
            setCreateModalOpen(false);
            setSelectedTemplateId("blank");
            setPreviewTemplateId(null);
            shopify.toast.show(templateUi.formCreatedToast);
            navigate(formBuilderPath(actionData.createdFormId, searchParamsRef.current));
        } else if (actionData?.success && actionData?.importedFormId) {
            importInFlightRef.current = false;
            lastImportIdempotencyKeyRef.current = null;
            setImportModalOpen(false);
            setImportPreview(null);
            setImportRawJson("");
            setImportFileName("");
            setImportFileSizeBytes(null);
            setImportErrors([]);
            shopify.toast.show(ioUi.importSuccessToast);
            navigate(formBuilderPath(actionData.importedFormId, searchParamsRef.current));
        } else if (actionData?.success && actionData?.exported && actionData.exportJson) {
            try {
                const blob = new Blob([actionData.exportJson], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = actionData.exportFilename || "approvefy-form-v1.json";
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                shopify.toast.show(ioUi.exportSuccessToast);
            } catch {
                shopify.toast.show("Could not download export file.", { isError: true });
            }
        } else if (actionData?.success && actionData?.importPreviewReady && actionData.importPreview) {
            setImportPreview(actionData.importPreview);
            setImportRawJson(actionData.importRawJson || "");
            setImportErrors([]);
        }
    }, [
        actionData?.success,
        actionData?.clonedFormId,
        actionData?.createdFormId,
        actionData?.importedFormId,
        actionData?.exported,
        actionData?.exportJson,
        actionData?.exportFilename,
        actionData?.importPreviewReady,
        actionData?.importPreview,
        actionData?.importRawJson,
        actionData?.deleted,
        actionData?.deletedCount,
        actionData?.formsEnabledUpdated,
        actionData?.enabled,
        actionData?.updatedCount,
        revalidator,
        shopify,
        navigate,
        fcUi.formClonedToast,
        fcUi.formDeletedToast,
        fcUi.formsDeletedToast,
        fcUi.formsEnabledToast,
        fcUi.formsDisabledToast,
        templateUi.formCreatedToast,
        ioUi.importSuccessToast,
        ioUi.exportSuccessToast,
    ]);

    useEffect(() => {
        if (actionData?.error) {
            createInFlightRef.current = false;
            importInFlightRef.current = false;
            if (Array.isArray(actionData.importErrors) && actionData.importErrors.length) {
                setImportErrors(actionData.importErrors);
            }
            if (actionData.importPreview) setImportPreview(actionData.importPreview);
            shopify.toast.show(actionData.error, { isError: true });
        }
    }, [actionData?.error, actionData?.importErrors, actionData?.importPreview, shopify]);

    useEffect(() => {
        if (navigation.state === "idle") {
            createInFlightRef.current = false;
            importInFlightRef.current = false;
        }
    }, [navigation.state]);

    const basicBlocksNewForm = merchantPlan === "basic" && formCount >= 1;

    const resetCreateModalState = useCallback(() => {
        setSelectedTemplateId("blank");
        setPreviewTemplateId(null);
    }, []);

    const handleOpenCreate = useCallback(() => {
        createInFlightRef.current = false;
        lastIdempotencyKeyRef.current = null;
        resetCreateModalState();
        setCreateModalOpen(true);
    }, [resetCreateModalState]);

    const createTargetId = previewTemplateId || selectedTemplateId;
    const createTargetGate = createTargetId
        ? evaluateTemplatePlanAccess(createTargetId, merchantPlan)
        : { ok: false as const, message: "" };
    const createDisabled =
        basicBlocksNewForm ||
        creatingFromTemplate ||
        !createTargetId ||
        !createTargetGate.ok;
    const previewDisabled = !selectedTemplateId || creatingFromTemplate;

    const handleCreateFromTemplate = useCallback(
        (templateId: string) => {
            if (basicBlocksNewForm || createInFlightRef.current || creatingFromTemplate) return;
            createInFlightRef.current = true;
            const idempotencyKey =
                lastIdempotencyKeyRef.current ||
                (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
            lastIdempotencyKeyRef.current = idempotencyKey;
            const fd = new FormData();
            fd.set("intent", "createFromTemplate");
            fd.set("templateId", templateId);
            fd.set("idempotencyKey", idempotencyKey);
            submit(fd, { method: "post" });
        },
        [basicBlocksNewForm, creatingFromTemplate, submit],
    );

    const handleSetFormsEnabled = useCallback(
        (formIds: string[], enabled: boolean) => {
            if (!formIds.length || settingFormsEnabled) return;
            const fd = new FormData();
            fd.set("intent", "setFormsEnabled");
            fd.set("enabled", enabled ? "true" : "false");
            fd.set("formIds", JSON.stringify(formIds));
            submit(fd, { method: "post" });
        },
        [settingFormsEnabled, submit],
    );

    const handleExportForm = useCallback(
        (form: FormConfigItem) => {
            shopify.toast.show(ioUi.exportSavedOnlyNotice);
            const fd = new FormData();
            fd.set("intent", "export");
            fd.set("formId", form.id);
            submit(fd, { method: "post" });
        },
        [submit, shopify, ioUi.exportSavedOnlyNotice],
    );

    const handleOpenImport = useCallback(() => {
        setImportPreview(null);
        setImportRawJson("");
        setImportFileName("");
        setImportFileSizeBytes(null);
        setImportErrors([]);
        importInFlightRef.current = false;
        lastImportIdempotencyKeyRef.current = null;
        setImportModalOpen(true);
    }, []);

    const handleClearImportSelection = useCallback(() => {
        setImportPreview(null);
        setImportRawJson("");
        setImportFileName("");
        setImportFileSizeBytes(null);
        setImportErrors([]);
        lastImportIdempotencyKeyRef.current = null;
    }, []);

    const handleImportFileAccepted = useCallback(
        async (file: File) => {
            if (file.size > PORTABLE_FORM_MAX_BYTES) {
                setImportErrors([ioUi.importFileTooLarge]);
                setImportPreview(null);
                setImportRawJson("");
                setImportFileName("");
                setImportFileSizeBytes(null);
                return;
            }
            const text = await file.text();
            setImportFileName(file.name);
            setImportFileSizeBytes(file.size);
            setImportRawJson(text);
            setImportPreview(null);
            setImportErrors([]);
            const fd = new FormData();
            fd.set("intent", "previewImport");
            fd.set("rawJson", text);
            submit(fd, { method: "post" });
        },
        [submit, ioUi.importFileTooLarge],
    );

    const handleConfirmImport = useCallback(() => {
        if (!importRawJson || importInFlightRef.current || importingForm) return;
        if (!importPreview?.ok) return;
        importInFlightRef.current = true;
        const idempotencyKey =
            lastImportIdempotencyKeyRef.current ||
            (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `imp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
        lastImportIdempotencyKeyRef.current = idempotencyKey;
        const fd = new FormData();
        fd.set("intent", "importForm");
        fd.set("rawJson", importRawJson);
        fd.set("idempotencyKey", idempotencyKey);
        fd.set("mergeTranslations", "1");
        submit(fd, { method: "post" });
    }, [importRawJson, importPreview, importingForm, submit]);

    return (
        <s-page heading={fcUi.pageTitle} inlineSize="base">
            <s-button slot="breadcrumb-actions" onClick={handleBack}>
                {adminUi.back}
            </s-button>
            <s-button
                slot="secondary-actions"
                variant="secondary"
                icon="import"
                disabled={basicBlocksNewForm}
                onClick={handleOpenImport}
            >
                {ioUi.importForm}
            </s-button>
            <s-button
                slot="primary-action"
                variant="primary"
                icon="plus"
                disabled={basicBlocksNewForm}
                onClick={handleOpenCreate}
            >
                {fcUi.createForm}
            </s-button>

            <Suspense fallback={<FormConfigListLoading ui={fcUi} />}>
                <Await
                    resolve={forms}
                    errorElement={
                        <s-banner tone="critical" heading={fcUi.loadErrorHeading}>
                            <s-paragraph>{fcUi.refreshTryAgain}</s-paragraph>
                        </s-banner>
                    }
                >
                    {(resolvedForms) => (
                        <FormConfigDataView
                            forms={resolvedForms}
                            themeEditorUrl={themeEditorUrl}
                            merchantPlan={merchantPlan}
                            navigate={navigate}
                            onCopyFormId={handleCopyFormId}
                            onDeleteClick={handleDeleteClick}
                            onBulkDeleteClick={handleBulkDeleteClick}
                            onCloneForm={handleCloneForm}
                            onExportForm={handleExportForm}
                            onOpenCreate={handleOpenCreate}
                            onSetFormsEnabled={handleSetFormsEnabled}
                            settingFormsEnabled={settingFormsEnabled}
                            selectionResetKey={formSelectionResetKey}
                            basicBlocksNewForm={basicBlocksNewForm}
                            ui={fcUi}
                            ioUi={ioUi}
                        />
                    )}
                </Await>
            </Suspense>

            <s-modal
                id="delete-form-modal"
                ref={(el) => {
                    deleteModalRef.current = el as OverlayModalElement | null;
                }}
                heading={fcUi.deleteForm}
                onHide={() => {
                    setDeleteModalOpen(false);
                    setFormsToDelete([]);
                }}
            >
                <s-paragraph>
                    {formsToDelete.length > 1
                        ? fcUi.deleteConfirmCount.replace(
                              "{count}",
                              String(formsToDelete.length),
                          )
                        : fcUi.deleteConfirmNamed.replace(
                              "{name}",
                              formsToDelete[0]?.name ?? "",
                          )}
                </s-paragraph>
                <s-button
                    slot="secondary-actions"
                    commandFor="delete-form-modal"
                    command="--hide"
                    onClick={() => {
                        setDeleteModalOpen(false);
                        setFormsToDelete([]);
                    }}
                >
                    {fcUi.cancel}
                </s-button>
                <s-button
                    slot="primary-action"
                    variant="primary"
                    tone="critical"
                    onClick={handleDeleteConfirm}
                >
                    {formsToDelete.length > 1 ? fcUi.deleteSelected : fcUi.confirm}
                </s-button>
            </s-modal>

            <ImportFormModal
                open={importModalOpen}
                onOpenChange={(next) => {
                    if (!next) handleClearImportSelection();
                    setImportModalOpen(next);
                }}
                blockedByPlan={basicBlocksNewForm}
                importing={importingForm}
                previewing={previewingImport}
                importPreview={importPreview}
                importRawJson={importRawJson}
                importFileName={importFileName}
                importFileSizeBytes={importFileSizeBytes}
                importErrors={importErrors}
                ioUi={ioUi}
                cancelLabel={fcUi.cancel}
                onFileAccepted={(file) => {
                    void handleImportFileAccepted(file);
                }}
                onClearSelection={handleClearImportSelection}
                onConfirmImport={handleConfirmImport}
            />

            <s-modal
                id="create-form-modal"
                ref={(el) => {
                    createModalRef.current = el as OverlayModalElement | null;
                }}
                heading={
                    previewTemplateId ? templateUi.previewHeading : fcUi.createFormModal
                }
                size="large"
                onHide={() => {
                    if (creatingFromTemplate) return;
                    setCreateModalOpen(false);
                    resetCreateModalState();
                }}
            >
                {basicBlocksNewForm ? (
                    <s-banner tone="info" heading={fcUi.upgradeCreateHeading}>
                        <s-paragraph>{fcUi.upgradeCreateBody}</s-paragraph>
                        <s-button
                            onClick={() => {
                                setCreateModalOpen(false);
                                resetCreateModalState();
                                navigate("/app/pricing");
                            }}
                        >
                            {fcUi.upgradePlan}
                        </s-button>
                    </s-banner>
                ) : null}
                <RegistrationFormTemplateGallery
                    templates={templateCatalog}
                    previews={Object.fromEntries(
                        Object.entries(templatePreviews).map(([id, payload]) => [
                            id,
                            { fields: payload.fields || [] },
                        ]),
                    )}
                    merchantPlan={merchantPlan}
                    adminLang={adminUiLanguage}
                    ui={templateUi}
                    basicBlocksNewForm={basicBlocksNewForm}
                    creating={creatingFromTemplate}
                    active={createModalOpen}
                    selectedId={selectedTemplateId}
                    previewId={previewTemplateId}
                    onSelect={setSelectedTemplateId}
                    onUpgrade={() => {
                        setCreateModalOpen(false);
                        resetCreateModalState();
                        navigate("/app/pricing");
                    }}
                />
                {previewTemplateId ? (
                    <>
                        <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            disabled={creatingFromTemplate}
                            onClick={() => setPreviewTemplateId(null)}
                        >
                            {templateUi.backToGallery}
                        </s-button>
                        <s-button
                            slot="primary-action"
                            variant="primary"
                            disabled={createDisabled}
                            loading={creatingFromTemplate}
                            onClick={() => {
                                if (previewTemplateId) {
                                    handleCreateFromTemplate(previewTemplateId);
                                }
                            }}
                        >
                            {creatingFromTemplate
                                ? templateUi.creatingForm
                                : templateUi.useThisTemplate}
                        </s-button>
                    </>
                ) : (
                    <>
                        <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            commandFor="create-form-modal"
                            command="--hide"
                            disabled={creatingFromTemplate}
                            onClick={() => {
                                setCreateModalOpen(false);
                                resetCreateModalState();
                            }}
                        >
                            {fcUi.cancel}
                        </s-button>
                        <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            disabled={previewDisabled}
                            onClick={() => {
                                if (selectedTemplateId) setPreviewTemplateId(selectedTemplateId);
                            }}
                        >
                            {templateUi.previewTemplate}
                        </s-button>
                        <s-button
                            slot="primary-action"
                            variant="primary"
                            disabled={createDisabled}
                            loading={creatingFromTemplate}
                            onClick={() => {
                                if (selectedTemplateId) {
                                    handleCreateFromTemplate(selectedTemplateId);
                                }
                            }}
                        >
                            {creatingFromTemplate
                                ? templateUi.creatingForm
                                : templateUi.createFromTemplate}
                        </s-button>
                    </>
                )}
            </s-modal>
        </s-page>
    );
}
