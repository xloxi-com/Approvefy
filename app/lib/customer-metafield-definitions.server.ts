/**
 * Discover Shopify CUSTOMER metafield definitions (Admin GraphQL).
 * Does NOT load customer records — definition catalog only.
 */

import {
  isReservedCustomerMetafieldDestination,
  normalizeMetafieldMappingOwner,
  SUPPORTED_SHOPIFY_METAFIELD_TYPES,
  type MetafieldMappingOwner,
} from "./customer-metafield-mapping";

export type AdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type CustomerMetafieldDefinitionSummary = {
  id: string;
  name: string;
  namespace: string;
  key: string;
  type: string;
  description: string | null;
  /** Whether Approvefy can safely offer this as a mapping destination. */
  eligible: boolean;
  ineligibleReason?: string;
};

export type DiscoverCustomerMetafieldDefinitionsResult = {
  definitions: CustomerMetafieldDefinitionSummary[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  error?: {
    code: "PERMISSION" | "THROTTLED" | "TRANSPORT" | "GRAPHQL" | "UNKNOWN";
    message: string;
  };
};

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 50;
const discoveryCache = new Map<
  string,
  { at: number; result: DiscoverCustomerMetafieldDefinitionsResult }
>();

function cacheKey(
  shop: string,
  ownerType: MetafieldMappingOwner,
  query: string,
  after: string | null,
): string {
  return `${shop.toLowerCase()}|${ownerType}|${query}|${after || ""}`;
}

function classifyAccess(def: {
  namespace: string;
  key: string;
  typeName: string;
  accessAdmin?: string | null;
}): { eligible: boolean; reason?: string } {
  if (isReservedCustomerMetafieldDestination(def.namespace, def.key)) {
    return { eligible: false, reason: "Reserved for Approvefy security or checkout systems." };
  }
  if (!SUPPORTED_SHOPIFY_METAFIELD_TYPES.has(def.typeName)) {
    return { eligible: false, reason: "Metafield type is not supported for mapping." };
  }
  // App-owned namespaces other apps control
  const ns = def.namespace.toLowerCase();
  if (ns.startsWith("$app:") || ns.startsWith("app--")) {
    return { eligible: false, reason: "App-owned metafields from other apps cannot be mapped." };
  }
  // access.admin MERCHANT_READ means merchant UI read-only — still writable via Admin API for
  // merchant-owned custom namespace in practice; block explicit NONE-like when exposed.
  const adminAccess = String(def.accessAdmin || "").toUpperCase();
  if (adminAccess === "PRIVATE" || adminAccess === "NONE") {
    return { eligible: false, reason: "Definition is not writable from Admin." };
  }
  return { eligible: true };
}

/**
 * Paginated discovery of metafield definitions for a Shopify owner type.
 * Defaults to CUSTOMER for backward compatibility.
 * `search` uses Shopify's query filter when provided.
 */
export async function discoverCustomerMetafieldDefinitions(
  admin: AdminGraphQL,
  opts: {
    shop: string;
    first?: number;
    after?: string | null;
    search?: string;
    skipCache?: boolean;
    /** CUSTOMER | COMPANY | COMPANY_LOCATION */
    ownerType?: MetafieldMappingOwner | string;
  },
): Promise<DiscoverCustomerMetafieldDefinitionsResult> {
  const shop = (opts.shop || "").trim().toLowerCase();
  const first = Math.min(50, Math.max(1, opts.first ?? 25));
  const after = opts.after?.trim() || null;
  const search = (opts.search || "").trim().slice(0, 100);
  const ownerType = normalizeMetafieldMappingOwner(opts.ownerType);

  const ck = cacheKey(shop, ownerType, search, after);
  if (!opts.skipCache) {
    const hit = discoveryCache.get(ck);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return hit.result;
    }
  }

  // Shopify metafieldDefinitions query filter
  const queryParts = [`owner_type:${ownerType}`];
  if (search) {
    // Prefer name/namespace/key substring via Shopify search syntax
    const safe = search.replace(/"/g, "");
    queryParts.push(`(name:*${safe}* OR namespace:*${safe}* OR key:*${safe}*)`);
  }
  const queryFilter = queryParts.join(" AND ");

  let response: Response;
  try {
    response = await admin.graphql(
      `#graphql
      query ApprovefyMetafieldDefinitions(
        $first: Int!
        $after: String
        $query: String
        $ownerType: MetafieldOwnerType!
      ) {
        metafieldDefinitions(first: $first, after: $after, ownerType: $ownerType, query: $query) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            name
            namespace
            key
            description
            type { name }
            access { admin }
          }
        }
      }`,
      {
        variables: {
          first,
          after,
          query: queryFilter,
          ownerType,
        },
      },
    );
  } catch (err) {
    return {
      definitions: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      error: {
        code: "TRANSPORT",
        message: "Could not reach Shopify Admin API.",
      },
    };
  }

  let data: {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: {
      metafieldDefinitions?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        nodes?: Array<{
          id?: string;
          name?: string;
          namespace?: string;
          key?: string;
          description?: string | null;
          type?: { name?: string };
          access?: { admin?: string | null };
        }>;
      };
    };
  };
  try {
    data = await response.json();
  } catch {
    return {
      definitions: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      error: { code: "TRANSPORT", message: "Invalid Shopify response." },
    };
  }

  if (data.errors?.length) {
    const msg = data.errors.map((e) => e.message || "").join("; ").toLowerCase();
    const code = data.errors.some(
      (e) => String(e.extensions?.code || "").includes("THROTTLE") || msg.includes("throttl"),
    )
      ? "THROTTLED"
      : msg.includes("access") || msg.includes("permission") || msg.includes("scope")
        ? "PERMISSION"
        : "GRAPHQL";
    return {
      definitions: [],
      pageInfo: { hasNextPage: false, endCursor: null },
      error: {
        code,
        message:
          code === "PERMISSION"
            ? "Missing permission to read customer metafield definitions. Ensure read_customers is granted."
            : code === "THROTTLED"
              ? "Shopify API rate limit reached. Try again shortly."
              : "Shopify returned an error loading metafield definitions.",
      },
    };
  }

  const conn = data.data?.metafieldDefinitions;
  const definitions: CustomerMetafieldDefinitionSummary[] = [];
  for (const node of conn?.nodes || []) {
    const id = String(node.id || "").trim();
    const namespace = String(node.namespace || "").trim();
    const key = String(node.key || "").trim();
    const typeName = String(node.type?.name || "").trim();
    const name = String(node.name || `${namespace}.${key}`).trim();
    if (!id || !namespace || !key || !typeName) continue;

    const access = classifyAccess({
      namespace,
      key,
      typeName,
      accessAdmin: node.access?.admin,
    });

    definitions.push({
      id,
      name,
      namespace,
      key,
      type: typeName,
      description: node.description ? String(node.description).slice(0, 300) : null,
      eligible: access.eligible,
      ineligibleReason: access.reason,
    });
  }

  // Prefer eligible first for UX
  definitions.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const result: DiscoverCustomerMetafieldDefinitionsResult = {
    definitions,
    pageInfo: {
      hasNextPage: Boolean(conn?.pageInfo?.hasNextPage),
      endCursor: conn?.pageInfo?.endCursor ?? null,
    },
  };

  if (shop) {
    discoveryCache.set(ck, { at: Date.now(), result });
    if (discoveryCache.size > CACHE_MAX) {
      const oldest = discoveryCache.keys().next().value;
      if (oldest != null) discoveryCache.delete(oldest);
    }
  }

  return result;
}

export function clearCustomerMetafieldDefinitionCache(shop?: string): void {
  if (!shop) {
    discoveryCache.clear();
    return;
  }
  const prefix = shop.trim().toLowerCase() + "|";
  for (const k of [...discoveryCache.keys()]) {
    if (k.startsWith(prefix)) discoveryCache.delete(k);
  }
}
