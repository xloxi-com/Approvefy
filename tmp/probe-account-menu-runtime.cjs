/* eslint-disable no-console */
"use strict";

const { PrismaClient } = require("@prisma/client");
const { ensureFreshOfflineSession, adminGraphqlDirect } = (() => {
  // Prefer exported helpers; fall back to local session + fetch.
  try {
    const mod = require("../scripts/staging/lib/offline-admin-graphql.cjs");
    return mod;
  } catch {
    return {};
  }
})();

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

async function gql(shop, token, query, variables) {
  const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify(variables ? { query, variables } : { query }),
  });
  const json = await res.json().catch(() => ({}));
  if (Array.isArray(json.errors) && json.errors.length) {
    throw new Error(json.errors.map((e) => e.message).join("; ").slice(0, 500));
  }
  return json.data;
}

function parse(v) {
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    let accessToken = null;
    if (typeof ensureFreshOfflineSession === "function") {
      const session = await ensureFreshOfflineSession(prisma, ALLOWED_SHOP);
      accessToken = session?.accessToken || null;
    }
    if (!accessToken) {
      const session = await prisma.session.findFirst({
        where: { shop: ALLOWED_SHOP, isOnline: false },
        orderBy: { id: "desc" },
      });
      accessToken = session?.accessToken || null;
    }
    if (!accessToken) throw new Error("No offline session");

    const appSettings = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
    });
    const local = appSettings?.customerApprovalSettings || null;

    const data = await gql(
      ALLOWED_SHOP,
      accessToken,
      `query {
        shop {
          name
          metafield(namespace: "approvefy", key: "checkout_guard") {
            value
            updatedAt
          }
        }
        appInstallation {
          metafield(namespace: "$app:approvefy", key: "checkout_guard") {
            value
            updatedAt
          }
        }
        themes(first: 25) {
          nodes { id name role updatedAt }
        }
      }`,
    );

    const app = parse(data.appInstallation?.metafield?.value);
    const shop = parse(data.shop?.metafield?.value);
    const themes = data.themes?.nodes || [];
    const hyper = themes.find((t) => /hyper/i.test(t.name || ""));
    const live = themes.find((t) => t.role === "MAIN");

    let hyperHeader = null;
    const themeId = (hyper || live)?.id;
    if (themeId) {
      try {
        const files = await gql(
          ALLOWED_SHOP,
          accessToken,
          `query ThemeHeader($id: ID!) {
            theme(id: $id) {
              id
              name
              files(filenames: [
                "sections/header.liquid",
                "sections/header-group.json",
                "snippets/header-actions.liquid",
                "snippets/header-icons.liquid",
                "snippets/account-icon.liquid",
                "blocks/header-account.liquid",
                "blocks/_header-account.liquid"
              ], first: 20) {
                nodes {
                  filename
                  body {
                    ... on OnlineStoreThemeFileBodyText { content }
                  }
                }
                userErrors { filename code message }
              }
            }
          }`,
          { id: themeId },
        );
        const nodes = files.theme?.files?.nodes || [];
        hyperHeader = {
          themeId,
          themeName: files.theme?.name,
          files: nodes.map((n) => {
            const content = n.body?.content || "";
            return {
              filename: n.filename,
              size: content.length,
              hasShopifyAccount: /shopify-account/i.test(content),
              hasAccountLogin: /\/account\/login|customer_authentication/i.test(content),
              accountSnippets: Array.from(
                content.matchAll(/shopify-account[\s\S]{0,200}|account[\s\S]{0,80}login/gi),
              )
                .slice(0, 5)
                .map((m) => String(m[0]).replace(/\s+/g, " ").slice(0, 160)),
            };
          }),
          userErrors: files.theme?.files?.userErrors || [],
        };
      } catch (err) {
        hyperHeader = { error: String(err.message || err).slice(0, 400) };
      }
    }

    console.log(
      JSON.stringify(
        {
          shopName: data.shop?.name,
          themes,
          localCustomerAccountExperience: local?.customerAccountExperience ?? null,
          localRedirect: local?.redirectSignInLinksToFormPage ?? null,
          localTopKeys: local && typeof local === "object" ? Object.keys(local).sort() : null,
          appUpdated: data.appInstallation?.metafield?.updatedAt,
          shopUpdated: data.shop?.metafield?.updatedAt,
          appExp: app?.customerAccountExperience ?? null,
          shopExp: shop?.customerAccountExperience ?? null,
          appRedirect: app?.redirectSignInLinksToFormPage ?? null,
          shopRedirect: shop?.redirectSignInLinksToFormPage ?? null,
          appKeys: app ? Object.keys(app).sort() : null,
          shopKeys: shop ? Object.keys(shop).sort() : null,
          appGuestUrl: app?.guestCheckoutRedirectUrl ?? null,
          shopGuestUrl: shop?.guestCheckoutRedirectUrl ?? null,
          hyperHeader,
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
  console.error(String(err && err.message ? err.message : err));
  process.exit(1);
});
