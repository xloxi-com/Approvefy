import prisma from "../db.server";
import { extractFormTypeFromCustomData } from "../lib/form-customer-tags";
import {
    readB2bCompanyAdminSettings,
    writeB2bCompanyAdminSettings,
    type B2bTaxSetting,
    type PaymentTermsTemplateOption,
} from "../lib/b2b-company-admin-settings";
import { syncCompanyTaxInformationToShopify } from "../lib/company-tax-information.server";
import { getRegistrationFormFieldsForRegistration } from "../lib/form-config-labels.server";
import {
    addCustomerTagsToShopifyCustomer,
    applyMarketingConsentToShopifyCustomer,
    updateShopifyCustomer,
} from "../models/approval.server";
import { getMarketingOptIns } from "../lib/marketing-consent";

type AdminGraphQL = {
    graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
};

export type CompanyRegistrationPayload = {
    companyName: string;
    companyId?: string | null;
    taxId?: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
};

function readStringFromCustomData(customData: unknown, key: string): string {
    if (!customData || typeof customData !== "object" || Array.isArray(customData)) return "";
    const raw = (customData as Record<string, unknown>)[key];
    return typeof raw === "string" ? raw.trim() : "";
}

export function buildCompanyRegistrationPayload(reg: {
    company: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    customData: unknown;
}): CompanyRegistrationPayload {
    const cd = reg.customData;
    const companyName = (reg.company?.trim() || readStringFromCustomData(cd, "company")).trim();
    const companyId = readStringFromCustomData(cd, "companyId") || readStringFromCustomData(cd, "company_id");
    const taxId = readStringFromCustomData(cd, "taxId") || readStringFromCustomData(cd, "tax_id");

    return {
        companyName,
        companyId: companyId || null,
        taxId: taxId || null,
        firstName: reg.firstName.trim(),
        lastName: reg.lastName.trim(),
        email: reg.email.trim(),
        phone: reg.phone?.trim() || null,
    };
}

export function registrationIsCompanyForm(customData: unknown): boolean {
    return extractFormTypeFromCustomData(customData) === "company";
}

export async function fetchPaymentTermsTemplates(
    admin: AdminGraphQL,
): Promise<PaymentTermsTemplateOption[]> {
    const res = await admin.graphql(
        `#graphql
        query PaymentTermsTemplates {
            paymentTermsTemplates {
                id
                name
                paymentTermsType
                dueInDays
                translatedName
            }
        }`,
    );
    const data = await res.json();
    const rows = (data.data?.paymentTermsTemplates ?? []) as Array<{
        id?: string;
        name?: string;
        translatedName?: string;
        paymentTermsType?: string;
        dueInDays?: number | null;
    }>;
    return rows
        .map((row) => ({
            id: String(row.id ?? "").trim(),
            label: String(row.translatedName || row.name || "").trim(),
            paymentTermsType: row.paymentTermsType,
            dueInDays: row.dueInDays ?? null,
        }))
        .filter((row) => row.id && row.label);
}

function buildBuyerExperienceConfiguration(settings: ReturnType<typeof readB2bCompanyAdminSettings>) {
    const buyerExperienceConfiguration: Record<string, unknown> = {
        editableShippingAddress: settings.editableShippingAddress,
        checkoutToDraft: settings.checkoutToDraft,
    };
    if (settings.paymentTermsTemplateId) {
        buyerExperienceConfiguration.paymentTermsTemplateId = settings.paymentTermsTemplateId;
    }
    return buyerExperienceConfiguration;
}

/** Maps Approvefy tax setting to Shopify company location taxExempt flag. */
export function b2bTaxSettingToShopifyTaxExempt(
    taxSetting: B2bTaxSetting,
): boolean {
    return taxSetting === "dont_collect_tax";
}

/** Maps Shopify company location taxExempt flag back to Approvefy tax setting. */
export function shopifyTaxExemptToB2bTaxSetting(taxExempt: boolean): B2bTaxSetting {
    return taxExempt ? "dont_collect_tax" : "collect_unless_exemptions";
}

function normalizeShopifyCustomerGid(customerId: string): string {
    const trimmed = customerId.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("gid://shopify/Customer/")) return trimmed;
    const digits = trimmed.replace(/\D/g, "");
    return digits ? `gid://shopify/Customer/${digits}` : trimmed;
}

export { normalizeShopifyCustomerGid };

export type CompanyRegistrationShopifySync = {
    companyName: string;
    companyExternalId?: string | null;
    firstName: string;
    lastName: string;
    phone?: string | null;
};

