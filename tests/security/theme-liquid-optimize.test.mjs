/**
 * Semantic safety of the Liquid-aware theme minifier.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { minifyInlineJs, optimizeLiquidSource, PRODUCTION_LIQUID_ROOT } from "../../scripts/optimize-theme-liquid.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function evalJs(source) {
  const sandbox = { result: undefined };
  vm.runInNewContext(`${source};`, sandbox);
  return sandbox;
}

test("inline JS minifier preserves ASI after restricted keywords", () => {
  const src = "function f(){\n  return\n  1;\n}\nresult = f();";
  const min = minifyInlineJs(src);
  assert.equal(evalJs(src).result, undefined);
  assert.equal(evalJs(min).result, undefined);
  assert.match(min, /return;/);
});

test("inline JS minifier preserves ASI between statements and prefix increments", () => {
  const src = [
    "var foo = 1;",
    "var bar = 2;",
    "var a = 1;",
    "foo",
    "bar;",
    "a",
    "++a;",
    "result.foo = foo;",
    "result.bar = bar;",
    "result.a = a;",
  ].join("\n");
  const original = evalJs(`var result = {}; ${src}`);
  const min = minifyInlineJs(`var result = {}; ${src}`);
  const next = evalJs(min);
  assert.equal(original.result.foo, 1);
  assert.equal(next.result.foo, 1);
  assert.equal(original.result.bar, 2);
  assert.equal(next.result.bar, 2);
  assert.equal(original.result.a, 2);
  assert.equal(next.result.a, 2);
});

test("inline JS minifier still joins continued call and index expressions", () => {
  const src = [
    "var foo = function(value){ result.call = value; return { 0: 7 }; };",
    "var bar = 3;",
    "foo",
    "(bar);",
    "result.index = foo(bar)",
    "[0];",
  ].join("\n");
  const original = evalJs(`var result = {}; ${src}`);
  const min = minifyInlineJs(`var result = {}; ${src}`);
  const next = evalJs(min);
  assert.equal(original.result.call, 3);
  assert.equal(next.result.call, 3);
  assert.equal(original.result.index, 7);
  assert.equal(next.result.index, 7);
});

test("inline JS minifier keeps quoted Liquid strings and tag delimiters intact", () => {
  const src = [
    "var locale = '{{ shop.locale }}';",
    'var mixed = "hello {{ name }}";',
    "var tagged = '{% if customer %}yes{% endif %}';",
    "{% assign x = '}}' %}var y = 1;",
  ].join("\n");
  const min = minifyInlineJs(src);
  assert.match(min, /'\{\{ shop\.locale \}\}'/);
  assert.match(min, /"hello \{\{ name \}\}"/);
  assert.match(min, /'\{% if customer %\}yes\{% endif %\}'/);
  assert.match(min, /\{% assign x = '\}\}' %\}/);
});

test("HTML minify drops inert spaces around Liquid tags and keeps output spaces", () => {
  const html = optimizeLiquidSource(
    "{% if ready %} <div>{{ label }} {{ star }}</div> {% endif %}{% if other %}<span>Hi</span>{% endif %}",
  );
  assert.match(html, /\{% if ready %\}<div>\{\{ label \}\} \{\{ star \}\}<\/div>\{% endif %\}/);
  assert.doesNotMatch(html, /\{% if ready %\} </);
});

test("HTML minify keeps text-node spaces and pre/textarea whitespace", () => {
  const html = optimizeLiquidSource("<p> Hello world </p><pre>  keep\n  spaces</pre><textarea>  keep  </textarea>");
  assert.match(html, /<p> Hello world <\/p>/);
  assert.match(html, /<pre> {2}keep\n {2}spaces<\/pre>/);
  assert.match(html, /<textarea> {2}keep {2}<\/textarea>/);
});

test("CSS minify keeps descendant combinators and quoted string spaces", () => {
  const css = optimizeLiquidSource(
    '<style>html.approvefy-pv-restrict :is(.price, .price-item) { visibility: hidden; } .a { content: "a  b"; }</style>',
  );
  assert.match(css, /html\.approvefy-pv-restrict :is\(/);
  assert.match(css, /content: "a {2}b"/);
});

test("optimizer preserves multiline LiquidDoc @param annotations", () => {
  const src = [
    "{% doc %}",
    "  Parser-blocking checkout intercept.",
    '  @param {string} [guest_flag] - "on" or "off"',
    '  @param {string} [logged_in_flag] - "on" or "off"',
    "  @param {string} [redirect_url] - Registration page URL",
    "  @param {string} [popup_message] - Popup text",
    "  @param {string} [approved_tag] - Approved customer tag",
    "{% enddoc %}",
    "<p> {{ redirect_url }} </p>",
  ].join("\n");
  const optimized = optimizeLiquidSource(src);
  assert.match(optimized, /@param \{string\} \[guest_flag\]/);
  assert.match(optimized, /@param \{string\} \[logged_in_flag\]/);
  assert.match(optimized, /@param \{string\} \[redirect_url\]/);
  assert.match(optimized, /@param \{string\} \[popup_message\]/);
  assert.match(optimized, /@param \{string\} \[approved_tag\]/);
  assert.equal(
    [...optimized.matchAll(/@param /g)].length,
    5,
    "each LiquidDoc parameter must remain on its own annotation",
  );
  assert.match(optimized, /@param \{string\} \[logged_in_flag\][^\n]*\n/);
});

test("delivered production Liquid is already a fixed point of the optimizer", async () => {
  const dir = path.join(root, PRODUCTION_LIQUID_ROOT);
  const files = [];
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".liquid")) files.push(full);
    }
  };
  await walk(dir);
  assert.equal(files.length, 26);
  for (const file of files) {
    const current = await readFile(file, "utf8");
    assert.equal(optimizeLiquidSource(current), current, path.relative(root, file));
  }
});
