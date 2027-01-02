import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { useLoaderData, useActionData, useNavigation, useNavigate, Form, useFetcher, redirect, useRouteError } from "react-router";
import { AppErrorPage } from "../components/AppErrorPage";
import { ShopifyAuthBoundary } from "../components/ShopifyAuthBoundary";
import { shouldUseShopifyBoundary } from "../lib/route-error";
import { useState, useEffect, useCallback, useRef, useMemo, Fragment } from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import { getCustomerDetailUiStrings } from "../lib/customer-detail-admin-ui-i18n";
import { canPreviewCustomerFile, fetchCustomerFilePreview } from "../lib/customer-file-preview";
import { CustomerApprovalActivity } from "../components/CustomerApprovalActivity";
import {
  customerActionErrorKeyFromEnglish,
  resolveCustomerActionMessage,
  type CustomerActionNoticeKey,
} from "../lib/customer-action-ui-i18n";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { DATE_TIME_DEFAULT, formatDateForRender, useHydrated } from "../lib/hydration-safe-date";
import { PageBreadcrumbLink } from "../components/PageBreadcrumbLink";
import { authenticate } from "../shopify.server";
import {
  getRegistrationDetails,
  updateRegistrationDetails,
  approveCustomer,
  denyCustomer,
  updateShopifyCustomer,
  deleteCustomer,
  applyMarketingConsentToShopifyCustomer,
} from "../models/approval.server";
import { getShopNameAndEmail } from "../lib/shop-meta.server";
import { sendRejectionEmail } from "../lib/rejection-email.server";
import { sendApprovalEmail } from "../lib/approval-email.server";
import { inviteClassicCustomerIfNotEnabled } from "../lib/classic-account-activation.server";
import { resolveStorefrontCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "../lib/storefront-auth";
import {
  describeApprovalStatusForAdmin,
  readWorkflowMeta,
  sanitizeDiagnosticMessage,
  type ApprovefyV2WorkflowMeta,
} from "../lib/b2b-approval-state";
import { planCustomerListRowActions } from "../lib/customer-list-row-actions";
import {
  dispatchRegistrationNotification,
  reconcileCompanyRegistration,
  syncPendingCheckoutGrantOutbox,
} from "../lib/b2b-approval-engine.server";
import {
  buildCustomDataLabels,
  buildRegistrationAdminLayout,
  getRegistrationFormFieldsForRegistration,
  type RegistrationDetailLayoutItem,
} from "../lib/form-config-labels.server";
import { resolveCountryCode, COUNTRY_ENTRIES } from "../lib/country-code";
import { hydrateCustomDataAliasesOntoCanonicalKeys } from "../lib/custom-field-key-compat";
import {
  normalizeRegistrationPhone,
  ensureE164RegistrationPhone,
  validateRegistrationFormFields,
  validateStoredRegistrationPhone,
} from "../lib/registration-phone";
import { resolveMerchantPlanForAdmin } from "../lib/merchant-plan.server";
import type { MerchantPlanId } from "../lib/merchant-plan";
import { planAllowsResendApprovalEmail } from "../lib/plan-limits";
import { isInternalRegistrationCustomDataKey } from "../lib/form-customer-tags";
import {
  B2B_TAX_SETTING_OPTIONS,
  buildPaymentTermsSelectOptions,
  readB2bCompanyAdminSettings,
  writeB2bCompanyAdminSettings,
  normalizeB2bInternalCustomDataKeys,
  type B2bTaxSetting,
} from "../lib/b2b-company-admin-settings";
import {
  parseShopCatalogAssignmentDefault,
  readCatalogAssignmentRecord,
  readRegistrationCountryCode,
  resolveCatalogAssignmentSelection,
  type CatalogAssignmentMethod,
  type CatalogAssignmentRecord,
} from "../lib/b2b-catalog-assignment";
import {
  applyCatalogAssignment,
  inspectB2bCatalogCapabilities,
  mergeCatalogAssignmentFromForm,
  saveShopCatalogAssignmentDefault,
} from "../lib/b2b-catalog-assignment.server";
import { getB2bAccessSettingsForShop } from "../lib/b2b-persistence.server";
import { B2bCatalogMarketSection } from "../components/B2bCatalogMarketSection";
import {
  registrationIsCompanyForm,
  resolveShopifyCustomerIdForRegistration,
} from "../lib/shopify-company.server";
import {
  getMarketingOptIns,
  ADMIN_NEWSLETTER_CUSTOM_DATA_KEY,
  marketingOptInsToSerialized,
  normalizeNewsletterChannelEnabled,
  normalizeNewsletterChannelOrder,
  parseNewsletterSelectedChannels,
  resolveNewsletterLabelsByChannel,
  serializeNewsletterSelectedChannels,
  stashMarketingOptInsInCustomData,
  type MarketingChannel,
} from "../lib/marketing-consent";
import { appendPersonalDataAccessLog } from "../lib/personal-data-access-log.server";

type RegistrationLite = NonNullable<
  Awaited<ReturnType<typeof getRegistrationDetails>>
>;

type OverlayModalElement = HTMLElement & {
  showOverlay?: () => void;
  hideOverlay?: () => void;
};

function readFieldValue(event: Event): string {
  const el = event.currentTarget as unknown as { value?: string };
  return el.value ?? "";
}

function readCheckboxChecked(event: Event): boolean {
  const el = event.currentTarget as unknown as { checked?: boolean };
  return Boolean(el.checked);
}

function readChoiceListValues(event: Event): string[] {
  const el = event.currentTarget as unknown as { values?: string[] };
  return Array.isArray(el.values) ? el.values : [];
}

const REGISTRATION_COLUMN_FIELDS = new Set([
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
]);

type AuditLogItem = {
  id: string;
  eventType: string;
  previousState: string | null;
  newState: string | null;
  outcome: string;
  errorCode: string | null;
  actorType: string;
  createdAt: string;
  operationId: string | null;
};

type LoaderData =
  | { errorKey: "missingIdOrShop" | "customerNotFound" | "loadDetailsFailed" }
  | (Omit<RegistrationLite, "createdAt" | "reviewedAt" | "approvalVerifiedAt" | "approvalLeaseExpiresAt"> & {
      id: string;
      createdAt: string;
      reviewedAt: string | null;
      approvalVerifiedAt: string | null;
      approvalLeaseExpiresAt: string | null;
      customDataLabels: Record<string, string>;
      registrationLayout: RegistrationDetailLayoutItem[];
      merchantPlan: MerchantPlanId;
      classicCustomerAccounts: boolean;
      isCompanyRegistration: boolean;
      paymentTermsOptions: { label: string; value: string }[];
      b2bCompanySettings: ReturnType<typeof readB2bCompanyAdminSettings> | null;
      b2bCatalogAssignment: CatalogAssignmentRecord | null;
      b2bCatalogCapabilities: {
        planDisplayName: string | null;
        b2bCompaniesAccessible: boolean;
        directCatalogsSupported: boolean;
      } | null;
      workflowMeta: ApprovefyV2WorkflowMeta;
      recentAuditLogs: AuditLogItem[];
    });

type ActionJson = {
  success: boolean;
  error?: string;
  notice?: string;
  resendRejection?: boolean;
  resendApproval?: boolean;
  workflowAction?: string;
};
function isActionJson(
  data: unknown
): data is ActionJson {
  return typeof data === "object" && data !== null && !(data instanceof Response);
}

function mergeRegistrationCustomDataFromForm(
  existingCustomData: Record<string, unknown>,
  formData: FormData,
  isCompanyForm: boolean,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existingCustomData };

  for (const [key, value] of formData.entries()) {
    if (typeof key === "string" && key.startsWith("customData.") && typeof value === "string") {
      const subKey = key.slice("customData.".length);
      if (subKey === "country") {
        const trimmedCountry = value.trim();
        merged[subKey] = trimmedCountry ? (resolveCountryCode(trimmedCountry) || trimmedCountry) : "";
      } else {
        merged[subKey] = value;
      }
    }
  }

  if (isCompanyForm) {
    writeB2bCompanyAdminSettings(merged, {
      paymentTermsTemplateId: String(formData.get("b2bPaymentTermsTemplateId") ?? ""),
      editableShippingAddress: formData.get("b2bEditableShippingAddress") === "true",
      checkoutToDraft: formData.get("b2bCheckoutToDraft") === "true",
      taxSetting: String(formData.get("b2bTaxSetting") ?? "collect_unless_exemptions") as B2bTaxSetting,
      taxRegistrationId: String(formData.get("b2bTaxRegistrationId") ?? ""),
    });
    mergeCatalogAssignmentFromForm(merged, formData);
    normalizeB2bInternalCustomDataKeys(merged);
  }

  // Keep approve-time marketing flags in sync when admin edits newsletter checkboxes.
  const stringMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (typeof value === "string") stringMap[key] = value;
    else if (value != null) stringMap[key] = JSON.stringify(value);
  }
  stashMarketingOptInsInCustomData(stringMap, getMarketingOptIns(merged));
  for (const key of [
    "_approvefyMarketingEmail",
    "_approvefyMarketingSms",
    "_approvefyMarketingWhatsapp",
  ] as const) {
    if (stringMap[key]) merged[key] = stringMap[key];
    else delete merged[key];
  }

  return merged;
}

/** Resolve ISO-2 country code to a display name for help text only — never replace the stored value. */
function countryDisplayNameHint(isoCode: string, label: string): string | null {
  if (
    typeof isoCode !== "string" ||
    isoCode.length !== 2 ||
    !/^[A-Z]{2}$/.test(isoCode) ||
    !/country/i.test(label)
  ) {
    return null;
  }
  try {
    const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    const fullName = regionNames.of(isoCode);
    return fullName && fullName !== isoCode ? fullName : null;
  } catch {
    return null;
  }
}

function normalizeCustomDataValueForText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          const primitives = (parsed as unknown[]).filter(
            (item) =>
              item !== null &&
              (typeof item === "string" ||
                typeof item === "number" ||
                typeof item === "boolean")
          );
          if (primitives.length > 0 && primitives.length === (parsed as unknown[]).length) {
            return primitives.map((item) => String(item)).join("\n");
          }
        }
      } catch {
        // not JSON or not an array of primitives – fall through to raw string
      }
    }
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

type FileEntry = { name?: string; size?: number; type?: string; url?: string; data?: string };

/** Shared parsing for customData values (text vs file metadata) on the customer detail form. */
function parseCustomDataValueForAdmin(value: unknown): {
  fileList: FileEntry[];
  isFileField: boolean;
  plainText: string;
} {
  let fileList: FileEntry[] = [];
  let isFileField = false;
  let plainText = "";

  const normalizeFiles = (raw: unknown): FileEntry[] => {
    const arr = Array.isArray(raw) ? raw : [raw];
    const first = arr[0] as Record<string, unknown> | null;
    if (first && (first.url || first.data)) {
      return arr as FileEntry[];
    }
    return [];
  };

  if (value !== null && typeof value === "object") {
    if (Array.isArray(value)) {
      const primitives = (value as unknown[]).filter(
        (item) =>
          item !== null &&
          (typeof item === "string" || typeof item === "number" || typeof item === "boolean")
      );
      if (primitives.length > 0 && primitives.length === value.length) {
        plainText = primitives.map((item) => String(item)).join("\n");
      } else {
        const files = normalizeFiles(value);
        if (files.length > 0) {
          fileList = files;
          isFileField = true;
        } else {
          plainText = JSON.stringify(value);
        }
      }
    } else {
      const files = normalizeFiles(value);
      if (files.length > 0) {
        fileList = files;
        isFileField = true;
      } else {
        plainText = JSON.stringify(value);
      }
    }
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        const files = normalizeFiles(parsed);
        if (files.length > 0) {
          fileList = files;
          isFileField = true;
        } else if (Array.isArray(parsed)) {
          const primitives = (parsed as unknown[]).filter(
            (item) =>
              item !== null &&
              (typeof item === "string" || typeof item === "number" || typeof item === "boolean")
          );
          if (primitives.length > 0 && primitives.length === parsed.length) {
            plainText = primitives.map((item) => String(item)).join("\n");
          } else {
            plainText = trimmed;
          }
        } else {
          plainText = trimmed;
        }
      } catch {
        plainText = value;
      }
    } else {
      plainText = value;
    }
  } else {
    plainText = value != null ? String(value) : "";
  }

  return { fileList, isFileField, plainText };
}

type RegistrationFormState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  note: string;
  status: string;
  customDataValues: Record<string, string>;
};

function buildCustomDataValuesFromLoader(
  data: Exclude<LoaderData, { errorKey: string }>,
): Record<string, string> {
  const cd =
    data.customData && typeof data.customData === "object" && !Array.isArray(data.customData)
      ? (data.customData as Record<string, unknown>)
      : null;

  if (!cd && data.registrationLayout.length === 0) return {};

  const initial: Record<string, string> = {};
  const obj = cd ?? {};
  if (data.registrationLayout.length === 0) {
    Object.entries(obj).forEach(([key, value]) => {
      if (value == null) return;
      const normalized = normalizeCustomDataValueForText(value);
      if (normalized !== "") initial[key] = normalized;
    });
  } else {
    Object.entries(obj).forEach(([key, value]) => {
      initial[key] = normalizeCustomDataValueForText(value);
    });
    for (const item of data.registrationLayout) {
      if (item.kind !== "field") continue;
      if (REGISTRATION_COLUMN_FIELDS.has(item.apiKey)) continue;
      if (!(item.apiKey in initial)) initial[item.apiKey] = "";
    }
  }

  const hasStorefrontNewsletter = data.registrationLayout.some(
    (item) => item.kind === "field" && item.fieldType === "newsletter",
  );
  const hasPublicNewsletterKey = Object.keys(initial).some(
    (key) =>
      !isInternalRegistrationCustomDataKey(key) &&
      (/newsletter/i.test(key) || /marketing/i.test(key)),
  );
  if (!hasStorefrontNewsletter && !hasPublicNewsletterKey) {
    const stored = initial[ADMIN_NEWSLETTER_CUSTOM_DATA_KEY];
    initial[ADMIN_NEWSLETTER_CUSTOM_DATA_KEY] =
      stored && stored.trim()
        ? stored
        : marketingOptInsToSerialized(getMarketingOptIns(data.customData));
  }

  return initial;
}

