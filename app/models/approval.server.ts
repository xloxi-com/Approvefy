/**
 * Approvefy Model
 * Handles all GraphQL operations + database persistence for B2B customer approval workflow.
 */

import { ApiVersion } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { decryptSecretCompat } from "../lib/crypto.server";
import { sanitizeErrorForLog } from "../lib/security.server";
import { invalidateAnalyticsCache } from "./registration-analytics.server";
import { deleteSupabaseFilesFromCustomData } from "../lib/supabase.server";
import { formatNoteForShopify, isFileUploadValue, shouldOmitFromShopifyCustomerNote } from "../lib/format-note";
import {
  buildCustomDataLabels,
  buildNoteEligibleApiKeys,
  getRegistrationFormFieldsForNote,
  SHOPIFY_NATIVE_CUSTOM_DATA_KEYS,
  type FormFieldForLabels,
} from "../lib/form-config-labels.server";
import { normalizeRegistrationPhone } from "../lib/registration-phone";
import {
  parseCustomerApprovalSettings,
  readApprovalModeFromParsedSettings,
} from "../lib/customer-approval-settings.server";
import { CACHE_TTL, getCache, setCache, shopKey, invalidateCache } from "../lib/cache.server";
import { getCachedAppSettings } from "../lib/cached-settings.server";
import { getMerchantPlanForShop } from "../lib/merchant-plan.server";
import {
  extractFormCustomerTagsFromCustomData,
  extractFormTypeFromCustomData,
  FORM_TYPE_CUSTOM_DATA_KEY,
  mergeUniqueCustomerTags,
} from "../lib/form-customer-tags";
import { resolveCountryCode } from "../lib/country-code";
import {
  getMarketingOptIns,
  WHATSAPP_MARKETING_TAG,
  type MarketingOptIns,
} from "../lib/marketing-consent";
import { readB2bCompanyAdminSettings } from "../lib/b2b-company-admin-settings";

/** Must match Admin REST path version; keep aligned with `shopify.server` ApiVersion. */
const ADMIN_REST_API_VERSION = ApiVersion.October25;

/**
 * Customers list used to call Shopify reconcile on every load for auto-approval shops,
 * which overloads the backend + Admin API. Only one reconcile burst per shop per window.
 * Pass `?sync=1` on the customers URL to bypass (see loader).
 */
const AUTO_APPROVAL_LIST_RECONCILE_COOLDOWN_MS = 90_000;
const autoApprovalListReconcileLastAt = new Map<string, number>();

export function shouldRunAutoApprovalListReconcile(
  shop: string,
  opts?: { force?: boolean }
): boolean {
  if (opts?.force) return true;
  const key = (shop || "").trim().toLowerCase();
  if (!key) return false;
  const now = Date.now();
  const last = autoApprovalListReconcileLastAt.get(key);
  if (last != null && now - last < AUTO_APPROVAL_LIST_RECONCILE_COOLDOWN_MS) {
    return false;
  }
  autoApprovalListReconcileLastAt.set(key, now);
  return true;
}
  
/**
 * App proxy registration uses GraphQL `admin` but often omits `session.accessToken`.
 * Admin REST customer endpoints require the shop's stored session token (offline preferred).
 *
 * Cached in-memory for a short window — every storefront registration submit, every customers-list
 * reconcile pass and every auto-approval call hits this. The token only changes on (re)install.
 *
 * Cache size is capped (insertion-order eviction) so multi-shop instances do not leak.
 */
const ACCESS_TOKEN_CACHE_TTL_MS = 60_000;
const ACCESS_TOKEN_CACHE_MAX = 200;
const accessTokenCache = new Map<string, { token: string; at: number }>();

function setBoundedCacheEntry<V>(map: Map<string, V>, key: string, value: V, max: number): void {
  map.set(key, value);
  if (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest != null) map.delete(oldest);
  }
}

export async function getOfflineAccessTokenForShop(shop: string): Promise<string | null> {
    const normalized = (shop || "").trim();
    if (!normalized) return null;
    const cacheKey = normalized.toLowerCase();
    const cached = accessTokenCache.get(cacheKey);
    if (cached && Date.now() - cached.at < ACCESS_TOKEN_CACHE_TTL_MS) {
        return cached.token;
    }
    try {
        let row = await prisma.session.findFirst({
            where: { shop: normalized, isOnline: false },
            select: { accessToken: true },
            orderBy: { expires: "desc" },
        });
        if (!row?.accessToken) {
            row = await prisma.session.findFirst({
                where: { shop: normalized },
                select: { accessToken: true },
                orderBy: { expires: "desc" },
            });
        }
        const token = row?.accessToken?.trim() || "";
        if (token) {
            setBoundedCacheEntry(accessTokenCache, cacheKey, { token, at: Date.now() }, ACCESS_TOKEN_CACHE_MAX);
            return token;
        }
        return null;
    } catch (e) {
        console.warn("getOfflineAccessTokenForShop failed:", e);
        return null;
    }
}

async function getCustomDataLabelsForShop(shop: string | null | undefined): Promise<Record<string, string>> {
  if (!shop) return {};
  try {
    // Single query w/ composite ordering covers "default form, else oldest" without two round-trips.
    const config = (await prisma.formConfig.findFirst({
      where: { shop },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { fields: true },
    } as never)) as { fields?: unknown } | null;
    const fields = config?.fields;
    if (!fields || !Array.isArray(fields)) return {};
    return buildCustomDataLabels(fields as unknown as FormFieldForLabels[]);
  } catch {
    return {};
  }
}

/** Build note text for Shopify customer: custom/dropdown fields only (not native Shopify profile fields). */
/** Keys that are not native Shopify *customer* fields — always put them in Notes. */
const NOTE_ALWAYS_INCLUDE_KEYS = new Set(["taxId", "tax_id", "companyId", "company_id"]);

async function getNoteForShopifyCustomer(
  reg: {
    note: string | null;
    company: string | null;
    customData: unknown;
    shop?: string;
  },
  shop?: string | null,
  labelMap?: Record<string, string> | null
): Promise<string | undefined> {
  const obj: Record<string, unknown> = {};

  const cd =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};

  const shopKey = shop ?? reg.shop ?? null;
  const formFields = shopKey ? await getRegistrationFormFieldsForNote(shopKey, cd) : [];
  const noteEligibleKeys =
    formFields.length > 0 ? buildNoteEligibleApiKeys(formFields) : null;

  for (const [rawKey, value] of Object.entries(cd)) {
    if (value == null || value === "") continue;
    const key = String(rawKey);
    const lower = key.toLowerCase();
    if (shouldOmitFromShopifyCustomerNote(key)) continue;
    if (isFileUploadValue(value)) continue;
    if (lower.includes("file") && lower.includes("upload")) continue;

    const alwaysInclude = NOTE_ALWAYS_INCLUDE_KEYS.has(key) || NOTE_ALWAYS_INCLUDE_KEYS.has(lower);
    if (!alwaysInclude) {
      if (noteEligibleKeys) {
        if (!noteEligibleKeys.has(key)) continue;
      } else if (SHOPIFY_NATIVE_CUSTOM_DATA_KEYS.has(key) || SHOPIFY_NATIVE_CUSTOM_DATA_KEYS.has(lower)) {
        continue;
      } else if (!key.startsWith("custom_")) {
        continue;
      }
    }

    obj[key] = value;
  }

  if (Object.keys(obj).length === 0) {
    return "";
  }

  const labels =
    labelMap ??
    (formFields.length > 0
      ? buildCustomDataLabels(formFields)
      : await getCustomDataLabelsForShop(shopKey));
  const labelled: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value == null || value === "") continue;
    const fallbackLabel =
      key === "taxId" || key === "tax_id"
        ? "Tax ID"
        : key === "companyId" || key === "company_id"
          ? "Company ID"
          : key;
    const label = labels[key] || fallbackLabel;
    if (shouldOmitFromShopifyCustomerNote(label)) continue;
    labelled[label] = value;
  }

  if (Object.keys(labelled).length === 0) return "";

  return formatNoteForShopify(JSON.stringify(labelled));
}

function readRegistrationCustomDataString(
  cd: Record<string, unknown>,
  keys: string[],
): string {
  for (const key of keys) {
    const value = cd[key];
    if (value == null) continue;
    const trimmed = String(value).trim();
    if (trimmed) return trimmed;
  }
  return "";
}

type RegistrationAddressFields = {
  address1: string;
  city: string;
  province: string;
  zip: string;
  country: string;
  company: string;
  phone: string;
  first_name: string;
  last_name: string;
};

function extractRegistrationAddressFields(reg: {
  firstName: string;
  lastName: string;
  phone: string | null;
  company: string | null;
  customData: unknown;
}): RegistrationAddressFields | null {
  const cd =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};
  const address1 = readRegistrationCustomDataString(cd, ["address", "address1"]);
  const city = readRegistrationCustomDataString(cd, ["city"]);
  const province = readRegistrationCustomDataString(cd, ["state", "province", "region"]);
  const zip = readRegistrationCustomDataString(cd, ["zipCode", "zip_code", "zip", "postalCode", "postal_code"]);
  const country = readRegistrationCustomDataString(cd, ["country"]);
  const company = (reg.company?.trim() || readRegistrationCustomDataString(cd, ["company"])) || "";
  const phone = reg.phone?.trim() || readRegistrationCustomDataString(cd, ["phone"]) || "";
  const hasStreetOrLocation = Boolean(address1 || city || province || zip || country);
  const hasAny = hasStreetOrLocation || company || phone;
  if (!hasAny) return null;
  return {
    address1,
    city,
    province,
    zip,
    country,
    company,
    phone,
    first_name: reg.firstName,
    last_name: reg.lastName,
  };
}

function buildMailingAddressInputFromRegistrationFields(
  fields: RegistrationAddressFields,
): Record<string, string> {
  const countryCode = resolveCountryCode(fields.country);
  const province = fields.province.trim();
  const addressInput: Record<string, string> = {
    firstName: fields.first_name,
    lastName: fields.last_name,
    ...(fields.address1 && { address1: fields.address1 }),
    ...(fields.city && { city: fields.city }),
    ...(fields.zip && { zip: fields.zip }),
    ...(countryCode && { countryCode }),
    ...(fields.company && { company: fields.company }),
    ...(fields.phone && { phone: fields.phone }),
  };
  if (province) {
    if (province.length <= 3 && /^[A-Za-z0-9]+$/.test(province)) {
      addressInput.provinceCode = province.toUpperCase();
    } else {
      addressInput.province = province;
    }
  }
  return addressInput;
}

function buildAddressSyncVariants(addressInput: Record<string, string>): Record<string, string>[] {
  const hasStreetData = Boolean(
    addressInput.address1 || addressInput.city || addressInput.zip || addressInput.province || addressInput.provinceCode,
  );
  const variants: Record<string, string>[] = [addressInput];

  if (addressInput.province || addressInput.provinceCode) {
    const withoutProvince = { ...addressInput };
    delete withoutProvince.province;
    delete withoutProvince.provinceCode;
    variants.push(withoutProvince);
  }

  if (addressInput.provinceCode && addressInput.province) {
    const codeOnly = { ...addressInput };
    delete codeOnly.province;
    variants.push(codeOnly);
  }

  if (addressInput.province && !addressInput.provinceCode) {
    const nameOnly = { ...addressInput };
    delete nameOnly.provinceCode;
    variants.push(nameOnly);
  }

  if (!hasStreetData) {
    const minimal: Record<string, string> = {
      firstName: addressInput.firstName,
      lastName: addressInput.lastName,
    };
    if (addressInput.company) minimal.company = addressInput.company;
    if (addressInput.phone) minimal.phone = addressInput.phone;
    if (addressInput.countryCode) minimal.countryCode = addressInput.countryCode;
    if (Object.keys(minimal).length > 2) variants.push(minimal);
  }

  const seen = new Set<string>();
  return variants.filter((variant) => {
    const key = JSON.stringify(variant);
    if (seen.has(key)) return false;
    seen.add(key);
    return Object.keys(variant).length > 0;
  });
}

