import { getOfflineAdminForShop } from "./offline-admin.server";

type AdminGraphql = {
    graphql: (
        query: string,
        options?: { variables?: Record<string, unknown> },
    ) => Promise<Response>;
};

const CUSTOMER_TAGS_QUERY = `#graphql
  query ApprovefyStorefrontCustomerTags($id: ID!) {
    customer(id: $id) { tags }
  }`;

/** Storefront guard: load Shopify customer tags even when app-proxy session has no Admin client. */
export async function fetchStorefrontCustomerTags(
    shop: string,
    customerDigits: string,
    admin: AdminGraphql | null,
): Promise<string[] | null> {
    const normalizedShop = (shop || "").trim();
    const digits = (customerDigits || "").trim();
    if (!normalizedShop || !digits || !/^\d{1,20}$/.test(digits)) {
        return null;
    }

    const gid = `gid://shopify/Customer/${digits}`;
    const variables = { id: gid };

    try {
        let res: Response | null = null;
        if (admin) {
            res = await admin.graphql(CUSTOMER_TAGS_QUERY, { variables });
        } else {
            // Prefer SDK offline admin (auto-refresh) over raw Session.accessToken.
            const offline = await getOfflineAdminForShop(normalizedShop);
            res = await offline.admin.graphql(CUSTOMER_TAGS_QUERY, { variables });
        }
        if (!res?.ok) return null;
        const json = (await res.json()) as {
            data?: { customer?: { tags?: string[] } | null };
            errors?: unknown[];
        };
        const tags = json.data?.customer?.tags;
        // Missing customer data or GraphQL errors are not proof of an unregistered customer.
        if (json.errors?.length || !Array.isArray(tags) || !tags.every((t) => typeof t === "string")) return null;
        return tags;
    } catch {
        return null;
    }
}
