import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shopFilter = process.argv[2] || "test-kqnmlfaz";

async function main() {
  const row = await prisma.appSettings.findFirst({
    where: { shop: { contains: shopFilter } },
  });
  if (!row) {
    console.error("No AppSettings");
    process.exit(2);
  }

  const models = Object.keys(prisma).filter((k) => !k.startsWith("_") && !k.startsWith("$"));
  let form = null;
  for (const name of ["formConfig", "registrationForm", "form", "forms"]) {
    if (!models.includes(name)) continue;
    try {
      form = await prisma[name].findFirst({
        where: { shop: { contains: shopFilter }, id: "cmx9cp2rt0000uxqc0vifgco0" },
      });
      if (form) {
        form = { model: name, id: form.id, name: form.name, updatedAt: form.updatedAt, keys: Object.keys(form) };
        break;
      }
    } catch {
      /* try next */
    }
  }

  const ts = row.themeSettings && typeof row.themeSettings === "object" ? row.themeSettings : {};
  const out = {
    shop: row.shop,
    updatedAt: row.updatedAt,
    themeSettings: ts,
    cssLen: String(row.customCss || "").length,
    defaultLanguage: row.defaultLanguage,
    languageOptions: row.languageOptions,
    approvalKeys: Object.keys(row).filter((k) => /approv|checkout|b2b|protect|auto/i.test(k)),
    snapshot: {},
  };
  for (const k of Object.keys(row)) {
    if (k === "customCss" || k === "themeSettings" || k === "formTranslations" || k === "emailSettings") continue;
    const v = row[k];
    if (v == null) continue;
    if (typeof v === "object") {
      out.snapshot[k] = Array.isArray(v) ? v : { ...v };
    } else {
      out.snapshot[k] = v;
    }
  }
  // keep formTranslations hash only
  out.formTranslationsHash = JSON.stringify(row.formTranslations || null).length;
  out.form = form;
  out.models = models;
  console.log(JSON.stringify(out, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
