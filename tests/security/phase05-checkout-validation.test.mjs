/**
 * Approvefy V2 — Phase 05 Comprehensive Security & Integration Test Suite.
 *
 * Covers TWO clearly separated test tiers:
 *   Tier 1 — Real Official Shopify Function WASM Execution (`function-runner-9.2.3.exe`
 *            via `shopify app function run`, running the actual compiled Rust WASM binary).
 *   Tier 2 — Real Local PostgreSQL 17.9 (`approvefy_v2_staging`) + Mocked Shopify Admin GraphQL
 *            for Validation Lifecycle, Trusted Checkout Grants, and Phase 04 Engine Integration.
 *
 * NOTE: Real live Shopify development store checkout integration tests are NOT run in this
 * automated suite and remain explicitly reported as NOT RUN.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { findFunctionRunnerBinary as locateFunctionRunner } from "../lib/find-function-runner.mjs";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

// Safety guardrail: refuse to run against anything other than isolated local staging PostgreSQL
const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Phase 05 integration tests MUST target local isolated staging PostgreSQL only",
);

const configMod = await loadTsModule("app/lib/checkout-validation-config.ts");
const persistenceMod = await loadTsModule("app/lib/b2b-persistence.server.ts", {
  keepServerModules: ["form-customer-tags.server"],
});
const grantsMod = await loadTsModule("app/lib/b2b-checkout-grants.server.ts");
const lifecycleMod = await loadTsModule("app/lib/checkout-validation-lifecycle.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "shopify-b2b-capabilities.server",
    "form-customer-tags.server",
  ],
});
const engineMod = await loadTsModule("app/lib/b2b-approval-engine.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "approval-audit.server",
    "form-customer-tags.server",
    "b2b-company-settings.server",
    "company-tax-information.server",
    "shopify-b2b-capabilities.server",
    "b2b-checkout-grants.server",
  ],
});

// Locate official Shopify CLI binary & compiled WASM artifact
const EXT_DIR = path.join(repoRoot, "extensions", "checkout-validation");
const WASM_PATH = path.join(
  EXT_DIR,
  "target",
  "wasm32-unknown-unknown",
  "release",
  "checkout-validation.wasm",
);

const FUNCTION_RUNNER_BIN = locateFunctionRunner(repoRoot);

/**
 * Executes the compiled Rust WASM binary directly via Shopify's official `function-runner`
 * (`--export cart_validations_generate_run --json`), returning parsed output & real resource metrics.
 */
function runOfficialWasmFunction(inputPayload) {
  assert.ok(fs.existsSync(WASM_PATH), `Compiled WASM missing at ${WASM_PATH}`);
  assert.ok(
    FUNCTION_RUNNER_BIN && fs.existsSync(FUNCTION_RUNNER_BIN),
    "Official Shopify CLI function-runner binary not found",
  );

  const res = spawnSync(
    FUNCTION_RUNNER_BIN,
    ["-f", WASM_PATH, "--export", "cart_validations_generate_run", "--json"],
    {
      input: JSON.stringify(inputPayload),
      encoding: "utf8",
      timeout: 30_000,
    },
  );

  assert.equal(res.status, 0, `function-runner failed: ${res.stderr || res.stdout}`);
  const parsed = JSON.parse(res.stdout);
  const errors =
    parsed?.output?.operations?.[0]?.validationAdd?.errors ?? [];
  return {
    raw: parsed,
    errors,
    sizeBytes: parsed.size,
    memoryUsageKb: parsed.memory_usage,
    instructions: parsed.instructions,
  };
}

function makeConfigJson(overrides = {}) {
  return JSON.stringify(
    configMod.buildCheckoutValidationConfigPayload({
      mode: "strict_b2b",
      requireAuthentication: true,
      approvedTags: ["status:approved"],
      requireCompanyApproval: true,
      requireCompanyContact: true,
      configRevision: 1,
      ...overrides,
    }),
  );
}

