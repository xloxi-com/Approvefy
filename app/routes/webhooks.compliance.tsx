import type { ActionFunctionArgs } from "react-router";
import { handleShopifyComplianceRequest } from "../lib/gdpr-compliance.server";

export const loader = () => new Response(null, { status: 405 });

export const action = async ({ request }: ActionFunctionArgs) => {
  return handleShopifyComplianceRequest(request);
};
