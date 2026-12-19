/**
 * Phase 20 — Unified Content + Branding notification editor, nav redirect, CTA spacing.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
const brandingFields = read("app/components/email-templates/EmailBrandingFields.tsx");
const settings = read("app/routes/app.settings.tsx");
const nav = read("app/components/SettingsSidebarNav.tsx");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const layouts = await loadTsModule("app/lib/email-v2/layouts.ts");
test("Settings Email nav is Notifications + Delivery only", () => {
  assert.match(nav, /navUi\.notifications/);
  assert.match(nav, /navUi\.delivery/);
  assert.doesNotMatch(nav, /onSelect\("email-setting", 2\)/);
  assert.doesNotMatch(nav, /emailSub: 2/);
  assert.match(nav, /legacyEmailBrandingRedirectPath/);
  assert.match(nav, /\/app\/settings\/email\/approval\?tab=branding/);
  assert.match(nav, /sub === "delivery" \|\| sub === "smtp"/);
  assert.match(settings, /legacyEmailBrandingRedirectPath/);
  assert.doesNotMatch(settings, /EmailBrandingPanel/);
});

test("workspace has Content|Branding tabs and one live preview", () => {
  assert.match(workspace, /contentTab/);
  assert.match(workspace, /brandingTab/);
  assert.match(workspace, /setEditorTabAndUrl\("content"\)/);
  assert.match(workspace, /setEditorTabAndUrl\("branding"\)/);
  assert.match(workspace, /EmailBrandingFields/);
  assert.match(workspace, /EmailLivePreview/);
  assert.match(workspace, /commitBranding/);
  assert.match(workspace, /resetEmailBrandingDraft/);
  assert.match(workspace, /resetNotificationContentDraft/);
  // Single preview instance in the page grid (not duplicated per tab).
  const previews = workspace.match(/<EmailLivePreview[\s\S]*?\/>/g) || [];
  assert.equal(previews.length, 1);
  assert.match(brandingFields, /brandingSharedNotice/);
  assert.doesNotMatch(brandingFields, /EmailLivePreview/);
  assert.doesNotMatch(brandingFields, /logoUpload|<s-drop-zone/);
});

test("shared branding apply updates both notification kinds' draft layout ids", () => {
  const next = branding.applyEmailBranding(
    { approveEmailSubject: "A", rejectEmailSubject: "R" },
    branding.brandingFromLayout("elegant", { shopName: "Shared Co" }),
  );
  assert.equal(next.emailLayoutId, "elegant");
  assert.equal(next.approveEmailDesignId, "elegant");
  assert.equal(next.rejectEmailDesignId, "elegant");
  assert.equal(next.emailBranding.layoutId, "elegant");
});

test("CTA and footer are separate sections with standardized spacing", () => {
  for (const id of layouts.EMAIL_LAYOUT_IDS) {
    const brand = {
      ...branding.brandingFromLayout(id, { shopName: "Acme" }),
      footerText: "Acme footer",
    };
    const cas = branding.applyEmailBranding(
      {
        approveEmailSubject: "Approved",
        approveEmailHeaderTitle: "Welcome",
        approveEmailBody: "<p>Message body</p>",
        approveEmailButtonText: "Sign in",
        approveEmailButtonUrl: "https://example.com/account",
        approveEmailBodyMode: "visual",
      },
      brand,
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
    assert.match(html, /Message body/);
    assert.match(html, /Sign in/);
    assert.match(html, /Acme footer/);
    assert.match(html, /Sign in<\/a>[\s\S]*?font-size:0;line-height:0;">&nbsp;/); // spacer after CTA
    assert.match(html, /font-size:0;line-height:0;">&nbsp;<\/td><\/tr><tr><td[^>]*border-top:1px solid/);
    assert.match(html, /padding:16px 0 0 0/);
    assert.match(html, /padding:8px 0 0 0/); // powered-by gap after footer copy
    assert.ok(html.indexOf("Sign in") < html.indexOf("border-top:1px solid"));
    assert.ok(html.indexOf("border-top:1px solid") < html.indexOf("Acme footer"));
  }
});

test("notifications without CTA omit empty button wrappers", () => {
  const brand = {
    ...branding.brandingFromLayout("minimal", { shopName: "Acme" }),
    footerText: "Rejection footer line",
  };
  const cas = branding.applyEmailBranding(
    {
      rejectEmailSubject: "Update",
      rejectEmailHeaderTitle: "Not approved",
      rejectEmailBody: "<p>Sorry</p>",
      rejectEmailButtonText: "",
      rejectEmailBodyMode: "visual",
    },
    brand,
  );
  const model = resolve.resolveEmailRenderModel("rejection", cas, null, {
    shopName: "Acme",
    logoUrl: "",
    primaryColor: "",
    contactEmail: "",
    shopUrl: "",
    secondaryColor: "",
    slogan: "",
  });
  model.showCta = false;
  model.buttonText = "";
  model.buttonUrl = "";
  const html = render.renderEmailHtml(model);
  assert.doesNotMatch(html, />Sign in</);
  assert.doesNotMatch(html, /border-radius:\d+px;background-color:[^"]+"><a href=/);
  assert.match(html, /Sorry/);
  assert.match(html, /Rejection footer line/);
});

test("standalone Branding panel removed; logo serving routes retained", () => {
  assert.equal(fs.existsSync(path.join(root, "app/components/email-templates/EmailBrandingPanel.tsx")), false);
  assert.equal(fs.existsSync(path.join(root, "app/routes/app.api.email-branding-logo.tsx")), true);
  assert.equal(
    fs.existsSync(path.join(root, "app/routes/api.email-branding-logo.$shopHash.$fileId.tsx")),
    true,
  );
});

test("persist path uses a transaction for CAS + template mirror", () => {
  const persist = read("app/lib/email-customizer.server.ts");
  assert.match(persist, /\$transaction/);
  assert.match(persist, /emailTemplate/);
  assert.match(persist, /Could not save email settings completely/);
});