type B2bCompanyContext = {
    companyId?: string;
    locationId?: string;
    companyContactId?: string;
};

async function resolveB2bContextFromCustomer(
    admin: AdminGraphQL,
    customerId: string,
): Promise<B2bCompanyContext> {
    const gid = normalizeShopifyCustomerGid(customerId);
    if (!gid) return {};

    const res = await admin.graphql(
        `#graphql
        query B2bContextFromCustomer($id: ID!) {
            customer(id: $id) {
                companyContactProfiles {
                    id
                    company {
                        id
                        locations(first: 1) {
                            edges {
                                node {
                                    id
                                }
                            }
                        }
                    }
                }
            }
        }`,
        { variables: { id: gid } },
    );
    const data = await res.json();
    const profile = data.data?.customer?.companyContactProfiles?.[0] as
        | {
              id?: string;
              company?: {
                  id?: string;
                  locations?: { edges?: Array<{ node?: { id?: string } }> };
              };
          }
        | undefined;
    const company = profile?.company;
    if (!company?.id) return {};
    return {
        companyContactId: profile?.id?.trim(),
        companyId: company.id.trim(),
        locationId: company.locations?.edges?.[0]?.node?.id?.trim(),
    };
}

export async function resolveShopifyCustomerIdForRegistration(
    admin: AdminGraphQL,
    options: {
        customerId?: string | null;
        email?: string | null;
    },
): Promise<string | null> {
    const fromId = options.customerId?.trim();
    if (fromId) {
        const normalized = normalizeShopifyCustomerGid(fromId);
        return normalized || fromId;
    }

    const email = options.email?.trim();
    if (!email) return null;

    const res = await admin.graphql(
        `#graphql
        query CustomerIdByEmail($query: String!) {
            customers(first: 1, query: $query) {
                edges {
                    node {
                        id
                    }
                }
            }
        }`,
        { variables: { query: `email:${email}` } },
    );
    const data = await res.json();
    return data.data?.customers?.edges?.[0]?.node?.id?.trim() || null;
}

function throwGraphqlUserErrors(
    userErrors: Array<{ message?: string }> | undefined,
    fallback: string,
): void {
    if (!userErrors?.length) return;
    const msg = userErrors.map((e) => e.message).filter(Boolean).join(", ");
    throw new Error(msg || fallback);
}

const ORDERING_ROLE_NAME_HINTS = ["ordering only", "location admin", "admin", "buyer"];

function pickOrderingCompanyContactRoleId(
    defaultRole: { id?: string; name?: string } | null | undefined,
    contactRoles: Array<{ id?: string; name?: string }>,
): string | null {
    const defaultId = defaultRole?.id?.trim();
    if (defaultId) return defaultId;

    const normalized = contactRoles
        .map((role) => ({
            id: role.id?.trim() ?? "",
            name: (role.name ?? "").trim().toLowerCase(),
        }))
        .filter((role) => role.id);

    for (const hint of ORDERING_ROLE_NAME_HINTS) {
        const match = normalized.find((role) => role.name.includes(hint));
        if (match) return match.id;
    }

    return normalized[0]?.id ?? null;
}

async function resolveCompanyContactRoleIdForOrdering(
    admin: AdminGraphQL,
    companyId: string,
): Promise<string | null> {
    const gid = companyId.trim();
    if (!gid) return null;

    const res = await admin.graphql(
        `#graphql
        query CompanyDefaultRole($id: ID!) {
            company(id: $id) {
                defaultRole {
                    id
                    name
                }
                contactRoles(first: 10) {
                    nodes {
                        id
                        name
                    }
                }
            }
        }`,
        { variables: { id: gid } },
    );
    const data = await res.json();
    const company = data.data?.company as
        | {
              defaultRole?: { id?: string; name?: string };
              contactRoles?: { nodes?: Array<{ id?: string; name?: string }> };
          }
        | undefined;
    return pickOrderingCompanyContactRoleId(
        company?.defaultRole,
        company?.contactRoles?.nodes ?? [],
    );
}

async function companyContactHasRoleAtLocation(
    admin: AdminGraphQL,
    companyContactId: string,
    companyLocationId: string,
): Promise<boolean> {
    const contactId = companyContactId.trim();
    const locationId = companyLocationId.trim();
    if (!contactId || !locationId) return false;

    const res = await admin.graphql(
        `#graphql
        query CompanyContactRoleAssignments($id: ID!) {
            companyContact(id: $id) {
                roleAssignments(first: 10) {
                    nodes {
                        companyLocation {
                            id
                        }
                    }
                }
            }
        }`,
        { variables: { id: contactId } },
    );
    const data = await res.json();
    const nodes = data.data?.companyContact?.roleAssignments?.nodes as
        | Array<{ companyLocation?: { id?: string } }>
        | undefined;
    return (nodes ?? []).some((node) => node.companyLocation?.id?.trim() === locationId);
}

