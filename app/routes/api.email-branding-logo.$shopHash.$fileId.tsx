import type { LoaderFunctionArgs } from "react-router";
import { readEmailBrandingLogoFile } from "../lib/email-branding-logo.server";

/**
 * Public opaque logo CDN for email branding assets stored in isolated local branding storage.
 * Does not expose registration documents or the private customer-upload bucket.
 */
export const loader = async ({ params }: LoaderFunctionArgs) => {
  const shopHash = String(params.shopHash || "");
  const fileId = String(params.fileId || "");
  const file = readEmailBrandingLogoFile(shopHash, fileId);
  if (!file.ok) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
