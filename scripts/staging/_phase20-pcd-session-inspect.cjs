/**
 * Safe offline-session / app-identity inspection for PCD ACCESS_DENIED diagnosis.
 * Store: test-kqnmlfaz ONLY. Never prints accessToken / refreshToken / secrets.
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
const EXPECTED_CLIENT = "d915bdc3b1b08393f68636970989c5e8";
const EXPECTED_APP_NUMERIC = "356436377601";
const OUT = path.join(REPO, "docs", "_generated-phase20-pcd-session-inspect.json");

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  throw new Error("Refusing non-staging database URL");
}

function readTomlClientId() {
  const toml = fs.readFileSync(path.join(REPO, "shopify.app.staging-dev.toml"), "utf8");
  const m = toml.match(/^\s*client_id\s*=\s*"([^"]+)"/m);
  return m?.[1] || "";
}

function redactTokenMeta(token) {
  if (!token || typeof token !== "string") {
    return { present: false, length: 0, prefixClass: null };
  }
  const t = token.trim();
  let prefixClass = "other";
  if (t.startsWith("shpat_")) prefixClass = "shpat_offline_style";
  else if (t.startsWith("shpca_")) prefixClass = "shpca_online_style";
  else if (t.startsWith("shprt_")) prefixClass = "shprt_refresh_style";
  else if (t.startsWith("shpss_")) prefixClass = "shpss_session_style";
  return { present: true, length: t.length, prefixClass };
}

async function gql(query, variables) {
  const result = await adminGraphql({ preferProxy: false, query, variables });
  return {
    httpOk: Boolean(result.ok && result.httpStatus === 200),
    httpStatus: result.httpStatus,
    transportError: result.error || null,
    path: result.path || null,
    body: result.graphql || result.json || null,
  };
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }

  const tomlClient = readTomlClientId();
  const envClient = String(process.env.SHOPIFY_API_KEY || process.env.SHOPIFY_CLIENT_ID || "");
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });

  const sessions = await prisma.session.findMany({
    where: { shop: ALLOWED_SHOP },
    orderBy: [{ isOnline: "asc" }, { expires: "desc" }],
    select: {
      id: true,
      shop: true,
      state: true,
      isOnline: true,
      scope: true,
      expires: true,
      accessToken: true,
      refreshToken: true,
      refreshTokenExpires: true,
      firstName: true,
      lastName: true,
      email: true,
      accountOwner: true,
      locale: true,
      collaborator: true,
      emailVerified: true,
    },
  });

  const sessionSummaries = sessions.map((s) => ({
    id: s.id,
    shop: s.shop,
    isOnline: s.isOnline,
    tokenType: s.isOnline ? "online" : "offline",
    scope: s.scope || null,
    scopeIncludesWriteCustomers: String(s.scope || "").includes("write_customers"),
    scopeIncludesReadCustomers: /\bread_customers\b|\bwrite_customers\b/.test(String(s.scope || "")),
    expires: s.expires ? new Date(s.expires).toISOString() : null,
    refreshTokenExpires: s.refreshTokenExpires
      ? new Date(s.refreshTokenExpires).toISOString()
      : null,
    accessTokenMeta: redactTokenMeta(s.accessToken),
    refreshTokenMeta: redactTokenMeta(s.refreshToken),
    // Never include accessToken / refreshToken / email PII beyond presence
    hasUserEmail: Boolean(s.email),
    accountOwner: s.accountOwner === true,
  }));

  const offline = sessionSummaries.find((s) => s.id === `offline_${ALLOWED_SHOP}`) ||
    sessionSummaries.find((s) => !s.isOnline) ||
    null;

  const identity = await gql(`#graphql
    query Phase20PcdIdentity {
      shop { id myshopifyDomain name plan { publicDisplayName shopifyPlus } }
      app { id title }
      currentAppInstallation {
        id
        app { id title }
        launchUrl
        uninstallUrl
      }
    }`);

  const appId =
    identity.body?.data?.app?.id ||
    identity.body?.data?.currentAppInstallation?.app?.id ||
    null;
  const appNumeric = appId ? String(appId).split("/").pop() : null;
  const graphqlErrors = (identity.body?.errors || []).map((e) => ({
    message: String(e.message || "").slice(0, 300),
    path: Array.isArray(e.path) ? e.path.join(".") : null,
    code: e.extensions?.code || null,
  }));

  // Minimal PCD SELECT to confirm current denial state (redacted)
  let pcdProbe = null;
  const custSearch = await gql(
    `#graphql
    query Phase20PcdIdentityFind($q: String!) {
      customers(first: 3, query: $q) {
        nodes { id firstName lastName }
      }
    }`,
    { q: "ApprovefyP20 OR approvefy" },
  );
  const customerId =
    custSearch.body?.data?.customers?.nodes?.find((n) =>
      /approvefy|p20/i.test(`${n.firstName || ""} ${n.lastName || ""}`),
    )?.id || custSearch.body?.data?.customers?.nodes?.[0]?.id || null;

  if (customerId) {
    const emailPhone = await gql(
      `#graphql
      query Phase20PcdIdentityEmailPhone($id: ID!) {
        customer(id: $id) {
          id
          email
          phone
          defaultEmailAddress { emailAddress }
          defaultPhoneNumber { phoneNumber }
        }
      }`,
      { id: customerId },
    );
    const errs = (emailPhone.body?.errors || []).map((e) => ({
      message: String(e.message || "").slice(0, 300),
      path: Array.isArray(e.path) ? e.path.join(".") : null,
      code: e.extensions?.code || null,
    }));
    const c = emailPhone.body?.data?.customer;
    pcdProbe = {
      customerIdSuffix: String(customerId).split("/").pop(),
      httpStatus: emailPhone.httpStatus,
      emailReadable: Boolean(c?.email || c?.defaultEmailAddress?.emailAddress),
      phoneReadable: Boolean(c?.phone || c?.defaultPhoneNumber?.phoneNumber),
      exactGraphqlErrors: errs,
      emailStatus:
        errs.some((e) => /email/i.test(`${e.path} ${e.message}`)) &&
        !(c?.email || c?.defaultEmailAddress?.emailAddress)
          ? "BLOCKED"
          : c?.email || c?.defaultEmailAddress?.emailAddress
            ? "PASS"
            : "NOT VERIFIED",
      phoneStatus:
        errs.some((e) => /phone/i.test(`${e.path} ${e.message}`)) &&
        !(c?.phone || c?.defaultPhoneNumber?.phoneNumber)
          ? "BLOCKED"
          : c?.phone || c?.defaultPhoneNumber?.phoneNumber
            ? "PASS"
            : "NOT VERIFIED",
    };
  }

  const report = {
    shop: ALLOWED_SHOP,
    at: new Date().toISOString(),
    apiVersion: "2026-10",
    config: {
      tomlClientId: tomlClient,
      envClientId: envClient ? `${envClient.slice(0, 8)}…` : null,
      expectedClientId: EXPECTED_CLIENT,
      tomlMatchesExpected: tomlClient === EXPECTED_CLIENT,
      envMatchesExpected: envClient === EXPECTED_CLIENT,
    },
    appIdentity: {
      graphqlAppId: appId,
      graphqlAppNumeric: appNumeric,
      expectedAppNumeric: EXPECTED_APP_NUMERIC,
      appIdMatchesExpected: appNumeric === EXPECTED_APP_NUMERIC,
      appTitle: identity.body?.data?.app?.title || null,
      installationAppId: identity.body?.data?.currentAppInstallation?.app?.id || null,
      shopDomain: identity.body?.data?.shop?.myshopifyDomain || null,
      plan: identity.body?.data?.shop?.plan?.publicDisplayName || null,
      identityHttpStatus: identity.httpStatus,
      identityTransportError: identity.transportError,
      identityGraphqlErrors: graphqlErrors,
    },
    sessions: {
      count: sessionSummaries.length,
      offlinePresent: Boolean(offline),
      offline,
      onlineCount: sessionSummaries.filter((s) => s.isOnline).length,
      // ids only for online — no tokens
      onlineSessionIds: sessionSummaries.filter((s) => s.isOnline).map((s) => s.id),
    },
    pcdProbe,
    diagnosis: {
      clientMapsToApp:
        appNumeric === EXPECTED_APP_NUMERIC && tomlClient === EXPECTED_CLIENT
          ? "CONFIRMED — staging-dev client_id is installed as App 356436377601 on test-kqnmlfaz"
          : "MISMATCH or unverified — see appIdentity / config",
      pcdEmailPhone:
        pcdProbe?.emailStatus === "BLOCKED" || pcdProbe?.phoneStatus === "BLOCKED"
          ? "Still ACCESS_DENIED — Partner Dashboard Level 2 Email/Phone field access is not effective for this app installation yet (or saved on a different app)."
          : "Readable",
      scopesNote:
        "PCD Level 2 field access is separate from OAuth scopes. Having write_customers does not grant email/phone SELECT without PCD field approval on this app.",
      reauthNote:
        "Safe reauth: open staging app Admin install URL for test-kqnmlfaz and complete OAuth; do not delete Session rows or uninstall unless owner explicitly requests. After reauth, re-run phase20-pcd-email-phone-reverify.cjs.",
    },
  };

  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 500));
  process.exit(1);
});
