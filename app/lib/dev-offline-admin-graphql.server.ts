/**
 * Fail-closed policy + named-operation allowlist for the local-only
 * offline Admin GraphQL diagnostic endpoint.
 *
 * Never forward arbitrary caller GraphQL documents.
 * Never return access/refresh tokens.
 */
import { timingSafeEqual } from "node:crypto";

export const AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP = "test-kqnmlfaz.myshopify.com";
export const AUTHORIZED_DEV_OFFLINE_ADMIN_CLIENT_ID =
  "d915bdc3b1b08393f68636970989c5e8";

export type DevOfflineAdminOperationId =
  | "shopIdentity"
  | "customerById"
  | "customersSearch"
  | "checkoutGuards"
  | "validationsSnapshot"
  | "validationConfigMetafield";

type OperationDef = {
  id: DevOfflineAdminOperationId;
  /** Fixed document — never taken from the caller. */
  query: string;
  /** Allowed variable keys only (extra keys rejected). */
  variableKeys: readonly string[];
};

const OPERATIONS: Record<DevOfflineAdminOperationId, OperationDef> = {
  shopIdentity: {
    id: "shopIdentity",
    variableKeys: [],
    query: `#graphql
      query ApprovefyDevShopIdentity {
        shop { myshopifyDomain name }
      }`,
  },
  customerById: {
    id: "customerById",
    variableKeys: ["id"],
    // PCD: do not select email / phone / address.
    query: `#graphql
      query ApprovefyDevCustomerById($id: ID!) {
        customer(id: $id) { id firstName lastName tags note }
      }`,
  },
  customersSearch: {
    id: "customersSearch",
    variableKeys: ["q"],
    query: `#graphql
      query ApprovefyDevCustomersSearch($q: String!) {
        customers(first: 25, query: $q) {
          nodes { id firstName lastName tags note }
        }
      }`,
  },
  checkoutGuards: {
    id: "checkoutGuards",
    variableKeys: [],
    query: `#graphql
      query ApprovefyDevCheckoutGuards {
        shop {
          myshopifyDomain
          merchantGuard: metafield(namespace: "approvefy", key: "checkout_guard") {
            id type updatedAt value
          }
        }
        currentAppInstallation {
          appGuard: metafield(namespace: "$app:approvefy", key: "checkout_guard") {
            id type updatedAt value
          }
        }
      }`,
  },
  validationsSnapshot: {
    id: "validationsSnapshot",
    variableKeys: [],
    query: `#graphql
      query ApprovefyDevValidationsSnapshot {
        shop { myshopifyDomain }
        validations(first: 10) {
          nodes {
            id
            title
            enabled
            blockOnFailure
          }
        }
      }`,
  },
  validationConfigMetafield: {
    id: "validationConfigMetafield",
    variableKeys: [],
    // Config lives on the Validation resource metafield (not AppInstallation).
    query: `#graphql
      query ApprovefyDevValidationConfigMetafield {
        validations(first: 10) {
          nodes {
            id
            title
            enabled
            blockOnFailure
            shopifyFunction { id title apiType }
            metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
              id
              type
              updatedAt
              value
            }
          }
        }
      }`,
  },
};

export function listDevOfflineAdminOperations(): DevOfflineAdminOperationId[] {
  return Object.keys(OPERATIONS) as DevOfflineAdminOperationId[];
}

export function isDevOfflineAdminOperationId(
  value: unknown,
): value is DevOfflineAdminOperationId {
  return typeof value === "string" && value in OPERATIONS;
}

export function getDevOfflineAdminOperation(
  id: DevOfflineAdminOperationId,
): OperationDef {
  return OPERATIONS[id];
}

function isTruthyProductionSignal(env: NodeJS.ProcessEnv): boolean {
  const nodeEnv = (env.NODE_ENV || "").trim().toLowerCase();
  const vercelEnv = (env.VERCEL_ENV || "").trim().toLowerCase();
  const vercel = (env.VERCEL || "").trim();
  if (nodeEnv === "production") return true;
  if (vercelEnv === "production" || vercelEnv === "preview") return true;
  if (vercel === "1") return true;
  return false;
}

/**
 * Availability gate for the diagnostic offline Admin GraphQL endpoint.
 * NODE_ENV alone is insufficient — production/Vercel signals also deny.
 */
export function assertDevOfflineAdminGraphqlAvailable(
  env: NodeJS.ProcessEnv = process.env,
): { ok: true } | { ok: false; status: number; error: string } {
  if (isTruthyProductionSignal(env)) {
    return {
      ok: false,
      status: 404,
      error: "Development offline Admin GraphQL is unavailable in production deployments.",
    };
  }

  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (devEnv !== "local") {
    return {
      ok: false,
      status: 404,
      error: "Development offline Admin GraphQL is disabled outside local development.",
    };
  }

  const allowed = (env.APPROVEFY_DEV_ALLOWED_SHOP || "").trim().toLowerCase();
  if (!allowed) {
    return {
      ok: false,
      status: 503,
      error: "APPROVEFY_DEV_ALLOWED_SHOP is required for the offline Admin GraphQL diagnostic.",
    };
  }
  if (allowed !== AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP) {
    return {
      ok: false,
      status: 403,
      error: "Development offline Admin GraphQL allowlist does not match the authorized shop.",
    };
  }

  return { ok: true };
}

