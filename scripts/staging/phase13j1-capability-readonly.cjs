/**
 * Phase 13J.1 — Post-auth read-only capability matrix (no mutations, no PII values).
 * Uses staging offline session for test-kqnmlfaz.myshopify.com only.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(2);
}

async function gql(shop, token, query) {
  const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({ query }),
  });
  const json = await res.json().catch(() => ({}));
  const errors = Array.isArray(json.errors)
    ? json.errors.map((e) => String(e.message || e))
    : typeof json.errors === "string"
      ? [json.errors]
      : typeof json.error === "string"
        ? [json.error]
        : [];
  return { httpStatus: res.status, data: json.data || null, errors };
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { shop: true, scope: true, accessToken: true, expires: true },
    });
    if (!session?.accessToken) {
      console.log(JSON.stringify({ ok: false, reason: "no_offline_session" }, null, 2));
      return;
    }

    const shopQ = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1Shop {
        shop {
          name
          myshopifyDomain
          plan { shopifyPlus publicDisplayName partnerDevelopment }
          customerAccountsV2 { customerAccountsVersion loginRequiredAtCheckout }
        }
        currentAppInstallation {
          accessScopes { handle }
        }
      }`,
    );

    if (shopQ.httpStatus === 401 || shopQ.errors.some((e) => /invalid api key|access token/i.test(e))) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            reason: "authentication_failure",
            httpStatus: shopQ.httpStatus,
            errors: shopQ.errors,
            hint: "Open the Preview URL to complete OAuth and refresh the offline Session row",
          },
          null,
          2,
        ),
      );
      return;
    }

    const companiesQ = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1Companies {
        companies(first: 1) { nodes { id } }
      }`,
    );

    const metafieldDefsQ = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1MetafieldDefs {
        metafieldDefinitions(first: 5, ownerType: CUSTOMER) {
          nodes { namespace key type { name } }
        }
      }`,
    );

    const snapshotQ = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1SnapshotSlots {
        currentAppInstallation {
          metafield(namespace: "$app:approvefy", key: "storefront_form") {
            id
            type
            compareDigest
          }
        }
        shop {
          metafield(namespace: "approvefy", key: "storefront_form") {
            id
            type
            compareDigest
          }
        }
      }`,
    );

    const validationsQ = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1Validations {
        validations(first: 5) {
          nodes { id title blockOnFailure }
        }
      }`,
    );

    const scopes =
      shopQ.data?.currentAppInstallation?.accessScopes?.map((s) => s.handle).filter(Boolean) ||
      [];

    console.log(
      JSON.stringify(
        {
          ok: true,
          shop: shopQ.data?.shop
            ? {
                name: shopQ.data.shop.name,
                myshopifyDomain: shopQ.data.shop.myshopifyDomain,
                plan: shopQ.data.shop.plan || null,
                customerAccountsV2: shopQ.data.shop.customerAccountsV2 || null,
              }
            : null,
          shopErrors: shopQ.errors,
          grantedScopesFromApi: scopes,
          sessionScopeCsv: session.scope || null,
          b2b: {
            companiesHttp: companiesQ.httpStatus,
            accessible: !companiesQ.errors.length && Boolean(companiesQ.data?.companies),
            errors: companiesQ.errors,
            nodeCount: companiesQ.data?.companies?.nodes?.length ?? 0,
          },
          customerMetafieldDefinitions: {
            ok: !metafieldDefsQ.errors.length,
            countSample: metafieldDefsQ.data?.metafieldDefinitions?.nodes?.length ?? 0,
            sample: (metafieldDefsQ.data?.metafieldDefinitions?.nodes || []).map((n) => ({
              namespace: n.namespace,
              key: n.key,
              type: n.type?.name || null,
            })),
            errors: metafieldDefsQ.errors,
          },
          snapshotSlots: {
            ok: !snapshotQ.errors.length,
            appOwnedPresent: Boolean(
              snapshotQ.data?.currentAppInstallation?.metafield?.id,
            ),
            merchantOwnedPresent: Boolean(snapshotQ.data?.shop?.metafield?.id),
            appOwnedType: snapshotQ.data?.currentAppInstallation?.metafield?.type || null,
            merchantOwnedType: snapshotQ.data?.shop?.metafield?.type || null,
            // compareDigest presence only — never print digest value
            appOwnedHasCompareDigest: Boolean(
              snapshotQ.data?.currentAppInstallation?.metafield?.compareDigest,
            ),
            merchantOwnedHasCompareDigest: Boolean(snapshotQ.data?.shop?.metafield?.compareDigest),
            errors: snapshotQ.errors,
          },
          checkoutValidations: {
            ok: !validationsQ.errors.length,
            count: validationsQ.data?.validations?.nodes?.length ?? 0,
            errors: validationsQ.errors,
          },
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
  console.error("capability_probe_failed", String(err && err.message ? err.message : err));
  process.exit(1);
});
