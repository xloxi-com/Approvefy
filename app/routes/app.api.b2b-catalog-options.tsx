import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  inspectB2bCatalogCapabilities,
  listB2bMarkets,
  listCompanyLocationCatalogs,
} from "../lib/b2b-catalog-assignment.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  if (!shop) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const capabilities = await inspectB2bCatalogCapabilities(admin, shop);
  const [markets, catalogs] = await Promise.all([
    capabilities.b2bCompaniesAccessible ? listB2bMarkets(admin) : Promise.resolve({ markets: [] }),
    capabilities.directCatalogsSupported
      ? listCompanyLocationCatalogs(admin)
      : Promise.resolve({ catalogs: [], supported: false }),
  ]);
  const marketsError = "error" in markets ? markets.error : undefined;
  const catalogsError = "error" in catalogs ? catalogs.error : undefined;
  return Response.json(
    {
      ok: !marketsError && !catalogsError,
      capabilities,
      markets: markets.markets,
      catalogs: catalogs.catalogs,
      error: marketsError || catalogsError || null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
