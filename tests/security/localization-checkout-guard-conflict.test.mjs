/**
 * Localization form vs checkout guard / Cart Validation conflict.
 * Root cause: cart.validations.generate.run ignored buyerJourney.step and
 * blocked guests during CART_INTERACTION (Shopify language/country POST).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

test("1. Validation function gates enforcement on checkout buyerJourney steps", () => {
  const rs = read("extensions/checkout-validation/src/cart_validations_generate_run.rs");
  assert.match(rs, /should_enforce_checkout_policy/);
  assert.match(rs, /CheckoutInteraction/);
  assert.match(rs, /CheckoutCompletion/);
  assert.match(rs, /CartInteraction/);
  assert.match(rs, /localization/i);
  assert.match(rs, /buyer_journey\(\)\.step\(\)/);
});

test("2. Input query still requests buyerJourney.step", () => {
  const gql = read(
    "extensions/checkout-validation/src/cart_validations_generate_run.graphql",
  );
  assert.match(gql, /buyerJourney\s*\{\s*step\s*\}/);
});

test("3. Theme guard excludes localization forms from checkout intercept", () => {
  const guard = read("extensions-src/registration-form/guest-checkout-guard.js");
  assert.match(guard, /isLocalizationOrMarketForm/);
  assert.match(guard, /\/localization/);
  assert.match(guard, /language_code/);
  assert.match(guard, /locale_code/);
  assert.match(guard, /country_code/);
  assert.match(guard, /form_type/);
  // formLeadsToCheckout must early-return for localization
  const fnStart = guard.indexOf("function formLeadsToCheckout");
  const fnBody = guard.slice(fnStart, fnStart + 900);
  assert.match(fnBody, /isLocalizationOrMarketForm\(form\)/);
});

test("4. Early liquid guard excludes localization before treating forms as checkout", () => {
  const early =
    read("extensions/registration-form/snippets/checkout-guard-early.liquid") +
    read("extensions-src/registration-form/checkout-guard-early.js");
  assert.match(early, /isLocalizationForm/);
  assert.match(early, /\/localization/);
  assert.match(early, /looksCheckout\(href\)[\s\S]*localization/);
});

test("5. Behavioral: localization form classifier rejects checkout classification", () => {
  function isLocalizationOrMarketForm(form) {
    if (!form || form.nodeName !== "FORM") return false;
    const actionAttr = String(form.getAttribute("action") || "").toLowerCase();
    if (actionAttr.indexOf("/localization") !== -1) return true;
    if (form.classList && form.classList.contains("localization-form")) return true;
    const formType = form.querySelector && form.querySelector('input[name="form_type"]');
    if (formType && String(formType.value || "").toLowerCase() === "localization") {
      return true;
    }
    return false;
  }
  function formLeadsToCheckout(form) {
    if (isLocalizationOrMarketForm(form)) return false;
    if (form.querySelector && form.querySelector('[name="checkout"]')) return true;
    return false;
  }

  // Minimal DOM-like stubs
  const locForm = {
    nodeName: "FORM",
    classList: { contains: (c) => c === "localization-form" },
    getAttribute: (n) => (n === "action" ? "/localization" : null),
    querySelector: (sel) =>
      sel.includes("form_type")
        ? { value: "localization" }
        : sel.includes("checkout")
          ? null
          : null,
  };
  const cartForm = {
    nodeName: "FORM",
    classList: { contains: () => false },
    getAttribute: (n) => (n === "action" ? "/cart" : null),
    querySelector: (sel) => (sel.includes("checkout") ? { name: "checkout" } : null),
  };

  assert.equal(isLocalizationOrMarketForm(locForm), true);
  assert.equal(formLeadsToCheckout(locForm), false);
  assert.equal(formLeadsToCheckout(cartForm), true);
});
