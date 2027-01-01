/**
 * Liquid-first storefront rendering — public snapshot security & architecture contracts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";
import { renderLiquidFormEvidence } from "../lib/render-liquid-form-evidence.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const root = process.cwd();

const {
  buildPublicStorefrontFormSnapshot,
  isValidPublicStorefrontFormSnapshot,
  assertSnapshotHasNoSecrets,
  STOREFRONT_FORM_SNAPSHOT_MAX_CHARS,
  PUBLIC_STOREFRONT_UI_KEYS,
  snapshotHasEnabledLocalePacks,
} = await loadTsModule("app/lib/storefront-form-snapshot.ts");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function baseInput(overrides = {}) {
  return {
    revision: "1700000000000",
    formId: "form_test_1",
    formType: "wholesale",
    heading: "Create Your Account",
    description: "Please fill out the form.",
    submitButtonText: "Submit",
    fields: [
      {
        type: "first_name",
        label: "First Name",
        required: true,
        enabled: true,
        width: "50",
        step: 1,
        sortKey: "a1",
      },
      {
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        width: "100",
        step: 1,
        sortKey: "a2",
      },
      {
        type: "dropdown",
        label: "Industry",
        required: false,
        enabled: true,
        options: ["Retail", "Wholesale"],
        translationKey: "custom_field_ind",
        sortKey: "a3",
      },
      {
        type: "password",
        label: "Password",
        required: true,
        enabled: false,
        sortKey: "a4",
      },
    ],
    appearanceMode: "custom",
    appearanceCss: ".approvefy-registration{--approvefy-card-radius:12px;}",
    defaultLanguage: "en",
    languages: ["en", "fr"],
    formTranslations: {
      en: {
        submit: "Submit",
        create_your_account: "Create Your Account",
        custom_field_ind: "Industry",
      },
      fr: {
        submit: "Envoyer",
        create_your_account: "Créez votre compte",
        custom_field_ind: "Industrie",
      },
    },
    catalogEn: { submit: "Submit", processing: "Processing..." },
    catalogByLang: {
      fr: { submit: "Envoyer", processing: "Traitement..." },
    },
    messages: {
      pendingTitle: "Pending",
      pendingMessage: "We are reviewing your application.",
      successMessage: "Thanks!",
    },
    showAuthTabs: true,
    shopCountryCode: "US",
    ...overrides,
  };
}

test("public snapshot serializes allowlisted form fields and UI copy", () => {
  assert.ok(PUBLIC_STOREFRONT_UI_KEYS.length > 5);
  const built = buildPublicStorefrontFormSnapshot(baseInput());
  assert.ok(!("error" in built), built.error || "build failed");
  assert.equal(built.snapshot.schemaVersion, 1);
  assert.equal(built.snapshot.formId, "form_test_1");
  assert.ok(built.snapshot.fields.length >= 3);
  assert.ok(built.bytes > 0);
  assert.ok(built.bytes <= STOREFRONT_FORM_SNAPSHOT_MAX_CHARS);
  assert.ok(isValidPublicStorefrontFormSnapshot(built.snapshot));
  assert.ok(built.snapshot.translations.en);
  assert.ok(built.snapshot.translations.fr);
  assert.equal(built.snapshot.translations.fr.submit, "Envoyer");
});

test("snapshots keep merchant CSS and enabled locale packs together", () => {
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      appearanceCss: "x".repeat(45000),
      languages: ["en", "fr"],
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  assert.ok(built.bytes <= STOREFRONT_FORM_SNAPSHOT_MAX_CHARS);
  assert.ok(built.snapshot.translations.fr);
  assert.equal(built.snapshot.appearanceCss.length, 45000);
  assert.equal(snapshotHasEnabledLocalePacks(built.snapshot), true);
});

test("large custom CSS and all eight locale packs stay in the public snapshot", async () => {
  const languages = await loadTsModule("app/lib/languages.ts");
  const catalogs = await loadTsModule("app/lib/translations.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const css = `[data-approvefy-registration-root]{--approvefy-card-radius:18px;}${".merchant-keep{color:#123456;}".repeat(400)}`;
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      appearanceCss: css,
      languages: [...languages.CORE_LANGUAGE_CODES],
      catalogByLang: catalogs.DEFAULT_TRANSLATIONS_BY_LANG,
      catalogEn: catalogs.DEFAULT_TRANSLATIONS_EN,
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  assert.ok(built.snapshot.appearanceCss.includes("--approvefy-card-radius:18px"));
  assert.ok(built.snapshot.appearanceCss.includes(".merchant-keep{color:#123456;}"));
  assert.equal(snapshotHasEnabledLocalePacks(built.snapshot), true);
  for (const lang of languages.CORE_LANGUAGE_CODES) {
    assert.ok(built.snapshot.translations[lang], `missing ${lang} pack`);
  }
  assert.ok(built.bytes <= STOREFRONT_FORM_SNAPSHOT_MAX_CHARS);
});

test("merchant CSS longer than 50,000 characters is kept when the snapshot still fits", async () => {
  const languages = await loadTsModule("app/lib/languages.ts");
  const catalogs = await loadTsModule("app/lib/translations.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const css = `[data-approvefy-registration-root]{--approvefy-card-radius:18px;}${".merchant-keep{color:#123456;}".repeat(1700)}`;
  assert.ok(css.length > 50_000, `expected oversized merchant CSS, got ${css.length}`);
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      appearanceCss: css,
      languages: [...languages.CORE_LANGUAGE_CODES],
      catalogByLang: catalogs.DEFAULT_TRANSLATIONS_BY_LANG,
      catalogEn: catalogs.DEFAULT_TRANSLATIONS_EN,
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  assert.ok(built.snapshot.appearanceCss.includes("--approvefy-card-radius:18px"));
  assert.ok(built.snapshot.appearanceCss.includes(".merchant-keep{color:#123456;}"));
  assert.ok(built.snapshot.appearanceCss.length > 50_000);
  assert.equal(snapshotHasEnabledLocalePacks(built.snapshot), true);
  for (const lang of languages.CORE_LANGUAGE_CODES) {
    assert.ok(built.snapshot.translations[lang], `missing ${lang} pack`);
  }
  assert.ok(built.bytes <= STOREFRONT_FORM_SNAPSHOT_MAX_CHARS);
});

test("snapshots that still exceed the Shopify json limit fail instead of dropping CSS or locales", async () => {
  const languages = await loadTsModule("app/lib/languages.ts");
  const catalogs = await loadTsModule("app/lib/translations.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const fatPack = Object.fromEntries(
    Object.keys(catalogs.DEFAULT_TRANSLATIONS_EN).map((key) => [key, `${key}-${"Q".repeat(480)}`]),
  );
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      appearanceCss: `.keep{content:"${"z".repeat(49000)}"}`,
      languages: [...languages.CORE_LANGUAGE_CODES],
      catalogByLang: catalogs.DEFAULT_TRANSLATIONS_BY_LANG,
      catalogEn: catalogs.DEFAULT_TRANSLATIONS_EN,
      formTranslations: Object.fromEntries(languages.CORE_LANGUAGE_CODES.map((lang) => [lang, fatPack])),
    }),
  );
  if ("error" in built) {
    assert.match(built.error, /Shopify json metafield limit/);
    return;
  }
  assert.ok(built.snapshot.appearanceCss.includes(".keep{content:"));
  for (const lang of languages.CORE_LANGUAGE_CODES) {
    assert.ok(built.snapshot.translations[lang], `missing ${lang} pack`);
  }
});

test("public snapshots minify appearance CSS", () => {
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      appearanceCss: "/* comment */\n.approvefy-registration {   color: #111111;   }\n",
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  assert.equal(built.snapshot.appearanceCss, ".approvefy-registration{color:#111111;}");
});

