import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

test("1. B2B engine customer lookups do not select protected Customer.email / phone fields", () => {
  const src = fs.readFileSync(
    path.join(REPO_ROOT, "app", "lib", "b2b-approval-engine.server.ts"),
    "utf8",
  );

  const extractQuery = (name) => {
    const re = new RegExp(`query\\s+${name}[\\s\\S]*?\`\\s*,`);
    const match = src.match(re);
    assert.ok(match, `Expected GraphQL query ${name}`);
    return match[0];
  };

  const byEmail = extractQuery("V2CustomersByEmail");
  assert.doesNotMatch(byEmail, /\bemail\b(?!:)/, "V2CustomersByEmail must not select Customer.email");
  assert.match(byEmail, /\bnode\s*\{\s*id\s*\}/);

  const profiles = extractQuery("V2CustomerCompanyProfiles");
  assert.doesNotMatch(profiles, /^\s*email\s*$/m);
  assert.doesNotMatch(profiles, /\n\s+email\s*\n/);

  const companySnap = extractQuery("V2CompanySnapshot");
  assert.doesNotMatch(
    companySnap,
    /customer\s*\{\s*id\s*\n\s*email/,
    "V2CompanySnapshot contacts must not select customer.email",
  );

  const contactVerify = extractQuery("V2CompanyContactVerify");
  assert.doesNotMatch(
    contactVerify,
    /customer\s*\{\s*id\s*\n\s*email/,
    "V2CompanyContactVerify must not select customer.email",
  );
});

test("2. Standard approval email lookup also avoids selecting Customer.email", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "app", "models", "approval.server.ts"), "utf8");
  const fn = src.match(
    /export async function findShopifyCustomerGidByEmailIfUnique[\s\S]*?^}/m,
  );
  assert.ok(fn, "Expected findShopifyCustomerGidByEmailIfUnique");
  assert.match(fn[0], /edges\s*\{\s*node\s*\{\s*id\s*\}\s*\}/);
  assert.doesNotMatch(
    fn[0],
    /node\s*\{\s*id\s+email\s*\}/,
    "Must not select Customer.email under PCD Level 2 restrictions",
  );
});

test("3. PCD failures are recoverable so approvals can be retried after Dev Dashboard grant", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "app", "lib", "b2b-approval-state.ts"), "utf8");
  assert.match(src, /code:\s*"PROTECTED_CUSTOMER_DATA"/);
  assert.match(
    src,
    /code:\s*"PROTECTED_CUSTOMER_DATA",\s*retryable:\s*true,\s*targetState:\s*"recoverable_failure"/,
  );
  assert.match(src, /not approved to access the customer object/);
  assert.match(
    src,
    /if \(normalizedState === "recoverable_failure"\)[\s\S]{0,400}?canRetryApproval:\s*true/,
  );
});

test("4. Staging-dev scopes include read_customers and write_customers", () => {
  const toml = fs.readFileSync(path.join(REPO_ROOT, "shopify.app.staging-dev.toml"), "utf8");
  assert.match(toml, /scopes\s*=\s*"[^"]*read_customers[^"]*"/);
  assert.match(toml, /scopes\s*=\s*"[^"]*write_customers[^"]*"/);
});
