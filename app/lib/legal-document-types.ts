export type LegalDocumentId = "privacy" | "terms" | "dpa" | "subprocessors";

export type LegalDocumentView = {
  id: LegalDocumentId | "dpa-accepted";
  title: string;
  version: string;
  effectiveDate: string;
  reviewStatus: "draft" | "pending_review";
  reviewStatusLabel: string;
  markdown: string;
  publicUrl: string | null;
};
