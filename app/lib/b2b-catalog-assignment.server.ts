/**
 * Shopify Admin GraphQL helpers for B2B catalog and market assignment.
 *
 * Safety:
 * - Uses only documented 2026-10 operations.
 * - Direct catalogs: catalogContextUpdate adds the target company location and
 *   does not remove other catalog contexts.
 * - Market catalogs: verify membership only. Never calls marketUpdate.
 * - Never fabricates addresses or hardcoded market/catalog/country IDs.
 */

import {
  evaluateMarketMembership,
  isShopifyCatalogGid,
  isShopifyCompanyLocationGid,
  toShopifyCompanyLocationGid,
  isShopifyMarketGid,
  parseShopCatalogAssignmentDefault,
  readCatalogAssignmentRecord,
  readRegistrationCountryCode,
  resolveCatalogAssignmentSelection,
  selectionIsComplete,
  writeCatalogAssignmentRecord,
  type CatalogAssignmentRecord,
  type CatalogAssignmentSelection,
  type CatalogSyncStatus,
  type ShopCatalogAssignmentDefault,
} from "./b2b-catalog-assignment";
import { getB2bAccessSettingsForShop, saveB2bAccessSettingsForShop } from "./b2b-persistence.server";
import { inspectShopB2bCapabilities } from "./shopify-b2b-capabilities.server";
import { assignCompanyLocationAddressFromRegistration } from "./company-tax-information.server";

export type CatalogAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type CatalogOption = { id: string; title: string; status: string };
export type MarketOption = {
  id: string;
  name: string;
  status: string;
  catalogs: CatalogOption[];
};

export type B2bCatalogCapabilitiesView = {
  planDisplayName: string | null;
  b2bCompaniesAccessible: boolean;
  directCatalogsSupported: boolean;
};

const PAGE_LIMIT = 8;

const QUERY_COMPANY_LOCATION_CATALOGS = `#graphql
query ApprovefyCompanyLocationCatalogs($after: String) {
  catalogs(first: 50, type: COMPANY_LOCATION, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id title status }
  }
}`;

const QUERY_B2B_MARKETS = `#graphql
query ApprovefyB2bMarkets($after: String) {
  markets(first: 50, type: COMPANY_LOCATION, query: "status:ACTIVE", after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      name
      status
      catalogs(first: 10) { nodes { id title status } }
    }
  }
}`;

const QUERY_CATALOG = `#graphql
query ApprovefyCatalogById($id: ID!) {
  catalog(id: $id) {
    id
    title
    status
    ... on CompanyLocationCatalog { __typename }
    ... on MarketCatalog { __typename }
  }
}`;

const QUERY_MARKET = `#graphql
query ApprovefyMarketById($id: ID!, $after: String) {
  market(id: $id) {
    id
    name
    status
    type
    catalogs(first: 20) { nodes { id title status } }
    conditions {
      conditionTypes
      companyLocationsCondition {
        applicationLevel
        companyLocations(first: 50, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { id }
        }
      }
      regionsCondition {
        applicationLevel
        regions(first: 50) {
          nodes { ... on MarketRegionCountry { code } }
        }
      }
    }
  }
}`;

const QUERY_LOCATION_CONTEXT = `#graphql
query ApprovefyCompanyLocationCatalogContext($id: ID!) {
  companyLocation(id: $id) {
    id
    shippingAddress { countryCode }
    billingAddress { countryCode }
    catalogs(first: 25) { nodes { id title status } }
  }
}`;

const MUTATION_CATALOG_CONTEXT_ADD = `#graphql
mutation ApprovefyCatalogContextAdd($catalogId: ID!, $companyLocationIds: [ID!]!) {
  catalogContextUpdate(
    catalogId: $catalogId
    contextsToAdd: { companyLocationIds: $companyLocationIds }
  ) {
    catalog { id title status }
    userErrors { field message code }
  }
}`;

async function runGraphql<T>(
  admin: CatalogAdminGraphQL,
  query: string,
  variables?: Record<string, unknown>,
): Promise<{ data?: T; errors?: Array<{ message?: string }> }> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  return (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
}

function errorText(errors: Array<{ message?: string }> | undefined): string {
  return (errors ?? []).map((item) => item.message).filter(Boolean).join("; ");
}

