/**
 * Phone country — native <select> under unified compact face chrome.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

test("unified phone CSS: one outer border, compact face, overlay select, no wrap at 320px", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /\.custom-phone-wrapper[\s\S]*?\{[^}]*display:\s*flex/s);
  assert.match(css, /\.custom-phone-wrapper[\s\S]*?\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(css, /\.custom-phone-wrapper[\s\S]*?\{[^}]*border:\s*1px\s+solid/s);
  assert.match(css, /\.custom-phone-country-face\s*\{[^}]*flex-shrink:\s*0|inline-flex/s);
  assert.match(css, /\.custom-phone-country-dial\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /\.custom-phone-country-dial\s*\{[^}]*text-overflow:\s*clip/s);
  assert.match(css, /\.custom-phone-country-select\s*\{[^}]*position:\s*absolute/s);
  assert.match(css, /\.custom-phone-country-select\s*\{[^}]*opacity:\s*0/s);
  assert.doesNotMatch(css, /\.custom-phone-country-select\s*\{[^}]*min-width:\s*11\.5rem/s);
  assert.doesNotMatch(css, /\.custom-phone-country-panel/);
  assert.match(css, /\.custom-phone-country-list \.custom-dropdown-list-inner\s*\{[^}]*padding:\s*8px/s);
  assert.match(css, /\.custom-phone-country-list \.custom-country-select-item\s*\{[^}]*padding:\s*10px\s+12px/s);
  // Extreme fallback only — not normal mobile widths.
  assert.match(css, /@media\s*\(max-width:\s*280px\)/);
  assert.doesNotMatch(
    css,
    /@media\s*\([^)]*max-width:\s*(3[2-9]0|4\d{2}|5\d{2})px\)[\s\S]{0,400}\.custom-phone-country-select[\s\S]{0,80}flex:\s*1\s+1\s+100%/s,
  );
});

test("global select/input rules exclude overlay phone country select", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /select:not\(\.custom-phone-country-select\)/);
});

test("COUNTRY_PHONES includes long dials and shared +1 codes", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  for (const dial of ["+1268", "+1242", "+1868", "+355", "+94", "+1"]) {
    assert.match(js, new RegExp(`d:'${dial.replace("+", "\\+")}'`));
  }
  assert.match(js, /c:'US',d:'\+1'/);
  assert.match(js, /c:'CA',d:'\+1'/);
});

test("native select remains the value source under compact face chrome", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /function buildPhoneNativeSelectHTML\s*\(/);
  assert.match(js, /function buildPhoneCountryFaceHTML\s*\(/);
  assert.match(js, /function initPhoneCountrySelects\s*\(/);
  assert.match(js, /function bindPhoneCountryList\s*\(/);
  assert.match(js, /function syncPhoneCountryFace\s*\(/);
  assert.match(js, /custom-phone-country-face/);
  assert.match(js, /custom-phone-country-list/);
  assert.match(js, /data-approvefy-phone-dial-display/);
  assert.match(js, /data-approvefy-phone-flag/);
  assert.match(js, /name="phoneCountryIso"/);
  assert.doesNotMatch(js, /function buildPhoneCountryPanelHTML\s*\(/);
  assert.doesNotMatch(js, /custom-phone-country-search/);
  assert.doesNotMatch(js, /showPopover/);
  const bindBlock = js.slice(
    js.indexOf("function bindPhoneCountryList"),
    js.indexOf("function initPhoneCountrySelects"),
  );
  assert.match(bindBlock, /approvefyPortDropdown/);
  assert.match(bindBlock, /custom-dropdown-list-inner/);
  assert.match(bindBlock, /custom-country-select-item/);
});

test("Liquid-first unified phone shell includes face + native select", () => {
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid",
  );
  assert.match(liquid, /custom-phone-wrapper/);
  assert.match(liquid, /custom-phone-country-face/);
  assert.match(liquid, /data-approvefy-phone-dial-display/);
  assert.match(liquid, /data-approvefy-phone-flag/);
  assert.match(liquid, /custom-phone-country-select/);
  assert.match(liquid, /data-approvefy-phone-country/);
  assert.match(liquid, /name="phoneCountryIso"/);
  assert.match(liquid, /name="phoneCountryCode"/);
  assert.match(liquid, /render 'approvefy-phone-country-options'/);
  assert.doesNotMatch(liquid, /custom-phone-country-panel|custom-phone-country-search/);
});

/**
 * Shopify theme app extensions wrap {% render %} output in HTML comments, e.g.
 * <!-- BEGIN app snippet: approvefy-phone-dial -->+94<!-- END app snippet -->
 * Capturing that and piping through | escape makes the markers visible text.
 * Liquid | strip_html removes comment/tag wrappers (mirrors Shopify Liquid behavior).
 */
