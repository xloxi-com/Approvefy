/**
 * Settings section revisions ignore unrelated AppSettings writes and still
 * reject genuine concurrent edits of the same merchant section.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lock = await loadTsModule("app/lib/settings-optimistic-lock.ts");
const keys = await loadTsModule("app/lib/settings-section-keys.ts");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const baseRow = {
  defaultLanguage: "en",
  languageOptions: [{ code: "en", name: "English" }],
  customerApprovalSettings: {
    successMessage: "Thanks",
    approvalMode: "manual",
    approvedTag: "status:approved",
    checkoutExperienceMode: "popup",
    emailOnApprove: true,
    approveEmailSubject: "Approved",
    onboardingSettingsSaved: true,
    appearanceTemplateId: "classic",
  },
};

test("unrelated AppSettings columns and background CAS keys do not change section revisions", () => {
  const before = lock.settingsSectionRevisions(baseRow);
  const afterBackground = {
    ...baseRow,
    updatedAt: new Date(),
    shopCountryCode: "FR",
    merchantPlan: "growth",
    customerApprovalSettings: {
      ...baseRow.customerApprovalSettings,
      onboardingFormSaved: true,
      appearanceTemplateId: "modern",
      registrationDestinationAvailable: false,
    },
  };
  assert.deepEqual(lock.settingsSectionRevisions(afterBackground), before);
  assert.equal(lock.settingsDocumentRevision(afterBackground), lock.settingsDocumentRevision(baseRow));
});

test("editing one Settings section changes only that section revision", () => {
  const before = lock.settingsSectionRevisions(baseRow);
  const afterStore = {
    ...baseRow,
    customerApprovalSettings: {
      ...baseRow.customerApprovalSettings,
      successMessage: "Welcome",
    },
  };
  const after = lock.settingsSectionRevisions(afterStore);
  assert.notEqual(after.store, before.store);
  assert.equal(after.checkout, before.checkout);
  assert.equal(after.language, before.language);
  assert.equal(after.approval, before.approval);
  assert.equal(after.email, before.email);
  assert.deepEqual(
    lock.staleDirtySettingsSections(afterStore, before, ["store"]),
    ["store"],
  );
  assert.deepEqual(lock.staleDirtySettingsSections(afterStore, before, ["approval"]), []);
});

test("store save merges latest checkout and background fields instead of clobbering them", () => {
  const latest = {
    ...baseRow.customerApprovalSettings,
    checkoutExperienceMode: "redirect",
    appearanceTemplateId: "modern",
    onboardingFormSaved: true,
  };
  const incoming = {
    ...baseRow.customerApprovalSettings,
    successMessage: "Saved from store",
    checkoutExperienceMode: "popup",
    appearanceTemplateId: "classic",
  };
  const merged = lock.mergeSettingsSectionsForSave({
    latestCas: latest,
    incomingCas: incoming,
    dirtySections: ["store"],
  });
  assert.equal(merged.successMessage, "Saved from store");
  assert.equal(merged.checkoutExperienceMode, "redirect");
  assert.equal(merged.appearanceTemplateId, "modern");
  assert.equal(merged.onboardingFormSaved, true);
});

test("dirty Settings sections follow merchant edits, including SMTP on Email", () => {
  const dirty = keys.computeDirtySettingsSections({
    baselineCas: baseRow.customerApprovalSettings,
    currentCas: { ...baseRow.customerApprovalSettings, approvalMode: "auto" },
    baselineLanguage: { defaultLanguage: "en", enabledCodes: ["en"], customLanguages: [] },
    currentLanguage: { defaultLanguage: "en", enabledCodes: ["en"], customLanguages: [] },
    baselineSmtp: { host: "", provider: "approvefy" },
    currentSmtp: { host: "smtp.example.com", provider: "smtp" },
    translationsDirty: false,
  });
  assert.deepEqual(dirty.sort(), ["approval", "email"]);
});

test("Settings save paths lock on section revisions rather than whole-row updatedAt", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /settingsSectionRevisions/);
  assert.match(settings, /dirtySettingsSections/);
  assert.match(settings, /staleDirtySettingsSections/);
  assert.match(settings, /mergeSettingsSectionsForSave/);
  assert.doesNotMatch(
    settings.slice(settings.indexOf('if (intent !== "save")')),
    /isStaleSettingsRevision\(existingRow\?\.updatedAt/,
  );
  const email = read("app/lib/email-customizer.server.ts");
  assert.match(email, /emailSectionRevision/);
  assert.match(email, /settingsSectionRevision\("email"/);
  assert.doesNotMatch(email, /existing\.updatedAt\.toISOString\(\) !== options\.expectedUpdatedAt/);
});

const stagingUrl =
  process.env.STAGING_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

test("staging DB Settings saves survive background writes and reject same-section conflicts", async (t) => {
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

  const shop = `set-rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.myshopify.com`;
  try {
    await client.query(
      `INSERT INTO "AppSettings" (id, shop, "defaultLanguage", "languageOptions", "formTranslations", "customerApprovalSettings", "createdAt", "updatedAt")
       VALUES ($1, $2, 'en', $3::jsonb, '{}'::jsonb, $4::jsonb, NOW(), NOW())`,
      [
        `set_${Date.now()}`,
        shop,
        JSON.stringify(baseRow.languageOptions),
        JSON.stringify(baseRow.customerApprovalSettings),
      ],
    );
    const loaded = await client.query(
      `SELECT "defaultLanguage", "languageOptions", "customerApprovalSettings", "updatedAt" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    const clientRevisions = lock.settingsSectionRevisions(loaded.rows[0]);

    await client.query(
      `UPDATE "AppSettings" SET "shopCountryCode" = 'DE', "merchantPlan" = 'growth', "updatedAt" = NOW() WHERE shop = $1`,
      [shop],
    );
    await client.query(
      `UPDATE "AppSettings"
       SET "customerApprovalSettings" = "customerApprovalSettings" || '{"onboardingFormSaved":true,"appearanceTemplateId":"modern"}'::jsonb,
           "updatedAt" = NOW()
       WHERE shop = $1`,
      [shop],
    );
    const afterBackground = await client.query(
      `SELECT "defaultLanguage", "languageOptions", "customerApprovalSettings", "updatedAt" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.notEqual(
      new Date(afterBackground.rows[0].updatedAt).toISOString(),
      new Date(loaded.rows[0].updatedAt).toISOString(),
    );
    assert.deepEqual(
      lock.staleDirtySettingsSections(afterBackground.rows[0], clientRevisions, [
        "store",
        "checkout",
        "language",
        "approval",
        "email",
      ]),
      [],
    );

    const storeCas = {
      ...afterBackground.rows[0].customerApprovalSettings,
      successMessage: "Saved after background write",
    };
    await client.query(
      `UPDATE "AppSettings" SET "customerApprovalSettings" = $2::jsonb, "updatedAt" = NOW() WHERE shop = $1`,
      [shop, JSON.stringify(storeCas)],
    );
    const afterFirstSave = await client.query(
      `SELECT "defaultLanguage", "languageOptions", "customerApprovalSettings", "updatedAt" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    const afterFirstRevisions = lock.settingsSectionRevisions(afterFirstSave.rows[0]);
    const secondCas = {
      ...afterFirstSave.rows[0].customerApprovalSettings,
      pendingRegistrationScreenTitle: "Pending review",
    };
    await client.query(
      `UPDATE "AppSettings" SET "customerApprovalSettings" = $2::jsonb, "updatedAt" = NOW() WHERE shop = $1`,
      [shop, JSON.stringify(secondCas)],
    );
    const afterSecondSave = await client.query(
      `SELECT "defaultLanguage", "languageOptions", "customerApprovalSettings" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.equal(afterSecondSave.rows[0].customerApprovalSettings.successMessage, "Saved after background write");
    assert.equal(afterSecondSave.rows[0].customerApprovalSettings.pendingRegistrationScreenTitle, "Pending review");
    assert.equal(
      lock.isStaleSettingsSectionRevision(
        lock.settingsSectionRevision("store", afterSecondSave.rows[0]),
        afterFirstRevisions.store,
      ),
      true,
    );

    const concurrentBase = lock.settingsSectionRevisions(afterSecondSave.rows[0]);
    await client.query(
      `UPDATE "AppSettings"
       SET "customerApprovalSettings" = "customerApprovalSettings" || '{"approvalMode":"auto"}'::jsonb,
           "updatedAt" = NOW()
       WHERE shop = $1`,
      [shop],
    );
    const afterApprovalEdit = await client.query(
      `SELECT "defaultLanguage", "languageOptions", "customerApprovalSettings" FROM "AppSettings" WHERE shop = $1`,
      [shop],
    );
    assert.deepEqual(
      lock.staleDirtySettingsSections(afterApprovalEdit.rows[0], concurrentBase, ["approval"]),
      ["approval"],
    );
    assert.deepEqual(
      lock.staleDirtySettingsSections(afterApprovalEdit.rows[0], concurrentBase, ["email"]),
      [],
    );
  } finally {
    await client.query(`DELETE FROM "AppSettings" WHERE shop = $1`, [shop]).catch(() => {});
    client.release();
    await pool.end().catch(() => {});
  }
});