async function paginate<T>(
  loadPage: (after: string | null) => Promise<{
    nodes: T[];
    hasNextPage: boolean;
    endCursor: string | null;
    error?: string;
  }>,
): Promise<{ nodes: T[]; error?: string }> {
  const nodes: T[] = [];
  let after: string | null = null;
  const seen = new Set<string>();
  for (let i = 0; i < PAGE_LIMIT; i++) {
    const page = await loadPage(after);
    if (page.error) return { nodes: [], error: page.error };
    nodes.push(...page.nodes);
    if (!page.hasNextPage) return { nodes };
    const next = page.endCursor;
    if (!next || seen.has(next)) return { nodes: [], error: "Shopify pagination did not advance." };
    seen.add(next);
    after = next;
  }
  return { nodes };
}

export async function listCompanyLocationCatalogs(
  admin: CatalogAdminGraphQL,
): Promise<{ catalogs: CatalogOption[]; supported: boolean; error?: string }> {
  const result = await paginate<CatalogOption>(async (after) => {
    const json = await runGraphql<{
      catalogs?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        nodes?: Array<{ id?: string; title?: string; status?: string }>;
      };
    }>(admin, QUERY_COMPANY_LOCATION_CATALOGS, { after });
    if (json.errors?.length) {
      return { nodes: [], hasNextPage: false, endCursor: null, error: errorText(json.errors) };
    }
    return {
      nodes: (json.data?.catalogs?.nodes ?? [])
        .filter((node) => node.id && node.title)
        .map((node) => ({
          id: String(node.id),
          title: String(node.title),
          status: String(node.status || ""),
        })),
      hasNextPage: json.data?.catalogs?.pageInfo?.hasNextPage === true,
      endCursor: json.data?.catalogs?.pageInfo?.endCursor ?? null,
    };
  });
  if (result.error) {
    return { catalogs: [], supported: false, error: result.error };
  }
  return { catalogs: result.nodes, supported: true };
}

export async function listB2bMarkets(
  admin: CatalogAdminGraphQL,
): Promise<{ markets: MarketOption[]; error?: string }> {
  const result = await paginate<MarketOption>(async (after) => {
    const json = await runGraphql<{
      markets?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        nodes?: Array<{
          id?: string;
          name?: string;
          status?: string;
          catalogs?: { nodes?: Array<{ id?: string; title?: string; status?: string }> };
        }>;
      };
    }>(admin, QUERY_B2B_MARKETS, { after });
    if (json.errors?.length) {
      return { nodes: [], hasNextPage: false, endCursor: null, error: errorText(json.errors) };
    }
    return {
      nodes: (json.data?.markets?.nodes ?? [])
        .filter((node) => node.id && node.name)
        .map((node) => ({
          id: String(node.id),
          name: String(node.name),
          status: String(node.status || ""),
          catalogs: (node.catalogs?.nodes ?? [])
            .filter((catalog) => catalog.id && catalog.title)
            .map((catalog) => ({
              id: String(catalog.id),
              title: String(catalog.title),
              status: String(catalog.status || ""),
            })),
        })),
      hasNextPage: json.data?.markets?.pageInfo?.hasNextPage === true,
      endCursor: json.data?.markets?.pageInfo?.endCursor ?? null,
    };
  });
  if (result.error) return { markets: [], error: result.error };
  return { markets: result.nodes };
}

export async function inspectB2bCatalogCapabilities(
  admin: CatalogAdminGraphQL,
  shop: string,
): Promise<B2bCatalogCapabilitiesView> {
  const capabilities = await inspectShopB2bCapabilities(admin, shop);
  let directCatalogsSupported = false;
  if (capabilities.b2bCompaniesAccessible) {
    const catalogs = await listCompanyLocationCatalogs(admin);
    directCatalogsSupported = catalogs.supported;
  }
  return {
    planDisplayName: capabilities.planDisplayName,
    b2bCompaniesAccessible: capabilities.b2bCompaniesAccessible,
    directCatalogsSupported,
  };
}

type LocationContext = {
  id: string;
  shippingCountryCode: string | null;
  catalogIds: string[];
  catalogTitles: string[];
};

