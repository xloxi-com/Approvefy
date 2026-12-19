/* Read-only staging AppSettings + Session probe for Phase 13J.4. No Shopify writes. */
"use strict";

const { PrismaClient } = require("@prisma/client");

const DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://approvefy:approvefy_staging@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const SHOP = "test-kqnmlfaz.myshopify.com";

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  try {
    const row = await prisma.appSettings.findUnique({ where: { shop: SHOP } });
    const sessions = await prisma.session.findMany({
      where: { shop: SHOP },
      select: { id: true, isOnline: true, expires: true, scope: true, accessToken: false },
      orderBy: { id: "asc" },
      take: 8,
    });
    // accessToken intentionally omitted from select above — Prisma may ignore false; strip anyway
    const safeSessions = sessions.map((s) => ({
      id: String(s.id).slice(0, 24),
      isOnline: s.isOnline,
      expires: s.expires,
      scopePresent: Boolean(s.scope),
      scopeLen: typeof s.scope === "string" ? s.scope.length : 0,
    }));

    if (!row) {
      console.log(JSON.stringify({ found: false, sessions: safeSessions }, null, 2));
      return;
    }

    const cas =
      row.customerApprovalSettings &&
      typeof row.customerApprovalSettings === "object" &&
      !Array.isArray(row.customerApprovalSettings)
        ? row.customerApprovalSettings
        : {};

    const pick = {};
    for (const k of Object.keys(cas)) {
      if (/checkout|redirect|block|popup|approvedTag|protection|experience/i.test(k)) {
        const v = cas[k];
        pick[k] = typeof v === "string" && v.length > 120 ? `${v.slice(0, 120)}…` : v;
      }
    }

    console.log(
      JSON.stringify(
        {
          found: true,
          shop: SHOP,
          updatedAt: row.updatedAt,
          createdAt: row.createdAt,
          ageHours: Math.round((Date.now() - new Date(row.updatedAt).getTime()) / 36e5),
          checkoutKeys: pick,
          sessionCount: safeSessions.length,
          sessions: safeSessions,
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
  console.error(String(err && err.message ? err.message : err).slice(0, 400));
  process.exit(1);
});
