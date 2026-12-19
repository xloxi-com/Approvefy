/**
 * Isolated diagnostic: capture sanitized StorefrontFormSnapshot GraphQL errors
 * against the authorized preview store session. Never prints access tokens.
 *
 * Usage (from repo root, with staging DATABASE_URL):
 *   node scripts/run-isolated.cjs -- node scripts/staging/diagnose-storefront-snapshot.cjs
 */
"use strict";

const { PrismaClient } = require("@prisma/client");

const SHOP = process.env.APPROVEFY_DIAG_SHOP || "test-kqnmlfaz.myshopify.com";
const API_VERSION = process.env.APPROVEFY_DIAG_API_VERSION || "2026-10";

function sanitize(msg) {
  return String(msg || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED_TOKEN]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED_JWT]")
    .slice(0, 800);
}

async function adminGraphql(shop, token, query, variables) {
  const url = `https://${shop}/admin/api/${API_VERSION}/graphql.json`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return {
      httpStatus: res.status,
      parseError: sanitize(e.message),
      bodyPreview: sanitize(text.slice(0, 300)),
    };
  }
  return { httpStatus: res.status, json };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const session = await prisma.session.findFirst({
      where: { shop: SHOP, isOnline: false },
      orderBy: { id: "asc" },
    });
    if (!session?.accessToken) {
      const any = await prisma.session.findFirst({
        where: { shop: { contains: "test-kqnmlfaz" } },
        orderBy: { id: "asc" },
      });
      if (!any?.accessToken) {
        console.log(JSON.stringify({ ok: false, error: "No session for preview shop" }, null, 2));
        return;
      }
      console.log(
        JSON.stringify(
          {
            ok: false,
            note: "Offline session missing; using first matching session",
            shop: any.shop,
            isOnline: any.isOnline,
            scope: any.scope,
          },
          null,
          2,
        ),
      );
    }

    const s =
      session ||
      (await prisma.session.findFirst({
        where: { shop: { contains: "test-kqnmlfaz" } },
      }));
    const shop = s.shop;
    const token = s.accessToken;

    console.log(
      JSON.stringify(
        {
          phase: "session",
          shop,
          isOnline: s.isOnline,
          scope: s.scope || null,
          apiVersion: API_VERSION,
        },
        null,
        2,
      ),
    );

    // 1) Definition create — current (broken) access shape
    const defBroken = await adminGraphql(
      shop,
      token,
      `mutation ApprovefyStorefrontFormDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id }
          userErrors { field message code }
        }
      }`,
      {
        definition: {
          name: "Approvefy storefront form diag broken",
          namespace: "approvefy_diag_broken",
          key: "storefront_form",
          type: "json",
          ownerType: "SHOP",
          access: { admin: "MERCHANT_READ", storefront: "PUBLIC_READ" },
        },
      },
    );
    console.log(
      JSON.stringify(
        {
          phase: "definition_create_with_admin_MERCHANT_READ",
          httpStatus: defBroken.httpStatus,
          parseError: defBroken.parseError || null,
          bodyPreview: defBroken.bodyPreview || null,
          userErrors: defBroken.json?.data?.metafieldDefinitionCreate?.userErrors || null,
          topErrors: (defBroken.json?.errors || []).map((e) => sanitize(e.message)),
        },
        null,
        2,
      ),
    );

    // 2) Definition create — merchant-owned storefront-only access
    const defOk = await adminGraphql(
      shop,
      token,
      `mutation ApprovefyStorefrontFormDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id namespace key access { admin storefront } }
          userErrors { field message code }
        }
      }`,
      {
        definition: {
          name: "Approvefy storefront form",
          namespace: "approvefy",
          key: "storefront_form",
          type: "json",
          ownerType: "SHOP",
          access: { storefront: "PUBLIC_READ" },
        },
      },
    );
    console.log(
      JSON.stringify(
        {
          phase: "definition_create_storefront_PUBLIC_READ_only",
          httpStatus: defOk.httpStatus,
          userErrors: defOk.json?.data?.metafieldDefinitionCreate?.userErrors || null,
          created: defOk.json?.data?.metafieldDefinitionCreate?.createdDefinition || null,
          topErrors: (defOk.json?.errors || []).map((e) => sanitize(e.message)),
        },
        null,
        2,
      ),
    );

    // 3) Owner ids + read existing digests
    const ids = await adminGraphql(
      shop,
      token,
      `query {
        shop { id }
        currentAppInstallation {
          id
          metafield(namespace: "$app:approvefy", key: "storefront_form") {
            id
            type
            compareDigest
            jsonValue
          }
        }
      }`,
    );
    const appOwnerId = ids.json?.data?.currentAppInstallation?.id || null;
    const shopOwnerId = ids.json?.data?.shop?.id || null;
    const existingApp = ids.json?.data?.currentAppInstallation?.metafield || null;
    console.log(
      JSON.stringify(
        {
          phase: "owners_and_existing_app_metafield",
          appOwnerId: appOwnerId ? appOwnerId.replace(/\/\d+$/, "/***") : null,
          shopOwnerId: shopOwnerId ? shopOwnerId.replace(/\/\d+$/, "/***") : null,
          existingAppMetafield: existingApp
            ? {
                hasValue: existingApp.jsonValue != null,
                type: existingApp.type,
                hasCompareDigest: Boolean(existingApp.compareDigest),
                revision:
                  existingApp.jsonValue && typeof existingApp.jsonValue === "object"
                    ? existingApp.jsonValue.revision
                    : null,
              }
            : null,
          topErrors: (ids.json?.errors || []).map((e) => sanitize(e.message)),
        },
        null,
        2,
      ),
    );

    // 4) Tiny dual metafieldsSet (atomic) vs app-only
    const tiny = JSON.stringify({
      v: 1,
      revision: String(Date.now()),
      formId: "diag",
      formType: "wholesale",
      fields: [],
      ui: {},
      appearance: { mode: "custom", css: "" },
      i18n: { defaultLanguage: "en", languages: ["en"], messages: {} },
    });

    if (appOwnerId && shopOwnerId) {
      const dual = await adminGraphql(
        shop,
        token,
        `mutation($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id namespace key compareDigest }
            userErrors { field message code }
          }
        }`,
        {
          metafields: [
            {
              namespace: "$app:approvefy",
              key: "storefront_form",
              type: "json",
              value: tiny,
              ownerId: appOwnerId,
            },
            {
              namespace: "approvefy",
              key: "storefront_form",
              type: "json",
              value: tiny,
              ownerId: shopOwnerId,
            },
          ],
        },
      );
      console.log(
        JSON.stringify(
          {
            phase: "metafieldsSet_dual_atomic",
            httpStatus: dual.httpStatus,
            userErrors: dual.json?.data?.metafieldsSet?.userErrors || null,
            setCount: dual.json?.data?.metafieldsSet?.metafields?.length || 0,
            topErrors: (dual.json?.errors || []).map((e) => sanitize(e.message)),
          },
          null,
          2,
        ),
      );
    }

    if (appOwnerId) {
      const appOnly = await adminGraphql(
        shop,
        token,
        `mutation($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id namespace key compareDigest }
            userErrors { field message code }
          }
        }`,
        {
          metafields: [
            {
              namespace: "$app:approvefy",
              key: "storefront_form",
              type: "json",
              value: tiny,
              ownerId: appOwnerId,
              compareDigest: existingApp?.compareDigest ?? null,
            },
          ],
        },
      );
      console.log(
        JSON.stringify(
          {
            phase: "metafieldsSet_app_owned_only",
            httpStatus: appOnly.httpStatus,
            userErrors: appOnly.json?.data?.metafieldsSet?.userErrors || null,
            setCount: appOnly.json?.data?.metafieldsSet?.metafields?.length || 0,
            topErrors: (appOnly.json?.errors || []).map((e) => sanitize(e.message)),
          },
          null,
          2,
        ),
      );

      // Read-back
      const readBack = await adminGraphql(
        shop,
        token,
        `query {
          currentAppInstallation {
            metafield(namespace: "$app:approvefy", key: "storefront_form") {
              jsonValue
              compareDigest
            }
          }
          shop {
            metafield(namespace: "approvefy", key: "storefront_form") {
              jsonValue
              compareDigest
            }
          }
        }`,
      );
      const appSnap = readBack.json?.data?.currentAppInstallation?.metafield?.jsonValue;
      const shopSnap = readBack.json?.data?.shop?.metafield?.jsonValue;
      console.log(
        JSON.stringify(
          {
            phase: "read_back",
            appHasSnapshot: Boolean(appSnap),
            appRevision: appSnap && typeof appSnap === "object" ? appSnap.revision : null,
            shopHasSnapshot: Boolean(shopSnap),
            shopRevision: shopSnap && typeof shopSnap === "object" ? shopSnap.revision : null,
            topErrors: (readBack.json?.errors || []).map((e) => sanitize(e.message)),
          },
          null,
          2,
        ),
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: sanitize(e.message) }, null, 2));
  process.exit(1);
});
