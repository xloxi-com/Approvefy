/**
 * Merchant-visible legal documents must not expose infrastructure internals,
 * secrets, questionnaires, or engineering evidence. Accepted DPA text stays frozen.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const legalDocs = await loadTsModule("app/lib/legal-documents.ts");
const bundled = await loadTsModule("app/lib/workers-bundled-assets.generated.ts");

const MERCHANT_DRAFTS = [
  "docs/legal-publication/privacy.md",
  "docs/legal-publication/terms.md",
  "docs/legal-publication/dpa.md",
  "docs/legal-publication/subprocessors.md",
];

const FORBIDDEN_PATTERNS = [
  /approvefy\.vercel\.app/i,
  /\/api\/webhooks/i,
  /vercel\.json/i,
  /\bsin1\b/,
  /ap-southeast-1/i,
  /AES-256/i,
  /\bHMAC\b/,
  /enc:v2/i,
  /\bPITR\b/,
  /private-bucket/i,
  /env keys/i,
  /website id/i,
  /DATABASE_URL/,
  /SHOPIFY_API_SECRET/,
  /RESEND_API_KEY/,
  /APPROVEFY_ENCRYPTION_KEY/,
  /CRISP_WEBSITE_ID/,
  /owner-legal-questionnaire/i,
  /legal-publication\/internal/i,
  /docs\/policies\//i,
  /CURRENT_DPA_VERSION/,
  /customers\/data_request/,
  /shop\/redact/,
  /OAuth session tokens/i,
];

const ACCEPTED_DPA_SHA256 =
  "759d56040d58907766afd43e9b72a862edb6be2cb42b2b3c2b0463dfb1316d56";

describe("Legal confidentiality — merchant-visible drafts", () => {
  test("canonical drafts omit infrastructure internals, secrets, and engineering notes", () => {
    for (const rel of MERCHANT_DRAFTS) {
      const body = read(rel);
      assert.match(body, /Draft|pending/i);
      assert.doesNotMatch(body, /Published|Verified/);
      for (const pattern of FORBIDDEN_PATTERNS) {
        assert.equal(
          pattern.test(body),
          false,
          `${rel} matched a forbidden confidentiality pattern`,
        );
      }
    }
  });

  test("loaded in-app drafts match canonical sources and stay pending review", () => {
    const docs = legalDocs.loadLegalDocuments(repoRoot);
    assert.equal(docs.length, 4);
    for (const doc of docs) {
      const source = MERCHANT_DRAFTS.find((rel) => rel.endsWith(`${doc.id}.md`));
      assert.ok(source);
      assert.equal(doc.markdown, read(source));
      assert.equal(doc.reviewStatus, "pending_review");
      assert.doesNotMatch(JSON.stringify(doc), /docs\/legal-publication/);
      for (const pattern of FORBIDDEN_PATTERNS) {
        assert.equal(pattern.test(doc.markdown), false);
      }
    }
  });

  test("legal loader refuses internal, questionnaire, and traversal paths", () => {
    assert.equal(legalDocs.readLegalPublicationFile("../.env", repoRoot), "");
    assert.equal(
      legalDocs.readLegalPublicationFile("docs/approvefy-v2-owner-legal-questionnaire.md", repoRoot),
      "",
    );
    assert.equal(
      legalDocs.readLegalPublicationFile(
        "docs/legal-publication/internal/staff-access-control-policy.md",
        repoRoot,
      ),
      "",
    );
    assert.equal(
      legalDocs.readLegalPublicationFile("docs/legal-publication/README.md", repoRoot),
      "",
    );
    assert.ok(legalDocs.readLegalPublicationFile("docs/legal-publication/privacy.md", repoRoot).length > 400);
  });
});

describe("Legal confidentiality — bundle and accepted DPA freeze", () => {
  test("workers bundle includes only allowlisted publication files", () => {
    const keys = Object.keys(bundled.WORKERS_LEGAL_PUBLICATION_FILES).sort();
    assert.deepEqual(keys, [
      "docs/legal-publication/dpa.md",
      "docs/legal-publication/privacy.md",
      "docs/legal-publication/subprocessors.md",
      "docs/legal-publication/terms.md",
      "docs/legal-publication/versions/dpa-2026-12-08.v1.md",
    ]);
    const generated = read("app/lib/workers-bundled-assets.generated.ts");
    assert.doesNotMatch(generated, /legal-publication\/internal/);
    assert.doesNotMatch(generated, /owner-legal-questionnaire/);
    assert.doesNotMatch(generated, /legal-publication-checklist/);
    for (const rel of MERCHANT_DRAFTS) {
      assert.equal(bundled.WORKERS_LEGAL_PUBLICATION_FILES[rel], read(rel));
    }
  });

  test("accepted DPA 2026-12-08.v1 remains byte-identical", () => {
    const frozenPath = "docs/legal-publication/versions/dpa-2026-12-08.v1.md";
    const bytes = fs.readFileSync(path.join(repoRoot, frozenPath));
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    assert.equal(digest, ACCEPTED_DPA_SHA256);
    const accepted = legalDocs.loadAcceptedDpaDocument(repoRoot);
    assert.equal(accepted.version, "2026-12-08.v1");
    assert.equal(accepted.markdown, bytes.toString("utf8"));
    const draft = read("docs/legal-publication/dpa.md");
    assert.notEqual(draft, accepted.markdown);
    assert.match(draft, /does not replace `2026-12-08\.v1`/);
  });

  test("Settings Legal viewer still opens documents in-app", () => {
    const legalUi = read("app/components/SettingsLegalSection.tsx");
    assert.match(legalUi, /s-modal/);
    assert.match(legalUi, /s-scroll-box/);
    assert.doesNotMatch(legalUi, /target="_blank"/);
    assert.doesNotMatch(read("app/components/LegalDocumentBody.tsx"), /dangerouslySetInnerHTML/);
  });
});
