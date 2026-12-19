/**
 * Phase 13C — Conditional automatic approval rules (pure evaluator + integrations).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const rules = await loadTsModule("app/lib/automatic-approval-rules.ts");
const testMode = await loadTsModule("app/lib/test-registration-mode.ts");
const health = await loadTsModule("app/lib/form-health-check.ts");

const baseConfig = (overrides = {}) => ({
  schemaVersion: 1,
  enabled: true,
  match: "all",
  rules: [],
  onMatch: "approve",
  onNoMatch: "pending",
  ...overrides,
});

test("1. Manual and unconditional auto modes preserve prior semantics", () => {
  const manual = rules.evaluateAutomaticApprovalRules(null, { valuesByFieldKey: {} }, {
    approvalMode: "manual",
  });
  assert.equal(manual.outcome, "pending");
  assert.equal(manual.reasonCode, "manual_mode");

  const auto = rules.evaluateAutomaticApprovalRules(null, { valuesByFieldKey: {} }, {
    approvalMode: "auto",
  });
  assert.equal(auto.outcome, "approve");
  assert.equal(auto.reasonCode, "unconditional_auto");
});

test("2. Conditional AND match → approve; non-match → pending", () => {
  const config = baseConfig({
    match: "all",
    rules: [
      {
        sourceKey: "builtin:country",
        sourceKind: "country",
        operator: "equals",
        value: "US",
      },
      {
        sourceKey: "builtin:email_domain",
        sourceKind: "email_domain",
        operator: "email_domain_equals",
        value: "example.com",
      },
    ],
  });
  const ok = rules.evaluateAutomaticApprovalRules(
    config,
    { country: "us", email: "a@example.com", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(ok.outcome, "approve");
  assert.equal(ok.reasonCode, "rules_matched");
  assert.equal(ok.details.every((d) => d.matched), true);

  const fail = rules.evaluateAutomaticApprovalRules(
    config,
    { country: "US", email: "a@other.com", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(fail.outcome, "pending");
  assert.equal(fail.reasonCode, "rules_not_matched");
});

test("3. Conditional OR match when any rule matches", () => {
  const config = baseConfig({
    match: "any",
    rules: [
      {
        sourceKey: "builtin:country",
        sourceKind: "country",
        operator: "equals",
        value: "GB",
      },
      {
        sourceKey: "builtin:company",
        sourceKind: "company",
        operator: "equals",
        value: "Acme",
      },
    ],
  });
  const ok = rules.evaluateAutomaticApprovalRules(
    config,
    { country: "DE", company: "acme", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(ok.outcome, "approve");
});

test("4. Empty enabled rule set and invalid config fail closed to pending", () => {
  const empty = rules.evaluateAutomaticApprovalRules(
    baseConfig({ rules: [] }),
    { country: "US", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(empty.outcome, "pending");
  assert.equal(empty.reasonCode, "empty_rules");

  const invalid = rules.evaluateAutomaticApprovalRules(
    { schemaVersion: 99, enabled: true, rules: [{ sourceKind: "nope" }] },
    { valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(invalid.outcome, "pending");
  assert.ok(
    invalid.reasonCode === "invalid_config" || invalid.configValid === false,
  );
});

test("5. Missing values do not satisfy positive or negative list operators", () => {
  const config = baseConfig({
    rules: [
      {
        sourceKey: "builtin:country",
        sourceKind: "country",
        operator: "is_not_in",
        value: "XX,YY",
      },
    ],
  });
  const missing = rules.evaluateAutomaticApprovalRules(
    config,
    { country: "", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(missing.outcome, "pending");
  assert.equal(missing.details[0].matched, false);
  assert.equal(missing.details[0].reasonCode, "missing_value");
});

test("6. Hidden fields never qualify for automatic approval", () => {
  const config = baseConfig({
    rules: [
      {
        sourceKey: "field:biz_type",
        sourceKind: "field",
        fieldKey: "biz_type",
        operator: "equals",
        value: "wholesale",
      },
    ],
  });
  const hidden = rules.evaluateAutomaticApprovalRules(
    config,
    {
      valuesByFieldKey: { biz_type: "wholesale" },
      visibilityByFieldKey: { biz_type: false },
      fieldsByKey: { biz_type: { type: "select", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(hidden.outcome, "pending");
  assert.equal(hidden.details[0].reasonCode, "field_hidden");
});

test("7. Email domain and country ISO normalization", () => {
  const config = baseConfig({
    rules: [
      {
        sourceKey: "builtin:email_domain",
        sourceKind: "email_domain",
        operator: "email_domain_equals",
        value: "@Example.COM",
      },
      {
        sourceKey: "builtin:country",
        sourceKind: "country",
        operator: "is_in",
        value: "us, gb",
      },
    ],
  });
  const ok = rules.evaluateAutomaticApprovalRules(
    config,
    { email: "User@example.com", country: "gb", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  assert.equal(ok.outcome, "approve");
  assert.equal(rules.extractEmailDomain("User@example.com"), "example.com");
});

test("8. Numeric comparisons and invalid typed values", () => {
  const config = baseConfig({
    rules: [
      {
        sourceKey: "field:qty",
        sourceKind: "field",
        fieldKey: "qty",
        operator: "gte",
        value: "10",
      },
    ],
  });
  const ok = rules.evaluateAutomaticApprovalRules(
    config,
    {
      valuesByFieldKey: { qty: "12" },
      fieldsByKey: { qty: { type: "number", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(ok.outcome, "approve");

  const bad = rules.evaluateAutomaticApprovalRules(
    config,
    {
      valuesByFieldKey: { qty: "n/a" },
      fieldsByKey: { qty: { type: "number", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(bad.outcome, "pending");
  assert.equal(bad.details[0].reasonCode, "numeric_invalid");
});

test("9. Checkbox operators and tax_id presence", () => {
  const config = baseConfig({
    match: "all",
    rules: [
      {
        sourceKey: "field:agree",
        sourceKind: "field",
        fieldKey: "agree",
        operator: "is_checked",
      },
      {
        sourceKey: "builtin:tax_id",
        sourceKind: "tax_id",
        operator: "is_present",
      },
    ],
  });
  const ok = rules.evaluateAutomaticApprovalRules(
    config,
    {
      taxId: "GB123",
      valuesByFieldKey: { agree: true },
      fieldsByKey: { agree: { type: "checkbox", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(ok.outcome, "approve");
});

test("10. Deleted / unsupported field references fail closed", () => {
  const config = baseConfig({
    rules: [
      {
        sourceKey: "field:gone",
        sourceKind: "field",
        fieldKey: "gone",
        operator: "equals",
        value: "x",
      },
    ],
  });
  const decision = rules.evaluateAutomaticApprovalRules(
    config,
    {
      valuesByFieldKey: { gone: "x" },
      fieldsByKey: { other: { type: "text", enabled: true } },
    },
    { approvalMode: "conditional" },
  );
  assert.equal(decision.outcome, "pending");
  assert.equal(decision.reasonCode, "stale_or_unsupported_rules");

  const fileType = rules.validateAutomaticApprovalRulesConfig(config, {
    knownFieldKeys: new Set(["doc"]),
    fieldsByKey: { doc: { type: "file_upload", enabled: true } },
  });
  // wrong field key still missing; password/file checked when meta present for matching key
  const badTypeConfig = baseConfig({
    rules: [
      {
        sourceKey: "field:doc",
        sourceKind: "field",
        fieldKey: "doc",
        operator: "is_present",
      },
    ],
  });
  const issues = rules.validateAutomaticApprovalRulesConfig(badTypeConfig, {
    knownFieldKeys: new Set(["doc"]),
    fieldsByKey: { doc: { type: "file_upload", enabled: true } },
  });
  assert.ok(issues.some((i) => i.code === "unsupported_field_type"));
  void fileType;
});

test("11. Unsupported operator for source kind rejected by sanitize", () => {
  const bad = rules.sanitizeAutomaticApprovalRules({
    schemaVersion: 1,
    enabled: true,
    match: "all",
    rules: [
      {
        sourceKind: "tax_id",
        operator: "gt",
        value: "1",
      },
    ],
  });
  assert.equal(bad, null);
});

test("12. Approval mode parsing stays backward compatible (source contract)", () => {
  const src = read("app/lib/customer-approval-settings.server.ts");
  assert.match(src, /raw === "auto"/);
  assert.match(src, /raw === "conditional"/);
  assert.match(src, /return "manual"/);
  assert.match(src, /automaticApprovalRules/);
  // Existing merchants without approvalMode / with manual must not flip to auto.
  assert.match(src, /CustomerApprovalMode = "auto" \| "manual" \| "conditional"/);
});

test("13. Audit metadata excludes PII-heavy payloads", () => {
  const decision = rules.evaluateAutomaticApprovalRules(
    baseConfig({
      rules: [
        {
          sourceKey: "builtin:country",
          sourceKind: "country",
          operator: "equals",
          value: "US",
        },
      ],
    }),
    { country: "US", email: "secret@example.com", valuesByFieldKey: {} },
    { approvalMode: "conditional" },
  );
  const meta = rules.approvalDecisionAuditMeta(decision);
  const serialized = JSON.stringify(meta);
  assert.equal(meta.outcome, "approve");
  assert.ok(!serialized.includes("secret@"));
  assert.ok(!serialized.includes("password"));
});

test("14. Test Registration Mode uses the same evaluator (simulation only)", () => {
  const fields = [
    { type: "email", label: "Email", enabled: true },
    { type: "country", label: "Country", enabled: true },
    { type: "company", label: "Company", enabled: true },
  ];
  const result = testMode.runTestRegistration({
    fields,
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "conditional",
    automaticApprovalRules: baseConfig({
      rules: [
        {
          sourceKey: "builtin:country",
          sourceKind: "country",
          operator: "equals",
          value: "US",
        },
      ],
    }),
    values: {
      email: "a@example.com",
      firstName: "A",
      lastName: "B",
      country: "US",
      company: "Co",
      customFields: {},
    },
  });
  assert.equal(result.sideEffects.customersCreated, false);
  assert.equal(result.sideEffects.registrationsWritten, false);
  assert.equal(result.sideEffects.emailsSent, false);
  assert.equal(result.sideEffects.flowEventsEmitted, false);
  const approvalCat = result.categories.find((c) => c.id === "approval");
  assert.ok(approvalCat);
  assert.equal(approvalCat.status, "simulated");
  assert.match(approvalCat.detail, /Predicted automatic approval/i);
  assert.match(approvalCat.detail, /not executed/i);
});

test("15. Form Health Check surfaces empty / missing rule diagnostics", () => {
  const fields = [
    { type: "email", label: "Email", enabled: true },
    { type: "country", label: "Country", enabled: true },
  ];
  const empty = health.runFormHealthCheck({
    fields,
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "conditional",
    automaticApprovalRules: baseConfig({ rules: [] }),
  });
  assert.ok(
    empty.diagnostics.some(
      (d) => d.id.includes("empty_rules") || d.message.includes("no rules"),
    ),
  );

  const missing = health.runFormHealthCheck({
    fields,
    source: "draft",
    merchantPlan: "premium",
    approvalMode: "conditional",
    automaticApprovalRules: baseConfig({
      rules: [
        {
          sourceKey: "field:deleted_field",
          sourceKind: "field",
          fieldKey: "deleted_field",
          operator: "equals",
          value: "x",
        },
      ],
    }),
  });
  assert.ok(missing.diagnostics.some((d) => d.message.includes("deleted_field")));
  assert.ok(
    missing.diagnostics.some((d) => d.id.includes("verification_disclaimer")),
  );
});

test("16. Bounded evaluation cost for max rules", () => {
  const many = [];
  for (let i = 0; i < rules.AUTOMATIC_APPROVAL_MAX_RULES; i++) {
    many.push({
      sourceKey: "builtin:country",
      sourceKind: "country",
      operator: "equals",
      value: "US",
    });
  }
  const config = baseConfig({ rules: many });
  const t0 = performance.now();
  for (let n = 0; n < 200; n++) {
    rules.evaluateAutomaticApprovalRules(
      config,
      { country: "US", valuesByFieldKey: {} },
      { approvalMode: "conditional" },
    );
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `expected <500ms for 200×${rules.AUTOMATIC_APPROVAL_MAX_RULES} rules, got ${ms}`);
});

test("17. Register path reuses approveCustomer; never trusts client approval", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /evaluateAutomaticApprovalRules/);
  assert.match(src, /Never trust client-provided approval/);
  assert.match(src, /approveCustomer/);
  assert.match(src, /automatic_approval_rules_evaluated/);
  assert.doesNotMatch(src, /formData\.get\(["']approved["']\)/);
  assert.doesNotMatch(src, /formData\.get\(["']approvalMode["']\)/);
});

test("18. Storefront assets do not embed approval rules engine", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.doesNotMatch(js, /evaluateAutomaticApprovalRules/);
  assert.doesNotMatch(js, /automaticApprovalRules/);
});

test("19. Settings UI exposes conditional mode without new navigation pages", () => {
  const panel = read("app/components/ApprovalSettingsPanel.tsx");
  assert.match(panel, /conditional/);
  assert.match(panel, /AutomaticApprovalRulesEditor/);
  const editor = read("app/components/AutomaticApprovalRulesEditor.tsx");
  assert.match(editor, /ui\.matchAllOption/);
  assert.match(editor, /ui\.matchAnyOption/);
  assert.match(editor, /UNSAFE_FIELD_TYPES/);
  assert.match(editor, /"password"/);
  const i18n = read("app/lib/settings-approval-ui-i18n.ts");
  assert.match(i18n, /Match all conditions \(AND\)/);
  assert.match(i18n, /Match any condition \(OR\)/);
  assert.match(i18n, /conditionalApprovalOption/);
});

test("20. No new migration required for Phase 13C rules storage", () => {
  const migrations = fs.readdirSync(path.join(REPO_ROOT, "prisma", "migrations"));
  assert.ok(!migrations.some((m) => /phase13c|automatic.?approval.?rules/i.test(m)));
});
