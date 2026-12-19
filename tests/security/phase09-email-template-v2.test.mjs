import test from "node:test";
import assert from "node:assert/strict";
import { loadTsModule } from "../lib/load-ts.mjs";

const designsMod = await loadTsModule("app/lib/email-v2/designs.ts");
const renderMod = await loadTsModule("app/lib/email-v2/render-email.ts");
const resolveMod = await loadTsModule("app/lib/email-v2/resolve-content.ts", {
  keepServerModules: [],
});

const {
  EMAIL_DESIGNS,
  GALLERY_DESIGN_IDS,
  LEGACY_PRESET_TO_DESIGN,
  isLegacyPresetId,
} = designsMod;
const { renderEmailHtml } = renderMod;
const { resolveEmailRenderModel } = resolveMod;

test("email v2 exposes exactly five layout presets", () => {
  assert.equal(EMAIL_DESIGNS.length, 5);
  const ids = EMAIL_DESIGNS.map((d) => d.id);
  assert.deepEqual(ids, ["minimal", "modern", "corporate", "elegant", "bold"]);
  assert.deepEqual(GALLERY_DESIGN_IDS, ids);
});

test("gallery design ids exclude legacy preset identifiers", () => {
  for (const [legacyId, designId] of Object.entries(LEGACY_PRESET_TO_DESIGN)) {
    assert.ok(GALLERY_DESIGN_IDS.includes(designId), `${legacyId} must map to a gallery layout`);
    if (GALLERY_DESIGN_IDS.includes(legacyId)) {
      assert.equal(legacyId, designId);
      continue;
    }
    assert.ok(isLegacyPresetId(legacyId), `expected legacy preset ${legacyId}`);
    assert.equal(GALLERY_DESIGN_IDS.includes(legacyId), false);
  }
  assert.equal(GALLERY_DESIGN_IDS.includes("professional"), false);
  assert.equal(GALLERY_DESIGN_IDS.includes("friendly"), false);
  assert.equal(GALLERY_DESIGN_IDS.includes("signature"), false);
});

test("rendered html is table-based and strips script injection from merchant body", () => {
  const model = resolveEmailRenderModel(
    "approval",
    {
      approveEmailDesignId: "minimal",
      approveEmailBody: '<p>Hello</p><script>alert(1)</script>',
    },
    null,
    null,
  );
  const html = renderEmailHtml(model);
  assert.match(html, /<table\b/i);
  assert.match(html, /role="presentation"/i);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /max-width:600px|width="600"/i);
});

test("rejection showPoweredBy defaults true like approval", () => {
  const model = resolveEmailRenderModel("rejection", { rejectEmailDesignId: "minimal" }, null, null);
  assert.equal(model.showPoweredBy, true);
  const off = resolveEmailRenderModel(
    "rejection",
    { rejectEmailDesignId: "minimal", rejectEmailShowPoweredBy: false },
    null,
    null,
  );
  assert.equal(off.showPoweredBy, false);
});

test("rejection render model prefers CAS subject and body over design defaults", () => {
  const casSubject = "Custom rejection subject from merchant";
  const casBody = "Custom rejection body with {{ customer.first_name }}.";
  const model = resolveEmailRenderModel(
    "rejection",
    {
      rejectEmailDesignId: "corporate",
      rejectEmailSubject: casSubject,
      rejectEmailBody: casBody,
    },
    {
      subject: "Template subject should not win",
      bodyHtml: "<p>Template body</p>",
      bodyText: null,
    },
    null,
  );
  assert.equal(model.subject, casSubject);
  assert.match(model.bodyHtml, /Custom rejection body/);
  assert.doesNotMatch(model.bodyHtml, /Template body/);
});