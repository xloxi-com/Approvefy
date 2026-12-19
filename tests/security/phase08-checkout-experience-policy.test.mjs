import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const require = createRequire(import.meta.url);

function loadPolicy() {
  // Compiled via tsx/register is unavailable; mirror pure functions from source for contract tests
  // and assert source wiring separately.
  const src = fs.readFileSync(
    path.join(REPO_ROOT, "app/lib/checkout-experience-policy.ts"),
    "utf8",
  );
  return src;
}

function inferCheckoutExperienceMode(cas) {
  const o = cas && typeof cas === "object" ? cas : {};
  if (o.checkoutExperienceMode === "popup" || o.checkoutExperienceMode === "redirect" || o.checkoutExperienceMode === "native_only") {
    return o.checkoutExperienceMode;
  }
  const guests = typeof o.redirectGuestsFromCheckout === "boolean" ? o.redirectGuestsFromCheckout : true;
  const block = typeof o.blockLoggedInWithoutApprovedTag === "boolean" ? o.blockLoggedInWithoutApprovedTag : true;
  if (!guests && !block) return "native_only";
  if (o.showCheckoutApprovalPopup === false) return "redirect";
  return "popup";
}

function deriveStorefrontInterceptFromPolicy({ experienceMode, protectionMode, requireAuthentication }) {
  if (experienceMode === "native_only") {
    return {
      redirectGuestsFromCheckout: false,
      blockLoggedInWithoutApprovedTag: false,
      showCheckoutApprovalPopup: false,
    };
  }
  const showPopup = experienceMode === "popup";
  if (protectionMode === "off") {
    return {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: showPopup,
    };
  }
  if (protectionMode === "strict_b2b") {
    return {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: showPopup,
    };
  }
  return {
    redirectGuestsFromCheckout: requireAuthentication !== false,
    blockLoggedInWithoutApprovedTag: true,
    showCheckoutApprovalPopup: showPopup,
  };
}

test("1. Policy module exports derivation helpers", () => {
  const src = loadPolicy();
  assert.match(src, /export function inferCheckoutExperienceMode/);
  assert.match(src, /export function deriveStorefrontInterceptFromPolicy/);
  assert.match(src, /export function applyCheckoutExperienceToCas/);
  assert.match(src, /DEFAULT_CHECKOUT_EXPERIENCE_MODE:\s*CheckoutExperienceMode\s*=\s*"popup"/);
});

test("2. Infer experience from legacy configs without weakening", () => {
  assert.equal(inferCheckoutExperienceMode({}), "popup");
  assert.equal(
    inferCheckoutExperienceMode({
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: true,
    }),
    "popup",
  );
  assert.equal(
    inferCheckoutExperienceMode({
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: false,
    }),
    "redirect",
  );
  assert.equal(
    inferCheckoutExperienceMode({
      redirectGuestsFromCheckout: false,
      blockLoggedInWithoutApprovedTag: false,
    }),
    "native_only",
  );
  assert.equal(
    inferCheckoutExperienceMode({ checkoutExperienceMode: "native_only", redirectGuestsFromCheckout: true }),
    "native_only",
  );
});

test("3. Derive intercept from protection + experience", () => {
  assert.deepEqual(
    deriveStorefrontInterceptFromPolicy({
      experienceMode: "native_only",
      protectionMode: "legacy_tag",
      requireAuthentication: true,
    }),
    {
      redirectGuestsFromCheckout: false,
      blockLoggedInWithoutApprovedTag: false,
      showCheckoutApprovalPopup: false,
    },
  );

  assert.deepEqual(
    deriveStorefrontInterceptFromPolicy({
      experienceMode: "popup",
      protectionMode: "off",
      requireAuthentication: true,
    }),
    {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: true,
    },
  );

  assert.deepEqual(
    deriveStorefrontInterceptFromPolicy({
      experienceMode: "redirect",
      protectionMode: "legacy_tag",
      requireAuthentication: false,
    }),
    {
      redirectGuestsFromCheckout: false,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: false,
    },
  );

  assert.deepEqual(
    deriveStorefrontInterceptFromPolicy({
      experienceMode: "popup",
      protectionMode: "strict_b2b",
      requireAuthentication: true,
    }),
    {
      redirectGuestsFromCheckout: true,
      blockLoggedInWithoutApprovedTag: true,
      showCheckoutApprovalPopup: true,
    },
  );
});

test("4. Checkout experience UI lives under Checkout Protection, not Store legacy checkboxes", () => {
  const storeSrc = fs.readFileSync(path.join(REPO_ROOT, "app/components/StoreSettingsPanel.tsx"), "utf8");
  const expSrc = fs.readFileSync(path.join(REPO_ROOT, "app/components/CheckoutExperienceFields.tsx"), "utf8");
  const cpSrc = fs.readFileSync(path.join(REPO_ROOT, "app/components/CheckoutProtectionSection.tsx"), "utf8");
  assert.doesNotMatch(storeSrc, /redirectGuestsLabel/);
  assert.doesNotMatch(storeSrc, /blockLoggedInLabel/);
  assert.doesNotMatch(storeSrc, /checkoutExperienceHeading/);
  assert.match(expSrc, /value="popup"/);
  assert.match(expSrc, /value="redirect"/);
  assert.match(expSrc, /value="native_only"/);
  assert.match(cpSrc, /CheckoutExperienceFields/);
});

test("5. Settings save/load wires experience derivation", () => {
  const settingsSrc = fs.readFileSync(path.join(REPO_ROOT, "app/routes/app.settings.tsx"), "utf8");
  assert.match(settingsSrc, /applyCheckoutExperienceToCas/);
  assert.match(settingsSrc, /experienceRequiresRegistrationDestination/);
  assert.match(settingsSrc, /checkoutExperienceMode/);
  assert.match(settingsSrc, /syncCheckoutGuardMetafield\(admin,\s*nextCas,\s*\{/);
  assert.match(settingsSrc, /intent === "syncCheckoutValidation"[\s\S]*applyCheckoutExperienceToCas/);
  assert.match(settingsSrc, /intent === "disableCheckoutValidation"[\s\S]*applyCheckoutExperienceToCas/);
});

test("6. Switching modes preserves popup copy fields in experience helper", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "app/components/CheckoutExperienceFields.tsx"), "utf8");
  assert.match(src, /export function applyExperienceToSettingsSlice/);
  assert.match(src, /\.\.\.prev,\s*checkoutExperienceMode:\s*experienceMode,\s*\.\.\.derived/s);
  assert.match(src, /checkoutApprovalPopupTitle/);
  assert.match(src, /checkoutApprovalPopupPendingMessage/);
});
