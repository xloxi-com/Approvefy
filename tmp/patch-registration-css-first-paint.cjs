"use strict";

const fs = require("node:fs");
const path = require("node:path");

const p = path.join(
  __dirname,
  "..",
  "extensions-src",
  "registration-form",
  "styles",
  "registration-form.css",
);
const before = fs.readFileSync(p, "utf8");
let s = before;

const honeypotNext = `.approvefy-registration .afy-hp,
form.custom-registration-form-el .afy-hp {
  position: absolute !important;
  left: -10000px !important;
  top: auto !important;
  width: 1px !important;
  height: 1px !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0) !important;
  border: 0 !important;
  white-space: nowrap !important;
  opacity: 0 !important;
  pointer-events: none !important;
}`;

if (!/#custom-registration-form \.afy-hp \{[\s\S]*?\n\}/.test(s)) {
  console.error("honeypot block not found");
  process.exit(1);
}
s = s.replace(/#custom-registration-form \.afy-hp \{[\s\S]*?\n\}/, honeypotNext);

s = s.replace(
  /#custom-registration-container(?![\w-])/g,
  ":is(#custom-registration-container, [data-approvefy-registration-root])",
);
s = s.replace(
  /#custom-registration-form(?![\w-])/g,
  ":is(#custom-registration-form, form.custom-registration-form-el)",
);

if (s === before) {
  console.error("no changes applied");
  process.exit(1);
}

fs.writeFileSync(p, s);
console.log(
  JSON.stringify({
    ok: true,
    beforeBytes: Buffer.byteLength(before),
    afterBytes: Buffer.byteLength(s),
    delta: Buffer.byteLength(s) - Buffer.byteLength(before),
    rootHits: (s.match(/data-approvefy-registration-root/g) || []).length,
    formElHits: (s.match(/form\.custom-registration-form-el/g) || []).length,
  }),
);