function resolveNewsletterAdminField(
  data: Exclude<LoaderData, { errorKey: string }>,
): Extract<RegistrationDetailLayoutItem, { kind: "field" }> {
  const fromLayout = data.registrationLayout.find(
    (item) => item.kind === "field" && item.fieldType === "newsletter",
  );
  if (fromLayout && fromLayout.kind === "field") {
    return fromLayout;
  }

  const cd =
    data.customData && typeof data.customData === "object" && !Array.isArray(data.customData)
      ? (data.customData as Record<string, unknown>)
      : null;
  if (cd) {
    for (const key of Object.keys(cd)) {
      if (isInternalRegistrationCustomDataKey(key)) continue;
      if (!/newsletter/i.test(key) && !/marketing/i.test(key)) continue;
      return {
        kind: "field",
        fieldType: "newsletter",
        apiKey: key,
        label: data.customDataLabels?.[key] ?? "Newsletter",
      };
    }
  }

  return {
    kind: "field",
    fieldType: "newsletter",
    apiKey: ADMIN_NEWSLETTER_CUSTOM_DATA_KEY,
    label: "Newsletter",
  };
}

function registrationFormStateFromLoader(data: LoaderData): RegistrationFormState {
  if ("errorKey" in data) {
    return {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      company: "",
      note: "",
      status: "pending",
      customDataValues: {},
    };
  }
  return {
    firstName: data.firstName ?? "",
    lastName: data.lastName ?? "",
    email: data.email ?? "",
    phone: data.phone ?? "",
    company: data.company ?? "",
    note: data.note ?? "",
    status: data.status ?? "pending",
    customDataValues: buildCustomDataValuesFromLoader(data),
  };
}

function registrationLoaderRevision(data: LoaderData): string {
  if ("errorKey" in data) return "";
  return [
    data.id,
    data.firstName ?? "",
    data.lastName ?? "",
    data.email ?? "",
    data.phone ?? "",
    data.company ?? "",
    data.note ?? "",
    data.status ?? "",
    data.createdAt,
    data.reviewedAt ?? "",
    JSON.stringify(data.customData ?? null),
    String(data.registrationLayout.length),
    data.isCompanyRegistration ? JSON.stringify(data.b2bCompanySettings ?? null) : "",
    data.isCompanyRegistration ? JSON.stringify(data.b2bCatalogAssignment ?? null) : "",
  ].join("\0");
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const rawId = params.id;
  if (!rawId || !shop) {
    return { errorKey: "missingIdOrShop" as const };
  }
  const id = decodeURIComponent(rawId);

  try {
    const [details, merchantPlan, customerAccountsVersion] = await Promise.all([
      getRegistrationDetails(id, shop),
      resolveMerchantPlanForAdmin(admin, shop),
      resolveStorefrontCustomerAccountsVersion(admin, shop),
    ]);
    if (!details) {
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "view_detail",
        resourceType: "registration",
        resourceId: id,
        outcome: "denied",
        metadata: { reason: "not_found" },
      });
      return { errorKey: "customerNotFound" as const };
    }

    await appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "view_detail",
      resourceType: "registration",
      resourceId: details.registrationId,
      outcome: "success",
      metadata: { status: details.status },
    });

    const isCompanyRegistration = registrationIsCompanyForm(details.customData);

    const effectiveFormFields = await getRegistrationFormFieldsForRegistration(
      shop,
      details.customData,
      admin,
    );

    const rawCustomData =
      details.customData &&
      typeof details.customData === "object" &&
      !Array.isArray(details.customData)
        ? (details.customData as Record<string, unknown>)
        : null;
    // Read-only in-memory hydrate for display/edit forms. Does not persist.
    // Unambiguous unique-slug legacy values surface under canonical keys; orphans stay intact.
    const hydratedCustomData = hydrateCustomDataAliasesOntoCanonicalKeys(
      rawCustomData,
      effectiveFormFields,
    );

    const resolvedCustomDataLabels = buildCustomDataLabels(effectiveFormFields);
    const resolvedRegistrationLayout = buildRegistrationAdminLayout(
      effectiveFormFields,
      hydratedCustomData,
    );

    const paymentTermsOptions = isCompanyRegistration
      ? buildPaymentTermsSelectOptions([])
      : [];

    const b2bCompanySettings = isCompanyRegistration
      ? readB2bCompanyAdminSettings(details.customData)
      : null;

    let b2bCatalogAssignment: CatalogAssignmentRecord | null = null;
    let b2bCatalogCapabilities: {
      planDisplayName: string | null;
      b2bCompaniesAccessible: boolean;
      directCatalogsSupported: boolean;
    } | null = null;
    if (isCompanyRegistration) {
      const { settings } = await getB2bAccessSettingsForShop(shop);
      const shopDefault = parseShopCatalogAssignmentDefault(settings.catalogAssignmentDefault);
      const stored = readCatalogAssignmentRecord(details.customData);
      const selection = resolveCatalogAssignmentSelection(details.customData, shopDefault);
      b2bCatalogAssignment = {
        ...stored,
        ...selection,
      };
      if (
        details.status !== "approved" &&
        selection.method === "market" &&
        !readRegistrationCountryCode(details.customData)
      ) {
        b2bCatalogAssignment.addressWarning =
          b2bCatalogAssignment.addressWarning ||
          "This B2B market matches company locations by country. Add a shipping or billing country before approval.";
      }
      try {
        b2bCatalogCapabilities = await inspectB2bCatalogCapabilities(admin, shop);
      } catch {
        b2bCatalogCapabilities = {
          planDisplayName: null,
          b2bCompaniesAccessible: false,
          directCatalogsSupported: false,
        };
      }
    }

    const workflowMeta = readWorkflowMeta(details.customData);
    const recentAuditLogs: AuditLogItem[] = [];

    return {
      id: params.id ?? "",
      ...details,
      customData: hydratedCustomData,
      createdAt: details.createdAt.toISOString(),
      reviewedAt: details.reviewedAt?.toISOString() ?? null,
      approvalVerifiedAt: details.approvalVerifiedAt?.toISOString() ?? null,
      approvalLeaseExpiresAt: details.approvalLeaseExpiresAt?.toISOString() ?? null,
      customDataLabels: resolvedCustomDataLabels,
      registrationLayout: resolvedRegistrationLayout,
      merchantPlan,
      classicCustomerAccounts: isClassicCustomerAccounts(customerAccountsVersion),
      isCompanyRegistration,
      paymentTermsOptions,
      b2bCompanySettings,
      b2bCatalogAssignment,
      b2bCatalogCapabilities,
      workflowMeta,
      recentAuditLogs,
    };
  } catch (error) {
    console.error("Error loading customer details", error);
    return { errorKey: "loadDetailsFailed" as const };
  }
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const rawId = params.id;
  if (!rawId || !shop) {
    return { success: false, errorKey: "missingIdOrShop" as const };
  }
  const id = decodeURIComponent(rawId);
  if (request.method !== "POST") return { success: false, errorKey: "invalidMethod" as const };

  try {
    const formData = await request.formData();
    const intent = formData.get("intent");

    const currentRegistration = await getRegistrationDetails(id, shop);
    if (!currentRegistration) {
      return { success: false, errorKey: "customerNotFound" as const };
    }

    if (intent === "delete") {
      const rawMode = (formData.get("deleteMode") as string | null)?.trim() || "both";
      const deleteMode = rawMode === "shopify" || rawMode === "app" || rawMode === "both" ? rawMode : "both";
      await deleteCustomer(admin, id, deleteMode, shop);
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "delete",
        resourceType: "registration",
        resourceId: currentRegistration.registrationId,
        outcome: "success",
        metadata: { deleteMode },
      });
      return redirect("/app/customers");
    }

    if (intent === "resendRejection") {
      const dispatch = await dispatchRegistrationNotification(admin, {
        shop,
        registrationId: currentRegistration.registrationId,
        kind: "rejection",
        operationId: `resend_rej_${Date.now()}`,
        actorType: "merchant_admin",
        isManualResend: true,
      });
      return {
        success: dispatch.status === "sent",
        errorKey:
          dispatch.status === "sent"
            ? undefined
            : dispatch.reason === "Rejection email is disabled in Settings."
              ? ("rejectionEmailDisabled" as const)
              : ("couldNotSendRejection" as const),
        resendRejection: true,
      };
    }

    if (intent === "resendApproval") {
      if (String(currentRegistration.status || "").toLowerCase() !== "approved") {
        return {
          success: false,
          errorKey: "couldNotSendApproval" as const,
          resendApproval: true,
        };
      }
      const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
      if (!planAllowsResendApprovalEmail(merchantPlan)) {
        return {
          success: false,
          errorKey: "resendRequiresUpgrade" as const,
          resendApproval: true,
        };
      }
      const dispatch = await dispatchRegistrationNotification(admin, {
        shop,
        registrationId: currentRegistration.registrationId,
        kind: "approval",
        operationId: `resend_app_${Date.now()}`,
        actorType: "merchant_admin",
        isManualResend: true,
      });
      return {
        success: dispatch.status === "sent",
        errorKey:
          dispatch.status === "sent"
            ? undefined
            : dispatch.reason === "Approval email is disabled in Settings."
              ? ("approvalEmailDisabled" as const)
              : ("couldNotSendApproval" as const),
        resendApproval: true,
      };
    }

    if (intent === "retryGrantSync") {
      try {
        const result = await syncPendingCheckoutGrantOutbox(admin, {
          shop,
          registrationId: currentRegistration.registrationId,
          actorType: "merchant_admin",
          actorId: session?.id ?? "merchant-admin",
          sendNotification: true,
        });
        if (!result.ok) {
          return {
            success: false,
            errorKey: "grantSyncFailed" as const,
            error: sanitizeDiagnosticMessage(result.safeError || ""),
            workflowAction: "retryGrantSync",
          };
        }
        return {
          success: true,
          noticeKey: (result.recovered
            ? "grantSyncPending"
            : "grantSyncAlready") as CustomerActionNoticeKey,
          workflowAction: "retryGrantSync",
        };
      } catch (err) {
        return {
          success: false,
          errorKey: "grantSyncFailed" as const,
          error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : ""),
          workflowAction: "retryGrantSync",
        };
      }
    }

    if (intent === "retryCatalogSync") {
      try {
        if (!registrationIsCompanyForm(currentRegistration.customData)) {
          return { success: false, error: "Catalog assignment is only available for company registrations." };
        }
        const customData = {
          ...((currentRegistration.customData as Record<string, unknown>) || {}),
        };
        const locationId =
          currentRegistration.shopifyCompanyLocationId ||
          readB2bCompanyAdminSettings(customData).shopifyCompanyLocationId;
        if (currentRegistration.status !== "approved" || !locationId) {
          return {
            success: false,
            error: "Approve this company customer before retrying catalog synchronization.",
          };
        }
        const result = await applyCatalogAssignment({
          admin,
          shop,
          customData,
          companyLocationId: locationId,
          assignAddressFromRegistration: true,
        });
        await updateRegistrationDetails(id, shop, { customData });
        return {
          success: result.syncStatus === "synchronized" || result.syncStatus === "skipped",
          notice:
            result.syncStatus === "synchronized" || result.syncStatus === "skipped"
              ? "Catalog synchronization completed."
              : undefined,
          error:
            result.syncStatus === "synchronized" || result.syncStatus === "skipped"
              ? undefined
              : result.lastError || "Catalog synchronization failed.",
          workflowAction: "retryCatalogSync",
        };
      } catch (err) {
        return {
          success: false,
          error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : ""),
          workflowAction: "retryCatalogSync",
        };
      }
    }

    if (intent === "retryApproval") {
      try {
        await approveCustomer(admin, `db-${currentRegistration.registrationId}`, shop, session?.accessToken ?? "", {
          actorType: "merchant_admin",
          sendNotification: true,
        });
        return {
          success: true,
          noticeKey: "companyApprovalVerified" as const,
          workflowAction: "retryApproval",
        };
      } catch (err) {
        return {
          success: false,
          errorKey: "approvalRetryFailed" as const,
          error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : ""),
          workflowAction: "retryApproval",
        };
      }
    }

    if (intent === "resolveCompanyAssociation") {
      const resolutionMode = String(formData.get("resolutionMode") || "").trim();
      const selectedCompanyId = String(formData.get("selectedCompanyId") || "").trim() || null;
      const selectedCompanyLocationId =
        String(formData.get("selectedCompanyLocationId") || "").trim() || null;
      const companyResolution =
        resolutionMode === "create_separate"
          ? { createSeparateCompany: true }
          : {
              selectedCompanyId,
              selectedCompanyLocationId,
              createSeparateCompany: false,
            };
      try {
        await approveCustomer(admin, `db-${currentRegistration.registrationId}`, shop, session?.accessToken ?? "", {
          actorType: "merchant_admin",
          sendNotification: true,
          companyResolution,
        });
        return {
          success: true,
          noticeKey: "companyAssociationVerified" as const,
          workflowAction: "resolveCompanyAssociation",
        };
      } catch (err) {
        return {
          success: false,
          errorKey: "companyAssociationFailed" as const,
          error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : ""),
          workflowAction: "resolveCompanyAssociation",
        };
      }
    }

    if (intent === "revokeApproval" || intent === "retryRevocation") {
      try {
        const res = await denyCustomer(admin, `db-${currentRegistration.registrationId}`, shop, {
          actorType: "merchant_admin",
          sendNotification: true,
        });
        return {
          success: true,
          noticeKey: res.safeNotice ? undefined : ("revokeSuccess" as const),
          notice: res.safeNotice || undefined,
          workflowAction: intent,
        };
      } catch (err) {
        return {
          success: false,
          errorKey: "revokeFailed" as const,
          error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : ""),
          workflowAction: intent,
        };
      }
    }

    if (intent === "refreshVerification") {
      const rec = await reconcileCompanyRegistration(admin, {
        shop,
        registrationId: currentRegistration.registrationId,
        actorType: "merchant_admin",
        persistFindings: true,
      });
      return {
        success: rec.verified,
        notice: rec.verified ? rec.safeSummary : undefined,
        error: rec.verified ? undefined : rec.safeSummary,
        workflowAction: "refreshVerification",
      };
    }

    if (intent !== "save") return { success: false, errorKey: "invalidIntent" as const };

    const newStatus = formData.get("status") as string;
    const isCompanyForm = registrationIsCompanyForm(currentRegistration.customData);
    // Already-approved edits stay in the app DB only — do not push profile/B2B changes to Shopify.
    const isAlreadyApproved = currentRegistration.status === "approved";

    const phoneRaw = (formData.get("phone") as string) || "";
    const formValidationError = validateRegistrationFormFields({
      firstName: String(formData.get("firstName") ?? ""),
      lastName: String(formData.get("lastName") ?? ""),
      email: String(formData.get("email") ?? currentRegistration.email ?? ""),
      phone: phoneRaw,
      company: String(formData.get("company") ?? ""),
      isCompanyRegistration: isCompanyForm,
    });
    if (formValidationError) {
      return { success: false, error: formValidationError };
    }

    const phoneNormalized = ensureE164RegistrationPhone(phoneRaw) || null;

    const existingCustomData = (currentRegistration.customData as Record<string, unknown>) || {};
    const mergedCustomData = mergeRegistrationCustomDataFromForm(
      existingCustomData,
      formData,
      isCompanyForm,
    );

    const registrationPatch = {
      firstName: (formData.get("firstName") as string)?.trim() ?? "",
      lastName: (formData.get("lastName") as string)?.trim() ?? "",
      phone: phoneNormalized,
      company: ((formData.get("company") as string) || "").trim() || null,
      customData: mergedCustomData,
    };

    let approvalActivationUrl: string | null = null;
    let approvedShopifyCustomerId: string | null = null;
    let notificationHandledByEngine = false;
    let engineNotice: string | undefined;

    // Unified approval transition via the shared Phase 04 engine
    if (newStatus === "approved" && !isAlreadyApproved) {
      try {
        const approveTargetId = isCompanyForm ? `db-${currentRegistration.registrationId}` : id;
        const approveResult = await approveCustomer(admin, approveTargetId, shop, session?.accessToken ?? "", {
          registrationPatch,
          actorType: "merchant_admin",
          sendNotification: isCompanyForm,
        });
        if (approveResult.activationUrl) approvalActivationUrl = approveResult.activationUrl;
        if (approveResult.shopifyCustomerId) {
          approvedShopifyCustomerId = approveResult.shopifyCustomerId;
        }
        if (approveResult.notificationHandled) {
          notificationHandledByEngine = true;
        }
        if (approveResult.shopifyCompanyId) {
          writeB2bCompanyAdminSettings(mergedCustomData, {
            shopifyCompanyId: approveResult.shopifyCompanyId,
          });
        }
        if (approveResult.shopifyCompanyLocationId) {
          writeB2bCompanyAdminSettings(mergedCustomData, {
            shopifyCompanyLocationId: approveResult.shopifyCompanyLocationId,
          });
        }
        if (approveResult.shopifyCompanyContactId) {
          writeB2bCompanyAdminSettings(mergedCustomData, {
            shopifyCompanyContactId: approveResult.shopifyCompanyContactId,
          });
        }
      } catch (err) {
        const message = sanitizeDiagnosticMessage(
          err instanceof Error ? err.message : "Failed to verify approval in Shopify.",
        );
        return { success: false, error: message };
      }
    }

    // Unified rejection / revocation transition via shared Phase 04 engine
    if (newStatus === "denied" && currentRegistration.status !== "denied") {
      try {
        const denyRes = await denyCustomer(admin, `db-${currentRegistration.registrationId}`, shop, {
          actorType: "merchant_admin",
          sendNotification: true,
        });
        notificationHandledByEngine = denyRes.notificationHandled === true;
        engineNotice = denyRes.safeNotice;
      } catch (err) {
        const message = sanitizeDiagnosticMessage(
          err instanceof Error ? err.message : "Failed to reject or revoke customer.",
        );
        return { success: false, error: message };
      }
    }

    // Preserve engine-persisted workflow metadata after ANY approve/deny (company and non-company).
    // Non-company approve also writes customer-metafield sync status into `_approvefyV2Workflow`.
    const freshAfterEngine =
      (newStatus === "approved" && !isAlreadyApproved) ||
      (newStatus === "denied" && currentRegistration.status !== "denied")
        ? await getRegistrationDetails(`db-${currentRegistration.registrationId}`, shop)
        : null;
    const finalCustomDataToSave: Record<string, unknown> = freshAfterEngine?.customData
      ? { ...mergedCustomData, _approvefyV2Workflow: readWorkflowMeta(freshAfterEngine.customData) }
      : mergedCustomData;
    if (freshAfterEngine?.customData) {
      finalCustomDataToSave._approvefyCatalogAssignment = readCatalogAssignmentRecord(
        freshAfterEngine.customData,
      );
    }

    const result = await updateRegistrationDetails(id, shop, {
      firstName: formData.get("firstName") as string,
      lastName: formData.get("lastName") as string,
      email: formData.get("email") as string,
      phone: phoneNormalized,
      company: (formData.get("company") as string) || null,
      note: (formData.get("note") as string) || null,
      status: newStatus,
      customData:
        Object.keys(finalCustomDataToSave).length > 0
          ? (finalCustomDataToSave as Record<string, unknown>)
          : undefined,
    });

    if (result.error) return { success: false, error: result.error };

    if (isCompanyForm) {
      if (formData.get("b2bCatalogUseAsDefault") === "true") {
        const selection = resolveCatalogAssignmentSelection(finalCustomDataToSave, null);
        await saveShopCatalogAssignmentDefault(shop, {
          method: selection.method,
          marketId: selection.marketId,
          catalogId: selection.catalogId,
        });
      }
      if (isAlreadyApproved) {
        const locationId =
          currentRegistration.shopifyCompanyLocationId ||
          readB2bCompanyAdminSettings(finalCustomDataToSave).shopifyCompanyLocationId;
        if (locationId) {
          const catalogResult = await applyCatalogAssignment({
            admin,
            shop,
            customData: finalCustomDataToSave,
            companyLocationId: locationId,
            assignAddressFromRegistration: true,
          });
          await updateRegistrationDetails(id, shop, { customData: finalCustomDataToSave });
          if (catalogResult.syncStatus !== "synchronized" && catalogResult.syncStatus !== "skipped") {
            return {
              success: true,
              notice: catalogResult.lastError || "Customer saved. Catalog synchronization needs attention.",
            };
          }
        }
      }
    }

    // Legacy non-company emails only (company & engine-handled notifications are already dispatched post-commit!)
    if (newStatus === "denied" && !notificationHandledByEngine) {
      const toEmail = currentRegistration.email?.trim();
      if (toEmail) {
        const customerFirstName =
          (formData.get("firstName") as string)?.trim() || currentRegistration.firstName?.trim() || "Customer";
        getShopNameAndEmail(admin, shop)
          .then(({ shopName, shopEmail }) =>
            sendRejectionEmail(shop, toEmail, {
              shopName,
              shopEmail,
              customerFirstName,
              eventKey: `rejection:${currentRegistration.registrationId || id}`,
            })
          )
          .catch((err) => console.error("[Deny] Email send failed:", err));
      }
    }

    const didJustApprove =
      id.startsWith("db-") && currentRegistration.status === "pending" && newStatus === "approved";
    if (newStatus === "approved" && didJustApprove && !notificationHandledByEngine) {
      const toEmail = currentRegistration.email?.trim();
      if (toEmail) {
        const customerFirstName =
          (formData.get("firstName") as string)?.trim() || currentRegistration.firstName?.trim() || "Customer";
        getShopNameAndEmail(admin, shop)
          .then(async ({ shopName, shopEmail }) => {
            const emailed = await sendApprovalEmail(shop, toEmail, {
              shopName,
              shopEmail,
              customerFirstName,
              activationUrl: approvalActivationUrl ?? undefined,
              eventKey: `approval:${currentRegistration.registrationId || id}`,
            });
            const customerGid =
              approvedShopifyCustomerId || currentRegistration.customerId || "";
            if (!emailed.sent && customerGid) {
              await inviteClassicCustomerIfNotEnabled(admin, shop, String(customerGid), {
                registrationStatus: "approved",
              });
            }
          })
          .catch((err) => console.error("[Approve] Email send failed:", err));
      }
    }

    // Legacy non-company Shopify profile sync on non-approved edits
    if (!isCompanyForm && !isAlreadyApproved) {
      const shopifyCustomerId = await resolveShopifyCustomerIdForRegistration(admin, {
        customerId:
          approvedShopifyCustomerId ??
          (id.startsWith("db-") ? currentRegistration.customerId : id),
        email: currentRegistration.email,
      });
      if (shopifyCustomerId) {
        const firstName = (formData.get("firstName") as string)?.trim() ?? "";
        const lastName = (formData.get("lastName") as string)?.trim() ?? "";
        const phone = phoneNormalized;
        const company = (formData.get("company") as string)?.trim() || null;
        const note = (formData.get("note") as string)?.trim() || null;
        const updateResult = await updateShopifyCustomer(admin, shop, shopifyCustomerId, {
          firstName,
          lastName,
          phone,
          note,
          company,
          customData:
            Object.keys(finalCustomDataToSave).length > 0
              ? (finalCustomDataToSave as Record<string, string>)
              : undefined,
        });
        if (updateResult.error) return { success: false, error: updateResult.error };

        // Never force opt-outs on ordinary detail Save — preserve Shopify subscriptions the
        // customer already had. Approve-time and explicit newsletter edits use opt-in-only.
        const marketingOptIns = getMarketingOptIns(finalCustomDataToSave);
        await applyMarketingConsentToShopifyCustomer(
          admin,
          shopifyCustomerId,
          marketingOptIns,
          Boolean((phone || "").trim()),
          {
            shopDomain: shop,
            accessToken: session?.accessToken ?? "",
            mode: "explicit_opt_in_only",
          },
        );
      }
    }

    return { success: true, ...(engineNotice ? { notice: engineNotice } : {}) };
  } catch (error) {
    console.error("Error saving customer details", error);
    return { success: false, errorKey: "saveDetailsFailed" as const };
  }
};

