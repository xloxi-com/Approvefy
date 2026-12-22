import fs from "node:fs";
import path from "node:path";

const dir = path.join(import.meta.dirname, "..", "app", "lib");
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith("-i18n.ts"))) {
  const p = path.join(dir, f);
  let c = fs.readFileSync(p, "utf8");
  const n = c.replace(/\}\n {2}(fr|de|es|it|nl|pl|pt):/g, "},\n  $1:");
  if (n !== c) {
    fs.writeFileSync(p, n);
    console.log("fixed", f);
  }
}