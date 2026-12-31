import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import type { AdminUiStrings } from "../lib/admin-ui-i18n";
import {
  formatCustomersUiString,
  formTypeDisplayLabel,
  getCustomersAdminUiStrings,
  localizeApprovalBadge,
  type CustomersAdminUiStrings,
} from "../lib/customers-admin-ui-i18n";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import {
  data,
  useLoaderData,
  useSubmit,
  useFetcher,
  useNavigate,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { mergeEmbedParamsForAppPath } from "../lib/shopify-embed-navigation";
import { useHydrated } from "../lib/hydration-safe-date";
import { getAnalytics, invalidateAnalyticsCache } from "../models/registration-analytics.server";
import {
  getCustomers,
  getApprovedTags,
  approveCustomer,
  denyCustomer,
  deleteCustomer,
  getCustomerNotificationRecipient,
  getCustomerApprovalModeForShop,
  getOfflineAccessTokenForShop,
  getAvailableFormTypesForShop,
  reconcilePendingRegistrationsForAutoApprovalShop,
  shouldRunAutoApprovalListReconcile,
} from "../models/approval.server";
import { getCustomDataLabelsForShopWithAdmin } from "../lib/form-config-labels.server";
import { getShopNameAndEmail } from "../lib/shop-meta.server";
import { sendRejectionEmail } from "../lib/rejection-email.server";
import { sendApprovalEmail } from "../lib/approval-email.server";
import { inviteClassicCustomerIfNotEnabled } from "../lib/classic-account-activation.server";
import {
  describeApprovalStatusForAdmin,
  sanitizeDiagnosticMessage,
} from "../lib/b2b-approval-state";
import {
  reconcileCompanyRegistration,
  syncPendingCheckoutGrantOutbox,
} from "../lib/b2b-approval-engine.server";
import { planCustomerDashboardRowActions } from "../lib/customer-list-row-actions";
import {
  customersExportEnabled,
  resolveCustomersListView,
} from "../lib/customers-empty-state";
import { getCachedAppSettings } from "../lib/cached-settings.server";
import { scheduleBackgroundTask } from "../lib/background-task.server";
import { parseCustomerApprovalSettings } from "../lib/customer-approval-settings.server";
import {
  isOnboardingFormReviewed,
  shopHasMerchantEditedForm,
} from "../lib/onboarding-status.server";
interface Customer {
  registrationId: string;
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  company: string | null;
  phone: string | null;
  formType: string;
  tags: string[];
  createdAt: string;
  updatedAt?: string;
  approvalState?: string | null;
  approvalError?: string | null;
  approvalVerifiedAt?: string | null;
  approvalLeaseExpiresAt?: string | null;
  shopifyCompanyId?: string | null;
  shopifyCompanyLocationId?: string | null;
  shopifyCompanyContactId?: string | null;
}

function normalizeFormTypeFilter(
  value: string | null | undefined,
  availableFormTypes?: readonly string[],
): string {
  const v = String(value || "all").trim().toLowerCase();
  if (v === "all") return "all";
  if (availableFormTypes && availableFormTypes.length > 0) {
    return availableFormTypes.includes(v) ? v : "all";
  }
  if (v === "wholesale" || v === "multi_step" || v === "company") return v;
  return "all";
}

function buildFormTypeFilterChoices(
  availableFormTypes: readonly string[],
  custUi: CustomersAdminUiStrings,
  adminUi: AdminUiStrings,
) {
  return [
    { label: adminUi.allFormTypes, value: "all" },
    ...availableFormTypes.map((value) => ({
      label: formTypeDisplayLabel(value, custUi),
      value,
    })),
  ];
}

type CustomerDeleteMode = "shopify" | "app" | "both";

function deleteModeConfirmSummary(
  mode: CustomerDeleteMode,
  count: number,
  custUi: CustomersAdminUiStrings,
): string {
  const who =
    count === 1
      ? custUi.thisCustomer
      : formatCustomersUiString(custUi.selectedCustomers, { count });
  const vars = { who };
  switch (mode) {
    case "shopify":
      return formatCustomersUiString(custUi.deleteSummaryShopify, vars);
    case "app":
      return formatCustomersUiString(custUi.deleteSummaryApp, vars);
    case "both":
      return formatCustomersUiString(custUi.deleteSummaryBoth, vars);
    default:
      return "";
  }
}

const COLUMN_KEYS = [
  "name",
  "email",
  "company",
  "phone",
  "formType",
  "status",
  "dateJoin",
  "dateUpdated",
  "action",
] as const;
type ColumnKey = (typeof COLUMN_KEYS)[number];
function columnLabels(
  adminUi: AdminUiStrings,
  custUi: CustomersAdminUiStrings,
): Record<ColumnKey, string> {
  return {
    name: custUi.customerName,
    email: adminUi.email,
    company: adminUi.company,
    phone: adminUi.phone,
    formType: custUi.formType,
    status: adminUi.status,
    dateJoin: custUi.dateJoin,
    dateUpdated: custUi.dateUpdated,
    action: custUi.action,
  };
}
const DEFAULT_COLUMNS: Record<ColumnKey, boolean> = {
  name: true,
  email: true,
  company: true,
  phone: true,
  formType: true,
  status: true,
  dateJoin: true,
  dateUpdated: true,
  action: true,
};
const DEFAULT_COLUMN_ORDER: ColumnKey[] = [...COLUMN_KEYS];
const STORAGE_KEY = "b2b-customer-approvals-columns";

type DatePreset = "today" | "yesterday" | "last7" | "last30" | "custom";

function datePresetChoices(
  adminUi: AdminUiStrings,
  custUi: CustomersAdminUiStrings,
): Array<{ label: string; value: DatePreset }> {
  return [
    { label: custUi.today, value: "today" },
    { label: custUi.yesterday, value: "yesterday" },
    { label: adminUi.last7Days, value: "last7" },
    { label: adminUi.last30Days, value: "last30" },
    { label: custUi.selectDate, value: "custom" },
  ];
}

function startOfLocalDay(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function toLocalDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const CALENDAR_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseLocalDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = CALENDAR_DAY_RE.exec(value.trim());
  if (match) {
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Timestamps fall on different calendar days in UTC (SSR) and the merchant's time zone, so they use
 * UTC fields until hydration; `YYYY-MM-DD` calendar days are the same everywhere.
 */
function formatDisplayDate(value: string | null | undefined, hydrated = true): string {
  const d = parseLocalDate(value);
  if (!d) return "";
  const utc = !hydrated && !CALENDAR_DAY_RE.test(value!.trim());
  const day = String(utc ? d.getUTCDate() : d.getDate()).padStart(2, "0");
  const month = String((utc ? d.getUTCMonth() : d.getMonth()) + 1).padStart(2, "0");
  const year = utc ? d.getUTCFullYear() : d.getFullYear();
  return `${day}/${month}/${year}`;
}

function getDateRangeForPreset(preset: Exclude<DatePreset, "custom">): { from: string; to: string } {
  const today = startOfLocalDay();
  if (preset === "today") {
    const s = toLocalDateString(today);
    return { from: s, to: s };
  }
  if (preset === "yesterday") {
    const y = startOfLocalDay();
    y.setDate(y.getDate() - 1);
    const s = toLocalDateString(y);
    return { from: s, to: s };
  }
  if (preset === "last7") {
    const start = startOfLocalDay();
    start.setDate(start.getDate() - 6);
    return { from: toLocalDateString(start), to: toLocalDateString(today) };
  }
  const start = startOfLocalDay();
  start.setDate(start.getDate() - 29);
  return { from: toLocalDateString(start), to: toLocalDateString(today) };
}

function detectDatePreset(from: string, to: string): DatePreset | "" {
  if (!from && !to) return "";
  for (const preset of ["today", "yesterday", "last7", "last30"] as const) {
    const range = getDateRangeForPreset(preset);
    if (range.from === from && range.to === to) return preset;
  }
  return "custom";
}

function dateFilterButtonLabel(
  from: string,
  to: string,
  adminUi: AdminUiStrings,
  custUi: CustomersAdminUiStrings,
): string {
  const preset = detectDatePreset(from, to);
  if (preset === "today") return custUi.today;
  if (preset === "yesterday") return custUi.yesterday;
  if (preset === "last7") return adminUi.last7Days;
  if (preset === "last30") return adminUi.last30Days;
  if (from && to) {
    if (from === to) return formatDisplayDate(from);
    return `${formatDisplayDate(from)} – ${formatDisplayDate(to)}`;
  }
  if (from) {
    return formatCustomersUiString(custUi.dateFrom, { date: formatDisplayDate(from) });
  }
  if (to) return formatCustomersUiString(custUi.dateTo, { date: formatDisplayDate(to) });
  return custUi.dateFilter;
}

function normalizeColumnOrder(raw: unknown): ColumnKey[] {
  if (!Array.isArray(raw)) return [...DEFAULT_COLUMN_ORDER];
  const unique: ColumnKey[] = [];
  const seen = new Set<ColumnKey>();
  for (const item of raw) {
    const key = String(item) as ColumnKey;
    if ((COLUMN_KEYS as readonly string[]).includes(key) && !seen.has(key)) {
      unique.push(key);
      seen.add(key);
    }
  }
  for (const key of DEFAULT_COLUMN_ORDER) {
    if (!seen.has(key)) unique.push(key);
  }
  return unique;
}

function loadColumnPrefs(): { visible: Record<ColumnKey, boolean>; order: ColumnKey[] } {
  if (typeof window === "undefined") return { visible: { ...DEFAULT_COLUMNS }, order: [...DEFAULT_COLUMN_ORDER] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;

        // New format: { visible: {...}, order: [...] }
        if (obj.visible && typeof obj.visible === "object" && !Array.isArray(obj.visible)) {
          const rawVisible = obj.visible as Record<string, unknown>;
          const visible: Record<ColumnKey, boolean> = { ...DEFAULT_COLUMNS };
          for (const key of COLUMN_KEYS) {
            if (typeof rawVisible[key] === "boolean") {
              visible[key] = rawVisible[key] as boolean;
            }
          }
          const order = normalizeColumnOrder(obj.order);
          return { visible, order };
        }

        // Legacy format: { name: true, email: true, ... }
        const legacy = obj as Record<string, unknown>;
        const visible: Record<ColumnKey, boolean> = { ...DEFAULT_COLUMNS };
        for (const key of COLUMN_KEYS) {
          if (typeof legacy[key] === "boolean") {
            visible[key] = legacy[key] as boolean;
          }
        }
        return { visible, order: [...DEFAULT_COLUMN_ORDER] };
      }
    }
  } catch {
    /* ignore */
  }
  return { visible: { ...DEFAULT_COLUMNS }, order: [...DEFAULT_COLUMN_ORDER] };
}

function saveColumnPrefs(visible: Record<ColumnKey, boolean>, order: ColumnKey[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        visible,
        order,
      })
    );
  } catch {
    /* ignore */
  }
}