async function loadLocationContext(
  admin: CatalogAdminGraphQL,
  locationId: string,
): Promise<LocationContext | { error: string }> {
  const json = await runGraphql<{
    companyLocation?: {
      id?: string;
      shippingAddress?: { countryCode?: string | null } | null;
      billingAddress?: { countryCode?: string | null } | null;
      catalogs?: { nodes?: Array<{ id?: string; title?: string }> };
    } | null;
  }>(admin, QUERY_LOCATION_CONTEXT, { id: locationId });
  if (json.errors?.length) return { error: errorText(json.errors) };
  const location = json.data?.companyLocation;
  if (!location?.id) return { error: "Shopify company location was not found for this store." };
  return {
    id: location.id,
    shippingCountryCode:
      location.shippingAddress?.countryCode?.trim().toUpperCase() ||
      location.billingAddress?.countryCode?.trim().toUpperCase() ||
      null,
    catalogIds: (location.catalogs?.nodes ?? []).map((node) => String(node.id || "")).filter(Boolean),
    catalogTitles: (location.catalogs?.nodes ?? [])
      .map((node) => String(node.title || "").trim())
      .filter(Boolean),
  };
}

async function loadOwnedCatalog(
  admin: CatalogAdminGraphQL,
  catalogId: string,
): Promise<{ id: string; title: string; status: string; typename: string } | { error: string }> {
  if (!isShopifyCatalogGid(catalogId)) return { error: "The selected catalog ID is not valid." };
  const json = await runGraphql<{
    catalog?: { id?: string; title?: string; status?: string; __typename?: string } | null;
  }>(admin, QUERY_CATALOG, { id: catalogId });
  if (json.errors?.length) return { error: errorText(json.errors) };
  const catalog = json.data?.catalog;
  if (!catalog?.id) return { error: "The selected catalog is missing or not available on this store." };
  return {
    id: catalog.id,
    title: String(catalog.title || ""),
    status: String(catalog.status || ""),
    typename: String(catalog.__typename || ""),
  };
}

async function loadOwnedMarket(
  admin: CatalogAdminGraphQL,
  marketId: string,
  companyLocationId: string,
): Promise<
  | {
      id: string;
      name: string;
      status: string;
      type: string;
      conditionTypes: string[];
      companyLocationApplicationLevel: string | null;
      specifiedCompanyLocationIds: string[];
      regionApplicationLevel: string | null;
      regionCountryCodes: string[];
      catalogs: CatalogOption[];
    }
  | { error: string }
> {
  if (!isShopifyMarketGid(marketId)) return { error: "The selected market ID is not valid." };
  const specified: string[] = [];
  let after: string | null = null;
  let market:
    | {
        id?: string;
        name?: string;
        status?: string;
        type?: string;
        catalogs?: { nodes?: Array<{ id?: string; title?: string; status?: string }> };
        conditions?: {
          conditionTypes?: string[];
          companyLocationsCondition?: {
            applicationLevel?: string | null;
            companyLocations?: {
              pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: Array<{ id?: string }>;
            } | null;
          } | null;
          regionsCondition?: {
            applicationLevel?: string | null;
            regions?: { nodes?: Array<{ code?: string | null } | null> } | null;
          } | null;
        } | null;
      }
    | null
    | undefined;

  for (let i = 0; i < PAGE_LIMIT; i++) {
    const json = await runGraphql<{ market?: typeof market }>(admin, QUERY_MARKET, {
      id: marketId,
      after,
    });
    if (json.errors?.length) return { error: errorText(json.errors) };
    market = json.data?.market;
    if (!market?.id) return { error: "The selected market is missing or not available on this store." };
    const page = market.conditions?.companyLocationsCondition?.companyLocations;
    for (const node of page?.nodes ?? []) {
      if (node?.id) specified.push(node.id);
    }
    if (specified.includes(companyLocationId)) break;
    if (!page?.pageInfo?.hasNextPage) break;
    const next = page.pageInfo.endCursor ?? null;
    if (!next || next === after) break;
    after = next;
  }

  if (!market?.id) return { error: "The selected market is missing or not available on this store." };
  return {
    id: market.id,
    name: String(market.name || ""),
    status: String(market.status || ""),
    type: String(market.type || ""),
    conditionTypes: market.conditions?.conditionTypes ?? [],
    companyLocationApplicationLevel:
      market.conditions?.companyLocationsCondition?.applicationLevel ?? null,
    specifiedCompanyLocationIds: specified,
    regionApplicationLevel: market.conditions?.regionsCondition?.applicationLevel ?? null,
    regionCountryCodes: (market.conditions?.regionsCondition?.regions?.nodes ?? [])
      .map((node) => String(node?.code || "").trim().toUpperCase())
      .filter(Boolean),
    catalogs: (market.catalogs?.nodes ?? [])
      .filter((node) => node.id && node.title)
      .map((node) => ({
        id: String(node.id),
        title: String(node.title),
        status: String(node.status || ""),
      })),
  };
}

