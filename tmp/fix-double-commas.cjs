const fs = require("fs");
const p = "app/lib/translations.server.ts";
let s = fs.readFileSync(p, "utf8");
const before = (s.match(/",\s*,/g) || []).length;
s = s.replace(/",\s*,/g, '",');
fs.writeFileSync(p, s);
console.log("fixed double commas:", before);
