/** Read-only: validation config mode/revision only (no message bodies). */
"use strict";
const { PrismaClient } = require("@prisma/client");
const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  process.exit(2);
}
(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { accessToken: true, shop: true },
    });
    const settings = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
      select: { customerApprovalSettings: true, updatedAt: true },
    });
    const cas = settings?.customerApprovalSettings || {};
    const res = await fetch(`https://${session.shop}/admin/api/2026-10/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": session.accessToken,
      },
      body: JSON.stringify({
        query: `#graphql
        query {
          validations(first: 5) {
            nodes {
              title
              enabled
              blockOnFailure
              metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
                jsonValue
              }
            }
          }
        }`,
      }),
    });
    const json = await res.json();
    const nodes = json.data?.validations?.nodes || [];
    const out = nodes.map((n) => {
      const v = n.metafield?.jsonValue;
      return {
        title: n.title,
        enabled: n.enabled === true,
        blockOnFailure: n.blockOnFailure === true,
        config: v && typeof v === "object"
          ? {
              schemaVersion: v.schemaVersion ?? null,
              mode: v.mode ?? null,
              enabled: v.enabled === true,
              requireAuthentication: v.requireAuthentication === true,
              requireCompanyApproval: v.requireCompanyApproval === true,
              requireCompanyContact: v.requireCompanyContact === true,
              approvedTagCount: Array.isArray(v.approvedTags) ? v.approvedTags.length : null,
              configRevision: v.configRevision ?? null,
              topLevelKeyCount: Object.keys(v).length,
            }
          : null,
      };
    });
    console.log(
      JSON.stringify(
        {
          httpStatus: res.status,
          errors: (json.errors || []).map((e) => String(e.message || e).slice(0, 200)),
          localSettingsUpdatedAt: settings?.updatedAt?.toISOString() || null,
          localCheckoutHints: {
            redirectGuestsFromCheckout: cas.redirectGuestsFromCheckout === true,
            blockLoggedInWithoutApprovedTag: cas.blockLoggedInWithoutApprovedTag === true,
            checkoutProtectionMode: cas.checkoutProtectionMode || cas.protectionMode || null,
            showCheckoutApprovalPopup: cas.showCheckoutApprovalPopup === true,
          },
          validations: out,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(String(e.message || e));
  process.exit(1);
});