/** Build default address for Shopify from registration (phone, company, address fields from customData) */
function getDefaultAddressFromRegistration(reg: {
  firstName: string;
  lastName: string;
  phone: string | null;
  company: string | null;
  customData: unknown;
}): { address1?: string; city?: string; province?: string; zip?: string; country?: string; company?: string; phone?: string; first_name: string; last_name: string } | null {
  const fields = extractRegistrationAddressFields(reg);
  if (!fields) return null;
  return {
    ...(fields.address1 && { address1: fields.address1 }),
    ...(fields.city && { city: fields.city }),
    ...(fields.province && { province: fields.province }),
    ...(fields.zip && { zip: fields.zip }),
    ...(fields.country && { country: fields.country }),
    ...(fields.company && { company: fields.company }),
    ...(fields.phone && { phone: fields.phone }),
    first_name: fields.first_name,
    last_name: fields.last_name,
  };
}

function marketingTagsToAdd(optIns: MarketingOptIns): string[] {
  // Keep tag as a secondary signal; native WhatsApp consent is applied separately when API supports it.
  return optIns.whatsapp ? [WHATSAPP_MARKETING_TAG] : [];
}

function customerNumericIdFromGid(customerGid: string): string | null {
  const digits = customerGid.replace(/\D/g, "");
  return digits || null;
}

async function shopifyAdminGraphqlAtVersion(
  shopDomain: string,
  accessToken: string,
  apiVersion: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const shop = shopDomain.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const res = await fetch(`https://${shop}/admin/api/${apiVersion}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await res.json()) as Record<string, unknown>;
}

type MarketingConsentState = "SUBSCRIBED" | "UNSUBSCRIBED";

function marketingStateForOptIn(optedIn: boolean): MarketingConsentState {
  return optedIn ? "SUBSCRIBED" : "UNSUBSCRIBED";
}

async function applyEmailMarketingConsentRest(
  shopDomain: string,
  accessToken: string,
  customerGid: string,
  optedIn: boolean,
): Promise<boolean> {
  const numericId = customerNumericIdFromGid(customerGid);
  if (!numericId) return false;
  const shop = shopDomain.replace(/^https?:\/\//, "").replace(/\/$/, "");
  try {
    const res = await fetch(
      `https://${shop}/admin/api/${ADMIN_REST_API_VERSION}/customers/${numericId}.json`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": accessToken,
        },
        body: JSON.stringify({
          customer: {
            id: Number(numericId),
            email_marketing_consent: {
              state: optedIn ? "subscribed" : "unsubscribed",
              opt_in_level: "single_opt_in",
            },
          },
        }),
      },
    );
    if (!res.ok) {
      const body = await res.text();
      console.warn("[Approvefy] email marketing consent REST failed:", res.status, body);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[Approvefy] email marketing consent REST error:", e);
    return false;
  }
}

/**
 * Sync email / SMS / WhatsApp marketing consent on a Shopify customer (best-effort).
 * Checked channels → SUBSCRIBED; unchecked → UNSUBSCRIBED (so admin Save edits stay in sync).
 */
export async function applyMarketingConsentToShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string,
  optIns: MarketingOptIns,
  hasPhone: boolean,
  opts?: { shopDomain?: string; accessToken?: string },
): Promise<void> {
  const id = (customerGid || "").trim();
  if (!id.startsWith("gid://shopify/Customer/")) return;

  const shopDomain = (opts?.shopDomain || "").trim();
  let accessToken = (opts?.accessToken || "").trim();
  if (!accessToken && shopDomain) {
    accessToken = (await getOfflineAccessTokenForShop(shopDomain)) || "";
  }

  const emailState = marketingStateForOptIn(optIns.email);
  let emailOk = false;
  try {
    // Omit consentUpdatedAt — Shopify sets it; a skewed timestamp fails the update.
    const res = await admin.graphql(
      `#graphql
      mutation CustomerEmailMarketingConsentUpdate($input: CustomerEmailMarketingConsentUpdateInput!) {
        customerEmailMarketingConsentUpdate(input: $input) {
          customer { id emailMarketingConsent { marketingState } }
          userErrors { field message code }
        }
      }`,
      {
        variables: {
          input: {
            customerId: id,
            emailMarketingConsent: {
              marketingState: emailState,
              marketingOptInLevel: "SINGLE_OPT_IN",
            },
          },
        },
      },
    );
    const data = await res.json();
    const payload = data?.data?.customerEmailMarketingConsentUpdate;
    const errors = payload?.userErrors;
    const topErrors = data?.errors;
    if (errors?.length) {
      console.warn("[Approvefy] email marketing consent update errors:", errors);
    } else if (topErrors?.length) {
      console.warn("[Approvefy] email marketing consent GraphQL errors:", topErrors);
    } else if (payload != null) {
      emailOk = true;
    }
  } catch (e) {
    console.warn("[Approvefy] email marketing consent update failed:", e);
  }
  if (!emailOk && shopDomain && accessToken) {
    emailOk = await applyEmailMarketingConsentRest(shopDomain, accessToken, id, optIns.email);
  }
  if (!emailOk) {
    console.warn("[Approvefy] email marketing consent was not applied for", id);
  }

  if (hasPhone) {
    const smsState = marketingStateForOptIn(optIns.sms);
    try {
      const res = await admin.graphql(
        `#graphql
        mutation CustomerSmsMarketingConsentUpdate($input: CustomerSmsMarketingConsentUpdateInput!) {
          customerSmsMarketingConsentUpdate(input: $input) {
            customer { id smsMarketingConsent { marketingState } }
            userErrors { field message code }
          }
        }`,
        {
          variables: {
            input: {
              customerId: id,
              smsMarketingConsent: {
                marketingState: smsState,
                marketingOptInLevel: "SINGLE_OPT_IN",
              },
            },
          },
        },
      );
      const data = await res.json();
      const errors = data?.data?.customerSmsMarketingConsentUpdate?.userErrors;
      const topErrors = data?.errors;
      if (errors?.length) {
        console.warn("[Approvefy] SMS marketing consent update errors:", errors);
      }
      if (topErrors?.length) {
        console.warn("[Approvefy] SMS marketing consent GraphQL errors:", topErrors);
      }
    } catch (e) {
      console.warn("[Approvefy] SMS marketing consent update failed:", e);
    }
  } else if (optIns.sms) {
    console.warn("[Approvefy] SMS marketing opt-in skipped — customer has no phone number.");
  }

  if (hasPhone) {
    const whatsappState = marketingStateForOptIn(optIns.whatsapp);
    let whatsappOk = false;
    const whatsappMutation = `#graphql
      mutation CustomerWhatsAppMarketingConsentUpdate($input: CustomerWhatsAppMarketingConsentUpdateInput!) {
        customerWhatsAppMarketingConsentUpdate(input: $input) {
          userErrors { field message code }
        }
      }`;

    const tryWhatsApp = async (
      run: () => Promise<Record<string, unknown>>,
    ): Promise<boolean> => {
      try {
        const data = await run();
        const payload = (data?.data as Record<string, unknown> | undefined)
          ?.customerWhatsAppMarketingConsentUpdate as
          | { userErrors?: Array<{ message?: string }> }
          | undefined;
        const errors = payload?.userErrors;
        const topErrors = data?.errors as Array<{ message?: string }> | undefined;
        if (errors?.length) {
          console.warn("[Approvefy] WhatsApp marketing consent update errors:", errors);
          return false;
        }
        if (topErrors?.length) {
          console.warn("[Approvefy] WhatsApp marketing consent GraphQL errors:", topErrors);
          return false;
        }
        return payload != null;
      } catch (e) {
        console.warn("[Approvefy] WhatsApp marketing consent update failed:", e);
        return false;
      }
    };

    const consentInputVariants: Record<string, string>[] = [
      { state: whatsappState, optInLevel: "SINGLE_OPT_IN" },
      { marketingState: whatsappState, marketingOptInLevel: "SINGLE_OPT_IN" },
      { state: whatsappState },
    ];

    if (shopDomain && accessToken) {
      for (const version of ["2026-07", "2026-04", "unstable", ADMIN_REST_API_VERSION]) {
        for (const consent of consentInputVariants) {
          whatsappOk = await tryWhatsApp(() =>
            shopifyAdminGraphqlAtVersion(shopDomain, accessToken, version, whatsappMutation, {
              input: { customerId: id, whatsAppMarketingConsent: consent },
            }),
          );
          if (whatsappOk) break;
        }
        if (whatsappOk) break;
      }
    }

    if (!whatsappOk) {
      for (const consent of consentInputVariants) {
        whatsappOk = await tryWhatsApp(async () => {
          const res = await admin.graphql(whatsappMutation, {
            variables: { input: { customerId: id, whatsAppMarketingConsent: consent } },
          });
          return (await res.json()) as Record<string, unknown>;
        });
        if (whatsappOk) break;
      }
    }

    if (!whatsappOk) {
      console.warn("[Approvefy] WhatsApp marketing consent was not applied for", id);
    }
  } else if (optIns.whatsapp) {
    console.warn("[Approvefy] WhatsApp marketing opt-in skipped — customer has no phone number.");
  }

  await mutateCustomerTags(
    admin,
    id,
    optIns.whatsapp ? [] : [WHATSAPP_MARKETING_TAG],
    optIns.whatsapp ? [WHATSAPP_MARKETING_TAG] : [],
  );
}

interface AdminGraphQL {
  graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
}

/** One HTTP round-trip for remove-then-add tag updates (Shopify executes mutations in order). */
async function mutateCustomerTags(
  admin: AdminGraphQL,
  customerGid: string,
  tagsToRemove: string[],
  tagsToAdd: string[],
): Promise<void> {
  const id = (customerGid || "").trim();
  if (!id.startsWith("gid://shopify/Customer/")) return;
  if (tagsToRemove.length === 0 && tagsToAdd.length === 0) return;
  try {
    const res = await admin.graphql(
      `#graphql
      mutation CustomerTagsBatch($id: ID!, $remove: [String!]!, $add: [String!]!) {
        tagsRemove(id: $id, tags: $remove) {
          userErrors { field message }
        }
        tagsAdd(id: $id, tags: $add) {
          userErrors { field message }
        }
      }`,
      { variables: { id, remove: tagsToRemove, add: tagsToAdd } },
    );
    const data = await res.json();
    const removeErrs = data.data?.tagsRemove?.userErrors as Array<{ message?: string }> | undefined;
    const addErrs = data.data?.tagsAdd?.userErrors as Array<{ message?: string }> | undefined;
    if (removeErrs?.length) console.warn("tagsRemove userErrors:", removeErrs);
    if (addErrs?.length) console.warn("tagsAdd userErrors:", addErrs);
  } catch (e) {
    console.warn("mutateCustomerTags:", e);
  }
}

/** Get the tag to assign when a customer is approved (from AppSettings or default). Returns single string for backward compatibility. */
export async function getApprovedTag(shop: string): Promise<string> {
  const tags = await getApprovedTags(shop);
  return tags.length > 0 ? tags[0] : "status:approved";
}

/** Get all tags to assign when a customer is approved. Supports multiple tags separated by commas (e.g. "wholesale, VIP customer, 2025"). */
export async function getApprovedTags(shop: string): Promise<string[]> {
  const cacheKey = shopKey(shop, "approvedTags");
  if (shop) {
    const cached = getCache<string[]>(cacheKey);
    if (cached) return cached;
  }
  try {
    const settings = await getCachedAppSettings(shop);
    const cas = settings?.customerApprovalSettings;
    if (cas && typeof cas === "object" && !Array.isArray(cas)) {
      const tag = (cas as Record<string, unknown>).approvedTag;
      if (typeof tag === "string" && tag.trim()) {
        const tags = tag.split(",").map((t) => t.trim()).filter(Boolean);
        if (shop) setCache(cacheKey, tags, CACHE_TTL.approvedTags);
        return tags;
      }
    }
  } catch {
    // ignore
  }
  const fallback = ["status:approved"];
  if (shop) setCache(cacheKey, fallback, CACHE_TTL.approvedTags);
  return fallback;
}

/**
 * Whether the Shopify customer currently has at least one configured “approved” tag.
 * Used when DB still says approved but tags may have been removed in Shopify Admin.
 * @returns false if customer exists but has none of the tags; true if at least one matches; null on query error.
 */
