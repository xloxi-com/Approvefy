"use strict";
const { PrismaClient } = require("@prisma/client");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error("Refusing non-staging database URL");
  process.exit(2);
}
(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const rows = await prisma.$queryRawUnsafe('SELECT COUNT(*)::int AS c FROM "FlowOutbox"');
    console.log(JSON.stringify({ ok: true, flowOutboxCount: rows?.[0]?.c ?? null }));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
  } finally {
    await prisma.$disconnect();
  }
})();
