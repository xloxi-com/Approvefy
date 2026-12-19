/**
 * Customer Management regression suite — list filters/pagination, approval status UX,
 * grant-sync recovery contracts, and tenant isolation.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Customer management tests MUST target local isolated staging PostgreSQL only",
);

process.env.DATABASE_URL = STAGING_URL;
process.env.DIRECT_URL = STAGING_URL;

const stateMod = await loadTsModule("app/lib/b2b-approval-state.ts");
const listQueryMod = await loadTsModule("app/lib/registration-list-query.ts");
const rowActionsMod = await loadTsModule("app/lib/customer-list-row-actions.ts");

describe("Customer Management — detail Actions planner (Edit → Delete → Approve)", () => {
  test("original three actions remain edit → delete → check and are always present", () => {
    assert.deepEqual(rowActionsMod.ORIGINAL_CUSTOMER_LIST_ROW_ACTION_ICONS, [
      "edit",
      "delete",
      "check",
    ]);

    for (const statusCase of [
      {
        name: "pending",
        flags: {
          canApprove: true,
          canRejectOrRevoke: true,
          canRetryApproval: false,
          canRetryRevocation: false,
          canRefreshVerification: false,
          showGrantSyncRetry: false,
          isApproved: false,
          rowActionLocked: false,
        },
      },
      {
        name: "approved",
        flags: {
          canApprove: false,
          canRejectOrRevoke: true,
          canRetryApproval: false,
          canRetryRevocation: false,
          canRefreshVerification: true,
          showGrantSyncRetry: false,
          isApproved: true,
          rowActionLocked: false,
        },
      },
      {
        name: "denied",
        flags: {
          canApprove: false,
          canRejectOrRevoke: false,
          canRetryApproval: false,
          canRetryRevocation: false,
          canRefreshVerification: false,
          showGrantSyncRetry: false,
          isApproved: false,
          rowActionLocked: false,
        },
      },
      {
        name: "locked",
        flags: {
          canApprove: true,
          canRejectOrRevoke: true,
          canRetryApproval: false,
          canRetryRevocation: false,
          canRefreshVerification: false,
          showGrantSyncRetry: false,
          isApproved: false,
          rowActionLocked: true,
        },
      },
    ]) {
      const plan = rowActionsMod.planCustomerListRowActions(statusCase.flags);
      const originals = rowActionsMod.originalCustomerListRowActions(plan);
      assert.equal(originals.length, 3, `${statusCase.name}: trio length`);
      assert.deepEqual(
        originals.map((a) => a.icon),
        ["edit", "delete", "check"],
        `${statusCase.name}: icon order`,
      );
      assert.deepEqual(
        originals.map((a) => a.kind),
        ["edit", "delete", "approve"],
        `${statusCase.name}: kind order`,
      );
      assert.ok(
        originals.every((a) => a.alwaysPresent === true),
        `${statusCase.name}: alwaysPresent`,
      );
      assert.equal(plan[0].kind, "edit");
      assert.equal(plan[1].kind, "delete");
      assert.equal(plan[2].kind, "approve");
    }
  });

  test("Approve is always rendered and disabled when !canApprove", () => {
    const enabled = rowActionsMod.planCustomerListRowActions({
      canApprove: true,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: false,
    });
    assert.equal(enabled.find((a) => a.kind === "approve")?.disabled, false);

    const disabled = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: true,
      rowActionLocked: false,
    });
    assert.equal(disabled.find((a) => a.kind === "approve")?.disabled, true);
    assert.equal(disabled.find((a) => a.kind === "approve")?.alwaysPresent, true);
  });

  test("Delete remains a distinct delete action (never replaced by reject/revoke)", () => {
    const pending = rowActionsMod.planCustomerListRowActions({
      canApprove: true,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: false,
    });
    assert.equal(pending[1].kind, "delete");
    assert.equal(pending[1].icon, "delete");
    assert.ok(pending.some((a) => a.kind === "reject" && a.icon === "x"));
    assert.equal(pending.filter((a) => a.kind === "delete").length, 1);
    assert.equal(pending.filter((a) => a.icon === "x").length, 1);

    const approved = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: true,
      rowActionLocked: false,
    });
    assert.equal(approved[1].kind, "delete");
    assert.ok(approved.some((a) => a.kind === "revoke" && a.icon === "x"));
    assert.equal(
      approved.findIndex((a) => a.kind === "delete") <
        approved.findIndex((a) => a.kind === "revoke"),
      true,
    );
  });

  test("append Reject for pending and Revoke for approved; omit x when not permitted", () => {
    const pending = rowActionsMod.planCustomerListRowActions({
      canApprove: true,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: false,
    });
    assert.deepEqual(
      pending.map((a) => a.kind),
      ["edit", "delete", "approve", "reject"],
    );

    const approved = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: true,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: true,
      rowActionLocked: false,
    });
    assert.deepEqual(
      approved.map((a) => a.kind),
      ["edit", "delete", "approve", "revoke"],
    );

    const denied = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: false,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: false,
    });
    assert.deepEqual(
      denied.map((a) => a.kind),
      ["edit", "delete", "approve"],
    );
  });

  test("never renders duplicate refresh icons for grant-sync vs approval retry", () => {
    const withGrant = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: true,
      canRetryApproval: true,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: true,
      isApproved: false,
      rowActionLocked: false,
    });
    const refreshKinds = withGrant.filter((a) => a.icon === "refresh").map((a) => a.kind);
    assert.deepEqual(refreshKinds, ["retry_grant_sync"]);
    assert.equal(withGrant.some((a) => a.kind === "retry_approval"), false);

    const approvalRetryOnly = rowActionsMod.planCustomerListRowActions({
      canApprove: false,
      canRejectOrRevoke: true,
      canRetryApproval: true,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: false,
    });
    assert.deepEqual(
      approvalRetryOnly.filter((a) => a.icon === "refresh").map((a) => a.kind),
      ["retry_approval"],
    );
  });

  test("planner matches describeApprovalStatusForAdmin permission flags", () => {
    const pending = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "pending",
      isCompanyRegistration: false,
    });
    const pendingPlan = rowActionsMod.planCustomerListRowActions({
      canApprove: pending.canApprove,
      canRejectOrRevoke: pending.canRejectOrRevoke,
      canRetryApproval: pending.canRetryApproval,
      canRetryRevocation: pending.canRetryRevocation,
      canRefreshVerification: pending.canRefreshVerification,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: pending.isOperationActive,
    });
    assert.equal(pendingPlan.find((a) => a.kind === "approve")?.disabled, false);
    assert.ok(pendingPlan.some((a) => a.kind === "reject"));

    const approved = stateMod.describeApprovalStatusForAdmin({
      status: "approved",
      approvalState: "verified_approved",
      isCompanyRegistration: true,
    });
    const approvedPlan = rowActionsMod.planCustomerListRowActions({
      canApprove: approved.canApprove,
      canRejectOrRevoke: approved.canRejectOrRevoke,
      canRetryApproval: approved.canRetryApproval,
      canRetryRevocation: approved.canRetryRevocation,
      canRefreshVerification: approved.canRefreshVerification,
      showGrantSyncRetry: false,
      isApproved: true,
      rowActionLocked: approved.isOperationActive,
    });
    assert.equal(approvedPlan.find((a) => a.kind === "approve")?.disabled, true);
    assert.ok(approvedPlan.some((a) => a.kind === "revoke"));
    assert.equal(approvedPlan[1].kind, "delete");

    const grantInterrupted = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "grant_sync_pending",
      approvalLeaseExpiresAt: new Date(Date.now() - 60_000),
      isCompanyRegistration: true,
    });
    const grantPlan = rowActionsMod.planCustomerListRowActions({
      canApprove: grantInterrupted.canApprove,
      canRejectOrRevoke: grantInterrupted.canRejectOrRevoke,
      canRetryApproval: grantInterrupted.canRetryApproval,
      canRetryRevocation: grantInterrupted.canRetryRevocation,
      canRefreshVerification: grantInterrupted.canRefreshVerification,
      showGrantSyncRetry: true,
      isApproved: false,
      rowActionLocked: grantInterrupted.isOperationActive,
    });
    assert.equal(grantPlan.find((a) => a.kind === "approve")?.disabled, true);
    assert.ok(grantPlan.some((a) => a.kind === "retry_grant_sync"));
    assert.equal(grantPlan.some((a) => a.kind === "retry_approval"), false);
  });

  test("dashboard always renders Edit → Delete → Approve and never row Reject/Retry", () => {
    const plan = rowActionsMod.planCustomerDashboardRowActions({
      canApprove: true,
      rowActionLocked: false,
    });
    assert.deepEqual(
      plan.map((a) => a.kind),
      ["edit", "delete", "approve"],
    );
    assert.deepEqual(
      plan.map((a) => a.icon),
      ["edit", "delete", "check"],
    );

    const locked = rowActionsMod.planCustomerDashboardRowActions({
      canApprove: false,
      rowActionLocked: false,
    });
    assert.equal(locked.find((a) => a.kind === "approve")?.disabled, true);
    assert.equal(locked.every((a) => a.alwaysPresent), true);

    const src = fs.readFileSync(
      path.join(repoRoot, "app/routes/app.customers._index.tsx"),
      "utf8",
    );
    assert.match(src, /planCustomerDashboardRowActions/);
    assert.match(src, /from \"\.\.\/lib\/customer-list-row-actions\"/);
    assert.match(src, /\"action\"/);
    assert.match(src, /case \"action\":/);
    assert.match(src, /icon=\"edit\"/);
    assert.match(src, /icon=\"delete\"/);
    assert.match(src, /icon=\"check\"/);
    assert.match(src, /handleSingleApprove\(id\)/);
    assert.match(src, /setSingleDeleteCustomerId\(id\)/);
    assert.match(src, /single-delete-modal/);
    assert.match(src, /e\.stopPropagation\(\)|stop\(e\)/);
    assert.match(src, /navigate\(detailHref\)/);
    assert.match(src, /actionType\",\s*\"APPROVE\"/);
    assert.match(src, /actionType\",\s*\"DELETE\"/);
    assert.match(src, /customerIds\[\]/);

    // No row-level Reject / Revoke / Retry icons on the dashboard.
    const actionCase = src.slice(src.indexOf('case "action"'));
    const actionBlock = actionCase.slice(0, actionCase.indexOf("default:"));
    assert.equal(/icon=\"x\"/.test(actionBlock), false);
    assert.equal(/icon=\"refresh\"/.test(actionBlock), false);
    assert.equal(/icon=\"view\"/.test(actionBlock), false);
    assert.equal(/retryGrantSync/.test(actionBlock), false);

    // Native Polaris table + selection/export/filters preserved.
    assert.match(src, /<s-table/);
    assert.match(src, /<s-badge/);
    assert.match(src, /customer-select-/);
    assert.match(src, /handleBulkAction\(\"APPROVE\"\)/);
    assert.match(src, /export-customers-modal/);
    assert.match(src, /s-search-field/);
    assert.equal(/clickDelegate=/.test(src), false);
    // Official Index table bulk bar lives in slot="filters", not the header cell.
    assert.match(src, /<s-box slot=\"filters\" padding=\"small\" background=\"strong\">/);
    assert.match(src, /custUi\.selectedCount/);
    assert.equal(/customer-bulk-actions-menu/.test(src), false);
    assert.match(
      src,
      /listSlot=\"primary\"[\s\S]*<s-checkbox[\s\S]*custUi\.customerHeader/,
    );
  });

  test("customers dashboard uses official Polaris Metrics card composition", () => {
    const src = fs.readFileSync(
      path.join(repoRoot, "app/routes/app.customers._index.tsx"),
      "utf8",
    );
    assert.equal(/adminUi\.viewCustomers/.test(src), false);
    assert.equal(/View customers/.test(src), false);
    assert.equal(/function CustomerMetricCard/.test(src), false);
    assert.equal(/function CustomerMetricStat/.test(src), false);
    assert.match(src, /function CustomerMetricCell/);
    assert.match(src, /function CustomersMetricsSection/);

    const metricCellFn = src.slice(
      src.indexOf("function CustomerMetricCell"),
      src.indexOf("function CustomersMetricsSection"),
    );
    // Official Metrics card cell: clickable + heading + text (no nested s-section).
    assert.match(metricCellFn, /<s-clickable\b/);
    assert.match(metricCellFn, /paddingBlock=\"small-400\"/);
    assert.match(metricCellFn, /paddingInline=\"small-100\"/);
    assert.match(metricCellFn, /borderRadius=\"base\"/);
    assert.match(metricCellFn, /<s-heading>/);
    assert.match(metricCellFn, /<s-text type=\"strong\">/);
    assert.equal(/<s-section\b/.test(metricCellFn), false);
    assert.equal(/<s-box\b/.test(metricCellFn), false);

    const metricsFn = src.slice(
      src.indexOf("function CustomersMetricsSection"),
      src.indexOf("function DeleteModeChoices"),
    );
    assert.equal((metricsFn.match(/<CustomerMetricCell[\s\S]*?\/>/g) || []).length, 4);
    assert.equal((metricsFn.match(/<s-divider direction=\"block\"\s*\/>/g) || []).length, 3);
    assert.match(metricsFn, /<s-query-container>/);
    assert.match(metricsFn, /<s-section padding=\"base\" accessibilityLabel=\{custUi\.metricsAria\}>/);
    assert.match(metricsFn, /gap=\"small\"/);
    assert.match(
      metricsFn,
      /gridTemplateColumns=\"@container \(inline-size <= 400px\) 1fr, 1fr auto 1fr auto 1fr auto 1fr\"/,
    );
    assert.equal(/style=\{/.test(src), false);
    assert.equal(/className=/.test(src), false);
    assert.equal(/fontSize=/.test(src), false);
    assert.equal(/s-metrics-bar/.test(src), false);
    assert.equal(/s-shopifyql-metric-card/.test(src), false);

    // Metrics card block sits above the table (sibling sections, tight stack).
    assert.match(
      src,
      /<s-stack gap=\"small\">[\s\S]*<CustomersMetricsSection[\s\S]*<s-section padding=\"none\" accessibilityLabel=\{custUi\.customersTableAria\}>/,
    );
    assert.match(src, /total=\{analytics\.total\}/);
    assert.match(src, /pending=\{analytics\.pending\}/);
    assert.match(src, /approved=\{analytics\.approved\}/);
    assert.match(src, /denied=\{analytics\.denied\}/);
    assert.match(src, /planCustomerDashboardRowActions/);
    assert.match(src, /handleSingleApprove/);
    assert.match(src, /export-customers-modal/);
  });

  test("customer details keeps contextual Reject/Revoke/retry while list uses dashboard trio", () => {
    const src = fs.readFileSync(
      path.join(repoRoot, "app/routes/app.customers.$id.tsx"),
      "utf8",
    );
    assert.match(src, /planCustomerListRowActions/);
    assert.match(src, /setShowDeleteModal\(true\)/);
    assert.match(src, /submitRegistration\(\"approved\", \"approve\"\)/);
    assert.match(src, /setShowRevokeConfirmModal\(true\)/);
    assert.match(src, /intent:\s*[\"']retryGrantSync[\"']/);
    assert.match(src, /approveCustomer/);
    assert.match(src, /deleteCustomer/);
    assert.match(src, /denyCustomer/);
  });
});

describe("Customer Management — approval status contracts", () => {
  test("grant_sync_pending uses outbox recovery, not full Retry approval", () => {
    const pastLease = new Date(Date.now() - 60_000);
    const futureLease = new Date(Date.now() + 60_000);

    const active = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "grant_sync_pending",
      approvalLeaseExpiresAt: futureLease,
      isCompanyRegistration: true,
    });
    assert.equal(active.badgeLabel, "Syncing checkout access");
    assert.equal(active.isOperationActive, true);
    assert.equal(active.canRetryApproval, false);
    assert.equal(active.canRejectOrRevoke, false);

    const interrupted = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "grant_sync_pending",
      approvalLeaseExpiresAt: pastLease,
      isCompanyRegistration: true,
    });
    assert.equal(interrupted.badgeLabel, "Grant sync interrupted");
    assert.equal(interrupted.isLeaseExpired, true);
    assert.equal(interrupted.isOperationActive, false);
    assert.equal(interrupted.canRetryApproval, false);
    assert.equal(interrupted.canRejectOrRevoke, true);
    assert.match(interrupted.safeErrorMessage || "", /checkout grant sync/i);
  });

  test("approved / rejected / pending expose correct merchant actions", () => {
    const pending = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "pending",
      isCompanyRegistration: false,
    });
    assert.equal(pending.canApprove, true);
    assert.equal(pending.canRejectOrRevoke, true);

    const approved = stateMod.describeApprovalStatusForAdmin({
      status: "approved",
      approvalState: "verified_approved",
      isCompanyRegistration: true,
    });
    assert.equal(approved.canApprove, false);
    assert.equal(approved.canRejectOrRevoke, true);
    assert.equal(approved.canRetryApproval, false);

    const rejected = stateMod.describeApprovalStatusForAdmin({
      status: "denied",
      approvalState: "revocation_completed",
      isCompanyRegistration: false,
    });
    assert.equal(rejected.canApprove, false);
    assert.equal(rejected.canRejectOrRevoke, false);
    assert.equal(rejected.badgeLabel, "Rejected");
  });

  test("date-only bounds use UTC calendar days", () => {
    const from = listQueryMod.parseRegistrationListDateBound("2026-06-15", false);
    const to = listQueryMod.parseRegistrationListDateBound("2026-06-15", true);
    assert.equal(from.toISOString(), "2026-06-15T00:00:00.000Z");
    assert.equal(to.toISOString(), "2026-06-15T23:59:59.999Z");
  });

  test("customer detail Save uses opt-in-only marketing mode (no full_sync overwrite)", () => {
    const src = fs.readFileSync(
      path.join(repoRoot, "app/routes/app.customers.$id.tsx"),
      "utf8",
    );
    assert.match(src, /mode:\s*"explicit_opt_in_only"/);
    assert.equal(/mode:\s*"full_sync"/.test(src), false);
  });
});

describe("Customer Management — list query (staging PG)", () => {
  /** @type {import('@prisma/client').PrismaClient} */
  let prisma;
  const shopA = "cm-regression-a.myshopify.com";
  const shopB = "cm-regression-b.myshopify.com";
  const createdIds = [];

  async function listForShop(shop, opts = {}) {
    const where = { shop };
    listQueryMod.applyRegistrationListFilters(where, opts);
    const take = opts.take ?? 50;
    const cursorId = opts.cursor || null;
    const rows = await prisma.registration.findMany({
      where,
      orderBy: listQueryMod.REGISTRATION_LIST_ORDER_DESC,
      take,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: {
        id: true,
        email: true,
        firstName: true,
        company: true,
        phone: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const totalCount = await prisma.registration.count({ where });
    return { rows, totalCount };
  }

  before(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
    await prisma.$connect();

    await prisma.registration.deleteMany({
      where: { shop: { in: [shopA, shopB] } },
    });

    const base = Date.UTC(2026, 5, 15, 12, 0, 0); // 2026-06-15 UTC noon
    const rows = [
      {
        shop: shopA,
        email: "alice@example.com",
        firstName: "Alice",
        lastName: "Anderson",
        company: "Acme Corp",
        phone: "+15551110001",
        status: "pending",
        createdAt: new Date(base),
        updatedAt: new Date(base + 3600_000),
      },
      {
        shop: shopA,
        email: "bob@example.com",
        firstName: "Bob",
        lastName: "Baker",
        company: "Beta LLC",
        phone: "+15551110002",
        status: "approved",
        createdAt: new Date(base + 86_400_000),
        updatedAt: new Date(base + 86_400_000),
      },
      {
        shop: shopA,
        email: "cara@example.com",
        firstName: "Cara",
        lastName: "Cole",
        company: "Acme Corp",
        phone: "+15551110003",
        status: "denied",
        createdAt: new Date(base + 2 * 86_400_000),
        updatedAt: new Date(base + 2 * 86_400_000),
      },
      {
        shop: shopA,
        email: "same-ts-1@example.com",
        firstName: "Same",
        lastName: "One",
        company: "Tie Co",
        phone: "+15551110004",
        status: "pending",
        createdAt: new Date(base + 3 * 86_400_000),
        updatedAt: new Date(base + 3 * 86_400_000),
      },
      {
        shop: shopA,
        email: "same-ts-2@example.com",
        firstName: "Same",
        lastName: "Two",
        company: "Tie Co",
        phone: "+15551110005",
        status: "pending",
        createdAt: new Date(base + 3 * 86_400_000),
        updatedAt: new Date(base + 3 * 86_400_000),
      },
      {
        shop: shopB,
        email: "other-tenant@example.com",
        firstName: "Other",
        lastName: "Tenant",
        company: "Leak Corp",
        phone: "+19999999999",
        status: "pending",
        createdAt: new Date(base),
        updatedAt: new Date(base),
      },
    ];

    for (const row of rows) {
      const created = await prisma.registration.create({
        data: {
          ...row,
          customData: { _approvefyFormType: "wholesale" },
        },
      });
      createdIds.push(created.id);
    }
  });

  after(async () => {
    if (createdIds.length) {
      await prisma.registration.deleteMany({ where: { id: { in: createdIds } } });
    }
    await prisma?.$disconnect();
  });

  test("search matches name, email, company, phone within tenant", async () => {
    const byEmail = await listForShop(shopA, { query: "alice@example.com" });
    assert.ok(byEmail.rows.some((c) => c.email === "alice@example.com"));
    assert.ok(byEmail.rows.every((c) => !c.email.includes("other-tenant")));

    const byCompany = await listForShop(shopA, { query: "Acme" });
    assert.ok(byCompany.rows.length >= 2);
    assert.ok(byCompany.rows.every((c) => (c.company || "").includes("Acme")));

    const byPhone = await listForShop(shopA, { query: "5551110002" });
    assert.equal(byPhone.rows.length, 1);
    assert.equal(byPhone.rows[0].email, "bob@example.com");

    const byName = await listForShop(shopA, { query: "Cara" });
    assert.equal(byName.rows.length, 1);
    assert.equal(byName.rows[0].firstName, "Cara");
  });

  test("status + date filters combine and stay tenant-scoped", async () => {
    const pending = await listForShop(shopA, { status: "pending" });
    assert.ok(pending.rows.every((c) => c.status === "pending"));
    assert.ok(!pending.rows.some((c) => c.email.includes("other-tenant")));

    const dated = await listForShop(shopA, {
      from: "2026-06-15",
      to: "2026-06-15",
    });
    assert.equal(dated.totalCount, 1);
    assert.equal(dated.rows[0].email, "alice@example.com");

    const combined = await listForShop(shopA, {
      query: "Acme",
      status: "pending",
      from: "2026-06-15",
      to: "2026-06-17",
    });
    assert.equal(combined.totalCount, 1);
    assert.equal(combined.rows[0].email, "alice@example.com");
  });

  test("cursor pagination is stable for identical createdAt timestamps", async () => {
    const page1 = await listForShop(shopA, { take: 2 });
    assert.equal(page1.rows.length, 2);
    assert.ok(page1.totalCount >= 5);
    assert.ok(page1.rows[0].updatedAt);

    const cursor = page1.rows[page1.rows.length - 1].id;
    const page2 = await listForShop(shopA, { take: 2, cursor });
    const ids1 = new Set(page1.rows.map((c) => c.id));
    for (const row of page2.rows) {
      assert.equal(ids1.has(row.id), false, "no duplicate across pages");
    }
  });

  test("empty search + impossible filter returns empty page", async () => {
    const empty = await listForShop(shopA, {
      query: "definitely-missing-zzz",
      status: "approved",
      from: "2099-01-01",
      to: "2099-01-02",
    });
    assert.equal(empty.totalCount, 0);
    assert.equal(empty.rows.length, 0);
  });

  test("cross-tenant access cannot read shop B rows from shop A query", async () => {
    const leakProbe = await listForShop(shopA, { query: "other-tenant" });
    assert.equal(leakProbe.totalCount, 0);
    assert.equal(leakProbe.rows.length, 0);

    const foreignId = createdIds[createdIds.length - 1];
    const details = await prisma.registration.findFirst({
      where: { id: foreignId, shop: shopA },
    });
    assert.equal(details, null);
  });
});
