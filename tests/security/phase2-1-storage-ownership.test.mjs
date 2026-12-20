import assert from "node:assert/strict";
import * as esbuild from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const VALID_PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 0x42),
]);

async function bundleRouteWithMocks(relativeEntry, mockModules) {
  const entry = path.join(repoRoot, relativeEntry);
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node22",
    logLevel: "silent",
    plugins: [
      {
        name: "p21-route-mocks",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            for (const [suffix, stubCode] of Object.entries(mockModules)) {
              if (args.path.endsWith(suffix)) {
                return { path: suffix, namespace: "p21-mock", pluginData: stubCode };
              }
            }
            return undefined;
          });
          build.onLoad({ filter: /.*/, namespace: "p21-mock" }, (args) => ({
            contents: args.pluginData,
            loader: "js",
          }));
        },
      },
    ],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-p21-route-"));
  const out = path.join(dir, "bundle.mjs");
  fs.writeFileSync(out, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(out).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const security = await loadTsModule("app/lib/security.server.ts");
const storage = await loadTsModule("app/lib/supabase.server.ts", {
  keepServerModules: ["security.server"],
});
const filesMod = await loadTsModule("app/lib/registration-files.server.ts", {
  keepServerModules: ["b2b-persistence.server", "security.server", "supabase.server", "form-customer-tags.server"],
});

const SHOP_A = "merchant-alpha.myshopify.com";
const SHOP_B = "merchant-beta.myshopify.com";
const hashA = security.computeTenantShopHash(SHOP_A);
const hashB = security.computeTenantShopHash(SHOP_B);

/** Indexed in-memory RegistrationFile mock; forbids any cross-shop/unbounded Registration scan. */
function makeOwnershipDb({ files = [], fail = false } = {}) {
  const calls = { fileFindFirst: 0 };
  return {
    calls,
    registrationFile: {
      findFirst: async ({ where }) => {
        calls.fileFindFirst += 1;
        if (fail) throw new Error("db down");
        const row = files.find((f) => {
          if (where.id && f.id !== where.id) return false;
          if (where.shop && f.shop.toLowerCase() !== where.shop.toLowerCase()) return false;
          if (where.bucket && f.bucket !== where.bucket) return false;
          if (where.objectPath && f.objectPath !== where.objectPath) return false;
          if (where.deletedAt === null && f.deletedAt != null) return false;
          return true;
        });
        return row
          ? {
              id: row.id || "rf_1",
              shop: row.shop,
              registrationId: row.registrationId || null,
              migrationStatus: row.migrationStatus || "active",
              deletedAt: row.deletedAt ?? null,
            }
          : null;
      },
    },
    registration: {
      findMany: async () => {
        throw new Error("unbounded registration.findMany scan must never run during ownership check");
      },
    },
    $queryRawUnsafe: async () => {
      throw new Error("cross-shop customData SQL scan must never run during ownership check");
    },
  };
}

describe("Phase 2.1 — Fail-closed Storage ownership & legacy file safety", () => {
  test("1. registration intake rejects client Storage references while leaving normal non-file custom fields unaffected", () => {
    const prevSupabaseUrl = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "https://approvefy-proj.supabase.co";
    try {
      const forged = [
        "storage://b2b-uploads/registrations/victim.pdf",
        JSON.stringify({ name: "x.pdf", url: "storage://b2b-uploads/registrations/victim.pdf" }),
        JSON.stringify([{ name: "x.pdf", storagePath: "registrations/victim.pdf" }]),
        JSON.stringify({ objectPath: "tenants/abc/registrations/x.pdf", bucket: "b2b-uploads" }),
        "https://approvefy-proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/victim.pdf",
        "https://other-ref.supabase.co/storage/v1/object/public/b2b-uploads/registrations/victim.pdf",
        JSON.stringify({ nested: JSON.stringify({ url: "STORAGE://b2b-uploads/x.pdf" }) }),
      ];
      for (const value of forged) {
        assert.equal(security.containsClientStorageReference(value), true, `expected forged: ${value.slice(0, 60)}`);
      }

      // Normal non-file custom fields must remain 100% unaffected.
      const legitimateNonFileInputs = [
        "Acme Wholesale Corp",
        "Line 1\n[Urgent] {PO #4821} — deliver before Friday",
        "https://acme.example.com/catalog/2026-price-list.pdf",
        // Third-party external Supabase brochure link on a non-Approvefy project & bucket
        "https://buyer-cdn.supabase.co/storage/v1/object/public/public-brochures/2026-line-sheet.pdf",
        JSON.stringify(["Wholesale", "Distributor", "bucket"]),
        JSON.stringify({ bucket: "5-gallon", quantity: 24, notes: "dock B" }),
        JSON.stringify({ name: "x.pdf", type: "application/pdf", size: 10, data: "data:application/pdf;base64,AAAA" }),
        JSON.stringify({ intentId: "ui_abc123" }),
        "[[[[[[[[[[[[[[[[[\"deep-text\"]]]]]]]]]]]]]]]]]]",
        "{not valid json",
      ];
      for (const value of legitimateNonFileInputs) {
        assert.equal(
          security.containsClientStorageReference(value),
          false,
          `expected allowed non-file value: ${value.slice(0, 60)}`,
        );
      }
    } finally {
      if (prevSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevSupabaseUrl;
    }

    const src = read("app/routes/api.register.tsx");
    assert.match(src, /configuredFileFieldKeys\.has\(key\)/);
    assert.match(src, /containsClientStorageReference\(value\)/);
    assert.match(src, /intentItems\.length !== items\.length/);
    assert.match(src, /fileItems\.length !== items\.length/);
  });

  test("2. orphaned legacy files and unclaimed temp objects fail closed (absence of another shop's reference never grants ownership)", async () => {
    const prevSupabaseUrl = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "https://proj.supabase.co";
    try {
      // Empty RegistrationFile table: zero other shops reference the file (orphaned object).
      const emptyDb = makeOwnershipDb({ files: [] });

      const orphanStorageUri = await storage.verifyStorageRefOwnershipForShop(
        "storage://b2b-uploads/registrations/1700-orphaned-certificate.pdf",
        SHOP_A,
        { db: emptyDb, registrationId: "reg_a_1" },
      );
      assert.equal(orphanStorageUri.ok, false);
      assert.equal(orphanStorageUri.reason, "unverified_legacy_file");
      assert.equal(orphanStorageUri.isUnresolvedLegacy, true);

      const orphanPublicUrl = await storage.verifyStorageRefOwnershipForShop(
        "https://proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-orphaned-certificate.pdf",
        SHOP_A,
        { db: emptyDb, registrationId: "reg_a_1" },
      );
      assert.equal(orphanPublicUrl.ok, false);
      assert.equal(orphanPublicUrl.reason, "unverified_legacy_file");
      assert.equal(orphanPublicUrl.isUnresolvedLegacy, true);

      // Unclaimed direct-upload temp path under this shop's hash without RegistrationFile must also fail closed.
      const unclaimedTemp = await storage.verifyStorageRefOwnershipForShop(
        `storage://b2b-uploads/tenants/${hashA}/uploads/tmp/ui_0123456789abcdef.pdf`,
        SHOP_A,
        { db: emptyDb, registrationId: "reg_a_1" },
      );
      assert.equal(unclaimedTemp.ok, false);
      assert.equal(unclaimedTemp.reason, "unclaimed_upload_object");
    } finally {
      if (prevSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevSupabaseUrl;
    }
  });

  test("3. historical forged references (cross-tenant, same-shop other-registration, unauthorized bucket, deleted row) fail closed", async () => {
    const db = makeOwnershipDb({
      files: [
        {
          id: "rf_beta_legacy",
          shop: SHOP_B,
          registrationId: "reg_b_1",
          bucket: "b2b-uploads",
          objectPath: "registrations/1700-beta-doc.pdf",
          migrationStatus: "verified_legacy",
        },
        {
          id: "rf_alpha_reg1",
          shop: SHOP_A,
          registrationId: "reg_a_1",
          bucket: "b2b-uploads",
          objectPath: `tenants/${hashA}/registrations/1700-victim.pdf`,
          migrationStatus: "active",
        },
        {
          id: "rf_alpha_deleted",
          shop: SHOP_A,
          registrationId: "reg_a_1",
          bucket: "b2b-uploads",
          objectPath: "registrations/1700-deleted.pdf",
          migrationStatus: "verified_legacy",
          deletedAt: new Date(),
        },
        {
          id: "rf_alpha_quarantined",
          shop: SHOP_A,
          registrationId: "reg_a_1",
          bucket: "b2b-uploads",
          objectPath: "registrations/1700-quarantined.pdf",
          migrationStatus: "unresolved",
        },
      ],
    });

    // Cross-tenant legacy file owned by Shop B
    const betaLegacy = await storage.verifyStorageRefOwnershipForShop(
      "storage://b2b-uploads/registrations/1700-beta-doc.pdf",
      SHOP_A,
      { db, registrationId: "reg_a_forged" },
    );
    assert.equal(betaLegacy.ok, false);
    assert.equal(betaLegacy.reason, "owned_by_other_tenant");

    // Cross-tenant tenant-hash path
    const betaTenant = await storage.verifyStorageRefOwnershipForShop(
      `storage://b2b-uploads/tenants/${hashB}/registrations/1700-b.pdf`,
      SHOP_A,
      { db, registrationId: "reg_a_forged" },
    );
    assert.equal(betaTenant.ok, false);
    assert.equal(betaTenant.reason, "cross_tenant_path");

    // Same-shop historical forged reference on reg_a_forged pointing to reg_a_1's RegistrationFile
    const sameShopOtherReg = await storage.verifyStorageRefOwnershipForShop(
      `storage://b2b-uploads/tenants/${hashA}/registrations/1700-victim.pdf`,
      SHOP_A,
      { db, registrationId: "reg_a_forged" },
    );
    assert.equal(sameShopOtherReg.ok, false);
    assert.equal(sameShopOtherReg.reason, "owned_by_other_registration");

    // Unauthorized bucket
    const badBucket = await storage.verifyStorageRefOwnershipForShop(
      `storage://private-admin/tenants/${hashA}/registrations/1700-x.pdf`,
      SHOP_A,
      { db },
    );
    assert.equal(badBucket.ok, false);
    assert.equal(badBucket.reason, "unauthorized_bucket");

    // Soft-deleted RegistrationFile
    const deletedRow = await storage.verifyStorageRefOwnershipForShop(
      "storage://b2b-uploads/registrations/1700-deleted.pdf",
      SHOP_A,
      { db, registrationId: "reg_a_1" },
    );
    assert.equal(deletedRow.ok, false);
    assert.equal(deletedRow.reason, "deleted_registration_file");

    // Untrusted migrationStatus ("unresolved")
    const unresolvedRow = await storage.verifyStorageRefOwnershipForShop(
      "storage://b2b-uploads/registrations/1700-quarantined.pdf",
      SHOP_A,
      { db, registrationId: "reg_a_1" },
    );
    assert.equal(unresolvedRow.ok, false);
    assert.equal(unresolvedRow.reason, "unverified_legacy_file");
    assert.equal(unresolvedRow.isUnresolvedLegacy, true);
  });

  test("4. legitimate verified legacy documents and inline base64 files remain downloadable via both admin routes, while orphaned/forged legacy refs return 403", async () => {
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-p21-routes-"));
    const prevEnv = { ...process.env };
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = localDir;
      process.env.SUPABASE_URL = "https://trusted-proj.supabase.co";
      process.env.SUPABASE_SECRET_KEY = "sb_" + "secret_p21_test_0123456789abcdef";

      const put = (relPath) => {
        const abs = path.join(localDir, "b2b-uploads", ...relPath.split("/"));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, VALID_PNG_BYTES);
      };
      put("registrations/1700-verified-legacy.png");
      put("registrations/1700-orphan-legacy.png");

      const auditCalls = [];
      globalThis.__p21Mock = {
        shop: SHOP_A,
        auditCalls,
        findManyCalls: 0,
        registrations: [
          {
            id: "reg_verified",
            shop: SHOP_A,
            customData: {
              tax_doc: {
                name: "verified-legacy.png",
                type: "image/png",
                url: "https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-verified-legacy.png",
              },
              inline_doc: {
                name: "inline.png",
                type: "image/png",
                data: `data:image/png;base64,${VALID_PNG_BYTES.toString("base64")}`,
              },
            },
          },
          {
            id: "reg_forged_orphan",
            shop: SHOP_A,
            customData: {
              tax_doc: {
                name: "orphan.png",
                type: "image/png",
                url: "https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-orphan-legacy.png",
              },
            },
          },
        ],
        files: [
          {
            id: "rf_verified_legacy_1",
            shop: SHOP_A,
            registrationId: "reg_verified",
            bucket: "b2b-uploads",
            objectPath: "registrations/1700-verified-legacy.png",
            originalFilename: "verified-legacy.png",
            mimeType: "image/png",
            migrationStatus: "verified_legacy",
            deletedAt: null,
          },
        ],
      };

      const sharedMocks = {
        "shopify.server": `
          export const authenticate = {
            admin: async () => ({
              session: { shop: globalThis.__p21Mock.shop, id: "sess_p21", userId: BigInt(1) },
            }),
          };
        `,
        "db.server": `
          export default {
            registration: {
              findFirst: async ({ where }) =>
                globalThis.__p21Mock.registrations.find(
                  (r) =>
                    r.shop === where.shop &&
                    ((where.id && r.id === where.id) || (where.customerId && r.customerId === where.customerId))
                ) || null,
              findMany: async () => {
                globalThis.__p21Mock.findManyCalls += 1;
                throw new Error("unbounded registration.findMany must not be called");
              },
            },
            registrationFile: {
              findFirst: async ({ where }) =>
                globalThis.__p21Mock.files.find((f) => {
                  if (where.id && f.id !== where.id) return false;
                  if (where.shop && f.shop !== where.shop) return false;
                  if (where.bucket && f.bucket !== where.bucket) return false;
                  if (where.objectPath && f.objectPath !== where.objectPath) return false;
                  if (where.deletedAt === null && f.deletedAt !== null) return false;
                  return true;
                }) || null,
            },
          };
        `,
        "personal-data-access-log.server": `
          export async function appendPersonalDataAccessLog(entry) {
            globalThis.__p21Mock.auditCalls.push(entry);
          }
        `,
      };

      const downloadRoute = await bundleRouteWithMocks("app/routes/app.download-file.ts", sharedMocks);
      const customerFileRoute = await bundleRouteWithMocks("app/routes/app.customer-file.$id.tsx", sharedMocks);

      // (a) Verified legacy public URL succeeds on /app/download-file
      const verifiedUrlParam = encodeURIComponent(
        "https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-verified-legacy.png",
      );
      const resDlVerified = await downloadRoute.loader({
        request: new Request(
          `https://app.example/app/download-file?url=${verifiedUrlParam}&registrationId=db-reg_verified&name=verified.png`,
        ),
      });
      assert.equal(resDlVerified.status, 200);

      // (b) Verified legacy document succeeds on /app/customer-file/:id
      const resCfVerified = await customerFileRoute.loader({
        request: new Request("https://app.example/app/customer-file/db-reg_verified?field=tax_doc"),
        params: { id: "db-reg_verified" },
      });
      assert.equal(resCfVerified.status, 200);

      // (c) Inline base64 legacy attachment succeeds on /app/customer-file/:id
      const resCfInline = await customerFileRoute.loader({
        request: new Request("https://app.example/app/customer-file/db-reg_verified?field=inline_doc"),
        params: { id: "db-reg_verified" },
      });
      assert.equal(resCfInline.status, 200);

      // (d) Historical forged reference on reg_forged_orphan pointing to verified file of reg_verified -> 403
      const resCrossReg = await downloadRoute.loader({
        request: new Request(
          `https://app.example/app/download-file?url=${verifiedUrlParam}&registrationId=db-reg_forged_orphan`,
        ),
      });
      assert.equal(resCrossReg.status, 403);

      // (e) Orphaned/unverified legacy file -> 403 on both routes, reported with unresolvedLegacy=true, file preserved
      const orphanUrlParam = encodeURIComponent(
        "https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-orphan-legacy.png",
      );
      const resDlOrphan = await downloadRoute.loader({
        request: new Request(
          `https://app.example/app/download-file?url=${orphanUrlParam}&registrationId=db-reg_forged_orphan`,
        ),
      });
      assert.equal(resDlOrphan.status, 403);

      const resCfOrphan = await customerFileRoute.loader({
        request: new Request("https://app.example/app/customer-file/db-reg_forged_orphan?field=tax_doc"),
        params: { id: "db-reg_forged_orphan" },
      });
      assert.equal(resCfOrphan.status, 403);

      const orphanAudit = auditCalls.at(-1);
      assert.equal(orphanAudit.outcome, "denied");
      assert.equal(orphanAudit.metadata.reason, "unverified_legacy_file");
      assert.equal(orphanAudit.metadata.unresolvedLegacy, true);
      assert.equal(
        fs.existsSync(path.join(localDir, "b2b-uploads", "registrations/1700-orphan-legacy.png")),
        true,
        "unresolved legacy file must never be deleted on denied download",
      );
      assert.equal(globalThis.__p21Mock.findManyCalls, 0);
    } finally {
      delete globalThis.__p21Mock;
      fs.rmSync(localDir, { recursive: true, force: true });
      for (const k of Object.keys(process.env)) {
        if (!(k in prevEnv)) delete process.env[k];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  test("5. deleteSupabaseFilesFromCustomData deletes verified files while preserving and reporting unresolved/orphaned/forged files", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-p21-delete-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    const prevWarn = console.warn;
    console.warn = () => {};
    const put = (bucket, objectPath) => {
      const abs = path.join(tmpDir, bucket, ...objectPath.split("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, "x");
      return abs;
    };
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpDir;
      const ownTenant = put("b2b-uploads", `tenants/${hashA}/registrations/1700-own.pdf`);
      const ownVerifiedLegacy = put("b2b-uploads", "registrations/1700-verified-legacy.pdf");
      const unresolvedOrphanLegacy = put("b2b-uploads", "registrations/1700-unresolved-orphan.pdf");
      const otherRegSameShop = put("b2b-uploads", `tenants/${hashA}/registrations/1700-other-reg.pdf`);
      const betaTenant = put("b2b-uploads", `tenants/${hashB}/registrations/1700-beta.pdf`);
      const otherBucket = put("private-admin", "registrations/config.pdf");

      const db = makeOwnershipDb({
        files: [
          {
            id: "rf_own_legacy",
            shop: SHOP_A,
            registrationId: "reg_a_1",
            bucket: "b2b-uploads",
            objectPath: "registrations/1700-verified-legacy.pdf",
            migrationStatus: "verified_legacy",
          },
          {
            id: "rf_other_reg",
            shop: SHOP_A,
            registrationId: "reg_a_2",
            bucket: "b2b-uploads",
            objectPath: `tenants/${hashA}/registrations/1700-other-reg.pdf`,
            migrationStatus: "active",
          },
        ],
      });

      const delReport = await storage.deleteSupabaseFilesFromCustomData(
        {
          own: { url: `storage://b2b-uploads/tenants/${hashA}/registrations/1700-own.pdf` },
          verifiedLegacy: JSON.stringify({ url: "storage://b2b-uploads/registrations/1700-verified-legacy.pdf" }),
          unresolvedLegacy: { url: "storage://b2b-uploads/registrations/1700-unresolved-orphan.pdf" },
          forgedSameShop: { url: `storage://b2b-uploads/tenants/${hashA}/registrations/1700-other-reg.pdf` },
          forgedCrossTenant: { url: `storage://b2b-uploads/tenants/${hashB}/registrations/1700-beta.pdf` },
          forgedBucket: "storage://private-admin/registrations/config.pdf",
        },
        { shop: SHOP_A, registrationId: "reg_a_1", db },
      );

      assert.equal(delReport.deletedCount, 2);
      assert.equal(delReport.skippedCount, 4);
      assert.deepEqual(delReport.unresolvedLegacyRefs, [
        {
          bucket: "b2b-uploads",
          objectPath: "registrations/1700-unresolved-orphan.pdf",
          reason: "unverified_legacy_file",
        },
      ]);

      assert.equal(fs.existsSync(ownTenant), false, "own tenant file deleted");
      assert.equal(fs.existsSync(ownVerifiedLegacy), false, "verified legacy file deleted");
      assert.equal(fs.existsSync(unresolvedOrphanLegacy), true, "unresolved/orphaned legacy file preserved");
      assert.equal(fs.existsSync(otherRegSameShop), true, "other registration's file on same shop preserved");
      assert.equal(fs.existsSync(betaTenant), true, "cross-tenant file preserved");
      assert.equal(fs.existsSync(otherBucket), true, "unauthorized bucket preserved");
    } finally {
      console.warn = prevWarn;
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("6. reportUnresolvedLegacyFilesForShop audits verified, unresolved, and forged refs read-only without mutating data", async () => {
    let mutated = false;
    const mockAuditDb = {
      registration: {
        findMany: async ({ where, take }) => {
          assert.equal(where.shop, SHOP_A);
          assert.ok(take <= 250, "must use bounded batch size");
          return [
            {
              id: "reg_1",
              customData: {
                verified: { url: "storage://b2b-uploads/registrations/1700-verified.pdf" },
                unresolved: { url: "storage://b2b-uploads/registrations/1700-unresolved.pdf" },
                forgedCross: { url: `storage://b2b-uploads/tenants/${hashB}/registrations/1700-b.pdf` },
                normalNote: "Plain text https://acme.example.com/catalog.pdf",
              },
            },
          ];
        },
        update: async () => {
          mutated = true;
        },
        deleteMany: async () => {
          mutated = true;
        },
      },
      registrationFile: {
        findMany: async ({ where }) => {
          assert.equal(where.shop, SHOP_A);
          assert.deepEqual(where.registrationId, { in: ["reg_1"] });
          return [
            {
              registrationId: "reg_1",
              bucket: "b2b-uploads",
              objectPath: "registrations/1700-verified.pdf",
              migrationStatus: "verified_legacy",
            },
          ];
        },
        deleteMany: async () => {
          mutated = true;
        },
      },
    };

    const report = await filesMod.reportUnresolvedLegacyFilesForShop(SHOP_A, {
      db: mockAuditDb,
      limit: 50,
    });
    assert.equal(mutated, false);
    assert.equal(report.scannedRegistrations, 1);
    assert.equal(report.verifiedLegacy.length, 1);
    assert.equal(report.verifiedLegacy[0].objectPath, "registrations/1700-verified.pdf");
    assert.equal(report.unresolvedLegacy.length, 1);
    assert.equal(report.unresolvedLegacy[0].objectPath, "registrations/1700-unresolved.pdf");
    assert.equal(report.forgedOrUnauthorized.length, 1);
    assert.equal(report.forgedOrUnauthorized[0].objectPath, `tenants/${hashB}/registrations/1700-b.pdf`);
  });

  test("7. source invariants: no cross-shop SQL scan, no unbounded download findMany, and all deletion callers pass shop + registrationId", () => {
    const supaSrc = read("app/lib/supabase.server.ts");
    assert.doesNotMatch(supaSrc, /\$queryRawUnsafe/);
    assert.doesNotMatch(supaSrc, /legacy_unshared/);

    const dlSrc = read("app/routes/app.download-file.ts");
    assert.doesNotMatch(dlSrc, /prisma\.registration\.findMany/);

    for (const route of ["app/routes/app.download-file.ts", "app/routes/app.customer-file.$id.tsx"]) {
      const src = read(route);
      const verifyAt = src.indexOf("verifyStorageRefOwnershipForShop(");
      const downloadAt = src.lastIndexOf("downloadFileFromStorage(");
      assert.ok(verifyAt > 0 && verifyAt < downloadAt, `${route} must verify ownership before downloading`);
      assert.match(src, /registrationId:/);
    }

    for (const rel of ["app/models/approval.server.ts", "app/lib/gdpr-compliance.server.ts", "app/lib/registration-files.server.ts"]) {
      const src = read(rel);
      const calls = [...src.matchAll(/\b(?:deleteSupabaseFilesFromCustomData|deleteFiles|cleanupFn)\(/g)];
      assert.ok(calls.length > 0, `${rel} has deletion calls`);
      for (const m of calls) {
        const snippet = src.slice(m.index, m.index + 260);
        assert.match(snippet, /\bshop\b/, `${rel} deletion call must pass the tenant shop`);
      }
    }
  });
});
