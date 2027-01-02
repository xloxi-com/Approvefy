/**
 * Shopify sync for Company Tax Information (additive).
 * - Company Location address via companyLocationAssignAddress
 * - Company metafields via metafieldsSet
 * taxRegistrationId continues to flow through existing applyCompanyLocationB2bSettings.
 */

import { resolveCountryCode } from "./country-code";
import { normalizeAddressRegionForShopify } from "./international-address";
import {
  findCompanyTaxConfigInFields,
  getCompanyTaxFieldSubmitName,
  getCompanyTaxFieldsForCountry,
  normalizeCountryCode,
  type CompanyTaxInformationConfig,
} from "./company-tax-information";

type AdminGraphQL = {
  graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
};

function readCd(customData: unknown, key: string): string {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) return "";
  const raw = (customData as Record<string, unknown>)[key];
  return typeof raw === "string" ? raw.trim() : "";
}

function readCdAny(customData: unknown, keys: string[]): string {
  for (const key of keys) {
    const value = readCd(customData, key);
    if (value) return value;
  }
  return "";
}

export type CompanyLocationAddressAssignResult = {
  ok: boolean;
  skipped: boolean;
  countryCode: string | null;
  error: string | null;
};

export function readRegistrationCountryRaw(customData: unknown): string {
  return readCdAny(customData, ["country", "countryCode"]);
}

export function buildCompanyAddressInputFromCustomData(customData: unknown): Record<string, string> | null {
  const address1 = readCdAny(customData, ["address", "address1"]);
  const address2 = readCdAny(customData, ["address2", "address_2", "addressLine2", "address_line_2"]);
  const city = readCd(customData, "city");
  const zip = readCdAny(customData, ["zipCode", "zip_code", "zip", "postalCode", "postal_code"]);
  const countryRaw = readRegistrationCountryRaw(customData);
  const zoneRaw = readCdAny(customData, ["state", "province", "region"]);
  const region = normalizeAddressRegionForShopify(countryRaw, zoneRaw);
  if (region.unsupportedCountry) return null;
  const { countryCode, provinceCode, isUsTerritory } = region;
  const effectiveCity =
    city ||
    (isUsTerritory && zoneRaw && zoneRaw.trim().toUpperCase() !== provinceCode
      ? zoneRaw.trim()
      : "");
  if (!address1 && !address2 && !effectiveCity && !zip && !countryCode) return null;

  const input: Record<string, string> = {};
  if (address1) input.address1 = address1;
  if (address2) input.address2 = address2;
  if (effectiveCity) input.city = effectiveCity;
  if (zip) input.zip = zip;
  if (countryCode) input.countryCode = countryCode;
  if (provinceCode) input.zoneCode = provinceCode;
  return input;
}

function shopifyErrorText(
  errors: Array<{ message?: string }> | undefined,
  userErrors: Array<{ message?: string }> | undefined,
): string {
  return [...(errors ?? []), ...(userErrors ?? [])]
    .map((item) => String(item.message || "").trim())
    .filter(Boolean)
    .join("; ");
}

