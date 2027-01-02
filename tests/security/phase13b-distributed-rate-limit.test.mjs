/**
 * Phase 13B — Durable RateLimitBucket + body bounds + HMAC keys.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staging = require(path.join(root, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const abuse = await loadTsModule("app/lib/registration-abuse.ts");
// Stub *.server imports (including db.server) — pass PrismaClient via `db` for PG tests.
const durable = await loadTsModule("app/lib/rate-limit-durable.server.ts");

test("RateLimitBucket model and migration exist with unique + expiry indexes", () => {
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /model RateLimitBucket/);
  assert.match(schema, /RateLimitBucket_shop_scope_keyHash_windowStart_key/);
  assert.match(schema, /RateLimitBucket_expiresAt_idx/);
  const sql = read("prisma/migrations/20261206210000_phase13b_rate_limit_bucket/migration.sql");
  assert.match(sql, /CREATE TABLE "RateLimitBucket"/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /\bDROP\b/i);
});

test("streamed body limit rejects oversize; missing CL still stream-limited", async () => {
  assert.ok(abuse.REGISTRATION_MAX_BODY_BYTES >= 25 * 1024 * 1024);

  const early = abuse.assertContentLengthAllowed(String(abuse.REGISTRATION_MAX_BODY_BYTES + 1));
  assert.equal(early.ok, false);

  assert.equal(abuse.assertContentLengthAllowed(null).ok, true);
  assert.equal(abuse.assertContentLengthAllowed("not-a-number").ok, true);

  const over = new Request("http://local/api/register", {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body: new Uint8Array(64),
  });
  await assert.rejects(
    () => abuse.readRequestBodyWithLimit(over, 32),
    (err) => err instanceof abuse.RequestBodyTooLargeError && err.status === 413,
  );

  const okReq = new Request("http://local/api/register", {
    method: "POST",
    body: new Uint8Array(16),
  });
  const got = await abuse.readRequestBodyWithLimit(okReq, 32);
  assert.equal(got.byteLength, 16);
});

test("multipart parseRegistrationFormData works under limit", async () => {
  const fd = new FormData();
  fd.set("email", "buyer@synthetic.test");
  fd.set("afy_hp_extra", "");
  const req = new Request("http://local/api/register", { method: "POST", body: fd });
  const parsed = await abuse.parseRegistrationFormData(req, 1024 * 1024);
  assert.equal(parsed.get("email"), "buyer@synthetic.test");
});

test("api.register uses durable shop-first limits and streamed body parse; no XFF network RL", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /checkRegisterShopRateLimit/);
  assert.match(src, /checkRegisterEmailRateLimit/);
  assert.match(src, /parseRegistrationFormData/);
  assert.match(src, /RequestBodyTooLargeError/);
  assert.doesNotMatch(src, /REGISTER_RATE_NETWORK_LIMIT/);
  assert.doesNotMatch(src, /extractUntrustedNetworkLabel/);
  assert.match(src, /status === 503/);
});

test("api.config and api.check-phone use durable shop scopes without client IP keys", () => {
  const config = read("app/routes/api.config.tsx");
  const phone = read("app/routes/api.check-phone.tsx");
  assert.match(config, /checkConfigShopRateLimit/);
  assert.doesNotMatch(config, /extractClientIp/);
  assert.match(phone, /checkPhoneRateLimits/);
  assert.doesNotMatch(phone, /extractClientIp/);
  assert.match(phone, /status === 503/);
});

test("HMAC key is deterministic, shop-separated, and never embeds raw email", () => {
  process.env.APPROVEFY_RATE_LIMIT_PEPPER = "local-test-rate-limit-pepper-0123456789abcdef";
  process.env.NODE_ENV = "development";
  const pepper = durable.resolveRateLimitPepper(process.env);
  assert.equal(pepper.ok, true);
  assert.equal(pepper.source, "dedicated");
  const a = durable.hmacRateLimitKey({
    pepper: pepper.pepper,
    shop: "alpha.myshopify.com",
    scope: "register_email",
    material: "buyer@synthetic.test",
  });
  const b = durable.hmacRateLimitKey({
    pepper: pepper.pepper,
    shop: "alpha.myshopify.com",
    scope: "register_email",
    material: "buyer@synthetic.test",
  });
  const c = durable.hmacRateLimitKey({
    pepper: pepper.pepper,
    shop: "beta.myshopify.com",
    scope: "register_email",
    material: "buyer@synthetic.test",
  });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^v1:[0-9a-f]{32}$/);
  assert.doesNotMatch(a, /buyer@synthetic/);
});

test("production-like env refuses missing dedicated pepper", () => {
  const prevPepper = process.env.APPROVEFY_RATE_LIMIT_PEPPER;
  const prevNode = process.env.NODE_ENV;
  try {
    delete process.env.APPROVEFY_RATE_LIMIT_PEPPER;
    process.env.NODE_ENV = "production";
    process.env.APPROVEFY_ENCRYPTION_KEY = "x".repeat(40);
    const r = durable.resolveRateLimitPepper(process.env);
    assert.equal(r.ok, false);
  } finally {
    process.env.NODE_ENV = prevNode;
    if (prevPepper) process.env.APPROVEFY_RATE_LIMIT_PEPPER = prevPepper;
    else delete process.env.APPROVEFY_RATE_LIMIT_PEPPER;
  }
});

test("network keys are not enforced from forgeable labels", () => {
  const keys = abuse.registrationRateKeys({
    shop: "demo.myshopify.com",
    email: "user@example.com",
    networkLabel: "203.0.113.9",
  });
  assert.equal(keys.networkKey, null);
  assert.ok(keys.emailKey);
});

test("GDPR shop redact deletes RateLimitBucket", () => {
  const src = read("app/lib/gdpr-compliance.server.ts");
  assert.match(src, /deleteRateLimitBucketsForShop/);
  assert.match(src, /RateLimitBucket:/);
});

test("storefront assets unchanged by Phase 13B server-only feature", () => {
  const js = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.js"));
  const css = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.css"));
  // Phase 13B itself added 0 storefront bytes. Later phases (13F.2, 13J.7F first-paint) may grow assets.
  assert.ok(js.length >= 171473, `JS should not shrink below 13B baseline: ${js.length}`);
  assert.ok(css.length >= 44157, `CSS should not shrink below 13B baseline: ${css.length}`);
  assert.ok(css.length <= 51000, `CSS ${css.length} exceeds reviewed first-paint ceiling`);
});

test("no CAPTCHA / Redis / Upstash introduced", () => {
  const src = read("app/lib/rate-limit-durable.server.ts");
  assert.doesNotMatch(src, /redis|upstash|recaptcha|turnstile|hcaptcha/i);
});

const stagingReady =
  staging.STAGING_PG_RUNNING === true ||
  (() => {
    try {
      return Boolean(staging.STAGING_DB_URL);
    } catch {
      return false;
    }
  })();

/**
 * Durable buckets key off floor(epoch / windowSeconds). Bursts that straddle a
 * window boundary reset the count and flake assertions. Wait until enough time
 * remains in the current window for the following work (no arbitrary sleep).
 */
