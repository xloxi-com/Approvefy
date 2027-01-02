/**
 * Default Resend provider + Custom SMTP routing, limits, and secret handling.
 * Uses mocked HTTP only. Never sends a real email.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const routing = await loadTsModule("app/lib/email-delivery-routing.ts");
const resend = await loadTsModule("app/lib/resend.server.ts", {
  keepServerModules: ["resend.server"],
});
const usage = await loadTsModule("app/lib/email-usage.server.ts", {
  keepServerModules: ["email-usage.server"],
});

describe("Resend default email delivery", () => {
  test("legacy shops with SMTP stay on Custom SMTP; shops without SMTP default to Approvefy Email", () => {
    assert.equal(
      routing.inferEmailDeliveryProvider({ savedProvider: null, smtpConfigured: true }),
      "smtp",
    );
    assert.equal(
      routing.inferEmailDeliveryProvider({ savedProvider: null, smtpConfigured: false }),
      "approvefy",
    );
    assert.equal(
      routing.inferEmailDeliveryProvider({ savedProvider: "approvefy", smtpConfigured: true }),
      "approvefy",
    );
    assert.equal(
      routing.inferEmailDeliveryProvider({ savedProvider: "smtp", smtpConfigured: false }),
      "smtp",
    );
  });

  test("default sender uses the store name and never spoofs a merchant From address", () => {
    const identity = routing.resolveResendFromIdentity({
      shopName: "ECO-OI",
      fromEmail: "notifications@approvefy.xloxi.com",
    });
    assert.equal(identity.fromHeader, '"ECO-OI" <notifications@approvefy.xloxi.com>');
    assert.equal(
      routing.resolveReplyToAddress("hello@eco-oi.example", identity.fromEmail),
      "hello@eco-oi.example",
    );
    assert.equal(routing.resolveReplyToAddress("not-an-email", identity.fromEmail), undefined);
  });

  test("missing API key fails closed without sending", async () => {
    const result = await resend.sendResendEmail(
      {
        from: '"Store" <notifications@approvefy.xloxi.com>',
        to: "customer@example.com",
        subject: "Approved",
        html: "<p>Hi</p>",
        idempotencyKey: "abc",
      },
      { env: { RESEND_API_KEY: "" }, fetchImpl: async () => { throw new Error("should not fetch"); } },
    );
    assert.equal(result.success, false);
    assert.equal(result.status, "failed");
    assert.match(result.error || "", /not configured/i);
  });

  test("invalid credentials are not retried", async () => {
    let calls = 0;
    const result = await resend.sendResendEmail(
      {
        from: '"Store" <notifications@approvefy.xloxi.com>',
        to: "customer@example.com",
        subject: "Approved",
        html: "<p>Hi</p>",
        idempotencyKey: "abc",
      },
      {
        env: { RESEND_API_KEY: "re_test_invalid" },
        fetchImpl: async () => {
          calls += 1;
          return {
            ok: false,
            status: 401,
            headers: { get: () => null },
            json: async () => ({}),
            text: async () => "unauthorized",
          };
        },
      },
    );
    assert.equal(calls, 1);
    assert.equal(result.success, false);
    assert.match(result.error || "", /credentials/i);
  });

  test("timeout is treated as failed and is not blindly retried", async () => {
    let calls = 0;
    const result = await resend.sendResendEmail(
      {
        from: '"Store" <notifications@approvefy.xloxi.com>',
        to: "customer@example.com",
        subject: "Approved",
        html: "<p>Hi</p>",
        idempotencyKey: "abc",
      },
      {
        env: { RESEND_API_KEY: "re_test_timeout" },
        timeoutMs: 1000,
        fetchImpl: async (_url, init) => {
          calls += 1;
          const err = new Error("aborted");
          err.name = "AbortError";
          if (init.signal) {
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
          throw err;
        },
      },
    );
    assert.equal(calls, 1);
    assert.equal(result.success, false);
    assert.match(result.error || "", /timed out/i);
  });

  test("HTTP 429 honors Retry-After and can succeed on a later attempt", async () => {
    let calls = 0;
    const result = await resend.sendResendEmail(
      {
        from: '"Store" <notifications@approvefy.xloxi.com>',
        to: "customer@example.com",
        subject: "Approved",
        html: "<p>Hi</p>",
        idempotencyKey: "retry-key",
      },
      {
        env: { RESEND_API_KEY: "re_test_retry" },
        fetchImpl: async (_url, init) => {
          calls += 1;
          assert.equal(init.headers.Authorization.startsWith("Bearer "), true);
          assert.equal(init.headers["Idempotency-Key"], "retry-key");
          if (calls === 1) {
            return {
              ok: false,
              status: 429,
              headers: { get: (name) => (name.toLowerCase() === "retry-after" ? "0" : null) },
              json: async () => ({}),
              text: async () => "rate",
            };
          }
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({ id: "msg_123" }),
            text: async () => "",
          };
        },
      },
    );
    assert.equal(calls, 2);
    assert.equal(result.success, true);
    assert.equal(result.status, "accepted");
    assert.equal(result.providerMessageId, "msg_123");
  });

  test("usage limits default to the Resend Free plan and fair per-store caps", () => {
    const limits = usage.readResendUsageLimits({});
    assert.equal(limits.globalDaily, 100);
    assert.equal(limits.globalMonthly, 3000);
    assert.equal(limits.shopDaily, 20);
    assert.equal(limits.shopMonthly, 500);
    assert.equal(routing.utcDayPeriod(new Date("2027-01-01T12:00:00Z")), "2027-01-01");
    assert.equal(routing.utcMonthPeriod(new Date("2027-01-01T12:00:00Z")), "2027-01");
  });

  test("secret redaction never leaves Resend keys or bearer tokens", () => {
    const redacted = routing.redactEmailSecrets(
      "Authorization Bearer re_live_secretvalue failed for re_abc123",
    );
    assert.doesNotMatch(redacted, /re_live_secretvalue|re_abc123/);
    assert.match(redacted, /REDACTED/);
    assert.equal(routing.redactEmailAddress("jane.doe@example.com"), "j***@example.com");
  });

  test("existing send paths use the centralized delivery service", () => {
    const approval = read("app/lib/approval-email.server.ts");
    const rejection = read("app/lib/rejection-email.server.ts");
    const customizer = read("app/lib/email-customizer.server.ts");
    const smtp = read("app/lib/smtp.server.ts");
    const delivery = read("app/lib/email-delivery.server.ts");
    assert.match(approval, /sendShopTransactionalEmail/);
    assert.match(rejection, /sendShopTransactionalEmail/);
    assert.match(customizer, /sendShopTransactionalEmail/);
    assert.match(delivery, /sendMailViaSmtp/);
    assert.match(delivery, /sendResendEmail/);
    assert.match(delivery, /resolved\.provider === "smtp"/);
    assert.match(delivery, /Never falls back across providers/);
    assert.doesNotMatch(delivery, /sendResendEmail[\s\S]{0,80}smtpResult/);
    assert.match(smtp, /sendMailViaSmtp/);
    assert.match(approval, /emailOnApprove/);
    assert.match(rejection, /emailOnReject/);
    assert.match(approval, /sent: false/);
  });

  test("disabled notifications and preview suppression stay in place", () => {
    const approval = read("app/lib/approval-email.server.ts");
    const customizer = read("app/lib/email-customizer.server.ts");
    const wrangler = read("wrangler.jsonc");
    assert.match(approval, /Approval email is disabled in Settings/);
    assert.match(customizer, /isOutboundEmailDisabled/);
    assert.match(wrangler, /"APPROVEFY_DISABLE_OUTBOUND_EMAIL": "1"/);
    assert.match(wrangler, /"APPROVEFY_RESEND_ENABLED": "0"/);
    assert.doesNotMatch(wrangler, /RESEND_API_KEY/);
    assert.doesNotMatch(read(".dev.vars.example"), /RESEND_API_KEY\s*=\s*\S+/);
    assert.doesNotMatch(read(".env.example"), /RESEND_API_KEY\s*=\s*re_/);
    assert.match(read(".env.example"), /^RESEND_API_KEY=$/m);
  });

  test("schema migration is additive and tenant-scoped", () => {
    const schema = read("prisma/schema.prisma");
    const sql = read("prisma/migrations/20270101020000_resend_email_delivery/migration.sql");
    assert.match(schema, /model EmailDeliverySettings/);
    assert.match(schema, /model EmailSendEvent/);
    assert.match(schema, /model EmailUsageCounter/);
    assert.match(schema, /EmailSendEvent_shop_eventKey_key/);
    assert.match(sql, /CREATE TABLE "EmailDeliverySettings"/);
    assert.match(sql, /CREATE TABLE "EmailSendEvent"/);
    assert.match(sql, /CREATE TABLE "EmailUsageCounter"/);
    assert.doesNotMatch(sql, /\bDROP\b/i);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  });

  test("eight-language delivery UI and customizer copy exist", async () => {
    const ui = await loadTsModule("app/lib/email-delivery-ui-i18n.ts");
    const customizer = await loadTsModule("app/lib/email-customizer-ui-i18n.ts");
    for (const lang of ["en", "fr", "de", "es", "it", "nl", "pl", "pt"]) {
      const pack = ui.getEmailDeliveryUiStrings(lang);
      assert.equal(typeof pack.approvefyEmail, "string");
      assert.ok(pack.approvefyEmail.length > 0);
      assert.equal(typeof pack.customSmtp, "string");
      assert.doesNotMatch(customizer.getEmailCustomizerUiStrings(lang).configureSmtpBeforeTest, /SMTP/);
    }
    assert.match(read("app/routes/app.settings.tsx"), /emailDeliveryUi\.approvefyEmail/);
    assert.match(read("app/routes/app.settings.tsx"), /emailProvider/);
  });

  test("approval persistence is independent of email send success", () => {
    const engine = read("app/lib/b2b-approval-engine.server.ts");
    const register = read("app/routes/api.register.tsx");
    assert.match(engine, /dispatchRegistrationNotification/);
    assert.match(register, /Approval email is best-effort/);
    assert.match(register, /sendApprovalEmail/);
    assert.doesNotMatch(read("app/lib/approval-email.server.ts"), /approveRegistration|createCustomer/);
  });
});
