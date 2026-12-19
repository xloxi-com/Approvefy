import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();
const layouts = await loadTsModule("app/lib/email-v2/layouts.ts");
const copy = await loadTsModule("app/lib/email-v2/default-copy.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const variables = await loadTsModule("app/lib/email-v2/variables.ts");
const notifications = await loadTsModule("app/lib/email-v2/types.ts");
const ui = await loadTsModule("app/lib/email-management-ui-i18n.ts");

const LANGS = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];

test("exactly five layouts share one renderer", () => {
  assert.deepEqual(
    layouts.EMAIL_LAYOUTS.map((layout) => layout.id),
    ["minimal", "modern", "corporate", "elegant", "bold"],
  );
  assert.equal(layouts.resolveLayoutId(""), "minimal");
  assert.equal(layouts.resolveLayoutId("signature"), "modern");
  assert.equal(layouts.resolveLayoutId("unknown-design"), "minimal");
  const html = render.renderEmailHtml(
    resolve.resolveEmailRenderModel("approval", {}, null, null, { locale: "en" }),
  );
  assert.match(html, /<table\b/);
  assert.match(html, /max-width:600px/);
  assert.doesNotMatch(html, /<script|javascript:|tailwind/i);
});

test("every supported notification renders html and plain text", () => {
  assert.deepEqual(
    notifications.EMAIL_NOTIFICATIONS.map((item) => item.kind),
    ["approval", "rejection"],
  );
  for (const item of notifications.EMAIL_NOTIFICATIONS) {
    const model = resolve.resolveEmailRenderModel(item.kind, {}, null, {
      shopName: "Northwind",
      logoUrl: "",
      primaryColor: "#18181b",
    }, { locale: "en" });
    const html = render.renderEmailHtml(model);
    const text = render.renderEmailText(model);
    assert.match(html, /Northwind|Account approved|Registration update|approved|registration/i);
    assert.match(text, /Northwind|approved|Registration|Hello/i);
    assert.doesNotMatch(html, /<script/i);
  }
});

test("custom merchant copy wins and unknown variables stay", () => {
  const model = resolve.resolveEmailRenderModel(
    "approval",
    {
      approveEmailSubject: "Hello {{ customer.nickname }}",
      approveEmailBody: "Body for {{ customer.first_name }}",
      approveEmailHeaderTitle: "Custom heading",
    },
    { subject: "Template subject", bodyHtml: "<p>Template</p>" },
    null,
    { locale: "fr" },
  );
  assert.equal(model.subject, "Hello {{ customer.nickname }}");
  assert.match(model.bodyHtml, /Body for/);
  assert.equal(variables.findUnknownVariables(model.subject).length, 1);
  assert.equal(variables.sanitizeEmailSubject("Hello\r\nBcc: x"), "Hello Bcc: x");
  assert.equal(variables.subjectHasHeaderInjection("Hello\nthere"), true);
});

test("legacy design ids map without replacing saved content", () => {
  const model = resolve.resolveEmailRenderModel(
    "rejection",
    {
      rejectEmailDesignId: "signature",
      rejectEmailSubject: "Merchant rejection subject",
      rejectEmailBody: "<p>Kept body</p><script>alert(1)</script>",
    },
    null,
    null,
  );
  assert.equal(model.layoutId, "modern");
  assert.equal(model.subject, "Merchant rejection subject");
  assert.match(model.bodyHtml, /Kept body/);
  assert.doesNotMatch(model.bodyHtml, /<script/i);
});

test("branding validation rejects bad colors, svg logos, and unsafe urls", () => {
  const good = branding.brandingFromLayout("minimal", { shopName: "Northwind" });
  assert.equal(branding.validateEmailBranding(good), null);
  assert.match(branding.validateEmailBranding({ ...good, primaryColor: "red" }), /hex/i);
  assert.match(
    branding.validateEmailBranding({ ...good, logoUrl: "https://cdn.example.com/logo.svg" }),
    /SVG/i,
  );
  assert.match(branding.validateEmailUrl("javascript:alert(1)"), /http/i);
  assert.equal(branding.validateEmailUrl("{{ activation_url }}"), null);
  assert.equal(branding.validateEmailUrl("https://example.com/account"), null);
});

