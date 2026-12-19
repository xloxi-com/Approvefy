/**
 * Staging-only Admin GraphQL helper that respects expiring offline tokens.
 *
 * Prefer paths:
 * 1) Official SDK lifecycle via local preview proxy (`/api/dev/offline-admin-graphql`)
 * 2) Direct Admin GraphQL using Session access token when still valid
 * 3) OAuth refresh_token grant + Prisma persistence (requires SHOPIFY_API_SECRET)
 *
 * Never prints access tokens, refresh tokens, or Authorization headers.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const EXPECTED_CLIENT = "d915bdc3b1b08393f68636970989c5e8";
const API_VERSION = "2026-10";
const WITHIN_MS_OF_EXPIRY = 5 * 60 * 1000;
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const DEV_RECOVERY_TOKEN_PATH =
  "D:\\Code Project\\shopify apps\\Approvefy\\Approvefy\\_approvefy-v2-staging\\_dev-keys\\dev-recovery.token";
const DEV_LOCK_JSON = path.join(
  REPO_ROOT,
  ".shopify",
  "dev",
  "app-dev-shopify.app.staging-dev.toml-cbe4.json",
);

const refreshLocks = new Map();

function assertStagingDb(url) {
  if (!url.includes("127.0.0.1") || !url.includes("approvefy_v2_staging")) {
    throw new Error("Refusing non-staging database URL");
  }
}

function readClientIdFromToml() {
  const toml = fs.readFileSync(path.join(REPO_ROOT, "shopify.app.staging-dev.toml"), "utf8");
  const m = toml.match(/^\s*client_id\s*=\s*"([^"]+)"/m);
  return m?.[1] || "";
}

function readPreviewAppUrl() {
  if (!fs.existsSync(DEV_LOCK_JSON)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(DEV_LOCK_JSON, "utf8"));
    const url = j?.details?.appUrl || j?.details?.localUrl || null;
    return typeof url === "string" && url.startsWith("http") ? url.replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

function readRecoveryToken() {
  if (!fs.existsSync(DEV_RECOVERY_TOKEN_PATH)) return null;
  const t = fs.readFileSync(DEV_RECOVERY_TOKEN_PATH, "utf8").trim();
  return t.length >= 16 ? t : null;
}

function redactAuthError(message) {
  return String(message || "")
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/shprt_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}

function sessionNeedsRefresh(expires, now = Date.now()) {
  if (!expires) return false;
  const ms = new Date(expires).getTime();
  if (!Number.isFinite(ms)) return false;
  return ms - now <= WITHIN_MS_OF_EXPIRY;
}

async function loadOfflineSession(prisma, shop = ALLOWED_SHOP) {
  const row = await prisma.session.findFirst({
    where: { shop, isOnline: false },
    orderBy: { expires: "desc" },
  });
  return row;
}

/**
 * Optimistic concurrency: only rotate credentials when the stored refresh token
 * still matches the value we presented (prevents stale overwrite after rotation).
 */
async function persistRotatedSession(prisma, prior, tokenResponse) {
  const expiresIn = Number(tokenResponse.expires_in) || 3600;
  const refreshExpiresIn = Number(tokenResponse.refresh_token_expires_in) || 7776000;
  const now = Date.now();
  const data = {
    accessToken: String(tokenResponse.access_token || ""),
    expires: new Date(now + expiresIn * 1000),
    refreshToken: String(tokenResponse.refresh_token || prior.refreshToken || ""),
    refreshTokenExpires: new Date(now + refreshExpiresIn * 1000),
    scope: tokenResponse.scope || prior.scope,
  };
  if (!data.accessToken || !data.refreshToken) {
    throw new Error("Refresh response missing access_token or refresh_token");
  }

  const result = await prisma.session.updateMany({
    where: {
      id: prior.id,
      shop: prior.shop,
      refreshToken: prior.refreshToken,
    },
    data,
  });

  if (result.count === 0) {
    // Another worker rotated first — reload winner; do not overwrite.
    const latest = await loadOfflineSession(prisma, prior.shop);
    if (!latest?.accessToken) {
      throw new Error("Session refresh lost race and no latest session remains");
    }
    return { session: latest, rotatedHere: false, staleOverwritePrevented: true };
  }

  const session = await prisma.session.findUnique({ where: { id: prior.id } });
  return { session, rotatedHere: true, staleOverwritePrevented: false };
}

