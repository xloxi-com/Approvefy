import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");
const securityMod = await loadTsModule("app/lib/security.server.ts");
const storageMod = await loadTsModule("app/lib/supabase.server.ts", {
  keepServerModules: ["security.server"],
});
const billingRedirectMod = await loadTsModule("app/lib/open-billing-confirmation.client.ts");
const gdprMod = await loadTsModule("app/lib/gdpr-compliance.server.ts", {
  keepServerModules: [
    "security.server",
    "gdpr-data-request.server",
    "crypto.server",
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});
const approvalMod = await loadTsModule("app/models/approval.server.ts", {
  keepServerModules: ["crypto.server", "security.server"],
});

function readAppFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

function makeFakePngBuffer(extraBytes = 16) {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([header, Buffer.alloc(extraBytes, 0x41)]);
}

function makeFakeJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
}

function makeFakePdfBuffer() {
  return Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n", "utf8");
}

describe("Phase 03B — 1. Encryption Security (AES-256-GCM + Fail-Closed + Legacy CBC Compat)", () => {
  test("encrypts with versioned AES-256-GCM using unique random nonces and domain separation", () => {
    const prevKey = process.env.APPROVEFY_ENCRYPTION_KEY;
    const prevShopifySecret = process.env.SHOPIFY_API_SECRET;
    try {
      process.env.APPROVEFY_ENCRYPTION_KEY = "test-strong-encryption-key-phase03b-0123456789";
      delete process.env.SHOPIFY_API_SECRET;

      const c1 = cryptoMod.encryptSecretV2("super-secret-smtp-pass", "smtp");
      const c2 = cryptoMod.encryptSecretV2("super-secret-smtp-pass", "smtp");
      assert.ok(c1.startsWith("enc:v2:"), "ciphertext must use enc:v2 prefix");
      assert.notEqual(c1, c2, "unique random nonces must produce distinct ciphertexts");
      assert.equal(cryptoMod.decryptSecretCompat(c1, "smtp"), "super-secret-smtp-pass");

      // Domain separation: decrypting smtp ciphertext under registration-pwd must fail closed (return null)
      assert.equal(cryptoMod.decryptSecretCompat(c1, "registration-pwd"), null);
    } finally {
      if (prevKey === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevKey;
      if (prevShopifySecret === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = prevShopifySecret;
    }
  });

  test("rejects 1-bit ciphertext and auth-tag tampering (returns null)", () => {
    const prevKey = process.env.APPROVEFY_ENCRYPTION_KEY;
    try {
      process.env.APPROVEFY_ENCRYPTION_KEY = "test-strong-encryption-key-phase03b-tamper";
      const enc = cryptoMod.encryptSecretV2("sensitive-credential", "smtp");
      const parts = enc.split(":");
      assert.equal(parts.length, 5);

      // Flip a nibble in ciphertext
      const flippedCt = (parts[4][0] === "a" ? "b" : "a") + parts[4].slice(1);
      const tamperedCt = [parts[0], parts[1], parts[2], parts[3], flippedCt].join(":");
      assert.equal(cryptoMod.decryptSecretCompat(tamperedCt, "smtp"), null);

      // Flip a nibble in auth tag
      const flippedTag = (parts[3][0] === "0" ? "1" : "0") + parts[3].slice(1);
      const tamperedTag = [parts[0], parts[1], parts[2], flippedTag, parts[4]].join(":");
      assert.equal(cryptoMod.decryptSecretCompat(tamperedTag, "smtp"), null);

      // Reject malformed enc:v2 format
      assert.equal(cryptoMod.decryptSecretCompat("enc:v2:bad", "smtp"), null);
    } finally {
      if (prevKey === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevKey;
    }
  });

  test("fails closed when encryption key is missing or too short (no fallback-secret-key)", () => {
    const prevKey = process.env.APPROVEFY_ENCRYPTION_KEY;
    const prevShopifySecret = process.env.SHOPIFY_API_SECRET;
    try {
      delete process.env.APPROVEFY_ENCRYPTION_KEY;
      delete process.env.SHOPIFY_API_SECRET;
      assert.throws(() => cryptoMod.encryptSecretV2("secret", "smtp"), /APPROVEFY_ENCRYPTION_KEY/);

      process.env.APPROVEFY_ENCRYPTION_KEY = "short";
      assert.throws(() => cryptoMod.encryptSecretV2("secret", "smtp"), /APPROVEFY_ENCRYPTION_KEY/);

      // Source files must never contain hardcoded fallback-secret-key
      assert.equal(readAppFile("app/lib/smtp.server.ts").includes("fallback-secret-key"), false);
      assert.equal(readAppFile("app/routes/api.register.tsx").includes("fallback-secret-key"), false);
      assert.equal(readAppFile("app/models/approval.server.ts").includes("fallback-secret-key"), false);
    } finally {
      if (prevKey === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevKey;
      if (prevShopifySecret === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = prevShopifySecret;
    }
  });

  test("preserves backward-compatible decryption of legacy enc:<iv>:<ct> AES-256-CBC values", () => {
    const prevKey = process.env.APPROVEFY_ENCRYPTION_KEY;
    const prevShopifySecret = process.env.SHOPIFY_API_SECRET;
    try {
      const legacySecret = "legacy-shopify-secret-for-compat-test-123456";
      process.env.APPROVEFY_ENCRYPTION_KEY = "new-dedicated-encryption-key-phase03b-999999";
      process.env.SHOPIFY_API_SECRET = legacySecret;

      const legacyKey = crypto.scryptSync(legacySecret, "b2b-smtp-salt", 32);
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv("aes-256-cbc", legacyKey, iv);
      let ct = cipher.update("legacy-smtp-password", "utf8", "hex");
      ct += cipher.final("hex");
      const legacyCiphertext = `enc:${iv.toString("hex")}:${ct}`;

      assert.equal(cryptoMod.decryptSecretCompat(legacyCiphertext, "smtp"), "legacy-smtp-password");
    } finally {
      if (prevKey === undefined) delete process.env.APPROVEFY_ENCRYPTION_KEY;
      else process.env.APPROVEFY_ENCRYPTION_KEY = prevKey;
      if (prevShopifySecret === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = prevShopifySecret;
    }
  });
});

describe("Phase 03B — 2. Private Storage Application Adapter, Upload Validation & Cross-Tenant File Guards", () => {
  test("rejects spoofed MIME types, oversized decoded buffers, and path traversal", () => {
    const fakeHtml = Buffer.from("<script>alert(1)</script>", "utf8");
    assert.equal(securityMod.validateUploadedFileBuffer(fakeHtml, "image/png").ok, false);
    assert.equal(securityMod.validateUploadedFileBuffer(makeFakePngBuffer(), "application/pdf").ok, false);

    assert.equal(securityMod.validateUploadedFileBuffer(makeFakePngBuffer(), "image/png").ok, true);
    assert.equal(securityMod.validateUploadedFileBuffer(makeFakeJpegBuffer(), "image/jpeg").ok, true);
    assert.equal(securityMod.validateUploadedFileBuffer(makeFakePdfBuffer(), "application/pdf").ok, true);

    const oversized = Buffer.concat([makeFakePngBuffer(0), Buffer.alloc(25 * 1024 * 1024 + 10)]);
    assert.equal(securityMod.validateUploadedFileBuffer(oversized, "image/png").ok, false);

    assert.equal(securityMod.isSafeRelativeStoragePath("../secrets.txt"), false);
    assert.equal(securityMod.isSafeRelativeStoragePath("tenants/abc/../../etc/passwd"), false);
    assert.equal(securityMod.isSafeRelativeStoragePath("/absolute/path.png"), false);
    assert.equal(securityMod.isSafeRelativeStoragePath("tenants/a1b2/registrations/file.png"), true);
  });

  test("isolated local private Storage adapter stores tenant-scoped files, enforces ownership, and cleans up on delete", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-storage-test-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    const prevBucket = process.env.SUPABASE_UPLOAD_BUCKET;
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpDir;
      process.env.SUPABASE_UPLOAD_BUCKET = "b2b-uploads";
      const png = makeFakePngBuffer(64);
      const uploaded = await storageMod.uploadFileToSupabase(png, "license.png", "image/png", {
        shop: "merchant-alpha.myshopify.com",
        bucket: "b2b-uploads",
      });
      assert.ok(uploaded.url && uploaded.url.startsWith("storage://b2b-uploads/tenants/"));

      const parsed = storageMod.parseStorageReference(uploaded.url);
      assert.ok(parsed);
      assert.equal(parsed.bucket, "b2b-uploads");

      const dl = await storageMod.downloadFileFromStorage(uploaded.url);
      assert.equal(dl.ok, true);
      assert.equal(Buffer.compare(dl.buffer, png), 0);

      // Tenant ownership verification (blocks cross-tenant & SSRF URLs)
      const alphaRows = [{ customData: { tax_doc: { url: uploaded.url } } }];
      const betaRows = [{ customData: { tax_doc: { url: "storage://b2b-uploads/tenants/other/registrations/other.png" } } }];
      assert.equal(securityMod.registrationRowsOwnFileRef(alphaRows, uploaded.url), true);
      assert.equal(securityMod.registrationRowsOwnFileRef(betaRows, uploaded.url), false);
      assert.equal(
        securityMod.registrationRowsOwnFileRef(alphaRows, "https://169.254.169.254/latest/meta-data/"),
        false,
      );

      // Legacy public Supabase URL still parsed cleanly for backward compatibility
      const legacyUrl = "https://example.supabase.co/storage/v1/object/public/b2b-uploads/registrations/1700-abc.png";
      assert.deepEqual(storageMod.parseStorageReference(legacyUrl), {
        bucket: "b2b-uploads",
        objectPath: "registrations/1700-abc.png",
        isLegacyPublicUrl: true,
      });

      // Deletion removes object cleanly (works for both nested object and JSON string customData)
      await storageMod.deleteSupabaseFilesFromCustomData(
        { tax_doc: { url: uploaded.url } },
        { shop: "merchant-alpha.myshopify.com" },
      );
      const dlAfter = await storageMod.downloadFileFromStorage(uploaded.url);
      assert.equal(dlAfter.ok, false);
      assert.equal(dlAfter.status, 404);
    } finally {
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      if (prevBucket === undefined) delete process.env.SUPABASE_UPLOAD_BUCKET;
      else process.env.SUPABASE_UPLOAD_BUCKET = prevBucket;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("unauthorized file access & cross-tenant file endpoints enforce admin auth, ownership, and no-store headers", () => {
    const custFileSrc = readAppFile("app/routes/app.customer-file.$id.tsx");
    assert.match(custFileSrc, /authenticate\.admin\(request\)/);
    assert.match(custFileSrc, /\{\s*id:\s*registrationId as string,\s*shop\s*\}/);
    assert.match(custFileSrc, /\{\s*customerId:\s*id,\s*shop\s*\}/);
    assert.match(custFileSrc, /"Cache-Control":\s*"private, no-store(?:, max-age=0)?"/);
    assert.match(custFileSrc, /"X-Content-Type-Options":\s*"nosniff"/);

    const downloadFileSrc = readAppFile("app/routes/app.download-file.ts");
    assert.match(downloadFileSrc, /authenticate\.admin\(request\)/);
    assert.match(downloadFileSrc, /registrationRowsOwnFileRef/);
    assert.match(downloadFileSrc, /downloadFileFromStorage/);
    assert.match(downloadFileSrc, /"Cache-Control":\s*"private, no-store(?:, max-age=0)?"/);
    assert.match(downloadFileSrc, /"X-Content-Type-Options":\s*"nosniff"/);
    assert.equal(/\bfetch\(\s*fileUrl\b/.test(downloadFileSrc), false);
  });
});

describe("Phase 03B — 3. Cross-Tenant Authorization, Safe Company Lifecycle, Storefront Identity & Cache Isolation", () => {
  test("approval mutations require verified shop ownership and safe company deletion blocks shared/active companies", async () => {
    const approvalSrc = readAppFile("app/models/approval.server.ts");
    assert.match(approvalSrc, /export async function approveCustomer[\s\S]*?if \(!normalizedShop\)/);
    assert.match(approvalSrc, /export async function denyCustomer[\s\S]*?shop: string/);
    assert.match(approvalSrc, /export async function deleteCustomer[\s\S]*?shop: string/);
    assert.match(approvalSrc, /export async function getCustomerNotificationRecipient[\s\S]*?shop: string/);
    assert.match(approvalSrc, /extractFormTypeFromCustomData\(reg\.customData\) === "company"\) return false/);

    // Verify deleteCustomer body does NOT call resolveCompanyIdsFromShopifyCustomer blindly
    const deleteFnBody = approvalSrc.slice(approvalSrc.indexOf("export async function deleteCustomer("));
    assert.equal(/await\s+resolveCompanyIdsFromShopifyCustomer\(/.test(deleteFnBody), false);
    assert.match(deleteFnBody, /isShopifyCompanySafeToDelete\(/);

    // Runtime unit test of isShopifyCompanySafeToDelete
    const makeMockAdmin = (companyData, throwErr = false) => ({
      graphql: async () => {
        if (throwErr) throw new Error("network error");
        return { json: async () => ({ data: { company: companyData } }) };
      },
    });

    // Shared company (2 contacts) => BLOCKED
    assert.equal(
      (
        await approvalMod.isShopifyCompanySafeToDelete(
          makeMockAdmin({ id: "gid://shopify/Company/1", contactCount: 2, orderCount: 0 }),
          "gid://shopify/Company/1",
        )
      ).safe,
      false,
    );
    // Company with existing orders => BLOCKED
    assert.equal(
      (
        await approvalMod.isShopifyCompanySafeToDelete(
          makeMockAdmin({ id: "gid://shopify/Company/2", contactCount: 1, orderCount: 3 }),
          "gid://shopify/Company/2",
        )
      ).safe,
      false,
    );
    // GraphQL failure => FAIL CLOSED (BLOCKED)
    assert.equal(
      (await approvalMod.isShopifyCompanySafeToDelete(makeMockAdmin(null, true), "gid://shopify/Company/3")).safe,
      false,
    );
    // Non-shared company with <= 1 contact and 0 orders => ALLOWED
    assert.equal(
      (
        await approvalMod.isShopifyCompanySafeToDelete(
          makeMockAdmin({ id: "gid://shopify/Company/4", contactCount: 1, orderCount: 0 }),
          "gid://shopify/Company/4",
        )
      ).safe,
      true,
    );
  });

  test("company approval enforces ordering permission before marking registration approved", () => {
    const companySrc = readAppFile("app/lib/shopify-company.server.ts");
    assert.match(companySrc, /executeVerifiedCompanyApproval\(/);

    const engineSrc = readAppFile("app/lib/b2b-approval-engine.server.ts");
    const roleIdx = engineSrc.indexOf("selectExplicitOrderingRole(");
    const verifyIdx = engineSrc.indexOf("fetchCompanyContactVerificationSnapshot(");
    const approveUpdateIdx = engineSrc.indexOf('status: "approved"');
    assert.ok(roleIdx > 0 && verifyIdx > 0 && approveUpdateIdx > 0);
    assert.ok(roleIdx < approveUpdateIdx, "ordering role MUST be assigned BEFORE marking approved");
    assert.ok(verifyIdx < approveUpdateIdx, "ordering role MUST be independently verified BEFORE marking approved");
    assert.match(engineSrc, /advanceFencedApprovalOperation\(/);
  });

  test("storefront api.config, api.register & api.check-phone enforce signed identity, anti-overwrite, rate limit & private cache", () => {
    const configSrc = readAppFile("app/routes/api.config.tsx");
    assert.match(configSrc, /url\.searchParams\.get\("logged_in_customer_id"\)/);
    assert.equal(configSrc.includes('url.searchParams.get("customerShopifyId")'), false);
    assert.equal(configSrc.includes('url.searchParams.get("customerEmail")'), false);
    assert.match(configSrc, /"Cache-Control":\s*"private, no-cache, no-store, must-revalidate"/);
    assert.match(configSrc, /Vary:\s*"Origin, Cookie(?:, Authorization)?"/);
    assert.equal(configSrc.includes('"Access-Control-Allow-Origin": "*"'), false);
    assert.match(configSrc, /buildConfigEtag\(\s*shop,\s*effectiveLocale/);

    const regSrc = readAppFile("app/routes/api.register.tsx");
    assert.match(regSrc, /proxyUrl\.searchParams\.get\("logged_in_customer_id"\)/);
    assert.equal(regSrc.includes('formData.get("loggedInShopifyCustomerId")'), false);
    assert.match(regSrc, /const ownerForWrite = verifiedShopifyOwnerGid;/);
    assert.match(regSrc, /if \(!registration && ownerForWrite\)/);
    assert.match(regSrc, /if \(!registration && ownerForWrite && existingRows\.length > 0\)/);
    // Phase 13B: durable shop/email rate limits (no forgeable client IP dimension).
    assert.match(regSrc, /checkRegisterShopRateLimit/);
    assert.match(regSrc, /checkRegisterEmailRateLimit/);
    assert.match(regSrc, /parseRegistrationFormData/);
    // Storefront submits through the same-origin App Proxy path; no cross-origin reads of responses.
    assert.equal(regSrc.includes("Access-Control-Allow-Origin"), false);

    const phoneSrc = readAppFile("app/routes/api.check-phone.tsx");
    assert.match(phoneSrc, /checkPhoneRateLimits/);
    assert.match(phoneSrc, /"Cache-Control":\s*"private, no-cache, no-store, must-revalidate"/);
    assert.equal(phoneSrc.includes('"Access-Control-Allow-Origin": "*"'), false);
  });
});

describe("Phase 03B — 4. GDPR Compliance Webhooks (HMAC, Tenant Scoping, Post-Uninstall & Idempotency)", () => {
  test("verifies raw-body HMAC-SHA256 and rejects missing or tampered signatures", () => {
    const secret = "test-webhook-hmac-secret-12345";
    const body = JSON.stringify({ shop_domain: "merchant-alpha.myshopify.com", customer: { id: 101 } });
    const validHmac = crypto.createHmac("sha256", secret).update(body, "utf8").digest("base64");

    assert.equal(gdprMod.verifyShopifyWebhookHmac(body, validHmac, secret), true);
    assert.equal(gdprMod.verifyShopifyWebhookHmac(body + " ", validHmac, secret), false);
    assert.equal(gdprMod.verifyShopifyWebhookHmac(body, "invalid-hmac", secret), false);
    assert.equal(gdprMod.verifyShopifyWebhookHmac(body, null, secret), false);
    assert.equal(gdprMod.verifyShopifyWebhookHmac(body, validHmac, ""), false);
  });

  test("processes customers/data_request, customers/redact, and shop/redact idempotently without a Session and with strict tenant isolation", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-gdpr-test-"));
    const prevLocalDir = process.env.APPROVEFY_LOCAL_STORAGE_DIR;
    try {
      process.env.APPROVEFY_LOCAL_STORAGE_DIR = tmpDir;
      const alphaFile = await storageMod.uploadFileToSupabase(makeFakePngBuffer(32), "id.png", "image/png", {
        shop: "merchant-alpha.myshopify.com",
      });
      const betaFile = await storageMod.uploadFileToSupabase(makeFakePngBuffer(32), "id.png", "image/png", {
        shop: "merchant-beta.myshopify.com",
      });

      let registrations = [
        {
          id: "reg-a1",
          shop: "merchant-alpha.myshopify.com",
          customerId: "gid://shopify/Customer/9001",
          email: "shared-buyer@synthetic.test",
          customData: { doc: { url: alphaFile.url } },
        },
        {
          id: "reg-b1",
          shop: "merchant-beta.myshopify.com",
          customerId: "gid://shopify/Customer/9001",
          email: "shared-buyer@synthetic.test",
          customData: { doc: { url: betaFile.url } },
        },
      ];
      const settingsDeletedShops = [];

      const filterRegs = (where) =>
        registrations.filter((r) => {
          if (where.shop && r.shop !== where.shop) return false;
          if (!where.OR) return true;
          return where.OR.some(
            (c) =>
              (c.customerId && r.customerId === c.customerId) ||
              (c.email?.equals && r.email.toLowerCase() === c.email.equals.toLowerCase()),
          );
        });

      const mockDb = {
        $transaction: async (ops) => (typeof ops === "function" ? ops(mockDb) : Promise.all(ops)),
        registration: {
          count: async ({ where }) => filterRegs(where).length,
          findMany: async ({ where }) => filterRegs(where),
          deleteMany: async ({ where }) => {
            const before = registrations.length;
            registrations = registrations.filter((r) => {
              if (where.shop && r.shop !== where.shop) return true;
              if (where.id?.in && !where.id.in.includes(r.id)) return true;
              return false;
            });
            return { count: before - registrations.length };
          },
        },
        appSettings: {
          deleteMany: async ({ where }) => {
            settingsDeletedShops.push(where.shop);
            return { count: 1 };
          },
        },
        formConfig: { deleteMany: async () => ({ count: 1 }) },
        emailTemplate: { deleteMany: async () => ({ count: 1 }) },
        smtpSettings: { deleteMany: async () => ({ count: 0 }) },
        b2BSettings: { deleteMany: async () => ({ count: 0 }) },
        session: { deleteMany: async () => ({ count: 0 }) },
      };

      const deps = {
        db: mockDb,
        deleteFiles: async (customData, opts) => {
          await storageMod.deleteSupabaseFilesFromCustomData(customData, opts);
        },
      };

      // 1. customers/data_request
      const dataReq = await gdprMod.processComplianceWebhook(
        "customers/data_request",
        { shop_domain: "merchant-alpha.myshopify.com", customer: { id: 9001, email: "shared-buyer@synthetic.test" } },
        deps,
      );
      assert.equal(dataReq.matchedRegistrations, 1);

      // 2. customers/redact for Alpha ONLY — Beta's same-email/same-id row and file MUST remain untouched
      const redact1 = await gdprMod.processComplianceWebhook(
        "customers/redact",
        { shop_domain: "merchant-alpha.myshopify.com", customer: { id: 9001, email: "shared-buyer@synthetic.test" } },
        deps,
      );
      assert.equal(redact1.deletedRegistrations, 1);
      assert.equal(registrations.length, 1);
      assert.equal(registrations[0].shop, "merchant-beta.myshopify.com");
      assert.equal((await storageMod.downloadFileFromStorage(alphaFile.url)).ok, false);
      assert.equal((await storageMod.downloadFileFromStorage(betaFile.url)).ok, true);

      // 3. Idempotent re-delivery of customers/redact
      const redact2 = await gdprMod.processComplianceWebhook(
        "customers/redact",
        { shop_domain: "merchant-alpha.myshopify.com", customer: { id: 9001, email: "shared-buyer@synthetic.test" } },
        deps,
      );
      assert.equal(redact2.deletedRegistrations, 0);
      assert.equal(redact2.idempotentNoOp, true);

      // 4. shop/redact for Beta cleans up Beta cleanly & is idempotent
      const shopRedact1 = await gdprMod.processComplianceWebhook(
        "shop/redact",
        { shop_domain: "merchant-beta.myshopify.com" },
        deps,
      );
      assert.equal(shopRedact1.deletedRegistrations, 1);
      assert.equal(registrations.length, 0);
      assert.ok(settingsDeletedShops.includes("merchant-beta.myshopify.com"));
      assert.equal((await storageMod.downloadFileFromStorage(betaFile.url)).ok, false);

      const shopRedact2 = await gdprMod.processComplianceWebhook(
        "shop/redact",
        { shop_domain: "merchant-beta.myshopify.com" },
        deps,
      );
      assert.equal(shopRedact2.deletedRegistrations, 0);
    } finally {
      if (prevLocalDir === undefined) delete process.env.APPROVEFY_LOCAL_STORAGE_DIR;
      else process.env.APPROVEFY_LOCAL_STORAGE_DIR = prevLocalDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Phase 03B — 5. Additional Security Hardening (CSV, SSRF, Email HTML, Open Redirect, Rate Limit)", () => {
  test("neutralizes CSV formula injection payloads", () => {
    assert.equal(securityMod.escapeCsvCellSafe("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(securityMod.escapeCsvCellSafe("=1+1,evil"), `"'=1+1,evil"`);
    assert.equal(securityMod.escapeCsvCellSafe("+1+1"), "'+1+1");
    assert.equal(securityMod.escapeCsvCellSafe("-2+3"), "'-2+3");
    assert.equal(securityMod.escapeCsvCellSafe("@SUM(A1:A2)"), "'@SUM(A1:A2)");
    assert.equal(securityMod.escapeCsvCellSafe("Acme Wholesale"), "Acme Wholesale");
  });

  test("blocks private/metadata SSRF URLs and unsafe email HTML attribute URLs", async () => {
    for (const bad of [
      "http://127.0.0.1/admin",
      "http://localhost:55433/",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/internal",
      "http://192.168.1.1/router",
      "http://[::1]/secret",
      "file:///etc/passwd",
      "ftp://example.com/logo.png",
    ]) {
      const res = await securityMod.assertSafePublicHttpUrl(bad);
      assert.equal(res.ok, false, `Expected SSRF block for ${bad}`);
    }

    assert.equal(securityMod.sanitizeEmailAttributeUrl("javascript:alert(1)"), null);
    assert.equal(securityMod.sanitizeEmailAttributeUrl('https://evil.test/" onclick="alert(1)'), null);
    assert.equal(
      securityMod.sanitizeEmailAttributeUrl("https://cdn.shopify.com/logo.png?a=1&b=2"),
      "https://cdn.shopify.com/logo.png?a=1&b=2",
    );
  });

  test("blocks non-Shopify billing confirmation URLs (open redirect hardening)", () => {
    assert.equal(billingRedirectMod.isAllowedShopifyBillingUrl("https://admin.shopify.com/store/alpha/charges/123"), true);
    assert.equal(billingRedirectMod.isAllowedShopifyBillingUrl("https://alpha.myshopify.com/admin/charges/123"), true);
    assert.equal(billingRedirectMod.isAllowedShopifyBillingUrl("https://evil.example/phish"), false);
    assert.equal(billingRedirectMod.isAllowedShopifyBillingUrl("javascript:alert(1)"), false);
    assert.equal(billingRedirectMod.isAllowedShopifyBillingUrl("http://alpha.myshopify.com/admin/charges/123"), false);
  });

  test("enforces sliding-window rate limits and outbound email disable flag", () => {
    securityMod.clearRateLimitStoreForTesting();
    const key = "unit-test:shop:1.2.3.4";
    assert.equal(securityMod.checkRateLimit(key, 2, 60_000).allowed, true);
    assert.equal(securityMod.checkRateLimit(key, 2, 60_000).allowed, true);
    const blocked = securityMod.checkRateLimit(key, 2, 60_000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    const prevFlag = process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL;
    try {
      process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = "1";
      assert.equal(securityMod.isOutboundEmailDisabled(), true);
    } finally {
      if (prevFlag === undefined) delete process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL;
      else process.env.APPROVEFY_DISABLE_OUTBOUND_EMAIL = prevFlag;
    }
  });
});

describe("Phase 03B — 6. Production Destination Rejection & Live Isolated Staging Verification", () => {
  test("fail-closed staging guard rejects production PostgreSQL, Supabase Storage, and Shopify stores", () => {
    const guard = require(path.join(repoRoot, "scripts", "dev-safety-guard.cjs"));
    const blocked = guard.evaluateDevSafety({
      env: {
        APPROVEFY_DEV_ENV: "local",
        DATABASE_URL: "postgresql://postgres:secret@db.yxduprodprojectkx.supabase.co:5432/postgres",
        DIRECT_URL: "postgresql://postgres:secret@db.yxduprodprojectkx.supabase.co:5432/postgres",
        SUPABASE_URL: "https://yxduprodprojectkx.supabase.co",
        SHOPIFY_APP_URL: "https://approvefy-prod.vercel.app",
      },
      mode: "db-migrate",
      repoRoot,
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.errors.length >= 2);
  });

  test("isolated local staging PostgreSQL 17.9 enforces two-tenant isolation with zero production PII", async (t) => {
    const stagingMod = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
    const guard = require(path.join(repoRoot, "scripts", "dev-safety-guard.cjs"));

    // Prove staging DATABASE_URL passes fail-closed dev-safety-guard
    const safety = guard.evaluateDevSafety({
      env: {
        APPROVEFY_DEV_ENV: "local",
        DATABASE_URL: stagingMod.STAGING_DB_URL,
        DIRECT_URL: stagingMod.STAGING_DB_URL,
        SHADOW_DATABASE_URL: stagingMod.SHADOW_DB_URL,
        SUPABASE_URL: "http://127.0.0.1:54321",
      },
      mode: "db-migrate",
      repoRoot,
    });
    assert.equal(safety.ok, true, `staging env failed safety guard: ${safety.errors.join("; ")}`);

    const { PrismaClient } = require("@prisma/client");
    const stagingPrisma = new PrismaClient({
      datasources: { db: { url: stagingMod.STAGING_DB_URL } },
    });
    try {
      await stagingPrisma.$queryRaw`SELECT 1`;
    } catch {
      await stagingPrisma.$disconnect();
      t.skip("Local staging PostgreSQL 17.9 server is not currently running");
      return;
    }

    try {
      const [alphaRegs, betaRegs, sessionsCount, smtpCount] = await Promise.all([
        stagingPrisma.registration.findMany({ where: { shop: "merchant-alpha.myshopify.com" } }),
        stagingPrisma.registration.findMany({ where: { shop: "merchant-beta.myshopify.com" } }),
        stagingPrisma.session.count({
          where: { shop: { notIn: ["test-kqnmlfaz.myshopify.com"] } },
        }),
        stagingPrisma.smtpSettings.count(),
      ]);

      assert.ok(alphaRegs.length >= 1, "Alpha synthetic tenant must exist in staging");
      assert.ok(betaRegs.length >= 1, "Beta synthetic tenant must exist in staging");
      assert.equal(sessionsCount, 0, "Staging must contain 0 production Shopify sessions");
      assert.equal(smtpCount, 0, "Staging must contain 0 production SMTP credentials");

      // Cross-tenant read negative test: Beta looking up Alpha's registration ID MUST return null
      const alphaId = alphaRegs[0].id;
      const crossRead = await stagingPrisma.registration.findFirst({
        where: { id: alphaId, shop: "merchant-beta.myshopify.com" },
      });
      assert.equal(crossRead, null, "Cross-tenant read by registration ID must return null");

      // Cross-tenant mutation negative test: Beta attempting updateMany on Alpha's ID MUST affect 0 rows
      const crossWrite = await stagingPrisma.registration.updateMany({
        where: { id: alphaId, shop: "merchant-beta.myshopify.com" },
        data: { status: "denied" },
      });
      assert.equal(crossWrite.count, 0, "Cross-tenant updateMany must affect 0 rows");

      // Verify Alpha's row is completely unchanged
      const alphaAfter = await stagingPrisma.registration.findFirst({
        where: { id: alphaId, shop: "merchant-alpha.myshopify.com" },
      });
      assert.equal(alphaAfter?.status, alphaRegs[0].status);
    } finally {
      await stagingPrisma.$disconnect();
    }
  });
});
