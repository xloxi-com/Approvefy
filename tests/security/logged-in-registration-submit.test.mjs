/**
 * Targeted logged-in B2B registration submission checks.
 * Source + translation invariants only — no live store mutations.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

const persistIds = await loadTsModule("app/lib/b2b-persistence.server.ts", {
  keepServerModules: ["b2b-persistence.server"],
});
const translations = await loadTsModule("app/lib/translations.server.ts");

describe("Logged-in B2B registration submission", () => {
  test("eligible logged-in submit reuses signed Shopify identity and writes that customer GID", () => {
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /proxyUrl\.searchParams\.get\("logged_in_customer_id"\)/);
    assert.match(register, /verifyShopifyCustomerOwnsEmail\(admin, loggedInIdStr, email\)/);
    assert.match(register, /const ownerForWrite = verifiedShopifyOwnerGid;/);
    assert.match(register, /customerId: ownerForWrite \|\| undefined/);
    assert.match(register, /owningCustomerGid: verifiedShopifyOwnerGid/);
    assert.equal(register.includes('formData.get("loggedInShopifyCustomerId")'), false);
  });

  test("existing customer identity reuse treats numeric IDs and GIDs as the same owner", () => {
    assert.equal(
      persistIds.shopifyCustomerIdsMatch("10232605343791", "gid://shopify/Customer/10232605343791"),
      true,
    );
    assert.equal(
      persistIds.shopifyCustomerIdsMatch(
        "gid://shopify/Customer/10232605343791",
        "gid://shopify/Customer/9677337559087",
      ),
      false,
    );

    const phoneCheck = read("app/models/approval.server.ts");
    assert.match(phoneCheck, /shopifyCustomerIdsMatch\(e\.node\.id, owning\)/);
    assert.match(phoneCheck, /shopifyCustomerIdsMatch\(cid, owning\)/);

    const checkPhone = read("app/routes/api.check-phone.tsx");
    assert.match(checkPhone, /logged_in_customer_id/);
    assert.match(checkPhone, /owningCustomerGid/);
    assert.equal(checkPhone.includes("customerShopifyId"), false);
  });

  test("duplicate submission prevention still blocks another customer's phone", () => {
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /error: "phone_already_registered"/);
    assert.equal(register.includes("Unable to save your application. Please contact the store for help."), false);

    const persist = read("app/lib/registration-quota-concurrency.server.ts");
    assert.match(persist, /reason: "duplicate_phone"/);
    assert.match(persist, /errorCode: "phone_already_registered"/);
    assert.match(persist, /shopifyCustomerIdsMatch\(cid, input\.ownerForWrite\)/);
    assert.match(persist, /afy-reg-persist:v1/);
  });

  test("registration persistence failure returns a safe generic key, never internals", () => {
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /atomicPersist\.reason === "duplicate_phone"/);
    assert.match(register, /error: "registration_save_failed"/);
    assert.equal(register.includes("atomicPersist.error ||"), false);
    assert.equal(register.includes("Failed to save registration"), false);

    const persist = read("app/lib/registration-quota-concurrency.server.ts");
    assert.match(persist, /Failed to save registration\. Please try again\./);
    assert.match(persist, /sanitizeErrorForLog\(err\)/);
  });

  test("French error localization uses the active storefront language", () => {
    const fr = translations.DEFAULT_TRANSLATIONS_FR;
    const en = translations.DEFAULT_TRANSLATIONS_EN;
    assert.equal(
      fr.registration_save_failed,
      "Impossible d’enregistrer votre demande. Veuillez contacter la boutique pour obtenir de l’aide.",
    );
    assert.equal(
      en.registration_save_failed,
      "Unable to save your application. Please contact the store for help.",
    );
    assert.equal(
      fr.phone_already_registered,
      "Ce numéro de téléphone est déjà enregistré. Veuillez en utiliser un autre.",
    );
    for (const pack of [
      translations.DEFAULT_TRANSLATIONS_DE,
      translations.DEFAULT_TRANSLATIONS_ES,
      translations.DEFAULT_TRANSLATIONS_IT,
      translations.DEFAULT_TRANSLATIONS_NL,
      translations.DEFAULT_TRANSLATIONS_PL,
      translations.DEFAULT_TRANSLATIONS_PT,
    ]) {
      assert.equal(typeof pack.registration_save_failed, "string");
      assert.notEqual(pack.registration_save_failed, en.registration_save_failed);
    }

    const form = read("extensions-src/registration-form/registration-form.js");
    const i18n = read("extensions-src/registration-form/registration-form-i18n.js");
    assert.match(form, /registrationSaveFailed: 'registration_save_failed'/);
    assert.match(i18n, /Impossible d\\u2019enregistrer votre demande/);
    assert.match(form, /uiKey = 'registrationSaveFailed'/);
  });

  test("successful persist keeps pending status for the post-submission review path", () => {
    const persist = read("app/lib/registration-quota-concurrency.server.ts");
    assert.match(persist, /status: "pending"/);
    const register = read("app/routes/api.register.tsx");
    assert.match(register, /success: true/);
    assert.match(register, /approved: wasAutoApproved/);
    assert.match(register, /approvalMode: wasAutoApproved \? "auto" : "manual"/);
  });
});
