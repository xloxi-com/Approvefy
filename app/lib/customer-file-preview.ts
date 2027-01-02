// Only allow the same raster images and PDF types as the authenticated download proxy.
export function canPreviewCustomerFile(mime: string): boolean {
  return /^(application\/pdf|image\/jpeg|image\/png)$/.test(mime.trim().toLowerCase());
}

export async function fetchCustomerFilePreview(proxyUrl: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(proxyUrl, { credentials: "include", signal, cache: "no-store" });
  // Shopify authentication bounces may return HTML with HTTP 200. Never render them.
  if (!response.ok || !canPreviewCustomerFile(response.headers.get("content-type") ?? "")) {
    throw new Error("File preview unavailable");
  }
  const blob = await response.blob();
  if (!blob.size || !canPreviewCustomerFile(blob.type)) throw new Error("File preview unavailable");
  return blob;
}
