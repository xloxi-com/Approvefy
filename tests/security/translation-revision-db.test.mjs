/**
 * Database-backed translation revision checks against isolated staging Postgres only.
 * Never uses the production database.
 */
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { loadTsModule } from "../lib/load-ts.mjs";

const lock = await loadTsModule("app/lib/settings-optimistic-lock.ts");

const stagingUrl =
  process.env.STAGING_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

test("staging DB translation revision survives unrelated AppSettings writes and rejects stale packs", async (t) => {
  const pool = new pg.Pool({ connectionString: stagingUrl, connectionTimeoutMillis: 1500 });
  let client = null;
  try {
    client = await pool.connect();
    await client.query("SELECT 1");
  } catch {
    if (client) client.release();
    await pool.end().catch(() => {});
    t.skip("Isolated staging PostgreSQL on 127.0.0.1:55433 not reachable in this environment");
    return;
  }

  const shop = `tr-rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.myshopify.com`;
  const initial = lock.sanitizeStoredFormTranslations({
    fr: { submit: "Envoyer" },
    de: { submit: "Senden" },
  });
  const revision = lock.translationDocumentRevision(initial);

  try {
    await client.query(
      `INSERT INTO "AppSettings" (id, shop, "defaultLanguage", "languageOptions", "formTranslations", "createdAt", "updatedAt")
       VALUES ($1, $2, 'en', '[]'::jsonb, $3::jsonb, NOW(), NOW())`,
      [`tr_${Date.now()}`, shop, JSON.stringify(initial)],
    );

    const before = await client.query(
      `SELECT "formTranslations", "updatedAt" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.equal(
      lock.translationDocumentRevision(lock.sanitizeStoredFormTranslations(before.rows[0].formTranslations)),
      revision,
    );

    await client.query(
      `UPDATE "AppSettings" SET "shopCountryCode" = 'FR', "updatedAt" = NOW() WHERE shop = $1`,
      [shop],
    );
    const afterCountry = await client.query(
      `SELECT "formTranslations", "updatedAt", "shopCountryCode" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.equal(afterCountry.rows[0].shopCountryCode, "FR");
    assert.notEqual(
      new Date(afterCountry.rows[0].updatedAt).toISOString(),
      new Date(before.rows[0].updatedAt).toISOString(),
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterCountry.rows[0].formTranslations),
        revision,
      ),
      false,
    );
    assert.equal(
      lock.isStaleSettingsRevision(afterCountry.rows[0].updatedAt, new Date(before.rows[0].updatedAt).toISOString()),
      true,
    );
    assert.equal(
      lock.settingsDocumentRevision({
        defaultLanguage: "en",
        languageOptions: [],
        customerApprovalSettings: {},
      }),
      lock.settingsDocumentRevision({
        defaultLanguage: "en",
        languageOptions: [],
        customerApprovalSettings: {},
      }),
    );

    const nextPacks = lock.sanitizeStoredFormTranslations({
      ...initial,
      fr: { submit: "Soumettre" },
    });
    await client.query(
      `UPDATE "AppSettings" SET "formTranslations" = $2::jsonb, "updatedAt" = NOW() WHERE shop = $1`,
      [shop, JSON.stringify(nextPacks)],
    );
    const afterEdit = await client.query(
      `SELECT "formTranslations" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterEdit.rows[0].formTranslations),
        revision,
      ),
      true,
    );

    const afterEditRevision = lock.translationDocumentRevision(
      lock.sanitizeStoredFormTranslations(afterEdit.rows[0].formTranslations),
    );
    const secondSave = lock.sanitizeStoredFormTranslations({
      ...nextPacks,
      de: { submit: "Absenden" },
    });
    await client.query(
      `UPDATE "AppSettings" SET "formTranslations" = $2::jsonb, "updatedAt" = NOW() WHERE shop = $1`,
      [shop, JSON.stringify(secondSave)],
    );
    const afterSecond = await client.query(
      `SELECT "formTranslations" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    const secondRevision = lock.translationDocumentRevision(
      lock.sanitizeStoredFormTranslations(afterSecond.rows[0].formTranslations),
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterEdit.rows[0].formTranslations),
        afterEditRevision,
      ),
      false,
    );
    assert.notEqual(secondRevision, afterEditRevision);
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterSecond.rows[0].formTranslations),
        afterEditRevision,
      ),
      true,
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterSecond.rows[0].formTranslations),
        secondRevision,
      ),
      false,
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterSecond.rows[0].formTranslations),
        revision,
      ),
      true,
    );

    await client.query(
      `UPDATE "AppSettings" SET "shopCountryCode" = 'DE', "updatedAt" = NOW() WHERE shop = $1`,
      [shop],
    );
    const afterUnrelated = await client.query(
      `SELECT "formTranslations", "updatedAt" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.equal(
      lock.isStaleTranslationRevision(
        lock.sanitizeStoredFormTranslations(afterUnrelated.rows[0].formTranslations),
        secondRevision,
      ),
      false,
    );
  } finally {
    await client.query(`DELETE FROM "AppSettings" WHERE shop = $1`, [shop]).catch(() => {});
    client.release();
    await pool.end().catch(() => {});
  }
});