/** Shopify shows "Not approved" until a contact has a role at a company location. */
export async function ensureCompanyContactOrderingRole(
    admin: AdminGraphQL,
    options: {
        companyContactId: string;
        companyLocationId: string;
        companyId: string;
    },
): Promise<void> {
    const companyContactId = options.companyContactId.trim();
    const companyLocationId = options.companyLocationId.trim();
    const companyId = options.companyId.trim();
    if (!companyContactId || !companyLocationId || !companyId) return;

    if (await companyContactHasRoleAtLocation(admin, companyContactId, companyLocationId)) {
        return;
    }

    const companyContactRoleId = await resolveCompanyContactRoleIdForOrdering(admin, companyId);
    if (!companyContactRoleId) {
        throw new Error(
            "Could not find a Shopify company role to approve ordering. Check B2B roles in Shopify Admin.",
        );
    }

    const res = await admin.graphql(
        `#graphql
        mutation CompanyContactAssignRoles(
            $companyContactId: ID!
            $rolesToAssign: [CompanyContactRoleAssign!]!
        ) {
            companyContactAssignRoles(
                companyContactId: $companyContactId
                rolesToAssign: $rolesToAssign
            ) {
                roleAssignments {
                    id
                }
                userErrors {
                    field
                    message
                }
            }
        }`,
        {
            variables: {
                companyContactId,
                rolesToAssign: [
                    {
                        companyContactRoleId,
                        companyLocationId,
                    },
                ],
            },
        },
    );
    const data = await res.json();
    if (data.errors?.length) {
        const msg = data.errors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not approve company ordering in Shopify.");
    }
    throwGraphqlUserErrors(
        data.data?.companyContactAssignRoles?.userErrors,
        "Could not approve company ordering in Shopify.",
    );
}

async function syncCompanyProfileToShopify(
    admin: AdminGraphQL,
    customData: Record<string, unknown>,
    registration: CompanyRegistrationShopifySync,
): Promise<void> {
    const settings = readB2bCompanyAdminSettings(customData);
    const companyName = registration.companyName.trim();
    const companyExternalId = registration.companyExternalId?.trim() || null;

    if (settings.shopifyCompanyId && companyName) {
        const companyInput: Record<string, unknown> = {
            name: companyName,
        };
        // Only set when present — never send null (can clear / conflict unexpectedly).
        if (companyExternalId) {
            companyInput.externalId = companyExternalId;
        }
        const companyRes = await admin.graphql(
            `#graphql
            mutation CompanyProfileUpdate($companyId: ID!, $input: CompanyInput!) {
                companyUpdate(companyId: $companyId, input: $input) {
                    company {
                        id
                        name
                        externalId
                    }
                    userErrors {
                        field
                        message
                    }
                }
            }`,
            {
                variables: {
                    companyId: settings.shopifyCompanyId,
                    input: companyInput,
                },
            },
        );
        const companyData = await companyRes.json();
        if (companyData.errors?.length) {
            const msg = companyData.errors
                .map((e: { message?: string }) => e.message)
                .filter(Boolean)
                .join(", ");
            throw new Error(msg || "Could not update Shopify company profile.");
        }
        const updateErrors = companyData.data?.companyUpdate?.userErrors as
            | Array<{ message?: string }>
            | undefined;
        const updateMsg = (updateErrors ?? []).map((e) => e.message).filter(Boolean).join(", ");
        if (updateMsg && companyExternalId && isExternalIdTakenMessage(updateMsg)) {
            console.warn(
                "[Approvefy] Company profile externalId already taken; updating name only:",
                companyExternalId,
            );
            const retryRes = await admin.graphql(
                `#graphql
                mutation CompanyProfileUpdateNameOnly($companyId: ID!, $input: CompanyInput!) {
                    companyUpdate(companyId: $companyId, input: $input) {
                        company { id name }
                        userErrors { field message }
                    }
                }`,
                {
                    variables: {
                        companyId: settings.shopifyCompanyId,
                        input: { name: companyName },
                    },
                },
            );
            const retryData = await retryRes.json();
            if (retryData.errors?.length) {
                const msg = retryData.errors
                    .map((e: { message?: string }) => e.message)
                    .filter(Boolean)
                    .join(", ");
                throw new Error(msg || "Could not update Shopify company profile.");
            }
            throwGraphqlUserErrors(
                retryData.data?.companyUpdate?.userErrors,
                "Could not update Shopify company profile.",
            );
        } else {
            throwGraphqlUserErrors(
                updateErrors,
                "Could not update Shopify company profile.",
            );
        }
    }

    if (settings.shopifyCompanyContactId) {
        const contactRes = await admin.graphql(
            `#graphql
            mutation CompanyContactProfileUpdate($companyContactId: ID!, $input: CompanyContactInput!) {
                companyContactUpdate(companyContactId: $companyContactId, input: $input) {
                    companyContact {
                        id
                    }
                    userErrors {
                        field
                        message
                    }
                }
            }`,
            {
                variables: {
                    companyContactId: settings.shopifyCompanyContactId,
                    input: {
                        firstName: registration.firstName.trim(),
                        lastName: registration.lastName.trim(),
                        ...(registration.phone?.trim() ? { phone: registration.phone.trim() } : {}),
                    },
                },
            },
        );
        const contactData = await contactRes.json();
        if (contactData.errors?.length) {
            const msg = contactData.errors
                .map((e: { message?: string }) => e.message)
                .filter(Boolean)
                .join(", ");
            throw new Error(msg || "Could not update Shopify company contact.");
        }
        throwGraphqlUserErrors(
            contactData.data?.companyContactUpdate?.userErrors,
            "Could not update Shopify company contact.",
        );
    }
}

