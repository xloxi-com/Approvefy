/**
 * Phase 17 — Pure privacy / retention settings (safe for client + server).
 * Stored in AppSettings.privacySettings JSON; defaults applied when null/partial.
 */

export const PRIVACY_SETTINGS_SCHEMA_VERSION = 1 as const;

export type PrivacySettings = {
  schemaVersion: typeof PRIVACY_SETTINGS_SCHEMA_VERSION;
  /**
   * Days to retain rejected/denied registrations before eligible for cleanup.
   * Null = retain until GDPR redact / uninstall / merchant delete.
   */
  rejectedRetentionDays: number | null;
  /**
   * Days to retain abandoned pending registrations (never reviewed).
   * Null = retain until redact/uninstall. Never deletes pending younger than this.
   */
  pendingRetentionDays: number | null;
  /** Days to retain soft-deleted / orphan upload intents after cleanupEligibleAt. */
  uploadIntentRetentionDays: number;
  /** Days to retain PersonalDataAccessLog rows. */
  accessLogRetentionDays: number;
  /** Days GDPR DSAR encrypted packages remain downloadable. */
  gdprPackageRetentionDays: number;
  /**
   * When true, storefront shows opt-out of automated approval for auto/conditional modes.
   * Default true — required for significant automated decisions.
   */
  showAutoApprovalOptOut: boolean;
  /** Approved / verified registrations are never auto-deleted by retention jobs. */
  preserveApprovedRegistrations: boolean;
};

export const DEFAULT_PRIVACY_SETTINGS: Readonly<PrivacySettings> = Object.freeze({
  schemaVersion: PRIVACY_SETTINGS_SCHEMA_VERSION,
  rejectedRetentionDays: 365,
  pendingRetentionDays: 730,
  uploadIntentRetentionDays: 30,
  accessLogRetentionDays: 90,
  gdprPackageRetentionDays: 30,
  showAutoApprovalOptOut: true,
  preserveApprovedRegistrations: true,
});

function clampDays(raw: unknown, fallback: number | null, min: number, max: number): number | null {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  if (n <= 0) return null;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function parsePrivacySettings(raw: unknown): PrivacySettings {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    schemaVersion: PRIVACY_SETTINGS_SCHEMA_VERSION,
    rejectedRetentionDays: clampDays(
      obj.rejectedRetentionDays,
      DEFAULT_PRIVACY_SETTINGS.rejectedRetentionDays,
      30,
      3650,
    ),
    pendingRetentionDays: clampDays(
      obj.pendingRetentionDays,
      DEFAULT_PRIVACY_SETTINGS.pendingRetentionDays,
      30,
      3650,
    ),
    uploadIntentRetentionDays:
      clampDays(
        obj.uploadIntentRetentionDays,
        DEFAULT_PRIVACY_SETTINGS.uploadIntentRetentionDays,
        1,
        365,
      ) ?? DEFAULT_PRIVACY_SETTINGS.uploadIntentRetentionDays,
    accessLogRetentionDays:
      clampDays(
        obj.accessLogRetentionDays,
        DEFAULT_PRIVACY_SETTINGS.accessLogRetentionDays,
        30,
        730,
      ) ?? DEFAULT_PRIVACY_SETTINGS.accessLogRetentionDays,
    gdprPackageRetentionDays:
      clampDays(
        obj.gdprPackageRetentionDays,
        DEFAULT_PRIVACY_SETTINGS.gdprPackageRetentionDays,
        7,
        90,
      ) ?? DEFAULT_PRIVACY_SETTINGS.gdprPackageRetentionDays,
    showAutoApprovalOptOut:
      obj.showAutoApprovalOptOut === undefined
        ? DEFAULT_PRIVACY_SETTINGS.showAutoApprovalOptOut
        : Boolean(obj.showAutoApprovalOptOut),
    preserveApprovedRegistrations:
      obj.preserveApprovedRegistrations === undefined
        ? DEFAULT_PRIVACY_SETTINGS.preserveApprovedRegistrations
        : Boolean(obj.preserveApprovedRegistrations),
  };
}

/** Internal customData key — customer opted out of automated approval for this submission. */
export const AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY = "_approvefyOptOutAutoApproval";

export function registrationOptedOutOfAutoApproval(customData: unknown): boolean {
  if (!customData || typeof customData !== "object" || Array.isArray(customData)) return false;
  const v = (customData as Record<string, unknown>)[AUTO_APPROVAL_OPT_OUT_CUSTOM_DATA_KEY];
  if (v === true || v === 1 || v === "1" || v === "true" || v === "yes" || v === "on") return true;
  return false;
}