function sanitizeCapturedAppSnippetOutput(raw) {
  return String(raw)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

test("Liquid dial capture strips Shopify app snippet boundary comments before escape", () => {
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid",
  );
  const phoneBlock = liquid.slice(
    liquid.indexOf("ftype == 'phone'"),
    liquid.indexOf("custom-phone-error"),
  );
  assert.match(phoneBlock, /capture phone_dial/);
  assert.match(phoneBlock, /render 'approvefy-phone-dial'/);
  assert.match(
    phoneBlock,
    /assign phone_dial = phone_dial \| strip_html \| strip/,
  );
  // strip_html must precede any escaped output of the captured dial.
  const stripIdx = phoneBlock.indexOf("strip_html");
  const faceEscapeIdx = phoneBlock.indexOf(
    "data-approvefy-phone-dial-display>{{ phone_dial | escape }}",
  );
  const hiddenEscapeIdx = phoneBlock.indexOf(
    'name="phoneCountryCode" value="{{ phone_dial | escape }}"',
  );
  assert.ok(stripIdx >= 0, "expected strip_html on captured dial");
  assert.ok(faceEscapeIdx > stripIdx, "face dial escape must follow strip_html");
  assert.ok(hiddenEscapeIdx > stripIdx, "hidden dial escape must follow strip_html");

  const wrapped =
    "<!-- BEGIN app snippet: shopify://apps/approvefy/snippets/approvefy-phone-dial -->\n+94\n<!-- END app snippet -->";
  const clean = sanitizeCapturedAppSnippetOutput(wrapped);
  assert.equal(clean, "+94");
  assert.doesNotMatch(escapeHtml(clean), /BEGIN app snippet|END app snippet|&lt;!--/);
  assert.equal(escapeHtml(clean), "+94");

  const longDialWrapped =
    "<!-- BEGIN app snippet: approvefy-phone-dial -->+1868<!-- END app snippet -->";
  assert.equal(sanitizeCapturedAppSnippetOutput(longDialWrapped), "+1868");
  assert.equal(
    sanitizeCapturedAppSnippetOutput(
      "<!-- BEGIN app snippet: x -->\n<!-- nested -->+1242\n<!-- END app snippet -->",
    ),
    "+1242",
  );

  // Escaping WITHOUT strip_html is the regression: comments become visible text.
  const leaked = escapeHtml(wrapped);
  assert.match(leaked, /&lt;!-- BEGIN app snippet/);
  assert.match(leaked, /\+94/);
});

test("pre-JS Liquid phone face renders dial/flag/chevron without snippet comment leakage", () => {
  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid",
  );
  const dialSnippet = read(
    "extensions/registration-form/snippets/approvefy-phone-dial.liquid",
  );
  assert.match(dialSnippet, /LK\|\+94/);
  assert.match(dialSnippet, /\+94/);
  // Dial snippet itself must not emit HTML tags — only Liquid + dial string.
  assert.doesNotMatch(dialSnippet, /<[a-zA-Z]/);
  // Face chrome is server-rendered (no JS gate / loader / hide-until-ready).
  assert.match(liquid, /custom-phone-country-face/);
  assert.match(liquid, /data-approvefy-phone-flag/);
  assert.match(liquid, /custom-phone-country-chevron/);
  assert.match(liquid, /data-approvefy-phone-dial-display/);
  assert.doesNotMatch(liquid, /Preparing registration form|Loading form|hidden until/i);
  // Options are rendered directly into <select> (comments stay as HTML comments, not escaped text).
  assert.match(liquid, /<select[\s\S]*render 'approvefy-phone-country-options'[\s\S]*<\/select>/);
});

