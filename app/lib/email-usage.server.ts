/**
 * Concurrency-safe Resend usage reservation.
 * Counts provider submissions against shared Free-plan and fair per-store limits.
 */

import { randomBytes } from "node:crypto";
import prisma from "../db.server";
import {
  RESEND_PLATFORM_SHOP,
  normalizeShopDomain,
  parsePositiveInt,
  utcDayPeriod,
  utcMonthPeriod,
} from "./email-delivery-routing";

export type ResendUsageLimits = {
  globalDaily: number;
  globalMonthly: number;
  shopDaily: number;
  shopMonthly: number;
};

export type EmailUsageReservation =
  | { ok: true }
  | { ok: false; error: string; status: "limited" | "failed" };

type UsageDb = {
  $transaction: typeof prisma.$transaction;
  $queryRaw: typeof prisma.$queryRaw;
};

export function readResendUsageLimits(env: NodeJS.ProcessEnv = process.env): ResendUsageLimits {
  return {
    globalDaily: parsePositiveInt(env.RESEND_GLOBAL_DAILY_LIMIT, 100),
    globalMonthly: parsePositiveInt(env.RESEND_GLOBAL_MONTHLY_LIMIT, 3000),
    shopDaily: parsePositiveInt(env.RESEND_SHOP_DAILY_LIMIT, 20),
    shopMonthly: parsePositiveInt(env.RESEND_SHOP_MONTHLY_LIMIT, 500),
  };
}

function newCounterId(): string {
  return `eml_${randomBytes(12).toString("hex")}`;
}

async function incrementCounter(
  db: { $queryRaw: typeof prisma.$queryRaw },
  scope: "shop" | "global",
  shop: string,
  period: string,
): Promise<number> {
  const rows = await db.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "EmailUsageCounter" ("id", "scope", "shop", "period", "count", "createdAt", "updatedAt")
    VALUES (${newCounterId()}, ${scope}, ${shop}, ${period}, 1, NOW(), NOW())
    ON CONFLICT ("scope", "shop", "period")
    DO UPDATE SET
      "count" = "EmailUsageCounter"."count" + 1,
      "updatedAt" = NOW()
    RETURNING "count"
  `;
  return Number(rows[0]?.count) || 0;
}

export async function reserveResendUsage(
  shop: string,
  opts?: { db?: UsageDb; env?: NodeJS.ProcessEnv; now?: Date },
): Promise<EmailUsageReservation> {
  const tenant = normalizeShopDomain(shop);
  if (!tenant) {
    return { ok: false, status: "failed", error: "Missing shop for email usage reservation." };
  }
  const limits = readResendUsageLimits(opts?.env);
  const now = opts?.now ?? new Date();
  const day = utcDayPeriod(now);
  const month = utcMonthPeriod(now);
  const db = opts?.db ?? prisma;

  try {
    await db.$transaction(async (tx) => {
      const shopDay = await incrementCounter(tx, "shop", tenant, `day:${day}`);
      const shopMonth = await incrementCounter(tx, "shop", tenant, `month:${month}`);
      const globalDay = await incrementCounter(tx, "global", RESEND_PLATFORM_SHOP, `day:${day}`);
      const globalMonth = await incrementCounter(tx, "global", RESEND_PLATFORM_SHOP, `month:${month}`);
      if (shopDay > limits.shopDaily || shopMonth > limits.shopMonthly) {
        throw new Error("shop_limit");
      }
      if (globalDay > limits.globalDaily || globalMonth > limits.globalMonthly) {
        throw new Error("global_limit");
      }
    });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message === "shop_limit" || message === "global_limit") {
      return {
        ok: false,
        status: "limited",
        error:
          message === "shop_limit"
            ? "This store reached its Approvefy Email sending limit."
            : "The shared Approvefy Email sending limit has been reached.",
      };
    }
    return {
      ok: false,
      status: "failed",
      error: "Email usage limits could not be checked. The message was not sent.",
    };
  }
}

export async function readResendUsageSnapshot(
  shop: string,
  opts?: { db?: UsageDb; env?: NodeJS.ProcessEnv; now?: Date },
): Promise<{
  limited: boolean;
  shopDay: number;
  shopMonth: number;
  globalDay: number;
  globalMonth: number;
  limits: ResendUsageLimits;
}> {
  const tenant = normalizeShopDomain(shop);
  const limits = readResendUsageLimits(opts?.env);
  const now = opts?.now ?? new Date();
  const day = `day:${utcDayPeriod(now)}`;
  const month = `month:${utcMonthPeriod(now)}`;
  const db = opts?.db ?? prisma;
  const empty = { limited: false, shopDay: 0, shopMonth: 0, globalDay: 0, globalMonth: 0, limits };
  if (!tenant) return empty;
  try {
    const rows = await db.$queryRaw<Array<{ scope: string; shop: string; period: string; count: number }>>`
      SELECT "scope", "shop", "period", "count"
      FROM "EmailUsageCounter"
      WHERE ("scope" = 'shop' AND "shop" = ${tenant} AND "period" IN (${day}, ${month}))
         OR ("scope" = 'global' AND "shop" = ${RESEND_PLATFORM_SHOP} AND "period" IN (${day}, ${month}))
    `;
    const pick = (scope: string, shopKey: string, period: string) =>
      Number(rows.find((row) => row.scope === scope && row.shop === shopKey && row.period === period)?.count) || 0;
    const shopDay = pick("shop", tenant, day);
    const shopMonth = pick("shop", tenant, month);
    const globalDay = pick("global", RESEND_PLATFORM_SHOP, day);
    const globalMonth = pick("global", RESEND_PLATFORM_SHOP, month);
    return {
      limited:
        shopDay >= limits.shopDaily ||
        shopMonth >= limits.shopMonthly ||
        globalDay >= limits.globalDaily ||
        globalMonth >= limits.globalMonthly,
      shopDay,
      shopMonth,
      globalDay,
      globalMonth,
      limits,
    };
  } catch {
    return empty;
  }
}
