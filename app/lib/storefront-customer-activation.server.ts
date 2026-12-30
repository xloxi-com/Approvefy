/**
 * Classic account activation through Storefront GraphQL customerActivateByUrl.
 * Never logs activation URLs, passwords, or Storefront tokens.
 * Never overwrites an already enabled customer password.
 */

import { SHOPIFY_ADMIN_API_VERSION_STRING } from "./shopify-api-version";

export type StorefrontActivationAdmin = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

const TOKEN_TITLE = "Approvefy Classic activation";
const REQUIRED_SCOPE = "unauthenticated_write_customers";

const LIST_TOKENS_QUERY = `#graphql
  query ApprovefyStorefrontAccessTokens {
    shop {
      storefrontAccessTokens(first: 100) {
        nodes {
          title
          accessToken
          accessScopes {
            handle
          }
        }
      }
    }
  }
`;

const CREATE_TOKEN_MUTATION = `#graphql
  mutation ApprovefyStorefrontAccessTokenCreate($input: StorefrontAccessTokenInput!) {
    storefrontAccessTokenCreate(input: $input) {
      storefrontAccessToken {
        accessToken
        accessScopes {
          handle
        }
        title
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const ACTIVATE_BY_URL_MUTATION = `#graphql
  mutation ApprovefyCustomerActivateByUrl($activationUrl: URL!, $password: String!) {
    customerActivateByUrl(activationUrl: $activationUrl, password: $password) {
      customer {
        id
      }
      customerUserErrors {
        field
        message
        code
      }
    }
  }
`;

const tokenCache = new Map<string, string>();

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeShop(shop: string): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

function scopesIncludeWriteCustomers(scopes: unknown): boolean {
  if (!Array.isArray(scopes)) return false;
  return scopes.some((scope) => {
    const handle =
      scope && typeof scope === "object" && "handle" in scope
        ? String((scope as { handle?: unknown }).handle || "")
        : "";
    return handle === REQUIRED_SCOPE;
  });
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return asRecord(await res.json());
  } catch {
    return null;
  }
}

export async function resolveStorefrontAccessToken(
  admin: StorefrontActivationAdmin,
  shop: string,
): Promise<string | null> {
  const shopDomain = normalizeShop(shop);
  if (!shopDomain) return null;
  const cached = tokenCache.get(shopDomain);
  if (cached) return cached;

  try {
    const listed = await readJson(await admin.graphql(LIST_TOKENS_QUERY));
    const shopNode = asRecord(asRecord(listed?.data)?.shop);
    const connection = asRecord(shopNode?.storefrontAccessTokens);
    const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
    for (const node of nodes) {
      const token = asRecord(node);
      const accessToken = typeof token?.accessToken === "string" ? token.accessToken.trim() : "";
      if (
        accessToken &&
        String(token?.title || "") === TOKEN_TITLE &&
        scopesIncludeWriteCustomers(token?.accessScopes)
      ) {
        tokenCache.set(shopDomain, accessToken);
        return accessToken;
      }
    }
  } catch {
    // Create a token below.
  }

  try {
    const created = await readJson(
      await admin.graphql(CREATE_TOKEN_MUTATION, {
        variables: { input: { title: TOKEN_TITLE } },
      }),
    );
    const payload = asRecord(asRecord(created?.data)?.storefrontAccessTokenCreate);
    const errors = Array.isArray(payload?.userErrors) ? payload.userErrors : [];
    const tokenNode = asRecord(payload?.storefrontAccessToken);
    const accessToken =
      typeof tokenNode?.accessToken === "string" ? tokenNode.accessToken.trim() : "";
    if (errors.length > 0 || !accessToken) return null;
    if (!scopesIncludeWriteCustomers(tokenNode?.accessScopes)) return null;
    tokenCache.set(shopDomain, accessToken);
    return accessToken;
  } catch {
    return null;
  }
}

export async function activateClassicCustomerByUrl(opts: {
  shop: string;
  storefrontAccessToken: string;
  activationUrl: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<
  { ok: true; customerId: string | null } | { ok: false; error: string; rejected?: boolean }
> {
  const shopDomain = normalizeShop(opts.shop);
  const token = String(opts.storefrontAccessToken || "").trim();
  const activationUrl = String(opts.activationUrl || "").trim();
  const password = String(opts.password || "");
  if (!shopDomain || !token || !activationUrl || !password) {
    return { ok: false, error: "Classic password activation is missing required credentials." };
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(
      `https://${shopDomain}/api/${SHOPIFY_ADMIN_API_VERSION_STRING}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Storefront-Access-Token": token,
        },
        body: JSON.stringify({
          query: ACTIVATE_BY_URL_MUTATION,
          variables: { activationUrl, password },
        }),
      },
    );
    const json = await readJson(res);
    const payload = asRecord(asRecord(json?.data)?.customerActivateByUrl);
    const errors = Array.isArray(payload?.customerUserErrors) ? payload.customerUserErrors : [];
    if (res.status === 401 || res.status === 403) tokenCache.delete(shopDomain);
    if (errors.length > 0) {
      return { ok: false, error: "Classic password activation failed.", rejected: true };
    }
    const topLevelErrors = Array.isArray(json?.errors) ? json.errors : json?.errors ? [json.errors] : [];
    const customer = asRecord(payload?.customer);
    const customerId = typeof customer?.id === "string" && customer.id ? customer.id : null;
    // GraphQL reports failures with HTTP 200, so only a returned customer proves activation.
    if (!res.ok || topLevelErrors.length > 0 || !customerId) {
      return { ok: false, error: "Classic password activation failed." };
    }
    return { ok: true, customerId };
  } catch {
    return { ok: false, error: "Classic password activation failed." };
  }
}

export function clearStorefrontAccessTokenCacheForTesting(): void {
  tokenCache.clear();
}
