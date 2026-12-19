import fs from "node:fs";
import { loadTsModule } from "../tests/lib/load-ts.mjs";

const m = await loadTsModule("app/lib/form-builder-admin-ui-i18n.ts");
const en = m.getFormBuilderAdminUiStrings("en");
const src = fs.readFileSync("app/lib/form-builder-admin-ui-i18n.ts", "utf8");
const frStart = src.indexOf("  fr: {");
const frEnd = src.indexOf("  de: {");
const frBlock = src.slice(frStart, frEnd);
const keys = Object.keys(en).filter(
  (k) => !["fieldLabels", "dateFormatLabels"].includes(k) && typeof en[k] === "string",
);
const miss = keys.filter((k) => !new RegExp(`\\b${k}:`).test(frBlock));
fs.writeFileSync(
  "scripts/_fb-missing-en.json",
  JSON.stringify(Object.fromEntries(miss.map((k) => [k, en[k]])), null, 2),
);
console.log("missing", miss.length);
console.log(miss.join("\n"));
