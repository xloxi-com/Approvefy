/**
 * Phase 13J.7F — Registration form first-paint / honeypot flash regression.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function walkLiquid(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walkLiquid(p, acc);
    else if (name.endsWith(".liquid")) acc.push(p);
  }
  return acc;
}

test("honeypot Liquid is visually hidden without stylesheet or JS", () => {
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  assert.match(liquid, /name="afy_hp_extra"/);
  assert.match(liquid, /Company website/);
  assert.match(liquid, /class="afy-hp"/);
  assert.match(liquid, /aria-hidden="true"/);
  assert.match(liquid, /\binert\b/);
  assert.match(liquid, /position:absolute/);
  assert.match(liquid, /left:-10000px/);
  assert.match(liquid, /opacity:0/);
  assert.match(liquid, /pointer-events:none/);
  assert.match(liquid, /clip:rect\(0,0,0,0\)/);
  assert.match(liquid, /tabindex="-1"/);
  assert.match(liquid, /autocomplete="new-password"/);
  // Must not rely only on external CSS id #custom-registration-form
  assert.doesNotMatch(
    liquid.slice(liquid.indexOf("afy-hp"), liquid.indexOf("afy_form_rendered_at")),
    /display:\s*none/,
  );
});

test("CSS honeypot and form chrome match block-suffixed Liquid IDs", () => {
  const css = read("extensions/registration-form/assets/registration-form.css");
  assert.match(css, /\.approvefy-registration \.afy-hp/);
  assert.match(css, /\.custom-registration-form-el \.afy-hp/);
  assert.match(css, /\[data-approvefy-registration-root\]/);
  assert.match(css, /\.custom-registration-form-el/);
  // Avoid bulky duplicated :is(#id, [attr]) expansion
  assert.doesNotMatch(css, /:is\(#custom-registration-container,\s*\[data-approvefy-registration-root\]\)/);
  assert.doesNotMatch(css, /#custom-registration-form \.afy-hp\s*\{/);
});

test("JS detects liquid-first via data attribute, not exact container id", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /\[data-approvefy-liquid-rendered="1"\]/);
  assert.match(src, /function getRegistrationContainerElement/);
  assert.match(src, /getRegistrationContainerElement\(inlineRoot\)/);
  assert.doesNotMatch(
    src,
    /querySelector\('#custom-registration-container\[data-approvefy-liquid-rendered/,
  );
});

test("JS submit/message lookup works with block-suffixed ids", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /\[data-approvefy-submit\]/);
  assert.match(src, /\[data-approvefy-form-message\]/);
});

test("phone Liquid reserves flag geometry without lazy-loading the selected flag", () => {
  const fields = readFormFieldsLiquid(root);
  assert.match(fields, /data-approvefy-phone-flag/);
  assert.match(fields, /loading="eager"/);
  assert.doesNotMatch(
    fields.slice(
      fields.indexOf("data-approvefy-phone-flag") - 80,
      fields.indexOf("data-approvefy-phone-flag") + 120,
    ),
    /loading="lazy"/,
  );
  assert.match(fields, /data-approvefy-phone-flag-fallback/);
  // Fallback must be present for first paint (not permanently hidden attribute)
  const fallbackIdx = fields.indexOf("data-approvefy-phone-flag-fallback");
  const fallbackTag = fields.slice(fallbackIdx - 80, fallbackIdx + 40);
  assert.doesNotMatch(fallbackTag, /\shidden\s/);
});

test("honeypot server rejection preserved; empty trap allowed", async () => {
  const abuse = await loadTsModule("app/lib/registration-abuse.ts");
  assert.equal(abuse.REGISTRATION_HONEYPOT_FIELD, "afy_hp_extra");
  assert.equal(abuse.evaluateRegistrationHoneypot("").ok, true);
  assert.equal(abuse.evaluateRegistrationHoneypot(null).ok, true);
  assert.equal(abuse.evaluateRegistrationHoneypot("https://spam.example").ok, false);
});

test("legitimate company website field key is not the honeypot name", () => {
  const templates = read("app/lib/registration-form-templates.ts");
  assert.match(templates, /key:\s*"website"/);
  assert.match(templates, /label:\s*"Company website"/);
  assert.doesNotMatch(templates, /afy_hp_extra/);
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  // Merchant website fields render via snap fields — honeypot stays name=afy_hp_extra only
  assert.equal((liquid.match(/name="afy_hp_extra"/g) || []).length, 1);
});

test("multiple block IDs still uniquify field and honeypot ids", () => {
  const form = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  assert.match(form, /custom-registration-form-' \| append: block_id_safe/);
  assert.match(form, /afy_hp_extra-' \| append: block_id_safe/);
  assert.match(form, /field_id_prefix/);
});

test("guest Liquid first paint shows Login and hides the registration form", () => {
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  assert.match(liquid, /data-approvefy-guest-auth/);
  assert.match(liquid, /id="approvefy-panel-login\{\{ id_sfx \}\}"/);
  assert.match(liquid, /id="approvefy-panel-register\{\{ id_sfx \}\}"[^>]*hidden/);
  assert.match(liquid, /data-approvefy-tab="login"/);
  assert.match(liquid, /Welcome back/);
  assert.match(liquid, /approvefy-otp-login-form/);
  const loginIdx = liquid.indexOf('id="approvefy-panel-login');
  const formIdx = liquid.indexOf("data-approvefy-liquid-form");
  assert.ok(loginIdx >= 0 && formIdx > loginIdx, "Login panel must paint before the registration form");
});

test("Liquid TAE remains under 100 KB", () => {
  const dir = path.join(root, "extensions/registration-form");
  const files = walkLiquid(dir);
  const total = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
  assert.ok(total <= 102400, `Liquid total ${total} exceeds 100 KB`);
  assert.ok(total > 80 * 1024, `Liquid total ${total} unexpectedly small`);
});

test("storefront asset budgets stay near baseline", () => {
  const main = fs.statSync(
    path.join(root, "extensions/registration-form/assets/registration-form.js"),
  ).size;
  const upload = fs.statSync(
    path.join(root, "extensions/registration-form/assets/registration-form-upload.js"),
  ).size;
  const css = fs.statSync(
    path.join(root, "extensions/registration-form/assets/registration-form.css"),
  ).size;
  assert.equal(upload, 5843);
  // First-paint markers + professional default spacing tokens; keep growth bounded.
  // Status UI redesign adds refresh + unified panel; keep growth bounded.
  // Appearance parity: card-layout sync + theme CSS refresh helpers.
  // Registration state controller plus JS-failure fallback and identity-safe revalidation.
  assert.ok(main <= 194481, `main JS ${main}`);
  // Appearance accent/focus/border-width token wiring; keep growth bounded.
  assert.ok(css <= 51000, `css ${css}`);
  assert.ok(css >= 44157, `css unexpectedly shrunk below pre-fix baseline: ${css}`);
});
