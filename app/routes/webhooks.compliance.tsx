import type { ActionFunctionArgs } from "react-router";
import { handleComplianceWebhookRequest } from "../lib/gdpr-compliance.server";

export const loader = () => new Response(null, { status: 405 });

export const action = async ({ request }: ActionFunctionArgs) => {
  return handleComplianceWebhookRequest(request);
};
