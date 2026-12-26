/**
 * In-app legal documents — canonical drafts, DPA version freeze, no external View navigation.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const legalDocs = await loadTsModule("app/lib/legal-documents.ts");
const agreement = await loadTsModule("app/lib/merchant-agreement.ts");
const legalUi = read("app/components/SettingsLegalSection.tsx");
const settings = read("app/routes/app.settings.tsx");

describe("In-app legal documents", () => {
  test("canonical drafts stay pending review and keep company identity", () => {
    const docs = legalDocs.loadLegalDocuments(repoRoot);
    assert.equal(docs.length, 4);
    assert.deepEqual(
      docs.map((doc) => doc.id),
      ["privacy", "terms", "dpa", "subprocessors"],
    );
    for (const doc of docs) {
      assert.ok(doc.markdown.length > 400);
      assert.match(doc.markdown, /XLOXI PVT LTD/);
      assert.match(doc.markdown, /approvefy@xloxi\.com/);
      assert.match(doc.markdown, /Kanagarayankulam South, Kanagarayankulam, Sri Lanka/);
      assert.equal(doc.reviewStatus, "pending_review");
      assert.match(doc.reviewStatusLabel, /Draft|pending review/i);
      assert.doesNotMatch(doc.reviewStatusLabel, /Published|Verified/);
      assert.match(doc.publicUrl, /^https:\/\/approvefy\.xloxi\.com\//);
      assert.doesNotMatch(JSON.stringify(doc), /docs\/legal-publication/);
    }
  });

  test("privacy draft preserves retention defaults and operator-gated production deletion", () => {
    const privacy = read("docs/legal-publication/privacy.md");
    assert.match(privacy, /365 days/);
    assert.match(privacy, /730 days/);
    assert.match(privacy, /90 days/);
    assert.match(privacy, /30 days/);
    assert.match(privacy, /operator-gated/);
    assert.match(privacy, /does \*\*not\*\* collect Shopify customer passwords/);
    assert.doesNotMatch(privacy, /Published|Verified/);
  });

  test("terms keep unresolved governing law, liability, and refund items open", () => {
    const terms = read("docs/legal-publication/terms.md");
    assert.match(terms, /OPEN/);
    assert.match(terms, /governing-law|Governing law/i);
    assert.match(terms, /lookback/i);
    assert.match(terms, /refund/i);
    assert.match(terms, /does \*\*not\*\* guarantee confidential catalog pricing/);
    assert.match(terms, /do \*\*not\*\* guarantee checkout enforcement/);
  });

  test("accepted DPA version text is frozen and not silently replaced", () => {
    assert.equal(agreement.CURRENT_DPA_VERSION, "2026-12-08.v1");
    const frozen = legalDocs.loadAcceptedDpaDocument(repoRoot);
    assert.equal(frozen.version, "2026-12-08.v1");
    assert.match(frozen.markdown, /2026-12-08\.v1/);
    assert.match(frozen.markdown, /never\*\* silent|never silent/i);
    const draft = read("docs/legal-publication/dpa.md");
    assert.match(draft, /does not replace `2026-12-08\.v1`/);
    assert.match(draft, /Pending owner and qualified legal review/);
    assert.notEqual(draft, frozen.markdown);
  });

  test("subprocessor draft does not treat Cloudflare migration or unverified vendors as complete", () => {
    const inventory = read("docs/legal-publication/subprocessors.md");
    assert.match(inventory, /Production migration is not completed/);
    assert.match(inventory, /Production enablement is not verified/);
    assert.match(inventory, /not automatically classified as an Approvefy subprocessor/);
    assert.match(inventory, /Merchant-configured SMTP/);
    assert.match(inventory, /Vercel/);
    assert.match(inventory, /Supabase/);
  });

  test("Settings Legal views documents in-app without external navigation", () => {
    assert.match(settings, /loadLegalDocuments/);
    assert.match(settings, /loadAcceptedDpaDocument/);
    assert.match(legalUi, /commandFor=\{DOCUMENT_MODAL_ID\}/);
    assert.match(legalUi, /s-scroll-box/);
    assert.match(legalUi, /ui\.viewLabel/);
    assert.doesNotMatch(legalUi, /target="_blank"/);
    assert.doesNotMatch(legalUi, /https:\/\/approvefy\.xloxi\.com/);
    assert.match(read("docs/legal-publication/README.md"), /https:\/\/approvefy\.xloxi\.com\/privacy/);
  });

  test("DPA acceptance remains explicit and never automatic", () => {
    assert.match(legalUi, /acceptDpa/);
    assert.match(legalUi, /confirmDpa/);
    assert.match(settings, /recordMerchantDpaAcceptance/);
    const loaderBlock = settings.slice(
      settings.indexOf("export const loader"),
      settings.indexOf("export const action"),
    );
    assert.doesNotMatch(loaderBlock, /recordMerchantDpaAcceptance/);
  });
});
