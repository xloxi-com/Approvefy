/**
 * Regression: mismatched SettingsCollapsibleSection / SettingsSectionCard tags
 * caused Vite esbuild transform failure → HTTP 500 on Form Builder.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function countTag(src, tag) {
  const open = [...src.matchAll(new RegExp(`<${tag}(?:\\s|>)`, "g"))].length;
  const close = [...src.matchAll(new RegExp(`</${tag}>`, "g"))].length;
  const selfClosing = [...src.matchAll(new RegExp(`<${tag}[^>]*/>`, "g"))].length;
  return { open, close, selfClosing };
}

test("FormAppearancePanel JSX tags are balanced (collapsible rewrite)", () => {
  const src = read("app/components/FormAppearancePanel.tsx");
  const collapsible = countTag(src, "SettingsCollapsibleSection");
  const card = countTag(src, "SettingsSectionCard");
  assert.equal(
    collapsible.open,
    collapsible.close,
    `SettingsCollapsibleSection open=${collapsible.open} close=${collapsible.close}`,
  );
  assert.equal(card.open, 0, "FormAppearancePanel must not use SettingsSectionCard");
  assert.equal(card.close, 0, "FormAppearancePanel must not close SettingsSectionCard");
  assert.ok(collapsible.open >= 6, "expected all appearance sections to be collapsible");
  // No crossed close tags from a partial rewrite.
  assert.doesNotMatch(
    src,
    /<SettingsCollapsibleSection[\s\S]*?<\/SettingsSectionCard>/,
  );
});

test("FormAppearancePanel transforms with esbuild (reproduces prior Vite 500)", async () => {
  const src = read("app/components/FormAppearancePanel.tsx");
  const result = await esbuild.transform(src, {
    loader: "tsx",
    jsx: "automatic",
    sourcefile: "FormAppearancePanel.tsx",
  });
  assert.ok(result.code.includes("SettingsCollapsibleSection"));
  assert.doesNotMatch(result.code, /Unexpected closing/);
});

test("form-builder General sections use balanced SettingsCollapsibleSection", () => {
  const src = read("app/routes/app.form-builder.tsx");
  const collapsible = countTag(src, "SettingsCollapsibleSection");
  assert.equal(collapsible.open, collapsible.close);
  assert.match(src, /heading="Form status"/);
  assert.match(src, /heading="Form details"/);
  assert.match(src, /fbUi\.formElements/);
});
