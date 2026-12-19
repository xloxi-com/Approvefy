/**
 * Phase 18 — Versioned merchant DPA acceptance + shop/redact coverage.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

process.env.APPROVEFY_ENCRYPTION_KEY =
  process.env.APPROVEFY_ENCRYPTION_KEY || "phase18-dpa-test-encryption-key-0123456789";

const agreement = await loadTsModule("app/lib/merchant-agreement.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "personal-data-access-log.server",
    "privacy-settings",
  ],
});

describe("Phase 18 — merchant DPA acceptance", () => {
  test("CURRENT_DPA_VERSION is stable and non-empty", () => {
    assert.equal(typeof agreement.CURRENT_DPA_VERSION, "string");
    assert.match(agreement.CURRENT_DPA_VERSION, /^\d{4}-\d{2}-\d{2}\.v\d+$/);
  });

  test("recordMerchantDpaAcceptance is idempotent and never silent without shop", async () => {
    const rows = [];
    const mockDb = {
      merchantAgreementAcceptance: {
        findUnique: async ({ where }) => {
          const key = where.shop_agreementType_agreementVersion;
          return (
            rows.find(
              (r) =>
                r.shop === key.shop &&
                r.agreementType === key.agreementType &&
                r.agreementVersion === key.agreementVersion,
            ) || null
          );
        },
        create: async ({ data }) => {
          rows.push({ ...data, acceptedAt: new Date() });
          return data;
        },
      },
      appSettings: { findUnique: async () => null },
      personalDataAccessLog: {
        create: async () => ({ id: "log1" }),
      },
    };

    const missing = await agreement.recordMerchantDpaAcceptance({ shop: "", db: mockDb });
    assert.equal(missing.ok, false);

    const first = await agreement.recordMerchantDpaAcceptance({
      shop: "phase18-dpa.myshopify.com",
      actorId: "sess_abc",
      db: mockDb,
    });
    assert.equal(first.ok, true);
    assert.equal(first.alreadyAccepted, false);
    assert.equal(rows.length, 1);

    const second = await agreement.recordMerchantDpaAcceptance({
      shop: "phase18-dpa.myshopify.com",
      actorId: "sess_abc",
      db: mockDb,
    });
    assert.equal(second.ok, true);
    assert.equal(second.alreadyAccepted, true);
    assert.equal(rows.length, 1);

    const status = await agreement.getMerchantDpaAcceptanceStatus(
      "phase18-dpa.myshopify.com",
      mockDb,
    );
    assert.equal(status.accepted, true);
    assert.equal(status.acceptedVersion, agreement.CURRENT_DPA_VERSION);
  });

  test("privacy admin and home require explicit acceptance (no auto-accept)", () => {
    const privacy = read("app/routes/app.privacy.tsx");
    assert.match(privacy, /acceptDpa/);
    assert.match(privacy, /confirmDpa/);
    assert.match(privacy, /recordMerchantDpaAcceptance/);
    // Acceptance only in action path — loader must not call record*
    const loaderBlock = privacy.slice(
      privacy.indexOf("export const loader"),
      privacy.indexOf("export const action"),
    );
    assert.doesNotMatch(loaderBlock, /recordMerchantDpaAcceptance/);

    const home = read("app/lib/home-route.server.ts");
    assert.match(home, /getMerchantDpaAcceptanceStatus/);
    assert.doesNotMatch(home, /recordMerchantDpaAcceptance/);
  });

  test("shop/redact deletes MerchantAgreementAcceptance", () => {
    const gdpr = read("app/lib/gdpr-compliance.server.ts");
    assert.match(gdpr, /MerchantAgreementAcceptance/);
  });

  test("phase18 migration enables RLS", () => {
    const sql = read(
      "prisma/migrations/20261208060000_phase18_merchant_agreement_acceptance/migration.sql",
    );
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /MerchantAgreementAcceptance/);
  });
});