test("native option labels put localized country name first for type-ahead", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  const opts = read(
    "extensions/registration-form/snippets/approvefy-phone-country-options.liquid",
  );
  assert.match(js, /function formatPhoneCountryOptionLabel/);
  assert.match(js, /function getPhoneCountriesSortedForSelect/);
  assert.match(js, /localeCompare/);
  // Name first + dial in parentheses — no leading flag / dial-first format.
  assert.match(js, /return name \+ ' \(' \+ dial \+ '\)'/);
  assert.doesNotMatch(
    js,
    /function formatPhoneCountryOptionLabel\s*\([^)]*\)\s*\{[^}]*isoToFlagEmoji/s,
  );

  // Compact pipe table expands to <option> via Liquid loop (TAE size budget).
  assert.match(opts, /AL\|\+355\|Albania/);
  assert.match(opts, /BS\|\+1242\|Bahamas/);
  assert.match(opts, /TT\|\+1868\|Trinidad/);
  assert.match(opts, /_phone_rows[\s\S]*split:\s*","/);
  assert.match(opts, /<option value="\{\{ _p\[0\] \}\}" data-dial="\{\{ _p\[1\] \}\}"/);
  // Liquid-first labels are name-only; dial stays on data-dial / table column.
  assert.match(opts, /LK\|\+94\|Sri Lanka/);
  assert.match(opts, /US\|\+1\|United States/);
  assert.doesNotMatch(opts, /Sri Lanka \(\+94\)/);
  assert.doesNotMatch(opts, /\+94 — Sri Lanka/);
  assert.doesNotMatch(opts, /🇱🇰/);
  const tableMatch = opts.match(/assign _phone_rows = "([^"]+)"/);
  assert.ok(tableMatch, "compact phone option table must exist");
  const rows = tableMatch[1].split(",");
  assert.ok(rows.length >= 190, `expected 190+ countries, got ${rows.length}`);

  // Liquid option table is A–Z by English name (JS re-sorts by storefront locale).
  const labels = rows.map((row) => row.split("|")[2] || "");
  const sorted = labels.slice().sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" }),
  );
  assert.deepEqual(labels, sorted);

  // ISO values + dial attributes stay in sync with COUNTRY_PHONES dataset.
  assert.match(opts, /AL\|\+355\|Albania/);
  assert.match(opts, /BS\|\+1242\|Bahamas/);
  // Phase 13I: English labels come from Intl.DisplayNames (not abbreviated COUNTRY_PHONES.n).
  assert.match(opts, /Trinidad(?: &amp; | & | and )?Tobago/);
});

test("localizePhoneCountrySelectOptions re-labels and alphabetically reorders options", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  const block = js.slice(
    js.indexOf("function localizePhoneCountrySelectOptions"),
    js.indexOf("function initPhoneCountrySelects"),
  );
  assert.match(block, /formatPhoneCountryOptionLabel/);
  assert.match(block, /opts\.sort/);
  assert.match(block, /comparePhoneCountryLabels|localeCompare/);
  assert.match(block, /selectEl\.appendChild/);
  assert.match(block, /selectEl\.value = selectedIso/);
  // No multi-character search buffer on the phone country select.
  const initBlock = js.slice(
    js.indexOf("function initPhoneCountrySelects"),
    js.indexOf("function getSelectedPhoneCountry"),
  );
  assert.doesNotMatch(initBlock, /keyBuffer|searchBuffer|typeaheadBuffer/i);
  assert.doesNotMatch(
    initBlock,
    /addEventListener\('keypress'|addEventListener\("keypress"/,
  );
  assert.doesNotMatch(block, /custom-phone-country-search|custom-phone-country-panel/);
  assert.doesNotMatch(initBlock, /custom-phone-country-search|custom-phone-country-panel/);
  assert.match(js, /bindPhoneCountryList\(phoneField, selectEl\)/);
});

test("appearance tokens drive unified phone chrome", () => {
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /--approvefy-input-border/);
  assert.match(css, /--approvefy-input-radius/);
  assert.match(css, /--approvefy-input-bg/);
  assert.match(css, /--approvefy-phone-trigger-divider/);
  assert.match(css, /--approvefy-muted-bg/);
});

test("keyboard/focus: select remains interactive; Enter does not submit", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  const initBlock = js.slice(
    js.indexOf("function initPhoneCountrySelects"),
    js.indexOf("function getSelectedPhoneCountry"),
  );
  assert.match(initBlock, /handlePhoneCountryTypeaheadKeydown\(selectEl, e\)/);
  assert.match(js, /function handlePhoneCountryTypeaheadKeydown/);
  assert.match(js, /function findNextPhoneCountryTypeaheadIndex/);
  assert.match(js, /function buildPhoneNativeSelectHTML[\s\S]*?aria-label="/);
  assert.match(js, /function syncPhoneCountryFace/);
  const handlerBlock = js.slice(
    js.indexOf("function handlePhoneCountryTypeaheadKeydown"),
    js.indexOf("function handlePhoneCountryTypeaheadKeydown") + 2200,
  );
  assert.match(handlerBlock, /ArrowUp/);
  assert.match(handlerBlock, /ArrowDown/);
  assert.match(handlerBlock, /Escape/);
  assert.match(handlerBlock, /Tab/);
  assert.match(handlerBlock, /dispatchEvent/);
  assert.doesNotMatch(initBlock, /custom-phone-country-panel|showPopover/);
  assert.match(js, /function bindPhoneCountryList/);
});