export function verifyDevOfflineAdminGraphqlAuth(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): { ok: true } | { ok: false; status: number; error: string } {
  const availability = assertDevOfflineAdminGraphqlAvailable(env);
  if (!availability.ok) return availability;

  const expectedToken = (env.APPROVEFY_DEV_RECOVERY_TOKEN || "").trim();
  if (expectedToken.length < 16) {
    return {
      ok: false,
      status: 503,
      error: "APPROVEFY_DEV_RECOVERY_TOKEN is not configured (>= 16 chars required).",
    };
  }

  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const supplied = (
    bearerMatch?.[1] ||
    request.headers.get("x-approvefy-recovery-token") ||
    ""
  ).trim();

  if (!supplied) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const a = Buffer.from(expectedToken, "utf8");
  const b = Buffer.from(supplied, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}

export function assertAuthorizedDevOfflineAdminShop(
  shop: string,
): { ok: true; shop: string } | { ok: false; status: number; error: string } {
  const normalized = (shop || "").trim().toLowerCase();
  if (!normalized || !normalized.endsWith(".myshopify.com")) {
    return {
      ok: false,
      status: 400,
      error: "Valid development shop domain (*.myshopify.com) is required.",
    };
  }
  if (normalized !== AUTHORIZED_DEV_OFFLINE_ADMIN_SHOP) {
    return {
      ok: false,
      status: 403,
      error: "Shop is not authorized for offline Admin GraphQL diagnostics.",
    };
  }
  return { ok: true, shop: normalized };
}

export function resolveDevOfflineAdminGraphqlRequest(input: {
  shop?: unknown;
  operation?: unknown;
  /** Rejected: arbitrary GraphQL forwarding is not supported. */
  query?: unknown;
  variables?: unknown;
}):
  | {
      ok: true;
      shop: string;
      operationId: DevOfflineAdminOperationId;
      query: string;
      variables: Record<string, unknown> | undefined;
    }
  | { ok: false; status: number; error: string } {
  if (typeof input.query === "string" && input.query.trim()) {
    return {
      ok: false,
      status: 400,
      error:
        "Arbitrary GraphQL documents are rejected. Use a named allowlisted operation id.",
    };
  }

  if (!isDevOfflineAdminOperationId(input.operation)) {
    return {
      ok: false,
      status: 400,
      error: `Unknown or missing operation. Allowed: ${listDevOfflineAdminOperations().join(", ")}.`,
    };
  }

  const shopGate = assertAuthorizedDevOfflineAdminShop(
    typeof input.shop === "string" ? input.shop : "",
  );
  if (!shopGate.ok) return shopGate;

  const def = getDevOfflineAdminOperation(input.operation);
  const rawVars =
    input.variables && typeof input.variables === "object" && !Array.isArray(input.variables)
      ? (input.variables as Record<string, unknown>)
      : {};

  const keys = Object.keys(rawVars);
  for (const key of keys) {
    if (!def.variableKeys.includes(key)) {
      return {
        ok: false,
        status: 400,
        error: `Variable "${key}" is not allowed for operation ${def.id}.`,
      };
    }
  }
  for (const required of def.variableKeys) {
    if (!(required in rawVars)) {
      return {
        ok: false,
        status: 400,
        error: `Variable "${required}" is required for operation ${def.id}.`,
      };
    }
  }

  // Customer id must stay on Customer GIDs for the authorized store fixtures.
  if (def.id === "customerById") {
    const id = String(rawVars.id || "");
    if (!/^gid:\/\/shopify\/Customer\/\d{1,20}$/.test(id)) {
      return {
        ok: false,
        status: 400,
        error: "customerById requires a Customer GID.",
      };
    }
  }

  if (def.id === "customersSearch") {
    const q = String(rawVars.q || "").trim();
    if (!q || q.length > 120) {
      return {
        ok: false,
        status: 400,
        error: "customersSearch query must be a non-empty bounded string.",
      };
    }
  }

  return {
    ok: true,
    shop: shopGate.shop,
    operationId: def.id,
    query: def.query,
    variables: def.variableKeys.length ? rawVars : undefined,
  };
}

/** Strip secrets if a GraphQL payload somehow echoed them. */
export function redactDevOfflineAdminGraphqlPayload(payload: unknown): unknown {
  if (payload == null) return payload;
  const text = JSON.stringify(payload);
  const redacted = text
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/shprt_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/"accessToken"\s*:\s*"[^"]*"/gi, '"accessToken":"[redacted]"')
    .replace(/"refreshToken"\s*:\s*"[^"]*"/gi, '"refreshToken":"[redacted]"');
  try {
    return JSON.parse(redacted);
  } catch {
    return { redacted: true };
  }
}
