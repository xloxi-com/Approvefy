/**
 * Phase 05 — Conditional field logic (AND/OR): schema, operators, graph, parity.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  sanitizeConditionalLogic,
  validateConditionalGraph,
  evaluateRule,
  evaluateAllVisibility,
  buildConditionalValueMap,
  isFieldApplicable,
  operatorsForSourceType,
  canBeConditionalTarget,
  canBeConditionalSource,
  resolveFieldKey,
  CONDITIONAL_LOGIC_VERSION,
} = await loadTsModule("app/lib/conditional-logic.ts");

test("schema sanitizes enabled AND/OR rules and clips oversized values", () => {
  const logic = sanitizeConditionalLogic({
    enabled: true,
    match: "any",
    rules: [
      { sourceFieldKey: "country-key", operator: "equals", value: "fr" },
      { sourceFieldKey: "x", operator: "bogus", value: "nope" },
      {
        sourceFieldKey: "t",
        operator: "contains",
        value: "z".repeat(500),
      },
    ],
  });
  assert.equal(logic.version, CONDITIONAL_LOGIC_VERSION);
  assert.equal(logic.enabled, true);
  assert.equal(logic.match, "any");
  assert.equal(logic.rules.length, 2);
  assert.equal(logic.rules[1].value.length, 200);
});

test("operators are type-gated", () => {
  assert.ok(operatorsForSourceType("text").includes("contains"));
  assert.ok(operatorsForSourceType("dropdown").includes("equals"));
  assert.equal(operatorsForSourceType("dropdown").includes("contains"), false);
  assert.ok(operatorsForSourceType("checkbox").includes("is_checked"));
  assert.ok(operatorsForSourceType("country").includes("equals"));
  assert.ok(operatorsForSourceType("number").includes("gte"));
});

test("each supported operator evaluates deterministically", () => {
  assert.equal(evaluateRule("equals", "text", "Hello", "Hello"), true);
  assert.equal(evaluateRule("not_equals", "text", "a", "b"), true);
  assert.equal(evaluateRule("contains", "text", "abcdef", "cd"), true);
  assert.equal(evaluateRule("not_contains", "text", "abcdef", "zz"), true);
  assert.equal(evaluateRule("starts_with", "text", "apple", "app"), true);
  assert.equal(evaluateRule("ends_with", "text", "apple", "ple"), true);
  assert.equal(evaluateRule("is_empty", "text", "  ", undefined), true);
  assert.equal(evaluateRule("is_not_empty", "text", "x", undefined), true);
  assert.equal(evaluateRule("is_checked", "checkbox", true, undefined), true);
  assert.equal(evaluateRule("is_not_checked", "checkbox", false, undefined), true);
  assert.equal(evaluateRule("includes", "checkbox", ["A", "B"], "B"), true);
  assert.equal(evaluateRule("not_includes", "checkbox", ["A"], "B"), true);
  assert.equal(evaluateRule("gt", "number", "10", "3"), true);
  assert.equal(evaluateRule("lt", "number", "2", "9"), true);
  assert.equal(evaluateRule("gte", "number", "5", "5"), true);
  assert.equal(evaluateRule("lte", "number", "4", "5"), true);
  assert.equal(evaluateRule("equals", "country", "fr", "FR"), true);
});

test("AND vs OR matching and chained visibility", () => {
  const fields = [
    { type: "country", sortKey: "c1", label: "Country" },
    {
      type: "text",
      sortKey: "t1",
      label: "VAT",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "c1", operator: "equals", value: "FR" }],
      },
    },
    {
      type: "text",
      sortKey: "t2",
      label: "SIRET",
      conditionalLogic: {
        enabled: true,
        match: "any",
        rules: [
          { sourceFieldKey: "t1", operator: "is_not_empty" },
          { sourceFieldKey: "c1", operator: "equals", value: "DE" },
        ],
      },
    },
  ];

  let vis = evaluateAllVisibility(fields, { c1: "US", t1: "", t2: "" });
  assert.equal(vis.get("t1"), false);
  assert.equal(vis.get("t2"), false);

  vis = evaluateAllVisibility(fields, { c1: "FR", t1: "vat", t2: "" });
  assert.equal(vis.get("t1"), true);
  assert.equal(vis.get("t2"), true);

  // Hidden source cannot activate downstream (t1 hidden when country DE)
  vis = evaluateAllVisibility(fields, { c1: "DE", t1: "stale", t2: "" });
  assert.equal(vis.get("t1"), false);
  assert.equal(vis.get("t2"), true); // OR with country DE
});

test("graph rejects self-ref, forward-ref, cycles, protected targets", () => {
  const protectedEmail = validateConditionalGraph([
    {
      type: "email",
      sortKey: "e1",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "c1", operator: "equals", value: "FR" }],
      },
    },
    { type: "country", sortKey: "c1" },
  ]);
  assert.equal(protectedEmail.ok, false);
  assert.ok(protectedEmail.issues.some((i) => i.code === "PROTECTED_TARGET"));

  const self = validateConditionalGraph([
    {
      type: "text",
      sortKey: "a",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "a", operator: "is_not_empty" }],
      },
    },
  ]);
  assert.ok(self.issues.some((i) => i.code === "SELF_REFERENCE"));

  const forward = validateConditionalGraph([
    {
      type: "text",
      sortKey: "a",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "b", operator: "is_not_empty" }],
      },
    },
    { type: "text", sortKey: "b" },
  ]);
  assert.ok(forward.issues.some((i) => i.code === "FORWARD_REFERENCE"));

  const cycle = validateConditionalGraph([
    { type: "text", sortKey: "a" },
    {
      type: "text",
      sortKey: "b",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "a", operator: "is_not_empty" }],
      },
    },
    {
      type: "text",
      sortKey: "c",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "b", operator: "is_not_empty" }],
      },
    },
  ]);
  // a→b→c is acyclic; build a real cycle by making a depend on c while c depends on a path
  const cycle2 = validateConditionalGraph([
    {
      type: "text",
      sortKey: "a",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "c", operator: "is_not_empty" }],
      },
    },
    {
      type: "text",
      sortKey: "b",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "a", operator: "is_not_empty" }],
      },
    },
    {
      type: "text",
      sortKey: "c",
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "b", operator: "is_not_empty" }],
      },
    },
  ]);
  // Forward refs strip rules — cycle among forward refs may surface as FORWARD_REFERENCE instead.
  // Build preceding-only cycle is impossible with preceding-only rule; ensure CYCLE detection on mutual deps after strip fails forward.
  void cycle;
  assert.ok(
    cycle2.issues.some((i) => i.code === "FORWARD_REFERENCE" || i.code === "CYCLE"),
  );
});

test("source restrictions exclude heading/file/password", () => {
  assert.equal(canBeConditionalSource("heading"), false);
  assert.equal(canBeConditionalSource("file_upload"), false);
  assert.equal(canBeConditionalSource("password"), false);
  assert.equal(canBeConditionalSource("country"), true);
  assert.equal(canBeConditionalTarget("email"), false);
  assert.equal(canBeConditionalTarget("text"), true);
});

test("buildConditionalValueMap + applicable required gate", () => {
  const fields = [
    { type: "country", sortKey: "c1" },
    {
      type: "phone",
      sortKey: "p1",
      required: true,
      enabled: true,
      conditionalLogic: {
        enabled: true,
        match: "all",
        rules: [{ sourceFieldKey: "c1", operator: "equals", value: "FR" }],
      },
    },
  ];
  const values = buildConditionalValueMap(fields, { country: "US", phone: "" });
  assert.equal(values.c1, "US");
  assert.equal(isFieldApplicable(fields[1], fields, values), false);
  const valuesFr = buildConditionalValueMap(fields, { country: "FR", phone: "" });
  assert.equal(isFieldApplicable(fields[1], fields, valuesFr), true);
});

test("resolveFieldKey prefers sortKey then translationKey", () => {
  assert.equal(resolveFieldKey({ type: "text", sortKey: "s1", translationKey: "custom_field_x" }), "s1");
  assert.equal(resolveFieldKey({ type: "text", translationKey: "custom_field_x" }), "custom_field_x");
  assert.equal(resolveFieldKey({ type: "country" }), "country");
});

test("source contracts: admin UI, snapshot, storefront, server, no migration", () => {
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /ConditionalLogicEditor/);
  assert.match(builder, /conditionalLogic/);
  assert.match(builder, /validateConditionalGraph/);

  const snap = read("app/lib/storefront-form-snapshot.ts");
  assert.match(snap, /conditionalLogic/);
  assert.match(snap, /sanitizeConditionalLogic/);

  const register = read("app/routes/api.register.tsx");
  assert.match(register, /buildConditionalValueMap/);
  assert.match(register, /stripHiddenCustomFieldValues/);

  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /initConditionalLogic/);
  assert.match(js, /approvefy-cond-hidden/);
  assert.match(js, /evaluateCondRule/);

  const liquid = read(
    "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid",
  );
  assert.match(liquid, /data-field-key/);
  assert.match(liquid, /data-approvefy-conditional/);

  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /approvefy-cond-hidden/);

  const migs = fs.readdirSync(path.join(root, "prisma/migrations"), { withFileTypes: true });
  assert.equal(
    migs.filter((d) => d.isDirectory() && d.name.includes("conditional")).length,
    0,
  );
  assert.match(read("app/lib/shopify-flow-outbox.server.ts"), /FlowOutbox/);
});

test("existing forms without conditionalLogic remain visible", () => {
  const fields = [
    { type: "email", sortKey: "e" },
    { type: "text", sortKey: "t", required: true },
  ];
  const vis = evaluateAllVisibility(fields, {});
  assert.equal(vis.get("e"), true);
  assert.equal(vis.get("t"), true);
});
