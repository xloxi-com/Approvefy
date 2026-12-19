/**
 * Phase 17 — Protected Customer Data privacy controls (behavioral + contract).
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
  process.env.APPROVEFY_ENCRYPTION_KEY || "phase17-pcd-test-encryption-key-0123456789";
process.env.APPROVEFY_ISOLATED_TEST = "1";

const privacySettings = await loadTsModule("app/lib/privacy-settings.ts");
const accessLog = await loadTsModule("app/lib/personal-data-access-log.server.ts");
const gdprDsar = await loadTsModule("app/lib/gdpr-data-request.server.ts", {
  keepServerModules: [
    "crypto.server",
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});
const retention = await loadTsModule("app/lib/privacy-retention.server.ts", {
  keepServerModules: [
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});
const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");

describe("Phase 17 — privacy settings + auto-approval opt-out", () => {
  test("parsePrivacySettings applies safe defaults and clamps", () => {
    const d = privacySettings.parsePrivacySettings(null);
    assert.equal(d.showAutoApprovalOptOut, true);
    assert.equal(d.preserveApprovedRegistrations, true);
    assert.equal(d.rejectedRetentionDays, 365);
    const clamped = privacySettings.parsePrivacySettings({
      rejectedRetentionDays: 99999,
      accessLogRetentionDays: 1,
    });
    assert.ok(clamped.rejectedRetentionDays <= 3650);
    assert.ok(clamped.accessLogRetentionDays >= 30);
  });

  test("registrationOptedOutOfAutoApproval recognizes boolean-like values", () => {
    assert.equal(
      privacySettings.registrationOptedOutOfAutoApproval({
        [privacySettings.AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY]: "true",
      }),
      true,
    );
    assert.equal(privacySettings.registrationOptedOutOfAutoApproval({}), false);
  });

  test("api.register forces manual when customer opts out of auto approval", () => {
    const src = read("app/routes/api.register.tsx");
    assert.match(src, /customer_opted_out_auto_approval/);
    assert.match(src, /AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY/);
  });

  test("storefront liquid exposes opt-out control (not marketing consent)", () => {
    const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
    assert.match(liquid, /_approvefyOptOutAutoApproval/);
    assert.match(liquid, /not marketing consent/i);
  });
});

describe("Phase 17 — personal data access log sanitization", () => {
  test("strips PII-like metadata keys and emails in actor ids", () => {
    const clean = accessLog.sanitizePersonalDataAccessMetadata({
      email: "secret@example.com",
      rowCount: 3,
      statusFilter: "pending",
      nested: { phone: "+1555", ok: true },
    });
    assert.ok(clean);
    assert.equal(clean.email, undefined);
    assert.equal(clean.rowCount, 3);
    assert.equal(clean.statusFilter, "pending");
    assert.ok(!JSON.stringify(clean).includes("secret@"));
    assert.ok(!JSON.stringify(clean).includes("+1555"));

    const actor = accessLog.opaqueActorId("merchant@shop.com");
    assert.ok(actor.startsWith("h:"));
    assert.ok(!actor.includes("@"));
  });
});

describe("Phase 17 — GDPR data_request package + encrypt", () => {
  test("buildDsarPackage + encrypt/decrypt round-trip without logging PII helpers", async () => {
    const shop = "phase17-dsar.myshopify.com";
    const rows = [
      {
        id: "reg-1",
        status: "pending",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-02T00:00:00Z"),
        reviewedAt: null,
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@synthetic.test",
        phone: "+14155550100",
        company: "Analytical Engines",
        note: null,
        customData: {
          city: "London",
          _approvefyFormType: "wholesale",
          _approvefyOptOutAutoApproval: "true",
        },
        shopifyCompanyId: null,
        shopifyCompanyLocationId: null,
        shopifyCompanyContactId: null,
      },
    ];
    const mockDb = {
      registration: {
        findMany: async () => rows,
      },
    };
    const built = await gdprDsar.buildDsarPackage({
      shop,
      customer: { email: "ada@synthetic.test", id: 42 },
      shopifyDataRequestId: "9999",
      db: mockDb,
    });
    assert.equal(built.matchedCount, 1);
    assert.equal(built.package.registrations[0].email, "ada@synthetic.test");
    assert.equal(built.package.registrations[0].customData._approvefyFormType, undefined);
    assert.equal(built.package.registrations[0].customData._approvefyOptOutAutoApproval, "true");

    const ct = cryptoMod.encryptSecretV2(JSON.stringify(built.package), "gdpr-dsar");
    assert.ok(ct.startsWith("enc:v2:"));
    const plain = cryptoMod.decryptSecretCompat(ct, "gdpr-dsar");
    assert.ok(plain);
    const parsed = JSON.parse(plain);
    assert.equal(parsed.registrations[0].firstName, "Ada");
  });

  test("fulfillCustomerDataRequest returns matched count when persist unavailable", async () => {
    const mockDb = {
      registration: {
        findMany: async () => [
          {
            id: "r1",
            status: "pending",
            email: "a@synthetic.test",
            firstName: "A",
            lastName: "B",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
      appSettings: {
        findUnique: async () => null,
      },
    };
    const result = await gdprDsar.fulfillCustomerDataRequest({
      shop: "phase17-persist-missing.myshopify.com",
      customer: { email: "a@synthetic.test" },
      db: mockDb,
    });
    assert.equal(result.matchedRegistrations, 1);
    assert.ok(
      result.status === "persist_unavailable" ||
        result.status === "pending" ||
        result.status === "notified" ||
        result.status === "encrypt_unavailable",
    );
  });

  test("gdpr-compliance wires data_request to fulfillCustomerDataRequest", () => {
    const src = read("app/lib/gdpr-compliance.server.ts");
    assert.match(src, /fulfillCustomerDataRequest/);
    assert.match(src, /PersonalDataAccessLog/);
    assert.match(src, /GdprDataRequestDelivery/);
  });
});

describe("Phase 17 — retention dry-run", () => {
  test("runPrivacyRetentionCleanup dry-run defaults and never deletes approved when preserve=true", async () => {
    const shop = "phase17-retention.myshopify.com";
    let deleted = 0;
    const mockDb = {
      appSettings: {
        findUnique: async () => ({
          privacySettings: {
            rejectedRetentionDays: 30,
            pendingRetentionDays: 30,
            preserveApprovedRegistrations: true,
            accessLogRetentionDays: 90,
            uploadIntentRetentionDays: 30,
            gdprPackageRetentionDays: 30,
          },
        }),
      },
      registration: {
        findMany: async ({ where }) => {
          if (where.status?.in) return [{ id: "rej-1", status: "denied" }];
          if (where.status === "pending") return [{ id: "pen-1", status: "pending" }];
          return [];
        },
        count: async () => 2,
        deleteMany: async () => {
          deleted += 1;
          return { count: 1 };
        },
      },
    };
    const report = await retention.runPrivacyRetentionCleanup({
      shop,
      dryRun: true,
      now: new Date("2026-12-08T00:00:00Z"),
      db: mockDb,
    });
    assert.equal(report.dryRun, true);
    assert.equal(report.wouldDelete.rejectedRegistrations, 1);
    assert.equal(report.wouldDelete.pendingRegistrations, 1);
    assert.equal(deleted, 0);
    assert.equal(report.preservedApproved, 2);
  });
});

describe("Phase 17 — access logging wired to sensitive routes", () => {
  test("detail / export / download-file / privacy routes append access logs", () => {
    assert.match(read("app/routes/app.customers.$id.tsx"), /appendPersonalDataAccessLog/);
    assert.match(read("app/routes/app.export-customers.tsx"), /export_csv/);
    assert.match(read("app/routes/app.download-file.ts"), /download_file/);
    assert.match(read("app/routes/app.privacy.tsx"), /downloadDsarPackageForMerchant/);
    assert.match(read("app/routes/app.settings.tsx"), /downloadDsarPackageForMerchant/);
  });
});

describe("Phase 17 — policy drafts exist (implementation-backed)", () => {
  const required = [
    "docs/policies/privacy-policy.md",
    "docs/policies/terms-of-service.md",
    "docs/policies/merchant-dpa.md",
    "docs/policies/data-retention-policy.md",
    "docs/policies/data-loss-prevention-policy.md",
    "docs/policies/staff-access-control-policy.md",
    "docs/policies/security-incident-response-policy.md",
    "docs/policies/backup-disaster-recovery-policy.md",
    "docs/policies/subprocessor-inventory.md",
  ];
  for (const rel of required) {
    test(`${rel} exists and flags owner placeholders`, () => {
      assert.ok(fs.existsSync(path.join(repoRoot, rel)), `missing ${rel}`);
      const body = read(rel);
      assert.ok(body.length > 400);
      assert.match(body, /OWNER_CONFIRM|Owner confirmation|\[OWNER/i);
    });
  }
});
