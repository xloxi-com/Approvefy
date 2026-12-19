/**
 * Read-only Shopify Support evidence capture for PCD Email/Phone ACCESS_DENIED.
 *
 * - Uses the same fixture resolution as phase20-pcd-email-phone-reverify.cjs
 * - Uses the same Admin GraphQL transport shape as offline-admin-graphql
 *   (POST https://{shop}/admin/api/2026-10/graphql.json + X-Shopify-Access-Token)
 * - Captures real HTTP request/response metadata including x-request-id when present
 * - Never prints access tokens, secrets, customer IDs, email, or phone
 *
 * SAFETY: read-only GraphQL (no customer/registration mutations); no session delete;
 * no uninstall; no TOML/prod changes; does not touch the Shopify CLI process.
 * If the offline access token is expired, uses the existing staging refresh_token
 * path (Session credential rotation only) so PCD SELECT can be reproduced — no
 * merchant reauth UI / scope change / uninstall.
 *
 * Usage (staging client env):
 *   node scripts/staging/phase20-pcd-support-evidence-capture.cjs
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const {
  ALLOWED_SHOP,
  EXPECTED_CLIENT,
  API_VERSION,
  assertStagingDb,
  redactAuthError,
  ensureFreshOfflineSession,
} = require("./lib/offline-admin-graphql.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const PHASE20_JSON = path.join(REPO, "docs", "_generated-phase20-live-field-mapping.json");
const OUT_JSON = path.join(REPO, "docs", "_generated-phase20-pcd-support-evidence.json");
const OUT_TXT = path.join(REPO, "docs", "_generated-phase20-pcd-support-evidence.txt");

const REDACTED_TOKEN = "[REDACTED_ACCESS_TOKEN]";
const REDACTED_CUSTOMER_ID = "[REDACTED_CUSTOMER_GID]";
const REDACTED_PII = "[REDACTED_PII]";

assertStagingDb(STAGING_URL);

function readTomlClientId() {
  const toml = fs.readFileSync(path.join(REPO, "shopify.app.staging-dev.toml"), "utf8");
  const m = toml.match(/^\s*client_id\s*=\s*"([^"]+)"/m);
  return m?.[1] || "";
}

function timestampsNow(date = new Date()) {
  const utcIso = date.toISOString();
  const colombo = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const part = (t) => colombo.find((p) => p.type === t)?.value || "";
  const local = `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}:${part("second")}`;
  const offsetRaw = part("timeZoneName") || "GMT+05:30";
  const offset = offsetRaw.replace(/^GMT/, "UTC").replace("UTC", "UTC");
  return {
    utcIso,
    asiaColomboLocal: `${local} Asia/Colombo`,
    utcOffset: offset.includes("+") || offset.includes("-") ? offset.replace("UTC", "UTC") : "UTC+05:30",
  };
}

function redactCustomerGid(id) {
  if (!id) return null;
  return REDACTED_CUSTOMER_ID;
}

function headersToObject(headers) {
  const out = {};
  if (!headers || typeof headers.forEach !== "function") return out;
  headers.forEach((value, key) => {
    const k = String(key).toLowerCase();
    if (
      k === "authorization" ||
      k === "x-shopify-access-token" ||
      k === "set-cookie" ||
      k === "cookie"
    ) {
      out[k] = REDACTED_TOKEN;
      return;
    }
    out[k] = value;
  });
  return out;
}

function findHeader(headersObj, name) {
  const want = String(name).toLowerCase();
  for (const [k, v] of Object.entries(headersObj || {})) {
    if (k.toLowerCase() === want) return v;
  }
  return null;
}

/**
 * Deep-sanitize GraphQL JSON: strip email/phone/address values and customer GIDs.
 * Preserve error messages/paths/codes exactly (they do not contain PII in PCD denials).
 */
