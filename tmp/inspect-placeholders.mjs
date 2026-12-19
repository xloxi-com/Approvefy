import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
const form = await p.formConfig.findFirst({
  where: { shop: "test-kqnmlfaz.myshopify.com" },
  orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
});
const fields = Array.isArray(form?.fields) ? form.fields : [];
console.log(
  JSON.stringify(
    fields.map((f) => ({
      type: f.type,
      label: f.label,
      placeholder: f.placeholder,
      hasPlaceholderKey: Object.prototype.hasOwnProperty.call(f, "placeholder"),
      keys: Object.keys(f || {}),
    })),
    null,
    2,
  ),
);
await p.$disconnect();
