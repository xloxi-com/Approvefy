/**
 * Authenticated Admin API — discover CUSTOMER metafield definitions for Form Builder mapping.
 */
import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  clearCustomerMetafieldDefinitionCache,
  discoverCustomerMetafieldDefinitions,
} from "../lib/customer-metafield-definitions.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  if (!shop) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url);
  const search = url.searchParams.get("q") || url.searchParams.get("search") || "";
  const after = url.searchParams.get("after");
  const refresh = url.searchParams.get("refresh") === "1";
  const firstRaw = parseInt(url.searchParams.get("first") || "25", 10);
  const first = Number.isFinite(firstRaw) ? firstRaw : 25;
  const ownerRaw = (url.searchParams.get("ownerType") || url.searchParams.get("owner") || "CUSTOMER")
    .trim()
    .toUpperCase();
  const ownerType =
    ownerRaw === "COMPANY"
      ? "COMPANY"
      : ownerRaw === "COMPANY_LOCATION"
        ? "COMPANY_LOCATION"
        : "CUSTOMER";

  if (refresh) {
    clearCustomerMetafieldDefinitionCache(shop);
  }

  const result = await discoverCustomerMetafieldDefinitions(admin, {
    shop,
    first,
    after,
    search,
    skipCache: refresh,
    ownerType,
  });

  // Only return eligible destinations to the UI by default; include ineligible when ?all=1
  const includeAll = url.searchParams.get("all") === "1";
  const definitions = includeAll
    ? result.definitions
    : result.definitions.filter((d) => d.eligible);

  const createHintByOwner: Record<string, string> = {
    CUSTOMER:
      "To create a new customer metafield, open Shopify Admin → Settings → Custom data → Customers → Add definition. Approvefy does not create definitions automatically.",
    COMPANY:
      "To create a new company metafield, open Shopify Admin → Settings → Custom data → Companies → Add definition. Approvefy does not create definitions automatically.",
    COMPANY_LOCATION:
      "To create a new company location metafield, open Shopify Admin → Settings → Custom data → Company locations → Add definition. Approvefy does not create definitions automatically.",
  };

  return new Response(
    JSON.stringify({
      definitions,
      pageInfo: result.pageInfo,
      ownerType,
      error: result.error ?? null,
      createHint: createHintByOwner[ownerType] || createHintByOwner.CUSTOMER,
    }),
    {
      status: result.error?.code === "PERMISSION" ? 403 : 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=30" },
    },
  );
};
