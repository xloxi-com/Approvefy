type AdminGraphqlClient = {
    graphql: (
        query: string,
        options?: { variables?: Record<string, unknown> },
    ) => Promise<Response>;
};

const MARKET_COUNTRIES_TTL_MS = 10 * 60_000;
const MARKET_COUNTRIES_MAX = 500;
const marketCountriesCache = new Map<string, { codes: string[]; at: number }>();

function setMarketCountriesCache(key: string, value: { codes: string[]; at: number }): void {
    marketCountriesCache.set(key, value);
    if (marketCountriesCache.size > MARKET_COUNTRIES_MAX) {
        const oldest = marketCountriesCache.keys().next().value;
        if (oldest != null) marketCountriesCache.delete(oldest);
    }
}

/** Normalize ISO country codes from Liquid / GraphQL into a sorted unique list. */
export function normalizeMarketCountryCodes(raw: unknown): string[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
        const code = String(item ?? "")
            .trim()
            .toUpperCase();
        if (code.length !== 2 || seen.has(code)) continue;
        seen.add(code);
        out.push(code);
    }
    return out.length > 0 ? out.sort() : null;
}

function collectCodesFromRegionNodes(
    nodes: Array<{ code?: string | null } | null | undefined> | null | undefined,
    into: Set<string>,
): void {
    for (const region of nodes ?? []) {
        const code = region?.code;
        if (code) into.add(String(code).toUpperCase());
    }
}

/**
 * Active Shopify Markets / ships-to country codes (Admin GraphQL).
 * Requires `read_markets` for Markets; falls back to shop shipping countries.
 */
export async function fetchActiveMarketCountryCodes(
    admin: AdminGraphqlClient | null | undefined,
    shop: string,
): Promise<string[] | null> {
    if (!admin || !shop.trim()) return null;

    const cacheKey = shop.trim().toLowerCase();
    const cached = marketCountriesCache.get(cacheKey);
    if (cached && Date.now() - cached.at < MARKET_COUNTRIES_TTL_MS) {
        return cached.codes;
    }

    try {
        const codes = new Set<string>();
        let marketsCursor: string | null = null;
        let hasMoreMarkets = true;

        while (hasMoreMarkets) {
            const res = await admin.graphql(
                `#graphql
                query ApprovefyActiveMarketCountries($cursor: String) {
                    markets(first: 25, query: "status:ACTIVE", after: $cursor) {
                        pageInfo {
                            hasNextPage
                            endCursor
                        }
                        nodes {
                            conditions {
                                regionsCondition {
                                    regions(first: 100) {
                                        nodes {
                                            ... on MarketRegionCountry {
                                                code
                                            }
                                        }
                                    }
                                }
                            }
                            regions(first: 100) {
                                nodes {
                                    ... on MarketRegionCountry {
                                        code
                                    }
                                }
                            }
                        }
                    }
                }`,
                { variables: { cursor: marketsCursor } },
            );
            const json = (await res.json()) as {
                data?: {
                    markets?: {
                        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
                        nodes?: Array<{
                            conditions?: {
                                regionsCondition?: {
                                    regions?: {
                                        nodes?: Array<{ code?: string | null } | null>;
                                    };
                                };
                            };
                            regions?: {
                                nodes?: Array<{ code?: string | null } | null>;
                            };
                        }>;
                    };
                };
                errors?: Array<{ message?: string }>;
            };

            if (json.errors?.length) {
                console.warn(
                    "[Approvefy] Active market countries GraphQL errors:",
                    json.errors.map((e) => e.message).join("; "),
                );
                break;
            }

            const markets = json.data?.markets;
            if (!markets?.nodes?.length) break;

            for (const market of markets.nodes) {
                collectCodesFromRegionNodes(
                    market.conditions?.regionsCondition?.regions?.nodes,
                    codes,
                );
                collectCodesFromRegionNodes(market.regions?.nodes, codes);
            }

            hasMoreMarkets = markets.pageInfo?.hasNextPage === true;
            marketsCursor = markets.pageInfo?.endCursor ?? null;
        }

        if (codes.size === 0) {
            const shopRes = await admin.graphql(
                `#graphql
                query ApprovefyShopAvailableCountries {
                    shop {
                        shipsToCountries
                        countriesInShippingZones {
                            countryCodes
                        }
                    }
                }`,
            );
            const shopJson = (await shopRes.json()) as {
                data?: {
                    shop?: {
                        shipsToCountries?: string[] | null;
                        countriesInShippingZones?: { countryCodes?: string[] | null } | null;
                    };
                };
            };
            const shop = shopJson.data?.shop;
            for (const code of shop?.shipsToCountries ?? []) {
                if (code) codes.add(String(code).toUpperCase());
            }
            for (const code of shop?.countriesInShippingZones?.countryCodes ?? []) {
                if (code) codes.add(String(code).toUpperCase());
            }
        }

        const result = [...codes].sort();
        if (result.length === 0) return null;

        setMarketCountriesCache(cacheKey, { codes: result, at: Date.now() });
        return result;
    } catch (error) {
        console.warn("[Approvefy] Active market countries fetch failed:", error);
        return null;
    }
}
