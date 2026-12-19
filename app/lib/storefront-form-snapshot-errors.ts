/** Pure helpers for StorefrontFormSnapshot publish error classification (safe for client/tests). */

/** Permanent GraphQL / metafield failures that must not be blindly retried. */
export function isPermanentSnapshotPublishError(message: string, codes: string[] = []): boolean {
  const blob = `${codes.join(" ")} ${message}`.toLowerCase();
  return (
    /\binvalid\b/.test(blob) ||
    /\baccess[_\s-]?denied\b/.test(blob) ||
    /\bforbidden\b/.test(blob) ||
    /\bunauthorized\b/.test(blob) ||
    /not permitted/.test(blob) ||
    /access control/.test(blob) ||
    /app is not approved/.test(blob) ||
    /missing metafield owner/.test(blob) ||
    /missing shop/.test(blob) ||
    /no form configuration/.test(blob) ||
    /not found for this shop/.test(blob) ||
    /exceeds \d+ chars/.test(blob) ||
    /admin graphql client unavailable/.test(blob)
  );
}

export function isTransientSnapshotPublishError(message: string, codes: string[] = []): boolean {
  if (isPermanentSnapshotPublishError(message, codes)) return false;
  const blob = `${codes.join(" ")} ${message}`.toLowerCase();
  return (
    /throttl/.test(blob) ||
    /rate.?limit/.test(blob) ||
    /timeout/.test(blob) ||
    /temporar/.test(blob) ||
    /503/.test(blob) ||
    /502/.test(blob) ||
    /504/.test(blob) ||
    /econnreset/.test(blob) ||
    /fetch failed/.test(blob) ||
    /network/.test(blob) ||
    /compare.?digest/.test(blob) ||
    /\bstale\b/.test(blob) ||
    /concurrent/.test(blob)
  );
}

export function sanitizeSnapshotPublishError(message: string): string {
  return String(message || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED]")
    .slice(0, 500);
}