test("builtin copy exists for all eight languages and is not English for French", () => {
  assert.deepEqual(copy.supportedEmailCopyLanguages().sort(), [...LANGS].sort());
  for (const lang of LANGS) {
    for (const kind of ["approval", "rejection"]) {
      const pack = copy.builtinEmailCopy(kind, lang);
      for (const field of ["subject", "heading", "message", "buttonText", "buttonUrl", "footer"]) {
        assert.ok(pack[field].trim(), `${lang} ${kind} ${field}`);
      }
    }
  }
  assert.notEqual(copy.builtinEmailCopy("approval", "fr").heading, copy.builtinEmailCopy("approval", "en").heading);
  const strings = ui.getEmailManagementUiStrings("de");
  assert.notEqual(strings.approvalName, ui.getEmailManagementUiStrings("en").approvalName);
});

test("new installs stay on minimal and explicit branding is preserved", () => {
  const derived = branding.resolveEmailBranding({}, { shopName: "Northwind", primaryColor: "#112233" });
  assert.equal(derived.layoutId, "minimal");
  const saved = branding.applyEmailBranding(
    { approveEmailSubject: "Keep me", approveEmailDesignId: "signature" },
    { ...derived, layoutId: "bold" },
  );
  assert.equal(saved.approveEmailSubject, "Keep me");
  assert.equal(saved.emailLayoutId, "bold");
  assert.equal(saved.emailLegacyDesignSnapshot.approveEmailDesignId, "signature");
});

test("unsafe button urls are omitted from html and preview sandbox blocks scripts", () => {
  const model = resolve.resolveEmailRenderModel("approval", {
    emailBranding: branding.brandingFromLayout("bold"),
    approveEmailButtonUrl: "javascript:alert(1)",
    approveEmailButtonText: "Go",
    approveEmailSubject: "Safe subject",
    approveEmailBody: "Safe body",
    approveEmailHeaderTitle: "Safe heading",
  }, null, null);
  const html = render.renderEmailHtml({ ...model, buttonUrl: "javascript:alert(1)", buttonText: "Go" });
  assert.doesNotMatch(html, /javascript:/i);
  const preview = fs.readFileSync(path.join(root, "app/components/email-templates/EmailLivePreview.tsx"), "utf8");
  // Visual: same-origin for height measure. Custom HTML: empty sandbox. Scripts stay blocked.
  assert.match(preview, /allow-same-origin/);
  assert.match(preview, /isCustomHtml \? "" : "allow-same-origin"/);
  assert.doesNotMatch(preview, /allow-scripts|allow-forms|allow-popups|allow-top-navigation/);
  assert.match(preview, /measureEmailPreviewDocument|contentDocument/);
  assert.match(preview, /pointerEvents:\s*isCustomHtml \? "auto" : "none"/);
});

test("storefront assets are not imported by the email renderer", () => {
  const renderer = fs.readFileSync(path.join(root, "app/lib/email-v2/render-email.ts"), "utf8");
  assert.doesNotMatch(renderer, /registration-form|extensions\//);
  const storefront = fs.readFileSync(
    path.join(root, "extensions/registration-form/assets/registration-form.js"),
    "utf8",
  );
  assert.doesNotMatch(storefront, /email-v2|EmailLivePreview/);
});

test("test email path does not call approval or registration lifecycle", () => {
  const server = fs.readFileSync(path.join(root, "app/lib/email-customizer.server.ts"), "utf8");
  assert.match(server, /customer@example.com/);
  assert.match(server, /renderOnly/);
  assert.doesNotMatch(server, /sendApprovalEmail|sendRejectionEmail|approveRegistration|createRegistration/);
  const route = fs.readFileSync(path.join(root, "app/routes/app.settings.email.$kind.tsx"), "utf8");
  assert.match(route, /expectedUpdatedAt/);
  assert.doesNotMatch(route, /sendApprovalEmail|sendRejectionEmail/);
});
