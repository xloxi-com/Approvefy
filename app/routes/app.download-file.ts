import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  registrationRowsOwnFileRef,
  sanitizeDownloadFilename,
} from "../lib/security.server";
import { downloadFileFromStorage } from "../lib/supabase.server";
import {
  downloadOwnedRegistrationFileById,
  findOwnedRegistrationFileByRef,
} from "../lib/registration-files.server";
import { appendPersonalDataAccessLog } from "../lib/personal-data-access-log.server";

/**
 * Authenticated, tenant-verified file download proxy:
 *   GET /app/download-file?fileId=<id>
 *   GET /app/download-file?url=<storage_ref_or_url>&name=<filename>[&registrationId=<id>]
 *
 * Security invariants:
 * - Requires authenticated Shopify admin session (`authenticate.admin`).
 * - Verifies ownership via `RegistrationFile` (Phase 03C) first, falling back safely to
 *   legacy `Registration.customData` owned by `session.shop`.
 * - Supports private `storage://` refs, isolated local Storage, AND legacy public `b2b-uploads` URLs.
 * - Enforces `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim();
  if (!shop) {
    return new Response("Unauthorized", { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;
  const fileIdParam = (searchParams.get("fileId") || "").trim();
  if (fileIdParam) {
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
      return new Response(dlById.error, { status: dlById.status });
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
    return new Response(new Uint8Array(dlById.buffer), {
      status: 200,
      headers: {
        "Content-Type": dlById.contentType,
        "Content-Length": dlById.buffer.byteLength.toString(),
        "Content-Disposition": `attachment; filename="${encodeURIComponent(dlById.filename)}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  const fileUrl = (searchParams.get("url") || "").trim();
  const registrationIdParam = (searchParams.get("registrationId") || "").trim();
  const fileName = sanitizeDownloadFilename(searchParams.get("name") || "download");

  if (!fileUrl) {
    return new Response("Missing url or fileId parameter", { status: 400 });
  }

  // Phase 03C: check structured RegistrationFile ownership first, then fall back to legacy Registration.customData
  const ownedFileRow = await findOwnedRegistrationFileByRef(shop, fileUrl);
  if (!ownedFileRow) {
    const whereClause = registrationIdParam
      ? {
          shop,
          id: registrationIdParam.startsWith("db-")
            ? registrationIdParam.slice(3)
            : registrationIdParam,
        }
      : { shop };

    const tenantRows = await prisma.registration.findMany({
      where: whereClause,
      select: { customData: true },
    });

    if (!registrationRowsOwnFileRef(tenantRows, fileUrl)) {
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
      return new Response("File not found", { status: 404 });
    }
  }

  const dl = await downloadFileFromStorage(fileUrl);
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
    return new Response(dl.error, { status: dl.status });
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

  return new Response(new Uint8Array(dl.buffer), {
    status: 200,
    headers: {
      "Content-Type": dl.contentType,
      "Content-Length": dl.buffer.byteLength.toString(),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
};
