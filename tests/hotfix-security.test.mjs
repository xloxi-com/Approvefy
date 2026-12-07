import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCipheriv, createHmac, randomBytes, scryptSync } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const LOCAL_PG_URL =
  process.env.HOTFIX_TEST_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_hotfix_26m_staging?schema=public";

// Safety guard: NEVER allow tests to touch any non-localhost database!
assert.ok(
  LOCAL_PG_URL.includes("127.0.0.1:55433/approvefy_hotfix_26m_staging"),
  "Refusing to run hotfix tests against non-isolated database URL."
);

process.env.DATABASE_URL = LOCAL_PG_URL;
process.env.DIRECT_URL = LOCAL_PG_URL;
process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";
process.env.SHOPIFY_API_SECRET = "hotfix-test-shopify-secret-material-123456";
process.env.APPROVEFY_ENCRYPTION_KEY = randomBytes(32).toString("hex");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-hotfix-08a-"));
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

const [
  cryptoMod,
  securityMod,
  supabaseMod,
  gdprMod,
  billingClientMod,
  approvalMod,
  prismaPkg,
] = await Promise.all([
  loadTsModule("app/lib/crypto.server.ts"),
  loadTsModule("app/lib/security.server.ts"),
  loadTsModule("app/lib/supabase.server.ts"),
  loadTsModule("app/lib/gdpr-compliance.server.ts"),
  loadTsModule("app/lib/open-billing-confirmation.client.ts"),
  loadTsModule("app/models/approval.server.ts"),
  import("@prisma/client"),
]);

const prisma = new prismaPkg.PrismaClient({
  datasources: { db: { url: LOCAL_PG_URL } },
});

const SHOP_A = "hotfix-tenant-alpha.myshopify.com";
const SHOP_B = "hotfix-tenant-beta.myshopify.com";

async function cleanupTestShops() {
  for (const shop of [SHOP_A, SHOP_B]) {
    await prisma.registration.deleteMany({ where: { shop } });
    await prisma.formConfig.deleteMany({ where: { shop } });
    await prisma.emailTemplate.deleteMany({ where: { shop } });
    await prisma.smtpSettings.deleteMany({ where: { shop } });
    await prisma.appSettings.deleteMany({ where: { shop } });
    await prisma.session.deleteMany({ where: { shop } });
  }
}

test.after(async () => {
  await cleanupTestShops().catch(() => {});
  await prisma.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.rmSync(bundleDir, { recursive: true, force: true });
});

// ─── 1. 26-Migration Production Schema Compatibility ───