export async function shopifyCustomerHasAnyConfiguredApprovalTag(
  admin: AdminGraphQL,
  customerGid: string,
  shop: string
): Promise<boolean | null> {
  const cid = (customerGid || "").trim();
  if (!cid.startsWith("gid://shopify/Customer/")) return false;
  try {
    const approvedTagList = await getApprovedTags(shop);
    const tagsToApply = approvedTagList.length > 0 ? approvedTagList : ["status:approved"];
    const toMatch = tagsToApply.map((t) => t.trim().toLowerCase()).filter(Boolean);

    const res = await admin.graphql(
      `#graphql
      query ($id: ID!) {
        customer(id: $id) {
          id
          tags
        }
      }`,
      { variables: { id: cid } }
    );
    const data = await res.json();
    const cust = data.data?.customer as { id?: string; tags?: string[] | string } | undefined;
    if (!cust?.id) return false;

    const rawTags = cust.tags;
    const shopifyTags: string[] = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t).trim().toLowerCase())
      : typeof rawTags === "string"
        ? rawTags
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
        : [];

    return toMatch.some((t) => shopifyTags.includes(t));
  } catch (e) {
    console.warn("shopifyCustomerHasAnyConfiguredApprovalTag:", e);
    return null;
  }
}

/**
 * Resolve Shopify customer GID for storefront registration (link + tags).
 * Prefers exact email matches; if several share the same email, uses the first.
 * If search returns a single row, uses it when the API did not return separate emails.
 */
export async function findShopifyCustomerGidByEmailIfUnique(
  admin: AdminGraphQL,
  email: string
): Promise<string | null> {
  const q = email.trim();
  if (!q) return null;
  try {
    // Single Admin search query is sufficient for the vast majority of emails.
    // Fall back to the quoted variant only when the plain query yielded nothing
    // and the email contains characters that need escaping (rare).
    const runQuery = async (
      query: string
    ): Promise<Array<{ id: string; email?: string | null }>> => {
      const res = await admin.graphql(
        `#graphql
        query ($query: String!) {
          customers(first: 25, query: $query) {
            edges { node { id email } }
          }
        }`,
        { variables: { query } }
      );
      const data = await res.json();
      const edges: Array<{ node: { id: string; email?: string | null } }> =
        data.data?.customers?.edges ?? [];
      return edges.map((e) => e.node).filter((n) => !!n?.id);
    };

    const lower = q.toLowerCase();
    const pickMatch = (nodes: Array<{ id: string; email?: string | null }>): string | null => {
      if (nodes.length === 0) return null;
      const exact = nodes.filter((n) => (n.email || "").trim().toLowerCase() === lower);
      if (exact.length > 0) return exact[0].id;
      return nodes.length === 1 ? nodes[0].id : null;
    };

    const primary = await runQuery(`email:${q}`);
    const primaryHit = pickMatch(primary);
    if (primaryHit) return primaryHit;

    const needsEscape = primary.length === 0 && /["\\]/.test(q);
    if (needsEscape) {
      const escaped = q.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const secondary = await runQuery(`email:"${escaped}"`);
      return pickMatch(secondary);
    }
    return null;
  } catch {
    return null;
  }
}

/** After registration submit: mark Shopify customer as pending review (same as customers_create webhook). */
export async function addPendingStatusTagToShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string
): Promise<void> {
  const id = (customerGid || "").trim();
  if (!id.startsWith("gid://shopify/Customer/")) return;
  try {
    const res = await admin.graphql(
      `#graphql
      mutation tagsAdd($id: ID!, $tags: [String!]!) {
        tagsAdd(id: $id, tags: $tags) {
          userErrors { field message }
        }
      }`,
      { variables: { id, tags: ["status:pending"] } }
    );
    const data = await res.json();
    const errs = data.data?.tagsAdd?.userErrors as Array<{ message?: string }> | undefined;
    if (errs?.length) {
      console.warn("tagsAdd status:pending userErrors:", errs);
    }
  } catch (e) {
    console.warn("addPendingStatusTagToShopifyCustomer:", e);
  }
}

/** Apply arbitrary Shopify customer tags (e.g. per-form tags on registration submit). */
export async function addCustomerTagsToShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string,
  tags: string[],
): Promise<void> {
  const id = (customerGid || "").trim();
  const toAdd = (tags || []).map((t) => String(t).trim()).filter(Boolean);
  if (!id.startsWith("gid://shopify/Customer/") || toAdd.length === 0) return;
  try {
    const res = await admin.graphql(
      `#graphql
      mutation tagsAdd($id: ID!, $tags: [String!]!) {
        tagsAdd(id: $id, tags: $tags) {
          userErrors { field message }
        }
      }`,
      { variables: { id, tags: toAdd } },
    );
    const data = await res.json();
    const errs = data.data?.tagsAdd?.userErrors as Array<{ message?: string }> | undefined;
    if (errs?.length) {
      console.warn("tagsAdd form customer tags userErrors:", errs);
    }
  } catch (e) {
    console.warn("addCustomerTagsToShopifyCustomer:", e);
  }
}

/** Remove pending/denied tags, add approval tags, persist registration (existing Shopify customer — no duplicate create). */
async function tagOnlyApproveLinkedRegistration(
  admin: AdminGraphQL,
  customerGid: string,
  registrationId: string,
  tagsToApply: string[]
): Promise<void> {
  await mutateCustomerTags(admin, customerGid, ["status:pending", "status:denied"], tagsToApply);
  await prisma.registration.update({
    where: { id: registrationId },
    data: {
      status: "approved",
      reviewedAt: new Date(),
      passwordHash: null,
      customerId: customerGid,
    },
  });
}

/** Turn Shopify REST/GraphQL customer errors into a short, user-friendly message */
function formatShopifyCustomerError(errors: unknown): string {
  if (errors == null) return "Customer could not be created.";
  if (typeof errors === "string") return errors;
  if (typeof errors !== "object") return String(errors);
  const obj = errors as Record<string, unknown>;
  const phoneMsg = Array.isArray(obj.phone) ? obj.phone[0] : obj.phone;
  if (phoneMsg && String(phoneMsg).toLowerCase().includes("already been taken")) {
    return "This phone number is already in use by another customer. Please use a different number or clear the phone field and try again.";
  }
  const emailMsg = Array.isArray(obj.email) ? obj.email[0] : obj.email;
  if (emailMsg && String(emailMsg).toLowerCase().includes("already been taken")) {
    return "This email is already in use by another customer.";
  }
  const parts: string[] = [];
  for (const [field, value] of Object.entries(obj)) {
    const msg = Array.isArray(value) ? value[0] : value;
    if (msg != null && msg !== "") parts.push(`${field}: ${msg}`);
  }
  return parts.length > 0 ? parts.join(". ") : "Customer could not be created.";
}

function containsEmailTakenMessage(errors: unknown): boolean {
  try {
    const text = JSON.stringify(errors ?? "").toLowerCase();
    return text.includes("email") && (text.includes("already been taken") || text.includes("already in use"));
  } catch {
    return false;
  }
}

/** Shopify blocks name/phone/note fields when Protected Customer Data access is not approved. */
function isProtectedCustomerDataError(errors: unknown): boolean {
  if (errors == null) return false;
  const text =
    typeof errors === "string"
      ? errors
      : Array.isArray(errors)
        ? errors
            .map((entry) =>
              typeof entry === "object" && entry && "message" in entry
                ? String((entry as { message?: string }).message ?? "")
                : String(entry)
            )
            .join(" ")
        : JSON.stringify(errors);
  const lower = text.toLowerCase();
  return (
    lower.includes("not approved to use") ||
    lower.includes("protected customer data") ||
    lower.includes("protected-customer-data")
  );
}

function buildMinimalRestCustomerPayload(base: Record<string, unknown>): Record<string, unknown> {
  const minimal: Record<string, unknown> = {
    email: base.email,
    tags: base.tags,
    verified_email: base.verified_email ?? true,
    send_email_welcome: base.send_email_welcome ?? false,
  };
  if (base.password) {
    minimal.password = base.password;
    minimal.password_confirmation = base.password_confirmation ?? base.password;
  }
  return minimal;
}

function buildMinimalGraphqlCustomerInput(base: Record<string, unknown>): Record<string, unknown> {
  const minimal: Record<string, unknown> = {
    email: base.email,
    tags: base.tags,
  };
  return minimal;
}

async function createShopifyCustomerViaGraphql(
  admin: AdminGraphQL,
  input: Record<string, unknown>
): Promise<{
  customer?: { id: string };
  userErrors?: Array<{ field?: string[]; message: string }>;
}> {
  const createRes = await admin.graphql(
    `#graphql
    mutation customerCreate($input: CustomerInput!) {
      customerCreate(input: $input) {
        customer { id tags }
        userErrors { field message }
      }
    }`,
    { variables: { input } }
  );
  const createData = await createRes.json();
  if (Array.isArray(createData.errors) && createData.errors.length > 0) {
    return {
      userErrors: createData.errors.map((entry: { message?: string }) => ({
        message: String(entry?.message ?? "Customer could not be created."),
      })),
    };
  }
  return (createData.data?.customerCreate ?? {}) as {
    customer?: { id: string };
    userErrors?: Array<{ field?: string[]; message: string }>;
  };
}

/** Push registration profile fields (name, phone, company, address, notes) to a Shopify customer. */
async function syncRegistrationFieldsToShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string,
  reg: {
    firstName: string;
    lastName: string;
    phone: string | null;
    note: string | null;
    company: string | null;
    customData: unknown;
    shop: string;
  },
  labelMap?: Record<string, string> | null,
): Promise<void> {
  const customDataObject =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};

  const updateResult = await updateShopifyCustomer(admin, reg.shop, customerGid, {
    firstName: reg.firstName,
    lastName: reg.lastName,
    phone: reg.phone,
    note: reg.note,
    company: reg.company,
    customData: customDataObject,
    labelMap: labelMap ?? undefined,
  });
  if (updateResult.error) {
    console.warn(
      "[Approvefy] updateShopifyCustomer during approve (tags/DB will still apply):",
      updateResult.error
    );
  }
}

async function syncExistingCustomerAndApproveRegistration(
  admin: AdminGraphQL,
  registrationId: string,
  customerGid: string,
  reg: {
    firstName: string;
    lastName: string;
    phone: string | null;
    note: string | null;
    company: string | null;
    customData: unknown;
    shop: string;
  },
  tagsToApply: string[],
  labelMap?: Record<string, string> | null,
): Promise<void> {
  await syncRegistrationFieldsToShopifyCustomer(admin, customerGid, reg, labelMap);

  const marketingOptIns = getMarketingOptIns(reg.customData);
  await applyMarketingConsentToShopifyCustomer(
    admin,
    customerGid,
    marketingOptIns,
    Boolean((reg.phone || "").trim()),
    { shopDomain: reg.shop },
  );

  await tagOnlyApproveLinkedRegistration(admin, customerGid, registrationId, tagsToApply);
}

async function findShopifyCustomerGidByEmailViaRest(
  email: string,
  shopDomain?: string,
  accessToken?: string
): Promise<string | null> {
  const q = email.trim();
  if (!q || !shopDomain || !accessToken) return null;
  try {
    const res = await fetch(
      `https://${shopDomain}/admin/api/${ADMIN_REST_API_VERSION}/customers/search.json?query=${encodeURIComponent(`email:${q}`)}&limit=20`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": accessToken,
        },
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const list: Array<{ id?: number | string; email?: string | null }> = Array.isArray(data?.customers) ? data.customers : [];
    const lower = q.toLowerCase();
    const exact = list.find((c) => c?.email && String(c.email).trim().toLowerCase() === lower);
    const picked = exact ?? (list.length === 1 ? list[0] : null);
    if (!picked?.id) return null;
    return `gid://shopify/Customer/${picked.id}`;
  } catch {
    return null;
  }
}