test("published snapshots missing enabled locale packs are treated as incomplete", () => {
  const built = buildPublicStorefrontFormSnapshot(baseInput({ languages: ["en", "fr"] }));
  assert.ok(!("error" in built), built.error || "build failed");
  assert.equal(snapshotHasEnabledLocalePacks(built.snapshot), true);
  assert.equal(
    snapshotHasEnabledLocalePacks({
      ...built.snapshot,
      translations: { en: built.snapshot.translations.en },
    }),
    false,
  );
  const publisher = read("app/lib/storefront-form-snapshot.server.ts");
  assert.match(publisher, /snapshotHasEnabledLocalePacks/);
  assert.match(publisher, /remoteLocalesComplete/);
});

test("public snapshot excludes secrets and sensitive keys", () => {
  const polluted = buildPublicStorefrontFormSnapshot(
    baseInput({
      fields: [
        {
          type: "email",
          label: "Email",
          enabled: true,
          required: true,
          smtpPassword: "leak",
          accessToken: "shpat_leak",
        },
        ...baseInput().fields,
      ],
      formTranslations: {
        en: {
          submit: "Submit",
          smtpPassword: "should-not-appear",
          api_secret: "no",
        },
      },
      smtpPassword: "super-secret",
      accessToken: "shpat_abc",
      apiSecret: "sekrit",
    }),
  );
  assert.ok(!("error" in polluted));
  const pollutedJson = JSON.stringify(polluted.snapshot);
  assert.equal(pollutedJson.includes("should-not-appear"), false);
  assert.equal(pollutedJson.includes("shpat_leak"), false);
  assert.equal(pollutedJson.includes("super-secret"), false);
  assert.equal(pollutedJson.includes('"smtpPassword"'), false);
  assert.equal(pollutedJson.includes('"accessToken"'), false);
  const secretHits = assertSnapshotHasNoSecrets(polluted.snapshot);
  assert.deepEqual(
    secretHits.filter((h) => !h.toLowerCase().includes("password")),
    [],
    `unexpected secret keys: ${secretHits.join(", ")}`,
  );
});

