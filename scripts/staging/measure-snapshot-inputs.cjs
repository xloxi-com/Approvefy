"use strict";
const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  try {
    const shop = "test-kqnmlfaz.myshopify.com";
    const form = await prisma.formConfig.findFirst({
      where: { shop },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    const settings = await prisma.appSettings.findUnique({ where: { shop } });
    console.log(
      JSON.stringify(
        {
          hasForm: Boolean(form),
          formIdPrefix: form?.id ? String(form.id).slice(0, 8) : null,
          formType: form?.formType || null,
          fieldsBytes: Buffer.byteLength(JSON.stringify(form?.fields || []), "utf8"),
          themeBytes: Buffer.byteLength(JSON.stringify(settings?.themeSettings || {}), "utf8"),
          customCssBytes: Buffer.byteLength(String(settings?.customCss || ""), "utf8"),
          formTranslationsBytes: Buffer.byteLength(
            JSON.stringify(settings?.formTranslations || {}),
            "utf8",
          ),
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
  console.error(e.message);
  process.exit(1);
});
