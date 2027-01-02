/**
 * Safe diagnostics for thrown values. Shopify auth often throws `Response`
 * objects, which are not `Error` instances and previously logged as
 * "Unknown error".
 */
export function formatUnknownThrown(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim();
    return message || error.name || "Error";
  }
  if (error instanceof Response) {
    const statusText = error.statusText.trim();
    return statusText
      ? `Response ${error.status} ${statusText}`
      : `Response ${error.status}`;
  }
  if (typeof error === "string" && error.trim()) return error.trim();
  return `Unknown error (${Object.prototype.toString.call(error)})`;
}
