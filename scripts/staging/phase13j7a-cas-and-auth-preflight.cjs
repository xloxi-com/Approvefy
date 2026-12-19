"use strict";

const { PrismaClient } = require("@prisma/client");
const { adminGraphql, ALLOWED_SHOP } = require("./lib/offline-admin-graphql.cjs");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const row = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
      select: {
        shop: true,
        updatedAt: true,
        customerApprovalSettings: true,
        b2bAccessSettings: true,
      },
    });
    const cas =
      row?.customerApprovalSettings && typeof row.customerApprovalSettings === "object"
        ? row.customerApprovalSettings
        : {};
    const pick = {};
    for (const [k, v] of Object.entries(cas)) {
      if (/tag|mode|protect|legacy|block|guest|revision|experience|redirect|popup/i.test(k)) {
        pick[k] = v;
      }
    }

    const auth = await adminGraphql({
      preferProxy: true,
      query: `{ shop { myshopifyDomain name } }`,
    });

    const outbox = await prisma.flowOutbox.count();

    console.log(
      JSON.stringify(
        {
          shop: ALLOWED_SHOP,
          settingsFound: Boolean(row),
          settingsUpdatedAt: row?.updatedAt?.toISOString() || null,
          settingsPick: pick,
          approvedTag: typeof cas.approvedTag === "string" ? cas.approvedTag : null,
          flowOutbox: outbox,
          auth: {
            ok: auth.ok,
            httpStatus: auth.httpStatus,
            path: auth.path,
            shop: auth.shop,
            expiresIso: auth.expiresIso,
            gqlShop: auth.graphql?.data?.shop || null,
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

main().catch((e) => {
  console.error(String(e && e.message ? e.message : e));
  process.exit(1);
});
