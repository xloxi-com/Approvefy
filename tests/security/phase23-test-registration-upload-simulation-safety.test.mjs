/**
 * Phase 23 — Test Registration file upload simulation safety.
 *
 * The metadata-only upload simulation must never upload files, create Storage objects or
 * customer records, bypass real storefront file validation, run outside the authenticated
 * admin Test Registration route, or cross tenants. The route is exercised with mocked
 * `.server` modules so every database, Storage, and network touch is observable.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const ROUTE = "app/routes/app.api.test-registration.tsx";
const SHOP_A = "shop-a.myshopify.com";
const SHOP_B = "shop-b.myshopify.com";
const LANGS = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];
const SIMULATED_FILE = { name: "test-document.pdf", size: 1024, type: "application/pdf" };

const FILE_FIELD = {
  type: "file_upload",
  label: "Resale certificate",
  required: true,
  enabled: true,
  step: 1,
  sortKey: "sk_cert",
  translationKey: "custom_field_resalecert4",
  maxFileCount: 1,
  maxFileSizeMb: 5,
};
const FIELDS = [
  { type: "first_name", label: "First Name", required: true, enabled: true, step: 1, sortKey: "sk_first" },
  { type: "last_name", label: "Last Name", required: true, enabled: true, step: 1, sortKey: "sk_last" },
  { type: "email", label: "Email", required: true, enabled: true, step: 1, sortKey: "sk_email" },
  FILE_FIELD,
];
const VALUES = { email: "buyer@example.com", firstName: "Alex", lastName: "Buyer", customFields: {} };

/* -------------------------------------------------------- route harness */

const ALLOWED_ROUTE_SERVER_MODULES = new Set([
  "shopify.server",
  "db.server",
  "merchant-plan.server",
  "customer-approval-settings.server",
  "enforce-plan-limits.server",
]);

const state = {
  shop: SHOP_A,
  authenticated: true,
  prismaCalls: [],
  formsByShop: { [SHOP_A]: { id: "form_a", fields: FIELDS, customerTags: [], showProgressBar: true } },
};

function prismaModel(model) {
  return new Proxy(
    {},
    {
      get(_target, method) {
        return async (args) => {
          state.prismaCalls.push({ op: `${model}.${String(method)}`, args });
          if (model === "formConfig" && method === "findFirst") {
            const row = state.formsByShop[args?.where?.shop];
            return row && row.id === args?.where?.id ? row : null;
          }
          throw new Error(`unexpected prisma ${model}.${String(method)}`);
        };
      },
    },
  );
}

globalThis.__approvefyPhase23Mocks = {
  "shopify.server": {
    authenticate: {
      admin: async () => {
        if (!state.authenticated) throw new Response(null, { status: 401 });
        return { session: { shop: state.shop }, admin: {} };
      },
    },
  },
  // esbuild's Node-mode interop uses `module.exports` itself as the default import.
  "db.server": new Proxy(
    {},
    { get: (_t, model) => (typeof model === "string" && model !== "__esModule" ? prismaModel(model) : undefined) },
  ),
  "merchant-plan.server": { resolveMerchantPlanForAdmin: async () => "premium" },
  "customer-approval-settings.server": {
    getRegistrationAfterSubmitSettings: async () => ({ approvalMode: "manual", automaticApprovalRules: null }),
  },
  "enforce-plan-limits.server": {
    isFormIdAllowedForPlan: () => true,
    enforceFormPlanLimitsForShop: async () => null,
  },
};