function sanitizeGraphqlBody(body) {
  if (body == null) return null;
  const clone = JSON.parse(JSON.stringify(body));

  function scrubValue(key, value) {
    const k = String(key || "").toLowerCase();
    if (
      k === "email" ||
      k === "emailaddress" ||
      k === "phone" ||
      k === "phonenumber" ||
      k === "firstname" ||
      k === "lastname" ||
      k === "address1" ||
      k === "address2" ||
      k === "city" ||
      k === "zip" ||
      k === "province" ||
      k === "company"
    ) {
      return value == null || value === "" ? value : REDACTED_PII;
    }
    if (k === "id" && typeof value === "string" && value.includes("Customer")) {
      return redactCustomerGid(value);
    }
    return value;
  }

  function walk(node, parentKey) {
    if (Array.isArray(node)) {
      return node.map((item) => walk(item, parentKey));
    }
    if (node && typeof node === "object") {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        if (k === "errors") {
          if (typeof v === "string") {
            out[k] = v; // preserve exact non-GraphQL auth error string
            continue;
          }
          if (Array.isArray(v)) {
            // Keep exact Shopify error messages / paths / extensions.code
            out[k] = v.map((e) => ({
              message: e && e.message != null ? String(e.message) : null,
              locations: e?.locations || undefined,
              path: e?.path,
              extensions: e?.extensions
                ? { code: e.extensions.code || null, ...summarizeExtensions(e.extensions) }
                : undefined,
            }));
            continue;
          }
        }
        if (v && typeof v === "object") out[k] = walk(v, k);
        else out[k] = scrubValue(k, v);
      }
      return out;
    }
    return scrubValue(parentKey, node);
  }

  return walk(clone, null);
}

function summarizeExtensions(ext) {
  const out = {};
  for (const [k, v] of Object.entries(ext || {})) {
    if (k === "code") continue;
    // Do not dump arbitrary extension payloads that might contain PII
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v == null) {
      out[k] = v;
    } else {
      out[k] = "[omitted_non_scalar]";
    }
  }
  return out;
}

function extractExactErrors(body) {
  const errs = body?.errors;
  // Shopify 401 bodies often use { "errors": "<string>" } instead of a GraphQL errors array.
  if (typeof errs === "string") {
    return [{ message: errs, path: null, code: null }];
  }
  if (!Array.isArray(errs)) return [];
  return errs.map((e) => ({
    message: e?.message != null ? String(e.message) : null,
    path: Array.isArray(e?.path) ? e.path.join(".") : e?.path != null ? String(e.path) : null,
    code: e?.extensions?.code || null,
  }));
}

async function resolveFixtureCustomerGid(prisma) {
  let customerGid = null;
  let fixtureSource = null;

  if (fs.existsSync(PHASE20_JSON)) {
    try {
      const prior = JSON.parse(fs.readFileSync(PHASE20_JSON, "utf8"));
      const lifecycle = (prior.matrix || []).find((r) => r.field === "wholesale.approval.lifecycle");
      const gid = lifecycle?.graphqlReadback || null;
      if (gid && String(gid).startsWith("gid://shopify/Customer/")) {
        customerGid = String(gid);
        fixtureSource = "phase20_live_field_mapping.wholesale.approval.lifecycle";
      }
    } catch {
      /* ignore */
    }
  }

  if (customerGid) {
    const reg = await prisma.registration.findFirst({
      where: { shop: ALLOWED_SHOP, customerId: customerGid },
      select: { id: true, status: true, email: true, phone: true },
    });
    return {
      customerGid,
      fixtureSource,
      registrationId: reg?.id || null,
      registrationStatus: reg?.status || null,
      dbEmailPresent: Boolean(reg?.email),
      dbPhonePresent: Boolean(reg?.phone),
    };
  }

  return {
    customerGid: null,
    fixtureSource: null,
    registrationId: null,
    registrationStatus: null,
    dbEmailPresent: false,
    dbPhonePresent: false,
  };
}

/**
 * Raw HTTP capture matching offline-admin-graphql adminGraphqlDirect.
 * Does not refresh tokens (no OAuth / no Session writes).
 */
