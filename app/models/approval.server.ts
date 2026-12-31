/**
 * Approvefy Model
 * Handles all GraphQL operations + database persistence for B2B customer approval workflow.
 */

import prisma from "../db.server";
import { invalidateAnalyticsCache } from "./registration-analytics.server";
import { deleteShopRegistrations } from "../lib/registration-delete.server";
import { deleteSupabaseFilesFromCustomData } from "../lib/supabase.server";
import { formatNoteForShopify, isFileUploadValue, shouldOmitFromShopifyCustomerNote } from "../lib/format-note";
import {
  buildCustomDataLabels,
  buildNoteEligibleApiKeys,
  getRegistrationFormFieldsForNote,
  SHOPIFY_NATIVE_CUSTOM_DATA_KEYS,
  type FormFieldForLabels,
} from "../lib/form-config-labels.server";
import {
  hydrateCustomDataAliasesOntoCanonicalKeys,
  isUnresolvedLegacyCustomDataKey,
  type CustomFieldHydrateMeta,
} from "../lib/custom-field-key-compat";
import { normalizeRegistrationPhone } from "../lib/registration-phone";
import {
  parseCustomerApprovalSettings,
  readApprovalModeFromParsedSettings,
} from "../lib/customer-approval-settings.server";
import { CACHE_TTL, getCache, setCache, shopKey, invalidateCache } from "../lib/cache.server";
import { getCachedAppSettings } from "../lib/cached-settings.server";
import { syncCustomerPriceAccessBestEffort } from "../lib/price-visibility.server";
import { dedupeRequestInflight } from "../lib/request-inflight.server";
import { getMerchantPlanForShop } from "../lib/merchant-plan.server";
import {
  extractFormCustomerTagsFromCustomData,
  extractFormTypeFromCustomData,
  mergeUniqueCustomerTags,
} from "../lib/form-customer-tags";
import { normalizeAddressRegionForShopify } from "../lib/international-address";
import {
  getMarketingOptIns,
  WHATSAPP_MARKETING_TAG,
  type MarketingOptIns,
} from "../lib/marketing-consent";
import { readB2bCompanyAdminSettings } from "../lib/b2b-company-admin-settings";
import {
  normalizeShopifyCustomerIdentifiers,
  readRegistrationCompanyIds,
  readRegistrationType,
  shopifyCustomerIdsMatch,
} from "../lib/b2b-persistence.server";
import {
  applyRegistrationListFilters,
  REGISTRATION_LIST_ORDER_ASC,
  REGISTRATION_LIST_ORDER_DESC,
} from "../lib/registration-list-query";
import {
  executeRejectionOrRevocation,
  reconcileCompanyRegistration,
} from "../lib/b2b-approval-engine.server";
import { resolveClassicCustomerActivation } from "../lib/classic-account-activation.server";
import {
  activateNewClassicCustomerWithStoredPassword,
  assertStoredRegistrationPasswordUsable,
  deleteStoredRegistrationPassword,
  markCreatedCustomerForPasswordActivation,
  registrationCreatedCustomerForPasswordActivation,
} from "../lib/legacy-password-approval.server";
import { isStoredRegistrationPassword } from "../lib/legacy-password-workflow";

/** Stops approval with an explanation when a stored password meets a pre-existing customer. */
async function rejectStoredPasswordForExistingCustomer(
  admin: AdminGraphQL,
  shop: string,
  registrationId: string,
  customerGid: string,
  storedPassword: unknown,
): Promise<void> {
  if (!isStoredRegistrationPassword(storedPassword)) return;
  await activateNewClassicCustomerWithStoredPassword({
    admin,
    shop,
    registrationId,
    customerGid,
    createdNewCustomer: false,
  });
}
import type { AuditActorType } from "../lib/approval-audit.server";
import { getValidOfflineAccessTokenForShop } from "../lib/offline-admin.server";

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
/**
 * Offline Admin access token for the shop.
 *
 * Uses the Shopify app SDK offline lifecycle (`unauthenticated.admin`), which
 * refreshes expiring offline tokens via the stored refresh token. Do not read
 * raw `Session.accessToken` for Admin API calls when
 * `future.expiringOfflineAccessTokens` is enabled.
 */
