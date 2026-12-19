/**
 * Phase 13J — read-only Admin GraphQL capability probe against the authorized
 * development store session stored in isolated staging PostgreSQL.
 *
 * NEVER mutates Shopify. NEVER prints access tokens.
 * Store allowlist: test-kqnmlfaz.myshopify.com only.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");
const { ApiVersion } = require("@shopify/shopify-api");

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(2);
}

async function adminGraphql(shop, accessToken, query) {
  const version = "2026-10";
  const url = `https://${shop}/admin/api/${version}/graphql.json`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  return { httpStatus: res.status, json };
}

function normalizeErrors(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((e) =>
      e && typeof e === "object" ? e.message || JSON.stringify(e) : String(e),
    );
  }
  if (typeof raw === "object") return [JSON.stringify(raw)];
  return [String(raw)];
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const sessions = await prisma.session.findMany({
      where: { shop: ALLOWED_SHOP },
      select: {
        id: true,
        shop: true,
        scope: true,
        isOnline: true,
        accessToken: true,
        expires: true,
      },
      orderBy: { id: "asc" },
    });

    const offline = sessions.find((s) => s.isOnline === false && s.accessToken);
    const online = sessions.find((s) => s.isOnline === true && s.accessToken);
    const chosen = offline || online;

    console.log(
      JSON.stringify(
        {
          probe: "phase13j-readonly-capability",
          allowedShop: ALLOWED_SHOP,
          sessionCount: sessions.length,
          sessions: sessions.map((s) => ({
            shop: s.shop,
            isOnline: s.isOnline,
            hasToken: Boolean(s.accessToken),
            scope: s.scope || null,
            expires: s.expires || null,
          })),
          using: chosen
            ? { shop: chosen.shop, isOnline: chosen.isOnline, hasToken: true }
            : null,
          ApiVersionOctober26Present: Boolean(ApiVersion?.October26),
        },
        null,
        2,
      ),
    );

    if (!chosen) {
      console.log(
        JSON.stringify({
          liveProbe: "SKIPPED",
          reason: "No offline/online session token for authorized store in staging DB",
        }),
      );
      return;
    }

    const shopQuery = `#graphql
      query Phase13jShopCapabilities {
        shop {
          name
          myshopifyDomain
          plan {
            shopifyPlus
            publicDisplayName
            partnerDevelopment
          }
          customerAccountsV2 {
            customerAccountsVersion
            loginRequiredAtCheckout
          }
          currencyCode
          ianaTimezone
        }
      }`;

    const companiesQuery = `#graphql
      query Phase13jProbeCompanies {
        companies(first: 1) {
          nodes { id }
        }
      }`;

    const shopRes = await adminGraphql(chosen.shop, chosen.accessToken, shopQuery);
    const companiesRes = await adminGraphql(
      chosen.shop,
      chosen.accessToken,
      companiesQuery,
    );

    const shopNode = shopRes.json?.data?.shop || null;
    const companyErrors = normalizeErrors(companiesRes.json?.errors);
    const shopErrors = normalizeErrors(shopRes.json?.errors);
    const companiesAccessible =
      companyErrors.length === 0 && Boolean(companiesRes.json?.data?.companies);

    console.log(
      JSON.stringify(
        {
          liveProbe: "READ_ONLY_RESULT",
          httpShop: shopRes.httpStatus,
          httpCompanies: companiesRes.httpStatus,
          shopTopLevelKeys: shopRes.json ? Object.keys(shopRes.json) : [],
          shop: shopNode
            ? {
                name: shopNode.name,
                myshopifyDomain: shopNode.myshopifyDomain,
                plan: shopNode.plan || null,
                customerAccountsV2: shopNode.customerAccountsV2 || null,
                currencyCode: shopNode.currencyCode || null,
                ianaTimezone: shopNode.ianaTimezone || null,
              }
            : null,
          shopErrors,
          shopUserErrorsOrMessage:
            typeof shopRes.json?.error === "string" ? shopRes.json.error : null,
          b2bCompaniesAccessible: companiesAccessible,
          companyErrors,
          companiesTopLevelKeys: companiesRes.json ? Object.keys(companiesRes.json) : [],
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("probe_failed", String(err && err.message ? err.message : err));
  process.exit(1);
});
