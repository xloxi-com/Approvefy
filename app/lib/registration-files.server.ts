/**
 * Phase 03C: Private Storage + `RegistrationFile` metadata persistence integration.
 *
 * Security invariants:
 * - Tenant-scoped object paths (`tenants/<shopHash>/registrations/<ts>-<uuid>.<ext>`).
 * - DB-enforced tenant composite FK (`RegistrationFile(registrationId, shop)` -> `Registration(id, shop)`).
 * - Actual decoded byte-size (`<= 25 MB`) & magic-byte MIME validation before upload or persistence.
 * - Computes SHA-256 checksum on validated buffer.
 * - Consistent failure recovery: if DB metadata insert fails after upload, uploaded Storage object is cleaned up.
 * - Backward-compatible reads for `RegistrationFile` rows, `storage://` refs, legacy public URLs, and legacy base64.
 * - Never automatically deletes or rewrites existing historical uploads.
 */

import { createHash } from "node:crypto";
import prisma from "../db.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import {
  sanitizeDownloadFilename,
  validateUploadedFileBuffer,
} from "./security.server";
import {
  createSignedStorageUrl,
  deleteSupabaseFilesFromCustomData,
  downloadFileFromStorage,
  parseStorageReference,
  uploadFileToSupabase,
} from "./supabase.server";

export interface UploadRegistrationFileInput {
  shop: string;
  registrationId: string;
  fieldKey: string;
  buffer: Buffer;
  originalFilename: string;
  declaredMimeType?: string | null;
}

export interface RecordedRegistrationFile {
  id: string;
  shop: string;
  registrationId: string;
  fieldKey: string;
  storageProvider: string;
  bucket: string;
  objectPath: string;
  storageRef: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  migrationStatus: string;
}

/**
 * Validates, uploads to private tenant-scoped Storage, and records `RegistrationFile` metadata atomically.
 * Cleans up the uploaded Storage object if DB persistence fails (no orphaned Storage objects).
 */
export async function uploadAndRecordRegistrationFile(
  input: UploadRegistrationFileInput,
  deps?: {
    db?: typeof prisma;
    uploadFn?: typeof uploadFileToSupabase;
    cleanupFn?: typeof deleteSupabaseFilesFromCustomData;
  }
): Promise<{ file: RecordedRegistrationFile | null; error: string | null }> {
  const db = deps?.db ?? prisma;
  const uploadFn = deps?.uploadFn ?? uploadFileToSupabase;
  const cleanupFn = deps?.cleanupFn ?? deleteSupabaseFilesFromCustomData;

  const shop = normalizeTenantShop(input.shop);
  const registrationId = (input.registrationId || "").trim();
  const fieldKey = (input.fieldKey || "").trim().slice(0, 128);
  if (!registrationId || !fieldKey) {
    return { file: null, error: "Missing registrationId or fieldKey." };
  }

  // Verify registration ownership BEFORE touching Storage
  const owned = await db.registration.findFirst({
    where: { id: registrationId, shop },
    select: { id: true },
  });
  if (!owned) {
    return { file: null, error: "Registration not found for authenticated merchant." };
  }

  const validation = validateUploadedFileBuffer(input.buffer, input.declaredMimeType ?? null);
  if (!validation.ok) {
    return { file: null, error: validation.error };
  }

  const sha256 = createHash("sha256").update(input.buffer).digest("hex");
  const safeFilename = sanitizeDownloadFilename(input.originalFilename || "upload");

  const uploaded = await uploadFn(input.buffer, safeFilename, validation.mime, { shop });
  if (uploaded.error || !uploaded.url) {
    return { file: null, error: uploaded.error || "Storage upload failed." };
  }

  const ref = parseStorageReference(uploaded.url);
  if (!ref) {
    await cleanupFn({ _failed: uploaded.url }).catch(() => {});
    return { file: null, error: "Storage backend returned an invalid reference." };
  }

  const storageProvider = process.env.APPROVEFY_LOCAL_STORAGE_DIR?.trim()
    ? "local_staging"
    : "supabase_private";

  try {
    const created = await db.registrationFile.create({
      data: {
        shop,
        registrationId,
        fieldKey,
        storageProvider,
        bucket: ref.bucket,
        objectPath: ref.objectPath,
        originalFilename: safeFilename,
        mimeType: validation.mime,
        byteSize: input.buffer.byteLength,
        sha256,
        migrationStatus: "active",
      },
    });
    return {
      file: {
        id: created.id,
        shop: created.shop,
        registrationId: created.registrationId,
        fieldKey: created.fieldKey,
        storageProvider: created.storageProvider,
        bucket: created.bucket,
        objectPath: created.objectPath,
        storageRef: `storage://${created.bucket}/${created.objectPath}`,
        originalFilename: created.originalFilename,
        mimeType: created.mimeType,
        byteSize: created.byteSize,
        sha256: created.sha256 ?? sha256,
        migrationStatus: created.migrationStatus,
      },
      error: null,
    };
  } catch (dbErr) {
    // Roll back Storage upload so no orphaned object remains
    await cleanupFn({ _rollback: `storage://${ref.bucket}/${ref.objectPath}` }).catch(() => {});
    return {
      file: null,
      error: dbErr instanceof Error ? dbErr.message : "Failed to record file metadata.",
    };
  }
}

