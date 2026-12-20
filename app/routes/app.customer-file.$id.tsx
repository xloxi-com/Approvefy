import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  sanitizeDownloadFilename,
  sanitizeErrorForLog,
  validateUploadedFileBuffer,
} from "../lib/security.server";
import {
  downloadFileFromStorage,
  verifyStorageRefOwnershipForShop,
} from "../lib/supabase.server";
import { appendPersonalDataAccessLog } from "../lib/personal-data-access-log.server";

const PRIVATE_CUSTOMER_FILE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  // Require authenticated Shopify merchant session (prevents unauthenticated & cross-tenant access)
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim();
  if (!shop) {
    return new Response("Unauthorized", { status: 401, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  const rawId = params.id;
  if (!rawId) {
    return new Response("Missing id", { status: 400, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  const url = new URL(request.url);
  const field = url.searchParams.get("field");
  if (!field) {
    return new Response("Missing field", { status: 400, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }
  const indexParam = url.searchParams.get("index");
  const requestedIndex = indexParam != null && /^\d+$/.test(indexParam) ? Number(indexParam) : 0;

  const id = decodeURIComponent(rawId);
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  // Strictly scope lookup to the authenticated merchant tenant (`shop`)
  const reg = await prisma.registration.findFirst({
    where: isDbOnly
      ? { id: registrationId as string, shop }
      : { customerId: id, shop },
    select: { id: true, customData: true },
  });

  if (
    !reg ||
    !reg.customData ||
    typeof reg.customData !== "object" ||
    Array.isArray(reg.customData)
  ) {
    await appendPersonalDataAccessLog({
      shop,
      actorType: "merchant_admin",
      actorId: session?.id ?? null,
      action: "download_file",
      resourceType: "registration_file",
      resourceId: id,
      outcome: "denied",
      metadata: { via: "customer_file", reason: "registration_not_found" },
    });
    return new Response("File not found", { status: 404, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  const source = reg.customData as Record<string, unknown>;
  const raw = source[field];
  if (raw == null) {
    return new Response("File not found", { status: 404, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
  }

  const pickFile = (value: unknown) => {
    if (!value) return null;
    if (typeof value === "string") return { url: value };
    if (typeof value !== "object") return null;
    if (Array.isArray(value)) {
      const item = value[requestedIndex] ?? value[0];
      if (!item) return null;
      if (typeof item === "string") return { url: item };
      return typeof item === "object" ? (item as Record<string, unknown>) : null;
    }
    return value as Record<string, unknown>;
  };

  const file = pickFile(parsed) as
    | ({ data?: string; url?: string; storagePath?: string; type?: string; name?: string } & Record<string, unknown>)
    | null;

  if (!file) {
    return new Response("File not found", { status: 404, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  const safeName = sanitizeDownloadFilename(
    typeof file.name === "string" ? file.name : "download"
  );

  const storageRef =
    typeof file.url === "string" && file.url.trim()
      ? file.url.trim()
      : typeof file.storagePath === "string" && file.storagePath.trim()
        ? file.storagePath.trim()
        : null;

  // Support tenant-owned Storage URL / `storage://` references directly
  if (storageRef) {
    const ownership = await verifyStorageRefOwnershipForShop(storageRef, shop, {
      registrationId: reg.id,
    });
    if (!ownership.ok) {
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: reg.id,
        outcome: "denied",
        metadata: {
          via: "customer_file",
          reason: ownership.reason,
          unresolvedLegacy: ownership.isUnresolvedLegacy === true,
        },
      });
      return new Response("File not found", { status: 403, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
    }

    try {
      const dl = await downloadFileFromStorage(storageRef, { expectedShop: shop });
      if (!dl.ok) {
        await appendPersonalDataAccessLog({
          shop,
          actorType: "merchant_admin",
          actorId: session?.id ?? null,
          action: "download_file",
          resourceType: "registration_file",
          resourceId: reg.id,
          outcome: "error",
          metadata: { via: "customer_file", status: dl.status },
        });
        return new Response("File not found", {
          status: dl.status === 403 ? 403 : 404,
          headers: PRIVATE_CUSTOMER_FILE_HEADERS,
        });
      }
      await appendPersonalDataAccessLog({
        shop,
        actorType: "merchant_admin",
        actorId: session?.id ?? null,
        action: "download_file",
        resourceType: "registration_file",
        resourceId: reg.id,
        outcome: "success",
        metadata: { via: "customer_file_storage" },
      });
      return new Response(new Uint8Array(dl.buffer), {
        status: 200,
        headers: {
          "Content-Type": dl.contentType,
          "Content-Length": dl.buffer.byteLength.toString(),
          "Content-Disposition": `attachment; filename="${encodeURIComponent(safeName)}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store, max-age=0",
          "CDN-Cache-Control": "no-store",
          "Vercel-CDN-Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[Approvefy] Customer file download error:", sanitizeErrorForLog(err));
      return new Response("Failed to download file", {
        status: 500,
        headers: PRIVATE_CUSTOMER_FILE_HEADERS,
      });
    }
  }

  // Legacy base64-encoded data stored in DB (served strictly to owning tenant)
  const data = file.data;
  if (typeof data !== "string" || !data) {
    return new Response("File not found", { status: 404, headers: PRIVATE_CUSTOMER_FILE_HEADERS });
  }

  const cleanBase64 = data.includes(",") ? data.split(",")[1] : data;
  const buf = Buffer.from(cleanBase64, "base64");
  const validated = validateUploadedFileBuffer(buf, null);
  const safeMime = validated.ok ? validated.mime : "application/octet-stream";

  await appendPersonalDataAccessLog({
    shop,
    actorType: "merchant_admin",
    actorId: session?.id ?? null,
    action: "download_file",
    resourceType: "registration_file",
    resourceId: reg.id,
    outcome: "success",
    metadata: { via: "customer_file_base64" },
  });

  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": safeMime,
      "Content-Length": buf.byteLength.toString(),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(safeName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
      "CDN-Cache-Control": "no-store",
      "Vercel-CDN-Cache-Control": "no-store",
    },
  });
};
