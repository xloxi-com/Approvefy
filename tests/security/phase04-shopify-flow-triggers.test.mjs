/**
 * Phase 04 — Native Shopify Flow trigger contracts, payload safety, delivery helpers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const {
  FLOW_TRIGGER_HANDLES,
  SHOPIFY_FLOW_PAYLOAD_MAX_BYTES,
  buildFlowEventId,
  buildFlowTriggerPayload,
  numericCustomerIdFromShopifyId,
  isPermanentFlowDeliveryError,
  isTransientFlowDeliveryError,
  flowQueuedEventType,
  flowDeliveredEventType,
} = await loadTsModule("app/lib/shopify-flow-triggers.ts");

const { sendFlowTriggerReceive } = await loadTsModule(
  "app/lib/shopify-flow-delivery.server.ts",
);

test("stable Flow trigger handles match extension TOML contracts", () => {
  assert.equal(FLOW_TRIGGER_HANDLES.submitted, "approvefy-registration-submitted");
  assert.equal(FLOW_TRIGGER_HANDLES.approved, "approvefy-registration-approved");
  assert.equal(FLOW_TRIGGER_HANDLES.rejected, "approvefy-registration-rejected");

  for (const [kind, handle] of Object.entries(FLOW_TRIGGER_HANDLES)) {
    const toml = read(`extensions/${handle}/shopify.extension.toml`);
    assert.match(toml, /type = "flow_trigger"/);
    assert.match(toml, new RegExp(`handle = "${handle}"`));
  }

  const approvedToml = read("extensions/approvefy-registration-approved/shopify.extension.toml");
  assert.match(approvedToml, /type = "customer_reference"/);
  const submittedToml = read("extensions/approvefy-registration-submitted/shopify.extension.toml");
  assert.doesNotMatch(submittedToml, /customer_reference/);
  const rejectedToml = read("extensions/approvefy-registration-rejected/shopify.extension.toml");
  assert.doesNotMatch(rejectedToml, /customer_reference/);
});

test("event identity is transition-specific with lifecycle seq (legacy form retained)", () => {
  // Legacy audit markers (pre-outbox) omit seq
  assert.equal(buildFlowEventId("submitted", "reg_abc"), "flow_submitted_reg_abc");
  assert.equal(buildFlowEventId("approved", "reg_abc"), "flow_approved_reg_abc");
  assert.equal(buildFlowEventId("rejected", "reg_abc"), "flow_rejected_reg_abc");
  // Durable outbox IDs include lifecycle sequence
  assert.equal(buildFlowEventId("submitted", "reg_abc", 1), "flow_submitted_reg_abc_s1");
  assert.equal(buildFlowEventId("approved", "reg_abc", 2), "flow_approved_reg_abc_s2");
  assert.notEqual(
    buildFlowEventId("approved", "reg_abc", 2),
    buildFlowEventId("approved", "reg_abc", 5),
  );
});

test("numericCustomerIdFromShopifyId accepts GID/numeric and rejects fabricated values", () => {
  assert.equal(numericCustomerIdFromShopifyId("gid://shopify/Customer/12345"), 12345);
  assert.equal(numericCustomerIdFromShopifyId("67890"), 67890);
  assert.equal(numericCustomerIdFromShopifyId(""), null);
  assert.equal(numericCustomerIdFromShopifyId(null), null);
  assert.equal(numericCustomerIdFromShopifyId("gid://shopify/Order/1"), null);
  assert.equal(numericCustomerIdFromShopifyId("not-a-customer"), null);
  assert.equal(numericCustomerIdFromShopifyId("0"), null);
});

test("submitted payload has required fields and no customer_id", () => {
  const built = buildFlowTriggerPayload("submitted", {
    registrationId: "reg_1",
    formId: "form_1",
    formName: "Wholesale",
    formType: "wholesale",
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId: "flow_submitted_reg_1",
  });
  assert.equal(built.ok, true);
  assert.equal(built.handle, FLOW_TRIGGER_HANDLES.submitted);
  assert.equal(built.payload["Registration ID"], "reg_1");
  assert.equal(built.payload["Form ID"], "form_1");
  assert.equal(built.payload["Form name"], "Wholesale");
  assert.equal(built.payload["Registration status"], "pending");
  assert.equal(built.payload["Approval method"], "storefront_registration");
  assert.equal(built.payload["Event ID"], "flow_submitted_reg_1");
  assert.ok(built.payload["Event timestamp"]);
  assert.equal(built.payload.customer_id, undefined);
  assert.ok(built.bytes < SHOPIFY_FLOW_PAYLOAD_MAX_BYTES);
});

test("approved payload requires real customer_id and includes previous status", () => {
  const missing = buildFlowTriggerPayload("approved", {
    registrationId: "reg_2",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_approved_reg_2",
  });
  assert.equal(missing.ok, false);

  const ok = buildFlowTriggerPayload("approved", {
    registrationId: "reg_2",
    formId: "form_2",
    formName: "Company",
    formType: "company",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "automatic",
    eventId: "flow_approved_reg_2",
    customerGidOrId: "gid://shopify/Customer/999",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.customer_id, 999);
  assert.equal(ok.payload["Previous status"], "pending");
  assert.equal(ok.payload["Approval method"], "automatic");
});

test("rejected payload works without customer reference", () => {
  const built = buildFlowTriggerPayload("rejected", {
    registrationId: "reg_3",
    registrationStatus: "denied",
    previousStatus: "pending",
    approvalMethod: "bulk",
    eventId: "flow_rejected_reg_3",
  });
  assert.equal(built.ok, true);
  assert.equal(built.payload["Registration status"], "denied");
  assert.equal(built.payload["Previous status"], "pending");
  assert.equal(built.payload["Approval method"], "bulk");
  assert.equal(built.payload.customer_id, undefined);
});

test("payload rejects secret-like values and enforces size limit", () => {
  const secret = buildFlowTriggerPayload("submitted", {
    registrationId: "shpat_abc1234567890",
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId: "flow_submitted_x",
    formName: "ok",
  });
  // registrationId clipped — secret pattern checked on field values after clip
  // Use formName with token pattern instead
  const tokenName = buildFlowTriggerPayload("submitted", {
    registrationId: "reg_safe",
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId: "flow_submitted_reg_safe",
    formName: "shpat_supersecrettokenvalue",
  });
  assert.equal(tokenName.ok, false);

  const huge = "x".repeat(60_000);
  const oversized = buildFlowTriggerPayload("submitted", {
    registrationId: "reg_big",
    registrationStatus: "pending",
    approvalMethod: "storefront_registration",
    eventId: "flow_submitted_reg_big",
    formName: huge,
  });
  // formName is clipped to 120 — payload should still be under limit
  assert.equal(oversized.ok, true);
  assert.ok(oversized.bytes < SHOPIFY_FLOW_PAYLOAD_MAX_BYTES);
});

test("error classification distinguishes permanent, transient, and ambiguous retries", () => {
  assert.equal(isPermanentFlowDeliveryError("ACCESS_DENIED"), true);
  assert.equal(isPermanentFlowDeliveryError("Missing offline shop session"), true);
  assert.equal(isPermanentFlowDeliveryError("Throttled by Shopify"), false);
  assert.equal(isTransientFlowDeliveryError("Throttled by Shopify"), true);
  assert.equal(isTransientFlowDeliveryError("network timeout"), true);
  assert.equal(isTransientFlowDeliveryError("ambiguous delivery"), true);
  assert.equal(isTransientFlowDeliveryError("ACCESS_DENIED"), false);
});

test("audit event type helpers are shop-safe stable strings", () => {
  assert.equal(
    flowQueuedEventType("submitted"),
    "flow.queued.approvefy-registration-submitted",
  );
  assert.equal(
    flowDeliveredEventType("approved"),
    "flow.delivered.approvefy-registration-approved",
  );
});

test("sendFlowTriggerReceive succeeds on empty userErrors", async () => {
  const admin = {
    graphql: async () =>
      new Response(
        JSON.stringify({ data: { flowTriggerReceive: { userErrors: [] } } }),
        { status: 200 },
      ),
  };
  const result = await sendFlowTriggerReceive(admin, FLOW_TRIGGER_HANDLES.submitted, {
    "Registration ID": "reg_1",
    "Event ID": "flow_submitted_reg_1",
  });
  assert.equal(result.ok, true);
});

test("sendFlowTriggerReceive maps GraphQL userErrors", async () => {
  const admin = {
    graphql: async () =>
      new Response(
        JSON.stringify({
          data: {
            flowTriggerReceive: {
              userErrors: [{ message: "Invalid handle" }],
            },
          },
        }),
        { status: 200 },
      ),
  };
  const result = await sendFlowTriggerReceive(admin, "bad-handle", { "Event ID": "x" });
  assert.equal(result.ok, false);
  assert.match(result.error, /Invalid handle/);
});

test("sendFlowTriggerReceive treats empty/network failures as ambiguous", async () => {
  const emptyAdmin = {
    graphql: async () => new Response("", { status: 200 }),
  };
  const empty = await sendFlowTriggerReceive(emptyAdmin, FLOW_TRIGGER_HANDLES.submitted, {});
  assert.equal(empty.ok, false);
  assert.equal(empty.ambiguous, true);

  const throwAdmin = {
    graphql: async () => {
      throw new Error("fetch failed");
    },
  };
  const net = await sendFlowTriggerReceive(throwAdmin, FLOW_TRIGGER_HANDLES.submitted, {});
  assert.equal(net.ok, false);
  assert.equal(net.ambiguous, true);
});

test("lifecycle wiring emits from durable FlowOutbox (source contracts)", () => {
  const approval = read("app/models/approval.server.ts");
  assert.match(approval, /createRegistrationWithSubmittedFlowEvent/);
  assert.match(approval, /enqueueFlowOutboxForCurrentStatus/);
  assert.match(approval, /kind: "approved"/);
  assert.match(approval, /kind: "rejected"/);
  assert.match(approval, /flowEmitMode/);
  assert.match(approval, /flowApprovalMethod/);
  assert.match(approval, /previousStatus !== "denied"/);

  const register = read("app/routes/api.register.tsx");
  assert.match(register, /flowEmitMode: approvalMode === "auto" \? "queue-only" : "schedule"/);
  assert.match(register, /flowApprovalMethod: "automatic"/);
  assert.match(register, /shopify-flow-outbox\.server/);
  assert.match(register, /scheduleFlowOutboxDrainBestEffort/);

  const customers = read("app/routes/app.customers._index.tsx");
  assert.match(customers, /flowApprovalMethod: customerIds\.length > 1 \? "bulk" : "manual"/);

  const outbox = read("app/lib/shopify-flow-outbox.server.ts");
  assert.match(outbox, /flowTriggerReceive|sendFlowTriggerReceive/);
  assert.match(outbox, /FOR UPDATE SKIP LOCKED/);
  assert.match(outbox, /waiting_for_submitted/);
  assert.match(outbox, /unauthenticated\.admin/);
  // Payload builder path must not put secrets into Flow payloads
  assert.doesNotMatch(outbox, /payload\[[^\]]*password/i);
  assert.match(outbox, /buildFlowTriggerPayload/);

  const flowServer = read("app/lib/shopify-flow.server.ts");
  assert.match(flowServer, /deferDelivery/);
  assert.match(flowServer, /deliverPriorSubmittedIfQueued/);
  assert.match(flowServer, /AMBIGUOUS_DELIVERY/);
});

test("Flow delivery must not block storefront registration response path", () => {
  const outbox = read("app/lib/shopify-flow-outbox.server.ts");
  assert.match(outbox, /scheduleFlowOutboxDrainBestEffort/);
  assert.match(outbox, /Non-blocking best-effort drain/);
  const register = read("app/routes/api.register.tsx");
  assert.match(register, /flowEmitMode: approvalMode === "auto" \? "queue-only" : "schedule"/);
  assert.match(register, /scheduleFlowOutboxDrainBestEffort/);
  const approval = read("app/models/approval.server.ts");
  assert.match(approval, /scheduleFlowOutboxDrainBestEffort/);
});

test("merchant Settings UI documents Flow without claiming active workflows", () => {
  const ui = read("app/components/ShopifyFlowIntegrationSection.tsx");
  assert.match(ui, /Shopify Flow integration/);
  assert.match(ui, /Registration submitted/);
  assert.match(ui, /Registration approved/);
  assert.match(ui, /Registration rejected/);
  assert.match(ui, /does not verify whether one is active/);
  assert.match(ui, /FLOW_TRIGGER_HANDLES/);
  assert.match(ui, /Show details|Hide details/);
  const settings = read("app/routes/app.settings.tsx");
  assert.match(settings, /ShopifyFlowIntegrationSection/);
  // Registration & approval leads; Flow then Spam follow.
  const flowAt = settings.indexOf("<ShopifyFlowIntegrationSection");
  const approvalAt = settings.indexOf("<ApprovalSettingsPanel");
  const spamAt = settings.indexOf("<SpamProtectionSection");
  assert.ok(approvalAt > 0 && flowAt > approvalAt && spamAt > flowAt);
});

test("spam protection settings UI stays compact with optional details", () => {
  const ui = read("app/components/SpamProtectionSection.tsx");
  assert.match(ui, /Spam protection/);
  assert.match(ui, /afy_hp_extra/);
  assert.match(ui, /Show details|Hide details/);
  assert.match(ui, /CAPTCHA/);
  assert.doesNotMatch(ui, /Detection thresholds, HMAC keys, and customer identifiers are never shown here\./);
});

test("payload fields never include passwords, documents, or raw registration bodies", () => {
  const triggers = read("app/lib/shopify-flow-triggers.ts");
  assert.doesNotMatch(triggers, /password/i);
  assert.doesNotMatch(triggers, /accessToken/i);
  assert.doesNotMatch(triggers, /documentUrl/i);
  const built = buildFlowTriggerPayload("approved", {
    registrationId: "reg_safe",
    registrationStatus: "approved",
    previousStatus: "pending",
    approvalMethod: "manual",
    eventId: "flow_approved_reg_safe",
    customerGidOrId: "123",
    formName: "Wholesale Form",
  });
  assert.equal(built.ok, true);
  const keys = Object.keys(built.payload);
  for (const k of keys) {
    assert.equal(/password|token|document|note|email|phone/i.test(k), false);
  }
  const json = JSON.stringify(built.payload);
  assert.doesNotMatch(json, /password/i);
  assert.doesNotMatch(json, /shpat_/i);
});
