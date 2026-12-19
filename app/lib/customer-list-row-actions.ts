/**
 * Deterministic Customer Management action planner (detail page / shared contracts).
 * Original primary trio: Edit → Delete → Approve.
 * Contextual Reject/Revoke/retry/verification actions are appended only when permitted.
 */

export const ORIGINAL_CUSTOMER_LIST_ROW_ACTION_ICONS = [
  "edit",
  "delete",
  "check",
] as const;

export type OriginalCustomerListRowActionIcon =
  (typeof ORIGINAL_CUSTOMER_LIST_ROW_ACTION_ICONS)[number];

export type CustomerListRowActionIcon =
  | OriginalCustomerListRowActionIcon
  | "x"
  | "refresh"
  | "view";

export type CustomerListRowActionKind =
  | "edit"
  | "delete"
  | "approve"
  | "reject"
  | "revoke"
  | "retry_grant_sync"
  | "retry_approval"
  | "retry_revocation"
  | "refresh_verification";

export type CustomerListRowActionPlan = {
  kind: CustomerListRowActionKind;
  icon: CustomerListRowActionIcon;
  /** Original trio is always rendered so row alignment stays consistent. */
  alwaysPresent: boolean;
  disabled: boolean;
  tone?: "critical";
};

export type CustomerListRowActionFlags = {
  canApprove: boolean;
  canRejectOrRevoke: boolean;
  canRetryApproval: boolean;
  canRetryRevocation: boolean;
  canRefreshVerification: boolean;
  showGrantSyncRetry: boolean;
  isApproved: boolean;
  rowActionLocked: boolean;
};

/**
 * Plan list-row actions in fixed order:
 * Edit → Delete → Approve → (Reject|Revoke) → grant-sync retry XOR approval retry →
 * revocation retry → verification refresh.
 */
export function planCustomerListRowActions(
  flags: CustomerListRowActionFlags,
): CustomerListRowActionPlan[] {
  const locked = Boolean(flags.rowActionLocked);
  const actions: CustomerListRowActionPlan[] = [
    {
      kind: "edit",
      icon: "edit",
      alwaysPresent: true,
      disabled: locked,
    },
    {
      kind: "delete",
      icon: "delete",
      alwaysPresent: true,
      disabled: locked,
    },
    {
      kind: "approve",
      icon: "check",
      alwaysPresent: true,
      disabled: locked || !flags.canApprove,
    },
  ];

  if (flags.canRejectOrRevoke) {
    actions.push({
      kind: flags.isApproved ? "revoke" : "reject",
      icon: "x",
      alwaysPresent: false,
      disabled: locked,
      tone: "critical",
    });
  }

  // Prefer dedicated grant-sync recovery over a second refresh for the same recovery path.
  if (flags.showGrantSyncRetry) {
    actions.push({
      kind: "retry_grant_sync",
      icon: "refresh",
      alwaysPresent: false,
      disabled: locked,
    });
  } else if (flags.canRetryApproval) {
    actions.push({
      kind: "retry_approval",
      icon: "refresh",
      alwaysPresent: false,
      disabled: locked,
    });
  }

  if (flags.canRetryRevocation) {
    actions.push({
      kind: "retry_revocation",
      icon: "refresh",
      alwaysPresent: false,
      disabled: locked,
      tone: "critical",
    });
  }

  if (flags.canRefreshVerification) {
    actions.push({
      kind: "refresh_verification",
      icon: "view",
      alwaysPresent: false,
      disabled: locked,
    });
  }

  return actions;
}

export function originalCustomerListRowActions(
  plan: readonly CustomerListRowActionPlan[],
): CustomerListRowActionPlan[] {
  return plan.filter((a) => a.alwaysPresent);
}

/**
 * Dashboard list rows: Edit → Delete → Approve only.
 * Reject / Revoke / retry / verification stay on the customer detail page.
 */
export function planCustomerDashboardRowActions(input: {
  canApprove: boolean;
  rowActionLocked: boolean;
}): CustomerListRowActionPlan[] {
  return originalCustomerListRowActions(
    planCustomerListRowActions({
      canApprove: input.canApprove,
      canRejectOrRevoke: false,
      canRetryApproval: false,
      canRetryRevocation: false,
      canRefreshVerification: false,
      showGrantSyncRetry: false,
      isApproved: false,
      rowActionLocked: input.rowActionLocked,
    }),
  );
}
