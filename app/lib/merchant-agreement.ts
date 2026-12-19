/**
 * Client-safe merchant agreement (DPA) constants and types.
 * Server persistence stays in `merchant-agreement.server.ts`.
 */

/** Current DPA document version — bump when docs/policies/merchant-dpa.md materially changes. */
export const CURRENT_DPA_VERSION = "2026-12-08.v1";
export const DPA_AGREEMENT_TYPE = "dpa" as const;

export const MERCHANT_AGREEMENT_DOC_PATHS = {
  dpa: "/app/settings?section=legal#merchant-dpa",
  privacyPolicy: "/app/settings?section=legal#privacy-policy",
  terms: "/app/settings?section=legal#privacy-policy",
} as const;

export type MerchantDpaAcceptanceStatus = {
  shop: string;
  currentVersion: string;
  accepted: boolean;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  actorId: string | null;
};
