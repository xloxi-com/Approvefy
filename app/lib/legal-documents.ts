/**
 * Canonical legal document loader for Settings → Legal.
 * Reads only allowlisted docs/legal-publication sources. Never invents URLs or exposes repo paths in UI data.
 */
import fs from "node:fs";
import path from "node:path";
import type { LegalDocumentId, LegalDocumentView } from "./legal-document-types";
import { CURRENT_DPA_VERSION } from "./merchant-agreement";
import {
  APPROVEFY_CANONICAL_ORIGIN,
  CONFIGURED_PRIVACY_POLICY_DEFS,
} from "./privacy-policy-links";
import { WORKERS_LEGAL_PUBLICATION_FILES } from "./workers-bundled-assets.generated";

export type { LegalDocumentId, LegalDocumentView };

const ACCEPTED_DPA_REL = `docs/legal-publication/versions/dpa-${CURRENT_DPA_VERSION}.md`;

const ALLOWED_LEGAL_PUBLICATION_FILES = new Set([
  "docs/legal-publication/privacy.md",
  "docs/legal-publication/terms.md",
  "docs/legal-publication/dpa.md",
  "docs/legal-publication/subprocessors.md",
  ACCEPTED_DPA_REL,
]);

function isWorkersLegalRuntime(): boolean {
  if ((process.env.APPROVEFY_RUNTIME || "").trim().toLowerCase() === "cloudflare") {
    return true;
  }
  const userAgent =
    typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  return userAgent === "Cloudflare-Workers";
}

function normalizeLegalRel(sourceRel: string): string {
  return String(sourceRel || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .trim();
}

function isAllowedLegalPublicationFile(sourceRel: string): boolean {
  const normalized = normalizeLegalRel(sourceRel);
  if (!normalized || normalized.includes("..") || path.isAbsolute(normalized)) {
    return false;
  }
  return ALLOWED_LEGAL_PUBLICATION_FILES.has(normalized);
}

export function readLegalPublicationFile(
  sourceRel: string,
  repoRoot: string = process.cwd(),
): string {
  const normalized = normalizeLegalRel(sourceRel);
  if (!isAllowedLegalPublicationFile(normalized)) return "";
  try {
    if (isWorkersLegalRuntime()) {
      return WORKERS_LEGAL_PUBLICATION_FILES[normalized] || "";
    }
    const abs = path.resolve(repoRoot, normalized);
    const allowedRoot = path.resolve(repoRoot, "docs", "legal-publication");
    if (abs !== allowedRoot && !abs.startsWith(allowedRoot + path.sep)) return "";
    if (fs.existsSync(abs)) return fs.readFileSync(abs, "utf8");
  } catch {
    return "";
  }
  return "";
}

function firstMatch(body: string, pattern: RegExp, fallback: string): string {
  const match = body.match(pattern);
  return (match?.[1] || fallback).replace(/[`*]/g, "").trim() || fallback;
}

function reviewStatusFor(body: string): Pick<LegalDocumentView, "reviewStatus" | "reviewStatusLabel"> {
  if (/pending owner and qualified legal review|pending review|pending publication|not published|not activated/i.test(body)) {
    return { reviewStatus: "pending_review", reviewStatusLabel: "Draft — pending review" };
  }
  return { reviewStatus: "draft", reviewStatusLabel: "Draft" };
}

function toDocumentView(
  id: LegalDocumentView["id"],
  title: string,
  markdown: string,
  publicUrl: string | null,
  versionFallback: string,
): LegalDocumentView {
  const review = reviewStatusFor(markdown);
  return {
    id,
    title,
    version: firstMatch(
      markdown,
      /\*\*(?:Agreement )?Version:\*\*\s*\**`?([^`*\n]+)`?\**/i,
      versionFallback,
    ),
    effectiveDate: firstMatch(
      markdown,
      /\*\*Effective date:\*\*\s*([^*\n]+)/i,
      "pending publication",
    ),
    reviewStatus: review.reviewStatus,
    reviewStatusLabel: review.reviewStatusLabel,
    markdown,
    publicUrl,
  };
}

export function loadLegalDocuments(repoRoot: string = process.cwd()): LegalDocumentView[] {
  return CONFIGURED_PRIVACY_POLICY_DEFS.map((def) => {
    const markdown = readLegalPublicationFile(def.sourceRel, repoRoot);
    return toDocumentView(
      def.id as LegalDocumentId,
      def.title,
      markdown,
      def.url,
      "2026-12-08.v1",
    );
  });
}

export function loadAcceptedDpaDocument(repoRoot: string = process.cwd()): LegalDocumentView {
  const markdown = readLegalPublicationFile(ACCEPTED_DPA_REL, repoRoot);
  return toDocumentView(
    "dpa-accepted",
    "Merchant Data Processing Agreement",
    markdown,
    `${APPROVEFY_CANONICAL_ORIGIN}/dpa`,
    CURRENT_DPA_VERSION,
  );
}

export { ACCEPTED_DPA_REL, ALLOWED_LEGAL_PUBLICATION_FILES };
