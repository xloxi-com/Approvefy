import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { useLoaderData, useActionData, useNavigation, useNavigate, Form, useFetcher, redirect } from "react-router";
import { useState, useEffect, useCallback, useRef, useMemo, Fragment } from "react";
import { flushSync } from "react-dom";
import { Page, BlockStack, InlineStack, Text, TextField, Button, Banner, Thumbnail, Box, ButtonGroup, Modal, Select, Checkbox, ChoiceList, Layout, Badge } from "@shopify/polaris";
import { SectionCard } from "../components/SectionCard";
import { DeleteIcon, FileIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import {
  getRegistrationDetails,
  updateRegistrationDetails,
  approveCustomer,
  updateShopifyCustomer,
  deleteCustomer,
  applyMarketingConsentToShopifyCustomer,
} from "../models/approval.server";
import { getShopNameAndEmail } from "../lib/shop-meta.server";
import { sendRejectionEmail } from "../lib/rejection-email.server";
import { sendApprovalEmail } from "../lib/approval-email.server";
import {
  buildCustomDataLabels,
  buildRegistrationAdminLayout,
  getRegistrationFormFieldsForRegistration,
  type RegistrationDetailLayoutItem,
} from "../lib/form-config-labels.server";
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
  fetchPaymentTermsTemplates,
  ensureCompanyLocationIdOnCustomData,
  ensureCompanyContactOrderingRole,
  registrationIsCompanyForm,
  resolveShopifyCustomerIdForRegistration,
  syncCompanyB2bSettingsForRegistration,
  buildCompanyRegistrationPayload,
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

type RegistrationLite = NonNullable<
  Awaited<ReturnType<typeof getRegistrationDetails>>
>;

const REGISTRATION_COLUMN_FIELDS = new Set([
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
]);

type LoaderData =
  | { error: string }
  | (RegistrationLite & {
      id: string;
      createdAt: string;
      reviewedAt: string | null;
      customDataLabels: Record<string, string>;
      registrationLayout: RegistrationDetailLayoutItem[];
      merchantPlan: MerchantPlanId;
      isCompanyRegistration: boolean;
      paymentTermsOptions: { label: string; value: string }[];
      b2bCompanySettings: ReturnType<typeof readB2bCompanyAdminSettings> | null;
    });

type ActionJson = { success: boolean; error?: string; resendRejection?: boolean; resendApproval?: boolean };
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
      merged[key.slice("customData.".length)] = value;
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
  data: Exclude<LoaderData, { error: string }>,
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
  data: Exclude<LoaderData, { error: string }>,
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
  if ("error" in data) {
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
  if ("error" in data) return "";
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
  ].join("\0");
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const rawId = params.id;
  if (!rawId || !shop) {
    return { error: "Missing id or shop" };
  }
  const id = decodeURIComponent(rawId);

  try {
    const [details, merchantPlan] = await Promise.all([
      getRegistrationDetails(id, shop),
      resolveMerchantPlanForAdmin(admin, shop),
    ]);
    if (!details) {
      return { error: "Customer not found" };
    }

    const isCompanyRegistration = registrationIsCompanyForm(details.customData);

    const effectiveFormFields = await getRegistrationFormFieldsForRegistration(
      shop,
      details.customData,
      admin,
    );

    const resolvedCustomDataLabels = buildCustomDataLabels(effectiveFormFields);
    const resolvedRegistrationLayout = buildRegistrationAdminLayout(
      effectiveFormFields,
      details.customData &&
        typeof details.customData === "object" &&
        !Array.isArray(details.customData)
        ? (details.customData as Record<string, unknown>)
        : null,
    );

    const paymentTermsOptions = isCompanyRegistration
      ? buildPaymentTermsSelectOptions(await fetchPaymentTermsTemplates(admin))
      : [];

    const b2bCompanySettings = isCompanyRegistration
      ? readB2bCompanyAdminSettings(details.customData)
      : null;

    return {
      id: params.id ?? "",
      ...details,
      createdAt: details.createdAt.toISOString(),
      reviewedAt: details.reviewedAt?.toISOString() ?? null,
      customDataLabels: resolvedCustomDataLabels,
      registrationLayout: resolvedRegistrationLayout,
      merchantPlan,
      isCompanyRegistration,
      paymentTermsOptions,
      b2bCompanySettings,
    };
  } catch (error) {
    console.error("Error loading customer details", error);
    return { error: "Failed to load customer details. Please try again later." };
  }
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  const rawId = params.id;
  if (!rawId || !shop) {
    return { success: false, error: "Missing id or shop" };
  }
  const id = decodeURIComponent(rawId);
  if (request.method !== "POST") return { success: false, error: "Invalid method" };

  try {
    const formData = await request.formData();
    const intent = formData.get("intent");

    const currentRegistration = await getRegistrationDetails(id, shop);
    if (!currentRegistration) {
      return { success: false, error: "Customer not found" };
    }

    if (intent === "delete") {
      const rawMode = (formData.get("deleteMode") as string | null)?.trim() || "both";
      const deleteMode = rawMode === "shopify" || rawMode === "app" || rawMode === "both" ? rawMode : "both";
      await deleteCustomer(admin, id, deleteMode, shop);
      return redirect("/app/customers");
    }

    if (intent === "resendRejection") {
      const email = currentRegistration.email?.trim();
      if (email) {
        const { shopName, shopEmail } = await getShopNameAndEmail(admin, shop);
        const result = await sendRejectionEmail(shop, email, {
          shopName,
          shopEmail,
          customerFirstName: currentRegistration.firstName?.trim() || "Customer",
        });
        return { success: result.sent, error: result.reason ?? undefined, resendRejection: true };
      }
      return { success: false, error: "No email for this customer.", resendRejection: true };
    }

    if (intent === "resendApproval") {
      const merchantPlan = await resolveMerchantPlanForAdmin(admin, shop);
      if (!planAllowsResendApprovalEmail(merchantPlan)) {
        return {
          success: false,
          error:
            "Resending approval emails requires Standard or Premium. Upgrade under Settings → Pricing.",
          resendApproval: true,
        };
      }
      const email = currentRegistration.email?.trim();
      if (email) {
        const { shopName, shopEmail } = await getShopNameAndEmail(admin, shop);
        const result = await sendApprovalEmail(shop, email, {
          shopName,
          shopEmail,
          customerFirstName: currentRegistration.firstName?.trim() || "Customer",
          activationUrl: undefined,
        });
        return { success: result.sent, error: result.reason ?? undefined, resendApproval: true };
      }
      return { success: false, error: "No email for this customer.", resendApproval: true };
    }

    if (intent !== "save") return { success: false, error: "Invalid intent" };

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
    // When saving as "Approved", if this is a pending registration (db-*), create customer in Shopify first
    if (newStatus === "approved" && id.startsWith("db-")) {
      if (currentRegistration.status === "pending") {
        try {
          const approveResult = await approveCustomer(admin, id, shop, session?.accessToken ?? "", {
            registrationPatch,
          });
          if (approveResult.activationUrl) approvalActivationUrl = approveResult.activationUrl;
          if (approveResult.shopifyCustomerId) {
            approvedShopifyCustomerId = approveResult.shopifyCustomerId;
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
          const message = err instanceof Error ? err.message : "Failed to create customer in Shopify";
          return { success: false, error: message };
        }
      }
    }

    // B2B company settings sync only on the approve transition, not on later edits.
    const shouldSyncB2bToShopify =
      isCompanyForm && newStatus === "approved" && !isAlreadyApproved;

    const shopifyCustomerIdForSync = isAlreadyApproved
      ? null
      : await resolveShopifyCustomerIdForRegistration(admin, {
          customerId:
            approvedShopifyCustomerId ??
            (id.startsWith("db-") ? currentRegistration.customerId : id),
          email: currentRegistration.email,
        });

    if (shouldSyncB2bToShopify) {
      await ensureCompanyLocationIdOnCustomData(admin, mergedCustomData, {
        shopifyCustomerId: shopifyCustomerIdForSync,
      });
    }

    const companyRegistrationPayload =
      isCompanyForm && shouldSyncB2bToShopify
        ? buildCompanyRegistrationPayload({
            company: ((formData.get("company") as string) || "").trim() || null,
            firstName: (formData.get("firstName") as string)?.trim() ?? "",
            lastName: (formData.get("lastName") as string)?.trim() ?? "",
            email: (formData.get("email") as string)?.trim() ?? currentRegistration.email,
            phone: phoneNormalized,
            customData: mergedCustomData,
          })
        : null;
    const companySyncPayload = companyRegistrationPayload
      ? {
          companyName: companyRegistrationPayload.companyName,
          companyExternalId: companyRegistrationPayload.companyId,
          firstName: companyRegistrationPayload.firstName,
          lastName: companyRegistrationPayload.lastName,
          phone: companyRegistrationPayload.phone,
        }
      : null;

    const result = await updateRegistrationDetails(id, shop, {
      firstName: formData.get("firstName") as string,
      lastName: formData.get("lastName") as string,
      email: formData.get("email") as string,
      phone: phoneNormalized,
      company: (formData.get("company") as string) || null,
      note: (formData.get("note") as string) || null,
      status: newStatus,
      customData: Object.keys(mergedCustomData).length > 0 ? mergedCustomData as Record<string, string> : undefined,
    });

    if (result.error) return { success: false, error: result.error };

    // Emails are sent fire-and-forget after the DB save so the merchant's "Save"
    // click returns immediately. Failures are logged but never bubble up to the user
    // — the registration row is the source of truth, the email is a notification.
    if (newStatus === "denied") {
      const toEmail = currentRegistration.email?.trim();
      if (toEmail) {
        const customerFirstName =
          (formData.get("firstName") as string)?.trim() || currentRegistration.firstName?.trim() || "Customer";
        getShopNameAndEmail(admin, shop)
          .then(({ shopName, shopEmail }) =>
            sendRejectionEmail(shop, toEmail, { shopName, shopEmail, customerFirstName })
          )
          .catch((err) => console.error("[Deny] Email send failed:", err));
      }
    }

    const didJustApprove = id.startsWith("db-") && currentRegistration.status === "pending" && newStatus === "approved";
    if (newStatus === "approved" && didJustApprove) {
      const toEmail = currentRegistration.email?.trim();
      if (toEmail) {
        const customerFirstName =
          (formData.get("firstName") as string)?.trim() || currentRegistration.firstName?.trim() || "Customer";
        getShopNameAndEmail(admin, shop)
          .then(({ shopName, shopEmail }) =>
            sendApprovalEmail(shop, toEmail, {
              shopName,
              shopEmail,
              customerFirstName,
              activationUrl: approvalActivationUrl ?? undefined,
            })
          )
          .catch((err) => console.error("[Approve] Email send failed:", err));
      }
    }

    // Sync to Shopify only on approve (or non-approved saves with an existing customer).
    // Already-approved edits are app-DB only — do not push profile/marketing to Shopify.
    const shopifyCustomerId = shopifyCustomerIdForSync;
    if (shopifyCustomerId && !isAlreadyApproved) {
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
        customData: Object.keys(mergedCustomData).length > 0 ? mergedCustomData as Record<string, string> : undefined,
      });
      if (updateResult.error) return { success: false, error: updateResult.error };

      const marketingOptIns = getMarketingOptIns(mergedCustomData);
      await applyMarketingConsentToShopifyCustomer(
        admin,
        shopifyCustomerId,
        marketingOptIns,
        Boolean((phone || "").trim()),
        { shopDomain: shop, accessToken: session?.accessToken ?? "" },
      );
    }

    if (shouldSyncB2bToShopify) {
      try {
        await syncCompanyB2bSettingsForRegistration(admin, mergedCustomData, {
          shopifyCustomerId: shopifyCustomerIdForSync,
          registration: companySyncPayload ?? undefined,
        });
        await updateRegistrationDetails(id, shop, {
          customData: mergedCustomData as Record<string, string>,
        });
      } catch (syncErr) {
        const message =
          syncErr instanceof Error ? syncErr.message : "Failed to sync B2B company settings to Shopify.";
        return { success: false, error: message };
      }
    } else if (isCompanyForm && newStatus === "approved" && isAlreadyApproved) {
      try {
        const shopifyCustomerIdForRoleSync = await resolveShopifyCustomerIdForRegistration(admin, {
          customerId: id.startsWith("db-") ? currentRegistration.customerId : id,
          email: currentRegistration.email,
        });
        await ensureCompanyLocationIdOnCustomData(admin, mergedCustomData, {
          shopifyCustomerId: shopifyCustomerIdForRoleSync,
        });
        const b2bSettings = readB2bCompanyAdminSettings(mergedCustomData);
        if (
          b2bSettings.shopifyCompanyContactId &&
          b2bSettings.shopifyCompanyLocationId &&
          b2bSettings.shopifyCompanyId
        ) {
          await ensureCompanyContactOrderingRole(admin, {
            companyContactId: b2bSettings.shopifyCompanyContactId,
            companyLocationId: b2bSettings.shopifyCompanyLocationId,
            companyId: b2bSettings.shopifyCompanyId,
          });
          await updateRegistrationDetails(id, shop, {
            customData: mergedCustomData as Record<string, string>,
          });
        }
      } catch (syncErr) {
        const message =
          syncErr instanceof Error
            ? syncErr.message
            : "Failed to approve company ordering in Shopify.";
        return { success: false, error: message };
      }
    }

    return { success: true };
  } catch (error) {
    console.error("Error saving customer details", error);
    return { success: false, error: "Failed to save customer details. Please try again later." };
  }
};