async function waitForDurableWindowRoom(db, windowSeconds, minRemainingMs) {
  const maxWaitMs = Math.max(minRemainingMs, windowSeconds * 1000);
  const started = Date.now();
  for (;;) {
    const rows = await db.$queryRaw`
      SELECT
        extract(epoch from NOW())::double precision AS now_epoch,
        (
          floor(extract(epoch from NOW()) / ${windowSeconds}::double precision)
          * ${windowSeconds}::double precision
        ) AS window_start
    `;
    const nowEpoch = Number(rows[0].now_epoch);
    const windowStart = Number(rows[0].window_start);
    const remainingMs = (windowStart + windowSeconds - nowEpoch) * 1000;
    if (remainingMs >= minRemainingMs) return;
    if (Date.now() - started > maxWaitMs) {
      throw new Error(
        `rate-limit window room unavailable: remainingMs=${remainingMs} minRemainingMs=${minRemainingMs}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, Math.ceil(remainingMs) + 25));
  }
}

/**
 * Durable checks sample `Math.random()` to schedule an un-awaited, shop-scoped cleanup of expired
 * buckets (~2% of calls). Pin the sample so that background delete cannot race explicit cleanup
 * assertions: 0 forces the cleanup in, 0.999 keeps it out.
 */
async function withOpportunisticCleanupSample(sample, fn) {
  const realRandom = Math.random;
  Math.random = () => sample;
  try {
    return await fn();
  } finally {
    Math.random = realRandom;
  }
}

async function countExpiredBuckets(db, shop) {
  const rows = await db.$queryRaw`
    SELECT count(*)::int AS n FROM "RateLimitBucket" WHERE shop = ${shop} AND "expiresAt" < NOW()
  `;
  return Number(rows[0].n);
}

test(
  "isolated staging PG: atomic concurrent increments, threshold, cleanup, tenant isolation",
  { skip: !stagingReady },
  async () => {
    process.env.APPROVEFY_DURABLE_RATE_LIMIT = "1";
    process.env.APPROVEFY_RATE_LIMIT_PEPPER = "local-test-rate-limit-pepper-0123456789abcdef";
    process.env.APPROVEFY_DEV_ENV = "local";
    process.env.DATABASE_URL = staging.STAGING_DB_URL;
    process.env.DIRECT_URL = staging.STAGING_DB_URL;
    process.env.NODE_ENV = "development";

    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const shopA = `rl-a-${runId}.myshopify.com`.toLowerCase();
    const shopB = `rl-b-${runId}.myshopify.com`.toLowerCase();
    const emailShop = `rl-em-${runId}.myshopify.com`.toLowerCase();

    try {
      const pepper = durable.resolveRateLimitPepper(process.env);
      assert.equal(pepper.ok, true);
      const keyHash = durable.hmacRateLimitKey({
        pepper: pepper.pepper,
        shop: shopA,
        scope: "register_shop",
        material: "shop",
      });

      const concurrencyWindowSeconds = 60;
      await waitForDurableWindowRoom(db, concurrencyWindowSeconds, 12_000);

      const LIMIT = 5;
      const parallel = 12;
      const settled = await Promise.all(
        Array.from({ length: parallel }, () =>
          durable.incrementDurableRateLimits(
            [{ scope: "register_shop", keyHash, limit: LIMIT, windowSeconds: concurrencyWindowSeconds }],
            { shop: shopA, db },
          ),
        ),
      );
      assert.ok(settled.every((r) => r.ok));
      const counts = settled.map((r) => r.results[0].count).sort((a, b) => a - b);
      assert.equal(counts[counts.length - 1], parallel);
      let allowed = 0;
      let denied = 0;
      for (const r of settled) {
        if (r.results[0].count <= LIMIT) allowed += 1;
        else denied += 1;
      }
      assert.equal(allowed, LIMIT);
      assert.equal(denied, parallel - LIMIT);

      const keyB = durable.hmacRateLimitKey({
        pepper: pepper.pepper,
        shop: shopB,
        scope: "register_shop",
        material: "shop",
      });
      const b1 = await durable.incrementDurableRateLimits(
        [{ scope: "register_shop", keyHash: keyB, limit: 60, windowSeconds: concurrencyWindowSeconds }],
        { shop: shopB, db },
      );
      assert.equal(b1.ok, true);
      assert.equal(b1.results[0].count, 1);

      // Drive the production shop checker over limit without 55 sequential
      // increments (those could cross the 60s window). Seed the current durable
      // window to REGISTER_RATE_SHOP_LIMIT, then one check increments past it.
      const shopWindowSeconds = Math.floor(abuse.REGISTER_RATE_SHOP_WINDOW_MS / 1000);
      await waitForDurableWindowRoom(db, shopWindowSeconds, 15_000);
      const seed = await durable.incrementDurableRateLimits(
        [
          {
            scope: "register_shop",
            keyHash,
            limit: abuse.REGISTER_RATE_SHOP_LIMIT,
            windowSeconds: shopWindowSeconds,
          },
        ],
        { shop: shopA, db },
      );
      assert.equal(seed.ok, true);
      // Pin the live window by key — avoid JS Date vs timestamptz mismatch.
      const updatedToLimit = await db.$executeRaw`
        UPDATE "RateLimitBucket"
        SET "count" = ${abuse.REGISTER_RATE_SHOP_LIMIT}
        WHERE shop = ${shopA}
          AND scope = 'register_shop'
          AND "keyHash" = ${keyHash}
          AND "windowStart" = to_timestamp(
            floor(extract(epoch from NOW()) / ${shopWindowSeconds}::double precision)
              * ${shopWindowSeconds}::double precision
          )
      `;
      assert.ok(Number(updatedToLimit) >= 1, `expected seeded bucket update, got ${updatedToLimit}`);

      const shopCheck = await withOpportunisticCleanupSample(0.999, () =>
        durable.checkRegisterShopRateLimit({ shop: shopA, db }),
      );
      assert.equal(shopCheck.allowed, false);
      assert.equal(shopCheck.reason, "limited");
      assert.ok(shopCheck.retryAfterSeconds >= 1);

      const expired = await db.$executeRaw`
        UPDATE "RateLimitBucket"
        SET "expiresAt" = NOW() - interval '1 minute'
        WHERE shop = ${shopA}
      `;
      assert.ok(Number(expired) >= 1, `expected expired rows for cleanup, got ${expired}`);
      assert.equal(await countExpiredBuckets(db, shopA), Number(expired));
      const cleaned = await durable.runRateLimitBucketCleanup({ shop: shopA, batchSize: 500, db });
      assert.equal(
        cleaned.deleted,
        Number(expired),
        `expected cleanup to delete all ${expired} expired rows, got ${cleaned.deleted}`,
      );
      assert.equal(await countExpiredBuckets(db, shopA), 0);

      await durable.deleteRateLimitBucketsForShop(shopA, db);
      await durable.deleteRateLimitBucketsForShop(shopB, db);

      const em = await withOpportunisticCleanupSample(0.999, () =>
        durable.checkRegisterEmailRateLimit({
          shop: emailShop,
          email: "Unique.Buyer+tag@Synthetic.TEST",
          db,
        }),
      );
      assert.equal(em.allowed, true);
      const rows = await db.$queryRaw`SELECT "keyHash" FROM "RateLimitBucket" WHERE shop = ${emailShop}`;
      for (const row of rows) {
        assert.doesNotMatch(String(row.keyHash), /@/i);
        assert.doesNotMatch(String(row.keyHash), /Unique\.Buyer/i);
      }
      await durable.deleteRateLimitBucketsForShop(emailShop, db);
    } finally {
      await durable.deleteRateLimitBucketsForShop(shopA, db).catch(() => {});
      await durable.deleteRateLimitBucketsForShop(shopB, db).catch(() => {});
      await durable.deleteRateLimitBucketsForShop(emailShop, db).catch(() => {});
      await db.$disconnect();
    }
  },
);

test(
  "isolated staging PG: sampled opportunistic cleanup deletes only the checked shop's expired buckets in the background",
  { skip: !stagingReady },
  async () => {
    process.env.APPROVEFY_DURABLE_RATE_LIMIT = "1";
    process.env.APPROVEFY_RATE_LIMIT_PEPPER = "local-test-rate-limit-pepper-0123456789abcdef";
    process.env.APPROVEFY_DEV_ENV = "local";
    process.env.NODE_ENV = "development";

    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const shop = `rl-bg-${runId}.myshopify.com`.toLowerCase();
    const otherShop = `rl-bg-other-${runId}.myshopify.com`.toLowerCase();
    try {
      const pepper = durable.resolveRateLimitPepper(process.env);
      for (const s of [shop, otherShop]) {
        const keyHash = durable.hmacRateLimitKey({ pepper: pepper.pepper, shop: s, scope: "register_shop", material: "old" });
        const r = await durable.incrementDurableRateLimits(
          [{ scope: "register_shop", keyHash, limit: 60, windowSeconds: 60 }],
          { shop: s, db },
        );
        assert.equal(r.ok, true);
      }
      await db.$executeRaw`
        UPDATE "RateLimitBucket" SET "expiresAt" = NOW() - interval '1 minute'
        WHERE shop IN (${shop}, ${otherShop})
      `;
      assert.equal(await countExpiredBuckets(db, shop), 1);

      // Sampled in: the check returns before its cleanup settles, so the delete races later queries.
      const check = await withOpportunisticCleanupSample(0, () =>
        durable.checkRegisterShopRateLimit({ shop, db }),
      );
      assert.equal(check.allowed, true);
      const deadline = Date.now() + 10_000;
      while ((await countExpiredBuckets(db, shop)) > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.equal(await countExpiredBuckets(db, shop), 0, "background cleanup must remove expired buckets");
      assert.equal(await countExpiredBuckets(db, otherShop), 1, "cleanup must stay shop-scoped");

      // A later explicit cleanup therefore finds nothing — the race the main test now pins out.
      const cleaned = await durable.runRateLimitBucketCleanup({ shop, batchSize: 500, db });
      assert.equal(cleaned.deleted, 0);
    } finally {
      await durable.deleteRateLimitBucketsForShop(shop, db).catch(() => {});
      await durable.deleteRateLimitBucketsForShop(otherShop, db).catch(() => {});
      await db.$disconnect();
    }
  },
);

/** TCP proxy adding one-way latency per chunk, emulating a slower runner or a remote database. */
function startLatencyProxy(targetUrl, delayMs) {
  const target = new URL(targetUrl);
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    const pipe = (from, to) =>
      from.on("data", (buf) => setTimeout(() => to.writable && to.write(buf), delayMs));
    pipe(client, upstream);
    pipe(upstream, client);
    const end = () => {
      client.destroy();
      upstream.destroy();
    };
    for (const socket of [client, upstream]) {
      socket.on("error", end);
      socket.on("close", end);
    }
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const proxied = new URL(targetUrl);
      proxied.hostname = "127.0.0.1";
      proxied.port = String(server.address().port);
      resolve({ url: proxied.toString(), close: () => server.close() });
    }),
  );
}

test(
  "isolated staging PG: hot-key bursts stay exact when every database round trip is slow",
  { skip: !stagingReady },
  async () => {
    // Holding the row lock across client round trips made the last waiters hit the lock
    // timeout and fail closed on slow links; the increment must not depend on client latency.
    const proxy = await startLatencyProxy(staging.STAGING_DB_URL, 10);
    const db = new PrismaClient({ datasources: { db: { url: proxy.url } } });
    const shop = `rl-lat-${Date.now()}-${Math.random().toString(16).slice(2, 10)}.myshopify.com`;
    try {
      await waitForDurableWindowRoom(db, 60, 15_000);
      for (let burst = 0; burst < 3; burst++) {
        const keyHash = `v1:latency-burst-${burst}`;
        const settled = await Promise.all(
          Array.from({ length: 12 }, () =>
            durable.incrementDurableRateLimits(
              [{ scope: "register_shop", keyHash, limit: 5, windowSeconds: 60 }],
              { shop, db },
            ),
          ),
        );
        assert.deepEqual(
          settled.map((r) => r.ok),
          Array(12).fill(true),
          `burst ${burst}: every increment must be counted, not failed closed`,
        );
        assert.deepEqual(
          settled.map((r) => r.results[0].count).sort((a, b) => a - b),
          Array.from({ length: 12 }, (_, i) => i + 1),
        );
      }
    } finally {
      await durable.deleteRateLimitBucketsForShop(shop, db).catch(() => {});
      await db.$disconnect();
      proxy.close();
    }
  },
);

test(
  "isolated staging PG: a held bucket lock fails closed within the bound and rolls back every dimension",
  { skip: !stagingReady },
  async () => {
    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const holder = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const shop = `rl-lock-${Date.now()}-${Math.random().toString(16).slice(2, 10)}.myshopify.com`;
    const shopDim = { scope: "check_phone_shop", keyHash: "v1:lock-shop", limit: 60, windowSeconds: 60 };
    const phoneDim = { scope: "check_phone_hash", keyHash: "v1:lock-phone", limit: 10, windowSeconds: 60 };
    const countFor = async (scope) => {
      const rows = await db.$queryRaw`
        SELECT COALESCE(SUM("count"), 0)::int AS n FROM "RateLimitBucket" WHERE shop = ${shop} AND scope = ${scope}
      `;
      return Number(rows[0].n);
    };
    try {
      await waitForDurableWindowRoom(db, 60, 15_000);
      assert.deepEqual(
        await durable.incrementDurableRateLimits([shopDim, shopDim], { shop, db }),
        { ok: false, error: "invalid_scope" },
      );
      const seeded = await durable.incrementDurableRateLimits([shopDim], { shop, db });
      assert.equal(seeded.ok, true);
      assert.equal(seeded.results[0].count, 1);

      let locked;
      let release;
      const lockTaken = new Promise((resolve) => (locked = resolve));
      const released = new Promise((resolve) => (release = resolve));
      const holding = holder.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "RateLimitBucket" WHERE shop = ${shop} AND scope = 'check_phone_shop' FOR UPDATE`;
          locked();
          await released;
        },
        { timeout: 15_000, maxWait: 5_000 },
      );
      await lockTaken;
      const started = Date.now();
      // check_phone_hash sorts first, so it is inserted before the statement blocks on the held row.
      const blocked = await durable.incrementDurableRateLimits([shopDim, phoneDim], { shop, db, timeoutMs: 200 });
      const elapsed = Date.now() - started;
      release();
      await holding;
      assert.deepEqual(blocked, { ok: false, error: "db" });
      assert.ok(elapsed < 1_000, `lock wait must stay bounded, took ${elapsed} ms`);
      assert.equal(await countFor("check_phone_hash"), 0, "failed statement must not keep partial dimensions");
      assert.equal(await countFor("check_phone_shop"), 1);

      const after = await durable.incrementDurableRateLimits([shopDim, phoneDim], { shop, db });
      assert.equal(after.ok, true);
      assert.deepEqual(
        after.results.map((r) => [r.scope, r.count]),
        [
          ["check_phone_hash", 1],
          ["check_phone_shop", 2],
        ],
      );
    } finally {
      await durable.deleteRateLimitBucketsForShop(shop, db).catch(() => {});
      await db.$disconnect();
      await holder.$disconnect();
    }
  },
);
