/**
 * Publish + verify public storefront_form snapshot on the isolated dev store.
 * Safety: only test-kqnmlfaz.myshopify.com via APPROVEFY_DEV_STORE / hard check.
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const SHOP = "test-kqnmlfaz.myshopify.com";
const API = "2026-10";
const allowed = (process.env.APPROVEFY_DEV_STORE || SHOP).trim().toLowerCase();
if (allowed !== SHOP) {
  console.error(`Refusing: APPROVEFY_DEV_STORE=${allowed} !== ${SHOP}`);
  process.exit(1);
}
// Fail-closed shop lock — never publish outside the authorized isolated preview store.
process.env.APPROVEFY_DEV_STORE = SHOP;

const { loadTsModule } = await import("../tests/lib/load-ts.mjs");
const snapshotMod = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const appearanceCssMod = await loadTsModule("app/lib/storefront-appearance-css.ts");
const themeMod = await loadTsModule("app/lib/theme-settings.ts");
const appearanceTpl = await loadTsModule("app/lib/appearance-templates.ts");
const defaultsMod = await loadTsModule("app/lib/storefront-form-defaults.ts");
const translationsMod = await loadTsModule("app/lib/translations.server.ts");
const copyMod = await loadTsModule("app/lib/storefront-form-copy.server.ts", {
  keepServerModules: ["translations.server"],
});

const prisma = new PrismaClient();

function adminClient(shop, token) {
  return {
    async graphql(query, options = {}) {
      const res = await fetch(`https://${shop}/admin/api/${API}/graphql.json`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables: options.variables || {} }),
      });
      return res;
    },
  };
}

async function readSnapshot(admin) {
  const res = await admin.graphql(`#graphql
    query {
      shop {
        id
        metafield(namespace: "approvefy", key: "storefront_form") {
          id type jsonValue
        }
      }
      currentAppInstallation {
        id
        metafield(namespace: "$app:approvefy", key: "storefront_form") {
          id type jsonValue
        }
      }
    }`);
  return res.json();
}

const session = await prisma.session.findFirst({
  where: { shop: SHOP, isOnline: false },
  orderBy: { id: "desc" },
});
if (!session?.accessToken) {
  console.error("NO_OFFLINE_TOKEN", SHOP);
  process.exit(1);
}

const form = await prisma.formConfig.findFirst({
  where: { shop: SHOP },
  orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
});
const settings = await prisma.appSettings.findUnique({ where: { shop: SHOP } });
if (!form) {
  console.error("NO_FORM", SHOP);
  process.exit(1);
}

const theme = themeMod.normalizeThemeSettings(settings?.themeSettings);
const cas =
  settings?.customerApprovalSettings &&
  typeof settings.customerApprovalSettings === "object" &&
  !Array.isArray(settings.customerApprovalSettings)
    ? settings.customerApprovalSettings
    : {};
const templateId = appearanceTpl.getAppearanceTemplateId(cas.appearanceTemplateId);
const appearanceCss = appearanceCssMod.resolveStorefrontAppearanceCss(
  theme,
  typeof settings?.customCss === "string" ? settings.customCss : "",
  templateId,
);
const formType = String(form.formType || "wholesale");
const heading = defaultsMod.readStorefrontCopyFromDb(form.storefrontHeading, formType, "heading") || "";
const description =
  defaultsMod.readStorefrontCopyFromDb(form.storefrontDescription, formType, "description") || "";
const submit =
  typeof form.storefrontSubmitButtonText === "string" && form.storefrontSubmitButtonText.trim()
    ? form.storefrontSubmitButtonText.trim()
    : "Submit";

const langs = Array.isArray(settings?.languageOptions)
  ? settings.languageOptions
      .map((x) => (typeof x === "string" ? x : x?.code))
      .filter(Boolean)
  : ["en"];

const formTranslations =
  settings?.formTranslations && typeof settings.formTranslations === "object"
    ? settings.formTranslations
    : {};
const built = snapshotMod.buildPublicStorefrontFormSnapshot({
  revision: String(Math.max(form.updatedAt?.getTime?.() || 0, settings?.updatedAt?.getTime?.() || 0) || Date.now()),
  formId: form.id,
  formType,
  heading,
  description,
  submitButtonText: submit,
  headingKey: copyMod.detectStorefrontHeadingKey(heading || "", formType, formTranslations),
  descriptionKey: copyMod.detectStorefrontDescriptionKey(description || "", formType, formTranslations),
  submitBuiltin: copyMod.isBuiltinStorefrontSubmit(submit, formTranslations),
  fields: form.fields,
  appearanceMode: theme.appearanceMode === "theme_inherit" ? "theme_inherit" : "custom",
  appearanceCss,
  defaultLanguage: String(settings?.defaultLanguage || "en"),
  languages: langs,
  formTranslations,
  catalogByLang: translationsMod.DEFAULT_TRANSLATIONS_BY_LANG,
  catalogEn: translationsMod.DEFAULT_TRANSLATIONS_EN,
  messages: {
    pendingTitle: typeof cas.pendingRegistrationScreenTitle === "string" ? cas.pendingRegistrationScreenTitle : "",
    pendingMessage:
      typeof cas.pendingRegistrationScreenMessage === "string" ? cas.pendingRegistrationScreenMessage : "",
    successMessage: typeof cas.successMessage === "string" ? cas.successMessage : "",
  },
  showAuthTabs: cas.showAuthTabsOnRegistration !== false,
});

if ("error" in built) {
  console.error("BUILD_FAILED", built.error);
  process.exit(1);
}

const admin = adminClient(SHOP, session.accessToken);
const before = await readSnapshot(admin);
console.log(
  "BEFORE",
  JSON.stringify({
    shopMf: !!before?.data?.shop?.metafield?.jsonValue,
    appMf: !!before?.data?.currentAppInstallation?.metafield?.jsonValue,
  }),
);

const shopOwnerId = before?.data?.shop?.id;
const appOwnerId = before?.data?.currentAppInstallation?.id;
if (!shopOwnerId && !appOwnerId) {
  console.error("NO_OWNER_IDS", before);
  process.exit(1);
}

// Ensure shop definition
await admin.graphql(
  `#graphql
  mutation($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      userErrors { message code }
    }
  }`,
  {
    variables: {
      definition: {
        name: "Approvefy storefront form",
        namespace: "approvefy",
        key: "storefront_form",
        type: "json",
        ownerType: "SHOP",
        access: { admin: "MERCHANT_READ", storefront: "PUBLIC_READ" },
      },
    },
  },
);

const value = JSON.stringify(built.snapshot);
const metafields = [];
if (appOwnerId) {
  metafields.push({
    namespace: "$app:approvefy",
    key: "storefront_form",
    type: "json",
    value,
    ownerId: appOwnerId,
  });
}
if (shopOwnerId) {
  metafields.push({
    namespace: "approvefy",
    key: "storefront_form",
    type: "json",
    value,
    ownerId: shopOwnerId,
  });
}

const setRes = await admin.graphql(
  `#graphql
  mutation($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id namespace key type }
      userErrors { field message }
    }
  }`,
  { variables: { metafields } },
);
const setJson = await setRes.json();
const userErrors = setJson?.data?.metafieldsSet?.userErrors || [];
if (userErrors.length || setJson.errors) {
  console.error("SET_FAILED", JSON.stringify(setJson, null, 2));
  process.exit(1);
}

const after = await readSnapshot(admin);
const shopSnap = after?.data?.shop?.metafield?.jsonValue;
const appSnap = after?.data?.currentAppInstallation?.metafield?.jsonValue;
const verified = shopSnap || appSnap;

const out = {
  shop: SHOP,
  published: true,
  bytes: built.bytes,
  revision: built.snapshot.revision,
  formId: built.snapshot.formId,
  formType: built.snapshot.formType,
  fieldCount: built.snapshot.fields.length,
  fieldTypes: built.snapshot.fields.map((f) => f.type),
  appearanceMode: built.snapshot.appearanceMode,
  languages: built.snapshot.languages,
  shopMetafieldPresent: !!shopSnap,
  appMetafieldPresent: !!appSnap,
  schemaVersion: verified?.schemaVersion ?? null,
  sampleLabels: built.snapshot.fields.slice(0, 3).map((f) => f.label),
  submitButtonText: built.snapshot.submitButtonText,
  userErrors,
};

const evidencePath = join(process.cwd(), "tmp", "storefront-snapshot-publish-evidence.json");
writeFileSync(evidencePath, JSON.stringify({ ...out, snapshot: built.snapshot }, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log("EVIDENCE", evidencePath);

await prisma.$disconnect();
if (!verified || !Array.isArray(verified.fields) || verified.fields.length === 0) {
  console.error("VERIFY_FAILED: metafield missing fields after publish");
  process.exit(1);
}
