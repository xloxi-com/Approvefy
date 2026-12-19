import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  sanitizeDownloadFilename,
  validateUploadedFileBuffer,
} from "../lib/security.server";
import { downloadFileFromStorage } from "../lib/supabase.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  // Require authenticated Shopify merchant session (prevents unauthenticated & cross-tenant access)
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

  const id = decodeURIComponent(rawId);
  const isDbOnly = id.startsWith("db-");
  const registrationId = isDbOnly ? id.slice(3) : null;

  // Strictly scope lookup to the authenticated merchant tenant (`shop`)
  const reg = await prisma.registration.findFirst({
    where: isDbOnly
      ? { id: registrationId as string, shop }
      : { customerId: id, shop },
    select: { customData: true },
  });

  if (
    !reg ||
    !reg.customData ||
    typeof reg.customData !== "object" ||
    Array.isArray(reg.customData)
  ) {
    return new Response("File not found", { status: 404 });
  }

  const source = reg.customData as Record<string, unknown>;
  const raw = source[field];
  if (typeof raw !== "string") {
    return new Response("File not found", { status: 404 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return new Response("File not found", { status: 404 });
  }

  const pickFile = (value: unknown) => {
    if (!value || typeof value !== "object") return null;
    if (Array.isArray(value)) {
      return value.length > 0 && typeof value[0] === "object"
        ? (value[0] as Record<string, unknown>)
        : null;
    }
    return value as Record<string, unknown>;
  };

  const file = pickFile(parsed) as
    | ({ data?: string; url?: string; type?: string; name?: string } & Record<string, unknown>)
    | null;

  if (!file) {
    return new Response("File not found", { status: 404 });
  }

  const safeName = sanitizeDownloadFilename(
    typeof file.name === "string" ? file.name : "download"
  );

  // Support tenant-owned Storage URL / `storage://` references directly
  if (typeof file.url === "string" && file.url.trim()) {
    const dl = await downloadFileFromStorage(file.url.trim());
    if (!dl.ok) {
      return new Response("File not found", { status: dl.status === 403 ? 403 : 404 });
    }
    return new Response(new Uint8Array(dl.buffer), {
      status: 200,
      headers: {
        "Content-Type": dl.contentType,
        "Content-Length": dl.buffer.byteLength.toString(),
        "Content-Disposition": `attachment; filename="${encodeURIComponent(safeName)}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  // Legacy base64-encoded data stored in DB (served strictly to owning tenant)
  const data = file.data;
  if (typeof data !== "string" || !data) {
    return new Response("File not found", { status: 404 });
  }

  const cleanBase64 = data.includes(",") ? data.split(",")[1] : data;
  const buf = Buffer.from(cleanBase64, "base64");
  const validated = validateUploadedFileBuffer(buf, null);
  const safeMime = validated.ok ? validated.mime : "application/octet-stream";

  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": safeMime,
      "Content-Length": buf.byteLength.toString(),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(safeName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
};