export async function assignCompanyLocationAddressFromRegistration(
  admin: AdminGraphQL,
  companyLocationId: string,
  customData: unknown,
): Promise<CompanyLocationAddressAssignResult> {
  const locationId = String(companyLocationId || "").trim();
  if (!locationId) {
    return { ok: false, skipped: true, countryCode: null, error: "A Shopify company location is required before address assignment." };
  }
  const address = buildCompanyAddressInputFromCustomData(customData);
  if (!address) {
    return { ok: true, skipped: true, countryCode: null, error: null };
  }
  if (!address.countryCode) {
    const rawCountry = readRegistrationCountryRaw(customData);
    return {
      ok: false,
      skipped: false,
      countryCode: null,
      error: rawCountry
        ? `Shopify cannot store the registration country "${rawCountry}" on a company location.`
        : "The registration address is missing a country.",
    };
  }

  const runAssign = async (addrPayload: Record<string, string>) => {
    const res = await admin.graphql(
      `#graphql
      mutation CompanyLocationAssignAddress(
        $locationId: ID!
        $address: CompanyAddressInput!
        $addressTypes: [CompanyAddressType!]!
      ) {
        companyLocationAssignAddress(
          locationId: $locationId
          address: $address
          addressTypes: $addressTypes
        ) {
          addresses { id countryCode }
          userErrors { field message code }
        }
      }`,
      {
        variables: {
          locationId,
          address: addrPayload,
          // Assign the genuine registration address as shipping only.
          // Do not copy shipping into billing unless a billing address was collected.
          addressTypes: ["SHIPPING"],
        },
      },
    );
    return res.json();
  };

  const data = await runAssign(address);
  const userErrors = data.data?.companyLocationAssignAddress?.userErrors ?? [];
  const firstError = shopifyErrorText(data.errors, userErrors);
  if (data.errors?.length) {
    return { ok: false, skipped: false, countryCode: address.countryCode, error: firstError || "Shopify rejected the company location address." };
  }
  const isTerritoryZone =
    address.countryCode === "US" &&
    Boolean(address.zoneCode && /^(?:AS|FM|GU|MH|MP|PR|PW|VI)$/.test(address.zoneCode));
  if (userErrors.length > 0 && address.zoneCode && !isTerritoryZone) {
    const withoutZone = { ...address };
    delete withoutZone.zoneCode;
    const retryData = await runAssign(withoutZone);
    const retryErrors = retryData.data?.companyLocationAssignAddress?.userErrors ?? [];
    const retryError = shopifyErrorText(retryData.errors, retryErrors);
    if (retryData.errors?.length || retryErrors.length > 0) {
      return {
        ok: false,
        skipped: false,
        countryCode: address.countryCode,
        error: retryError || firstError || "Shopify rejected the company location address.",
      };
    }
  } else if (userErrors.length > 0) {
    return {
      ok: false,
      skipped: false,
      countryCode: address.countryCode,
      error: firstError || "Shopify rejected the company location address.",
    };
  }

  const savedCountry = String(
    data.data?.companyLocationAssignAddress?.addresses?.[0]?.countryCode || "",
  )
    .trim()
    .toUpperCase();
  if (!savedCountry) {
    return {
      ok: false,
      skipped: false,
      countryCode: address.countryCode,
      error: "Shopify did not confirm a country on the company location shipping address.",
    };
  }
  return { ok: true, skipped: false, countryCode: savedCountry, error: null };
}

export async function syncCompanyTaxMetafieldsFromRegistration(
  admin: AdminGraphQL,
  companyId: string,
  customData: unknown,
  formFields: unknown,
): Promise<void> {
  const companyGid = String(companyId || "").trim();
  if (!companyGid) return;

  const config = findCompanyTaxConfigInFields(formFields);
  if (!config) return;

  const country =
    normalizeCountryCode(readCd(customData, "country")) ||
    resolveCountryCode(readCd(customData, "country")) ||
    "";
  if (!country) return;

  const fields = getCompanyTaxFieldsForCountry(config, country).filter(
    (f) => f.shopifyMapping === "company_metafield",
  );
  if (fields.length === 0) return;

  const metafields: Array<{
    ownerId: string;
    namespace: string;
    key: string;
    type: string;
    value: string;
  }> = [];

  for (const field of fields) {
    const submitName = getCompanyTaxFieldSubmitName(field.key, country);
    const value = readCd(customData, submitName);
    if (!value) continue;
    const namespace = (field.metafieldNamespace || "custom").trim() || "custom";
    const key = (field.metafieldKey || field.key).trim() || field.key;
    metafields.push({
      ownerId: companyGid,
      namespace,
      key,
      type: "single_line_text_field",
      value,
    });
  }

  if (metafields.length === 0) return;

  const res = await admin.graphql(
    `#graphql
    mutation CompanyMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key namespace }
        userErrors { field message }
      }
    }`,
    { variables: { metafields } },
  );
  const data = await res.json();
  if (data.errors?.length) {
    console.warn("[Approvefy] company metafieldsSet errors:", data.errors);
    return;
  }
  const userErrors = data.data?.metafieldsSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    console.warn("[Approvefy] company metafieldsSet userErrors:", userErrors);
  }
}

/** Run address + metafield sync after company/location exist. Safe no-ops when unused. */
export async function syncCompanyTaxInformationToShopify(
  admin: AdminGraphQL,
  opts: {
    companyId?: string | null;
    companyLocationId?: string | null;
    customData: unknown;
    formFields?: unknown;
  },
): Promise<void> {
  const locationId = opts.companyLocationId?.trim() || "";
  const companyId = opts.companyId?.trim() || "";

  if (locationId) {
    try {
      const assigned = await assignCompanyLocationAddressFromRegistration(admin, locationId, opts.customData);
      if (!assigned.ok && assigned.error) {
        console.warn("[Approvefy] Company location address sync warning:", assigned.error);
      }
    } catch (err) {
      console.warn("[Approvefy] Company tax location address sync warning:", err);
    }
  }

  if (companyId && opts.formFields) {
    try {
      await syncCompanyTaxMetafieldsFromRegistration(
        admin,
        companyId,
        opts.customData,
        opts.formFields,
      );
    } catch (err) {
      console.warn("[Approvefy] Company tax metafield sync warning:", err);
    }
  }
}

export type { CompanyTaxInformationConfig };
