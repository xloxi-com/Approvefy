import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { mergeEmbedParamsForServerPath } from "../lib/shopify-embed-navigation";
import { authenticate } from "../shopify.server";

/** Legacy path — keep old /app/customer/:id links working under /app/customers/:id. */
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  const rawId = params.id;
  if (!rawId) {
    return redirect(mergeEmbedParamsForServerPath("/app/customers", new URL(request.url).searchParams));
  }
  return redirect(
    mergeEmbedParamsForServerPath(
      `/app/customers/${encodeURIComponent(rawId)}`,
      new URL(request.url).searchParams,
    ),
  );
};

export default function LegacyCustomerDetailRedirect() {
  return null;
}
