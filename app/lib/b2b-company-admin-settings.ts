/** Merchant-configured B2B company settings stored on Registration.customData (company form only). */

export const B2B_PAYMENT_TERMS_TEMPLATE_ID_KEY = "b2bPaymentTermsTemplateId";
export const B2B_EDITABLE_SHIPPING_ADDRESS_KEY = "b2bEditableShippingAddress";
export const B2B_CHECKOUT_TO_DRAFT_KEY = "b2bCheckoutToDraft";
export const B2B_TAX_SETTING_KEY = "b2bTaxSetting";
/** @deprecated Use B2B_TAX_SETTING_KEY — kept for reading legacy rows. */
export const B2B_TAX_EXEMPT_KEY = "b2bTaxExempt";
export const SHOPIFY_COMPANY_ID_KEY = "_shopifyCompanyId";
export const SHOPIFY_COMPANY_LOCATION_ID_KEY = "_shopifyCompanyLocationId";
export const SHOPIFY_COMPANY_CONTACT_ID_KEY = "_shopifyCompanyContactId";

export const B2B_COMPANY_INTERNAL_CUSTOM_DATA_KEYS = new Set<string>([
    B2B_PAYMENT_TERMS_TEMPLATE_ID_KEY,
    B2B_EDITABLE_SHIPPING_ADDRESS_KEY,
    B2B_CHECKOUT_TO_DRAFT_KEY,
    B2B_TAX_SETTING_KEY,
    B2B_TAX_EXEMPT_KEY,
    SHOPIFY_COMPANY_ID_KEY,
    SHOPIFY_COMPANY_LOCATION_ID_KEY,
    SHOPIFY_COMPANY_CONTACT_ID_KEY,
    // Legacy keys written before underscore-prefixed internal storage.
    "shopifyCompanyId",
    "shopifyCompanyLocationId",
    "shopifyCompanyContactId",
]);

export type B2bTaxSetting = "collect_tax" | "collect_unless_exemptions" | "dont_collect_tax";

const B2B_TAX_SETTING_VALUES = new Set<B2bTaxSetting>([
    "collect_tax",
    "collect_unless_exemptions",
    "dont_collect_tax",
]);

function normalizeB2bTaxSetting(raw: unknown): B2bTaxSetting {
    const value = String(raw ?? "").trim().toLowerCase();
    if (B2B_TAX_SETTING_VALUES.has(value as B2bTaxSetting)) {
        return value as B2bTaxSetting;
    }
    return "collect_unless_exemptions";
}

export type B2bCompanyAdminSettings = {
    paymentTermsTemplateId: string;
    editableShippingAddress: boolean;
    checkoutToDraft: boolean;
    taxSetting: B2bTaxSetting;
    taxRegistrationId: string;
    shopifyCompanyId: string;
    shopifyCompanyLocationId: string;
    shopifyCompanyContactId: string;
};

export type PaymentTermsTemplateOption = {
    id: string;
    label: string;
    paymentTermsType?: string;
    dueInDays?: number | null;
};

function readBool(raw: unknown, fallback = false): boolean {
    if (raw === true || raw === 1) return true;
    if (raw === false || raw === 0) return false;
    if (typeof raw === "string") {
        const s = raw.trim().toLowerCase();
        if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
        if (s === "false" || s === "0" || s === "no" || s === "off") return false;
    }
    return fallback;
}

function readString(customData: Record<string, unknown>, key: string): string {
    const raw = customData[key];
    return typeof raw === "string" ? raw.trim() : "";
}

export function readB2bCompanyAdminSettings(customData: unknown): B2bCompanyAdminSettings {
    const cd =
        customData && typeof customData === "object" && !Array.isArray(customData)
            ? (customData as Record<string, unknown>)
            : {};

    const storedTaxSetting = readString(cd, B2B_TAX_SETTING_KEY);
    const legacyTaxExempt = cd[B2B_TAX_EXEMPT_KEY];
    const taxSetting = storedTaxSetting
        ? normalizeB2bTaxSetting(storedTaxSetting)
        : readBool(legacyTaxExempt, false)
          ? "dont_collect_tax"
          : "collect_unless_exemptions";
    const taxRegistrationId =
        readString(cd, "taxId") ||
        readString(cd, "tax_id") ||
        readString(cd, "custom_tax_id_0");

    return {
        paymentTermsTemplateId: readString(cd, B2B_PAYMENT_TERMS_TEMPLATE_ID_KEY),
        editableShippingAddress: readBool(cd[B2B_EDITABLE_SHIPPING_ADDRESS_KEY], false),
        checkoutToDraft: readBool(cd[B2B_CHECKOUT_TO_DRAFT_KEY], false),
        taxSetting,
        taxRegistrationId,
        shopifyCompanyId:
            readString(cd, SHOPIFY_COMPANY_ID_KEY) || readString(cd, "shopifyCompanyId"),
        shopifyCompanyLocationId:
            readString(cd, SHOPIFY_COMPANY_LOCATION_ID_KEY) ||
            readString(cd, "shopifyCompanyLocationId"),
        shopifyCompanyContactId:
            readString(cd, SHOPIFY_COMPANY_CONTACT_ID_KEY) ||
            readString(cd, "shopifyCompanyContactId"),
    };
}

