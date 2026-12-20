import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readPin(name) {
  return fs.readFileSync(path.join(repoRoot, name), "utf8").trim();
}

describe("Cloudflare Workers Builds Node pin", () => {
  test("package engines, CI, and Cloudflare version files all require Node 22", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    const npmrc = fs.readFileSync(path.join(repoRoot, ".npmrc"), "utf8");
    const ci = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");

    assert.equal(pkg.engines?.node, "22.x");
    assert.match(npmrc, /^engine-strict=true$/m);
    assert.equal(readPin(".nvmrc"), "22");
    assert.equal(readPin(".node-version"), "22");
    assert.match(ci, /node-version:\s*"22"/);
  });
});
