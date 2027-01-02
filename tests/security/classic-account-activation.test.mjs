/**
 * Classic approval uses GraphQL customerCreate. When the Legacy password
 * workflow is enabled, the original registration password activates the
 * account through customerGenerateAccountActivationUrl + customerActivateByUrl.
 * Never logs passwords or activation tokens.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

test("register API never writes plaintext passwords", () => {
  const src = read("app/routes/api.register.tsx");
  assert.match(src, /persistEncryptedRegistrationPassword/);
  assert.doesNotMatch(src, /passwordHash:\s*password/);
  assert.doesNotMatch(src, /console\.(log|info|debug|warn|error)\([^)]*password/i);
});

test("Classic approval uses GraphQL activation and never writes REST passwords", () => {
  const approval = read("app/models/approval.server.ts");
  const helper = read("app/lib/classic-account-activation.server.ts");
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  const passwordApproval = read("app/lib/legacy-password-approval.server.ts");
  const storefront = read("app/lib/storefront-customer-activation.server.ts");
  assert.match(helper, /customerGenerateAccountActivationUrl/);
  assert.match(helper, /customerSendAccountInviteEmail/);
  assert.match(helper, /state === "ENABLED"/);
  assert.match(helper, /isClassicCustomerAccounts/);
  assert.doesNotMatch(helper, /shouldCollectRegistrationPassword/);
  assert.match(approval, /resolveClassicCustomerActivation/);
  assert.match(approval, /activateNewClassicCustomerWithStoredPassword/);
  assert.match(engine, /activateNewClassicCustomerWithStoredPassword/);
  assert.match(engine, /resolveClassicCustomerActivation/);
  assert.match(engine, /inviteClassicCustomerIfNotEnabled/);
  assert.match(passwordApproval, /customerGenerateAccountActivationUrl|generateClassicAccountActivationUrl/);
  assert.match(storefront, /customerActivateByUrl/);
  assert.doesNotMatch(approval, /password_confirmation/);
  assert.doesNotMatch(passwordApproval, /password_confirmation/);
  assert.doesNotMatch(helper, /console\.(log|info|debug|warn|error)/);
  assert.doesNotMatch(storefront, /console\.(log|info|debug|warn|error)/);
});

test("approval emails prefer the Shopify activation URL over the login page", () => {
  const render = read("app/lib/email-v2/outbound-render.server.ts");
  assert.match(render, /activationUrlFallback/);
  assert.match(render, /model = \{ \.\.\.model, buttonUrl: activationUrl \}/);
});

test("Classic pending copy still blocks login until approval", () => {
  const register = read("app/routes/api.register.tsx");
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(register, /You cannot log in until the store approves your account/);
  assert.match(js, /You cannot log in until the store approves your account/);
  assert.match(js, /Activate Account & Set Password/);
  assert.match(js, /CLASSIC_PASSWORD_APPROVED_DEFAULT_MSG/);
});

test("Classic activation links are issued only after approval", async () => {
  const helper = read("app/lib/classic-account-activation.server.ts");
  const detail = read("app/routes/app.customers.$id.tsx");
  const engine = read("app/lib/b2b-approval-engine.server.ts");
  const { loadTsModule } = await import("../lib/load-ts.mjs");
  const activation = await loadTsModule("app/lib/classic-account-activation.server.ts");
  assert.equal(activation.canIssueClassicActivation("approved"), true);
  assert.equal(activation.canIssueClassicActivation("pending"), false);
  assert.equal(activation.canIssueClassicActivation("denied"), false);
  assert.equal(activation.canIssueClassicActivation("rejected"), false);
  assert.match(helper, /canIssueClassicActivation/);
  assert.match(helper, /registrationStatus/);
  assert.match(engine, /Registration is not committed as approved/);
  assert.match(engine, /findFirst\(\{\s*where: \{ id: input\.registrationId, shop \}/);
  assert.match(engine, /Already dispatched/);
  assert.match(engine, /!classicInviteSent/);
  assert.match(detail, /authenticate\.admin/);
  assert.match(detail, /getRegistrationDetails\(id, shop\)/);
  assert.match(detail, /resendActivationLink/);
  assert.match(detail, /status \|\| ""\)\.toLowerCase\(\) !== "approved"/);
  assert.match(detail, /planAllowsResendApprovalEmail/);
  assert.doesNotMatch(helper, /password_confirmation/);
  assert.doesNotMatch(helper, /from ["']node:/);
});

test("uncustomized Classic approval emails use the activation CTA and keep merchant overrides", async () => {
  const { loadTsModule } = await import("../lib/load-ts.mjs");
  const copy = await loadTsModule("app/lib/email-v2/default-copy.ts");
  const resolve = await loadTsModule("app/lib/email-v2/resolve-content.ts");
  const classic = copy.classicApprovalEmailCopy("en");
  assert.equal(classic.buttonText, "Activate Account & Set Password");
  assert.equal(copy.isUncustomizedEmailField("approval", "buttonText", "Sign in"), true);
  assert.equal(
    copy.isUncustomizedEmailField("approval", "buttonText", "Activate Account & Set Password"),
    true,
  );
  const classicModel = resolve.resolveEmailRenderModel(
    "approval",
    { emailOnApprove: true },
    null,
    { shopName: "TEST", logoUrl: "", primaryColor: "", contactEmail: "", shopUrl: "", secondaryColor: "", slogan: "" },
    { locale: "en", classicActivation: true },
  );
  assert.equal(classicModel.buttonText, "Activate Account & Set Password");
  const ncaModel = resolve.resolveEmailRenderModel(
    "approval",
    { emailOnApprove: true },
    null,
    { shopName: "TEST", logoUrl: "", primaryColor: "", contactEmail: "", shopUrl: "", secondaryColor: "", slogan: "" },
    { locale: "en" },
  );
  assert.equal(ncaModel.buttonText, "Sign in");
  const customModel = resolve.resolveEmailRenderModel(
    "approval",
    { emailOnApprove: true, approveEmailButtonText: "Open my account" },
    null,
    { shopName: "TEST", logoUrl: "", primaryColor: "", contactEmail: "", shopUrl: "", secondaryColor: "", slogan: "" },
    { locale: "en", classicActivation: true },
  );
  assert.equal(customModel.buttonText, "Open my account");
});

test("register page keeps the Liquid block form instead of replacing first paint", () => {
  const js = read("extensions-src/registration-form/registration-form.js");
  assert.match(js, /var isInline = !!inlineRoot;/);
  assert.match(js, /if \(!blocks\.length\) \{\s*if \(!approvefyInstances\.length\) bootApprovefyInstance\(null\);/);
  assert.doesNotMatch(js, /approvefyIsAccountRegisterPath\(\) \|\| !blocks\.length/);
});