test("1. Local isolated DB runs exact 26-migration production schema (zero Phase 03C V2 tables)", async () => {
  const migrations = await prisma.$queryRawUnsafe(
    `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name`
  );
  assert.equal(migrations.length, 26, `Expected 26 production migrations, got ${migrations.length}`);

  const tables = await prisma.$queryRawUnsafe(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  const tableNames = tables.map((t) => t.tablename);
  for (const required of ["Session", "Registration", "AppSettings", "FormConfig", "SmtpSettings", "EmailTemplate"]) {
    assert.ok(tableNames.includes(required), `Missing 26-migration table: ${required}`);
  }
  for (const v2Only of ["RegistrationFile", "ApprovalAuditLog", "CheckoutGrantOutbox"]) {
    assert.ok(!tableNames.includes(v2Only), `V2-only table ${v2Only} must NOT exist in 26-migration schema`);
  }
});

// ─── 2. Cross-Tenant Authorization (Real Local PG 17.9) ───

test("2. Cross-tenant approval, denial, deletion, and email lookup are strictly blocked on 26-migration DB", async () => {
  await cleanupTestShops();

  const regA = await prisma.registration.create({
    data: {
      shop: SHOP_A,
      email: "buyer@alpha-corp.example",
      firstName: "Alice",
      lastName: "Alpha",
      company: "Alpha Wholesale",
      status: "pending",
      customData: { tax_doc: JSON.stringify({ name: "tax.pdf", url: "storage://b2b-uploads/tenants/a/doc.pdf" }) },
    },
  });

  const mockAdmin = {
    graphql: async () => ({ json: async () => ({ data: {} }) }),
  };

  // Tenant B attempts to approve Tenant A's registration
  await assert.rejects(
    () => approvalMod.approveCustomer(mockAdmin, `db-${regA.id}`, SHOP_B, "token-b"),
    /Registration not found/
  );

  // Tenant B attempts to deny Tenant A's registration
  await assert.rejects(
    () => approvalMod.denyCustomer(mockAdmin, `db-${regA.id}`, SHOP_B),
    /Registration not found/
  );

  // Tenant B attempts to delete Tenant A's registration
  await assert.rejects(
    () => approvalMod.deleteCustomer(mockAdmin, `db-${regA.id}`, "app", SHOP_B),
    /Registration not found/
  );

  // Missing shop context fails closed
  await assert.rejects(
    () => approvalMod.deleteCustomer(mockAdmin, `db-${regA.id}`, "app", ""),
    /Shop context is required/
  );
  await assert.rejects(
    () => approvalMod.denyCustomer(mockAdmin, `db-${regA.id}`, ""),
    /Shop context is required/
  );

  // Cross-tenant notification email lookup returns null
  const crossEmail = await approvalMod.getRegistrationEmail(`db-${regA.id}`, SHOP_B);
  assert.equal(crossEmail, null);
  const crossRecipient = await approvalMod.getCustomerNotificationRecipient(mockAdmin, SHOP_B, `db-${regA.id}`);
  assert.equal(crossRecipient.email, null);

  // Tenant A's row is completely intact and still pending
  const intact = await prisma.registration.findUnique({ where: { id: regA.id } });
  assert.equal(intact?.status, "pending");

  // Tenant A CAN legitimately deny & delete its own registration
  await approvalMod.denyCustomer(mockAdmin, `db-${regA.id}`, SHOP_A);
  const denied = await prisma.registration.findUnique({ where: { id: regA.id } });
  assert.equal(denied?.status, "denied");

  await approvalMod.deleteCustomer(mockAdmin, `db-${regA.id}`, "app", SHOP_A);
  const gone = await prisma.registration.findUnique({ where: { id: regA.id } });
  assert.equal(gone, null);
});

test("3. Safe existing company deletion refuses to delete shared or order-bearing Shopify companies", async () => {
  await cleanupTestShops();
  const regA = await prisma.registration.create({
    data: {
      shop: SHOP_A,
      email: "contact@shared-co.example",
      firstName: "Bob",
      lastName: "Buyer",
      status: "approved",
      customData: { _approvefyShopifyCompanyId: "gid://shopify/Company/999001" },
    },
  });

  const mutationsCalled = [];
  const mockAdmin = {
    graphql: async (query) => {
      if (query.includes("inspectCompanyBeforeDelete")) {
        return {
          json: async () => ({
            data: { company: { id: "gid://shopify/Company/999001", contactCount: 3, ordersCount: { count: 12 } } },
          }),
        };
      }
      if (query.includes("companyDelete")) {
        mutationsCalled.push("companyDelete");
      }
      return { json: async () => ({ data: {} }) };
    },
  };

  await approvalMod.deleteCustomer(mockAdmin, `db-${regA.id}`, "both", SHOP_A);
  assert.equal(mutationsCalled.length, 0, "Shared company with contacts/orders MUST NOT be deleted!");
});

// ─── 3. File Access Security, Private Storage & Legacy Compatibility ───

test("4. Private tenant-scoped uploads AND legacy public URL references both download securely", async () => {
  const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");

  // New upload -> private tenant-scoped storage:// URI
  const uploaded = await supabaseMod.uploadFileToSupabase(validPdf, "reseller-cert.pdf", "application/pdf", {
    shop: SHOP_A,
  });
  assert.equal(uploaded.error, null);
  assert.ok(uploaded.url?.startsWith("storage://b2b-uploads/tenants/"));
  assert.ok(uploaded.storagePath?.startsWith("tenants/"));

  // Authenticated server-side download of new private upload
  const dlNew = await supabaseMod.downloadFileFromStorage(uploaded.url);
  assert.equal(dlNew.ok, true);
  assert.equal(dlNew.contentType, "application/pdf");
  assert.deepEqual(dlNew.buffer, validPdf);

  // Simulate legacy production object under `b2b-uploads/registrations/1770000000-legacy.pdf`
  const legacyDir = path.join(localStorageDir, "b2b-uploads", "registrations");
  fs.mkdirSync(legacyDir, { recursive: true });
  const legacyPdf = Buffer.from("%PDF-1.4\nLegacy Production File\n%%EOF\n", "utf8");
  fs.writeFileSync(path.join(legacyDir, "1770000000-legacy.pdf"), legacyPdf);

  const legacyPublicUrl =
    "https://exampleproject.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1770000000-legacy.pdf";

  // Legacy URL is parsed safely and downloads via server-side storage adapter (even after bucket becomes private!)
  const parsedLegacy = supabaseMod.parseStorageReference(legacyPublicUrl);
  assert.equal(parsedLegacy?.bucket, "b2b-uploads");
  assert.equal(parsedLegacy?.objectPath, "registrations/1770000000-legacy.pdf");
  assert.equal(parsedLegacy?.isLegacyPublicUrl, true);

  const dlLegacy = await supabaseMod.downloadFileFromStorage(legacyPublicUrl);
  assert.equal(dlLegacy.ok, true);
  assert.deepEqual(dlLegacy.buffer, legacyPdf);

  // Tenant ownership matching works for BOTH new storage:// AND legacy public URLs, and rejects cross-tenant!
  const tenantARows = [{ customData: { doc1: uploaded.url, doc2: JSON.stringify({ url: legacyPublicUrl }) } }];
  const tenantBRows = [{ customData: { doc1: "storage://b2b-uploads/tenants/other/registrations/x.pdf" } }];

  assert.equal(securityMod.registrationRowsOwnFileRef(tenantARows, uploaded.url), true);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantARows, legacyPublicUrl), true);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantBRows, uploaded.url), false);
  assert.equal(securityMod.registrationRowsOwnFileRef(tenantBRows, legacyPublicUrl), false);
});

