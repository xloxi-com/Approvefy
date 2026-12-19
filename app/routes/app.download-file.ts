import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  ALLOWED_UPLOAD_MIMES,
  isTenantStoragePathAllowedForShop,
  registrationRowsOwnFileRef,
  sanitizeDownloadFilename,
  sanitizeErrorForLog,
} from "../lib/security.server";
import {
  downloadFileFromStorage,
  parseStorageReference,
} from "../lib/supabase.server";
import {
  downloadOwnedRegistrationFileById,
  findOwnedRegistrationFileByRef,
} from "../lib/registration-files.server";
import { appendPersonalDataAccessLog } from "../lib/personal-data-access-log.server";

const PRIVATE_DOWNLOAD_BASE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

function canRenderInlineSafely(contentType: string): boolean {
  return (ALLOWED_UPLOAD_MIMES as readonly string[]).includes(contentType.trim().toLowerCase());
}

/**
 * Authenticated, tenant-verified file download proxy:
 *   GET /app/download-file?fileId=<id>[&inline=1]
 *   GET /app/download-file?url=<storage_ref_or_url>&name=<filename>[&registrationId=<id>][&inline=1]
 *
 * Security invariants:
 * - Requires authenticated Shopify admin session (`authenticate.admin`).
 * - Strictly parses & validates storage bucket/path (blocks SSRF, traversal, and cross-tenant paths).
 * - Verifies ownership via `RegistrationFile` (Phase 03C) first, falling back safely to
 *   legacy `Registration.customData` owned by `session.shop`.
 * - Supports private `storage://` refs, isolated local Storage, AND legacy public `b2b-uploads` URLs.
 * - Enforces `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store, max-age=0`.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim();
  if (!shop) {
    return new Response("Unauthorized", {
      status: 401,
      headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
    });
  }

  const searchParams = new URL(request.url).searchParams;
  const inlineRequested = searchParams.get("inline") === "1";
  const fileIdParam = (searchParams.get("fileId") || "").trim();
  if (fileIdParam) {
    try {
      const dlById = await downloadOwnedRegistrationFileById(shop, fileIdParam);
      if (!dlById.ok) {
        void appendPersonalDataAccessLog({
          shop,
          actorType: "merchant_admin",
          actorId: session?.id ?? null,
          action: "download_file",
          resourceType: "registration_file",
          resourceId: fileIdParam,
          outcome: "denied",
          metadata: { status: dlById.status },
        });
        return new Response(dlById.error, {
          status: dlById.status,
          headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
        });
      }
      void appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: fileIdParam,
        outcome: "success",
        metadata: { via: "fileId" },
      });
      const disposition =
        inlineRequested && canRenderInlineSafely(dlById.contentType) ? "inline" : "attachment";
      return new Response(new Uint8Array(dlById.buffer), {
        status: 200,
        headers: {
          "Content-Type": dlById.contentType,
          "Content-Length": dlById.buffer.byteLength.toString(),
          "Content-Disposition": `${disposition}; filename="${encodeURIComponent(dlById.filename)}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store, max-age=0",
          "CDN-Cache-Control": "no-store",
          "Vercel-CDN-Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[Approvefy] Download fileId proxy error:", sanitizeErrorForLog(err));
      return new Response("Failed to download file", {
        status: 500,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }
  }

  const fileUrl = (searchParams.get("url") || "").trim();
  const registrationIdParam = (searchParams.get("registrationId") || "").trim();
  const fileName = sanitizeDownloadFilename(searchParams.get("name") || "download");

  if (!fileUrl) {
    return new Response("Missing url or fileId parameter", {
      status: 400,
      headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
    });
  }

  const parsedRef = parseStorageReference(fileUrl);
  if (!parsedRef || !isTenantStoragePathAllowedForShop(parsedRef.objectPath, shop)) {
    void appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "download_file",
      resourceType: "registration_file",
      resourceId: registrationIdParam || null,
      outcome: "denied",
      metadata: { reason: "invalid_or_cross_tenant_ref" },
    });
    return new Response("URL or storage reference not allowed", {
      status: 403,
      headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
    });
  }

  // Phase 03C: check structured RegistrationFile ownership first, then fall back to legacy Registration.customData
  const ownedFileRow = await findOwnedRegistrationFileByRef(shop, fileUrl);
  if (!ownedFileRow) {
    const normalizedRegId = registrationIdParam
      ? registrationIdParam.startsWith("db-")
        ? registrationIdParam.slice(3)
        : registrationIdParam
      : "";
    const whereClause = normalizedRegId
      ? {
          shop,
          OR: [{ id: normalizedRegId }, { customerId: registrationIdParam }],
        }
      : { shop };

    const tenantRows = await prisma.registration.findMany({
      where: whereClause,
      select: { customData: true },
    });

    const canonicalStorageUri = `storage://${parsedRef.bucket}/${parsedRef.objectPath}`;
    const ownsFile =
      registrationRowsOwnFileRef(tenantRows, fileUrl) ||
      registrationRowsOwnFileRef(tenantRows, canonicalStorageUri) ||
      registrationRowsOwnFileRef(tenantRows, parsedRef.objectPath);

    if (!ownsFile) {
      void appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: registrationIdParam || null,
        outcome: "denied",
        metadata: { reason: "not_owned" },
      });
      return new Response("File not found", {
        status: 404,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }
  }

  try {
    const dl = await downloadFileFromStorage(fileUrl, { expectedShop: shop });
    if (!dl.ok) {
      void appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: ownedFileRow?.id || registrationIdParam || null,
        outcome: "error",
        metadata: { status: dl.status },
      });
      return new Response(dl.error, {
        status: dl.status,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }

    void appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "download_file",
      resourceType: "registration_file",
      resourceId: ownedFileRow?.id || registrationIdParam || null,
      outcome: "success",
      metadata: { via: "url_ref" },
    });

    const disposition =
      inlineRequested && canRenderInlineSafely(dl.contentType) ? "inline" : "attachment";
    return new Response(new Uint8Array(dl.buffer), {
      status: 200,
      headers: {
        "Content-Type": dl.contentType,
        "Content-Length": dl.buffer.byteLength.toString(),
        "Content-Disposition": `${disposition}; filename="${encodeURIComponent(fileName)}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
        "CDN-Cache-Control": "no-store",
        "Vercel-CDN-Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[Approvefy] Download proxy error:", sanitizeErrorForLog(err));
    return new Response("Failed to download file", {
      status: 500,
      headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
    });
  }
};
