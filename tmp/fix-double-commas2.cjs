const fs = require("fs");
const p = "app/lib/translations.server.ts";
let s = fs.readFileSync(p, "utf8");
const needle = 'Shopify.",,';
const count = s.split(needle).length - 1;
console.log("needle count", count);
s = s.split(needle).join('Shopify.",');
// Also generic
s = s.replace(/\.",\s*,/g, '.",');
fs.writeFileSync(p, s);
const left = (s.match(/\.",\s*,/g) || []).length;
console.log("remaining", left);