/** Fixed page size — no per-page UI. */
const PAGE_SIZE = 100;

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  defaultShouldRevalidate: boolean;
  formMethod?: string;
}) {
  // Approve / reject / delete via fetcher must refresh list + analytics on the same URL.
  if (formMethod && formMethod.toUpperCase() !== "GET") {
    return true;
  }
  // Storefront registrations commit outside this Admin session. Same-path GET
  // revisits, refreshes, and revalidator calls must reload list + counts from DB.
  if (currentUrl.pathname !== nextUrl.pathname || currentUrl.search !== nextUrl.search) {
    return true;
  }
  return defaultShouldRevalidate;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const query = url.searchParams.get("query") || "";
  const status = url.searchParams.get("status") || "all";
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const pageSize = PAGE_SIZE;
  const cursor = url.searchParams.get("cursor") || "";
  const direction = url.searchParams.get("dir") === "prev" ? "backward" as const : "forward" as const;

  // Wall-clock for the awaited DB fan-out — emitted as `Server-Timing: db;dur=…` so we
  // can spot regressions (slow Supabase pool, missing index) directly from DevTools.
  const secPurpose = request.headers.get("Sec-Fetch-Purpose");
  const isPrefetch =
    secPurpose === "prefetch" || request.headers.get("Purpose") === "prefetch";
  const forceShopifySync = url.searchParams.get("sync") === "1";
  if (forceShopifySync) {
    invalidateAnalyticsCache(shop);
  }

  const t0 = performance.now();
  const rawFormTypeParam = url.searchParams.get("formType");
  const preliminaryFormTypeFilter =
    rawFormTypeParam && rawFormTypeParam.trim().toLowerCase() !== "all"
      ? rawFormTypeParam.trim().toLowerCase()
      : null;

  const canReconcileListNow =
    page === 1 &&
    (status === "all" || status === "pending") &&
    !preliminaryFormTypeFilter &&
    !query.trim() &&
    !from &&
    !to;

  const unfilteredList =
    !query.trim() &&
    (status === "all" || !status) &&
    !from &&
    !to &&
    !preliminaryFormTypeFilter;

  const [availableFormTypes, initialCustomersData, initialAnalytics, approvalMode, appSettings] =
    await Promise.all([
      getAvailableFormTypesForShop(shop),
      getCustomers(
        shop,
        query,
        status,
        from || null,
        to || null,
        pageSize,
        page,
        cursor || null,
        direction,
        preliminaryFormTypeFilter,
        unfilteredList ? { skipCount: true } : undefined,
      ),
      getAnalytics(shop),
      canReconcileListNow && !isPrefetch
        ? getCustomerApprovalModeForShop(shop)
        : Promise.resolve("manual" as const),
      getCachedAppSettings(shop),
    ]);

  const formType = normalizeFormTypeFilter(rawFormTypeParam, availableFormTypes);
  const effectiveFormTypeFilter = formType === "all" ? null : formType;

  const loadParams = [
    shop,
    query,
    status,
    from || null,
    to || null,
    pageSize,
    page,
    cursor || null,
    direction,
    effectiveFormTypeFilter,
  ] as const;
  let dbMs = Math.round(performance.now() - t0);
  let customersData = initialCustomersData;
  let analytics = initialAnalytics;
  if (unfilteredList && analytics.failed !== true && (status === "all" || !status)) {
    customersData = { ...customersData, totalCount: analytics.total };
  } else if (unfilteredList && analytics.failed === true && customersData.customers.length >= pageSize) {
    const tCount = performance.now();
    customersData = await getCustomers(...loadParams);
    dbMs += Math.round(performance.now() - tCount);
  }
  const refetchLoadParams = [
    ...loadParams,
    unfilteredList && (status === "all" || !status) && analytics.failed !== true
      ? { knownTotal: analytics.total }
      : undefined,
  ] as const;

  // Stale bookmark: form type removed from shop — normalization drops filter; refetch once.
  if (
    preliminaryFormTypeFilter &&
    effectiveFormTypeFilter == null &&
    !availableFormTypes.includes(preliminaryFormTypeFilter)
  ) {
    const tRefetch = performance.now();
    customersData = await getCustomers(...loadParams);
    dbMs += Math.round(performance.now() - tRefetch);
  }

  // Auto-approval: reconcile stuck "pending" rows against Shopify — throttled so every navigation
  // / revalidate does not fire dozens of Admin API calls (add ?sync=1 to force once).
  if (
    !isPrefetch &&
    canReconcileListNow &&
    approvalMode === "auto" &&
    (analytics.pending > 0 || customersData.customers.some((c) => c.tags.includes("status:pending")))
  ) {
    const shopAccessToken =
      (typeof session.accessToken === "string" && session.accessToken.trim()) ||
      (await getOfflineAccessTokenForShop(shop)) ||
      "";
    if (
      shopAccessToken &&
      shouldRunAutoApprovalListReconcile(shop, { force: forceShopifySync })
    ) {
      const reconcile = reconcilePendingRegistrationsForAutoApprovalShop(
        admin,
        shop,
        shopAccessToken,
        8
      );
      if (forceShopifySync) {
        const repaired = await reconcile;
        if (repaired) {
          const t1 = performance.now();
          [customersData, analytics] = await Promise.all([getCustomers(...refetchLoadParams), getAnalytics(shop)]);
          if (unfilteredList && analytics.failed !== true) {
            customersData = { ...customersData, totalCount: analytics.total };
          }
          dbMs += Math.round(performance.now() - t1);
        }
      } else {
        scheduleBackgroundTask(reconcile, (err) => {
          console.warn("[Customers] auto-approval reconcile failed:", err);
        });
      }
    }
  }

  const approvalSettings = parseCustomerApprovalSettings(
    appSettings?.customerApprovalSettings,
  );
  let formConfigured = isOnboardingFormReviewed(approvalSettings);
  if (!formConfigured) {
    formConfigured = await shopHasMerchantEditedForm(shop);
  }

  return data(
    {
      customers: customersData.customers,
      error: customersData.error,
      analytics,
      analyticsFailed: analytics.failed === true,
      formConfigured,
      query,
      status,
      formType,
      availableFormTypes,
      from,
      to,
      page,
      pageSize,
      totalCount: customersData.totalCount,
    },
    {
      headers: {
        "Server-Timing": `db;dur=${dbMs}`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    }
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const actionType = formData.get("actionType");
  const customerIds = (
    formData.getAll("customerIds[]").length > 0
      ? formData.getAll("customerIds[]")
      : formData.getAll("customerIds")
  ) as string[];

  if (!customerIds.length) {
    return {
      success: false,
      errorKey: "noSelection" as const,
      count: 0,
      actionType,
      activationUrl: null,
    };
  }

  let successCount = 0;
  let lastActivationUrl: string | null = null;
  const errors: string[] = [];

  let shopName = "Store";
  let shopEmail = "";
  if (
    actionType === "DENY" ||
    actionType === "RETRY_REVOCATION" ||
    actionType === "APPROVE" ||
    actionType === "RETRY_APPROVAL" ||
    actionType === "RETRY_GRANT_SYNC"
  ) {
    const meta = await getShopNameAndEmail(admin, session.shop);
    shopName = meta.shopName;
    shopEmail = meta.shopEmail;
  }

  let approvedTags: string[] = [];
  let customDataLabels: Record<string, string> = {};
  if (actionType === "APPROVE" || actionType === "RETRY_APPROVAL") {
    [approvedTags, customDataLabels] = await Promise.all([
      getApprovedTags(session.shop),
      getCustomDataLabelsForShopWithAdmin(session.shop, admin),
    ]);
  }

  let notice: string | null = null;
  for (const id of customerIds) {
    try {
      if (actionType === "APPROVE" || actionType === "RETRY_APPROVAL") {
        const approveRes = await approveCustomer(admin, id, session.shop, session.accessToken ?? "", {
          approvedTags,
          customDataLabels,
          actorType: "merchant_admin",
          flowApprovalMethod: customerIds.length > 1 ? "bulk" : "manual",
          sendNotification: true,
        });
        const activationUrl = approveRes.activationUrl;
        if (activationUrl) lastActivationUrl = activationUrl;
        // Skip duplicate email if the verified company engine already dispatched post-commit email.
        if (!approveRes.notificationHandled) {
          const shopForEmail = session.shop;
          getCustomerNotificationRecipient(admin, shopForEmail, id)
            .then(async (recipient) => {
              if (!recipient.email) return;
              const emailed = await sendApprovalEmail(shopForEmail, recipient.email, {
                shopName,
                shopEmail,
                customerFirstName: recipient.firstName ?? undefined,
                activationUrl: activationUrl ?? undefined,
                eventKey: `approval:${id.startsWith("db-") ? id.slice(3) : id}`,
              });
              if (!emailed.sent && approveRes.shopifyCustomerId) {
                await inviteClassicCustomerIfNotEnabled(
                  admin,
                  shopForEmail,
                  String(approveRes.shopifyCustomerId),
                  { registrationStatus: "approved" },
                );
              }
            })
            .catch((err) => console.error("[Approve] Email send failed:", err));
        }
      } else if (actionType === "RETRY_GRANT_SYNC") {
        const registrationId = id.startsWith("db-")
          ? id.slice(3)
          : String(formData.get("registrationId") || "").trim();
        if (!registrationId) {
          throw new Error("Registration identifier is required to retry checkout grant sync.");
        }
        const grantRes = await syncPendingCheckoutGrantOutbox(admin, {
          shop: session.shop,
          registrationId,
          actorType: "merchant_admin",
          actorId: session.id ?? "merchant-admin",
          shopName,
          shopEmail,
          sendNotification: true,
        });
        if (!grantRes.ok) {
          throw new Error(
            sanitizeDiagnosticMessage(grantRes.safeError || "") ||
              "Checkout grant sync recovery failed.",
          );
        }
        notice = grantRes.recovered
          ? "Checkout grant synchronized and approval finalized."
          : notice;
      } else if (actionType === "DENY" || actionType === "RETRY_REVOCATION") {
        const denyRes = await denyCustomer(admin, id, session.shop, {
          actorType: "merchant_admin",
          flowApprovalMethod: customerIds.length > 1 ? "bulk" : "manual",
          sendNotification: true,
        });
        if (denyRes.safeNotice) {
          notice = denyRes.safeNotice;
        }
        if (!denyRes.notificationHandled) {
          const shopForEmail = session.shop;
          getCustomerNotificationRecipient(admin, shopForEmail, id)
            .then((recipient) => {
              if (!recipient.email) return;
              return sendRejectionEmail(shopForEmail, recipient.email, {
                shopName,
                shopEmail,
                eventKey: `rejection:${id.startsWith("db-") ? id.slice(3) : id}`,
              });
            })
            .catch((err) => console.error("[Deny] Email send failed:", err));
        }
      } else if (actionType === "REFRESH_VERIFICATION") {
        const regId = id.startsWith("db-") ? id.slice(3) : String(formData.get("registrationId") || "").trim();
        if (!regId) {
          throw new Error("Registration identifier is required to refresh verification.");
        }
        const rec = await reconcileCompanyRegistration(admin, {
          shop: session.shop,
          registrationId: regId,
          actorType: "merchant_admin",
          persistFindings: true,
        });
        notice = rec.safeSummary;
      } else if (actionType === "DELETE") {
        const deleteMode = (formData.get("deleteMode") as "shopify" | "app" | "both") || "both";
        await deleteCustomer(admin, id, deleteMode, session.shop);
      }
      successCount++;
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error processing customer ${id}:`, error);
      errors.push(sanitizeDiagnosticMessage(rawMessage) || "");
    }
  }

  const firstError = errors.find((message) => message.trim().length > 0) ?? null;
  if (successCount > 0) {
    invalidateAnalyticsCache(session.shop);
  }
  return {
    // Partial bulk success still surfaces a success toast when any row succeeded.
    success: successCount > 0 || errors.length === 0,
    partial: successCount > 0 && errors.length > 0,
    error: firstError,
    errorKey:
      errors.length > 0 && !firstError
        ? ("operationFailed" as const)
        : firstError
          ? undefined
          : undefined,
    notice,
    count: successCount,
    actionType,
    activationUrl: lastActivationUrl,
  };
};

type OverlayModalElement = HTMLElement & {
  showOverlay?: () => void;
  hideOverlay?: () => void;
};

type ChoiceListElement = HTMLElement & { values?: string[] };

function readChoiceListValues(event: Event): string[] {
  const el = event.currentTarget as ChoiceListElement;
  return Array.isArray(el.values) ? el.values : [];
}

function readFieldValue(event: Event): string {
  const el = event.currentTarget as HTMLInputElement & { value?: string };
  return el.value ?? "";
}

function CustomerMetricCell({
  label,
  value,
  accessibilityLabel,
  onClick,
}: {
  label: string;
  value: number;
  accessibilityLabel: string;
  onClick: () => void;
}) {
  // Official App Home Metrics card cell: s-clickable + s-heading + s-text.
  return (
    <s-clickable
      paddingBlock="small-400"
      paddingInline="small-100"
      borderRadius="base"
      accessibilityLabel={accessibilityLabel}
      onClick={onClick}
    >
      <s-grid gap="small-300">
        <s-heading>{label}</s-heading>
        <s-text type="strong">{value}</s-text>
      </s-grid>
    </s-clickable>
  );
}

function CustomersMetricsSection({
  total,
  pending,
  approved,
  denied,
  onSelectStatus,
  adminUi,
  custUi,
}: {
  total: number;
  pending: number;
  approved: number;
  denied: number;
  onSelectStatus: (status: "all" | "pending" | "approved" | "denied") => void;
  adminUi: AdminUiStrings;
  custUi: CustomersAdminUiStrings;
}) {
  // Official Polaris App Home Metrics card composition (one s-section block).
  return (
    <s-query-container>
      <s-section padding="base" accessibilityLabel={custUi.metricsAria}>
        <s-grid
          gap="small"
          gridTemplateColumns="@container (inline-size <= 400px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
        >
          <CustomerMetricCell
            label={custUi.total}
            value={total}
            accessibilityLabel={custUi.showAll}
            onClick={() => onSelectStatus("all")}
          />
          <s-divider direction="block" />
          <CustomerMetricCell
            label={adminUi.pending}
            value={pending}
            accessibilityLabel={custUi.showPending}
            onClick={() => onSelectStatus("pending")}
          />
          <s-divider direction="block" />
          <CustomerMetricCell
            label={adminUi.approved}
            value={approved}
            accessibilityLabel={custUi.showApproved}
            onClick={() => onSelectStatus("approved")}
          />
          <s-divider direction="block" />
          <CustomerMetricCell
            label={adminUi.rejected}
            value={denied}
            accessibilityLabel={custUi.showRejected}
            onClick={() => onSelectStatus("denied")}
          />
        </s-grid>
      </s-section>
    </s-query-container>
  );
}

function DeleteModeChoices({
  count,
  onPick,
  custUi,
}: {
  count: number;
  onPick: (mode: CustomerDeleteMode) => void;
  custUi: CustomersAdminUiStrings;
}) {
  const who =
    count === 1
      ? custUi.thisCustomer
      : formatCustomersUiString(custUi.selectedCustomers, { count });
  return (
    <s-stack gap="base">
      <s-paragraph>
        {formatCustomersUiString(custUi.deleteHowPrompt, { who })}
      </s-paragraph>
      <s-stack gap="small-200">
        <s-button type="button" variant="secondary" onClick={() => onPick("shopify")}>
          {custUi.deleteShopifyOnly}
        </s-button>
        <s-text color="subdued">{custUi.deleteShopifyOnlyHelp}</s-text>
        <s-button type="button" variant="secondary" onClick={() => onPick("app")}>
          {custUi.deleteAppOnly}
        </s-button>
        <s-text color="subdued">{custUi.deleteAppOnlyHelp}</s-text>
        <s-button type="button" tone="critical" onClick={() => onPick("both")}>
          {custUi.deleteBoth}
        </s-button>
        <s-text color="subdued">{custUi.deleteBothHelp}</s-text>
      </s-stack>
    </s-stack>
  );
}

const STATUS_TAB_VALUES = ["all", "pending", "approved", "denied"] as const;

function statusTabLabels(adminUi: AdminUiStrings): Record<
  (typeof STATUS_TAB_VALUES)[number],
  string
> {
  return {
    all: adminUi.all,
    pending: adminUi.pending,
    approved: adminUi.approved,
    denied: adminUi.rejected,
  };
}

export default function Index() {
  const {
    customers,
    error,
    analytics,
    query: initialQuery,
    status: initialStatus,
    formType: initialFormType,
    availableFormTypes,
    from: initialFrom,
    to: initialTo,
    page: initialPage,
    pageSize,
    totalCount,
    analyticsFailed,
    formConfigured,
  } = useLoaderData<typeof loader>();
  const hydrated = useHydrated();
  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const custUi = useMemo(
    () => getCustomersAdminUiStrings(adminUiLanguage),
    [adminUiLanguage],
  );
  const tabLabels = useMemo(() => statusTabLabels(adminUi), [adminUi]);
  const labels = useMemo(() => columnLabels(adminUi, custUi), [adminUi, custUi]);
  const datePresets = useMemo(
    () => datePresetChoices(adminUi, custUi),
    [adminUi, custUi],
  );
  const mutationFetcher = useFetcher<typeof action>();
  const actionData = mutationFetcher.data;
  const submit = useSubmit();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        revalidator.revalidate();
      }
    };
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("pageshow", refreshIfVisible);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("pageshow", refreshIfVisible);
    };
  }, [revalidator]);
  const [searchParams] = useSearchParams();
  const nav = useCallback(
    (path: string) => mergeEmbedParamsForAppPath(path, searchParams),
    [searchParams],
  );

  const bulkDeleteModalRef = useRef<OverlayModalElement | null>(null);
  const singleDeleteModalRef = useRef<OverlayModalElement | null>(null);
  const denyModalRef = useRef<OverlayModalElement | null>(null);
  const exportModalRef = useRef<OverlayModalElement | null>(null);
  const mutationInFlight =
    mutationFetcher.state === "submitting" ||
    (mutationFetcher.state === "loading" && mutationFetcher.formMethod === "POST");
  const reloadInFlight =
    navigation.state === "loading" &&
    navigation.location?.pathname === "/app/customers";

  const [searchValue, setSearchValue] = useState(initialQuery);
  const [selectedTab, setSelectedTab] = useState(() => {
    switch (initialStatus) {
      case "pending": return 1;
      case "approved": return 2;
      case "denied": return 3;
      default: return 0;
    }
  });
  const [showToast, setShowToast] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDenyModal, setShowDenyModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(DEFAULT_COLUMNS);
  const [columnOrder, setColumnOrder] = useState<ColumnKey[]>(DEFAULT_COLUMN_ORDER);
  const [fromDate, setFromDate] = useState(initialFrom || "");
  const [toDate, setToDate] = useState(initialTo || "");
  const [formTypeFilter, setFormTypeFilter] = useState(() =>
    normalizeFormTypeFilter(initialFormType, availableFormTypes),
  );
  const formTypeFilterChoices = buildFormTypeFilterChoices(
    availableFormTypes,
    custUi,
    adminUi,
  );
  const showFormTypeFilter = availableFormTypes.length > 1;
  const [datePresetSelection, setDatePresetSelection] = useState<DatePreset | "">(() =>
    detectDatePreset(initialFrom || "", initialTo || ""),
  );
  const [draftFromDate, setDraftFromDate] = useState(initialFrom || "");
  const [draftToDate, setDraftToDate] = useState(initialTo || "");
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportScope, setExportScope] = useState<"current" | "all" | "selected">("all");
  const [singleDeleteCustomerId, setSingleDeleteCustomerId] = useState<string | null>(null);
  const [bulkDeleteStep, setBulkDeleteStep] = useState<"choose" | "confirm">("choose");
  const [bulkDeletePendingMode, setBulkDeletePendingMode] = useState<CustomerDeleteMode | null>(null);
  const [singleDeleteStep, setSingleDeleteStep] = useState<"choose" | "confirm">("choose");
  const [singleDeletePendingMode, setSingleDeletePendingMode] = useState<CustomerDeleteMode | null>(null);
  const pendingMutationIdsRef = useRef<string[]>([]);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, "approved" | "denied">>({});
  const [mutationTarget, setMutationTarget] = useState<{
    actionType:
      | "APPROVE"
      | "RETRY_APPROVAL"
      | "RETRY_GRANT_SYNC"
      | "DENY"
      | "RETRY_REVOCATION"
      | "REFRESH_VERIFICATION"
      | "DELETE";
    ids: string[];
  } | null>(null);

  const isCustomerMutationPending = useCallback(
    (
      customerId: string,
      actionType?:
        | "APPROVE"
        | "RETRY_APPROVAL"
        | "RETRY_GRANT_SYNC"
        | "DENY"
        | "RETRY_REVOCATION"
        | "REFRESH_VERIFICATION"
        | "DELETE",
    ) => {
      if (mutationFetcher.state === "idle" || !mutationTarget) return false;
      if (actionType && mutationTarget.actionType !== actionType) return false;
      return mutationTarget.ids.includes(customerId);
    },
    [mutationFetcher.state, mutationTarget]
  );

  useEffect(() => {
    setStatusOverrides({});
  }, [customers]);

  // Keep local filter controls in sync with loader URL state (back/forward, shared links).
  useEffect(() => {
    setSearchValue(initialQuery);
    setFromDate(initialFrom || "");
    setToDate(initialTo || "");
    setDraftFromDate(initialFrom || "");
    setDraftToDate(initialTo || "");
    setDatePresetSelection(detectDatePreset(initialFrom || "", initialTo || ""));
    setFormTypeFilter(normalizeFormTypeFilter(initialFormType, availableFormTypes));
    switch (initialStatus) {
      case "pending":
        setSelectedTab(1);
        break;
      case "approved":
        setSelectedTab(2);
        break;
      case "denied":
        setSelectedTab(3);
        break;
      default:
        setSelectedTab(0);
    }
  }, [
    initialQuery,
    initialStatus,
    initialFrom,
    initialTo,
    initialFormType,
    availableFormTypes,
  ]);

  useEffect(() => {
    const prefs = loadColumnPrefs();
    setVisibleColumns(prefs.visible);
    setColumnOrder(prefs.order);
  }, []);

  const selectedResources = useMemo(() => [...selectedIds], [selectedIds]);

  const pageCustomerIds = useMemo(
    () => (customers as Customer[]).map((c) => c.id),
    [customers],
  );
  const allPageSelected =
    pageCustomerIds.length > 0 && pageCustomerIds.every((id) => selectedIds.has(id));
  const somePageSelected =
    pageCustomerIds.some((id) => selectedIds.has(id)) && !allPageSelected;

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const toggleRowSelected = useCallback((id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleSelectAllOnPage = useCallback(
    (checked: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) pageCustomerIds.forEach((id) => next.add(id));
        else pageCustomerIds.forEach((id) => next.delete(id));
        return next;
      });
    },
    [pageCustomerIds],
  );

  useEffect(() => {
    if (mutationFetcher.state !== "idle") return;
    setMutationTarget(null);
    const data = mutationFetcher.data;
    if (data?.success && (data.count ?? 0) > 0) {
      setShowToast(true);
      const ids = pendingMutationIdsRef.current;
      if (data.actionType === "APPROVE" && ids.length > 0) {
        setStatusOverrides((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = "approved";
          return next;
        });
      } else if (data.actionType === "DENY" && ids.length > 0) {
        setStatusOverrides((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = "denied";
          return next;
        });
      }
      pendingMutationIdsRef.current = [];
      if (data.actionType === "DELETE") {
        clearSelection();
      }
    } else {
      setShowToast(false);
    }
  }, [mutationFetcher.state, mutationFetcher.data, clearSelection]);

  useEffect(() => {
    const el = bulkDeleteModalRef.current;
    if (!el) return;
    if (showDeleteModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showDeleteModal, bulkDeleteStep]);

  useEffect(() => {
    const el = singleDeleteModalRef.current;
    if (!el) return;
    if (singleDeleteCustomerId) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [singleDeleteCustomerId, singleDeleteStep]);

  useEffect(() => {
    const el = denyModalRef.current;
    if (!el) return;
    if (showDenyModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showDenyModal]);

  useEffect(() => {
    const el = exportModalRef.current;
    if (!el) return;
    if (showExportModal) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [showExportModal]);

  const lastCustomerIdsKeyRef = useRef<string | null>(null);
  useEffect(() => {
    // Keep selection across polling/revalidation when the same rows are present.
    // Clear only when the underlying customer ids actually changed.
    const idsKey = (customers as Customer[]).map((c) => c.id).join("|");
    if (lastCustomerIdsKeyRef.current === null) {
      lastCustomerIdsKeyRef.current = idsKey;
      return;
    }
    if (lastCustomerIdsKeyRef.current !== idsKey) {
      clearSelection();
      lastCustomerIdsKeyRef.current = idsKey;
    }
  }, [customers, clearSelection]);

  const buildListFormData = useCallback(
    (overrides: {
      query?: string;
      status?: string;
      formType?: string;
      from?: string;
      to?: string;
      page?: number;
      cursor?: string | null;
      dir?: string | null;
      sync?: boolean;
    } = {}) => {
      const formData = new FormData();
      const tabs = ["all", "pending", "approved", "denied"];
      formData.set("query", overrides.query ?? searchValue);
      formData.set("status", overrides.status ?? tabs[selectedTab]);
      const nextFormType = normalizeFormTypeFilter(
        overrides.formType !== undefined ? overrides.formType : formTypeFilter,
        availableFormTypes,
      );
      if (nextFormType !== "all") formData.set("formType", nextFormType);
      if (overrides.from !== undefined) formData.set("from", overrides.from);
      else if (fromDate) formData.set("from", fromDate);
      if (overrides.to !== undefined) formData.set("to", overrides.to);
      else if (toDate) formData.set("to", toDate);
      formData.set("page", String(overrides.page ?? initialPage));
      formData.set("limit", String(PAGE_SIZE));
      if (overrides.cursor) formData.set("cursor", overrides.cursor);
      if (overrides.dir) formData.set("dir", overrides.dir);
      if (overrides.sync) formData.set("sync", "1");
      return formData;
    },
    [searchValue, selectedTab, formTypeFilter, availableFormTypes, fromDate, toDate, initialPage]
  );

  const handleTabChange = useCallback(
    (selectedTabIndex: number) => {
      setSelectedTab(selectedTabIndex);
      const tabs = ["all", "pending", "approved", "denied"];
      const formData = buildListFormData({ status: tabs[selectedTabIndex], page: 1 });
      submit(formData, { method: "get", action: "/app/customers" });
    },
    [buildListFormData, submit]
  );

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearchValue(value);
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        const formData = buildListFormData({ query: value, page: 1 });
        submit(formData, { method: "get", action: "/app/customers" });
      }, 300);
    },
    [buildListFormData, submit]
  );

  const syncDateFilterDraft = useCallback(() => {
    const preset = detectDatePreset(fromDate, toDate);
    setDatePresetSelection(preset);
    setDraftFromDate(fromDate);
    setDraftToDate(toDate);
  }, [fromDate, toDate]);

  const handleDatePresetChange = useCallback(
    (event: Event) => {
      const selected = readChoiceListValues(event);
      const preset = (selected[0] || "") as DatePreset | "";
      if (!preset) return;

      if (preset === "custom") {
        setDatePresetSelection("custom");
        const today = toLocalDateString(startOfLocalDay());
        const nextFrom = fromDate || today;
        const nextTo = toDate || fromDate || today;
        setDraftFromDate(nextFrom);
        setDraftToDate(nextTo);
        return;
      }

      const range = getDateRangeForPreset(preset);
      setDatePresetSelection(preset);
      setFromDate(range.from);
      setToDate(range.to);
      setDraftFromDate(range.from);
      setDraftToDate(range.to);
      const formData = buildListFormData({ from: range.from, to: range.to, page: 1 });
      submit(formData, { method: "get", action: "/app/customers" });
    },
    [buildListFormData, fromDate, submit, toDate],
  );

  const handleApplyCustomDateFilter = useCallback(() => {
    if (!draftFromDate || !draftToDate) return;
    setFromDate(draftFromDate);
    setToDate(draftToDate);
    setDatePresetSelection("custom");
    const formData = buildListFormData({ from: draftFromDate, to: draftToDate, page: 1 });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [buildListFormData, draftFromDate, draftToDate, submit]);

  const handleClearDateFilter = useCallback(() => {
    setFromDate("");
    setToDate("");
    setDraftFromDate("");
    setDraftToDate("");
    setDatePresetSelection("");
    const formData = buildListFormData({ from: "", to: "", page: 1 });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [buildListFormData, submit]);

  const handleFormTypeFilterChange = useCallback(
    (event: Event) => {
      const selected = readChoiceListValues(event);
      const value = normalizeFormTypeFilter(selected[0], availableFormTypes);
      setFormTypeFilter(value);
      const formData = buildListFormData({ formType: value, page: 1 });
      submit(formData, { method: "get", action: "/app/customers" });
    },
    [availableFormTypes, buildListFormData, submit],
  );

  const handleResetAllFilters = useCallback(() => {
    setSelectedTab(0);
    setSearchValue("");
    setFormTypeFilter("all");
    setFromDate("");
    setToDate("");
    setDraftFromDate("");
    setDraftToDate("");
    setDatePresetSelection("");
    const formData = buildListFormData({
      query: "",
      status: "all",
      formType: "all",
      from: "",
      to: "",
      page: 1,
    });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [buildListFormData, submit]);

  const handlePaginationPrevious = useCallback(() => {
    if (initialPage <= 1) return;
    const first = (customers as Customer[])[0];
    const formData = buildListFormData({
      page: initialPage - 1,
      cursor: first?.registrationId ?? undefined,
      dir: "prev",
    });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [initialPage, customers, buildListFormData, submit]);

  const handlePaginationNext = useCallback(() => {
    const nextStart = initialPage * pageSize + 1;
    if (totalCount < nextStart) return;
    const last = (customers as Customer[])[customers.length - 1];
    const formData = buildListFormData({
      page: initialPage + 1,
      cursor: last?.registrationId ?? undefined,
    });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [initialPage, pageSize, totalCount, customers, buildListFormData, submit]);

  const handleExportCsv = useCallback(
    async (scope: "current" | "all" | "selected") => {
      const params = new URLSearchParams();
      if (searchValue) params.set("query", searchValue);
      const tabs = ["all", "pending", "approved", "denied"];
      params.set("status", tabs[selectedTab]);
      if (showFormTypeFilter && formTypeFilter !== "all") params.set("formType", formTypeFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (scope === "selected" && selectedResources.length > 0) {
        params.set("ids", selectedResources.join(","));
      } else if (scope === "current" && customers.length > 0) {
        const currentIds = (customers as Customer[]).map((c) => c.id);
        params.set("ids", currentIds.join(","));
      }
      const url = `/app/export-customers?${params.toString()}`;
      setShowExportModal(false);
      try {
        const res = await fetch(url, { method: "GET", credentials: "include" });
        const contentType = res.headers.get("Content-Type") || "";
        if (!res.ok || !contentType.includes("text/csv")) {
          shopify.toast.show(custUi.exportFailed, { isError: true });
          return;
        }
        const blob = await res.blob();
        const disposition = res.headers.get("Content-Disposition");
        const match = disposition && /filename="?([^";\n]+)"?/.exec(disposition);
        const filename = match ? match[1].trim() : `customers-export-full-${new Date().toISOString().slice(0, 10)}.csv`;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
      } catch {
        shopify.toast.show(custUi.exportFailed, { isError: true });
      }
    },
    [
      searchValue,
      selectedTab,
      formTypeFilter,
      showFormTypeFilter,
      fromDate,
      toDate,
      selectedResources,
      customers,
      shopify,
      custUi.exportFailed,
    ]
  );

  const handleExportModalExport = useCallback(() => {
    handleExportCsv(exportScope);
  }, [handleExportCsv, exportScope]);

  const visibleColumnValues = useMemo(
    () => COLUMN_KEYS.filter((key) => key !== "action" && visibleColumns[key]),
    [visibleColumns],
  );

  const handleColumnsChoiceChange = useCallback(
    (event: Event) => {
      const selected = new Set(readChoiceListValues(event));
      selected.add("name");
      selected.add("action");
      const next: Record<ColumnKey, boolean> = { ...DEFAULT_COLUMNS };
      for (const key of COLUMN_KEYS) {
        next[key] = key === "action" ? true : selected.has(key);
      }
      setVisibleColumns(next);
      saveColumnPrefs(next, columnOrder);
    },
    [columnOrder],
  );

  const handleResetColumns = useCallback(() => {
    const next = { ...DEFAULT_COLUMNS };
    const order = [...DEFAULT_COLUMN_ORDER];
    setVisibleColumns(next);
    setColumnOrder(order);
    saveColumnPrefs(next, order);
  }, []);

  const handleBulkAction = (actionType: "APPROVE" | "DENY" | "DELETE") => {
    if (actionType === "DELETE") {
      setBulkDeleteStep("choose");
      setBulkDeletePendingMode(null);
      setShowDeleteModal(true);
      return;
    }
    if (actionType === "DENY") {
      setShowDenyModal(true);
      return;
    }
    const formData = new FormData();
    formData.set("actionType", actionType);
    selectedResources.forEach((id: string) => {
      formData.append("customerIds[]", id);
    });
    pendingMutationIdsRef.current = [...selectedResources];
    setMutationTarget({ actionType, ids: [...selectedResources] });
    mutationFetcher.submit(formData, { method: "post" });
  };

  const handleConfirmDeny = () => {
    setShowDenyModal(false);
    const formData = new FormData();
    formData.set("actionType", "DENY");
    selectedResources.forEach((id: string) => {
      formData.append("customerIds[]", id);
    });
    pendingMutationIdsRef.current = [...selectedResources];
    setMutationTarget({ actionType: "DENY", ids: [...selectedResources] });
    mutationFetcher.submit(formData, { method: "post" });
  };

  const handleConfirmDelete = (mode: CustomerDeleteMode) => {
    if (mutationFetcher.state !== "idle" || selectedResources.length === 0) return;
    setShowDeleteModal(false);
    setBulkDeleteStep("choose");
    setBulkDeletePendingMode(null);
    const formData = new FormData();
    formData.set("actionType", "DELETE");
    formData.set("deleteMode", mode);
    selectedResources.forEach((id: string) => {
      formData.append("customerIds[]", id);
    });
    pendingMutationIdsRef.current = [...selectedResources];
    setMutationTarget({ actionType: "DELETE", ids: [...selectedResources] });
    mutationFetcher.submit(formData, { method: "post" });
  };

  const handleSingleApprove = useCallback(
    (id: string) => {
      if (mutationFetcher.state !== "idle") return;
      const formData = new FormData();
      formData.set("actionType", "APPROVE");
      formData.append("customerIds[]", id);
      pendingMutationIdsRef.current = [id];
      setMutationTarget({ actionType: "APPROVE", ids: [id] });
      mutationFetcher.submit(formData, { method: "post" });
    },
    [mutationFetcher],
  );

  const handleSingleDeleteConfirm = useCallback(
    (mode: CustomerDeleteMode) => {
      if (!singleDeleteCustomerId || mutationFetcher.state !== "idle") return;
      setSingleDeleteCustomerId(null);
      setSingleDeleteStep("choose");
      setSingleDeletePendingMode(null);
      const formData = new FormData();
      formData.set("actionType", "DELETE");
      formData.set("deleteMode", mode);
      formData.append("customerIds[]", singleDeleteCustomerId);
      mutationFetcher.submit(formData, { method: "post" });
    },
    [singleDeleteCustomerId, mutationFetcher],
  );

  useEffect(() => {
    if (mutationFetcher.state !== "idle") return;
    if (customers.length > 0 || initialPage <= 1) return;
    if (totalCount <= 0) return;
    const lastValidPage = Math.max(1, Math.ceil(totalCount / pageSize));
    if (initialPage <= lastValidPage) return;
    const formData = buildListFormData({ page: lastValidPage });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [
    mutationFetcher.state,
    customers.length,
    initialPage,
    totalCount,
    pageSize,
    buildListFormData,
    submit,
  ]);

  const denyMsg =
    actionData?.actionType === "DENY" || actionData?.actionType === "RETRY_REVOCATION"
      ? formatCustomersUiString(custUi.toastDenied, { count: actionData?.count ?? 0 })
      : "";
  const activationUrl =
    actionData && "activationUrl" in actionData
      ? (actionData as { activationUrl?: string | null }).activationUrl
      : null;
  const actionNotice =
    actionData && "notice" in actionData
      ? (actionData as { notice?: string | null }).notice
      : null;
  const actionErrorMessage =
    actionData &&
    "errorKey" in actionData &&
    actionData.errorKey === "noSelection"
      ? custUi.noSelectionError
      : actionData &&
          "errorKey" in actionData &&
          actionData.errorKey === "operationFailed"
        ? custUi.operationFailed
        : actionData?.error
          ? actionData.error
          : null;
  const toastMessage =
    actionErrorMessage
      ? actionErrorMessage
      : actionData?.actionType === "APPROVE" || actionData?.actionType === "RETRY_APPROVAL"
        ? activationUrl
          ? formatCustomersUiString(custUi.toastApprovedLogin, {
              count: actionData?.count ?? 0,
            })
          : formatCustomersUiString(custUi.toastApproved, { count: actionData?.count ?? 0 })
        : actionData?.actionType === "RETRY_GRANT_SYNC"
          ? actionNotice || custUi.toastGrantSync
          : actionData?.actionType === "REFRESH_VERIFICATION"
            ? actionNotice || custUi.toastVerification
            : actionData?.actionType === "DELETE"
              ? formatCustomersUiString(custUi.toastDeleted, { count: actionData?.count ?? 0 })
              : actionData?.actionType === "DENY" || actionData?.actionType === "RETRY_REVOCATION"
                ? actionNotice || denyMsg
                : "";

  useEffect(() => {
    if (!showToast) return;
    if (!toastMessage) {
      setShowToast(false);
      return;
    }
    shopify.toast.show(toastMessage, {
      isError: Boolean(actionErrorMessage || actionData?.error),
    });
    setShowToast(false);
  }, [showToast, toastMessage, shopify, actionData?.error, actionErrorMessage]);

  const allSelectedAreApproved =
    selectedResources.length > 0 &&
    selectedResources.every((id) => {
      const c = customers.find((cust: Customer) => cust.id === id);
      return c?.tags?.includes("status:approved") === true;
    });

  const bulkApproveLoading =
    mutationTarget?.actionType === "APPROVE" && mutationFetcher.state !== "idle";
  const bulkDenyLoading = mutationTarget?.actionType === "DENY" && mutationFetcher.state !== "idle";
  const bulkDeleteLoading = mutationTarget?.actionType === "DELETE" && mutationFetcher.state !== "idle";
  const bulkBusy = mutationFetcher.state !== "idle";

  const orderedVisibleColumns = columnOrder.filter((k) =>
    k === "action" ? true : visibleColumns[k],
  );
  const tableColumns =
    orderedVisibleColumns.length > 0 ? orderedVisibleColumns : (["name", "action"] as ColumnKey[]);

  const hasNextPage = initialPage * pageSize < totalCount;

  const handleExportScopeChange = useCallback((event: Event) => {
    const selected = readChoiceListValues(event);
    const next = (selected[0] as "current" | "all" | "selected") || "all";
    setExportScope(next);
  }, []);

  const renderCell = (customer: Customer, columnKey: ColumnKey, detailHref: string) => {
    const {
      id,
      firstName,
      lastName,
      email,
      company,
      phone,
      formType,
      tags,
      createdAt,
      updatedAt,
      approvalState,
      approvalError,
      approvalLeaseExpiresAt,
    } = customer;
    const statusOverride = statusOverrides[id];
    const effectiveTags = statusOverride ? [`status:${statusOverride}`] : tags;
    const isApproved = effectiveTags.includes("status:approved");
    const isDenied = effectiveTags.includes("status:denied");
    const effectiveStatus = isApproved ? "approved" : isDenied ? "denied" : "pending";
    const statusDesc = describeApprovalStatusForAdmin({
      status: effectiveStatus,
      approvalState: statusOverride
        ? statusOverride === "approved"
          ? "verified_approved"
          : "revocation_completed"
        : approvalState,
      approvalError,
      approvalLeaseExpiresAt,
      isCompanyRegistration: formType === "company",
    });
    const isApprovingRow = isCustomerMutationPending(id, "APPROVE");
    const rowActionLocked = bulkBusy || statusDesc.isOperationActive;
    const displayName = `${firstName} ${lastName}`.trim() || email;

    switch (columnKey) {
      case "name":
        return (
          <s-link href={detailHref}>
            <s-text type="strong">{displayName}</s-text>
          </s-link>
        );
      case "email":
        return <s-text>{email}</s-text>;
      case "company":
        return <s-text>{company?.trim() ? company : "—"}</s-text>;
      case "phone":
        return <s-text>{phone?.trim() ? phone : "—"}</s-text>;
      case "formType":
        return <s-text>{formTypeDisplayLabel(formType, custUi)}</s-text>;
      case "status":
        return (
          <s-stack gap="small-400">
            <s-badge tone={statusDesc.badgeTone}>
              {localizeApprovalBadge(statusDesc.badgeLabel, custUi)}
            </s-badge>
            {statusDesc.safeErrorMessage && !isApproved ? (
              <s-text>{statusDesc.safeErrorMessage.slice(0, 90)}</s-text>
            ) : null}
          </s-stack>
        );
      case "dateJoin":
        return <s-text>{formatDisplayDate(createdAt, hydrated)}</s-text>;
      case "dateUpdated":
        return <s-text>{formatDisplayDate(updatedAt || createdAt, hydrated)}</s-text>;
      case "action": {
        const rowActions = planCustomerDashboardRowActions({
          canApprove: statusDesc.canApprove,
          rowActionLocked,
        });
        return (
          <s-stack direction="inline" gap="small-200" alignItems="center">
            {rowActions.map((action) => {
              const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
              if (action.kind === "edit") {
                return (
                  <s-button
                    key={action.kind}
                    type="button"
                    variant="tertiary"
                    icon="edit"
                    accessibilityLabel={custUi.editCustomer}
                    disabled={action.disabled}
                    onClick={(e) => {
                      stop(e);
                      navigate(detailHref);
                    }}
                  />
                );
              }
              if (action.kind === "delete") {
                return (
                  <s-button
                    key={action.kind}
                    type="button"
                    variant="tertiary"
                    icon="delete"
                    accessibilityLabel={custUi.deleteCustomerAria}
                    disabled={action.disabled}
                    onClick={(e) => {
                      stop(e);
                      setSingleDeleteCustomerId(id);
                      setSingleDeleteStep("choose");
                      setSingleDeletePendingMode(null);
                    }}
                  />
                );
              }
              return (
                <s-button
                  key={action.kind}
                  type="button"
                  variant="tertiary"
                  icon="check"
                  accessibilityLabel={
                    isApprovingRow ? custUi.approvingCustomer : custUi.approveCustomerAria
                  }
                  loading={isApprovingRow}
                  disabled={action.disabled}
                  onClick={(e) => {
                    stop(e);
                    if (!statusDesc.canApprove) return;
                    handleSingleApprove(id);
                  }}
                />
              );
            })}
          </s-stack>
        );
      }
      default:
        return null;
    }
  };

  const statusFilterValue = STATUS_TAB_VALUES[selectedTab] ?? "all";
  const dataColumns = tableColumns.filter((key) => key !== "name");
  const hasStatusFilter = statusFilterValue !== "all";
  const hasFormTypeApplied = showFormTypeFilter && formTypeFilter !== "all";
  const hasDateFilter = Boolean(fromDate || toDate);
  const hasSearchFilter = Boolean(searchValue.trim());
  const hasNonSearchFilters = hasStatusFilter || hasFormTypeApplied || hasDateFilter;
  const hasAppliedFilters = hasNonSearchFilters || hasSearchFilter;
  const listView = resolveCustomersListView({
    loading: reloadInFlight && !error && analyticsFailed !== true,
    loadError: Boolean(error),
    analyticsFailed: analyticsFailed === true,
    registrationTotal: analytics.total,
    filteredTotal: totalCount,
    pageResultCount: customers.length,
    hasSearch: hasSearchFilter,
    hasNonSearchFilters,
  });
  const exportEnabled = customersExportEnabled({
    loadError: Boolean(error),
    analyticsFailed: analyticsFailed === true,
    registrationTotal: analytics.total,
  });
  const showOnboardingEmpty = listView === "onboarding";
  const showBlockingState =
    listView === "onboarding" || listView === "error" || listView === "loading";
  const activeFilterCount =
    Number(hasStatusFilter) + Number(hasFormTypeApplied) + Number(hasDateFilter);
  const filterButtonLabel =
    activeFilterCount > 0
      ? formatCustomersUiString(custUi.filterWithCount, { count: activeFilterCount })
      : custUi.filterLabel;

  const handleStatusChoiceChange = useCallback(
    (event: Event) => {
      const selected = readChoiceListValues(event);
      const next = (selected[0] || "all") as (typeof STATUS_TAB_VALUES)[number];
      const index = STATUS_TAB_VALUES.indexOf(next);
      handleTabChange(index < 0 ? 0 : index);
    },
    [handleTabChange],
  );

  const handleClearSearchFilter = useCallback(() => {
    handleSearchChange("");
  }, [handleSearchChange]);

  const handleClearFormTypeFilter = useCallback(() => {
    setFormTypeFilter("all");
    const formData = buildListFormData({ formType: "all", page: 1 });
    submit(formData, { method: "get", action: "/app/customers" });
  }, [buildListFormData, submit]);

  return (
  <s-page heading={adminUi.pageHeading} inlineSize="large">
      {exportEnabled ? (
        <s-button
          slot="secondary-actions"
          type="button"
          variant="secondary"
          icon="export"
          onClick={() => {
            setExportScope("all");
            setShowExportModal(true);
          }}
        >
          {adminUi.exportLabel}
        </s-button>
      ) : null}

      {actionErrorMessage ? (
        <s-banner tone="critical" heading={custUi.actionFailed} dismissible>
          {actionErrorMessage}
        </s-banner>
      ) : null}

      {actionData?.success && actionData?.actionType === "APPROVE" && activationUrl ? (
        <s-banner tone="info" heading={custUi.customerLogin} dismissible>
          <s-paragraph>{custUi.customerLoginBody}</s-paragraph>
          <s-link href={activationUrl} target="_blank">
            {activationUrl}
          </s-link>
        </s-banner>
      ) : null}

      {selectedResources.length === 0 && hasAppliedFilters && !showBlockingState ? (
        <s-stack direction="inline" gap="small-200">
          {hasSearchFilter ? (
            <s-clickable-chip
              removable
              accessibilityLabel={custUi.removeSearchFilterAria}
              onRemove={handleClearSearchFilter}
            >
              Search: {searchValue}
            </s-clickable-chip>
          ) : null}
          {hasStatusFilter ? (
            <s-clickable-chip
              removable
              accessibilityLabel={custUi.removeStatusFilterAria}
              onRemove={() => handleTabChange(0)}
            >
              Status: {tabLabels[statusFilterValue]}
            </s-clickable-chip>
          ) : null}
          {hasFormTypeApplied ? (
            <s-clickable-chip
              removable
              accessibilityLabel={custUi.removeFormTypeFilterAria}
              onRemove={handleClearFormTypeFilter}
            >
              Form type: {formTypeDisplayLabel(formTypeFilter, custUi)}
            </s-clickable-chip>
          ) : null}
          {hasDateFilter ? (
            <s-clickable-chip
              removable
              accessibilityLabel={custUi.removeDateFilterAria}
              onRemove={handleClearDateFilter}
            >
              Date: {dateFilterButtonLabel(fromDate, toDate, adminUi, custUi)}
            </s-clickable-chip>
          ) : null}
          <s-button type="button" variant="tertiary" onClick={handleResetAllFilters}>
            {custUi.clearAllFilters}
          </s-button>
        </s-stack>
      ) : null}

      <s-stack gap="small">
        <CustomersMetricsSection
          total={analytics.total}
          pending={analytics.pending}
          approved={analytics.approved}
          denied={analytics.denied}
          adminUi={adminUi}
          custUi={custUi}
          onSelectStatus={(status) => {
            const index = STATUS_TAB_VALUES.indexOf(status);
            handleTabChange(index < 0 ? 0 : index);
          }}
        />
        {listView === "loading" ? (
          <s-section padding="base" accessibilityLabel={adminUi.loading}>
            <s-stack direction="inline" gap="base" alignItems="center">
              <s-spinner accessibilityLabel={adminUi.loading} />
              <s-text color="subdued">{adminUi.loadingEllipsis}</s-text>
            </s-stack>
          </s-section>
        ) : null}

        {listView === "error" ? (
          <s-section padding="base">
            <s-empty-state heading={custUi.customersLoadError}>
              <s-icon slot="graphic" type="alert-triangle" tone="warning" />
              <s-text slot="subheading">
                {error || custUi.customersLoadErrorBody}
              </s-text>
              <s-button
                slot="primary-action"
                type="button"
                variant="primary"
                loading={revalidator.state !== "idle"}
                onClick={() => revalidator.revalidate()}
              >
                {adminUi.retry}
              </s-button>
            </s-empty-state>
          </s-section>
        ) : null}

        {showOnboardingEmpty ? (
          <s-section padding="base">
            <s-empty-state heading={adminUi.noCustomers}>
              <s-icon slot="graphic" type="person" />
              <s-text slot="subheading">{custUi.emptyOnboardingBody}</s-text>
              <s-button
                slot="primary-action"
                variant="primary"
                href={nav("/app/form-config")}
              >
                {formConfigured ? custUi.viewRegistrationForm : custUi.setUpRegistrationForm}
              </s-button>
              <s-button
                slot="secondary-actions"
                variant="secondary"
                href={nav("/app")}
              >
                {custUi.viewSetupGuide}
              </s-button>
            </s-empty-state>
          </s-section>
        ) : null}

        {!showBlockingState ? (
        <s-section padding="none" accessibilityLabel={custUi.customersTableAria}>
        <s-table
          paginate
          loading={reloadInFlight || mutationInFlight}
          hasPreviousPage={initialPage > 1}
          hasNextPage={hasNextPage}
          onPreviousPage={() => handlePaginationPrevious()}
          onNextPage={() => handlePaginationNext()}
        >
          {/* Official Index table: bulk bar replaces filters while rows are selected. */}
          {selectedResources.length > 0 ? (
            <s-box slot="filters" padding="small" background="strong">
              {/* Keep count + actions together on the left (marked bulk area). */}
              <s-stack direction="inline" gap="base" alignItems="center">
                <s-text type="strong">
                  {formatCustomersUiString(custUi.selectedCount, {
                    count: selectedResources.length,
                  })}
                </s-text>
                <s-button
                  type="button"
                  variant="primary"
                  icon="check-circle"
                  loading={bulkApproveLoading}
                  disabled={bulkBusy && !bulkApproveLoading}
                  onClick={() => handleBulkAction("APPROVE")}
                >
                  {adminUi.approve}
                </s-button>
                <s-button
                  type="button"
                  variant="secondary"
                  icon="x-circle"
                  tone="critical"
                  loading={bulkDenyLoading}
                  disabled={bulkBusy && !bulkDenyLoading}
                  onClick={() => handleBulkAction("DENY")}
                >
                  {allSelectedAreApproved ? custUi.revokeApproval : custUi.rejectRevoke}
                </s-button>
                <s-button
                  type="button"
                  variant="secondary"
                  icon="delete"
                  tone="critical"
                  loading={bulkDeleteLoading}
                  disabled={bulkBusy && !bulkDeleteLoading}
                  onClick={() => handleBulkAction("DELETE")}
                >
                  {adminUi.delete}
                </s-button>
                <s-button
                  type="button"
                  variant="tertiary"
                  icon="x"
                  disabled={bulkBusy}
                  onClick={clearSelection}
                >
                  {custUi.clearSelection}
                </s-button>
              </s-stack>
            </s-box>
          ) : (
            <s-grid
              slot="filters"
              gap="small-200"
              gridTemplateColumns="1fr auto"
            >
              <s-search-field
                label={custUi.searchCustomers}
                name="customerSearch"
                value={searchValue}
                placeholder={custUi.searchPlaceholderAll}
                labelAccessibilityVisibility="exclusive"
                onInput={(e) => handleSearchChange(readFieldValue(e))}
                onChange={(e) => handleSearchChange(readFieldValue(e))}
              />
              <s-stack direction="inline" gap="small-100">
                <s-button
                  type="button"
                  variant="secondary"
                  commandFor="customer-filters-popover"
                  command="--toggle"
                  accessibilityLabel={filterButtonLabel}
                  onClick={syncDateFilterDraft}
                >
                  {filterButtonLabel}
                </s-button>
                <s-popover id="customer-filters-popover" inlineSize="280px">
                  <s-box padding="base">
                    <s-stack gap="base">
                      <s-choice-list
                        label={adminUi.statusFilter}
                        name="statusFilter"
                        values={[statusFilterValue]}
                        onChange={handleStatusChoiceChange}
                      >
                        {STATUS_TAB_VALUES.map((status) => (
                          <s-choice key={status} value={status}>
                            {tabLabels[status]}
                          </s-choice>
                        ))}
                      </s-choice-list>
                      {showFormTypeFilter ? (
                        <s-choice-list
                          label={custUi.formType}
                          name="formTypeFilter"
                          values={[formTypeFilter]}
                          onChange={handleFormTypeFilterChange}
                        >
                          {formTypeFilterChoices.map((choice) => (
                            <s-choice key={choice.value} value={choice.value}>
                              {choice.label}
                            </s-choice>
                          ))}
                        </s-choice-list>
                      ) : null}
                      <s-choice-list
                        label={custUi.dateJoin}
                        name="datePreset"
                        values={datePresetSelection ? [datePresetSelection] : []}
                        onChange={handleDatePresetChange}
                      >
                        {datePresets.map((choice) => (
                          <s-choice key={choice.value} value={choice.value}>
                            {choice.label}
                          </s-choice>
                        ))}
                      </s-choice-list>
                      {datePresetSelection === "custom" ? (
                        <s-stack gap="small-200">
                          <s-date-field
                            label={custUi.fromLabel}
                            name="fromDate"
                            value={draftFromDate}
                            onChange={(e) => setDraftFromDate(readFieldValue(e))}
                          />
                          <s-date-field
                            label={custUi.toLabel}
                            name="toDate"
                            value={draftToDate}
                            onChange={(e) => setDraftToDate(readFieldValue(e))}
                          />
                          <s-button
                            type="button"
                            variant="primary"
                            disabled={!draftFromDate || !draftToDate}
                            onClick={handleApplyCustomDateFilter}
                          >
                            {custUi.applyDates}
                          </s-button>
                        </s-stack>
                      ) : null}
                      <s-stack direction="inline" gap="base">
                        <s-button
                          type="button"
                          variant="primary"
                          commandFor="customer-filters-popover"
                          command="--hide"
                        >
                          {custUi.done}
                        </s-button>
                        <s-button
                          type="button"
                          commandFor="customer-filters-popover"
                          command="--hide"
                          onClick={handleResetAllFilters}
                        >
                          {custUi.clear}
                        </s-button>
                      </s-stack>
                    </s-stack>
                  </s-box>
                </s-popover>
                <s-button
                  type="button"
                  variant="secondary"
                  icon="layout-columns-2"
                  commandFor="edit-columns-popover"
                  command="--toggle"
                  accessibilityLabel={custUi.editColumnsAria}
                />
                <s-popover id="edit-columns-popover" inlineSize="280px">
                  <s-box padding="base">
                    <s-stack gap="small-200">
                      <s-heading>{custUi.chooseColumns}</s-heading>
                      <s-choice-list
                        label={custUi.selectColumnsAria}
                        name="customerColumns"
                        multiple
                        labelAccessibilityVisibility="exclusive"
                        values={[...visibleColumnValues]}
                        onChange={handleColumnsChoiceChange}
                      >
                        {DEFAULT_COLUMN_ORDER.filter((key) => key !== "action").map((key) => (
                          <s-choice key={key} value={key}>
                            {labels[key]}
                          </s-choice>
                        ))}
                      </s-choice-list>
                      <s-stack direction="inline" gap="base">
                        <s-button
                          type="button"
                          variant="primary"
                          commandFor="edit-columns-popover"
                          command="--hide"
                        >
                          {adminUi.save}
                        </s-button>
                        <s-button type="button" onClick={handleResetColumns}>
                          {adminUi.reset}
                        </s-button>
                      </s-stack>
                    </s-stack>
                  </s-box>
                </s-popover>
              </s-stack>
            </s-grid>
          )}

          {listView === "search-empty" || listView === "filter-empty" ? (
            <s-table-body>
              <s-empty-state
                heading={
                  listView === "search-empty"
                    ? custUi.noCustomersFound
                    : custUi.noMatchingCustomers
                }
              >
                <s-icon slot="graphic" type="search" />
                <s-text slot="subheading">
                  {listView === "search-empty" ? custUi.emptyTrySearch : custUi.emptyTryFilters}
                </s-text>
                <s-button
                  slot="primary-action"
                  type="button"
                  variant="primary"
                  onClick={
                    listView === "search-empty" ? handleClearSearchFilter : handleResetAllFilters
                  }
                >
                  {listView === "search-empty" ? custUi.clearSearch : custUi.resetFilters}
                </s-button>
              </s-empty-state>
            </s-table-body>
          ) : customers.length === 0 ? (
            <s-table-body>
              <s-empty-state heading={custUi.noCustomersFound}>
                <s-icon slot="graphic" type="search" />
                <s-text slot="subheading">{custUi.emptyTryFilters}</s-text>
                <s-button
                  slot="primary-action"
                  type="button"
                  variant="primary"
                  onClick={handleResetAllFilters}
                >
                  {custUi.resetFilters}
                </s-button>
              </s-empty-state>
            </s-table-body>
          ) : (
            <>
              <s-table-header-row>
                <s-table-header listSlot="primary">
                  <s-stack direction="inline" gap="small" alignItems="center">
                    <s-checkbox
                      label={custUi.selectAllOnPage}
                      labelAccessibilityVisibility="exclusive"
                      checked={allPageSelected}
                      indeterminate={somePageSelected}
                      onChange={(e) => {
                        const checked = Boolean(
                          (e.currentTarget as unknown as { checked?: boolean }).checked,
                        );
                        handleSelectAllOnPage(checked);
                      }}
                    />
                    <s-text>{custUi.customerHeader}</s-text>
                  </s-stack>
                </s-table-header>
                {dataColumns.map((key) => (
                  <s-table-header
                    key={key}
                    listSlot={
                      key === "status"
                        ? "secondary"
                        : key === "action"
                          ? "inline"
                          : "labeled"
                    }
                  >
                    {labels[key]}
                  </s-table-header>
                ))}
              </s-table-header-row>
              <s-table-body>
                {(customers as Customer[]).map((customer) => {
                  const detailHref = nav(`/app/customers/${encodeURIComponent(customer.id)}`);
                  const rowSelected = selectedIds.has(customer.id);
                  const isApprovingRow = isCustomerMutationPending(customer.id, "APPROVE");
                  const checkboxId = `customer-select-${customer.id}`;
                  const displayName =
                    `${customer.firstName} ${customer.lastName}`.trim() || customer.email;
                  return (
                    <s-table-row key={customer.id}>
                      <s-table-cell>
                        <s-stack direction="inline" gap="small" alignItems="center">
                          <s-checkbox
                            id={checkboxId}
                            label={`Select ${displayName}`}
                            labelAccessibilityVisibility="exclusive"
                            checked={rowSelected}
                            disabled={isApprovingRow}
                            onChange={(e) => {
                              const checked = Boolean(
                                (e.currentTarget as unknown as { checked?: boolean }).checked,
                              );
                              toggleRowSelected(customer.id, checked);
                            }}
                          />
                          <s-link href={detailHref}>{displayName}</s-link>
                        </s-stack>
                      </s-table-cell>
                      {dataColumns.map((columnKey) => (
                        <s-table-cell key={`${customer.id}-${columnKey}`}>
                          {renderCell(customer, columnKey, detailHref)}
                        </s-table-cell>
                      ))}
                    </s-table-row>
                  );
                })}
              </s-table-body>
            </>
          )}
        </s-table>
        </s-section>
        ) : null}
      </s-stack>

      <s-modal
        id="bulk-delete-modal"
        ref={(el) => {
          bulkDeleteModalRef.current = el as OverlayModalElement | null;
        }}
        heading={
          bulkDeleteStep === "confirm" ? custUi.confirmDelete : custUi.deleteCustomers
        }
        onHide={() => {
                    setShowDeleteModal(false);
                    setBulkDeleteStep("choose");
                    setBulkDeletePendingMode(null);
                  }}
      >
        {bulkDeleteStep === "choose" ? (
          <DeleteModeChoices
            count={selectedResources.length}
            custUi={custUi}
            onPick={(mode) => {
              setBulkDeletePendingMode(mode);
              setBulkDeleteStep("confirm");
            }}
          />
        ) : (
          <s-stack gap="base">
            <s-text type="strong">
                {formatCustomersUiString(custUi.bulkDeleteConfirm, {
                  count: selectedResources.length,
                })}
            </s-text>
              {bulkDeletePendingMode ? (
              <s-text color="subdued">
                  {deleteModeConfirmSummary(
                    bulkDeletePendingMode,
                    selectedResources.length,
                    custUi,
                  )}
              </s-text>
              ) : null}
            <s-stack direction="inline" gap="small-200">
              <s-button
                type="button"
                  onClick={() => {
                    setBulkDeleteStep("choose");
                    setBulkDeletePendingMode(null);
                  }}
                >
                  {adminUi.back}
              </s-button>
              <s-button
                type="button"
                  variant="primary"
                  tone="critical"
                  disabled={!bulkDeletePendingMode}
                  onClick={() => {
                    if (bulkDeletePendingMode) handleConfirmDelete(bulkDeletePendingMode);
                  }}
                >
                  {custUi.confirmDelete}
              </s-button>
            </s-stack>
          </s-stack>
        )}
      </s-modal>

      <s-modal
        id="single-delete-modal"
        ref={(el) => {
          singleDeleteModalRef.current = el as OverlayModalElement | null;
        }}
        heading={
          singleDeleteStep === "confirm" ? custUi.confirmDelete : custUi.deleteThisCustomer
        }
        onHide={() => {
          setSingleDeleteCustomerId(null);
          setSingleDeleteStep("choose");
          setSingleDeletePendingMode(null);
        }}
      >
        {singleDeleteStep === "choose" ? (
          <DeleteModeChoices
            count={1}
            custUi={custUi}
            onPick={(mode) => {
              setSingleDeletePendingMode(mode);
              setSingleDeleteStep("confirm");
            }}
          />
        ) : (
          <s-stack gap="base">
            <s-text type="strong">{custUi.singleDeleteConfirm}</s-text>
            {singleDeletePendingMode ? (
              <s-text color="subdued">
                {deleteModeConfirmSummary(singleDeletePendingMode, 1, custUi)}
              </s-text>
            ) : null}
            <s-stack direction="inline" gap="small-200">
              <s-button
                type="button"
                onClick={() => {
                  setSingleDeleteStep("choose");
                  setSingleDeletePendingMode(null);
                }}
              >
                {adminUi.back}
              </s-button>
              <s-button
                type="button"
                variant="primary"
                tone="critical"
                disabled={!singleDeletePendingMode}
                onClick={() => {
                  if (singleDeletePendingMode) handleSingleDeleteConfirm(singleDeletePendingMode);
                }}
              >
                {custUi.confirmDelete}
              </s-button>
            </s-stack>
          </s-stack>
        )}
      </s-modal>

      <s-modal
        id="deny-customers-modal"
        ref={(el) => {
          denyModalRef.current = el as OverlayModalElement | null;
        }}
        heading={custUi.rejectCustomers}
        onHide={() => setShowDenyModal(false)}
      >
        <s-stack gap="base">
          <s-paragraph>
            {formatCustomersUiString(custUi.denyModalBody, {
              count: selectedResources.length,
            })}
          </s-paragraph>
          <s-stack direction="inline" gap="small-200">
            <s-button type="button" onClick={() => setShowDenyModal(false)}>
              {custUi.yesCancel}
            </s-button>
            <s-button type="button" tone="critical" onClick={handleConfirmDeny}>
              {custUi.yesReject}
            </s-button>
          </s-stack>
        </s-stack>
      </s-modal>

      <s-modal
        id="export-customers-modal"
        ref={(el) => {
          exportModalRef.current = el as OverlayModalElement | null;
        }}
        heading={custUi.exportCustomers}
        onHide={() => setShowExportModal(false)}
      >
        <s-stack gap="base">
          <s-text color="subdued">{custUi.exportScopeHelp}</s-text>
          <s-choice-list
            label={custUi.exportScopeLabel}
            name="exportScope"
            values={[exportScope]}
            onChange={handleExportScopeChange}
          >
            <s-choice value="current">{custUi.exportCurrentPage}</s-choice>
            <s-choice value="all">{custUi.exportAll}</s-choice>
            <s-choice value="selected" disabled={selectedResources.length === 0}>
              {formatCustomersUiString(custUi.exportSelectedCount, {
                count: selectedResources.length,
              })}
            </s-choice>
          </s-choice-list>
          <s-stack direction="inline" gap="small-200">
            <s-button type="button" onClick={() => setShowExportModal(false)}>
              {adminUi.cancel}
            </s-button>
            <s-button type="button" variant="primary" onClick={handleExportModalExport}>
              {adminUi.exportLabel}
            </s-button>
          </s-stack>
        </s-stack>
      </s-modal>
  </s-page>
  );
}