async function syncShopifyCustomerTaxExempt(
    admin: AdminGraphQL,
    customerId: string,
    taxSetting: B2bTaxSetting,
): Promise<void> {
    const gid = normalizeShopifyCustomerGid(customerId);
    if (!gid) return;

    const res = await admin.graphql(
        `#graphql
        mutation B2bCustomerTaxExemptUpdate($input: CustomerInput!) {
            customerUpdate(input: $input) {
                customer {
                    id
                    taxExempt
                }
                userErrors {
                    field
                    message
                }
            }
        }`,
        {
            variables: {
                input: {
                    id: gid,
                    taxExempt: b2bTaxSettingToShopifyTaxExempt(taxSetting),
                },
            },
        },
    );
    const data = await res.json();
    if (data.errors?.length) {
        const msg = data.errors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not update customer tax settings in Shopify.");
    }
    const userErrors = data.data?.customerUpdate?.userErrors ?? [];
    if (userErrors.length > 0) {
        const msg = userErrors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not update customer tax settings in Shopify.");
    }
}

export async function applyCompanyLocationB2bSettings(
    admin: AdminGraphQL,
    companyLocationId: string,
    customData: unknown,
    options?: {
        shopifyCustomerId?: string | null;
        registration?: CompanyRegistrationShopifySync;
    },
): Promise<void> {
    const locationId = companyLocationId.trim();
    if (!locationId) return;

    const settings = readB2bCompanyAdminSettings(customData);
    const buyerExperienceConfiguration = buildBuyerExperienceConfiguration(settings);
    const registration = options?.registration;
    const locationName = registration?.companyName?.trim() || "";

    const locationRes = await admin.graphql(
        `#graphql
        mutation CompanyLocationUpdate($companyLocationId: ID!, $input: CompanyLocationUpdateInput!) {
            companyLocationUpdate(companyLocationId: $companyLocationId, input: $input) {
                companyLocation { id }
                userErrors { field message }
            }
        }`,
        {
            variables: {
                companyLocationId: locationId,
                input: {
                    ...(locationName ? { name: locationName } : {}),
                    ...(registration?.phone !== undefined
                        ? { phone: registration.phone?.trim() || null }
                        : {}),
                    buyerExperienceConfiguration: {
                        ...buyerExperienceConfiguration,
                        ...(settings.paymentTermsTemplateId
                            ? { paymentTermsTemplateId: settings.paymentTermsTemplateId }
                            : { paymentTermsTemplateId: null }),
                    },
                },
            },
        },
    );
    const locationData = await locationRes.json();
    const locationErrors = locationData.data?.companyLocationUpdate?.userErrors ?? [];
    if (locationErrors.length > 0) {
        const msg = locationErrors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not update company location checkout settings.");
    }

    const taxRes = await admin.graphql(
        `#graphql
        mutation CompanyLocationTaxSettingsUpdate(
            $companyLocationId: ID!
            $taxExempt: Boolean!
            $taxRegistrationId: String
        ) {
            companyLocationTaxSettingsUpdate(
                companyLocationId: $companyLocationId
                taxExempt: $taxExempt
                taxRegistrationId: $taxRegistrationId
            ) {
                companyLocation {
                    id
                    taxSettings {
                        taxExempt
                        taxRegistrationId
                    }
                }
                userErrors { field message }
            }
        }`,
        {
            variables: {
                companyLocationId: locationId,
                taxExempt: b2bTaxSettingToShopifyTaxExempt(settings.taxSetting),
                taxRegistrationId: settings.taxRegistrationId.trim() || null,
            },
        },
    );
    const taxData = await taxRes.json();
    if (taxData.errors?.length) {
        const msg = taxData.errors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not update company location tax settings.");
    }
    const taxErrors = taxData.data?.companyLocationTaxSettingsUpdate?.userErrors ?? [];
    if (taxErrors.length > 0) {
        const msg = taxErrors.map((e: { message?: string }) => e.message).filter(Boolean).join(", ");
        throw new Error(msg || "Could not update company location tax settings.");
    }

    if (options?.shopifyCustomerId) {
        await syncShopifyCustomerTaxExempt(admin, options.shopifyCustomerId, settings.taxSetting);
    }
}

