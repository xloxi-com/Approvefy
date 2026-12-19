/** Client-safe idempotency tag helpers (no Prisma). */

export const FORM_CREATE_IDEMPOTENCY_TAG_PREFIX = "_afy_idem:";

export function isFormCreateIdempotencyTag(tag: string): boolean {
  return String(tag || "").startsWith(FORM_CREATE_IDEMPOTENCY_TAG_PREFIX);
}

export function stripFormCreateIdempotencyTags(tags: unknown): string[] {
  let raw: string[] = [];
  if (Array.isArray(tags)) {
    raw = tags.map((t) => String(t).trim()).filter(Boolean);
  } else if (typeof tags === "string" && tags.trim()) {
    raw = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return raw.filter((t) => !isFormCreateIdempotencyTag(t));
}
