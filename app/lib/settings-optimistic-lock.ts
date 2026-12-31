/** Shared optimistic-lock helpers for Settings and translation saves. */

export function isStaleSettingsRevision(
  storedUpdatedAt: Date | string | null | undefined,
  clientRevision: string,
): boolean {
  const client = String(clientRevision || "").trim();
  if (!client || storedUpdatedAt == null) return false;
  const stored =
    storedUpdatedAt instanceof Date ? storedUpdatedAt.toISOString() : String(storedUpdatedAt);
  return stored !== client;
}

export function optimisticLockHeld(updatedCount: number): boolean {
  return updatedCount === 1;
}