function isEmailAlreadyTakenMessage(message: string): boolean {
    const text = message.toLowerCase();
    return text.includes("email") && (text.includes("already been taken") || text.includes("already in use"));
}

function isExternalIdTakenMessage(message: string): boolean {
    const text = message.toLowerCase();
    return (
        (text.includes("external id") || text.includes("external_id") || text.includes("externalid")) &&
        (text.includes("already been taken") || text.includes("already in use") || text.includes("has already been taken"))
    );
}

async function createShopifyCompanyRecord(
    admin: AdminGraphQL,
    payload: CompanyRegistrationPayload,
    customData: unknown | undefined,
    options?: { includeContact?: boolean; omitExternalId?: boolean },
): Promise<{
    companyGid: string;
    locationGid?: string;
    customerGid?: string;
    companyContactGid?: string;
}> {
    const companyName = payload.companyName.trim();
    if (!companyName) {
        throw new Error("Company name is required to create a Shopify B2B company.");
    }

    const noteParts: string[] = [];
    if (payload.taxId?.trim()) noteParts.push(`Tax ID: ${payload.taxId.trim()}`);
    const note = noteParts.length > 0 ? noteParts.join("\n") : undefined;

    const b2bSettings = readB2bCompanyAdminSettings(customData);
    const buyerExperienceConfiguration = buildBuyerExperienceConfiguration(b2bSettings);
    const includeContact = options?.includeContact !== false;
    const externalId =
        options?.omitExternalId === true ? "" : payload.companyId?.trim() || "";

    const input: Record<string, unknown> = {
        company: {
            name: companyName,
            ...(externalId ? { externalId } : {}),
            ...(note ? { note } : {}),
        },
        companyLocation: {
            name: companyName,
            buyerExperienceConfiguration: {
                ...buyerExperienceConfiguration,
                ...(b2bSettings.paymentTermsTemplateId
                    ? { paymentTermsTemplateId: b2bSettings.paymentTermsTemplateId }
                    : {}),
            },
        },
    };
    if (includeContact) {
        input.companyContact = {
            firstName: payload.firstName,
            lastName: payload.lastName,
            email: payload.email,
            ...(payload.phone?.trim() ? { phone: payload.phone.trim() } : {}),
        };
    }

    const res = await admin.graphql(
        `#graphql
        mutation CompanyCreate($input: CompanyCreateInput!) {
            companyCreate(input: $input) {
                company {
                    id
                    name
                    externalId
                    mainContact {
                        id
                        customer {
                            id
                        }
                    }
                    locations(first: 1) {
                        edges {
                            node {
                                id
                            }
                        }
                    }
                }
                userErrors {
                    field
                    message
                }
            }
        }`,
        { variables: { input } },
    );

    const data = await res.json();
    const result = data.data?.companyCreate as
        | {
              company?: {
                  id?: string;
                  mainContact?: { id?: string; customer?: { id?: string } };
                  locations?: { edges?: Array<{ node?: { id?: string } }> };
              };
              userErrors?: Array<{ field?: string[]; message: string }>;
          }
        | undefined;

    const userErrors = result?.userErrors ?? [];
    if (userErrors.length > 0) {
        const msg = userErrors.map((e) => e.message).filter(Boolean).join(", ");
        // Shopify Company.externalId is unique shop-wide. If this registration's Company ID
        // is already on another company, still create — omit externalId on retry.
        if (externalId && isExternalIdTakenMessage(msg) && options?.omitExternalId !== true) {
            console.warn(
                "[Approvefy] Company externalId already taken; creating without externalId:",
                externalId,
            );
            return createShopifyCompanyRecord(admin, payload, customData, {
                ...options,
                omitExternalId: true,
            });
        }
        if (isExternalIdTakenMessage(msg)) {
            throw new Error(
                "This Company ID is already used by another Shopify company. Change Company ID (or clear it) and try Approve again.",
            );
        }
        throw new Error(msg || "Could not create company in Shopify.");
    }

    const companyGid = result?.company?.id?.trim();
    if (!companyGid) {
        throw new Error("Could not create company in Shopify.");
    }

    const customerGid = result?.company?.mainContact?.customer?.id?.trim();
    const companyContactGid = result?.company?.mainContact?.id?.trim();
    const locationGid = result?.company?.locations?.edges?.[0]?.node?.id?.trim();

    if (locationGid) {
        await applyCompanyLocationB2bSettings(admin, locationGid, customData);
    }

    return {
        companyGid,
        locationGid: locationGid || undefined,
        customerGid: customerGid || undefined,
        companyContactGid: companyContactGid || undefined,
    };
}

