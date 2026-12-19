/**
 * Phase 17 — Notification Message rich text editor (Tiptap + Polaris),
 * Shopify Product Description-style toolbar, sanitization, source mode,
 * legacy parity, preview/outbound content contract.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const sanitize = await loadTsModule("app/lib/email-v2/sanitize.ts");
const effective = await loadTsModule("app/lib/email-v2/effective-content.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const liquid = await loadTsModule("app/lib/liquid-placeholders.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");

const rteSource = read("app/components/RichTextEditor.tsx");
const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const i18n = read("app/lib/email-management-ui-i18n.ts");
const packageJson = JSON.parse(read("package.json"));

test("Tiptap v3 packages cover Product Description formatting features", () => {
  for (const pkg of [
    "@tiptap/react",
    "@tiptap/starter-kit",
    "@tiptap/extension-link",
    "@tiptap/extension-text-style",
    "@tiptap/extension-text-align",
    "@tiptap/extension-image",
    "@tiptap/extension-table",
    "@tiptap/pm",
  ]) {
    assert.ok(packageJson.dependencies[pkg], `missing ${pkg}`);
    assert.match(packageJson.dependencies[pkg], /^(\^|~)?3\./, `${pkg} must be v3`);
  }
  assert.match(rteSource, /from "@tiptap\/react"/);
  assert.match(rteSource, /TextStyle|Color/);
  assert.match(rteSource, /TextAlign/);
  assert.match(rteSource, /Image/);
  assert.match(rteSource, /TableKit/);
  assert.doesNotMatch(rteSource, /document\.execCommand/);
  assert.doesNotMatch(rteSource, /@shopify\/polaris["']/);
  assert.doesNotMatch(rteSource, /lucide|shadcn|tailwind/i);
});

test("toolbar matches Shopify Product Description grouping and compact overflow", () => {
  assert.match(rteSource, /hashtag/);
  assert.match(rteSource, /text-title/);
  assert.match(rteSource, /text-bold/);
  assert.match(rteSource, /text-italic/);
  assert.match(rteSource, /text-underline/);
  assert.match(rteSource, /text-color/);
  assert.match(rteSource, /text-align-left/);
  assert.match(rteSource, /icon="link"/);
  assert.match(rteSource, /icon="image"/);
  assert.match(rteSource, /icon="table"/);
  assert.match(rteSource, /list-bulleted/);
  assert.match(rteSource, /list-numbered/);
  assert.match(rteSource, /text-indent/);
  assert.match(rteSource, /text-indent-remove/);
  assert.match(rteSource, /Clear formatting|clearFormatting/);
  assert.match(rteSource, /icon="code"/);
  assert.match(rteSource, /menu-horizontal/);
  assert.match(rteSource, /ResizeObserver|compactBreakpoint|data-compact/);
  assert.match(rteSource, /sourceMode|HTML source/);
  assert.match(rteSource, /Strikethrough/);
  assert.match(rteSource, /undo|redo/i);
  assert.match(rteSource, /handleKeyDown/);
  assert.doesNotMatch(rteSource, /background:\s*subdued|background="subdued"/);
});

test("workspace integrates variables in toolbar and removes obsolete help / below button", () => {
  assert.match(workspace, /lazy\(/);
  assert.match(workspace, /<RichTextEditor/);
  assert.match(workspace, /variables=\{/);
  assert.match(workspace, /insertVariableLabel/);
  assert.doesNotMatch(workspace, /justifyContent="end"/);
  assert.doesNotMatch(workspace, /helpText=\{copy\.messageHelp\}/);
  assert.doesNotMatch(workspace, /insertVariableIntoMessage/);
  assert.match(workspace, /AppSaveBar|useProgrammaticSaveBar/);
  assert.match(workspace, /handleDiscard|resetNotificationContentDraft/);
  assert.match(i18n, /messageHelp:\s*""/);
  assert.doesNotMatch(i18n, /double asterisks/);
});

test("sanitizeMerchantHtml allows colour, alignment, tables, https images; rejects unsafe protocols", () => {
  const rich =
    '<p style="color: #2c6ecb; text-align: center;">Hello <strong>bold</strong></p>' +
    '<table border="1"><tr><th>A</th><td>B</td></tr></table>' +
    '<p><img src="https://cdn.example.com/logo.png" alt="Logo" /></p>' +
    '<ul><li>One</li></ul>';
  const clean = sanitize.sanitizeMerchantHtml(rich);
  assert.match(clean, /color:\s*#2c6ecb/i);
  assert.match(clean, /text-align:\s*center/i);
  assert.match(clean, /<table/);
  assert.match(clean, /<th>/);
  assert.match(clean, /src="https:\/\/cdn\.example\.com\/logo\.png"/);
  assert.match(clean, /alt="Logo"/);

  const dirty =
    '<p style="color:expression(alert(1))" onclick="alert(1)">x</p>' +
    '<img src="javascript:alert(1)" /><img src="data:image/png;base64,xx" alt="x" />' +
    '<a href="javascript:alert(3)">y</a><script>alert(2)</script>';
  const scrubbed = sanitize.sanitizeMerchantHtml(dirty);
  assert.doesNotMatch(scrubbed, /expression/i);
  assert.doesNotMatch(scrubbed, /onclick/i);
  assert.doesNotMatch(scrubbed, /javascript:/i);
  assert.doesNotMatch(scrubbed, /data:image/i);
  assert.doesNotMatch(scrubbed, /<script/i);
  assert.equal(sanitize.isSafeMerchantImageSrc("https://ok.example/a.png"), true);
  assert.equal(sanitize.isSafeMerchantImageSrc("http://insecure.example/a.png"), false);
  assert.equal(sanitize.isSafeMerchantImageSrc("data:image/png;base64,xx"), false);
  assert.equal(sanitize.isComplexEmailHtml('<p style="color:#111">Hi</p><table><tr><td>x</td></tr></table>'), false);
});

test("HTML source validation refuses destructive unsupported markup", () => {
  const previous = "<p>Keep this message {{ customer.first_name }}</p>";
  const blocked = sanitize.validateMerchantHtmlSource(
    '<script>alert(1)</script><iframe src="https://evil"></iframe>',
    previous,
  );
  assert.equal(blocked.ok, false);

  const ok = sanitize.validateMerchantHtmlSource(
    '<p style="color:#111111">Safe <strong>{{ customer.first_name }}</strong></p>',
    previous,
  );
  assert.equal(ok.ok, true);
  assert.match(ok.html, /customer\.first_name/);
  assert.match(ok.html, /color:\s*#111111/i);
});

test("formatting actions are wired to TipTap commands (not decorative)", () => {
  assert.match(rteSource, /toggleBold/);
  assert.match(rteSource, /toggleItalic/);
  assert.match(rteSource, /toggleUnderline/);
  assert.match(rteSource, /setColor|unsetColor/);
  assert.match(rteSource, /setTextAlign/);
  assert.match(rteSource, /setLink|unsetLink/);
  assert.match(rteSource, /setImage/);
  assert.match(rteSource, /insertTable/);
  assert.match(rteSource, /toggleBulletList/);
  assert.match(rteSource, /toggleOrderedList/);
  assert.match(rteSource, /sinkListItem|liftListItem/);
  assert.match(rteSource, /unsetAllMarks|clearNodes/);
  assert.match(rteSource, /toggleStrike/);
});

test("legacy plain text and rich HTML share effective content with preview/render", () => {
  const plainCas = branding.applyEmailBranding(
    {
      approveEmailSubject: "Welcome {{ customer.first_name }}",
      approveEmailBody: "Line one\n\nLine two with **bold**",
      approveEmailHeaderTitle: "Account approved",
    },
    branding.brandingFromLayout("corporate", { shopName: "TEST" }),
  );
  const plainEff = effective.resolveEffectiveEmailContent("approval", plainCas, {
    locale: "en",
    defaultLanguage: "en",
  });
  const plainModel = resolve.resolveEmailRenderModel("approval", plainCas, null, {
    shopName: "TEST",
    logoUrl: "",
    primaryColor: "",
    contactEmail: "",
    shopUrl: "",
    secondaryColor: "",
    slogan: "",
  }, { locale: "en" });
  assert.equal(plainModel.headerTitle, plainEff.heading.value);
  assert.match(plainModel.bodyHtml, /Line one/);
  assert.match(plainModel.bodyHtml, /<strong>bold<\/strong>/);

  const richBody =
    '<p style="text-align:left;color:#111111">Hello <strong>{{ customer.first_name }}</strong></p>' +
    '<table border="0"><tr><td>Cell</td></tr></table>' +
    '<p><img src="https://cdn.example.com/a.png" alt="Badge" /></p>';
  const richCas = {
    approveEmailSubject: "Rich subject",
    approveEmailHeaderTitle: "Rich heading",
    approveEmailBody: richBody,
  };
  const richModel = resolve.resolveEmailRenderModel("approval", richCas, null, {
    shopName: "TEST",
    logoUrl: "",
    primaryColor: "",
    contactEmail: "",
    shopUrl: "",
    secondaryColor: "",
    slogan: "",
  }, { locale: "en" });
  assert.match(richModel.bodyHtml, /customer\.first_name/);
  assert.match(richModel.bodyHtml, /<table/);
  assert.match(richModel.bodyHtml, /cdn\.example\.com\/a\.png/);
  const html = render.renderEmailHtml(richModel);
  assert.match(html, /<table/);
  assert.doesNotMatch(html, /javascript:/i);
});

test("dynamic variable values are escaped in HTML body context", () => {
  const out = liquid.replaceLiquidPlaceholders(
    "<p>Hello {{ customer.first_name }}</p>",
    { customerFirstName: '<img src=x onerror=alert(1)>' },
    { escapeValues: true },
  );
  assert.doesNotMatch(out, /<img/i);
  assert.match(out, /&lt;img/);
});

test("Save/Discard/Reset hooks remain on the notification workspace", () => {
  assert.match(workspace, /handleSave/);
  assert.match(workspace, /handleDiscard/);
  assert.match(workspace, /SAVE_BAR_ID|email-customizer-save-bar/);
  assert.match(workspace, /ecUi\.resetContent|resetNotificationContentDraft/);
  assert.match(read("app/lib/email-customizer.server.ts"), /sanitizeMerchantHtml/);
});
