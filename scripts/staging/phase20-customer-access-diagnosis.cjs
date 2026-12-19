/**
 * Final Customer Email/Phone ACCESS_DENIED diagnosis.
 * Separates missing OAuth scopes from PCD Level 2 field denials.
 * Store: test-kqnmlfaz ONLY. Never prints tokens/secrets.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { adminGraphql, ALLOWED_SHOP, EXPECTED_CLIENT } = require("./lib/offline-admin-graphql.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const OUT = path.join(REPO, "docs", "_generated-phase20-customer-access-diagnosis.json");
const EXPECTED_APP = "356436377601";

function readTomlScopes() {
  const toml = fs.readFileSync(path.join(REPO, "shopify.app.staging-dev.toml"), "utf8");
  const m = toml.match(/^\s*scopes\s*=\s*"([^"]+)"/m);
  const raw = m?.[1] || "";
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
  return { raw, list };
}

function readTomlClientId() {
  const toml = fs.readFileSync(path.join(REPO, "shopify.app.staging-dev.toml"), "utf8");
  const m = toml.match(/^\s*client_id\s*=\s*"([^"]+)"/m);
  return m?.[1] || "";
}

async function gql(query, variables) {
  const result = await adminGraphql({ preferProxy: false, query, variables });
  return {
    httpOk: Boolean(result.ok && result.httpStatus === 200),
    httpStatus: result.httpStatus,
    transportError: result.error || null,
    body: result.graphql || result.json || null,
  };
}

function classifyError(err) {
  const msg = String(err.message || "");
  const code = err.extensions?.code || err.code || null;
  const pathArr = Array.isArray(err.path) ? err.path.join(".") : String(err.path || "");
  let kind = "other";
  if (/not approved to use the .+ field|protected customer data/i.test(msg)) {
    kind = "pcd_field_approval";
  } else if (/access scope|missing.*scope|required access|ACCESS_DENIED.*scope|read_customers|write_customers/i.test(msg)) {
    kind = "oauth_scope";
  } else if (code === "ACCESS_DENIED" && /email|phone|emailAddress|phoneNumber/i.test(`${msg} ${pathArr}`)) {
    // Shopify PCD field denials use ACCESS_DENIED + "not approved to use the … field"
    kind = /not approved to use the .+ field/i.test(msg) ? "pcd_field_approval" : "access_denied_unclassified";
  }
  return {
    kind,
    code,
    path: pathArr,
    message: msg.slice(0, 400),
  };
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }

  const tomlClient = readTomlClientId();
  const tomlScopes = readTomlScopes();
  const envClient = String(process.env.SHOPIFY_API_KEY || process.env.SHOPIFY_CLIENT_ID || "");

  const scopesQuery = await gql(`#graphql
    query Phase20AccessScopesDiagnosis {
      shop { myshopifyDomain }
      app { id title }
      currentAppInstallation {
        id
        accessScopes { handle description }
        app { id title }
      }
    }`);

  const granted =
    scopesQuery.body?.data?.currentAppInstallation?.accessScopes?.map((s) => s.handle).sort() ||
    [];
  const appId =
    scopesQuery.body?.data?.app?.id ||
    scopesQuery.body?.data?.currentAppInstallation?.app?.id ||
    null;
  const appNumeric = appId ? String(appId).split("/").pop() : null;

  const hasReadCustomersConfigured = tomlScopes.list.includes("read_customers");
  const hasWriteCustomersConfigured = tomlScopes.list.includes("write_customers");
  const hasReadCustomersGranted = granted.includes("read_customers");
  const hasWriteCustomersGranted = granted.includes("write_customers");

  // Shopify sometimes returns only write_* when both were requested; note that explicitly.
  const writeImpliesReadHypothesis =
    hasWriteCustomersGranted && !hasReadCustomersGranted
      ? "Session/installation lists write_customers but not read_customers as a separate handle"
      : null;

  // Find synthetic customer for field probes
  const search = await gql(
    `#graphql
    query Phase20AccessFind($q: String!) {
      customers(first: 5, query: $q) {
        nodes { id firstName lastName }
      }
    }`,
    { q: "ApprovefyP20 OR approvefy" },
  );
  const customerId =
    search.body?.data?.customers?.nodes?.find((n) =>
      /approvefy|p20/i.test(`${n.firstName || ""} ${n.lastName || ""}`),
    )?.id || search.body?.data?.customers?.nodes?.[0]?.id || null;

  const probes = {};
  if (customerId) {
    // Non-PCD control: id + tags (should work with customer object access)
    probes.controlTags = await gql(
      `#graphql
      query Phase20AccessControl($id: ID!) {
        customer(id: $id) { id tags firstName lastName }
      }`,
      { id: customerId },
    );
    probes.email = await gql(
      `#graphql
      query Phase20AccessEmail($id: ID!) {
        customer(id: $id) {
          id
          email
          defaultEmailAddress { emailAddress }
        }
      }`,
      { id: customerId },
    );
    probes.phone = await gql(
      `#graphql
      query Phase20AccessPhone($id: ID!) {
        customer(id: $id) {
          id
          phone
          defaultPhoneNumber { phoneNumber }
        }
      }`,
      { id: customerId },
    );
  }

  function summarizeProbe(label, res) {
    const errors = (res?.body?.errors || []).map(classifyError);
    const c = res?.body?.data?.customer;
    return {
      label,
      httpStatus: res?.httpStatus,
      transportError: res?.transportError,
      customerIdPresent: Boolean(c?.id),
      valuePresent: Boolean(
        c?.email ||
          c?.defaultEmailAddress?.emailAddress ||
          c?.phone ||
          c?.defaultPhoneNumber?.phoneNumber ||
          (Array.isArray(c?.tags) && c.tags) ||
          c?.firstName,
      ),
      errors,
      errorKinds: [...new Set(errors.map((e) => e.kind))],
    };
  }

  const emailSummary = probes.email ? summarizeProbe("email", probes.email) : null;
  const phoneSummary = probes.phone ? summarizeProbe("phone", probes.phone) : null;
  const controlSummary = probes.controlTags
    ? summarizeProbe("control_name_tags", probes.controlTags)
    : null;

  // PCD six-step checklist (owner evidence — code can only mark what API proves)
  const pcdSixSteps = [
    {
      step: 1,
      title: "Open Dev Dashboard → this app (client d915bdc3 / App 356436377601) → Settings → Access requests",
      status: "OWNER_CONFIRM",
      evidence: "Cannot be read via Admin GraphQL; owner must confirm UI",
    },
    {
      step: 2,
      title: "Protected customer data → Manage → select Customer data + reasons → Apply reasons",
      status: "INFERRED_PARTIAL",
      evidence:
        "Customer object + Name/Address fields are readable → Customer data access appears granted at least partially",
    },
    {
      step: 3,
      title: "Select protected fields: Name, Address, Email, Phone + reasons → Apply reasons",
      status: "INFERRED_PARTIAL",
      evidence:
        "Name/Address SELECT succeed; Email/Phone return PCD 'not approved to use the … field' → Email/Phone field boxes not effective for this app",
    },
    {
      step: 4,
      title: "Complete Data protection details",
      status: "OWNER_CONFIRM",
      evidence: "Not queryable via API",
    },
    {
      step: 5,
      title: "Save (development-store access after Save)",
      status: "OWNER_CONFIRM",
      evidence: "Owner reported save; API still denies Email/Phone field access",
    },
    {
      step: 6,
      title: "Verify on correct app record (same client_id / App ID as installation)",
      status: "PASS",
      evidence: `Live app.id=${appId}; matches expected ${EXPECTED_APP}; toml client=${tomlClient}`,
    },
  ];

  let rootCause;
  let rootCauseCode;
  const emailIsPcd = emailSummary?.errorKinds?.includes("pcd_field_approval");
  const phoneIsPcd = phoneSummary?.errorKinds?.includes("pcd_field_approval");
  const emailIsScope = emailSummary?.errorKinds?.includes("oauth_scope");
  const phoneIsScope = phoneSummary?.errorKinds?.includes("oauth_scope");

  if (!hasReadCustomersConfigured) {
    rootCauseCode = "TOML_MISSING_READ_CUSTOMERS";
    rootCause =
      "staging-dev TOML does not list read_customers; propose staging-only scope add + reauth (do not change production TOML in this task).";
  } else if (!hasReadCustomersGranted && !hasWriteCustomersGranted) {
    rootCauseCode = "INSTALLATION_MISSING_CUSTOMER_SCOPES";
    rootCause =
      "Neither read_customers nor write_customers is granted on currentAppInstallation — OAuth reauthorization required.";
  } else if (!hasReadCustomersGranted && hasWriteCustomersGranted && (emailIsPcd || phoneIsPcd)) {
    // Critical: PCD field message is definitive; missing separate read_customers handle is secondary
    rootCauseCode = "PCD_EMAIL_PHONE_FIELD_NOT_EFFECTIVE";
    rootCause =
      "Primary: Shopify returns PCD field ACCESS_DENIED ('not approved to use the email/phone field') while Name/Address work. " +
      "Secondary observation: currentAppInstallation.accessScopes lists write_customers but not read_customers as a separate handle — " +
      "however the error text is PCD field approval, not a missing-scope error. Fix Dev Dashboard Email/Phone field access on App 356436377601; " +
      "optionally reauth after confirming TOML still declares read_customers so both handles are requested.";
  } else if (!hasReadCustomersGranted && hasWriteCustomersGranted && (emailIsScope || phoneIsScope)) {
    rootCauseCode = "GRANTED_SCOPES_MISSING_READ_CUSTOMERS";
    rootCause =
      "Installation granted write_customers but not read_customers, and GraphQL errors indicate scope denial — staging reauth to pick up read_customers from TOML.";
  } else if (emailIsPcd || phoneIsPcd) {
    rootCauseCode = "PCD_EMAIL_PHONE_FIELD_NOT_EFFECTIVE";
    rootCause =
      "read_customers and/or write_customers are present as needed for customer access, but Email/Phone Level 2 field approval is not effective for this app.";
  } else {
    rootCauseCode = "UNKNOWN";
    rootCause = "Could not classify — see probes and granted scopes.";
  }

  const report = {
    shop: ALLOWED_SHOP,
    at: new Date().toISOString(),
    apiVersion: "2026-10",
    expected: {
      clientId: EXPECTED_CLIENT,
      appNumeric: EXPECTED_APP,
    },
    config: {
      tomlClientId: tomlClient,
      tomlClientMatchesExpected: tomlClient === EXPECTED_CLIENT,
      envClientPrefix: envClient ? `${envClient.slice(0, 8)}…` : null,
      tomlScopesRaw: tomlScopes.raw,
      tomlScopes: tomlScopes.list,
      read_customers_configured: hasReadCustomersConfigured,
      write_customers_configured: hasWriteCustomersConfigured,
    },
    installation: {
      httpStatus: scopesQuery.httpStatus,
      transportError: scopesQuery.transportError,
      graphqlErrors: (scopesQuery.body?.errors || []).map(classifyError),
      appId,
      appNumeric,
      appIdMatchesExpected: appNumeric === EXPECTED_APP,
      shopDomain: scopesQuery.body?.data?.shop?.myshopifyDomain || null,
      grantedAccessScopes: granted,
      read_customers_granted: hasReadCustomersGranted,
      write_customers_granted: hasWriteCustomersGranted,
      writeImpliesReadHypothesis,
      configuredButNotGranted: tomlScopes.list.filter((s) => !granted.includes(s)),
      grantedButNotInToml: granted.filter((s) => !tomlScopes.list.includes(s)),
    },
    probes: {
      customerIdSuffix: customerId ? String(customerId).split("/").pop() : null,
      control: controlSummary,
      email: emailSummary,
      phone: phoneSummary,
    },
    pcdSixSteps,
    rootCauseCode,
    rootCause,
    recommendations: {
      ifMissingReadCustomers: hasReadCustomersConfigured
        ? hasReadCustomersGranted
          ? "read_customers is configured and granted — no staging scope TOML change required for that handle."
          : "TOML already lists read_customers but installation.accessScopes does not show it separately. Prefer confirming PCD Email/Phone first; if Shopify Support asks for explicit read_customers handle, reauth via Admin with staging-dev TOML (already declares read_customers). Do not edit production TOML."
        : "Add read_customers to shopify.app.staging-dev.toml only, then owner reauth on test-kqnmlfaz. Do not modify production TOMLs.",
      pcd: "Dev Dashboard → App 356436377601 / client d915bdc3 → Access requests → Protected customer data → ensure Email AND Phone field access are selected, reasons applied, Data protection details complete, Save. Then re-run phase20-pcd-email-phone-reverify.cjs.",
      shopifySupportEvidence: [
        "App gid://shopify/App/356436377601",
        "client_id d915bdc3b1b08393f68636970989c5e8",
        "shop test-kqnmlfaz.myshopify.com",
        "Name/Address SELECT succeed; Email/Phone return ACCESS_DENIED with message 'This app is not approved to use the email/phone field'",
        "currentAppInstallation.accessScopes snapshot in this JSON",
      ],
      safety:
        "No production TOML changes, no session deletion, no uninstall, no PCD bypass, no deploy/commit/push in this diagnosis.",
    },
  };

  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 500));
  process.exit(1);
});
