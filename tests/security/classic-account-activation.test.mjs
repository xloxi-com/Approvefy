/**
 * Classic registration password is never stored. After approval the Shopify
 * customer stays DISABLED until the supported activation URL is used.
 * Never logs passwords or activation tokens.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

test("register API still never persists Classic passwords", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /void password/);
  assert.doesNotMatch(src, /passwordHash:\s*password/);
  assert.doesNotMatch(src, /console\.(log|info|debug|warn|error)\([^)]*password/i);
});

test("Classic approval generates a Shopify activation URL instead of writing a password", () => {
  const approval = read("app/models/approval.server.ts");
  const helper = read("app/lib/classic-account-activation.server.ts");
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  assert.match(helper, /customerGenerateAccountActivationUrl/);
  assert.match(helper, /customerSendAccountInviteEmail/);
  assert.match(helper, /state === "ENABLED"/);
  assert.match(helper, /isClassicCustomerAccounts/);
  assert.doesNotMatch(helper, /shouldCollectRegistrationPassword/);
  assert.match(approval, /resolveClassicCustomerActivation/);
  assert.match(engine, /resolveClassicCustomerActivation/);
  assert.match(engine, /inviteClassicCustomerIfNotEnabled/);
  assert.doesNotMatch(approval, /password_confirmation/);
  assert.doesNotMatch(helper, /console\.(log|info|debug|warn|error)/);
});

test("approval emails prefer the Shopify activation URL over the login page", () => {
  const render = read("app/lib/email-v2/outbound-render.server.ts");
  assert.match(render, /activationUrlFallback/);
  assert.match(render, /model = \{ \.\.\.model, buttonUrl: activationUrl \}/);
});

test("Classic auto-approval tells the customer to activate before native login", () => {
  const register = read("app/routes/api.register.tsx");
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(register, /activate your Shopify account and set a password/);
  assert.match(js, /activate your Shopify account and set a password/);
});

test("register page keeps the Liquid block form instead of replacing first paint", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /var isInline = !!inlineRoot;/);
  assert.match(js, /if \(!blocks\.length\) \{\s*if \(!approvefyInstances\.length\) bootApprovefyInstance\(null\);/);
  assert.doesNotMatch(js, /approvefyIsAccountRegisterPath\(\) \|\| !blocks\.length/);
});
