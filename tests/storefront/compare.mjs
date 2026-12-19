/**
 * Compares two e2e result files (see e2e.mjs --json): behaviour snapshots must match exactly;
 * request counts, bytes and timings are printed side by side.
 *
 * Usage: node tests/storefront/compare.mjs <before.json> <after.json>
 */
import fs from "node:fs";

const [beforeFile, afterFile] = process.argv.slice(2);
const before = JSON.parse(fs.readFileSync(beforeFile, "utf8")).results;
const after = JSON.parse(fs.readFileSync(afterFile, "utf8")).results;

let behaviourDiffs = 0;
const rows = [];
for (const a of after) {
  const b = before.find((x) => x.name === a.name);
  if (!b) continue;
  for (const phase of ["state", "after"]) {
    const bs = b.behaviour?.[phase] || {};
    const as = a.behaviour?.[phase] || {};
    for (const key of new Set([...Object.keys(bs), ...Object.keys(as)])) {
      if (JSON.stringify(bs[key]) !== JSON.stringify(as[key])) {
        behaviourDiffs++;
        console.log(`BEHAVIOUR DIFF  ${a.name} [${phase}.${key}]  before=${JSON.stringify(bs[key])}  after=${JSON.stringify(as[key])}`);
      }
    }
  }
  rows.push({
    scenario: a.name,
    "requests": `${b.requests} -> ${a.requests}`,
    "config": `${b.configRequests} -> ${a.configRequests}`,
    "flag imgs": `${b.flagRequests ?? "?"} -> ${a.flagRequests ?? "?"}`,
    "ext JS (transfer)": `${b.extJsTransfer} -> ${a.extJsTransfer}`,
    "ext CSS (transfer)": `${b.extCssTransfer} -> ${a.extCssTransfer}`,
    "FCP ms": `${b.fcp} -> ${a.fcp}`,
    "DCL ms": `${b.dcl} -> ${a.dcl}`,
    "form ms": b.formRendered == null && a.formRendered == null ? "" : `${b.formRendered} -> ${a.formRendered}`,
    "script ms": `${b.scriptMs} -> ${a.scriptMs}`,
  });
}
console.table(rows);
console.log(behaviourDiffs ? `${behaviourDiffs} behaviour difference(s)` : "Behaviour snapshots identical");
process.exitCode = behaviourDiffs ? 1 : 0;