export default function CustomerDetailPage() {
  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const cdUi = useMemo(() => getCustomerDetailUiStrings(adminUiLanguage), [adminUiLanguage]);
  const data = useLoaderData<LoaderData>();
  const hydrated = useHydrated();
  const actionData = useActionData<Awaited<ReturnType<typeof action>>>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const fetcher = useFetcher<Awaited<ReturnType<typeof action>>>();
  const workflowFetcher = useFetcher<Awaited<ReturnType<typeof action>>>();
  const deleteFetcher = useFetcher();
  const activityFetcher = useFetcher<{ ok?: boolean; logs?: AuditLogItem[] }>();
  const paymentTermsFetcher = useFetcher<{ ok?: boolean; options?: { label: string; value: string }[] }>();
  const catalogOptionsFetcher = useFetcher<{
    ok?: boolean;
    markets?: Array<{ id: string; name: string; catalogs?: Array<{ title: string }> }>;
    catalogs?: Array<{ id: string; title: string }>;
    error?: string | null;
  }>();
  const isSaving = navigation.state === "submitting";
  const isWorkflowBusy = workflowFetcher.state !== "idle";
  const resendResult =
    fetcher.data && isActionJson(fetcher.data) && fetcher.data.resendRejection
      ? fetcher.data
      : null;
  const resendApprovalResult =
    fetcher.data && isActionJson(fetcher.data) && fetcher.data.resendApproval
      ? fetcher.data
      : null;
  const isResendingRejection =
    fetcher.state !== "idle" && fetcher.formData?.get("intent") === "resendRejection";
  const isResendingApproval =
    fetcher.state !== "idle" && fetcher.formData?.get("intent") === "resendApproval";
  const mapActionMessage = useCallback(
    (payload: {
      errorKey?: string;
      noticeKey?: CustomerActionNoticeKey;
      error?: string;
      notice?: string;
    }) =>
      resolveCustomerActionMessage(adminUiLanguage, {
        errorKey: payload.errorKey as Parameters<typeof resolveCustomerActionMessage>[1]["errorKey"],
        noticeKey: payload.noticeKey,
        error: payload.error,
        notice: payload.notice,
      }) ||
      (payload.error
        ? resolveCustomerActionMessage(adminUiLanguage, {
            errorKey: customerActionErrorKeyFromEnglish(payload.error),
            error: payload.error,
          })
        : null),
    [adminUiLanguage],
  );

  const isRejectionEmailDisabled =
    resendResult?.errorKey === "rejectionEmailDisabled" ||
    resendResult?.error === "Rejection email is disabled in Settings.";
  const isApprovalEmailDisabled =
    resendApprovalResult?.errorKey === "approvalEmailDisabled" ||
    resendApprovalResult?.error === "Approval email is disabled in Settings.";
  const [showResendSuccessBanner, setShowResendSuccessBanner] = useState(true);
  const [showResendErrorBanner, setShowResendErrorBanner] = useState(true);
  const [showResendApprovalSuccessBanner, setShowResendApprovalSuccessBanner] = useState(true);
  const [showResendApprovalErrorBanner, setShowResendApprovalErrorBanner] = useState(true);
  const [saveBanner, setSaveBanner] = useState<{
    tone: "success" | "critical";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (resendResult) {
      setShowResendSuccessBanner(true);
      setShowResendErrorBanner(true);
    }
  }, [resendResult]);

  useEffect(() => {
    if (resendApprovalResult) {
      setShowResendApprovalSuccessBanner(true);
      setShowResendApprovalErrorBanner(true);
    }
  }, [resendApprovalResult]);

  useEffect(() => {
    if (!workflowFetcher.data || !isActionJson(workflowFetcher.data)) return;
    if (workflowFetcher.data.success) {
      const noticeMsg = mapActionMessage(workflowFetcher.data as Parameters<typeof mapActionMessage>[0]);
      setSaveBanner({
        tone: "success",
        message: noticeMsg || cdUi.statusUpdated,
      });
      return;
    }
  const errMsg = mapActionMessage(workflowFetcher.data as Parameters<typeof mapActionMessage>[0]);
    if (errMsg) {
      setSaveBanner({ tone: "critical", message: errMsg });
    }
  }, [workflowFetcher.data, mapActionMessage, cdUi.statusUpdated]);

  useEffect(() => {
    if (!actionData || !isActionJson(actionData)) return;
    if (actionData.resendRejection || actionData.resendApproval) return;
    if (actionData.success) {
      const noticeMsg = mapActionMessage(actionData as Parameters<typeof mapActionMessage>[0]);
      setSaveBanner({
        tone: "success",
        message: noticeMsg || cdUi.detailsSaved,
      });
      return;
    }
    const errMsg = mapActionMessage(actionData as Parameters<typeof mapActionMessage>[0]);
    if (errMsg) {
      setSaveBanner({ tone: "critical", message: errMsg });
      if (!("errorKey" in data)) {
        setStatus(data.status ?? "pending");
      }
    }
  }, [actionData, data, mapActionMessage, cdUi.detailsSaved]);

  useEffect(() => {
    if (!saveBanner) return;
    const timer = window.setTimeout(() => setSaveBanner(null), 3000);
    return () => window.clearTimeout(timer);
  }, [saveBanner]);

  const activeRegistrationParamId = !("errorKey" in data) && typeof data.id === "string" ? data.id : "";

  const buildAuthenticatedFileProxyUrl = useCallback(
    (rawUrl: string, fileName: string, inline = false) => {
      const params = new URLSearchParams({ url: rawUrl, name: fileName });
      if (activeRegistrationParamId) params.set("registrationId", activeRegistrationParamId);
      if (inline) params.set("inline", "1");
      return `/app/download-file?${params.toString()}`;
    },
    [activeRegistrationParamId],
  );

  const handleDownload = useCallback(async (url: string, fileName: string) => {
    try {
      const proxyUrl = buildAuthenticatedFileProxyUrl(url, fileName, false);
      const response = await fetch(proxyUrl, { credentials: "include" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error("Download failed:", err);
      alert(cdUi.downloadFailed);
    }
  }, [buildAuthenticatedFileProxyUrl, cdUi.downloadFailed]);

  const [filePreview, setFilePreview] = useState<{
    registrationId: string; name: string; source: string; url?: string; mime?: string; failed?: boolean;
  } | null>(null);
  const previewModalRef = useRef<OverlayModalElement | null>(null);
  const previewRequestRef = useRef<{ controller: AbortController; url?: string } | null>(null);

  const releasePreview = useCallback(() => {
    const request = previewRequestRef.current;
    previewRequestRef.current = null;
    request?.controller.abort();
    if (request?.url) URL.revokeObjectURL(request.url);
  }, []);

  useEffect(() => {
    setFilePreview(null);
    return releasePreview;
  }, [activeRegistrationParamId, releasePreview]);

  const closeFilePreview = useCallback(() => {
    releasePreview();
    setFilePreview(null);
  }, [releasePreview]);

  const activePreview = filePreview?.registrationId === activeRegistrationParamId ? filePreview : null;
  const previewOpen = activePreview !== null;
  useEffect(() => {
    const modal = previewModalRef.current;
    if (previewOpen) modal?.showOverlay?.();
    else modal?.hideOverlay?.();
  }, [previewOpen]);

  const handleFileView = useCallback(async (source: string, name: string) => {
    releasePreview();
    const request: { controller: AbortController; url?: string } = { controller: new AbortController() };
    previewRequestRef.current = request;
    setFilePreview({ registrationId: activeRegistrationParamId, name, source });
    try {
      const blob = await fetchCustomerFilePreview(
        buildAuthenticatedFileProxyUrl(source, name, true), request.controller.signal,
      );
      if (previewRequestRef.current !== request) return;
      request.url = URL.createObjectURL(blob);
      setFilePreview({ registrationId: activeRegistrationParamId, name, source, url: request.url, mime: blob.type });
    } catch {
      if (previewRequestRef.current === request) setFilePreview({ registrationId: activeRegistrationParamId, name, source, failed: true });
    }
  }, [activeRegistrationParamId, buildAuthenticatedFileProxyUrl, releasePreview]);

  const initialFormState = registrationFormStateFromLoader(data);
  const [firstName, setFirstName] = useState(initialFormState.firstName);
  const [lastName, setLastName] = useState(initialFormState.lastName);
  const [email, setEmail] = useState(initialFormState.email);
  const [phone, setPhone] = useState(initialFormState.phone);
  const [phoneError, setPhoneError] = useState<string | null>(() =>
    initialFormState.phone ? validateStoredRegistrationPhone(initialFormState.phone) : null,
  );
  const [company, setCompany] = useState(initialFormState.company);
  const [note, setNote] = useState(initialFormState.note);
  const [status, setStatus] = useState(initialFormState.status);
  const [customDataValues, setCustomDataValues] = useState<Record<string, string>>(
    initialFormState.customDataValues,
  );
  const initialB2b = !("errorKey" in data) && data.b2bCompanySettings ? data.b2bCompanySettings : null;
  const [b2bPaymentTerms, setB2bPaymentTerms] = useState(initialB2b?.paymentTermsTemplateId ?? "");
  const [b2bEditableShipping, setB2bEditableShipping] = useState(
    initialB2b?.editableShippingAddress ?? false,
  );
  const [b2bCheckoutToDraft, setB2bCheckoutToDraft] = useState(initialB2b?.checkoutToDraft ?? false);
  const [b2bTaxSetting, setB2bTaxSetting] = useState<B2bTaxSetting>(
    initialB2b?.taxSetting ?? "collect_unless_exemptions",
  );
  const [b2bTaxId, setB2bTaxId] = useState(initialB2b?.taxRegistrationId ?? "");
  const initialCatalog =
    !("errorKey" in data) && data.b2bCatalogAssignment ? data.b2bCatalogAssignment : null;
  const [b2bCatalogMethod, setB2bCatalogMethod] = useState<CatalogAssignmentMethod>(
    initialCatalog?.method ?? "none",
  );
  const [b2bCatalogMarketId, setB2bCatalogMarketId] = useState(initialCatalog?.marketId ?? "");
  const [b2bCatalogId, setB2bCatalogId] = useState(initialCatalog?.catalogId ?? "");
  const [b2bCatalogUseAsDefault, setB2bCatalogUseAsDefault] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const deleteModalRef = useRef<OverlayModalElement | null>(null);
  const [showRevokeConfirmModal, setShowRevokeConfirmModal] = useState(false);
  const revokeConfirmModalRef = useRef<OverlayModalElement | null>(null);
  const [showCompanyReviewModal, setShowCompanyReviewModal] = useState(false);
  const companyReviewModalRef = useRef<OverlayModalElement | null>(null);
  const [selectedCompanyOption, setSelectedCompanyOption] = useState<string>("create_separate");
  const [activeSubmitAction, setActiveSubmitAction] = useState<"save" | "approve" | "reject" | null>(null);
  const lastSyncedLoaderRevisionRef = useRef<string | null>(
    "errorKey" in data ? null : registrationLoaderRevision(data),
  );
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if ("errorKey" in data) return;
    const registrationId = data.id;
    if (!registrationId) return;
    activityFetcher.load(`/app/api/customer-activity?id=${encodeURIComponent(registrationId)}`);
    // Load audit history after the essential registration payload is on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, ["errorKey" in data ? "" : data.id]);

  useEffect(() => {
    if ("errorKey" in data || !data.isCompanyRegistration) return;
    paymentTermsFetcher.load("/app/api/payment-terms");
    catalogOptionsFetcher.load("/app/api/b2b-catalog-options");
    // Payment terms templates are only required for company registrations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, ["errorKey" in data ? false : data.isCompanyRegistration]);

  const activityLogs =
    "errorKey" in data
      ? []
      : activityFetcher.data?.ok
        ? activityFetcher.data.logs || []
        : data.recentAuditLogs || [];
  const paymentTermsOptions = (() => {
    if ("errorKey" in data) return [];
    const loaded = paymentTermsFetcher.data?.ok ? paymentTermsFetcher.data.options || [] : data.paymentTermsOptions;
    const saved = data.b2bCompanySettings?.paymentTermsTemplateId || "";
    if (saved && !loaded.some((opt) => opt.value === saved)) {
      return [...loaded, { label: "Saved payment terms", value: saved }];
    }
    return loaded;
  })();

  useEffect(() => {
    const el = deleteModalRef.current;
    if (!el) return;
    if (showDeleteModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showDeleteModal]);

  useEffect(() => {
    const el = revokeConfirmModalRef.current;
    if (!el) return;
    if (showRevokeConfirmModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showRevokeConfirmModal]);

  useEffect(() => {
    const el = companyReviewModalRef.current;
    if (!el) return;
    if (showCompanyReviewModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showCompanyReviewModal]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setActiveSubmitAction(null);
    }
  }, [navigation.state]);

  useEffect(() => {
    if ("errorKey" in data) return;

    const revision = registrationLoaderRevision(data);
    if (lastSyncedLoaderRevisionRef.current === revision) return;
    lastSyncedLoaderRevisionRef.current = revision;

    const next = registrationFormStateFromLoader(data);
    setFirstName(next.firstName);
    setLastName(next.lastName);
    setEmail(next.email);
    setPhone(next.phone);
    setPhoneError(next.phone ? validateStoredRegistrationPhone(next.phone) : null);
    setCompany(next.company);
    setNote(next.note);
    setStatus(next.status);
    setCustomDataValues(next.customDataValues);
    if (data.b2bCompanySettings) {
      setB2bPaymentTerms(data.b2bCompanySettings.paymentTermsTemplateId);
      setB2bEditableShipping(data.b2bCompanySettings.editableShippingAddress);
      setB2bCheckoutToDraft(data.b2bCompanySettings.checkoutToDraft);
      setB2bTaxSetting(data.b2bCompanySettings.taxSetting);
      setB2bTaxId(data.b2bCompanySettings.taxRegistrationId);
    }
    if (data.b2bCatalogAssignment) {
      setB2bCatalogMethod(data.b2bCatalogAssignment.method);
      setB2bCatalogMarketId(data.b2bCatalogAssignment.marketId);
      setB2bCatalogId(data.b2bCatalogAssignment.catalogId);
    }
  }, [data]);

  const hasUnsavedChanges = useMemo(() => {
    if (!lastSyncedLoaderRevisionRef.current || "errorKey" in data) return false;

    const baseEqual =
      firstName === (data.firstName ?? "") &&
      lastName === (data.lastName ?? "") &&
      email === (data.email ?? "") &&
      phone === (data.phone ?? "") &&
      company === (data.company ?? "") &&
      note === (data.note ?? "") &&
      status === (data.status ?? "pending");

    if (!baseEqual) return true;

    const baseCd =
      data.customData && typeof data.customData === "object" && !Array.isArray(data.customData)
        ? (data.customData as Record<string, unknown>)
        : {};

    const keys = new Set([...Object.keys(baseCd), ...Object.keys(customDataValues)]);
    for (const key of keys) {
      if (!(key in baseCd) && key === ADMIN_NEWSLETTER_CUSTOM_DATA_KEY) {
        const currentSerialized =
          customDataValues[key] ?? marketingOptInsToSerialized(getMarketingOptIns(data.customData));
        const savedSerialized = marketingOptInsToSerialized(getMarketingOptIns(data.customData));
        if (currentSerialized !== savedSerialized) return true;
        continue;
      }
      const original = normalizeCustomDataValueForText(baseCd[key]);
      if ((customDataValues[key] ?? original) !== original) return true;
    }

    if (data.isCompanyRegistration && data.b2bCompanySettings) {
      const saved = data.b2bCompanySettings;
      if (b2bPaymentTerms !== saved.paymentTermsTemplateId) return true;
      if (b2bEditableShipping !== saved.editableShippingAddress) return true;
      if (b2bCheckoutToDraft !== saved.checkoutToDraft) return true;
      if (b2bTaxSetting !== saved.taxSetting) return true;
      if (b2bTaxId !== saved.taxRegistrationId) return true;
    }
    if (data.isCompanyRegistration && data.b2bCatalogAssignment) {
      const savedCatalog = data.b2bCatalogAssignment;
      if (b2bCatalogMethod !== savedCatalog.method) return true;
      if (b2bCatalogMarketId !== savedCatalog.marketId) return true;
      if (b2bCatalogId !== savedCatalog.catalogId) return true;
      if (b2bCatalogUseAsDefault) return true;
    }

    return false;
  }, [
    data,
    firstName,
    lastName,
    email,
    phone,
    company,
    note,
    status,
    customDataValues,
    b2bPaymentTerms,
    b2bEditableShipping,
    b2bCheckoutToDraft,
    b2bTaxSetting,
    b2bTaxId,
    b2bCatalogMethod,
    b2bCatalogMarketId,
    b2bCatalogId,
    b2bCatalogUseAsDefault,
  ]);

  const handleDiscard = useCallback(() => {
    if ("errorKey" in data) return;
    const next = registrationFormStateFromLoader(data);
    setFirstName(next.firstName);
    setLastName(next.lastName);
    setEmail(next.email);
    setPhone(next.phone);
    setPhoneError(next.phone ? validateStoredRegistrationPhone(next.phone) : null);
    setCompany(next.company);
    setNote(next.note);
    setStatus(next.status);
    setCustomDataValues(next.customDataValues);
    if (data.b2bCompanySettings) {
      setB2bPaymentTerms(data.b2bCompanySettings.paymentTermsTemplateId);
      setB2bEditableShipping(data.b2bCompanySettings.editableShippingAddress);
      setB2bCheckoutToDraft(data.b2bCompanySettings.checkoutToDraft);
      setB2bTaxSetting(data.b2bCompanySettings.taxSetting);
      setB2bTaxId(data.b2bCompanySettings.taxRegistrationId);
    }
    if (data.b2bCatalogAssignment) {
      setB2bCatalogMethod(data.b2bCatalogAssignment.method);
      setB2bCatalogMarketId(data.b2bCatalogAssignment.marketId);
      setB2bCatalogId(data.b2bCatalogAssignment.catalogId);
      setB2bCatalogUseAsDefault(false);
    }
  }, [data]);

  const handlePhoneChange = (value: string) => {
    const cleaned = ensureE164RegistrationPhone(value) || normalizeRegistrationPhone(value);
    setPhone(cleaned);
    setPhoneError(validateStoredRegistrationPhone(cleaned));
  };

  const registrationValidationError = useMemo(() => {
    if ("errorKey" in data) return null;
    return validateRegistrationFormFields({
      firstName,
      lastName,
      email,
      phone,
      company,
      isCompanyRegistration: data.isCompanyRegistration,
    });
  }, [data, firstName, lastName, email, phone, company]);

  const submitRegistration = useCallback(
    (nextStatus: string, action: "save" | "approve" | "reject") => {
      if (isSaving) return;
      if (registrationValidationError) {
        setSaveBanner({ tone: "critical", message: registrationValidationError });
        setPhoneError(phone ? validateStoredRegistrationPhone(phone) : null);
        return;
      }
      setActiveSubmitAction(action);
      setStatus(nextStatus);
      window.requestAnimationFrame(() => {
        formRef.current?.requestSubmit();
      });
    },
    [isSaving, registrationValidationError, phone],
  );

  const persistedStatus = "errorKey" in data ? "pending" : (data.status ?? "pending");
  const approvalStatusDesc = useMemo(() => {
    if ("errorKey" in data) {
      return describeApprovalStatusForAdmin({
        status: "pending",
        approvalState: "pending",
        isCompanyRegistration: false,
      });
    }
    return describeApprovalStatusForAdmin({
      status: persistedStatus,
      approvalState: data.approvalState,
      approvalError: data.approvalError,
      approvalLeaseExpiresAt: data.approvalLeaseExpiresAt,
      isCompanyRegistration: data.isCompanyRegistration,
    });
  }, [data, persistedStatus]);
  const statusMeta = useMemo(
    () => ({
      label: approvalStatusDesc.badgeLabel,
      badgeTone: approvalStatusDesc.badgeTone,
    }),
    [approvalStatusDesc],
  );
  const isActionLocked = isSaving || isWorkflowBusy || approvalStatusDesc.isOperationActive;
  const detailRowActions = useMemo(() => {
    if ("errorKey" in data) return [];
    return planCustomerListRowActions({
      canApprove: approvalStatusDesc.canApprove,
      canRejectOrRevoke: approvalStatusDesc.canRejectOrRevoke,
      canRetryApproval: approvalStatusDesc.canRetryApproval,
      canRetryRevocation: approvalStatusDesc.canRetryRevocation,
      canRefreshVerification: approvalStatusDesc.canRefreshVerification,
      showGrantSyncRetry: data.approvalState === "grant_sync_pending",
      isApproved: data.status === "approved",
      rowActionLocked: isActionLocked,
    });
  }, [approvalStatusDesc, data, isActionLocked]);

  const focusRegistrationEdit = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    const focusable = form.querySelector<HTMLElement>(
      "input:not([disabled]):not([type='hidden']), textarea:not([disabled]), select:not([disabled])",
    );
    focusable?.focus();
  }, []);

  const useLegacyRegistrationLayout = useMemo(() => {
    if (!data || "errorKey" in data) return true;
    return data.registrationLayout.length === 0;
  }, [data]);

  const newsletterAdminField = useMemo((): Extract<
    RegistrationDetailLayoutItem,
    { kind: "field" }
  > | null => {
    if (!data || "errorKey" in data) return null;
    return resolveNewsletterAdminField(data);
  }, [data]);

  const renderNewsletterChoiceList = (
    apiKey: string,
    label: string,
    helpText: string | undefined,
    rawValue: unknown,
    options: string[] | undefined,
    newsletterChannels: unknown,
    newsletterChannelOrder: unknown,
  ) => {
    const order = normalizeNewsletterChannelOrder(newsletterChannelOrder);
    const enabledMap = normalizeNewsletterChannelEnabled(newsletterChannels);
    const labelsByChannel = resolveNewsletterLabelsByChannel(order, options);
    const stored =
      customDataValues[apiKey] ??
      (typeof rawValue === "string"
        ? rawValue
        : Array.isArray(rawValue)
          ? JSON.stringify(rawValue)
          : "");
    const selected = parseNewsletterSelectedChannels(
      customDataValues[apiKey] !== undefined ? customDataValues[apiKey] : rawValue,
    );
    const choices = order
      .filter((channel) => enabledMap[channel])
      .map((channel) => ({
        label: labelsByChannel[channel],
        value: channel,
      }));

    if (choices.length === 0) {
      return (
        <s-text-area
          key={`newsletter-${apiKey}`}
          label={label}
          details={helpText}
          name={`customData.${apiKey}`}
          value={stored}
          onInput={(e) => {
            const v = readFieldValue(e);
            setCustomDataValues((prev) => ({
              ...prev,
              [apiKey]: v,
            }));
          }}
          autocomplete="off"
          rows={3}
        />
      );
    }

    const selectedValues = selected.filter((channel) =>
      choices.some((choice) => choice.value === channel),
    );

    return (
      <s-stack key={`newsletter-${apiKey}`} gap="small-200">
        <input
          type="hidden"
          name={`customData.${apiKey}`}
          value={serializeNewsletterSelectedChannels(selectedValues)}
        />
        <s-choice-list
          name={`newsletter-choice-${apiKey}`}
          label={label}
          details={helpText}
          multiple
          values={selectedValues}
          onChange={(e) => {
            const next = readChoiceListValues(e);
            const nextSelected = next.filter((value): value is MarketingChannel =>
              value === "email" || value === "sms" || value === "whatsapp",
            );
            setCustomDataValues((prev) => ({
              ...prev,
              [apiKey]: serializeNewsletterSelectedChannels(nextSelected),
            }));
          }}
        >
          {choices.map((choice) => (
            <s-choice key={choice.value} value={choice.value}>
              {choice.label}
            </s-choice>
          ))}
        </s-choice-list>
      </s-stack>
    );
  };

  const renderNewsletterCheckboxRow = (
    apiKey: string,
    label: string,
    helpText: string | undefined,
    rawValue: unknown,
    options: string[] | undefined,
    newsletterChannels: unknown,
    newsletterChannelOrder: unknown,
  ) => {
    const order = normalizeNewsletterChannelOrder(newsletterChannelOrder);
    const enabledMap = normalizeNewsletterChannelEnabled(newsletterChannels);
    const labelsByChannel = resolveNewsletterLabelsByChannel(order, options);
    const selected = parseNewsletterSelectedChannels(
      customDataValues[apiKey] !== undefined ? customDataValues[apiKey] : rawValue,
    );
    const choices = order
      .filter((channel) => enabledMap[channel])
      .map((channel) => ({
        label: labelsByChannel[channel],
        value: channel,
      }));
    const selectedValues = selected.filter((channel) =>
      choices.some((choice) => choice.value === channel),
    );

    if (choices.length === 0) {
      return renderNewsletterChoiceList(
        apiKey,
        label,
        helpText,
        rawValue,
        options,
        newsletterChannels,
        newsletterChannelOrder,
      );
    }

    return (
      <s-section>
        <s-stack gap="small">
          <s-heading>{label || "Newsletter"}</s-heading>
          <input
            type="hidden"
            name={`customData.${apiKey}`}
            value={serializeNewsletterSelectedChannels(selectedValues)}
          />
          <s-stack gap="small-200">
            {choices.map((choice) => (
              <s-checkbox
                key={choice.value}
                label={choice.label}
                checked={selectedValues.includes(choice.value)}
                onChange={(e) => {
                  const checked = readCheckboxChecked(e);
                  const nextSelected = checked
                    ? [...selectedValues.filter((c) => c !== choice.value), choice.value]
                    : selectedValues.filter((c) => c !== choice.value);
                  setCustomDataValues((prev) => ({
                    ...prev,
                    [apiKey]: serializeNewsletterSelectedChannels(nextSelected),
                  }));
                }}
              />
            ))}
          </s-stack>
          {helpText ? (
            <s-paragraph color="subdued">
              {helpText}
            </s-paragraph>
          ) : null}
        </s-stack>
      </s-section>
    );
  };

  const renderOneCustomDataEntry = (key: string, value: unknown) => {
    if (!data || "errorKey" in data) return null;
    const { fileList, isFileField, plainText } = parseCustomDataValueForAdmin(value);
    const label = data.customDataLabels?.[key] ?? key.replace(/_/g, " ");

    const looksLikeNewsletter =
      /newsletter/i.test(key) || /subscribe\s+to\s+newsletter/i.test(label);
    if (!isFileField && looksLikeNewsletter) {
      if (newsletterAdminField?.apiKey === key) {
        return null;
      }
      return renderNewsletterChoiceList(key, label, undefined, value, undefined, undefined, undefined);
    }

    const displayValue = customDataValues[key] ?? plainText;
    const currentValue = displayValue;
    const countryHint =
      typeof currentValue === "string" ? countryDisplayNameHint(currentValue, label) : null;
    const isMultiline = currentValue.includes("\n");

    return (
      <s-stack key={key} gap="small-200">
        <s-text type="strong">
          {label}
          {countryHint ? ` (${countryHint})` : ""}
        </s-text>
        {isFileField ? (
          <s-stack gap="small-200">
            {fileList.map((file, idx) => {
              const fname = file.name || `File ${idx + 1}`;
              const sizeKb = typeof file.size === "number" ? (file.size / 1024).toFixed(1) + " KB" : "";
              const mime = file.type || "";
              const canView = !mime || canPreviewCustomerFile(mime);

              return (
                <s-box
                  key={idx}
                  padding="small"
                  background="subdued"
                  borderRadius="base"
                >
                  <s-stack direction="inline" gap="base" justifyContent="space-between" alignItems="center">
                    <s-stack direction="inline" gap="small" alignItems="center">
                      <s-box padding="small-200" background="base" border="base" borderRadius="base">
                        <s-icon type="file" />
                      </s-box>
                      <s-stack gap="small-400">
                        <s-text type="strong">{fname}</s-text>
                        <s-text color="subdued">
                          {[sizeKb, mime].filter(Boolean).join(" · ")}
                        </s-text>
                      </s-stack>
                    </s-stack>

                    <s-button-group>
                      {file.url ? (
                        <>
                          {canView ? (
                            <s-button slot="secondary-actions" onClick={() => void handleFileView(file.url!, fname)}>
                              {cdUi.viewFile}
                            </s-button>
                          ) : null}
                          <s-button
                            slot="secondary-actions"
                            onClick={() => handleDownload(file.url!, fname)}
                          >
                            {cdUi.download}
                          </s-button>
                        </>
                      ) : (
                        <s-button
                          slot="secondary-actions"
                          href={`/app/customer-file/${encodeURIComponent(data.id as string)}?field=${encodeURIComponent(key)}&index=${idx}`}
                        >
                          {cdUi.download}
                        </s-button>
                      )}
                    </s-button-group>
                  </s-stack>
                </s-box>
              );
            })}
          </s-stack>
        ) : isMultiline ? (
          <s-text-area
            label={label}
            labelAccessibilityVisibility="exclusive"
            name={`customData.${key}`}
            value={currentValue}
            onInput={(e) => {
              const v = readFieldValue(e);
              setCustomDataValues((prev) => ({
                ...prev,
                [key]: v,
              }));
            }}
            autocomplete="off"
            rows={3}
          />
        ) : (
          <s-text-field
            label={label}
            labelAccessibilityVisibility="exclusive"
            name={`customData.${key}`}
            value={currentValue}
            onInput={(e) => {
              const v = readFieldValue(e);
              setCustomDataValues((prev) => ({
                ...prev,
                [key]: v,
              }));
            }}
            autocomplete="off"
          />
        )}
      </s-stack>
    );
  };

  if (!data || "errorKey" in data) {
    return (
      <CustomerPageFrame>
        <s-page heading={adminUi.customerDetails} inlineSize="base">
          <PageBreadcrumbLink to="/app/customers">{adminUi.customers}</PageBreadcrumbLink>
          <s-section>
            <s-paragraph tone="critical">{cdUi.customerNotFound}</s-paragraph>
          </s-section>
        </s-page>
      </CustomerPageFrame>
    );
  }

  const planAllowsResend = planAllowsResendApprovalEmail(data.merchantPlan);

  const layoutHasCompany = data.registrationLayout.some(
    (item) =>
      item.kind === "field" &&
      (item.apiKey === "company" || item.fieldType === "company"),
  );

  return (
    <CustomerPageFrame>
    <s-page
      heading={`${data.firstName} ${data.lastName}`}
      inlineSize="base"
    >
      <PageBreadcrumbLink to="/app/customers">{adminUi.customers}</PageBreadcrumbLink>
      {hasUnsavedChanges ? (
        <s-button
          slot="primary-action"
          variant="primary"
          disabled={isSaving || !!registrationValidationError}
          loading={isSaving && activeSubmitAction === "save"}
          onClick={() => {
            if (isSaving || registrationValidationError) return;
            submitRegistration(status, "save");
          }}
        >
          {cdUi.saveChanges}
        </s-button>
      ) : null}
      {hasUnsavedChanges ? (
        <s-button
          slot="secondary-actions"
          disabled={isSaving}
          onClick={() => {
            if (isSaving) return;
            flushSync(() => {
              handleDiscard();
            });
          }}
        >
          {cdUi.discard}
        </s-button>
      ) : null}

      <s-stack gap="base">
        {saveBanner ? (
          <s-banner tone={saveBanner.tone} dismissible onDismiss={() => setSaveBanner(null)}>
            {saveBanner.message}
          </s-banner>
        ) : null}
        <s-paragraph color="subdued">
          {cdUi.saveAfterApprovalNote}
        </s-paragraph>
        <Form id="customer-edit-form" method="post" ref={formRef}>
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="status" value={status} />
          <input type="hidden" name="note" value={note} />
          <s-query-container>
            <s-grid
              gridTemplateColumns="@container (inline-size > 768px) 2fr 1fr, 1fr"
              gap="base"
              alignItems="start"
            >
              <s-stack gap="base">
              <s-section>
                <s-stack gap="large-100">
                  <s-heading>{cdUi.registrationDetails}</s-heading>
                  {useLegacyRegistrationLayout ? (
                    <>
                      <s-text-field
                        label={cdUi.firstName}
                        name="firstName"
                        value={firstName}
                        onInput={(e) => setFirstName(readFieldValue(e))}
                        autocomplete="given-name"
                      />
                      <s-text-field
                        label={cdUi.lastName}
                        name="lastName"
                        value={lastName}
                        onInput={(e) => setLastName(readFieldValue(e))}
                        autocomplete="family-name"
                      />
                      <>
                        <input type="hidden" name="email" value={email} />
                        <s-email-field
                          label={cdUi.email}
                          value={email}
                          autocomplete="email"
                          disabled
                          details={cdUi.emailReadonlyHelp}
                        />
                      </>
                      <s-text-field
                        label={cdUi.phone}
                        name="phone"
                        value={phone}
                        onInput={(e) => handlePhoneChange(readFieldValue(e))}
                        autocomplete="on"
                        error={phoneError ?? undefined}
                      />
                      <s-text-field
                        label={cdUi.company}
                        name="company"
                        value={company}
                        onInput={(e) => setCompany(readFieldValue(e))}
                        autocomplete="organization"
                      />
                    </>
                  ) : (
                    <>
                      {data.isCompanyRegistration && !layoutHasCompany ? (
                        <s-text-field
                          label={cdUi.company}
                          name="company"
                          value={company}
                          onInput={(e) => setCompany(readFieldValue(e))}
                          autocomplete="organization"
                          details={cdUi.companyRequiredHelp}
                        />
                      ) : null}
                      {data.registrationLayout.map((item, layoutIdx) => {
                        if (item.kind === "heading") {
                          return (
                            <s-stack key={`heading-${layoutIdx}`} gap="small-200">
                              <s-heading>{item.label}</s-heading>
                              {item.helpText ? (
                                <s-paragraph color="subdued">
                                  {item.helpText}
                                </s-paragraph>
                              ) : null}
                            </s-stack>
                          );
                        }
                        const {
                          apiKey,
                          label,
                          helpText,
                          fieldType,
                          options,
                          newsletterChannels,
                          newsletterChannelOrder,
                        } = item;
                        if (fieldType === "password") return null;
                        if (
                          data.isCompanyRegistration &&
                          (fieldType === "tax_id" || apiKey === "taxId")
                        ) {
                          return null;
                        }

                        if (apiKey === "firstName") {
                          return (
                            <s-text-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={helpText}
                              name="firstName"
                              value={firstName}
                              onInput={(e) => setFirstName(readFieldValue(e))}
                              autocomplete="given-name"
                            />
                          );
                        }
                        if (apiKey === "lastName") {
                          return (
                            <s-text-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={helpText}
                              name="lastName"
                              value={lastName}
                              onInput={(e) => setLastName(readFieldValue(e))}
                              autocomplete="family-name"
                            />
                          );
                        }
                        if (apiKey === "email") {
                          return (
                            <Fragment key={`fld-${layoutIdx}-${apiKey}`}>
                              <input type="hidden" name="email" value={email} />
                              <s-email-field
                                label={label}
                                details={
                                  helpText?.trim()
                                    ? helpText
                                    : cdUi.emailReadonlyHelp
                                }
                                value={email}
                                autocomplete="email"
                                disabled
                              />
                            </Fragment>
                          );
                        }
                        if (apiKey === "phone") {
                          return (
                            <s-text-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={helpText}
                              name="phone"
                              value={phone}
                              onInput={(e) => handlePhoneChange(readFieldValue(e))}
                              autocomplete="on"
                              error={phoneError ?? undefined}
                            />
                          );
                        }
                        if (apiKey === "company") {
                          return (
                            <s-text-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={helpText}
                              name="company"
                              value={company}
                              onInput={(e) => setCompany(readFieldValue(e))}
                              autocomplete="organization"
                            />
                          );
                        }

                        if (fieldType === "company_id" || apiKey === "companyId") {
                          const rawCompanyId = data.customData?.[apiKey];
                          const companyIdValue =
                            customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCompanyId);
                          return (
                            <s-text-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={helpText}
                              name={`customData.${apiKey}`}
                              value={companyIdValue}
                              onInput={(e) => {
                                const v = readFieldValue(e);
                                setCustomDataValues((prev) => ({
                                  ...prev,
                                  [apiKey]: v,
                                }));
                              }}
                              autocomplete="off"
                            />
                          );
                        }

                        const rawCustom = data.customData?.[apiKey];
                        if (fieldType === "email") {
                          const lockedEmailValue =
                            customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCustom);
                          return (
                            <Fragment key={`fld-${layoutIdx}-${apiKey}`}>
                              <input type="hidden" name={`customData.${apiKey}`} value={lockedEmailValue} />
                              <s-email-field
                                label={label}
                                details={
                                  helpText?.trim()
                                    ? helpText
                                    : cdUi.emailReadonlyHelp
                                }
                                value={lockedEmailValue}
                                autocomplete="email"
                                disabled
                              />
                            </Fragment>
                          );
                        }
                        if (fieldType === "file_upload") {
                          return (
                            <Fragment key={`fld-${layoutIdx}-${apiKey}`}>
                              {renderOneCustomDataEntry(apiKey, rawCustom)}
                            </Fragment>
                          );
                        }

                        if (fieldType === "newsletter") {
                          if (newsletterAdminField) return null;
                          return renderNewsletterChoiceList(
                            apiKey,
                            label,
                            helpText,
                            rawCustom,
                            options,
                            newsletterChannels,
                            newsletterChannelOrder,
                          );
                        }

                        if (fieldType === "country") {
                          const rawCountryVal =
                            customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCustom);
                          const normalizedVal = rawCountryVal
                            ? resolveCountryCode(rawCountryVal) || rawCountryVal
                            : "";
                          const hasKnownCountry = COUNTRY_ENTRIES.some((e) => e.code === normalizedVal);
                          return (
                            <s-stack key={`fld-${layoutIdx}-${apiKey}`} gap="small-200">
                              <input type="hidden" name={`customData.${apiKey}`} value={normalizedVal} />
                              <s-select
                                label={label}
                                details={helpText}
                                value={normalizedVal}
                                onChange={(e) => {
                                  const next = readFieldValue(e);
                                  setCustomDataValues((prev) => ({
                                    ...prev,
                                    [apiKey]: next,
                                  }));
                                }}
                              >
                                <s-option value="">—</s-option>
                                {normalizedVal && !hasKnownCountry ? (
                                  <s-option value={normalizedVal}>{normalizedVal}</s-option>
                                ) : null}
                                {COUNTRY_ENTRIES.map((entry) => (
                                  <s-option key={entry.code} value={entry.code}>
                                    {`${entry.name} (${entry.code})`}
                                  </s-option>
                                ))}
                              </s-select>
                            </s-stack>
                          );
                        }

                        const selectOptions =
                          (fieldType === "dropdown" || fieldType === "radio") &&
                          options &&
                          options.length > 0
                            ? [{ label: "—", value: "" }, ...options.map((o) => ({ label: o, value: o }))]
                            : null;

                        if (selectOptions) {
                          const v =
                            customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCustom);
                          const finalSelectOptions =
                            v && !selectOptions.some((o) => o.value === v)
                              ? [...selectOptions, { label: v, value: v }]
                              : selectOptions;
                          return (
                            <s-stack key={`fld-${layoutIdx}-${apiKey}`} gap="small-200">
                              <input type="hidden" name={`customData.${apiKey}`} value={v} />
                              <s-select
                                label={label}
                                details={helpText}
                                value={v}
                                onChange={(e) => {
                                  const next = readFieldValue(e);
                                  setCustomDataValues((prev) => ({
                                    ...prev,
                                    [apiKey]: next,
                                  }));
                                }}
                              >
                                {finalSelectOptions.map((opt) => (
                                  <s-option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </s-option>
                                ))}
                              </s-select>
                            </s-stack>
                          );
                        }

                        const parsed = parseCustomDataValueForAdmin(rawCustom);
                        if (parsed.isFileField) {
                          return (
                            <Fragment key={`fld-${layoutIdx}-${apiKey}`}>
                              {renderOneCustomDataEntry(apiKey, rawCustom)}
                            </Fragment>
                          );
                        }

                        const displayVal = customDataValues[apiKey] ?? parsed.plainText;
                        const countryHint =
                          typeof displayVal === "string"
                            ? countryDisplayNameHint(displayVal, label)
                            : null;
                        const fieldDetails = countryHint
                          ? [helpText, countryHint].filter(Boolean).join(" — ")
                          : helpText;

                        const multiline =
                          fieldType === "textarea" ||
                          fieldType === "checkbox" ||
                          displayVal.includes("\n");

                        if (multiline) {
                          return (
                            <s-text-area
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={fieldDetails}
                              name={`customData.${apiKey}`}
                              value={displayVal}
                              onInput={(e) => {
                                const v = readFieldValue(e);
                                setCustomDataValues((prev) => ({
                                  ...prev,
                                  [apiKey]: v,
                                }));
                              }}
                              autocomplete="off"
                              rows={3}
                            />
                          );
                        }

                        if (fieldType === "number") {
                          return (
                            <s-number-field
                              key={`fld-${layoutIdx}-${apiKey}`}
                              label={label}
                              details={fieldDetails}
                              name={`customData.${apiKey}`}
                              value={displayVal}
                              onInput={(e) => {
                                const v = readFieldValue(e);
                                setCustomDataValues((prev) => ({
                                  ...prev,
                                  [apiKey]: v,
                                }));
                              }}
                              autocomplete="off"
                            />
                          );
                        }

                        return (
                          <s-text-field
                            key={`fld-${layoutIdx}-${apiKey}`}
                            label={label}
                            details={fieldDetails}
                            name={`customData.${apiKey}`}
                            value={displayVal}
                            onInput={(e) => {
                              const v = readFieldValue(e);
                              setCustomDataValues((prev) => ({
                                ...prev,
                                [apiKey]: v,
                              }));
                            }}
                            autocomplete="off"
                          />
                        );
                      })}
                    </>
                  )}
                  {useLegacyRegistrationLayout &&
                    data.customData &&
                    typeof data.customData === "object" &&
                    !Array.isArray(data.customData) &&
                    Object.keys(data.customData).length > 0 && (
                      <s-stack gap="small">
                        <s-text type="strong">
                          Uploaded files / other fields
                        </s-text>
                        {Object.entries(data.customData as Record<string, unknown>)
                          .filter(([key]) => !isInternalRegistrationCustomDataKey(key))
                          .map(([key, value]) => renderOneCustomDataEntry(key, value))}
                      </s-stack>
                    )}
                </s-stack>
              </s-section>
              {data.isCompanyRegistration ? (
                <>
                  <s-section>
                    <s-stack gap="small">
                      <s-heading>Tax details</s-heading>
                      <s-text-field
                        label={cdUi.taxId}
                        name="b2bTaxRegistrationId"
                        value={b2bTaxId}
                        onInput={(e) => setB2bTaxId(readFieldValue(e))}
                        autocomplete="off"
                      />
                      <input type="hidden" name="b2bTaxSetting" value={b2bTaxSetting} />
                      <s-select
                        label={cdUi.taxSettings}
                        value={b2bTaxSetting}
                        onChange={(e) => setB2bTaxSetting(readFieldValue(e) as B2bTaxSetting)}
                      >
                        {B2B_TAX_SETTING_OPTIONS.map((opt) => (
                          <s-option key={opt.value} value={opt.value}>
                            {opt.label}
                          </s-option>
                        ))}
                      </s-select>
                    </s-stack>
                  </s-section>
                  <B2bCatalogMarketSection
                    language={adminUiLanguage}
                    planDisplayName={data.b2bCatalogCapabilities?.planDisplayName ?? null}
                    b2bAvailable={data.b2bCatalogCapabilities?.b2bCompaniesAccessible === true}
                    directCatalogsSupported={
                      data.b2bCatalogCapabilities?.directCatalogsSupported === true
                    }
                    method={b2bCatalogMethod}
                    marketId={b2bCatalogMarketId}
                    catalogId={b2bCatalogId}
                    useAsDefault={b2bCatalogUseAsDefault}
                    record={
                      data.b2bCatalogAssignment ?? {
                        method: b2bCatalogMethod,
                        marketId: b2bCatalogMarketId,
                        catalogId: b2bCatalogId,
                        override: true,
                        syncStatus: "not_configured",
                        lastError: null,
                        verifiedAt: null,
                        inheritedCatalogTitles: [],
                        addressWarning: null,
                        volumePricingNote: null,
                        assignedDirectCatalogId: "",
                      }
                    }
                    markets={catalogOptionsFetcher.data?.markets ?? []}
                    catalogs={catalogOptionsFetcher.data?.catalogs ?? []}
                    optionsLoading={catalogOptionsFetcher.state !== "idle"}
                    optionsError={
                      catalogOptionsFetcher.data && catalogOptionsFetcher.data.ok === false
                        ? catalogOptionsFetcher.data.error || null
                        : null
                    }
                    canRetry={data.status === "approved"}
                    retrying={
                      isWorkflowBusy &&
                      workflowFetcher.formData?.get("intent") === "retryCatalogSync"
                    }
                    onMethodChange={setB2bCatalogMethod}
                    onMarketChange={setB2bCatalogMarketId}
                    onCatalogChange={setB2bCatalogId}
                    onUseAsDefaultChange={setB2bCatalogUseAsDefault}
                    onRetry={() =>
                      workflowFetcher.submit(
                        { intent: "retryCatalogSync" },
                        { method: "post" },
                      )
                    }
                  />
                </>
              ) : null}
              </s-stack>

              <s-stack gap="base">
                <s-section>
                  <s-stack gap="small">
                    <s-heading>{cdUi.status}</s-heading>
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                      <s-text color="subdued">{cdUi.statusLabel}</s-text>
                      <s-badge tone={statusMeta.badgeTone}>{statusMeta.label}</s-badge>
                    </s-stack>
                    {(() => {
                      const grantStatus = data.workflowMeta?.grantSyncStatus;
                      const state = approvalStatusDesc.normalizedState;
                      let syncLabel = cdUi.syncNotSynchronized;
                      let syncTone: "success" | "warning" | "critical" | "info" | "neutral" =
                        "neutral";
                      if (
                        state === "verified_approved" &&
                        (grantStatus === "synced" || data.workflowMeta?.checkoutGrantSynced)
                      ) {
                        syncLabel = cdUi.syncSynchronized;
                        syncTone = "success";
                      } else if (state === "grant_sync_pending") {
                        syncLabel = approvalStatusDesc.isOperationActive
                          ? cdUi.syncSynchronizing
                          : cdUi.syncPending;
                        syncTone = "warning";
                      } else if (
                        grantStatus === "failed" ||
                        state === "recoverable_failure" ||
                        state === "permanent_failure"
                      ) {
                        syncLabel = cdUi.syncFailed;
                        syncTone = "critical";
                      } else if (
                        state === "manual_review_required" ||
                        state === "verification_in_progress"
                      ) {
                        syncLabel = cdUi.syncVerificationRequired;
                        syncTone = "warning";
                      } else if (state === "approval_in_progress") {
                        syncLabel = cdUi.syncSynchronizing;
                        syncTone = "info";
                      } else if (data.status === "pending") {
                        syncLabel = cdUi.syncNotSynchronized;
                        syncTone = "neutral";
                      }
                      return (
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                          <s-text color="subdued">{cdUi.shopifySyncLabel}</s-text>
                          <s-badge tone={syncTone}>{syncLabel}</s-badge>
                        </s-stack>
                      );
                    })()}
                    {(() => {
                      const cmfStatus =
                        data.workflowMeta?.customerMetafieldSyncStatus ||
                        (data.workflowMeta?.customerMetafieldSync
                          ? "pending"
                          : undefined);
                      if (!cmfStatus || cmfStatus === "not_configured") return null;
                      const tone =
                        cmfStatus === "synced"
                          ? "success"
                          : cmfStatus === "conflict" || cmfStatus === "failed"
                            ? "critical"
                            : cmfStatus === "skipped"
                              ? "neutral"
                              : "info";
                      const label =
                        cmfStatus === "synced"
                          ? "Metafields synced"
                          : cmfStatus === "pending"
                            ? "Metafield sync pending"
                            : cmfStatus === "skipped"
                              ? "Metafield sync skipped"
                              : cmfStatus === "conflict"
                                ? "Metafield sync conflict"
                                : "Metafield sync failed";
                      const errMsg = data.workflowMeta?.customerMetafieldSync?.lastErrorMessage;
                      return (
                        <s-stack gap="small-100">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-text color="subdued">Customer metafields</s-text>
                            <s-badge tone={tone}>{label}</s-badge>
                          </s-stack>
                          {errMsg && (cmfStatus === "failed" || cmfStatus === "conflict") && (
                            <s-paragraph color="subdued">{errMsg}</s-paragraph>
                          )}
                        </s-stack>
                      );
                    })()}
                    {approvalStatusDesc.safeErrorMessage && (
                      <s-banner tone={approvalStatusDesc.normalizedState === "manual_review_required" ? "warning" : "critical"}>
                        <s-paragraph>{approvalStatusDesc.safeErrorMessage}</s-paragraph>
                      </s-banner>
                    )}
                    {data.workflowMeta?.independentPermissionsRemaining && data.status === "denied" && (
                      <s-banner tone="warning">
                        <s-paragraph>
                          {cdUi.permissionsRemainBanner}
                        </s-paragraph>
                      </s-banner>
                    )}
                    {approvalStatusDesc.isOperationActive && (
                      <s-paragraph color="subdued">
                        {cdUi.operationRunning}
                      </s-paragraph>
                    )}
                    <s-stack gap="small-200">
                      <s-button-group>
                        {detailRowActions.map((action) => {
                          switch (action.kind) {
                            case "edit":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  icon="edit"
                                  disabled={action.disabled || isSaving}
                                  onClick={focusRegistrationEdit}
                                >
                                  {adminUi.edit}
                                </s-button>
                              );
                            case "delete":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  icon="delete"
                                  tone="critical"
                                  accessibilityLabel={cdUi.deleteCustomerAria}
                                  disabled={
                                    action.disabled ||
                                    isSaving ||
                                    deleteFetcher.state !== "idle"
                                  }
                                  loading={deleteFetcher.state !== "idle"}
                                  onClick={() => setShowDeleteModal(true)}
                                >
                                  {cdUi.delete}
                                </s-button>
                              );
                            case "approve":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="primary-action"
                                  variant="primary"
                                  icon="check"
                                  disabled={
                                    action.disabled ||
                                    !!registrationValidationError
                                  }
                                  loading={isSaving && activeSubmitAction === "approve"}
                                  onClick={() => {
                                    if (!approvalStatusDesc.canApprove) return;
                                    submitRegistration("approved", "approve");
                                  }}
                                >
                                  {cdUi.approve}
                                </s-button>
                              );
                            case "reject":
                            case "revoke":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  tone="critical"
                                  disabled={action.disabled}
                                  loading={
                                    (isSaving && activeSubmitAction === "reject") ||
                                    (isWorkflowBusy &&
                                      workflowFetcher.formData?.get("intent") ===
                                        "revokeApproval")
                                  }
                                  onClick={() => setShowRevokeConfirmModal(true)}
                                >
                                  {action.kind === "revoke"
                                    ? cdUi.revokeApproval
                                    : cdUi.reject}
                                </s-button>
                              );
                            case "retry_grant_sync":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  disabled={action.disabled}
                                  loading={
                                    isWorkflowBusy &&
                                    workflowFetcher.formData?.get("intent") ===
                                      "retryGrantSync"
                                  }
                                  onClick={() =>
                                    workflowFetcher.submit(
                                      { intent: "retryGrantSync" },
                                      { method: "post" },
                                    )
                                  }
                                >
                                  {cdUi.retryCheckoutGrant}
                                </s-button>
                              );
                            case "retry_approval":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  disabled={action.disabled}
                                  loading={
                                    isWorkflowBusy &&
                                    workflowFetcher.formData?.get("intent") ===
                                      "retryApproval"
                                  }
                                  onClick={() =>
                                    workflowFetcher.submit(
                                      { intent: "retryApproval" },
                                      { method: "post" },
                                    )
                                  }
                                >
                                  {cdUi.retryApproval}
                                </s-button>
                              );
                            case "retry_revocation":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  tone="critical"
                                  disabled={action.disabled}
                                  loading={
                                    isWorkflowBusy &&
                                    workflowFetcher.formData?.get("intent") ===
                                      "retryRevocation"
                                  }
                                  onClick={() =>
                                    workflowFetcher.submit(
                                      { intent: "retryRevocation" },
                                      { method: "post" },
                                    )
                                  }
                                >
                                  {cdUi.retryRevocation}
                                </s-button>
                              );
                            case "refresh_verification":
                              return (
                                <s-button
                                  key={action.kind}
                                  slot="secondary-actions"
                                  disabled={action.disabled}
                                  loading={
                                    isWorkflowBusy &&
                                    workflowFetcher.formData?.get("intent") ===
                                      "refreshVerification"
                                  }
                                  onClick={() =>
                                    workflowFetcher.submit(
                                      { intent: "refreshVerification" },
                                      { method: "post" },
                                    )
                                  }
                                >
                                  {cdUi.refreshVerificationStatus}
                                </s-button>
                              );
                            default:
                              return null;
                          }
                        })}
                        {approvalStatusDesc.canReviewCompanyAssociation ? (
                          <s-button
                            slot="secondary-actions"
                            disabled={isActionLocked}
                            onClick={() => {
                              const firstCandidate = data.workflowMeta?.candidateCompanies?.[0];
                              setSelectedCompanyOption(
                                firstCandidate
                                  ? `${firstCandidate.companyId}::${firstCandidate.locationId ?? ""}`
                                  : "create_separate",
                              );
                              setShowCompanyReviewModal(true);
                            }}
                          >
                            {cdUi.reviewCompanyAssociation}
                          </s-button>
                        ) : null}
                      </s-button-group>
                      {registrationValidationError && approvalStatusDesc.canApprove ? (
                        <s-paragraph tone="critical">
                          {registrationValidationError}
                        </s-paragraph>
                      ) : null}
                    </s-stack>
                    {data.status === "denied" && (
                      <s-button
                        variant="secondary"
                        onClick={() => fetcher.submit({ intent: "resendRejection" }, { method: "post" })}
                        disabled={fetcher.state !== "idle" || isActionLocked}
                        loading={isResendingRejection}
                      >
                        {cdUi.resendRejectionEmail}
                      </s-button>
                    )}
                    {data.status === "approved" && (
                      <s-stack gap="small-200">
                        <s-button
                          variant="secondary"
                          onClick={() => fetcher.submit({ intent: "resendApproval" }, { method: "post" })}
                          disabled={!planAllowsResend || fetcher.state !== "idle" || isActionLocked}
                          loading={isResendingApproval}
                        >
                          {data.classicCustomerAccounts ? cdUi.resendActivationLink : cdUi.resendApprovalEmail}
                        </s-button>
                        {data.classicCustomerAccounts ? (
                          <s-paragraph color="subdued">{cdUi.resendActivationHelp}</s-paragraph>
                        ) : null}
                        {!planAllowsResend ? (
                          <s-paragraph color="subdued">
                            <s-text type="strong">
                              {cdUi.planResendBold}
                            </s-text>{" "}
                            {cdUi.planResendNote}
                          </s-paragraph>
                        ) : null}
                      </s-stack>
                    )}
                    {resendResult && resendResult.success && showResendSuccessBanner && (
                      <s-banner tone="success" dismissible onDismiss={() => setShowResendSuccessBanner(false)}>
                        {cdUi.rejectionEmailSent}
                      </s-banner>
                    )}
                    {resendResult && !resendResult.success && showResendErrorBanner && (
                      <s-banner tone="critical" dismissible onDismiss={() => setShowResendErrorBanner(false)}>
                        <s-paragraph>
                          {mapActionMessage(resendResult as Parameters<typeof mapActionMessage>[0])}
                        </s-paragraph>
                        {isRejectionEmailDisabled && (
                          <s-button
                            slot="secondary-actions"
                            variant="secondary"
                            onClick={() => navigate("/app/settings?section=email&sub=smtp")}
                          >
                            {cdUi.goToSmtpSetup}
                          </s-button>
                        )}
                      </s-banner>
                    )}
                    {resendApprovalResult && resendApprovalResult.success && showResendApprovalSuccessBanner && (
                      <s-banner tone="success" dismissible onDismiss={() => setShowResendApprovalSuccessBanner(false)}>
                        {cdUi.approvalEmailSent}
                      </s-banner>
                    )}
                    {resendApprovalResult &&
                      !resendApprovalResult.success &&
                      showResendApprovalErrorBanner && (
                        <s-banner tone="critical" dismissible onDismiss={() => setShowResendApprovalErrorBanner(false)}>
                          <s-paragraph>
                            {mapActionMessage(
                              resendApprovalResult as Parameters<typeof mapActionMessage>[0],
                            )}
                          </s-paragraph>
                          {isApprovalEmailDisabled && (
                            <s-button
                              slot="secondary-actions"
                              variant="secondary"
                              onClick={() => navigate("/app/settings?section=email&sub=smtp")}
                            >
                              Go to SMTP setup
                            </s-button>
                          )}
                        </s-banner>
                      )}
                    <s-stack gap="small-300">
                      <s-text color="subdued">{cdUi.dateJoined}</s-text>
                      <s-text>
                        {formatDateForRender(data.createdAt, hydrated, DATE_TIME_DEFAULT) ?? "—"}
                      </s-text>
                    </s-stack>
                    {data.approvalVerifiedAt && (
                      <s-stack gap="small-300">
                        <s-text color="subdued">{cdUi.verifiedAt}</s-text>
                        <s-text>
                          {formatDateForRender(data.approvalVerifiedAt, hydrated, DATE_TIME_DEFAULT)}
                        </s-text>
                      </s-stack>
                    )}
                    {data.reviewedAt && (
                      <s-stack gap="small-300">
                        <s-text color="subdued">{cdUi.reviewedAt}</s-text>
                        <s-text>{formatDateForRender(data.reviewedAt, hydrated, DATE_TIME_DEFAULT)}</s-text>
                      </s-stack>
                    )}
                    {data.reviewedBy && (
                      <s-stack gap="small-300">
                        <s-text color="subdued">Reviewed by</s-text>
                        <s-text>{data.reviewedBy}</s-text>
                      </s-stack>
                    )}
                  </s-stack>
                </s-section>
                <CustomerApprovalActivity
                  logs={activityLogs}
                  ui={cdUi}
                  language={adminUiLanguage}
                  persisted={{
                    status: data.status,
                    approvalState: data.approvalState,
                    approvalVerifiedAt: data.approvalVerifiedAt,
                    grantSyncStatus: data.workflowMeta?.grantSyncStatus ?? null,
                    checkoutGrantSynced: data.workflowMeta?.checkoutGrantSynced ?? null,
                  }}
                />
                {newsletterAdminField && !data.isCompanyRegistration
                  ? renderNewsletterCheckboxRow(
                      newsletterAdminField.apiKey,
                      newsletterAdminField.label,
                      newsletterAdminField.helpText,
                      customDataValues[newsletterAdminField.apiKey] ??
                        data.customData?.[newsletterAdminField.apiKey],
                      newsletterAdminField.options,
                      newsletterAdminField.newsletterChannels,
                      newsletterAdminField.newsletterChannelOrder,
                    )
                  : null}
                {data.isCompanyRegistration && (
                  <>
                    <s-section>
                      <s-stack gap="small">
                        <s-heading>Checkout</s-heading>
                        <input
                          type="hidden"
                          name="b2bEditableShippingAddress"
                          value={b2bEditableShipping ? "true" : "false"}
                        />
                        <s-checkbox
                          label={cdUi.allowOneTimeAddress}
                          checked={b2bEditableShipping}
                          onChange={(e) => setB2bEditableShipping(readCheckboxChecked(e))}
                        />
                        <input
                          type="hidden"
                          name="b2bCheckoutToDraft"
                          value={b2bCheckoutToDraft ? "true" : "false"}
                        />
                        <s-choice-list
                          name="b2bOrderSubmissionChoice"
                          label={cdUi.orderSubmission}
                          values={[b2bCheckoutToDraft ? "draft" : "auto"]}
                          onChange={(e) => {
                            const selected = readChoiceListValues(e);
                            setB2bCheckoutToDraft(selected[0] === "draft");
                          }}
                        >
                          <s-choice value="auto">
                            Automatically submit orders
                            <s-text slot="details">
                              Orders without shipping addresses will be submitted as draft orders
                            </s-text>
                          </s-choice>
                          <s-choice value="draft">
                            Submit all orders as drafts for review
                          </s-choice>
                        </s-choice-list>
                      </s-stack>
                    </s-section>
                    {newsletterAdminField
                      ? renderNewsletterCheckboxRow(
                          newsletterAdminField.apiKey,
                          newsletterAdminField.label,
                          newsletterAdminField.helpText,
                          customDataValues[newsletterAdminField.apiKey] ??
                            data.customData?.[newsletterAdminField.apiKey],
                          newsletterAdminField.options,
                          newsletterAdminField.newsletterChannels,
                          newsletterAdminField.newsletterChannelOrder,
                        )
                      : null}
                    <s-section>
                      <s-stack gap="small">
                        <s-heading>Payment terms</s-heading>
                        <s-select
                          label={cdUi.paymentTerms}
                          labelAccessibilityVisibility="exclusive"
                          value={b2bPaymentTerms}
                          onChange={(e) => setB2bPaymentTerms(readFieldValue(e))}
                        >
                          {paymentTermsOptions.map((opt) => (
                            <s-option key={opt.value} value={opt.value}>
                              {opt.label}
                            </s-option>
                          ))}
                        </s-select>
                        <input type="hidden" name="b2bPaymentTermsTemplateId" value={b2bPaymentTerms} />
                      </s-stack>
                    </s-section>
                  </>
                )}
              </s-stack>
            </s-grid>
          </s-query-container>
        </Form>

        <s-modal
          id="customer-file-preview-modal"
          ref={(el) => { previewModalRef.current = el as OverlayModalElement | null; }}
          size="large"
          heading={activePreview?.name || cdUi.viewFile}
          onHide={closeFilePreview}
        >
          {activePreview?.failed ? (
            <s-banner tone="critical">{cdUi.filePreviewFailed}</s-banner>
          ) : activePreview?.url ? (
            activePreview.mime === "application/pdf" ? (
              <iframe src={activePreview.url} title={activePreview.name} style={{ width: "100%", height: "60vh", border: 0 }} />
            ) : (
              <img src={activePreview.url} alt={activePreview.name} style={{ display: "block", maxWidth: "100%", maxHeight: "60vh", margin: "auto", objectFit: "contain" }} />
            )
          ) : (
            <s-stack direction="inline" gap="base" alignItems="center">
              <s-spinner accessibilityLabel={cdUi.filePreviewLoading} />
              <s-text>{cdUi.filePreviewLoading}</s-text>
            </s-stack>
          )}
          <s-button slot="primary-action" onClick={() => activePreview && void handleDownload(activePreview.source, activePreview.name)} disabled={!activePreview}>
            {cdUi.download}
          </s-button>
          <s-button slot="secondary-actions" onClick={closeFilePreview}>{cdUi.cancel}</s-button>
        </s-modal>

        <s-modal
          id="delete-customer-modal"
          ref={(el) => {
            deleteModalRef.current = el as OverlayModalElement | null;
          }}
          heading={cdUi.deleteCustomer}
          onHide={() => setShowDeleteModal(false)}
        >
          <s-stack gap="base">
            <s-paragraph>{cdUi.deleteChooseHow}</s-paragraph>
            <s-stack gap="small">
              <s-clickable
                padding="base"
                border="base"
                borderRadius="base"
                background="base"
                disabled={deleteFetcher.state !== "idle"}
                onClick={() => {
                  if (deleteFetcher.state !== "idle") return;
                  deleteFetcher.submit({ intent: "delete", deleteMode: "shopify" }, { method: "post" });
                  setShowDeleteModal(false);
                }}
              >
                <s-stack gap="small-400">
                  <s-text type="strong">{cdUi.deleteShopifyOnly}</s-text>
                  <s-text color="subdued">{cdUi.deleteShopifyOnlyHelp}</s-text>
                </s-stack>
              </s-clickable>

              <s-clickable
                padding="base"
                border="base"
                borderRadius="base"
                background="base"
                disabled={deleteFetcher.state !== "idle"}
                onClick={() => {
                  if (deleteFetcher.state !== "idle") return;
                  deleteFetcher.submit({ intent: "delete", deleteMode: "app" }, { method: "post" });
                  setShowDeleteModal(false);
                }}
              >
                <s-stack gap="small-400">
                  <s-text type="strong">{cdUi.deleteAppOnly}</s-text>
                  <s-text color="subdued">{cdUi.deleteAppOnlyHelp}</s-text>
                </s-stack>
              </s-clickable>

              <s-clickable
                padding="base"
                border="base"
                borderRadius="base"
                background="subdued"
                disabled={deleteFetcher.state !== "idle"}
                onClick={() => {
                  if (deleteFetcher.state !== "idle") return;
                  deleteFetcher.submit({ intent: "delete", deleteMode: "both" }, { method: "post" });
                  setShowDeleteModal(false);
                }}
              >
                <s-stack gap="small-400">
                  <s-text type="strong" tone="critical">{cdUi.deleteBoth}</s-text>
                  <s-text tone="critical">{cdUi.deleteBothHelp}</s-text>
                </s-stack>
              </s-clickable>
            </s-stack>
          </s-stack>
          <s-button
            slot="secondary-actions"
            commandFor="delete-customer-modal"
            command="--hide"
            onClick={() => setShowDeleteModal(false)}
          >
            {cdUi.cancel}
          </s-button>
        </s-modal>

        <s-modal
          id="confirm-revoke-modal"
          ref={(el) => {
            revokeConfirmModalRef.current = el as OverlayModalElement | null;
          }}
          heading={data.status === "approved" ? cdUi.revokeModalHeading : cdUi.rejectModalHeading}
          onHide={() => setShowRevokeConfirmModal(false)}
        >
          <s-stack gap="base">
            <s-paragraph>
              {data.status === "approved" ? cdUi.revokeModalBody : cdUi.rejectModalBody}
            </s-paragraph>
          </s-stack>
          <s-button
            slot="primary-action"
            variant="primary"
            tone="critical"
            disabled={isActionLocked}
            onClick={() => {
              setShowRevokeConfirmModal(false);
              workflowFetcher.submit({ intent: "revokeApproval" }, { method: "post" });
            }}
          >
            {data.status === "approved" ? cdUi.confirmRevocation : cdUi.confirmRejection}
          </s-button>
          <s-button
            slot="secondary-actions"
            commandFor="confirm-revoke-modal"
            command="--hide"
            onClick={() => setShowRevokeConfirmModal(false)}
          >
            {cdUi.cancel}
          </s-button>
        </s-modal>

        <s-modal
          id="review-company-association-modal"
          ref={(el) => {
            companyReviewModalRef.current = el as OverlayModalElement | null;
          }}
          heading={cdUi.reviewCompanyHeading}
          onHide={() => setShowCompanyReviewModal(false)}
        >
          <s-stack gap="base">
            <s-paragraph>{cdUi.companyReviewBody}</s-paragraph>
            <s-choice-list
              name="companyDestinationChoice"
              label={cdUi.companyDestination}
              values={[selectedCompanyOption]}
              onChange={(e) => {
                const values = readChoiceListValues(e);
                if (values[0]) setSelectedCompanyOption(values[0]);
              }}
            >
              {(data.workflowMeta?.candidateCompanies ?? []).map((cand) => {
                const value = `${cand.companyId}::${cand.locationId ?? ""}`;
                return (
                  <s-choice key={value} value={value}>
                    {cand.companyName}
                    {cand.locationName ? ` — ${cand.locationName}` : ""}
                  </s-choice>
                );
              })}
              <s-choice value="create_separate">{cdUi.createSeparateCompany}</s-choice>
            </s-choice-list>
          </s-stack>
          <s-button
            slot="primary-action"
            variant="primary"
            disabled={isActionLocked}
            onClick={() => {
              setShowCompanyReviewModal(false);
              if (selectedCompanyOption === "create_separate") {
                workflowFetcher.submit(
                  { intent: "resolveCompanyAssociation", resolutionMode: "create_separate" },
                  { method: "post" },
                );
              } else {
                const [selectedCompanyId, selectedCompanyLocationId] =
                  selectedCompanyOption.split("::");
                workflowFetcher.submit(
                  {
                    intent: "resolveCompanyAssociation",
                    resolutionMode: "select",
                    selectedCompanyId: selectedCompanyId ?? "",
                    selectedCompanyLocationId: selectedCompanyLocationId ?? "",
                  },
                  { method: "post" },
                );
              }
            }}
          >
            {cdUi.approveWithSelectedCompany}
          </s-button>
          <s-button
            slot="secondary-actions"
            commandFor="review-company-association-modal"
            command="--hide"
            onClick={() => setShowCompanyReviewModal(false)}
          >
            {cdUi.cancel}
          </s-button>
        </s-modal>
      </s-stack>
    </s-page>
    </CustomerPageFrame>
  );
}