export async function listRegistrationFilesForRegistration(
  shop: string,
  registrationId: string,
  db: typeof prisma = prisma
) {
  const normalizedShop = normalizeTenantShop(shop);
  return db.registrationFile.findMany({
    where: {
      shop: normalizedShop,
      registrationId,
      deletedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function findOwnedRegistrationFileById(
  shop: string,
  fileId: string,
  db: typeof prisma = prisma
) {
  const normalizedShop = normalizeTenantShop(shop);
  return db.registrationFile.findFirst({
    where: {
      id: fileId,
      shop: normalizedShop,
      deletedAt: null,
    },
  });
}

export async function findOwnedRegistrationFileByRef(
  shop: string,
  rawUrlOrRef: string,
  db: typeof prisma = prisma
) {
  const normalizedShop = normalizeTenantShop(shop);
  const parsed = parseStorageReference(rawUrlOrRef);
  if (!parsed) return null;
  return db.registrationFile.findFirst({
    where: {
      shop: normalizedShop,
      bucket: parsed.bucket,
      objectPath: parsed.objectPath,
      deletedAt: null,
    },
  });
}

export async function downloadOwnedRegistrationFileById(
  shop: string,
  fileId: string,
  db: typeof prisma = prisma
) {
  const record = await findOwnedRegistrationFileById(shop, fileId, db);
  if (!record) {
    return { ok: false as const, status: 404, error: "File not found." };
  }
  const storageRef = `storage://${record.bucket}/${record.objectPath}`;
  const dl = await downloadFileFromStorage(storageRef, { expectedShop: record.shop || shop });
  if (!dl.ok) return dl;
  return {
    ok: true as const,
    buffer: dl.buffer,
    contentType: record.mimeType || dl.contentType,
    filename: sanitizeDownloadFilename(record.originalFilename),
    record,
  };
}

export async function createSignedUrlForOwnedRegistrationFile(
  shop: string,
  fileId: string,
  expiresInSeconds: number = 60,
  db: typeof prisma = prisma
) {
  const record = await findOwnedRegistrationFileById(shop, fileId, db);
  if (!record) {
    return { url: null, error: "File not found." };
  }
  return createSignedStorageUrl(`storage://${record.bucket}/${record.objectPath}`, expiresInSeconds);
}

/**
 * Deletes Storage objects + `RegistrationFile` metadata rows for specified `(shop, registrationIds)`
 * BEFORE deleting parent `Registration` rows (satisfies `ON DELETE RESTRICT` cleanly and safely).
 */
export async function deleteRegistrationFilesForRegistrations(
  shop: string,
  registrationIds: string[],
  deps?: {
    db?: typeof prisma;
    cleanupFn?: typeof deleteSupabaseFilesFromCustomData;
  }
): Promise<{ deletedCount: number }> {
  const db = deps?.db ?? prisma;
  const cleanupFn = deps?.cleanupFn ?? deleteSupabaseFilesFromCustomData;
  const normalizedShop = normalizeTenantShop(shop);
  if (!registrationIds.length) return { deletedCount: 0 };

  const files = await db.registrationFile.findMany({
    where: {
      shop: normalizedShop,
      registrationId: { in: registrationIds },
    },
    select: { id: true, bucket: true, objectPath: true },
  });

  if (files.length === 0) return { deletedCount: 0 };

  await Promise.all(
    files.map((f) =>
      cleanupFn({ _file: `storage://${f.bucket}/${f.objectPath}` }).catch(() => {})
    )
  );

  const res = await db.registrationFile.deleteMany({
    where: {
      shop: normalizedShop,
      id: { in: files.map((f) => f.id) },
    },
  });
  return { deletedCount: res.count };
}