async function captureGraphqlHttp({ accessToken, shop, query, variables }) {
  const endpointPath = `/admin/api/${API_VERSION}/graphql.json`;
  const url = `https://${shop}${endpointPath}`;
  const method = "POST";
  const contentType = "application/json";
  const bodyObj = { query, variables };
  const requestBodyRaw = JSON.stringify(bodyObj);

  const started = timestampsNow();
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": contentType,
      "X-Shopify-Access-Token": accessToken,
      Accept: "application/json",
    },
    body: requestBodyRaw,
  });
  const ended = timestampsNow();

  const responseHeaders = headersToObject(res.headers);
  const xRequestId =
    findHeader(responseHeaders, "x-request-id") ||
    findHeader(responseHeaders, "X-Request-Id") ||
    null;
  const dateHeader = findHeader(responseHeaders, "date");
  const responseContentType = findHeader(responseHeaders, "content-type");

  let rawJson = null;
  let parseError = null;
  try {
    rawJson = await res.json();
  } catch (e) {
    parseError = String(e && e.message ? e.message : e).slice(0, 200);
    rawJson = null;
  }

  const sanitizedBody = sanitizeGraphqlBody(rawJson);
  const exactErrors = extractExactErrors(rawJson);

  // Redacted request view for evidence (never include real token or customer GID)
  const redactedVariables = {};
  for (const key of Object.keys(variables || {})) {
    if (key === "id") redactedVariables.id = redactCustomerGid(variables[key]);
    else redactedVariables[key] = "[REDACTED]";
  }
  const requestEvidence = {
    method,
    endpointHost: shop,
    endpointPath,
    fullUrlRedacted: `https://${shop}${endpointPath}`,
    contentType,
    accept: "application/json",
    authorizationHeader: `X-Shopify-Access-Token: ${REDACTED_TOKEN}`,
    graphqlQuery: query,
    variables: redactedVariables,
  };

  const responseEvidence = {
    httpStatus: res.status,
    contentType: responseContentType,
    dateHeader: dateHeader || null,
    xRequestId: xRequestId || null,
    xRequestIdCaptured: Boolean(xRequestId),
    responseHeaders,
    exactGraphqlErrors: exactErrors,
    sanitizedBody,
    parseError,
  };

  return {
    capturedAtStart: started,
    capturedAtEnd: ended,
    request: requestEvidence,
    response: responseEvidence,
  };
}

function classifyCapture(capture) {
  const errs = capture?.response?.exactGraphqlErrors || [];
  const pcd = errs.some((e) =>
    /not approved to use the .+ field|protected customer data/i.test(String(e.message || "")),
  );
  const hasValuePath = (body) => {
    const c = body?.data?.customer;
    if (!c) return false;
    // After sanitize, PII becomes REDACTED_PII if present
    return (
      c.email === REDACTED_PII ||
      c.phone === REDACTED_PII ||
      c.defaultEmailAddress?.emailAddress === REDACTED_PII ||
      c.defaultPhoneNumber?.phoneNumber === REDACTED_PII
    );
  };
  if (capture?.response?.parseError) return "ERROR";
  if (capture?.response?.httpStatus !== 200) return "ERROR";
  if (pcd && !hasValuePath(capture.response.sanitizedBody)) return "BLOCKED";
  if (hasValuePath(capture.response.sanitizedBody)) return "PASS";
  if (errs.length) return "BLOCKED";
  return "ERROR";
}