function makeGrantsJson(customerId, grants) {
  return JSON.stringify({
    v: 1,
    grants: grants.map((g, i) => ({
      cust: customerId,
      rev: i + 1,
      ...g,
    })),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// TIER 1: REAL OFFICIAL SHOPIFY WASM EXECUTION TESTS
// ─────────────────────────────────────────────────────────────────────────────

describe("Phase 05 Tier 1 — Official Shopify WASM Function Execution (function-runner)", () => {
  test("WASM binary exists and complies with Shopify Function 256 KiB size limit", () => {
    const stat = fs.statSync(WASM_PATH);
    assert.ok(stat.size > 0, "WASM binary should be non-empty");
    assert.ok(
      stat.size <= 262_144,
      `WASM binary (${stat.size} bytes) exceeds Shopify 256 KiB (262,144 byte) limit`,
    );
  });

  test("Mode A (Off): allows guest checkout without errors and stays well under resource limits", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: false,
          customer: null,
          purchasingCompany: null,
        },
      },
      validation: {
        config: { value: makeConfigJson({ mode: "off", requireCompanyApproval: false }) },
      },
    });
    assert.equal(out.errors.length, 0);
    assert.ok(out.memoryUsageKb <= 10_240, `Memory ${out.memoryUsageKb} KiB > 10 MiB limit`);
    assert.ok(out.instructions < 11_000_000, `Instructions ${out.instructions} >= 11M limit`);
  });

  test("Mode B (Legacy Tag): blocks guest checkout when authentication required", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: false,
          customer: null,
          purchasingCompany: null,
        },
      },
      validation: {
        config: {
          value: makeConfigJson({
            mode: "legacy_tag",
            requireAuthentication: true,
            requireCompanyApproval: false,
          }),
        },
      },
    });
    assert.equal(out.errors.length, 1);
    assert.equal(out.errors[0].target, "$.cart");
    assert.match(out.errors[0].message, /sign in/i);
  });

  test("Mode B: CART_INTERACTION (localization/market) must not block guests", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CART_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: false,
          customer: null,
          purchasingCompany: null,
        },
      },
      validation: {
        config: {
          value: makeConfigJson({
            mode: "legacy_tag",
            requireAuthentication: true,
            requireCompanyApproval: false,
          }),
        },
      },
    });
    assert.equal(
      out.errors.length,
      0,
      "Localization POSTs revalidate cart as CART_INTERACTION; guest policy must not emit Cart Error",
    );
  });

  test("Mode B (Legacy Tag): blocks authenticated customer without approved tag", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: "gid://shopify/Customer/100",
            hasAnyTag: false,
            approvalGrants: null,
          },
          purchasingCompany: null,
        },
      },
      validation: {
        config: {
          value: makeConfigJson({
            mode: "legacy_tag",
            requireAuthentication: true,
            requireCompanyApproval: false,
          }),
        },
      },
    });
    assert.equal(out.errors.length, 1);
    assert.match(out.errors[0].message, /approved/i);
  });

  test("Mode B (Legacy Tag): accepts authenticated customer with approved tag (no B2B company needed)", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: "gid://shopify/Customer/101",
            hasAnyTag: true,
            approvalGrants: null,
          },
          purchasingCompany: null,
        },
      },
      validation: {
        config: {
          value: makeConfigJson({
            mode: "legacy_tag",
            requireAuthentication: true,
            requireCompanyApproval: false,
          }),
        },
      },
    });
    assert.equal(out.errors.length, 0);
  });

  test("Mode C (Strict B2B): blocks guest checkout", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: { isAuthenticated: false, customer: null, purchasingCompany: null },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Mode C (Strict B2B): REJECTS customer with approved tag alone (no purchasing company)", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: "gid://shopify/Customer/200",
            hasAnyTag: true,
            approvalGrants: null,
          },
          purchasingCompany: null,
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
    assert.match(out.errors[0].message, /approved company account/i);
  });

  test("Mode C (Strict B2B): REJECTS independent company membership without Approvefy grant", () => {
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: "gid://shopify/Customer/201",
            hasAnyTag: true,
            approvalGrants: null,
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/9001" },
            location: { id: "gid://shopify/CompanyLocation/9002" },
            contact: { id: "gid://shopify/CompanyContact/9003" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Mode C (Strict B2B): ACCEPTS valid Approvefy-approved customer/company/location/contact tuple", () => {
    const custId = "gid://shopify/Customer/300";
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_COMPLETION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: custId,
            hasAnyTag: false, // Even without tag, verified B2B grant + company context passes
            approvalGrants: {
              value: makeGrantsJson(custId, [
                {
                  c: "gid://shopify/Company/301",
                  l: "gid://shopify/CompanyLocation/302",
                  ct: "gid://shopify/CompanyContact/303",
                  s: "approved",
                },
              ]),
            },
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/301" },
            location: { id: "gid://shopify/CompanyLocation/302" },
            contact: { id: "gid://shopify/CompanyContact/303" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 0);
    assert.ok(out.instructions < 11_000_000);
    assert.ok(out.memoryUsageKb <= 10_240);
  });

  test("Mode C (Strict B2B): REJECTS customer approved for a DIFFERENT company", () => {
    const custId = "gid://shopify/Customer/300";
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: custId,
            hasAnyTag: true,
            approvalGrants: {
              value: makeGrantsJson(custId, [
                {
                  c: "gid://shopify/Company/301",
                  l: "gid://shopify/CompanyLocation/302",
                  ct: "gid://shopify/CompanyContact/303",
                  s: "approved",
                },
              ]),
            },
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/999" },
            location: { id: "gid://shopify/CompanyLocation/302" },
            contact: { id: "gid://shopify/CompanyContact/303" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Mode C (Strict B2B): REJECTS mismatched company location", () => {
    const custId = "gid://shopify/Customer/300";
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: custId,
            hasAnyTag: true,
            approvalGrants: {
              value: makeGrantsJson(custId, [
                {
                  c: "gid://shopify/Company/301",
                  l: "gid://shopify/CompanyLocation/302",
                  ct: "gid://shopify/CompanyContact/303",
                  s: "approved",
                },
              ]),
            },
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/301" },
            location: { id: "gid://shopify/CompanyLocation/999" },
            contact: { id: "gid://shopify/CompanyContact/303" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Mode C (Strict B2B): REJECTS mismatched company contact", () => {
    const custId = "gid://shopify/Customer/300";
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: custId,
            hasAnyTag: true,
            approvalGrants: {
              value: makeGrantsJson(custId, [
                {
                  c: "gid://shopify/Company/301",
                  l: "gid://shopify/CompanyLocation/302",
                  ct: "gid://shopify/CompanyContact/303",
                  s: "approved",
                },
              ]),
            },
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/301" },
            location: { id: "gid://shopify/CompanyLocation/302" },
            contact: { id: "gid://shopify/CompanyContact/999" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Mode C (Strict B2B): REJECTS revoked approval grant", () => {
    const custId = "gid://shopify/Customer/300";
    const out = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: custId,
            hasAnyTag: true,
            approvalGrants: {
              value: makeGrantsJson(custId, [
                {
                  c: "gid://shopify/Company/301",
                  l: "gid://shopify/CompanyLocation/302",
                  ct: "gid://shopify/CompanyContact/303",
                  s: "revoked",
                },
              ]),
            },
          },
          purchasingCompany: {
            company: { id: "gid://shopify/Company/301" },
            location: { id: "gid://shopify/CompanyLocation/302" },
            contact: { id: "gid://shopify/CompanyContact/303" },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(out.errors.length, 1);
  });

  test("Fail-closed: missing, malformed, or unsupported config version blocks checkout safely", () => {
    const cases = [
      null,
      "{broken-json",
      JSON.stringify({ v: 99, mode: "off" }),
      JSON.stringify({ v: 1, mode: "unknown_mode" }),
    ];
    for (const rawConfig of cases) {
      const out = runOfficialWasmFunction({
        buyerJourney: { step: "CHECKOUT_INTERACTION" },
        cart: {
          buyerIdentity: {
            isAuthenticated: true,
            customer: { id: "gid://shopify/Customer/300", hasAnyTag: true, approvalGrants: null },
            purchasingCompany: null,
          },
        },
        validation: {
          config: rawConfig === null ? null : { value: rawConfig },
        },
      });
      assert.equal(out.errors.length, 1, `Config ${String(rawConfig)} must fail closed`);
    }
  });

  test("All 7 fixture files execute cleanly through official Shopify function-runner", () => {
    const fixturesDir = path.join(EXT_DIR, "fixtures");
    const files = fs.readdirSync(fixturesDir).filter((f) => f.endsWith(".json")).sort();
    assert.ok(files.length >= 7, "Expected at least 7 test fixtures");
    for (const f of files) {
      const fixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, f), "utf8"));
      const out = runOfficialWasmFunction(fixture);
      assert.ok(out.memoryUsageKb <= 10_240);
      assert.ok(out.instructions < 11_000_000);
      if (f.includes("allowed")) {
        assert.equal(out.errors.length, 0, `${f} should allow checkout`);
      } else {
        assert.equal(out.errors.length, 1, `${f} should block checkout`);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TIER 2: REAL LOCAL POSTGRESQL 17.9 + MOCKED SHOPIFY ADMIN GRAPHQL TESTS
// ─────────────────────────────────────────────────────────────────────────────

function createPhase05MockShopifyAdmin(initial = {}) {
  let seq = 5000;
  const nextId = (type) => `gid://shopify/${type}/${++seq}`;

  const state = {
    isShopifyPlus: initial.isShopifyPlus ?? true,
    customerAccountsVersion: initial.customerAccountsVersion ?? "NEW_CUSTOMER_ACCOUNTS",
    companiesAccessError: initial.companiesAccessError ?? null,
    grantedScopes: initial.grantedScopes ?? [
      "read_customers",
      "write_customers",
      "read_companies",
      "write_companies",
      "read_validations",
      "write_validations",
    ],
    functionInstalled: initial.functionInstalled ?? true,
    approvefyFunctionId: initial.approvefyFunctionId ?? "gid://shopify/ShopifyFunction/7001",
    validations: new Map(), // id -> { id, title, enabled, blockOnFailure, shopifyFunction, metafield }
    customers: new Map(), // id -> { id, email, tags, metafields: Map<string, string> }
    companies: new Map(), // id -> { id, name, externalId, locations, contactRoles, contacts }
    hooks: initial.hooks ?? {},
    validationCreateCount: 0,
    validationUpdateCount: 0,
    thirdPartyMutations: 0,
    metafieldsSetCount: 0,
  };

  for (const v of initial.validations ?? []) {
    state.validations.set(v.id, v);
  }
  for (const c of initial.customers ?? []) {
    state.customers.set(c.id, {
      tags: [],
      metafields: new Map(),
      ...c,
    });
  }
  for (const co of initial.companies ?? []) {
    state.companies.set(co.id, {
      locations: [],
      contactRoles: [
        { id: `${co.id}/role/ordering`, name: "Ordering only" },
        { id: `${co.id}/role/admin`, name: "Location admin" },
      ],
      contacts: [],
      ...co,
    });
  }

  function respond(data, errors) {
    return new Response(JSON.stringify(errors ? { data, errors } : { data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  function findCustomerByEmail(email) {
    const lower = String(email || "").trim().toLowerCase();
    for (const c of state.customers.values()) {
      if (String(c.email || "").trim().toLowerCase() === lower) return c;
    }
    return null;
  }

  function getCustomerProfiles(customerGid) {
    const profiles = [];
    for (const co of state.companies.values()) {
      for (const ct of co.contacts) {
        if (ct.customerId === customerGid) {
          profiles.push({
            id: ct.id,
            company: {
              id: co.id,
              name: co.name,
              externalId: co.externalId ?? null,
              locations: {
                nodes: co.locations.map((l) => ({ id: l.id, name: l.name, externalId: l.externalId ?? null })),
              },
            },
          });
        }
      }
    }
    return profiles;
  }

  const admin = {
    async graphql(query, options = {}) {
      const q = String(query || "");
      const variables = options.variables ?? {};
      const opMatch = q.match(/(?:query|mutation)\s+(\w+)/);
      const opName = opMatch ? opMatch[1] : "Anonymous";

      if (state.hooks[opName]) {
        const override = await state.hooks[opName](variables, state);
        if (override !== undefined) {
          return override instanceof Response ? override : respond(override);
        }
      }

      // 1. Scopes
      if (q.includes("ApprovefyCurrentAppScopes")) {
        return respond({
          currentAppInstallation: {
            id: "gid://shopify/AppInstallation/1",
            accessScopes: state.grantedScopes.map((handle) => ({ handle })),
          },
        });
      }

      // 2. Capabilities
      if (q.includes("ShopB2bCapabilities")) {
        return respond({
          shop: {
            plan: {
              shopifyPlus: state.isShopifyPlus,
              partnerDevelopment: false,
              publicDisplayName: state.isShopifyPlus ? "Shopify Plus" : "Basic Shopify",
            },
            customerAccountsV2: {
              customerAccountsVersion: state.customerAccountsVersion,
              loginRequiredAtCheckout: true,
            },
          },
        });
      }
      if (q.includes("ProbeShopB2bCompaniesAccess")) {
        if (state.companiesAccessError) {
          return respond(null, [{ message: state.companiesAccessError }]);
        }
        return respond({ companies: { nodes: [] } });
      }

      // 3. Shopify Functions discovery
      if (q.includes("ApprovefyListValidationFunctions")) {
        return respond({
          shopifyFunctions: {
            nodes: state.functionInstalled
              ? [
                  {
                    id: state.approvefyFunctionId,
                    title: "Approvefy Checkout Validation",
                    apiType: "cart_checkout_validation",
                    apiVersion: "2026-01",
                    app: { id: "gid://shopify/App/999", handle: "approvefy-b2b" },
                  },
                ]
              : [],
          },
        });
      }

      // 4. List Validations
      if (q.includes("ApprovefyListValidations")) {
        return respond({
          validations: { nodes: [...state.validations.values()] },
        });
      }

      // 5. Validation Create
      if (q.includes("validationCreate(")) {
        state.validationCreateCount += 1;
        const inp = variables.validation;
        const id = nextId("Validation");
        const mf = (inp.metafields ?? [])[0];
        const node = {
          id,
          title: inp.title,
          enabled: Boolean(inp.enable),
          blockOnFailure: Boolean(inp.blockOnFailure),
          shopifyFunction: {
            id: state.approvefyFunctionId,
            title: "Approvefy Checkout Validation",
            apiType: "cart_checkout_validation",
            apiVersion: "2026-01",
          },
          metafield: mf
            ? { id: nextId("Metafield"), value: mf.value, type: mf.type }
            : null,
        };
        state.validations.set(id, node);
        return respond({
          validationCreate: { validation: node, userErrors: [] },
        });
      }

      // 6. Validation Update
      if (q.includes("validationUpdate(")) {
        state.validationUpdateCount += 1;
        const existing = state.validations.get(variables.id);
        if (!existing) {
          return respond({
            validationUpdate: {
              validation: null,
              userErrors: [{ field: ["id"], message: "Validation not found" }],
            },
          });
        }
        if (existing.shopifyFunction?.id !== state.approvefyFunctionId) {
          state.thirdPartyMutations += 1;
        }
        const inp = variables.validation ?? {};
        const mf = (inp.metafields ?? [])[0];
        const updated = {
          ...existing,
          title: inp.title ?? existing.title,
          enabled: inp.enable !== undefined ? Boolean(inp.enable) : existing.enabled,
          blockOnFailure:
            inp.blockOnFailure !== undefined
              ? Boolean(inp.blockOnFailure)
              : existing.blockOnFailure,
          metafield: mf
            ? { id: existing.metafield?.id ?? nextId("Metafield"), value: mf.value, type: mf.type }
            : existing.metafield,
        };
        state.validations.set(variables.id, updated);
        return respond({
          validationUpdate: { validation: updated, userErrors: [] },
        });
      }

      // 7. Checkout Approval Grants Metafield Ops
      if (q.includes("ApprovefyEnsureCheckoutGrantsDefinition")) {
        return respond({
          metafieldDefinitionCreate: {
            createdDefinition: {
              id: "gid://shopify/MetafieldDefinition/888",
              namespace: "$app:approvefy",
              key: "b2b_checkout_grants",
            },
            userErrors: [],
          },
        });
      }
      if (q.includes("ApprovefyCustomerCheckoutGrants")) {
        const c = state.customers.get(variables.id);
        const val = c?.metafields?.get("$app:approvefy/b2b_checkout_grants") ?? null;
        return respond({
          customer: c
            ? {
                id: c.id,
                approvalGrants: val
                  ? { id: `${c.id}/mf/grants`, value: val, type: "json" }
                  : null,
              }
            : null,
        });
      }
      if (q.includes("metafieldsSet(")) {
        state.metafieldsSetCount += 1;
        const items = variables.metafields ?? [];
        const saved = [];
        for (const item of items) {
          const c = state.customers.get(item.ownerId);
          if (c) {
            c.metafields.set(`${item.namespace}/${item.key}`, item.value);
          }
          saved.push({
            id: nextId("Metafield"),
            namespace: item.namespace,
            key: item.key,
            value: item.value,
          });
        }
        return respond({ metafieldsSet: { metafields: saved, userErrors: [] } });
      }

      // 8. Customer / Company / Contact / Role / Tag ops for Phase 04 Engine integration
      if (q.includes("customers(first:")) {
        const emailMatch = String(variables.query || "").match(/email:([^\s]+)/i);
        const c = emailMatch ? findCustomerByEmail(emailMatch[1]) : null;
        return respond({
          customers: {
            nodes: c
              ? [
                  {
                    id: c.id,
                    email: c.email,
                    tags: c.tags,
                    companyContactProfiles: getCustomerProfiles(c.id),
                  },
                ]
              : [],
          },
        });
      }
      if (q.includes("customer(id:")) {
        const c = state.customers.get(variables.id);
        return respond({
          customer: c
            ? {
                id: c.id,
                email: c.email,
                tags: c.tags,
                companyContactProfiles: getCustomerProfiles(c.id),
              }
            : null,
        });
      }
      if (q.includes("customerCreate(")) {
        const id = nextId("Customer");
        const c = {
          id,
          email: variables.input.email,
          tags: [],
          metafields: new Map(),
        };
        state.customers.set(id, c);
        return respond({ customerCreate: { customer: { id, email: c.email }, userErrors: [] } });
      }
      if (q.includes("companies(first:")) {
        return respond({ companies: { nodes: [] } });
      }
      if (q.includes("company(id:")) {
        const co = state.companies.get(variables.id);
        if (!co) return respond({ company: null });
        return respond({
          company: {
            id: co.id,
            name: co.name,
            externalId: co.externalId ?? null,
            contactCount: co.contacts.length,
            ordersCount: { count: 0 },
            mainContact: co.contacts[0] ? { id: co.contacts[0].id } : null,
            defaultRole: co.contactRoles[0] ?? null,
            contactRoles: { nodes: co.contactRoles, pageInfo: { hasNextPage: false, endCursor: null } },
            locations: { nodes: co.locations, pageInfo: { hasNextPage: false, endCursor: null } },
            contacts: {
              nodes: co.contacts.map((ct) => ({
                id: ct.id,
                customer: { id: ct.customerId, email: state.customers.get(ct.customerId)?.email ?? null },
              })),
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        });
      }
      if (q.includes("companyContact(id:")) {
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === variables.id);
          if (ct) {
            return respond({
              companyContact: {
                id: ct.id,
                customer: { id: ct.customerId, email: state.customers.get(ct.customerId)?.email ?? null },
                company: { id: co.id, name: co.name },
                roleAssignments: {
                  nodes: (ct.roleAssignments ?? []).map((ra) => ({
                    id: ra.id,
                    company: { id: co.id },
                    companyLocation: { id: ra.locationId },
                    role: { id: ra.roleId, name: ra.roleName },
                  })),
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            });
          }
        }
        return respond({ companyContact: null });
      }
      if (q.includes("companyCreate(")) {
        const coId = nextId("Company");
        const locId = nextId("CompanyLocation");
        const co = {
          id: coId,
          name: variables.input.company.name,
          externalId: variables.input.company.externalId ?? null,
          locations: [{ id: locId, name: variables.input.companyLocation?.name ?? variables.input.company.name }],
          contactRoles: [
            { id: `${coId}/role/ordering`, name: "Ordering only" },
            { id: `${coId}/role/admin`, name: "Location admin" },
          ],
          contacts: [],
        };
        state.companies.set(coId, co);
        return respond({
          companyCreate: {
            company: { id: coId, name: co.name, externalId: co.externalId, locations: { nodes: co.locations }, mainContact: null },
            userErrors: [],
          },
        });
      }
      if (q.includes("companyAssignCustomerAsContact(")) {
        const co = state.companies.get(variables.companyId);
        let ct = co.contacts.find((x) => x.customerId === variables.customerId);
        if (!ct) {
          ct = { id: nextId("CompanyContact"), customerId: variables.customerId, roleAssignments: [] };
          co.contacts.push(ct);
        }
        return respond({
          companyAssignCustomerAsContact: { companyContact: { id: ct.id }, userErrors: [] },
        });
      }
      if (q.includes("companyAssignMainContact(")) {
        return respond({
          companyAssignMainContact: { company: { id: variables.companyId }, userErrors: [] },
        });
      }
      if (q.includes("companyContactAssignRoles(") || q.includes("companyContactAssignRole(")) {
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === variables.companyContactId);
          if (ct) {
            const rolesToAssign = variables.rolesToAssign ?? [
              {
                companyContactRoleId: variables.companyContactRoleId,
                companyLocationId: variables.companyLocationId,
              },
            ];
            const created = [];
            for (const item of rolesToAssign) {
              const role = co.contactRoles.find((r) => r.id === item.companyContactRoleId);
              const raId = nextId("CompanyContactRoleAssignment");
              ct.roleAssignments.push({
                id: raId,
                roleId: role?.id ?? item.companyContactRoleId,
                roleName: role?.name ?? "Ordering only",
                locationId: item.companyLocationId,
              });
              created.push({
                id: raId,
                role: { id: role?.id ?? item.companyContactRoleId, name: role?.name ?? "Ordering only" },
                companyLocation: { id: item.companyLocationId },
              });
            }
            return respond({
              companyContactAssignRoles: { roleAssignments: created, userErrors: [] },
              companyContactAssignRole: { companyContactRoleAssignment: created[0], userErrors: [] },
            });
          }
        }
      }
      if (q.includes("companyContactRevokeRoles(")) {
        const revokeSet = new Set(variables.roleAssignmentIds ?? []);
        const revoked = [];
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === variables.companyContactId);
          if (!ct) continue;
          ct.roleAssignments = ct.roleAssignments.filter((ra) => {
            if (revokeSet.has(ra.id)) {
              revoked.push(ra.id);
              return false;
            }
            return true;
          });
        }
        return respond({
          companyContactRevokeRoles: { revokedRoleAssignmentIds: revoked, userErrors: [] },
        });
      }
      if (q.includes("V2CustomerTagsBatch")) {
        const c = state.customers.get(variables.id);
        if (c) {
          const rm = new Set(variables.remove ?? []);
          c.tags = c.tags.filter((t) => !rm.has(t));
          for (const t of variables.add ?? []) if (!c.tags.includes(t)) c.tags.push(t);
        }
        return respond({
          tagsRemove: { node: { id: variables.id }, userErrors: [] },
          tagsAdd: { node: { id: variables.id }, userErrors: [] },
        });
      }
      if (q.includes("companyLocationUpdate")) {
        return respond({ companyLocationUpdate: { companyLocation: { id: variables.companyLocationId }, userErrors: [] } });
      }
      if (q.includes("companyLocationTaxSettingsUpdate")) {
        return respond({ companyLocationTaxSettingsUpdate: { companyLocation: { id: variables.companyLocationId }, userErrors: [] } });
      }

      throw new Error(`Unhandled mock GraphQL op ${opName}: ${q.slice(0, 120)}`);
    },
  };

  return { admin, state };
}

describe("Phase 05 Tier 2 — Real Local Staging PostgreSQL + Mocked Shopify Admin GraphQL", () => {
  let db;
  const SHOP_A = "phase05-tenant-a.example.myshopify.com";
  const SHOP_B = "phase05-tenant-b.example.myshopify.com";

  before(async () => {
    db = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
    await db.$connect();
    await db.approvalAuditLog.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await db.registration.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await db.appSettings.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
  });

  after(async () => {
    if (db) {
      await db.approvalAuditLog.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.registration.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.appSettings.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
      await db.$disconnect();
    }
  });

  test("Strict B2B Mode is disabled by default and cross-tenant settings are strictly isolated", async () => {
    assert.equal(persistenceMod.DEFAULT_B2B_ACCESS_SETTINGS.strictB2bMode, false);
    assert.equal(persistenceMod.DEFAULT_B2B_ACCESS_SETTINGS.checkoutProtectionMode, "off");

    const { admin } = createPhase05MockShopifyAdmin();
    const resA = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_A,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    assert.equal(resA.ok, true);
    assert.equal(resA.activationStatus, "active_verified");

    const loadedA = await persistenceMod.getB2bAccessSettingsForShop(SHOP_A, db);
    const loadedB = await persistenceMod.getB2bAccessSettingsForShop(SHOP_B, db);

    assert.equal(loadedA.settings.checkoutProtectionMode, "strict_b2b");
    assert.equal(loadedA.settings.strictB2bMode, true);
    assert.equal(loadedB.settings.checkoutProtectionMode, "off");
    assert.equal(loadedB.settings.strictB2bMode, false);
    assert.equal(loadedB.settings.checkoutValidationRemote, null);
  });

  test("Missing Shopify validation scopes returns missing_permission without mutating Shopify", async () => {
    const { admin, state } = createPhase05MockShopifyAdmin({
      grantedScopes: ["read_customers", "write_customers"],
    });
    const res = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "legacy_tag" },
      { db },
    );
    assert.equal(res.ok, false);
    assert.equal(res.activationStatus, "missing_permission");
    assert.equal(res.errorCode, "MISSING_VALIDATION_SCOPES");
    assert.equal(state.validationCreateCount, 0);
  });

  test("Missing validation scopes still report an installed Checkout Validation Function", async () => {
    const { admin } = createPhase05MockShopifyAdmin({
      grantedScopes: ["read_customers", "write_customers"],
      functionInstalled: true,
    });
    const readiness = await lifecycleMod.inspectCheckoutValidationReadiness(admin, SHOP_B, {
      persistSnapshot: false,
      db,
    });
    assert.equal(readiness.scopes.hasRequiredScopes, false);
    assert.deepEqual(readiness.scopes.missingScopes, ["read_validations", "write_validations"]);
    assert.equal(readiness.functionInfo.installed, true);
    assert.equal(readiness.remote.functionInstalled, true);
    // Protection is off, so missing optional scopes are not an error.
    assert.equal(readiness.remote.activationStatus, "not_configured");
    assert.equal(
      readiness.eligibility.legacyTagBlockers.some((blocker) =>
        blocker.includes("not yet deployed/installed"),
      ),
      false,
    );
    assert.equal(
      readiness.eligibility.legacyTagBlockers.some((blocker) =>
        blocker.includes("read_validations"),
      ),
      true,
    );
  });

  test("Unsupported merchant capabilities block Strict B2B while allowing Legacy Tag mode", async () => {
    const { admin } = createPhase05MockShopifyAdmin({
      isShopifyPlus: false,
      customerAccountsVersion: "CLASSIC_CUSTOMER_ACCOUNTS",
    });

    const strictAttempt = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    assert.equal(strictAttempt.ok, false);
    assert.equal(strictAttempt.activationStatus, "unsupported_merchant_config");

    const legacyAttempt = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "legacy_tag", approvedTags: ["status:approved", "wholesale"] },
      { db },
    );
    assert.equal(legacyAttempt.ok, true);
    assert.equal(legacyAttempt.activationStatus, "active_verified");
    assert.equal(legacyAttempt.remote.remoteBlockOnFailure, false);
  });

  test("Duplicate validation creation prevention & third-party validation non-interference", async () => {
    const thirdPartyValidation = {
      id: "gid://shopify/Validation/third-party-1",
      title: "Other App Fraud Blocker",
      enabled: true,
      blockOnFailure: true,
      shopifyFunction: {
        id: "gid://shopify/ShopifyFunction/other-app-fn",
        title: "Other App Function",
        apiType: "cart_checkout_validation",
        apiVersion: "2026-01",
      },
      metafield: null,
    };
    const { admin, state } = createPhase05MockShopifyAdmin({
      validations: [thirdPartyValidation],
    });

    // Repeat activation 3 times — must create ONLY ONE Approvefy validation!
    const r1 = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    const r2 = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    const r3 = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "legacy_tag" },
      { db },
    );

    assert.equal(r1.ok, true);
    assert.equal(r1.remote.remoteBlockOnFailure, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, true);
    assert.equal(r3.remote.remoteBlockOnFailure, false);
    assert.equal(state.validationCreateCount, 1, "Must NEVER create duplicate validation instances");
    assert.equal(state.thirdPartyMutations, 0, "Must NEVER modify another app's validation rules");
    assert.equal(state.validations.get("gid://shopify/Validation/third-party-1").enabled, true);
  });

  test("Shopify mutation timeout reconciliation recovers cleanly without creating duplicates", async () => {
    let firstCreateTimedOut = false;
    const { admin, state } = createPhase05MockShopifyAdmin({
      hooks: {
        ApprovefyValidationCreate: async (variables, st) => {
          if (!firstCreateTimedOut) {
            firstCreateTimedOut = true;
            // Simulate Shopify actually creating the validation remotely, then timing out on response!
            st.validationCreateCount += 1;
            const id = "gid://shopify/Validation/timed-out-created-1";
            st.validations.set(id, {
              id,
              title: variables.validation.title,
              enabled: true,
              blockOnFailure: Boolean(variables.validation.blockOnFailure),
              shopifyFunction: {
                id: st.approvefyFunctionId,
                title: "Approvefy Checkout Validation",
                apiType: "cart_checkout_validation",
                apiVersion: "2026-01",
              },
              metafield: {
                id: "gid://shopify/Metafield/timed-out-1",
                value: variables.validation.metafields[0].value,
                type: "json",
              },
            });
            throw new Error("Shopify Admin GraphQL request timed out (ETIMEDOUT)");
          }
          return undefined;
        },
      },
    });

    const first = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    assert.equal(first.ok, false);
    assert.equal(first.activationStatus, "pending_activation");
    assert.equal(first.errorCode, "SHOPIFY_MUTATION_TIMEOUT");

    // Retry reconciles the existing remote validation and updates it instead of creating a duplicate!
    const retry = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: true },
      { db },
    );
    assert.equal(retry.ok, true);
    assert.equal(retry.activationStatus, "active_verified");
    assert.equal(state.validationCreateCount, 1, "Retry must NOT create a second validation");
    assert.equal(state.validationUpdateCount, 1, "Retry should reconcile and update existing validation");

    // Emergency disable works cleanly
    const off = await lifecycleMod.disableCheckoutValidation(admin, SHOP_B, { db });
    assert.equal(off.ok, true);
    assert.equal(off.remote.remoteEnabled, false);
    assert.equal(off.remote.remoteBlockOnFailure, false);
  });

  test("Verified B2B approval publishes checkout grant that passes real WASM Strict B2B execution", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "buyer-strict@example.test",
        firstName: "Avery",
        lastName: "Buyer",
        company: "Apex Industrial Ltd",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin, state } = createPhase05MockShopifyAdmin();
    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      actorId: "tester",
      sendNotification: false,
      db,
    });

    assert.equal(res.ok, true);
    assert.equal(res.status, "approved");
    assert.equal(res.approvalState, "verified_approved");

    const customer = state.customers.get(res.customerGid);
    const grantsJson = customer.metafields.get("$app:approvefy/b2b_checkout_grants");
    assert.ok(grantsJson, "Trusted checkout approval grant metafield must be published");

    // Feed the exact Shopify metafield published by the approval engine into the REAL WASM Function!
    const wasmResult = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: {
            id: res.customerGid,
            hasAnyTag: true,
            approvalGrants: { value: grantsJson },
          },
          purchasingCompany: {
            company: { id: res.companyGid },
            location: { id: res.locationGid },
            contact: { id: res.companyContactGid },
          },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(wasmResult.errors.length, 0, "Engine-published grant must pass real WASM Strict B2B");
  });

  test("Failed metafield synchronization blocks approval commit and sends zero emails", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "grant-fail@example.test",
        firstName: "Grant",
        lastName: "Fail",
        company: "Grant Fail Corp",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    let emailsSent = 0;
    const { admin } = createPhase05MockShopifyAdmin({
      hooks: {
        ApprovefySetCheckoutMetafields: async () => ({
          metafieldsSet: {
            metafields: [],
            userErrors: [{ field: ["metafields"], message: "Metafield write temporarily unavailable" }],
          },
        }),
      },
    });

    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      db,
      notificationAdapter: {
        sendApproval: async () => {
          emailsSent += 1;
          return { sent: true };
        },
        sendRejection: async () => ({ sent: true }),
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.errorCode, "CHECKOUT_GRANT_SYNC_FAILED");
    // After Step 12 commit-before-grant, failures must remain grant_sync_pending so the
    // durable outbox worker / merchant retryGrantSync can recover (not demote to recoverable_failure).
    assert.equal(res.approvalState, "grant_sync_pending");
    assert.equal(emailsSent, 0, "Zero approval emails may be sent if checkout grant sync fails");

    const dbRow = await db.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbRow.status, "pending", "Registration must NOT be marked approved on grant sync failure");
    assert.equal(dbRow.approvalState, "grant_sync_pending");
    const workflow = dbRow.customData?._approvefyV2Workflow || {};
    assert.ok(
      workflow.grantOutbox && typeof workflow.grantOutbox === "object",
      "Durable grantOutbox must remain for recovery after grant publish failure",
    );
  });

  test("Stale approval worker is fenced BEFORE publishing checkout approval grant", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "stale-worker-grant@example.test",
        firstName: "Stale",
        lastName: "Worker",
        company: "Fenced Grant LLC",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin, state } = createPhase05MockShopifyAdmin();
    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      sendNotification: false,
      db,
      hooks: {
        afterStep: async (step) => {
          if (step === "verification_started") {
            // Simulate a newer worker claiming the registration right before grant publication!
            await db.registration.update({
              where: { id: reg.id },
              data: {
                approvalOperationId: "newer-worker-op-999",
                approvalVersion: { increment: 1 },
                approvalLeaseExpiresAt: new Date(Date.now() + 60_000),
              },
            });
          }
        },
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.errorCode, "STALE_WORKER_FENCED");
    assert.equal(
      state.metafieldsSetCount,
      0,
      "Stale worker MUST abort BEFORE writing checkout approval grant metafield",
    );
  });

  test("Scoped revocation removes ONLY targeted company grant, preserves other company grant, and verifies via WASM", async () => {
    const custId = "gid://shopify/Customer/8801";
    const co1 = "gid://shopify/Company/8811";
    const loc1 = "gid://shopify/CompanyLocation/8812";
    const ct1 = "gid://shopify/CompanyContact/8813";
    const co2 = "gid://shopify/Company/8821";
    const loc2 = "gid://shopify/CompanyLocation/8822";
    const ct2 = "gid://shopify/CompanyContact/8823";

    const initialGrants = makeGrantsJson(custId, [
      { c: co1, l: loc1, ct: ct1, s: "approved" },
      { c: co2, l: loc2, ct: ct2, s: "approved" },
    ]);

    const { admin, state } = createPhase05MockShopifyAdmin({
      customers: [
        {
          id: custId,
          email: "multi-co@example.test",
          tags: ["status:approved", "vip-merchant-tag"],
          metafields: new Map([["$app:approvefy/b2b_checkout_grants", initialGrants]]),
        },
      ],
      companies: [
        {
          id: co1,
          name: "Company One",
          locations: [{ id: loc1, name: "HQ 1" }],
          contacts: [
            {
              id: ct1,
              customerId: custId,
              roleAssignments: [
                { id: "ra-approvefy-1", roleId: `${co1}/role/ordering`, roleName: "Ordering only", locationId: loc1 },
              ],
            },
          ],
        },
      ],
    });

    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "multi-co@example.test",
        firstName: "Multi",
        lastName: "Buyer",
        company: "Company One",
        customerId: custId,
        shopifyCompanyId: co1,
        shopifyCompanyLocationId: loc1,
        shopifyCompanyContactId: ct1,
        status: "approved",
        approvalState: "verified_approved",
        registrationType: "company",
        customData: {
          _formType: "company",
          _approvefyV2Workflow: {
            grantedRoleAssignmentIds: ["ra-approvefy-1"],
            grantedApprovalTags: ["status:approved"],
            checkoutGrantSynced: true,
          },
        },
      },
    });

    const revRes = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      sendNotification: false,
      db,
    });

    assert.equal(revRes.ok, true);
    assert.equal(revRes.approvalState, "revocation_completed");

    const updatedGrantsJson = state.customers
      .get(custId)
      .metafields.get("$app:approvefy/b2b_checkout_grants");

    // Company 1 must NOW be BLOCKED by real WASM Strict B2B!
    const wasmCo1 = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: { id: custId, hasAnyTag: false, approvalGrants: { value: updatedGrantsJson } },
          purchasingCompany: { company: { id: co1 }, location: { id: loc1 }, contact: { id: ct1 } },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(wasmCo1.errors.length, 1, "Revoked Company 1 must be blocked in Strict B2B");

    // Company 2 must STILL be ALLOWED by real WASM Strict B2B!
    const wasmCo2 = runOfficialWasmFunction({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          customer: { id: custId, hasAnyTag: false, approvalGrants: { value: updatedGrantsJson } },
          purchasingCompany: { company: { id: co2 }, location: { id: loc2 }, contact: { id: ct2 } },
        },
      },
      validation: { config: { value: makeConfigJson({ mode: "strict_b2b" }) } },
    });
    assert.equal(wasmCo2.errors.length, 0, "Unrelated Company 2 grant must remain intact");
  });

  test("Failed checkout grant revocation marks revocation_failed, flags security risk, and sends zero emails", async () => {
    const custId = "gid://shopify/Customer/8901";
    const co1 = "gid://shopify/Company/8911";
    const loc1 = "gid://shopify/CompanyLocation/8912";
    const ct1 = "gid://shopify/CompanyContact/8913";

    const initialGrants = makeGrantsJson(custId, [
      { c: co1, l: loc1, ct: ct1, s: "approved" },
    ]);

    const { admin } = createPhase05MockShopifyAdmin({
      customers: [
        {
          id: custId,
          email: "revoke-fail@example.test",
          tags: ["status:approved"],
          metafields: new Map([["$app:approvefy/b2b_checkout_grants", initialGrants]]),
        },
      ],
      companies: [
        {
          id: co1,
          name: "Revoke Fail Co",
          locations: [{ id: loc1, name: "HQ" }],
          contacts: [{ id: ct1, customerId: custId, roleAssignments: [] }],
        },
      ],
      hooks: {
        // Simulate metafieldsSet returning ok, OR failing — here failing so grant cannot be removed!
        ApprovefySetCheckoutMetafields: async () => ({
          metafieldsSet: {
            metafields: [],
            userErrors: [{ field: ["metafields"], message: "Temporary Shopify write error" }],
          },
        }),
      },
    });

    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "revoke-fail@example.test",
        firstName: "Revoke",
        lastName: "Fail",
        company: "Revoke Fail Co",
        customerId: custId,
        shopifyCompanyId: co1,
        shopifyCompanyLocationId: loc1,
        shopifyCompanyContactId: ct1,
        status: "approved",
        approvalState: "verified_approved",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    let rejectionEmails = 0;
    const res = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      db,
      notificationAdapter: {
        sendApproval: async () => ({ sent: true }),
        sendRejection: async () => {
          rejectionEmails += 1;
          return { sent: true };
        },
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.approvalState, "revocation_failed");
    assert.equal(res.errorCode, "CHECKOUT_GRANT_REVOCATION_FAILED");
    assert.equal(rejectionEmails, 0);

    const dbRow = await db.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbRow.approvalState, "revocation_failed");
    assert.equal(dbRow.customData._approvefyV2Workflow.checkoutGrantRevocationIncomplete, true);
  });

  test("Reconciliation detects MISSING_CHECKOUT_GRANT on historical approved company without auto-backfilling", async () => {
    const custId = "gid://shopify/Customer/9101";
    const co1 = "gid://shopify/Company/9111";
    const loc1 = "gid://shopify/CompanyLocation/9112";
    const ct1 = "gid://shopify/CompanyContact/9113";

    const { admin, state } = createPhase05MockShopifyAdmin({
      customers: [{ id: custId, email: "historical@example.test", tags: ["status:approved"] }],
      companies: [
        {
          id: co1,
          name: "Historical B2B Co",
          locations: [{ id: loc1, name: "HQ" }],
          contacts: [
            {
              id: ct1,
              customerId: custId,
              roleAssignments: [
                { id: "ra-hist-1", roleId: `${co1}/role/ordering`, roleName: "Ordering only", locationId: loc1 },
              ],
            },
          ],
        },
      ],
    });

    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "historical@example.test",
        firstName: "Hist",
        lastName: "User",
        company: "Historical B2B Co",
        customerId: custId,
        shopifyCompanyId: co1,
        shopifyCompanyLocationId: loc1,
        shopifyCompanyContactId: ct1,
        status: "approved",
        approvalState: "verified_approved",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const recon = await engineMod.reconcileCompanyRegistration(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "system",
      db,
    });

    assert.equal(recon.verified, false);
    assert.ok(recon.findings.includes("MISSING_CHECKOUT_GRANT"));
    assert.equal(
      state.metafieldsSetCount,
      0,
      "Reconciliation MUST NOT automatically backfill checkout grants without explicit merchant authorization",
    );
  });

  test("Concurrent approval and revocation are serialized by atomic lease (never corrupt grant state)", async () => {
    const reg = await db.registration.create({
      data: {
        shop: SHOP_A,
        email: "concurrent-rev@example.test",
        firstName: "Concurrent",
        lastName: "Test",
        company: "Race Guard Corp",
        status: "pending",
        approvalState: "pending",
        registrationType: "company",
        customData: { _formType: "company" },
      },
    });

    const { admin } = createPhase05MockShopifyAdmin();
    let concurrentRevokeResult = null;

    const approvalRes = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "admin",
      sendNotification: false,
      db,
      hooks: {
        afterStep: async (step) => {
          if (step === "verification_started") {
            // Attempt concurrent revocation while approval holds the active lease!
            concurrentRevokeResult = await engineMod.executeRejectionOrRevocation(admin, {
              shop: SHOP_A,
              registrationId: reg.id,
              actorType: "admin",
              sendNotification: false,
              db,
            });
          }
        },
      },
    });

    assert.equal(approvalRes.ok, true);
    assert.ok(concurrentRevokeResult, "Concurrent revocation attempt should have run");
    assert.equal(concurrentRevokeResult.ok, false);
    assert.equal(
      concurrentRevokeResult.errorCode,
      "LEASE_ACTIVE",
      "Concurrent revocation must be rejected while approval holds active lease",
    );
  });

  test("Enabling Strict B2B without explicit merchant confirmation is refused (CONFIRMATION_REQUIRED)", async () => {
    const { admin, state } = createPhase05MockShopifyAdmin();
    const res = await lifecycleMod.syncCheckoutValidationConfiguration(
      admin,
      SHOP_B,
      { mode: "strict_b2b", confirmStrictB2bActivation: false },
      { db },
    );
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, "CONFIRMATION_REQUIRED");
    assert.equal(state.validationCreateCount, 0);
  });
});
