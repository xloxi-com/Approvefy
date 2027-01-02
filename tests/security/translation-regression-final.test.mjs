/**
 * Behavioral regressions for the remaining translation review findings.
 * Production modules are loaded and executed; source checks are not the contract.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Liquid } from "liquidjs";
import { loadTsModule, extractFunctions } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const admin = await loadTsModule("app/lib/translation-admin.ts");
const resolver = await loadTsModule("app/lib/translation-resolver.ts");
const options = await loadTsModule("app/lib/translation-option-identity.ts");
const lock = await loadTsModule("app/lib/settings-optimistic-lock.ts");
const snapshot = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const planPacks = await loadTsModule("app/lib/plan-language-limits.server.ts", {
  keepServerModules: ["plan-language-limits.server"],
});
const copy = await loadTsModule("app/lib/storefront-form-copy.server.ts", {
  keepServerModules: ["storefront-form-copy.server", "translations.server"],
});
const catalogs = await loadTsModule("app/lib/translations.server.ts", {
  keepServerModules: ["translations.server"],
});

const catalogEn = catalogs.DEFAULT_TRANSLATIONS_EN;
const catalogByLang = catalogs.DEFAULT_TRANSLATIONS_BY_LANG;

test("legacy shared _sources save keeps another language outdated", () => {
  const packs = {
    _sources: { submit: "Submit" },
    fr: { submit: "Soumettre" },
    de: { submit: "Absenden" },
  };
  assert.equal(
    admin.isTranslationOutdated({
      key: "submit",
      lang: "de",
      sourceText: "Register",
      formTranslations: packs,
    }),
    true,
  );

  const afterFrSave = admin.applyTranslationReviewOnSave({
    formTranslations: packs,
    langs: ["en", "fr", "de"],
    selectedLang: "fr",
    currentSources: { submit: "Register" },
  });

  assert.equal(afterFrSave._sources.submit, "Register");
  assert.equal(afterFrSave._review["fr::submit"], "Register");
  assert.equal(afterFrSave._review["de::submit"], "Submit");
  assert.equal(
    admin.isTranslationOutdated({
      key: "submit",
      lang: "fr",
      sourceText: "Register",
      formTranslations: afterFrSave,
    }),
    false,
  );
  assert.equal(
    admin.isTranslationOutdated({
      key: "submit",
      lang: "de",
      sourceText: "Register",
      formTranslations: afterFrSave,
    }),
    true,
  );
});

test("non-English default stores discover source catalog copy", async () => {
  const discovery = await loadTsModule("app/lib/translation-content-discovery.server.ts", {
    keepServerModules: ["translation-content-discovery.server", "translations.server"],
    stubs: {
      "db.server": `
        const prisma = {
          appSettings: {
            findUnique: async () => ({ defaultLanguage: "fr" }),
          },
          formConfig: {
            findMany: async () => ([{
              id: "formfr",
              name: "Main",
              fields: [],
              enabled: true,
              isDefault: true,
              storefrontHeading: null,
              storefrontDescription: null,
              storefrontSubmitButtonText: null,
              formType: "wholesale",
            }]),
          },
        };
        export default prisma;
      `,
    },
  });
  const discovered = await discovery.discoverShopTranslationContent("shop.myshopify.com");
  assert.equal(discovered.sourceDefaultsEn.f_formfr_submit, catalogByLang.fr.submit);
  assert.notEqual(discovered.sourceDefaultsEn.f_formfr_submit, catalogEn.submit);
  const heading = discovered.entries.find((entry) => String(entry.key).endsWith("_create_your_account"));
  assert.equal(heading?.sourceText, catalogByLang.fr.create_your_account);
});

test("plan-filtered packs stay filtered when form-scoped overlays are applied", () => {
  const stored = {
    en: { first_name: "First Name" },
    fr: { first_name: "Prénom" },
    "pt-br": {
      first_name: "Nome premium",
      [resolverCanonicalScoped("formA", "first_name")]: "Nome do formulario",
    },
  };
  const unrestricted = resolver.resolveLanguagePack({
    formTranslations: stored,
    lang: "pt-br",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
    formId: "formA",
  });
  assert.equal(unrestricted.first_name, "Nome do formulario");

  const filtered = planPacks.effectiveStorefrontTranslationPacks("standard", stored);
  assert.equal(filtered["pt-br"], undefined);
  const resolved = resolver.resolveLanguagePack({
    formTranslations: filtered,
    lang: "pt-br",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
    formId: "formA",
  });
  assert.notEqual(resolved.first_name, "Nome do formulario");
  assert.notEqual(resolved.first_name, "Nome premium");
});

function resolverCanonicalScoped(formId, identity) {
  const fid = String(formId || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
  return `f_${fid}_${identity}`;
}

test("custom heading translations win in snapshot, Liquid first paint, and JS hydration", async () => {
  const formId = "vipform";
  const scopedHeading = resolverCanonicalScoped(formId, "create_your_account");
  const scopedDesc = resolverCanonicalScoped(formId, "form_description");
  const scopedSubmit = resolverCanonicalScoped(formId, "submit");
  const packs = {
    fr: {
      [scopedHeading]: "Membres VIP",
      [scopedDesc]: "Acces reserve",
      [scopedSubmit]: "Rejoindre",
    },
  };
  const built = snapshot.buildPublicStorefrontFormSnapshot({
    revision: "r1",
    formId,
    formType: "wholesale",
    heading: "VIP Members",
    description: "Invite only",
    submitButtonText: "Join now",
    headingKey: null,
    descriptionKey: null,
    submitBuiltin: false,
    fields: [{ type: "email", label: "Email", required: true, enabled: true, translationKey: "email" }],
    appearanceMode: "custom",
    appearanceCss: "",
    defaultLanguage: "en",
    languages: ["en", "fr"],
    formTranslations: packs,
    catalogByLang,
    catalogEn,
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs: true,
  });
  assert.equal("error" in built, false);
  const pack = built.snapshot.translations.fr;
  assert.equal(pack.storefront_heading, "Membres VIP");
  assert.equal(pack.storefront_description, "Acces reserve");
  assert.equal(pack.storefront_submit, "Rejoindre");

  const liquid = new Liquid();
  const rendered = await liquid.parseAndRender(
    `{% assign heading_text = snap.heading %}
     {% assign description_text = snap.description %}
     {% assign submit_text = snap.submitButtonText %}
     {% if pack.storefront_heading != nil %}
       {% assign heading_text = pack.storefront_heading %}
     {% elsif snap.headingKey != blank and pack[snap.headingKey] != blank %}
       {% assign heading_text = pack[snap.headingKey] %}
     {% endif %}
     {% if pack.storefront_description != nil %}
       {% assign description_text = pack.storefront_description %}
     {% elsif snap.descriptionKey != blank and pack[snap.descriptionKey] != blank %}
       {% assign description_text = pack[snap.descriptionKey] %}
     {% endif %}
     {% if pack.storefront_submit != nil %}
       {% assign submit_text = pack.storefront_submit %}
     {% elsif snap.submitBuiltin == true or snap.submitBuiltin == 'true' %}
       {% assign submit_text = pack.submit %}
     {% endif %}
     {{ heading_text }}|{{ description_text }}|{{ submit_text }}`,
    { snap: built.snapshot, pack },
  );
  assert.equal(rendered.trim(), "Membres VIP|Acces reserve|Rejoindre");

  const helpers = extractFunctions("extensions-src/registration-form/registration-form.js", [
    "chromeOverrideFromPack",
  ]);
  const chromeOverrideFromPack = new Function(`${helpers}; return chromeOverrideFromPack;`)();
  const headingFromApi =
    chromeOverrideFromPack(pack, "storefront_heading") !== null
      ? chromeOverrideFromPack(pack, "storefront_heading")
      : built.snapshot.heading;
  const submitFromApi =
    chromeOverrideFromPack(pack, "storefront_submit") !== null
      ? chromeOverrideFromPack(pack, "storefront_submit")
      : built.snapshot.submitButtonText;
  assert.equal(headingFromApi, "Membres VIP");
  assert.equal(submitFromApi, "Rejoindre");

  const apiHeading = copy.resolveLocalizedStorefrontHeading(
    "wholesale",
    "VIP Members",
    pack,
    packs,
    formId,
    "fr",
  );
  assert.equal(apiHeading, "Membres VIP");
});

test("blank overrides stay empty in editor status, reset, and storefront resolve", () => {
  const packs = { fr: { submit: "" } };
  const resolved = resolver.resolveLanguagePack({
    formTranslations: packs,
    lang: "fr",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
  });
  assert.equal(resolved.submit, "");
  assert.equal(
    admin.classifyTranslationKey({
      key: "submit",
      lang: "fr",
      sourceLang: "en",
      merchantPack: packs.fr,
      inheritedValue: catalogByLang.fr.submit,
      sourceText: catalogEn.submit,
    }),
    "intentionally_empty",
  );

  const reset = admin.mergeResetDraftIntoPack(packs.fr, { submit: "" });
  assert.equal(Object.prototype.hasOwnProperty.call(reset, "submit"), false);
  const afterReset = resolver.resolveLanguagePack({
    formTranslations: { fr: reset },
    lang: "fr",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
  });
  assert.equal(afterReset.submit, catalogByLang.fr.submit);

  const built = snapshot.buildPublicStorefrontFormSnapshot({
    revision: "r2",
    formId: "blankform",
    formType: "wholesale",
    heading: "",
    description: "",
    submitButtonText: "Submit",
    headingKey: "create_your_account",
    descriptionKey: "form_description",
    submitBuiltin: true,
    fields: [{ type: "email", label: "Email", required: true, enabled: true, translationKey: "email" }],
    appearanceMode: "custom",
    appearanceCss: "",
    defaultLanguage: "en",
    languages: ["fr"],
    formTranslations: packs,
    catalogByLang,
    catalogEn,
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs: true,
  });
  assert.equal("error" in built, false);
  assert.equal(built.snapshot.translations.fr.submit, "");
});

test("concurrent Settings writes reject the stale revision", () => {
  const stored = {
    updatedAt: new Date("2026-12-01T10:00:00.000Z"),
    defaultLanguage: "en",
    languageOptions: [{ code: "en", name: "English" }],
    customerApprovalSettings: { successMessage: "Thanks", approvalMode: "manual" },
  };
  const firstStore = lock.settingsSectionRevision("store", stored);
  const firstLanguage = lock.settingsSectionRevision("language", stored);
  stored.updatedAt = new Date("2026-12-01T10:00:01.000Z");
  assert.equal(lock.isStaleSettingsRevision(stored.updatedAt, "2026-12-01T10:00:00.000Z"), true);
  assert.equal(lock.settingsSectionRevision("store", stored), firstStore);
  assert.equal(lock.settingsSectionRevision("language", stored), firstLanguage);

  stored.customerApprovalSettings = { successMessage: "Updated", approvalMode: "manual" };
  assert.equal(
    lock.isStaleSettingsSectionRevision(lock.settingsSectionRevision("store", stored), firstStore),
    true,
  );
  assert.equal(lock.optimisticLockHeld(0), false);
  assert.equal(lock.optimisticLockHeld(1), true);

  const settings = read("app/routes/app.settings.tsx");
  const saveTranslations = settings.slice(
    settings.indexOf('intent === "saveTranslations"'),
    settings.indexOf('intent !== "save"'),
  );
  const generalSave = settings.slice(settings.indexOf('let existingRow = await prisma.appSettings.findUnique'));
  assert.match(saveTranslations, /updateMany/);
  assert.match(generalSave, /updateMany/);
  assert.match(generalSave, /staleDirtySettingsSections/);
  assert.match(generalSave, /settingsSectionRevisions/);
  assert.doesNotMatch(generalSave, /isStaleSettingsRevision\(existingRow\?\.updatedAt/);
  assert.match(read("app/routes/app.settings.tsx"), /settingsUpdatedAt/);
  assert.match(saveTranslations, /translationsRevision/);
  assert.match(saveTranslations, /isStaleTranslationRevision/);
});

test("translation saves keep unsaved edits, sync the new revision, and skip duplicate submits", () => {
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /if \(isSaving\) return;/);
  assert.match(settings, /if \(translationsRevision\) formData.set\("translationsRevision", translationsRevision\);/);
  assert.match(settings, /if \(data.translationsRevision\) setTranslationsRevision\(data.translationsRevision\);/);
  assert.match(settings, /if \(payload.formTranslations && !hasUnsavedChangesRef.current\)/);
  assert.match(settings, /if \(payload.translationsRevision && !hasUnsavedChangesRef.current\)/);
  assert.match(settings, /if \(hasUnsavedChangesRef.current\) return;/);
  assert.match(
    settings,
    /error: "Translations were updated in another session. Reload Settings and save again."/,
  );
});

test("translation revision ignores unrelated settings timestamps and empty core packs", () => {
  const first = lock.sanitizeStoredFormTranslations({ fr: { submit: "Envoyer" } });
  const same = lock.sanitizeStoredFormTranslations({
    en: {},
    fr: { submit: "Envoyer" },
    de: {},
  });
  const changed = lock.sanitizeStoredFormTranslations({ fr: { submit: "Soumettre" } });
  const revision = lock.translationDocumentRevision(first);
  assert.equal(lock.translationDocumentRevision(same), revision);
  assert.equal(lock.isStaleTranslationRevision(same, revision), false);
  assert.equal(lock.isStaleTranslationRevision(changed, revision), true);
  assert.equal(lock.isStaleTranslationRevision(changed, ""), false);
});

test("deleting and replacing an option mints a new identity", () => {
  const original = [
    { id: "keepid0001", label: "Alpha" },
    { id: "oldid00002", label: "Beta" },
  ];
  const renamed = options.updateOptionText(original, "oldid00002", "Navy");
  assert.equal(renamed.find((option) => option.text === "Navy")?.id, "oldid00002");

  const withoutBeta = options.removeOptionById(original, "oldid00002");
  const replaced = options.addFormOption(withoutBeta, "Gamma");
  const gamma = replaced.find((option) => option.text === "Gamma");
  assert.ok(gamma);
  assert.notEqual(gamma.id, "oldid00002");
  assert.equal(replaced.some((option) => option.id === "keepid0001"), true);

  const textSync = options.syncOptionsFromText(original, "Alpha\nGamma", (raw) =>
    raw.split("\n").map((line) => line.trim()).filter(Boolean),
  );
  assert.equal(textSync[0].id, "keepid0001");
  assert.notEqual(textSync[1].id, "oldid00002");
});

test("intentional empty English translations survive load, save, reset, and storefront render", () => {
  const scoped = "f_emptyen_submit";
  const stored = {
    en: {
      submit: "",
      first_name: "Given name",
      [scoped]: "",
    },
    fr: { submit: "" },
  };

  const loaded = resolver.repairEnglishPackInMemory(stored, {
    defaultLanguage: "en",
    catalogEn,
  });
  assert.equal(loaded.changed, false);
  assert.equal(loaded.formTranslations.en.submit, "");
  assert.equal(loaded.formTranslations.en[scoped], "");
  assert.equal(loaded.formTranslations.en.first_name, "Given name");

  const hydrated = admin.hydrateMerchantTranslationState(loaded.formTranslations, ["en", "fr"]);
  assert.equal(hydrated.en.submit, "");
  assert.equal(hydrated.en[scoped], "");
  assert.equal(
    admin.classifyTranslationKey({
      key: "submit",
      lang: "en",
      sourceLang: "en",
      merchantPack: hydrated.en,
      inheritedValue: catalogEn.submit,
      sourceText: catalogEn.submit,
    }),
    "intentionally_empty",
  );

  const saved = admin.sanitizeMerchantTranslationPacks(
    admin.mergeTranslationDocuments(stored, hydrated),
  );
  assert.equal(saved.en.submit, "");
  assert.equal(saved.en[scoped], "");
  assert.equal(saved.en.first_name, "Given name");

  const afterSaveLoad = resolver.repairEnglishPackInMemory(saved, {
    defaultLanguage: "en",
    catalogEn,
  });
  const resolvedEn = resolver.resolveLanguagePack({
    formTranslations: afterSaveLoad.formTranslations,
    lang: "en",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
    formId: "emptyen",
  });
  assert.equal(resolvedEn.submit, "");
  assert.notEqual(resolvedEn.first_name, catalogEn.first_name);
  assert.equal(resolvedEn.first_name, "Given name");

  const built = snapshot.buildPublicStorefrontFormSnapshot({
    revision: "r-empty-en",
    formId: "emptyen",
    formType: "wholesale",
    heading: "Join",
    description: "Desc",
    submitButtonText: "Submit",
    headingKey: "create_your_account",
    descriptionKey: "form_description",
    submitBuiltin: true,
    fields: [{ type: "email", label: "Email", required: true, enabled: true, translationKey: "email" }],
    appearanceMode: "custom",
    appearanceCss: "",
    defaultLanguage: "en",
    languages: ["en"],
    formTranslations: afterSaveLoad.formTranslations,
    catalogByLang,
    catalogEn,
    messages: { pendingTitle: "", pendingMessage: "", successMessage: "" },
    showAuthTabs: true,
  });
  assert.equal("error" in built, false);
  assert.equal(built.snapshot.translations.en.submit, "");
  assert.equal(built.snapshot.translations.en.storefront_submit, "");

  const resetPack = admin.mergeResetDraftIntoPack(hydrated.en, { submit: "" });
  assert.equal(Object.prototype.hasOwnProperty.call(resetPack, "submit"), false);
  assert.equal(resetPack[scoped], "");
  const afterReset = resolver.resolveLanguagePack({
    formTranslations: { en: resetPack },
    lang: "en",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
    formId: "emptyen",
  });
  assert.equal(afterReset.submit, "");
  const afterFormReset = resolver.resolveLanguagePack({
    formTranslations: {
      en: admin.mergeResetDraftIntoPack(resetPack, { [scoped]: "" }),
    },
    lang: "en",
    sourceLang: "en",
    catalogEn,
    catalogByLang,
    formId: "emptyen",
  });
  assert.equal(afterFormReset.submit, catalogEn.submit);
});
