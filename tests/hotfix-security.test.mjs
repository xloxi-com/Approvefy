import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const LOCAL_PG_URL =
  process.env.HOTFIX_TEST_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_hotfix_26m_staging?schema=public";

assert.ok(
  LOCAL_PG_URL.includes("127.0.0.1:55433/approvefy_hotfix_26m_staging"),
  "Refusing to run hotfix tests against non-isolated database URL.",
);

process.env.DATABASE_URL = LOCAL_PG_URL;
process.env.DIRECT_URL = LOCAL_PG_URL;
process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";
process.env.SHOPIFY_API_SECRET = "hotfix-test-shopify-secret-material-123456";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-hotfix-storage-"));
const localStorageDir = path.join(tmpDir, "private-storage");
fs.mkdirSync(localStorageDir, { recursive: true });
process.env.APPROVEFY_LOCAL_STORAGE_DIR = localStorageDir;

const bundleDir = path.join(ROOT, "node_modules", ".cache", "hotfix-test-compiled");
fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });

async function loadTsModule(relPath) {
  const entry = path.join(ROOT, relPath);
  const outFile = path.join(bundleDir, relPath.replace(/[/\\]/g, "_") + ".mjs");
  await build({
    entryPoints: [entry],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    sourcemap: false,
  });
  return import(pathToFileURL(outFile).href);
}

const [securityMod, supabaseMod, prismaPkg] = await Promise.all([
  loadTsModule("app/lib/security.server.ts"),
  loadTsModule("app/lib/supabase.server.ts"),
  import("@prisma/client"),
]);

const prisma = new prismaPkg.PrismaClient({
  datasources: { db: { url: LOCAL_PG_URL } },
});

const SHOP_A = "hotfix-tenant-alpha.myshopify.com";

async function cleanupTestShops() {
  await prisma.registration.deleteMany({ where: { shop: SHOP_A } });
}

test.after(async () => {
  await cleanupTestShops().catch(() => {});
  await prisma.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.rmSync(bundleDir, { recursive: true, force: true });
});

test("1. Local isolated DB runs exact 26-migration production schema (zero V2 tables)", async () => {
  const migrations = await prisma.$queryRawUnsafe(
    `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name`,
  );
  assert.equal(migrations.length, 26, `Expected 26 production migrations, got ${migrations.length}`);

  const tables = await prisma.$queryRawUnsafe(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  );
  const tableNames = tables.map((t) => t.tablename);
  for (const required of [
    "Session",
    "Registration",
    "AppSettings",
    "FormConfig",
    "SmtpSettings",
    "EmailTemplate",
  ]) {
    assert.ok(tableNames.includes(required), `Missing 26-migration table: ${required}`);
  }
  for (const v2Only of ["RegistrationFile", "ApprovalAuditLog", "CheckoutGrantOutbox"]) {
    assert.ok(!tableNames.includes(v2Only), `V2-only table ${v2Only} must NOT exist`);
  }
});

test("2. Private tenant-scoped uploads AND legacy public URL references both download securely", async () => {
  const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");

  const uploaded = await supabaseMod.uploadFileToSupabase(
    validPdf,
    "reseller-cert.pdf",
    "application/pdf",
    { shop: SHOP_A },
  );
  assert.equal(uploaded.error, null);
  assert.ok(uploaded.url?.startsWith("storage://b2b-uploads/tenants/"));
  assert.ok(uploaded.storagePath?.startsWith("tenants/"));

  const dlNew = await supabaseMod.downloadFileFromStorage(uploaded.url);
  assert.equal(dlNew.ok, true);
  assert.equal(dlNew.contentType, "application/pdf");
  assert.deepEqual(dlNew.buffer, validPdf);

  const legacyDir = path.join(localStorageDir, "b2b-uploads", "registrations");
  fs.mkdirSync(legacyDir, { recursive: true });
  const legacyPdf = Buffer.from("%PDF-1.4\nLegacy Production File\n%%EOF\n", "utf8");
  fs.writeFileSync(path.join(legacyDir, "1770000000-legacy.pdf"), legacyPdf);

  const legacyPublicUrl =
    "https://exampleproject.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1770000000-legacy.pdf";

  const parsedLegacy = supabaseMod.parseStorageReference(legacyPublicUrl);
  assert.equal(parsedLegacy?.bucket, "b2b-uploads");
  assert.equal(parsedLegacy?.objectPath, "registrations/1770000000-legacy.pdf");
  assert.equal(parsedLegacy?.isLegacyPublicUrl, true);

  const dlLegacy = await supabaseMod.downloadFileFromStorage(legacyPublicUrl);
  assert.equal(dlLegacy.ok, true);
  assert.deepEqual(dlLegacy.buffer, legacyPdf);

  const tenantARows = [
    { customData: { doc1: uploaded.url, doc2: JSON.stringify({ url: legacyPublicUrl }) } },
  ];
  const tenantBRows = [
    { customData: { doc1: "storage://b2b-uploads/tenants/other/registrations/x.pdf" } },
  ];

  assert.equal(securityMod.registrationRowsOwnFileRef(tenantARows, uploaded.url), true);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantARows, legacyPublicUrl), true);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantBRows, uploaded.url), false);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantBRows, legacyPublicUrl), false);
});

