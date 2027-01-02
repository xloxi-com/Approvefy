/**
 * Phase 22 — Premium email redesign: palette, layouts, fixtures, and shared renderer.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const layouts = await loadTsModule("app/lib/email-v2/layouts.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const copy = await loadTsModule("app/lib/email-v2/default-copy.ts");
const liquid = await loadTsModule("app/lib/liquid-placeholders.ts");
const outbound = fs.readFileSync(path.join(root, "app/lib/email-v2/outbound-render.server.ts"), "utf8");
const preview = fs.readFileSync(path.join(root, "app/components/email-templates/EmailLivePreview.tsx"), "utf8");
const brandingUi = fs.readFileSync(path.join(root, "app/components/email-templates/EmailBrandingFields.tsx"), "utf8");

const YEAR = "2026";

function applySample(model, kind) {
  const vars = {
    email: "customer@example.com",
    shopName: "Northwind",
    shopEmail: "hello@example.com",
    shopDomain: "your-store",
    shopUrl: "https://your-store.myshopify.com",
    customerFirstName: "Alex",
    customerEmail: "customer@example.com",
    currentYear: YEAR,
    ...(kind === "approval" ? { activationUrl: "https://example.com/account/activate" } : {}),
  };
  return {
    ...model,
    subject: liquid.replaceLiquidPlaceholders(model.subject, vars),
    preheader: liquid.replaceLiquidPlaceholders(model.preheader, vars),
    bodyHtml: liquid.replaceLiquidPlaceholders(model.bodyHtml, vars, { escapeValues: true }),
    footerText: liquid.replaceLiquidPlaceholders(model.footerText, vars),
    headerTitle: liquid.replaceLiquidPlaceholders(model.headerTitle, vars),
    brandName: liquid.replaceLiquidPlaceholders(model.brandName, vars),
    buttonText: liquid.replaceLiquidPlaceholders(model.buttonText, vars),
    buttonUrl: liquid.replaceLiquidPlaceholders(model.buttonUrl, vars),
  };
}

function renderDefault(kind, layoutId, extras = {}) {
  const base = branding.brandingFromLayout(layoutId, { shopName: extras.shopName || "Northwind" });
  const cas = branding.applyEmailBranding({}, { ...base, ...(extras.branding || {}) });
  return applySample(
    resolve.resolveEmailRenderModel(kind, cas, null, {
      shopName: extras.shopName || "Northwind",
      logoUrl: extras.logoUrl || "",
      primaryColor: extras.primaryColor || "",
      contactEmail: "",
      shopUrl: "https://your-store.myshopify.com",
      secondaryColor: "",
      slogan: "",
    }, { locale: extras.locale || "en" }),
    kind,
  );
}

test("default branding uses the premium palette and ignores shop color hints", () => {
  const defaults = branding.brandingFromLayout("minimal", {
    shopName: "Northwind",
    primaryColor: "#112233",
  });
  assert.equal(defaults.primaryColor, "#174C3C");
  assert.equal(defaults.buttonColor, "#174C3C");
  assert.equal(defaults.buttonTextColor, "#FFFFFF");
  assert.equal(defaults.backgroundColor, "#F4F6F5");
  assert.equal(defaults.textColor, "#475569");
  const derived = branding.resolveEmailBranding({}, { shopName: "Northwind", primaryColor: "#112233" });
  assert.equal(derived.primaryColor, "#174C3C");
});

test("saved merchant branding colors stay unchanged", () => {
  const saved = branding.applyEmailBranding(
    {},
    {
      layoutId: "bold",
      logoUrl: "",
      brandName: "Acme",
      primaryColor: "#112233",
      backgroundColor: "#FAFAFA",
      textColor: "#111111",
      buttonColor: "#445566",
      buttonTextColor: "#FFFFFF",
      footerText: "Keep footer",
    },
  );
  const restored = branding.resolveEmailBranding(saved, { shopName: "Northwind", primaryColor: "#174C3C" });
  assert.equal(restored.primaryColor, "#112233");
  assert.equal(restored.backgroundColor, "#FAFAFA");
  assert.equal(restored.textColor, "#111111");
  assert.equal(restored.buttonColor, "#445566");
  assert.equal(restored.layoutId, "bold");
  const html = render.renderEmailHtml(renderDefault("approval", "bold", {
    branding: restored,
  }));
  assert.match(html, /#445566/);
  assert.match(html, /#FAFAFA/);
});

test("reset branding restores the new professional palette", () => {
  const reset = branding.brandingFromLayout("minimal", { shopName: "Northwind" });
  assert.equal(reset.primaryColor, layouts.EMAIL_DEFAULT_PALETTE.primary);
  assert.equal(reset.backgroundColor, layouts.EMAIL_DEFAULT_PALETTE.emailBg);
  const source = fs.readFileSync(path.join(root, "app/components/email-templates/EmailBrandingFields.tsx"), "utf8");
  assert.match(source, /brandingFromLayout\("minimal"/);
});

test("layouts stay identifiable and visually distinct", () => {
  const htmlByLayout = {};
  for (const id of layouts.EMAIL_LAYOUT_IDS) {
    htmlByLayout[id] = render.renderEmailHtml(renderDefault("approval", id));
    assert.match(htmlByLayout[id], /max-width:600px/);
    assert.match(htmlByLayout[id], /padding:32px 32px|padding:28px 32px|padding:24px 32px/);
    assert.match(htmlByLayout[id], /padding-left:20px/);
    assert.match(htmlByLayout[id], /height:44px/);
    assert.match(htmlByLayout[id], /#174C3C/i);
    assert.doesNotMatch(htmlByLayout[id], /<script|display:\s*flex|display:\s*grid|<svg/i);
  }
  assert.match(htmlByLayout.minimal, /padding:32px 32px 0 32px/);
  assert.match(htmlByLayout.modern, /background-color:#174C3C/);
  assert.match(htmlByLayout.corporate, /border-bottom:1px solid #E2E8E5/);
  assert.match(htmlByLayout.elegant, /Georgia/);
  assert.match(htmlByLayout.bold, /padding:32px 32px/);
  assert.notEqual(htmlByLayout.minimal, htmlByLayout.modern);
  assert.notEqual(htmlByLayout.modern, htmlByLayout.corporate);
  assert.notEqual(htmlByLayout.corporate, htmlByLayout.elegant);
  assert.notEqual(htmlByLayout.elegant, htmlByLayout.bold);
});

test("approval and rejection include relevant status and CTA only", () => {
  const approval = render.renderEmailHtml(renderDefault("approval", "minimal"));
  const rejection = render.renderEmailHtml(renderDefault("rejection", "minimal"));
  assert.match(approval, /Approved/);
  assert.match(approval, /#15803D/);
  assert.match(approval, /Sign in/);
  assert.match(rejection, /Not approved/);
  assert.match(rejection, /#B91C1C/);
  assert.match(rejection, /Contact us/);
  assert.doesNotMatch(rejection, />Approved</);
});

test("previous builtin copy remains uncustomized and merchant copy wins", () => {
  assert.equal(
    copy.isUncustomizedEmailField(
      "approval",
      "message",
      "Hello {{ customer.first_name }},\n\nYour customer account at {{ shop.name }} has been approved. Use the button below to sign in.\n\nThe {{ shop.name }} team",
    ),
    true,
  );
  assert.equal(copy.isUncustomizedEmailField("approval", "heading", "Welcome aboard"), false);
  const model = resolve.resolveEmailRenderModel(
    "approval",
    { approveEmailHeaderTitle: "Welcome aboard", approveEmailBody: "Custom merchant body" },
    null,
    null,
    { locale: "en" },
  );
  assert.equal(model.headerTitle, "Welcome aboard");
  assert.match(model.bodyHtml, /Custom merchant body/);
});

test("long names, missing logos, translations, and custom colors render safely", () => {
  const longName = "Northwind Wholesale and Industrial Supply Cooperative International";
  const longHtml = render.renderEmailHtml(renderDefault("approval", "elegant", { shopName: longName }));
  assert.match(longHtml, /Northwind Wholesale/);
  assert.match(longHtml, /word-break:break-word/);
  assert.doesNotMatch(longHtml, /<img[^>]+src=""/i);

  const french = render.renderEmailHtml(renderDefault("approval", "corporate", { locale: "fr" }));
  assert.match(french, /Compte approuvé|Approuvé/);

  const custom = render.renderEmailHtml(
    renderDefault("rejection", "modern", {
      branding: {
        primaryColor: "#0F3D32",
        buttonColor: "#0F3D32",
        backgroundColor: "#EEF3F1",
        textColor: "#334155",
        buttonTextColor: "#FFFFFF",
      },
    }),
  );
  assert.match(custom, /#0F3D32/);
  assert.match(custom, /#EEF3F1/);
});

test("preview fixtures match the shared renderer for every layout and notification", () => {
  assert.match(outbound, /renderEmailHtml\(model\)/);
  assert.match(preview, /renderEmailHtml/);
  assert.doesNotMatch(brandingUi, /renderEmailHtml/);
  for (const kind of ["approval", "rejection"]) {
    for (const layoutId of layouts.EMAIL_LAYOUT_IDS) {
      const model = renderDefault(kind, layoutId);
      const html = render.renderEmailHtml(model);
      const text = render.renderEmailText(model);
      for (const viewport of ["desktop", "mobile"]) {
        const htmlPath = path.join(root, "tests/fixtures/email-previews", `${kind}-${layoutId}-${viewport}.html`);
        const textPath = path.join(root, "tests/fixtures/email-previews", `${kind}-${layoutId}-${viewport}.txt`);
        assert.equal(fs.readFileSync(htmlPath, "utf8"), html, htmlPath);
        assert.equal(fs.readFileSync(textPath, "utf8"), text, textPath);
      }
      assert.match(html, /activation_url|example.com\/account\/activate|pages\/contact|your-store/);
      assert.doesNotMatch(html, /overflow-x:\s*scroll|width:\s*[7-9][0-9]{2}px/);
    }
  }
});