test("configuration revision is versioned and comparable", () => {
  const revA = buildPublicStorefrontFormSnapshot(baseInput({ revision: "100" }));
  const revB = buildPublicStorefrontFormSnapshot(baseInput({ revision: "200" }));
  assert.equal(revA.snapshot.revision, "100");
  assert.equal(revB.snapshot.revision, "200");
  assert.ok(Number(revB.snapshot.revision) > Number(revA.snapshot.revision));
});

test("appearance mode Theme Inherit and Custom are preserved in snapshot", () => {
  const inherit = buildPublicStorefrontFormSnapshot(
    baseInput({ appearanceMode: "theme_inherit", appearanceCss: "/* inherit */" }),
  );
  assert.equal(inherit.snapshot.appearanceMode, "theme_inherit");
  const custom = buildPublicStorefrontFormSnapshot(baseInput({ appearanceMode: "custom" }));
  assert.equal(custom.snapshot.appearanceMode, "custom");
});

test("Liquid block renders snapshot form and removes normal Loading form spinner", () => {
  const liquidBlock = read("extensions/registration-form/blocks/registration-form.liquid");
  const liquidSnippet = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  const fieldsSnippet = readFormFieldsLiquid(root);
  assert.match(liquidBlock, /approvefy-storefront-form/);
  assert.doesNotMatch(liquidBlock, /Loading form/);
  assert.doesNotMatch(liquidSnippet, /Preparing registration form/);
  assert.match(liquidSnippet, /data-approvefy-liquid-rendered/);
  assert.match(liquidSnippet, /assign form_id_attr = 'custom-registration-form'/);
  assert.match(liquidSnippet, /id="\{\{ form_id_attr \| escape \}\}"/);
  assert.match(liquidSnippet, /field_id_prefix/);
  assert.match(liquidSnippet, /shop\.metafields\.approvefy\.storefront_form/);
  assert.match(liquidSnippet, /\$app:approvefy/);
  assert.match(liquidSnippet, /approvefy-storefront-form-fields/);
  assert.match(fieldsSnippet, /form-fields-grid/);
  assert.match(liquidSnippet, /custom-submit-btn/);
  assert.match(liquidSnippet, /data-approvefy-awaiting-config/);
  assert.match(liquidBlock, /Transparent outer shell/);
});

