import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { createHash, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import { authenticate } from "../shopify.server";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import { appProxyAuthFailure } from "../lib/app-proxy-rejection";
import { formatUnknownThrown } from "../lib/unknown-thrown.server";
import {
    REGISTRATION_ABUSE_GENERIC_ERROR,
    REGISTRATION_HONEYPOT_FIELD,
    REGISTRATION_RENDERED_AT_FIELD,
    RegistrationContentTypeError,
    RequestBodyTooLargeError,
    assertContentLengthAllowed,
    evaluateRegistrationHoneypot,
    parseRegistrationFormData,
    parseRenderedAtField,
} from "../lib/registration-abuse";
import {
    checkRegisterEmailRateLimit,
    checkRegisterShopRateLimit,
} from "../lib/rate-limit-durable.server";
import { resolveStorefrontCustomerAccountsVersion } from "../lib/shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "../lib/storefront-auth";
import { resolveRegistrationPasswordEligibility } from "../lib/legacy-password-permission.server";
import {
    persistEncryptedRegistrationPassword,
    purgeExpiredRegistrationPasswords,
} from "../lib/registration-password-persist.server";
import {
    consumeRegistrationPasswordRolloutGuard,
    evaluateRegistrationPasswordSubmission,
    formHasVisiblePasswordField,
    isLegacyPasswordWorkflowEnabledForShop,
    REGISTRATION_PASSWORD_EMAIL_REQUIRED_ERROR,
    REGISTRATION_PASSWORD_EXISTING_ACCOUNT_ERROR,
    REGISTRATION_PASSWORD_RETRY_ERROR,
    REGISTRATION_PASSWORD_STALE_FORM_ERROR,
    type RegistrationPasswordEligibility,
} from "../lib/legacy-password-workflow";
import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { resolveCustomerRegistration } from "../lib/customer-registration-lookup.server";
import {
    type saveRegistration,
    checkEmailExists,
    checkPhoneExists,
    approveCustomer,
    verifyShopifyCustomerOwnsEmail,
    addPendingStatusTagToShopifyCustomer,
    addCustomerTagsToShopifyCustomer,
    getApprovedTags,
    getOfflineAccessTokenForShop,
    reconcilePendingRegistrationRow,
    reconcileLinkedPendingRegistrationFromShopifyTags,
    shopifyCustomerHasAnyConfiguredApprovalTag,
} from "../models/approval.server";
import { persistNewRegistrationAtomically } from "../lib/registration-quota-concurrency.server";
import { invalidateAnalyticsCache } from "../models/registration-analytics.server";
import { shopifyCustomerIdsMatch } from "../lib/b2b-persistence.server";
import { getRegistrationAfterSubmitSettings } from "../lib/customer-approval-settings.server";
import {
    approvalDecisionAuditMeta,
    evaluateAutomaticApprovalRules,
    type AutomaticApprovalDecision,
} from "../lib/automatic-approval-rules";
import { appendApprovalAuditLog } from "../lib/approval-audit.server";

import { parseStorageReference, uploadFileToSupabase } from "../lib/supabase.server";
import {
    containsClientStorageReference,
    sanitizeDownloadFilename,
} from "../lib/security.server";
import {
    claimVerifiedIntentsInTx,
    isDirectUploadEnabled,
    loadVerifiedIntentsForClaim,
    type ClaimableIntent,
} from "../lib/upload-intent.server";
import { sendApprovalEmail } from "../lib/approval-email.server";
import { inviteClassicCustomerIfNotEnabled } from "../lib/classic-account-activation.server";
import { getShopNameAndEmail } from "../lib/shop-meta.server";
import { sanitizeRegistrationRedirectForResponse } from "../lib/safe-registration-redirect";
import {
  ensureE164RegistrationPhone,
  normalizeRegistrationPhone,
  validateStoredRegistrationPhone,
} from "../lib/registration-phone";
import { resolveStorefrontBillingAccess } from "../lib/app-subscription.server";
import { getMerchantPlanForShop } from "../lib/merchant-plan.server";
import {
    basicPlanRegistrationLimitMessage,
    basicPlanRegistrationQuotaExceeded,
    planAllowsFileUpload,
} from "../lib/plan-limits.server";
import { planAllowsMultipleForms } from "../lib/plan-limits";
import {
    enforceFormPlanLimitsForShop,
    isFormIdAllowedForPlan,
} from "../lib/enforce-plan-limits.server";
import { getCachedFormConfig } from "../lib/cached-settings.server";
import {
    normalizeFormCustomerTagsFromDb,
    stashFormCustomerTagsInCustomData,
    stashFormTypeInCustomData,
    stashFormIdInCustomData,
    mergeUniqueCustomerTags,
} from "../lib/form-customer-tags.server";
import {
    buildTextFormatByFieldKey,
    getTextFormatErrorMessage,
    validateTextFormatValue,
} from "../lib/text-format";
import { filterFieldsForFormType } from "../lib/default-form-config";
import { buildRegistrationStoredNoteJson } from "../lib/form-config-labels.server";
import {
    applyCompanyTaxSubmissionToCustomData,
    findCompanyTaxConfigInFields,
    getCompanyTaxFieldSubmitName,
    getCompanyTaxFieldsForCountry,
    normalizeCountryCode,
} from "../lib/company-tax-information";
import {
    getMarketingOptIns,
    stashMarketingOptInsInCustomData,
} from "../lib/marketing-consent";
import {
    buildConditionalValueMap,
    evaluateAllVisibility,
    isFieldApplicable,
    normalizeFieldTypeKey,
    resolveFieldKey,
} from "../lib/conditional-logic";
import {
    evaluateFieldValidation,
    fieldValidationForPersistence,
} from "../lib/field-validation";
import { getCustomFieldSubmitName } from "../lib/custom-field-translations";
import { resolveCountryCode } from "../lib/country-code";
import {
    shouldRelaxAddressFieldRequired,
    validateInternationalPostalCode,
} from "../lib/international-address";
import {
    asConditionalFields,
    getCoreFieldRequirementsFromConfig,
    lookupRegistrationFieldValue,
    resolveSubmitNameForRegistrationField,
    stripHiddenCustomFieldValues,
} from "../lib/registration-validation";

function buildGeneratedRegistrationEmail(shop: string): string {
    const shopPart = String(shop || "store")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "store";
    const stamp = Date.now().toString(36);
    const rand = randomBytes(4).toString("hex");
    return `no-email+${shopPart}-${stamp}-${rand}@approvefy.local`;
}

const registerJsonHeaders = {
    "Content-Type": "application/json",
} as const;

/** App proxy may receive GET when the URL is opened directly; registration is POST-only. */
export const loader = async ({ request }: LoaderFunctionArgs) => {
    if (request.method === "OPTIONS") {
        return new Response(null, {
            status: 204,
            headers: {
                ...registerJsonHeaders,
                Allow: "POST, OPTIONS",
            },
        });
    }
    return new Response(
        JSON.stringify({ error: "Method not allowed. Submit the registration form with POST." }),
        {
            status: 405,
            headers: {
                ...registerJsonHeaders,
                Allow: "POST, OPTIONS",
            },
        },
    );
};

export const action = async ({ request }: ActionFunctionArgs) => {
    try {
        // Use appProxy auth - validates request came from Shopify proxy
        const auth = await authenticate.public.appProxy(request).catch((error: unknown) => {
            const rejected = appProxyAuthFailure(
                error,
                {
                    unauthorized: { error: "Unauthorized" },
                    unavailable: { error: "error_message" },
                },
                {
                    "Content-Type": "application/json",
                    "Cache-Control": "private, no-store",
                },
            );
            if (rejected) {
                if (error instanceof Response && error.status >= 500) {
                    console.error(
                        "Customer registration error: offline session refresh failed:",
                        formatUnknownThrown(error),
                    );
                }
                return rejected;
            }
            throw error;
        });
        if (auth instanceof Response) return auth;
        const { admin, session } = auth;

        if (!admin) {
            return new Response(
                JSON.stringify({ error: "App not installed on this store" }),
                {
                    status: 403,
                    headers: {
                        "Content-Type": "application/json",
                    }
                }
            );
        }

        const shop = session?.shop || "";
        if (!shop) {
            return new Response(
                JSON.stringify({ error: "Unauthorized store context" }),
                {
                    status: 403,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                    },
                }
            );
        }

        // Early Content-Length advisory (actual streamed limit enforced in parseRegistrationFormData).
        const bodyGate = assertContentLengthAllowed(request.headers.get("content-length"));
        if (!bodyGate.ok) {
            return new Response(JSON.stringify({ error: bodyGate.error }), {
                status: bodyGate.status,
                headers: {
                    "Content-Type": "application/json",
                    "Cache-Control": "private, no-store",
                },
            });
        }

        // Coarse shop rate limit BEFORE body parse / high-cardinality email buckets.
        // Forgeable XFF network labels are intentionally NOT used as durable dimensions.
        const shopRate = await checkRegisterShopRateLimit({ shop });
        if (!shopRate.allowed) {
            const status = shopRate.reason === "unavailable" ? 503 : 429;
            return new Response(
                JSON.stringify({
                    error:
                        status === 503
                            ? "Registration temporarily unavailable. Please try again shortly."
                            : "Too many registration attempts. Please try again shortly.",
                }),
                {
                    status,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                        "Retry-After": String(shopRate.retryAfterSeconds || 30),
                    },
                }
            );
        }

        if (shop) {
            const billingAccess = await resolveStorefrontBillingAccess(admin, shop);
            if (billingAccess !== "active") {
                const unverified = billingAccess === "unverified";
                return new Response(
                    JSON.stringify({
                        error: unverified ? "billing_lookup_failed" : "subscription_required",
                        message: unverified
                            ? "Registration is unavailable because the subscription could not be verified."
                            : "Choose a subscription plan in Approvefy admin (Pricing) before accepting registrations.",
                    }),
                    {
                        status: unverified ? 503 : 403,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }
        }

        let formData: FormData;
        try {
            formData = await parseRegistrationFormData(request);
        } catch (err) {
            if (err instanceof RequestBodyTooLargeError) {
                return new Response(JSON.stringify({ error: err.message }), {
                    status: 413,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                    },
                });
            }
            if (err instanceof RegistrationContentTypeError) {
                return new Response(JSON.stringify({ error: err.message }), {
                    status: 415,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                    },
                });
            }
            throw err;
        }

        consumeRegistrationPasswordRolloutGuard(formData, REGISTRATION_HONEYPOT_FIELD);
        // Lightweight honeypot — filled trap means bot; no DB/Shopify/email/Flow side effects.
        const honeypot = evaluateRegistrationHoneypot(formData.get(REGISTRATION_HONEYPOT_FIELD));
        if (!honeypot.ok) {
            return new Response(
                JSON.stringify({ error: REGISTRATION_ABUSE_GENERIC_ERROR }),
                {
                    status: 400,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                    },
                },
            );
        }
        // Soft timing field is recorded for diagnostics only; never sole reject reason.
        void parseRenderedAtField(formData.get(REGISTRATION_RENDERED_AT_FIELD));

        const formIdRawEarly = formData.get("formId");
        const formIdEarly = typeof formIdRawEarly === "string" ? formIdRawEarly.trim() : "";

        const [merchantPlan, formConfigRow] = await Promise.all([
            shop ? getMerchantPlanForShop(shop) : Promise.resolve("standard" as const),
            shop
                ? getCachedFormConfig(shop, formIdEarly ? { formId: formIdEarly } : {})
                : Promise.resolve(null),
        ]);

        if (formIdEarly && (!formConfigRow || formConfigRow.enabled === false)) {
            return new Response(
                JSON.stringify({
                    error: "form_not_found",
                    message: "This registration form is no longer available. Please refresh the page and try again.",
                }),
                {
                    status: 404,
                    headers: {
                        "Content-Type": "application/json",
                    },
                },
            );
        }

        const allowedFormId =
            shop && !planAllowsMultipleForms(merchantPlan)
                ? await enforceFormPlanLimitsForShop(shop, merchantPlan)
                : null;
        const submittedFormId =
            formIdEarly || (typeof formConfigRow?.id === "string" ? formConfigRow.id.trim() : "");
        if (
            allowedFormId &&
            submittedFormId &&
            !isFormIdAllowedForPlan(merchantPlan, submittedFormId, allowedFormId)
        ) {
            return new Response(
                JSON.stringify({
                    error: "plan_limit_reached",
                    message:
                        "This registration form is not available on your current plan. Upgrade on Pricing to use multiple forms.",
                }),
                {
                    status: 403,
                    headers: {
                        "Content-Type": "application/json",
                    },
                },
            );
        }

        if (merchantPlan === "basic" && shop && (await basicPlanRegistrationQuotaExceeded(shop))) {
            return new Response(
                JSON.stringify({
                    error: "plan_limit_reached",
                    message: basicPlanRegistrationLimitMessage(),
                }),
                {
                    status: 403,
                    headers: {
                        "Content-Type": "application/json",
                    },
                },
            );
        }

        // Extract customer data
        const emailRaw = formData.get("email");
        const firstNameRaw = formData.get("firstName");
        const lastNameRaw = formData.get("lastName");
        const email = typeof emailRaw === "string" ? emailRaw.trim() : "";
        const firstName = typeof firstNameRaw === "string" ? firstNameRaw.trim() : "";
        const lastName = typeof lastNameRaw === "string" ? lastNameRaw.trim() : "";
        const passwordRaw = formData.get("password");
        // Keep the exact value: the customer will type the same characters at login.
        const password = typeof passwordRaw === "string" ? passwordRaw : "";
        const phone = ensureE164RegistrationPhone(
          normalizeRegistrationPhone((formData.get("phone") as string) || ""),
        );
        const company = formData.get("company") as string || "";
        const companyIdRaw = formData.get("companyId");
        const companyId = typeof companyIdRaw === "string" ? companyIdRaw.trim() : "";
        const taxIdRaw = formData.get("taxId");
        const taxId = typeof taxIdRaw === "string" ? taxIdRaw.trim() : "";
        const address = ((formData.get("address") as string) || "").trim();
        const address2RawTop = formData.get("address2");
        const address2 = typeof address2RawTop === "string" ? address2RawTop.trim() : "";
        const city = ((formData.get("city") as string) || "").trim();
        const state = ((formData.get("state") as string) || "").trim();
        const zipCode = ((formData.get("zipCode") as string) || "").trim();
        const rawCountryInput = ((formData.get("country") as string) || "").trim();
        const resolvedPrimaryCountry = rawCountryInput ? resolveCountryCode(rawCountryInput) : null;
        if (rawCountryInput && !resolvedPrimaryCountry) {
            return new Response(
                JSON.stringify({
                    error: "Select a valid country.",
                    field: "country",
                }),
                {
                    status: 400,
                    headers: {
                        "Content-Type": "application/json",
                    },
                },
            );
        }
        const country = resolvedPrimaryCountry || "";
        const language = (formData.get("language") as string) || "";

        // Per-email durable rate limit (HMAC) — only after shop limit passed.
        const emailRate = await checkRegisterEmailRateLimit({ shop, email });
        if (!emailRate.allowed) {
            const status = emailRate.reason === "unavailable" ? 503 : 429;
            return new Response(
                JSON.stringify({
                    error:
                        status === 503
                            ? "Registration temporarily unavailable. Please try again shortly."
                            : "Too many registration attempts. Please try again shortly.",
                }),
                {
                    status,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "private, no-store",
                        "Retry-After": String(emailRate.retryAfterSeconds || 30),
                    },
                },
            );
        }

        const formConfig = formConfigRow
            ? {
                  fields: formConfigRow.fields,
                  customerTags: formConfigRow.customerTags,
                  formType: formConfigRow.formType,
              }
            : null;
        const resolvedFormType = (formConfig?.formType ?? "wholesale").trim().toLowerCase();
        const isCompanyRegistrationForm = resolvedFormType === "company";
        // Password policy: only eligible Classic stores store a password. Any submitted
        // password that cannot be stored is rejected explicitly and never logged.
        const customerAccountsVersion = await resolveStorefrontCustomerAccountsVersion(admin, shop);
        const classicCustomerAccounts = isClassicCustomerAccounts(customerAccountsVersion);
        const passwordFieldVisible = formHasVisiblePasswordField(
            filterFieldsForFormType(Array.isArray(formConfig?.fields) ? formConfig.fields : [], resolvedFormType),
        );
        const passwordEligibility: RegistrationPasswordEligibility =
            password || passwordFieldVisible
                ? await resolveRegistrationPasswordEligibility(admin, shop, customerAccountsVersion)
                : "workflow_disabled";
        const allowRegistrationPassword = passwordEligibility === "eligible";
        const signedInCustomer = /^\d{1,20}$/.test(
            (new URL(request.url).searchParams.get("logged_in_customer_id") || "").trim(),
        );
        const passwordSubmission = evaluateRegistrationPasswordSubmission({
            password,
            eligibility: passwordEligibility,
            fieldVisible: passwordFieldVisible,
            existingCustomer: signedInCustomer,
        });
        if (!passwordSubmission.ok) {
            return new Response(JSON.stringify({ error: passwordSubmission.error }), {
                status: passwordSubmission.status,
                headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
            });
        }
        const storeRegistrationPassword = passwordSubmission.store;
        if (storeRegistrationPassword && !email) {
            return new Response(JSON.stringify({ error: REGISTRATION_PASSWORD_EMAIL_REQUIRED_ERROR }), {
                status: 400,
                headers: { "Content-Type": "application/json" },
            });
        }

        const MAX_FILE_SIZE = 25 * 1024 * 1024;
        const ALLOWED_MIME = ["image/jpeg", "image/png", "application/pdf"];
        const directUploadOn = isDirectUploadEnabled();
        const attemptTokenRaw = formData.get("afy_attempt_token");
        const attemptToken =
            typeof attemptTokenRaw === "string" ? attemptTokenRaw.trim() : "";

        const formFields = Array.isArray(formConfig?.fields) ? formConfig.fields : [];
        const storefrontFields = filterFieldsForFormType(formFields, resolvedFormType);
        const configuredFileFieldKeys = new Set<string>();
        for (let fi = 0; fi < storefrontFields.length; fi++) {
            const rawField = storefrontFields[fi];
            if (!rawField || typeof rawField !== "object") continue;
            const field = rawField as Record<string, unknown>;
            const fType = normalizeFieldTypeKey(field.type);
            if (fType !== "file" && fType !== "file_upload") continue;
            const submitName = getCustomFieldSubmitName(field, fi);
            if (submitName) configuredFileFieldKeys.add(submitName);
            const resolvedKey = resolveFieldKey({
                type: fType,
                sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
                translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
                label: typeof field.label === "string" ? field.label : null,
            });
            if (resolvedKey) configuredFileFieldKeys.add(resolvedKey);
        }

        // Extract custom fields from Form Builder (custom_*)
        let customFields: Record<string, string> = {};
        const seenKeys = new Set<string>();
        type ParsedFile = { name?: string; type?: string; size?: number; data?: string; intentId?: string };
        type FileFieldUpload = { key: string; isArray: boolean; files: ParsedFile[] };
        const fileFieldsToUpload: FileFieldUpload[] = [];
        const directIntentRefs: { key: string; isArray: boolean; intentIds: string[] }[] = [];

        for (const [key] of formData.entries()) {
            if (typeof key !== "string" || seenKeys.has(key)) continue;
            if (!key.startsWith("custom_") && !key.startsWith("cti_")) continue;
            seenKeys.add(key);
                const allValues = formData.getAll(key);
                const values = allValues.filter((v): v is string => typeof v === "string");
                let value: string;
                if (values.length > 1) {
                    value = JSON.stringify(values);
                } else if (values.length === 1) {
                    value = values[0];
                } else {
                    continue;
                }
                let isFileField = false;
                if (value.startsWith("{") || value.startsWith("[")) {
                    try {
                        const parsed = JSON.parse(value);
                        const items = (Array.isArray(parsed) ? parsed : [parsed]) as ParsedFile[];
                        // Phase 13H.2 — verified upload intent references (no base64 / no client paths).
                        const intentItems = items.filter(
                            (f) =>
                                f &&
                                typeof f.intentId === "string" &&
                                f.intentId.startsWith("ui_") &&
                                f.data == null,
                        );
                        if (directUploadOn && intentItems.length > 0) {
                            if (intentItems.length !== items.length) {
                                return new Response(
                                    JSON.stringify({ error: "Invalid file upload reference." }),
                                    {
                                        status: 400,
                                        headers: {
                                            "Content-Type": "application/json",
                                        },
                                    },
                                );
                            }
                            // Reject forged storage URLs / object paths mixed into the payload.
                            for (const item of items) {
                                if (!item || typeof item !== "object") continue;
                                const rec = item as Record<string, unknown>;
                                if (
                                    typeof rec.url === "string" ||
                                    typeof rec.objectPath === "string" ||
                                    typeof rec.storagePath === "string" ||
                                    typeof rec.bucket === "string"
                                ) {
                                    return new Response(
                                        JSON.stringify({
                                            error: "Invalid file upload reference.",
                                        }),
                                        {
                                            status: 400,
                                            headers: {
                                                "Content-Type": "application/json",
                                            },
                                        },
                                    );
                                }
                            }
                            directIntentRefs.push({
                                key,
                                isArray: Array.isArray(parsed),
                                intentIds: intentItems.map((f) => String(f.intentId)),
                            });
                            isFileField = true;
                        } else {
                        const fileItems = items.filter(
                            (f) => f && f.data != null && f.type && f.size != null
                        );
                        if (fileItems.length > 0) {
                            if (fileItems.length !== items.length) {
                                return new Response(
                                    JSON.stringify({ error: "Invalid file upload reference." }),
                                    {
                                        status: 400,
                                        headers: {
                                            "Content-Type": "application/json",
                                        },
                                    },
                                );
                            }
                            for (const item of items) {
                                if (!item || typeof item !== "object") continue;
                                const rec = item as Record<string, unknown>;
                                if (
                                    typeof rec.url === "string" ||
                                    typeof rec.objectPath === "string" ||
                                    typeof rec.storagePath === "string" ||
                                    typeof rec.bucket === "string"
                                ) {
                                    return new Response(
                                        JSON.stringify({ error: "Invalid file upload reference." }),
                                        {
                                            status: 400,
                                            headers: {
                                                "Content-Type": "application/json",
                                            },
                                        },
                                    );
                                }
                            }
                            // Validate up-front so we fail fast before kicking off uploads.
                            for (const file of fileItems) {
                                if (!ALLOWED_MIME.includes(file.type!)) {
                                    return new Response(JSON.stringify({
                                        error: `Invalid file type for "${file.name || key}". Only JPG, PNG, and PDF are allowed.`
                                    }), {
                                        status: 400,
                                        headers: { "Content-Type": "application/json" }
                                    });
                                }
                                if ((file.size ?? 0) > MAX_FILE_SIZE) {
                                    return new Response(JSON.stringify({
                                        error: `File "${file.name || key}" exceeds the 25 MB size limit.`
                                    }), {
                                        status: 400,
                                        headers: { "Content-Type": "application/json" }
                                    });
                                }
                            }
                            fileFieldsToUpload.push({
                                key,
                                isArray: Array.isArray(parsed),
                                files: fileItems,
                            });
                            isFileField = true;
                        }
                        }
                    } catch {
                        // Not JSON — treat as regular string
                    }
                }

                if (!isFileField) {
                    const trimmedVal = value.trim();
                    if (configuredFileFieldKeys.has(key)) {
                        if (trimmedVal !== "" && trimmedVal !== "[]") {
                            return new Response(
                                JSON.stringify({ error: "Invalid file upload reference." }),
                                {
                                    status: 400,
                                    headers: {
                                        "Content-Type": "application/json",
                                    },
                                },
                            );
                        }
                        continue;
                    }
                    if (containsClientStorageReference(value)) {
                        return new Response(
                            JSON.stringify({ error: "Invalid file upload reference." }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                    // Store original value in customData
                    customFields[key] = value;
                }
        }

        if (directIntentRefs.length > 0 && !directUploadOn) {
            return new Response(
                JSON.stringify({ error: "Direct upload is not enabled for this shop." }),
                {
                    status: 403,
                    headers: { "Content-Type": "application/json" },
                },
            );
        }
        if (directIntentRefs.length > 0 && !attemptToken) {
            return new Response(
                JSON.stringify({ error: "Missing registration attempt credential for file uploads." }),
                {
                    status: 401,
                    headers: { "Content-Type": "application/json" },
                },
            );
        }

        if (
            (fileFieldsToUpload.length > 0 || directIntentRefs.length > 0) &&
            !planAllowsFileUpload(merchantPlan)
        ) {
            return new Response(
                JSON.stringify({
                    error:
                        "File uploads require the Premium plan. Remove file fields from your form or upgrade under Pricing.",
                }),
                {
                    status: 403,
                    headers: { "Content-Type": "application/json" },
                },
            );
        }

        let pendingClaimIntents: ClaimableIntent[] = [];
        let pendingClaimAttemptId = "";
        if (directIntentRefs.length > 0) {
            const allIntentIds = directIntentRefs.flatMap((r) => r.intentIds);
            const loaded = await loadVerifiedIntentsForClaim({
                shop,
                formId: submittedFormId || formConfigRow?.id || "",
                attemptToken,
                intentIds: allIntentIds,
            });
            if (!loaded.ok) {
                return new Response(JSON.stringify({ error: loaded.error }), {
                    status: loaded.status,
                    headers: { "Content-Type": "application/json" },
                });
            }
            pendingClaimIntents = loaded.intents;
            pendingClaimAttemptId = loaded.attemptId;
            // Map intents into customFields placeholders; final storage:// refs applied after claim.
            const byId = new Map(pendingClaimIntents.map((i) => [i.id, i]));
            for (const ref of directIntentRefs) {
                const processed = ref.intentIds
                    .map((id) => byId.get(id))
                    .filter((x): x is ClaimableIntent => !!x)
                    .map((i) => ({
                        name: i.originalFilename,
                        type: i.verifiedMimeType,
                        size: i.verifiedByteSize,
                        intentId: i.id,
                        url: `storage://${i.bucket}/${i.objectPath}`,
                    }));
                if (processed.length > 0) {
                    customFields[ref.key] = JSON.stringify(ref.isArray ? processed : processed[0]);
                }
            }
        }

        type PendingServerUploadedFile = {
            fieldKey: string;
            bucket: string;
            objectPath: string;
            originalFilename: string;
            mimeType: string;
            byteSize: number;
            sha256: string;
        };
        let pendingServerUploadedFiles: PendingServerUploadedFile[] = [];

        if (fileFieldsToUpload.length > 0) {
            const flat = fileFieldsToUpload.flatMap((field) =>
                field.files.map((file) => ({ field, file }))
            );
            const uploads = await Promise.all(
                flat.map(async ({ file }) => {
                    const base64Data = file.data!.includes(",")
                        ? file.data!.split(",")[1]
                        : file.data!;
                    const buffer = Buffer.from(base64Data, "base64");
                    const uploaded = await uploadFileToSupabase(buffer, file.name || "upload", file.type!, { shop });
                    return {
                        uploaded,
                        byteSize: buffer.byteLength,
                        sha256: createHash("sha256").update(buffer).digest("hex"),
                    };
                })
            );

            const uploadErrors: Record<string, string> = {};
            let cursor = 0;
            for (const field of fileFieldsToUpload) {
                const processed: Array<{ name?: string; type?: string; size?: number; url: string }> = [];
                for (let i = 0; i < field.files.length; i += 1) {
                    const file = field.files[i];
                    const { uploaded: result, byteSize, sha256 } = uploads[cursor];
                    cursor += 1;
                    if (result.error || !result.url) {
                        console.error("File upload failed:", result.error);
                        uploadErrors[field.key] =
                            result.error || `Failed to upload file "${file.name || field.key}"`;
                        continue;
                    }
                    const parsedUploadedRef = parseStorageReference(result.url);
                    if (parsedUploadedRef) {
                        pendingServerUploadedFiles.push({
                            fieldKey: field.key.slice(0, 128),
                            bucket: parsedUploadedRef.bucket,
                            objectPath: parsedUploadedRef.objectPath,
                            originalFilename: sanitizeDownloadFilename(file.name || "upload"),
                            mimeType: file.type || "application/octet-stream",
                            byteSize,
                            sha256,
                        });
                    }
                    processed.push({
                        name: file.name,
                        type: file.type,
                        size: file.size,
                        url: result.url,
                    });
                }
                if (processed.length > 0) {
                    customFields[field.key] = JSON.stringify(field.isArray ? processed : processed[0]);
                }
            }
            if (Object.keys(uploadErrors).length > 0) {
                customFields._uploadErrors = JSON.stringify(uploadErrors);
            }
        }

        for (let fi = 0; fi < storefrontFields.length; fi++) {
            const rf = storefrontFields[fi];
            if (!rf || typeof rf !== "object") continue;
            const fObj = rf as Record<string, unknown>;
            if (normalizeFieldTypeKey(fObj.type) !== "country") continue;
            const sn = resolveSubmitNameForRegistrationField(fObj, fi);
            if (sn === "country") continue;
            const rawSecondary = typeof customFields[sn] === "string" ? customFields[sn].trim() : "";
            if (!rawSecondary) continue;
            const normSecondary = resolveCountryCode(rawSecondary);
            if (!normSecondary) {
                return new Response(
                    JSON.stringify({
                        error: "Select a valid country.",
                        field: sn,
                    }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }
            customFields[sn] = normSecondary;
        }

        const payloadForConditions: Record<string, unknown> = {
            email,
            firstName,
            lastName,
            phone,
            company,
            companyId,
            taxId,
            password,
            address,
            address2,
            city,
            state,
            zipCode,
            country,
            ...customFields,
        };
        const conditionalValues = buildConditionalValueMap(
            asConditionalFields(storefrontFields),
            payloadForConditions,
        );
        // Never trust client visibility — strip values for fields that should be hidden.
        customFields = stripHiddenCustomFieldValues(
            storefrontFields,
            customFields,
            conditionalValues,
        );
        // Phase 13H.2 — do not claim uploads for fields stripped as inapplicable/hidden.
        if (pendingClaimIntents.length > 0) {
            const remainingKeys = new Set(Object.keys(customFields));
            const keptIntentIds = new Set<string>();
            for (const [key, raw] of Object.entries(customFields)) {
                if (!remainingKeys.has(key) || typeof raw !== "string") continue;
                if (!raw.startsWith("{") && !raw.startsWith("[")) continue;
                try {
                    const parsed = JSON.parse(raw) as unknown;
                    const items = Array.isArray(parsed) ? parsed : [parsed];
                    for (const item of items) {
                        if (
                            item &&
                            typeof item === "object" &&
                            typeof (item as { intentId?: string }).intentId === "string"
                        ) {
                            keptIntentIds.add((item as { intentId: string }).intentId);
                        }
                    }
                } catch {
                    /* ignore */
                }
            }
            pendingClaimIntents = pendingClaimIntents.filter((i) => keptIntentIds.has(i.id));
        }
        if (pendingServerUploadedFiles.length > 0) {
            const remainingKeys = new Set(Object.keys(customFields));
            pendingServerUploadedFiles = pendingServerUploadedFiles.filter((f) =>
                remainingKeys.has(f.fieldKey),
            );
        }
        const customFieldsNote = buildRegistrationStoredNoteJson(
            storefrontFields as Parameters<typeof buildRegistrationStoredNoteJson>[0],
            customFields,
            /* Persist submitted IDs for notes/metafields on all form types (not B2B-only). */
            {
                companyId: companyId || undefined,
                taxId: taxId || undefined,
            },
        );
        const formCustomerTags = normalizeFormCustomerTagsFromDb(formConfig?.customerTags);
        const coreReq = getCoreFieldRequirementsFromConfig(storefrontFields, conditionalValues);
        if (coreReq.password && passwordEligibility === "unavailable" && !signedInCustomer) {
            return new Response(JSON.stringify({ error: REGISTRATION_PASSWORD_RETRY_ERROR }), {
                status: 503,
                headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
            });
        }
        // The field was never rendered, so this form predates password collection.
        if (coreReq.password && allowRegistrationPassword && !signedInCustomer && !formData.has("password")) {
            return new Response(JSON.stringify({ error: REGISTRATION_PASSWORD_STALE_FORM_ERROR }), {
                status: 409,
                headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
            });
        }
        const missingRequired: string[] = [];
        if (coreReq.email && !email) missingRequired.push("email");
        if (coreReq.firstName && !firstName) missingRequired.push("firstName");
        if (coreReq.lastName && !lastName) missingRequired.push("lastName");
        if (coreReq.phone && !phone) missingRequired.push("phone");
        if (coreReq.company && !company.trim()) missingRequired.push("company");
        if (coreReq.companyId && !companyId) missingRequired.push("companyId");
        if (coreReq.taxId && !taxId) missingRequired.push("taxId");
        if (coreReq.password && allowRegistrationPassword && !password && !signedInCustomer) missingRequired.push("password");

        // Validate required core fields from storefront form config.
        if (missingRequired.length > 0) {
            return new Response(JSON.stringify({
                error: "Missing required fields",
                required: missingRequired,
            }), {
                status: 400,
                headers: {
                    "Content-Type": "application/json",
                }
            });
        }

        const textFormatByKey = buildTextFormatByFieldKey(storefrontFields);
        for (const [fieldKey, formatKey] of textFormatByKey) {
            const rawValue = customFields[fieldKey];
            if (typeof rawValue !== "string") continue;
            const trimmed = rawValue.trim();
            if (!trimmed) continue;
            if (!validateTextFormatValue(trimmed, formatKey)) {
                return new Response(
                    JSON.stringify({ error: getTextFormatErrorMessage(formatKey) }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }
        }

        // Phase 07 + Complete Field Audit: authoritative server-side required, type, and advanced validation.
        {
            const CORE_VALIDATED_TYPES = new Set([
                "email",
                "first_name",
                "last_name",
                "phone",
                "company",
                "company_id",
                "tax_id",
                "password",
            ]);
            const metas = asConditionalFields(storefrontFields);
            const visibility = evaluateAllVisibility(metas, conditionalValues);
            const builtinSubmit: Record<string, unknown> = {
                email,
                firstName,
                lastName,
                phone,
                company,
                companyId,
                taxId,
                address,
                address2,
                city,
                state,
                zipCode,
                country,
                ...customFields,
            };
            const missingNonCoreRequired: string[] = [];
            for (let fi = 0; fi < storefrontFields.length; fi++) {
                const rawField = storefrontFields[fi];
                if (!rawField || typeof rawField !== "object") continue;
                const field = rawField as Record<string, unknown>;
                const type = normalizeFieldTypeKey(field.type);
                if (!type || type === "heading" || type === "company_tax_information") continue;
                const meta = metas.find((m) => resolveFieldKey(m) === resolveFieldKey({
                    type,
                    sortKey: typeof field.sortKey === "string" ? field.sortKey : null,
                    translationKey: typeof field.translationKey === "string" ? field.translationKey : null,
                    label: typeof field.label === "string" ? field.label : null,
                }));
                const applicable = meta
                    ? isFieldApplicable(meta, metas, conditionalValues, visibility)
                    : field.enabled !== false;
                if (!applicable) continue;

                const submitName = resolveSubmitNameForRegistrationField(field, fi);
                const rawVal = lookupRegistrationFieldValue(field, fi, builtinSubmit);
                const effectiveRequired =
                    field.required === true &&
                    !shouldRelaxAddressFieldRequired(field, type, country);

                if (effectiveRequired && !CORE_VALIDATED_TYPES.has(type) && type !== "checkbox") {
                    if (type === "file" || type === "file_upload") {
                        const hasUploadedFile =
                            pendingClaimIntents.some((i) => i.fieldKey === submitName) ||
                            pendingServerUploadedFiles.some((f) => f.fieldKey === submitName) ||
                            Boolean(typeof rawVal === "string" && rawVal.trim() && rawVal.trim() !== "[]");
                        if (!hasUploadedFile) {
                            missingNonCoreRequired.push(submitName);
                            continue;
                        }
                    } else if (type === "newsletter") {
                        const rawStr = typeof rawVal === "string" ? rawVal.trim() : "";
                        let hasSelectedChannel = false;
                        if (rawStr) {
                            try {
                                const parsed = JSON.parse(rawStr) as unknown;
                                hasSelectedChannel = Array.isArray(parsed)
                                    ? parsed.some((x) => String(x || "").trim() !== "")
                                    : true;
                            } catch {
                                hasSelectedChannel = true;
                            }
                        }
                        if (!hasSelectedChannel) {
                            missingNonCoreRequired.push(submitName);
                            continue;
                        }
                    } else {
                        const isEmpty =
                            rawVal == null ||
                            (typeof rawVal === "string" && rawVal.trim() === "") ||
                            (Array.isArray(rawVal) && rawVal.length === 0);
                        if (isEmpty) {
                            missingNonCoreRequired.push(submitName);
                            continue;
                        }
                    }
                }

                // Authoritative built-in type sanity checks on non-empty values (preserve "0" and "false").
                const trimmedScalar =
                    typeof rawVal === "string"
                        ? rawVal.trim()
                        : typeof rawVal === "number" || typeof rawVal === "boolean"
                          ? String(rawVal)
                          : "";
                if (trimmedScalar && type === "zip_code") {
                    const zipCheck = validateInternationalPostalCode(trimmedScalar, country, language);
                    if (!zipCheck.ok) {
                        return new Response(
                            JSON.stringify({ error: zipCheck.message, field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                }
                if (trimmedScalar && type === "number") {
                    if (!/^-?\d+(?:\.\d+)?$/.test(trimmedScalar) || !Number.isFinite(Number(trimmedScalar))) {
                        return new Response(
                            JSON.stringify({ error: "Enter a valid number.", field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                }
                if (trimmedScalar && type === "date") {
                    const isoMatch = trimmedScalar.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
                    if (!isoMatch) {
                        return new Response(
                            JSON.stringify({ error: "Enter a valid date (YYYY-MM-DD).", field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                    const normalizedIso = `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
                    const dt = new Date(`${normalizedIso}T00:00:00Z`);
                    if (
                        Number.isNaN(dt.getTime()) ||
                        dt.toISOString().slice(0, 10) !== normalizedIso
                    ) {
                        return new Response(
                            JSON.stringify({ error: "Enter a valid date (YYYY-MM-DD).", field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                    if (customFields[submitName] && customFields[submitName] !== normalizedIso) {
                        customFields[submitName] = normalizedIso;
                    }
                }
                if (trimmedScalar && type === "url") {
                    let validHttpUrl = false;
                    try {
                        const parsedUrl = new URL(trimmedScalar);
                        const proto = parsedUrl.protocol.replace(/:$/, "").toLowerCase();
                        validHttpUrl = proto === "http" || proto === "https";
                    } catch {
                        validHttpUrl = false;
                    }
                    if (!validHttpUrl) {
                        return new Response(
                            JSON.stringify({ error: "Enter a valid http:// or https:// URL.", field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                }

                if (
                    trimmedScalar &&
                    (type === "dropdown" || type === "radio") &&
                    Array.isArray(field.options) &&
                    field.options.length > 0
                ) {
                    const allowedOpts = new Set<string>();
                    for (const opt of field.options) {
                        if (typeof opt === "string") allowedOpts.add(opt.trim());
                        else if (opt && typeof opt === "object") {
                            const rec = opt as Record<string, unknown>;
                            for (const k of ["id", "value", "label", "text"]) {
                                if (typeof rec[k] === "string" && rec[k].trim()) {
                                    allowedOpts.add(rec[k].trim());
                                }
                            }
                        }
                    }
                    if (allowedOpts.size > 0 && !allowedOpts.has(trimmedScalar)) {
                        return new Response(
                            JSON.stringify({ error: "Select a valid option.", field: submitName }),
                            {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            },
                        );
                    }
                }

                const validation = fieldValidationForPersistence(field.validation);
                if (!validation && type !== "checkbox") continue;

                const result = evaluateFieldValidation(validation, rawVal, {
                    fieldType: type,
                    required: effectiveRequired,
                    textFormat: typeof field.textFormat === "string" ? field.textFormat : undefined,
                    minRequired:
                        typeof field.minRequired === "number" ? field.minRequired : undefined,
                    options: Array.isArray(field.options) ? field.options : undefined,
                    applicable: true,
                });
                if (!result.ok) {
                    return new Response(
                        JSON.stringify({
                            error: result.issues[0]?.message || "Validation failed",
                            field: submitName,
                            rule: result.issues[0]?.ruleType,
                        }),
                        {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
            }
            if (missingNonCoreRequired.length > 0) {
                return new Response(
                    JSON.stringify({
                        error: "Missing required fields",
                        required: missingNonCoreRequired,
                    }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }
        }

        // When any address field is filled, country is required
        const hasAnyAddressField = [address, address2, city, state, zipCode].some((v) => typeof v === "string" && v.trim() !== "");
        const countryTrimmed = typeof country === "string" ? country.trim() : "";
        if (hasAnyAddressField && !countryTrimmed) {
            return new Response(JSON.stringify({
                error: "Country is required when address is provided. Please select or enter your country."
            }), {
                status: 400,
                headers: {
                    "Content-Type": "application/json",
                }
            });
        }

        const hasUserEmail = !!email;
        const persistedEmail = hasUserEmail ? email : buildGeneratedRegistrationEmail(shop);

        // Security: Derive logged-in customer identity EXCLUSIVELY from Shopify App Proxy's
        // HMAC-signed `logged_in_customer_id` parameter — NEVER trust client-submitted form fields.
        const proxyUrl = new URL(request.url);
        const signedLoggedInCustomerId = (proxyUrl.searchParams.get("logged_in_customer_id") || "").trim();
        const loggedInIdStr = /^\d{1,20}$/.test(signedLoggedInCustomerId)
            ? signedLoggedInCustomerId
            : "";
        // Only trust duplicate exemptions and registration updates when Shopify App Proxy proved
        // the logged-in customer owns this email. Unauthenticated guests MUST NOT overwrite existing rows.
        let verifiedShopifyOwnerGid: string | null = null;
        if (loggedInIdStr && hasUserEmail) {
            verifiedShopifyOwnerGid = await verifyShopifyCustomerOwnsEmail(admin, loggedInIdStr, email);
        }
        if (loggedInIdStr) {
            try {
                if (hasUserEmail && !verifiedShopifyOwnerGid) throw new Error("customer_identity_unverified");
                const existing = await resolveCustomerRegistration(shop, loggedInIdStr, admin);
                // Pending applications may not be overwritten by another storefront submit.
                // Keep the previously supported reapplication path for denied registrations.
                if (existing && existing.status !== "denied") {
                    return new Response(JSON.stringify({ error: existing.status === "pending" ? "email_already_pending_registration" : "email_already_registered" }), {
                        status: 409,
                        headers: { "Content-Type": "application/json" },
                    });
                }
            } catch {
                return new Response(JSON.stringify({ error: "registration_save_failed" }), {
                    status: 409,
                    headers: { "Content-Type": "application/json" },
                });
            }
        }
        // Fetch status alongside id/customerId so we don't re-query the same rows below.
        const existingRows = hasUserEmail
            ? await prisma.registration.findMany({
                  where: { shop, email: { equals: email, mode: "insensitive" } },
                  orderBy: { updatedAt: "desc" },
                  select: { id: true, customerId: true, status: true },
              })
            : [];
        // Only a cryptographically verified Shopify customer owner may update an existing pending row.
        const ownerForWrite = verifiedShopifyOwnerGid || (!hasUserEmail && loggedInIdStr ? `gid://shopify/Customer/${loggedInIdStr}` : null);
        if (storeRegistrationPassword && ownerForWrite) {
            return new Response(JSON.stringify({ error: REGISTRATION_PASSWORD_EXISTING_ACCOUNT_ERROR }), {
                status: 409,
                headers: { "Content-Type": "application/json" },
            });
        }

        const registrationSettingsPromise = shop
            ? getRegistrationAfterSubmitSettings(shop)
            : Promise.resolve({
                  approvalMode: "manual" as const,
                  afterSubmit: "message" as const,
                  redirectUrl: "",
                  successMessage:
                      "Registration successful! Your account is pending approval. You will receive an email once approved.",
                  automaticApprovalRules: null as unknown,
              });

        // Email + phone duplicate checks are independent — run in parallel when both apply.
        const [emailExists, phoneExists, registrationSettings] = await Promise.all([
            hasUserEmail
                ? checkEmailExists(shop, email, admin, {
                      owningCustomerGid: verifiedShopifyOwnerGid,
                  })
                : Promise.resolve(false),
            phone
                ? checkPhoneExists(shop, phone, admin, {
                      owningCustomerGid: verifiedShopifyOwnerGid,
                  })
                : Promise.resolve(false),
            registrationSettingsPromise,
        ]);

        // True conflict: another account’s registrations or multiple Shopify customers for this email
        if (hasUserEmail) {
            if (emailExists) {
                // Guest (no verified Shopify owner on this submit): pending-only duplicate → friendly copy, not "email taken"
                if (!verifiedShopifyOwnerGid) {
                    // Reuse the rows we already fetched above instead of running an identical query.
                    const statusRows = existingRows;
                    if (statusRows.length > 0) {
                        const hasApproved = statusRows.some(
                            (r) => String(r.status || "").toLowerCase() === "approved",
                        );
                        const allPending = statusRows.every(
                            (r) => String(r.status || "pending").toLowerCase() === "pending",
                        );
                        const hasDenied = statusRows.some(
                            (r) => String(r.status || "").toLowerCase() === "denied",
                        );
                        if (!hasApproved && allPending) {
                            return new Response(JSON.stringify({ error: "email_already_pending_registration" }), {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            });
                        }
                        if (!hasApproved && hasDenied) {
                            return new Response(JSON.stringify({ error: "email_registration_rejected" }), {
                                status: 400,
                                headers: {
                                    "Content-Type": "application/json",
                                },
                            });
                        }
                        if (hasApproved) {
                            const approvedWithCustomer = await prisma.registration.findFirst({
                                where: {
                                    shop,
                                    email: { equals: email, mode: "insensitive" },
                                    status: "approved",
                                    customerId: { not: null },
                                },
                                orderBy: { updatedAt: "desc" },
                                select: { customerId: true },
                            });
                            const approvedGid = approvedWithCustomer?.customerId?.trim() ?? "";
                            if (
                                approvedGid.startsWith("gid://shopify/Customer/") &&
                                admin
                            ) {
                                const hasApprovalTags = await shopifyCustomerHasAnyConfiguredApprovalTag(
                                    admin,
                                    approvedGid,
                                    shop,
                                );
                                if (hasApprovalTags === false) {
                                    return new Response(
                                        JSON.stringify({ error: "email_approval_removed_contact_support" }),
                                        {
                                            status: 400,
                                            headers: {
                                                "Content-Type": "application/json",
                                            },
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
                return new Response(
                    JSON.stringify({
                        error: "email_already_registered",
                    }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    }
                );
            }
        }

        const phoneValidationError = validateStoredRegistrationPhone(phone);
        if (phoneValidationError) {
            return new Response(JSON.stringify({ error: phoneValidationError }), {
                status: 400,
                headers: {
                    "Content-Type": "application/json",
                },
            });
        }
        if (phone) {
            if (phoneExists) {
                return new Response(
                    JSON.stringify({
                        error: "phone_already_registered",
                    }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    }
                );
            }
        }

        const mergedCustomData: Record<string, string> = { ...customFields };
        delete mergedCustomData.password;
        if (address) mergedCustomData.address = address;
        if (address2) mergedCustomData.address2 = address2;
        if (city) mergedCustomData.city = city;
        if (state) mergedCustomData.state = state;
        if (zipCode) mergedCustomData.zipCode = zipCode;
        if (country) mergedCustomData.country = country;
        if (language) mergedCustomData.language = language;
        /* Always retain submitted company/tax IDs for notes + customer metafield mapping.
         * B2B Company.externalId / Location.taxRegistrationId still only apply on company forms. */
        if (companyId) mergedCustomData.companyId = companyId;
        if (taxId) mergedCustomData.taxId = taxId;

        // Company Tax Information (additive): normalize CTI keys + optional taxRegistrationId mapping
        // only when the CTI block is enabled AND applicable under conditional logic.
        const ctiMetas = asConditionalFields(storefrontFields);
        const ctiVisibility = evaluateAllVisibility(ctiMetas, conditionalValues);
        const applicableCtiFields = storefrontFields.filter((rf) => {
            if (!rf || typeof rf !== "object") return false;
            const o = rf as Record<string, unknown>;
            if (normalizeFieldTypeKey(o.type) !== "company_tax_information" || o.enabled === false) {
                return false;
            }
            const ctiKey = resolveFieldKey({
                type: "company_tax_information",
                sortKey: typeof o.sortKey === "string" ? o.sortKey : null,
                translationKey: typeof o.translationKey === "string" ? o.translationKey : null,
                label: typeof o.label === "string" ? o.label : null,
            });
            const meta = ctiMetas.find((m) => resolveFieldKey(m) === ctiKey);
            return meta
                ? isFieldApplicable(meta, ctiMetas, conditionalValues, ctiVisibility)
                : true;
        });
        const ctiConfig = findCompanyTaxConfigInFields(applicableCtiFields);
        if (ctiConfig) {
            if (ctiConfig.address.enabled && zipCode) {
                const zipCheck = validateInternationalPostalCode(zipCode, country, language);
                if (!zipCheck.ok) {
                    return new Response(
                        JSON.stringify({ error: zipCheck.message, field: "zipCode" }),
                        {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
            }
            const ctiValues: Record<string, string> = {};
            for (const [k, v] of Object.entries(customFields)) {
                if (k.startsWith("cti_") && typeof v === "string") ctiValues[k] = v;
            }
            const selectedCountry = (country || String(mergedCustomData.country || "")).trim();
            applyCompanyTaxSubmissionToCustomData(mergedCustomData, ctiConfig, {
                country: selectedCountry,
                address1: address,
                address2,
                city,
                zipCode,
                ctiValues,
            });

            // Required custom fields for the selected country only.
            const cc = normalizeCountryCode(selectedCountry);
            if (cc) {
                const missingCti: string[] = [];
                for (const field of getCompanyTaxFieldsForCountry(ctiConfig, cc)) {
                    if (!field.required) continue;
                    const key = getCompanyTaxFieldSubmitName(field.key, cc);
                    const val = mergedCustomData[key];
                    if (!val || !String(val).trim()) {
                        missingCti.push(field.label || key);
                    }
                }
                if (missingCti.length > 0) {
                    return new Response(
                        JSON.stringify({
                            error: "Missing required fields",
                            required: missingCti,
                        }),
                        {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
            }
        }

        stashFormCustomerTagsInCustomData(mergedCustomData, formCustomerTags);
        stashFormTypeInCustomData(mergedCustomData, resolvedFormType);
        if (submittedFormId) {
            stashFormIdInCustomData(mergedCustomData, submittedFormId);
        }
        // Stable flags for approve-time Shopify email / SMS / WhatsApp marketing sync.
        stashMarketingOptInsInCustomData(mergedCustomData, getMarketingOptIns(mergedCustomData));
        // Phase 06 customer metafield plan snapshot (revision-safe; not exposed on storefront).
        try {
            const { stampCustomerMetafieldPlanOnCustomData } = await import(
                "../lib/customer-metafield-sync.server"
            );
            stampCustomerMetafieldPlanOnCustomData(
                mergedCustomData as Record<string, unknown>,
                storefrontFields as Array<Record<string, unknown>>,
                submittedFormId || null,
            );
        } catch (planErr) {
            console.warn("[api.register] customer metafield plan stamp skipped:", planErr);
        }

        const companyTrimmed = typeof company === "string" ? company.trim() : "";

        // Never trust client-provided approval outcomes / mode overrides.
        const configuredApprovalMode = registrationSettings.approvalMode;
        let afterSubmit = registrationSettings.afterSubmit;
        let redirectUrl = registrationSettings.redirectUrl;
        let successMessage = registrationSettings.successMessage;

        // Phase 17 — customer opt-out of automated approval (legal/significant effects).
        // Accept form field or already-stashed customData; never treat as marketing consent.
        const {
          AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY,
          registrationOptedOutOfAutoApproval,
        } = await import("../lib/privacy-settings");
        const optOutRaw = formData.get(AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY);
        const customerOptedOutOfAutoApproval =
          optOutRaw === "1" ||
          optOutRaw === "true" ||
          optOutRaw === "on" ||
          optOutRaw === "yes" ||
          registrationOptedOutOfAutoApproval(customFields) ||
          registrationOptedOutOfAutoApproval(mergedCustomData);
        if (customerOptedOutOfAutoApproval) {
            mergedCustomData[AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY] = "true";
        }

        let automaticApprovalDecision: AutomaticApprovalDecision = evaluateAutomaticApprovalRules(
            null,
            { valuesByFieldKey: {} },
            { approvalMode: configuredApprovalMode === "auto" ? "auto" : configuredApprovalMode === "conditional" ? "conditional" : "manual" },
        );

        if (configuredApprovalMode === "conditional") {
            const fieldsByKey: Record<string, { type: string; sortKey?: string | null; translationKey?: string | null; label?: string | null; enabled?: boolean | null }> = {};
            const visibilityByFieldKey: Record<string, boolean> = {};
            const metasForRules = asConditionalFields(storefrontFields);
            const visMap = evaluateAllVisibility(metasForRules, conditionalValues);
            for (const meta of metasForRules) {
                const key = resolveFieldKey(meta);
                if (!key) continue;
                fieldsByKey[key] = {
                    type: normalizeFieldTypeKey(meta.type),
                    sortKey: meta.sortKey,
                    translationKey: meta.translationKey,
                    label: meta.label,
                    enabled: true,
                };
                visibilityByFieldKey[key] = visMap.get(key) !== false;
            }
            automaticApprovalDecision = evaluateAutomaticApprovalRules(
                registrationSettings.automaticApprovalRules,
                {
                    country,
                    email: hasUserEmail ? email : null,
                    company: companyTrimmed || null,
                    taxId: taxId || null,
                    valuesByFieldKey: { ...conditionalValues },
                    visibilityByFieldKey,
                    fieldsByKey,
                },
                { approvalMode: "conditional" },
            );
        }

        // Effective pipeline mode: reuse existing approveCustomer path only when eligible.
        let approvalMode: "auto" | "manual" =
            configuredApprovalMode === "auto" ||
            (configuredApprovalMode === "conditional" &&
                automaticApprovalDecision.outcome === "approve")
                ? "auto"
                : "manual";

        if (approvalMode === "auto" && !hasUserEmail) {
            approvalMode = "manual";
            if (configuredApprovalMode === "conditional") {
                automaticApprovalDecision = {
                    ...automaticApprovalDecision,
                    outcome: "pending",
                    reasonCode: "email_required_for_auto",
                };
            }
        }

        if (customerOptedOutOfAutoApproval && approvalMode === "auto") {
            approvalMode = "manual";
            automaticApprovalDecision = {
                ...automaticApprovalDecision,
                outcome: "pending",
                reasonCode: "customer_opted_out_auto_approval",
            };
        }

        // Save or update registration (logged-in Shopify customer re-applying: update pending row + link customerId for tag-only approval)
        let registration: Awaited<ReturnType<typeof saveRegistration>> = null;
        const enqueueReapplySubmitted = async (
            registrationId: string,
            previousStatus: string | null | undefined,
            customData: unknown,
        ) => {
            const prev = (previousStatus || "").toLowerCase();
            if (prev !== "denied" && prev !== "approved") return;
            try {
                const {
                    enqueueFlowOutboxForCurrentStatus,
                    scheduleFlowOutboxDrainBestEffort,
                } = await import("../lib/shopify-flow-outbox.server");
                await enqueueFlowOutboxForCurrentStatus({
                    shop,
                    registrationId,
                    kind: "submitted",
                    fromStatus: prev,
                    toStatus: "pending",
                    approvalMethod: "storefront_registration",
                    customData,
                    actorType: "system",
                });
                scheduleFlowOutboxDrainBestEffort({ shop, limit: 5 });
            } catch (flowErr) {
                console.warn("[FlowOutbox] re-apply submitted enqueue skipped:", flowErr);
            }
        };
        if (ownerForWrite) {
            const existingRow = await prisma.registration.findFirst({
                where: {
                    shop,
                    email: { equals: persistedEmail, mode: "insensitive" },
                    OR: [{ customerId: null }, { customerId: ownerForWrite }],
                },
                orderBy: { updatedAt: "desc" },
                select: { id: true, customerId: true, status: true },
            });
            if (existingRow) {
                const ecid = existingRow.customerId?.trim() || null;
                if (ecid && !shopifyCustomerIdsMatch(ecid, ownerForWrite)) {
                    return new Response(
                        JSON.stringify({
                            error: "registration_save_failed",
                        }),
                        {
                            status: 400,
                            headers: { "Content-Type": "application/json" },
                        }
                    );
                }
                try {
                    const updatedExisting = await prisma.registration.updateMany({
                        where: { id: existingRow.id, shop, customerId: existingRow.customerId, status: "denied" },
                        data: {
                            status: "pending",
                            reviewedAt: null,
                            reviewedBy: null,
                            firstName,
                            lastName,
                            phone: phone || null,
                            company: companyTrimmed || null,
                            // Phase 07 Section 12: Never store reversible customer passwords on new registrations.
                            customData:
                                Object.keys(mergedCustomData).length > 0
                                    ? (mergedCustomData as Prisma.InputJsonValue)
                                    : Prisma.JsonNull,
                            note: customFieldsNote ?? null,
                            customerId: ownerForWrite,
                        },
                    });
                    if (updatedExisting.count > 0) {
                        registration = await prisma.registration.findFirst({
                            where: { id: existingRow.id, shop },
                        });
                        await enqueueReapplySubmitted(
                            existingRow.id,
                            existingRow.status,
                            Object.keys(mergedCustomData).length > 0 ? mergedCustomData : null,
                        );
                    }
                } catch (updErr) {
                    console.error("Update registration (override) failed:", updErr);
                    registration = null;
                }
            }
        }
        // Only a cryptographically verified Shopify customer owner may merge/overwrite an existing row.
        // Unauthenticated guests MUST NOT overwrite existing registration rows by email.
        if (!registration && ownerForWrite) {
            const orphan = await prisma.registration.findFirst({
                where: {
                    shop,
                    email: { equals: persistedEmail, mode: "insensitive" },
                    customerId: null,
                    status: { in: ["pending", "denied", "approved"] },
                },
                orderBy: { updatedAt: "desc" },
                select: { id: true, status: true },
            });
            if (orphan) {
                try {
                    const updatedOrphan = await prisma.registration.updateMany({
                        where: { id: orphan.id, shop, customerId: null, status: "denied" },
                        data: {
                            status: "pending",
                            reviewedAt: null,
                            reviewedBy: null,
                            firstName,
                            lastName,
                            phone: phone || null,
                            company: companyTrimmed || null,
                            // Phase 07 Section 12: Never store reversible customer passwords on new registrations.
                            customData:
                                Object.keys(mergedCustomData).length > 0
                                    ? (mergedCustomData as Prisma.InputJsonValue)
                                    : Prisma.JsonNull,
                            note: customFieldsNote ?? null,
                            customerId: ownerForWrite,
                        },
                    });
                    if (updatedOrphan.count > 0) {
                        registration = await prisma.registration.findFirst({
                            where: { id: orphan.id, shop },
                        });
                        await enqueueReapplySubmitted(
                            orphan.id,
                            orphan.status,
                            Object.keys(mergedCustomData).length > 0 ? mergedCustomData : null,
                        );
                    }
                } catch (orphErr) {
                    console.error("Orphan registration merge failed:", orphErr);
                    registration = null;
                }
            }
        }
        if (!registration && ownerForWrite && existingRows.length > 0) {
            try {
                const fallbackRow = existingRows.find((r) => {
                    const cid = (r.customerId || "").trim();
                    return !cid || shopifyCustomerIdsMatch(cid, ownerForWrite);
                });
                if (fallbackRow) {
                    const updatedFallback = await prisma.registration.updateMany({
                        where: { id: fallbackRow.id, shop, customerId: fallbackRow.customerId, status: "denied" },
                        data: {
                            status: "pending",
                            reviewedAt: null,
                            reviewedBy: null,
                            firstName,
                            lastName,
                            phone: phone || null,
                            company: companyTrimmed || null,
                            // Phase 07 Section 12: Never store reversible customer passwords on new registrations.
                            customData:
                                Object.keys(mergedCustomData).length > 0
                                    ? (mergedCustomData as Prisma.InputJsonValue)
                                    : Prisma.JsonNull,
                            note: customFieldsNote ?? null,
                            customerId: ownerForWrite,
                        },
                    });
                    if (updatedFallback.count > 0) {
                        registration = await prisma.registration.findFirst({
                            where: { id: fallbackRow.id, shop },
                        });
                        await enqueueReapplySubmitted(
                            fallbackRow.id,
                            fallbackRow.status,
                            Object.keys(mergedCustomData).length > 0 ? mergedCustomData : null,
                        );
                    }
                }
            } catch (fallbackErr) {
                console.error("Fallback registration override failed:", fallbackErr);
                registration = null;
            }
        }
        let intentsAlreadyClaimed = false;
        if (!registration) {
            const atomicPersist = await persistNewRegistrationAtomically({
                shop,
                merchantPlan,
                hasUserEmail,
                userEmail: hasUserEmail ? email : undefined,
                ownerForWrite,
                data: {
                    email: persistedEmail,
                    firstName,
                    lastName,
                    phone: phone || undefined,
                    note: customFieldsNote,
                    company: companyTrimmed || undefined,
                    passwordHash: undefined,
                    customData: Object.keys(mergedCustomData).length > 0 ? mergedCustomData : undefined,
                    customerId: ownerForWrite || undefined,
                },
                // Stored in the same transaction, so a registration never exists without its password.
                afterCreateInTx: storeRegistrationPassword
                    ? async (tx, registrationId) => {
                          const stored = await persistEncryptedRegistrationPassword({
                              shop,
                              registrationId,
                              password,
                              collect: allowRegistrationPassword,
                              db: tx,
                          });
                          if (!stored.ok) throw new Error(stored.error);
                      }
                    : undefined,
                // Auto-approve delivers submitted → approved in order via awaitPriorSubmitted.
                flowEmitMode: approvalMode === "auto" ? "queue-only" : "schedule",
                formContext: formConfigRow
                    ? {
                          formId: formConfigRow.id,
                          formName: formConfigRow.name,
                          formType: formConfigRow.formType,
                      }
                    : undefined,
                claimUploadIntents:
                    pendingClaimIntents.length > 0 && pendingClaimAttemptId
                        ? {
                              attemptId: pendingClaimAttemptId,
                              intents: pendingClaimIntents,
                          }
                        : undefined,
            });

            if (!atomicPersist.ok) {
                if (atomicPersist.reason === "quota_exceeded") {
                    return new Response(
                        JSON.stringify({
                            error: "plan_limit_reached",
                            message: basicPlanRegistrationLimitMessage(),
                        }),
                        {
                            status: 403,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
                if (atomicPersist.reason === "duplicate_email") {
                    return new Response(
                        JSON.stringify({
                            error: atomicPersist.errorCode,
                        }),
                        {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
                if (atomicPersist.reason === "duplicate_phone") {
                    return new Response(
                        JSON.stringify({
                            error: "phone_already_registered",
                        }),
                        {
                            status: 400,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
                if (atomicPersist.reason === "upload_claim_failed") {
                    return new Response(
                        JSON.stringify({
                            error: "Failed to attach uploaded documents. Please retry registration.",
                        }),
                        {
                            status: 409,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
                return new Response(
                    JSON.stringify({
                        error: "registration_save_failed",
                    }),
                    {
                        status: 400,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }

            registration = atomicPersist.registration;
            intentsAlreadyClaimed = atomicPersist.intentsClaimed;
        }

        if (!registration) {
            return new Response(JSON.stringify({
                error: "registration_save_failed"
            }), {
                status: 400,
                headers: {
                    "Content-Type": "application/json",
                }
            });
        }

        // Counts and the Customers list always read the database, but any leftover
        // isolate-local analytics key must be dropped after a durable commit.
        invalidateAnalyticsCache(shop);

        if (isLegacyPasswordWorkflowEnabledForShop(shop)) {
            scheduleBackgroundTask(purgeExpiredRegistrationPasswords(shop), () => {
                console.warn("[api.register] expired credential cleanup skipped");
            });
        }

        // Phase 13H.2 — atomic claim of verified direct-upload intents + RegistrationFile rows
        // for ownerForWrite in-place re-application updates (new rows already claimed atomically above).
        // Short DB transaction only (no Storage I/O / Shopify API inside).
        if (!intentsAlreadyClaimed && pendingClaimIntents.length > 0 && pendingClaimAttemptId) {
            const registrationId = registration.id;
            const intentIds = pendingClaimIntents.map((i) => i.id);
            try {
                await prisma.$transaction(async (tx) => {
                    const claimed = await claimVerifiedIntentsInTx(tx, {
                        shop,
                        registrationId,
                        intentIds,
                        attemptId: pendingClaimAttemptId,
                    });
                    if (!claimed.ok) {
                        throw new Error(claimed.error);
                    }
                    for (const intent of pendingClaimIntents) {
                        await tx.registrationFile.create({
                            data: {
                                shop,
                                registrationId,
                                fieldKey: intent.fieldKey,
                                storageProvider: process.env.APPROVEFY_LOCAL_STORAGE_DIR?.trim()
                                    ? "local_private"
                                    : "supabase_private",
                                bucket: intent.bucket,
                                objectPath: intent.objectPath,
                                originalFilename: intent.originalFilename,
                                mimeType: intent.verifiedMimeType,
                                byteSize: intent.verifiedByteSize,
                                sha256: intent.sha256,
                                migrationStatus: "active",
                            },
                        });
                    }
                });
            } catch (claimErr) {
                console.error(
                    "[api.register] direct-upload claim failed:",
                    claimErr instanceof Error ? claimErr.message : "error",
                );
                // Prefer not leaving a registration that advertised required docs but failed claim.
                try {
                    await prisma.registrationFile.deleteMany({
                        where: { shop, registrationId },
                    });
                    await prisma.registration.deleteMany({
                        where: { id: registrationId, shop, status: "pending" },
                    });
                } catch {
                    /* best-effort compensation */
                }
                invalidateAnalyticsCache(shop);
                return new Response(
                    JSON.stringify({
                        error: "Failed to attach uploaded documents. Please retry registration.",
                    }),
                    {
                        status: 409,
                        headers: {
                            "Content-Type": "application/json",
                        },
                    },
                );
            }
        }

        // Record indexed RegistrationFile ownership rows for server-side base64 uploads.
        if (pendingServerUploadedFiles.length > 0) {
            const registrationId = registration.id;
            const storageProvider = process.env.APPROVEFY_LOCAL_STORAGE_DIR?.trim()
                ? "local_private"
                : "supabase_private";
            for (const uploadedFile of pendingServerUploadedFiles) {
                try {
                    await prisma.registrationFile.upsert({
                        where: {
                            bucket_objectPath: {
                                bucket: uploadedFile.bucket,
                                objectPath: uploadedFile.objectPath,
                            },
                        },
                        update: {},
                        create: {
                            shop,
                            registrationId,
                            fieldKey: uploadedFile.fieldKey,
                            storageProvider,
                            bucket: uploadedFile.bucket,
                            objectPath: uploadedFile.objectPath,
                            originalFilename: uploadedFile.originalFilename,
                            mimeType: uploadedFile.mimeType,
                            byteSize: uploadedFile.byteSize,
                            sha256: uploadedFile.sha256,
                            migrationStatus: "active",
                        },
                    });
                } catch (fileMetaErr) {
                    console.warn(
                        "[api.register] server-upload metadata record warning:",
                        fileMetaErr instanceof Error ? fileMetaErr.message : "error",
                    );
                }
            }
        }

        // Phase 13F.2 — optional session funnel attribution (never blocks registration).
        try {
            const { attributeAnalyticsSubmission, readAnalyticsSessionKeyFromFormData } = await import(
                "../lib/registration-analytics-session.server"
            );
            scheduleBackgroundTask(attributeAnalyticsSubmission({
                shop,
                formId: submittedFormId || null,
                sessionKeyRaw: readAnalyticsSessionKeyFromFormData(formData),
                registrationId: registration.id,
            }));
        } catch (analyticsAttrErr) {
            console.warn(
                "[api.register] analytics attribution skipped:",
                analyticsAttrErr instanceof Error ? analyticsAttrErr.message : "error",
            );
        }

        if (configuredApprovalMode === "conditional") {
            try {
                await appendApprovalAuditLog({
                    shop,
                    registrationId: registration.id,
                    operationId: `auto_rules_eval_${registration.id}`,
                    eventType: "automatic_approval_rules_evaluated",
                    previousState: "pending",
                    newState: approvalMode === "auto" ? "approved_eligible" : "pending",
                    outcome: automaticApprovalDecision.outcome === "approve" ? "succeeded" : "skipped",
                    actorType: "auto_approval",
                    metadata: approvalDecisionAuditMeta(automaticApprovalDecision),
                });
            } catch (auditErr) {
                console.warn("[api.register] automatic approval rules audit skipped:", auditErr);
            }
        }

        if (ownerForWrite) {
            scheduleBackgroundTask(
                import("../lib/price-visibility.server").then(({ syncCustomerPriceAccessFromRegistration }) =>
                    syncCustomerPriceAccessFromRegistration(admin, {
                        shop,
                        registrationId: registration.id,
                        customerGid: ownerForWrite,
                    }),
                ),
                (e) => {
                    console.warn("[api.register] price access sync failed:", e);
                },
            );
        }

        if (ownerForWrite && approvalMode !== "auto") {
            // Fire-and-forget: pending tag + per-form tags for manual approval shops.
            scheduleBackgroundTask(addPendingStatusTagToShopifyCustomer(admin, ownerForWrite), (e) => {
                console.warn("[api.register] background tagsAdd status:pending failed:", e);
            });
            if (formCustomerTags.length > 0) {
                scheduleBackgroundTask(addCustomerTagsToShopifyCustomer(admin, ownerForWrite, formCustomerTags), (e) => {
                    console.warn("[api.register] background form customer tags failed:", e);
                });
            }
        } else if (ownerForWrite && approvalMode === "auto" && formCustomerTags.length > 0) {
            scheduleBackgroundTask(addCustomerTagsToShopifyCustomer(admin, ownerForWrite, formCustomerTags), (e) => {
                console.warn("[api.register] background form customer tags failed:", e);
            });
        }

        if (approvalMode === "auto") {
            let activationUrl: string | null | undefined;
            let notificationAlreadyHandled = false;
            const shopAccessToken =
                (session && typeof session.accessToken === "string" && session.accessToken.trim()) ||
                (await getOfflineAccessTokenForShop(shop)) ||
                "";
            if (!shopAccessToken) {
                console.warn(
                    "[api.register] Auto-approval: no Admin access token (app proxy session + offline Session lookup empty). REST customer create may fall back to GraphQL only.",
                );
            }
            try {
                const approvedTags = mergeUniqueCustomerTags(
                    await getApprovedTags(shop),
                    formCustomerTags,
                );
                const approved = await approveCustomer(
                    admin!,
                    "db-" + registration.id,
                    shop,
                    shopAccessToken,
                    {
                        approvedTags,
                        actorType: "auto_approval",
                        flowApprovalMethod: "automatic",
                        sendNotification: isCompanyRegistrationForm && hasUserEmail,
                    },
                );
                activationUrl = approved.activationUrl;
                notificationAlreadyHandled = approved.notificationHandled === true;
            } catch (e) {
                console.error("Auto-approval failed:", e);
                try {
                    const { scheduleFlowOutboxDrainBestEffort } = await import(
                        "../lib/shopify-flow-outbox.server"
                    );
                    // Submitted outbox row already persisted atomically; drain without blocking.
                    scheduleFlowOutboxDrainBestEffort({ shop, limit: 5 });
                } catch {
                    /* Flow must never break registration */
                }
                let repaired = false;
                // Phase 04: NEVER reconcile B2B company registrations as approved via email/tag fallback.
                if (!isCompanyRegistrationForm) {
                    repaired = await reconcilePendingRegistrationRow(
                        admin!,
                        shop,
                        registration.id,
                        persistedEmail,
                        shopAccessToken,
                    );
                    if (!repaired) {
                        repaired = await reconcileLinkedPendingRegistrationFromShopifyTags(
                            admin!,
                            shop,
                            registration.id,
                        );
                    }
                    if (!repaired) {
                        const row = await prisma.registration.findUnique({
                            where: { id: registration.id },
                            select: { status: true },
                        });
                        if ((row?.status || "").toLowerCase() === "approved") {
                            repaired = true;
                        }
                    }
                }
                if (!repaired) {
                    // Data is saved; only instant approval failed — treat as success so the storefront shows the green message under the submit button.
                    const safeRedirect = sanitizeRegistrationRedirectForResponse(afterSubmit, redirectUrl);
                    const msg =
                        successMessage.trim() ||
                        "Thank you! Your registration was submitted. An admin will review your account shortly.";
                    return new Response(
                        JSON.stringify({
                            success: true,
                            message: msg,
                            registrationId: registration.id,
                            approved: false,
                            approvalMode: "manual",
                            afterSubmit: safeRedirect.afterSubmit,
                            redirectUrl:
                                safeRedirect.afterSubmit === "redirect"
                                    ? safeRedirect.redirectUrl
                                    : undefined,
                            successMessage:
                                safeRedirect.afterSubmit === "message" ? msg : undefined,
                        }),
                        {
                            status: 200,
                            headers: {
                                "Content-Type": "application/json",
                            },
                        },
                    );
                }
                console.warn(
                    "[api.register] Auto-approval reconciled after error: registration marked approved.",
                );
                try {
                    const {
                        enqueueFlowOutboxForCurrentStatus,
                        scheduleFlowOutboxDrainBestEffort,
                    } = await import("../lib/shopify-flow-outbox.server");
                    const repairedRow = await prisma.registration.findFirst({
                        where: { id: registration.id, shop },
                        select: { customerId: true, customData: true },
                    });
                    await enqueueFlowOutboxForCurrentStatus({
                        shop,
                        registrationId: registration.id,
                        kind: "approved",
                        fromStatus: "pending",
                        toStatus: "approved",
                        approvalMethod: "automatic",
                        customerGidOrId: repairedRow?.customerId,
                        customData: repairedRow?.customData,
                        actorType: "auto_approval",
                    });
                    scheduleFlowOutboxDrainBestEffort({ shop, limit: 8 });
                } catch {
                    /* Flow must never break registration */
                }
            }
            // Non-company legacy registrations: if DB stayed pending, reconcile once.
            if (!isCompanyRegistrationForm) {
                const latest = await prisma.registration.findUnique({
                    where: { id: registration.id },
                    select: { status: true },
                });
                if (latest?.status === "pending") {
                    const repairedAfter = await reconcilePendingRegistrationRow(
                        admin!,
                        shop,
                        registration.id,
                        persistedEmail,
                        shopAccessToken,
                    );
                    if (!repairedAfter) {
                        await reconcileLinkedPendingRegistrationFromShopifyTags(
                            admin!,
                            shop,
                            registration.id,
                        );
                    }
                    if (repairedAfter) {
                        console.warn(
                            "[api.register] Auto-approval: DB was still pending after approveCustomer; reconciled from Shopify.",
                        );
                    }
                }
            }
            // Approval email is best-effort — skip if verified company engine already dispatched it (no duplicates!).
            if (!notificationAlreadyHandled && hasUserEmail && email?.trim()) {
                scheduleBackgroundTask((async () => {
                    try {
                        const { shopName, shopEmail } = await getShopNameAndEmail(admin, shop);
                        const emailed = await sendApprovalEmail(shop, email.trim(), {
                            shopName,
                            shopEmail,
                            customerFirstName: firstName?.trim() || "Customer",
                            activationUrl: activationUrl ?? undefined,
                            eventKey: `approval:${registration.id}`,
                        });
                        if (!emailed.sent && classicCustomerAccounts) {
                            const approvedRow = await prisma.registration.findUnique({
                                where: { id: registration.id },
                                select: { customerId: true },
                            });
                            if (approvedRow?.customerId) {
                                await inviteClassicCustomerIfNotEnabled(
                                    admin!,
                                    shop,
                                    String(approvedRow.customerId),
                                    { registrationStatus: "approved" },
                                );
                            }
                        }
                    } catch (emailErr) {
                        console.error(
                            "Auto-approval: customer approved but approval email failed (non-fatal):",
                            emailErr,
                        );
                    }
                })());
            }
            successMessage = classicCustomerAccounts
                ? storeRegistrationPassword
                    ? "Thank you for registering! Your account is approved. You can log in with the email and password you registered with."
                    : "Thank you for registering! Your account is approved. Check your email, select Activate Account & Set Password, then log in with the password you create."
                : "Thank you for registering! Your account is ready. You can sign in and start browsing and ordering products.";
        } else if (classicCustomerAccounts) {
            const pendingCopy = successMessage.trim();
            const stockPending =
                !pendingCopy ||
                /pending approval/i.test(pendingCopy) ||
                /under review/i.test(pendingCopy) ||
                /you will receive an email/i.test(pendingCopy);
            if (stockPending) {
                successMessage = storeRegistrationPassword
                    ? "Thank you for registering. Your application is under review. You cannot log in until the store approves your account."
                    : "Thank you for registering. Your application is under review. You cannot log in until the store approves your account. After approval, check your email and select Activate Account & Set Password, then log in with the password you create.";
            }
        }

        const safeRedirect = sanitizeRegistrationRedirectForResponse(afterSubmit, redirectUrl);
        afterSubmit = safeRedirect.afterSubmit;
        redirectUrl = safeRedirect.redirectUrl;

        const wasAutoApproved = approvalMode === "auto";
        return new Response(JSON.stringify({
            success: true,
            message: successMessage,
            registrationId: registration.id,
            approved: wasAutoApproved,
            // Storefront only needs approved vs pending; never expose rule payloads.
            approvalMode: wasAutoApproved ? "auto" : "manual",
            afterSubmit,
            redirectUrl: afterSubmit === "redirect" ? redirectUrl : undefined,
            successMessage: afterSubmit === "message" ? successMessage : undefined,
        }), {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "Cache-Control": "private, no-store",
            }
        });

    } catch (error) {
        console.error("Customer registration error:", formatUnknownThrown(error));
        const status = error instanceof Response && error.status >= 500 ? 503 : 400;
        return new Response(JSON.stringify({
            error: "error_message",
        }), {
            status,
            headers: {
                "Content-Type": "application/json",
                "Cache-Control": "private, no-store",
            }
        });
    }
};