function renderTxt(report) {
  const lines = [];
  const push = (s = "") => lines.push(s);

  push("APPROVEFY — SHOPIFY SUPPORT PCD EMAIL/PHONE EVIDENCE");
  push("====================================================");
  push(`Overall status: ${report.overallStatus}`);
  push(`App ID: ${report.app.appId}`);
  push(`Client ID: ${report.app.clientId}`);
  push(`Store: ${report.app.shop}`);
  push(`API version: ${report.app.apiVersion}`);
  push(`Branch: ${report.meta.branch}`);
  push(`Config: ${report.meta.configToml}`);
  push(`Transport: ${report.transport.description}`);
  push("");
  push("TIMESTAMPS");
  push("----------");
  push(`UTC ISO: ${report.timestamps.utcIso}`);
  push(`Asia/Colombo: ${report.timestamps.asiaColomboLocal}`);
  push(`UTC offset: ${report.timestamps.utcOffset}`);
  push("");
  push("FIXTURE (redacted)");
  push("------------------");
  push(`Source: ${report.fixture.fixtureSource || "none"}`);
  push(`Customer ID: ${REDACTED_CUSTOMER_ID}`);
  push(`Registration id present: ${Boolean(report.fixture.registrationId)}`);
  push(`Registration status: ${report.fixture.registrationStatus || "n/a"}`);
  push(`DB email present: ${report.fixture.dbEmailPresent}`);
  push(`DB phone present: ${report.fixture.dbPhonePresent}`);
  push("");

  for (const cap of report.captures) {
    push(`CAPTURE: ${cap.label}`);
    push("-".repeat(40));
    push(`Status: ${cap.status}`);
    push(`Start UTC: ${cap.capturedAtStart.utcIso}`);
    push(`Start Asia/Colombo: ${cap.capturedAtStart.asiaColomboLocal}`);
    push(`Start offset: ${cap.capturedAtStart.utcOffset}`);
    push(`End UTC: ${cap.capturedAtEnd.utcIso}`);
    push("");
    push("HTTP REQUEST");
    push(`  Method: ${cap.request.method}`);
    push(`  Host: ${cap.request.endpointHost}`);
    push(`  Path: ${cap.request.endpointPath}`);
    push(`  Content-Type: ${cap.request.contentType}`);
    push(`  Authorization: ${cap.request.authorizationHeader}`);
    push("  GraphQL query:");
    for (const ql of String(cap.request.graphqlQuery).split(/\r?\n/)) {
      push(`    ${ql}`);
    }
    push(`  Variables: ${JSON.stringify(cap.request.variables)}`);
    push("");
    push("HTTP RESPONSE");
    push(`  HTTP status: ${cap.response.httpStatus}`);
    push(`  Content-Type: ${cap.response.contentType || "(missing)"}`);
    push(`  Date: ${cap.response.dateHeader || "(missing)"}`);
    if (cap.response.xRequestIdCaptured) {
      push(`  x-request-id: ${cap.response.xRequestId}`);
    } else {
      push("  x-request-id: NOT CAPTURED — header absent from response (not invented)");
    }
    push("  Response headers:");
    for (const [k, v] of Object.entries(cap.response.responseHeaders || {})) {
      push(`    ${k}: ${v}`);
    }
    push("  Exact GraphQL errors:");
    if (!(cap.response.exactGraphqlErrors || []).length) {
      push("    (none)");
    } else {
      for (const e of cap.response.exactGraphqlErrors) {
        push(`    code=${e.code || "null"} path=${e.path || "null"}`);
        push(`    message=${e.message}`);
      }
    }
    push("  Sanitized response body:");
    push(
      JSON.stringify(cap.response.sanitizedBody, null, 2)
        .split(/\r?\n/)
        .map((l) => `    ${l}`)
        .join("\n"),
    );
    push("");
  }

  push("SAFETY CONFIRMATIONS");
  push("--------------------");
  for (const [k, v] of Object.entries(report.safety)) {
    push(`${k}: ${v}`);
  }
  push("");
  push("NOTES FOR SHOPIFY SUPPORT");
  push("-------------------------");
  push(
    "Email/Phone Admin GraphQL SELECT returns ACCESS_DENIED with PCD field messages while Name/Address succeed on the same app/install. Full scope diagnosis is in companion Phase 20 artifacts. This capture is the exact HTTP evidence for Email/Phone SELECT only.",
  );
  return lines.join("\n") + "\n";
}

