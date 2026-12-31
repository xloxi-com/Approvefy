/**
 * B2B catalog and market assignment types and pure eligibility helpers.
 * No Shopify I/O. Never hardcodes market, catalog, or country identifiers.
 */

export const CATALOG_ASSIGNMENT_CUSTOM_DATA_KEY = "_approvefyCatalogAssignment";

export type CatalogAssignmentMethod = "none" | "market" | "direct";

export type CatalogSyncStatus =
  | "not_configured"
  | "pending"
  | "synchronized"
  | "failed"
  | "manual_setup_required"
  | "skipped";

export type CatalogAssignmentSelection = {
  method: CatalogAssignmentMethod;
  marketId: string;
  catalogId: string;
  override: boolean;
};

export type CatalogAssignmentRecord = CatalogAssignmentSelection & {
  syncStatus: CatalogSyncStatus;
  lastError: string | null;
  verifiedAt: string | null;
  inheritedCatalogTitles: string[];
  addressWarning: string | null;
  volumePricingNote: string | null;
  assignedDirectCatalogId: string;
};

export type ShopCatalogAssignmentDefault = {
  method: CatalogAssignmentMethod;
  marketId: string;
  catalogId: string;
};

export type MarketMembershipInput = {
  marketStatus: string;
  marketType: string;
  conditionTypes: string[];
  companyLocationApplicationLevel: string | null;
  specifiedCompanyLocationIds: string[];
  regionApplicationLevel: string | null;
  regionCountryCodes: string[];
  companyLocationId: string;
  shippingCountryCode: string | null;
};

export type MarketMembershipResult = {
  member: boolean;
  missingAddress: boolean;
  requiresManualSetup: boolean;
  reason: string;
};

const MARKET_GID = /^gid:\/\/shopify\/Market\/\d+$/;
const COMPANY_LOCATION_GID = /^gid:\/\/shopify\/CompanyLocation\/\d+$/;
const CATALOG_GID =
  /^gid:\/\/shopify\/(?:Catalog|CompanyLocationCatalog|MarketCatalog)\/\d+$/;

export function isShopifyMarketGid(value: string): boolean {
  return MARKET_GID.test(value.trim());
}

export function isShopifyCompanyLocationGid(value: string): boolean {
  return COMPANY_LOCATION_GID.test(value.trim());
}

export function toShopifyCompanyLocationGid(value: string): string {
  const trimmed = value.trim();
  if (isShopifyCompanyLocationGid(trimmed)) return trimmed;
  if (/^\d+$/.test(trimmed)) return `gid://shopify/CompanyLocation/${trimmed}`;
  return trimmed;
}

export function isShopifyCatalogGid(value: string): boolean {
  return CATALOG_GID.test(value.trim());
}

export function normalizeCatalogAssignmentMethod(raw: unknown): CatalogAssignmentMethod {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value === "market" || value === "direct" || value === "none") return value;
  return "none";
}

export function emptyCatalogAssignmentRecord(): CatalogAssignmentRecord {
  return {
    method: "none",
    marketId: "",
    catalogId: "",
    override: false,
    syncStatus: "not_configured",
    lastError: null,
    verifiedAt: null,
    inheritedCatalogTitles: [],
    addressWarning: null,
    volumePricingNote: null,
    assignedDirectCatalogId: "",
  };
}

