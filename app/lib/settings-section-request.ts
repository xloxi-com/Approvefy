/**
 * Settings section fetches are request-fenced so a slower older language
 * response cannot overwrite the currently selected form. Compatible with
 * both the Vercel/Node and Cloudflare Workers runtimes.
 */

export function sanitizeSettingsSectionRequestId(raw: string | null | undefined): string {
  const value = String(raw || "").trim();
  return /^[A-Za-z0-9_-]{1,32}$/.test(value) ? value : "";
}

export function sanitizeSettingsSectionFormId(raw: string | null | undefined): string {
  const value = String(raw || "").trim();
  return /^[A-Za-z0-9_-]{1,80}$/.test(value) ? value : "";
}

export function shouldApplySettingsSectionPayload(input: {
  payloadRid?: string | null;
  payloadPart?: string | null;
  payloadTf?: string | null;
  expectedRid: string;
  expectedPart: string;
  expectedTf: string;
}): boolean {
  if (!input.expectedRid || input.payloadRid !== input.expectedRid) return false;
  if (!input.expectedPart || input.payloadPart !== input.expectedPart) return false;
  if (input.expectedPart === "language") {
    return String(input.payloadTf || "") === String(input.expectedTf || "");
  }
  return true;
}
