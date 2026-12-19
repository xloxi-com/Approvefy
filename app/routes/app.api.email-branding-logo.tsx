import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

export const loader = async () =>
  Response.json({ error: "Method not allowed" }, { status: 405 });

/**
 * Logo upload UI was removed from Email Branding.
 * New uploads are disabled. Previously uploaded assets remain readable via
 * `/api/email-branding-logo/:shopHash/:fileId` for delivered-email compatibility.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  await authenticate.admin(request);
  return Response.json(
    {
      ok: false,
      error: "Email logo upload is no longer available. Use the brand name in Email Branding.",
    },
    { status: 410 },
  );
};
