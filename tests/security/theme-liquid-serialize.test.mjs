import assert from "node:assert/strict";
import { test } from "node:test";
import { Liquid } from "liquidjs";
import { loadTsModule } from "../lib/load-ts.mjs";

const { serializeJsonForInlineScript, serializeJsonForLiquidInlineScript, liquidStringExpression } = await loadTsModule(
  "app/lib/theme-liquid-serialize.server.ts",
);

/** Liquid engine with Shopify's `base64_decode` filter (liquidjs doesn't ship one). */
function shopifyLikeLiquid() {
  const engine = new Liquid({ strictFilters: true });
  engine.registerFilter("base64_decode", (s) => Buffer.from(String(s), "base64").toString("utf8"));
  return engine;
}

const HOSTILE_STRINGS = [
  "</script><script>alert(1)</script>",
  "</SCRIPT >",
  "<!-- <script>",
  "]]><![CDATA[",
  "a & b < c > d",
  "line\u2028separator\u2029paragraph",
  'quote " apostrophe \' backslash \\ slash /',
  "{{ shop.name }} {%- raw -%} {% endraw %} {{{ triple }}} {%",
  "%} }} {% liquid echo 'x' %}",
  "emoji 😀 — ünïcødé 中文 العربية",
  "\u0000\u0001 control \t tab \n newline",
  "",
];

test("serializeJsonForInlineScript round-trips every value exactly", () => {
  const value = { list: HOSTILE_STRINGS, nested: { "</script>": HOSTILE_STRINGS[0], n: 1, b: true, z: null } };
  assert.deepEqual(JSON.parse(serializeJsonForInlineScript(value)), value);
  assert.deepEqual(JSON.parse(serializeJsonForLiquidInlineScript(value)), value);
});

test("serialized JSON can't close a <script> element or open a comment", () => {
  for (const s of HOSTILE_STRINGS) {
    const out = serializeJsonForInlineScript({ s });
    assert.doesNotMatch(out, /[<>&\u2028\u2029]/, JSON.stringify(s));
  }
});

test("Liquid variant contains no Liquid output or tag openers", () => {
  for (const s of HOSTILE_STRINGS) {
    const out = serializeJsonForLiquidInlineScript({ s, nested: { s } });
    assert.doesNotMatch(out, /\{\{|\{%/, JSON.stringify(s));
  }
});

test("Liquid passes the serialized JSON through unchanged", async () => {
  const engine = shopifyLikeLiquid();
  for (const s of HOSTILE_STRINGS) {
    const json = serializeJsonForLiquidInlineScript({ s });
    const rendered = await engine.parseAndRender(`<script>window.x = ${json};</script>`, { shop: { name: "LEAK" } });
    assert.equal(rendered, `<script>window.x = ${json};</script>`, JSON.stringify(s));
    assert.equal(rendered.match(/<\/script/gi).length, 1);
  }
});

test("serializeJsonForInlineScript returns null for undefined", () => {
  assert.equal(serializeJsonForInlineScript(undefined), "null");
});

test("liquidStringExpression evaluates to the exact string in Liquid", async () => {
  const engine = shopifyLikeLiquid();
  const values = [...HOSTILE_STRINGS, "status:approved", "Wholesale, VIP", 'vip"%}{{ shop.name }}', "a".repeat(255)];
  for (const v of values) {
    const out = await engine.parseAndRender(`{% liquid\n  assign t = ${liquidStringExpression(v)}\n%}[{{ t }}]`, { shop: { name: "LEAK" } });
    assert.equal(out, `[${v}]`, JSON.stringify(v));
  }
});