test("5. Unauthorized file access, SSRF URLs, traversal paths, and anon-key fallbacks are blocked", async () => {
  // Path traversal & arbitrary SSRF URLs rejected by parseStorageReference
  assert.equal(supabaseMod.parseStorageReference("storage://b2b-uploads/../secret.pdf"), null);
  assert.equal(supabaseMod.parseStorageReference("http://169.254.169.254/latest/meta-data/"), null);
  assert.equal(supabaseMod.parseStorageReference("http://127.0.0.1:5432/"), null);
  assert.equal(supabaseMod.parseStorageReference("https://evil.example/file.pdf"), null);

  // SSRF URL validator blocks private/loopback/metadata hosts
  for (const bad of [
    "http://127.0.0.1/admin",
    "http://169.254.169.254/latest/meta-data",
    "http://10.0.0.5/internal",
    "http://192.168.1.1/router",
    "http://localhost:3000/secret",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ]) {
    const check = await securityMod.assertSafePublicHttpUrl(bad, { skipDns: true });
    assert.equal(check.ok, false, `Expected SSRF URL to be blocked: ${bad}`);
  }

  // Upload magic-byte validation blocks HTML/JS spoofed as PNG
  const spoofedHtml = Buffer.from("<script>alert(1)</script>", "utf8");
  const badUpload = await supabaseMod.uploadFileToSupabase(spoofedHtml, "evil.png", "image/png", { shop: SHOP_A });
  assert.equal(badUpload.url, null);
  assert.ok(badUpload.error?.includes("Invalid file signature"));

  // Static invariant checks on routes & supabase client
  const customerFileSrc = fs.readFileSync(path.join(ROOT, "app/routes/app.customer-file.$id.tsx"), "utf8");
  assert.ok(customerFileSrc.includes("authenticate.admin(request)"), "app.customer-file.$id must authenticate admin");
  assert.ok(customerFileSrc.includes("shop }"), "app.customer-file.$id must scope DB query by shop");

  const downloadFileSrc = fs.readFileSync(path.join(ROOT, "app/routes/app.download-file.ts"), "utf8");
  assert.ok(downloadFileSrc.includes("authenticate.admin(request)"));
  assert.ok(downloadFileSrc.includes("registrationRowsOwnFileRef"));
  assert.ok(!downloadFileSrc.includes("fetch(fileUrl)"), "app.download-file must never raw-proxy arbitrary URLs");

  const supabaseSrc = fs.readFileSync(path.join(ROOT, "app/lib/supabase.server.ts"), "utf8");
  assert.ok(!supabaseSrc.includes("process.env.SUPABASE_ANON_KEY"), "supabase.server must NEVER fall back to ANON_KEY");
  assert.ok(!supabaseSrc.includes("process.env.SUPABASE_PUBLISHABLE_KEY"), "supabase.server must NEVER fall back to PUBLISHABLE_KEY");
});

