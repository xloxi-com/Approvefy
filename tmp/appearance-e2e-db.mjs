import { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";

const prisma = new PrismaClient();
const shopFilter = process.argv[2] || "test-kqnmlfaz";
const mode = process.argv[3] || "read";
// read | set-medium | set-inherit | set-custom-restore | set-radius-13 | fingerprint

function pickCss(css, re) {
  return (String(css || "").match(re) || [])[1] || null;
}

function hashJson(value) {
  return createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex").slice(0, 16);
}

async function loadThemeHelpers() {
  const { loadTsModule } = await import("../tests/lib/load-ts.mjs");
  const mod = await loadTsModule("app/lib/theme-settings.ts");
  return {
    normalizeThemeSettings: mod.normalizeThemeSettings,
    buildThemeCss: mod.buildThemeCss,
  };
}

async function main() {
  const row = await prisma.appSettings.findFirst({
    where: { shop: { contains: shopFilter } },
    select: {
      shop: true,
      themeSettings: true,
      customCss: true,
      updatedAt: true,
      defaultLanguage: true,
      languageOptions: true,
      formTranslations: true,
      customerApprovalSettings: true,
      b2bAccessSettings: true,
      customerAccountsVersion: true,
    },
  });
  if (!row) {
    console.error("No AppSettings for", shopFilter);
    process.exit(2);
  }

  const form = await prisma.formConfig.findFirst({
    where: { shop: row.shop, id: "cmx9cp2rt0000uxqc0vifgco0" },
    select: {
      id: true,
      name: true,
      updatedAt: true,
      fields: true,
      storefrontHeading: true,
      storefrontDescription: true,
      storefrontSubmitButtonText: true,
      showProgressBar: true,
      enabled: true,
      formType: true,
      customerTags: true,
    },
  });

  const ts =
    row.themeSettings && typeof row.themeSettings === "object" ? row.themeSettings : {};

  if (mode === "read" || mode === "fingerprint") {
    const cas = row.customerApprovalSettings;
    const b2b = row.b2bAccessSettings;
    console.log(
      JSON.stringify(
        {
          shop: row.shop,
          updatedAt: row.updatedAt,
          appearanceMode: ts.appearanceMode,
          cardShadow: ts.cardShadow,
          formMaxWidth: ts.formMaxWidth ?? ts.containerMaxWidth,
          cardRadius: ts.cardRadius,
          formAlign: ts.formAlign,
          defaultLanguage: row.defaultLanguage,
          languageOptions: row.languageOptions,
          cssLen: String(row.customCss || "").length,
          cssInherit: /var\(--color-background/.test(String(row.customCss || "")),
          cssCustomHex: /--approvefy-card-bg:\s*#/.test(String(row.customCss || "")),
          formMaxWidthCss: pickCss(row.customCss, /--approvefy-form-max-width:\s*([^;]+)/),
          cardRadiusCss: pickCss(row.customCss, /--approvefy-card-radius:\s*([^;]+)/),
          cardShadowCss: pickCss(row.customCss, /--approvefy-card-shadow:\s*([^;]+)/),
          fingerprint: {
            defaultLanguage: row.defaultLanguage,
            languageOptions: hashJson(row.languageOptions),
            formTranslations: hashJson(row.formTranslations),
            customerApprovalSettings: hashJson(cas),
            b2bAccessSettings: hashJson(b2b),
            customerAccountsVersion: row.customerAccountsVersion,
            formConfig: hashJson(form),
            approvalMode:
              cas && typeof cas === "object" ? cas.approvalMode : null,
            checkoutProtectionMode:
              b2b && typeof b2b === "object" ? b2b.checkoutProtectionMode : null,
            checkoutConfigRevision:
              b2b && typeof b2b === "object" ? b2b.checkoutConfigRevision : null,
          },
        },
        null,
        2,
      ),
    );
    return;
  }

  let normalizeThemeSettings;
  let buildThemeCss;
  try {
    ({ normalizeThemeSettings, buildThemeCss } = await loadThemeHelpers());
  } catch (e) {
    console.error("Failed to load theme-settings", e);
    process.exit(1);
  }

  const beforeFp = {
    languageOptions: hashJson(row.languageOptions),
    formTranslations: hashJson(row.formTranslations),
    customerApprovalSettings: hashJson(row.customerApprovalSettings),
    b2bAccessSettings: hashJson(row.b2bAccessSettings),
    formConfig: hashJson(form),
    defaultLanguage: row.defaultLanguage,
  };

  let next = normalizeThemeSettings(ts);
  if (mode === "set-medium") {
    next = normalizeThemeSettings({ ...next, appearanceMode: "custom", cardShadow: "medium" });
  } else if (mode === "set-radius-13") {
    next = normalizeThemeSettings({
      ...next,
      appearanceMode: "custom",
      cardRadius: "13px",
      containerMaxWidth: "700px",
      cardShadow: "soft",
      cardPadding: "32px",
    });
  } else if (mode === "set-inherit") {
    next = normalizeThemeSettings({
      ...next,
      appearanceMode: "theme_inherit",
      inheritThemeFont: true,
    });
  } else if (mode === "set-custom-restore") {
    next = normalizeThemeSettings({
      appearanceMode: "custom",
      formAlign: "center",
      containerMaxWidth: "700px",
      spacingDensity: "comfortable",
      cardLayout: "card",
      cardShadow: "soft",
      cardRadius: "12px",
      cardPadding: "32px",
      cardBg: "#ffffff",
      cardBorder: "#e2e8f0",
      cardText: "#111827",
      headingColor: "#111827",
      formDescriptionColor: "#6b7280",
      labelColor: "#0f172a",
      primaryButtonBg: "#111827",
      primaryButtonText: "#ffffff",
      buttonRadius: "10px",
      inheritThemeFont: false,
    });
  } else {
    console.error("Unknown mode", mode);
    process.exit(1);
  }

  const customCss = buildThemeCss(next);
  await prisma.appSettings.update({
    where: { shop: row.shop },
    data: {
      themeSettings: next,
      customCss,
    },
  });

  const after = await prisma.appSettings.findUnique({
    where: { shop: row.shop },
    select: {
      defaultLanguage: true,
      languageOptions: true,
      formTranslations: true,
      customerApprovalSettings: true,
      b2bAccessSettings: true,
    },
  });
  const afterForm = await prisma.formConfig.findFirst({
    where: { shop: row.shop, id: "cmx9cp2rt0000uxqc0vifgco0" },
    select: {
      id: true,
      name: true,
      updatedAt: true,
      fields: true,
      storefrontHeading: true,
      storefrontDescription: true,
      storefrontSubmitButtonText: true,
      showProgressBar: true,
      enabled: true,
      formType: true,
      customerTags: true,
    },
  });

  const afterFp = {
    languageOptions: hashJson(after?.languageOptions),
    formTranslations: hashJson(after?.formTranslations),
    customerApprovalSettings: hashJson(after?.customerApprovalSettings),
    b2bAccessSettings: hashJson(after?.b2bAccessSettings),
    formConfig: hashJson(afterForm),
    defaultLanguage: after?.defaultLanguage,
  };

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode,
        shop: row.shop,
        appearanceMode: next.appearanceMode,
        cardShadow: next.cardShadow,
        cardRadius: next.cardRadius,
        formMaxWidth: next.formMaxWidth,
        cssInherit: /var\(--color-background/.test(customCss),
        cssCustomHex: /--approvefy-card-bg:\s*#/.test(customCss),
        cardRadiusCss: pickCss(customCss, /--approvefy-card-radius:\s*([^;]+)/),
        cardShadowCss: pickCss(customCss, /--approvefy-card-shadow:\s*([^;]+)/),
        nonAppearanceUnchanged: JSON.stringify(beforeFp) === JSON.stringify(afterFp),
        beforeFp,
        afterFp,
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