function volumePricingNote(): string {
  return "Catalog assignment is separate from storefront volume pricing display.";
}

export async function validateCatalogAssignmentSelection(
  admin: CatalogAdminGraphQL,
  selection: CatalogAssignmentSelection,
  capabilities: B2bCatalogCapabilitiesView,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!capabilities.b2bCompaniesAccessible) {
    return { ok: false, error: "This store does not currently support Shopify B2B companies." };
  }
  if (!selectionIsComplete(selection)) {
    return {
      ok: false,
      error:
        selection.method === "market"
          ? "Select a B2B market before approval."
          : "Select a catalog before approval.",
    };
  }
  if (selection.method === "none") return { ok: true };
  if (selection.method === "direct") {
    if (!capabilities.directCatalogsSupported) {
      return {
        ok: false,
        error:
          "This Shopify plan does not support assigning catalogs directly to company locations.",
      };
    }
    const catalog = await loadOwnedCatalog(admin, selection.catalogId);
    if ("error" in catalog) return { ok: false, error: catalog.error };
    if (catalog.typename && catalog.typename !== "CompanyLocationCatalog") {
      return { ok: false, error: "Direct assignment requires a company location catalog." };
    }
    if (catalog.status !== "ACTIVE") {
      return { ok: false, error: "The selected catalog is inactive or archived." };
    }
    return { ok: true };
  }
  const market = await loadOwnedMarket(admin, selection.marketId, "");
  if ("error" in market) return { ok: false, error: market.error };
  if (market.status !== "ACTIVE") {
    return { ok: false, error: "The selected B2B market is not active." };
  }
  const activeCatalogs = market.catalogs.filter((catalog) => catalog.status === "ACTIVE");
  if (activeCatalogs.length === 0) {
    return { ok: false, error: "The selected B2B market has no active catalog." };
  }
  return { ok: true };
}

