import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  ALLOWED_UPLOAD_MIMES,
  registrationRowsOwnFileRef,
  sanitizeDownloadFilename,
  sanitizeErrorForLog,
} from "../lib/security.server";
import {
  downloadFileFromStorage,
  verifyStorageRefOwnershipForShop,
} from "../lib/supabase.server";
import {
  downloadOwnedRegistrationFileById,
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
        await appendPersonalDataAccessLog({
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
      await appendPersonalDataAccessLog({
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

  let targetReg: { id: string; customData: unknown } | null = null;
  if (registrationIdParam) {
    if (registrationIdParam.startsWith("gid://")) {
      targetReg = await prisma.registration.findFirst({
        where: { shop, customerId: registrationIdParam },
        select: { id: true, customData: true },
      });
    } else {
      const normalizedRegId = registrationIdParam.startsWith("db-")
        ? registrationIdParam.slice(3)
        : registrationIdParam;
      targetReg = await prisma.registration.findFirst({
        where: { id: normalizedRegId, shop },
        select: { id: true, customData: true },
      });
      if (!targetReg && !registrationIdParam.startsWith("db-")) {
        targetReg = await prisma.registration.findFirst({
          where: { shop, customerId: registrationIdParam },
          select: { id: true, customData: true },
        });
      }
    }
  }

  const expectedRegistrationId = targetReg
    ? targetReg.id
    : registrationIdParam && !registrationIdParam.startsWith("gid://")
      ? registrationIdParam.startsWith("db-")
        ? registrationIdParam.slice(3)
        : registrationIdParam
      : null;

  const ownership = await verifyStorageRefOwnershipForShop(fileUrl, shop, {
    registrationId: expectedRegistrationId,
  });
  if (!ownership.ok) {
    await appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "download_file",
      resourceType: "registration_file",
      resourceId: targetReg?.id || registrationIdParam || null,
      outcome: "denied",
      metadata: {
        reason: ownership.reason,
        unresolvedLegacy: ownership.isUnresolvedLegacy === true,
      },
    });
    return new Response("URL or storage reference not allowed", {
      status: 403,
      headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
    });
  }
  const parsedRef = ownership.ref;

  // Indexed RegistrationFile ownership is authoritative; tenant_path fallback requires a single
  // indexed registration lookup (never an unbounded shop-wide customData scan).
  if (ownership.via !== "registration_file") {
    if (!targetReg) {
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: registrationIdParam || null,
        outcome: "denied",
        metadata: { reason: registrationIdParam ? "not_owned" : "missing_registration_context" },
      });
      return new Response("File not found", {
        status: 404,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }

    const tenantRows = [targetReg];
    const canonicalStorageUri = `storage://${parsedRef.bucket}/${parsedRef.objectPath}`;
    const ownsFile =
      registrationRowsOwnFileRef(tenantRows, fileUrl) ||
      registrationRowsOwnFileRef(tenantRows, canonicalStorageUri) ||
      registrationRowsOwnFileRef(tenantRows, parsedRef.objectPath);

    if (!ownsFile) {
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: targetReg.id,
        outcome: "denied",
        metadata: { reason: "not_owned" },
      });
      return new Response("File not found", {
        status: 404,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }
  }

  const resolvedResourceId = ownership.registrationFileId || targetReg?.id || registrationIdParam || null;

  try {
    const dl = await downloadFileFromStorage(fileUrl, { expectedShop: shop });
    if (!dl.ok) {
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: resolvedResourceId,
        outcome: "error",
        metadata: { status: dl.status },
      });
      return new Response(dl.error, {
        status: dl.status,
        headers: PRIVATE_DOWNLOAD_BASE_HEADERS,
      });
    }

    await appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "download_file",
      resourceType: "registration_file",
      resourceId: resolvedResourceId,
      outcome: "success",
      metadata: { via: ownership.via },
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