async function resolveExistingCustomerGidByEmail(
  admin: AdminGraphQL,
  email: string,
  shopDomain?: string,
  accessToken?: string
): Promise<string | null> {
  const byGraphql = await findShopifyCustomerGidByEmailIfUnique(admin, email);
  if (byGraphql) return byGraphql;
  return findShopifyCustomerGidByEmailViaRest(email, shopDomain, accessToken);
}

function decryptPassword(stored: string): string | null {
  return decryptSecretCompat(stored, "registration-pwd");
}

export interface CustomerNode {
  /** Prisma registration id (for reconcile / admin actions). */
  registrationId: string;
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  company: string | null;
  phone: string | null;
  /** Registration form type (wholesale | multi_step | company). */
  formType: string;
  tags: string[];
  createdAt: string;
}

interface CustomersResponse {
  customers: CustomerNode[];
  error: string | null;
  isMock: boolean;
  totalCount: number;
}

/** Approval-mode rarely changes; cached per shop via LRU (5 min TTL). */
export function invalidateCustomerApprovalModeCache(shop?: string): void {
  if (!shop) {
    return;
  }
  invalidateCache(shopKey(shop, "approvalMode"));
  invalidateCache(shopKey(shop, "approvedTags"));
}

// ─── Get Customers ───

const DEFAULT_PAGE_SIZE = 50;

const KNOWN_FORM_TYPES = new Set(["wholesale", "multi_step", "company"]);
const FORM_TYPE_DISPLAY_ORDER = ["wholesale", "multi_step", "company"] as const;

/** Distinct form types configured for the shop (Forms page), stable order. */
export async function getAvailableFormTypesForShop(shop: string): Promise<string[]> {
  const cacheKey = shopKey(shop, "formTypes");
  if (shop) {
    const cached = getCache<string[]>(cacheKey);
    if (cached) return cached;
  }
  try {
    const rows = await prisma.formConfig.findMany({
      where: { shop },
      select: { formType: true },
      distinct: ["formType"],
    });
    const seen = new Set<string>();
    for (const row of rows) {
      const t = String(row.formType || "wholesale").trim().toLowerCase();
      if (KNOWN_FORM_TYPES.has(t)) seen.add(t);
    }
    if (seen.size === 0) seen.add("wholesale");
    const result = FORM_TYPE_DISPLAY_ORDER.filter((t) => seen.has(t));
    if (shop) setCache(cacheKey, result, CACHE_TTL.formTypes);
    return result;
  } catch (error) {
    console.error("getAvailableFormTypesForShop:", error);
    return ["wholesale"];
  }
}

export function invalidateFormTypesCache(shop: string): void {
  invalidateCache(shopKey(shop, "formTypes"));
}

/** Prisma where fragment for registration form type (stored in customData JSON). */
function buildFormTypeWhere(formType: string | null | undefined): Record<string, unknown> | null {
  const normalized = String(formType || "").trim().toLowerCase();
  if (!normalized || normalized === "all" || !KNOWN_FORM_TYPES.has(normalized)) {
    return null;
  }

  // Legacy rows may omit `_approvefyFormType`; treat those as wholesale.
  if (normalized === "wholesale") {
    return {
      NOT: {
        OR: [
          { customData: { path: [FORM_TYPE_CUSTOM_DATA_KEY], equals: "company" } },
          { customData: { path: [FORM_TYPE_CUSTOM_DATA_KEY], equals: "multi_step" } },
        ],
      },
    };
  }

  return {
    customData: {
      path: [FORM_TYPE_CUSTOM_DATA_KEY],
      equals: normalized,
    },
  };
}

function applyRegistrationListFilters(
  where: Record<string, unknown>,
  opts: {
    query?: string;
    status?: string;
    from?: string | null;
    to?: string | null;
    formType?: string | null;
  },
): void {
  const { query, status, from, to, formType } = opts;

  if (status && status !== "all") {
    where.status = status;
  }

  const createdAtFilter: Record<string, Date> = {};
  if (from) {
    const fromDate = new Date(from);
    if (!Number.isNaN(fromDate.getTime())) {
      createdAtFilter.gte = fromDate;
    }
  }
  if (to) {
    const toDate = new Date(to);
    if (!Number.isNaN(toDate.getTime())) {
      toDate.setHours(23, 59, 59, 999);
      createdAtFilter.lte = toDate;
    }
  }
  if (Object.keys(createdAtFilter).length > 0) {
    where.createdAt = createdAtFilter;
  }

  const andConditions: Record<string, unknown>[] = [];
  const formTypeWhere = buildFormTypeWhere(formType);
  if (formTypeWhere) {
    andConditions.push(formTypeWhere);
  }
  if (query) {
    andConditions.push({
      OR: [
        { firstName: { contains: query, mode: "insensitive" } },
        { lastName: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { company: { contains: query, mode: "insensitive" } },
        { phone: { contains: query, mode: "insensitive" } },
      ],
    });
  }
  if (andConditions.length === 1) {
    Object.assign(where, andConditions[0]);
  } else if (andConditions.length > 1) {
    where.AND = andConditions;
  }
}

export async function getCustomers(
  shop: string,
  query: string,
  status: string,
  from?: string | null,
  to?: string | null,
  limit = DEFAULT_PAGE_SIZE,
  page = 1,
  cursor?: string | null,
  direction: "forward" | "backward" = "forward",
  formType?: string | null,
): Promise<CustomersResponse> {
  try {
    const where: Record<string, unknown> = { shop };
    applyRegistrationListFilters(where, { query, status, from, to, formType });

    // Cursor pagination: `cursor` + `take` + `skip: 1` avoids OFFSET scans on large tables.
    const take = Math.min(Math.max(1, limit), 10000);
    const cursorId = (cursor || "").trim() || null;
    const listSelect = {
      id: true,
      customerId: true,
      firstName: true,
      lastName: true,
      email: true,
      company: true,
      phone: true,
      status: true,
      customData: true,
      createdAt: true,
    } as const;

    const findManyPromise =
      cursorId && direction === "backward"
        ? prisma.registration
            .findMany({
              where,
              orderBy: { createdAt: "asc" },
              take,
              cursor: { id: cursorId },
              skip: 1,
              select: listSelect,
            })
            .then((rows) => rows.reverse())
        : prisma.registration.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            select: listSelect,
          });

    let dbCustomers: Awaited<typeof findManyPromise>;
    let totalCount: number;
    if (!cursorId && page === 1) {
      dbCustomers = await findManyPromise;
      totalCount =
        dbCustomers.length < take
          ? dbCustomers.length
          : await prisma.registration.count({ where });
    } else {
      const [rows, count] = await Promise.all([
        findManyPromise,
        prisma.registration.count({ where }),
      ]);
      dbCustomers = rows;
      totalCount = count;
    }

    const customers: CustomerNode[] = dbCustomers.map((c) => {
      const raw = (c.status || "pending").toLowerCase();
      const tagStatus =
        raw === "approved" ? "approved" : raw === "denied" ? "denied" : "pending";
      return {
        registrationId: c.id,
        id: c.customerId || `db-${c.id}`,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email,
        company: c.company ?? null,
        phone: c.phone ?? null,
        formType: extractFormTypeFromCustomData(c.customData) ?? "wholesale",
        tags: [`status:${tagStatus}`],
        createdAt: c.createdAt.toISOString(),
      };
    });

    return { customers, error: null, isMock: false, totalCount };
  } catch (error) {
    console.error("Error fetching customers:", error);
    return { customers: [], error: "Failed to load customers.", isMock: false, totalCount: 0 };
  }
}

/** Full registration row for CSV export (all details) */
export interface RegistrationExportRow {
  id: string;
  customerId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  note: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  customData: Record<string, unknown> | null;
}

export async function getCustomersForExport(
  shop: string,
  query: string,
  status: string,
  from?: string | null,
  to?: string | null,
  limit = 10000,
  ids?: string[],
  formType?: string | null,
): Promise<{ rows: RegistrationExportRow[]; error: string | null }> {
  try {
    const where: Record<string, unknown> = { shop };
    if (ids != null && ids.length > 0) {
      where.OR = ids.map((id) =>
        id.startsWith("db-") ? { id: id.slice(3) } : { customerId: id }
      );
    } else {
      applyRegistrationListFilters(where, { query, status, from, to, formType });
    }
    const take =
      ids != null && ids.length > 0
        ? Math.min(ids.length, 10000)
        : Math.min(Math.max(1, limit), 10000);
    const list = await prisma.registration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        customerId: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        company: true,
        status: true,
        note: true,
        reviewedAt: true,
        reviewedBy: true,
        createdAt: true,
        updatedAt: true,
        customData: true,
      },
    });
    const rows: RegistrationExportRow[] = list.map((c) => {
      let customData: Record<string, unknown> | null = null;
      if (c.customData != null) {
        if (typeof c.customData === "object" && !Array.isArray(c.customData)) {
          customData = c.customData as Record<string, unknown>;
        } else if (typeof c.customData === "string") {
          try {
            const parsed = JSON.parse(c.customData) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              customData = parsed as Record<string, unknown>;
            }
          } catch {
            /* ignore */
          }
        }
      }
      return {
        id: c.id,
        customerId: c.customerId,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email,
        phone: c.phone ?? null,
        company: c.company ?? null,
        status: c.status,
        note: c.note ?? null,
        reviewedAt: c.reviewedAt ? c.reviewedAt.toISOString() : null,
        reviewedBy: c.reviewedBy ?? null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        customData,
      };
    });
    return { rows, error: null };
  } catch (error) {
    console.error("Error fetching customers for export:", error);
    return { rows: [], error: "Failed to load customers for export." };
  }
}

/**
 * If approveCustomer threw after Shopify already has a customer for this email,
 * align DB + tags so the admin list is not stuck "pending" while Shopify shows the customer.
 */
export async function reconcileRegistrationApprovalFromShopify(
  admin: AdminGraphQL,
  shop: string,
  registrationId: string,
  email: string,
  accessToken: string
): Promise<boolean> {
  const em = (email || "").trim();
  if (!em || !registrationId) return false;
  try {
    const reg = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: {
        shop: true,
        status: true,
        customerId: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        note: true,
        company: true,
        customData: true,
        passwordHash: true,
      },
    });
    if (!reg || reg.shop.trim().toLowerCase() !== shop.trim().toLowerCase()) return false;
    if (reg.status === "approved") return true;
    if (reg.status !== "pending") return false;

    const gid = await resolveExistingCustomerGidByEmail(admin, em, shop, accessToken);
    if (!gid) return false;

    const tags = await getApprovedTags(shop);
    const tagsToApply = tags.length > 0 ? tags : ["status:approved"];
    await syncExistingCustomerAndApproveRegistration(admin, registrationId, gid, reg, tagsToApply);
    return true;
  } catch (e) {
    console.warn("reconcileRegistrationApprovalFromShopify:", e);
    return false;
  }
}

/**
 * When the registration row is still pending but `customerId` is already linked to a Shopify
 * customer that already has the configured approved tag(s) (e.g. B2B), align DB + tags.
 * Covers auto-approval paths where email lookup failed but the storefront customer was tagged.
 */
export async function reconcileLinkedPendingRegistrationFromShopifyTags(
  admin: AdminGraphQL,
  shop: string,
  registrationId: string
): Promise<boolean> {
  try {
    const reg = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: {
        shop: true,
        status: true,
        customerId: true,
        firstName: true,
        lastName: true,
        phone: true,
        note: true,
        company: true,
        customData: true,
      },
    });
    if (!reg || reg.shop.trim().toLowerCase() !== shop.trim().toLowerCase()) return false;
    if (reg.status === "approved") return true;
    if (reg.status !== "pending") return false;

    const cid = (reg.customerId || "").trim();
    if (!cid.startsWith("gid://shopify/Customer/")) return false;

    const approvedTagList = await getApprovedTags(shop);
    const tagsToApply = approvedTagList.length > 0 ? approvedTagList : ["status:approved"];
    const toMatch = tagsToApply.map((t) => t.trim().toLowerCase()).filter(Boolean);

    const res = await admin.graphql(
      `#graphql
      query ($id: ID!) {
        customer(id: $id) {
          id
          tags
        }
      }`,
      { variables: { id: cid } }
    );
    const data = await res.json();
    const cust = data.data?.customer as { id?: string; tags?: string[] | string } | undefined;
    if (!cust?.id) return false;

    const rawTags = cust.tags;
    const shopifyTags: string[] = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t).trim().toLowerCase())
      : typeof rawTags === "string"
        ? rawTags
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
        : [];

    const hasApproved = toMatch.some((t) => shopifyTags.includes(t));
    if (!hasApproved) return false;

    await syncExistingCustomerAndApproveRegistration(admin, registrationId, cid, reg, tagsToApply);
    return true;
  } catch (e) {
    console.warn("reconcileLinkedPendingRegistrationFromShopifyTags:", e);
    return false;
  }
}

