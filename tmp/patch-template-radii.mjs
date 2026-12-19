import fs from "fs";

const p = "app/lib/appearance-templates.ts";
let s = fs.readFileSync(p, "utf8");
const radii = {
  clean: "20px",
  aurora: "22px",
  midnight: "20px",
  sand: "18px",
  ocean: "20px",
  blush: "20px",
  graphite: "16px",
  emerald: "20px",
  violet: "20px",
  neo: "22px",
};

for (const [id, radius] of Object.entries(radii)) {
  const re = new RegExp(`(id: "${id}",[\\s\\S]*?containerMaxWidth: "[^"]+",)`);
  const m = s.match(re);
  if (!m) {
    console.log("miss", id);
    continue;
  }
  if (m[0].includes("cardRadius:")) {
    console.log("has", id);
    continue;
  }
  s = s.replace(re, `$1\n            cardRadius: "${radius}",`);
  console.log("added", id, radius);
}

fs.writeFileSync(p, s);
