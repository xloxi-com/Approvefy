#!/usr/bin/env node
"use strict";

/**
 * Phase 03C: Controlled, idempotent, dry-run-by-default legacy metadata backfill utility.
 *
 * Safely populates additive nullable columns on `Registration`
 * (`shopifyCompanyId`, `shopifyCompanyLocationId`, `shopifyCompanyContactId`, `registrationType`)
 * from legacy `Registration.customData` JSON without:
 *   - overwriting any already-populated V2 column,
 *   - modifying `customData`,
 *   - modifying `status` or historical timestamps, or
 *   - ever running against a production destination (enforces `dev-safety-guard.cjs`).
 *
 * Usage:
 *   node scripts/staging/backfill-v2-metadata.cjs              # DRY RUN (default — zero writes)
 *   node scripts/staging/backfill-v2-metadata.cjs --apply      # Applies idempotently to verified local staging only
 */

const path = require("node:path");
const { evaluateDevSafety } = require("../dev-safety-guard.cjs");
const staging = require("./setup-local-staging.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function extractLegacyMetadata(customData) {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) {
    return {
      shopifyCompanyId: null,
      shopifyCompanyLocationId: null,
      shopifyCompanyContactId: null,
      registrationType: null,
    };
  }
  const clean = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

  let b2bObj = null;
  const rawB2b = customData._approvefy_b2b_company_settings;
  if (typeof rawB2b === "string") {
    try {
      b2bObj = JSON.parse(rawB2b);
    } catch {
      b2bObj = null;
    }
  } else if (rawB2b && typeof rawB2b === "object" && !Array.isArray(rawB2b)) {
    b2bObj = rawB2b;
  }

  return {
    shopifyCompanyId:
      clean(customData._shopifyCompanyId) ??
      clean(b2bObj?.shopifyCompanyId) ??
      clean(customData._approvefy_b2b_company_id) ??
      clean(customData.shopifyCompanyId),
    shopifyCompanyLocationId:
      clean(customData._shopifyCompanyLocationId) ??
      clean(b2bObj?.shopifyCompanyLocationId) ??
      clean(customData._approvefy_b2b_company_location_id) ??
      clean(customData.shopifyCompanyLocationId),
    shopifyCompanyContactId:
      clean(customData._shopifyCompanyContactId) ??
      clean(b2bObj?.shopifyCompanyContactId) ??
      clean(customData._approvefy_b2b_company_contact_id) ??
      clean(customData.shopifyCompanyContactId),
    registrationType:
      clean(customData._approvefyFormType) ??
      clean(customData._approvefy_form_type) ??
      clean(customData._formType),
  };
}

async function runBackfill({ apply = false, databaseUrl = staging.STAGING_DB_URL } = {}) {
  const guardEnv = {
    APPROVEFY_DEV_ENV: "local",
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    SUPABASE_URL: "http://127.0.0.1:54321",
  };
  const safety = evaluateDevSafety({ env: guardEnv, mode: "db-migrate", repoRoot: REPO_ROOT });
  if (!safety.ok) {
    throw new Error(`Backfill refused by fail-closed safety guard: ${safety.errors.join("; ")}`);
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const rows = await prisma.registration.findMany({
      select: {
        id: true,
        shop: true,
        customData: true,
        shopifyCompanyId: true,
        shopifyCompanyLocationId: true,
        shopifyCompanyContactId: true,
        registrationType: true,
      },
    });

    const summary = {
      mode: apply ? "APPLY" : "DRY_RUN",
      totalScanned: rows.length,
      candidatesWithBackfillData: 0,
      updatedRows: 0,
      alreadyPopulatedOrNoData: 0,
    };

    for (const row of rows) {
      const legacy = extractLegacyMetadata(row.customData);
      const patch = {};
      if (!row.shopifyCompanyId && legacy.shopifyCompanyId) {
        patch.shopifyCompanyId = legacy.shopifyCompanyId;
      }
      if (!row.shopifyCompanyLocationId && legacy.shopifyCompanyLocationId) {
        patch.shopifyCompanyLocationId = legacy.shopifyCompanyLocationId;
      }
      if (!row.shopifyCompanyContactId && legacy.shopifyCompanyContactId) {
        patch.shopifyCompanyContactId = legacy.shopifyCompanyContactId;
      }
      if (!row.registrationType && legacy.registrationType) {
        patch.registrationType = legacy.registrationType;
      }

      if (Object.keys(patch).length === 0) {
        summary.alreadyPopulatedOrNoData++;
        continue;
      }

      summary.candidatesWithBackfillData++;
      if (apply) {
        const res = await prisma.registration.updateMany({
          where: { id: row.id, shop: row.shop },
          data: patch,
        });
        summary.updatedRows += res.count;
      }
    }

    return summary;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  const apply = process.argv.includes("--apply");
  runBackfill({ apply })
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
    })
    .catch((err) => {
      console.error("Backfill aborted:", err.message);
      process.exit(1);
    });
}

module.exports = { extractLegacyMetadata, runBackfill };
