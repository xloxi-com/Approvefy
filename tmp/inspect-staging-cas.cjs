const { PrismaClient } = require("@prisma/client");

const url =
  process.env.DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

if (!url.includes("127.0.0.1:55433/approvefy_v2_staging")) {
  console.error("Refusing non-isolated DATABASE_URL");
  process.exit(1);
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

(async () => {
  const shops = await prisma.appSettings.findMany({
    select: { shop: true, updatedAt: true, customerApprovalSettings: true },
  });
  console.log("SHOPS=" + shops.length);
  for (const s of shops) {
    const cas =
      typeof s.customerApprovalSettings === "string"
        ? JSON.parse(s.customerApprovalSettings || "{}")
        : s.customerApprovalSettings && typeof s.customerApprovalSettings === "object"
          ? s.customerApprovalSettings
          : {};
    console.log(
      JSON.stringify({
        shop: s.shop,
        updatedAt: s.updatedAt,
        approvalMode: cas.approvalMode ?? null,
        afterSubmit: cas.afterSubmit ?? null,
        afterRegistrationBehavior: cas.afterRegistrationBehavior ?? null,
        approvedTag: cas.approvedTag ?? null,
        keyCount: Object.keys(cas).length,
        hasEmailOnApprove: typeof cas.emailOnApprove === "boolean",
        hasCheckoutExperience: !!cas.checkoutExperienceMode,
      }),
    );
  }
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
