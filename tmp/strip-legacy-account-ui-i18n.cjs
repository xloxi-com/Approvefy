/* eslint-disable no-console */
"use strict";

const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "app", "lib", "settings-ui-i18n.ts");
let src = fs.readFileSync(file, "utf8");

const removeKeys = [
  "redirectSignInLinksLabel",
  "redirectSignInLinksHelp",
  "customerAccountExperienceLabel",
  "customerAccountExperienceHelp",
  "customerAccountExperienceShopifyDefault",
  "customerAccountExperienceAccountMenu",
  "customerAccountExperienceDirectRegistration",
  "customerAccountExperienceActivationNote",
  "customerAccountNativeFallbackHeading",
  "customerAccountHeaderRegisterHint",
  "accountIconRedirectAppEmbedWarning",
  "accountIconShopifyAccountLimitation",
  "nativeAccountMenuDisableLeavesLinksNote",
];

for (const key of removeKeys) {
  src = src.replace(new RegExp(`\\s*${key}: string;\\n`, "g"), "\n");
  src = src.replace(
    new RegExp(
      `\\s*${key}:\\s*(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')(?:\\s*\\+\\s*\\n\\s*(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'))*\\s*,\\n`,
      "g",
    ),
    "\n",
  );
}

function replaceFirstProp(key, value) {
  const re = new RegExp(`${key}:\\s*(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')`);
  if (!re.test(src)) throw new Error(`missing ${key}`);
  src = src.replace(re, `${key}: ${JSON.stringify(value)}`);
}

// EN block is first occurrence of these keys.
replaceFirstProp(
  "customerAccountSectionHelp",
  "Add a Register link to Shopify’s customer account menu. Keep Shopify’s native account popup and OTP. Optional Header Register app block remains available.",
);
replaceFirstProp(
  "nativeAccountMenuHelp",
  "Select the Online Store menu used by Shopify’s account component (usually customer-account-main-menu), then add or remove your registration page link.",
);
replaceFirstProp(
  "nativeAccountMenuRemoveConfirmBody",
  "Approvefy will remove only menu items that point to your registration page. Orders, Profile, and all other links stay.",
);

fs.writeFileSync(file, src);
console.log({
  stillHasExperienceLabel: src.includes("customerAccountExperienceLabel"),
  stillHasDisableNote: src.includes("nativeAccountMenuDisableLeavesLinksNote"),
  hasDestinationWarning: src.includes("accountIconRedirectDestinationWarning"),
});
