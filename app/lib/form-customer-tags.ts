import { ADMIN_NEWSLETTER_CUSTOM_DATA_KEY } from "./marketing-consent";
import { stripFormCreateIdempotencyTags } from "./form-create-concurrency-tags";

/** Internal customData key — tags to apply when the registration is approved or linked to Shopify. */
export const FORM_CUSTOMER_TAGS_CUSTOM_DATA_KEY = "_approvefyFormCustomerTags";

/** Internal customData key — form type used when the shopper submitted (e.g. company). */
export const FORM_TYPE_CUSTOM_DATA_KEY = "_approvefyFormType";

/** Internal customData key — stable FormConfig id at submission time (Phase 13F analytics). */
export const FORM_ID_CUSTOM_DATA_KEY = "_approvefyFormId";

const INTERNAL_REGISTRATION_CUSTOM_DATA_KEYS = new Set<string>([
    FORM_CUSTOMER_TAGS_CUSTOM_DATA_KEY,
    FORM_TYPE_CUSTOM_DATA_KEY,
    FORM_ID_CUSTOM_DATA_KEY,
    ADMIN_NEWSLETTER_CUSTOM_DATA_KEY,
    "_approvefyMarketingEmail",
    "_approvefyMarketingSms",
    "_approvefyMarketingWhatsapp",
]);

/** Hidden from merchant admin UI; still used when approving / syncing customers. */
export function isInternalRegistrationCustomDataKey(key: string): boolean {
    if (INTERNAL_REGISTRATION_CUSTOM_DATA_KEYS.has(key)) return true;
    // Never surface credentials in export / note / admin custom-data columns.
    const lower = key.toLowerCase();
    if (
        lower === "password" ||
        lower === "passwordhash" ||
        lower === "password_hash" ||
        lower.includes("password")
    ) {
        return true;
    }
    if (key.startsWith("_approvefy")) return true;
    // Lazy import pattern avoided — duplicate check via key prefix / known B2B keys inline
    return (
        key === "b2bPaymentTermsTemplateId" ||
        key === "b2bEditableShippingAddress" ||
        key === "b2bCheckoutToDraft" ||
        key === "b2bTaxSetting" ||
        key === "b2bTaxExempt" ||
        key === "_shopifyCompanyId" ||
        key === "_shopifyCompanyLocationId" ||
        key === "_shopifyCompanyContactId" ||
        key === "shopifyCompanyId" ||
        key === "shopifyCompanyLocationId" ||
        key === "shopifyCompanyContactId"
    );
}

/** Skip internal keys in Shopify customer notes (raw or humanized label). */
export function isInternalRegistrationNoteKey(key: string): boolean {
    if (isInternalRegistrationCustomDataKey(key)) return true;
    return key.replace(/[\s_]/g, "").toLowerCase() === "approvefyformcustomertags";
}

/** Parse comma-separated tags from the form builder input. */
export function parseFormCustomerTagsInput(input: string): string[] {
    return String(input || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
}

/** Normalize tags stored on FormConfig (JSON array or legacy comma-separated string). */
export function normalizeFormCustomerTagsFromDb(value: unknown): string[] {
    // Drop durable create-idempotency markers from merchant/storefront-facing tag lists.
    return stripFormCreateIdempotencyTags(value);
}

/** Display value for the admin TextField. */
export function formatFormCustomerTagsForInput(value: unknown): string {
    return normalizeFormCustomerTagsFromDb(value).join(", ");
}

export function mergeUniqueCustomerTags(...groups: Array<string[] | undefined | null>): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const group of groups) {
        if (!Array.isArray(group)) continue;
        for (const raw of stripFormCreateIdempotencyTags(group)) {
            const tag = String(raw || "").trim();
            if (!tag) continue;
            const key = tag.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(tag);
        }
    }
    return out;
}

export function stashFormCustomerTagsInCustomData(
    customData: Record<string, string>,
    tags: string[],
): void {
    const normalized = mergeUniqueCustomerTags(tags);
    if (normalized.length > 0) {
        customData[FORM_CUSTOMER_TAGS_CUSTOM_DATA_KEY] = JSON.stringify(normalized);
    }
}

export function stashFormTypeInCustomData(customData: Record<string, string>, formType: string): void {
    const normalized = String(formType || "").trim().toLowerCase();
    if (normalized) {
        customData[FORM_TYPE_CUSTOM_DATA_KEY] = normalized;
    }
}

export function stashFormIdInCustomData(customData: Record<string, string>, formId: string): void {
    const normalized = String(formId || "").trim();
    if (normalized) {
        customData[FORM_ID_CUSTOM_DATA_KEY] = normalized;
    }
}

export function extractFormTypeFromCustomData(customData: unknown): string | null {
    if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
        return null;
    }
    const raw = (customData as Record<string, unknown>)[FORM_TYPE_CUSTOM_DATA_KEY];
    const normalized = String(raw ?? "").trim().toLowerCase();
    return normalized || null;
}

export function extractFormIdFromCustomData(customData: unknown): string | null {
    if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
        return null;
    }
    const raw = (customData as Record<string, unknown>)[FORM_ID_CUSTOM_DATA_KEY];
    const normalized = String(raw ?? "").trim();
    return normalized || null;
}

export function extractFormCustomerTagsFromCustomData(customData: unknown): string[] {
    if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
        return [];
    }
    const raw = (customData as Record<string, unknown>)[FORM_CUSTOMER_TAGS_CUSTOM_DATA_KEY];
    if (typeof raw === "string" && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return normalizeFormCustomerTagsFromDb(parsed);
            }
        } catch {
            return parseFormCustomerTagsInput(raw);
        }
    }
    if (Array.isArray(raw)) {
        return normalizeFormCustomerTagsFromDb(raw);
    }
    return [];
}