test("storefront JS enhances Liquid HTML without mandatory config for first paint", () => {
  const jsSrc = read("extensions-src/registration-form/registration-form.js");
  assert.match(jsSrc, /liquidFirstMode/);
  assert.match(jsSrc, /liquidEnhanceOnly/);
  assert.match(jsSrc, /readLiquidStorefrontSnapshot/);
  assert.match(jsSrc, /enableLiquidSubmitWhenReady/);
  assert.match(jsSrc, /Progressive enhancement: never replace Liquid-rendered form HTML/);
  assert.match(jsSrc, /Logged-in customers wait for/);
  // Enhancement must not strip input placeholders from Liquid-rendered fields.
  assert.doesNotMatch(jsSrc, /removeAttribute\(\s*['"]placeholder['"]\s*\)/);
  assert.match(jsSrc, /function resolveTextFieldPlaceholder/);
  assert.match(jsSrc, /function translateFieldPlaceholder/);
});

test("snapshot publish is wired into Form Builder, Settings, and install setup", () => {
  const publisher = read("app/lib/storefront-form-snapshot.server.ts");
  const formBuilder = read("app/routes/app.form-builder.tsx");
  const settings = read("app/routes/app.settings.tsx");
  const install = read("app/lib/app-install.server.ts");
  assert.match(publisher, /STOREFRONT_FORM_SNAPSHOT_NAMESPACE/);
  assert.match(publisher, /storefront_form/);
  assert.match(publisher, /metafieldsSet/);
  assert.match(publisher, /publishStorefrontFormSnapshot/);
  assert.match(publisher, /skipped/);
  assert.match(formBuilder, /publishStorefrontFormSnapshotSafe/);
  assert.match(settings, /publishStorefrontFormSnapshotSafe/);
  assert.match(install, /publishStorefrontFormSnapshotSafe/);
});

test("existing stores auto-reconcile snapshot without Form Builder save (root-cause fix)", () => {
  const publisher = read("app/lib/storefront-form-snapshot.server.ts");
  const appRoute = read("app/routes/app.tsx");
  const apiConfig = read("app/routes/api.config.tsx");
  const install = read("app/lib/app-install.server.ts");
  const liquidSnippet = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );

  // Root cause: installSetupDone early-return skipped snapshot publish for existing shops.
  assert.match(install, /getCache<boolean>\(shopKey\(shopKeyNorm, "installSetupDone"\)\)/);
  // Independent ensure must exist and not depend on that cache alone.
  assert.match(publisher, /ensureStorefrontFormSnapshotPublished/);
  assert.match(publisher, /scheduleStorefrontFormSnapshotEnsure/);
  assert.match(publisher, /storefrontFormSnapshot/);
  assert.match(appRoute, /scheduleStorefrontFormSnapshotEnsure/);
  assert.match(apiConfig, /scheduleStorefrontFormSnapshotEnsure/);

  // Normal-path "Preparing registration form..." must not remain.
  assert.doesNotMatch(liquidSnippet, /Preparing registration form/);
  assert.match(liquidSnippet, /data-approvefy-snapshot-missing/);
  assert.match(liquidSnippet, /temporarily unavailable/);
});

test("JS-first logged-in registration reserves status-card height before hydration", () => {
  const block = read("extensions/registration-form/blocks/registration-form.liquid");
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(block, /\{% if customer %\} data-approvefy-logged-in="1"\{% endif %\}/);
  assert.match(
    css,
    /\[data-approvefy-registration-block\]\[data-approvefy-logged-in="1"\]:has\(\[data-approvefy-snapshot-missing\]\)/,
  );
  assert.match(css, /min-height: 527px;/);
  assert.match(css, /min-height: 761px;/);
  assert.doesNotMatch(
    css,
    /data-approvefy-logged-in="1"\] \[data-approvefy-snapshot-missing\]\) > \.shopify-section:not\(:has\(\[data-approvefy-registration-block\]\)\)/,
  );
  assert.doesNotMatch(
    css,
    /:has\(\[data-approvefy-registration-block\] :is\(\.approvefy-status-panel, \.approvefy-success-screen\)\) > \.shopify-section:not\(:has\(\[data-approvefy-registration-block\]\)\)/,
  );
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.doesNotMatch(js, /prev\.setAttribute\('data-approvefy-hidden-for-success'/);
});

async function loadLiquidEvidence() {
  const evidencePath = path.join(root, "tmp/liquid-form-html-evidence.html");
  const evidenceJsonPath = path.join(root, "tmp/liquid-form-html-evidence.json");
  const publishPath = path.join(root, "tmp/storefront-snapshot-publish-evidence.json");
  if (fs.existsSync(publishPath) && fs.existsSync(evidencePath)) {
    return {
      html: fs.readFileSync(evidencePath, "utf8"),
      publish: JSON.parse(fs.readFileSync(publishPath, "utf8")),
      checks: fs.existsSync(evidenceJsonPath)
        ? JSON.parse(fs.readFileSync(evidenceJsonPath, "utf8")).checks
        : null,
    };
  }

  const translations = await loadTsModule("app/lib/translations.server.ts", {
    keepServerModules: ["translations.server"],
  });
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      formType: "company",
      heading: "B2B Company",
      description: "Please fill out the information below to register your company. Your application will be reviewed by our team.",
      languages: ["en", "fr"],
      catalogEn: translations.DEFAULT_TRANSLATIONS_EN,
      catalogByLang: { fr: translations.DEFAULT_TRANSLATIONS_FR },
      formTranslations: {
        en: translations.DEFAULT_TRANSLATIONS_EN,
        fr: translations.DEFAULT_TRANSLATIONS_FR,
      },
      fields: [
        { type: "company", label: "Company Name", required: true, enabled: true, width: "100", step: 1, sortKey: "a1" },
        { type: "company_id", label: "Company ID", required: false, enabled: true, width: "100", step: 1, sortKey: "a2" },
        { type: "first_name", label: "First Name", required: true, enabled: true, width: "100", step: 1, sortKey: "a3" },
        { type: "email", label: "Email", required: true, enabled: true, width: "100", step: 1, sortKey: "a4" },
        { type: "phone", label: "Phone", required: true, enabled: true, width: "100", step: 1, sortKey: "a5", phoneCountryCode: "US" },
      ],
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  const rendered = await renderLiquidFormEvidence(root, built.snapshot);
  return { html: rendered.html, publish: null, checks: rendered.checks };
}

test("liquid-rendered HTML evidence contains fields and submit without config API", async () => {
  const evidence = await loadLiquidEvidence();
  if (evidence.publish) {
    assert.equal(evidence.publish.shopMetafieldPresent, true);
    assert.equal(evidence.publish.appMetafieldPresent, true);
    assert.ok(evidence.publish.fieldCount >= 5);
  }
  const html = evidence.html;
  assert.match(html, /data-approvefy-liquid-rendered="1"/);
  assert.match(html, /id="custom-registration-form"/);
  assert.match(html, /name="email"/);
  assert.match(html, /name="company"|name="firstName"/);
  assert.match(html, /id="custom-submit-btn"/);
  assert.doesNotMatch(html, /Preparing registration form/i);
  assert.doesNotMatch(html, /Loading form/i);
  assert.doesNotMatch(html, /data-approvefy-awaiting-config/);
});

test("invalid snapshot payloads are rejected by validator", () => {
  assert.equal(isValidPublicStorefrontFormSnapshot(null), false);
  assert.equal(isValidPublicStorefrontFormSnapshot({}), false);
  assert.equal(
    isValidPublicStorefrontFormSnapshot({
      schemaVersion: 1,
      revision: "1",
      formId: "x",
      fields: [],
      appearanceMode: "custom",
      appearanceCss: "",
      languages: [],
      translations: {},
    }),
    false,
  );
});

test("Liquid fields use field-w-* wrappers and default full-width single column CSS", () => {
  const fieldsSnippet = readFormFieldsLiquid(root);
  const cssSrc = read("extensions-src/registration-form/styles/registration-form.css");
  const cssBuilt = read("extensions/registration-form/assets/registration-form.css");
  const twConfig = read("tailwind.storefront.config.cjs");

  assert.match(fieldsSnippet, /assign width_class = 'field-w-100'/);
  assert.match(fieldsSnippet, /field-w-50/);
  assert.match(fieldsSnippet, /field-w-30/);
  assert.match(fieldsSnippet, /class="custom-form-field \{\{ width_class \}\}"/);
  assert.doesNotMatch(fieldsSnippet, /width-100|width-50|width-30/);

  assert.match(cssSrc, /\.form-fields-grid\s*>\s*\.custom-form-field\s*\{[^}]*grid-column:\s*span 12/s);
  assert.match(cssSrc, /\.custom-form-field\.field-w-100\s*\{\s*grid-column:\s*span 12/);
  assert.match(cssSrc, /\.custom-form-field\.field-w-50\s*\{\s*grid-column:\s*span 6/);
  assert.match(cssSrc, /\.custom-form-field\.field-w-30\s*\{\s*grid-column:\s*span 4/);
  assert.match(cssSrc, /@media[^{]*max-width:\s*640px[\s\S]*field-w-30[\s\S]*span 12/);

  assert.match(cssBuilt, /field-w-100/);
  assert.match(cssBuilt, /grid-column:\s*span 12/);
  assert.match(cssBuilt, /\.ap-w-full/);

  assert.match(twConfig, /extensions\/registration-form\/snippets\/\*\*\/\*\.liquid/);
  assert.match(twConfig, /extensions\/registration-form\/blocks\/\*\*\/\*\.liquid/);
});

test("Liquid phone field shell matches native select enhance contract", () => {
  const fieldsSnippet = readFormFieldsLiquid(root);
  const jsSrc = read("extensions-src/registration-form/registration-form.js");

  assert.match(fieldsSnippet, /custom-phone-wrapper/);
  assert.match(fieldsSnippet, /custom-phone-country-face/);
  assert.match(fieldsSnippet, /custom-phone-country-select/);
  assert.match(fieldsSnippet, /data-approvefy-phone-country/);
  assert.match(fieldsSnippet, /data-approvefy-phone-dial/);
  assert.match(fieldsSnippet, /data-approvefy-phone-dial-display/);
  assert.match(fieldsSnippet, /name="phoneCountryIso"/);
  assert.match(fieldsSnippet, /name="phoneCountryCode"/);
  assert.match(fieldsSnippet, /type="tel"/);
  assert.match(fieldsSnippet, /name="phone"/);
  assert.match(fieldsSnippet, /render 'approvefy-phone-country-options'/);
  assert.match(fieldsSnippet, /phone_dial \| strip_html \| strip/);
  assert.doesNotMatch(fieldsSnippet, /custom-phone-country-panel|custom-phone-country-search/);

  assert.match(jsSrc, /function hydrateLiquidPhoneCountrySelects/);
  assert.match(jsSrc, /function buildPhoneNativeSelectHTML/);
  assert.match(jsSrc, /function initPhoneCountrySelects/);
});

test("snapshot headingKey/descriptionKey/submitBuiltin enable locale-consistent Liquid copy", () => {
  const built = buildPublicStorefrontFormSnapshot(
    baseInput({
      headingKey: "create_your_account",
      descriptionKey: "form_description",
      submitBuiltin: true,
      catalogByLang: {
        fr: {
          submit: "Envoyer",
          create_your_account: "Créez votre compte",
          form_description: "Veuillez remplir le formulaire.",
          company: "Nom de l'entreprise",
          first_name: "Prénom",
          email: "E-mail",
          phone: "Numéro de téléphone",
        },
        en: {
          submit: "Submit",
          create_your_account: "Create Your Account",
          form_description: "Please fill out the form.",
          company: "Company Name",
          first_name: "First Name",
          email: "Email",
          phone: "Phone Number",
        },
      },
      catalogEn: {
        submit: "Submit",
        create_your_account: "Create Your Account",
        form_description: "Please fill out the form.",
        company: "Company Name",
        first_name: "First Name",
        email: "Email",
        phone: "Phone Number",
      },
      fields: [
        { type: "company", label: "Company Name", required: true, enabled: true, width: "100" },
        { type: "first_name", label: "First Name", required: true, enabled: true, width: "50" },
        { type: "email", label: "Email", required: true, enabled: true, width: "100" },
        { type: "phone", label: "Phone", required: false, enabled: true, width: "100", phoneCountryCode: "FR" },
      ],
    }),
  );
  assert.ok(!("error" in built), built.error || "build failed");
  assert.equal(built.snapshot.headingKey, "create_your_account");
  assert.equal(built.snapshot.descriptionKey, "form_description");
  assert.equal(built.snapshot.submitBuiltin, true);
  assert.equal(built.snapshot.translations.fr.create_your_account, "Créez votre compte");
  assert.equal(built.snapshot.translations.fr.company, "Nom de l'entreprise");
  assert.equal(built.snapshot.translations.en.company, "Company Name");
  assert.equal(built.snapshot.translations.fr.submit, "Envoyer");

  const liquidSnippet = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  const fieldsSnippet = readFormFieldsLiquid(root);
  assert.match(liquidSnippet, /snap\.headingKey/);
  assert.match(liquidSnippet, /pack\[snap\.headingKey\]/);
  assert.match(liquidSnippet, /snap\.submitBuiltin/);
  assert.match(fieldsSnippet, /pack\[ftype\]/);
  assert.match(fieldsSnippet, /pack\[field\.translationKey\]/);
});

test("Liquid evidence EN/FR translations and layout classes without loader", async () => {
  const evidence = await loadLiquidEvidence();
  const html = evidence.html;
  assert.match(html, /field-w-100/);
  assert.doesNotMatch(html, /class="[^"]*width-100/);
  assert.match(html, /custom-phone-wrapper/);
  assert.match(html, /custom-phone-country-select|data-approvefy-phone-country|data-approvefy-phone-dd-shell|custom-phone-country-trigger/);
  assert.doesNotMatch(html, /Preparing registration form/i);
  assert.doesNotMatch(html, /Loading form/i);
  assert.doesNotMatch(html, /data-approvefy-awaiting-config/);
  // Single outer registration card shell — no nested duplicate card wrapper.
  const cardOpens = (html.match(/id="custom-registration-container"/g) || []).length;
  assert.equal(cardOpens, 1);

  if (evidence.checks) {
    const checks = evidence.checks;
    assert.equal(checks.hasFieldW100, true);
    assert.equal(checks.noWidth100Class, true);
    assert.equal(checks.hasPhoneNativeSelect, true);
    assert.equal(checks.hasPhoneDialCode, true);
    assert.equal(checks.hasNoCustomPhonePanel, true);
    assert.equal(checks.frHasFrenchCompanyLabel, true);
    assert.equal(checks.frHasFrenchSubmit, true);
    assert.equal(checks.frHasFrenchHeading, true);
    assert.equal(checks.frHasFrenchFirstName, true);
    assert.equal(checks.enHasEnglishCompanyLabel, true);
    assert.equal(checks.enHasEnglishHeading, true);
    assert.equal(checks.noPreparingText, true);
    assert.equal(checks.singleCardContainer, true);
    assert.equal(checks.hasCompanyPlaceholder, true);
    assert.equal(checks.hasEmailPlaceholder, true);
    assert.equal(checks.hasPhonePlaceholder, true);
    assert.equal(checks.frHasFrenchCompanyPlaceholder, true);
  }
});

test("Liquid placeholders resolve merchant config, translations, empty lock, and label fallback", () => {
  const fieldsSnippet = readFormFieldsLiquid(root);
  assert.match(fieldsSnippet, /placeholderEmpty/);
  assert.match(fieldsSnippet, /_placeholder/);
  assert.match(fieldsSnippet, /assign placeholder = flabel/);
  assert.match(fieldsSnippet, /placeholder_locked_empty/);

  const withCustom = buildPublicStorefrontFormSnapshot(
    baseInput({
      fields: [
        {
          type: "company",
          label: "Company Name",
          placeholder: "Acme Corp",
          enabled: true,
          required: true,
          width: "100",
        },
        {
          type: "first_name",
          label: "First Name",
          placeholder: "",
          enabled: true,
          required: true,
          width: "50",
        },
        {
          type: "email",
          label: "Email",
          enabled: true,
          required: true,
          width: "100",
        },
      ],
    }),
  );
  assert.ok(!("error" in withCustom), withCustom.error || "build failed");
  const company = withCustom.snapshot.fields.find((f) => f.type === "company");
  const first = withCustom.snapshot.fields.find((f) => f.type === "first_name");
  const email = withCustom.snapshot.fields.find((f) => f.type === "email");
  assert.equal(company?.placeholder, "Acme Corp");
  assert.equal(company?.placeholderEmpty, undefined);
  assert.equal(first?.placeholderEmpty, true);
  assert.equal(first?.placeholder, undefined);
  assert.equal(email?.placeholder, undefined);
  assert.equal(email?.placeholderEmpty, undefined);

  const withPhonePack = buildPublicStorefrontFormSnapshot(
    baseInput({
      fields: [
        {
          type: "phone",
          label: "Phone",
          enabled: true,
          required: false,
          width: "100",
        },
      ],
      catalogEn: {
        submit: "Submit",
        phone_placeholder: "Phone number",
        company_placeholder: "Company Name",
      },
      catalogByLang: {
        fr: {
          submit: "Envoyer",
          phone_placeholder: "Numéro de téléphone",
          company_placeholder: "Nom de l'entreprise",
        },
      },
    }),
  );
  assert.ok(!("error" in withPhonePack), withPhonePack.error || "build failed");
  assert.equal(withPhonePack.snapshot.translations.en.phone_placeholder, "Phone number");
  assert.equal(withPhonePack.snapshot.translations.fr.phone_placeholder, "Numéro de téléphone");
  assert.ok(PUBLIC_STOREFRONT_UI_KEYS.includes("phone_placeholder"));
  assert.ok(PUBLIC_STOREFRONT_UI_KEYS.includes("address_placeholder"));
});

test("appearance CSS and no-duplicate-card Liquid shell stay compatible", () => {
  const liquidSnippet = read(
    "extensions/registration-form/snippets/approvefy-storefront-form.liquid",
  );
  const liquidBlock = read("extensions/registration-form/blocks/registration-form.liquid");
  assert.match(liquidSnippet, /snap\.appearanceCss/);
  assert.match(liquidSnippet, /customer-approval-theme-style/);
  assert.match(liquidSnippet, /data-approvefy-liquid-css/);
  assert.match(liquidSnippet, /assign container_id_attr = 'custom-registration-container'/);
  assert.match(liquidSnippet, /id="\{\{ container_id_attr \| escape \}\}"/);
  assert.match(liquidSnippet, /data-approvefy-registration-root/);
  assert.match(liquidBlock, /Transparent outer shell|approvefy-storefront-form/);
  // Block must not nest a second card around the Liquid form.
  assert.doesNotMatch(liquidBlock, /approvefy-form-card[\s\S]*render 'approvefy-storefront-form'/);
});

test("current installation appearance wins over a newer shared snapshot in both locales", async () => {
  const shared = buildPublicStorefrontFormSnapshot(baseInput({
    revision: "1700000000002",
    cardLayout: "card",
    appearanceMode: "theme_inherit",
    appearanceCss: "[data-approvefy-registration-root] { --approvefy-input-border: #000000; }",
  }));
  const owned = buildPublicStorefrontFormSnapshot(baseInput({
    revision: "1700000000001",
    cardLayout: "borderless",
    appearanceMode: "custom",
    appearanceCss: "[data-approvefy-registration-root] { --approvefy-input-border: #d1d5db; }",
  }));
  assert.ok(!("error" in shared) && !("error" in owned));
  const actual = await renderLiquidFormEvidence(root, shared.snapshot, owned.snapshot);
  for (const html of [actual.html, actual.htmlFr]) {
    assert.match(html, /data-approvefy-card-layout="borderless"/);
    assert.match(html, /data-approvefy-appearance-mode="custom"/);
    assert.match(html, /--approvefy-input-border:\s*#d1d5db/);
    assert.doesNotMatch(html, /--approvefy-input-border:\s*#000000/);
  }
  const fallback = await renderLiquidFormEvidence(root, shared.snapshot);
  assert.match(fallback.html, /data-approvefy-card-layout="card"/);
  assert.match(fallback.html, /--approvefy-input-border:\s*#000000/);
});