/** Try email-based reconcile, then linked-customer approved-tag reconcile. */
export async function reconcilePendingRegistrationRow(
  admin: AdminGraphQL,
  shop: string,
  registrationId: string,
  email: string,
  accessToken: string
): Promise<boolean> {
  if (await reconcileRegistrationApprovalFromShopify(admin, shop, registrationId, email, accessToken)) {
    return true;
  }
  return reconcileLinkedPendingRegistrationFromShopifyTags(admin, shop, registrationId);
}

/** Reconcile recent pending rows for shops using auto-approval (admin list / any tab). */
export async function reconcilePendingRegistrationsForAutoApprovalShop(
  admin: AdminGraphQL,
  shop: string,
  accessToken: string,
  limit = 40
): Promise<boolean> {
  const token = (accessToken || "").trim();
  const take = Math.min(Math.max(1, limit), 100);
  const pendingRegs = await prisma.registration.findMany({
    where: { shop, status: "pending" },
    select: { id: true, email: true },
    take,
    orderBy: { createdAt: "desc" },
  });
  if (pendingRegs.length === 0) return false;
  const results = await Promise.all(
    pendingRegs.map((row) =>
      token
        ? reconcilePendingRegistrationRow(admin, shop, row.id, row.email, token)
        : reconcileLinkedPendingRegistrationFromShopifyTags(admin, shop, row.id),
    )
  );
  const repaired = results.some(Boolean);
  if (repaired) invalidateAnalyticsCache(shop);
  return repaired;
}

/** How customer approval is configured for the shop (used by admin list + storefront config). */
export async function getCustomerApprovalModeForShop(shop: string): Promise<"auto" | "manual"> {
  const cacheKey = shopKey(shop, "approvalMode");
  if (shop) {
    const cached = getCache<"auto" | "manual">(cacheKey);
    if (cached) return cached;
  }
  let mode: "auto" | "manual" = "manual";
  try {
    const settings = await getCachedAppSettings(shop);
    const parsed = parseCustomerApprovalSettings(settings?.customerApprovalSettings);
    const merchantPlan = await getMerchantPlanForShop(shop);
    mode = readApprovalModeFromParsedSettings(parsed, merchantPlan);
  } catch {
    /* ignore */
  }
  if (shop) setCache(cacheKey, mode, CACHE_TTL.approvalMode);
  return mode;
}

// ─── Approve Customer ───
// If id is "db-<registrationId>", create customer in Shopify first, then tag and update DB.
// Otherwise treat as existing Shopify customer GID and only update tags + DB.
// Pass opts.approvedTags and opts.customDataLabels when batching to avoid repeated DB/API calls.

export interface ApproveCustomerOpts {
  approvedTags?: string[];
  customDataLabels?: Record<string, string>;
  /** Applied when approving a pending registration so Shopify gets the latest admin form values. */
  registrationPatch?: {
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    company?: string | null;
    customData?: Record<string, unknown>;
  };
}