export function writeB2bCompanyAdminSettings(
    customData: Record<string, unknown>,
    settings: {
        paymentTermsTemplateId?: string;
        editableShippingAddress?: boolean;
        checkoutToDraft?: boolean;
        taxSetting?: B2bTaxSetting;
        taxRegistrationId?: string;
        shopifyCompanyId?: string;
        shopifyCompanyLocationId?: string;
        shopifyCompanyContactId?: string;
    },
): void {
    if (settings.paymentTermsTemplateId !== undefined) {
        customData[B2B_PAYMENT_TERMS_TEMPLATE_ID_KEY] = settings.paymentTermsTemplateId.trim();
    }
    if (settings.editableShippingAddress !== undefined) {
        customData[B2B_EDITABLE_SHIPPING_ADDRESS_KEY] = settings.editableShippingAddress ? "true" : "false";
    }
    if (settings.checkoutToDraft !== undefined) {
        customData[B2B_CHECKOUT_TO_DRAFT_KEY] = settings.checkoutToDraft ? "true" : "false";
    }
    if (settings.taxSetting !== undefined) {
        customData[B2B_TAX_SETTING_KEY] = normalizeB2bTaxSetting(settings.taxSetting);
        customData[B2B_TAX_EXEMPT_KEY] = settings.taxSetting === "dont_collect_tax" ? "true" : "false";
    }
    if (settings.taxRegistrationId !== undefined) {
        const trimmed = settings.taxRegistrationId.trim();
        customData.taxId = trimmed;
    }
    if (settings.shopifyCompanyId !== undefined) {
        customData[SHOPIFY_COMPANY_ID_KEY] = settings.shopifyCompanyId.trim();
        delete customData.shopifyCompanyId;
    }
    if (settings.shopifyCompanyLocationId !== undefined) {
        customData[SHOPIFY_COMPANY_LOCATION_ID_KEY] = settings.shopifyCompanyLocationId.trim();
        delete customData.shopifyCompanyLocationId;
    }
    if (settings.shopifyCompanyContactId !== undefined) {
        customData[SHOPIFY_COMPANY_CONTACT_ID_KEY] = settings.shopifyCompanyContactId.trim();
        delete customData.shopifyCompanyContactId;
    }
}

const PAYMENT_TERMS_ORDER = [
    "due on fulfillment",
    "net 7",
    "net 15",
    "net 30",
    "net 45",
    "net 60",
    "net 90",
] as const;

function paymentTermsSortKey(label: string): number {
    const normalized = label.trim().toLowerCase();
    const idx = PAYMENT_TERMS_ORDER.findIndex((entry) => normalized === entry || normalized.includes(entry));
    return idx >= 0 ? idx : 100 + normalized.localeCompare("");
}

/** Build admin select options: No payment terms + shop templates (Shopify Admin order). */
export function buildPaymentTermsSelectOptions(
    templates: PaymentTermsTemplateOption[],
): { label: string; value: string }[] {
    const sorted = [...templates].sort(
        (a, b) => paymentTermsSortKey(a.label) - paymentTermsSortKey(b.label),
    );
    const options: { label: string; value: string }[] = [{ label: "No payment terms", value: "" }];
    for (const template of sorted) {
        const label = template.label.trim();
        if (!label) continue;
        const lower = label.toLowerCase();
        if (lower === "due on receipt" || lower === "fixed") continue;
        options.push({ label, value: template.id });
    }
    return options;
}

export const B2B_TAX_SETTING_OPTIONS: { label: string; value: B2bTaxSetting }[] = [
    { label: "Collect tax", value: "collect_tax" },
    { label: "Collect tax unless exemptions apply", value: "collect_unless_exemptions" },
    { label: "Don't collect tax", value: "dont_collect_tax" },
];

export function isB2bCompanyInternalCustomDataKey(key: string): boolean {
    return B2B_COMPANY_INTERNAL_CUSTOM_DATA_KEYS.has(key);
}

/** Move legacy unprefixed Shopify ID keys to internal storage and remove from merchant-visible customData. */
export function normalizeB2bInternalCustomDataKeys(customData: Record<string, unknown>): void {
    const pairs: [string, string][] = [
        ["shopifyCompanyId", SHOPIFY_COMPANY_ID_KEY],
        ["shopifyCompanyLocationId", SHOPIFY_COMPANY_LOCATION_ID_KEY],
        ["shopifyCompanyContactId", SHOPIFY_COMPANY_CONTACT_ID_KEY],
    ];
    for (const [legacyKey, canonicalKey] of pairs) {
        const legacyValue = readString(customData, legacyKey);
        const canonicalValue = readString(customData, canonicalKey);
        if (!canonicalValue && legacyValue) {
            customData[canonicalKey] = legacyValue;
        }
        if (legacyKey in customData) {
            delete customData[legacyKey];
        }
    }
}
