/**
 * Phase 13J.2 — Read-only validation + snapshot consistency probe (no mutations, no PII values).
 */
"use strict";

const { createHash } = require("crypto");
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

function publicSnapMeta(jv) {
  if (!jv || typeof jv !== "object" || Array.isArray(jv)) return { present: false };
  const allow = {
    schemaVersion: jv.schemaVersion ?? null,
    revision: typeof jv.revision === "string" ? jv.revision : null,
    formId: typeof jv.formId === "string" ? jv.formId : null,
    fieldCount: Array.isArray(jv.fields) ? jv.fields.length : null,
    topLevelKeyCount: Object.keys(jv).length,
  };
  // Hash of allowlisted public identity fields only — never dump field labels/values.
  const identity = JSON.stringify({
    schemaVersion: allow.schemaVersion,
    revision: allow.revision,
    formId: allow.formId,
    fieldIds: Array.isArray(jv.fields)
      ? jv.fields.map((f) => (f && typeof f === "object" ? f.id || f.key || null : null))
      : [],
  });
  return {
    present: true,
    ...allow,
    revisionLength: allow.revision ? allow.revision.length : null,
    identityHash: createHash("sha256").update(identity).digest("hex").slice(0, 16),
  };
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { shop: true, accessToken: true, scope: true },
    });
    if (!session?.accessToken) {
      console.log(JSON.stringify({ ok: false, reason: "no_offline_session" }, null, 2));
      return;
    }

    const q = await gql(
      session.shop,
      session.accessToken,
      `#graphql
      query Phase13j2ValidationSnapshot {
        currentAppInstallation {
          accessScopes { handle }
          metafield(namespace: "$app:approvefy", key: "storefront_form") {
            type
            compareDigest
            jsonValue
          }
          checkoutGuard: metafield(namespace: "$app:approvefy", key: "checkout_guard") {
            type
            compareDigest
          }
        }
        shop {
          metafield(namespace: "approvefy", key: "storefront_form") {
            type
            compareDigest
            jsonValue
          }
          checkoutGuard: metafield(namespace: "approvefy", key: "checkout_guard") {
            type
            compareDigest
          }
        }
        validations(first: 20) {
          nodes {
            id
            title
            enabled
            blockOnFailure
            shopifyFunction {
              id
              title
              apiType
              apiVersion
            }
          }
        }
      }`,
    );

    const appSnap = publicSnapMeta(q.data?.currentAppInstallation?.metafield?.jsonValue);
    const merSnap = publicSnapMeta(q.data?.shop?.metafield?.jsonValue);
    const validations = (q.data?.validations?.nodes || []).map((n) => ({
      title: n.title || null,
      enabled: n.enabled === true,
      blockOnFailure: n.blockOnFailure === true,
      idPresent: Boolean(n.id),
      function: n.shopifyFunction
        ? {
            title: n.shopifyFunction.title || null,
            apiType: n.shopifyFunction.apiType || null,
            apiVersion: n.shopifyFunction.apiVersion || null,
            idPresent: Boolean(n.shopifyFunction.id),
          }
        : null,
    }));

    const scopes = (q.data?.currentAppInstallation?.accessScopes || [])
      .map((s) => s.handle)
      .filter(Boolean)
      .sort();

    console.log(
      JSON.stringify(
        {
          ok: q.httpStatus === 200 && q.errors.length === 0,
          httpStatus: q.httpStatus,
          errors: q.errors,
          shop: session.shop,
          grantedScopesIncludeValidations: {
            read_validations: scopes.includes("read_validations"),
            write_validations: scopes.includes("write_validations"),
          },
          validations: {
            count: validations.length,
            approvefy: validations.filter((v) => /approvefy/i.test(v.title || "")),
            all: validations,
          },
          checkoutGuardMetafields: {
            appOwnedPresent: Boolean(q.data?.currentAppInstallation?.checkoutGuard?.type),
            merchantOwnedPresent: Boolean(q.data?.shop?.checkoutGuard?.type),
            appOwnedHasCompareDigest: Boolean(
              q.data?.currentAppInstallation?.checkoutGuard?.compareDigest,
            ),
            merchantOwnedHasCompareDigest: Boolean(q.data?.shop?.checkoutGuard?.compareDigest),
          },
          snapshots: {
            appOwned: {
              ...appSnap,
              type: q.data?.currentAppInstallation?.metafield?.type || null,
              hasCompareDigest: Boolean(q.data?.currentAppInstallation?.metafield?.compareDigest),
            },
            merchantOwned: {
              ...merSnap,
              type: q.data?.shop?.metafield?.type || null,
              hasCompareDigest: Boolean(q.data?.shop?.metafield?.compareDigest),
            },
            identityMatch:
              appSnap.present &&
              merSnap.present &&
              appSnap.identityHash &&
              appSnap.identityHash === merSnap.identityHash,
            revisionMatch:
              appSnap.present &&
              merSnap.present &&
              Boolean(appSnap.revision) &&
              appSnap.revision === merSnap.revision,
            formIdMatch:
              appSnap.present &&
              merSnap.present &&
              Boolean(appSnap.formId) &&
              appSnap.formId === merSnap.formId,
            schemaVersionMatch:
              appSnap.present &&
              merSnap.present &&
              appSnap.schemaVersion === merSnap.schemaVersion,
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
  console.error("phase13j2_probe_failed", String(err && err.message ? err.message : err));
  process.exit(1);
});
