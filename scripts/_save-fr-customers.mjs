import fs from "node:fs";
import { readByLangSafe } from "./extract-by-lang-from-ts.mjs";

const by = readByLangSafe("app/lib/customers-admin-ui-i18n.ts");
const fr = by.fr;
fr.toLabel = "Jusqu'au";
fr.clear = "Effacer";
fs.writeFileSync("scripts/_fr-customers.json", JSON.stringify(fr, null, 2));
console.log("wrote fr", Object.keys(fr).length);