// ─── 4. Vercel Cache Security & Storefront Identity Spoofing ───

test("6. vercel.json and api.config.tsx enforce strict private no-store cache isolation and signed App Proxy identity", () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const apiConfigRule = vercelCfg.headers.find((h) => h.source === "/api/config");
  assert.ok(apiConfigRule, "vercel.json must define /api/config headers");
  const cc = apiConfigRule.headers.find((h) => h.key.toLowerCase() === "cache-control")?.value || "";
  assert.ok(cc.includes("private") && cc.includes("no-store"), `/api/config must be private, no-store (got: ${cc})`);
  assert.ok(!cc.includes("public") && !cc.includes("s-maxage"), `/api/config must NOT use public/s-maxage (got: ${cc})`);

  for (const sensitiveSource of [
    "/api/register",
    "/api/check-phone",
    "/app/download-file",
    "/app/customer-file/(.*)",
    "/app/export-customers",
  ]) {
    const rule = vercelCfg.headers.find((h) => h.source === sensitiveSource);
    assert.ok(rule, `vercel.json missing private no-store rule for ${sensitiveSource}`);
    const val = rule.headers.find((h) => h.key.toLowerCase() === "cache-control")?.value || "";
    assert.ok(val.includes("private") && val.includes("no-store"));
  }

  const apiConfigSrc = fs.readFileSync(path.join(ROOT, "app/routes/api.config.tsx"), "utf8");
  assert.ok(apiConfigSrc.includes('url.searchParams.get("logged_in_customer_id")'));
  assert.ok(!apiConfigSrc.includes('url.searchParams.get("customerShopifyId")'));
  assert.ok(!apiConfigSrc.includes('url.searchParams.get("customerEmail")'));
  assert.ok(!apiConfigSrc.includes("public, max-age=0"));

  const apiRegisterSrc = fs.readFileSync(path.join(ROOT, "app/routes/api.register.tsx"), "utf8");
  const apiRegisterCodeOnly = apiRegisterSrc.replace(/\/\/[^\n]*/g, "");
  assert.ok(apiRegisterCodeOnly.includes('searchParams.get("logged_in_customer_id")'));
  assert.ok(!apiRegisterCodeOnly.includes('formData.get("loggedInShopifyCustomerId")'));
});

// ─── 5. Encryption Key Transition & Zero Hardcoded Fallback ───

