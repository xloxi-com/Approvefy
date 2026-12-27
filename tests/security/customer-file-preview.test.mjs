import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const { canPreviewCustomerFile, fetchCustomerFilePreview } = await loadTsModule("app/lib/customer-file-preview.ts");

test("file preview accepts only the proxy's inline document types", () => {
  for (const mime of ["application/pdf", "image/png", "image/jpeg"]) assert.equal(canPreviewCustomerFile(mime), true);
  for (const mime of ["text/html", "image/svg+xml", "application/octet-stream", ""]) assert.equal(canPreviewCustomerFile(mime), false);
});

test("preview requests the authenticated file, not a public URL, and rejects auth bounces and errors", async (t) => {
  const signal = new AbortController().signal;
  const path = "/app/download-file?registrationId=test&inline=1";
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, path);
    assert.equal(options.credentials, "include");
    assert.equal(options.cache, "no-store");
    assert.equal(options.signal, signal);
    return new Response("%PDF-1.4", { headers: { "content-type": "application/pdf" } });
  });
  const pdf = await fetchCustomerFilePreview(path, signal);
  assert.equal(pdf.type, "application/pdf");
  for (const [status, mime, body] of [
    [200, "text/html", "<html>Login</html>"],
    [403, "application/pdf", "denied"],
    [404, "application/pdf", "missing"],
    [200, "image/svg+xml", "<svg/>"],
    [200, "application/pdf", ""],
  ]) {
    mock.mock.mockImplementation(async () => new Response(body, { status, headers: { "content-type": mime } }));
    await assert.rejects(fetchCustomerFilePreview(path, signal), /File preview unavailable/);
  }
});
