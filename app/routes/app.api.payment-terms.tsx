import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { fetchPaymentTermsTemplates } from "../lib/shopify-company.server";
import { buildPaymentTermsSelectOptions } from "../lib/b2b-company-admin-settings";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  if (!session.shop) {
    return Response.json({ ok: false, options: [] }, { status: 401 });
  }
  const options = buildPaymentTermsSelectOptions(await fetchPaymentTermsTemplates(admin));
  return Response.json(
    { ok: true, options },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
