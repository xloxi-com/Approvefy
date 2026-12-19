/* eslint-disable no-console */
"use strict";

const fs = require("fs");
const path = require("path");

const keys = [
  "account_menu_account_label",
  "account_menu_welcome",
  "account_menu_log_in",
  "account_menu_trigger_aria",
];

function stripFile(rel) {
  const file = path.join(__dirname, "..", rel);
  let src = fs.readFileSync(file, "utf8");
  for (const key of keys) {
    src = src.replace(
      new RegExp(
        `\\s*${key}:\\s*(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')\\s*,\\n`,
        "g",
      ),
      "\n",
    );
    src = src.replace(new RegExp(`\\s*"${key}",\\n`, "g"), "\n");
    src = src.replace(new RegExp(`\\s*'${key}',\\n`, "g"), "\n");
  }
  fs.writeFileSync(file, src);
  console.log(rel, {
    stillWelcome: src.includes("account_menu_welcome"),
    hasRegister: src.includes("account_menu_register"),
  });
}

stripFile("app/lib/translations.server.ts");
stripFile("app/lib/translation-content-discovery.server.ts");
