/**
 * Phase 13J.1 — Safe offline session diagnosis (no secrets printed).
 * Targets isolated staging DB + authorized store only.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const EXPECTED_CLIENT = "d915bdc3b1b08393f68636970989c5e8";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(2);
}

function redactTokenMeta(token) {
  if (!token || typeof token !== "string") {
    return { present: false, length: 0, prefixClass: "none" };
  }
  const t = token.trim();
  let prefixClass = "other";
  if (t.startsWith("shpat_")) prefixClass = "shpat";
  else if (t.startsWith("shpua_")) prefixClass = "shpua";
  else if (t.startsWith("shpca_")) prefixClass = "shpca";
  else if (t.startsWith("shpss_")) prefixClass = "shpss";
  return {
    present: true,
    length: t.length,
    prefixClass,
    looksEmpty: t.length === 0,
  };
}

async function probeToken(shop, accessToken) {
  const url = `https://${shop}/admin/api/2026-10/graphql.json`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({
      query: `{ shop { myshopifyDomain name } }`,
    }),
  });
  let bodyKeys = [];
  let errorMessages = [];
  try {
    const json = await res.json();
    bodyKeys = Object.keys(json || {});
    const errs = json?.errors;
    if (Array.isArray(errs)) {
      errorMessages = errs.map((e) =>
        e && typeof e === "object" ? String(e.message || e) : String(e),
      );
    } else if (typeof json?.errors === "string") {
      errorMessages = [json.errors];
    } else if (typeof json?.error === "string") {
      errorMessages = [json.error];
    }
  } catch {
    errorMessages = ["non_json_body"];
  }
  return {
    httpStatus: res.status,
    bodyKeys,
    errorMessages,
    authClass:
      res.status === 401
        ? "authentication_failure"
        : res.status === 403
          ? "authorization_or_scope_failure"
          : res.status >= 200 && res.status < 300
            ? "http_ok_check_graphql"
            : `http_${res.status}`,
  };
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const sessions = await prisma.session.findMany({
      where: { shop: ALLOWED_SHOP },
      select: {
        id: true,
        shop: true,
        state: true,
        isOnline: true,
        scope: true,
        expires: true,
        accessToken: true,
        firstName: true,
        lastName: true,
        email: true,
        accountOwner: true,
        locale: true,
        collaborator: true,
        emailVerified: true,
      },
    });

    const now = Date.now();
    const report = {
      probe: "phase13j1-session-diagnose",
      stagingDb: "approvefy_v2_staging@127.0.0.1:55433",
      allowedShop: ALLOWED_SHOP,
      expectedClientId: EXPECTED_CLIENT,
      sessionCount: sessions.length,
      sessions: [],
    };

    for (const s of sessions) {
      const tokenMeta = redactTokenMeta(s.accessToken);
      const expiresMs = s.expires ? new Date(s.expires).getTime() : null;
      const entry = {
        idPrefix: String(s.id || "").slice(0, 12),
        idLength: String(s.id || "").length,
        shop: s.shop,
        isOnline: s.isOnline,
        scope: s.scope || null,
        hasExpires: Boolean(s.expires),
        expiresIso: s.expires ? new Date(s.expires).toISOString() : null,
        expiresRelativeMs: expiresMs == null ? null : expiresMs - now,
        expiredByClock: expiresMs != null ? expiresMs < now : false,
        tokenMeta,
        hasUserProfileFields: Boolean(s.email || s.firstName || s.lastName),
        accountOwner: s.accountOwner ?? null,
      };

      if (tokenMeta.present) {
        entry.liveProbe = await probeToken(s.shop, s.accessToken);
      } else {
        entry.liveProbe = { authClass: "missing_token" };
      }
      report.sessions.push(entry);
    }

    // Never include accessToken in output
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("diagnose_failed", String(err && err.message ? err.message : err));
  process.exit(1);
});
