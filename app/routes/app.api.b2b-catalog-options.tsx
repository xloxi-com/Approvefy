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
  return Response.json(
    {
      ok: !markets.error && !("error" in catalogs && catalogs.error),
      capabilities,
      markets: markets.markets,
      catalogs: catalogs.catalogs,
      error: markets.error || ("error" in catalogs ? catalogs.error : undefined) || null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
