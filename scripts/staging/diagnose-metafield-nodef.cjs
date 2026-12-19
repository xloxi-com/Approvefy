"use strict";
const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  const s = await prisma.session.findFirst({
    where: { shop: "test-kqnmlfaz.myshopify.com", isOnline: false },
  });
  const token = s.accessToken;
  const shop = s.shop;
  await prisma.$disconnect();

  async function q(query, variables) {
    const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": token,
      },
      body: JSON.stringify({ query, variables }),
    });
    return res.json();
  }

  const ids = await q(`{ shop { id } currentAppInstallation { id } }`);
  const shopId = ids.data.shop.id;
  const appId = ids.data.currentAppInstallation.id;
  const tiny = JSON.stringify({ v: 1, revision: String(Date.now()), probe: true });
  const ns = "approvefy_nodef_" + String(Date.now()).slice(-6);

  const dual = await q(
    `mutation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message code }
        metafields { id namespace key }
      }
    }`,
    {
      metafields: [
        {
          namespace: "$app:approvefy",
          key: "storefront_form",
          type: "json",
          value: tiny,
          ownerId: appId,
        },
        {
          namespace: ns,
          key: "storefront_form",
          type: "json",
          value: tiny,
          ownerId: shopId,
        },
      ],
    },
  );

  console.log(
    JSON.stringify(
      {
        namespace: ns,
        dualUserErrors: dual.data?.metafieldsSet?.userErrors || null,
        setCount: (dual.data?.metafieldsSet?.metafields || []).length,
        topErrors: dual.errors || null,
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
