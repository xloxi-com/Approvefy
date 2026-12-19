/**
 * Phase 20 follow-up — PCD Email/Phone GraphQL SELECT re-verify on test-kqnmlfaz ONLY.
 * Uses Phase 20 wholesale customer when present; falls back to synthetic search.
 * Redacts PII in artifact; records exact ACCESS_DENIED messages when blocked.
 *
 * Run with staging client env (same as phase20 launcher), NOT run-isolated placeholders.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const { adminGraphql, ALLOWED_SHOP } = require("./lib/offline-admin-graphql.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const OUT = path.join(REPO, "docs", "_generated-phase20-pcd-email-phone-reverify.json");
const PHASE20_JSON = path.join(REPO, "docs", "_generated-phase20-live-field-mapping.json");

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  throw new Error("Refusing non-staging database URL");
}

function redactEmail(v) {
  if (!v) return null;
  const s = String(v);
  const [u, d] = s.split("@");
  return `${(u || "").slice(0, 2)}…@${d || "?"}`;
}

function redactPhone(v) {
  if (!v) return null;
  const s = String(v);
  return `${s.slice(0, 3)}…${s.slice(-2)}`;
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

function extractFieldErrors(errors) {
  return (errors || []).map((e) => ({
    message: String(e.message || "").slice(0, 400),
    path: Array.isArray(e.path) ? e.path.join(".") : String(e.path || ""),
    code: e.extensions?.code || null,
  }));
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const matrix = [];
  let expectedEmail = null;
  let expectedPhone = null;
  let customerGid = null;

  // Prefer the Phase 20 wholesale customer from prior live run.
  if (fs.existsSync(PHASE20_JSON)) {
    try {
      const prior = JSON.parse(fs.readFileSync(PHASE20_JSON, "utf8"));
      const emailRow = (prior.matrix || []).find((r) => r.field === "wholesale.shopify.email");
      const phoneRow = (prior.matrix || []).find((r) => r.field === "wholesale.shopify.phone");
      const lifecycle = (prior.matrix || []).find((r) => r.field === "wholesale.approval.lifecycle");
      expectedEmail = emailRow?.submittedValue || emailRow?.dbPersistence || null;
      expectedPhone = phoneRow?.submittedValue || phoneRow?.dbPersistence || null;
      customerGid = lifecycle?.graphqlReadback || null;
      if (customerGid && !String(customerGid).startsWith("gid://shopify/Customer/")) {
        customerGid = null;
      }
    } catch {
      /* ignore */
    }
  }

  if (customerGid) {
    const reg = await prisma.registration.findFirst({
      where: { shop: ALLOWED_SHOP, customerId: customerGid },
      select: { id: true, email: true, phone: true, firstName: true, lastName: true, status: true },
    });
    if (reg) {
      expectedEmail = reg.email || expectedEmail;
      expectedPhone = reg.phone || expectedPhone;
      matrix.push({
        id: "fixture.registration_preserved",
        status: "PASS",
        notes: `Registration ${reg.id} status=${reg.status}; email/phone retained in staging DB (values redacted)`,
        dbEmailPresent: Boolean(reg.email),
        dbPhonePresent: Boolean(reg.phone),
        redactedDbEmail: redactEmail(reg.email),
        redactedDbPhone: redactPhone(reg.phone),
      });
    } else {
      matrix.push({
        id: "fixture.registration_preserved",
        status: "NOT VERIFIED",
        notes: "Phase 20 customer GID present in artifact but no matching staging Registration row",
      });
    }
  }

  const caps = await gql(`#graphql
    query Phase20PcdCaps {
      shop { myshopifyDomain name }
      app { id title }
      currentAppInstallation { id }
    }`);

  matrix.push({
    id: "probe.shop_app",
    status: caps.httpOk ? "PASS" : "FAIL",
    shopDomain: caps.body?.data?.shop?.myshopifyDomain || null,
    appTitle: caps.body?.data?.app?.title || null,
    appId: caps.body?.data?.app?.id || null,
    httpStatus: caps.httpStatus,
    transportError: caps.transportError,
    graphqlErrors: extractFieldErrors(caps.body?.errors),
  });

  if (!customerGid) {
    const search = await gql(
      `#graphql
      query Phase20PcdFind($q: String!) {
        customers(first: 10, query: $q) {
          nodes { id firstName lastName tags }
        }
      }`,
      { q: "ApprovefyP20 OR approvefy-qa:map-live OR Phone OR E2e" },
    );
    customerGid =
      search.body?.data?.customers?.nodes?.find((n) =>
        /approvefy|p20|e2e|map|phone/i.test(
          `${n.firstName || ""} ${n.lastName || ""} ${(n.tags || []).join(" ")}`,
        ),
      )?.id ||
      search.body?.data?.customers?.nodes?.[0]?.id ||
      null;
  }

  matrix.push({
    id: "probe.customer_selected",
    status: customerGid ? "PASS" : "FAIL",
    customerIdSuffix: customerGid ? String(customerGid).split("/").pop() : null,
  });

  if (!customerGid) {
    const out = {
      shop: ALLOWED_SHOP,
      at: new Date().toISOString(),
      matrix,
      blockers: ["NO_CUSTOMER"],
    };
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    await prisma.$disconnect();
    process.exit(1);
  }

  // Exact email SELECT query
  const emailQ = await gql(
    `#graphql
    query Phase20PcdEmailSelect($id: ID!) {
      customer(id: $id) {
        id
        email
        defaultEmailAddress { emailAddress }
      }
    }`,
    { id: customerGid },
  );
  const emailErrs = extractFieldErrors(emailQ.body?.errors);
  const emailVal =
    emailQ.body?.data?.customer?.email ||
    emailQ.body?.data?.customer?.defaultEmailAddress?.emailAddress ||
    null;
  const emailDenied = emailErrs.some((e) =>
    /not approved|protected customer data|ACCESS_DENIED|email/i.test(
      `${e.code || ""} ${e.message} ${e.path}`,
    ),
  );
  let emailStatus;
  if (emailDenied && !emailVal) emailStatus = "BLOCKED";
  else if (emailVal) {
    const match =
      expectedEmail &&
      String(emailVal).toLowerCase() === String(expectedEmail).toLowerCase();
    emailStatus = match || !expectedEmail ? "PASS" : "FAIL";
  } else emailStatus = "NOT VERIFIED";

  matrix.push({
    id: "pcd.email.graphql_select",
    status: emailStatus,
    httpStatus: emailQ.httpStatus,
    transportError: emailQ.transportError,
    readable: Boolean(emailVal),
    redactedValue: redactEmail(emailVal),
    expectedRedacted: redactEmail(expectedEmail),
    exactGraphqlErrors: emailErrs,
    rawDataKeys: emailQ.body?.data?.customer
      ? Object.keys(emailQ.body.data.customer)
      : [],
    notes:
      emailStatus === "BLOCKED"
        ? "BLOCKED — Shopify PCD permission. Do not mark PASS. Registration preserved in staging DB."
        : emailStatus === "PASS"
          ? "Email SELECT succeeded after PCD save"
          : "Email empty without ACCESS_DENIED — fixture may lack email",
  });

  // Exact phone SELECT query
  const phoneQ = await gql(
    `#graphql
    query Phase20PcdPhoneSelect($id: ID!) {
      customer(id: $id) {
        id
        phone
        defaultPhoneNumber { phoneNumber }
      }
    }`,
    { id: customerGid },
  );
  const phoneErrs = extractFieldErrors(phoneQ.body?.errors);
  const phoneVal =
    phoneQ.body?.data?.customer?.phone ||
    phoneQ.body?.data?.customer?.defaultPhoneNumber?.phoneNumber ||
    null;
  const phoneDenied = phoneErrs.some((e) =>
    /not approved|protected customer data|ACCESS_DENIED|phone/i.test(
      `${e.code || ""} ${e.message} ${e.path}`,
    ),
  );
  let phoneStatus;
  if (phoneDenied && !phoneVal) phoneStatus = "BLOCKED";
  else if (phoneVal) {
    const digits = (s) => String(s || "").replace(/\D/g, "");
    const match = expectedPhone && digits(phoneVal) === digits(expectedPhone);
    phoneStatus = match || !expectedPhone ? "PASS" : "FAIL";
  } else phoneStatus = "NOT VERIFIED";

  matrix.push({
    id: "pcd.phone.graphql_select",
    status: phoneStatus,
    httpStatus: phoneQ.httpStatus,
    transportError: phoneQ.transportError,
    readable: Boolean(phoneVal),
    redactedValue: redactPhone(phoneVal),
    expectedRedacted: redactPhone(expectedPhone),
    exactGraphqlErrors: phoneErrs,
    rawDataKeys: phoneQ.body?.data?.customer
      ? Object.keys(phoneQ.body.data.customer)
      : [],
    notes:
      phoneStatus === "BLOCKED"
        ? "BLOCKED — Shopify PCD permission. Do not mark PASS. Registration.phone retained."
        : phoneStatus === "PASS"
          ? "Phone SELECT succeeded after PCD save"
          : "Phone empty without ACCESS_DENIED — may be omitted on customer",
  });

  // Combined Level 2 control (name/address should still pass)
  const full = await gql(
    `#graphql
    query Phase20PcdLevel2Full($id: ID!) {
      customer(id: $id) {
        id
        firstName
        lastName
        email
        phone
        defaultEmailAddress { emailAddress }
        defaultPhoneNumber { phoneNumber }
        defaultAddress { address1 city zip countryCodeV2 }
        tags
      }
    }`,
    { id: customerGid },
  );
  const fullErrs = extractFieldErrors(full.body?.errors);
  const c = full.body?.data?.customer || null;
  matrix.push({
    id: "pcd.level2.combined_select",
    status: c ? "PASS" : "BLOCKED",
    httpStatus: full.httpStatus,
    nameReadable: Boolean(c?.firstName || c?.lastName),
    addressReadable: Boolean(c?.defaultAddress?.address1 || c?.defaultAddress?.zip),
    emailReadable: Boolean(c?.email || c?.defaultEmailAddress?.emailAddress),
    phoneReadable: Boolean(c?.phone || c?.defaultPhoneNumber?.phoneNumber),
    exactGraphqlErrors: fullErrs,
    redactedName: c
      ? `${String(c.firstName || "").slice(0, 1)}… ${String(c.lastName || "").slice(0, 1)}…`
      : null,
    redactedAddress: c?.defaultAddress?.address1
      ? `${String(c.defaultAddress.address1).slice(0, 1)}…`
      : null,
  });

  const summary = {
    shop: ALLOWED_SHOP,
    apiVersion: "2026-10",
    at: new Date().toISOString(),
    customerIdSuffix: String(customerGid).split("/").pop(),
    matrix,
    counts: {
      PASS: matrix.filter((r) => r.status === "PASS").length,
      FAIL: matrix.filter((r) => r.status === "FAIL").length,
      BLOCKED: matrix.filter((r) => r.status === "BLOCKED").length,
      NOT_VERIFIED: matrix.filter((r) => r.status === "NOT VERIFIED").length,
    },
    verdict: {
      emailSelect: emailStatus,
      phoneSelect: phoneStatus,
      note:
        emailStatus === "BLOCKED" || phoneStatus === "BLOCKED"
          ? "Email/Phone GraphQL SELECT still ACCESS_DENIED on this app installation. Confirm PCD Level 2 field access was saved on staging client d915bdc3… (Approvefy staging-dev), then reinstall/reauth offline session if needed. Never mark blocked SELECTs as PASS."
          : "Email and Phone GraphQL SELECT readable after PCD save.",
    },
  };

  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  await prisma.$disconnect();
  if (emailStatus === "FAIL" || phoneStatus === "FAIL") process.exitCode = 2;
}

main().catch(async (e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 500));
  process.exit(1);
});
