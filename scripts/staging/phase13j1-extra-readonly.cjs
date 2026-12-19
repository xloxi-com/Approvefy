/**
 * Phase 13J.1 — Extra read-only probes (markets, company locations, snapshot revision metadata).
 * Never prints tokens, digests, or customer field values.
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
    : [];
  return { httpStatus: res.status, data: json.data || null, errors };
}

function snapMeta(jv) {
  if (!jv || typeof jv !== "object" || Array.isArray(jv)) return { present: false };
  return {
    present: true,
    topLevelKeyCount: Object.keys(jv).length,
    hasSchemaVersion: Object.prototype.hasOwnProperty.call(jv, "schemaVersion"),
    schemaVersion: typeof jv.schemaVersion === "number" || typeof jv.schemaVersion === "string"
      ? jv.schemaVersion
      : null,
    hasRevision: typeof jv.revision === "string" && jv.revision.length > 0,
    revisionLength: typeof jv.revision === "string" ? jv.revision.length : null,
    // presence only — do not print revision string (may correlate to publish time)
    formIdPresent: typeof jv.formId === "string" && jv.formId.length > 0,
    hasFieldsArray: Array.isArray(jv.fields),
    fieldCount: Array.isArray(jv.fields) ? jv.fields.length : null,
  };
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { shop: true, accessToken: true },
    });
    if (!session?.accessToken) {
      console.log(JSON.stringify({ ok: false, reason: "no_offline_session" }, null, 2));
      return;
    }

    const q = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j1Extra {
        companyLocations(first: 1) { nodes { id } }
        markets(first: 3) { nodes { id name primary enabled } }
        currentAppInstallation {
          metafield(namespace: "$app:approvefy", key: "storefront_form") {
            type
            updatedAt
            jsonValue
          }
        }
        shop {
          metafield(namespace: "approvefy", key: "storefront_form") {
            type
            updatedAt
            jsonValue
          }
        }
        validations(first: 5) {
          nodes { id title blockOnFailure }
        }
      }`,
    );

    const appJv = q.data?.currentAppInstallation?.metafield?.jsonValue;
    const merJv = q.data?.shop?.metafield?.jsonValue;

    console.log(
      JSON.stringify(
        {
          ok: q.httpStatus === 200 && q.errors.length === 0,
          httpStatus: q.httpStatus,
          errors: q.errors,
          companyLocations: {
            accessible: Boolean(q.data?.companyLocations) && !q.errors.some((e) => /companyLocation|Access denied/i.test(e)),
            nodeCount: q.data?.companyLocations?.nodes?.length ?? 0,
          },
          markets: {
            accessible: Boolean(q.data?.markets),
            nodeCount: q.data?.markets?.nodes?.length ?? 0,
            sample: (q.data?.markets?.nodes || []).map((n) => ({
              name: n.name,
              primary: n.primary,
              enabled: n.enabled,
            })),
          },
          validations: (q.data?.validations?.nodes || []).map((n) => ({
            title: n.title || null,
            blockOnFailure: n.blockOnFailure === true,
            idPresent: Boolean(n.id),
          })),
          appOwnedSnapshot: {
            type: q.data?.currentAppInstallation?.metafield?.type || null,
            updatedAtPresent: Boolean(q.data?.currentAppInstallation?.metafield?.updatedAt),
            ...snapMeta(appJv),
          },
          merchantOwnedSnapshot: {
            type: q.data?.shop?.metafield?.type || null,
            updatedAtPresent: Boolean(q.data?.shop?.metafield?.updatedAt),
            ...snapMeta(merJv),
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
  console.error("extra_probe_failed", String(err && err.message ? err.message : err));
  process.exit(1);
});