async function refreshViaOAuth(prisma, prior, clientId, clientSecret) {
  const shop = prior.shop;
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: prior.refreshToken,
    }),
  });

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errCode = json && typeof json === "object" ? json.error : null;
    const errDesc =
      json && typeof json === "object" ? json.error_description || json.error : null;
    const err = new Error(
      redactAuthError(
        `oauth_refresh_failed http=${res.status} code=${errCode || "unknown"} desc=${errDesc || ""}`,
      ),
    );
    err.status = res.status;
    err.errorCode = errCode;
    throw err;
  }

  return persistRotatedSession(prisma, prior, json);
}

async function withShopRefreshLock(shop, fn) {
  const key = String(shop || "").toLowerCase();
  const prev = refreshLocks.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  refreshLocks.set(
    key,
    chained.finally(() => {
      if (refreshLocks.get(key) === chained) refreshLocks.delete(key);
    }),
  );
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function ensureFreshOfflineSession(prisma, shop = ALLOWED_SHOP) {
  return withShopRefreshLock(shop, async () => {
    let session = await loadOfflineSession(prisma, shop);
    if (!session?.accessToken) {
      throw new Error("No offline Session row for authorized shop");
    }

    if (!sessionNeedsRefresh(session.expires) || !session.refreshToken) {
      return {
        session,
        refreshed: false,
        path: "valid_access_token",
      };
    }

    const clientId = process.env.SHOPIFY_API_KEY || readClientIdFromToml();
    const clientSecret = (process.env.SHOPIFY_API_SECRET || "").trim();
    if (!clientId || clientId !== EXPECTED_CLIENT) {
      throw new Error("Refusing refresh: unexpected Shopify client identity");
    }
    if (!clientSecret) {
      return {
        session,
        refreshed: false,
        path: "needs_refresh_no_secret",
        needsProxy: true,
      };
    }

    const rotated = await refreshViaOAuth(prisma, session, clientId, clientSecret);
    return {
      session: rotated.session,
      refreshed: rotated.rotatedHere,
      staleOverwritePrevented: rotated.staleOverwritePrevented,
      path: "oauth_refresh",
    };
  });
}

/** Fixed documents mirroring app/lib/dev-offline-admin-graphql.server.ts (read-only). */
const ALLOWLISTED_OPERATIONS = {
  shopIdentity: {
    query: `query ApprovefyDevShopIdentity { shop { myshopifyDomain name } }`,
    variableKeys: [],
  },
  customerById: {
    query: `query ApprovefyDevCustomerById($id: ID!) {
      customer(id: $id) { id firstName lastName tags note }
    }`,
    variableKeys: ["id"],
  },
  customersSearch: {
    query: `query ApprovefyDevCustomersSearch($q: String!) {
      customers(first: 25, query: $q) {
        nodes { id firstName lastName tags note }
      }
    }`,
    variableKeys: ["q"],
  },
  checkoutGuards: {
    query: `query ApprovefyDevCheckoutGuards {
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
    variableKeys: [],
  },
  validationsSnapshot: {
    query: `query ApprovefyDevValidationsSnapshot {
      shop { myshopifyDomain }
      validations(first: 10) {
        nodes { id title enabled blockOnFailure }
      }
    }`,
    variableKeys: [],
  },
  validationConfigMetafield: {
    query: `query ApprovefyDevValidationConfigMetafield {
      validations(first: 10) {
        nodes {
          id
          title
          enabled
          blockOnFailure
          shopifyFunction { id title apiType }
          metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
            id type updatedAt value
          }
        }
      }
    }`,
    variableKeys: [],
  },
};

function resolveAllowlistedOperation(operation, variables) {
  const def = ALLOWLISTED_OPERATIONS[operation];
  if (!def) {
    throw new Error(
      `Unknown operation "${operation}". Allowed: ${Object.keys(ALLOWLISTED_OPERATIONS).join(", ")}`,
    );
  }
  const vars =
    variables && typeof variables === "object" && !Array.isArray(variables) ? variables : {};
  for (const key of Object.keys(vars)) {
    if (!def.variableKeys.includes(key)) {
      throw new Error(`Variable "${key}" not allowed for ${operation}`);
    }
  }
  for (const required of def.variableKeys) {
    if (!(required in vars)) {
      throw new Error(`Variable "${required}" required for ${operation}`);
    }
  }
  return {
    operation,
    query: def.query,
    variables: def.variableKeys.length ? vars : undefined,
  };
}

async function adminGraphqlViaProxy(shop, operation, variables) {
  const appUrl = readPreviewAppUrl();
  const token = readRecoveryToken();
  if (!appUrl || !token) {
    throw new Error("Preview proxy unavailable (missing appUrl or recovery token)");
  }
  // Named operation only — never forward arbitrary GraphQL documents.
  resolveAllowlistedOperation(operation, variables);

  const res = await fetch(`${appUrl}/api/dev/offline-admin-graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ shop, operation, variables }),
  });

  const json = await res.json().catch(() => ({}));
  return {
    path: "preview_sdk_proxy",
    httpStatus: json.httpStatus ?? res.status,
    ok: Boolean(json.ok),
    shop: json.shop || shop,
    operation: json.operation || operation,
    expiresIso: json.expiresIso || null,
    sessionIdPrefix: json.sessionIdPrefix || null,
    graphql: json.graphql,
    proxyHttpStatus: res.status,
    error: json.error ? redactAuthError(json.error) : undefined,
  };
}

