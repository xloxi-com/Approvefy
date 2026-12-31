import fs from "node:fs";
import path from "node:path";

const SNIPPETS = [
  "approvefy-storefront-form-fields.liquid",
  "approvefy-form-field.liquid",
  "approvefy-form-field-basic.liquid",
  "approvefy-form-field-choice.liquid",
  "approvefy-form-field-file.liquid",
  "approvefy-form-field-phone.liquid",
  "approvefy-form-field-country.liquid",
  "approvefy-form-field-cti.liquid",
  "approvefy-form-option-label.liquid",
];

export function readFormFieldsLiquid(root = process.cwd()) {
  return SNIPPETS.map((name) =>
    fs.readFileSync(path.join(root, "extensions/registration-form/snippets", name), "utf8"),
  ).join("\n");
}