export async function applyCatalogAssignment(input: {
  admin: CatalogAdminGraphQL;
  shop: string;
  customData: Record<string, unknown>;
  companyLocationId: string;
  assignAddressFromRegistration?: boolean;
}): Promise<CatalogAssignmentRecord> {
  const { settings } = await getB2bAccessSettingsForShop(input.shop);
  const shopDefault = parseShopCatalogAssignmentDefault(settings.catalogAssignmentDefault);
  const selection = resolveCatalogAssignmentSelection(input.customData, shopDefault);
  const previous = readCatalogAssignmentRecord(input.customData);
  const capabilities = await inspectB2bCatalogCapabilities(input.admin, input.shop);

  const fail = (
    status: CatalogSyncStatus,
    lastError: string,
    extra?: Partial<CatalogAssignmentRecord>,
  ): CatalogAssignmentRecord => {
    const record: CatalogAssignmentRecord = {
      ...previous,
      ...selection,
      syncStatus: status,
      lastError,
      verifiedAt: null,
      inheritedCatalogTitles: extra?.inheritedCatalogTitles ?? [],
      addressWarning: extra?.addressWarning ?? null,
      volumePricingNote: volumePricingNote(),
    };
    writeCatalogAssignmentRecord(input.customData, record);
    return record;
  };

  if (selection.method === "none") {
    const record: CatalogAssignmentRecord = {
      ...previous,
      ...selection,
      syncStatus: "skipped",
      lastError: null,
      verifiedAt: new Date().toISOString(),
      inheritedCatalogTitles: [],
      addressWarning: null,
      volumePricingNote: volumePricingNote(),
    };
    writeCatalogAssignmentRecord(input.customData, record);
    return record;
  }

  const validation = await validateCatalogAssignmentSelection(input.admin, selection, capabilities);
  if (!validation.ok) return fail("failed", validation.error);

  const locationId = toShopifyCompanyLocationGid(input.companyLocationId);
  if (!isShopifyCompanyLocationGid(locationId)) {
    return fail("failed", "A Shopify company location is required before catalog assignment.");
  }

  if (input.assignAddressFromRegistration !== false) {
    try {
      await assignCompanyLocationAddressFromRegistration(
        input.admin,
        locationId,
        input.customData,
      );
    } catch {
      // Address assignment is best-effort; membership checks report missing country.
    }
  }

  const location = await loadLocationContext(input.admin, locationId);
  if ("error" in location) return fail("failed", location.error);

  if (selection.method === "direct") {
    const mutation = await runGraphql<{
      catalogContextUpdate?: {
        catalog?: { id?: string } | null;
        userErrors?: Array<{ message?: string }>;
      };
    }>(input.admin, MUTATION_CATALOG_CONTEXT_ADD, {
      catalogId: selection.catalogId,
      companyLocationIds: [locationId],
    });
    if (mutation.errors?.length) return fail("failed", errorText(mutation.errors));
    const userErrors = mutation.data?.catalogContextUpdate?.userErrors ?? [];
    if (userErrors.length > 0) {
      return fail(
        "failed",
        userErrors.map((item) => item.message).filter(Boolean).join("; ") ||
          "Shopify rejected the catalog assignment.",
      );
    }
    const verified = await loadLocationContext(input.admin, locationId);
    if ("error" in verified) return fail("failed", verified.error);
    if (!verified.catalogIds.includes(selection.catalogId)) {
      return fail("failed", "Shopify did not confirm the catalog on this company location.");
    }
    const record: CatalogAssignmentRecord = {
      ...previous,
      ...selection,
      syncStatus: "synchronized",
      lastError: null,
      verifiedAt: new Date().toISOString(),
      inheritedCatalogTitles: verified.catalogTitles,
      addressWarning: null,
      volumePricingNote: volumePricingNote(),
    };
    writeCatalogAssignmentRecord(input.customData, record);
    return record;
  }

  const market = await loadOwnedMarket(input.admin, selection.marketId, locationId);
  if ("error" in market) return fail("failed", market.error);
  const shippingCountry =
    location.shippingCountryCode || readRegistrationCountryCode(input.customData);
  const membership = evaluateMarketMembership({
    marketStatus: market.status,
    marketType: market.type,
    conditionTypes: market.conditionTypes,
    companyLocationApplicationLevel: market.companyLocationApplicationLevel,
    specifiedCompanyLocationIds: market.specifiedCompanyLocationIds,
    regionApplicationLevel: market.regionApplicationLevel,
    regionCountryCodes: market.regionCountryCodes,
    companyLocationId: locationId,
    shippingCountryCode: shippingCountry,
  });
  const inherited = market.catalogs
    .filter((catalog) => catalog.status === "ACTIVE")
    .map((catalog) => catalog.title);

  if (membership.missingAddress) {
    return fail("failed", membership.reason, {
      inheritedCatalogTitles: inherited,
      addressWarning: membership.reason,
    });
  }
  if (membership.requiresManualSetup) {
    return fail("manual_setup_required", membership.reason, {
      inheritedCatalogTitles: inherited,
    });
  }
  if (!membership.member) {
    return fail("failed", membership.reason, { inheritedCatalogTitles: inherited });
  }

  const record: CatalogAssignmentRecord = {
    ...previous,
    ...selection,
    syncStatus: "synchronized",
    lastError: null,
    verifiedAt: new Date().toISOString(),
    inheritedCatalogTitles: inherited,
    addressWarning: null,
    volumePricingNote: volumePricingNote(),
  };
  writeCatalogAssignmentRecord(input.customData, record);
  return record;
}

export async function saveShopCatalogAssignmentDefault(
  shop: string,
  defaults: ShopCatalogAssignmentDefault,
): Promise<void> {
  await saveB2bAccessSettingsForShop(shop, {
    b2bAccessSettings: {
      catalogAssignmentDefault: parseShopCatalogAssignmentDefault(defaults),
    },
  });
}

export function mergeCatalogAssignmentFromForm(
  customData: Record<string, unknown>,
  formData: FormData,
): CatalogAssignmentSelection {
  const method = String(formData.get("b2bCatalogMethod") ?? "none");
  const marketId = String(formData.get("b2bCatalogMarketId") ?? "").trim();
  const catalogId = String(formData.get("b2bCatalogId") ?? "").trim();
  const selection: CatalogAssignmentSelection = {
    method: method === "market" || method === "direct" ? method : "none",
    marketId,
    catalogId,
    override: true,
  };
  writeCatalogAssignmentRecord(customData, {
    ...selection,
    syncStatus: "pending",
  });
  return selection;
}
