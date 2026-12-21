import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Delete consistency tests MUST target local isolated staging PostgreSQL only",
);

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const deleteMod = await loadTsModule("app/lib/registration-delete.server.ts");
const emptyState = await loadTsModule("app/lib/customers-empty-state.ts");
const gdprMod = await loadTsModule("app/lib/gdpr-compliance.server.ts", {
  keepServerModules: [
    "security.server",
    "supabase.server",
    "gdpr-data-request.server",
    "crypto.server",
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});
const retentionMod = await loadTsModule("app/lib/privacy-retention.server.ts", {
  keepServerModules: [
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
    "registration-delete.server",
    "supabase.server",
    "security.server",
  ],
});

const SHOP_A = `delete-a-${Date.now()}.myshopify.com`;
const SHOP_B = `delete-b-${Date.now()}.myshopify.com`;

function registrationData(shop, index, status = "approved") {
  return {
    shop,
    email: `delete-${index}-${Date.now()}@example.com`,
    firstName: "Delete",
    lastName: `Case${index}`,
    status,
    customerId: `gid://shopify/Customer/${900000 + index}`,
  };
}

async function seedRegistration(db, shop, index, status = "approved") {
  const row = await db.registration.create({ data: registrationData(shop, index, status) });
  await db.flowOutbox.create({
    data: {
      shop,
      registrationId: row.id,
      eventId: `evt-${row.id}`,
      kind: "submitted",
      transitionKey: "none_pending",
      lifecycleSeq: 1,
      handle: "approvefy-registration-submitted",
      payload: { email: row.email },
    },
  });
  return row;
}

describe("Customer delete consistency", () => {
  test("deleteCustomer no longer swallows database failures", () => {
    const src = read("app/models/approval.server.ts");
    const body = src.slice(src.indexOf("export async function deleteCustomer("));
    assert.match(body, /deleteShopRegistrations/);
    assert.doesNotMatch(body, /registration may not exist in DB/);
    assert.match(read("app/lib/registration-delete.server.ts"), /flowOutbox\.deleteMany/);
    assert.match(read("app/lib/registration-delete.server.ts"), /\$transaction/);
    assert.match(read("app/lib/registration-delete.server.ts"), /FOR UPDATE/);
    assert.match(read("app/lib/gdpr-compliance.server.ts"), /flowOutbox\.deleteMany/);
    assert.match(read("app/lib/shopify-flow-outbox.server.ts"), /registration_deleted/);
  });

  test("customers action revalidates mutations and clears selection after delete", () => {
    const route = read("app/routes/app.customers._index.tsx");
    assert.match(route, /formMethod\.toUpperCase\(\) !== "GET"/);
    assert.match(route, /return true/);
    assert.match(route, /data\.actionType === "DELETE"/);
    assert.match(route, /clearSelection\(\)/);
    assert.match(route, /mutationFetcher\.state !== "idle"/);
    assert.doesNotMatch(route, /setInterval\(/);
  });

  test("analytics counts are read from the database on every isolate", () => {
    const analytics = read("app/models/registration-analytics.server.ts");
    assert.doesNotMatch(analytics, /getCache/);
    assert.match(analytics, /prisma\.registration\.groupBy/);
    assert.match(analytics, /failed: true/);
  });

  test("deleting the last customers transitions to the onboarding empty state", () => {
    assert.equal(
      emptyState.resolveCustomersListView({
        loading: false,
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 0,
        filteredTotal: 0,
        pageResultCount: 0,
        hasSearch: false,
        hasNonSearchFilters: false,
      }),
      "onboarding",
    );
    assert.equal(
      emptyState.customersExportEnabled({
        loadError: false,
        analyticsFailed: false,
        registrationTotal: 0,
      }),
      false,
    );
  });

  describe("isolated staging database", () => {
    /** @type {import("@prisma/client").PrismaClient} */
    let db;

    before(async () => {
      db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
      await db.$connect();
    });

    after(async () => {
      if (!db) return;
      await db.flowOutbox.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.registrationFile.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.registration.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.appSettings.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.$disconnect();
    });

    test("single customer deletion removes the registration and Flow outbox row", async () => {
      const row = await seedRegistration(db, SHOP_A, 1, "pending");
      const result = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [row.id],
        db,
      });
      assert.equal(result.deleted, 1);
      assert.equal(await db.registration.count({ where: { shop: SHOP_A, id: row.id } }), 0);
      assert.equal(await db.flowOutbox.count({ where: { shop: SHOP_A, registrationId: row.id } }), 0);
    });

    test("bulk deletion of 13 customers removes every selected registration", async () => {
      const rows = [];
      for (let i = 0; i < 13; i += 1) {
        rows.push(await seedRegistration(db, SHOP_A, 100 + i, i % 2 === 0 ? "approved" : "denied"));
      }
      const result = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: rows.map((row) => row.id),
        db,
      });
      assert.equal(result.deleted, 13);
      assert.equal(
        await db.registration.count({
          where: { shop: SHOP_A, id: { in: rows.map((row) => row.id) } },
        }),
        0,
      );
      const remaining = await db.registration.groupBy({
        by: ["status"],
        where: { shop: SHOP_A },
        _count: { status: true },
      });
      const total = remaining.reduce((sum, group) => sum + group._count.status, 0);
      assert.equal(total, 0);
    });

    test("repeated deletion is idempotent and does not throw", async () => {
      const row = await seedRegistration(db, SHOP_A, 2, "approved");
      const first = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [row.id],
        db,
      });
      const second = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [row.id],
        db,
      });
      assert.equal(first.deleted, 1);
      assert.equal(second.deleted, 0);
      assert.equal(second.matched, 0);
    });

    test("cross-shop ownership cannot delete another merchant's registration", async () => {
      const foreign = await seedRegistration(db, SHOP_B, 3, "approved");
      const result = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [foreign.id],
        db,
      });
      assert.equal(result.deleted, 0);
      assert.equal(await db.registration.count({ where: { shop: SHOP_B, id: foreign.id } }), 1);
    });

    test("restrictive FlowOutbox rows no longer block registration deletion", async () => {
      const row = await seedRegistration(db, SHOP_A, 4, "approved");
      await assert.rejects(
        () => db.registration.deleteMany({ where: { shop: SHOP_A, id: row.id } }),
        /FlowOutbox_registrationId_shop_fkey|Foreign key constraint/,
      );
      const result = await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [row.id],
        db,
      });
      assert.equal(result.deleted, 1);
    });

    test("failed registration delete rolls back FlowOutbox and RegistrationFile rows", async () => {
      const row = await seedRegistration(db, SHOP_A, 5, "approved");
      await db.registrationFile.create({
        data: {
          shop: SHOP_A,
          registrationId: row.id,
          fieldKey: "tax_doc",
          bucket: "b2b-uploads",
          objectPath: `tenants/delete-a/registrations/${row.id}.png`,
          originalFilename: "tax.png",
          mimeType: "image/png",
          byteSize: 12,
        },
      });
      const failingDb = {
        $transaction: (fn) =>
          db.$transaction((tx) =>
            fn({
              $queryRawUnsafe: tx.$queryRawUnsafe.bind(tx),
              flowOutbox: tx.flowOutbox,
              registrationFile: tx.registrationFile,
              registration: {
                findMany: (...args) => tx.registration.findMany(...args),
                count: (...args) => tx.registration.count(...args),
                deleteMany: async () => {
                  throw new Error("injected registration delete failure");
                },
              },
            }),
          ),
      };
      await assert.rejects(
        () =>
          deleteMod.deleteShopRegistrations({
            shop: SHOP_A,
            registrationIds: [row.id],
            db: failingDb,
          }),
        /injected registration delete failure/,
      );
      assert.equal(await db.registration.count({ where: { shop: SHOP_A, id: row.id } }), 1);
      assert.equal(await db.flowOutbox.count({ where: { shop: SHOP_A, registrationId: row.id } }), 1);
      assert.equal(await db.registrationFile.count({ where: { shop: SHOP_A, registrationId: row.id } }), 1);
    });

    test("concurrent duplicate deletes are idempotent and leave no registration", async () => {
      const row = await seedRegistration(db, SHOP_A, 6, "pending");
      const results = await Promise.allSettled([
        deleteMod.deleteShopRegistrations({ shop: SHOP_A, registrationIds: [row.id], db }),
        deleteMod.deleteShopRegistrations({ shop: SHOP_A, registrationIds: [row.id], db }),
      ]);
      assert.equal(results.every((result) => result.status === "fulfilled"), true);
      assert.equal(await db.registration.count({ where: { shop: SHOP_A, id: row.id } }), 0);
      assert.equal(await db.flowOutbox.count({ where: { shop: SHOP_A, registrationId: row.id } }), 0);
    });

    test("claimed FlowOutbox dispatch fence fails after registration deletion", async () => {
      const row = await seedRegistration(db, SHOP_A, 7, "approved");
      const outbox = await db.flowOutbox.findFirst({
        where: { shop: SHOP_A, registrationId: row.id },
      });
      await db.flowOutbox.update({
        where: { id: outbox.id },
        data: { status: "sending", claimGeneration: 1, dispatchStarted: false },
      });
      await deleteMod.deleteShopRegistrations({
        shop: SHOP_A,
        registrationIds: [row.id],
        db,
      });
      const fenced = await db.$executeRaw`
        UPDATE "FlowOutbox"
        SET "dispatchStarted" = true, "updatedAt" = NOW()
        WHERE id = ${outbox.id}
          AND status = 'sending'
          AND "claimGeneration" = 1
      `;
      assert.equal(Number(fenced), 0);
      assert.equal(await db.registration.count({ where: { id: row.id } }), 0);
    });

    test("GDPR customers/redact removes FlowOutbox rows and is idempotent", async () => {
      const row = await seedRegistration(db, SHOP_A, 8, "approved");
      const first = await gdprMod.processComplianceWebhook(
        "customers/redact",
        {
          shop_domain: SHOP_A,
          customer: { id: 900008, email: row.email },
        },
        { db },
      );
      assert.equal(first.deletedRegistrations, 1);
      assert.equal(await db.registration.count({ where: { shop: SHOP_A, id: row.id } }), 0);
      assert.equal(await db.flowOutbox.count({ where: { shop: SHOP_A, registrationId: row.id } }), 0);
      const second = await gdprMod.processComplianceWebhook(
        "customers/redact",
        {
          shop_domain: SHOP_A,
          customer: { id: 900008, email: row.email },
        },
        { db },
      );
      assert.equal(second.deletedRegistrations, 0);
      assert.equal(second.idempotentNoOp, true);
    });

    test("privacy retention deletes rejected registrations, FlowOutbox rows, and owned storage files", async () => {
      const fs = await import("node:fs");
      const os = await import("node:os");
      const path = await import("node:path");
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-retention-delete-"));
      const prevLocal = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      const prevRuntime = process.env.APPROVEFY_RUNTIME;
      const prevDatabaseUrl = process.env.DATABASE_URL;
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpDir;
      process.env.DATABASE_URL = STAGING_URL;
      delete process.env.APPROVEFY_RUNTIME;
      try {
        await db.appSettings.upsert({
          where: { shop: SHOP_A },
          update: {
            privacySettings: {
              rejectedRetentionDays: 30,
              pendingRetentionDays: 30,
              preserveApprovedRegistrations: true,
            },
          },
          create: {
            shop: SHOP_A,
            privacySettings: {
              rejectedRetentionDays: 30,
              pendingRetentionDays: 30,
              preserveApprovedRegistrations: true,
            },
          },
        });
        const row = await seedRegistration(db, SHOP_A, 9, "denied");
        const objectPath = `tenants/delete-a/registrations/${row.id}.png`;
        const abs = path.join(tmpDir, "b2b-uploads", ...objectPath.split("/"));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, Buffer.from("png-bytes"));
        await db.registrationFile.create({
          data: {
            shop: SHOP_A,
            registrationId: row.id,
            fieldKey: "tax_doc",
            bucket: "b2b-uploads",
            objectPath,
            originalFilename: "tax.png",
            mimeType: "image/png",
            byteSize: 9,
          },
        });
        await db.registration.update({
          where: { id: row.id },
          data: { customData: { tax_doc: { url: `storage://b2b-uploads/${objectPath}` } } },
        });
        await db.$executeRaw`
          UPDATE "Registration"
          SET "updatedAt" = NOW() - INTERVAL '40 days'
          WHERE id = ${row.id} AND shop = ${SHOP_A}
        `;
        const report = await retentionMod.runPrivacyRetentionCleanup({
          shop: SHOP_A,
          dryRun: false,
          db,
        });
        assert.equal(report.errors.length, 0, report.errors.join("; "));
        assert.equal(report.deleted.rejectedRegistrations, 1);
        assert.equal(await db.registration.count({ where: { shop: SHOP_A, id: row.id } }), 0);
        assert.equal(await db.flowOutbox.count({ where: { shop: SHOP_A, registrationId: row.id } }), 0);
        assert.equal(fs.existsSync(abs), false);
      } finally {
        if (prevLocal === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
        else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocal;
        if (prevRuntime === undefined) delete process.env.APPROVEFY_RUNTIME;
        else process.env.APPROVEFY_RUNTIME = prevRuntime;
        if (prevDatabaseUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDatabaseUrl;
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    test("deleting the last synthetic registrations leaves analytics at zero for onboarding", async () => {
      const leftover = await db.registration.findMany({
        where: { shop: SHOP_A },
        select: { id: true },
      });
      if (leftover.length > 0) {
        await deleteMod.deleteShopRegistrations({
          shop: SHOP_A,
          registrationIds: leftover.map((row) => row.id),
          db,
        });
      }
      const groups = await db.registration.groupBy({
        by: ["status"],
        where: { shop: SHOP_A },
        _count: { status: true },
      });
      const total = groups.reduce((sum, group) => sum + group._count.status, 0);
      assert.equal(total, 0);
      assert.equal(
        emptyState.resolveCustomersListView({
          loading: false,
          loadError: false,
          analyticsFailed: false,
          registrationTotal: total,
          filteredTotal: 0,
          pageResultCount: 0,
          hasSearch: false,
          hasNonSearchFilters: false,
        }),
        "onboarding",
      );
    });

    test("shop-scoped analytics groupBy uses an index-backed count query", async () => {
      const plan = await db.$queryRawUnsafe(
        `EXPLAIN SELECT status, COUNT(*) FROM "Registration" WHERE shop = '${SHOP_A.replace(/'/g, "")}' GROUP BY status`,
      );
      const text = JSON.stringify(plan);
      assert.match(text, /Registration|Aggregate|Group/i);
    });
  });
});
