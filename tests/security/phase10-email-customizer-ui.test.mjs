import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const { shouldRevalidateSettingsNavigation } = await loadTsModule(
  "app/lib/settings-email-revalidate.ts",
);

test("settings templates tab uses EmailNotificationCards instead of EmailTemplatesPanel", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /EmailNotificationCards/);
  assert.doesNotMatch(settings, /<EmailTemplatesPanel/);
});

test("email customizer is nested under settings with Outlet (not settings_ sibling escape)", () => {
  const nested = path.join(root, "app/routes/app.settings.email.$kind.tsx");
  const escaped = path.join(root, "app/routes/app.settings_.email.$kind.tsx");
  assert.equal(fs.existsSync(nested), true, "app.settings.email.$kind.tsx must exist");
  assert.equal(fs.existsSync(escaped), false, "settings_ escape sibling must not exist");
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /useOutlet/);
  assert.match(settings, /if \(outlet\) return outlet/);
  const route = read("app/routes/app.settings.email.$kind.tsx");
  assert.match(route, /EmailCustomizerWorkspace/);
  assert.match(route, /ErrorBoundary/);
  assert.match(route, /auto-translate-email/);
});

test("react-router nests settings/email/:kind under settings (fixes routeId Single Fetch miss)", () => {
  const result = spawnSync("npx", ["react-router", "routes"], {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const out = `${result.stdout}\n${result.stderr}`;
  assert.match(out, /app\.settings\.email\.\$kind\.tsx/);
  assert.doesNotMatch(out, /app\.settings_\.email\.\$kind\.tsx/);
  // Nested: settings parent contains email/:kind child
  assert.match(
    out,
    /path="settings"[^>]*>[\s\S]*path="email\/:kind"/,
  );
});

test("shouldRevalidate skips parent reload when opening email customizer (routeId regression)", () => {
  assert.equal(
    shouldRevalidateSettingsNavigation({
      currentPathname: "/app/settings",
      nextPathname: "/app/settings/email/approval",
      currentSearch: "?section=email",
      nextSearch: "?section=email&sub=template",
      formMethod: "GET",
      defaultShouldRevalidate: true,
    }),
    false,
    "Opening customizer must not revalidate routes/app.settings (Single Fetch routeId miss)",
  );

  assert.equal(
    shouldRevalidateSettingsNavigation({
      currentPathname: "/app/settings/email/approval",
      nextPathname: "/app/settings/email/rejection",
      formMethod: "GET",
      defaultShouldRevalidate: true,
    }),
    false,
  );

  assert.equal(
    shouldRevalidateSettingsNavigation({
      currentPathname: "/app/settings/email/approval",
      nextPathname: "/app/settings",
      nextSearch: "?section=email&sub=template",
      formMethod: "GET",
      defaultShouldRevalidate: false,
    }),
    true,
    "Returning to settings should refresh template cards",
  );

  assert.match(read("app/lib/settings-email-revalidate.ts"), /No result found for routeId/);
  assert.match(read("app/routes/app.settings.tsx"), /shouldRevalidateSettingsNavigation/);
});

test("Customize uses navigate + type=button (not Link-wrapped s-button inside form)", () => {
  const cards = read("app/components/email-templates/EmailNotificationCards.tsx");
  assert.match(cards, /useNavigate/);
  assert.match(cards, /type="button"/);
  assert.match(cards, /navigate\(customizePath\)/);
  assert.match(cards, /\/app\/settings\/email\/approval/);
  assert.match(cards, /\/app\/settings\/email\/rejection/);
  assert.doesNotMatch(cards, /<Link\s+to=\{customizePath\}>/);
  assert.doesNotMatch(
    cards,
    /Customize[\s\S]{0,120}disabled=\{[^}]*smtpConfigured/,
  );
});

test("customizer uses App Home web components without custom admin CSS files", () => {
  const workspace = read("app/components/email-templates/EmailCustomizerWorkspace.tsx");
  const branding = read("app/components/email-templates/EmailBrandingFields.tsx");
  assert.match(workspace, /<s-page/);
  assert.match(workspace, /<s-query-container/);
  assert.match(workspace, /<s-grid/);
  assert.match(branding, /<s-color-field/);
  assert.doesNotMatch(branding, /<s-drop-zone/);
  assert.match(branding, /<s-select/);
  assert.match(branding, /name="emailLayout"/);
  assert.match(workspace, /AppSaveBar/);
  assert.match(workspace, /EmailBrandingFields/);
  // Localized chrome — EN pack still carries the back label.
  assert.match(workspace, /ecUi\.backToEmailTemplates/);
  assert.match(
    read("app/lib/email-customizer-ui-i18n.ts"),
    /["']backToEmailTemplates["']\s*:\s*["']Back to Email templates["']/,
  );
  assert.doesNotMatch(workspace, /import\s+["'].*\.css["']/);
  assert.doesNotMatch(workspace, /from\s+["']@shopify\/polaris["']/);
  assert.doesNotMatch(workspace, /tailwind|bootstrap/i);
  const cssFiles = [
    "app/components/email-templates/email-customizer.css",
    "app/styles/email-customizer.css",
  ];
  for (const rel of cssFiles) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, `unexpected ${rel}`);
  }
});

test("app layout treats settings/email as web-components page", () => {
  const app = read("app/routes/app.tsx");
  assert.match(app, /path\.startsWith\("\/app\/settings\/"\)/);
});

test("approval email send path uses centralized v2 renderer", () => {
  const approval = read("app/lib/approval-email.server.ts");
  assert.match(approval, /buildOutboundEmailPayload/);
  assert.doesNotMatch(approval, /buildApprovalEmailHtml/);
  assert.doesNotMatch(approval, /resolveApprovalEmailContent/);
});

test("rejection email send path uses resolveEmailRenderModel via outbound builder", () => {
  const rejection = read("app/lib/rejection-email.server.ts");
  assert.match(rejection, /buildOutboundEmailPayload/);
  assert.doesNotMatch(rejection, /buildRejectionEmailHtml/);
});

test("EmailLivePreview component exists and uses renderEmailHtml", () => {
  const preview = read("app/components/email-templates/EmailLivePreview.tsx");
  assert.match(preview, /renderEmailHtml/);
  // Visual mode keeps allow-same-origin for height measure; custom HTML uses empty sandbox.
  assert.match(preview, /allow-same-origin/);
  assert.match(preview, /isCustomHtml \? "" : "allow-same-origin"/);
  assert.doesNotMatch(preview, /allow-scripts/);
  assert.match(preview, /measureEmailPreviewDocument/);
});
