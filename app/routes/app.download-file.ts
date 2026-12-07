import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  registrationRowsOwnFileRef,
  sanitizeDownloadFilename,
  sanitizeErrorForLog,
} from "../lib/security.server";
import { downloadFileFromStorage, parseStorageReference } from "../lib/supabase.server";

/**
 * Authenticated, tenant-scoped file download proxy:
 *   /app/download-file?url=<storage_ref_or_legacy_supabase_url>&name=<filename>[&inline=1]
 *
 * Security invariants (Phase 08A):
 * - Requires authenticated Shopify admin session (`authenticate.admin`).
 * - Strictly parses & validates storage reference (blocks SSRF & arbitrary URL proxying).
 * - Verifies that `session.shop` owns a `Registration` referencing this file before serving bytes.
 * - Uses server-side service-role Storage download (supports BOTH private `storage://` objects
 *   AND legacy `https://.../object/public/b2b-uploads/...` URLs after private-bucket cutover).
 * - Enforces `Cache-Control: private, no-store, max-age=0` and `X-Content-Type-Options: nosniff`.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim();
  if (!shop) {
    return new Response("Unauthorized", { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;
  const fileUrl = (searchParams.get("url") || "").trim();
  const safeFileName = sanitizeDownloadFilename(searchParams.get("name") || "download");
  const inline = searchParams.get("inline") === "1";

  if (!fileUrl) {
    return new Response("Missing url parameter", { status: 400 });
  }

  const parsedRef = parseStorageReference(fileUrl);
  if (!parsedRef) {
    return new Response("URL or storage reference not allowed", { status: 403 });
  }

  // Tenant ownership verification: confirm this shop actually owns a registration referencing this file.
  const tenantRows = await prisma.registration.findMany({
    where: { shop },
    select: { customData: true },
  });

  const canonicalStorageUri = `storage://${parsedRef.bucket}/${parsedRef.objectPath}`;
  const ownsFile =
    registrationRowsOwnFileRef(tenantRows, fileUrl) ||
    registrationRowsOwnFileRef(tenantRows, canonicalStorageUri) ||
    registrationRowsOwnFileRef(tenantRows, parsedRef.objectPath);

  if (!ownsFile) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const result = await downloadFileFromStorage(fileUrl);
    if (!result.ok) {
      return new Response(result.error, {
        status: result.status,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      });
    }

    const disposition = inline ? "inline" : "attachment";
    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Length": result.buffer.byteLength.toString(),
        "Content-Disposition": `${disposition}; filename="${safeFileName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[Approvefy] Download proxy error:", sanitizeErrorForLog(err));
    return new Response("Failed to download file", {
      status: 500,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  }
};
