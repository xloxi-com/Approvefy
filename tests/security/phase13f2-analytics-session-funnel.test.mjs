/**
 * Phase 13F.2 — Privacy-preserving analytics sessions & conversion funnel.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const pure = await loadTsModule("app/lib/registration-analytics-session.ts");
const analytics = await loadTsModule("app/lib/conversion-analytics.ts");
const staging = await import("../../scripts/staging/setup-local-staging.cjs");

const PREV_ENV = { ...process.env };
process.env.APPROVEFY_DEV_ENV = "local";
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = staging.STAGING_DB_URL;
process.env.DIRECT_URL = staging.STAGING_DB_URL;
process.env.APPROVEFY_ANALYTICS_COLLECTION = "1";
process.env.APPROVEFY_DURABLE_RATE_LIMIT = "1";
process.env.APPROVEFY_ENCRYPTION_KEY =
  process.env.APPROVEFY_ENCRYPTION_KEY || "local-staging-phase03c-nonprod-key-0123456789";
process.env.APPROVEFY_RATE_LIMIT_PEPPER =
  process.env.APPROVEFY_RATE_LIMIT_PEPPER || "local-staging-rate-limit-pepper-0123456789abcd";

const sessionServer = await loadTsModule("app/lib/registration-analytics-session.server.ts", {
  keepServerModules: ["rate-limit-durable.server", "security.server"],
});
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });

const SHOP_A = "analytics-funnel-a.myshopify.com";
const SHOP_B = "analytics-funnel-b.myshopify.com";

async function resetAnalyticsRateLimits() {
  await prisma.rateLimitBucket.deleteMany({
    where: { shop: { in: [SHOP_A, SHOP_B] } },
  });
}

await resetAnalyticsRateLimits();

async function ensureForm(shop, formId, name) {
  await prisma.formConfig.upsert({
    where: { id: formId },
    create: {
      id: formId,
      shop,
      name,
      formType: "wholesale",
      fields: [],
      enabled: true,
      isDefault: false,
    },
    update: { shop, name, enabled: true },
  });
}

function sessionKey() {
  return randomBytes(16).toString("hex");
}

test("1. Session key validation and event allowlist", () => {
  assert.equal(pure.isValidAnalyticsSessionKey("a".repeat(32)), true);
  assert.equal(pure.isValidAnalyticsSessionKey("zz"), false);
  assert.equal(pure.isAnalyticsEventType("form_view"), true);
  assert.equal(pure.isAnalyticsEventType("form_start"), true);
  assert.equal(pure.isAnalyticsEventType("registration_success"), false);
  assert.equal(pure.normalizeAnalyticsFormId("../x"), null);
  assert.equal(pure.normalizeAnalyticsFormId("form_abc-1"), "form_abc-1");
});

test("2. Metric definitions mark funnel stages available", () => {
  assert.equal(analytics.METRIC_DEFINITIONS.formViews.availability, "available");
  assert.equal(analytics.METRIC_DEFINITIONS.formStarts.availability, "available");
  assert.equal(analytics.METRIC_DEFINITIONS.viewToSubmit.availability, "available");
});

test("3. Zero denominators stay unavailable", () => {
  const metrics = analytics.buildLifecycleMetrics({
    range: analytics.resolveAnalyticsDateRange({
      preset: "7d",
      now: new Date(Date.UTC(2026, 11, 6)),
    }).range,
    cohort: { submitted: 2, pending: 1, approved: 1, denied: 0, other: 0 },
    approvalsCompletedInRange: 0,
    rejectionsCompletedInRange: 0,
    autoApprovalsCompletedInRange: 0,
    manualApprovalsCompletedInRange: 0,
    avgApprovalTimeSeconds: null,
    medianApprovalTimeSeconds: null,
    sessionFunnel: {
      viewed: 0,
      started: 0,
      submitted: 0,
      viewToStart: analytics.computeRate(0, 0),
      viewToSubmit: analytics.computeRate(0, 0),
      startToSubmit: analytics.computeRate(0, 0),
      nonCompletionAmongStarted: analytics.computeRate(0, 0),
      collectionEnabled: true,
      collectionStartedAtIso: null,
      trackingCoverageNote: "note",
    },
  });
  assert.equal(metrics.formViews, 0);
  assert.equal(metrics.submissionConversion.available, false);
  assert.equal(metrics.viewToStart.available, false);
});

test("4. Migration SQL is additive session table without PII columns", () => {
  const sql = read(
    "prisma/migrations/20261206204500_phase13f2_registration_analytics_session/migration.sql",
  );
  assert.match(sql, /CREATE TABLE "RegistrationAnalyticsSession"/);
  assert.match(sql, /sessionKeyHash/);
  assert.match(sql, /viewedAt/);
  assert.match(sql, /startedAt/);
  assert.match(sql, /submittedAt/);
  assert.match(sql, /expiresAt/);
  assert.doesNotMatch(sql, /email|phone|password|userAgent|ipAddress/i);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE/i);
});

test("5. Ingest endpoint enforces app proxy auth and allowlisted body", () => {
  const src = read("app/routes/api.analytics-session.tsx");
  assert.match(src, /authenticate\.public\.appProxy/);
  assert.match(src, /ANALYTICS_INGEST_MAX_BODY_BYTES/);
  assert.match(src, /unsupported_event|isAnalyticsEventType/);
  assert.match(src, /payload_too_large/);
  assert.doesNotMatch(src, /gtag|segment\.com|mixpanel/i);
});

test("6. Storefront consent-gates analytics and skips designMode", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /analyticsProcessingAllowed/);
  assert.match(js, /analytics-session/);
  assert.match(js, /form_view/);
  assert.match(js, /form_start/);
  assert.match(js, /visitorConsentCollected/);
  assert.match(js, /isShopifyDesignMode\(\)/);
  assert.match(js, /analyticsSessionKey/);
  assert.doesNotMatch(js, /localStorage\.setItem\(['\"]approvefy.*session/i);
});

test("7. Preview / test / health paths never call analytics writers", () => {
  for (const rel of [
    "app/components/FormBuilderLivePreviewCanvas.tsx",
    "app/lib/test-registration-mode.ts",
    "app/lib/form-health-check.ts",
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /ingestAnalyticsEvent|attributeAnalyticsSubmission|analytics-session/);
  }
});

test("8. Register attributes after persist and never fails on analytics errors", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /attributeAnalyticsSubmission/);
  assert.match(src, /analytics attribution skipped/);
  assert.match(src, /readAnalyticsSessionKeyFromFormData/);
});

test("9. GDPR shop redact deletes analytics sessions", () => {
  const src = read("app/lib/gdpr-compliance.server.ts");
  assert.match(src, /deleteAnalyticsSessionsForShop/);
  assert.match(src, /RegistrationAnalyticsSession/);
});

test("10. Collection flag defaults fail-closed", () => {
  const prev = process.env.APPROVEFY_ANALYTICS_COLLECTION;
  delete process.env.APPROVEFY_ANALYTICS_COLLECTION;
  assert.equal(sessionServer.isAnalyticsCollectionEnabled({}), false);
  process.env.APPROVEFY_ANALYTICS_COLLECTION = prev;
});

test("11. DB: view/start dedupe, out-of-order start, tenant isolation, attribution", async () => {
  const formA = `f_analytics_a_${randomBytes(4).toString("hex")}`;
  const formB = `f_analytics_b_${randomBytes(4).toString("hex")}`;
  await ensureForm(SHOP_A, formA, "Analytics A");
  await ensureForm(SHOP_B, formB, "Analytics B");

  const key = sessionKey();
  const view1 = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_view",
    sessionKey: key,
    db: prisma,
  });
  assert.equal(view1.ok, true);
  assert.equal(view1.deduped, false);

  const view2 = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_view",
    sessionKey: key,
    db: prisma,
  });
  assert.equal(view2.ok, true);
  assert.equal(view2.deduped, true);

  const start1 = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_start",
    sessionKey: key,
    db: prisma,
  });
  assert.equal(start1.ok, true);
  assert.equal(start1.deduped, false);

  const start2 = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_start",
    sessionKey: key,
    db: prisma,
  });
  assert.equal(start2.ok, true);
  assert.equal(start2.deduped, true);

  // Out-of-order: start-only session must NOT invent viewedAt
  const startOnlyKey = sessionKey();
  const startOnly = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_start",
    sessionKey: startOnlyKey,
    db: prisma,
  });
  assert.equal(startOnly.ok, true);
  const rows = await prisma.$queryRaw`
    SELECT "viewedAt", "startedAt" FROM "RegistrationAnalyticsSession"
    WHERE shop = ${SHOP_A} AND "formId" = ${formA}
      AND "startedAt" IS NOT NULL AND "viewedAt" IS NULL
    LIMIT 5
  `;
  assert.ok(rows.length >= 1);

  // Cross-shop form rejection
  const cross = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formB,
    event: "form_view",
    sessionKey: sessionKey(),
    db: prisma,
  });
  assert.equal(cross.ok, false);
  assert.equal(cross.error, "form_not_found");

  // Unsupported event rejected at pure layer
  assert.equal(pure.isAnalyticsEventType("purchase"), false);

  // Attribution
  const attr = await sessionServer.attributeAnalyticsSubmission({
    shop: SHOP_A,
    formId: formA,
    sessionKeyRaw: key,
    registrationId: "reg_test_attr_1",
    db: prisma,
  });
  assert.equal(attr.attributed, true);
  const attr2 = await sessionServer.attributeAnalyticsSubmission({
    shop: SHOP_A,
    formId: formA,
    sessionKeyRaw: key,
    registrationId: "reg_test_attr_2",
    db: prisma,
  });
  assert.equal(attr2.attributed, true); // idempotent coalesce
  const submitted = await prisma.$queryRaw`
    SELECT "registrationId", "submittedAt" FROM "RegistrationAnalyticsSession"
    WHERE shop = ${SHOP_A} AND "formId" = ${formA}
      AND "registrationId" = 'reg_test_attr_1'
    LIMIT 1
  `;
  assert.equal(submitted.length, 1);

  // Forged success event type never accepted by ingest
  const forged = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId: formA,
    event: "form_view",
    sessionKey: "not-a-valid-key",
    db: prisma,
  });
  assert.equal(forged.ok, false);

  // Funnel cohort
  const now = new Date();
  const funnel = await sessionServer.loadSessionFunnelMetrics({
    shop: SHOP_A,
    rangeStart: new Date(now.getTime() - 7 * 86400000),
    rangeEnd: new Date(now.getTime() + 86400000),
    formId: formA,
    db: prisma,
  });
  assert.ok(funnel.counts.viewed >= 1);
  assert.ok(funnel.counts.started >= 1);
  assert.ok(funnel.counts.submitted >= 1);
  assert.equal(funnel.viewToSubmit.available, true);

  // Cleanup shop data
  await sessionServer.deleteAnalyticsSessionsForShop(SHOP_A, prisma);
  await sessionServer.deleteAnalyticsSessionsForShop(SHOP_B, prisma);
  await prisma.formConfig.deleteMany({ where: { id: { in: [formA, formB] } } });
});

test("12. DB: concurrent duplicate view ingest remains single viewedAt", async () => {
  const formId = `f_analytics_c_${randomBytes(4).toString("hex")}`;
  await ensureForm(SHOP_A, formId, "Concurrent");
  const key = sessionKey();
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      sessionServer.ingestAnalyticsEvent({
        shop: SHOP_A,
        formId,
        event: "form_view",
        sessionKey: key,
        db: prisma,
      }),
    ),
  );
  assert.ok(results.every((r) => r.ok));
  const count = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS c FROM "RegistrationAnalyticsSession"
    WHERE shop = ${SHOP_A} AND "formId" = ${formId}
  `;
  assert.equal(count[0].c, 1);
  await sessionServer.deleteAnalyticsSessionsForForm({ shop: SHOP_A, formId, db: prisma });
  await prisma.formConfig.deleteMany({ where: { id: formId } });
});

test("13. DB: retention cleanup deletes expired rows only", async () => {
  // Own shop, rows seeded directly: ingest schedules a random shop-scoped
  // background cleanup that could otherwise delete the expired row first.
  const shop = `analytics-funnel-exp-${randomBytes(4).toString("hex")}.myshopify.com`;
  const formId = `f_analytics_exp_${randomBytes(4).toString("hex")}`;
  await ensureForm(shop, formId, "Expired");
  const seed = (id, expiresSql) => prisma.$executeRawUnsafe(
    `INSERT INTO "RegistrationAnalyticsSession"
       ("id", "shop", "formId", "sessionKeyHash", "viewedAt", "expiresAt", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, NOW(), ${expiresSql}, NOW(), NOW())`,
    id,
    shop,
    formId,
    randomBytes(32).toString("hex"),
  );
  const liveId = `ras_live_${randomBytes(8).toString("hex")}`;
  await seed(`ras_old_${randomBytes(8).toString("hex")}`, "NOW() - INTERVAL '1 day'");
  await seed(liveId, "NOW() + INTERVAL '1 day'");
  try {
    const cleaned = await sessionServer.runAnalyticsSessionCleanup({
      shop,
      batchSize: 50,
      db: prisma,
    });
    assert.equal(cleaned.deleted, 1);
    const left = await prisma.$queryRaw`
      SELECT id FROM "RegistrationAnalyticsSession" WHERE shop = ${shop} ORDER BY id
    `;
    assert.deepEqual(left.map((r) => r.id), [liveId]);
  } finally {
    await sessionServer.deleteAnalyticsSessionsForShop(shop, prisma);
    await prisma.formConfig.deleteMany({ where: { id: formId } });
  }
});

test("14. Collection disabled does not write", async () => {
  process.env.APPROVEFY_ANALYTICS_COLLECTION = "0";
  const formId = `f_analytics_off_${randomBytes(4).toString("hex")}`;
  await ensureForm(SHOP_A, formId, "Off");
  const res = await sessionServer.ingestAnalyticsEvent({
    shop: SHOP_A,
    formId,
    event: "form_view",
    sessionKey: sessionKey(),
    db: prisma,
  });
  assert.equal(res.ok, false);
  assert.equal(res.error, "collection_disabled");
  process.env.APPROVEFY_ANALYTICS_COLLECTION = "1";
  await prisma.formConfig.deleteMany({ where: { id: formId } });
});

test("15. Oversized / invalid payload helpers", () => {
  assert.ok(pure.ANALYTICS_INGEST_MAX_BODY_BYTES <= 4096);
  assert.equal(pure.ANALYTICS_RETENTION_DAYS, 90);
});

test("16. CSV still sanitizes formulas and includes tracked metrics", () => {
  assert.equal(analytics.sanitizeCsvCell("=1+1"), "'=1+1");
  const serverSrc = read("app/lib/conversion-analytics.server.ts");
  assert.match(serverSrc, /tracked_form_views/);
  assert.match(serverSrc, /view_to_submit_rate/);
  assert.match(serverSrc, /loadSessionFunnelMetrics/);
});

test("cleanup prisma", async () => {
  await resetAnalyticsRateLimits();
  await prisma.$disconnect();
  Object.keys(process.env).forEach((k) => {
    if (!(k in PREV_ENV)) delete process.env[k];
  });
  Object.assign(process.env, PREV_ENV);
});
