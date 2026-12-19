import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const r = await prisma.appSettings.findFirst({
  where: { shop: { contains: "test-kqnmlfaz" } },
  select: { themeSettings: true, customCss: true, updatedAt: true },
});
console.log(
  JSON.stringify(
    {
      updatedAt: r.updatedAt,
      themeSettings: r.themeSettings,
      cssLen: String(r.customCss || "").length,
      cssHead: String(r.customCss || "").slice(0, 300),
    },
    null,
    2,
  ),
);
await prisma.$disconnect();
