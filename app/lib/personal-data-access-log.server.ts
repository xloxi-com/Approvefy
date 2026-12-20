/**
 * Phase 17 — Privacy-safe Protected Customer Data access audit.
 * Never stores raw email, phone, name, address, or file contents.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types --
 * Dynamic Prisma model access while generated client may lag migrations.
 */

import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import { parsePrivacySettings } from "./privacy-settings";
import { scheduleBackgroundTask } from "./background-task.server";

export type PersonalDataAccessAction =
  | "view_detail"
  | "export_csv"
  | "download_file"
  | "api_read"
  | "mutate"
  | "delete"
  | "gdpr_data_request"
  | "gdpr_redact"
  | "retention_cleanup"
  | "gdpr_package_download";

export type PersonalDataResourceType =
  | "registration"
  | "registration_file"
  | "export"
  | "gdpr_package"
  | "privacy_settings"
  | "shop";

const FORBIDDEN_META_KEY_RE =
  /token|password|secret|smtp|authorization|cookie|email|phone|ssn|tax|address|first_?name|last_?name|note|ciphertext|plaintext/i;

export function sanitizePersonalDataAccessMetadata(
  raw: Record<string, unknown> | null | undefined,
  depth = 0,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 3) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_META_KEY_RE.test(k)) continue;
    if (v === null || typeof v === "boolean" || typeof v === "number") {
      clean[k] = v;
    } else if (typeof v === "string") {
      clean[k] = v.slice(0, 128);
    } else if (Array.isArray(v)) {
      clean[k] = v
        .slice(0, 20)
        .filter((i) => typeof i === "string" || typeof i === "number" || typeof i === "boolean")
        .map((i) => (typeof i === "string" ? i.slice(0, 64) : i));
    } else if (typeof v === "object") {
      const nested = sanitizePersonalDataAccessMetadata(v as Record<string, unknown>, depth + 1);
      if (nested && Object.keys(nested).length > 0) clean[k] = nested;
    }
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

/** Opaque actor id — never pass an email. Hashes free-text longer than 64 chars. */
export function opaqueActorId(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/@/.test(s)) {
    return `h:${createHash("sha256").update(s.toLowerCase()).digest("hex").slice(0, 32)}`;
  }
  return s.slice(0, 64);
}

export async function appendPersonalDataAccessLog(
  input: {
    shop: string;
    actorType: string;
    actorId?: string | null;
    action: PersonalDataAccessAction;
    resourceType: PersonalDataResourceType;
    resourceId?: string | null;
    outcome: "success" | "denied" | "error";
    requestId?: string | null;
    metadata?: Record<string, unknown> | null;
  },
  db: typeof prisma = prisma,
): Promise<{ created: boolean; id?: string }> {
  const shop = normalizeTenantShop(input.shop);
  if (!shop) return { created: false };

  let accessLogRetentionDays = 90;
  try {
    const settings = await db.appSettings.findUnique({
      where: { shop },
      select: { privacySettings: true },
    });
    accessLogRetentionDays = parsePrivacySettings(settings?.privacySettings).accessLogRetentionDays;
  } catch {
    /* defaults */
  }

  const expiresAt = new Date(Date.now() + accessLogRetentionDays * 24 * 60 * 60 * 1000);
  const metadata = sanitizePersonalDataAccessMetadata(input.metadata);

  try {
    // Prefer Prisma model when generated; fall back to raw SQL for pre-regen clients.
    if ((db as { personalDataAccessLog?: { create: Function } }).personalDataAccessLog?.create) {
      const row = await (db as any).personalDataAccessLog.create({
        data: {
          shop,
          actorType: String(input.actorType || "system").slice(0, 64),
          actorId: opaqueActorId(input.actorId),
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ? String(input.resourceId).slice(0, 128) : null,
          outcome: input.outcome,
          requestId: input.requestId ? String(input.requestId).slice(0, 128) : null,
          metadata: metadata as Prisma.InputJsonValue,
          expiresAt,
        },
        select: { id: true },
      });
      return { created: true, id: row.id };
    }

    const id = `pdal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    await db.$executeRawUnsafe(
      `INSERT INTO "PersonalDataAccessLog"
        ("id","shop","actorType","actorId","action","resourceType","resourceId","outcome","requestId","metadata","createdAt","expiresAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,NOW(),$11)`,
      id,
      shop,
      String(input.actorType || "system").slice(0, 64),
      opaqueActorId(input.actorId),
      input.action,
      input.resourceType,
      input.resourceId ? String(input.resourceId).slice(0, 128) : null,
      input.outcome,
      input.requestId ? String(input.requestId).slice(0, 128) : null,
      metadata ? JSON.stringify(metadata) : null,
      expiresAt,
    );
    return { created: true, id };
  } catch (err) {
    console.warn(
      "[Approvefy Privacy] access log write skipped:",
      err instanceof Error ? err.message.slice(0, 200) : "unknown",
    );
    return { created: false };
  }
}

/** Fire-and-forget access log that stays alive on Cloudflare Workers. */
export function schedulePersonalDataAccessLog(
  input: Parameters<typeof appendPersonalDataAccessLog>[0],
): void {
  scheduleBackgroundTask(appendPersonalDataAccessLog(input));
}
