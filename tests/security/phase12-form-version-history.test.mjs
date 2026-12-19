/**
 * Phase 12 — Form Version History (snapshot/compare pure + isolated staging DB).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staging = require(path.join(root, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  buildFormConfigRevisionSnapshot,
  hashFormConfigRevisionSnapshot,
  diffFormConfigSnapshots,
  summarizeFormConfigDiff,
  FORM_CONFIG_REVISION_RETENTION,
} = await loadTsModule("app/lib/form-config-revision-snapshot.ts");

const {
  createFormConfigWithRevision,
  updateFormConfigWithRevision,
  listFormConfigRevisions,
  getFormConfigRevision,
  compareFormConfigRevisions,
} = await loadTsModule("app/lib/form-config-revision.server.ts");

function sampleFields(extra = []) {
  return [
    {
      type: "first_name",
      label: "First Name",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "first-key",
      width: "50",
      isDefault: true,
    },
    {
      type: "email",
      label: "Email",
      required: true,
      enabled: true,
      step: 1,
      sortKey: "email-key",
      width: "100",
      isDefault: true,
    },
    ...extra,
  ];
}

function sampleData(overrides = {}) {
  return {
    name: "Wholesale Form",
    formType: "wholesale",
    fields: sampleFields(),
    isDefault: false,
    enabled: true,
    showProgressBar: true,
    storefrontHeading: "Join",
    storefrontDescription: "Desc",
    storefrontSubmitButtonText: "Submit",
    customerTags: ["vip", "_afy_idem:should-strip"],
    ...overrides,
  };
}

test("snapshot allowlist strips idempotency tags and password defaults", () => {
  const snap = buildFormConfigRevisionSnapshot(
    sampleData({
      fields: sampleFields([
        {
          type: "password",
          label: "Password",
          required: true,
          enabled: true,
          step: 1,
          sortKey: "pw-key",
          defaultValue: "secret",
          width: "100",
        },
      ]),
    }),
  );
  assert.deepEqual(snap.customerTags, ["vip"]);
  const pw = snap.fields.find((f) => f.type === "password");
  assert.ok(pw);
  assert.equal("defaultValue" in pw, false);
  assert.equal(snap.schemaVersion, 1);
});

test("deterministic hash ignores object key order", () => {
  const a = buildFormConfigRevisionSnapshot(sampleData());
  const b = buildFormConfigRevisionSnapshot({
    ...sampleData(),
    fields: [
      {
        width: "50",
        type: "first_name",
        label: "First Name",
        required: true,
        enabled: true,
        step: 1,
        sortKey: "first-key",
        isDefault: true,
      },
      {
        sortKey: "email-key",
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        step: 1,
        width: "100",
        isDefault: true,
      },
    ],
  });
  assert.equal(hashFormConfigRevisionSnapshot(a), hashFormConfigRevisionSnapshot(b));
});

test("comparison detects added/removed fields and label changes", () => {
  const before = buildFormConfigRevisionSnapshot(sampleData());
  const after = buildFormConfigRevisionSnapshot(
    sampleData({
      fields: sampleFields([
        {
          type: "text",
          label: "Notes",
          required: false,
          enabled: true,
          step: 1,
          sortKey: "notes-key",
          width: "100",
        },
      ]).map((f) =>
        f.sortKey === "first-key" ? { ...f, label: "Given name" } : f,
      ),
    }),
  );
  const diff = diffFormConfigSnapshots(before, after);
  assert.equal(diff.equal, false);
  assert.ok(diff.items.some((i) => i.category === "fields_added"));
  assert.ok(diff.items.some((i) => i.category === "field_label"));
  assert.ok(summarizeFormConfigDiff(diff).length > 0);
});

test("migration SQL is additive and tenant-safe", () => {
  const sql = read("prisma/migrations/20261206190000_phase12_form_config_revision/migration.sql");
  assert.match(sql, /FormConfigRevision/);
  assert.match(sql, /saveGeneration/);
  assert.match(sql, /FormConfig_id_shop_key/);
  assert.match(sql, /ON DELETE CASCADE/);
  assert.doesNotMatch(sql, /\bDROP TABLE\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
  assert.match(sql, /ROW LEVEL SECURITY/);
});

test("write paths route through revision helpers", () => {
  const files = [
    "app/routes/app.form-builder.tsx",
    "app/routes/app.form-config.tsx",
    "app/lib/create-form-from-template.server.ts",
    "app/lib/form-config-portable.server.ts",
    "app/lib/default-form-config.server.ts",
  ];
  for (const f of files) {
    const src = read(f);
    assert.match(src, /createFormConfigWithRevision|updateFormConfigWithRevision/);
  }
  const api = read("app/routes/app.api.form-version-history.tsx");
  assert.match(api, /restorePreview/);
  assert.match(api, /persist === true/);
  assert.match(api, /published: false/);
  const gdpr = read("app/lib/gdpr-compliance.server.ts");
  assert.match(gdpr, /FormConfigRevision/);
});

test("Phase 12 revision helpers do not touch storefront assets", () => {
  // Absolute storefront byte pins moved to Phase 13A (honeypot). Phase 12 only
  // guarantees revision/admin paths never import storefront registration assets.
  const revision = read("app/lib/form-config-revision.server.ts");
  const api = read("app/routes/app.api.form-version-history.tsx");
  assert.doesNotMatch(revision, /registration-form\.(js|css)/);
  assert.doesNotMatch(api, /registration-form\.(js|css)/);
  assert.doesNotMatch(revision, /extensions-src\/registration-form/);
  assert.doesNotMatch(api, /extensions-src\/registration-form/);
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

test(
  "isolated staging: create, baseline, unchanged skip, conflict, retention, cascade, tenant isolation",
  { skip: !staging.STAGING_DB_URL },
  async () => {
    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const shopA = `phase12-a-${Date.now()}.myshopify.com`;
    const shopB = `phase12-b-${Date.now()}.myshopify.com`;
    let formId = null;
    try {
      // Ensure migration applied
      const tables = await db.$queryRawUnsafe(
        `SELECT to_regclass('"FormConfigRevision"')::text AS t`,
      );
      assert.ok(tables[0]?.t);

      const created = await createFormConfigWithRevision({
        shop: shopA,
        changeSource: "create",
        data: sampleData({ name: "A1" }),
        db,
      });
      assert.equal(created.ok, true);
      formId = created.formId;
      assert.equal(created.version, 1);
      assert.equal(created.saveGeneration, 1);

      // Unchanged save skips new revision
      const same = await updateFormConfigWithRevision({
        shop: shopA,
        formId,
        data: sampleData({ name: "A1" }),
        expectedSaveGeneration: 1,
        skipIfUnchanged: true,
        db,
      });
      assert.equal(same.ok, true);
      assert.equal(same.unchanged, true);
      assert.equal(same.saveGeneration, 1);

      // Meaningful save
      const changed = await updateFormConfigWithRevision({
        shop: shopA,
        formId,
        data: sampleData({
          name: "A2",
          fields: sampleFields([
            {
              type: "text",
              label: "Notes",
              required: false,
              enabled: true,
              step: 1,
              sortKey: "notes-key",
              width: "100",
            },
          ]),
        }),
        expectedSaveGeneration: 1,
        db,
      });
      assert.equal(changed.ok, true);
      assert.equal(changed.unchanged, false);
      assert.equal(changed.version, 2);
      assert.equal(changed.saveGeneration, 2);

      // Stale generation conflict — preserve by rejecting
      const conflict = await updateFormConfigWithRevision({
        shop: shopA,
        formId,
        data: sampleData({ name: "stale" }),
        expectedSaveGeneration: 1,
        db,
      });
      assert.equal(conflict.ok, false);
      assert.equal(conflict.code, "CONFLICT");

      // Cross-shop access denied
      const foreign = await getFormConfigRevision({
        shop: shopB,
        formId,
        revisionId: changed.revisionId,
        db,
      });
      assert.equal(foreign.ok, false);

      // Retention: create many revisions
      let gen = 2;
      for (let i = 0; i < FORM_CONFIG_REVISION_RETENTION + 5; i++) {
        const r = await updateFormConfigWithRevision({
          shop: shopA,
          formId,
          data: sampleData({
            name: `A-ret-${i}`,
            storefrontHeading: `H${i}`,
          }),
          expectedSaveGeneration: gen,
          db,
        });
        assert.equal(r.ok, true);
        gen = r.saveGeneration;
      }
      const count = await db.formConfigRevision.count({ where: { shop: shopA, formId } });
      assert.equal(count, FORM_CONFIG_REVISION_RETENTION);
      const max = await db.formConfigRevision.aggregate({
        where: { shop: shopA, formId },
        _max: { version: true },
        _min: { version: true },
      });
      assert.ok(max._max.version > FORM_CONFIG_REVISION_RETENTION);
      assert.ok(max._min.version > 1);

      // Restore metadata survives prune (nullable, no FK)
      const latestList = await listFormConfigRevisions({ shop: shopA, formId, limit: 1, db });
      assert.equal(latestList.ok, true);
      const restoreSave = await updateFormConfigWithRevision({
        shop: shopA,
        formId,
        data: sampleData({ name: "restored-draft-saved" }),
        expectedSaveGeneration: gen,
        changeSource: "restore",
        restoredFromId: "pruned-or-missing-id",
        restoredFromVersion: 2,
        db,
      });
      assert.equal(restoreSave.ok, true);
      assert.equal(restoreSave.version, max._max.version + 1);

      const cmp = await compareFormConfigRevisions({
        shop: shopA,
        formId,
        leftRevisionId: latestList.items[0].id,
        rightRevisionId: restoreSave.revisionId,
        db,
      });
      assert.equal(cmp.ok, true);

      // Permanent form delete cascades revisions
      await db.formConfig.deleteMany({ where: { id: formId, shop: shopA } });
      const afterCascade = await db.formConfigRevision.count({ where: { shop: shopA, formId } });
      assert.equal(afterCascade, 0);
      formId = null;
    } finally {
      if (formId) {
        await db.formConfig.deleteMany({ where: { id: formId, shop: shopA } }).catch(() => {});
      }
      await db.formConfig.deleteMany({ where: { shop: { in: [shopA, shopB] } } }).catch(() => {});
      await db.$disconnect();
    }
  },
);

test(
  "isolated staging: concurrent baseline initialization yields single version 1",
  { skip: !staging.STAGING_DB_URL },
  async () => {
    const db = new PrismaClient({ datasources: { db: { url: staging.STAGING_DB_URL } } });
    const shop = `phase12-conc-${Date.now()}.myshopify.com`;
    // Pre-Phase-12 style row: FormConfig without revisions
    const row = await db.formConfig.create({
      data: {
        shop,
        name: "Legacy",
        formType: "wholesale",
        fields: sampleFields(),
        isDefault: false,
        enabled: true,
        saveGeneration: 0,
      },
    });
    try {
      const [a, b] = await Promise.all([
        updateFormConfigWithRevision({
          shop,
          formId: row.id,
          data: sampleData({ name: "Legacy-A", storefrontHeading: "A" }),
          expectedSaveGeneration: 0,
          db,
        }),
        updateFormConfigWithRevision({
          shop,
          formId: row.id,
          data: sampleData({ name: "Legacy-B", storefrontHeading: "B" }),
          expectedSaveGeneration: 0,
          db,
        }),
      ]);
      const oks = [a, b].filter((r) => r.ok);
      const conflicts = [a, b].filter((r) => !r.ok && r.code === "CONFLICT");
      assert.ok(oks.length >= 1);
      assert.equal(oks.length + conflicts.length, 2);
      const versions = await db.formConfigRevision.findMany({
        where: { shop, formId: row.id },
        orderBy: { version: "asc" },
        select: { version: true, changeSummary: true },
      });
      assert.ok(versions.length >= 1);
      assert.equal(versions[0].version, 1);
      // No duplicate version numbers
      const uniq = new Set(versions.map((v) => v.version));
      assert.equal(uniq.size, versions.length);
    } finally {
      await db.formConfig.deleteMany({ where: { id: row.id, shop } }).catch(() => {});
      await db.$disconnect();
    }
  },
);

test("retention constant is 30", () => {
  assert.equal(FORM_CONFIG_REVISION_RETENTION, 30);
});
