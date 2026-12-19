/* eslint-disable no-console */
"use strict";

require("dotenv").config();
const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");
const { PrismaClient } = require("@prisma/client");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

async function main() {
  const scopes = await adminGraphql({
    query: `query {
      currentAppInstallation {
        accessScopes { handle }
      }
      shop {
        name
        metafield(namespace: "approvefy", key: "checkout_guard") { value }
      }
    }`,
  });

  const granted = (scopes.graphql?.data?.currentAppInstallation?.accessScopes || []).map(
    (s) => s.handle,
  );
  const missingNav = ["read_online_store_navigation", "write_online_store_navigation"].filter(
    (s) => !granted.includes(s),
  );

  let menus = null;
  let menusError = null;
  try {
    const menuRes = await adminGraphql({
      query: `query {
        menus(first: 50) {
          nodes {
            id
            handle
            title
            isDefault
            items {
              id
              title
              type
              url
              resourceId
              items { id title type url resourceId }
            }
          }
        }
      }`,
    });
    if (menuRes.graphql?.errors?.length) {
      menusError = menuRes.graphql.errors.map((e) => e.message).join("; ");
    } else {
      menus = (menuRes.graphql?.data?.menus?.nodes || []).map((m) => ({
        id: m.id,
        handle: m.handle,
        title: m.title,
        isDefault: m.isDefault,
        itemCount: (m.items || []).length,
        items: (m.items || []).map((i) => ({
          id: i.id,
          title: i.title,
          type: i.type,
          url: i.url,
          resourceId: i.resourceId,
          childCount: (i.items || []).length,
        })),
      }));
    }
  } catch (e) {
    menusError = String(e.message || e);
  }

  let pages = null;
  try {
    const pageRes = await adminGraphql({
      query: `query {
        pages(first: 5, query: "handle:customer-registration") {
          nodes { id handle isPublished title }
        }
      }`,
    });
    pages = pageRes.graphql?.data?.pages?.nodes || pageRes.graphql?.errors;
  } catch (e) {
    pages = { error: String(e.message || e) };
  }

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  let local = null;
  try {
    const row = await prisma.appSettings.findUnique({
      where: { shop: "test-kqnmlfaz.myshopify.com" },
    });
    const cas = row?.customerApprovalSettings || {};
    local = {
      customerAccountExperience: cas.customerAccountExperience ?? null,
      redirectSignInLinksToFormPage: cas.redirectSignInLinksToFormPage ?? null,
      guestCheckoutRedirectUrl: cas.guestCheckoutRedirectUrl ?? null,
      registrationDestinationAvailable: cas.registrationDestinationAvailable ?? null,
    };
  } finally {
    await prisma.$disconnect();
  }

  let guard = null;
  try {
    guard = JSON.parse(scopes.graphql?.data?.shop?.metafield?.value || "null");
  } catch {
    guard = null;
  }

  console.log(
    JSON.stringify(
      {
        shopName: scopes.graphql?.data?.shop?.name,
        grantedScopesSorted: [...granted].sort(),
        missingNavigationScopes: missingNav,
        hasNavigationScopes: missingNav.length === 0,
        localSettings: local,
        metafieldExperience: guard?.customerAccountExperience ?? null,
        metafieldRedirect: guard?.redirectSignInLinksToFormPage ?? null,
        metafieldGuestUrl: guard?.guestCheckoutRedirectUrl ?? null,
        registrationPages: pages,
        menusError,
        menus: menus
          ? {
              count: menus.length,
              accountCandidates: menus.filter((m) =>
                /account|customer/i.test(`${m.handle} ${m.title}`),
              ),
              handles: menus.map((m) => m.handle),
            }
          : null,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