function readString(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

export function parseShopCatalogAssignmentDefault(raw: unknown): ShopCatalogAssignmentDefault {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const method = normalizeCatalogAssignmentMethod(obj.method);
  const marketId = readString(obj.marketId);
  const catalogId = readString(obj.catalogId);
  return {
    method,
    marketId: isShopifyMarketGid(marketId) ? marketId : "",
    catalogId: isShopifyCatalogGid(catalogId) ? catalogId : "",
  };
}

export function readCatalogAssignmentRecord(customData: unknown): CatalogAssignmentRecord {
  const cd =
    customData && typeof customData === "object" && !Array.isArray(customData)
      ? (customData as Record<string, unknown>)
      : {};
  const raw = cd[CATALOG_ASSIGNMENT_CUSTOM_DATA_KEY];
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const method = normalizeCatalogAssignmentMethod(obj.method);
  const marketId = readString(obj.marketId);
  const catalogId = readString(obj.catalogId);
  const assignedDirectCatalogId = readString(obj.assignedDirectCatalogId);
  const titles = Array.isArray(obj.inheritedCatalogTitles)
    ? obj.inheritedCatalogTitles.map((item) => String(item ?? "").trim()).filter(Boolean)
    : [];
  const statusRaw = String(obj.syncStatus ?? "").trim();
  const syncStatus: CatalogSyncStatus =
    statusRaw === "pending" ||
    statusRaw === "synchronized" ||
    statusRaw === "failed" ||
    statusRaw === "manual_setup_required" ||
    statusRaw === "skipped" ||
    statusRaw === "not_configured"
      ? statusRaw
      : "not_configured";
  return {
    method,
    marketId: isShopifyMarketGid(marketId) ? marketId : "",
    catalogId: isShopifyCatalogGid(catalogId) ? catalogId : "",
    assignedDirectCatalogId: isShopifyCatalogGid(assignedDirectCatalogId)
      ? assignedDirectCatalogId
      : method === "direct" && isShopifyCatalogGid(catalogId)
        ? catalogId
        : "",
    override: obj.override === true,
    syncStatus,
    lastError: readString(obj.lastError) || null,
    verifiedAt: readString(obj.verifiedAt) || null,
    inheritedCatalogTitles: titles,
    addressWarning: readString(obj.addressWarning) || null,
    volumePricingNote: readString(obj.volumePricingNote) || null,
  };
}

export function writeCatalogAssignmentRecord(
  customData: Record<string, unknown>,
  record: Partial<CatalogAssignmentRecord>,
): void {
  const current = readCatalogAssignmentRecord(customData);
  const next: CatalogAssignmentRecord = {
    ...current,
    ...record,
    method: normalizeCatalogAssignmentMethod(record.method ?? current.method),
    marketId: record.marketId !== undefined ? record.marketId.trim() : current.marketId,
    catalogId: record.catalogId !== undefined ? record.catalogId.trim() : current.catalogId,
    assignedDirectCatalogId:
      record.assignedDirectCatalogId !== undefined
        ? record.assignedDirectCatalogId.trim()
        : current.assignedDirectCatalogId,
    inheritedCatalogTitles: record.inheritedCatalogTitles ?? current.inheritedCatalogTitles,
  };
  if (next.marketId && !isShopifyMarketGid(next.marketId)) next.marketId = "";
  if (next.catalogId && !isShopifyCatalogGid(next.catalogId)) next.catalogId = "";
  if (next.assignedDirectCatalogId && !isShopifyCatalogGid(next.assignedDirectCatalogId)) {
    next.assignedDirectCatalogId = "";
  }
  customData[CATALOG_ASSIGNMENT_CUSTOM_DATA_KEY] = next;
}

export function resolveCatalogAssignmentSelection(
  customData: unknown,
  shopDefault: ShopCatalogAssignmentDefault | null | undefined,
): CatalogAssignmentSelection {
  const stored = readCatalogAssignmentRecord(customData);
  if (stored.override) {
    return {
      method: stored.method,
      marketId: stored.marketId,
      catalogId: stored.catalogId,
      override: true,
    };
  }
  const defaults = shopDefault ?? parseShopCatalogAssignmentDefault(null);
  return {
    method: defaults.method,
    marketId: defaults.marketId,
    catalogId: defaults.catalogId,
    override: false,
  };
}

export function selectionIsComplete(selection: CatalogAssignmentSelection): boolean {
  if (selection.method === "none") return true;
  if (selection.method === "market") return isShopifyMarketGid(selection.marketId);
  if (selection.method === "direct") return isShopifyCatalogGid(selection.catalogId);
  return false;
}

export function readRegistrationCountryCode(customData: unknown): string | null {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) return null;
  const cd = customData as Record<string, unknown>;
  const raw = String(cd.country ?? cd.countryCode ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : null;
}

export function evaluateMarketMembership(input: MarketMembershipInput): MarketMembershipResult {
  const status = input.marketStatus.trim().toUpperCase();
  if (status !== "ACTIVE") {
    return {
      member: false,
      missingAddress: false,
      requiresManualSetup: false,
      reason: "The selected B2B market is not active.",
    };
  }

  const types = input.conditionTypes.map((item) => item.trim().toUpperCase());
  const hasCompanyLocation = types.includes("COMPANY_LOCATION");
  const hasRegion = types.includes("REGION");
  const locationId = input.companyLocationId.trim();
  const country = (input.shippingCountryCode || "").trim().toUpperCase();

  if (hasRegion) {
    const regionLevel = (input.regionApplicationLevel || "").trim().toUpperCase();
    if (!country) {
      return {
        member: false,
        missingAddress: true,
        requiresManualSetup: false,
        reason:
          "This B2B market matches company locations by country. Add a shipping country on the company location before catalog inheritance can apply.",
      };
    }
    if (regionLevel !== "ALL" && !input.regionCountryCodes.map((c) => c.toUpperCase()).includes(country)) {
      return {
        member: false,
        missingAddress: false,
        requiresManualSetup: false,
        reason: "The company location shipping country is outside this B2B market.",
      };
    }
  }

  if (hasCompanyLocation || input.marketType.trim().toUpperCase() === "COMPANY_LOCATION") {
    const appLevel = (input.companyLocationApplicationLevel || "ALL").trim().toUpperCase();
    if (appLevel === "SPECIFIED") {
      const listed = input.specifiedCompanyLocationIds.includes(locationId);
      if (!listed) {
        return {
          member: false,
          missingAddress: false,
          requiresManualSetup: true,
          reason:
            "This B2B market targets specified company locations. Approvefy does not change shared market conditions. Add this company location to the market in Shopify admin, then retry synchronization.",
        };
      }
    }
  }

  return {
    member: true,
    missingAddress: false,
    requiresManualSetup: false,
    reason: "",
  };
}

export function catalogSyncIsVerified(status: CatalogSyncStatus): boolean {
  return status === "synchronized" || status === "skipped";
}

export function previousApprovefyDirectCatalogId(record: CatalogAssignmentRecord): string {
  if (isShopifyCatalogGid(record.assignedDirectCatalogId)) return record.assignedDirectCatalogId;
  if (record.method === "direct" && isShopifyCatalogGid(record.catalogId)) return record.catalogId;
  return "";
}

export function missingShopifyLocationCountryWarning(): string {
  return "This B2B market matches company locations by country. Add a shipping or billing country on the company location, then retry synchronization. Approvefy will not invent shipping or billing addresses.";
}