test("7. Encryption enforces dedicated key, AES-256-GCM new writes, legacy AES-CBC compat, and rotation", () => {
  cryptoMod.clearEncryptionKeyCacheForTesting();
  const legacySecret = "legacy-shopify-api-secret-value-123456";
  const newDedicatedKey = randomBytes(32).toString("hex");

  // 1) Fail closed when no key configured or too short
  assert.throws(() => cryptoMod.encryptSecretV2("secret", "smtp", {}), /Missing encryption key/);
  assert.throws(
    () => cryptoMod.encryptSecretV2("secret", "smtp", { APPROVEFY_ENCRYPTION_KEY: "too-short" }),
    /at least 16 characters/
  );

  // 2) Legacy production AES-256-CBC ciphertext created under SHOPIFY_API_SECRET
  const iv = randomBytes(16);
  const legacyKey = scryptSync(legacySecret, "b2b-smtp-salt", 32);
  const cbcCipher = createCipheriv("aes-256-cbc", legacyKey, iv);
  let cbcHex = cbcCipher.update("merchant-legacy-smtp-pass!", "utf8", "hex");
  cbcHex += cbcCipher.final("hex");
  const legacyCbcStored = `enc:${iv.toString("hex")}:${cbcHex}`;

  // 3) Prior AES-256-GCM ciphertext created under SHOPIFY_API_SECRET (pre-rotation)
  const priorGcmStored = cryptoMod.encryptSecretV2("merchant-prior-gcm-pass!", "smtp", {
    SHOPIFY_API_SECRET: legacySecret,
  });
  assert.ok(priorGcmStored.startsWith("enc:v2:"));

  // 4) After enabling dedicated APPROVEFY_ENCRYPTION_KEY:
  const rotatedEnv = {
    APPROVEFY_ENCRYPTION_KEY: newDedicatedKey,
    SHOPIFY_API_SECRET: legacySecret,
  };
  assert.equal(cryptoMod.decryptSecretCompat(legacyCbcStored, "smtp", rotatedEnv), "merchant-legacy-smtp-pass!");
  assert.equal(cryptoMod.decryptSecretCompat(priorGcmStored, "smtp", rotatedEnv), "merchant-prior-gcm-pass!");

  // 5) New writes use APPROVEFY_ENCRYPTION_KEY (cannot be decrypted with legacy SHOPIFY_API_SECRET alone!)
  const newGcmStored = cryptoMod.encryptSecretV2("merchant-new-rotated-pass!", "smtp", rotatedEnv);
  assert.ok(newGcmStored.startsWith("enc:v2:"));
  assert.equal(cryptoMod.decryptSecretCompat(newGcmStored, "smtp", rotatedEnv), "merchant-new-rotated-pass!");
  assert.equal(
    cryptoMod.decryptSecretCompat(newGcmStored, "smtp", { SHOPIFY_API_SECRET: legacySecret }),
    null
  );

  // 6) GCM tamper detection fails closed
  const tampered = newGcmStored.slice(0, -2) + (newGcmStored.endsWith("00") ? "ff" : "00");
  assert.equal(cryptoMod.decryptSecretCompat(tampered, "smtp", rotatedEnv), null);

  // 7) Zero hardcoded fallback-secret-key anywhere in app/
  const smtpSrc = fs.readFileSync(path.join(ROOT, "app/lib/smtp.server.ts"), "utf8");
  const approvalSrc = fs.readFileSync(path.join(ROOT, "app/models/approval.server.ts"), "utf8");
  const registerSrc = fs.readFileSync(path.join(ROOT, "app/routes/api.register.tsx"), "utf8");
  for (const src of [smtpSrc, approvalSrc, registerSrc]) {
    assert.ok(!src.includes("fallback-secret-key"), "Hardcoded fallback-secret-key must not exist!");
  }
});

// ─── 6. GDPR Compliance Webhooks (Post-Uninstall & Idempotent on 26-Migration DB) ───

