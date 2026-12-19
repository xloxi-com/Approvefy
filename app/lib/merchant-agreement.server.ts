/**
 * Phase 18 — Versioned merchant agreement (DPA) acceptance.
 * Merchants must explicitly accept; never silent/auto-accept on install or navigation.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma client may lag additive migrations. */

import prisma from "../db.server";
import { normalizeTenantShop } from "./b2b-persistence.server";
import { appendPersonalDataAccessLog, opaqueActorId } from "./personal-data-access-log.server";
import {
  CURRENT_DPA_VERSION,
  DPA_AGREEMENT_TYPE,
  MERCHANT_AGREEMENT_DOC_PATHS,
  type MerchantDpaAcceptanceStatus,
} from "./merchant-agreement";

export {
  CURRENT_DPA_VERSION,
  DPA_AGREEMENT_TYPE,
  MERCHANT_AGREEMENT_DOC_PATHS,
  type MerchantDpaAcceptanceStatus,
};

export async function getMerchantDpaAcceptanceStatus(
  shopRaw: string,
  db: typeof prisma = prisma,
): Promise<MerchantDpaAcceptanceStatus> {
  let shop = "";
  try {
    shop = normalizeTenantShop(shopRaw);
  } catch {
    shop = "";
  }
  const empty: MerchantDpaAcceptanceStatus = {
    shop,
    currentVersion: CURRENT_DPA_VERSION,
    accepted: false,
    acceptedVersion: null,
    acceptedAt: null,
    actorId: null,
  };
  if (!shop) return empty;

  try {
    const row = await (db as any).merchantAgreementAcceptance?.findUnique?.({
      where: {
        shop_agreementType_agreementVersion: {
          shop,
          agreementType: DPA_AGREEMENT_TYPE,
          agreementVersion: CURRENT_DPA_VERSION,
        },
      },
      select: {
        agreementVersion: true,
        acceptedAt: true,
        actorId: true,
      },
    });
    if (row) {
      return {
        shop,
        currentVersion: CURRENT_DPA_VERSION,
        accepted: true,
        acceptedVersion: String(row.agreementVersion),
        acceptedAt: row.acceptedAt ? new Date(row.acceptedAt).toISOString() : null,
        actorId: row.actorId ? String(row.actorId) : null,
      };
    }

    // Fallback raw SQL when Prisma client lagging
    if (typeof (db as any).$queryRawUnsafe === "function") {
      const rows = (await (db as any).$queryRawUnsafe(
        `SELECT "agreementVersion","acceptedAt","actorId" FROM "MerchantAgreementAcceptance"
         WHERE "shop" = $1 AND "agreementType" = $2 AND "agreementVersion" = $3
         LIMIT 1`,
        shop,
        DPA_AGREEMENT_TYPE,
        CURRENT_DPA_VERSION,
      )) as Array<{ agreementVersion: string; acceptedAt: Date; actorId: string | null }>;
      const hit = rows?.[0];
      if (hit) {
        return {
          shop,
          currentVersion: CURRENT_DPA_VERSION,
          accepted: true,
          acceptedVersion: hit.agreementVersion,
          acceptedAt: new Date(hit.acceptedAt).toISOString(),
          actorId: hit.actorId,
        };
      }
    }
  } catch {
    /* treat as not accepted */
  }
  return empty;
}

/**
 * Records explicit merchant acceptance of the current DPA version.
 * Idempotent for the same shop+type+version.
 */
export async function recordMerchantDpaAcceptance(input: {
  shop: string;
  actorId?: string | null;
  metadata?: Record<string, unknown> | null;
  db?: typeof prisma;
}): Promise<{ ok: boolean; alreadyAccepted: boolean; errorCode?: string }> {
  const db = input.db ?? prisma;
  let shop = "";
  try {
    shop = normalizeTenantShop(input.shop);
  } catch {
    shop = "";
  }
  if (!shop) return { ok: false, alreadyAccepted: false, errorCode: "MISSING_SHOP" };

  const existing = await getMerchantDpaAcceptanceStatus(shop, db);
  if (existing.accepted) {
    return { ok: true, alreadyAccepted: true };
  }

  const actorId = opaqueActorId(input.actorId);
  const id = `maa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  try {
    if ((db as any).merchantAgreementAcceptance?.create) {
      await (db as any).merchantAgreementAcceptance.create({
        data: {
          id,
          shop,
          agreementType: DPA_AGREEMENT_TYPE,
          agreementVersion: CURRENT_DPA_VERSION,
          actorId,
          actorType: "merchant_admin",
          metadata: input.metadata ?? { source: "privacy_admin" },
        },
      });
    } else if (typeof (db as any).$executeRawUnsafe === "function") {
      await (db as any).$executeRawUnsafe(
        `INSERT INTO "MerchantAgreementAcceptance"
          ("id","shop","agreementType","agreementVersion","acceptedAt","actorId","actorType","metadata")
         VALUES ($1,$2,$3,$4,NOW(),$5,$6,$7::jsonb)
         ON CONFLICT ("shop","agreementType","agreementVersion") DO NOTHING`,
        id,
        shop,
        DPA_AGREEMENT_TYPE,
        CURRENT_DPA_VERSION,
        actorId,
        "merchant_admin",
        JSON.stringify(input.metadata ?? { source: "privacy_admin" }),
      );
    } else {
      return { ok: false, alreadyAccepted: false, errorCode: "PERSIST_UNAVAILABLE" };
    }
  } catch (err) {
    // Unique race → treat as already accepted
    const msg = err instanceof Error ? err.message : "";
    if (/unique|duplicate/i.test(msg)) {
      return { ok: true, alreadyAccepted: true };
    }
    return { ok: false, alreadyAccepted: false, errorCode: "PERSIST_FAILED" };
  }

  await appendPersonalDataAccessLog(
    {
      shop,
      actorType: "merchant_admin",
      actorId,
      action: "mutate",
      resourceType: "privacy_settings",
      resourceId: `dpa:${CURRENT_DPA_VERSION}`,
      outcome: "success",
      metadata: { agreementType: DPA_AGREEMENT_TYPE, agreementVersion: CURRENT_DPA_VERSION },
    },
    db,
  );

  return { ok: true, alreadyAccepted: false };
}