export async function approveCustomer(
  admin: AdminGraphQL,
  id: string,
  shopDomain?: string,
  accessToken?: string,
  opts?: ApproveCustomerOpts
): Promise<{
  activationUrl?: string | null;
  shopifyCompanyId?: string;
  shopifyCompanyLocationId?: string;
  shopifyCustomerId?: string;
  shopifyCompanyContactId?: string;
}> {
  const baseTags = opts?.approvedTags ?? (await getApprovedTags(shopDomain || ""));
  let tagsToApply = baseTags.length > 0 ? baseTags : ["status:approved"];
  const labelMap = opts?.customDataLabels ?? null;
  let shopifyCustomerId: string;

  if (id.startsWith("db-")) {
    const registrationId = id.slice(3);
    const reg = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: {
        status: true,
        customerId: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        note: true,
        company: true,
        customData: true,
        shop: true,
        passwordHash: true,
      },
    });
    if (!reg) {
      throw new Error("Registration not found. This customer may have been removed.");
    }
    // Cross-tenant protection (Phase 08A): enforce strict shop ownership.
    if (
      shopDomain &&
      reg.shop.trim().toLowerCase() !== shopDomain.trim().toLowerCase()
    ) {
      throw new Error("Registration not found.");
    }
    const patch = opts?.registrationPatch;
    const effectiveCustomData: unknown =
      patch?.customData && typeof patch.customData === "object"
        ? patch.customData
        : reg.customData;
    const effectiveReg = {
      ...reg,
      firstName: patch?.firstName !== undefined ? patch.firstName : reg.firstName,
      lastName: patch?.lastName !== undefined ? patch.lastName : reg.lastName,
      phone: patch?.phone !== undefined ? patch.phone : reg.phone,
      company: patch?.company !== undefined ? patch.company : reg.company,
      customData: effectiveCustomData,
    };
    const effectivePhone = effectiveReg.phone;

    const formTags = extractFormCustomerTagsFromCustomData(effectiveCustomData);
    if (formTags.length > 0) {
      tagsToApply = mergeUniqueCustomerTags(tagsToApply, formTags);
    }
    const marketingOptIns = getMarketingOptIns(effectiveCustomData);
    const marketingTags = marketingTagsToAdd(marketingOptIns);
    if (marketingTags.length > 0) {
      tagsToApply = mergeUniqueCustomerTags(tagsToApply, marketingTags);
    }
    if (reg.status !== "pending") {
      throw new Error(
        "Rejected or already approved customers cannot be approved again. They would need to register again to be approved."
      );
    }

    const { registrationIsCompanyForm, approveCompanyRegistration } = await import(
      "../lib/shopify-company.server"
    );
    if (registrationIsCompanyForm(effectiveCustomData)) {
      // Decrypt before approve — company approve clears passwordHash after success.
      const companyPlainPassword = reg.passwordHash ? decryptPassword(reg.passwordHash) : null;
      const companyResult = await approveCompanyRegistration(
        admin,
        registrationId,
        { ...effectiveReg, shop: reg.shop },
        tagsToApply,
        { shopDomain: shopDomain || reg.shop, accessToken },
      );
      // Legacy customer accounts: set password on the company contact customer when provided.
      if (
        companyPlainPassword &&
        companyResult.customerGid &&
        shopDomain &&
        accessToken
      ) {
        const numericId = customerNumericIdFromGid(companyResult.customerGid);
        if (numericId) {
          try {
            const shop = shopDomain.replace(/^https?:\/\//, "").replace(/\/$/, "");
            const pwdRes = await fetch(
              `https://${shop}/admin/api/${ADMIN_REST_API_VERSION}/customers/${numericId}.json`,
              {
                method: "PUT",
                headers: {
                  "Content-Type": "application/json",
                  "X-Shopify-Access-Token": accessToken,
                },
                body: JSON.stringify({
                  customer: {
                    id: Number(numericId),
                    password: companyPlainPassword,
                    password_confirmation: companyPlainPassword,
                  },
                }),
              },
            );
            if (!pwdRes.ok) {
              const errBody = await pwdRes.json().catch(() => null);
              console.warn(
                "[Approvefy] Company approve: could not set customer password (legacy accounts only):",
                errBody?.errors ?? pwdRes.status,
              );
            }
          } catch (pwdErr) {
            console.warn("[Approvefy] Company approve: password update failed:", pwdErr);
          }
        }
      }
      return {
        shopifyCompanyId: companyResult.companyGid,
        shopifyCompanyLocationId: companyResult.locationGid,
        shopifyCustomerId: companyResult.customerGid,
        shopifyCompanyContactId: companyResult.companyContactGid,
      };
    }

    // Existing Shopify account: apply Customer approval tags only (no duplicate customer). Uses settings `approvedTag` via tagsToApply.
    let linkedCid = (reg.customerId || "").trim();
    if (linkedCid && !linkedCid.startsWith("gid://")) {
      if (/^\d+$/.test(linkedCid)) {
        linkedCid = `gid://shopify/Customer/${linkedCid}`;
      }
    }
    if (linkedCid.startsWith("gid://shopify/Customer/")) {
      const verifyRes = await admin.graphql(
        `#graphql
        query ($id: ID!) {
          customer(id: $id) {
            id
          }
        }`,
        { variables: { id: linkedCid } }
      );
      const verifyData = await verifyRes.json();
      const vc = verifyData.data?.customer as { id?: string } | undefined;
      if (vc?.id) {
        shopifyCustomerId = linkedCid;
        await syncExistingCustomerAndApproveRegistration(
          admin,
          registrationId,
          shopifyCustomerId,
          effectiveReg,
          tagsToApply,
          labelMap,
        );
        console.log(`Approved existing linked customer (fields + tags): ${shopifyCustomerId}`);
        return { shopifyCustomerId };
      }
    }

    const emailResolvedGid = await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
    if (emailResolvedGid) {
      shopifyCustomerId = emailResolvedGid;
      await syncExistingCustomerAndApproveRegistration(
        admin,
        registrationId,
        shopifyCustomerId,
        effectiveReg,
        tagsToApply,
        labelMap,
      );
      console.log(`Approved existing customer by registration email (fields + tags): ${shopifyCustomerId}`);
      return { shopifyCustomerId };
    }

    // Decrypt the stored password so we can set it on the Shopify customer
    const storedPwd = reg.passwordHash;
    const plainPassword = storedPwd ? decryptPassword(storedPwd) : null;

    let activationUrl: string | null = null;

    if (plainPassword && shopDomain && accessToken) {
      const defaultAddress = getDefaultAddressFromRegistration(effectiveReg);
      const customerPayload: Record<string, unknown> = {
        first_name: effectiveReg.firstName,
        last_name: effectiveReg.lastName,
        email: reg.email,
        phone: effectivePhone || undefined,
        note: (await getNoteForShopifyCustomer(effectiveReg, shopDomain || reg.shop, labelMap)) || undefined,
        tags: tagsToApply.join(", "),
        password: plainPassword,
        password_confirmation: plainPassword,
        verified_email: true,
        send_email_welcome: false,
      };
      if (marketingOptIns.email) {
        customerPayload.email_marketing_consent = {
          state: "subscribed",
          opt_in_level: "single_opt_in",
        };
      }
      if (marketingOptIns.sms && (effectivePhone || "").trim()) {
        customerPayload.sms_marketing_consent = {
          state: "subscribed",
          opt_in_level: "single_opt_in",
          consent_collected_from: "OTHER",
        };
      }
      if (defaultAddress) {
        const restCountryCode = resolveCountryCode(defaultAddress.country);
        const restAddress: Record<string, unknown> = {
          first_name: defaultAddress.first_name,
          last_name: defaultAddress.last_name,
          ...(defaultAddress.address1 && { address1: defaultAddress.address1 }),
          ...(defaultAddress.city && { city: defaultAddress.city }),
          ...(defaultAddress.zip && { zip: defaultAddress.zip }),
          ...(restCountryCode
            ? { country_code: restCountryCode }
            : defaultAddress.country
              ? { country: defaultAddress.country }
              : {}),
          ...(defaultAddress.company && { company: defaultAddress.company }),
          ...(defaultAddress.phone && { phone: defaultAddress.phone }),
          default: true,
        };
        const province = defaultAddress.province?.trim();
        if (province) {
          if (province.length <= 3 && /^[A-Za-z0-9]+$/.test(province)) {
            restAddress.province_code = province.toUpperCase();
          } else {
            restAddress.province = province;
          }
        }
        customerPayload.addresses = [restAddress];
      }
      const postCustomerRest = async (payload: Record<string, unknown>) => {
        const res = await fetch(`https://${shopDomain}/admin/api/${ADMIN_REST_API_VERSION}/customers.json`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": accessToken,
          },
          body: JSON.stringify({ customer: payload }),
        });
        const data = await res.json();
        return { res, data };
      };

      let { res: restRes, data: restData } = await postCustomerRest(customerPayload);

      if ((!restRes.ok || !restData.customer) && customerPayload.addresses) {
        const retryPayload = { ...customerPayload };
        delete retryPayload.addresses;
        const second = await postCustomerRest(retryPayload);
        restRes = second.res;
        restData = second.data;
        if (restRes.ok && restData.customer) {
          console.warn(
            "[Approvefy] Customer created via REST without initial address payload (retry after address validation failure)."
          );
        }
      }

      if (!restRes.ok || !restData.customer) {
        if (containsEmailTakenMessage(restData?.errors)) {
          const existingByEmail = await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
          if (existingByEmail) {
            shopifyCustomerId = existingByEmail;
            await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
            console.log(`Approved existing customer after REST email conflict: ${shopifyCustomerId}`);
            return { shopifyCustomerId };
          }
        }
        if (isProtectedCustomerDataError(restData?.errors)) {
          const minimalPayload = buildMinimalRestCustomerPayload(customerPayload);
          const pcdRetry = await postCustomerRest(minimalPayload);
          if (pcdRetry.res.ok && pcdRetry.data.customer) {
            shopifyCustomerId = `gid://shopify/Customer/${pcdRetry.data.customer.id}`;
            console.warn(
              "[Approvefy] Customer created via REST with email/tags only (name and phone skipped — Protected Customer Data approval pending)."
            );
          } else if (containsEmailTakenMessage(pcdRetry.data?.errors)) {
            const existingByEmail = await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
            if (existingByEmail) {
              shopifyCustomerId = existingByEmail;
              await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
              console.log(`Approved existing customer after REST PCD-retry email conflict: ${shopifyCustomerId}`);
              return { shopifyCustomerId };
            }
            throw new Error("This email is already in use by another customer.");
          } else {
            const errMsg = pcdRetry.data.errors
              ? formatShopifyCustomerError(pcdRetry.data.errors)
              : "Could not create customer in Shopify. Please try again.";
            throw new Error(errMsg);
          }
        } else {
          const errMsg = restData.errors
            ? formatShopifyCustomerError(restData.errors)
            : "Could not create customer in Shopify. Please try again.";
          throw new Error(errMsg);
        }
      } else {
        shopifyCustomerId = `gid://shopify/Customer/${restData.customer.id}`;
        console.log(`Customer created via REST with password: ${shopifyCustomerId}`);
      }
    } else {
      // Fallback: create via GraphQL (no password), generate activation URL
      const noteForShopify =
        (await getNoteForShopifyCustomer(effectiveReg, shopDomain || reg.shop, labelMap)) || undefined;
      const input: Record<string, unknown> = {
        email: reg.email,
        firstName: effectiveReg.firstName,
        lastName: effectiveReg.lastName,
        phone: effectivePhone || undefined,
        note: noteForShopify,
        tags: tagsToApply,
      };
      if (marketingOptIns.email) {
        input.emailMarketingConsent = {
          marketingState: "SUBSCRIBED",
          marketingOptInLevel: "SINGLE_OPT_IN",
        };
      }
      if (marketingOptIns.sms && (effectivePhone || "").trim()) {
        input.smsMarketingConsent = {
          marketingState: "SUBSCRIBED",
          marketingOptInLevel: "SINGLE_OPT_IN",
        };
      }

      const createResult = await createShopifyCustomerViaGraphql(admin, input);
      if (!createResult?.customer || (createResult.userErrors?.length ?? 0) > 0) {
        if (containsEmailTakenMessage(createResult?.userErrors)) {
          const existingByEmail = await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
          if (existingByEmail) {
            shopifyCustomerId = existingByEmail;
            await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
            console.log(`Approved existing customer after GraphQL email conflict: ${shopifyCustomerId}`);
            return { shopifyCustomerId };
          }
        }
        const raw =
          createResult?.userErrors?.map((e: { field?: string[]; message: string }) => e.message).join(", ") ?? "";
        if (isProtectedCustomerDataError(createResult?.userErrors ?? raw)) {
          const minimalInput = buildMinimalGraphqlCustomerInput(input);
          const retryResult = await createShopifyCustomerViaGraphql(admin, minimalInput);
          if (retryResult?.customer?.id) {
            shopifyCustomerId = retryResult.customer.id;
            console.warn(
              "[Approvefy] Customer created via GraphQL with email/tags only (name and phone skipped — Protected Customer Data approval pending)."
            );
          } else if (containsEmailTakenMessage(retryResult?.userErrors)) {
            const existingByEmail = await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
            if (existingByEmail) {
              shopifyCustomerId = existingByEmail;
              await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
              console.log(`Approved existing customer after GraphQL PCD-retry email conflict: ${shopifyCustomerId}`);
              return { shopifyCustomerId };
            }
            throw new Error("This email is already in use by another customer.");
          } else {
            const retryRaw =
              retryResult?.userErrors?.map((e: { field?: string[]; message: string }) => e.message).join(", ") ??
              "";
            throw new Error(
              retryRaw || raw || "Could not create customer in Shopify. Please try again."
            );
          }
        } else {
          const friendly = raw.toLowerCase().includes("already been taken")
            ? raw.toLowerCase().includes("phone")
              ? "This phone number is already in use by another customer. Please use a different number or clear the phone field and try again."
              : raw.toLowerCase().includes("email")
                ? "This email is already in use by another customer."
                : raw
            : raw;
          throw new Error(friendly || "Could not create customer in Shopify. Please try again.");
        }
      } else {
        shopifyCustomerId = createResult.customer.id;
      }

      // Generate activation URL so customer can set their password
      try {
        const activationRes = await admin.graphql(
          `#graphql
          mutation generateActivation($customerId: ID!) {
            customerGenerateAccountActivationUrl(customerId: $customerId) {
              accountActivationUrl
              userErrors { field message }
            }
          }`,
          { variables: { customerId: shopifyCustomerId } }
        );
        const activationData = await activationRes.json();
        activationUrl = activationData.data?.customerGenerateAccountActivationUrl?.accountActivationUrl || null;
      } catch (e) {
        console.error("Could not generate activation URL:", e);
      }
    }

    // Always push full registration profile (name, phone, company, address, notes) after create.
    // Covers REST address-retry, minimal/PCD creates, and any fields omitted on create.
    await syncRegistrationFieldsToShopifyCustomer(
      admin,
      shopifyCustomerId,
      { ...effectiveReg, shop: reg.shop, note: reg.note },
      labelMap,
    );

    // Always sync marketing consent after create (covers minimal/PCD create paths that omit consent).
    await applyMarketingConsentToShopifyCustomer(
      admin,
      shopifyCustomerId,
      marketingOptIns,
      Boolean((effectivePhone || "").trim()),
      { shopDomain: shopDomain || reg.shop, accessToken },
    );
    if (marketingTags.length > 0) {
      await mutateCustomerTags(admin, shopifyCustomerId, [], marketingTags);
    }

    // Update registration and clear stored password (Prisma update — reliable vs raw SQL edge cases)
    await prisma.registration.update({
      where: { id: registrationId },
      data: {
        customerId: shopifyCustomerId,
        status: "approved",
        passwordHash: null,
        reviewedAt: new Date(),
      },
    });
    console.log(`Customer created in Shopify on approve: ${shopifyCustomerId}`);
    return { activationUrl, shopifyCustomerId };
  }

  // Existing Shopify customer (non db-* id) — sync registration fields + tags + DB
  shopifyCustomerId = id;

  const linkedReg = await prisma.registration.findFirst({
    where: {
      OR: [
        { customerId: shopifyCustomerId },
        { customerId: shopifyCustomerId.replace(/^gid:\/\/shopify\/Customer\//, "") },
      ],
      ...(shopDomain ? { shop: shopDomain } : {}),
    },
    orderBy: { createdAt: "desc" },
    select: {
      firstName: true,
      lastName: true,
      phone: true,
      note: true,
      company: true,
      customData: true,
      shop: true,
    },
  });
  if (linkedReg) {
    const formTags = extractFormCustomerTagsFromCustomData(linkedReg.customData);
    if (formTags.length > 0) {
      tagsToApply = mergeUniqueCustomerTags(tagsToApply, formTags);
    }
    const marketingOptIns = getMarketingOptIns(linkedReg.customData);
    const marketingTags = marketingTagsToAdd(marketingOptIns);
    if (marketingTags.length > 0) {
      tagsToApply = mergeUniqueCustomerTags(tagsToApply, marketingTags);
    }

    await syncRegistrationFieldsToShopifyCustomer(admin, shopifyCustomerId, linkedReg, labelMap);
    await applyMarketingConsentToShopifyCustomer(
      admin,
      shopifyCustomerId,
      marketingOptIns,
      Boolean((linkedReg.phone || "").trim()),
      { shopDomain: shopDomain || linkedReg.shop, accessToken },
    );
  }

  await mutateCustomerTags(
    admin,
    shopifyCustomerId,
    ["status:pending", "status:denied"],
    tagsToApply,
  );

  try {
    await prisma.$transaction([
      prisma.registration.updateMany({
        where: { customerId: shopifyCustomerId },
        data: {
          status: "approved",
          reviewedAt: new Date(),
        },
      }),
    ]);
  } catch (dbError) {
    console.warn("Could not update registration record in DB:", dbError);
  }

  let activationUrl: string | null = null;
  try {
    const activationRes = await admin.graphql(
      `#graphql
      mutation generateActivation($customerId: ID!) {
        customerGenerateAccountActivationUrl(customerId: $customerId) {
          accountActivationUrl
          userErrors { field message }
        }
      }`,
      { variables: { customerId: shopifyCustomerId } }
    );
    const activationData = await activationRes.json();
    activationUrl =
      activationData.data?.customerGenerateAccountActivationUrl?.accountActivationUrl || null;
  } catch (e) {
    console.warn("Could not generate activation URL for existing customer:", e);
  }

  console.log(`Customer ${shopifyCustomerId} approved successfully`);
  return { activationUrl, shopifyCustomerId };
}

// ─── Deny Customer ───
// If id is "db-<registrationId>", only update DB (no Shopify customer exists).

export async function denyCustomer(
  admin: AdminGraphQL,
  id: string,
  shop?: string
): Promise<void> {
  const normalizedShop = shop?.trim() || "";
  if (id.startsWith("db-")) {
    const registrationId = id.slice(3);
    if (!normalizedShop) {
      throw new Error("Shop context is required to deny a registration.");
    }
    const updated = await prisma.registration.updateMany({
      where: { id: registrationId, shop: normalizedShop },
      data: { status: "denied", reviewedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new Error(`Registration not found: ${registrationId}`);
    }
    return;
  }

  // Existing Shopify customer — update tags and tenant-scoped DB rows
  const customerId = id;
  await mutateCustomerTags(
    admin,
    customerId,
    ["status:pending", "status:approved"],
    ["status:denied"],
  );

  try {
    await prisma.$transaction([
      prisma.registration.updateMany({
        where: normalizedShop ? { customerId, shop: normalizedShop } : { customerId },
        data: {
          status: "denied",
          reviewedAt: new Date(),
        },
      }),
    ]);
  } catch (dbError) {
    console.warn("Could not update registration record in DB:", sanitizeErrorForLog(dbError));
  }

  console.log(`Customer ${customerId} denied successfully`);
}

// ─── Save Registration to Database ───

export async function saveRegistration(
  shop: string,
  data: {
    customerId?: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string;
    company?: string;
    passwordHash?: string;
    customData?: Record<string, string>;
    note?: string;
  }
) {
  try {
    const createData: Record<string, unknown> = {
      shop,
      customerId: data.customerId,
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone || null,
      company: data.company || null,
      passwordHash: data.passwordHash || null,
      customData: data.customData ?? undefined,
      note: data.note || null,
      status: "pending",
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const registration = await (prisma.registration.create as any)({
      data: createData,
    });
    console.log(`Registration saved to DB: ${registration.id}`);
    return registration;
  } catch (error) {
    console.error("Error saving registration to DB:", error);
    return null;
  }
}

// ─── Verify storefront logged-in customer id matches submitted email (Admin API) ───

/** Returns Shopify Customer GID when `customerIdInput` is numeric id or GID and email matches. */
export async function verifyShopifyCustomerOwnsEmail(
  admin: AdminGraphQL,
  customerIdInput: string,
  email: string
): Promise<string | null> {
  const raw = customerIdInput.trim();
  const em = email.trim();
  if (!raw || !em) return null;
  const gid = raw.startsWith("gid://") ? raw : `gid://shopify/Customer/${raw}`;
  try {
    const res = await admin.graphql(
      `#graphql
      query ($id: ID!) {
        customer(id: $id) {
          id
          email
        }
      }`,
      { variables: { id: gid } }
    );
    const data = await res.json();
    const c = data.data?.customer as { id?: string; email?: string } | undefined;
    if (!c?.id || !c.email) return null;
    if (c.email.trim().toLowerCase() !== em.toLowerCase()) return null;
    return c.id;
  } catch {
    return null;
  }
}

// ─── Check if email already exists ───

export async function checkEmailExists(
  shop: string,
  email: string,
  admin: AdminGraphQL,
  options?: { owningCustomerGid?: string | null }
): Promise<boolean> {
  const owning = options?.owningCustomerGid?.trim() || null;

  // App DB only — "already registered" for this flow means a registration row in our DB.
  // Shopify may already have a customer with that email (store account); we still allow a new app registration.
  const dbRecords = await prisma.registration.findMany({
    where: { shop, email: { equals: email, mode: "insensitive" } },
    select: { id: true, status: true, customerId: true },
    orderBy: { updatedAt: "desc" },
  });
  if (dbRecords.length > 0) {
    // Guest/no verified owner: any existing registration is a duplicate.
    if (!owning) {
      return true;
    }
    // Logged-in/verified owner: allow only if all claimed rows belong to same owner.
    for (const r of dbRecords) {
      const cid = r.customerId?.trim() || null;
      if (cid && cid !== owning) return true;
    }
    // Unclaimed rows (customerId null) for this email: guests still conflict with each other above.
    // A verified Shopify owner for this email may claim/update those rows — not a duplicate.
    const hasClaimedRow = dbRecords.some((r) => (r.customerId?.trim() || "").length > 0);
    if (!hasClaimedRow) {
      return false;
    }
  }

  // When we know the Shopify customer submitting, block only if another different customer shares this email (rare).
  if (!owning) {
    return false;
  }
  try {
    const res = await admin.graphql(
      `#graphql
      query checkEmail($query: String!) {
        customers(first: 15, query: $query) {
          edges { node { id } }
        }
      }`,
      { variables: { query: `email:${email}` } }
    );
    const data = await res.json();
    const edges: Array<{ node: { id: string } }> = data.data?.customers?.edges ?? [];
    if (edges.length === 0) return false;
    return edges.some((e) => e.node.id !== owning);
  } catch {
    return false;
  }
}

// ─── Check if phone already exists (DB + Shopify) ───

export async function checkPhoneExists(
  shop: string,
  phone: string,
  admin: AdminGraphQL,
  options?: { owningCustomerGid?: string | null }
): Promise<boolean> {
  const normalized = normalizeRegistrationPhone(phone);
  if (!normalized) return false;
  const owning = options?.owningCustomerGid?.trim() || null;

  // 1. App DB — same applicant may re-submit with their own phone on file
  const dbRecords = await prisma.registration.findMany({
    where: {
      shop,
      phone: { not: null, equals: normalized },
    },
    select: { id: true, status: true, customerId: true },
    orderBy: { updatedAt: "desc" },
  });
  if (dbRecords.length > 0) {
    if (!owning) {
      const claimed = dbRecords.filter((r) => r.customerId?.trim());
      if (claimed.length === 0) return false;
      return true;
    }
    for (const r of dbRecords) {
      const cid = r.customerId?.trim() || null;
      if (cid && cid !== owning) return true;
    }
    return false;
  }

  // 2. Shopify — block if another customer uses this phone
  try {
    const res = await admin.graphql(
      `#graphql
      query checkPhone($query: String!) {
        customers(first: 15, query: $query) {
          edges { node { id } }
        }
      }`,
      { variables: { query: `phone:${normalized}` } }
    );
    const data = await res.json();
    const edges: Array<{ node: { id: string } }> = data.data?.customers?.edges ?? [];
    if (edges.length === 0) return false;
    if (owning) {
      return edges.some((e) => e.node.id !== owning);
    }
    if (edges.length === 1) return false;
    return true;
  } catch {
    return false;
  }
}

// ─── Get registration details (for customer detail/edit page) ───

export async function getRegistrationDetails(
  id: string,
  shop: string
): Promise<{
  customerId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  note: string | null;
  customData: Record<string, unknown> | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewedBy: string | null;
} | null> {
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  const where = isDbOnly
    ? { id: registrationId!, shop }
    : { customerId: id, shop };

  const reg = await prisma.registration.findFirst({
    where,
    select: {
      customerId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      company: true,
      status: true,
      note: true,
      customData: true,
      createdAt: true,
      reviewedAt: true,
      reviewedBy: true,
    },
  });

  if (!reg) return null;
  return {
    customerId: reg.customerId,
    firstName: reg.firstName,
    lastName: reg.lastName,
    email: reg.email,
    phone: reg.phone,
    company: reg.company,
    status: reg.status,
    note: reg.note,
    customData: reg.customData as Record<string, unknown> | null,
    createdAt: reg.createdAt,
    reviewedAt: reg.reviewedAt,
    reviewedBy: reg.reviewedBy,
  };
}

// Lightweight version without customData (for faster initial page load)
export async function getRegistrationDetailsLite(
  id: string,
  shop: string
): Promise<{
  customerId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  note: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewedBy: string | null;
} | null> {
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  const where = isDbOnly
    ? { id: registrationId!, shop }
    : { customerId: id, shop };

  const reg = await prisma.registration.findFirst({
    where,
    select: {
      customerId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      company: true,
      status: true,
      note: true,
      createdAt: true,
      reviewedAt: true,
      reviewedBy: true,
    },
  });

  if (!reg) return null;
  return {
    customerId: reg.customerId,
    firstName: reg.firstName,
    lastName: reg.lastName,
    email: reg.email,
    phone: reg.phone,
    company: reg.company,
    status: reg.status,
    note: reg.note,
    createdAt: reg.createdAt,
    reviewedAt: reg.reviewedAt,
    reviewedBy: reg.reviewedBy,
  };
}

// ─── Update registration details (editable customer info) ───

export async function updateRegistrationDetails(
  id: string,
  shop: string,
  data: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string | null;
    company?: string | null;
    note?: string | null;
    status?: string;
    customData?: Record<string, unknown>;
  }
): Promise<{ error?: string }> {
  const isDbOnly = id.startsWith("db-");
  const where = isDbOnly ? { id: id.slice(3), shop } : { customerId: id, shop };

  const current = await prisma.registration.findFirst({
    where,
    select: { status: true },
  });
  const isApproved = current?.status === "approved";

  const updatePayload: Record<string, unknown> = {};
  if (data.firstName !== undefined) updatePayload.firstName = data.firstName.trim();
  if (data.lastName !== undefined) updatePayload.lastName = data.lastName.trim();
  if (data.email !== undefined && !isApproved) updatePayload.email = data.email.trim();
  if (data.phone !== undefined) updatePayload.phone = data.phone?.trim() || null;
  if (data.company !== undefined) updatePayload.company = data.company?.trim() || null;
  if (data.note !== undefined) updatePayload.note = data.note?.trim() || null;
  if (data.status !== undefined && ["pending", "approved", "denied"].includes(data.status)) {
    updatePayload.status = data.status;
  }
  if (data.customData !== undefined) updatePayload.customData = data.customData;

  if (Object.keys(updatePayload).length === 0) return {};

  try {
    await prisma.registration.updateMany({
      where,
      data: updatePayload,
    });
    return {};
  } catch (e) {
    console.error("updateRegistrationDetails failed:", e);
    return { error: "Failed to save changes" };
  }
}

/** Build MailingAddressInput for GraphQL from registration-style data (used when syncing address to Shopify). */
function buildAddressInputFromData(data: {
  firstName: string;
  lastName: string;
  phone?: string | null;
  company?: string | null;
  customData?: Record<string, unknown>;
}): Record<string, string> | null {
  const fields = extractRegistrationAddressFields({
    firstName: data.firstName,
    lastName: data.lastName,
    phone: data.phone ?? null,
    company: data.company ?? null,
    customData: data.customData ?? {},
  });
  if (!fields) return null;
  const addressInput = buildMailingAddressInputFromRegistrationFields(fields);
  return Object.keys(addressInput).length > 2 ? addressInput : null;
}

/** Update the Shopify customer record to match registration data (e.g. after editing in app). Includes note and default address. */
function normalizeShopifyCustomerGidForUpdate(customerId: string): string {
  const trimmed = customerId.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("gid://shopify/Customer/")) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `gid://shopify/Customer/${digits}` : trimmed;
}

export async function updateShopifyCustomer(
  admin: AdminGraphQL,
  shop: string,
  customerId: string,
  data: {
    firstName: string;
    lastName: string;
    phone?: string | null;
    note?: string | null;
    company?: string | null;
    customData?: Record<string, unknown>;
    labelMap?: Record<string, string> | null;
  }
): Promise<{ error?: string }> {
  const noteForShopify = await getNoteForShopifyCustomer(
    {
      note: data.note ?? null,
      company: data.company ?? null,
      customData: data.customData ?? {},
      shop,
    },
    shop,
    data.labelMap
  );
  try {
    const customerGid = normalizeShopifyCustomerGidForUpdate(customerId);
    if (!customerGid) return { error: "Missing Shopify customer id." };

    const res = await admin.graphql(
      `#graphql
      mutation customerUpdate($input: CustomerInput!) {
        customerUpdate(input: $input) {
          customer { id }
          userErrors { field message }
        }
      }`,
      {
        variables: {
          input: {
            id: customerGid,
            firstName: data.firstName,
            lastName: data.lastName,
            ...(data.phone != null && data.phone !== "" && { phone: data.phone }),
            note: noteForShopify ?? "",
          },
        },
      }
    );
    const json = await res.json();
    const payload = json?.data?.customerUpdate;
    if (payload?.userErrors?.length) {
      const msg = payload.userErrors.map((e: { message: string }) => e.message).join(". ");
      if (isProtectedCustomerDataError(msg)) {
        console.warn(
          "[Approvefy] Skipping Shopify customer profile sync (Protected Customer Data approval pending):",
          msg
        );
        return {};
      }
      return { error: formatShopifyCustomerError(msg) };
    }
    if (!payload?.customer) return { error: "Failed to update Shopify customer." };

    // Sync default address to Shopify (company, address, city, state, zip, country, phone).
    // Address failures are non-fatal — profile fields above already saved.
    const addressInput = buildAddressInputFromData(data);
    if (addressInput) {
      const addressSynced = await syncCustomerDefaultAddress(admin, customerGid, addressInput);
      if (!addressSynced) {
        console.warn(
          "[Approvefy] Could not sync default address to Shopify for",
          customerGid,
          "— profile fields were still updated."
        );
      }
    }
    return {};
  } catch (e) {
    console.error("updateShopifyCustomer failed:", e);
    return { error: "Failed to update Shopify customer." };
  }
}

async function syncCustomerDefaultAddress(
  admin: AdminGraphQL,
  customerGid: string,
  addressInput: Record<string, string>,
): Promise<boolean> {
  try {
    const custRes = await admin.graphql(
      `#graphql
      query getCustomerDefaultAddress($id: ID!) {
        customer(id: $id) {
          defaultAddress { id }
        }
      }`,
      { variables: { id: customerGid } }
    );
    const custJson = await custRes.json();
    const defaultAddressId = custJson?.data?.customer?.defaultAddress?.id ?? null;

    const tryAddress = async (address: Record<string, string>): Promise<boolean> => {
      if (defaultAddressId) {
        const addrUpdateRes = await admin.graphql(
          `#graphql
          mutation customerAddressUpdate($customerId: ID!, $addressId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) {
            customerAddressUpdate(customerId: $customerId, addressId: $addressId, address: $address, setAsDefault: $setAsDefault) {
              userErrors { field message }
            }
          }`,
          {
            variables: {
              customerId: customerGid,
              addressId: defaultAddressId,
              address,
              setAsDefault: true,
            },
          }
        );
        const addrUpdateJson = await addrUpdateRes.json();
        const addrErrors = addrUpdateJson?.data?.customerAddressUpdate?.userErrors;
        if (addrErrors?.length) {
          console.warn("[Approvefy] customerAddressUpdate userErrors:", addrErrors);
        }
        return !addrErrors?.length;
      }
      const addrCreateRes = await admin.graphql(
        `#graphql
        mutation customerAddressCreate($customerId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) {
          customerAddressCreate(customerId: $customerId, address: $address, setAsDefault: $setAsDefault) {
            userErrors { field message }
          }
        }`,
        {
          variables: {
            customerId: customerGid,
            address,
            setAsDefault: true,
          },
        }
      );
      const addrCreateJson = await addrCreateRes.json();
      const createErrors = addrCreateJson?.data?.customerAddressCreate?.userErrors;
      if (createErrors?.length) {
        console.warn("[Approvefy] customerAddressCreate userErrors:", createErrors);
      }
      return !createErrors?.length;
    };

    for (const variant of buildAddressSyncVariants(addressInput)) {
      if (await tryAddress(variant)) return true;
    }

    return false;
  } catch (e) {
    console.warn("[Approvefy] syncCustomerDefaultAddress failed:", e);
    return false;
  }
}

// ─── Get registration email (for db-* ids) ───

export async function getRegistrationEmail(dbId: string, shop?: string): Promise<string | null> {
  if (!dbId.startsWith("db-")) return null;
  const registrationId = dbId.slice(3);
  const reg = await prisma.registration.findFirst({
    where: shop ? { id: registrationId, shop } : { id: registrationId },
    select: { email: true },
  });
  return reg?.email ?? null;
}

type NotificationRecipient = {
  email: string | null;
  firstName: string | null;
};

/** Get customer email + first name in one lookup (tenant-scoped DB first, Shopify fallback). */
export async function getCustomerNotificationRecipient(
  admin: AdminGraphQL,
  shop: string,
  customerId: string
): Promise<NotificationRecipient> {
  if (customerId.startsWith("db-")) {
    const registrationId = customerId.slice(3);
    const reg = await prisma.registration.findFirst({
      where: { id: registrationId, shop },
      select: { email: true, firstName: true },
    });
    return {
      email: typeof reg?.email === "string" && reg.email.trim() ? reg.email : null,
      firstName:
        typeof reg?.firstName === "string" && reg.firstName.trim()
          ? reg.firstName.trim()
          : null,
    };
  }

  const reg = await prisma.registration.findFirst({
    where: { shop, customerId },
    select: { email: true, firstName: true },
    orderBy: { createdAt: "desc" },
  });
  if (reg?.email?.trim()) {
    return {
      email: reg.email,
      firstName: reg.firstName?.trim() || null,
    };
  }

  try {
    const res = await admin.graphql(
      `#graphql
      query getCustomerEmailAndFirstName($id: ID!) {
        customer(id: $id) {
          email
          firstName
        }
      }`,
      { variables: { id: customerId } }
    );
    const data = await res.json();
    const email = data?.data?.customer?.email;
    const firstName = data?.data?.customer?.firstName;
    return {
      email: typeof email === "string" && email.trim() ? email : null,
      firstName: typeof firstName === "string" && firstName.trim() ? firstName.trim() : null,
    };
  } catch {
    return { email: null, firstName: null };
  }
}

/** Get customer email for rejection notification (from Registration or Shopify). */
export async function getCustomerEmailForRejection(
  admin: AdminGraphQL,
  shop: string,
  customerId: string
): Promise<string | null> {
  const recipient = await getCustomerNotificationRecipient(admin, shop, customerId);
  return recipient.email;
}

/** Get customer first name for approval/rejection emails. */
export async function getCustomerFirstNameForEmail(
  admin: AdminGraphQL,
  shop: string,
  customerId: string
): Promise<string | null> {
  const recipient = await getCustomerNotificationRecipient(admin, shop, customerId);
  return recipient.firstName;
}

// ─── Delete Customer ───
// deleteMode: "shopify" = Shopify only, "app" = app DB only, "both" = Shopify customer + company + app DB

function normalizeShopifyCompanyGid(companyId: string): string {
  const trimmed = companyId.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("gid://shopify/Company/")) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `gid://shopify/Company/${digits}` : trimmed;
}

function registrationCustomerIdVariants(customerId: string): string[] {
  const trimmed = customerId.trim();
  if (!trimmed) return [];
  const variants = new Set<string>([trimmed]);
  if (trimmed.startsWith("gid://shopify/Customer/")) {
    const digits = trimmed.slice("gid://shopify/Customer/".length);
    if (digits) variants.add(digits);
  } else {
    const digits = trimmed.replace(/\D/g, "");
    if (digits) variants.add(`gid://shopify/Customer/${digits}`);
  }
  return [...variants];
}

async function resolveCompanyIdsFromShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string,
): Promise<string[]> {
  try {
    const res = await admin.graphql(
      `#graphql
      query CompanyIdsFromCustomer($id: ID!) {
        customer(id: $id) {
          companyContactProfiles {
            company { id }
          }
        }
      }`,
      { variables: { id: customerGid } },
    );
    const data = await res.json();
    const profiles = data.data?.customer?.companyContactProfiles as
      | Array<{ company?: { id?: string } }>
      | undefined;
    if (!Array.isArray(profiles)) return [];
    return profiles
      .map((p) => normalizeShopifyCompanyGid(p?.company?.id || ""))
      .filter(Boolean);
  } catch (e) {
    console.warn("[Approvefy] Could not resolve company from customer:", customerGid, e);
    return [];
  }
}