async function assignExistingCustomerAsCompanyContact(
    admin: AdminGraphQL,
    companyGid: string,
    customerGid: string,
): Promise<{ companyContactGid?: string; customerGid?: string }> {
    const res = await admin.graphql(
        `#graphql
        mutation CompanyAssignCustomerAsContact($companyId: ID!, $customerId: ID!) {
            companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) {
                companyContact {
                    id
                    customer {
                        id
                    }
                }
                userErrors {
                    field
                    message
                }
            }
        }`,
        { variables: { companyId: companyGid, customerId: customerGid } },
    );
    const data = await res.json();
    const result = data.data?.companyAssignCustomerAsContact as
        | {
              companyContact?: { id?: string; customer?: { id?: string } };
              userErrors?: Array<{ field?: string[]; message: string }>;
          }
        | undefined;
    throwGraphqlUserErrors(
        result?.userErrors,
        "Could not assign existing customer as company contact.",
    );
    const companyContactGid = result?.companyContact?.id?.trim();
    if (companyContactGid) {
        const mainRes = await admin.graphql(
            `#graphql
            mutation CompanyAssignMainContact($companyId: ID!, $companyContactId: ID!) {
                companyAssignMainContact(companyId: $companyId, companyContactId: $companyContactId) {
                    company {
                        id
                    }
                    userErrors {
                        field
                        message
                    }
                }
            }`,
            { variables: { companyId: companyGid, companyContactId: companyContactGid } },
        );
        const mainData = await mainRes.json();
        // Main contact assignment is best-effort (contact may already be main).
        const mainErrors = mainData.data?.companyAssignMainContact?.userErrors as
            | Array<{ message?: string }>
            | undefined;
        if (mainErrors?.length) {
            console.warn(
                "[Approvefy] companyAssignMainContact:",
                mainErrors.map((e) => e.message).filter(Boolean).join(", "),
            );
        }
    }
    return {
        companyContactGid: companyContactGid || undefined,
        customerGid: result?.companyContact?.customer?.id?.trim() || customerGid,
    };
}

async function createOrLinkShopifyCompany(
    admin: AdminGraphQL,
    payload: CompanyRegistrationPayload,
    customData: unknown | undefined,
    existingCustomerGid: string | null,
): Promise<{
    companyGid: string;
    locationGid?: string;
    customerGid?: string;
    companyContactGid?: string;
}> {
    if (existingCustomerGid) {
        const existingB2b = await resolveB2bContextFromCustomer(admin, existingCustomerGid);
        if (existingB2b.companyId) {
            if (existingB2b.locationId) {
                await applyCompanyLocationB2bSettings(admin, existingB2b.locationId, customData);
            }
            return {
                companyGid: existingB2b.companyId,
                locationGid: existingB2b.locationId,
                customerGid: existingCustomerGid,
                companyContactGid: existingB2b.companyContactId,
            };
        }

        const created = await createShopifyCompanyRecord(admin, payload, customData, {
            includeContact: false,
        });
        const assigned = await assignExistingCustomerAsCompanyContact(
            admin,
            created.companyGid,
            existingCustomerGid,
        );
        return {
            companyGid: created.companyGid,
            locationGid: created.locationGid,
            customerGid: assigned.customerGid || existingCustomerGid,
            companyContactGid: assigned.companyContactGid,
        };
    }

    try {
        return await createShopifyCompanyRecord(admin, payload, customData, { includeContact: true });
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!isEmailAlreadyTakenMessage(msg)) throw err;

        const existingByEmail = await resolveShopifyCustomerIdForRegistration(admin, {
            email: payload.email,
        });
        if (!existingByEmail) throw err;

        return createOrLinkShopifyCompany(admin, payload, customData, existingByEmail);
    }
}