test("8. GDPR compliance webhooks verify HMAC, work post-uninstall without Session, and isolate tenants", async () => {
  await cleanupTestShops();

  // Verify raw-body HMAC
  const secret = process.env.SHOPIFY_API_SECRET;
  const rawBody = Buffer.from(JSON.stringify({ shop_domain: SHOP_A }), "utf8");
  const validHmac = createHmac("sha256", secret).update(rawBody).digest("base64");
  assert.equal(gdprMod.verifyShopifyWebhookHmac(rawBody, validHmac, secret), true);
  assert.equal(gdprMod.verifyShopifyWebhookHmac(rawBody, "invalid-hmac", secret), false);

  // Upload a private file for Tenant A and seed Tenant A & Tenant B data (NO Session for Tenant A -> post-uninstall!)
  const pdf = Buffer.from("%PDF-1.7\nGDPR Test\n%%EOF\n", "utf8");
  const up = await supabaseMod.uploadFileToSupabase(pdf, "gdpr.pdf", "application/pdf", { shop: SHOP_A });
  assert.ok(up.url);

  await prisma.appSettings.create({ data: { shop: SHOP_A, merchantPlan: "standard" } });
  await prisma.appSettings.create({ data: { shop: SHOP_B, merchantPlan: "premium" } });
  await prisma.registration.create({
    data: {
      shop: SHOP_A,
      email: "gdpr@alpha.example",
      firstName: "G",
      lastName: "A",
      status: "pending",
      customData: { id_doc: up.url },
    },
  });
  await prisma.registration.create({
    data: {
      shop: SHOP_B,
      email: "keep@beta.example",
      firstName: "K",
      lastName: "B",
      status: "approved",
    },
  });

  // customers/data_request
  const reqRes = await gdprMod.processComplianceWebhook(
    "customers/data_request",
    { shop_domain: SHOP_A, customer: { email: "gdpr@alpha.example" } },
    { db: prisma, deleteFiles: supabaseMod.deleteSupabaseFilesFromCustomData }
  );
  assert.equal(reqRes.matchedRegistrations, 1);

  // shop/redact AFTER uninstall (zero Session rows for SHOP_A!)
  const redactRes = await gdprMod.processComplianceWebhook(
    "shop/redact",
    { shop_domain: SHOP_A },
    { db: prisma, deleteFiles: supabaseMod.deleteSupabaseFilesFromCustomData }
  );
  assert.equal(redactRes.deletedRegistrations, 1);
  assert.equal(redactRes.deletedTables.AppSettings, 1);

  // Storage file deleted
  const dlAfter = await supabaseMod.downloadFileFromStorage(up.url);
  assert.equal(dlAfter.ok, false);
  assert.equal(dlAfter.status, 404);

  // Replay is idempotent no-op
  const replay = await gdprMod.processComplianceWebhook(
    "shop/redact",
    { shop_domain: SHOP_A },
    { db: prisma, deleteFiles: supabaseMod.deleteSupabaseFilesFromCustomData }
  );
  assert.equal(replay.idempotentNoOp, true);

  // Tenant B completely untouched!
  const betaCount = await prisma.registration.count({ where: { shop: SHOP_B } });
  const betaSettings = await prisma.appSettings.findUnique({ where: { shop: SHOP_B } });
  assert.equal(betaCount, 1);
  assert.equal(betaSettings?.merchantPlan, "premium");
});

// ─── 7. CSV Formula Injection, Open Redirect, and Log Sanitization ───

