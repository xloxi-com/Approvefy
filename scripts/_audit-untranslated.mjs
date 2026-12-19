import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const LANGS = ["fr", "de", "es", "it", "nl", "pl", "pt"];
function enFromTs(rel, marker) {
  const code = fs.readFileSync(path.join(root, rel), "utf8");
  const start = code.indexOf(marker);
  const objStart = code.indexOf("{", start);
  const objEnd = code.indexOf("};", objStart) + 1;
  return Function(`"use strict"; return (${code.slice(objStart, objEnd)});`)();
}
const packs = [
  { cache: "customers-admin-ui-i18n", enMarker: "const EN: CustomersAdminUiStrings", ts: "app/lib/customers-admin-ui-i18n.ts" },
  { cache: "customer-detail-admin-ui-i18n", enMarker: "const EN: CustomerDetailUiStrings", ts: "app/lib/customer-detail-admin-ui-i18n.ts" },
  { cache: "form-config-ui-i18n", enMarker: "const EN: FormConfigUiStrings", ts: "app/lib/form-config-ui-i18n.ts" },
  { cache: "email-customizer-ui-i18n", enMarker: "const EN: EmailCustomizerUiStrings", ts: "app/lib/email-customizer-ui-i18n.ts" },
];
for (const p of packs) {
  const en = enFromTs(p.ts, p.enMarker);
  console.log("\n==", p.cache);
  for (const lang of LANGS) {
    const fp = path.join(root, "scripts/i18n-cache", `${p.cache}.${lang}.json`);
    if (!fs.existsSync(fp)) {
      console.log(lang, "NO FILE");
      continue;
    }
    const loc = JSON.parse(fs.readFileSync(fp, "utf8"));
    const enKeys = Object.keys(en);
    const missing = enKeys.filter((k) => !(k in loc));
    const same = enKeys.filter((k) => loc[k] === en[k]);
    console.log(lang, `keys ${Object.keys(loc).length}`, missing.length ? `missing ${missing.length}` : "", `same-as-en ${same.length}`);
  }
}