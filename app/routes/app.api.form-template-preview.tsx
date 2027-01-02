import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { getTemplatePreviewPayload } from "../lib/registration-form-templates";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  const id = String(new URL(request.url).searchParams.get("id") || "").trim();
  const preview = id ? getTemplatePreviewPayload(id) : null;
  if (!preview) {
    return Response.json({ ok: false, fields: [] }, { status: 404 });
  }
  return Response.json(
    { ok: true, id, fields: preview.fields },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
