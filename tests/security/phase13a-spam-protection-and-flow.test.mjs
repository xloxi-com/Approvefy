/**
 * Phase 13A — Spam protection hardening + Flow verification contracts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const abuse = await loadTsModule("app/lib/registration-abuse.ts");
const security = await loadTsModule("app/lib/security.server.ts");
const {
  buildFormConfigRevisionSnapshot,
} = await loadTsModule("app/lib/form-config-revision-snapshot.ts");
const flowTriggers = await loadTsModule("app/lib/shopify-flow-triggers.ts");

test("honeypot rejects filled trap and allows empty/missing", () => {
  assert.equal(abuse.evaluateRegistrationHoneypot("").ok, true);
  assert.equal(abuse.evaluateRegistrationHoneypot(null).ok, true);
  assert.equal(abuse.evaluateRegistrationHoneypot("http://spam.example").ok, false);
  assert.equal(abuse.evaluateRegistrationHoneypot(" ").ok, true);
});

test("timing alone never rejects; combo with honeypot can flag", () => {
  assert.equal(
    abuse.isSuspiciousBotCombo({ honeypotFilled: false, renderedAtMs: Date.now() }),
    false,
  );
  assert.equal(
    abuse.isSuspiciousBotCombo({
      honeypotFilled: true,
      renderedAtMs: Date.now() - 50,
    }),
    true,
  );
});

test("content-length gate rejects oversized declared bodies", () => {
  const ok = abuse.assertContentLengthAllowed("100");
  assert.equal(ok.ok, true);
  const big = abuse.assertContentLengthAllowed(String(abuse.REGISTRATION_MAX_BODY_BYTES + 1));
  assert.equal(big.ok, false);
  assert.equal(big.status, 413);
});

test("rate keys are shop-scoped and hash email without forgeable network enforcement", () => {
  const keys = abuse.registrationRateKeys({
    shop: "Demo.MyShopify.com",
    email: "User@Example.COM",
    networkLabel: "203.0.113.9",
  });
  assert.match(keys.shopKey, /^register:shop:demo\.myshopify\.com$/);
  assert.ok(keys.emailKey && !keys.emailKey.includes("user@example.com"));
  // Phase 13B: forgeable XFF labels must not create durable network keys.
  assert.equal(keys.networkKey, null);
  const same = abuse.registrationRateKeys({
    shop: "demo.myshopify.com",
    email: "user@example.com",
  });
  assert.equal(keys.emailKey, same.emailKey);
});

test("in-memory rate limiter enforces then expires", () => {
  security.clearRateLimitStoreForTesting();
  const key = "phase13a-test-key";
  const first = security.checkRateLimit(key, 2, 60_000, 1_000);
  const second = security.checkRateLimit(key, 2, 60_000, 1_100);
  const third = security.checkRateLimit(key, 2, 60_000, 1_200);
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSeconds >= 1);
  const afterWindow = security.checkRateLimit(key, 2, 60_000, 1_000 + 60_001);
  assert.equal(afterWindow.allowed, true);
});

test("api.register wires app-proxy auth before rate/honeypot and multi-dimension limits", () => {
  const src = read("app/routes/api.register.tsx");
  const authIdx = src.indexOf("authenticate.public.appProxy");
  const bodyGateIdx = src.indexOf("assertContentLengthAllowed(request.headers.get");
  const shopRateIdx = src.indexOf("await checkRegisterShopRateLimit");
  const formDataIdx = src.indexOf("await parseRegistrationFormData(request)");
  const honeypotCallIdx = src.indexOf("evaluateRegistrationHoneypot(formData.get");
  assert.ok(authIdx > 0);
  assert.ok(bodyGateIdx > authIdx && bodyGateIdx < formDataIdx);
  assert.ok(shopRateIdx > authIdx && shopRateIdx < formDataIdx);
  assert.ok(honeypotCallIdx > formDataIdx);
  assert.match(src, /REGISTRATION_HONEYPOT_FIELD/);
  assert.match(src, /checkRegisterEmailRateLimit/);
  assert.doesNotMatch(src, /checkRateLimit\(`register:\$\{shop\}:\$\{clientIp\}`/);
});

test("storefront liquid and JS include honeypot without extra network fetch", () => {
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.match(liquid, /name="afy_hp_extra"/);
  assert.match(liquid, /aria-hidden="true"/);
  assert.match(liquid, /tabindex="-1"/);
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /name="afy_hp_extra"/);
  assert.match(js, /afy_form_rendered_at/);
  const css = read("extensions-src/registration-form/styles/registration-form.css");
  assert.match(css, /\.afy-hp/);
});

test("version history snapshots still strip _afy_idem tags", () => {
  const snap = buildFormConfigRevisionSnapshot({
    name: "F",
    formType: "wholesale",
    fields: [],
    customerTags: ["ok", "_afy_idem:abc"],
  });
  assert.deepEqual(snap.customerTags, ["ok"]);
});

test("Flow trigger handles and payload contracts remain stable", () => {
  assert.equal(
    flowTriggers.FLOW_TRIGGER_HANDLES.submitted,
    "approvefy-registration-submitted",
  );
  assert.equal(flowTriggers.FLOW_TRIGGER_HANDLES.approved, "approvefy-registration-approved");
  assert.equal(flowTriggers.FLOW_TRIGGER_HANDLES.rejected, "approvefy-registration-rejected");
  const approved = flowTriggers.buildFlowTriggerPayload("approved", {
    registrationId: "reg1",
    formId: "form1",
    formName: "Form",
    formType: "wholesale",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_approved_reg1_s1",
    eventTimestamp: new Date().toISOString(),
    customerGidOrId: "gid://shopify/Customer/12345",
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.payload.customer_id, 12345);
  const submittedToml = read("extensions/approvefy-registration-submitted/shopify.extension.toml");
  assert.doesNotMatch(submittedToml, /customer_reference/);
  const approvedToml = read("extensions/approvefy-registration-approved/shopify.extension.toml");
  assert.match(approvedToml, /customer_reference/);
});

test("drain endpoint notes trigger accept ≠ workflow run history", () => {
  const src = read("app/routes/api.internal.flow-outbox-drain.tsx");
  assert.match(src, /Flow run history is merchant-side/);
  assert.match(src, /verifyFlowOutboxDrainAuth/);
});

test("no CAPTCHA / Turnstile / third-party challenge scripts introduced", () => {
  const register = read("app/routes/api.register.tsx");
  assert.doesNotMatch(register, /recaptcha|turnstile|hcaptcha/i);
  const liquid = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.doesNotMatch(liquid, /recaptcha|turnstile|hcaptcha/i);
});

test("storefront asset growth remains bounded for Phase 13A", () => {
  const js = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.js"));
  const css = fs.readFileSync(path.join(root, "extensions/registration-form/assets/registration-form.css"));
  // Phase 13A honeypot was tiny; later phases (13F.2 analytics, 13H.2 direct-upload UX,
  // 13J.7F first-paint selector broadening) may add bytes intentionally.
  // Keep a hard ceiling so storefront growth stays intentional and reviewed.
  assert.ok(js.length <= 190000, `JS ${js.length}`);
  assert.ok(css.length <= 51000, `CSS ${css.length}`);
});