export default function CustomerDetailPage() {
  const data = useLoaderData<LoaderData>();
  const actionData = useActionData<Awaited<ReturnType<typeof action>>>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const fetcher = useFetcher<Awaited<ReturnType<typeof action>>>();
  const deleteFetcher = useFetcher();
  const isSaving = navigation.state === "submitting";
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
  const isRejectionEmailDisabled =
    resendResult?.error === "Rejection email is disabled in Settings.";
  const isApprovalEmailDisabled =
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
    if (!actionData || !isActionJson(actionData)) return;
    if (actionData.resendRejection || actionData.resendApproval) return;
    if (actionData.success) {
      setSaveBanner({ tone: "success", message: "Customer details saved." });
      return;
    }
    if (actionData.error) {
      setSaveBanner({ tone: "critical", message: actionData.error });
      if (!("error" in data)) {
        setStatus(data.status ?? "pending");
      }
    }
  }, [actionData, data]);

  useEffect(() => {
    if (!saveBanner) return;
    const timer = window.setTimeout(() => setSaveBanner(null), 3000);
    return () => window.clearTimeout(timer);
  }, [saveBanner]);

  const buildAuthenticatedFileProxyUrl = useCallback(
    (rawUrl: string, fileName: string, inline = false) => {
      const params = new URLSearchParams({ url: rawUrl, name: fileName });
      if (inline) params.set("inline", "1");
      return `/app/download-file?${params.toString()}`;
    },
    [],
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
      alert("Download failed. Please try again.");
    }
  }, [buildAuthenticatedFileProxyUrl]);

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
  const initialB2b = !("error" in data) && data.b2bCompanySettings ? data.b2bCompanySettings : null;
  const [b2bPaymentTerms, setB2bPaymentTerms] = useState(initialB2b?.paymentTermsTemplateId ?? "");
  const [b2bEditableShipping, setB2bEditableShipping] = useState(
    initialB2b?.editableShippingAddress ?? false,
  );
  const [b2bCheckoutToDraft, setB2bCheckoutToDraft] = useState(initialB2b?.checkoutToDraft ?? false);
  const [b2bTaxSetting, setB2bTaxSetting] = useState<B2bTaxSetting>(
    initialB2b?.taxSetting ?? "collect_unless_exemptions",
  );
  const [b2bTaxId, setB2bTaxId] = useState(initialB2b?.taxRegistrationId ?? "");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [activeSubmitAction, setActiveSubmitAction] = useState<"save" | "approve" | "reject" | null>(null);
  const lastSyncedLoaderRevisionRef = useRef<string | null>(
    "error" in data ? null : registrationLoaderRevision(data),
  );
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (navigation.state === "idle") {
      setActiveSubmitAction(null);
    }
  }, [navigation.state]);

  useEffect(() => {
    if ("error" in data) return;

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
  }, [data]);

  const hasUnsavedChanges = useMemo(() => {
    if (!lastSyncedLoaderRevisionRef.current || "error" in data) return false;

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
  ]);

  const handleDiscard = useCallback(() => {
    if ("error" in data) return;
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
  }, [data]);

  const handlePhoneChange = (value: string) => {
    const cleaned = ensureE164RegistrationPhone(value) || normalizeRegistrationPhone(value);
    setPhone(cleaned);
    setPhoneError(validateStoredRegistrationPhone(cleaned));
  };

  const registrationValidationError = useMemo(() => {
    if ("error" in data) return null;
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

  const handleBack = useCallback(() => {
    navigate("/app/customers");
  }, [navigate]);

  const persistedStatus = "error" in data ? "pending" : (data.status ?? "pending");
  const statusMeta = useMemo(() => {
    if (persistedStatus === "approved") {
      return { label: "Approved", badgeTone: "success" as const };
    }
    if (persistedStatus === "denied") {
      return { label: "Rejected", badgeTone: "critical" as const };
    }
    return { label: "Pending", badgeTone: "attention" as const };
  }, [persistedStatus]);

  const useLegacyRegistrationLayout = useMemo(() => {
    if (!data || "error" in data) return true;
    return data.registrationLayout.length === 0;
  }, [data]);

  const newsletterAdminField = useMemo((): Extract<
    RegistrationDetailLayoutItem,
    { kind: "field" }
  > | null => {
    if (!data || "error" in data) return null;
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
        <TextField
          key={`newsletter-${apiKey}`}
          label={label}
          helpText={helpText}
          name={`customData.${apiKey}`}
          value={stored}
          onChange={(v) =>
            setCustomDataValues((prev) => ({
              ...prev,
              [apiKey]: v,
            }))
          }
          autoComplete="off"
          multiline
        />
      );
    }

    const selectedValues = selected.filter((channel) =>
      choices.some((choice) => choice.value === channel),
    );

    return (
      <BlockStack key={`newsletter-${apiKey}`} gap="200">
        <input
          type="hidden"
          name={`customData.${apiKey}`}
          value={serializeNewsletterSelectedChannels(selectedValues)}
        />
        <ChoiceList
          title={label}
          titleHidden={false}
          allowMultiple
          choices={choices}
          selected={selectedValues}
          onChange={(next) => {
            const nextSelected = next.filter((value): value is MarketingChannel =>
              value === "email" || value === "sms" || value === "whatsapp",
            );
            setCustomDataValues((prev) => ({
              ...prev,
              [apiKey]: serializeNewsletterSelectedChannels(nextSelected),
            }));
          }}
        />
        {helpText ? (
          <Text as="p" variant="bodySm" tone="subdued">
            {helpText}
          </Text>
        ) : null}
      </BlockStack>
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
      <SectionCard title={label || "Newsletter"}>
        <BlockStack gap="300">
          <input
            type="hidden"
            name={`customData.${apiKey}`}
            value={serializeNewsletterSelectedChannels(selectedValues)}
          />
          <BlockStack gap="200">
            {choices.map((choice) => (
              <Checkbox
                key={choice.value}
                label={choice.label}
                checked={selectedValues.includes(choice.value)}
                onChange={(checked) => {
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
          </BlockStack>
          {helpText ? (
            <Text as="p" variant="bodySm" tone="subdued">
              {helpText}
            </Text>
          ) : null}
        </BlockStack>
      </SectionCard>
    );
  };

  const renderOneCustomDataEntry = (key: string, value: unknown) => {
    if (!data || "error" in data) return null;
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

    let displayValue = customDataValues[key] ?? plainText;
    if (
      typeof displayValue === "string" &&
      displayValue.length === 2 &&
      /^[A-Z]{2}$/.test(displayValue) &&
      /country/i.test(label)
    ) {
      try {
        const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
        const fullName = regionNames.of(displayValue);
        if (fullName) {
          displayValue = fullName;
        }
      } catch {
        /* ignore unsupported Intl.DisplayNames */
      }
    }

    const currentValue = displayValue;
    const isMultiline = currentValue.includes("\n");

    return (
      <BlockStack key={key} gap="200">
        <Text as="p" variant="bodySm" fontWeight="medium">
          {label}
        </Text>
        {isFileField ? (
          <BlockStack gap="200">
            {fileList.map((file, idx) => {
              const fname = file.name || `File ${idx + 1}`;
              const sizeKb = typeof file.size === "number" ? (file.size / 1024).toFixed(1) + " KB" : "";
              const mime = file.type || "";
              const isImage = mime.startsWith("image/");

              return (
                <Box
                  key={idx}
                  padding="300"
                  background="bg-surface-secondary"
                  borderRadius="200"
                >
                  <InlineStack gap="400" align="space-between" blockAlign="center">
                    <InlineStack gap="300" blockAlign="center">
                      <Thumbnail
                        source={isImage && file.url ? buildAuthenticatedFileProxyUrl(file.url, fname, true) : FileIcon}
                        alt={fname}
                        size="small"
                      />
                      <BlockStack gap="050">
                        <Text as="p" fontWeight="medium" breakWord>
                          {fname}
                        </Text>
                        <Text as="p" variant="bodySm" tone="subdued">
                          {[sizeKb, mime].filter(Boolean).join(" · ")}
                        </Text>
                      </BlockStack>
                    </InlineStack>

                    <ButtonGroup variant="segmented">
                      {file.url ? (
                        <>
                          <Button
                            size="slim"
                            url={buildAuthenticatedFileProxyUrl(file.url, fname, true)}
                            target="_blank"
                          >
                            View
                          </Button>
                          <Button size="slim" onClick={() => handleDownload(file.url!, fname)}>
                            Download
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="slim"
                          url={`/app/customer-file/${encodeURIComponent(data.id as string)}?field=${encodeURIComponent(key)}&index=${idx}`}
                        >
                          Download
                        </Button>
                      )}
                    </ButtonGroup>
                  </InlineStack>
                </Box>
              );
            })}
          </BlockStack>
        ) : (
          <TextField
            label={label}
            labelHidden
            name={`customData.${key}`}
            value={currentValue}
            onChange={(v) =>
              setCustomDataValues((prev) => ({
                ...prev,
                [key]: v,
              }))
            }
            autoComplete="off"
            multiline={isMultiline}
          />
        )}
      </BlockStack>
    );
  };

  if (!data || "error" in data) {
    return (
      <Page title="Customer" backAction={{ content: "Back", onAction: handleBack }}>
        <SectionCard>
          <Text as="p" tone="critical">Customer not found.</Text>
        </SectionCard>
      </Page>
    );
  }

  const planAllowsResend = planAllowsResendApprovalEmail(data.merchantPlan);

  const layoutHasCompany = data.registrationLayout.some(
    (item) =>
      item.kind === "field" &&
      (item.apiKey === "company" || item.fieldType === "company"),
  );

  return (
    <Page
      title={`${data.firstName} ${data.lastName}`}
      backAction={{ content: "Back", onAction: handleBack }}
      primaryAction={
        hasUnsavedChanges
          ? {
              content: "Save changes",
              disabled: isSaving || !!registrationValidationError,
              loading: isSaving && activeSubmitAction === "save",
              onAction: () => {
                if (isSaving || registrationValidationError) return;
                submitRegistration(status, "save");
              },
            }
          : undefined
      }
      secondaryActions={
        hasUnsavedChanges
          ? [
              {
                content: "Discard",
                disabled: isSaving,
                onAction: () => {
                  if (isSaving) return;
                  flushSync(() => {
                    handleDiscard();
                  });
                },
              },
            ]
          : undefined
      }
    >
      <BlockStack gap="400">
        {saveBanner ? (
          <Banner tone={saveBanner.tone} onDismiss={() => setSaveBanner(null)}>
            {saveBanner.message}
          </Banner>
        ) : null}
        <Text as="p" variant="bodySm" tone="subdued">
          Saves after approval stay in the app only. Edit first, then approve, to sync to Shopify.
        </Text>
        <Form id="customer-edit-form" method="post" ref={formRef}>
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="status" value={status} />
          <input type="hidden" name="note" value={note} />
          <Layout>
            <Layout.Section>
              <SectionCard title="Registration details">
                <BlockStack gap="500">
              {useLegacyRegistrationLayout ? (
                <>
                  <TextField
                    label="First name"
                    name="firstName"
                    value={firstName}
                    onChange={setFirstName}
                    autoComplete="given-name"
                  />
                  <TextField
                    label="Last name"
                    name="lastName"
                    value={lastName}
                    onChange={setLastName}
                    autoComplete="family-name"
                  />
                  <>
                    <input type="hidden" name="email" value={email} />
                    <TextField
                      label="Email"
                      type="email"
                      value={email}
                      autoComplete="email"
                      disabled
                      helpText="Email cannot be changed from the admin. Ask the customer to update it in their Shopify account."
                    />
                  </>
                  <TextField
                    label="Phone"
                    name="phone"
                    type="tel"
                    value={phone}
                    onChange={handlePhoneChange}
                    autoComplete="tel"
                    error={phoneError ?? undefined}
                  />
                  <TextField
                    label="Company"
                    name="company"
                    value={company}
                    onChange={setCompany}
                    autoComplete="organization"
                  />
                </>
              ) : (
                <>
                  {data.isCompanyRegistration && !layoutHasCompany ? (
                    <TextField
                      label="Company"
                      name="company"
                      value={company}
                      onChange={setCompany}
                      autoComplete="organization"
                      helpText="Required to approve company registrations."
                    />
                  ) : null}
                  {data.registrationLayout.map((item, layoutIdx) => {
                    if (item.kind === "heading") {
                      return (
                        <BlockStack key={`heading-${layoutIdx}`} gap="200">
                          <Text as="h3" variant="headingSm">
                            {item.label}
                          </Text>
                          {item.helpText ? (
                            <Text as="p" variant="bodySm" tone="subdued">
                              {item.helpText}
                            </Text>
                          ) : null}
                        </BlockStack>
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
                        <TextField
                          key={`fld-${layoutIdx}-${apiKey}`}
                          label={label}
                          helpText={helpText}
                          name="firstName"
                          value={firstName}
                          onChange={setFirstName}
                          autoComplete="given-name"
                        />
                      );
                    }
                    if (apiKey === "lastName") {
                      return (
                        <TextField
                          key={`fld-${layoutIdx}-${apiKey}`}
                          label={label}
                          helpText={helpText}
                          name="lastName"
                          value={lastName}
                          onChange={setLastName}
                          autoComplete="family-name"
                        />
                      );
                    }
                    if (apiKey === "email") {
                      return (
                        <Fragment key={`fld-${layoutIdx}-${apiKey}`}>
                          <input type="hidden" name="email" value={email} />
                          <TextField
                            label={label}
                            helpText={
                              helpText?.trim()
                                ? helpText
                                : "Email cannot be changed from the admin. Ask the customer to update it in their Shopify account."
                            }
                            type="email"
                            value={email}
                            autoComplete="email"
                            disabled
                          />
                        </Fragment>
                      );
                    }
                    if (apiKey === "phone") {
                      return (
                        <TextField
                          key={`fld-${layoutIdx}-${apiKey}`}
                          label={label}
                          helpText={helpText}
                          name="phone"
                          type="tel"
                          value={phone}
                          onChange={handlePhoneChange}
                          autoComplete="tel"
                          error={phoneError ?? undefined}
                        />
                      );
                    }
                    if (apiKey === "company") {
                      return (
                        <TextField
                          key={`fld-${layoutIdx}-${apiKey}`}
                          label={label}
                          helpText={helpText}
                          name="company"
                          value={company}
                          onChange={setCompany}
                          autoComplete="organization"
                        />
                      );
                    }

                    if (fieldType === "company_id" || apiKey === "companyId") {
                      const rawCompanyId = data.customData?.[apiKey];
                      const companyIdValue =
                        customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCompanyId);
                      return (
                        <TextField
                          key={`fld-${layoutIdx}-${apiKey}`}
                          label={label}
                          helpText={helpText}
                          name={`customData.${apiKey}`}
                          value={companyIdValue}
                          onChange={(v) =>
                            setCustomDataValues((prev) => ({
                              ...prev,
                              [apiKey]: v,
                            }))
                          }
                          autoComplete="off"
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
                          <TextField
                            label={label}
                            helpText={
                              helpText?.trim()
                                ? helpText
                                : "Email cannot be changed from the admin. Ask the customer to update it in their Shopify account."
                            }
                            type="email"
                            value={lockedEmailValue}
                            autoComplete="email"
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

                    const selectOptions =
                      (fieldType === "dropdown" || fieldType === "radio") &&
                      options &&
                      options.length > 0
                        ? [{ label: "—", value: "" }, ...options.map((o) => ({ label: o, value: o }))]
                        : null;

                    if (selectOptions) {
                      const v =
                        customDataValues[apiKey] ?? normalizeCustomDataValueForText(rawCustom);
                      return (
                        <BlockStack key={`fld-${layoutIdx}-${apiKey}`} gap="200">
                          <input type="hidden" name={`customData.${apiKey}`} value={v} />
                          <Select
                            label={label}
                            helpText={helpText}
                            options={selectOptions}
                            value={v}
                            onChange={(next: string) =>
                              setCustomDataValues((prev) => ({
                                ...prev,
                                [apiKey]: next,
                              }))
                            }
                          />
                        </BlockStack>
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

                    let displayVal = customDataValues[apiKey] ?? parsed.plainText;
                    if (
                      typeof displayVal === "string" &&
                      displayVal.length === 2 &&
                      /^[A-Z]{2}$/.test(displayVal) &&
                      /country/i.test(label)
                    ) {
                      try {
                        const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
                        const fullName = regionNames.of(displayVal);
                        if (fullName) displayVal = fullName;
                      } catch {
                        /* ignore */
                      }
                    }

                    const multiline =
                      fieldType === "textarea" ||
                      fieldType === "checkbox" ||
                      displayVal.includes("\n");

                    return (
                      <TextField
                        key={`fld-${layoutIdx}-${apiKey}`}
                        label={label}
                        helpText={helpText}
                        name={`customData.${apiKey}`}
                        value={displayVal}
                        onChange={(v) =>
                          setCustomDataValues((prev) => ({
                            ...prev,
                            [apiKey]: v,
                          }))
                        }
                        autoComplete="off"
                        multiline={multiline}
                        type={fieldType === "number" ? "number" : "text"}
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
                  <BlockStack gap="300">
                    <Text as="p" variant="bodySm" fontWeight="semibold">
                      Uploaded files / other fields
                    </Text>
                    {Object.entries(data.customData as Record<string, unknown>)
                      .filter(([key]) => !isInternalRegistrationCustomDataKey(key))
                      .map(([key, value]) => renderOneCustomDataEntry(key, value))}
                  </BlockStack>
                )}
                </BlockStack>
              </SectionCard>
            </Layout.Section>
            <Layout.Section variant="oneThird">
              <BlockStack gap="400">
              <SectionCard>
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Status
                  </Text>
                  <Button
                    variant="plain"
                    icon={DeleteIcon}
                    accessibilityLabel="Delete customer"
                    tone="critical"
                    disabled={isSaving || deleteFetcher.state !== "idle"}
                    loading={deleteFetcher.state !== "idle"}
                    onClick={() => setShowDeleteModal(true)}
                  />
                </InlineStack>
                <BlockStack gap="300">
                  <InlineStack align="space-between" blockAlign="center">
                    <Text as="span" variant="bodySm" tone="subdued">
                      Status
                    </Text>
                    <Badge tone={statusMeta.badgeTone}>{statusMeta.label}</Badge>
                  </InlineStack>
                  {data.status === "pending" && (
                    <BlockStack gap="200">
                      <ButtonGroup>
                        <Button
                          size="slim"
                          variant="primary"
                          disabled={isSaving || !!registrationValidationError}
                          loading={isSaving && activeSubmitAction === "approve"}
                          onClick={() => submitRegistration("approved", "approve")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="slim"
                          tone="critical"
                          disabled={isSaving || !!registrationValidationError}
                          loading={isSaving && activeSubmitAction === "reject"}
                          onClick={() => submitRegistration("denied", "reject")}
                        >
                          Reject
                        </Button>
                      </ButtonGroup>
                      {registrationValidationError ? (
                        <Text as="p" variant="bodySm" tone="critical">
                          {registrationValidationError}
                        </Text>
                      ) : null}
                    </BlockStack>
                  )}
                  {data.status === "denied" && (
                    <Button
                      size="slim"
                      variant="secondary"
                      onClick={() => fetcher.submit({ intent: "resendRejection" }, { method: "post" })}
                      disabled={fetcher.state !== "idle"}
                      loading={isResendingRejection}
                    >
                      Resend rejection email
                    </Button>
                  )}
                  {data.status === "approved" && (
                    <BlockStack gap="150">
                      <Button
                        size="slim"
                        variant="secondary"
                        onClick={() => fetcher.submit({ intent: "resendApproval" }, { method: "post" })}
                        disabled={!planAllowsResend || fetcher.state !== "idle"}
                        loading={isResendingApproval}
                      >
                        Resend approval email
                      </Button>
                      {!planAllowsResend ? (
                        <Text as="p" variant="bodySm" tone="subdued">
                          <Text as="span" fontWeight="semibold">
                            Standard or Premium:
                          </Text>{" "}
                          Resending the approval email from this page unlocks after you upgrade (Settings → Pricing).
                        </Text>
                      ) : null}
                    </BlockStack>
                  )}
                  {resendResult && resendResult.success && showResendSuccessBanner && (
                    <Banner tone="success" onDismiss={() => setShowResendSuccessBanner(false)}>
                      Rejection email sent.
                    </Banner>
                  )}
                  {resendResult && !resendResult.success && resendResult.error && showResendErrorBanner && (
                    <Banner tone="critical" onDismiss={() => setShowResendErrorBanner(false)}>
                      <BlockStack gap="200">
                        <Text as="p">{resendResult.error}</Text>
                        {isRejectionEmailDisabled && (
                          <InlineStack>
                            <Button
                              size="slim"
                              onClick={() => navigate("/app/settings?section=email&sub=smtp")}
                            >
                              Go to SMTP setup
                            </Button>
                          </InlineStack>
                        )}
                      </BlockStack>
                    </Banner>
                  )}
                  {resendApprovalResult && resendApprovalResult.success && showResendApprovalSuccessBanner && (
                    <Banner tone="success" onDismiss={() => setShowResendApprovalSuccessBanner(false)}>
                      Approval email sent.
                    </Banner>
                  )}
                  {resendApprovalResult &&
                    !resendApprovalResult.success &&
                    resendApprovalResult.error &&
                    showResendApprovalErrorBanner && (
                      <Banner tone="critical" onDismiss={() => setShowResendApprovalErrorBanner(false)}>
                        <BlockStack gap="200">
                          <Text as="p">{resendApprovalResult.error}</Text>
                          {isApprovalEmailDisabled && (
                            <InlineStack>
                              <Button
                                size="slim"
                                onClick={() => navigate("/app/settings?section=email&sub=smtp")}
                              >
                                Go to SMTP setup
                              </Button>
                            </InlineStack>
                          )}
                        </BlockStack>
                      </Banner>
                    )}
                  <BlockStack gap="100">
                    <Text as="p" variant="bodySm" tone="subdued">
                      Date joined
                    </Text>
                    <Text as="p" variant="bodyMd">
                      {data.createdAt ? new Date(data.createdAt).toLocaleString() : "—"}
                    </Text>
                  </BlockStack>
                  {data.reviewedAt && (
                    <BlockStack gap="100">
                      <Text as="p" variant="bodySm" tone="subdued">
                        Reviewed at
                      </Text>
                      <Text as="p" variant="bodyMd">{new Date(data.reviewedAt).toLocaleString()}</Text>
                    </BlockStack>
                  )}
                  {data.reviewedBy && (
                    <BlockStack gap="100">
                      <Text as="p" variant="bodySm" tone="subdued">
                        Reviewed by
                      </Text>
                      <Text as="p" variant="bodyMd">{data.reviewedBy}</Text>
                    </BlockStack>
                  )}
                </BlockStack>
              </SectionCard>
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
                  <SectionCard title="Checkout">
                    <BlockStack gap="300">
                      <input
                        type="hidden"
                        name="b2bEditableShippingAddress"
                        value={b2bEditableShipping ? "true" : "false"}
                      />
                      <Checkbox
                        label="Allow customers to ship to any one-time address"
                        checked={b2bEditableShipping}
                        onChange={setB2bEditableShipping}
                      />
                      <input
                        type="hidden"
                        name="b2bCheckoutToDraft"
                        value={b2bCheckoutToDraft ? "true" : "false"}
                      />
                      <ChoiceList
                        title="Order submission"
                        choices={[
                          {
                            label: "Automatically submit orders",
                            value: "auto",
                            helpText:
                              "Orders without shipping addresses will be submitted as draft orders",
                          },
                          {
                            label: "Submit all orders as drafts for review",
                            value: "draft",
                          },
                        ]}
                        selected={[b2bCheckoutToDraft ? "draft" : "auto"]}
                        onChange={(selected) => setB2bCheckoutToDraft(selected[0] === "draft")}
                      />
                    </BlockStack>
                  </SectionCard>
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
                  <SectionCard title="Tax details">
                    <BlockStack gap="400">
                      <TextField
                        label="Tax ID"
                        name="b2bTaxRegistrationId"
                        value={b2bTaxId}
                        onChange={setB2bTaxId}
                        autoComplete="off"
                      />
                      <input type="hidden" name="b2bTaxSetting" value={b2bTaxSetting} />
                      <Select
                        label="Tax settings"
                        options={B2B_TAX_SETTING_OPTIONS}
                        value={b2bTaxSetting}
                        onChange={(value) => setB2bTaxSetting(value as B2bTaxSetting)}
                      />
                    </BlockStack>
                  </SectionCard>
                  <SectionCard title="Payment terms">
                    <BlockStack gap="400">
                      <Select
                        label="Payment terms"
                        labelHidden
                        options={data.paymentTermsOptions}
                        value={b2bPaymentTerms}
                        onChange={setB2bPaymentTerms}
                      />
                      <input type="hidden" name="b2bPaymentTermsTemplateId" value={b2bPaymentTerms} />
                    </BlockStack>
                  </SectionCard>
                </>
              )}
              </BlockStack>
            </Layout.Section>
          </Layout>
        </Form>
        <Modal
          open={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          title="Delete customer?"
          secondaryActions={[{ content: "Cancel", onAction: () => setShowDeleteModal(false) }]}
        >
          <Modal.Section>
            <BlockStack gap="400">
              <Text as="p">
                Choose how you want to delete this customer. This action cannot be undone.
              </Text>
              <BlockStack gap="300">
                <button
                  type="button"
                  disabled={deleteFetcher.state !== "idle"}
                  onClick={() => {
                    deleteFetcher.submit({ intent: "delete", deleteMode: "shopify" }, { method: "post" });
                    setShowDeleteModal(false);
                  }}
                  style={{
                    width: "100%",
                    padding: "12px 16px",
                    borderRadius: 8,
                    border: "1px solid #d0d4d9",
                    backgroundColor: "#ffffff",
                    textAlign: "left",
                    cursor: deleteFetcher.state !== "idle" ? "default" : "pointer",
                  }}
                >
                  <BlockStack gap="050">
                    <Text as="p" fontWeight="semibold">
                      Delete from Shopify only
                    </Text>
                    <Text as="p" tone="subdued">
                      Remove from Shopify customers and Companies. App records will remain.
                    </Text>
                  </BlockStack>
                </button>

                <button
                  type="button"
                  disabled={deleteFetcher.state !== "idle"}
                  onClick={() => {
                    deleteFetcher.submit({ intent: "delete", deleteMode: "app" }, { method: "post" });
                    setShowDeleteModal(false);
                  }}
                  style={{
                    width: "100%",
                    padding: "12px 16px",
                    borderRadius: 8,
                    border: "1px solid #d0d4d9",
                    backgroundColor: "#ffffff",
                    textAlign: "left",
                    cursor: deleteFetcher.state !== "idle" ? "default" : "pointer",
                  }}
                >
                  <BlockStack gap="050">
                    <Text as="p" fontWeight="semibold">
                      Delete from App server only
                    </Text>
                    <Text as="p" tone="subdued">
                      Remove from app database. Shopify customers and Companies will remain.
                    </Text>
                  </BlockStack>
                </button>

                <button
                  type="button"
                  disabled={deleteFetcher.state !== "idle"}
                  onClick={() => {
                    deleteFetcher.submit({ intent: "delete", deleteMode: "both" }, { method: "post" });
                    setShowDeleteModal(false);
                  }}
                  style={{
                    width: "100%",
                    padding: "12px 16px",
                    borderRadius: 8,
                    border: "1px solid #ef4444",
                    backgroundColor: "#fef2f2",
                    textAlign: "left",
                    cursor: deleteFetcher.state !== "idle" ? "default" : "pointer",
                  }}
                >
                  <BlockStack gap="050">
                    <Text as="p" fontWeight="semibold" tone="critical">
                      Delete from Both
                    </Text>
                    <Text as="p" tone="critical">
                      Remove from Shopify customers, Companies, and app database. This cannot be undone.
                    </Text>
                  </BlockStack>
                </button>
              </BlockStack>
            </BlockStack>
          </Modal.Section>
        </Modal>
      </BlockStack>
    </Page>
  );
}

export function ErrorBoundary({ error }: { error: unknown }) {
  const navigate = useNavigate();
  const message =
    error instanceof Error
      ? error.message
      : "Something went wrong while loading this customer.";

  const handleBack = () => {
    navigate("/app/customers");
  };

  return (
    <Page
      title="Customer"
      backAction={{ content: "Back", onAction: handleBack }}
    >
      <SectionCard>
        <BlockStack gap="400">
          <Text as="h2" variant="headingSm">
            Application error
          </Text>
          <Text as="p" tone="critical">
            {message}
          </Text>
          <Button onClick={() => navigate("/app/customers")}>Back to customers</Button>
        </BlockStack>
      </SectionCard>
    </Page>
  );
}
