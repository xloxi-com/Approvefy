import { randomBytes } from "node:crypto";
import prisma from "../db.server";
import {
  hmacRateLimitKey,
  isDurableRateLimitEnabled,
  resolveRateLimitPepper,
} from "./rate-limit-durable.server";

/** Hold the shop lock longer than a slow Shopify billing round trip. */
export const BILLING_CREATE_WINDOW_SECONDS = 90;
const BILLING_CREATE_SCOPE = "billing_create_shop";
/** Sentinel window so the lease is held from acquire time, not a fixed clock window. */
const BILLING_CREATE_LEASE_START = new Date("1970-01-01T00:00:00.000Z");
const BILLING_CREATE_LEASE_GRACE_SECONDS = 120;
const localInflight = new Map<string, number>();

function billingCreateKeyHash(shop: string): string | null {
  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) return null;
  return hmacRateLimitKey({
    pepper: pepper.pepper,
    shop,
    scope: BILLING_CREATE_SCOPE,
    material: "shop",
  });
}

async function acquireDurableBillingCreateLease(shop: string): Promise<boolean> {
  const keyHash = billingCreateKeyHash(shop);
  if (!keyHash) return false;
  const id = `rl_${randomBytes(12).toString("hex")}`;
  const rows = await prisma.$queryRaw<Array<{ acquired: boolean }>>`
    INSERT INTO "RateLimitBucket" AS b
      ("id", "shop", "scope", "keyHash", "windowStart", "count", "expiresAt", "createdAt", "updatedAt")
    VALUES (
      ${id},
      ${shop},
      ${BILLING_CREATE_SCOPE},
      ${keyHash},
      ${BILLING_CREATE_LEASE_START},
      1,
      NOW() + make_interval(secs => ${BILLING_CREATE_WINDOW_SECONDS + BILLING_CREATE_LEASE_GRACE_SECONDS}::int),
      NOW(),
      NOW()
    )
    ON CONFLICT ("shop", "scope", "keyHash", "windowStart")
    DO UPDATE SET
      "count" = 1,
      "updatedAt" = NOW(),
      "expiresAt" = NOW() + make_interval(secs => ${BILLING_CREATE_WINDOW_SECONDS + BILLING_CREATE_LEASE_GRACE_SECONDS}::int)
    WHERE b."updatedAt" <= NOW() - make_interval(secs => ${BILLING_CREATE_WINDOW_SECONDS}::int)
    RETURNING TRUE AS acquired
  `;
  return Boolean(rows[0]?.acquired);
}

async function releaseDurableBillingCreateLease(shop: string): Promise<void> {
  const keyHash = billingCreateKeyHash(shop);
  if (!keyHash) return;
  await prisma.$executeRaw`
    UPDATE "RateLimitBucket"
    SET
      "updatedAt" = ${BILLING_CREATE_LEASE_START},
      "expiresAt" = NOW(),
      "count" = 0
    WHERE "shop" = ${shop}
      AND "scope" = ${BILLING_CREATE_SCOPE}
      AND "keyHash" = ${keyHash}
      AND "windowStart" = ${BILLING_CREATE_LEASE_START}
  `;
}

export async function acquireBillingCreateLock(shop: string): Promise<
  | { ok: true }
  | { ok: false; error: string }
> {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return { ok: false, error: "Missing shop session." };

  const now = Date.now();
  const localUntil = localInflight.get(key) ?? 0;
  if (localUntil > now) {
    return { ok: false, error: "A subscription request is already in progress. Please wait." };
  }
  localInflight.set(key, now + BILLING_CREATE_WINDOW_SECONDS * 1000);

  if (!isDurableRateLimitEnabled()) return { ok: true };

  const pepper = resolveRateLimitPepper();
  if (!pepper.ok) {
    localInflight.delete(key);
    return { ok: false, error: "Billing is temporarily unavailable. Please try again shortly." };
  }

  try {
    const acquired = await acquireDurableBillingCreateLease(key);
    if (!acquired) {
      return { ok: false, error: "A subscription request is already in progress. Please wait." };
    }
    return { ok: true };
  } catch {
    localInflight.delete(key);
    return { ok: false, error: "Billing is temporarily unavailable. Please try again shortly." };
  }
}

export async function releaseBillingCreateLock(shop: string): Promise<void> {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  localInflight.delete(key);
  if (!isDurableRateLimitEnabled()) return;
  try {
    await releaseDurableBillingCreateLease(key);
  } catch {
    /* Lease expiry still prevents a stuck lock after the hold window. */
  }
}
