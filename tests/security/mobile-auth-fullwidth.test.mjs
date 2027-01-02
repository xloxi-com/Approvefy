/**
 * Mobile guest-auth layout: full content width, localized email placeholder, no branding note.
 * Run: node --test tests/security/mobile-auth-fullwidth.test.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const CSS = "extensions-src/registration-form/styles/registration-form.css";
const JS = "extensions-src/registration-form/registration-form.js";
const I18N = "extensions-src/registration-form/registration-form-i18n.js";
const LIQUID = "extensions/registration-form/snippets/approvefy-storefront-form.liquid";
const TRANSLATIONS = "app/lib/translations.server.ts";

const MOBILE_WIDTHS = [320, 360, 375, 390, 414, 440];

test("mobile auth CSS covers 320-440px and fills the theme content width", () => {
  const css = read(CSS);
  for (const width of MOBILE_WIDTHS) {
    assert.ok(width <= 749, `${width}px must fall under the 749px mobile contract`);
  }
  const media749 = css.indexOf("@media (max-width: 749px)");
  const media640 = css.indexOf("@media (max-width: 640px)");
  assert.ok(media749 > 0 && media640 > media749);
  const mobile = css.slice(media749);

  assert.match(mobile, /\[data-approvefy-registration-block\]:has\(\.approvefy-auth-tabs\)/);
  assert.match(mobile, /:has\(\.approvefy-status-mode\)/);
  assert.match(mobile, /padding-inline: 0;/);
  assert.match(
    mobile,
    /\[data-approvefy-registration-root\]:has\(\.approvefy-auth-tabs\) \{[\s\S]*?padding: 0;[\s\S]*?border: 0;[\s\S]*?box-shadow: none;/,
  );
  assert.match(mobile, /\.approvefy-auth-tabs, \.approvefy-login-panel, \.approvefy-login-form, \.approvefy-login-panel__cta, \[id\^="approvefy-login-email"\]/);
  assert.match(mobile, /box-sizing: border-box/);
  assert.match(css, /#custom-registration-container[\s\S]*:is\(h2, \.approvefy-form-title/);
  assert.match(css, /text-align: left !important;/);
  assert.doesNotMatch(mobile, /\.approvefy-login-panel__title \{ text-align: center; \}/);
  assert.match(css, /\.approvefy-login-panel__title \{[\s\S]*?text-align: left !important;/);
  assert.match(css, /\.approvefy-login-panel__desc/);
  assert.match(css, /\.approvefy-form-title[\s\S]*?text-align: left !important;/);
  assert.match(css, /\.approvefy-status-panel__title[\s\S]*?text-align: left;/);
  assert.doesNotMatch(css, /\.approvefy-status-panel__title[\s\S]*?text-align: center !important/);
  assert.match(mobile, /overflow: visible/);
  assert.doesNotMatch(mobile, /100vw/);
  assert.doesNotMatch(mobile, /margin-inline:\s*-/);
  assert.doesNotMatch(css, /ECO-OI/);
});

test("desktop card chrome and padding tokens remain for non-mobile layouts", () => {
  const css = read(CSS);
  assert.match(css, /padding: var\(--approvefy-card-pad, var\(--approvefy-card-padding, 32px\)\)/);
  assert.match(css, /max-width: min\(100%, var\(--approvefy-form-max-width, 700px\)\)/);
  assert.match(css, /min\(var\(--approvefy-card-pad, var\(--approvefy-card-padding, 32px\)\), 20px\)/);
  const desktopCard = css.indexOf("[data-approvefy-registration-root]");
  const mobileAuth = css.indexOf(":has(.approvefy-auth-tabs)");
  assert.ok(desktopCard > 0 && mobileAuth > desktopCard);
});

test("login email placeholder is localized and the visible label stays", () => {
  const js = read(JS);
  const liquid = read(LIQUID);
  const i18n = read(I18N);
  const translations = read(TRANSLATIONS);

  assert.match(js, /email: 'Email'/);
  assert.match(js, /tLocalized\('emailAddress', 'email'\)/);
  assert.match(js, /placeholder="' \+ escapeHtml\(tOr\('email', 'Email'\)\)/);
  assert.match(js, /id="approvefy-login-email"[^']*type="email"[^']*autocomplete="email"/);
  assert.match(i18n, /email: 'E-mail'/);

  assert.match(liquid, /assign auth_email_label = pack\.email_address/);
  assert.match(liquid, /assign auth_email_placeholder = pack\.email \| default: 'Email'/);
  assert.match(liquid, /<label for="approvefy-login-email\{\{ id_sfx \}\}">\{\{ auth_email_label \| escape \}\}<\/label>/);
  assert.match(
    liquid,
    /<input id="approvefy-login-email\{\{ id_sfx \}\}" data-approvefy-scoped-id="approvefy-login-email" name="login_email" type="email" autocomplete="email" placeholder="\{\{ auth_email_placeholder \| escape \}\}" required>/,
  );

  assert.match(translations, /\n\s+email: "Email"/);
  assert.match(translations, /\n\s+email: "E-mail"/);
  const packs = translations.split(/export const DEFAULT_TRANSLATIONS_[A-Z]{2}\b/).slice(1);
  assert.equal(packs.length, 8);
  for (const pack of packs) {
    assert.match(pack, /\n\s+email: "/);
    assert.match(pack, /\n\s+email_address: "/);
  }
});

test("Approvefy-rendered Shopify branding note is gone from Liquid and JS panels", () => {
  const js = read(JS);
  const liquid = read(LIQUID);
  const css = read(CSS);
  const start = js.indexOf("var loginHead =");
  const block = js.slice(start, js.indexOf("const formHTML", start));

  assert.doesNotMatch(block, /loginSecureNote|approvefy-login-panel__note|Secure sign-in powered by Shopify/);
  assert.doesNotMatch(liquid, /auth_login_note|approvefy-login-panel__note|Secure sign-in powered by Shopify/);
  assert.doesNotMatch(css, /approvefy-login-panel__note/);
  assert.match(liquid, /approvefy-panel-login/);
  assert.match(liquid, /data-approvefy-intentional-login="1"/);
});
