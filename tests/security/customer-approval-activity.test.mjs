/**
 * Customer details approval activity presentation.
 * Filters and groups in memory only; stored audit rows stay intact.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function log(overrides) {
  return {
    id: overrides.id,
    eventType: overrides.eventType,
    previousState: overrides.previousState ?? null,
    newState: overrides.newState ?? null,
    outcome: overrides.outcome ?? "succeeded",
    errorCode: overrides.errorCode ?? null,
    actorType: overrides.actorType ?? "system",
    createdAt: overrides.createdAt,
    operationId: overrides.operationId ?? null,
  };
}

test("meaningful activity hides technical events and keeps business outcomes", async () => {
  const mod = await loadTsModule("app/lib/customer-approval-activity.ts");
  const logs = [
    log({
      id: "1",
      eventType: "flow.delivered.approvefy-registration-approved",
      createdAt: "2026-12-21T10:06:00.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "2",
      eventType: "flow.queued.approvefy-registration-approved",
      createdAt: "2026-12-21T10:05:00.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "3",
      eventType: "notification.approval_email",
      outcome: "skipped",
      createdAt: "2026-12-21T10:04:00.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "4",
      eventType: "reconciliation.verified",
      createdAt: "2026-12-21T10:03:00.000Z",
      operationId: "op-recon",
    }),
    log({
      id: "5",
      eventType: "approval.completed",
      createdAt: "2026-12-21T10:02:00.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "6",
      eventType: "approval.grant_outbox_committed",
      outcome: "started",
      createdAt: "2026-12-21T10:01:30.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "7",
      eventType: "approval.started",
      outcome: "started",
      createdAt: "2026-12-21T10:01:00.000Z",
      operationId: "op-approve",
    }),
    log({
      id: "8",
      eventType: "registration.submitted",
      createdAt: "2026-12-21T10:00:00.000Z",
      operationId: "op-submit",
    }),
  ];

  const persisted = {
    status: "approved",
    approvalState: "verified_approved",
    approvalVerifiedAt: "2026-12-21T10:03:00.000Z",
    grantSyncStatus: "synced",
    checkoutGrantSynced: true,
  };
  const meaningful = mod.buildMeaningfulActivityEvents(logs, persisted);
  assert.deepEqual(
    meaningful.map((event) => event.kind),
    ["sync_completed", "customer_approved", "registration_submitted"],
  );
  assert.equal(mod.buildTechnicalActivityEvents(logs).length, logs.length);
  assert.equal(logs.length, 8);
});

test("successful synchronization is omitted unless persisted verification exists", async () => {
  const mod = await loadTsModule("app/lib/customer-approval-activity.ts");
  const logs = [
    log({
      id: "v1",
      eventType: "reconciliation.verified",
      createdAt: "2026-12-21T11:00:00.000Z",
    }),
  ];
  const unverified = mod.buildMeaningfulActivityEvents(logs, {
    status: "approved",
    approvalState: "grant_sync_pending",
    approvalVerifiedAt: null,
    grantSyncStatus: "pending",
    checkoutGrantSynced: false,
  });
  assert.deepEqual(unverified, []);

  const verified = mod.buildMeaningfulActivityEvents(logs, {
    status: "approved",
    approvalState: "verified_approved",
    approvalVerifiedAt: "2026-12-21T11:00:00.000Z",
    grantSyncStatus: "synced",
    checkoutGrantSynced: true,
  });
  assert.equal(verified[0]?.kind, "sync_completed");
});

test("actionable failures stay visible and consecutive duplicates collapse", async () => {
  const mod = await loadTsModule("app/lib/customer-approval-activity.ts");
  const logs = [
    log({
      id: "f2",
      eventType: "approval.failed",
      outcome: "failed",
      newState: "recoverable_failure",
      createdAt: "2026-12-21T12:02:00.000Z",
      operationId: "op-fail-2",
    }),
    log({
      id: "f1",
      eventType: "approval.failed",
      outcome: "failed",
      newState: "recoverable_failure",
      createdAt: "2026-12-21T12:01:00.000Z",
      operationId: "op-fail-1",
    }),
    log({
      id: "flow",
      eventType: "flow.failed.approvefy-registration-submitted",
      outcome: "failed",
      createdAt: "2026-12-21T12:00:30.000Z",
    }),
    log({
      id: "review",
      eventType: "approval.failed",
      outcome: "partial",
      newState: "manual_review_required",
      createdAt: "2026-12-21T12:00:00.000Z",
    }),
  ];
  const meaningful = mod.buildMeaningfulActivityEvents(logs, {});
  assert.deepEqual(
    meaningful.map((event) => event.kind),
    ["approval_failed", "flow_failed", "manual_review_required"],
  );
});

test("revocation completed distinguishes reject from revoke using persisted started state", async () => {
  const mod = await loadTsModule("app/lib/customer-approval-activity.ts");
  const rejected = mod.buildMeaningfulActivityEvents(
    [
      log({
        id: "rc",
        eventType: "revocation.completed",
        createdAt: "2026-12-21T13:01:00.000Z",
        operationId: "op-reject",
      }),
      log({
        id: "rs",
        eventType: "revocation.started",
        previousState: "pending",
        outcome: "started",
        createdAt: "2026-12-21T13:00:00.000Z",
        operationId: "op-reject",
      }),
    ],
    {},
  );
  assert.equal(rejected[0]?.kind, "customer_rejected");

  const revoked = mod.buildMeaningfulActivityEvents(
    [
      log({
        id: "vc",
        eventType: "revocation.completed",
        createdAt: "2026-12-21T14:01:00.000Z",
        operationId: "op-revoke",
      }),
      log({
        id: "vs",
        eventType: "revocation.started",
        previousState: "verified_approved",
        outcome: "started",
        createdAt: "2026-12-21T14:00:00.000Z",
        operationId: "op-revoke",
      }),
    ],
    {},
  );
  assert.equal(revoked[0]?.kind, "approval_revoked");
});

test("customer details page uses presentation filtering and keeps tenant-scoped audit reads", () => {
  const route = read("app/routes/app.customers.$id.tsx");
  const helper = read("app/lib/customer-approval-activity.ts");
  const component = read("app/components/CustomerApprovalActivity.tsx");
  assert.match(route, /CustomerApprovalActivity/);
  assert.match(route, /\/app\/api\/customer-activity/);
  const activityApi = read("app/routes/app.api.customer-activity.tsx");
  assert.match(activityApi, /authenticate\.admin/);
  assert.match(activityApi, /getRegistrationDetails\(id, shop\)/);
  assert.match(activityApi, /listApprovalAuditLogsForRegistration\(\s*shop,/);
  assert.match(activityApi, /CUSTOMER_ACTIVITY_AUDIT_FETCH_LIMIT/);
  assert.match(activityApi, /operationId: row.operationId/);
  assert.doesNotMatch(route, /recentAuditLogs\.map\(\(log\) =>/);
  assert.match(helper, /buildMeaningfulActivityEvents/);
  assert.match(component, /View technical activity|activityViewTechnical/);
  assert.match(component, /activityViewTechnical/);
  assert.match(component, /showTechnical/);
  assert.match(component, /MEANINGFUL_ACTIVITY_PREVIEW_LIMIT/);
  assert.doesNotMatch(helper, /prisma|fs\.|node:fs|process\.cwd/);
});