function safeConsoleSummary(report) {
  // Never print tokens, customer ids, email, phone
  return {
    overallStatus: report.overallStatus,
    shop: report.app.shop,
    appId: report.app.appId,
    clientIdPrefix: String(report.app.clientId || "").slice(0, 8) + "…",
    artifacts: report.artifacts,
    captures: (report.captures || []).map((c) => ({
      label: c.label,
      status: c.status,
      httpStatus: c.response.httpStatus,
      xRequestIdCaptured: c.response.xRequestIdCaptured,
      errorCount: (c.response.exactGraphqlErrors || []).length,
      errorCodes: [...new Set((c.response.exactGraphqlErrors || []).map((e) => e.code).filter(Boolean))],
    })),
    safety: report.safety,
  };
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }

  const timestamps = timestampsNow();
  const tomlClient = readTomlClientId();
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });

  const report = {
    meta: {
      project: "Approvefy",
      branch: "feature/approvefy-v2",
      configToml: "shopify.app.staging-dev.toml",
      script: "scripts/staging/phase20-pcd-support-evidence-capture.cjs",
      companionReverify: "scripts/staging/phase20-pcd-email-phone-reverify.cjs",
      companionReport: "docs/approvefy-v2-phase20-live-field-mapping-verification.md",
    },
    timestamps,
    app: {
      shop: ALLOWED_SHOP,
      appId: "gid://shopify/App/356436377601",
      appNumeric: "356436377601",
      clientId: EXPECTED_CLIENT,
      tomlClientId: tomlClient,
      clientMatchesToml: tomlClient === EXPECTED_CLIENT,
      apiVersion: API_VERSION,
    },
    transport: {
      description:
        "Same as scripts/staging/lib/offline-admin-graphql.cjs adminGraphqlDirect: POST https://{shop}/admin/api/2026-10/graphql.json with Content-Type application/json and X-Shopify-Access-Token (value redacted). PreferProxy=false path. Uses ensureFreshOfflineSession only when the offline access token is expired (refresh_token grant / Session credential rotation; no merchant reauth UI).",
      method: "POST",
      endpointPathTemplate: `/admin/api/${API_VERSION}/graphql.json`,
      authHeaderName: "X-Shopify-Access-Token",
    },
    fixture: null,
    captures: [],
    overallStatus: "ERROR",
    artifacts: {
      json: "docs/_generated-phase20-pcd-support-evidence.json",
      txt: "docs/_generated-phase20-pcd-support-evidence.txt",
    },
    safety: {
      readOnlyGraphql: true,
      customerOrRegistrationWrites: false,
      oauthReauthOrScopeChange: false,
      sessionCredentialRotationIfExpired: null,
      sessionDeleted: false,
      appUninstalled: false,
      tomlModified: false,
      productionAccess: false,
      deployCommitPush: false,
      cliRestartOrKill: false,
      credentialsLogged: false,
      customerPiiLogged: false,
    },
  };

  try {
    const fixture = await resolveFixtureCustomerGid(prisma);
    report.fixture = {
      fixtureSource: fixture.fixtureSource,
      customerId: REDACTED_CUSTOMER_ID,
      customerIdPresent: Boolean(fixture.customerGid),
      registrationId: fixture.registrationId,
      registrationStatus: fixture.registrationStatus,
      dbEmailPresent: fixture.dbEmailPresent,
      dbPhonePresent: fixture.dbPhonePresent,
    };

    if (!fixture.customerGid) {
      report.overallStatus = "ERROR";
      report.error = "NO_FIXTURE_CUSTOMER — Phase 20 wholesale lifecycle customer GID not found";
      fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
      fs.writeFileSync(OUT_TXT, renderTxt(report));
      console.log(JSON.stringify(safeConsoleSummary(report), null, 2));
      process.exitCode = 1;
      return;
    }

    // Prefer existing valid offline token. If expired, rotate via refresh_token only
    // (same helper as Phase 20 transport) — no merchant reauth / scope change.
    const ensured = await ensureFreshOfflineSession(prisma, ALLOWED_SHOP);
    const session = ensured.session;
    report.safety.sessionCredentialRotationIfExpired = Boolean(ensured.refreshed);
    report.sessionMeta = {
      id: session.id,
      isOnline: session.isOnline === true,
      expiresIso: session.expires ? new Date(session.expires).toISOString() : null,
      tokenPresent: Boolean(session.accessToken),
      tokenNeverPrinted: true,
      ensurePath: ensured.path || null,
      refreshed: Boolean(ensured.refreshed),
      needsProxy: Boolean(ensured.needsProxy),
    };

    if (!session?.accessToken || session.shop !== ALLOWED_SHOP) {
      report.overallStatus = "ERROR";
      report.error = "NO_OFFLINE_SESSION";
      fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
      fs.writeFileSync(OUT_TXT, renderTxt(report));
      console.log(JSON.stringify(safeConsoleSummary(report), null, 2));
      process.exitCode = 1;
      return;
    }

    if (ensured.needsProxy) {
      report.overallStatus = "ERROR";
      report.error =
        "OFFLINE_TOKEN_NEEDS_REFRESH_BUT_NO_SECRET — cannot capture without Session rotation or proxy";
      fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
      fs.writeFileSync(OUT_TXT, renderTxt(report));
      console.log(JSON.stringify(safeConsoleSummary(report), null, 2));
      process.exitCode = 1;
      return;
    }

    // Identity check (also captures x-request-id for a non-PII call)
    const identityQuery = `#graphql
query Phase20SupportIdentity {
  shop { myshopifyDomain }
  app { id title }
}`;
    const identityCap = await captureGraphqlHttp({
      accessToken: session.accessToken,
      shop: ALLOWED_SHOP,
      query: identityQuery,
      variables: {},
    });
    // Override variables note for identity (no customer id)
    identityCap.request.variables = {};
    identityCap.label = "identity_shop_app";
    // Sanitize app id is fine to keep; ensure no accidental PII
    if (identityCap.response.sanitizedBody?.data?.app?.id) {
      report.app.appId = identityCap.response.sanitizedBody.data.app.id;
      report.app.appNumeric = String(report.app.appId).split("/").pop();
    }
    identityCap.status =
      identityCap.response.httpStatus === 200 && !identityCap.response.parseError
        ? "PASS"
        : "ERROR";
    report.captures.push(identityCap);

    // Exact Email SELECT (mirrors phase20-pcd-email-phone-reverify.cjs)
    const emailQuery = `#graphql
query Phase20PcdEmailSelect($id: ID!) {
  customer(id: $id) {
    id
    email
    defaultEmailAddress { emailAddress }
  }
}`;
    const emailCap = await captureGraphqlHttp({
      accessToken: session.accessToken,
      shop: ALLOWED_SHOP,
      query: emailQuery,
      variables: { id: fixture.customerGid },
    });
    emailCap.label = "pcd_email_graphql_select";
    emailCap.status = classifyCapture(emailCap);
    // Ensure variables in evidence stay redacted even if helper already did
    emailCap.request.variables = { id: redactCustomerGid(fixture.customerGid) };
    report.captures.push(emailCap);

    // Exact Phone SELECT
    const phoneQuery = `#graphql
query Phase20PcdPhoneSelect($id: ID!) {
  customer(id: $id) {
    id
    phone
    defaultPhoneNumber { phoneNumber }
  }
}`;
    const phoneCap = await captureGraphqlHttp({
      accessToken: session.accessToken,
      shop: ALLOWED_SHOP,
      query: phoneQuery,
      variables: { id: fixture.customerGid },
    });
    phoneCap.label = "pcd_phone_graphql_select";
    phoneCap.status = classifyCapture(phoneCap);
    phoneCap.request.variables = { id: redactCustomerGid(fixture.customerGid) };
    report.captures.push(phoneCap);

    const emailStatus = emailCap.status;
    const phoneStatus = phoneCap.status;
    if (emailStatus === "ERROR" || phoneStatus === "ERROR" || identityCap.status === "ERROR") {
      report.overallStatus = "ERROR";
    } else if (emailStatus === "BLOCKED" || phoneStatus === "BLOCKED") {
      report.overallStatus = "BLOCKED";
    } else if (emailStatus === "PASS" && phoneStatus === "PASS") {
      report.overallStatus = "PASS";
    } else {
      report.overallStatus = "BLOCKED";
    }

    // Clear any accidental raw references
    delete report._rawCustomerGid;

    fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
    fs.writeFileSync(OUT_TXT, renderTxt(report));
    console.log(JSON.stringify(safeConsoleSummary(report), null, 2));
    process.exitCode = report.overallStatus === "PASS" ? 0 : report.overallStatus === "BLOCKED" ? 2 : 1;
  } catch (e) {
    report.overallStatus = "ERROR";
    report.error = redactAuthError(String(e && e.message ? e.message : e)).slice(0, 400);
    fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
    fs.writeFileSync(OUT_TXT, renderTxt(report));
    console.log(JSON.stringify(safeConsoleSummary(report), null, 2));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
