import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { sanitizeDownloadFilename } from "../lib/security.server";
import { downloadFileFromStorage } from "../lib/supabase.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop?.trim();
  if (!shop) {
    return new Response("Unauthorized", { status: 401 });
  }

  const rawId = params.id;
  if (!rawId) {
    return new Response("Missing id", { status: 400 });
  }

  const url = new URL(request.url);
  const field = url.searchParams.get("field");
  if (!field) {
    return new Response("Missing field", { status: 400 });
  }
  const indexParam = url.searchParams.get("index");
  const requestedIndex = indexParam != null && /^\d+$/.test(indexParam) ? Number(indexParam) : 0;

  const id = decodeURIComponent(rawId);
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  // Strictly tenant-scoped lookup (prevents cross-tenant IDOR file downloads).
  const reg = await prisma.registration.findFirst({
    where: isDbOnly ? { id: registrationId as string, shop } : { customerId: id, shop },
    select: { customData: true },
  });

  if (!reg || !reg.customData || typeof reg.customData !== "object" || Array.isArray(reg.customData)) {
    return new Response("File not found", { status: 404 });
  }

  const source = reg.customData as Record<string, unknown>;
  const raw = source[field];
  if (raw == null) {
    return new Response("File not found", { status: 404 });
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
    return new Response("File not found", { status: 404 });
  }

  const safeName = sanitizeDownloadFilename(typeof file.name === "string" ? file.name : "download");

  // Case 1: Legacy base64-encoded data stored in DB
  if (typeof file.data === "string" && file.data) {
    const binary = Buffer.from(file.data, "base64");
    const mime = typeof file.type === "string" && file.type ? file.type : "application/octet-stream";
    return new Response(new Uint8Array(binary), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": binary.byteLength.toString(),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // Case 2: Storage reference (`storage://...` or legacy Supabase public URL)
  const storageRef = typeof file.url === "string" && file.url.trim()
    ? file.url.trim()
    : typeof file.storagePath === "string" && file.storagePath.trim()
      ? file.storagePath.trim()
      : null;

  if (storageRef) {
    const downloaded = await downloadFileFromStorage(storageRef);
    if (!downloaded.ok) {
      return new Response(downloaded.error, { status: downloaded.status });
    }
    return new Response(new Uint8Array(downloaded.buffer), {
      status: 200,
      headers: {
        "Content-Type": downloaded.contentType,
        "Content-Length": downloaded.buffer.byteLength.toString(),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return new Response("File not found", { status: 404 });
};
