/**
 * Deterministic email preview fixtures for every layout and notification.
 * Desktop and mobile share the same HTML; viewport width is applied by the preview frame.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../tests/lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const layouts = await loadTsModule("app/lib/email-v2/layouts.ts");
const branding = await loadTsModule("app/lib/email-v2/branding.ts");
const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
const render = await loadTsModule("app/lib/email-v2/render-email.ts");
const liquid = await loadTsModule("app/lib/liquid-placeholders.ts");

const OUT = path.join(root, "tests/fixtures/email-previews");
const LEGACY_OUT = path.join(root, "tests/fixtures/email-layouts");
const YEAR = "2026";
const SHOP = "Northwind";

function sampleVars(kind) {
  return {
    email: "customer@example.com",
    shopName: SHOP,
    shopEmail: "hello@example.com",
    shopDomain: "your-store",
    shopUrl: "https://your-store.myshopify.com",
    customerFirstName: "Alex",
    customerEmail: "customer@example.com",
    currentYear: YEAR,
    ...(kind === "approval" ? { activationUrl: "https://example.com/account/activate" } : {}),
  };
}

function applySample(model, kind) {
  const vars = sampleVars(kind);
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

function renderFixture(kind, layoutId, extras = {}) {
  const brand = branding.brandingFromLayout(layoutId, {
    shopName: extras.shopName || SHOP,
    logoUrl: extras.logoUrl || "",
  });
  const cas = branding.applyEmailBranding(
    {
      emailOnApprove: true,
      emailOnReject: true,
      ...(extras.cas || {}),
    },
    { ...brand, ...(extras.branding || {}) },
  );
  const model = applySample(
    resolve.resolveEmailRenderModel(kind, cas, null, {
      shopName: extras.shopName || SHOP,
      logoUrl: extras.logoUrl || "",
      primaryColor: "",
      contactEmail: "",
      shopUrl: "https://your-store.myshopify.com",
      secondaryColor: "",
      slogan: "",
    }, { locale: extras.locale || "en" }),
    kind,
  );
  return {
    html: render.renderEmailHtml(model),
    text: render.renderEmailText(model),
  };
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(LEGACY_OUT, { recursive: true });

for (const kind of ["approval", "rejection"]) {
  for (const layoutId of layouts.EMAIL_LAYOUT_IDS) {
    const fixture = renderFixture(kind, layoutId);
    for (const viewport of ["desktop", "mobile"]) {
      fs.writeFileSync(path.join(OUT, `${kind}-${layoutId}-${viewport}.html`), fixture.html);
      fs.writeFileSync(path.join(OUT, `${kind}-${layoutId}-${viewport}.txt`), fixture.text);
    }
    fs.writeFileSync(path.join(LEGACY_OUT, `${kind}-${layoutId}.html`), fixture.html);
    fs.writeFileSync(path.join(LEGACY_OUT, `${kind}-${layoutId}.txt`), fixture.text);
  }
}

const extras = [
  ["long-name-approval-minimal-desktop", "approval", "minimal", { shopName: "Northwind Wholesale and Industrial Supply Cooperative International" }],
  ["missing-logo-rejection-modern-mobile", "rejection", "modern", { logoUrl: "" }],
  ["custom-colors-approval-bold-desktop", "approval", "bold", { branding: { primaryColor: "#0F3D32", buttonColor: "#0F3D32", backgroundColor: "#EEF3F1", textColor: "#334155", buttonTextColor: "#FFFFFF" } }],
  ["french-approval-classic-desktop", "approval", "corporate", { locale: "fr" }],
];

for (const [name, kind, layoutId, extrasOpts] of extras) {
  const fixture = renderFixture(kind, layoutId, extrasOpts);
  fs.writeFileSync(path.join(OUT, `${name}.html`), fixture.html);
  fs.writeFileSync(path.join(OUT, `${name}.txt`), fixture.text);
}

console.log(`Wrote email preview fixtures to ${OUT}`);
