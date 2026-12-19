/**
 * Cross-instance form-creation concurrency helpers (no new migration).
 * Uses PostgreSQL transaction-scoped advisory locks + durable idempotency tags on FormConfig.
 */

import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  FORM_CREATE_IDEMPOTENCY_TAG_PREFIX,
  isFormCreateIdempotencyTag,
  stripFormCreateIdempotencyTags,
} from "./form-create-concurrency-tags";

export {
  FORM_CREATE_IDEMPOTENCY_TAG_PREFIX,
  isFormCreateIdempotencyTag,
  stripFormCreateIdempotencyTags,
};

type Tx = Prisma.TransactionClient;

function idempotencyTag(key: string): string {
  return `${FORM_CREATE_IDEMPOTENCY_TAG_PREFIX}${key}`;
}

function shopLockKey(shop: string): string {
  return `afy-form-create:${shop.trim().toLowerCase()}`;
}

/**
 * Run work under a shop-scoped advisory xact lock so concurrent creates
 * cannot race past form-count checks across app instances.
 */
export async function withShopFormCreateLock<T>(
  shop: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  const lockName = shopLockKey(shop);
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockName}))`;
      return work(tx);
    },
    { timeout: 20_000 },
  );
}

export async function findFormByIdempotencyKey(
  tx: Tx,
  shop: string,
  key: string,
): Promise<string | null> {
  const tag = idempotencyTag(key);
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM "FormConfig"
    WHERE shop = ${shop}
      AND "customerTags" @> ${JSON.stringify([tag])}::jsonb
    ORDER BY "createdAt" DESC
    LIMIT 1
  `;
  return rows[0]?.id ?? null;
}

export function customerTagsWithIdempotency(
  tags: unknown,
  idempotencyKey: string | null | undefined,
): string[] {
  const cleaned = stripFormCreateIdempotencyTags(tags);
  const key = String(idempotencyKey || "").trim().slice(0, 80);
  if (!key) return cleaned;
  return [...cleaned, idempotencyTag(key)];
}

export async function countFormsForShop(tx: Tx, shop: string): Promise<number> {
  return tx.formConfig.count({ where: { shop } });
}

export async function listFormNamesForShop(tx: Tx, shop: string): Promise<string[]> {
  const rows = await tx.formConfig.findMany({
    where: { shop },
    select: { name: true },
  });
  return rows.map((r) => (r.name || "").trim());
}

export function allocateUniqueFormNameFromList(baseName: string, existingNames: string[]): string {
  const trimmed = (baseName || "Registration form").trim().slice(0, 100) || "Registration form";
  const used = new Set(existingNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  if (!used.has(trimmed.toLowerCase())) return trimmed;
  for (let i = 2; i < 500; i++) {
    const candidate = `${trimmed} (${i})`.slice(0, 120);
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${trimmed} (${Date.now()})`.slice(0, 120);
}