async function deleteShopifyCompanyById(admin: AdminGraphQL, companyGid: string): Promise<void> {
  try {
    // Safe company deletion guard (Phase 08A): never delete shared companies with >1 contact or existing orders.
    const inspectRes = await admin.graphql(
      `#graphql
      query inspectCompanyBeforeDelete($id: ID!) {
        company(id: $id) {
          id
          contactCount
          ordersCount {
            count
          }
        }
      }`,
      { variables: { id: companyGid } },
    );
    const inspectJson = await inspectRes.json();
    const company = inspectJson?.data?.company as
      | { id?: string; contactCount?: number; ordersCount?: { count?: number } }
      | null
      | undefined;
    if (!company) return;
    const contactCount = typeof company.contactCount === "number" ? company.contactCount : 0;
    const ordersCount = typeof company.ordersCount?.count === "number" ? company.ordersCount.count : 0;
    if (contactCount > 1 || ordersCount > 0) {
      console.warn(
        `[Approvefy] Skipped companyDelete for ${companyGid} (safe guard: contactCount=${contactCount}, ordersCount=${ordersCount})`,
      );
      return;
    }

    const res = await admin.graphql(
      `#graphql
      mutation companyDelete($id: ID!) {
        companyDelete(id: $id) {
          deletedCompanyId
          userErrors { field message }
        }
      }`,
      { variables: { id: companyGid } },
    );
    const json = await res.json();
    const errors = json?.data?.companyDelete?.userErrors as
      | Array<{ message?: string }>
      | undefined;
    if (errors?.length) {
      console.warn(
        "[Approvefy] companyDelete userErrors for",
        companyGid,
        errors.map((e) => e.message).filter(Boolean).join("; "),
      );
      return;
    }
  } catch (e) {
    console.warn("[Approvefy] companyDelete failed for", companyGid, sanitizeErrorForLog(e));
  }
}