/**
 * Mirrors findNextPhoneCountryTypeaheadIndex — first-letter only (no multi-char buffer).
 * Different letters jump to first match; repeated letter cycles with wrap.
 */
function findNextPhoneCountryTypeaheadIndex(optionLabels, selectedIndex, letter, lang) {
  const labels = optionLabels || [];
  const needle = String(letter || "").toLocaleLowerCase(lang || "en");
  if (!needle) return -1;
  const matches = [];
  for (let i = 0; i < labels.length; i++) {
    const name = String(labels[i] || "")
      .replace(/\s*\(\+[0-9]+\)\s*$/, "")
      .trim();
    if (!name) continue;
    if (name.charAt(0).toLocaleLowerCase(lang || "en") === needle) matches.push(i);
  }
  if (!matches.length) return -1;
  const cur = typeof selectedIndex === "number" ? selectedIndex : -1;
  const at = matches.indexOf(cur);
  if (at >= 0) return matches[(at + 1) % matches.length];
  return matches[0];
}

test("first-letter type-ahead: different letters restart; same letter cycles with wrap", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /findNextPhoneCountryTypeaheadIndex/);
  assert.match(js, /handlePhoneCountryTypeaheadKeydown/);
  assert.match(js, /phoneCountryOptionNameForTypeahead/);
  // preventDefault on letters replaces native multi-char buffer when keydown reaches the select.
  assert.match(js, /isPhoneCountryTypeaheadLetter\(e\.key\)/);

  const labels = [
    "Albania (+355)",
    "Finland (+358)",
    "France (+33)",
    "Spain (+34)",
    "Sri Lanka (+94)",
    "Sweden (+46)",
  ];
  // F → Finland (first F)
  const finland = findNextPhoneCountryTypeaheadIndex(labels, -1, "f", "en");
  assert.equal(finland, 1);
  assert.match(labels[finland], /^Finland/);
  // Different letter S immediately starts S search (not "fs" prefix) → Spain
  const spain = findNextPhoneCountryTypeaheadIndex(labels, finland, "s", "en");
  assert.equal(spain, 3);
  assert.match(labels[spain], /^Spain/);
  // Repeated S cycles Spain → Sri Lanka → Sweden → Spain
  const sri = findNextPhoneCountryTypeaheadIndex(labels, spain, "S", "en");
  assert.equal(sri, 4);
  const sweden = findNextPhoneCountryTypeaheadIndex(labels, sri, "s", "en");
  assert.equal(sweden, 5);
  const wrap = findNextPhoneCountryTypeaheadIndex(labels, sweden, "s", "en");
  assert.equal(wrap, 3);
  // Case-insensitive
  assert.equal(findNextPhoneCountryTypeaheadIndex(labels, -1, "F", "en"), 1);
  // No match
  assert.equal(findNextPhoneCountryTypeaheadIndex(labels, 0, "z", "en"), -1);

  // Sync path still fires change → dial/face/ISO (existing change listener).
  assert.match(js, /dispatchEvent\(new Event\('change'/);
  assert.match(
    js.slice(js.indexOf("function initPhoneCountrySelects"), js.indexOf("function getSelectedPhoneCountry")),
    /syncPhoneCountryDialFromSelect/,
  );
  assert.match(
    js.slice(js.indexOf("function initPhoneCountrySelects"), js.indexOf("function getSelectedPhoneCountry")),
    /enforcePhoneNationalFormat/,
  );
});

test("built assets keep unified native phone contract", () => {
  const builtCss = read("extensions/registration-form/assets/registration-form.css");
  const builtJs = read("extensions/registration-form/assets/registration-form.js");
  assert.match(builtCss, /custom-phone-country-face/);
  assert.match(builtCss, /flex-wrap:\s*nowrap/);
  assert.match(builtCss, /\.custom-phone-country-select\s*\{[^}]*position:\s*absolute/s);
  assert.doesNotMatch(builtCss, /custom-phone-country-panel/);
  assert.match(builtCss, /custom-phone-country-list/);
  assert.match(builtJs, /custom-phone-country-face/);
  assert.match(builtJs, /custom-phone-country-list/);
  assert.match(builtJs, /phoneCountryIso/);
  assert.doesNotMatch(builtJs, /showPopover/);
});