export async function createShopifyCompany(
    admin: AdminGraphQL,
    payload: CompanyRegistrationPayload,
    customData?: unknown,
    options?: { existingCustomerGid?: string | null },
): Promise<{
    companyGid: string;
    locationGid?: string;
    customerGid?: string;
    companyContactGid?: string;
}> {
    return createOrLinkShopifyCompany(
        admin,
        payload,
        customData,
        options?.existingCustomerGid?.trim() || null,
    );
}

export async function approveCompanyRegistration(
    admin: AdminGraphQL,
    registrationId: string,
    reg: {
        firstName: string;
        lastName: string;
        email: string;
        phone: string | null;
        company: string | null;
        customData: unknown;
        shop?: string;
        customerId?: string | null;
    },
    tagsToApply: string[],
    opts?: { shopDomain?: string; accessToken?: string },
): Promise<{
    companyGid: string;
    locationGid?: string;
    customerGid?: string;
    companyContactGid?: string;
}> {
    const payload = buildCompanyRegistrationPayload(reg);
    const existingCustomerGid = await resolveShopifyCustomerIdForRegistration(admin, {
        customerId: reg.customerId,
        email: payload.email,
    });
    const { customerGid, companyGid, locationGid, companyContactGid } = await createShopifyCompany(
        admin,
        payload,
        reg.customData,
        { existingCustomerGid },
    );

    // Override existing company profile with latest registration values.
    if (companyGid) {
        const profileCustomData =
            reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
                ? { ...(reg.customData as Record<string, unknown>) }
                : {};
        writeB2bCompanyAdminSettings(profileCustomData, {
            shopifyCompanyId: companyGid,
            shopifyCompanyLocationId: locationGid ?? "",
            shopifyCompanyContactId: companyContactGid ?? "",
        });
        try {
            await syncCompanyProfileToShopify(admin, profileCustomData, {
                companyName: payload.companyName,
                companyExternalId: payload.companyId,
                firstName: payload.firstName,
                lastName: payload.lastName,
                phone: payload.phone,
            });
        } catch (profileErr) {
            console.warn("[Approvefy] Company approve: profile override warning:", profileErr);
        }
    }

    if (customerGid && tagsToApply.length > 0) {
        await addCustomerTagsToShopifyCustomer(admin, customerGid, tagsToApply);
    }
    if (customerGid) {
        const customDataObject =
            reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
                ? (reg.customData as Record<string, unknown>)
                : {};
        const shop = opts?.shopDomain || reg.shop || "";
        if (shop) {
            const profileSync = await updateShopifyCustomer(admin, shop, customerGid, {
                firstName: reg.firstName,
                lastName: reg.lastName,
                phone: reg.phone,
                note: null,
                company: reg.company,
                customData: customDataObject,
            });
            if (profileSync.error) {
                console.warn(
                    "[Approvefy] Company approve: customer profile sync warning:",
                    profileSync.error,
                );
            }
        }

        const marketingOptIns = getMarketingOptIns(reg.customData);
        await applyMarketingConsentToShopifyCustomer(
            admin,
            customerGid,
            marketingOptIns,
            Boolean((reg.phone || "").trim()),
            {
                shopDomain: opts?.shopDomain || reg.shop,
                accessToken: opts?.accessToken,
            },
        );
    }

    const customDataObject =
        reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
            ? { ...(reg.customData as Record<string, unknown>) }
            : {};
    writeB2bCompanyAdminSettings(customDataObject, {
        shopifyCompanyId: companyGid,
        shopifyCompanyLocationId: locationGid ?? "",
        shopifyCompanyContactId: companyContactGid ?? "",
    });

    await prisma.registration.update({
        where: { id: registrationId },
        data: {
            customerId: customerGid ?? null,
            status: "approved",
            passwordHash: null,
            reviewedAt: new Date(),
            customData: customDataObject as never,
        },
    });

    // Additive Company Tax Information sync (location address + company metafields).
    // taxRegistrationId continues via applyCompanyLocationB2bSettings / existing taxId path.
    if (companyGid || locationGid) {
        try {
            const shop = opts?.shopDomain || reg.shop || "";
            const formFields = shop
                ? await getRegistrationFormFieldsForRegistration(shop, customDataObject, admin)
                : [];
            await syncCompanyTaxInformationToShopify(admin, {
                companyId: companyGid,
                companyLocationId: locationGid,
                customData: customDataObject,
                formFields,
            });
        } catch (ctiErr) {
            console.warn("[Approvefy] Company tax information sync warning:", ctiErr);
        }
    }

    if (companyContactGid && locationGid && companyGid) {
        try {
            await ensureCompanyContactOrderingRole(admin, {
                companyContactId: companyContactGid,
                companyLocationId: locationGid,
                companyId: companyGid,
            });
        } catch (roleErr) {
            console.warn("[Approvefy] Company approve: ordering role assignment warning:", roleErr);
            throw roleErr instanceof Error
                ? roleErr
                : new Error("Could not approve company ordering in Shopify.");
        }
    }

    return { companyGid, locationGid, customerGid, companyContactGid };
}