test("9. CSV formula injection, open redirect protection, and sensitive log sanitization", () => {
  // CSV formula neutralization
  assert.equal(securityMod.escapeCsvCellSafe("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(securityMod.escapeCsvCellSafe("+SUM(A1:A2)"), "'+SUM(A1:A2)");
  assert.equal(securityMod.escapeCsvCellSafe("-2+3"), "'-2+3");
  assert.equal(securityMod.escapeCsvCellSafe("@SUM(1+1)"), "'@SUM(1+1)");
  assert.equal(securityMod.escapeCsvCellSafe("Acme Corp"), "Acme Corp");

  // Open redirect guard
  assert.equal(billingClientMod.isAllowedShopifyBillingUrl("https://admin.shopify.com/store/demo/charges/1"), true);
  assert.equal(billingClientMod.isAllowedShopifyBillingUrl("https://demo.myshopify.com/admin/charges/1"), true);
  assert.equal(billingClientMod.isAllowedShopifyBillingUrl("https://evil.example/phish"), false);
  assert.equal(billingClientMod.isAllowedShopifyBillingUrl("http://admin.shopify.com/insecure"), false);
  assert.equal(billingClientMod.isAllowedShopifyBillingUrl("javascript:alert(1)"), false);

  // Log sanitization redacts secrets & connection strings
  const sanitized = securityMod.sanitizeErrorForLog(
    new Error("Failed connect postgresql://user:pass@host/db with Bearer tok123 shpat_abc123 sb_secret_xyz999")
  );
  assert.ok(!sanitized.includes("user:pass"));
  assert.ok(!sanitized.includes("tok123"));
  assert.ok(!sanitized.includes("shpat_abc123"));
  assert.ok(!sanitized.includes("sb_secret_xyz999"));
});

// ─── 8. Existing Merchant Compatibility Regression (26-Migration Schema) ───

test("10. Existing merchant models (Session, AppSettings, FormConfig, SmtpSettings, EmailTemplate, Registration) remain 100% compatible", async () => {
  await cleanupTestShops();

  await prisma.session.create({
    data: {
      id: `offline_${SHOP_A}`,
      shop: SHOP_A,
      state: "ok",
      isOnline: false,
      scope: "read_customers,write_customers,read_companies,write_companies",
      accessToken: "synthetic-local-token-only",
    },
  });
  await prisma.appSettings.create({
    data: {
      shop: SHOP_A,
      merchantPlan: "standard",
      shopCountryCode: "US",
      formTranslations: { en: { submit: "Apply" }, fr: { submit: "Postuler" } },
      customerApprovalSettings: { approvalMode: "manual", approvedTags: ["b2b-approved"] },
    },
  });
  await prisma.formConfig.create({
    data: {
      shop: SHOP_A,
      name: "Default Wholesale Form",
      formType: "wholesale",
      isDefault: true,
      enabled: true,
      fields: [{ id: "company", label: "Company", type: "text", required: true }],
      customerTags: ["wholesale-lead"],
    },
  });
  const encryptedSmtp = cryptoMod.encryptSecretV2("synthetic-smtp-password", "smtp");
  await prisma.smtpSettings.create({
    data: {
      shop: SHOP_A,
      host: "smtp.example.invalid",
      port: 587,
      secure: false,
      user: "mailer@example.invalid",
      passwordEncrypted: encryptedSmtp,
      fromEmail: "noreply@example.invalid",
    },
  });
  await prisma.emailTemplate.create({
    data: {
      shop: SHOP_A,
      slug: "approval",
      name: "Approval Email",
      subject: "Approved!",
      bodyHtml: "<p>Welcome</p>",
    },
  });

  const [sess, settings, form, smtp, tpl] = await Promise.all([
    prisma.session.findUnique({ where: { id: `offline_${SHOP_A}` } }),
    prisma.appSettings.findUnique({ where: { shop: SHOP_A } }),
    prisma.formConfig.findFirst({ where: { shop: SHOP_A, isDefault: true } }),
    prisma.smtpSettings.findUnique({ where: { shop: SHOP_A } }),
    prisma.emailTemplate.findFirst({ where: { shop: SHOP_A, slug: "approval" } }),
  ]);

  assert.equal(sess?.shop, SHOP_A);
  assert.equal(settings?.merchantPlan, "standard");
  assert.equal(settings?.shopCountryCode, "US");
  assert.equal(form?.name, "Default Wholesale Form");
  assert.equal(cryptoMod.decryptSecretCompat(smtp?.passwordEncrypted, "smtp"), "synthetic-smtp-password");
  assert.equal(tpl?.slug, "approval");

  // Confirm shopify.app.toml has ZERO new scopes and ZERO Strict B2B activation
  const toml = fs.readFileSync(path.join(ROOT, "shopify.app.toml"), "utf8");
  assert.ok(!toml.includes("write_validations"), "Hotfix must NOT add write_validations scope");
  assert.ok(!toml.includes("strict_b2b"), "Hotfix must NOT activate Strict B2B");
});