export async function getOfflineAccessTokenForShop(shop: string): Promise<string | null> {
  return getValidOfflineAccessTokenForShop(shop);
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

  const rawCd =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};

  const shopKey = shop ?? reg.shop ?? null;
  const formFields = shopKey ? await getRegistrationFormFieldsForNote(shopKey, rawCd) : [];
  // In-memory hydrate only (read-only vs DB). Unique-slug legacy → canonical when unambiguous.
  const hydrateMeta: CustomFieldHydrateMeta = { claimedLegacyKeys: new Set() };
  const cd =
    formFields.length > 0
      ? hydrateCustomDataAliasesOntoCanonicalKeys(rawCd, formFields, hydrateMeta)
      : rawCd;
  const noteEligibleKeys =
    formFields.length > 0 ? buildNoteEligibleApiKeys(formFields) : null;
  const coveredLegacyAliases = hydrateMeta.claimedLegacyKeys;

  for (const [rawKey, value] of Object.entries(cd)) {
    if (value == null || value === "") continue;
    const key = String(rawKey);
    const lower = key.toLowerCase();
    if (shouldOmitFromShopifyCustomerNote(key)) continue;
    if (isFileUploadValue(value)) continue;
    if (lower.includes("file") && lower.includes("upload")) continue;
    // Prefer canonical key when hydrate copied an unambiguous legacy value onto it.
    if (coveredLegacyAliases.has(key)) continue;

    const alwaysInclude = NOTE_ALWAYS_INCLUDE_KEYS.has(key) || NOTE_ALWAYS_INCLUDE_KEYS.has(lower);
    if (!alwaysInclude) {
      if (noteEligibleKeys) {
        if (!noteEligibleKeys.has(key) && !isUnresolvedLegacyCustomDataKey(key)) continue;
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
  address2: string;
  city: string;
  province: string;
  zip: string;
  country: string;
  company: string;
  phone: string;
  first_name: string;
  last_name: string;
};

export function extractRegistrationAddressFields(reg: {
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
  const address2 = readRegistrationCustomDataString(cd, ["address2", "address_2", "addressLine2", "address_line_2"]);
  const city = readRegistrationCustomDataString(cd, ["city"]);
  const province = readRegistrationCustomDataString(cd, ["state", "province", "region"]);
  const zip = readRegistrationCustomDataString(cd, ["zipCode", "zip_code", "zip", "postalCode", "postal_code"]);
  const country = readRegistrationCustomDataString(cd, ["country", "countryCode"]);
  const company = (reg.company?.trim() || readRegistrationCustomDataString(cd, ["company"])) || "";
  const phone = reg.phone?.trim() || readRegistrationCustomDataString(cd, ["phone"]) || "";
  const hasStreetOrLocation = Boolean(address1 || address2 || city || province || zip || country);
  const hasAny = hasStreetOrLocation || company || phone;
  if (!hasAny) return null;
  return {
    address1,
    address2,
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

/**
 * Build Admin GraphQL MailingAddressInput from registration fields.
 * Schema (2026-04+): MailingAddressInput accepts provinceCode only + countryCode — never send legacy `province` / `country`.
 * Returns `null` when an explicit country cannot be represented in Shopify's `CountryCode` enum (`AQ` or invalid)
 * so we never silently assign the store's home country or retain a stale country on `customerAddressUpdate`.
 */
export function buildMailingAddressInputFromRegistrationFields(
  fields: RegistrationAddressFields,
): Record<string, string> | null {
  const region = normalizeAddressRegionForShopify(
    fields.country,
    fields.province,
  );
  if (region.unsupportedCountry) {
    return null;
  }
  const { countryCode, provinceCode, isUsTerritory } = region;
  const effectiveCity =
    fields.city ||
    (isUsTerritory && fields.province && fields.province.trim().toUpperCase() !== provinceCode
      ? fields.province.trim()
      : "");
  const addressInput: Record<string, string> = {
    firstName: fields.first_name,
    lastName: fields.last_name,
    ...(fields.address1 && { address1: fields.address1 }),
    ...(fields.address2 && { address2: fields.address2 }),
    ...(effectiveCity && { city: effectiveCity }),
    ...(fields.zip && { zip: fields.zip }),
    ...(countryCode && { countryCode }),
    ...(fields.company && { company: fields.company }),
    ...(fields.phone && { phone: fields.phone }),
    ...(provinceCode && { provinceCode }),
  };
  return addressInput;
}

export function buildAddressSyncVariants(addressInput: Record<string, string>): Record<string, string>[] {
  const hasStreetData = Boolean(
    addressInput.address1 || addressInput.address2 || addressInput.city || addressInput.zip || addressInput.provinceCode,
  );
  const variants: Record<string, string>[] = [addressInput];

  // Never strip provinceCode when it encodes a US territory (PR, GU, VI, AS, MP, FM, MH, PW),
  // otherwise a territory address would silently degrade into a mainland US address.
  const isTerritorySubdivision =
    addressInput.countryCode === "US" &&
    Boolean(
      addressInput.provinceCode &&
        /^(?:AS|FM|GU|MH|MP|PR|PW|VI)$/.test(addressInput.provinceCode),
    );
  if (addressInput.provinceCode && !isTerritorySubdivision) {
    const withoutProvince = { ...addressInput };
    delete withoutProvince.provinceCode;
    variants.push(withoutProvince);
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

function marketingTagsToAdd(optIns: MarketingOptIns): string[] {
  // Keep tag as a secondary signal; native WhatsApp consent is applied separately when API supports it.
  return optIns.whatsapp ? [WHATSAPP_MARKETING_TAG] : [];
}

type MarketingConsentState = "SUBSCRIBED" | "UNSUBSCRIBED";

function marketingStateForOptIn(optedIn: boolean): MarketingConsentState {
  return optedIn ? "SUBSCRIBED" : "UNSUBSCRIBED";
}

/**
 * Sync email / SMS / WhatsApp marketing consent on a Shopify customer via Admin GraphQL.
 *
 * Modes:
 * - `explicit_opt_in_only` (default): approval / registration sync — only write SUBSCRIBED for
 *   checked channels. Never push UNSUBSCRIBED for unchecked boxes (preserves existing Shopify consent).
 * - `full_sync`: Admin customer Save — checked → SUBSCRIBED, unchecked → UNSUBSCRIBED.
 */
export async function applyMarketingConsentToShopifyCustomer(
  admin: AdminGraphQL,
  customerGid: string,
  optIns: MarketingOptIns,
  hasPhone: boolean,
  _opts?: {
    shopDomain?: string;
    accessToken?: string;
    mode?: "explicit_opt_in_only" | "full_sync";
  },
): Promise<void> {
  const id = (customerGid || "").trim();
  if (!id.startsWith("gid://shopify/Customer/")) return;
  const mode = _opts?.mode === "full_sync" ? "full_sync" : "explicit_opt_in_only";
  const shouldWriteChannel = (optedIn: boolean) =>
    mode === "full_sync" ? true : optedIn === true;

  let emailOk = !shouldWriteChannel(optIns.email);
  if (shouldWriteChannel(optIns.email)) {
    const emailState = marketingStateForOptIn(optIns.email);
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
    if (!emailOk) {
      console.warn("[Approvefy] email marketing consent was not applied for", id);
    }
  }

  if (hasPhone && shouldWriteChannel(optIns.sms)) {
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
  } else if (optIns.sms && !hasPhone) {
    console.warn("[Approvefy] SMS marketing opt-in skipped — customer has no phone number.");
  }

  if (hasPhone && shouldWriteChannel(optIns.whatsapp)) {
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

    // Phase 07: Always use the unified stable Admin GraphQL client (never fall back to "unstable" or REST).
    for (const consent of consentInputVariants) {
      whatsappOk = await tryWhatsApp(async () => {
        const res = await admin.graphql(whatsappMutation, {
          variables: { input: { customerId: id, whatsAppMarketingConsent: consent } },
        });
        return (await res.json()) as Record<string, unknown>;
      });
      if (whatsappOk) break;
    }

    if (!whatsappOk) {
      console.warn("[Approvefy] WhatsApp marketing consent was not applied for", id);
    }
  } else if (optIns.whatsapp && !hasPhone) {
    console.warn("[Approvefy] WhatsApp marketing opt-in skipped — customer has no phone number.");
  }

  // Tags: approval never removes WhatsApp tag on unchecked; admin full_sync may remove.
  if (mode === "full_sync") {
    await mutateCustomerTags(
      admin,
      id,
      optIns.whatsapp ? [] : [WHATSAPP_MARKETING_TAG],
      optIns.whatsapp ? [WHATSAPP_MARKETING_TAG] : [],
    );
  } else if (optIns.whatsapp) {
    await mutateCustomerTags(admin, id, [], [WHATSAPP_MARKETING_TAG]);
  }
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
    // Select only `id` — Customer.email is Level 2 Protected Customer Data and is
    // redacted when PCD email access is not approved. Shopify's email: search already
    // scopes the result set; a single hit is treated as the match.
    const runQuery = async (
      query: string
    ): Promise<Array<{ id: string }>> => {
      const res = await admin.graphql(
        `#graphql
        query ($query: String!) {
          customers(first: 25, query: $query) {
            edges { node { id } }
          }
        }`,
        { variables: { query } }
      );
      const data = await res.json();
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        const fatal = data.errors.filter((e: { message?: string }) => {
          const m = String(e?.message ?? "").toLowerCase();
          return !(
            m.includes("not approved to use the") ||
            m.includes("not approved to use")
          );
        });
        if (fatal.length > 0) return [];
      }
      const edges: Array<{ node: { id: string } }> =
        data.data?.customers?.edges ?? [];
      return edges.map((e) => e.node).filter((n) => !!n?.id);
    };

    const pickMatch = (nodes: Array<{ id: string }>): string | null => {
      if (nodes.length === 0) return null;
      // Without readable email, only accept an unambiguous single search hit.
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
  shop: string,
  customerGid: string,
  registrationId: string,
  tagsToApply: string[]
): Promise<void> {
  const current = await prisma.registration.findFirst({
    where: { id: registrationId, shop },
    select: { status: true },
  });
  // Background list reconcile must never overwrite a newer merchant decision.
  if (!current || current.status !== "pending") return;

  await mutateCustomerTags(admin, customerGid, ["status:pending", "status:denied"], tagsToApply);
  const written = await prisma.registration.updateMany({
    where: { id: registrationId, shop, status: "pending" },
    data: {
      status: "approved",
      reviewedAt: new Date(),
      passwordHash: null,
      customerId: customerGid,
    },
  });
  if (written.count > 0) return;

  const latest = await prisma.registration.findFirst({
    where: { id: registrationId, shop },
    select: { status: true },
  });
  if (latest?.status === "denied") {
    await mutateCustomerTags(admin, customerGid, tagsToApply, ["status:denied"]).catch(() => {});
  }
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

/**
 * Phase 06: Map registration answers → Shopify CUSTOMER metafields after approval.
 * Best-effort; never fails the approval lifecycle. Status stored in workflow meta.
 */
async function syncMappedCustomerMetafieldsAfterApproval(
  admin: AdminGraphQL,
  opts: {
    shop: string;
    registrationId: string;
    customerGid: string;
    registration: {
      email?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      phone?: string | null;
      company?: string | null;
      customData: unknown;
      status?: string | null;
    };
  },
): Promise<void> {
  try {
    const { syncCustomerMetafieldsAfterApprovalBestEffort } = await import(
      "../lib/customer-metafield-sync.server"
    );
    const formFields = await getRegistrationFormFieldsForNote(
      opts.shop,
      opts.registration.customData,
    );
    await syncCustomerMetafieldsAfterApprovalBestEffort(admin, {
      shop: opts.shop,
      registrationId: opts.registrationId,
      customerGidOrId: opts.customerGid,
      registration: {
        ...opts.registration,
        status: opts.registration.status ?? "approved",
      },
      formFields: formFields as unknown as Array<Record<string, unknown>>,
    });
  } catch (err) {
    console.warn("[Approvefy] customer metafield sync hook skipped:", err);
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
    email?: string | null;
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

  await tagOnlyApproveLinkedRegistration(admin, reg.shop, customerGid, registrationId, tagsToApply);

  await syncMappedCustomerMetafieldsAfterApproval(admin, {
    shop: reg.shop,
    registrationId,
    customerGid,
    registration: {
      email: reg.email,
      firstName: reg.firstName,
      lastName: reg.lastName,
      phone: reg.phone,
      company: reg.company,
      customData: reg.customData,
      status: "approved",
    },
  });
  syncCustomerPriceAccessBestEffort(admin, {
    shop: reg.shop,
    registrationId,
    customerGid,
  });
}

/** Phase 07: GraphQL-only customer email lookup (deprecated REST /customers/search.json removed). */
async function resolveExistingCustomerGidByEmail(
  admin: AdminGraphQL,
  email: string,
  _shopDomain?: string,
  _accessToken?: string
): Promise<string | null> {
  return findShopifyCustomerGidByEmailIfUnique(admin, email);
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
  updatedAt: string;
  /** Phase 04 workflow state & safe diagnostics (additive, backward compatible). */
  approvalState?: string | null;
  approvalError?: string | null;
  approvalVerifiedAt?: string | null;
  approvalLeaseExpiresAt?: string | null;
  shopifyCompanyId?: string | null;
  shopifyCompanyLocationId?: string | null;
  shopifyCompanyContactId?: string | null;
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
  options?: { skipCount?: boolean; knownTotal?: number },
): Promise<CustomersResponse> {
  const inflightKey = [
    shop,
    query,
    status,
    from || "",
    to || "",
    String(limit),
    String(page),
    cursor || "",
    direction,
    formType || "",
    options?.skipCount ? "1" : "0",
    options?.knownTotal ?? "",
  ].join("|");
  return dedupeRequestInflight("customers-list", inflightKey, () =>
    getCustomersOnce(shop, query, status, from, to, limit, page, cursor, direction, formType, options),
  );
}

async function getCustomersOnce(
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
  options?: { skipCount?: boolean; knownTotal?: number },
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
      updatedAt: true,
      registrationType: true,
      approvalState: true,
      approvalError: true,
      approvalVerifiedAt: true,
      approvalLeaseExpiresAt: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
    } as const;

    // Without a cursor, page>1 would silently re-return page 1 — force first page.
    const effectivePage = cursorId ? page : 1;

    const findManyPromise =
      cursorId && direction === "backward"
        ? prisma.registration
            .findMany({
              where,
              orderBy: REGISTRATION_LIST_ORDER_ASC,
              take,
              cursor: { id: cursorId },
              skip: 1,
              select: listSelect,
            })
            .then((rows) => rows.reverse())
        : prisma.registration.findMany({
            where,
            orderBy: REGISTRATION_LIST_ORDER_DESC,
            take,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            select: listSelect,
          });

    let dbCustomers: Awaited<typeof findManyPromise>;
    let totalCount: number;
    if (typeof options?.knownTotal === "number" && Number.isFinite(options.knownTotal)) {
      dbCustomers = await findManyPromise;
      totalCount = Math.max(0, Math.floor(options.knownTotal));
    } else if (options?.skipCount) {
      dbCustomers = await findManyPromise;
      totalCount = dbCustomers.length;
    } else if (!cursorId && effectivePage === 1) {
      const [rows, count] = await Promise.all([
        findManyPromise,
        prisma.registration.count({ where }),
      ]);
      dbCustomers = rows;
      totalCount = rows.length < take ? rows.length : count;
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
      const companyIds = readRegistrationCompanyIds(c);
      return {
        registrationId: c.id,
        id: c.customerId || `db-${c.id}`,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email,
        company: c.company ?? null,
        phone: c.phone ?? null,
        formType: readRegistrationType(c) ?? "wholesale",
        tags: [`status:${tagStatus}`],
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        approvalState: c.approvalState ?? null,
        approvalError: c.approvalError ?? null,
        approvalVerifiedAt: c.approvalVerifiedAt ? c.approvalVerifiedAt.toISOString() : null,
        approvalLeaseExpiresAt: c.approvalLeaseExpiresAt
          ? c.approvalLeaseExpiresAt.toISOString()
          : null,
        shopifyCompanyId: companyIds.shopifyCompanyId,
        shopifyCompanyLocationId: companyIds.shopifyCompanyLocationId,
        shopifyCompanyContactId: companyIds.shopifyCompanyContactId,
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
    // A stored password needs the full approval path to activate the account.
    if (isStoredRegistrationPassword(reg.passwordHash)) return false;
    // Never auto-reconcile B2B company registrations purely via email/tag lookup (must run full company approval).
    if (extractFormTypeFromCustomData(reg.customData) === "company") {
      await reconcileCompanyRegistration(admin, {
        shop,
        registrationId,
        actorType: "system",
        persistFindings: true,
      }).catch(() => {});
      return false;
    }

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
        passwordHash: true,
      },
    });
    if (!reg || reg.shop.trim().toLowerCase() !== shop.trim().toLowerCase()) return false;
    if (reg.status === "approved") return true;
    if (reg.status !== "pending") return false;
    if (isStoredRegistrationPassword(reg.passwordHash)) return false;
    // Never auto-reconcile B2B company registrations purely via customer tag check.
    if (extractFormTypeFromCustomData(reg.customData) === "company") return false;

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
export async function getCustomerApprovalModeForShop(
  shop: string,
): Promise<"auto" | "manual" | "conditional"> {
  const cacheKey = shopKey(shop, "approvalMode");
  if (shop) {
    const cached = getCache<"auto" | "manual" | "conditional">(cacheKey);
    if (cached) return cached;
  }
  let mode: "auto" | "manual" | "conditional" = "manual";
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
  /** Phase 04 audit & workflow options (additive). */
  actorType?: AuditActorType;
  actorId?: string | null;
  operationId?: string;
  sendNotification?: boolean;
  companyResolution?: {
    selectedCompanyId?: string | null;
    selectedCompanyLocationId?: string | null;
    createSeparateCompany?: boolean;
  };
  /**
   * Shopify Flow approval method. Defaults from actorType
   * (`auto_approval` → automatic, else manual). Pass `bulk` from bulk actions.
   */
  flowApprovalMethod?: "manual" | "automatic" | "bulk";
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
  operationId?: string;
  approvalState?: string;
  notificationHandled?: boolean;
}> {
  const baseTags = opts?.approvedTags ?? (await getApprovedTags(shopDomain || ""));
  let tagsToApply = baseTags.length > 0 ? baseTags : ["status:approved"];
  const labelMap = opts?.customDataLabels ?? null;
  let shopifyCustomerId = "";

  const normalizedShopDomain = (shopDomain || "").trim();
  if (!normalizedShopDomain) {
    throw new Error("Shop tenant is required to approve a customer.");
  }

  const flowApprovalMethod =
    opts?.flowApprovalMethod ??
    (opts?.actorType === "auto_approval" ? "automatic" : "manual");
  const isAutoFlow = flowApprovalMethod === "automatic";

  const emitApprovedFlow = async (args: {
    registrationId: string;
    previousStatus: string;
    customerGidOrId?: string | null;
    customData?: unknown;
  }) => {
    try {
      const {
        enqueueFlowOutboxForCurrentStatus,
        scheduleFlowOutboxDrainBestEffort,
        runFlowOutboxDrainBatch,
      } = await import("../lib/shopify-flow-outbox.server");
      await enqueueFlowOutboxForCurrentStatus({
        shop: normalizedShopDomain,
        registrationId: args.registrationId,
        kind: "approved",
        fromStatus: args.previousStatus,
        toStatus: "approved",
        approvalMethod: flowApprovalMethod,
        customerGidOrId: args.customerGidOrId,
        customData: args.customData,
        actorType: opts?.actorType ?? "merchant_admin",
        actorId: opts?.actorId ?? null,
      });
      if (isAutoFlow) {
        scheduleFlowOutboxDrainBestEffort({ shop: normalizedShopDomain, limit: 8 });
      } else {
        await runFlowOutboxDrainBatch({
          shop: normalizedShopDomain,
          limit: 8,
          concurrency: 1,
        }).catch(() => {});
      }
    } catch (flowErr) {
      console.warn("[FlowOutbox] approved enqueue skipped:", flowErr);
    }
  };

  if (id.startsWith("db-")) {
    const registrationId = id.slice(3);
    const reg = await prisma.registration.findFirst({
      where: { id: registrationId, shop: normalizedShopDomain },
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
      const companyResult = await approveCompanyRegistration(
        admin,
        registrationId,
        { ...effectiveReg, shop: reg.shop },
        tagsToApply,
        {
          shopDomain: shopDomain || reg.shop,
          accessToken,
          actorType: opts?.actorType ?? "merchant_admin",
          actorId: opts?.actorId ?? null,
          operationId: opts?.operationId,
          sendNotification: opts?.sendNotification ?? false,
          companyResolution: opts?.companyResolution,
        },
      );
      // Phase 07: Admin GraphQL customerCreate cannot set a password.
      // Classic customers activate the Shopify account, then use native login.
      // Do not regenerate after the company engine already emailed an activation URL:
      // Shopify invalidates the previous URL when a new one is generated.
      const companyActivation =
        !companyResult.notificationHandled && companyResult.customerGid
          ? await resolveClassicCustomerActivation(admin, companyResult.customerGid, {
              shop: normalizedShopDomain,
              registrationStatus: "approved",
            })
          : { activationUrl: null };
      await emitApprovedFlow({
        registrationId,
        previousStatus: reg.status,
        customerGidOrId: companyResult.customerGid,
        customData: effectiveCustomData,
      });
      syncCustomerPriceAccessBestEffort(admin, {
        shop: normalizedShopDomain,
        registrationId,
        customerGid: companyResult.customerGid,
      });
      return {
        activationUrl: companyActivation.activationUrl,
        shopifyCompanyId: companyResult.companyGid,
        shopifyCompanyLocationId: companyResult.locationGid,
        shopifyCustomerId: companyResult.customerGid,
        shopifyCompanyContactId: companyResult.companyContactGid,
        operationId: companyResult.operationId,
        approvalState: companyResult.approvalState,
        notificationHandled: companyResult.notificationHandled,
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
        const resumeCreated = await registrationCreatedCustomerForPasswordActivation(
          normalizedShopDomain,
          registrationId,
          linkedCid,
        );
        if (!resumeCreated) {
          await rejectStoredPasswordForExistingCustomer(admin, normalizedShopDomain, registrationId, linkedCid, reg.passwordHash);
          shopifyCustomerId = linkedCid;
          await syncExistingCustomerAndApproveRegistration(
            admin,
            registrationId,
            shopifyCustomerId,
            effectiveReg,
            tagsToApply,
            labelMap,
          );
          await deleteStoredRegistrationPassword(normalizedShopDomain, registrationId);
          console.log(`Approved existing linked customer (fields + tags): ${shopifyCustomerId}`);
          await emitApprovedFlow({
            registrationId,
            previousStatus: reg.status,
            customerGidOrId: shopifyCustomerId,
            customData: effectiveCustomData,
          });
          return { shopifyCustomerId };
        }
        shopifyCustomerId = linkedCid;
      }
    }

    const emailResolvedGid = shopifyCustomerId
      ? null
      : await resolveExistingCustomerGidByEmail(admin, reg.email, shopDomain, accessToken);
    if (emailResolvedGid) {
      const resumeCreated = await registrationCreatedCustomerForPasswordActivation(
        normalizedShopDomain,
        registrationId,
        emailResolvedGid,
      );
      if (!resumeCreated) {
        await rejectStoredPasswordForExistingCustomer(admin, normalizedShopDomain, registrationId, emailResolvedGid, reg.passwordHash);
        shopifyCustomerId = emailResolvedGid;
        await syncExistingCustomerAndApproveRegistration(
          admin,
          registrationId,
          shopifyCustomerId,
          effectiveReg,
          tagsToApply,
          labelMap,
        );
        await deleteStoredRegistrationPassword(normalizedShopDomain, registrationId);
        console.log(`Approved existing customer by registration email (fields + tags): ${shopifyCustomerId}`);
        await emitApprovedFlow({
          registrationId,
          previousStatus: reg.status,
          customerGidOrId: shopifyCustomerId,
          customData: effectiveCustomData,
        });
        return { shopifyCustomerId };
      }
      shopifyCustomerId = emailResolvedGid;
    }

    let activationUrl: string | null = null;
    const resumeCreatedCustomer = Boolean(shopifyCustomerId);

    // Phase 07: Create customers exclusively via official Admin GraphQL `customerCreate` (2026-10).
    // Deprecated REST `POST /customers.json` and reversible password writes have been removed;
    // Classic accounts receive an official Shopify `customerGenerateAccountActivationUrl`.
    if (!resumeCreatedCustomer) {
      if (isStoredRegistrationPassword(reg.passwordHash)) {
        await assertStoredRegistrationPasswordUsable(admin, normalizedShopDomain, registrationId);
      }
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
      // CustomerInput (Admin GraphQL 2026-04+) has no `addresses` field.
      // Addresses are synced after create via customerAddressCreate/Update.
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
            const resumeCreated = await registrationCreatedCustomerForPasswordActivation(
              normalizedShopDomain,
              registrationId,
              existingByEmail,
            );
            if (!resumeCreated) {
              await rejectStoredPasswordForExistingCustomer(admin, normalizedShopDomain, registrationId, existingByEmail, reg.passwordHash);
              shopifyCustomerId = existingByEmail;
              await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
              await deleteStoredRegistrationPassword(normalizedShopDomain, registrationId);
              console.log(`Approved existing customer after GraphQL email conflict: ${shopifyCustomerId}`);
              await emitApprovedFlow({
                registrationId,
                previousStatus: reg.status,
                customerGidOrId: shopifyCustomerId,
                customData: effectiveCustomData,
              });
              return { shopifyCustomerId };
            }
            shopifyCustomerId = existingByEmail;
          }
        }
        if (!shopifyCustomerId) {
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
              const resumeCreated = await registrationCreatedCustomerForPasswordActivation(
                normalizedShopDomain,
                registrationId,
                existingByEmail,
              );
              if (!resumeCreated) {
                await rejectStoredPasswordForExistingCustomer(admin, normalizedShopDomain, registrationId, existingByEmail, reg.passwordHash);
                shopifyCustomerId = existingByEmail;
                await syncExistingCustomerAndApproveRegistration(admin, registrationId, shopifyCustomerId, effectiveReg, tagsToApply, labelMap);
                await deleteStoredRegistrationPassword(normalizedShopDomain, registrationId);
                console.log(`Approved existing customer after GraphQL PCD-retry email conflict: ${shopifyCustomerId}`);
                await emitApprovedFlow({
                  registrationId,
                  previousStatus: reg.status,
                  customerGidOrId: shopifyCustomerId,
                  customData: effectiveCustomData,
                });
                return { shopifyCustomerId };
              }
              shopifyCustomerId = existingByEmail;
            } else {
            throw new Error("This email is already in use by another customer.");
            }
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
        }
      } else {
        shopifyCustomerId = createResult.customer.id;
      }
    }

      const hasStoredPassword = isStoredRegistrationPassword(reg.passwordHash);
      if (hasStoredPassword) {
        await markCreatedCustomerForPasswordActivation(
          normalizedShopDomain,
          registrationId,
          shopifyCustomerId,
        );
      }

      try {
        const passwordActivation = hasStoredPassword
          ? await activateNewClassicCustomerWithStoredPassword({
              admin,
              shop: normalizedShopDomain,
              registrationId,
              customerGid: shopifyCustomerId,
              createdNewCustomer: true,
            })
          : { usedPasswordWorkflow: false };
        if (passwordActivation.usedPasswordWorkflow) {
          activationUrl = null;
        } else {
          const activation = await resolveClassicCustomerActivation(admin, shopifyCustomerId, {
            shop: normalizedShopDomain,
            registrationStatus: "approved",
          });
          activationUrl = activation.activationUrl;
        }
      } catch (e) {
        console.error("Could not activate Classic customer account:", e);
        throw e instanceof Error ? e : new Error("Could not activate Classic customer account.");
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

    // Update registration and clear stored password (tenant-scoped)
    await prisma.registration.updateMany({
      where: { id: registrationId, shop: normalizedShopDomain },
      data: {
        customerId: shopifyCustomerId,
        status: "approved",
        passwordHash: null,
        reviewedAt: new Date(),
      },
    });
    console.log(`Customer created in Shopify on approve: ${shopifyCustomerId}`);

    // Customer metafield mapping AFTER customer GID is durable; BEFORE Flow drain when possible.
    // Flow approved may still race ahead of metafield sync on crash — documented ordering.
    await syncMappedCustomerMetafieldsAfterApproval(admin, {
      shop: normalizedShopDomain,
      registrationId,
      customerGid: shopifyCustomerId,
      registration: {
        email: effectiveReg.email,
        firstName: effectiveReg.firstName,
        lastName: effectiveReg.lastName,
        phone: effectiveReg.phone,
        company: effectiveReg.company,
        customData: effectiveCustomData,
        status: "approved",
      },
    });

    await emitApprovedFlow({
      registrationId,
      previousStatus: reg.status,
      customerGidOrId: shopifyCustomerId,
      customData: effectiveCustomData,
    });
    syncCustomerPriceAccessBestEffort(admin, {
      shop: normalizedShopDomain,
      registrationId,
      customerGid: shopifyCustomerId,
    });
    return { activationUrl, shopifyCustomerId };
  }

  // Existing Shopify customer (non db-* id) — normalize numeric & GID identifiers
  const normalizedCustomerIds = normalizeShopifyCustomerIdentifiers(id);
  shopifyCustomerId = normalizedCustomerIds.gid ?? id;

  const linkedReg = await prisma.registration.findFirst({
    where: {
      shop: normalizedShopDomain,
      customerId: { in: normalizedCustomerIds.variants.length > 0 ? normalizedCustomerIds.variants : [shopifyCustomerId] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      note: true,
      company: true,
      customData: true,
      registrationType: true,
      shop: true,
      customerId: true,
      status: true,
      passwordHash: true,
    },
  });
  if (linkedReg) {
    if (
      linkedReg.status === "pending" &&
      isStoredRegistrationPassword(linkedReg.passwordHash) &&
      readRegistrationType(linkedReg) !== "company"
    ) {
      return approveCustomer(admin, `db-${linkedReg.id}`, shopDomain, accessToken, opts);
    }
    // Phase 04 unification: NEVER allow existing Shopify customer GID approval to bypass verified B2B company approval!
    const linkedType = readRegistrationType(linkedReg);
    if (linkedType === "company") {
      const effectiveCustomData =
        opts?.registrationPatch?.customData && typeof opts.registrationPatch.customData === "object"
          ? opts.registrationPatch.customData
          : linkedReg.customData;
      const formTags = extractFormCustomerTagsFromCustomData(effectiveCustomData);
      if (formTags.length > 0) {
        tagsToApply = mergeUniqueCustomerTags(tagsToApply, formTags);
      }
      const { approveCompanyRegistration } = await import("../lib/shopify-company.server");
      const companyResult = await approveCompanyRegistration(
        admin,
        linkedReg.id,
        {
          email: linkedReg.email,
          firstName: opts?.registrationPatch?.firstName ?? linkedReg.firstName,
          lastName: opts?.registrationPatch?.lastName ?? linkedReg.lastName,
          phone: opts?.registrationPatch?.phone !== undefined ? opts.registrationPatch.phone : linkedReg.phone,
          company: opts?.registrationPatch?.company !== undefined ? opts.registrationPatch.company : linkedReg.company,
          customData: effectiveCustomData,
          shop: linkedReg.shop,
          customerId: linkedReg.customerId ?? shopifyCustomerId,
        },
        tagsToApply,
        {
          shopDomain: normalizedShopDomain,
          accessToken,
          actorType: opts?.actorType ?? "merchant_admin",
          actorId: opts?.actorId ?? null,
          operationId: opts?.operationId,
          sendNotification: opts?.sendNotification ?? false,
          companyResolution: opts?.companyResolution,
        },
      );
      await emitApprovedFlow({
        registrationId: linkedReg.id,
        previousStatus: "pending",
        customerGidOrId: companyResult.customerGid ?? shopifyCustomerId,
        customData: effectiveCustomData,
      });
      syncCustomerPriceAccessBestEffort(admin, {
        shop: normalizedShopDomain,
        registrationId: linkedReg.id,
        customerGid: companyResult.customerGid ?? shopifyCustomerId,
      });
      const linkedCompanyGid = companyResult.customerGid ?? shopifyCustomerId;
      const linkedCompanyActivation =
        !companyResult.notificationHandled && linkedCompanyGid
          ? await resolveClassicCustomerActivation(admin, linkedCompanyGid, {
              shop: normalizedShopDomain,
              registrationStatus: "approved",
            })
          : { activationUrl: null };
      return {
        activationUrl: linkedCompanyActivation.activationUrl,
        shopifyCompanyId: companyResult.companyGid,
        shopifyCompanyLocationId: companyResult.locationGid,
        shopifyCustomerId: linkedCompanyGid,
        shopifyCompanyContactId: companyResult.companyContactGid,
        operationId: companyResult.operationId,
        approvalState: companyResult.approvalState,
        notificationHandled: companyResult.notificationHandled,
      };
    }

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
        where: { shop: normalizedShopDomain, customerId: shopifyCustomerId },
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
    const activation = await resolveClassicCustomerActivation(admin, shopifyCustomerId, {
      shop: normalizedShopDomain,
      registrationStatus: "approved",
    });
    activationUrl = activation.activationUrl;
  } catch (e) {
    console.warn("Could not generate activation URL for existing customer:", e);
  }

  console.log(`Customer ${shopifyCustomerId} approved successfully`);
  if (linkedReg) {
    await syncMappedCustomerMetafieldsAfterApproval(admin, {
      shop: normalizedShopDomain,
      registrationId: linkedReg.id,
      customerGid: shopifyCustomerId,
      registration: {
        email: linkedReg.email,
        firstName: linkedReg.firstName,
        lastName: linkedReg.lastName,
        phone: linkedReg.phone,
        company: linkedReg.company,
        customData: linkedReg.customData,
        status: "approved",
      },
    });
    await emitApprovedFlow({
      registrationId: linkedReg.id,
      previousStatus: "pending",
      customerGidOrId: shopifyCustomerId,
      customData: linkedReg.customData,
    });
  }
  syncCustomerPriceAccessBestEffort(admin, {
    shop: normalizedShopDomain,
    registrationId: linkedReg?.id,
    customerGid: shopifyCustomerId,
  });
  return { activationUrl, shopifyCustomerId };
}

// ─── Deny Customer ───
// If id is "db-<registrationId>", only update DB (no Shopify customer exists).

export async function denyCustomer(
  admin: AdminGraphQL,
  id: string,
  shop: string,
  opts?: {
    actorType?: AuditActorType;
    actorId?: string | null;
    operationId?: string;
    sendNotification?: boolean;
    /** Shopify Flow rejection method (`bulk` for bulk deny). */
    flowApprovalMethod?: "manual" | "bulk";
  },
): Promise<{
  independentPermissionsRemaining?: boolean;
  independentRoleCount?: number;
  safeNotice?: string;
  notificationHandled?: boolean;
}> {
  const normalizedShop = (shop || "").trim();
  if (!normalizedShop) {
    throw new Error("Shop tenant is required to deny a customer.");
  }

  const approvedTags = await getApprovedTags(normalizedShop);
  let targetRegistrationId: string | null = null;
  let previousStatus: string | null = null;
  let previousCustomerId: string | null = null;
  let previousCustomData: unknown = null;
  if (id.startsWith("db-")) {
    targetRegistrationId = id.slice(3);
    const prior = await prisma.registration.findFirst({
      where: { id: targetRegistrationId, shop: normalizedShop },
      select: { status: true, customerId: true, customData: true },
    });
    previousStatus = prior?.status ?? null;
    previousCustomerId = prior?.customerId ?? null;
    previousCustomData = prior?.customData ?? null;
  } else {
    const idVariants = normalizeShopifyCustomerIdentifiers(id).variants;
    const found = await prisma.registration.findFirst({
      where: {
        shop: normalizedShop,
        customerId: { in: idVariants.length > 0 ? idVariants : [id] },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, customerId: true, customData: true },
    });
    targetRegistrationId = found?.id ?? null;
    previousStatus = found?.status ?? null;
    previousCustomerId = found?.customerId ?? null;
    previousCustomData = found?.customData ?? null;
  }

  if (targetRegistrationId) {
    // Phase 04 shared, lease-coordinated, scoped revocation workflow
    const result = await executeRejectionOrRevocation(admin, {
      shop: normalizedShop,
      registrationId: targetRegistrationId,
      approvedTagsToRemove: approvedTags,
      actorType: opts?.actorType ?? "merchant_admin",
      actorId: opts?.actorId ?? null,
      operationId: opts?.operationId,
      sendNotification: opts?.sendNotification ?? false,
    });
    if (!result.ok) {
      throw new Error(result.safeError || "Could not reject or revoke customer approval.");
    }
    // Emit rejected only for authoritative status transitions (not already_revoked no-ops).
    if (previousStatus && previousStatus !== "denied") {
      try {
        const {
          enqueueFlowOutboxForCurrentStatus,
          runFlowOutboxDrainBatch,
        } = await import("../lib/shopify-flow-outbox.server");
        await enqueueFlowOutboxForCurrentStatus({
          shop: normalizedShop,
          registrationId: targetRegistrationId,
          kind: "rejected",
          fromStatus: previousStatus,
          toStatus: "denied",
          approvalMethod: opts?.flowApprovalMethod ?? "manual",
          customerGidOrId: previousCustomerId,
          customData: previousCustomData,
          actorType: opts?.actorType ?? "merchant_admin",
          actorId: opts?.actorId ?? null,
        });
        await runFlowOutboxDrainBatch({
          shop: normalizedShop,
          limit: 8,
          concurrency: 1,
        }).catch(() => {});
      } catch (flowErr) {
        console.warn("[FlowOutbox] rejected enqueue skipped:", flowErr);
      }
    }
    syncCustomerPriceAccessBestEffort(admin, {
      shop: normalizedShop,
      registrationId: targetRegistrationId,
      customerGid: previousCustomerId,
    });
    return {
      independentPermissionsRemaining: result.independentPermissionsRemaining,
      independentRoleCount: result.independentRoleCount,
      safeNotice: result.safeError,
      notificationHandled: opts?.sendNotification === true,
    };
  }

  // Fallback for legacy Shopify-only customer without a DB registration row
  const customerId = normalizeShopifyCustomerIdentifiers(id).gid ?? id;
  await mutateCustomerTags(
    admin,
    customerId,
    mergeUniqueCustomerTags(["status:pending", "status:approved"], approvedTags),
    ["status:denied"],
  );
  console.log(`Customer ${customerId} denied (Shopify-only fallback)`);
  syncCustomerPriceAccessBestEffort(admin, {
    shop: normalizedShop,
    customerGid: customerId,
  });
  return { notificationHandled: false };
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
  },
  opts?: {
    /**
     * `schedule` (default): queue + background deliver submitted.
     * `queue-only`: durable marker only (auto-approve will deliver submitted before approved).
     * `none`: skip Flow emission.
     */
    flowEmitMode?: "schedule" | "queue-only" | "none";
  },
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
    const flowMode = opts?.flowEmitMode ?? "schedule";
    if (flowMode !== "none") {
      try {
        const { createRegistrationWithSubmittedFlowEvent, scheduleFlowOutboxDrainBestEffort } =
          await import("../lib/shopify-flow-outbox.server");
        const created = await createRegistrationWithSubmittedFlowEvent({
          shop,
          data: {
            customerId: data.customerId,
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone || null,
            company: data.company || null,
            passwordHash: data.passwordHash || null,
            customData: data.customData,
            note: data.note || null,
          },
        });
        if (created?.registration?.id) {
          console.log(`Registration saved to DB: ${created.registration.id}`);
          if (flowMode === "schedule") {
            scheduleFlowOutboxDrainBestEffort({ shop, limit: 5 });
          }
          return await prisma.registration.findFirst({
            where: { id: created.registration.id, shop },
          });
        }
      } catch (flowErr) {
        console.warn("[FlowOutbox] durable submitted create failed, falling back:", flowErr);
      }
    }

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
      if (cid && !shopifyCustomerIdsMatch(cid, owning)) return true;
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
    return edges.some((e) => !shopifyCustomerIdsMatch(e.node.id, owning));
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
      if (cid && !shopifyCustomerIdsMatch(cid, owning)) return true;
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
      return edges.some((e) => !shopifyCustomerIdsMatch(e.node.id, owning));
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
  registrationId: string;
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
  shopifyCompanyId: string | null;
  shopifyCompanyLocationId: string | null;
  shopifyCompanyContactId: string | null;
  registrationType: string | null;
  approvalState: string | null;
  approvalError: string | null;
  approvalVerifiedAt: Date | null;
  approvalOperationId: string | null;
  approvalVersion: number;
  approvalLeaseExpiresAt: Date | null;
} | null> {
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;
  const idVariants = isDbOnly ? [] : normalizeShopifyCustomerIdentifiers(id).variants;

  const where = isDbOnly
    ? { id: registrationId!, shop }
    : { customerId: { in: idVariants.length > 0 ? idVariants : [id] }, shop };

  const reg = await prisma.registration.findFirst({
    where,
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
      customData: true,
      createdAt: true,
      reviewedAt: true,
      reviewedBy: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
      registrationType: true,
      approvalState: true,
      approvalError: true,
      approvalVerifiedAt: true,
      approvalOperationId: true,
      approvalVersion: true,
      approvalLeaseExpiresAt: true,
    },
  });

  if (!reg) return null;
  const companyIds = readRegistrationCompanyIds(reg);
  return {
    registrationId: reg.id,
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
    shopifyCompanyId: companyIds.shopifyCompanyId,
    shopifyCompanyLocationId: companyIds.shopifyCompanyLocationId,
    shopifyCompanyContactId: companyIds.shopifyCompanyContactId,
    registrationType: readRegistrationType(reg),
    approvalState: reg.approvalState ?? null,
    approvalError: reg.approvalError ?? null,
    approvalVerifiedAt: reg.approvalVerifiedAt ?? null,
    approvalOperationId: reg.approvalOperationId ?? null,
    approvalVersion: reg.approvalVersion,
    approvalLeaseExpiresAt: reg.approvalLeaseExpiresAt ?? null,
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
  if (!addressInput) return null;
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

type NotificationRecipient = {
  email: string | null;
  firstName: string | null;
};

/** Get customer email + first name in one lookup (DB first, Shopify fallback). */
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

async function deleteShopifyCompanyById(admin: AdminGraphQL, companyGid: string): Promise<void> {
  try {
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
    console.log(`Company ${companyGid} deleted from Shopify`);
  } catch (e) {
    console.warn("[Approvefy] companyDelete failed for", companyGid, e);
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

/**
 * Verifies a Shopify B2B Company is NOT shared across multiple contacts or existing orders
 * before permitting deletion (prevents destructive deletion of shared merchant companies).
 */
export async function isShopifyCompanySafeToDelete(
  admin: AdminGraphQL,
  companyGid: string
): Promise<{ safe: boolean; reason?: string }> {
  try {
    const res = await admin.graphql(
      `#graphql
      query CompanyDeleteSafetyCheck($id: ID!) {
        company(id: $id) {
          id
          contactCount
          ordersCount {
            count
          }
        }
      }`,
      { variables: { id: companyGid } }
    );
    const json = await res.json();
    const company = json?.data?.company as
      | { id?: string; contactCount?: number; orderCount?: number; ordersCount?: { count?: number } }
      | null
      | undefined;
    if (!company?.id) {
      return { safe: false, reason: "Company not found or inaccessible." };
    }
    const orderCount =
      typeof company.ordersCount?.count === "number"
        ? company.ordersCount.count
        : typeof company.orderCount === "number"
          ? company.orderCount
          : 0;
    if (orderCount > 0) {
      return { safe: false, reason: "Company has existing orders; refusing to delete." };
    }
    if (typeof company.contactCount === "number" && company.contactCount > 1) {
      return { safe: false, reason: "Company is shared across multiple contacts; refusing to delete." };
    }
    return { safe: true };
  } catch {
    return { safe: false, reason: "Unable to verify company safety; refusing to delete." };
  }
}

export async function deleteCustomer(
  admin: AdminGraphQL,
  id: string,
  deleteMode: "shopify" | "app" | "both" = "both",
  shop?: string
): Promise<{ dbDeleted: number }> {
  const normalizedShop = (shop || "").trim();
  if (!normalizedShop) {
    throw new Error("Shop tenant is required to delete a customer.");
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

  const shopForAnalyticsInvalidation = normalizedShop;

  // Delete from Shopify (customer + ONLY explicitly linked non-shared B2B company)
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

    // Safety: NEVER blindly delete companies via resolveCompanyIdsFromShopifyCustomer().
    // Only delete an explicitly recorded Approvefy company when verified NOT shared and having 0 orders.
    for (const companyGid of companyIds) {
      const safety = await isShopifyCompanySafeToDelete(admin, companyGid);
      if (!safety.safe) {
        console.warn("[Approvefy] Skipping companyDelete for", companyGid, "-", safety.reason);
        continue;
      }
      await deleteShopifyCompanyById(admin, companyGid);
    }
    for (const customerGid of customerIds) {
      await deleteShopifyCustomerById(admin, customerGid);
    }
  }

  // Delete from app DB (strictly tenant-scoped, plus owned Storage files)
  let dbDeleted = 0;
  if (deleteMode === "app" || deleteMode === "both") {
    await Promise.all(
      regs.map(async (reg) => {
        if (reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)) {
          await deleteSupabaseFilesFromCustomData(reg.customData as Record<string, unknown>, {
            shop: normalizedShop,
            registrationId: reg.id,
          });
        }
      }),
    );
    if (regs.length > 0) {
      const regIds = regs.map((r) => r.id);
      const fileRows = await prisma.registrationFile.findMany({
        where: { shop: normalizedShop, registrationId: { in: regIds } },
        select: { id: true, registrationId: true, bucket: true, objectPath: true },
      });
      await Promise.all(
        fileRows.map((f) =>
          deleteSupabaseFilesFromCustomData(
            { _file: `storage://${f.bucket}/${f.objectPath}` },
            { shop: normalizedShop, registrationId: f.registrationId },
          ).catch(() => {}),
        ),
      );
      const erased = await deleteShopRegistrations({
        shop: normalizedShop,
        registrationIds: regIds,
      });
      dbDeleted = erased.deleted;
      if (erased.remaining > 0) {
        throw new Error("Customer registration could not be deleted.");
      }
    }
    console.log(`Customer ${id} deleted from app DB for shop ${normalizedShop}`);
    invalidateAnalyticsCache(shopForAnalyticsInvalidation);
  }

  return { dbDeleted };
}

export { getAnalytics } from "./registration-analytics.server";
export type { AnalyticsResponse } from "./registration-analytics.server";