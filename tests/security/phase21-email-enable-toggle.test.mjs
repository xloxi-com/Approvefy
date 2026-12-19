/**
 * Phase 21 — Enable-notification checkbox crash + boolean persistence.
 *
 * Root cause of the Customize approval 500-style crash:
 * Polaris `s-checkbox` onChange read `event.currentTarget.checked` inside a
 * React setState updater. After the listener returns, currentTarget is null,
 * so accessing `.checked` throws a client-side TypeError caught by the App
 * error boundary (displayed as “Something went wrong”, not an HTTP 500).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const polaris = await loadTsModule("app/lib/polaris-field-events.ts");
const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const cards = read("app/components/email-templates/EmailNotificationCards.tsx");
const persistSrc = read("app/lib/email-customizer.server.ts");
const approvalSend = read("app/lib/approval-email.server.ts");
const rejectionSend = read("app/lib/rejection-email.server.ts");
const brandingFields = read("app/components/email-templates/EmailBrandingFields.tsx");

function makeCheckboxEvent(checked) {
  const target = { checked, value: checked ? "on" : "" };
  return {
    currentTarget: target,
    target,
  };
}

test("readPolarisCheckboxChecked reads true and false synchronously", () => {
  assert.equal(polaris.readPolarisCheckboxChecked(makeCheckboxEvent(true)), true);
  assert.equal(polaris.readPolarisCheckboxChecked(makeCheckboxEvent(false)), false);
});

test("deferred currentTarget access throws (documents the original crash)", () => {
  const event = makeCheckboxEvent(false);
  const updater = (prev) => ({
    ...prev,
    emailOnApprove: Boolean(event.currentTarget.checked),
  });
  // Simulate Polaris/React clearing currentTarget after the listener returns.
  event.currentTarget = null;
  assert.throws(() => updater({ emailOnApprove: true }), /Cannot read propert(y|ies).*checked/i);
});

test("safe handler pattern survives null currentTarget after sync read", () => {
  const event = makeCheckboxEvent(false);
  const enabled = polaris.readPolarisCheckboxChecked(event);
  event.currentTarget = null;
  const next = { emailOnApprove: true };
  const updated = { ...next, emailOnApprove: enabled };
  assert.equal(updated.emailOnApprove, false);
});

test("workspace enable control uses Polaris s-switch with sync reader", () => {
  assert.match(workspace, /readPolarisCheckboxChecked/);
  assert.doesNotMatch(
    workspace,
    /setDraft\(\(prev\)\s*=>\s*\(\{[\s\S]*?event\.currentTarget\.checked/,
  );
  assert.match(workspace, /emailOnApprove|emailOnReject/);
  // Placement: preview card header (device icons left, enable switch right).
  assert.match(
    workspace,
    /justifyContent="space-between"[\s\S]*<s-switch[\s\S]*enableNotification[\s\S]*EmailLivePreview/,
  );
  assert.match(workspace, /prev\[key\] === enabled/);
  assert.doesNotMatch(
    workspace,
    /justifyContent="space-between"[\s\S]*<s-checkbox[\s\S]*enableNotification/,
  );
});

test("notification cards use Polaris s-switch with sync reader", () => {
  assert.match(cards, /<s-switch/);
  assert.match(cards, /readPolarisCheckboxChecked/);
  assert.doesNotMatch(cards, /Boolean\(event\.currentTarget\.checked\)/);
  assert.doesNotMatch(cards, /<s-checkbox/);
});

test("persist normalizes explicit false enable flags", () => {
  assert.match(persistSrc, /"emailOnApprove" in draftEmailFields/);
  assert.match(persistSrc, /merged\.emailOnApprove = draftEmailFields\.emailOnApprove === true/);
  assert.match(persistSrc, /merged\.emailOnReject = draftEmailFields\.emailOnReject === true/);
  assert.match(persistSrc, /merged\.approveEmailShowPoweredBy = draftEmailFields\.approveEmailShowPoweredBy === true/);
  assert.match(persistSrc, /merged\.rejectEmailShowPoweredBy = draftEmailFields\.rejectEmailShowPoweredBy === true/);
});

test("show Powered by Approvefy uses Polaris s-switch and draft key", () => {
  assert.match(workspace, /<s-switch[\s\S]*ecUi\.showPoweredBy/);
  assert.match(workspace, /\$\{p\}ShowPoweredBy/);
  assert.match(workspace, /draft\[`\$\{p\}ShowPoweredBy`\] !== false/);
  assert.match(workspace, /readPolarisCheckboxChecked/);
});

test("showPoweredBy false removes Powered by line from rendered HTML", async () => {
  const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
  const render = await loadTsModule("app/lib/email-v2/render-email.ts");
  const on = resolve.resolveEmailRenderModel(
    "approval",
    { approveEmailDesignId: "minimal", approveEmailShowPoweredBy: true },
    null,
    null,
  );
  const off = resolve.resolveEmailRenderModel(
    "approval",
    { approveEmailDesignId: "minimal", approveEmailShowPoweredBy: false },
    null,
    null,
  );
  assert.match(render.renderEmailHtml(on), /Powered by/i);
  assert.doesNotMatch(render.renderEmailHtml(off), /Powered by/i);
});

test("outbound send skips when notification is disabled (=== true gate)", () => {
  assert.match(approvalSend, /emailOnApprove === true/);
  assert.match(approvalSend, /Approval email is disabled/);
  assert.match(rejectionSend, /emailOnReject === true/);
  assert.match(rejectionSend, /Rejection email is disabled/);
});

test("dirty draft toggles: enable flip marks dirty; flip back clears dirty", () => {
  const baseline = JSON.stringify({ emailOnApprove: true, approveEmailSubject: "Hi" });
  let draft = { emailOnApprove: true, approveEmailSubject: "Hi" };
  assert.equal(JSON.stringify(draft) === baseline, true);

  draft = { ...draft, emailOnApprove: false };
  assert.equal(JSON.stringify(draft) === baseline, false);

  draft = { ...draft, emailOnApprove: true };
  assert.equal(JSON.stringify(draft) === baseline, true);
});

test("disabled notification still resolves preview content", async () => {
  const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
  const render = await loadTsModule("app/lib/email-v2/render-email.ts");
  const branding = await loadTsModule("app/lib/email-v2/branding.ts");
  const cas = branding.applyEmailBranding(
    {
      emailOnApprove: false,
      approveEmailSubject: "Approved",
      approveEmailHeaderTitle: "Welcome",
      approveEmailBody: "<p>Still previewable</p>",
      approveEmailButtonText: "Sign in",
      approveEmailButtonUrl: "https://example.com/account",
      approveEmailBodyMode: "visual",
    },
    branding.brandingFromLayout("minimal", { shopName: "Acme" }),
  );
  const model = resolve.resolveEmailRenderModel("approval", cas, null, {
    shopName: "Acme",
    logoUrl: "",
    primaryColor: "",
    contactEmail: "",
    shopUrl: "",
    secondaryColor: "",
    slogan: "",
  });
  const html = render.renderEmailHtml(model);
  assert.match(html, /Still previewable/);
  assert.match(html, /Sign in/);
});

test("branding color handlers reject invalid hex without throwing", () => {
  assert.match(brandingFields, /isValidHexColor\(value\)/);
  assert.match(brandingFields, /readPolarisFieldValue/);
});

test("save bar is not triggered by preview width controls alone (source contract)", () => {
  assert.match(workspace, /setPreviewWidth\("desktop"\)/);
  assert.match(workspace, /setPreviewWidth\("mobile"\)/);
  // Preview width is React state, not part of casDraft / baseline JSON.
  assert.doesNotMatch(workspace, /setDraft\([^\)]*previewWidth/);
  assert.doesNotMatch(workspace, /baseline.*previewWidth|previewWidth.*baseline/);
});

test("explicit false survives JSON round-trip used by save payload", () => {
  const draft = { emailOnApprove: false, emailOnReject: true, approveEmailSubject: "X" };
  const parsed = JSON.parse(JSON.stringify(draft));
  assert.equal(parsed.emailOnApprove, false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "emailOnApprove"), true);
  assert.equal(parsed.emailOnApprove === true, false);
});
