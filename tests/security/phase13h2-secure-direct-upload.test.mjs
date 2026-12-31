/**
 * Phase 13H.2 — Secure direct document upload (isolated staging + local Storage).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createCreateRequire();
function createCreateRequire() {
  return createRequire(import.meta.url);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staging = require(path.join(root, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

process.env.APPROVEFY_DEV_ENV = "local";
process.env.NODE_ENV = "development";
process.env.APPROVEFY_DIRECT_UPLOAD = "1";
process.env.APPROVEFY_LOCAL_STORAGE_DIR = staging.STORAGE_DIR;
process.env.APPROVEFY_DURABLE_RATE_LIMIT = "1";
process.env.APPROVEFY_RATE_LIMIT_PEPPER = "local-test-rate-limit-pepper-0123456789abcdef";
process.env.APPROVEFY_ENCRYPTION_KEY = "local-staging-phase03c-nonprod-key-0123456789";
process.env.DATABASE_URL = staging.STAGING_DB_URL;
process.env.DIRECT_URL = staging.STAGING_DB_URL;
process.env.SUPABASE_URL = "http://127.0.0.1:54321";
process.env.SUPABASE_SERVICE_ROLE_KEY = "local-staging-disabled";

// Keep security + durable RL; stub db/supabase (tests inject Prisma + local Storage).
const upload = await loadTsModule("app/lib/upload-intent.server.ts", {
  keepServerModules: ["security.server", "rate-limit-durable.server"],
});
const durable = await loadTsModule("app/lib/rate-limit-durable.server.ts");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function makePdf(sizeBytes) {
  const header = Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  if (sizeBytes <= header.length) return header.subarray(0, sizeBytes);
  return Buffer.concat([header, Buffer.alloc(sizeBytes - header.length, 0x20)]);
}

test("RegistrationUploadIntent model + migration are additive with RLS revoke", () => {
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /model RegistrationUploadIntent/);
  assert.match(schema, /attemptKeyHash/);
  assert.match(schema, /tokenValidUntil/);
  assert.match(schema, /cleanupEligibleAt/);
  assert.doesNotMatch(
    schema.slice(schema.indexOf("model RegistrationUploadIntent")),
    /onDelete:\s*Cascade/,
  );
  const sql = read(
    "prisma/migrations/20261206220000_phase13h2_registration_upload_intent/migration.sql",
  );
  assert.match(sql, /CREATE TABLE "RegistrationUploadIntent"/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE "RegistrationUploadIntent" FROM PUBLIC/);
  assert.doesNotMatch(sql, /\bDROP\b/i);
});

test("direct upload feature flag is off by default", () => {
  const prev = process.env.APPROVEFY_DIRECT_UPLOAD;
  delete process.env.APPROVEFY_DIRECT_UPLOAD;
  assert.equal(upload.isDirectUploadEnabled({}), false);
  assert.equal(upload.isDirectUploadEnabled({ APPROVEFY_DIRECT_UPLOAD: "0" }), false);
  assert.equal(upload.isDirectUploadEnabled({ APPROVEFY_DIRECT_UPLOAD: "1" }), true);
  process.env.APPROVEFY_DIRECT_UPLOAD = prev;
});

test("attempt token binds shop/form, rejects cross-shop and expiry", () => {
  const minted = upload.mintRegistrationAttemptToken({
    shop: "alpha.myshopify.com",
    formId: "form_a",
  });
  assert.ok(minted.token);
  assert.ok(minted.attemptId.startsWith("ua_"));
  const ok = upload.parseRegistrationAttemptToken(minted.token, {
    shop: "alpha.myshopify.com",
    formId: "form_a",
  });
  assert.equal(ok.ok, true);
  const cross = upload.parseRegistrationAttemptToken(minted.token, {
    shop: "beta.myshopify.com",
    formId: "form_a",
  });
  assert.equal(cross.ok, false);
  const crossForm = upload.parseRegistrationAttemptToken(minted.token, {
    shop: "alpha.myshopify.com",
    formId: "form_b",
  });
  assert.equal(crossForm.ok, false);
});

test("upload rate-limit scopes are registered", () => {
  assert.ok(durable.RATE_LIMIT_SCOPES.includes("upload_auth_shop"));
  assert.ok(durable.RATE_LIMIT_SCOPES.includes("upload_verify_shop"));
  assert.ok(durable.RATE_LIMIT_SCOPES.includes("upload_put_shop"));
});

test("routes exist and never embed service-role in storefront assets", () => {
  for (const rel of [
    "app/routes/api.upload-attempt.tsx",
    "app/routes/api.upload-authorize.tsx",
    "app/routes/api.upload-put.tsx",
    "app/routes/api.upload-verify.tsx",
    "app/routes/api.upload-cancel.tsx",
  ]) {
    assert.ok(fs.existsSync(path.join(root, rel)), rel);
  }
  const srcJs = read("extensions-src/registration-form/registration-form.js");
  const uploadJs = read("extensions-src/registration-form/registration-form-upload.js");
  assert.doesNotMatch(srcJs, /SERVICE_ROLE|service_role|SUPABASE_SERVICE_ROLE/);
  assert.doesNotMatch(uploadJs, /SERVICE_ROLE|service_role|SUPABASE_SERVICE_ROLE/);
  assert.match(srcJs, /approvefyDirectUploadLiveEnabled|directUpload/);
  assert.match(srcJs, /approvefyIsMetadataOnlyFileSimulation/);
  assert.match(srcJs, /approvefyLoadDirectUploadModule/);
  assert.match(uploadJs, /upload-authorize|upload-verify|upload-attempt/);
});

test("eight-language upload UX keys present in translations.server", () => {
  const src = read("app/lib/translations.server.ts");
  for (const key of [
    "upload_complete",
    "upload_verifying",
    "upload_verify_failed",
    "upload_retry",
    "upload_cancel",
    "upload_remove",
    "upload_incomplete_block",
    "select_file",
  ]) {
    assert.equal((src.match(new RegExp(`${key}:`, "g")) || []).length >= 8, true, key);
  }
});

test("staging-dev network_access preserves existing origins and does not add wildcards", () => {
  const toml = read("shopify.app.staging-dev.toml");
  assert.doesNotMatch(toml, /https:\/\/flagcdn\.com/);
  assert.match(toml, /https:\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(toml, /https:\/\/\*\.supabase/);
  // Isolated local Storage uses app-proxy — no production supabase origin activated.
  assert.doesNotMatch(toml, /yxdupqvjaubmqrolppkx/);
});

test("api.register accepts intent refs and rejects client storage paths", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /loadVerifiedIntentsForClaim/);
  assert.match(src, /claimVerifiedIntentsInTx/);
  assert.match(src, /afy_attempt_token/);
  assert.match(src, /intentId/);
});

async function withShopClient(fn) {
  const prisma = new PrismaClient({
    datasources: { db: { url: staging.STAGING_DB_URL } },
  });
  const shop = `du-${randomBytes(4).toString("hex")}.myshopify.com`;
  try {
    await fn(prisma, shop);
  } finally {
    await prisma.registrationUploadIntent.deleteMany({ where: { shop } }).catch(() => {});
    await prisma.registrationFile.deleteMany({ where: { shop } }).catch(() => {});
    await prisma.registration.deleteMany({ where: { shop } }).catch(() => {});
    await prisma.rateLimitBucket.deleteMany({ where: { shop } }).catch(() => {});
    await prisma.$disconnect();
  }
}

test("isolated PG: authorize → local put → verify → claim is atomic and immutable", async () => {
  await withShopClient(async (prisma, shop) => {
    const formId = `form_${randomBytes(4).toString("hex")}`;
    const fieldKey = "custom_business_license";
    const attempt = upload.mintRegistrationAttemptToken({ shop, formId });

    const auth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey,
        declaredMimeType: "image/png",
        declaredByteSize: PNG_1X1.byteLength,
        originalFilename: "license.png",
        attemptToken: attempt.token,
        merchantPlan: "premium",
        fieldEnabled: true,
      },
      { db: prisma },
    );
    assert.equal(auth.ok, true, auth.ok ? "" : auth.error);
    assert.equal(auth.transport, upload.LOCAL_SIGNED_UPLOAD_MODE);

    const put = await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      body: PNG_1X1,
      db: prisma,
    });
    assert.equal(put.ok, true, put.ok ? "" : put.error);

    // Overwrite must fail (wx).
    const put2 = await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      body: PNG_1X1,
      db: prisma,
    });
    assert.equal(put2.ok, false);
    assert.equal(put2.status, 409);

    const verified = await upload.verifyDirectUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      db: prisma,
    });
    assert.equal(verified.ok, true, verified.ok ? "" : verified.error);

    // Post-verify put rejected.
    const put3 = await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      body: PNG_1X1,
      db: prisma,
    });
    assert.equal(put3.ok, false);

    const reg = await prisma.registration.create({
      data: {
        shop,
        email: `buyer-${randomBytes(3).toString("hex")}@synthetic.test`,
        firstName: "Test",
        lastName: "Buyer",
        status: "pending",
      },
    });

    await prisma.$transaction(async (tx) => {
      const claimed = await upload.claimVerifiedIntentsInTx(tx, {
        shop,
        registrationId: reg.id,
        intentIds: [auth.intentId],
        attemptId: attempt.attemptId,
      });
      assert.equal(claimed.ok, true);
      await tx.registrationFile.create({
        data: {
          shop,
          registrationId: reg.id,
          fieldKey,
          storageProvider: "local_private",
          bucket: "b2b-uploads",
          objectPath: auth.path,
          originalFilename: "license.png",
          mimeType: "image/png",
          byteSize: PNG_1X1.byteLength,
          migrationStatus: "active",
        },
      });
    });

    const row = await prisma.registrationUploadIntent.findFirst({
      where: { id: auth.intentId, shop },
    });
    assert.equal(row.state, "claimed");
    assert.equal(row.claimRegistrationId, reg.id);

    // Double claim fails.
    const again = await upload.claimVerifiedIntentsInTx(prisma, {
      shop,
      registrationId: reg.id,
      intentIds: [auth.intentId],
      attemptId: attempt.attemptId,
    });
    assert.equal(again.ok, false);

    // Cleanup must not delete claimed.
    const cleaned = await upload.cleanupExpiredUploadIntents({
      shop,
      limit: 10,
      db: prisma,
      now: new Date(Date.now() + 3 * 60 * 60 * 1000),
    });
    const still = await prisma.registrationUploadIntent.findFirst({
      where: { id: auth.intentId, shop },
    });
    assert.equal(still.state, "claimed");
    assert.ok(cleaned.cleaned === 0 || still.claimRegistrationId === reg.id);
  });
});

test("isolated PG: cross-attempt claim rejected; magic-byte mismatch rejects", async () => {
  await withShopClient(async (prisma, shop) => {
    const formId = `form_${randomBytes(4).toString("hex")}`;
    const a1 = upload.mintRegistrationAttemptToken({ shop, formId });
    const a2 = upload.mintRegistrationAttemptToken({ shop, formId });

    const auth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_doc",
        declaredMimeType: "application/pdf",
        declaredByteSize: 64,
        originalFilename: "doc.pdf",
        attemptToken: a1.token,
        merchantPlan: "premium",
      },
      { db: prisma },
    );
    assert.equal(auth.ok, true);

    const junk = Buffer.alloc(64, 0x41);
    const put = await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: a1.token,
      body: junk,
      db: prisma,
    });
    assert.equal(put.ok, true);

    const badMagic = await upload.verifyDirectUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: a1.token,
      db: prisma,
    });
    assert.equal(badMagic.ok, false);

    // Cross-attempt verify rejected even with valid PDF.
    const auth2 = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_doc",
        declaredMimeType: "application/pdf",
        declaredByteSize: 128,
        originalFilename: "ok.pdf",
        attemptToken: a1.token,
        merchantPlan: "premium",
      },
      { db: prisma },
    );
    assert.equal(auth2.ok, true);
    const pdf = makePdf(128);
    await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth2.intentId,
      attemptToken: a1.token,
      body: pdf,
      db: prisma,
    });
    const crossVerify = await upload.verifyDirectUpload({
      shop,
      intentId: auth2.intentId,
      attemptToken: a2.token,
      db: prisma,
    });
    assert.equal(crossVerify.ok, false);
    assert.equal(crossVerify.status, 403);
  });
});

test("isolated PG: cleanup defers until tokenValidUntil; then cleans rejected", async () => {
  await withShopClient(async (prisma, shop) => {
    const formId = `form_${randomBytes(4).toString("hex")}`;
    const attempt = upload.mintRegistrationAttemptToken({ shop, formId });
    const auth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_x",
        declaredMimeType: "image/png",
        declaredByteSize: PNG_1X1.byteLength,
        originalFilename: "x.png",
        attemptToken: attempt.token,
        merchantPlan: "premium",
      },
      { db: prisma },
    );
    assert.equal(auth.ok, true);
    await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      body: PNG_1X1,
      db: prisma,
    });
    await upload.cancelDirectUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      db: prisma,
    });

    const early = await upload.cleanupExpiredUploadIntents({
      shop,
      db: prisma,
      now: new Date(),
    });
    assert.ok(early.cleaned === 0);

    const later = await upload.cleanupExpiredUploadIntents({
      shop,
      db: prisma,
      now: new Date(Date.now() + upload.SIGNED_UPLOAD_TOKEN_TTL_MS + upload.UPLOAD_CLEANUP_GRACE_MS + 1000),
    });
    assert.ok(later.cleaned >= 1);
    const row = await prisma.registrationUploadIntent.findFirst({
      where: { id: auth.intentId, shop },
    });
    assert.equal(row.state, "cleaned");
  });
});

test("isolated local Storage size gate: declared vs actual (1MB + oversize)", async () => {
  await withShopClient(async (prisma, shop) => {
    const formId = `form_${randomBytes(4).toString("hex")}`;
    const attempt = upload.mintRegistrationAttemptToken({ shop, formId });
    const oneMb = makePdf(1024 * 1024);
    const auth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_big",
        declaredMimeType: "application/pdf",
        declaredByteSize: oneMb.byteLength,
        originalFilename: "one.pdf",
        attemptToken: attempt.token,
        merchantPlan: "premium",
      },
      { db: prisma },
    );
    assert.equal(auth.ok, true);
    const put = await upload.putLocalAuthorizedUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      body: oneMb,
      db: prisma,
    });
    assert.equal(put.ok, true);
    const ver = await upload.verifyDirectUpload({
      shop,
      intentId: auth.intentId,
      attemptToken: attempt.token,
      db: prisma,
    });
    assert.equal(ver.ok, true);

    const overAuth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_over",
        declaredMimeType: "application/pdf",
        declaredByteSize: upload.MAX_UPLOAD_BYTES + 1,
        originalFilename: "over.pdf",
        attemptToken: attempt.token,
        merchantPlan: "premium",
      },
      { db: prisma },
    );
    assert.equal(overAuth.ok, false);
    assert.equal(overAuth.status, 400);
  });
});

test("unsupported plan rejected at authorize", async () => {
  await withShopClient(async (prisma, shop) => {
    const formId = `form_${randomBytes(4).toString("hex")}`;
    const attempt = upload.mintRegistrationAttemptToken({ shop, formId });
    const auth = await upload.authorizeDirectUpload(
      {
        shop,
        formId,
        fieldKey: "custom_f",
        declaredMimeType: "image/png",
        declaredByteSize: 10,
        originalFilename: "a.png",
        attemptToken: attempt.token,
        merchantPlan: "basic",
      },
      { db: prisma },
    );
    assert.equal(auth.ok, false);
    assert.equal(auth.status, 403);
  });
});

test("no production Storage host used when LOCAL_STORAGE_DIR set", async () => {
  assert.ok(process.env.APPROVEFY_LOCAL_STORAGE_DIR);
  assert.equal(upload.resolveUploadTransportMode(), upload.LOCAL_SIGNED_UPLOAD_MODE);
  assert.equal(upload.getLocalStorageRoot(), path.resolve(staging.STORAGE_DIR));
  // Fingerprint: local adapter path must not equal production-looking supabase host from .env.
  const envExample = read(".env.example");
  assert.match(envExample, /APPROVEFY_DIRECT_UPLOAD/);
});
