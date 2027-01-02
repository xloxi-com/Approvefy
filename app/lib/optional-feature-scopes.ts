/**
 * Optional Shopify access scopes for opt-in features.
 *
 * These scopes are declared in `[access_scopes] optional_scopes` and requested
 * only when a merchant chooses to use the feature. A write scope includes the
 * matching read scope, so only the write handle is declared and requested.
 * https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes
 *
 * Safe for client and server.
 */

export type OptionalScopeFeature = "checkout_validation" | "online_store_navigation";

export const OPTIONAL_FEATURE_SCOPES: Record<
  OptionalScopeFeature,
  { required: readonly string[]; request: readonly string[] }
> = {
  checkout_validation: {
    required: ["read_validations", "write_validations"],
    request: ["write_validations"],
  },
  online_store_navigation: {
    required: ["read_online_store_navigation", "write_online_store_navigation"],
    request: ["write_online_store_navigation"],
  },
};

export const ALL_OPTIONAL_FEATURE_SCOPES: readonly string[] = Object.values(
  OPTIONAL_FEATURE_SCOPES,
).flatMap((feature) => [...feature.required]);

export function parseScopeList(raw: string | readonly (string | null | undefined)[] | null | undefined): string[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  return [
    ...new Set(
      (list as readonly (string | null | undefined)[])
        .map((scope) => String(scope ?? "").trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/** True when `granted` holds `scope` directly or through its write counterpart. */
export function hasGrantedScope(granted: readonly string[], scope: string): boolean {
  const needed = scope.trim().toLowerCase();
  if (!needed) return false;
  if (granted.includes(needed)) return true;
  return needed.startsWith("read_") && granted.includes(`write_${needed.slice(5)}`);
}

export function findMissingScopes<T extends string>(
  granted: readonly string[],
  required: readonly T[],
): T[] {
  return required.filter((scope) => !hasGrantedScope(granted, scope));
}

export function isScopeAccessDeniedError(message: string | null | undefined): boolean {
  return /access.?denied|required access|access scope/i.test(String(message ?? ""));
}

/**
 * Bring the stored session scope string in line with Shopify for the optional
 * feature scopes only. Every other stored handle is left untouched.
 * Returns null when nothing changed or Shopify returned no scopes.
 */
export function reconcileSessionFeatureScopes(
  stored: string | null | undefined,
  liveGranted: readonly string[],
): string | null {
  const live = parseScopeList(liveGranted);
  if (live.length === 0) return null;
  const current = parseScopeList(stored);
  const drift = ALL_OPTIONAL_FEATURE_SCOPES.some(
    (scope) => hasGrantedScope(current, scope) !== hasGrantedScope(live, scope),
  );
  if (!drift) return null;
  const kept = current.filter((scope) => !ALL_OPTIONAL_FEATURE_SCOPES.includes(scope));
  const added = ALL_OPTIONAL_FEATURE_SCOPES.filter((scope) => live.includes(scope));
  return [...kept, ...added].join(",");
}

/**
 * Shopify managed-install URL. With `optionalScopes` it asks for those optional
 * scopes; without them it asks the merchant to approve required scopes.
 */
export function buildScopeAuthorizationUrl(
  shop: string | null | undefined,
  clientId: string | null | undefined,
  optionalScopes: readonly string[] = [],
): string | null {
  const store = String(shop ?? "").trim().toLowerCase().match(/^([a-z0-9][a-z0-9-]*)\.myshopify\.com$/)?.[1];
  const id = String(clientId ?? "").trim();
  if (!store || !/^[a-zA-Z0-9]+$/.test(id)) return null;
  const base = `https://admin.shopify.com/store/${store}/oauth/install?client_id=${id}`;
  return optionalScopes.length ? `${base}&optional_scopes=${optionalScopes.join(",")}` : base;
}

export type ScopesDetailLike = {
  granted: readonly string[];
  required: readonly string[];
  optional: readonly string[];
};

export type ScopesBridgeLike = {
  query: () => Promise<ScopesDetailLike>;
  request: (scopes: string[]) => Promise<{ result: string; detail?: ScopesDetailLike }>;
};

export type FeatureScopeRequestOutcome =
  | { status: "granted" }
  | { status: "declined" }
  | { status: "redirect"; url: string }
  | { status: "unavailable" }
  | { status: "error" };

/**
 * Ask the merchant for one feature's scopes. Call only from an explicit click.
 * Already-granted scopes never open a second prompt.
 */
export async function requestFeatureScopes(
  bridge: ScopesBridgeLike | null | undefined,
  feature: OptionalScopeFeature,
  context: { shop?: string | null; clientId?: string | null } = {},
): Promise<FeatureScopeRequestOutcome> {
  if (!bridge || typeof bridge.query !== "function" || typeof bridge.request !== "function") {
    return { status: "unavailable" };
  }
  const { required, request } = OPTIONAL_FEATURE_SCOPES[feature];
  const redirectOr = (
    scopes: readonly string[],
    fallback: "unavailable" | "error",
  ): FeatureScopeRequestOutcome => {
    const url = buildScopeAuthorizationUrl(context.shop, context.clientId, scopes);
    return url ? { status: "redirect", url } : { status: fallback };
  };

  let detail: ScopesDetailLike;
  try {
    detail = await bridge.query();
  } catch {
    return { status: "error" };
  }
  if (findMissingScopes(parseScopeList(detail?.granted), required).length === 0) {
    return { status: "granted" };
  }

  const toRequest = [...request];
  const optional = parseScopeList(detail?.optional);
  if (findMissingScopes(optional, toRequest).length > 0) {
    // Required scopes cannot be requested dynamically; managed install handles them.
    if (findMissingScopes(parseScopeList(detail?.required), toRequest).length === 0) {
      return redirectOr([], "unavailable");
    }
    return { status: "unavailable" };
  }

  try {
    const response = await bridge.request(toRequest);
    if (response?.result === "granted-all") return { status: "granted" };
    if (response?.result === "declined-all") return { status: "declined" };
    return { status: "error" };
  } catch {
    return redirectOr(toRequest, "error");
  }
}
