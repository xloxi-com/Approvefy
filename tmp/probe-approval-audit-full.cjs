/* eslint-disable no-console */
"use strict";

const { PrismaClient } = require("@prisma/client");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

const REG_ID = "cmxdo8ti00009ux9o9kdddbup";

async function main() {
  const prisma = new PrismaClient({
    datasources: { db: { url: STAGING_URL } },
  });
  try {
    const logs = await prisma.approvalAuditLog.findMany({
      where: { registrationId: REG_ID },
      orderBy: { createdAt: "asc" },
    });
    console.log(JSON.stringify(logs, null, 2));

    const settings = await prisma.appSettings.findUnique({
      where: { shop: "test-kqnmlfaz.myshopify.com" },
      select: { b2bAccessSettings: true, customerApprovalSettings: true },
    });
    console.log(
      "b2bAccessSettings",
      JSON.stringify(settings?.b2bAccessSettings, null, 2),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
