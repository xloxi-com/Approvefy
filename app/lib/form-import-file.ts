/**
 * Client-side helpers for the Form Configuration import drop zone.
 * Server-side schema validation remains in form-config-portable*.
 */

export type ImportFileClientErrorCode = "type" | "size" | "empty";

export type ImportFileClientResult =
  | { ok: true; file: File }
  | { ok: false; code: ImportFileClientErrorCode };

export function formatImportFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function isAcceptedImportJsonFile(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".json")) return true;
  const type = (file.type || "").toLowerCase();
  return type === "application/json" || type === "text/json";
}

export function validateImportFileClient(
  file: File | null | undefined,
  maxBytes: number,
): ImportFileClientResult {
  if (!file) return { ok: false, code: "empty" };
  if (!isAcceptedImportJsonFile(file)) return { ok: false, code: "type" };
  if (file.size > maxBytes) return { ok: false, code: "size" };
  return { ok: true, file };
}