/**
 * Keeps the customer page at the same width as the previous Polaris React page:
 * a centered 950px content column (Polaris Page max-width 998px minus 24px side padding).
 * The 1014px box is the 950px column plus the s-page 32px inline inset on each side.
 * On narrower screens the box shrinks to the viewport width.
 */
function CustomerPageFrame({ children }: { children: ReactNode }) {
  return (
    <s-stack direction="inline" justifyContent="center">
      <s-box inlineSize="100%" maxInlineSize="1014px">
        {children}
      </s-box>
    </s-stack>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  if (shouldUseShopifyBoundary(error)) {
    return <ShopifyAuthBoundary error={error} />;
  }

  return <CustomerDetailErrorPage error={error} />;
}

function CustomerDetailErrorPage({ error }: { error: unknown }) {
  const adminUiLanguage = useAdminUiLanguage();
  const cdUi = useMemo(() => getCustomerDetailUiStrings(adminUiLanguage), [adminUiLanguage]);

  return (
    <CustomerPageFrame>
      <AppErrorPage
        error={error}
        pageTitle={cdUi.errorPageTitle}
        homePath="/app"
        secondaryHref="/app/customers"
        secondaryLabel={cdUi.backToCustomers}
        logScope="CustomerDetail"
      />
    </CustomerPageFrame>
  );
}
