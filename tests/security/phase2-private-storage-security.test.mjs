/**
 * Phase 2 — Supabase Private Storage Security & Hotfix Reconciliation Regression Suite
 *
 * Verifies:
 * - Server-side privileged Storage operations require SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.
 * - Anonymous/publishable keys (SUPABASE_ANON_KEY, SUPABASE_PUBLISHABLE_KEY, sb_publishable_*, anon JWTs) fail closed.
 * - All newly uploaded customer documents unconditionally return `storage://<bucket>/<path>` URIs (never public URLs, no env flag override).
 * - Legacy `/storage/v1/object/public/...` and `/sign/...` URLs remain downloadable ONLY for the configured Supabase host and matching tenant.
 * - Bucket traversal, object path traversal, and cross-tenant 16-hex shop prefix mismatches (`tenants/<hash>/...`) are rejected (403).
 * - `inspectStoredObjectHead` uses authenticated HTTP `Range: bytes=0-63` and rejects >25 MB objects without buffering full payloads.
 * - `/app/download-file` and `/app/customer-file/:id` enforce `Cache-Control: private, no-store, max-age=0`,
 *   `CDN-Cache-Control: no-store`, `Vercel-CDN-Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
 *   tenant & registration ownership, multi-file `?index=` support, and `PersonalDataAccessLog` auditing.
 * - `sanitizeErrorForLog` redacts signed Storage URLs, DB credentials, Shopify tokens, Supabase keys, JWTs, and encrypted blobs.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function makeJwtWithRole(role) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ role, iss: "supabase", exp: 2099999999 })).toString(
    "base64url",
  );
  return `${header}.${payload}.fakesignature0123456789abcdef`;
}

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
        name: "phase2-route-mocks",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            for (const [suffix, stubCode] of Object.entries(mockModules)) {
              if (args.path.endsWith(suffix)) {
                return { path: suffix, namespace: "phase2-mock", pluginData: stubCode };
              }
            }
            return undefined;
          });
          build.onLoad({ filter: /.*/, namespace: "phase2-mock" }, (args) => ({
            contents: args.pluginData,
            loader: "js",
          }));
        },
      },
    ],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-p2-storage-"));
  const out = path.join(dir, "bundle.mjs");
  fs.writeFileSync(out, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(out).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const security = await loadTsModule("app/lib/security.server.ts");
const supabaseMod = await loadTsModule("app/lib/supabase.server.ts", {
  keepServerModules: ["security.server"],
});

describe("Phase 2 — Supabase Private Storage Security & Hotfix Invariants", () => {
  test("source invariants: no getPublicUrl, no anon/publishable fallback, no eager global client, proxy URL used in Admin UI", () => {
    const supaSrc = read("app/lib/supabase.server.ts");
    assert.doesNotMatch(supaSrc, /getPublicUrl/);
    assert.doesNotMatch(supaSrc, /APPROVEFY_STORAGE_PRIVATE_MODE/);
    assert.doesNotMatch(supaSrc, /process\.env\.SUPABASE_ANON_KEY/);
    assert.doesNotMatch(supaSrc, /process\.env\.SUPABASE_PUBLISHABLE_KEY/);
    assert.doesNotMatch(supaSrc, /export const supabase\s*=/);

    const customerDetailSrc = read("app/routes/app.customers.$id.tsx");
    assert.match(customerDetailSrc, /const buildAuthenticatedFileProxyUrl\s*=/);
    assert.match(customerDetailSrc, /\/app\/download-file\?\$\{params\.toString\(\)\}/);
    assert.doesNotMatch(customerDetailSrc, /<s-thumbnail[\s\S]{0,120}src=\{file\.url\}/);
  });

  test("privileged Supabase config fails closed on missing key, publishable key, or anon/authenticated JWT", () => {
    const prevLocal = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    try {
      delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;

      assert.equal(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_ANON_KEY: makeJwtWithRole("anon"),
          SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake_public_key_12345",
        }),
        null,
      );

      // Publishable keys and anon/authenticated JWTs placed in SUPABASE_SECRET_KEY fail closed
      assert.equal(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_SECRET_KEY: "sb_publishable_accidentally_put_in_secret",
        }),
        null,
      );
      assert.equal(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_SECRET_KEY: makeJwtWithRole("anon"),
        }),
        null,
      );
      assert.equal(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: makeJwtWithRole("authenticated"),
        }),
        null,
      );

      // Valid `sb_secret_*` or `service_role` JWT succeeds
      assert.deepEqual(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_SECRET_KEY: "sb_" + "secret_unit_test_valid_server_key_000001",
        }),
        {
          supabaseUrl: "https://unit-test-proj.supabase.co",
          supabaseKey: "sb_" + "secret_unit_test_valid_server_key_000001",
        },
      );

      const srJwt = makeJwtWithRole("service_role");
      assert.deepEqual(
        supabaseMod.resolvePrivilegedSupabaseConfig({
          SUPABASE_URL: "https://unit-test-proj.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: srJwt,
        }),
        {
          supabaseUrl: "https://unit-test-proj.supabase.co",
          supabaseKey: srJwt,
        },
      );
    } finally {
      if (prevLocal === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocal;
    }
  });

  test("uploadFileToSupabase unconditionally emits storage:// reference even if APPROVEFY_STORAGE_PRIVATE_MODE=0", async () => {
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-local-priv-"));
    const prevEnv = { ...process.env };
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = localDir;
      process.env.APPROVEFY_STORAGE_PRIVATE_MODE = "0";
      process.env.SUPABASE_URL = "https://unit-test-proj.supabase.co";
      process.env.SUPABASE_SECRET_KEY = "sb_" + "secret_unit_test_valid_server_key_000001";

      const uploadRes = await supabaseMod.uploadFileToSupabase(
        VALID_PNG_BYTES,
        "test_doc.png",
        "image/png",
        { shop: "merchant-alpha.myshopify.com", bucket: "b2b-uploads" },
      );
      assert.equal(uploadRes.error, null);
      assert.match(
        uploadRes.url || "",
        /^storage:\/\/b2b-uploads\/tenants\/[0-9a-f]{16}\/registrations\/.+\.png$/,
      );
      assert.ok(!String(uploadRes.url).startsWith("http"), "must never emit public http(s) URL");

      // Cross-tenant download check: Shop B must be denied (403), Shop A succeeds.
      const deniedCrossShop = await supabaseMod.downloadFileFromStorage(uploadRes.url, {
        expectedShop: "merchant-beta.myshopify.com",
      });
      assert.equal(deniedCrossShop.ok, false);
      assert.equal(deniedCrossShop.status, 403);

      const allowedOwnerShop = await supabaseMod.downloadFileFromStorage(uploadRes.url, {
        expectedShop: "merchant-alpha.myshopify.com",
      });
      assert.equal(allowedOwnerShop.ok, true);
      assert.deepEqual(allowedOwnerShop.buffer, VALID_PNG_BYTES);
    } finally {
      fs.rmSync(localDir, { recursive: true, force: true });
      for (const k of Object.keys(process.env)) {
        if (!(k in prevEnv)) delete process.env[k];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  test("parseStorageReference validates bucket names, blocks path traversal, preserves legacy URLs on matching origin, and blocks foreign hosts", () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevLocal = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    try {
      delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      process.env.SUPABASE_URL = "https://trusted-proj.supabase.co";

      // Valid canonical storage:// ref
      assert.deepEqual(
        supabaseMod.parseStorageReference("storage://b2b-uploads/shop_a/1700000_license.pdf"),
        {
          bucket: "b2b-uploads",
          objectPath: "shop_a/1700000_license.pdf",
          isLegacyPublicUrl: false,
        },
      );

      // Valid historical legacy public & signed URLs on matching Supabase host
      assert.deepEqual(
        supabaseMod.parseStorageReference(
          "https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/legacy_shop/doc.pdf",
        ),
        {
          bucket: "b2b-uploads",
          objectPath: "legacy_shop/doc.pdf",
          isLegacyPublicUrl: true,
        },
      );
      assert.deepEqual(
        supabaseMod.parseStorageReference(
          "https://trusted-proj.supabase.co/storage/v1/object/sign/b2b-uploads/legacy_shop/doc.pdf?token=secret",
        ),
        {
          bucket: "b2b-uploads",
          objectPath: "legacy_shop/doc.pdf",
          isLegacyPublicUrl: false,
        },
      );

      // Foreign host SSRF / exfiltration blocked
      assert.equal(
        supabaseMod.parseStorageReference(
          "https://attacker-proj.supabase.co/storage/v1/object/public/b2b-uploads/legacy_shop/doc.pdf",
        ),
        null,
      );

      // Bucket traversal & malformed bucket names blocked
      assert.equal(supabaseMod.parseStorageReference("storage://../etc/passwd"), null);
      assert.equal(supabaseMod.parseStorageReference("storage://..%2Fsecret/doc.pdf"), null);
      assert.equal(
        supabaseMod.parseStorageReference(
          "https://trusted-proj.supabase.co/storage/v1/object/public/..%2Fsecret/doc.pdf",
        ),
        null,
      );

      // Object path traversal, backslashes, null bytes blocked
      assert.equal(
        supabaseMod.parseStorageReference("storage://b2b-uploads/shop/../../etc/passwd"),
        null,
      );
      assert.equal(
        supabaseMod.parseStorageReference("storage://b2b-uploads/shop\\evil.pdf"),
        null,
      );
      assert.equal(
        supabaseMod.parseStorageReference("storage://b2b-uploads/shop/evil\u0000.pdf"),
        null,
      );
    } finally {
      if (prevUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevUrl;
      if (prevLocal === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocal;
    }
  });

  test("inspectStoredObjectHead issues authenticated HTTP Range request and rejects >25 MB objects without full buffering", async () => {
    const prevEnv = { ...process.env };
    const seenHeaders = [];
    try {
      delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      process.env.SUPABASE_URL = "https://range-test.supabase.co";
      process.env.SUPABASE_SECRET_KEY = "sb_" + "secret_range_test_key_0123456789abcdef";

      // 1) 206 Partial Content within 25 MB limit
      const okHead = await supabaseMod.inspectStoredObjectHead({
        bucket: "b2b-uploads",
        objectPath: "tenants/0123456789abcdef/registrations/file.png",
        maxHeadBytes: 64,
        fetchImpl: async (url, init) => {
          seenHeaders.push({ url: String(url), headers: init?.headers });
          return new Response(VALID_PNG_BYTES, {
            status: 206,
            headers: {
              "Content-Type": "image/png",
              "Content-Range": `bytes 0-${VALID_PNG_BYTES.byteLength - 1}/1048576`,
            },
          });
        },
      });
      assert.equal(okHead.ok, true);
      assert.equal(okHead.byteSize, 1048576);
      assert.ok(okHead.head.byteLength <= 64);
      assert.equal(seenHeaders[0].headers.Range, "bytes=0-63");

      // 2) 206 Partial Content advertising 30 MB (> 25 MB ceiling) fails closed immediately
      const oversizeHead = await supabaseMod.inspectStoredObjectHead({
        bucket: "b2b-uploads",
        objectPath: "tenants/0123456789abcdef/registrations/huge.pdf",
        maxHeadBytes: 64,
        fetchImpl: async () =>
          new Response(VALID_PNG_BYTES, {
            status: 206,
            headers: {
              "Content-Type": "application/pdf",
              "Content-Range": "bytes 0-63/31457280",
            },
          }),
      });
      assert.equal(oversizeHead.ok, false);
      assert.match(oversizeHead.error, /maximum allowed size/i);
    } finally {
      for (const k of Object.keys(process.env)) {
        if (!(k in prevEnv)) delete process.env[k];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  test("app.download-file route enforces private no-store + nosniff headers, tenant isolation, legacy URL support, and PersonalDataAccessLog auditing", async () => {
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-dl-route-"));
    const prevEnv = { ...process.env };
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = localDir;
      process.env.SUPABASE_URL = "https://trusted-proj.supabase.co";
      process.env.SUPABASE_SECRET_KEY = "sb_" + "secret_dl_route_test_0123456789abcdef";

      const shopA = "shop-a.myshopify.com";
      const shopB = "shop-b.myshopify.com";
      const relA = security.buildTenantScopedStoragePath(shopA, "image/png");
      const relB = security.buildTenantScopedStoragePath(shopB, "image/png");
      fs.mkdirSync(path.join(localDir, "b2b-uploads", path.dirname(relA)), { recursive: true });
      fs.mkdirSync(path.join(localDir, "b2b-uploads", path.dirname(relB)), { recursive: true });
      fs.writeFileSync(path.join(localDir, "b2b-uploads", relA), VALID_PNG_BYTES);
      fs.writeFileSync(path.join(localDir, "b2b-uploads", relB), VALID_PNG_BYTES);

      const auditCalls = [];
      globalThis.__p2DownloadMock = {
        currentShop: shopA,
        auditCalls,
        registrations: [
          {
            id: "reg_a_1",
            shop: shopA,
            customData: {
              doc_1: `https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/${relA}`,
            },
            note: null,
          },
          {
            id: "reg_b_1",
            shop: shopB,
            customData: {
              doc_1: `storage://b2b-uploads/${relB}`,
            },
            note: null,
          },
        ],
        files: [
          {
            id: "file_a_1",
            shop: shopA,
            registrationId: "reg_a_1",
            bucket: "b2b-uploads",
            objectPath: relA,
            originalFilename: "tax_cert.png",
            mimeType: "image/png",
            deletedAt: null,
          },
        ],
      };

      const routeMod = await bundleRouteWithMocks("app/routes/app.download-file.ts", {
        "shopify.server": `
          export const authenticate = {
            admin: async () => ({
              session: { shop: globalThis.__p2DownloadMock.currentShop, id: "sess_1", userId: BigInt(42) },
            }),
          };
        `,
        "db.server": `
          export default {
            registration: {
              findFirst: async ({ where }) =>
                globalThis.__p2DownloadMock.registrations.find(
                  (r) => r.id === where.id && r.shop === where.shop
                ) || null,
              findMany: async ({ where }) =>
                globalThis.__p2DownloadMock.registrations.filter((r) => r.shop === where.shop),
            },
            registrationFile: {
              findFirst: async ({ where }) =>
                globalThis.__p2DownloadMock.files.find(
                  (f) =>
                    (!where.id || f.id === where.id) &&
                    f.shop === where.shop &&
                    (!where.bucket || f.bucket === where.bucket) &&
                    (!where.objectPath || f.objectPath === where.objectPath) &&
                    f.deletedAt === null
                ) || null,
            },
          };
        `,
        "personal-data-access-log.server": `
          export async function appendPersonalDataAccessLog(entry) {
            globalThis.__p2DownloadMock.auditCalls.push(entry);
          }
        `,
      });

      function assertPrivateHeaders(res) {
        assert.equal(res.headers.get("Cache-Control"), "private, no-store, max-age=0");
        assert.equal(res.headers.get("CDN-Cache-Control"), "no-store");
        assert.equal(res.headers.get("Vercel-CDN-Cache-Control"), "no-store");
        assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
      }

      // 1) Authenticated download by fileId succeeds + logs PersonalDataAccessLog
      const resById = await routeMod.loader({
        request: new Request("https://app.example/app/download-file?fileId=file_a_1&inline=1"),
      });
      assert.equal(resById.status, 200);
      assertPrivateHeaders(resById);
      assert.match(resById.headers.get("Content-Disposition") || "", /^inline;/);
      assert.equal(auditCalls.length, 1);
      assert.equal(auditCalls[0].action, "download_file");
      assert.equal(auditCalls[0].outcome, "success");

      // 2) Legacy public URL converted to canonical storage:// ref & downloaded securely when owned by shopA
      globalThis.__p2DownloadMock.files = []; // Force fallback to Registration.customData ownership check
      const legacyParam = encodeURIComponent(
        `https://trusted-proj.supabase.co/storage/v1/object/public/b2b-uploads/${relA}`,
      );
      const resLegacy = await routeMod.loader({
        request: new Request(
          `https://app.example/app/download-file?url=${legacyParam}&registrationId=reg_a_1&name=cert.png`,
        ),
      });
      assert.equal(resLegacy.status, 200);
      assertPrivateHeaders(resLegacy);
      assert.match(resLegacy.headers.get("Content-Disposition") || "", /^attachment;/);
      assert.equal(auditCalls.length, 2);

      // 3) Cross-tenant path belonging to shopB requested by shopA -> 403 Forbidden with private headers
      const crossParam = encodeURIComponent(`storage://b2b-uploads/${relB}`);
      const resCross = await routeMod.loader({
        request: new Request(`https://app.example/app/download-file?url=${crossParam}`),
      });
      assert.equal(resCross.status, 403);
      assertPrivateHeaders(resCross);

      // 4) Path traversal -> 403 Forbidden with private headers
      const travParam = encodeURIComponent("storage://b2b-uploads/../../etc/passwd");
      const resTrav = await routeMod.loader({
        request: new Request(`https://app.example/app/download-file?url=${travParam}`),
      });
      assert.equal(resTrav.status, 403);
      assertPrivateHeaders(resTrav);
    } finally {
      delete globalThis.__p2DownloadMock;
      fs.rmSync(localDir, { recursive: true, force: true });
      for (const k of Object.keys(process.env)) {
        if (!(k in prevEnv)) delete process.env[k];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  test("app.customer-file.$id route supports ?index= multi-file arrays, storagePath refs, magic-byte validation, private headers, and audit logging", async () => {
    const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-cf-route-"));
    const prevEnv = { ...process.env };
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = localDir;
      process.env.SUPABASE_URL = "https://trusted-proj.supabase.co";
      process.env.SUPABASE_SECRET_KEY = "sb_" + "secret_cf_route_test_0123456789abcdef";

      const shopA = "shop-a.myshopify.com";
      const rel0 = security.buildTenantScopedStoragePath(shopA, "image/png");
      fs.mkdirSync(path.join(localDir, "b2b-uploads", path.dirname(rel0)), { recursive: true });
      fs.writeFileSync(path.join(localDir, "b2b-uploads", rel0), VALID_PNG_BYTES);

      const auditCalls = [];
      globalThis.__p2CustomerFileMock = {
        shop: shopA,
        auditCalls,
        reg: {
          id: "reg_multi_1",
          shop: shopA,
          customData: {
            custom_docs: [
              { name: "page1.png", type: "image/png", storagePath: `storage://b2b-uploads/${rel0}` },
              {
                name: "page2.png",
                type: "image/png",
                data: `data:image/png;base64,${VALID_PNG_BYTES.toString("base64")}`,
              },
              {
                name: "spoofed.png",
                type: "image/png",
                data: `data:image/png;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`,
              },
            ],
          },
        },
      };

      const routeMod = await bundleRouteWithMocks("app/routes/app.customer-file.$id.tsx", {
        "shopify.server": `
          export const authenticate = {
            admin: async () => ({
              session: { shop: globalThis.__p2CustomerFileMock.shop, id: "sess_cf", userId: BigInt(7) },
            }),
          };
        `,
        "db.server": `
          export default {
            registration: {
              findFirst: async ({ where }) =>
                where.id === globalThis.__p2CustomerFileMock.reg.id &&
                where.shop === globalThis.__p2CustomerFileMock.shop
                  ? globalThis.__p2CustomerFileMock.reg
                  : null,
            },
          };
        `,
        "personal-data-access-log.server": `
          export async function appendPersonalDataAccessLog(entry) {
            globalThis.__p2CustomerFileMock.auditCalls.push(entry);
          }
        `,
      });

      // index=0 -> storagePath download
      const r0 = await routeMod.loader({
        request: new Request(
          "https://app.example/app/customer-file/db-reg_multi_1?field=custom_docs&index=0",
        ),
        params: { id: "db-reg_multi_1" },
      });
      assert.equal(r0.status, 200);
      assert.equal(r0.headers.get("Cache-Control"), "private, no-store, max-age=0");
      assert.equal(r0.headers.get("CDN-Cache-Control"), "no-store");
      assert.equal(r0.headers.get("Vercel-CDN-Cache-Control"), "no-store");
      assert.equal(r0.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(auditCalls.length, 1);

      // index=1 -> base64 download with magic-byte verification
      const r1 = await routeMod.loader({
        request: new Request(
          "https://app.example/app/customer-file/db-reg_multi_1?field=custom_docs&index=1",
        ),
        params: { id: "db-reg_multi_1" },
      });
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get("Cache-Control"), "private, no-store, max-age=0");
      assert.equal(auditCalls.length, 2);

      // index=2 -> spoofed HTML masquerading as image/png neutralized to forced-attachment octet-stream + nosniff
      const r2 = await routeMod.loader({
        request: new Request(
          "https://app.example/app/customer-file/db-reg_multi_1?field=custom_docs&index=2",
        ),
        params: { id: "db-reg_multi_1" },
      });
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get("Content-Type"), "application/octet-stream");
      assert.match(r2.headers.get("Content-Disposition") || "", /^attachment;/);
      assert.equal(r2.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(r2.headers.get("Cache-Control"), "private, no-store, max-age=0");
    } finally {
      delete globalThis.__p2CustomerFileMock;
      fs.rmSync(localDir, { recursive: true, force: true });
      for (const k of Object.keys(process.env)) {
        if (!(k in prevEnv)) delete process.env[k];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  test("sanitizeErrorForLog redacts signed URLs, query tokens, DB URIs, Shopify/Supabase keys, JWTs, and encrypted values", () => {
    const dirty = new Error(
      "Upload failed for https://proj.supabase.co/storage/v1/object/sign/b2b-uploads/shop/doc.pdf?token=eyJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJmb28ifQ.sig1234567890 " +
        "db=postgresql://postgres:SuperSecretPass!@db.proj.supabase.co:5432/postgres " +
        "shopify=shpat" + "_0123456789abcdef0123456789abcdef supa=sb_" + "secret_abcdef0123456789 " +
        "enc=enc:v2:YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=",
    );
    const cleaned = security.sanitizeErrorForLog(dirty);
    assert.ok(!cleaned.includes("SuperSecretPass"));
    assert.ok(!cleaned.includes("eyJhbGciOiJIUzI1NiJ9"));
    assert.ok(!cleaned.includes("shpat" + "_0123456789"));
    assert.ok(!cleaned.includes("sb_" + "secret_abcdef"));
    assert.ok(!cleaned.includes("YWJjZGVmZ2hpamts"));
    assert.ok(cleaned.includes("REDACTED"));
  });
});
