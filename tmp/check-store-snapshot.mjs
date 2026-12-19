import { PrismaClient } from "@prisma/client";

const shop = "test-kqnmlfaz.myshopify.com";
const prisma = new PrismaClient();

const session = await prisma.session.findFirst({
  where: { shop },
  orderBy: { id: "desc" },
});
const form = await prisma.formConfig.findFirst({
  where: { shop },
  orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
});
const settings = await prisma.appSettings.findUnique({ where: { shop } });

console.log(
  JSON.stringify(
    {
      hasSession: !!session,
      hasToken: !!(session && session.accessToken),
      formId: form?.id ?? null,
      formType: form?.formType ?? null,
      fieldCount: Array.isArray(form?.fields) ? form.fields.length : null,
      hasSettings: !!settings,
      defaultLanguage: settings?.defaultLanguage ?? null,
    },
    null,
    2,
  ),
);

await prisma.$disconnect();
