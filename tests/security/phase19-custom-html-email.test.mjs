/**
 * Phase 19 — Full custom HTML email templates (mode, sanitize, render parity).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const fixture = read("tests/fixtures/email-custom-html/approval-full-document.html");
const fullHtml = await loadTsModule("app/lib/email-v2/full-html.ts");
const sanitizeFull = await loadTsModule("app/lib/email-v2/sanitize-full-email.ts");
const sanitizeRich = await loadTsModule("app/lib/email-v2/sanitize.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const liquid = await loadTsModule("app/lib/liquid-placeholders.ts");
const variables = await loadTsModule("app/lib/email-v2/variables.ts");
const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const preview = read("app/components/email-templates/EmailLivePreview.tsx");
const persist = read("app/lib/email-customizer.server.ts");
const outbound = read("app/lib/email-v2/outbound-render.server.ts");

const brand = {
  shopName: "Acme Wholesale",
  logoUrl: "",
  primaryColor: "#111827",
  contactEmail: "hello@example.com",
  shopUrl: "https://acme.example",
  secondaryColor: "",
  slogan: "",
};

const sampleVars = {
  shopName: "Acme Wholesale",
  shopUrl: "https://acme.example",
  customerFirstName: "Jordan",
  customerEmail: "jordan@example.com",
  email: "jordan@example.com",
  activationUrl: "https://example.com/account/activate?token=abc",
};

test("fixture is recognized as a full-document email", () => {
  assert.equal(fullHtml.isFullDocumentEmailHtml(fixture), true);
  assert.equal(fullHtml.isFullDocumentEmailHtml("<p>Hello</p>"), false);
});

test("existing full HTML without mode auto-selects customHtml", () => {
  const mode = fullHtml.resolveEmailBodyMode("approval", {
    approveEmailBody: fixture,
  });
  assert.equal(mode, "customHtml");
});

test("explicit visual mode is respected when set", () => {
  assert.equal(
    fullHtml.resolveEmailBodyMode("approval", {
      approveEmailBody: fixture,
      approveEmailBodyMode: "visual",
    }),
    "visual",
  );
});

test("full-document sanitizer preserves layout CSS, tables, CTA, and preheader", () => {
  const out = sanitizeFull.sanitizeFullEmailHtml(fixture);
  assert.match(out, /<!DOCTYPE html>/i);
  assert.match(out, /<style[\s>]/i);
  assert.match(out, /@media only screen/i);
  assert.match(out, /role="presentation"/i);
  assert.match(out, /#16a34a/);
  assert.match(out, /border-radius:\s*8px/);
  assert.match(out, /email-preheader|display:\s*none/i);
  assert.match(out, /Sign in to your account/);
  assert.match(out, /\{\{\s*account_url\s*\}\}/);
  assert.match(out, /Green approval icon|circle cx="12"/i);
});

test("full-document sanitizer rejects active content", () => {
  const hostile = `<!DOCTYPE html><html><body>
    <script>alert(1)</script>
    <img src=x onerror="alert(1)" />
    <a href="javascript:alert(1)">x</a>
    <iframe src="https://evil.example"></iframe>
    <form action="https://evil.example"><input/></form>
    <meta http-equiv="refresh" content="0;url=https://evil.example" />
    <style>body{background:expression(alert(1));}@import url('https://evil.example/x.css');</style>
  </body></html>`;
  const out = sanitizeFull.sanitizeFullEmailHtml(hostile);
  assert.doesNotMatch(out, /<script/i);
  assert.doesNotMatch(out, /onerror=/i);
  assert.doesNotMatch(out, /javascript:/i);
  assert.doesNotMatch(out, /<iframe/i);
  assert.doesNotMatch(out, /<form/i);
  assert.doesNotMatch(out, /http-equiv=["']?refresh/i);
  assert.doesNotMatch(out, /expression\s*\(/i);
  assert.match(out, /\/\* blocked \*\//);
  assert.equal(sanitizeFull.fullEmailHtmlLooksHostile(hostile), true);
});

test("rich-text sanitizer must not be used as the full-document pipeline", () => {
  const rich = sanitizeRich.sanitizeMerchantHtml(fixture);
  // Fragment sanitizer destroys email document chrome (styles, SVG icon, CTA colors).
  assert.doesNotMatch(rich, /<style[\s>]/i);
  assert.doesNotMatch(rich, /#16a34a/);
  assert.doesNotMatch(rich, /<svg[\s>]/i);
  assert.ok(rich.length < fixture.length * 0.85);
});

test("customHtml resolve + render does not wrap with Approvefy chrome", () => {
  const cas = {
    emailOnApprove: true,
    approveEmailSubject: "Approved — {{ shop_name }}",
    approveEmailBody: fixture,
    approveEmailBodyMode: "customHtml",
    approveEmailHeaderTitle: "Should not appear",
    approveEmailButtonText: "Default Sign in",
  };
  const model = resolve.resolveEmailRenderModel("approval", cas, null, brand, { locale: "en" });
  assert.equal(model.bodyMode, "customHtml");
  assert.ok(model.fullHtmlDocument && model.fullHtmlDocument.length > 500);
  assert.equal(model.showCta, false);
  assert.equal(model.showPoweredBy, false);
  assert.equal(model.bodyHtml, "");

  const html = render.renderEmailHtml(model);
  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /#16a34a/);
  assert.match(html, /Sign in to your account/);
  assert.doesNotMatch(html, /Should not appear/);
  assert.doesNotMatch(html, /Default Sign in/);
  assert.doesNotMatch(html, /Powered by/i);
  // Default Approvefy wrapper brand band should not be forced on top.
  assert.equal((html.match(/Sign in to your account/g) || []).length, 1);
});

test("variable aliases resolve for preview/outbound shared liquid path", () => {
  const replaced = liquid.replaceLiquidPlaceholders(fixture, sampleVars, { escapeValues: true });
  assert.match(replaced, /Acme Wholesale/);
  assert.match(replaced, /Hello Jordan/);
  assert.match(replaced, /https:\/\/example\.com\/account\/activate/);
  assert.doesNotMatch(replaced, /\{\{\s*shop_name\s*\}\}/);
  assert.doesNotMatch(replaced, /\{\{\s*customer_first_name\s*\}\}/);
  assert.doesNotMatch(replaced, /\{\{\s*account_url\s*\}\}/);
  assert.deepEqual(variables.findUnknownVariables("{{ shop_name }} {{ account_url }} {{ nope }}"), [
    "{{ nope }}",
  ]);
});

test("desktop and mobile use the same custom HTML template", () => {
  const cas = {
    approveEmailBody: fixture,
    approveEmailBodyMode: "customHtml",
    approveEmailSubject: "Approved",
  };
  const model = resolve.resolveEmailRenderModel("approval", cas, null, brand);
  const html = render.renderEmailHtml(model);
  // Width is a preview chrome concern; template bytes are identical.
  assert.equal(html, model.fullHtmlDocument);
  assert.match(html, /max-width:\s*600px/i);
  assert.match(html, /@media only screen and \(max-width:\s*620px\)/i);
});

test("visual rich-text path still wraps message content", () => {
  const cas = {
    approveEmailSubject: "Hi",
    approveEmailBody: "<p>Welcome {{ customer.first_name }}</p>",
    approveEmailBodyMode: "visual",
    approveEmailHeaderTitle: "Account approved",
    approveEmailButtonText: "Sign in",
    approveEmailButtonUrl: "{{ activation_url }}",
  };
  const model = resolve.resolveEmailRenderModel("approval", cas, null, brand);
  assert.equal(model.bodyMode, "visual");
  const html = render.renderEmailHtml(model);
  assert.match(html, /Welcome \{\{\s*customer\.first_name\s*\}\}/);
  assert.match(html, /Account approved/);
  assert.match(html, /Sign in/);
});

test("workspace exposes Visual | Custom HTML and hides visual-only fields in custom mode", () => {
  assert.match(workspace, /requestBodyMode\("visual"\)/);
  assert.match(workspace, /requestBodyMode\("customHtml"\)/);
  assert.match(workspace, /customHtmlInfo/);
  assert.match(workspace, /htmlSourceRef/);
  assert.match(workspace, /isCustomHtml \?/);
  assert.match(workspace, /modeSwitchHeading/);
  // Legacy overwrite banner gated off custom HTML mode
  assert.match(workspace, /!isCustomHtml/);
});

test("preview iframe uses empty sandbox for custom HTML (no scripts / no same-origin)", () => {
  assert.match(preview, /isCustomHtml \? "" : "allow-same-origin"/);
  assert.match(preview, /fullHtmlDocument/);
  assert.match(preview, /sanitizeFullEmailHtml/);
  assert.match(preview, /referrerPolicy="no-referrer"/);
});

test("persist and outbound keep custom HTML on the full-document pipeline", () => {
  assert.match(persist, /sanitizeFullEmailHtml/);
  assert.match(persist, /approveEmailBodyMode/);
  assert.match(persist, /nextMode === "customHtml"/);
  assert.match(outbound, /fullHtmlDocument/);
  assert.match(outbound, /sanitizeFullEmailHtml/);
});

test("intentional empty visual message stays empty (regression)", async () => {
  const emptyCopy = await loadTsModule("app/lib/email-v2/empty-copy.ts");
  const cas = {
    approveEmailSubject: "Subject",
    approveEmailBody: emptyCopy.INTENTIONAL_EMPTY_EMAIL_COPY,
    approveEmailBodyMode: "visual",
    approveEmailHeaderTitle: "Heading",
  };
  const model = resolve.resolveEmailRenderModel("approval", cas, null, brand);
  assert.equal(model.bodyHtml.trim(), "");
  const html = render.renderEmailHtml(model);
  assert.doesNotMatch(html, /Hello \{\{\s*customer\.first_name/);
});
