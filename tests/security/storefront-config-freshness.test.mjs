/**
 * Storefront config cache stays isolate-local, but AppSettings/FormConfig stamps
 * make another isolate reload after an admin save instead of waiting for TTL.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

test("api.config uses version-aware storefront settings and form reads", () => {
  const src = read("app/routes/api.config.tsx");
  assert.match(src, /getStorefrontAppSettings/);
  assert.match(src, /getStorefrontFormConfig/);
  assert.doesNotMatch(src, /getCachedAppSettings/);
  assert.match(read("app/lib/cache.server.ts"), /appSettings: 90_000/);
  assert.match(read("app/lib/cached-settings.server.ts"), /select: \{ updatedAt: true \}/);
  assert.match(read("app/lib/cached-settings.server.ts"), /saveGeneration: true/);
});

test("storefront AppSettings cache reloads when another isolate's stamp changes", async () => {
  const shop = "freshness.myshopify.com";
  globalThis.__freshSettings = {
    updatedAt: new Date("2027-01-02T10:00:00.000Z"),
    defaultLanguage: "en",
    shopCountryCode: "US",
    formTranslations: { fr: { submit: "Envoyer" } },
    languageOptions: [],
    customCss: null,
    themeSettings: {},
    customerApprovalSettings: {},
    privacySettings: {},
    customerAccountsVersion: "unknown",
    b2bAccessSettings: null,
    merchantPlan: "standard",
  };
  globalThis.__freshSettingsLoads = 0;
  globalThis.__freshStampLoads = 0;

  const cached = await loadTsModule("app/lib/cached-settings.server.ts", {
    keepServerModules: ["cached-settings.server", "cache.server", "request-inflight.server"],
    stubs: {
      "db.server": `
        export default {
          appSettings: {
            findUnique: async ({ select }) => {
              if (select && select.updatedAt && Object.keys(select).length === 1) {
                globalThis.__freshStampLoads += 1;
                return { updatedAt: globalThis.__freshSettings.updatedAt };
              }
              globalThis.__freshSettingsLoads += 1;
              return globalThis.__freshSettings;
            },
          },
          formConfig: { findFirst: async () => null },
        };
      `,
    },
  });

  const first = await cached.getStorefrontAppSettings(shop);
  assert.equal(first.formTranslations.fr.submit, "Envoyer");
  assert.equal(globalThis.__freshSettingsLoads, 1);

  const cachedHit = await cached.getStorefrontAppSettings(shop);
  assert.equal(cachedHit.formTranslations.fr.submit, "Envoyer");
  assert.equal(globalThis.__freshSettingsLoads, 1);
  assert.equal(globalThis.__freshStampLoads, 1);

  globalThis.__freshSettings = {
    ...globalThis.__freshSettings,
    updatedAt: new Date("2027-01-02T10:00:05.000Z"),
    formTranslations: { fr: { submit: "Soumettre" } },
  };
  const refreshed = await cached.getStorefrontAppSettings(shop);
  assert.equal(refreshed.formTranslations.fr.submit, "Soumettre");
  assert.equal(globalThis.__freshSettingsLoads, 2);
});