test("3. Unauthorized file access, SSRF URLs, traversal paths, and anon-key fallbacks are blocked", async () => {
  assert.equal(supabaseMod.parseStorageReference("storage://b2b-uploads/../secret.pdf"), null);
  assert.equal(supabaseMod.parseStorageReference("http://169.254.169.254/latest/meta-data/"), null);
  assert.equal(supabaseMod.parseStorageReference("http://127.0.0.1:5432/"), null);
  assert.equal(supabaseMod.parseStorageReference("https://evil.example/file.pdf"), null);

  for (const bad of [
    "http://127.0.0.1/admin",
    "http://169.254.169.254/latest/meta-data",
    "http://10.0.0.5/internal",
    "http://192.168.1.1/router",
  ]) {
    const res = await securityMod.assertSafePublicHttpUrl(bad, { skipDns: true });
    assert.equal(res.ok, false, `Expected unsafe: ${bad}`);
  }

  const src = fs.readFileSync(path.join(ROOT, "app/lib/supabase.server.ts"), "utf8");
  assert.ok(src.includes("NEVER falls back to `SUPABASE_ANON_KEY`"));
  assert.equal(/createClient\([^\)]*SUPABASE_ANON_KEY/.test(src), false);
  assert.equal(src.includes("getPublicUrl"), false, "Must not emit public URLs for new uploads");
  assert.ok(src.includes("SUPABASE_SECRET_KEY") || src.includes("SUPABASE_SERVICE_ROLE_KEY"));
  assert.ok(src.includes("storage://"));
  assert.ok(src.includes("downloadFileFromStorage"));
});

test("4. vercel.json keeps production build settings and private no-store on file download routes", async () => {
  const raw = fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8");
  const cfg = JSON.parse(raw);
  assert.equal(cfg.framework, "react-router");
  assert.deepEqual(cfg.regions, ["sin1"]);
  assert.ok(cfg.buildCommand);
  assert.ok(cfg.installCommand);

  const bySource = Object.fromEntries(
    (cfg.headers || []).map((h) => [h.source, h.headers?.[0]?.value]),
  );
  assert.equal(bySource["/app/download-file"], "private, no-store, max-age=0");
  assert.equal(bySource["/app/customer-file/(.*)"], "private, no-store, max-age=0");
  // App Proxy /api/config intentionally left as production public cache (not part of storage hotfix)
  assert.ok(String(bySource["/api/config"] || "").includes("public"));
});

test("5. Download proxy route uses authenticated storage download (no raw fetch of file URL)", async () => {
  const src = fs.readFileSync(path.join(ROOT, "app/routes/app.download-file.ts"), "utf8");
  assert.ok(src.includes("authenticate.admin"));
  assert.ok(src.includes("downloadFileFromStorage"));
  assert.ok(src.includes("registrationRowsOwnFileRef"));
  assert.equal(/fetch\(\s*fileUrl\s*\)/.test(src), false);
  assert.equal(/fetch\(\s*url\s*\)/.test(src), false);
});

test("6. Existing merchant models remain compatible on 26-migration schema", async () => {
  await cleanupTestShops();
  const reg = await prisma.registration.create({
    data: {
      shop: SHOP_A,
      email: "compat@example.com",
      firstName: "Compat",
      lastName: "User",
      status: "pending",
      customData: {
        file: JSON.stringify({
          name: "a.pdf",
          url: "https://yxdupqvjaubmqrolppkx.supabase.co/storage/v1/object/public/b2b-uploads/registrations/x.pdf",
        }),
      },
    },
  });
  const found = await prisma.registration.findFirst({
    where: { id: reg.id, shop: SHOP_A },
  });
  assert.ok(found);
  assert.equal(found.shop, SHOP_A);
});
