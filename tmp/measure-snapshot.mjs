import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const form = await prisma.formConfig.findFirst({
    where: { shop: { contains: "test-kqnmlfaz" }, id: "cmx9cp2rt0000uxqc0vifgco0" },
  });
  const settings = await prisma.appSettings.findFirst({
    where: { shop: { contains: "test-kqnmlfaz" } },
    select: {
      themeSettings: true,
      customCss: true,
      defaultLanguage: true,
      languageOptions: true,
      formTranslations: true,
      customerApprovalSettings: true,
    },
  });
  const fields = form?.fields;
  console.log(
    JSON.stringify(
      {
        fieldCount: Array.isArray(fields) ? fields.length : 0,
        fieldsBytes: JSON.stringify(fields || []).length,
        translationsBytes: JSON.stringify(settings?.formTranslations || {}).length,
        cssBytes: String(settings?.customCss || "").length,
        sampleField: Array.isArray(fields) ? fields[0] : null,
        heading: form?.storefrontHeading,
        submit: form?.storefrontSubmitButtonText,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
