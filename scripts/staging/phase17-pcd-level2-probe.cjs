/**
 * Phase 17 — Read-only Protected Customer Data Level 2 field access probe.
 * Store: test-kqnmlfaz ONLY. Synthetic customer lookup by lastName tag — no PII printed raw.
 * Run: node scripts/staging/phase17-pcd-level2-probe.cjs
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { adminGraphql, ALLOWED_SHOP } = require("./lib/offline-admin-graphql.cjs");

const OUT = path.join(__dirname, "..", "..", "docs", "_generated-pcd-level2-probe.json");

function redact(value) {
  if (value == null || value === "") return { present: false, sample: null };
  const s = String(value);
  if (s.includes("@")) {
    const [u, d] = s.split("@");
    return { present: true, sample: `${(u || "").slice(0, 2)}…@${d || "?"}` };
  }
  if (/^\+?\d/.test(s.replace(/[\s()-]/g, ""))) {
    return { present: true, sample: `${s.slice(0, 3)}…${s.slice(-2)}` };
  }
  return { present: true, sample: `${s.slice(0, 1)}…(${s.length})` };
}

function classifyErrors(errors) {
  return (errors || []).map((e) => {
    const msg = String(e.message || "");
    const pathArr = Array.isArray(e.path) ? e.path.join(".") : "";
    let field = "unknown";
    if (/email/i.test(msg) || /email/i.test(pathArr)) field = "email";
    else if (/phone/i.test(msg) || /phone/i.test(pathArr)) field = "phone";
    else if (/firstName|lastName|name/i.test(msg) || /firstName|lastName|name/i.test(pathArr))
      field = "name";
    else if (/address|zip|province|city|geolocation/i.test(msg) || /address/i.test(pathArr))
      field = "address";
    else if (/Customer object|protected customer data/i.test(msg) && !/field/i.test(msg))
      field = "customer_object";
    return {
      field,
      message: msg.slice(0, 240),
      path: pathArr,
      code: e.extensions?.code || null,
    };
  });
}

async function gql(query, variables) {
  const result = await adminGraphql({ preferProxy: false, query, variables });
  if (!result.ok || result.httpStatus !== 200) {
    throw new Error(`http=${result.httpStatus} err=${result.error || ""}`);
  }
  return result.graphql || result.json || {};
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }

  const matrix = [];
  const caps = await gql(`#graphql
    query ApprovefyPcdCaps {
      shop { myshopifyDomain name }
      app { id title }
    }`);

  // Find a synthetic QA customer (by tag / lastName prefix) without printing email.
  const search = await gql(
    `#graphql
    query ApprovefyPcdFind($q: String!) {
      customers(first: 5, query: $q) {
        nodes { id firstName lastName tags }
      }
    }`,
    { q: "approvefy OR Tag OR Phone OR Map OR E2e" },
  );

  let customerId =
    search?.data?.customers?.nodes?.find((n) =>
      /approvefy|e2e|map|tag|phone|probe/i.test(
        `${n.firstName || ""} ${n.lastName || ""} ${(n.tags || []).join(" ")}`,
      ),
    )?.id || null;

  if (!customerId && search?.data?.customers?.nodes?.[0]?.id) {
    customerId = search.data.customers.nodes[0].id;
  }

  // Fallback: customers(first:1)
  if (!customerId) {
    const any = await gql(`#graphql
      query { customers(first: 1) { nodes { id firstName lastName tags } } }`);
    customerId = any?.data?.customers?.nodes?.[0]?.id || null;
  }

  matrix.push({
    id: "probe.customer_selected",
    status: customerId ? "PASS" : "FAIL",
    notes: customerId ? "Synthetic/dev customer GID selected (id redacted in logs)" : "No customer found",
    customerIdSuffix: customerId ? customerId.split("/").pop() : null,
  });

  if (!customerId) {
    const out = { shop: ALLOWED_SHOP, at: new Date().toISOString(), matrix, blockers: ["NO_CUSTOMER"] };
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    process.exit(1);
  }

  const full = await gql(
    `#graphql
    query ApprovefyPcdLevel2($id: ID!) {
      customer(id: $id) {
        id
        firstName
        lastName
        email
        phone
        defaultEmailAddress { emailAddress }
        defaultPhoneNumber { phoneNumber }
        defaultAddress {
          address1
          address2
          city
          province
          provinceCode
          zip
          country
          countryCodeV2
        }
        tags
      }
    }`,
    { id: customerId },
  );

  const errs = classifyErrors(full.errors);
  const c = full?.data?.customer || null;

  const checks = [
    {
      id: "pcd.level2.name",
      field: "name",
      readable: Boolean(c?.firstName || c?.lastName),
      value: redact(`${c?.firstName || ""} ${c?.lastName || ""}`.trim()),
    },
    {
      id: "pcd.level2.email",
      field: "email",
      readable: Boolean(c?.email || c?.defaultEmailAddress?.emailAddress),
      value: redact(c?.email || c?.defaultEmailAddress?.emailAddress),
    },
    {
      id: "pcd.level2.phone",
      field: "phone",
      readable: Boolean(c?.phone || c?.defaultPhoneNumber?.phoneNumber),
      value: redact(c?.phone || c?.defaultPhoneNumber?.phoneNumber),
    },
    {
      id: "pcd.level2.address",
      field: "address",
      readable: Boolean(
        c?.defaultAddress?.address1 ||
          c?.defaultAddress?.zip ||
          c?.defaultAddress?.city,
      ),
      value: redact(
        [c?.defaultAddress?.address1, c?.defaultAddress?.city, c?.defaultAddress?.zip]
          .filter(Boolean)
          .join(", "),
      ),
    },
  ];

  for (const check of checks) {
    const fieldErrs = errs.filter((e) => e.field === check.field || e.field === "customer_object");
    let status;
    if (fieldErrs.some((e) => e.field === "customer_object")) {
      status = "BLOCKED";
    } else if (fieldErrs.length && !check.readable) {
      status = "BLOCKED";
    } else if (check.readable) {
      status = "PASS";
    } else {
      // No error but empty — could be missing data on fixture, not PCD block
      status = fieldErrs.length ? "BLOCKED" : "NOT VERIFIED";
    }
    matrix.push({
      id: check.id,
      status,
      readable: check.readable,
      redacted: check.value,
      errors: fieldErrs,
    });
  }

  // Object-level access
  const objectBlocked = errs.some((e) => e.field === "customer_object") || !c;
  matrix.push({
    id: "pcd.customer_object_access",
    status: objectBlocked ? "BLOCKED" : "PASS",
    notes: objectBlocked
      ? "Customer object denied — complete PCD Customer data request"
      : "Customer object readable",
  });

  // Non-PCD control fields
  matrix.push({
    id: "pcd.control.tags_readable",
    status: Array.isArray(c?.tags) ? "PASS" : objectBlocked ? "BLOCKED" : "FAIL",
    tagCount: Array.isArray(c?.tags) ? c.tags.length : 0,
  });

  const summary = {
    shop: ALLOWED_SHOP,
    apiVersion: "2026-10",
    at: new Date().toISOString(),
    shopDomain: caps?.data?.shop?.myshopifyDomain || null,
    appTitle: caps?.data?.app?.title || null,
    errorCount: errs.length,
    allErrors: errs,
    matrix,
    counts: {
      PASS: matrix.filter((r) => r.status === "PASS").length,
      FAIL: matrix.filter((r) => r.status === "FAIL").length,
      BLOCKED: matrix.filter((r) => r.status === "BLOCKED").length,
      NOT_VERIFIED: matrix.filter((r) => r.status === "NOT VERIFIED").length,
    },
  };

  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ out: OUT, counts: summary.counts, matrix }, null, 2));
}

main().catch((e) => {
  console.error(String(e.message || e).slice(0, 500));
  process.exit(1);
});
