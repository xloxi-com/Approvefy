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

export function buildCompanyAddressInputFromCustomData(customData: unknown): Record<string, string> | null {
  const address1 = readCd(customData, "address") || readCd(customData, "address1");
  const address2 =
    readCd(customData, "address2") ||
    readCd(customData, "address_2") ||
    readCd(customData, "addressLine2") ||
    readCd(customData, "address_line_2");
  const city = readCd(customData, "city");
  const zip = readCd(customData, "zipCode") || readCd(customData, "zip_code") || readCd(customData, "zip");
  const countryRaw = readCd(customData, "country");
  const zoneRaw = readCd(customData, "state") || readCd(customData, "province") || readCd(customData, "region");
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

export async function assignCompanyLocationAddressFromRegistration(
  admin: AdminGraphQL,
  companyLocationId: string,
  customData: unknown,
): Promise<void> {
  const locationId = String(companyLocationId || "").trim();
  if (!locationId) return;
  const address = buildCompanyAddressInputFromCustomData(customData);
  if (!address || !address.countryCode) return;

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
          userErrors { field message }
        }
      }`,
      {
        variables: {
          locationId,
          address: addrPayload,
          addressTypes: ["BILLING", "SHIPPING"],
        },
      },
    );
    return res.json();
  };

  const data = await runAssign(address);
  if (data.errors?.length) {
    console.warn("[Approvefy] companyLocationAssignAddress errors:", data.errors);
    return;
  }
  const userErrors = data.data?.companyLocationAssignAddress?.userErrors ?? [];
  const isTerritoryZone =
    address.countryCode === "US" &&
    Boolean(address.zoneCode && /^(?:AS|FM|GU|MH|MP|PR|PW|VI)$/.test(address.zoneCode));
  if (userErrors.length > 0 && address.zoneCode && !isTerritoryZone) {
    const withoutZone = { ...address };
    delete withoutZone.zoneCode;
    const retryData = await runAssign(withoutZone);
    const retryErrors = retryData.data?.companyLocationAssignAddress?.userErrors ?? [];
    if (retryData.errors?.length || retryErrors.length > 0) {
      console.warn("[Approvefy] companyLocationAssignAddress retry userErrors:", retryData.errors || retryErrors);
    }
    return;
  }
  if (userErrors.length > 0) {
    console.warn("[Approvefy] companyLocationAssignAddress userErrors:", userErrors);
  }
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
      await assignCompanyLocationAddressFromRegistration(admin, locationId, opts.customData);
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
