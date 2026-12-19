/**
 * Persisted sentinel for an intentionally empty copy field.
 * Survives JSON / trim and is distinct from missing ("").
 * Never shown in the editor UI or outbound email body.
 */
export const INTENTIONAL_EMPTY_EMAIL_COPY = "__APPROVEFY_EMPTY__";

export function isIntentionalEmptyEmailCopy(value: string | null | undefined): boolean {
  return (value ?? "").trim() === INTENTIONAL_EMPTY_EMAIL_COPY;
}
