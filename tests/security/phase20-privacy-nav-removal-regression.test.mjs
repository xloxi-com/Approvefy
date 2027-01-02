/**
 * Privacy page removed from merchant nav — compliance surfaces stay wired.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

describe("Privacy nav removal — merchant UI", () => {
  test("app nav no longer links to standalone Privacy page", () => {
    const app = read("app/routes/app.tsx");
    assert.doesNotMatch(app, /href=\{nav\("\/app\/privacy"\)\}/);
    assert.doesNotMatch(app, />Privacy<\/s-link>/);
    assert.match(app, /href=\{nav\("\/app\/settings"\)\}/);
  });

  test("home DPA banner points at Settings → Legal", () => {
    const home = read("app/routes/app._index.tsx");
    assert.match(home, /Settings → Legal/);
    assert.match(home, /section.*legal|set\("section", "legal"\)/);
    assert.doesNotMatch(home, /Open Privacy/);
    assert.doesNotMatch(home, /\/app\/privacy"/);
  });

  test("Settings sidebar exposes Legal section", () => {
    const nav = read("app/components/SettingsSidebarNav.tsx");
    assert.match(nav, /id: "legal"/);
    assert.match(nav, /section: "legal"/);
    assert.match(nav, /navUi\.legal/);
    const i18n = read("app/lib/settings-nav-ui-i18n.ts");
    assert.match(i18n, /legal:\s*"Legal"/);
  });

  test("Settings Legal hosts DPA acceptance and DSAR download", () => {
    const legal = read("app/components/SettingsLegalSection.tsx");
    assert.match(legal, /acceptDpa|confirmDpa/);
    assert.match(legal, /confirmDpa/);
    assert.match(legal, /downloadDsar/);
    assert.match(read("app/lib/settings-legal-ui-i18n.ts"), /Download secure package/);
    assert.match(read("app/lib/settings-legal-ui-i18n.ts"), /I am authorized for/);
    assert.doesNotMatch(legal, /retentionDryRun|retentionExecute|savePrivacy/);
    assert.doesNotMatch(legal, /Run cleanup/);

    const settings = read("app/routes/app.settings.tsx");
    assert.match(settings, /SettingsLegalSection/);
    assert.match(settings, /intent === "acceptDpa"/);
    assert.match(settings, /intent === "downloadDsar"/);
    assert.match(settings, /recordMerchantDpaAcceptance/);
    assert.match(settings, /downloadDsarPackageForMerchant/);
  });

  test("legacy /app/privacy redirects to Settings Legal and keeps DPA/DSAR actions", () => {
    const privacy = read("app/routes/app.privacy.tsx");
    assert.match(privacy, /redirect/);
    assert.match(privacy, /section.*legal|section", "legal"/);
    assert.match(privacy, /acceptDpa/);
    assert.match(privacy, /downloadDsar/);
    assert.match(privacy, /recordMerchantDpaAcceptance/);
    assert.doesNotMatch(privacy, /intent === "retentionDryRun"|intent === "retentionExecute"|intent === "savePrivacy"/);
    assert.doesNotMatch(privacy, /heading="Privacy & data requests"/);
  });
});

describe("Privacy nav removal — compliance backends preserved", () => {
  test("mandatory GDPR webhook topics remain configured", () => {
    const toml = read("shopify.app.staging-dev.toml");
    assert.match(toml, /customers\/data_request/);
    assert.match(toml, /customers\/redact/);
    assert.match(toml, /shop\/redact/);
  });

  test("gdpr compliance handlers still implement all three topics", () => {
    const gdpr = read("app/lib/gdpr-compliance.server.ts");
    assert.match(gdpr, /customers\/data_request/);
    assert.match(gdpr, /customers\/redact/);
    assert.match(gdpr, /shop\/redact/);
    assert.match(gdpr, /fulfillCustomerDataRequest|processComplianceWebhook/);
  });

  test("DSAR, retention server, and DPA modules remain", () => {
    assert.ok(fs.existsSync(path.join(repoRoot, "app/lib/gdpr-data-request.server.ts")));
    assert.ok(fs.existsSync(path.join(repoRoot, "app/lib/privacy-retention.server.ts")));
    assert.ok(fs.existsSync(path.join(repoRoot, "app/lib/merchant-agreement.server.ts")));
    assert.ok(fs.existsSync(path.join(repoRoot, "app/lib/merchant-agreement.ts")));
    assert.ok(fs.existsSync(path.join(repoRoot, "scripts/staging/privacy-retention-cleanup.cjs")));
    // Client-safe constants (doc paths / version) live in merchant-agreement.ts;
    // server module re-exports them for persistence callers.
    const agreementShared = read("app/lib/merchant-agreement.ts");
    assert.match(agreementShared, /\/app\/settings\?section=legal/);
    assert.match(agreementShared, /CURRENT_DPA_VERSION/);
    const agreementServer = read("app/lib/merchant-agreement.server.ts");
    assert.match(agreementServer, /from "\.\/merchant-agreement"/);
    assert.match(agreementServer, /CURRENT_DPA_VERSION/);
  });

  test("merchant DPA is never auto-accepted from Settings loader", () => {
    const settings = read("app/routes/app.settings.tsx");
    const loaderBlock = settings.slice(
      settings.indexOf("export const loader"),
      settings.indexOf("export const action"),
    );
    assert.doesNotMatch(loaderBlock, /recordMerchantDpaAcceptance/);
    assert.match(loaderBlock, /getMerchantDpaAcceptanceStatus/);
  });
});
