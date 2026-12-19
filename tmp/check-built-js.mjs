import fs from "fs";
const j = fs.readFileSync("extensions/registration-form/assets/registration-form.js", "utf8");
console.log({
  removesOuterCardClass:
    j.includes('classList.remove("approvefy-registration")') ||
    j.includes("classList.remove('approvefy-registration')"),
  stillAddsOnOuterNearby: /classList\.add\(["']approvefy-registration["']\);[a-zA-Z.]+\.setAttribute\(["']data-approvefy-mounted/.test(
    j,
  ),
  hasMountedAttr: j.includes("data-approvefy-mounted"),
});