async function deleteShopifyCustomerById(admin: AdminGraphQL, customerGid: string): Promise<void> {
  try {
    const res = await admin.graphql(
      `#graphql
      mutation customerDelete($id: ID!) {
        customerDelete(input: { id: $id }) {
          deletedCustomerId
          userErrors { field message }
        }
      }`,
      { variables: { id: customerGid } },
    );
    const json = await res.json();
    const errors = json?.data?.customerDelete?.userErrors as
      | Array<{ message?: string }>
      | undefined;
    if (errors?.length) {
      console.warn(
        "[Approvefy] customerDelete userErrors for",
        customerGid,
        errors.map((e) => e.message).filter(Boolean).join("; "),
      );
      return;
    }
    console.log(`Customer ${customerGid} deleted from Shopify`);
  } catch (e) {
    console.warn("[Approvefy] customerDelete failed for", customerGid, e);
  }
}

export async function deleteCustomer(
  admin: AdminGraphQL,
  id: string,
  deleteMode: "shopify" | "app" | "both" = "both",
  shop?: string
): Promise<void> {
  const normalizedShop = shop?.trim() || "";
  if (!normalizedShop) {
    throw new Error("Shop context is required to delete a registration.");
  }
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  type RegRow = {
    id: string;
    shop: string;
    customerId: string | null;
    customData: unknown;
  };

  let regs: RegRow[] = [];
  if (isDbOnly && registrationId) {
    const row = await prisma.registration.findFirst({
      where: { id: registrationId, shop: normalizedShop },
      select: { id: true, shop: true, customerId: true, customData: true },
    });
    if (!row) {
      throw new Error("Registration not found.");
    }
    regs = [row];
  } else {
    const customerIdVariants = registrationCustomerIdVariants(id);
    regs = await prisma.registration.findMany({
      where: { shop: normalizedShop, customerId: { in: customerIdVariants } },
      select: { id: true, shop: true, customerId: true, customData: true },
    });
  }

  const shopForAnalyticsInvalidation = regs[0]?.shop ?? normalizedShop;

  // Delete from Shopify (customer + linked B2B company)
  if (deleteMode === "shopify" || deleteMode === "both") {
    const companyIds = new Set<string>();
    const customerIds = new Set<string>();

    for (const reg of regs) {
      const settings = readB2bCompanyAdminSettings(reg.customData);
      const companyGid = normalizeShopifyCompanyGid(settings.shopifyCompanyId);
      if (companyGid) companyIds.add(companyGid);

      const linkedCustomerGid = normalizeShopifyCustomerGidForUpdate(reg.customerId || "");
      if (linkedCustomerGid) customerIds.add(linkedCustomerGid);
    }

    if (!isDbOnly) {
      const listCustomerGid = normalizeShopifyCustomerGidForUpdate(id);
      if (listCustomerGid) customerIds.add(listCustomerGid);
    }

    // Fallback: company id may be missing from customData — resolve via customer profiles.
    for (const customerGid of customerIds) {
      const resolved = await resolveCompanyIdsFromShopifyCustomer(admin, customerGid);
      for (const companyGid of resolved) companyIds.add(companyGid);
    }

    // Company first, then customer (company contacts reference the customer).
    for (const companyGid of companyIds) {
      await deleteShopifyCompanyById(admin, companyGid);
    }
    for (const customerGid of customerIds) {
      await deleteShopifyCustomerById(admin, customerGid);
    }
  }

  // Delete from app DB (and Supabase b2b-uploads files for those registrations — strictly tenant-scoped)
  if (deleteMode === "app" || deleteMode === "both") {
    try {
      await Promise.all(
        regs.map(async (reg) => {
          if (reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)) {
            await deleteSupabaseFilesFromCustomData(reg.customData as Record<string, unknown>);
          }
        }),
      );
      if (regs.length > 0) {
        await prisma.registration.deleteMany({
          where: { shop: normalizedShop, id: { in: regs.map((r) => r.id) } },
        });
      }
      console.log(`Customer ${id} deleted from app DB`);
      if (shopForAnalyticsInvalidation) {
        invalidateAnalyticsCache(shopForAnalyticsInvalidation);
      }
    } catch {
      /* registration may not exist in DB */
    }
  }
}

export { getAnalytics } from "./registration-analytics.server";
export type { AnalyticsResponse } from "./registration-analytics.server";