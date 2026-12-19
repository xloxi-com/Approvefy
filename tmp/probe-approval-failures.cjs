/* eslint-disable no-console */
"use strict";

const { PrismaClient } = require("@prisma/client");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

async function main() {
  const prisma = new PrismaClient({
    datasources: { db: { url: STAGING_URL } },
  });

  try {
    const models = Object.keys(prisma).filter((k) => !k.startsWith("_") && !k.startsWith("$"));
    console.log("models", models.slice(0, 40));

    // Discover registration-like models
    for (const name of [
      "registration",
      "customerRegistration",
      "approvalRequest",
      "pendingRegistration",
      "registrationRequest",
      "approvalActivity",
      "activityLog",
      "auditEvent",
      "shop",
      "session",
    ]) {
      if (prisma[name]) console.log("has model", name);
    }

    if (prisma.registration) {
      const regs = await prisma.registration.findMany({
        orderBy: { updatedAt: "desc" },
        take: 20,
      });
      console.log("registrations", JSON.stringify(regs, null, 2));
    }

    if (prisma.approvalActivity) {
      const acts = await prisma.approvalActivity.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
      });
      console.log("approvalActivity", JSON.stringify(acts, null, 2));
    }

    if (prisma.auditEvent) {
      const events = await prisma.auditEvent.findMany({
        where: {
          OR: [
            { eventType: { contains: "approval" } },
            { eventType: { contains: "reconciliation" } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      console.log("auditEvents", JSON.stringify(events, null, 2));
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