async function resolveCompanyLocationId(
    admin: AdminGraphQL,
    companyId: string,
): Promise<string | null> {
    const gid = companyId.trim();
    if (!gid) return null;

    const res = await admin.graphql(
        `#graphql
        query CompanyPrimaryLocation($id: ID!) {
            company(id: $id) {
                locations(first: 1) {
                    edges {
                        node {
                            id
                        }
                    }
                }
            }
        }`,
        { variables: { id: gid } },
    );
    const data = await res.json();
    return data.data?.company?.locations?.edges?.[0]?.node?.id?.trim() || null;
}

export async function ensureCompanyLocationIdOnCustomData(
    admin: AdminGraphQL,
    customData: Record<string, unknown>,
    options?: { shopifyCustomerId?: string | null },
): Promise<void> {
    const settings = readB2bCompanyAdminSettings(customData);

    if (options?.shopifyCustomerId) {
        const resolved = await resolveB2bContextFromCustomer(admin, options.shopifyCustomerId);
        const patch: {
            shopifyCompanyId?: string;
            shopifyCompanyLocationId?: string;
            shopifyCompanyContactId?: string;
        } = {};
        if (resolved.companyId && !settings.shopifyCompanyId) {
            patch.shopifyCompanyId = resolved.companyId;
        }
        if (resolved.locationId && !settings.shopifyCompanyLocationId) {
            patch.shopifyCompanyLocationId = resolved.locationId;
        }
        if (resolved.companyContactId && !settings.shopifyCompanyContactId) {
            patch.shopifyCompanyContactId = resolved.companyContactId;
        }
        if (Object.keys(patch).length > 0) {
            writeB2bCompanyAdminSettings(customData, patch);
        }
    }

    const updated = readB2bCompanyAdminSettings(customData);
    if (!updated.shopifyCompanyLocationId && updated.shopifyCompanyId) {
        const resolvedLocationId = await resolveCompanyLocationId(admin, updated.shopifyCompanyId);
        if (resolvedLocationId) {
            writeB2bCompanyAdminSettings(customData, {
                shopifyCompanyLocationId: resolvedLocationId,
            });
        }
    }
}

export async function syncCompanyB2bSettingsForRegistration(
    admin: AdminGraphQL,
    customData: unknown,
    options?: {
        shopifyCustomerId?: string | null;
        registration?: CompanyRegistrationShopifySync;
    },
): Promise<void> {
    const customDataObject =
        customData && typeof customData === "object" && !Array.isArray(customData)
            ? (customData as Record<string, unknown>)
            : {};

    await ensureCompanyLocationIdOnCustomData(admin, customDataObject, options);

    const settings = readB2bCompanyAdminSettings(customDataObject);
    if (!settings.shopifyCompanyLocationId) {
        throw new Error(
            "Could not find the Shopify company location for this customer. Approve the customer again or check B2B company setup in Shopify Admin.",
        );
    }

    if (options?.registration) {
        await syncCompanyProfileToShopify(admin, customDataObject, options.registration);
    }

    await applyCompanyLocationB2bSettings(
        admin,
        settings.shopifyCompanyLocationId,
        customDataObject,
        options,
    );

    if (
        settings.shopifyCompanyContactId &&
        settings.shopifyCompanyLocationId &&
        settings.shopifyCompanyId
    ) {
        await ensureCompanyContactOrderingRole(admin, {
            companyContactId: settings.shopifyCompanyContactId,
            companyLocationId: settings.shopifyCompanyLocationId,
            companyId: settings.shopifyCompanyId,
        });
    }
}
