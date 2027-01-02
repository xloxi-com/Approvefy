/**
 * Privacy compliance UI regression — Settings → Legal (standalone Privacy page removed).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const settingsRoute = read("app/routes/app.settings.tsx");
const legalUi = read("app/components/SettingsLegalSection.tsx");
const legalI18n = read("app/lib/settings-legal-ui-i18n.ts");
const privacyRoute = read("app/routes/app.privacy.tsx");
const privacySettings = await loadTsModule("app/lib/privacy-settings.ts");
const policyLinks = await loadTsModule("app/lib/privacy-policy-links.ts");

describe("Privacy UI — defaults and save contract preserved (server)", () => {
  test("default retention windows match merchant-facing values", () => {
    const d = privacySettings.DEFAULT_PRIVACY_SETTINGS;
    assert.equal(d.rejectedRetentionDays, 365);
    assert.equal(d.pendingRetentionDays, 730);
    assert.equal(d.accessLogRetentionDays, 90);
    assert.equal(d.gdprPackageRetentionDays, 30);
    assert.equal(d.uploadIntentRetentionDays, 30);
    assert.equal(d.showAutoApprovalOptOut, true);
    assert.equal(d.preserveApprovedRegistrations, true);
  });

  test("parsePrivacySettings keeps checkbox semantics", () => {
    const on = privacySettings.parsePrivacySettings({
      showAutoApprovalOptOut: true,
      preserveApprovedRegistrations: true,
    });
    assert.equal(on.showAutoApprovalOptOut, true);
    assert.equal(on.preserveApprovedRegistrations, true);

    const offOpt = privacySettings.parsePrivacySettings({
      showAutoApprovalOptOut: false,
      preserveApprovedRegistrations: false,
    });
    assert.equal(offOpt.showAutoApprovalOptOut, false);
    assert.equal(offOpt.preserveApprovedRegistrations, false);
  });
});

describe("Privacy UI — DPA and DSAR protections unchanged", () => {
  test("DPA requires explicit confirm and never auto-accepts", () => {
    assert.match(legalUi, /acceptDpa|confirmDpa/);
    assert.match(legalUi, /confirmDpaLabel|confirmDpa/);
    assert.match(legalI18n, /I am authorized for/);
    assert.match(settingsRoute, /recordMerchantDpaAcceptance/);
    assert.doesNotMatch(legalUi, /auto-accept|autoAccept|acceptOnLoad/i);
    assert.match(privacyRoute, /acceptDpa/);
  });

  test("DSAR download remains authenticated package path", () => {
    assert.match(legalUi, /downloadDsar/);
    assert.match(settingsRoute, /downloadDsarPackageForMerchant/);
    assert.match(legalUi, /downloadPackageLabel|downloadDsar/);
    assert.match(legalI18n, /Download secure package/);
    assert.match(legalUi, /s-empty-state/);
  });
});

describe("Privacy UI — retention cleanup not in merchant Legal UI", () => {
  test("merchant Legal UI has no cleanup execute controls", () => {
    assert.doesNotMatch(legalUi, /retentionDryRun|retentionExecute|Run cleanup/);
    assert.doesNotMatch(
      privacyRoute,
      /intent === "retentionDryRun"|intent === "retentionExecute"|intent === "savePrivacy"/,
    );
  });

  test("isPrivacyRetentionExecuteAllowed still gates staging execute for CLI/server", () => {
    assert.equal(
      policyLinks.isPrivacyRetentionExecuteAllowed({
        DATABASE_URL: "postgresql://user:pass@db.example.com:5432/prod",
      }),
      false,
    );
    assert.equal(
      policyLinks.isPrivacyRetentionExecuteAllowed({
        DATABASE_URL: "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging",
      }),
      true,
    );
  });
});

describe("Privacy UI — policy links never invent paths or hide incomplete status", () => {
  test("buildPrivacyPolicyLinks uses configured URLs only", () => {
    const links = policyLinks.buildPrivacyPolicyLinks(repoRoot);
    assert.ok(links.length >= 4);
    for (const link of links) {
      assert.ok(link.title);
      assert.ok(link.url === null || /^https:\/\//.test(link.url));
      assert.ok(["ready", "unpublished", "incomplete"].includes(link.status));
      assert.doesNotMatch(link.title, /docs\/policies/);
      if (link.url) {
        assert.match(link.url, /^https:\/\/approvefy\.xloxi\.com\//);
        assert.doesNotMatch(link.url, /xloxi\.com\/approvefy\//);
      }
    }
  });

  test("Legal UI does not render repository policy paths", () => {
    assert.doesNotMatch(legalUi, /docs\/policies\//);
    assert.doesNotMatch(legalUi, /merchant-dpa\.md/);
    assert.match(settingsRoute, /buildPrivacyPolicyLinks/);
  });
});

describe("Privacy UI — Settings Legal layout", () => {
  test("Settings hosts Legal section component", () => {
    assert.match(settingsRoute, /SettingsLegalSection/);
    assert.match(settingsRoute, /activeMainSectionId === "legal"/);
    assert.match(legalI18n, /Merchant Data Processing Agreement/);
    assert.match(legalI18n, /Customer data requests/);
    assert.match(legalUi, /ui\.documentsHeading/);
    assert.match(legalUi, /ui\.viewLabel/);
    assert.match(legalUi, /s-modal/);
    assert.doesNotMatch(legalUi, /target="_blank"/);
    assert.doesNotMatch(legalUi, /href=\{dpaReviewUrl\}|href=\{link\.url\}/);
  });
});
