/* eslint-disable no-console */
"use strict";

const { PrismaClient } = require("@prisma/client");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

const REG_ID = "cmxdo8ti00009ux9o9kdddbup";
const SHOP = "test-kqnmlfaz.myshopify.com";

async function main() {
  const prisma = new PrismaClient({
    datasources: { db: { url: STAGING_URL } },
  });
  try {
    const logs = await prisma.approvalAuditLog.findMany({
      where: {
        OR: [{ registrationId: REG_ID }, { shop: SHOP }],
      },
      orderBy: { createdAt: "desc" },
      take: 80,
    });
    console.log("audit count", logs.length);
    for (const log of logs.slice(0, 60)) {
      console.log(
        JSON.stringify(
          {
            id: log.id,
            createdAt: log.createdAt,
            eventType: log.eventType,
            registrationId: log.registrationId,
            operationId: log.operationId,
            outcomeCode: log.outcomeCode,
            message: log.message,
            details: log.details,
          },
          null,
          2,
        ),
      );
    }

    const settings = await prisma.appSettings.findUnique({ where: { shop: SHOP } });
    const b2b = await prisma.b2BSettings.findUnique({ where: { shop: SHOP } }).catch(() => null);
    console.log(
      "appSettings keys",
      settings
        ? Object.keys(settings).filter((k) => /approval|b2b|checkout|mode|tag/i.test(k))
        : null,
    );
    console.log("appSettings.checkout related", {
      dataPreview: settings?.data
        ? String(settings.data).slice(0, 800)
        : settings,
    });
    console.log("b2bSettings", b2b);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
