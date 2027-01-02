/**
 * Settings language-section request fencing.
 * Older form responses must not overwrite the currently selected form.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
const fence = await loadTsModule("app/lib/settings-section-request.ts");

describe("settings section request fencing", () => {
  test("rejects an older language response after the selected form changes", () => {
    assert.equal(
      fence.shouldApplySettingsSectionPayload({
        payloadRid: "1",
        payloadPart: "language",
        payloadTf: "form_a",
        expectedRid: "2",
        expectedPart: "language",
        expectedTf: "form_b",
      }),
      false,
    );
    assert.equal(
      fence.shouldApplySettingsSectionPayload({
        payloadRid: "2",
        payloadPart: "language",
        payloadTf: "form_a",
        expectedRid: "2",
        expectedPart: "language",
        expectedTf: "form_b",
      }),
      false,
    );
    assert.equal(
      fence.shouldApplySettingsSectionPayload({
        payloadRid: "2",
        payloadPart: "language",
        payloadTf: "form_b",
        expectedRid: "2",
        expectedPart: "language",
        expectedTf: "form_b",
      }),
      true,
    );
  });

  test("rejects a late language payload after the merchant leaves the language section", () => {
    assert.equal(
      fence.shouldApplySettingsSectionPayload({
        payloadRid: "3",
        payloadPart: "language",
        payloadTf: "form_b",
        expectedRid: "4",
        expectedPart: "email",
        expectedTf: "",
      }),
      false,
    );
  });

  test("sanitizes request identity and keeps unsaved-edit protection in Settings", () => {
    assert.equal(fence.sanitizeSettingsSectionRequestId("12"), "12");
    assert.equal(fence.sanitizeSettingsSectionRequestId("../etc"), "");
    assert.equal(fence.sanitizeSettingsSectionFormId("clxyz123"), "clxyz123");
    assert.equal(fence.sanitizeSettingsSectionFormId("bad id"), "");

    const settings = read("app/routes/app.settings.tsx");
    const api = read("app/routes/app.api.settings-section.tsx");
    assert.match(settings, /sectionRequestSeqRef/);
    assert.match(settings, /params\.set\("rid", rid\)/);
    assert.match(settings, /shouldApplySettingsSectionPayload/);
    assert.match(settings, /payload\.formTranslations && !hasUnsavedChangesRef\.current/);
    assert.match(api, /sanitizeSettingsSectionRequestId/);
    assert.match(api, /rid, tf/);
    assert.match(api, /authenticate\.admin/);
  });
});
