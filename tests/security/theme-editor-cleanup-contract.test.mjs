/**
 * Theme Editor settings cleanup contracts — App Embed / Registration Form / Header Register.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

function schemaSettings(liquid) {
  const m = liquid.match(/{%\s*schema\s*%}([\s\S]*?){%\s*endschema\s*%}/);
  assert.ok(m, "schema block required");
  return JSON.parse(m[1]);
}

const embed = read("extensions/registration-form/blocks/app-embed.liquid");
const formBlock = read("extensions/registration-form/blocks/registration-form.liquid");
const headerBlock = read("extensions/registration-form/blocks/header-register.liquid");
const early = read("extensions/registration-form/snippets/checkout-guard-early.liquid");
const embedSnippet = read("extensions/registration-form/snippets/registration-form-embed.liquid");

test("App Embed schema exposes only guidance — no duplicated Admin security controls", () => {
  const schema = schemaSettings(embed);
  assert.equal(schema.target, "head");
  const ids = (schema.settings || []).map((s) => s.id).filter(Boolean);
  assert.deepEqual(ids, ["proxy_base"]);
  assert.ok((schema.settings || []).some((s) => s.type === "paragraph"));
  for (const banned of [
    "enable_custom_registration",
    "pending_message",
    "pending_message_fr",
    "form_id",
    "redirect_guests_from_checkout",
    "block_logged_in_without_tag",
    "guest_checkout_redirect_url",
    "checkout_blocked_message",
    "approved_tag",
  ]) {
    assert.equal(ids.includes(banned), false, banned);
    assert.doesNotMatch(
      JSON.stringify(schema.settings),
      new RegExp(`"id"\\s*:\\s*"${banned}"`),
    );
  }
});

test("App Embed still renders checkout-guard-early and respects legacy enable_custom_registration false", () => {
  assert.match(embed, /render ['"]checkout-guard-early['"]/);
  assert.match(embed, /enable_custom_registration == false/);
  assert.match(embed, /__APPROVEFY_APP_EMBED_ENABLED\s*=\s*true/);
  assert.match(embed, /__APPROVEFY_REGISTRATION_FORM_ENABLED/);
  assert.match(embed, /Approvefy Admin/);
});

test("Registration Form schema keeps Form ID only; copy comes from Admin snapshot", () => {
  const schema = schemaSettings(formBlock);
  const ids = (schema.settings || []).map((s) => s.id).filter(Boolean);
  assert.deepEqual(ids, ["form_id", "proxy_base"]);
  assert.ok((schema.settings || []).some((s) => s.type === "paragraph"));
  for (const banned of ["heading", "description", "pending_message", "pending_message_fr"]) {
    assert.equal(ids.includes(banned), false, banned);
  }
  assert.match(formBlock, /approvefy-storefront-form/);
  assert.match(formBlock, /block\.settings\.heading/);
  assert.match(formBlock, /Form Builder/);
});

test("Header Register schema is guidance-only; destination prefers checkout_guard metafield", () => {
  const schema = schemaSettings(headerBlock);
  const ids = (schema.settings || []).map((s) => s.id).filter(Boolean);
  assert.deepEqual(ids, []);
  assert.match(headerBlock, /checkout_guard/);
  assert.match(headerBlock, /guestCheckoutRedirectUrl/);
  assert.match(headerBlock, /data-approvefy-header-register-block/);
  assert.match(headerBlock, /block\.settings\.registration_path/);
  assert.match(headerBlock, /block\.settings\.label/);
});

test("checkout-guard-early prefers Admin metafield; legacy flags only when metafield absent", () => {
  assert.match(early, /approvefy_guard_present/);
  assert.match(early, /guard\.redirectGuestsFromCheckout/);
  assert.match(early, /guard\.guestCheckoutRedirectUrl/);
  assert.match(early, /approvefy_guard_present == false/);
  assert.match(early, /guest_flag == 'on'/);
  assert.match(early, /never re-enable after Admin false|authoritative when present/i);
});
test("embed config no longer forces theme pendingMessage; legacy pending still readable", () => {
  assert.match(embedSnippet, /legacyPendingEn|pending_message/);
  assert.doesNotMatch(
    embedSnippet,
    /pendingMessage:\s*\{\s*en:\s*\{\{\s*block\.settings\.pending_message\s*\|\s*json\s*\}\}/,
  );
});

test("extension handles and app block targets unchanged", () => {
  const toml = read("extensions/registration-form/shopify.extension.toml");
  assert.match(toml, /handle = "registration-form"/);
  assert.match(toml, /app-embed\.liquid/);
  assert.match(toml, /registration-form\.liquid/);
  assert.match(toml, /header-register\.liquid/);
  assert.equal(schemaSettings(embed).name, "Approvefy");
  assert.equal(schemaSettings(formBlock).name, "Registration Form");
  assert.equal(schemaSettings(headerBlock).name, "Header Register link");
});