const routeServerImports = new Set();
async function loadRoute() {
  const result = await esbuild.build({
    entryPoints: [path.join(repoRoot, ROUTE)],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
    external: ["react", "react/*", "react-dom", "react-dom/*", "react-router"],
    plugins: [
      {
        name: "mock-server-modules",
        setup(build) {
          build.onResolve({ filter: /\.server$/ }, (args) => {
            const name = path.basename(args.path);
            routeServerImports.add(name);
            return { path: name, namespace: "phase23-mock" };
          });
          build.onLoad({ filter: /.*/, namespace: "phase23-mock" }, (args) => ({
            contents: `module.exports = globalThis.__approvefyPhase23Mocks[${JSON.stringify(args.path)}] || {};`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const dir = fs.mkdtempSync(path.join(repoRoot, "tmp", "approvefy-phase23-"));
  const file = path.join(dir, "route.mjs");
  fs.writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

fs.mkdirSync(path.join(repoRoot, "tmp"), { recursive: true });
const route = await loadRoute();
const testModeMod = await loadTsModule("app/lib/test-registration-mode.ts");
const trMod = await loadTsModule("app/lib/test-registration-ui-i18n.ts");
const uiMod = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");

async function callRoute(body, { shop = SHOP_A, authenticated = true } = {}) {
  state.shop = shop;
  state.authenticated = authenticated;
  state.prismaCalls = [];
  const realFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (...args) => {
    fetchCalls.push(args);
    throw new Error("network access is not allowed in Test Registration");
  };
  try {
    const request = new Request("https://app.example.test/app/api/test-registration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await route.action({ request, params: {}, context: {} });
    return { res, data: await res.json(), fetchCalls, prismaCalls: state.prismaCalls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const filesCategory = (result) => result.categories.find((c) => c.id === "files");

/* ----------------------------------------------------------------- tests */

describe("Phase 23 — Test Registration upload simulation safety", () => {
  test("23.1 the route only loads auth, form lookup, plan and approval-settings server modules", () => {
    assert.deepEqual(
      [...routeServerImports].filter((m) => !ALLOWED_ROUTE_SERVER_MODULES.has(m)),
      [],
      `unexpected server modules: ${[...routeServerImports].join(", ")}`,
    );
    for (const forbidden of ["supabase.server", "upload-intent.server", "registration-files.server", "customer-create.server"]) {
      assert.ok(!routeServerImports.has(forbidden), forbidden);
    }
  });

  test("23.2 simulated upload never uploads, writes, or calls the network", async () => {
    const { res, data, fetchCalls, prismaCalls } = await callRoute({
      source: "saved",
      formId: "form_a",
      values: VALUES,
      fileMeta: [{ fieldKey: "sk_cert", files: [SIMULATED_FILE] }],
    });
    assert.equal(res.status, 200, JSON.stringify(data));
    assert.equal(fetchCalls.length, 0);
    assert.deepEqual(
      prismaCalls.map((c) => c.op),
      ["formConfig.findFirst", "formConfig.findFirst"],
      "only read-only form lookups",
    );
    assert.equal(filesCategory(data.result).status, "simulated");
    assert.equal(filesCategory(data.result).detailKey, "filesSimulated");
    assert.deepEqual(data.result.sideEffects, {
      customersCreated: false,
      registrationsWritten: false,
      metafieldsWritten: false,
      emailsSent: false,
      flowEventsEmitted: false,
      filesUploaded: false,
      snapshotsPublished: false,
    });
    const serialized = JSON.stringify(data);
    assert.doesNotMatch(serialized, /storage:\/\/|objectPath|intentId|"url"/);
  });

  test("23.3 unauthenticated requests never reach the runner or the database", async () => {
    await assert.rejects(
      callRoute({ source: "draft", fields: FIELDS, values: VALUES }, { authenticated: false }),
      (err) => err instanceof Response && err.status === 401,
    );
    assert.equal(state.prismaCalls.length, 0);
  });

  test("23.4 tenant isolation: another shop cannot test or read this shop's form", async () => {
    for (const source of ["saved", "draft"]) {
      const { res, data, prismaCalls } = await callRoute(
        { source, formId: "form_a", fields: FIELDS, values: VALUES },
        { shop: SHOP_B },
      );
      assert.equal(res.status, 404, `${source}: ${JSON.stringify(data)}`);
      assert.equal(data.code, "formNotFound");
      assert.ok(prismaCalls.length > 0);
      for (const call of prismaCalls) assert.equal(call.args.where.shop, SHOP_B, "lookups are scoped to the session shop");
    }
  });

  test("23.5 live-registration control flags are rejected", async () => {
    for (const flag of ["persist", "createCustomer", "emitFlow"]) {
      const { res, data, prismaCalls } = await callRoute({ source: "draft", fields: FIELDS, values: VALUES, [flag]: true });
      assert.equal(res.status, 400, flag);
      assert.equal(data.code, "invalidRequest");
      assert.equal(prismaCalls.length, 0, flag);
    }
  });

  test("23.6 file metadata is capped and coerced before simulation", async () => {
    const oversized = await callRoute({
      source: "draft",
      fields: FIELDS,
      values: VALUES,
      fileMeta: [{ fieldKey: "sk_cert", files: [{ ...SIMULATED_FILE, size: 6 * 1024 * 1024 }] }],
    });
    assert.equal(filesCategory(oversized.data.result).detailKey, "filesTooLarge");

    const tooMany = await callRoute({
      source: "draft",
      fields: FIELDS,
      values: VALUES,
      fileMeta: [{ fieldKey: "sk_cert", files: Array.from({ length: 50 }, () => SIMULATED_FILE) }],
    });
    const tooManyCat = filesCategory(tooMany.data.result);
    assert.equal(tooManyCat.detailKey, "filesTooMany");
    assert.deepEqual(tooManyCat.detailParams, { field: "Resale certificate", max: 1 });

    const coerced = await callRoute({
      source: "draft",
      fields: FIELDS,
      values: VALUES,
      fileMeta: [
        { fieldKey: "sk_cert", files: [{ name: "x".repeat(5000), size: "not-a-number", type: { nested: true }, data: "AAAA" }] },
        { fieldKey: "", files: [SIMULATED_FILE] },
        "garbage",
      ],
    });
    assert.equal(coerced.res.status, 200);
    assert.equal(filesCategory(coerced.data.result).status, "simulated", "coerced size 0 is within limits");

    const missing = await callRoute({ source: "draft", fields: FIELDS, values: VALUES, fileMeta: "not-an-array" });
    assert.equal(filesCategory(missing.data.result).detailKey, "filesMissing");
    assert.equal(missing.data.result.ok, false);

    const src = read(ROUTE);
    assert.match(src, /raw\.slice\(0, 80\)/);
    assert.match(src, /rec\.files\.slice\(0, 20\)/);
    assert.doesNotMatch(src, /\bdata:\s*(file|f)\.data/, "file bytes are never forwarded");
  });

  test("23.7 the runner is pure: no Storage, database, network, or customer modules", () => {
    const src = read("app/lib/test-registration-mode.ts");
    const imports = [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    assert.ok(imports.length > 0);
    for (const spec of imports) {
      assert.ok(spec.startsWith("./"), spec);
      assert.ok(!spec.endsWith(".server"), `runner imports server module ${spec}`);
    }
    assert.doesNotMatch(src, /\bfetch\(|prisma|supabase|uploadFile|createCustomer|customerCreate/);

    const result = testModeMod.runTestRegistration({
      fields: FIELDS,
      formType: "wholesale",
      source: "draft",
      merchantPlan: "premium",
      approvalMode: "manual",
      values: VALUES,
      fileMeta: [{ fieldKey: "sk_cert", files: [SIMULATED_FILE] }],
    });
    assert.equal(testModeMod.assertTestModeSideEffectFree(result), true);
    assert.equal(result.ok, true, JSON.stringify(result.issues));
  });

  test("23.8 storefront and public endpoints cannot use the simulation to bypass real file validation", () => {
    const publicRoutes = fs
      .readdirSync(path.join(repoRoot, "app/routes"))
      .filter((f) => /\.(tsx?|jsx?)$/.test(f) && !f.startsWith("app."));
    assert.ok(publicRoutes.includes("api.register.tsx"));
    for (const f of publicRoutes) {
      const src = read(`app/routes/${f}`);
      assert.doesNotMatch(src, /\bfileMeta\b/, `${f} must not accept simulated file metadata`);
      assert.doesNotMatch(src, /test-registration-mode|runTestRegistration/, `${f} must not run test mode`);
    }
    const storefrontFiles = fs
      .readdirSync(path.join(repoRoot, "extensions-src/registration-form"))
      .filter((f) => f.endsWith(".js"));
    for (const f of storefrontFiles) {
      const src = read(`extensions-src/registration-form/${f}`);
      assert.doesNotMatch(src, /test-registration|\bfileMeta\b|SIMULATED_TEST_FILE/, f);
    }

    // A simulated value (`[{name,size,type}]`, no bytes, no upload intent) is not a file on the
    // live path, so a configured upload field rejects it instead of counting it as uploaded.
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /\(f\) => f && f\.data != null && f\.type && f\.size != null/);
    assert.match(register, /f\.intentId\.startsWith\("ui_"\)/);
    assert.match(
      register,
      /if \(configuredFileFieldKeys\.has\(key\)\) \{\s*if \(trimmedVal !== "" && trimmedVal !== "\[\]"\) \{\s*return new Response\(\s*JSON\.stringify\(\{ error: "Invalid file upload reference\." \}\)/,
    );
  });

  test("23.9 the simulation toggle and its results are localized in all eight languages", () => {
    const en = trMod.getTestRegistrationUiStrings("en");
    for (const lang of LANGS) {
      const ui = uiMod.getFormBuilderAdminUiStrings(lang);
      const tr = trMod.getTestRegistrationUiStrings(lang);
      assert.ok(ui.testSimulateFileUpload?.trim(), `${lang}: toggle label`);
      for (const key of ["filesSimulated", "filesMissing", "filesTooMany", "filesTooLarge", "filesNone"]) {
        assert.ok(tr.details[key]?.trim(), `${lang}.${key}`);
        if (lang !== "en") assert.notEqual(tr.details[key], en.details[key], `${lang}.${key} untranslated`);
      }
      assert.ok(tr.categories.files?.trim() && tr.categories.planFile?.trim(), lang);
    }
    assert.notEqual(
      uiMod.getFormBuilderAdminUiStrings("de").testSimulateFileUpload,
      uiMod.getFormBuilderAdminUiStrings("en").testSimulateFileUpload,
    );
  });
});