async function adminGraphqlDirect(session, query, variables) {
  const shop = session.shop;
  const res = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": session.accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });

  let graphql = null;
  try {
    graphql = await res.json();
  } catch {
    graphql = { parseError: true };
  }

  return {
    path: "direct_access_token",
    httpStatus: res.status,
    ok: res.ok,
    shop,
    expiresIso: session.expires ? new Date(session.expires).toISOString() : null,
    sessionIdPrefix: String(session.id || "").slice(0, 12),
    graphql,
  };
}

/**
 * Execute Admin GraphQL with refresh-aware authentication for the authorized store.
 * Prefer `operation` (allowlisted). Raw `query` is denied on the proxy path.
 */
async function adminGraphql({
  shop = ALLOWED_SHOP,
  operation,
  query,
  variables,
  preferProxy = false,
} = {}) {
  if (shop !== ALLOWED_SHOP) {
    throw new Error(`Refusing shop outside authorization: ${shop}`);
  }
  assertStagingDb(STAGING_URL);

  const useNamed = typeof operation === "string" && operation.trim();
  if (!useNamed && preferProxy) {
    throw new Error("Proxy path requires a named allowlisted operation (raw query rejected).");
  }

  const resolved = useNamed
    ? resolveAllowlistedOperation(operation, variables)
    : { operation: null, query, variables };

  if (!resolved.query || typeof resolved.query !== "string") {
    throw new Error("GraphQL query/operation is required");
  }

  if (preferProxy) {
    return adminGraphqlViaProxy(shop, resolved.operation, resolved.variables);
  }

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const ensured = await ensureFreshOfflineSession(prisma, shop);

    if (ensured.needsProxy) {
      if (!resolved.operation) {
        throw new Error("Token refresh requires proxy + named operation (raw query rejected).");
      }
      return adminGraphqlViaProxy(shop, resolved.operation, resolved.variables);
    }

    let result = await adminGraphqlDirect(
      ensured.session,
      resolved.query,
      resolved.variables,
    );

    // Bounded single retry on HTTP 401: refresh once (or proxy), then retry.
    if (result.httpStatus === 401) {
      const clientSecret = (process.env.SHOPIFY_API_SECRET || "").trim();
      if (clientSecret && ensured.session.refreshToken) {
        const rotated = await withShopRefreshLock(shop, async () => {
          const latest = await loadOfflineSession(prisma, shop);
          return refreshViaOAuth(prisma, latest, EXPECTED_CLIENT, clientSecret);
        });
        result = await adminGraphqlDirect(
          rotated.session,
          resolved.query,
          resolved.variables,
        );
        result.path = "direct_after_401_refresh";
        result.retriedAfter401 = true;
      } else {
        if (!resolved.operation) {
          throw new Error("401 recovery via proxy requires a named operation.");
        }
        result = await adminGraphqlViaProxy(shop, resolved.operation, resolved.variables);
        result.retriedAfter401 = true;
      }
    }

    if (result.httpStatus === 403) {
      result.authClass = "authorization_or_scope_failure";
      result.retryable = false;
    } else if (result.httpStatus === 401) {
      result.authClass = "authentication_failure";
      result.retryable = false;
    }

    result.refreshPath = ensured.path;
    result.refreshed = Boolean(ensured.refreshed);
    result.operation = resolved.operation || undefined;
    return result;
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = {
  ALLOWED_SHOP,
  EXPECTED_CLIENT,
  API_VERSION,
  WITHIN_MS_OF_EXPIRY,
  ALLOWLISTED_OPERATIONS,
  assertStagingDb,
  sessionNeedsRefresh,
  redactAuthError,
  persistRotatedSession,
  withShopRefreshLock,
  ensureFreshOfflineSession,
  resolveAllowlistedOperation,
  adminGraphql,
  adminGraphqlViaProxy,
  readPreviewAppUrl,
  readClientIdFromToml,
};
