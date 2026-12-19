import fs from "node:fs";

function ph(html, name) {
  const m = html.match(new RegExp(`name="${name}"[\\s\\S]*?placeholder="([^"]*)"`, "i"));
  return m ? m[1] : null;
}

const h = fs.readFileSync("tmp/liquid-form-html-evidence.html", "utf8");
const fr = fs.readFileSync("tmp/liquid-form-html-evidence-fr.html", "utf8");
for (const name of ["company", "email", "phone", "firstName", "lastName", "companyId", "taxId"]) {
  console.log("en", name, ph(h, name));
}
console.log("fr company", ph(fr, "company"));
console.log("fr phone", ph(fr, "phone"));
