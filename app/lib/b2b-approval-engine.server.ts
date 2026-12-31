/**
 * Phase 04: Shared Verified B2B Company Approval, Reconciliation, Revocation & Safe Retry Engine.
 *
 * Single authoritative orchestration service used by ALL manual, list, detail, bulk, and
 * automatic company approval/revocation paths.
 *
 * Core Safety Invariants:
 * 1. Strict tenant ownership (`shop` + `registrationId`) enforced on every read & write.
 * 2. Atomic lease locking + version fencing (`approvalOperationId`, `approvalVersion`, `approvalLeaseExpiresAt`).
 * 3. Zero long-running DB transactions held across external Shopify API calls.
 * 4. Explicit ordering-capable role verification (`"Ordering only"` / `"Location admin"`) with pagination —
 *    NEVER falls back to an arbitrary contact role.
 * 5. Safe existing company matching — NEVER picks `companyContactProfiles[0]` blindly, NEVER overwrites
 *    unrelated existing companies, and stops in `manual_review_required` when company identity is ambiguous.
 * 6. Independent Shopify re-query (`verification_in_progress`) BEFORE committing `status = "approved"`.
 * 7. Approval/rejection emails fire ONLY AFTER verified DB commit, with idempotency tracking.
 * 8. Scoped revocation — revokes ONLY Approvefy-granted role assignments and approval tags,
 *    preserves unrelated permissions/tags/contacts, and NEVER deletes a shared company.
 */

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  inviteClassicCustomerIfNotEnabled,
  resolveClassicCustomerActivation,
} from "./classic-account-activation.server";
import {
  activateNewClassicCustomerWithStoredPassword,
  assertStoredRegistrationPasswordUsable,
} from "./legacy-password-approval.server";
import { isStoredRegistrationPassword } from "./legacy-password-workflow";
import {
  advanceFencedApprovalOperation,
  claimApprovalOperationLease,
  getB2bAccessSettingsForShop,
  normalizeShopifyCustomerIdentifiers,
  normalizeTenantShop,
  readRegistrationCompanyIds,
  readRegistrationType,
  type ApprovalOperationLease,
} from "./b2b-persistence.server";
import {
  B2bApprovalEngineError,
  classifyAndSanitizeShopifyError,
  normalizeApprovalState,
  readWorkflowMeta,
  sanitizeDiagnosticMessage,
  shopifyCompanyExternalIdsEqual,
  toShopifyCompanyExternalId,
  writeWorkflowMeta,
  type ApprovalErrorCode,
  type ApprovalState,
  type ApprovefyV2WorkflowMeta,
  type CandidateCompanySummary,
  type NotificationDeliveryStatus,
} from "./b2b-approval-state";
import {
  appendApprovalAuditLog,
  type AuditActorType,
} from "./approval-audit.server";
import {
  readB2bCompanyAdminSettings,
  writeB2bCompanyAdminSettings,
  type B2bTaxSetting,
} from "./b2b-company-admin-settings";
import {
  extractFormCustomerTagsFromCustomData,
  FORM_TYPE_CUSTOM_DATA_KEY,
  mergeUniqueCustomerTags,
} from "./form-customer-tags";
import { sendApprovalEmail } from "./approval-email.server";
import { sendRejectionEmail } from "./rejection-email.server";
import { getShopNameAndEmail } from "./shop-meta.server";
import { getRegistrationFormFieldsForRegistration } from "./form-config-labels.server";
import { syncCompanyTaxInformationToShopify } from "./company-tax-information.server";
import { applyCatalogAssignment } from "./b2b-catalog-assignment.server";
import { writeCatalogAssignmentRecord } from "./b2b-catalog-assignment";
import {
  publishVerifiedCheckoutApprovalGrant,
  revokeCheckoutApprovalGrantInShopify,
  verifyCustomerCheckoutGrantInShopify,
} from "./b2b-checkout-grants.server";

export type EngineAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export interface NotificationAdapter {
  sendApproval: (params: {
    shop: string;
    email: string;
    firstName: string;
    shopName: string;
    shopEmail: string;
    activationUrl?: string | null;
    locale?: string | null;
    eventKey?: string | null;
  }) => Promise<{ sent: boolean; reason?: string }>;
  sendRejection: (params: {
    shop: string;
    email: string;
    firstName: string;
    shopName: string;
    shopEmail: string;
    locale?: string | null;
    eventKey?: string | null;
  }) => Promise<{ sent: boolean; reason?: string }>;
}

const DEFAULT_NOTIFICATION_ADAPTER: NotificationAdapter = {
  async sendApproval({ shop, email, firstName, shopName, shopEmail, activationUrl, locale, eventKey }) {
    return sendApprovalEmail(shop, email, {
      shopName,
      shopEmail,
      customerFirstName: firstName || "Customer",
      activationUrl: activationUrl ?? undefined,
      locale: locale ?? undefined,
      eventKey: eventKey ?? undefined,
    });
  },
  async sendRejection({ shop, email, firstName, shopName, shopEmail, locale, eventKey }) {
    return sendRejectionEmail(shop, email, {
      shopName,
      shopEmail,
      customerFirstName: firstName || "Customer",
      locale: locale ?? undefined,
      eventKey: eventKey ?? undefined,
    });
  },
};

// ─── Explicit Ordering Role Identification (NO arbitrary fallback) ───

const EXPLICIT_ORDERING_ONLY_NAMES = new Set(["ordering only", "ordering_only"]);
const EXPLICIT_LOCATION_ADMIN_NAMES = new Set(["location admin", "location_admin"]);

export function isVerifiedOrderingRoleName(name: string | null | undefined): boolean {
  const n = (name || "").trim().toLowerCase().replace(/\s+/g, " ");
  return EXPLICIT_ORDERING_ONLY_NAMES.has(n) || EXPLICIT_LOCATION_ADMIN_NAMES.has(n);
}

export function selectExplicitOrderingRole(
  roles: Array<{ id: string; name: string }>,
  defaultRole: { id?: string; name?: string } | null | undefined,
  preferred: "ORDERING_ONLY" | "LOCATION_ADMIN" = "ORDERING_ONLY",
): { id: string; name: string } | null {
  const cleanRoles = roles
    .map((r) => ({ id: (r.id || "").trim(), name: (r.name || "").trim() }))
    .filter((r) => r.id && isVerifiedOrderingRoleName(r.name));

  const preferredSet =
    preferred === "LOCATION_ADMIN"
      ? EXPLICIT_LOCATION_ADMIN_NAMES
      : EXPLICIT_ORDERING_ONLY_NAMES;

  const exactPreferred = cleanRoles.find((r) =>
    preferredSet.has(r.name.toLowerCase().replace(/\s+/g, " ")),
  );
  if (exactPreferred) return exactPreferred;

  if (
    defaultRole?.id?.trim() &&
    isVerifiedOrderingRoleName(defaultRole.name)
  ) {
    return {
      id: defaultRole.id.trim(),
      name: (defaultRole.name || "").trim(),
    };
  }

  return cleanRoles[0] ?? null;
}

// ─── Shopify GraphQL Helper Wrappers ───

async function runGraphql<T = Record<string, unknown>>(
  admin: EngineAdminGraphQL,
  query: string,
  variables?: Record<string, unknown>,
): Promise<{ data?: T; errors?: Array<{ message?: string; extensions?: Record<string, unknown> }> }> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  if (res && typeof res.ok === "boolean" && !res.ok && res.status >= 400) {
    const bodyText = typeof res.text === "function" ? await res.text().catch(() => "") : "";
    throw new Error(`Shopify GraphQL HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    data?: T;
    errors?: Array<{ message?: string; extensions?: Record<string, unknown> }>;
  };
  return json ?? {};
}

/**
 * Shopify returns HTTP 200 with top-level `errors` when a Protected Customer Data
 * *field* is redacted (email/phone/address). Those are not fatal for operations that
 * only need Customer id/tags/company links. Object-level denial
 * ("not approved to access the Customer object") remains fatal.
 */
function isProtectedCustomerFieldRedactionError(
  error: { message?: string; extensions?: Record<string, unknown> } | undefined,
): boolean {
  const message = String(error?.message ?? "").toLowerCase();
  if (!message) return false;
  if (message.includes("not approved to access the customer object")) return false;
  if (message.includes("not approved to access protected customer data") && !message.includes("field")) {
    return false;
  }
  return (
    message.includes("not approved to use the") ||
    message.includes("not approved to use") ||
    String(error?.extensions?.requiredAccess ?? "")
      .toLowerCase()
      .includes("before using the")
  );
}

function assertNoTopLevelErrors(
  errors: Array<{ message?: string; extensions?: Record<string, unknown> }> | undefined,
  fallback: string,
): void {
  if (!errors?.length) return;
  const fatal = errors.filter((e) => !isProtectedCustomerFieldRedactionError(e));
  if (!fatal.length) return;
  const msg = fatal.map((e) => e.message).filter(Boolean).join("; ") || fallback;
  throw new Error(msg);
}

function assertNoUserErrors(
  userErrors: Array<{ field?: string[]; message?: string; code?: string }> | undefined,
  fallback: string,
): void {
  if (!userErrors?.length) return;
  const msg = userErrors.map((e) => e.message).filter(Boolean).join("; ") || fallback;
  throw new Error(msg);
}

function isProtectedCustomerDataMessage(errors: unknown): boolean {
  try {
    const text =
      typeof errors === "string"
        ? errors
        : Array.isArray(errors)
          ? errors
              .map((entry) =>
                typeof entry === "object" && entry && "message" in entry
                  ? String((entry as { message?: string }).message ?? "")
                  : String(entry),
              )
              .join(" ")
          : JSON.stringify(errors ?? "");
    const lower = text.toLowerCase();
    return (
      lower.includes("not approved to use") ||
      lower.includes("protected customer data") ||
      lower.includes("protected-customer-data")
    );
  } catch {
    return false;
  }
}

function isEmailTakenUserError(
  userErrors: Array<{ field?: string[]; message?: string }> | undefined,
): boolean {
  const text = (userErrors ?? []).map((e) => e.message ?? "").join(" ").toLowerCase();
  return text.includes("email") && (text.includes("already been taken") || text.includes("already in use"));
}

function writeCatalogFailure(customData: Record<string, unknown>, err: unknown): void {
  writeCatalogAssignmentRecord(customData, {
    syncStatus: "failed",
    lastError: err instanceof Error ? err.message : "Catalog assignment failed.",
    verifiedAt: null,
  });
}

function cloneCustomData(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ...(raw as Record<string, unknown>) };
  }
  return {};
}

function normalizeNameForMatch(value: string | null | undefined): string {
  return (value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function escapeShopifySearchLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function b2bTaxSettingToExempt(taxSetting: B2bTaxSetting): boolean {
  return taxSetting === "dont_collect_tax";
}

// ─── Paginated Shopify B2B Read Queries ───

interface ShopifyCustomerSnapshot {
  id: string;
  email: string | null;
  tags: string[];
  companyContactProfiles: Array<{
    id: string;
    company: {
      id: string;
      name: string;
      externalId: string | null;
      locations: Array<{ id: string; name: string }>;
    };
  }>;
}

async function fetchCustomerWithCompanyProfiles(
  admin: EngineAdminGraphQL,
  customerGid: string,
): Promise<ShopifyCustomerSnapshot | null> {
  const json = await runGraphql<{
    customer?: {
      id?: string;
      tags?: string[] | string;
      companyContactProfiles?: Array<{
        id?: string;
        company?: {
          id?: string;
          name?: string;
          externalId?: string | null;
          locations?: {
            nodes?: Array<{ id?: string; name?: string }>;
            edges?: Array<{ node?: { id?: string; name?: string } }>;
          };
        };
      }>;
    } | null;
  }>(
    admin,
    `#graphql
    query V2CustomerCompanyProfiles($id: ID!) {
      customer(id: $id) {
        id
        tags
        companyContactProfiles {
          id
          company {
            id
            name
            externalId
            locations(first: 25) {
              nodes {
                id
                name
              }
            }
          }
        }
      }
    }`,
    { id: customerGid },
  );
  assertNoTopLevelErrors(json.errors, "Could not load Shopify customer.");
  const c = json.data?.customer;
  if (!c?.id) return null;
  const rawTags = c.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).trim()).filter(Boolean)
    : typeof rawTags === "string"
      ? rawTags.split(",").map((t) => t.trim()).filter(Boolean)
      : [];

  const profiles = (c.companyContactProfiles ?? [])
    .map((p) => {
      const comp = p.company;
      if (!p.id || !comp?.id) return null;
      const locNodes =
        comp.locations?.nodes ??
        (comp.locations?.edges ?? []).map((e) => e.node).filter(Boolean);
      return {
        id: p.id.trim(),
        company: {
          id: comp.id.trim(),
          name: (comp.name || "").trim(),
          externalId: comp.externalId?.trim() || null,
          locations: (locNodes ?? [])
            .filter((l): l is { id: string; name?: string } => Boolean(l?.id))
            .map((l) => ({ id: l.id.trim(), name: (l.name || "").trim() })),
        },
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  return {
    id: c.id.trim(),
    // Never select Customer.email here — Level 2 PCD; registration email is the source of truth.
    email: null,
    tags,
    companyContactProfiles: profiles,
  };
}

/**
 * Resolve Shopify customers by email search without reading the protected `email` field.
 * Shopify's `email:"..."` search already scopes results; when PCD email reads are denied,
 * a single hit is treated as the match. Multiple hits require manual review.
 */
async function findCustomersByExactEmail(
  admin: EngineAdminGraphQL,
  email: string,
): Promise<Array<{ id: string; email: string }>> {
  const clean = email.trim();
  if (!clean) return [];
  const json = await runGraphql<{
    customers?: {
      edges?: Array<{ node?: { id?: string } }>;
      nodes?: Array<{ id?: string }>;
    };
  }>(
    admin,
    `#graphql
    query V2CustomersByEmail($query: String!) {
      customers(first: 25, query: $query) {
        edges {
          node {
            id
          }
        }
      }
    }`,
    { query: `email:"${escapeShopifySearchLiteral(clean)}"` },
  );
  assertNoTopLevelErrors(json.errors, "Could not look up customer by email.");
  const nodes =
    json.data?.customers?.nodes ??
    (json.data?.customers?.edges ?? []).map((e) => e.node);
  const lower = clean.toLowerCase();
  return (nodes ?? [])
    .filter((n): n is { id: string } => Boolean(n?.id))
    .map((n) => ({ id: n.id.trim(), email: lower }));
}

interface ShopifyCompanyFullSnapshot {
  id: string;
  name: string;
  externalId: string | null;
  contactCount: number | null;
  orderCount: number | null;
  mainContactId: string | null;
  defaultRole: { id: string; name: string } | null;
  contactRoles: Array<{ id: string; name: string }>;
  locations: Array<{ id: string; name: string }>;
  contacts: Array<{ id: string; customerId: string | null; customerEmail: string | null }>;
}

async function fetchCompanyFullSnapshot(
  admin: EngineAdminGraphQL,
  companyGid: string,
): Promise<ShopifyCompanyFullSnapshot | null> {
  const firstJson = await runGraphql<{
    company?: {
      id?: string;
      name?: string;
      externalId?: string | null;
      contactCount?: number | null;
      ordersCount?: { count?: number | null } | null;
      orderCount?: number | null;
      mainContact?: { id?: string } | null;
      defaultRole?: { id?: string; name?: string } | null;
      contactRoles?: {
        nodes?: Array<{ id?: string; name?: string }>;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      };
      locations?: {
        nodes?: Array<{ id?: string; name?: string }>;
        edges?: Array<{ node?: { id?: string; name?: string } }>;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      };
      contacts?: {
        nodes?: Array<{ id?: string; customer?: { id?: string } | null }>;
        edges?: Array<{
          node?: { id?: string; customer?: { id?: string } | null };
        }>;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      };
    } | null;
  }>(
    admin,
    `#graphql
    query V2CompanySnapshot($id: ID!) {
      company(id: $id) {
        id
        name
        externalId
        contactCount
        ordersCount {
          count
        }
        mainContact {
          id
        }
        defaultRole {
          id
          name
        }
        contactRoles(first: 50) {
          nodes {
            id
            name
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
        locations(first: 50) {
          nodes {
            id
            name
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
        contacts(first: 50) {
          nodes {
            id
            customer {
              id
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    }`,
    { id: companyGid },
  );
  assertNoTopLevelErrors(firstJson.errors, "Could not load Shopify company.");
  const comp = firstJson.data?.company;
  if (!comp?.id) return null;

  const contactRoles: Array<{ id: string; name: string }> = [];
  for (const r of comp.contactRoles?.nodes ?? []) {
    if (r?.id) contactRoles.push({ id: r.id.trim(), name: (r.name || "").trim() });
  }
  let roleCursor = comp.contactRoles?.pageInfo?.hasNextPage
    ? comp.contactRoles.pageInfo.endCursor ?? null
    : null;
  let guard = 0;
  while (roleCursor && guard < 10) {
    guard += 1;
    const nextRes = await runGraphql<{
      company?: {
        contactRoles?: {
          nodes?: Array<{ id?: string; name?: string }>;
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        };
      };
    }>(
      admin,
      `#graphql
      query V2CompanyContactRolesPage($id: ID!, $after: String) {
        company(id: $id) {
          contactRoles(first: 50, after: $after) {
            nodes {
              id
              name
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }`,
      { id: companyGid, after: roleCursor },
    );
    assertNoTopLevelErrors(nextRes.errors, "Could not paginate company contact roles.");
    for (const r of nextRes.data?.company?.contactRoles?.nodes ?? []) {
      if (r?.id) contactRoles.push({ id: r.id.trim(), name: (r.name || "").trim() });
    }
    roleCursor = nextRes.data?.company?.contactRoles?.pageInfo?.hasNextPage
      ? nextRes.data.company.contactRoles.pageInfo.endCursor ?? null
      : null;
  }

  const locations: Array<{ id: string; name: string }> = [];
  const rawLocs =
    comp.locations?.nodes ?? (comp.locations?.edges ?? []).map((e) => e.node);
  for (const l of rawLocs ?? []) {
    if (l?.id) locations.push({ id: l.id.trim(), name: (l.name || "").trim() });
  }
  let locCursor = comp.locations?.pageInfo?.hasNextPage
    ? comp.locations.pageInfo.endCursor ?? null
    : null;
  guard = 0;
  while (locCursor && guard < 10) {
    guard += 1;
    const nextRes = await runGraphql<{
      company?: {
        locations?: {
          nodes?: Array<{ id?: string; name?: string }>;
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        };
      };
    }>(
      admin,
      `#graphql
      query V2CompanyLocationsPage($id: ID!, $after: String) {
        company(id: $id) {
          locations(first: 50, after: $after) {
            nodes {
              id
              name
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }`,
      { id: companyGid, after: locCursor },
    );
    assertNoTopLevelErrors(nextRes.errors, "Could not paginate company locations.");
    for (const l of nextRes.data?.company?.locations?.nodes ?? []) {
      if (l?.id) locations.push({ id: l.id.trim(), name: (l.name || "").trim() });
    }
    locCursor = nextRes.data?.company?.locations?.pageInfo?.hasNextPage
      ? nextRes.data.company.locations.pageInfo.endCursor ?? null
      : null;
  }

  const contacts: Array<{ id: string; customerId: string | null; customerEmail: string | null }> = [];
  const rawContacts =
    comp.contacts?.nodes ?? (comp.contacts?.edges ?? []).map((e) => e.node);
  for (const ct of rawContacts ?? []) {
    if (ct?.id) {
      contacts.push({
        id: ct.id.trim(),
        customerId: ct.customer?.id?.trim() || null,
        customerEmail: null,
      });
    }
  }
  let contactCursor = comp.contacts?.pageInfo?.hasNextPage
    ? comp.contacts.pageInfo.endCursor ?? null
    : null;
  guard = 0;
  while (contactCursor && guard < 10) {
    guard += 1;
    const nextRes = await runGraphql<{
      company?: {
        contacts?: {
          nodes?: Array<{ id?: string; customer?: { id?: string } | null }>;
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        };
      };
    }>(
      admin,
      `#graphql
      query V2CompanyContactsPage($id: ID!, $after: String) {
        company(id: $id) {
          contacts(first: 50, after: $after) {
            nodes {
              id
              customer {
                id
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }`,
      { id: companyGid, after: contactCursor },
    );
    assertNoTopLevelErrors(nextRes.errors, "Could not paginate company contacts.");
    for (const ct of nextRes.data?.company?.contacts?.nodes ?? []) {
      if (ct?.id) {
        contacts.push({
          id: ct.id.trim(),
          customerId: ct.customer?.id?.trim() || null,
          customerEmail: null,
        });
      }
    }
    contactCursor = nextRes.data?.company?.contacts?.pageInfo?.hasNextPage
      ? nextRes.data.company.contacts.pageInfo.endCursor ?? null
      : null;
  }

  return {
    id: comp.id.trim(),
    name: (comp.name || "").trim(),
    externalId: comp.externalId?.trim() || null,
    contactCount: typeof comp.contactCount === "number" ? comp.contactCount : contacts.length,
    orderCount:
      typeof comp.ordersCount?.count === "number"
        ? comp.ordersCount.count
        : typeof comp.orderCount === "number"
          ? comp.orderCount
          : null,
    mainContactId: comp.mainContact?.id?.trim() || null,
    defaultRole: comp.defaultRole?.id
      ? { id: comp.defaultRole.id.trim(), name: (comp.defaultRole.name || "").trim() }
      : null,
    contactRoles,
    locations,
    contacts,
  };
}

async function searchCompaniesByQuery(
  admin: EngineAdminGraphQL,
  searchQuery: string,
): Promise<
  Array<{
    id: string;
    name: string;
    externalId: string | null;
    contactCount: number | null;
    locations: Array<{ id: string; name: string }>;
    contacts: Array<{ id: string; customerId: string | null }>;
  }>
> {
  const json = await runGraphql<{
    companies?: {
      nodes?: Array<{
        id?: string;
        name?: string;
        externalId?: string | null;
        contactCount?: number | null;
        locations?: { nodes?: Array<{ id?: string; name?: string }> };
        contacts?: { nodes?: Array<{ id?: string; customer?: { id?: string } | null }> };
      }>;
      edges?: Array<{
        node?: {
          id?: string;
          name?: string;
          externalId?: string | null;
          contactCount?: number | null;
          locations?: { nodes?: Array<{ id?: string; name?: string }> };
          contacts?: { nodes?: Array<{ id?: string; customer?: { id?: string } | null }> };
        };
      }>;
    };
  }>(
    admin,
    `#graphql
    query V2CompaniesSearch($query: String!) {
      companies(first: 25, query: $query) {
        nodes {
          id
          name
          externalId
          contactCount
          locations(first: 10) {
            nodes {
              id
              name
            }
          }
          contacts(first: 10) {
            nodes {
              id
              customer {
                id
              }
            }
          }
        }
      }
    }`,
    { query: searchQuery },
  );
  assertNoTopLevelErrors(json.errors, "Could not search Shopify companies.");
  const nodes =
    json.data?.companies?.nodes ??
    (json.data?.companies?.edges ?? []).map((e) => e.node);
  return (nodes ?? [])
    .filter((n): n is NonNullable<typeof n> => Boolean(n?.id))
    .map((n) => ({
      id: n.id!.trim(),
      name: (n.name || "").trim(),
      externalId: n.externalId?.trim() || null,
      contactCount: typeof n.contactCount === "number" ? n.contactCount : null,
      locations: (n.locations?.nodes ?? [])
        .filter((l): l is { id: string; name?: string } => Boolean(l?.id))
        .map((l) => ({ id: l.id.trim(), name: (l.name || "").trim() })),
      contacts: (n.contacts?.nodes ?? [])
        .filter((c): c is { id: string; customer?: { id?: string } | null } => Boolean(c?.id))
        .map((c) => ({ id: c.id.trim(), customerId: c.customer?.id?.trim() || null })),
    }));
}

export interface CompanyContactVerificationSnapshot {
  id: string;
  companyId: string;
  companyName: string;
  customerId: string | null;
  customerEmail: string | null;
  roleAssignments: Array<{
    id: string;
    companyId: string | null;
    companyLocationId: string;
    roleId: string;
    roleName: string;
  }>;
}

/**
 * Queries a CompanyContact and paginates ALL its roleAssignments (no truncation at 10!).
 */
export async function fetchCompanyContactVerificationSnapshot(
  admin: EngineAdminGraphQL,
  companyContactId: string,
): Promise<CompanyContactVerificationSnapshot | null> {
  const firstJson = await runGraphql<{
    companyContact?: {
      id?: string;
      company?: { id?: string; name?: string } | null;
      customer?: { id?: string } | null;
      roleAssignments?: {
        nodes?: Array<{
          id?: string;
          company?: { id?: string } | null;
          companyLocation?: { id?: string } | null;
          role?: { id?: string; name?: string } | null;
        }>;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      };
    } | null;
  }>(
    admin,
    `#graphql
    query V2CompanyContactVerify($id: ID!) {
      companyContact(id: $id) {
        id
        company {
          id
          name
        }
        customer {
          id
        }
        roleAssignments(first: 50) {
          nodes {
            id
            company {
              id
            }
            companyLocation {
              id
            }
            role {
              id
              name
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    }`,
    { id: companyContactId },
  );
  assertNoTopLevelErrors(firstJson.errors, "Could not verify company contact in Shopify.");
  const cc = firstJson.data?.companyContact;
  if (!cc?.id || !cc.company?.id) return null;

  const assignments: CompanyContactVerificationSnapshot["roleAssignments"] = [];
  const pushNodes = (
    nodes:
      | Array<{
          id?: string;
          company?: { id?: string } | null;
          companyLocation?: { id?: string } | null;
          role?: { id?: string; name?: string } | null;
        }>
      | undefined,
  ) => {
    for (const n of nodes ?? []) {
      if (!n?.id || !n.companyLocation?.id) continue;
      assignments.push({
        id: n.id.trim(),
        companyId: n.company?.id?.trim() || cc.company?.id?.trim() || null,
        companyLocationId: n.companyLocation.id.trim(),
        roleId: n.role?.id?.trim() || "",
        roleName: (n.role?.name || "").trim(),
      });
    }
  };
  pushNodes(cc.roleAssignments?.nodes);

  let cursor = cc.roleAssignments?.pageInfo?.hasNextPage
    ? cc.roleAssignments.pageInfo.endCursor ?? null
    : null;
  let guard = 0;
  while (cursor && guard < 20) {
    guard += 1;
    const pageJson = await runGraphql<{
      companyContact?: {
        roleAssignments?: {
          nodes?: Array<{
            id?: string;
            company?: { id?: string } | null;
            companyLocation?: { id?: string } | null;
            role?: { id?: string; name?: string } | null;
          }>;
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        };
      };
    }>(
      admin,
      `#graphql
      query V2CompanyContactVerifyPage($id: ID!, $after: String) {
        companyContact(id: $id) {
          roleAssignments(first: 50, after: $after) {
            nodes {
              id
              company {
                id
              }
              companyLocation {
                id
              }
              role {
                id
                name
              }
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      }`,
      { id: companyContactId, after: cursor },
    );
    assertNoTopLevelErrors(pageJson.errors, "Could not paginate company contact role assignments.");
    pushNodes(pageJson.data?.companyContact?.roleAssignments?.nodes);
    cursor = pageJson.data?.companyContact?.roleAssignments?.pageInfo?.hasNextPage
      ? pageJson.data.companyContact.roleAssignments.pageInfo.endCursor ?? null
      : null;
  }

  return {
    id: cc.id.trim(),
    companyId: cc.company.id.trim(),
    companyName: (cc.company.name || "").trim(),
    customerId: cc.customer?.id?.trim() || null,
    // Customer.email is Level 2 PCD — never required for contact/role verification.
    customerEmail: null,
    roleAssignments: assignments,
  };
}

// ─── Shared Scoped Tag Mutation ───

async function updateShopifyCustomerTagsStrict(
  admin: EngineAdminGraphQL,
  customerGid: string,
  tagsToRemove: string[],
  tagsToAdd: string[],
): Promise<void> {
  const remove = [...new Set(tagsToRemove.map((t) => t.trim()).filter(Boolean))];
  const add = [...new Set(tagsToAdd.map((t) => t.trim()).filter(Boolean))];
  if (remove.length === 0 && add.length === 0) return;

  if (remove.length > 0 && add.length > 0) {
    const json = await runGraphql<{
      tagsRemove?: { userErrors?: Array<{ field?: string[]; message?: string }> };
      tagsAdd?: { userErrors?: Array<{ field?: string[]; message?: string }> };
    }>(
      admin,
      `#graphql
      mutation V2CustomerTagsBatch($id: ID!, $remove: [String!]!, $add: [String!]!) {
        tagsRemove(id: $id, tags: $remove) {
          userErrors { field message }
        }
        tagsAdd(id: $id, tags: $add) {
          userErrors { field message }
        }
      }`,
      { id: customerGid, remove, add },
    );
    assertNoTopLevelErrors(json.errors, "Could not update customer tags.");
    assertNoUserErrors(json.data?.tagsRemove?.userErrors, "Could not remove old customer tags.");
    assertNoUserErrors(json.data?.tagsAdd?.userErrors, "Could not add approval tags.");
    return;
  }

  if (remove.length > 0) {
    const json = await runGraphql<{
      tagsRemove?: { userErrors?: Array<{ field?: string[]; message?: string }> };
    }>(
      admin,
      `#graphql
      mutation V2CustomerTagsRemove($id: ID!, $tags: [String!]!) {
        tagsRemove(id: $id, tags: $tags) {
          userErrors { field message }
        }
      }`,
      { id: customerGid, tags: remove },
    );
    assertNoTopLevelErrors(json.errors, "Could not remove customer tags.");
    assertNoUserErrors(json.data?.tagsRemove?.userErrors, "Could not remove customer tags.");
    return;
  }

  const json = await runGraphql<{
    tagsAdd?: { userErrors?: Array<{ field?: string[]; message?: string }> };
  }>(
    admin,
    `#graphql
    mutation V2CustomerTagsAdd($id: ID!, $tags: [String!]!) {
      tagsAdd(id: $id, tags: $tags) {
        userErrors { field message }
      }
    }`,
    { id: customerGid, tags: add },
  );
  assertNoTopLevelErrors(json.errors, "Could not add customer tags.");
  assertNoUserErrors(json.data?.tagsAdd?.userErrors, "Could not add customer tags.");
}

// ─── Safe Notification Dispatcher (Idempotent, Post-Commit Only) ───

export interface DispatchNotificationResult {
  status: NotificationDeliveryStatus;
  deduplicated: boolean;
  reason?: string;
}

export async function dispatchRegistrationNotification(
  admin: EngineAdminGraphQL,
  input: {
    shop: string;
    registrationId: string;
    kind: "approval" | "rejection";
    operationId: string;
    actorType: AuditActorType;
    actorId?: string | null;
    activationUrl?: string | null;
    isManualResend?: boolean;
    shopName?: string;
    shopEmail?: string;
    notificationAdapter?: NotificationAdapter;
    db?: typeof prisma;
  },
): Promise<DispatchNotificationResult> {
  const shop = normalizeTenantShop(input.shop);
  const db = input.db ?? prisma;
  const adapter = input.notificationAdapter ?? DEFAULT_NOTIFICATION_ADAPTER;

  const reg = await db.registration.findFirst({
    where: { id: input.registrationId, shop },
    select: {
      id: true,
      email: true,
      firstName: true,
      status: true,
      approvalState: true,
      customData: true,
      customerId: true,
    },
  });
  if (!reg) {
    return { status: "failed", deduplicated: false, reason: "Registration not found for shop." };
  }

  const customData = cloneCustomData(reg.customData);
  const meta = readWorkflowMeta(customData);
  const state = normalizeApprovalState(reg.approvalState, reg.status);

  // Guard: never send premature approval email before verified commit!
  if (input.kind === "approval" && reg.status !== "approved") {
    return {
      status: "not_sent",
      deduplicated: false,
      reason: "Registration is not committed as approved.",
    };
  }
  // Guard: never send rejection email if revocation failed or not denied!
  if (
    input.kind === "rejection" &&
    (reg.status !== "denied" || state === "revocation_failed" || state === "revocation_in_progress")
  ) {
    return {
      status: "not_sent",
      deduplicated: false,
      reason: "Rejection/revocation outcome is not confirmed.",
    };
  }

  // Idempotency guard against duplicate automatic emails during retries
  if (!input.isManualResend) {
    if (
      input.kind === "approval" &&
      (meta.approvalEmailStatus === "sent" ||
        (meta.approvalEmailOperationId && meta.approvalEmailOperationId === input.operationId))
    ) {
      return { status: "sent", deduplicated: true, reason: "Already dispatched." };
    }
    if (
      input.kind === "rejection" &&
      (meta.rejectionEmailStatus === "sent" ||
        (meta.rejectionEmailOperationId && meta.rejectionEmailOperationId === input.operationId))
    ) {
      return { status: "sent", deduplicated: true, reason: "Already dispatched." };
    }
  }

  const toEmail = (reg.email || "").trim();
  if (!toEmail) {
    return { status: "failed", deduplicated: false, reason: "No recipient email." };
  }

  let shopName = input.shopName ?? "";
  let shopEmail = input.shopEmail ?? "";
  if (!shopName) {
    try {
      const shopMeta = await getShopNameAndEmail(admin as never, shop);
      shopName = shopMeta.shopName || "Store";
      shopEmail = shopMeta.shopEmail || "";
    } catch {
      shopName = "Store";
      shopEmail = "";
    }
  }

  const registrationLanguage =
    typeof customData.language === "string" ? customData.language.trim() : "";

  let activationUrl = input.activationUrl ?? null;
  let classicInviteSent = false;
  if (input.kind === "approval" && !activationUrl && reg.customerId) {
    const activation = await resolveClassicCustomerActivation(admin, String(reg.customerId), {
      shop,
      sendInviteIfActivationUnavailable: true,
      registrationStatus: reg.status,
    });
    activationUrl = activation.activationUrl;
    classicInviteSent = activation.inviteSent;
  }

  let result: { sent: boolean; reason?: string };
  try {
    result =
      input.kind === "approval"
        ? await adapter.sendApproval({
            shop,
            email: toEmail,
            firstName: reg.firstName?.trim() || "Customer",
            shopName,
            shopEmail,
            activationUrl,
            locale: registrationLanguage || null,
            eventKey: input.isManualResend
              ? `approval:${input.registrationId}:manual:${input.operationId}`
              : `approval:${input.registrationId}`,
          })
        : await adapter.sendRejection({
            shop,
            email: toEmail,
            firstName: reg.firstName?.trim() || "Customer",
            shopName,
            shopEmail,
            locale: registrationLanguage || null,
            eventKey: input.isManualResend
              ? `rejection:${input.registrationId}:manual:${input.operationId}`
              : `rejection:${input.registrationId}`,
          });
  } catch (err) {
    result = {
      sent: false,
      reason: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }

  let deliveryStatus: NotificationDeliveryStatus = "failed";
  const lowerReason = (result.reason || "").toLowerCase();
  if (result.sent) {
    deliveryStatus = "sent";
  } else if (lowerReason.includes("suppressed") || lowerReason.includes("staging")) {
    deliveryStatus = "suppressed";
  } else if (lowerReason.includes("disabled in settings")) {
    deliveryStatus = "disabled";
  }

  if (
    input.kind === "approval" &&
    !result.sent &&
    deliveryStatus !== "suppressed" &&
    !classicInviteSent &&
    reg.customerId
  ) {
    await inviteClassicCustomerIfNotEnabled(admin, shop, String(reg.customerId), {
      registrationStatus: reg.status,
    });
  }

  const nowIso = new Date().toISOString();
  const safeReason = result.reason ? sanitizeDiagnosticMessage(result.reason, 180) : null;
  if (input.kind === "approval") {
    writeWorkflowMeta(customData, {
      approvalEmailStatus: deliveryStatus,
      approvalEmailOperationId: input.operationId,
      approvalEmailSentAt: result.sent ? nowIso : meta.approvalEmailSentAt ?? null,
      approvalEmailError: result.sent ? null : safeReason,
    });
  } else {
    writeWorkflowMeta(customData, {
      rejectionEmailStatus: deliveryStatus,
      rejectionEmailOperationId: input.operationId,
      rejectionEmailSentAt: result.sent ? nowIso : meta.rejectionEmailSentAt ?? null,
      rejectionEmailError: result.sent ? null : safeReason,
    });
  }

  await db.registration.updateMany({
    where: { id: input.registrationId, shop },
    data: { customData: customData as Prisma.InputJsonValue },
  });

  await appendApprovalAuditLog(
    {
      shop,
      registrationId: input.registrationId,
      operationId: input.operationId,
      eventType:
        input.kind === "approval"
          ? input.isManualResend
            ? "notification.approval_email_resend"
            : "notification.approval_email"
          : input.isManualResend
            ? "notification.rejection_email_resend"
            : "notification.rejection_email",
      previousState: state,
      newState: state,
      outcome: result.sent
        ? "succeeded"
        : deliveryStatus === "suppressed" || deliveryStatus === "disabled"
          ? "skipped"
          : "failed",
      errorCode: result.sent ? null : deliveryStatus.toUpperCase(),
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      metadata: {
        deliveryStatus,
        isManualResend: Boolean(input.isManualResend),
      },
    },
    db,
  ).catch(() => {});

  return { status: deliveryStatus, deduplicated: false, reason: safeReason ?? undefined };
}

// ─── 1. VERIFIED COMPANY APPROVAL PIPELINE (15-Step Orchestrator) ───

export interface VerifiedCompanyApprovalInput {
  shop: string;
  registrationId: string;
  tagsToApply: string[];
  actorType: AuditActorType;
  actorId?: string | null;
  operationId?: string;
  leaseDurationMs?: number;
  /** Optional explicit merchant selection resolving `manual_review_required`. */
  companyResolution?: {
    selectedCompanyId?: string | null;
    selectedCompanyLocationId?: string | null;
    createSeparateCompany?: boolean;
  };
  /** Optional admin edit patch applied before syncing. */
  registrationPatch?: {
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    company?: string | null;
    customData?: Record<string, unknown>;
  };
  /** Whether to trigger post-commit approval email (defaults to true). */
  sendNotification?: boolean;
  shopName?: string;
  shopEmail?: string;
  accessToken?: string;
  notificationAdapter?: NotificationAdapter;
  db?: typeof prisma;
  now?: () => Date;
  /** Deterministic test hook for concurrency/fencing/crash simulations. */
  hooks?: {
    afterStep?: (step: string, lease: ApprovalOperationLease) => Promise<void>;
  };
}

export interface VerifiedCompanyApprovalResult {
  ok: boolean;
  operationId: string;
  approvalState: ApprovalState;
  status: "pending" | "approved" | "denied";
  customerGid?: string;
  companyGid?: string;
  locationGid?: string;
  companyContactGid?: string;
  assignedRoleId?: string;
  assignedRoleName?: string;
  errorCode?: ApprovalErrorCode;
  safeError?: string;
  candidateCompanies?: CandidateCompanySummary[];
  notification?: DispatchNotificationResult;
  /** Sanitized per-step durations in milliseconds. Names only; no PII. */
  stepTimings?: Record<string, number>;
}

export async function executeVerifiedCompanyApproval(
  admin: EngineAdminGraphQL,
  input: VerifiedCompanyApprovalInput,
): Promise<VerifiedCompanyApprovalResult> {
  const shop = normalizeTenantShop(input.shop);
  const db = input.db ?? prisma;
  const nowFn = input.now ?? (() => new Date());
  const opId = (input.operationId || "").trim() || `approve_${randomUUID()}`;

  // Step 1: Verify tenant ownership & load registration
  const reg = await db.registration.findFirst({
    where: { id: input.registrationId, shop },
    select: {
      id: true,
      shop: true,
      customerId: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      company: true,
      status: true,
      customData: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
      registrationType: true,
      approvalState: true,
      approvalOperationId: true,
      approvalVersion: true,
      approvalLeaseExpiresAt: true,
      passwordHash: true,
    },
  });

  if (!reg) {
    return {
      ok: false,
      operationId: opId,
      approvalState: "permanent_failure",
      status: "pending",
      errorCode: "CROSS_TENANT_OR_NOT_FOUND",
      safeError: "Registration not found for this store.",
    };
  }

  const baseCustomData = cloneCustomData(input.registrationPatch?.customData ?? reg.customData);
  const effectiveFirstName = (input.registrationPatch?.firstName ?? reg.firstName ?? "").trim();
  const effectiveLastName = (input.registrationPatch?.lastName ?? reg.lastName ?? "").trim();
  const effectivePhone =
    input.registrationPatch?.phone !== undefined
      ? input.registrationPatch.phone?.trim() || null
      : reg.phone?.trim() || null;
  const effectiveCompanyName = (
    input.registrationPatch?.company ??
    reg.company ??
    (typeof baseCustomData.company === "string" ? baseCustomData.company : "")
  ).trim();
  const rawCompanyExternalId =
    (typeof baseCustomData.companyId === "string" ? baseCustomData.companyId.trim() : "") ||
    (typeof baseCustomData.company_id === "string" ? baseCustomData.company_id.trim() : "") ||
    null;
  const companyExternalId = toShopifyCompanyExternalId(rawCompanyExternalId);

  // Step 2: Validate registration eligibility
  const regType = readRegistrationType({
    registrationType: reg.registrationType,
    customData: baseCustomData,
  });
  if (regType !== "company") {
    return {
      ok: false,
      operationId: opId,
      approvalState: normalizeApprovalState(reg.approvalState, reg.status),
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      errorCode: "VALIDATION_ERROR",
      safeError: "This registration is not a B2B company registration.",
    };
  }
  if (!effectiveCompanyName) {
    return {
      ok: false,
      operationId: opId,
      approvalState: "permanent_failure",
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      errorCode: "VALIDATION_ERROR",
      safeError: "Company name is required before approving a B2B company registration.",
    };
  }

  // Step 3: Atomically acquire approval operation lease
  const claim = await claimApprovalOperationLease(shop, reg.id, {
    mode: "approve",
    operationId: opId,
    leaseDurationMs: input.leaseDurationMs,
    now: nowFn(),
    db,
  });

  if (!claim.acquired || !claim.lease) {
    const code: ApprovalErrorCode =
      claim.reason === "lease_active"
        ? "LEASE_ACTIVE"
        : claim.reason === "not_found_or_cross_tenant"
          ? "CROSS_TENANT_OR_NOT_FOUND"
          : "INELIGIBLE_STATE";
    const safeError =
      claim.reason === "lease_active"
        ? "Another approval or revocation operation is currently in progress for this registration."
        : claim.reason === "already_approved"
          ? "This company registration is already approved and verified."
          : "This registration cannot be approved in its current state.";
    return {
      ok: false,
      operationId: opId,
      approvalState: claim.activeState ?? normalizeApprovalState(reg.approvalState, reg.status),
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      errorCode: code,
      safeError,
    };
  }

  let lease: ApprovalOperationLease = claim.lease;
  const stepTimings: Record<string, number> = {};
  let lastStepAt = performance.now();
  const recordApprovalStep = (name: string) => {
    const now = performance.now();
    stepTimings[name] = Math.round((now - lastStepAt) * 10) / 10;
    lastStepAt = now;
  };
  recordApprovalStep("lease_claimed");
  const customData: Record<string, unknown> = { ...baseCustomData };
  customData[FORM_TYPE_CUSTOM_DATA_KEY] = "company";

  // Apply explicit merchant resolution if provided
  if (input.companyResolution) {
    writeWorkflowMeta(customData, {
      ...(input.companyResolution.selectedCompanyId !== undefined
        ? { selectedCompanyId: input.companyResolution.selectedCompanyId }
        : {}),
      ...(input.companyResolution.selectedCompanyLocationId !== undefined
        ? { selectedCompanyLocationId: input.companyResolution.selectedCompanyLocationId }
        : {}),
      ...(input.companyResolution.createSeparateCompany
        ? { createSeparateCompanyConfirmed: true, candidateCompanies: [] }
        : {}),
    });
  }

  const persistedIds = readRegistrationCompanyIds({
    shopifyCompanyId: reg.shopifyCompanyId,
    shopifyCompanyLocationId: reg.shopifyCompanyLocationId,
    shopifyCompanyContactId: reg.shopifyCompanyContactId,
    customData,
  });

  let customerGid = normalizeShopifyCustomerIdentifiers(reg.customerId).gid;
  let companyGid =
    input.companyResolution?.selectedCompanyId?.trim() ||
    readWorkflowMeta(customData).selectedCompanyId?.trim() ||
    persistedIds.shopifyCompanyId;
  let locationGid =
    input.companyResolution?.selectedCompanyLocationId?.trim() ||
    readWorkflowMeta(customData).selectedCompanyLocationId?.trim() ||
    persistedIds.shopifyCompanyLocationId;
  let companyContactGid = persistedIds.shopifyCompanyContactId;
  /** True after Step 12 durably committed `grant_sync_pending` + outbox — catch must not demote away. */
  let prerequisitesCommitted = false;
  /** Tags applied in Step 13B that must be rolled back if final commit fails after grant publish. */
  let approvalTagsApplied: string[] = [];

  // Append `approval.started` audit event
  await appendApprovalAuditLog(
    {
      shop,
      registrationId: reg.id,
      operationId: opId,
      eventType: "approval.started",
      previousState: lease.previousState,
      newState: "approval_in_progress",
      outcome: "started",
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      metadata: {
        recoveredExpiredLease: lease.recoveredExpiredLease,
        hasPersistedCompanyId: Boolean(companyGid),
      },
    },
    db,
  ).catch(() => {});

  const persistProgressFenced = async (
    stepName: string,
    extra?: {
      approvalState?: ApprovalState;
      workflowPatch?: Partial<ApprovefyV2WorkflowMeta>;
    },
  ): Promise<void> => {
    if (extra?.workflowPatch) {
      writeWorkflowMeta(customData, {
        ...extra.workflowPatch,
        lastOperationId: opId,
      });
    } else {
      writeWorkflowMeta(customData, { lastOperationId: opId });
    }
    writeB2bCompanyAdminSettings(customData, {
      ...(companyGid ? { shopifyCompanyId: companyGid } : {}),
      ...(locationGid ? { shopifyCompanyLocationId: locationGid } : {}),
      ...(companyContactGid ? { shopifyCompanyContactId: companyContactGid } : {}),
    });

    const adv = await advanceFencedApprovalOperation(
      lease,
      {
        ...(extra?.approvalState ? { approvalState: extra.approvalState } : {}),
        customerId: customerGid ?? null,
        shopifyCompanyId: companyGid ?? null,
        shopifyCompanyLocationId: locationGid ?? null,
        shopifyCompanyContactId: companyContactGid ?? null,
        registrationType: "company",
        customData,
        extendLeaseMs: input.leaseDurationMs ?? 45_000,
        now: nowFn(),
      },
      db,
    );
    if (!adv.ok || !adv.lease) {
      throw new B2bApprovalEngineError({
        code: "STALE_WORKER_FENCED",
        targetState: "recoverable_failure",
        retryable: false,
        safeMessage:
          "Approval operation lost its active lease to a newer worker and aborted safely.",
      });
    }
    lease = adv.lease;
    recordApprovalStep(stepName);
    if (input.hooks?.afterStep) {
      await input.hooks.afterStep(stepName, lease);
    }
  };

  try {
    const { settings: b2bAccess } = await getB2bAccessSettingsForShop(shop, db);
    const b2bLocationAdmin = readB2bCompanyAdminSettings(customData);

    // ─── Step 4: Resolve or safely create Shopify customer ───
    let customerSnapshot: ShopifyCustomerSnapshot | null = null;
    let createdNewCustomer = false;
    const hasStoredPassword = isStoredRegistrationPassword(reg.passwordHash);
    const runPasswordStep = async (step: () => Promise<unknown>) => {
      try {
        await step();
      } catch (err) {
        if (err instanceof Error && err.name === "LegacyPasswordApprovalError") {
          throw new B2bApprovalEngineError({
            code: "VERIFICATION_FAILED",
            targetState: "recoverable_failure",
            retryable: true,
            safeMessage: err.message,
          });
        }
        throw err;
      }
    };
    if (customerGid) {
      customerSnapshot = await fetchCustomerWithCompanyProfiles(admin, customerGid);
      if (!customerSnapshot) {
        customerGid = null;
      }
    }
    if (!customerSnapshot) {
      const matches = await findCustomersByExactEmail(admin, reg.email);
      if (matches.length > 1) {
        throw new B2bApprovalEngineError({
          code: "COMPANY_OWNERSHIP_AMBIGUOUS",
          targetState: "manual_review_required",
          retryable: false,
          safeMessage:
            "Multiple Shopify customer accounts share this email address. Review the customer record in Shopify Admin before approving.",
        });
      }
      if (matches.length === 1) {
        customerGid = matches[0].id;
        customerSnapshot = await fetchCustomerWithCompanyProfiles(admin, customerGid);
      }
    }
    if (!customerSnapshot) {
      if (hasStoredPassword) {
        await runPasswordStep(() => assertStoredRegistrationPasswordUsable(admin, shop, reg.id));
      }
      const pendingBeforeCustomerCreate = readWorkflowMeta(customData).pendingRemoteCreateStep;
      await persistProgressFenced("before_customer_create", {
        workflowPatch:
          !pendingBeforeCustomerCreate || pendingBeforeCustomerCreate === "customer"
            ? { pendingRemoteCreateStep: "customer" }
            : undefined,
      });

      const createCustomerMutation = `#graphql
        mutation V2CustomerCreate($input: CustomerInput!) {
          customerCreate(input: $input) {
            customer { id }
            userErrors { field message }
          }
        }`;

      const fullInput: Record<string, unknown> = {
        email: reg.email.trim(),
        firstName: effectiveFirstName,
        lastName: effectiveLastName,
        ...(effectivePhone ? { phone: effectivePhone } : {}),
      };
      // Prefer name fields (available without email/phone PCD approval on this app).
      // Omit phone first on PCD/phone failures; fall back to email-only if name writes are denied.
      const minimalInput: Record<string, unknown> = { email: reg.email.trim() };
      const nameOnlyInput: Record<string, unknown> = {
        email: reg.email.trim(),
        firstName: effectiveFirstName,
        lastName: effectiveLastName,
      };

      const attemptCreate = async (input: Record<string, unknown>) =>
        runGraphql<{
          customerCreate?: {
            customer?: { id?: string } | null;
            userErrors?: Array<{ field?: string[]; message?: string }>;
          };
        }>(admin, createCustomerMutation, { input });

      let createCustRes = await attemptCreate(fullInput);
      let createUserErrors = createCustRes.data?.customerCreate?.userErrors;
      let createdId = createCustRes.data?.customerCreate?.customer?.id?.trim() || null;

      const topLevelCreateErrors = (createCustRes.errors ?? [])
        .map((e) => e.message || "")
        .join("; ");
      const needsPcdFallback =
        (!createdId && isProtectedCustomerDataMessage(createUserErrors ?? topLevelCreateErrors)) ||
        isProtectedCustomerDataMessage(topLevelCreateErrors);

      if ((!createdId || (createUserErrors?.length ?? 0) > 0) && needsPcdFallback) {
        // Retry without phone (Level 2 PCD), keeping name when available.
        createCustRes = await attemptCreate(nameOnlyInput);
        createUserErrors = createCustRes.data?.customerCreate?.userErrors;
        createdId = createCustRes.data?.customerCreate?.customer?.id?.trim() || null;
        if (!createdId && isProtectedCustomerDataMessage(createUserErrors ?? createCustRes.errors)) {
          createCustRes = await attemptCreate(minimalInput);
          createUserErrors = createCustRes.data?.customerCreate?.userErrors;
          createdId = createCustRes.data?.customerCreate?.customer?.id?.trim() || null;
        }
      } else if (
        !createdId &&
        (createUserErrors ?? []).some((e) =>
          String(e.message || "")
            .toLowerCase()
            .includes("phone"),
        )
      ) {
        // Invalid / taken phone must not block approval — retry without phone.
        createCustRes = await attemptCreate(nameOnlyInput);
        createUserErrors = createCustRes.data?.customerCreate?.userErrors;
        createdId = createCustRes.data?.customerCreate?.customer?.id?.trim() || null;
      }

      if (!createdId && isEmailTakenUserError(createUserErrors)) {
        // Shopify customer search can lag a few seconds after create; retry briefly
        // so a previous partial approval does not create a duplicate customer.
        let existing: Array<{ id: string; email: string }> = [];
        for (let attempt = 0; attempt < 4; attempt++) {
          existing = await findCustomersByExactEmail(admin, reg.email);
          if (existing.length > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
        if (existing.length === 1) {
          customerGid = existing[0].id;
          customerSnapshot = await fetchCustomerWithCompanyProfiles(admin, customerGid);
        } else if (existing.length > 1) {
          throw new B2bApprovalEngineError({
            code: "COMPANY_OWNERSHIP_AMBIGUOUS",
            targetState: "manual_review_required",
            retryable: false,
            safeMessage:
              "Multiple Shopify customer accounts share this email address. Review the customer record in Shopify Admin before approving.",
          });
        } else {
          throw new B2bApprovalEngineError({
            code: "TEMPORARY_API_ERROR",
            targetState: "recoverable_failure",
            retryable: true,
            safeMessage:
              "Shopify reports this email already belongs to a customer, but search has not indexed it yet. Retry approval in a few seconds — a duplicate customer will not be created.",
          });
        }
      }

      if (!customerSnapshot) {
        assertNoTopLevelErrors(createCustRes.errors, "Could not create Shopify customer.");
        assertNoUserErrors(createUserErrors, "Could not create Shopify customer.");
        if (!createdId) {
          throw new Error("Shopify customerCreate did not return a customer ID.");
        }
        customerGid = createdId;
        createdNewCustomer = true;
        // Remember ownership before any later step can fail.
        if (hasStoredPassword) {
          writeWorkflowMeta(customData, { legacyPasswordCreatedCustomerId: createdId });
        }
        customerSnapshot = await fetchCustomerWithCompanyProfiles(admin, customerGid);
      }

      if (!customerSnapshot) {
        throw new Error("Created Shopify customer could not be verified.");
      }
    }

    const resumeCreatedCustomer =
      Boolean(customerGid) &&
      String(readWorkflowMeta(customData).legacyPasswordCreatedCustomerId || "") === String(customerGid);
    await persistProgressFenced("customer_resolved", {
      workflowPatch: {
        ...(readWorkflowMeta(customData).pendingRemoteCreateStep === "customer"
          ? { pendingRemoteCreateStep: null }
          : {}),
        ...(hasStoredPassword && createdNewCustomer && customerGid
          ? { legacyPasswordCreatedCustomerId: customerGid }
          : {}),
      },
    });

    if (customerGid && hasStoredPassword) {
      const passwordCustomerGid = customerGid;
      await runPasswordStep(() =>
        activateNewClassicCustomerWithStoredPassword({
          admin,
          shop,
          registrationId: reg.id,
          customerGid: passwordCustomerGid,
          createdNewCustomer: createdNewCustomer || resumeCreatedCustomer,
        }),
      );
    }

    // ─── Step 5: Safe Existing Company Matching or Creation ───
    let companySnapshot: ShopifyCompanyFullSnapshot | null = null;
    const workflowMetaNow = readWorkflowMeta(customData);

    if (companyGid) {
      companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
      if (!companySnapshot) {
        // Stale persisted company ID — stop for manual review rather than silently creating a duplicate
        throw new B2bApprovalEngineError({
          code: "COMPANY_OWNERSHIP_AMBIGUOUS",
          targetState: "manual_review_required",
          retryable: false,
          safeMessage:
            "The previously linked Shopify company no longer exists. Review company association before retrying.",
        });
      }
    } else if (
      customerSnapshot.companyContactProfiles.length > 0 &&
      !workflowMetaNow.createSeparateCompanyConfirmed
    ) {
      const profiles = customerSnapshot.companyContactProfiles;
      const candidates: CandidateCompanySummary[] = profiles.map((p) => ({
        companyId: p.company.id,
        companyName: p.company.name,
        externalId: p.company.externalId,
        locationId: p.company.locations[0]?.id ?? null,
        locationName: p.company.locations[0]?.name ?? null,
        contactId: p.id,
      }));

      // NEVER pick profiles[0] blindly and NEVER reuse an unrelated company based on email!
      // When a customer already belongs to multiple companies, ALWAYS require explicit merchant selection
      // (unless already resolved via companyResolution or persisted shopifyCompanyId).
      if (profiles.length > 1) {
        writeWorkflowMeta(customData, { candidateCompanies: candidates });
        throw new B2bApprovalEngineError({
          code: "MULTIPLE_COMPANIES_AMBIGUOUS",
          targetState: "manual_review_required",
          retryable: false,
          safeMessage:
            "This customer already belongs to multiple Shopify companies. Select the intended company or confirm creating a separate company.",
        });
      } else {
        // Customer has 1 existing company — reuse ONLY if it matches the submitted company name (and externalId if given).
        const only = profiles[0];
        const nameMatches =
          normalizeNameForMatch(only.company.name) === normalizeNameForMatch(effectiveCompanyName);
        const extConflicts =
          Boolean(companyExternalId) &&
          Boolean(only.company.externalId) &&
          !shopifyCompanyExternalIdsEqual(only.company.externalId, companyExternalId) &&
          !shopifyCompanyExternalIdsEqual(only.company.externalId, rawCompanyExternalId);

        if (!nameMatches || extConflicts) {
          writeWorkflowMeta(customData, { candidateCompanies: candidates });
          throw new B2bApprovalEngineError({
            code: "COMPANY_OWNERSHIP_AMBIGUOUS",
            targetState: "manual_review_required",
            retryable: false,
            safeMessage:
              "This customer is already linked to a different Shopify company. Review whether to link the existing company or create a separate one.",
          });
        }
        companyGid = only.company.id;
        companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
      }
    }

    // Reconcile potential prior timeout or externalId conflict BEFORE calling companyCreate
    if (!companySnapshot) {
      if (companyExternalId) {
        const byExt = await searchCompaniesByQuery(
          admin,
          `external_id:"${escapeShopifySearchLiteral(companyExternalId)}"`,
        );
        const exactExt = byExt.filter(
          (c) =>
            shopifyCompanyExternalIdsEqual(c.externalId, companyExternalId) ||
            shopifyCompanyExternalIdsEqual(c.externalId, rawCompanyExternalId),
        );
        if (exactExt.length === 1) {
          const match = exactExt[0];
          const nameMatches =
            normalizeNameForMatch(match.name) === normalizeNameForMatch(effectiveCompanyName);
          const wasPendingOurCreate =
            workflowMetaNow.pendingRemoteCreateStep === "company" && nameMatches;
          const alreadyHasCustomer = match.contacts.some((ct) => ct.customerId === customerGid);
          const hasOtherContacts = match.contacts.some(
            (ct) => ct.customerId && ct.customerId !== customerGid,
          );
          const contactCount = match.contactCount ?? match.contacts.length;
          const occupiedByOthers = hasOtherContacts || (contactCount > 0 && !alreadyHasCustomer);
          // Sanitized External ID alone is never ownership proof. Auto-reuse only when the
          // remote ID is the original Company ID and this registration has additional evidence.
          const originalExternalIdMatch = shopifyCompanyExternalIdsEqual(
            match.externalId,
            rawCompanyExternalId,
          );

          if (alreadyHasCustomer && nameMatches) {
            companyGid = match.id;
            companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
          } else if (wasPendingOurCreate && originalExternalIdMatch && !occupiedByOthers) {
            companyGid = match.id;
            companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
            writeWorkflowMeta(customData, { companyCreatedByApprovefy: true });
          } else {
            writeWorkflowMeta(customData, {
              candidateCompanies: [
                {
                  companyId: match.id,
                  companyName: match.name,
                  externalId: match.externalId,
                  locationId: match.locations[0]?.id ?? null,
                  locationName: match.locations[0]?.name ?? null,
                },
              ],
            });
            throw new B2bApprovalEngineError({
              code: "EXTERNAL_ID_CONFLICT",
              targetState: "manual_review_required",
              retryable: false,
              safeMessage:
                "A Shopify company with this Company ID (External ID) already exists. Review the company association or change the Company ID before retrying.",
            });
          }
        } else if (exactExt.length > 1) {
          throw new B2bApprovalEngineError({
            code: "AMBIGUOUS_REMOTE_CREATE",
            targetState: "manual_review_required",
            retryable: false,
            safeMessage:
              "Multiple Shopify companies matched this Company ID. Manual review is required before proceeding.",
          });
        }
      }

      // Timeout recovery reconciliation by company name when prior create attempt was ambiguous
      if (!companySnapshot && workflowMetaNow.pendingRemoteCreateStep === "company") {
        const searchName = workflowMetaNow.pendingRemoteCompanyName || effectiveCompanyName;
        const byName = await searchCompaniesByQuery(
          admin,
          `name:"${escapeShopifySearchLiteral(searchName)}"`,
        );
        const exactMatches = byName.filter(
          (c) => normalizeNameForMatch(c.name) === normalizeNameForMatch(searchName),
        );
        if (exactMatches.length === 1) {
          const candidate = exactMatches[0];
          const hasOtherContact = candidate.contacts.some(
            (ct) => ct.customerId && ct.customerId !== customerGid,
          );
          const hasOurContact = candidate.contacts.some((ct) => ct.customerId === customerGid);
          const extConflicts =
            Boolean(companyExternalId) &&
            Boolean(candidate.externalId) &&
            !shopifyCompanyExternalIdsEqual(candidate.externalId, companyExternalId) &&
            !shopifyCompanyExternalIdsEqual(candidate.externalId, rawCompanyExternalId);
          // Matching company name alone is never sufficient proof of ownership.
          if (hasOurContact && !hasOtherContact && !extConflicts) {
            companyGid = candidate.id;
            companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
          } else {
            writeWorkflowMeta(customData, {
              candidateCompanies: [
                {
                  companyId: candidate.id,
                  companyName: candidate.name,
                  externalId: candidate.externalId,
                  locationId: candidate.locations[0]?.id ?? null,
                  locationName: candidate.locations[0]?.name ?? null,
                },
              ],
            });
            throw new B2bApprovalEngineError({
              code: "AMBIGUOUS_REMOTE_CREATE",
              targetState: "manual_review_required",
              retryable: false,
              safeMessage:
                "A previous company creation may have completed. Matching company name alone is not enough to confirm ownership. Review the company association before retrying.",
            });
          }
        } else if (exactMatches.length > 1) {
          writeWorkflowMeta(customData, {
            candidateCompanies: exactMatches.map((m) => ({
              companyId: m.id,
              companyName: m.name,
              externalId: m.externalId,
              locationId: m.locations[0]?.id ?? null,
              locationName: m.locations[0]?.name ?? null,
            })),
          });
          throw new B2bApprovalEngineError({
            code: "AMBIGUOUS_REMOTE_CREATE",
            targetState: "manual_review_required",
            retryable: false,
            safeMessage:
              "Multiple Shopify companies match this company name after a previous timeout. Select the intended company to avoid duplicates.",
          });
        }
      }

      // Safe to create new company now
      if (!companySnapshot) {
        await persistProgressFenced("before_company_create", {
          workflowPatch: {
            pendingRemoteCreateStep: "company",
            pendingRemoteCompanyName: effectiveCompanyName,
            pendingRemoteExternalId: companyExternalId,
          },
        });

        const buyerExperienceConfiguration: Record<string, unknown> = {
          editableShippingAddress: b2bLocationAdmin.editableShippingAddress,
          checkoutToDraft: b2bLocationAdmin.checkoutToDraft,
          ...(b2bLocationAdmin.paymentTermsTemplateId
            ? { paymentTermsTemplateId: b2bLocationAdmin.paymentTermsTemplateId }
            : {}),
        };

        const createCompRes = await runGraphql<{
          companyCreate?: {
            company?: {
              id?: string;
              locations?: {
                nodes?: Array<{ id?: string }>;
                edges?: Array<{ node?: { id?: string } }>;
              };
            } | null;
            userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
          };
        }>(
          admin,
          `#graphql
          mutation V2CompanyCreate($input: CompanyCreateInput!) {
            companyCreate(input: $input) {
              company {
                id
                name
                externalId
                locations(first: 1) {
                  nodes {
                    id
                  }
                }
              }
              userErrors {
                field
                message
                code
              }
            }
          }`,
          {
            input: {
              company: {
                name: effectiveCompanyName,
                ...(companyExternalId ? { externalId: companyExternalId } : {}),
              },
              companyLocation: {
                name: effectiveCompanyName,
                buyerExperienceConfiguration,
              },
            },
          },
        );
        assertNoTopLevelErrors(createCompRes.errors, "Could not create company in Shopify.");
        assertNoUserErrors(
          createCompRes.data?.companyCreate?.userErrors,
          "Could not create company in Shopify.",
        );
        const createdCompanyId = createCompRes.data?.companyCreate?.company?.id?.trim();
        if (!createdCompanyId) {
          throw new Error("Shopify companyCreate did not return a company ID.");
        }
        companyGid = createdCompanyId;
        const createdLocId =
          createCompRes.data?.companyCreate?.company?.locations?.nodes?.[0]?.id?.trim() ||
          createCompRes.data?.companyCreate?.company?.locations?.edges?.[0]?.node?.id?.trim() ||
          null;
        if (createdLocId) {
          locationGid = createdLocId;
        }
        writeWorkflowMeta(customData, {
          companyCreatedByApprovefy: true,
          locationCreatedByApprovefy: Boolean(createdLocId),
          pendingRemoteCreateStep: null,
          pendingRemoteCompanyName: null,
          pendingRemoteExternalId: null,
        });
        companySnapshot = await fetchCompanyFullSnapshot(admin, companyGid);
        if (!companySnapshot) {
          throw new Error("Created Shopify company could not be verified.");
        }
      }
    }

    await persistProgressFenced("company_resolved", {
      workflowPatch: {
        pendingRemoteCreateStep: null,
        pendingRemoteCompanyName: null,
        pendingRemoteExternalId: null,
      },
    });

    // ─── Step 6: Resolve or safely create intended company location ───
    if (locationGid) {
      const locInCompany = companySnapshot.locations.some((l) => l.id === locationGid);
      if (!locInCompany) {
        locationGid = null;
      }
    }
    if (!locationGid) {
      if (
        companySnapshot.locations.length === 0 ||
        readWorkflowMeta(customData).pendingRemoteCreateStep === "location"
      ) {
        const refreshedCompany = await fetchCompanyFullSnapshot(admin, companySnapshot.id);
        if (refreshedCompany) companySnapshot = refreshedCompany;
      }
      if (companySnapshot.locations.length === 1) {
        locationGid = companySnapshot.locations[0].id;
      } else if (companySnapshot.locations.length > 1) {
        writeWorkflowMeta(customData, {
          candidateCompanies: companySnapshot.locations.map((loc) => ({
            companyId: companySnapshot!.id,
            companyName: companySnapshot!.name,
            externalId: companySnapshot!.externalId,
            locationId: loc.id,
            locationName: loc.name,
          })),
        });
        throw new B2bApprovalEngineError({
          code: "MULTIPLE_LOCATIONS_AMBIGUOUS",
          targetState: "manual_review_required",
          retryable: false,
          safeMessage:
            "This company has multiple locations in Shopify. Select the intended company location before approving.",
        });
      } else {
        await persistProgressFenced("before_location_create", {
          workflowPatch: { pendingRemoteCreateStep: "location" },
        });
        const locCreateRes = await runGraphql<{
          companyLocationCreate?: {
            companyLocation?: { id?: string } | null;
            userErrors?: Array<{ field?: string[]; message?: string }>;
          };
        }>(
          admin,
          `#graphql
          mutation V2CompanyLocationCreate($companyId: ID!, $input: CompanyLocationInput!) {
            companyLocationCreate(companyId: $companyId, input: $input) {
              companyLocation { id }
              userErrors { field message }
            }
          }`,
          {
            companyId: companySnapshot.id,
            input: {
              name: effectiveCompanyName,
              ...(effectivePhone ? { phone: effectivePhone } : {}),
            },
          },
        );
        const createdLocIdFromMutation =
          locCreateRes.data?.companyLocationCreate?.companyLocation?.id?.trim() || "";
        if (
          locCreateRes.errors?.length ||
          (locCreateRes.data?.companyLocationCreate?.userErrors ?? []).length > 0 ||
          !createdLocIdFromMutation
        ) {
          const recoveredCompany = await fetchCompanyFullSnapshot(admin, companySnapshot.id);
          if (recoveredCompany?.locations.length === 1) {
            companySnapshot = recoveredCompany;
            locationGid = recoveredCompany.locations[0].id;
          } else {
            assertNoTopLevelErrors(locCreateRes.errors, "Could not create company location.");
            assertNoUserErrors(
              locCreateRes.data?.companyLocationCreate?.userErrors,
              "Could not create company location.",
            );
            throw new Error("Shopify companyLocationCreate did not return a location ID.");
          }
        } else {
          locationGid = createdLocIdFromMutation;
          writeWorkflowMeta(customData, {
            locationCreatedByApprovefy: true,
            pendingRemoteCreateStep: null,
          });
        }
      }
    }

    await persistProgressFenced("location_resolved", {
      workflowPatch: { pendingRemoteCreateStep: null },
    });

    // ─── Step 7: Resolve or assign the correct company contact ───
    const matchingCompanyContact = companySnapshot.contacts.find(
      (ct) => ct.customerId === customerGid,
    );
    if (matchingCompanyContact) {
      companyContactGid = matchingCompanyContact.id;
    } else {
      // Clear any stale contact ID pointing to another company
      companyContactGid = null;
      await persistProgressFenced("before_contact_assign", {
        workflowPatch: { pendingRemoteCreateStep: "contact" },
      });
      const assignContactRes = await runGraphql<{
        companyAssignCustomerAsContact?: {
          companyContact?: { id?: string; customer?: { id?: string } | null } | null;
          userErrors?: Array<{ field?: string[]; message?: string }>;
        };
      }>(
        admin,
        `#graphql
        mutation V2CompanyAssignCustomerAsContact($companyId: ID!, $customerId: ID!) {
          companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) {
            companyContact {
              id
              customer { id }
            }
            userErrors { field message }
          }
        }`,
        {
          companyId: companySnapshot.id,
          customerId: customerGid,
        },
      );
      assertNoTopLevelErrors(
        assignContactRes.errors,
        "Could not assign customer as company contact.",
      );
      assertNoUserErrors(
        assignContactRes.data?.companyAssignCustomerAsContact?.userErrors,
        "Could not assign customer as company contact.",
      );
      const assignedContactId =
        assignContactRes.data?.companyAssignCustomerAsContact?.companyContact?.id?.trim();
      if (!assignedContactId) {
        throw new Error("Shopify companyAssignCustomerAsContact did not return a contact ID.");
      }
      companyContactGid = assignedContactId;
      writeWorkflowMeta(customData, {
        contactCreatedByApprovefy: true,
        pendingRemoteCreateStep: null,
      });

      // Only assign main contact if Approvefy created the company OR company has no main contact yet
      if (readWorkflowMeta(customData).companyCreatedByApprovefy || !companySnapshot.mainContactId) {
        await runGraphql(
          admin,
          `#graphql
          mutation V2CompanyAssignMainContact($companyId: ID!, $companyContactId: ID!) {
            companyAssignMainContact(companyId: $companyId, companyContactId: $companyContactId) {
              company { id }
              userErrors { field message }
            }
          }`,
          { companyId: companySnapshot.id, companyContactId: companyContactGid },
        ).catch(() => {});
      }
    }

    // ─── Step 8: Persist verified intermediate Shopify IDs immediately ───
    await persistProgressFenced("contact_resolved", {
      workflowPatch: { pendingRemoteCreateStep: null },
    });

    // ─── Step 9: Explicitly identify and assign ordering-capable role ───
    const preRoleVerify = await fetchCompanyContactVerificationSnapshot(admin, companyContactGid);
    if (!preRoleVerify || preRoleVerify.companyId !== companySnapshot.id) {
      throw new B2bApprovalEngineError({
        code: "VERIFICATION_FAILED",
        targetState: "recoverable_failure",
        safeMessage:
          "Company contact ownership could not be verified in Shopify before assigning ordering permissions.",
      });
    }

    const existingOrderingAssignment = preRoleVerify.roleAssignments.find(
      (ra) => ra.companyLocationId === locationGid && isVerifiedOrderingRoleName(ra.roleName),
    );

    let assignedRoleId = existingOrderingAssignment?.roleId ?? "";
    let assignedRoleName = existingOrderingAssignment?.roleName ?? "";

    if (!existingOrderingAssignment) {
      const explicitRole = selectExplicitOrderingRole(
        companySnapshot.contactRoles,
        companySnapshot.defaultRole,
        b2bAccess.defaultCompanyOrderingRole,
      );
      if (!explicitRole) {
        throw new B2bApprovalEngineError({
          code: "ORDERING_ROLE_NOT_FOUND",
          targetState: "recoverable_failure",
          retryable: true,
          safeMessage:
            "No valid Shopify B2B ordering role (Ordering only or Location admin) was found on this company. Check B2B roles in Shopify Admin.",
        });
      }

      const assignRoleRes = await runGraphql<{
        companyContactAssignRoles?: {
          roleAssignments?: Array<{
            id?: string;
            companyLocation?: { id?: string } | null;
            role?: { id?: string; name?: string } | null;
          }>;
          userErrors?: Array<{ field?: string[]; message?: string }>;
        };
      }>(
        admin,
        `#graphql
        mutation V2CompanyContactAssignRoles(
          $companyContactId: ID!
          $rolesToAssign: [CompanyContactRoleAssign!]!
        ) {
          companyContactAssignRoles(
            companyContactId: $companyContactId
            rolesToAssign: $rolesToAssign
          ) {
            roleAssignments {
              id
              companyLocation { id }
              role { id name }
            }
            userErrors { field message }
          }
        }`,
        {
          companyContactId: companyContactGid,
          rolesToAssign: [
            {
              companyContactRoleId: explicitRole.id,
              companyLocationId: locationGid,
            },
          ],
        },
      );
      assertNoTopLevelErrors(assignRoleRes.errors, "Could not assign company ordering role.");
      assertNoUserErrors(
        assignRoleRes.data?.companyContactAssignRoles?.userErrors,
        "Could not assign company ordering role.",
      );

      const newlyGrantedIds = (
        assignRoleRes.data?.companyContactAssignRoles?.roleAssignments ?? []
      )
        .map((ra) => ra.id?.trim())
        .filter((id): id is string => Boolean(id));

      const prevGranted = readWorkflowMeta(customData).grantedRoleAssignmentIds ?? [];
      writeWorkflowMeta(customData, {
        grantedRoleAssignmentIds: [...new Set([...prevGranted, ...newlyGrantedIds])],
      });
      assignedRoleId = explicitRole.id;
      assignedRoleName = explicitRole.name;
    }

    // ─── Step 10: Re-query Shopify and verify company, contact, location & ordering role ───
    await persistProgressFenced("verification_started", {
      approvalState: "verification_in_progress",
    });

    const verifiedContact = await fetchCompanyContactVerificationSnapshot(admin, companyContactGid);
    if (!verifiedContact) {
      throw new B2bApprovalEngineError({
        code: "VERIFICATION_FAILED",
        targetState: "recoverable_failure",
        safeMessage:
          "Shopify verification failed: company contact was not found after assignment.",
      });
    }
    if (verifiedContact.customerId !== customerGid) {
      throw new B2bApprovalEngineError({
        code: "COMPANY_OWNERSHIP_AMBIGUOUS",
        targetState: "manual_review_required",
        retryable: false,
        safeMessage:
          "Shopify verification failed: company contact does not match this customer account.",
      });
    }
    if (verifiedContact.companyId !== companySnapshot.id) {
      throw new B2bApprovalEngineError({
        code: "COMPANY_OWNERSHIP_AMBIGUOUS",
        targetState: "manual_review_required",
        retryable: false,
        safeMessage:
          "Shopify verification failed: company contact belongs to a different company.",
      });
    }
    const verifiedOrderingRole = verifiedContact.roleAssignments.find(
      (ra) =>
        ra.companyLocationId === locationGid &&
        isVerifiedOrderingRoleName(ra.roleName),
    );
    if (!verifiedOrderingRole) {
      throw new B2bApprovalEngineError({
        code: "VERIFICATION_FAILED",
        targetState: "recoverable_failure",
        safeMessage:
          "Shopify verification failed: contact does not have an active ordering-capable role at the intended company location.",
      });
    }
    assignedRoleId = verifiedOrderingRole.roleId || assignedRoleId;
    assignedRoleName = verifiedOrderingRole.roleName || assignedRoleName;
    recordApprovalStep("verification_completed");

    // ─── Step 11: Apply required payment terms, tax settings, address & buyer experience ───
    // Invalid registration phones must not block approval after company/contact/role succeeded.
    // Shopify companyLocationUpdate returns userError "Phone is invalid" for malformed numbers;
    // retry without phone so Strict/Legacy grant publish can continue. Merchant can fix phone later.
    const locationUpdateMutation = `#graphql
      mutation V2CompanyLocationUpdate($companyLocationId: ID!, $input: CompanyLocationUpdateInput!) {
        companyLocationUpdate(companyLocationId: $companyLocationId, input: $input) {
          companyLocation { id }
          userErrors { field message code }
        }
      }`;
    const locationUpdateBaseInput: Record<string, unknown> = {
      ...(readWorkflowMeta(customData).locationCreatedByApprovefy
        ? { name: effectiveCompanyName }
        : {}),
      buyerExperienceConfiguration: {
        editableShippingAddress: b2bLocationAdmin.editableShippingAddress,
        checkoutToDraft: b2bLocationAdmin.checkoutToDraft,
        paymentTermsTemplateId: b2bLocationAdmin.paymentTermsTemplateId || null,
      },
    };
    const phoneForLocation =
      typeof effectivePhone === "string" && effectivePhone.trim() ? effectivePhone.trim() : null;

    let locUpdateRes = await runGraphql<{
      companyLocationUpdate?: {
        companyLocation?: { id?: string } | null;
        userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
      };
    }>(admin, locationUpdateMutation, {
      companyLocationId: locationGid,
      input: {
        ...locationUpdateBaseInput,
        ...(phoneForLocation ? { phone: phoneForLocation } : {}),
      },
    });
    assertNoTopLevelErrors(locUpdateRes.errors, "Could not update company location settings.");
    let locUserErrors = locUpdateRes.data?.companyLocationUpdate?.userErrors ?? [];
    const locPhoneInvalid = locUserErrors.some((e) => {
      const msg = String(e.message || "").toLowerCase();
      const field = (e.field || []).join(".").toLowerCase();
      return (
        field.includes("phone") ||
        msg.includes("phone is invalid") ||
        (msg.includes("phone") && msg.includes("invalid"))
      );
    });
    if (locPhoneInvalid && phoneForLocation) {
      console.warn(
        "[Approvefy V2] companyLocationUpdate phone rejected; retrying location settings without phone:",
        sanitizeDiagnosticMessage(locUserErrors.map((e) => e.message).join("; ")),
      );
      locUpdateRes = await runGraphql(admin, locationUpdateMutation, {
        companyLocationId: locationGid,
        input: locationUpdateBaseInput,
      });
      assertNoTopLevelErrors(locUpdateRes.errors, "Could not update company location settings.");
      locUserErrors = locUpdateRes.data?.companyLocationUpdate?.userErrors ?? [];
    }
    if (locUserErrors.length > 0) {
      throw new B2bApprovalEngineError({
        code: "LOCATION_SETTINGS_FAILED",
        targetState: "recoverable_failure",
        retryable: true,
        safeMessage:
          sanitizeDiagnosticMessage(
            locUserErrors.map((e) => e.message).filter(Boolean).join("; "),
          ) ||
          "Shopify rejected company location checkout settings. Review payment terms and phone on the registration, then retry approval.",
      });
    }

    const taxRes = await runGraphql<{
      companyLocationTaxSettingsUpdate?: {
        companyLocation?: { id?: string } | null;
        userErrors?: Array<{ field?: string[]; message?: string }>;
      };
    }>(
      admin,
      `#graphql
      mutation V2CompanyLocationTaxSettingsUpdate(
        $companyLocationId: ID!
        $taxExempt: Boolean!
        $taxRegistrationId: String
      ) {
        companyLocationTaxSettingsUpdate(
          companyLocationId: $companyLocationId
          taxExempt: $taxExempt
          taxRegistrationId: $taxRegistrationId
        ) {
          companyLocation { id }
          userErrors { field message }
        }
      }`,
      {
        companyLocationId: locationGid,
        taxExempt: b2bTaxSettingToExempt(b2bLocationAdmin.taxSetting),
        taxRegistrationId: b2bLocationAdmin.taxRegistrationId.trim() || null,
      },
    );
    assertNoTopLevelErrors(taxRes.errors, "Could not update company location tax settings.");
    const taxUserErrors = taxRes.data?.companyLocationTaxSettingsUpdate?.userErrors ?? [];
    if (taxUserErrors.length > 0) {
      throw new B2bApprovalEngineError({
        code: "LOCATION_SETTINGS_FAILED",
        targetState: "recoverable_failure",
        retryable: true,
        safeMessage:
          sanitizeDiagnosticMessage(
            taxUserErrors.map((e) => e.message).filter(Boolean).join("; "),
          ) ||
          "Shopify rejected company location tax settings. Review tax settings on the registration, then retry approval.",
      });
    }

    // Optional additive CTI + customer metafield mapping. Both are best-effort,
    // independent Shopify writes, and share one form-field read.
    let approvalFormFieldsPromise: Promise<
      Awaited<ReturnType<typeof getRegistrationFormFieldsForRegistration>>
    > | null = null;
    const loadApprovalFormFields = () => {
      if (!approvalFormFieldsPromise) {
        approvalFormFieldsPromise =
          typeof getRegistrationFormFieldsForRegistration === "function"
            ? getRegistrationFormFieldsForRegistration(shop, customData, admin as never)
            : Promise.resolve([]);
      }
      return approvalFormFieldsPromise;
    };

    await Promise.all([
      (async () => {
        try {
          if (typeof syncCompanyTaxInformationToShopify !== "function") return;
          const formFields = await loadApprovalFormFields();
          await syncCompanyTaxInformationToShopify(admin as never, {
            companyId: companySnapshot.id,
            companyLocationId: locationGid,
            customData,
            formFields,
          });
        } catch (ctiErr) {
          console.warn("[Approvefy V2] Additive CTI sync warning:", ctiErr);
        }
      })(),
      (async () => {
        if (!customerGid) return;
        try {
          const metafieldSyncMod = await import("./customer-metafield-sync.server");
          const syncCustomerMetafieldsAfterApprovalBestEffort =
            metafieldSyncMod.syncCustomerMetafieldsAfterApprovalBestEffort;
          if (typeof syncCustomerMetafieldsAfterApprovalBestEffort !== "function") return;
          const formFieldsForMap = await loadApprovalFormFields();
          await syncCustomerMetafieldsAfterApprovalBestEffort(admin as never, {
            shop,
            registrationId: reg.id,
            customerGidOrId: customerGid,
            companyGidOrId: companySnapshot?.id || null,
            companyLocationGidOrId: locationGid || null,
            registration: {
              email: reg.email,
              firstName: effectiveFirstName,
              lastName: effectiveLastName,
              phone: effectivePhone,
              company: effectiveCompanyName,
              customData,
              status: "approved",
              shopifyCompanyId: companySnapshot?.id || null,
              shopifyCompanyLocationId: locationGid || null,
            },
            formFields: formFieldsForMap as unknown as Array<
              Record<string, unknown>
            >,
          });
        } catch (cmfErr) {
          console.warn("[Approvefy V2] Customer metafield sync warning:", cmfErr);
        }
      })(),
    ]);
    recordApprovalStep("location_settings_and_best_effort_sync");

    // Catalog assignment runs after the company location exists and before checkout
    // grant publish. Failure is recorded and retryable; it must never be reported as
    // Synchronized, and it must not activate a still-pending customer by itself.
    try {
      await applyCatalogAssignment({
        admin: admin as never,
        shop,
        customData,
        companyLocationId: locationGid || "",
        assignAddressFromRegistration: true,
      });
    } catch (catalogErr) {
      writeCatalogFailure(customData, catalogErr);
    }
    await persistProgressFenced("catalog_assignment");

    // ─── Step 12 (Phase 07 COMMIT-BEFORE-GRANT): Durably commit approval prerequisites & grant outbox
    // in PostgreSQL FIRST — BEFORE publishing any active checkout grant to Shopify! ───
    // Invariant: An uncommitted approval MUST NEVER produce usable checkout authorization, even under
    // hard process termination (`SIGKILL` / `OOM`).
    const formTags = extractFormCustomerTagsFromCustomData(customData);
    const effectiveTags = mergeUniqueCustomerTags(input.tagsToApply ?? [], formTags);
    const tagsToApplyFinal = effectiveTags.length > 0 ? effectiveTags : ["status:approved"];
    if (!customerGid) {
      throw new B2bApprovalEngineError({
        code: "CHECKOUT_GRANT_SYNC_FAILED",
        safeMessage: "Customer ID missing before durable approval prerequisite commit.",
        retryable: true,
        targetState: "recoverable_failure",
      });
    }

    const prevWorkflowMeta = readWorkflowMeta(customData);
    const nextGrantRevision =
      Math.max(prevWorkflowMeta.checkoutGrantRevision ?? 0, lease.approvalVersion) + 1;
    const prereqCommittedAt = nowFn().toISOString();

    await persistProgressFenced("after_prerequisite_commit", {
      approvalState: "grant_sync_pending",
      workflowPatch: {
        lastOperationId: opId,
        lastOutcomeCode: "GRANT_SYNC_PENDING",
        pendingRemoteCreateStep: null,
        candidateCompanies: [],
        independentPermissionsRemaining: false,
        lastReconciliationFindings: [],
        checkoutGrantSynced: false,
        checkoutGrantRevision: nextGrantRevision,
        checkoutGrantRevocationIncomplete: false,
        grantSyncStatus: "pending",
        grantOutbox: {
          opId,
          action: "publish",
          grantRevision: nextGrantRevision,
          customerGid,
          companyGid: companySnapshot.id,
          locationGid,
          contactGid: companyContactGid,
          tagsToApply: tagsToApplyFinal,
          committedAt: prereqCommittedAt,
        },
      },
    });
    prerequisitesCommitted = true;

    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "approval.grant_outbox_committed",
        previousState: "verification_in_progress",
        newState: "grant_sync_pending",
        outcome: "started",
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        metadata: { grantRevision: nextGrantRevision },
      },
      db,
    ).catch(() => {});

    if (input.hooks?.afterStep) {
      await input.hooks.afterStep("before_checkout_grant_publish", lease);
    }

    // ─── Step 13A: Generation-aware `compareDigest` CAS publication of Checkout Approval Grant ───
    // Runs ONLY AFTER Step 12 durably committed `grant_sync_pending` + `grantOutbox` in PostgreSQL.
    // If a concurrent revoker or newer worker already wrote a higher revision/tombstone in Shopify,
    // `publishVerifiedCheckoutApprovalGrant` blocks the stale write cleanly (`staleRevisionBlocked`).
    let checkoutGrantSynced = false;
    let checkoutGrantRevision = nextGrantRevision;
    let checkoutGrantVerifiedAt: string | null = prevWorkflowMeta.checkoutGrantVerifiedAt ?? null;

    if (typeof publishVerifiedCheckoutApprovalGrant === "function") {
      const grantRes = await publishVerifiedCheckoutApprovalGrant(admin, {
        customerGid,
        companyGid: companySnapshot.id,
        locationGid,
        contactGid: companyContactGid,
        expectedRevision: nextGrantRevision,
      });
      if (grantRes.staleRevisionBlocked) {
        await appendApprovalAuditLog(
          {
            shop,
            registrationId: reg.id,
            operationId: opId,
            eventType: "approval.stale_grant_blocked",
            previousState: "grant_sync_pending",
            newState: "grant_sync_pending",
            outcome: "skipped",
            errorCode: "STALE_WORKER_FENCED",
            actorType: input.actorType,
            actorId: input.actorId ?? null,
            metadata: { expectedRevision: nextGrantRevision, shopifyRevision: grantRes.revision ?? null },
          },
          db,
        ).catch(() => {});
        // Release this worker's lease so outbox recovery / merchant retry is not blocked until expiry.
        writeWorkflowMeta(customData, {
          lastOperationId: opId,
          lastOutcomeCode: "STALE_WORKER_FENCED",
          grantSyncStatus: "pending",
        });
        await advanceFencedApprovalOperation(
          lease,
          {
            approvalState: "grant_sync_pending",
            approvalError:
              "Blocked stale checkout grant publication because a newer approval or revocation exists in Shopify.",
            customerId: customerGid ?? reg.customerId ?? null,
            shopifyCompanyId: companySnapshot.id,
            shopifyCompanyLocationId: locationGid,
            shopifyCompanyContactId: companyContactGid,
            registrationType: "company",
            customData,
            releaseLease: true,
            now: nowFn(),
          },
          db,
        ).catch(() => {});
        return {
          ok: false,
          operationId: opId,
          approvalState: "grant_sync_pending",
          status: "pending",
          errorCode: "STALE_WORKER_FENCED",
          safeError:
            "Blocked stale checkout grant publication because a newer approval or revocation exists in Shopify.",
        };
      }
      if (!grantRes.ok) {
        throw new B2bApprovalEngineError({
          code: "CHECKOUT_GRANT_SYNC_FAILED",
          // Catch block remaps to `grant_sync_pending` when prerequisitesCommitted
          // so durable outbox recovery can still claim this row.
          targetState: "recoverable_failure",
          retryable: true,
          safeMessage:
            grantRes.error ||
            "Could not publish and verify trusted checkout approval evidence in Shopify. Retry checkout grant sync.",
        });
      }
      checkoutGrantSynced = true;
      checkoutGrantRevision = grantRes.revision ?? nextGrantRevision;
      checkoutGrantVerifiedAt = nowFn().toISOString();
    }
    recordApprovalStep("checkout_grant_verified");

    // ─── Step 13B: Apply authorized approval tags ONLY AFTER verified grant publication ───
    await updateShopifyCustomerTagsStrict(
      admin,
      customerGid,
      ["status:pending", "status:denied"],
      tagsToApplyFinal,
    );
    approvalTagsApplied = [...tagsToApplyFinal];

    const prevGrantedTags = readWorkflowMeta(customData).grantedApprovalTags ?? [];
    writeWorkflowMeta(customData, {
      lastOperationId: opId,
      lastOutcomeCode: "VERIFIED_APPROVED",
      grantedApprovalTags: mergeUniqueCustomerTags(prevGrantedTags, tagsToApplyFinal),
      pendingRemoteCreateStep: null,
      candidateCompanies: [],
      independentPermissionsRemaining: false,
      lastReconciliationFindings: [],
      checkoutGrantSynced,
      checkoutGrantRevision,
      checkoutGrantVerifiedAt,
      checkoutGrantRevocationIncomplete: false,
      grantSyncStatus: "synced",
      grantOutbox: null,
    });
    writeB2bCompanyAdminSettings(customData, {
      shopifyCompanyId: companySnapshot.id,
      shopifyCompanyLocationId: locationGid,
      shopifyCompanyContactId: companyContactGid,
    });

    // ─── Step 14: Finalize Active Checkout Access in PostgreSQL (FENCED) ───
    // Generation-scoped compensation: if finalization loses lease or throws, revoke ONLY grants
    // with `rev <= nextGrantRevision` — NEVER deleting a newer valid approval (`rev > nextGrantRevision`)!
    // Also remove Approvefy-managed approval tags so Legacy Tag checkout mode cannot authorize
    // an uncommitted approval.
    const compensateUncommittedGrant = async (reason: string) => {
      if (
        !checkoutGrantSynced ||
        typeof revokeCheckoutApprovalGrantInShopify !== "function" ||
        !customerGid ||
        !companySnapshot?.id ||
        !locationGid ||
        !companyContactGid
      ) {
        return;
      }
      const compRes = await revokeCheckoutApprovalGrantInShopify(admin, {
        customerGid,
        companyGid: companySnapshot.id,
        locationGid,
        contactGid: companyContactGid,
        revocationRevision: nextGrantRevision,
      }).catch((e) => ({
        ok: false,
        verifiedRemoved: false,
        removedCount: 0,
        remainingGrantCount: 0,
        error: sanitizeDiagnosticMessage(e instanceof Error ? e.message : String(e)),
      }));
      if (approvalTagsApplied.length > 0 && customerGid) {
        await updateShopifyCustomerTagsStrict(
          admin,
          customerGid,
          approvalTagsApplied,
          ["status:pending"],
        ).catch(() => {});
      }
      await appendApprovalAuditLog(
        {
          shop,
          registrationId: reg.id,
          operationId: opId,
          eventType:
            compRes.ok && compRes.verifiedRemoved
              ? "approval.grant_compensated"
              : "approval.grant_compensation_failed",
          previousState: "grant_sync_pending",
          newState: "grant_sync_pending",
          outcome: compRes.ok && compRes.verifiedRemoved ? "succeeded" : "failed",
          errorCode: compRes.ok && compRes.verifiedRemoved ? reason : "CHECKOUT_GRANT_REVOCATION_FAILED",
          actorType: input.actorType,
          actorId: input.actorId ?? null,
          metadata: {
            revocationRevision: nextGrantRevision,
            tagsRolledBack: approvalTagsApplied,
          },
        },
        db,
      ).catch(() => {});
    };

    const verifiedAt = nowFn();
    let finalCommit: Awaited<ReturnType<typeof advanceFencedApprovalOperation>>;
    try {
      if (input.hooks?.afterStep) {
        await input.hooks.afterStep("before_final_commit", lease);
      }
      finalCommit = await advanceFencedApprovalOperation(
        lease,
        {
          status: "approved",
          approvalState: "verified_approved",
          approvalError: null,
          approvalVerifiedAt: verifiedAt,
          reviewedAt: verifiedAt,
          passwordHash: null,
          customerId: customerGid,
          shopifyCompanyId: companySnapshot.id,
          shopifyCompanyLocationId: locationGid,
          shopifyCompanyContactId: companyContactGid,
          registrationType: "company",
          customData,
          releaseLease: true,
          now: verifiedAt,
        },
        db,
      );
    } catch (commitErr) {
      await compensateUncommittedGrant("FINAL_COMMIT_DB_ERROR");
      throw commitErr;
    }

    if (!finalCommit.ok) {
      // Stale worker lost its lease after publishing grant — compensate immediately & abort without email!
      await compensateUncommittedGrant("STALE_WORKER_FENCED");
      await appendApprovalAuditLog(
        {
          shop,
          registrationId: reg.id,
          operationId: opId,
          eventType: "approval.fenced_abort",
          previousState: "verification_in_progress",
          newState: "verification_in_progress",
          outcome: "skipped",
          errorCode: "STALE_WORKER_FENCED",
          actorType: input.actorType,
          actorId: input.actorId ?? null,
        },
        db,
      ).catch(() => {});

      return {
        ok: false,
        operationId: opId,
        approvalState: "verification_in_progress",
        status: "pending",
        errorCode: "STALE_WORKER_FENCED",
        safeError:
          "Approval commit was blocked because a newer operation claimed this registration.",
        stepTimings,
      };
    }
    recordApprovalStep("verified_commit");

    // ─── Step 14: Trigger approval notification ONLY AFTER successful commit ───
    let notification: DispatchNotificationResult | undefined;
    if (input.sendNotification !== false) {
      notification = await dispatchRegistrationNotification(admin, {
        shop,
        registrationId: reg.id,
        kind: "approval",
        operationId: opId,
        actorType: input.actorType,
        actorId: input.actorId,
        shopName: input.shopName,
        shopEmail: input.shopEmail,
        notificationAdapter: input.notificationAdapter,
        db,
      });
    }
    recordApprovalStep("notification");
    try {
      const { syncCustomerPriceAccessBestEffort } = await import("./price-visibility.server");
      syncCustomerPriceAccessBestEffort(admin as never, {
        shop,
        registrationId: reg.id,
        customerGid,
      });
    } catch (priceAccessErr) {
      console.warn("[PriceVisibility] verified approval sync skipped:", priceAccessErr);
    }

    // ─── Step 15: Append sanitized approval audit event ───
    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "approval.completed",
        previousState: "verification_in_progress",
        newState: "verified_approved",
        outcome: "succeeded",
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        metadata: {
          shopifyCompanyId: companySnapshot.id,
          shopifyCompanyLocationId: locationGid,
          shopifyCompanyContactId: companyContactGid,
          assignedRoleName,
          notificationStatus: notification?.status ?? "not_requested",
        },
      },
      db,
    ).catch(() => {});

    return {
      ok: true,
      operationId: opId,
      approvalState: "verified_approved",
      status: "approved",
      customerGid: customerGid ?? undefined,
      companyGid: companySnapshot.id,
      locationGid,
      companyContactGid,
      assignedRoleId,
      assignedRoleName,
      notification,
      stepTimings,
    };
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);

    // If fenced out by another worker, DO NOT release or overwrite the newer worker's lease!
    if (classified.code === "STALE_WORKER_FENCED") {
      await appendApprovalAuditLog(
        {
          shop,
          registrationId: reg.id,
          operationId: opId,
          eventType: "approval.fenced_abort",
          previousState: "approval_in_progress",
          newState: "approval_in_progress",
          outcome: "skipped",
          errorCode: "STALE_WORKER_FENCED",
          actorType: input.actorType,
          actorId: input.actorId ?? null,
        },
        db,
      ).catch(() => {});

      return {
        ok: false,
        operationId: opId,
        approvalState: "approval_in_progress",
        status: "pending",
        errorCode: "STALE_WORKER_FENCED",
        safeError: classified.safeMessage,
        stepTimings,
      };
    }

    // After Step 12, never demote away from grant_sync_pending — outbox recovery depends on it.
    const failureState = prerequisitesCommitted
      ? ("grant_sync_pending" as const)
      : classified.targetState;

    writeWorkflowMeta(customData, {
      lastOperationId: opId,
      lastOutcomeCode: classified.code,
      ...(prerequisitesCommitted
        ? {
            grantSyncStatus: "failed" as const,
            // Preserve grantOutbox from Step 12 for durable recovery.
          }
        : {}),
    });
    writeB2bCompanyAdminSettings(customData, {
      ...(companyGid ? { shopifyCompanyId: companyGid } : {}),
      ...(locationGid ? { shopifyCompanyLocationId: locationGid } : {}),
      ...(companyContactGid ? { shopifyCompanyContactId: companyContactGid } : {}),
    });

    const diagnosticCause = sanitizeDiagnosticMessage(
      err instanceof Error ? err.message : typeof err === "string" ? err : "unexpected",
    );
    console.warn("[Approvefy V2] approval.failed", {
      shop,
      registrationId: reg.id,
      operationId: opId,
      errorCode: classified.code,
      retryable: classified.retryable,
      prerequisitesCommitted,
      hasCompanyId: Boolean(companyGid),
      hasLocationId: Boolean(locationGid),
      hasContactId: Boolean(companyContactGid),
      cause: diagnosticCause.slice(0, 300),
    });

    // Release lease & persist failure state cleanly (never mark status = "approved"!)
    await advanceFencedApprovalOperation(
      lease,
      {
        approvalState: failureState,
        approvalError: classified.safeMessage,
        customerId: customerGid ?? reg.customerId ?? null,
        shopifyCompanyId: companyGid ?? null,
        shopifyCompanyLocationId: locationGid ?? null,
        shopifyCompanyContactId: companyContactGid ?? null,
        registrationType: "company",
        customData,
        releaseLease: true,
        now: nowFn(),
      },
      db,
    ).catch(() => {});

    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "approval.failed",
        previousState: prerequisitesCommitted ? "grant_sync_pending" : "approval_in_progress",
        newState: failureState,
        outcome: failureState === "manual_review_required" ? "partial" : "failed",
        errorCode: classified.code,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        metadata: {
          retryable: classified.retryable,
          prerequisitesCommitted,
          hasCompanyId: Boolean(companyGid),
          hasLocationId: Boolean(locationGid),
          hasContactId: Boolean(companyContactGid),
          cause: diagnosticCause.slice(0, 300),
        },
      },
      db,
    ).catch(() => {});

    return {
      ok: false,
      operationId: opId,
      approvalState: failureState,
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      customerGid: customerGid ?? undefined,
      companyGid: companyGid ?? undefined,
      locationGid: locationGid ?? undefined,
      companyContactGid: companyContactGid ?? undefined,
      errorCode: classified.code,
      safeError: classified.safeMessage,
      candidateCompanies: readWorkflowMeta(customData).candidateCompanies,
      stepTimings,
    };
  }
}

// ─── 2. COMPANY-AWARE RECONCILIATION (Read-Only against Shopify — Never Auto-Grants!) ───

export type ReconciliationFindingCode =
  | "VERIFIED"
  | "MISSING_CUSTOMER"
  | "MISSING_COMPANY"
  | "MISSING_CONTACT"
  | "MISSING_LOCATION"
  | "REVOKED_ORDERING_PERMISSION"
  | "MISSING_CHECKOUT_GRANT"
  | "STALE_SHOPIFY_IDS"
  | "UNEXPECTED_COMPANY_MEMBERSHIP"
  | "PARTIAL_PREVIOUS_APPROVAL"
  | "SHOPIFY_API_ERROR";

export interface CompanyReconciliationResult {
  verified: boolean;
  findings: ReconciliationFindingCode[];
  recommendedState: ApprovalState;
  safeSummary: string;
  customerGid: string | null;
  companyGid: string | null;
  locationGid: string | null;
  companyContactGid: string | null;
}

/**
 * Verifies actual Shopify state for a B2B company registration without granting
 * any new purchasing permissions or blindly approving via email/tags.
 */
export async function reconcileCompanyRegistration(
  admin: EngineAdminGraphQL,
  input: {
    shop: string;
    registrationId: string;
    actorType?: AuditActorType;
    actorId?: string | null;
    operationId?: string;
    persistFindings?: boolean;
    db?: typeof prisma;
    now?: () => Date;
  },
): Promise<CompanyReconciliationResult> {
  const shop = normalizeTenantShop(input.shop);
  const db = input.db ?? prisma;
  const now = (input.now ?? (() => new Date()))();
  const opId = (input.operationId || "").trim() || `reconcile_${randomUUID()}`;

  const reg = await db.registration.findFirst({
    where: { id: input.registrationId, shop },
    select: {
      id: true,
      status: true,
      customerId: true,
      company: true,
      customData: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
      registrationType: true,
      approvalState: true,
      approvalLeaseExpiresAt: true,
    },
  });

  if (!reg) {
    return {
      verified: false,
      findings: ["MISSING_CUSTOMER"],
      recommendedState: "permanent_failure",
      safeSummary: "Registration not found for this store.",
      customerGid: null,
      companyGid: null,
      locationGid: null,
      companyContactGid: null,
    };
  }

  const ids = readRegistrationCompanyIds(reg);
  const customerGid = normalizeShopifyCustomerIdentifiers(reg.customerId).gid;
  const findings: ReconciliationFindingCode[] = [];
  const prevState = normalizeApprovalState(reg.approvalState, reg.status);

  try {
    if (!customerGid) {
      findings.push("MISSING_CUSTOMER");
    }
    if (!ids.shopifyCompanyId) {
      findings.push("MISSING_COMPANY");
    }
    if (!ids.shopifyCompanyLocationId) {
      findings.push("MISSING_LOCATION");
    }
    if (!ids.shopifyCompanyContactId) {
      findings.push("MISSING_CONTACT");
    }

    let customerSnap: ShopifyCustomerSnapshot | null = null;
    let companySnap: ShopifyCompanyFullSnapshot | null = null;
    let contactSnap: CompanyContactVerificationSnapshot | null = null;

    if (customerGid) {
      customerSnap = await fetchCustomerWithCompanyProfiles(admin, customerGid);
      if (!customerSnap) {
        findings.push("MISSING_CUSTOMER", "STALE_SHOPIFY_IDS");
      }
    }
    if (ids.shopifyCompanyId) {
      companySnap = await fetchCompanyFullSnapshot(admin, ids.shopifyCompanyId);
      if (!companySnap) {
        findings.push("MISSING_COMPANY", "STALE_SHOPIFY_IDS");
      }
    }
    if (ids.shopifyCompanyContactId) {
      contactSnap = await fetchCompanyContactVerificationSnapshot(
        admin,
        ids.shopifyCompanyContactId,
      );
      if (!contactSnap) {
        findings.push("MISSING_CONTACT", "STALE_SHOPIFY_IDS");
      }
    }

    if (companySnap && ids.shopifyCompanyLocationId) {
      const hasLocation = companySnap.locations.some(
        (l) => l.id === ids.shopifyCompanyLocationId,
      );
      if (!hasLocation) {
        findings.push("MISSING_LOCATION", "STALE_SHOPIFY_IDS");
      }
    }

    if (contactSnap && customerSnap && contactSnap.customerId !== customerSnap.id) {
      findings.push("UNEXPECTED_COMPANY_MEMBERSHIP");
    }
    if (contactSnap && companySnap && contactSnap.companyId !== companySnap.id) {
      findings.push("UNEXPECTED_COMPANY_MEMBERSHIP");
    }

    // Check if customer belongs to an unexpected company not matching stored companyId
    if (customerSnap && ids.shopifyCompanyId && customerSnap.companyContactProfiles.length > 0) {
      const linkedToStored = customerSnap.companyContactProfiles.some(
        (p) => p.company.id === ids.shopifyCompanyId,
      );
      if (!linkedToStored) {
        findings.push("UNEXPECTED_COMPANY_MEMBERSHIP");
      }
    }

    if (contactSnap && ids.shopifyCompanyLocationId) {
      const hasOrderingRole = contactSnap.roleAssignments.some(
        (ra) =>
          ra.companyLocationId === ids.shopifyCompanyLocationId &&
          isVerifiedOrderingRoleName(ra.roleName),
      );
      if (!hasOrderingRole) {
        findings.push("REVOKED_ORDERING_PERMISSION");
      }
    }

    // Phase 05 read-only checkout approval grant verification (NEVER auto-backfills!)
    if (
      typeof verifyCustomerCheckoutGrantInShopify === "function" &&
      customerGid &&
      ids.shopifyCompanyId &&
      ids.shopifyCompanyLocationId &&
      ids.shopifyCompanyContactId
    ) {
      const grantCheck = await verifyCustomerCheckoutGrantInShopify(admin, {
        customerGid,
        companyGid: ids.shopifyCompanyId,
        locationGid: ids.shopifyCompanyLocationId,
        contactGid: ids.shopifyCompanyContactId,
      });
      if (!grantCheck.hasGrant) {
        findings.push("MISSING_CHECKOUT_GRANT");
      }
    }

    const uniqueFindings = [...new Set(findings)];
    const hasSomeIds = Boolean(
      customerGid ||
        ids.shopifyCompanyId ||
        ids.shopifyCompanyLocationId ||
        ids.shopifyCompanyContactId,
    );
    if (uniqueFindings.length > 0 && hasSomeIds && reg.status === "pending") {
      if (!uniqueFindings.includes("PARTIAL_PREVIOUS_APPROVAL")) {
        uniqueFindings.push("PARTIAL_PREVIOUS_APPROVAL");
      }
    }

    let recommendedState: ApprovalState;
    let safeSummary: string;
    const verified = uniqueFindings.length === 0;

    if (verified) {
      // Even if Shopify looks fully valid, reconciliation NEVER silently promotes a pending row
      // into approved without an explicit approval action; it verifies existing approved rows cleanly.
      recommendedState = reg.status === "approved" ? "verified_approved" : "manual_review_required";
      safeSummary =
        reg.status === "approved"
          ? "Shopify customer, company, location, and ordering permission are verified."
          : "Shopify B2B company membership exists while the registration is still pending. Review and approve explicitly.";
    } else if (
      uniqueFindings.includes("UNEXPECTED_COMPANY_MEMBERSHIP") ||
      uniqueFindings.includes("STALE_SHOPIFY_IDS")
    ) {
      recommendedState = "manual_review_required";
      safeSummary =
        "Shopify company association differs from the stored registration record. Manual review is required.";
    } else {
      recommendedState = "recoverable_failure";
      safeSummary = uniqueFindings.includes("REVOKED_ORDERING_PERMISSION")
        ? "Ordering permission is missing or was revoked in Shopify for this company location."
        : uniqueFindings.includes("MISSING_CHECKOUT_GRANT")
          ? "Shopify B2B company membership exists, but Approvefy checkout approval evidence is missing or revoked. Explicit merchant re-approval is required before Strict B2B checkout access is granted."
          : "Shopify B2B setup is incomplete. Use Retry approval to safely reconcile and complete.";
    }

    if (input.persistFindings !== false) {
      const leaseActive = Boolean(
        reg.approvalLeaseExpiresAt && reg.approvalLeaseExpiresAt.getTime() > now.getTime(),
      );
      if (!leaseActive) {
        const customData = cloneCustomData(reg.customData);
        writeWorkflowMeta(customData, {
          lastReconciledAt: now.toISOString(),
          lastReconciliationFindings: verified ? ["VERIFIED"] : uniqueFindings,
        });
        await db.registration.updateMany({
          where: {
            id: reg.id,
            shop,
            OR: [{ approvalLeaseExpiresAt: null }, { approvalLeaseExpiresAt: { lte: now } }],
          },
          data: {
            approvalState: recommendedState,
            approvalError: verified && reg.status === "approved" ? null : safeSummary,
            ...(verified && reg.status === "approved" ? { approvalVerifiedAt: now } : {}),
            customData: customData as Prisma.InputJsonValue,
          },
        });
      }

      await appendApprovalAuditLog(
        {
          shop,
          registrationId: reg.id,
          operationId: opId,
          eventType: verified ? "reconciliation.verified" : "reconciliation.drift_detected",
          previousState: prevState,
          newState: recommendedState,
          outcome: verified ? "succeeded" : "partial",
          errorCode: verified ? null : uniqueFindings[0] ?? "DRIFT",
          actorType: input.actorType ?? "system",
          actorId: input.actorId ?? null,
          metadata: {
            findings: verified ? ["VERIFIED"] : uniqueFindings,
            publicStatus: reg.status,
          },
        },
        db,
      ).catch(() => {});
    }

    return {
      verified,
      findings: verified ? ["VERIFIED"] : uniqueFindings,
      recommendedState,
      safeSummary,
      customerGid,
      companyGid: ids.shopifyCompanyId,
      locationGid: ids.shopifyCompanyLocationId,
      companyContactGid: ids.shopifyCompanyContactId,
    };
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);
    return {
      verified: false,
      findings: ["SHOPIFY_API_ERROR"],
      recommendedState: prevState,
      safeSummary: classified.safeMessage,
      customerGid,
      companyGid: ids.shopifyCompanyId,
      locationGid: ids.shopifyCompanyLocationId,
      companyContactGid: ids.shopifyCompanyContactId,
    };
  }
}

// ─── 3. SHARED IDEMPOTENT REJECTION & REVOCATION WORKFLOW (Section 10) ───

export interface RejectionOrRevocationInput {
  shop: string;
  registrationId: string;
  approvedTagsToRemove?: string[];
  actorType: AuditActorType;
  actorId?: string | null;
  operationId?: string;
  leaseDurationMs?: number;
  sendNotification?: boolean;
  shopName?: string;
  shopEmail?: string;
  notificationAdapter?: NotificationAdapter;
  db?: typeof prisma;
  now?: () => Date;
  hooks?: {
    afterStep?: (step: string, lease: ApprovalOperationLease) => Promise<void>;
  };
}

export interface RejectionOrRevocationResult {
  ok: boolean;
  operationId: string;
  approvalState: ApprovalState;
  status: "pending" | "approved" | "denied";
  revokedRoleAssignmentIds: string[];
  removedApprovalTags: string[];
  independentPermissionsRemaining: boolean;
  independentRoleCount: number;
  errorCode?: ApprovalErrorCode;
  safeError?: string;
  notification?: DispatchNotificationResult;
}

/**
 * Shared idempotent rejection & B2B permission revocation engine.
 * - Coordinates with concurrent approvals via the same atomic lease.
 * - Revokes ONLY Approvefy-granted role assignments (never blind `revokeAll` across unrelated roles/locations).
 * - Removes ONLY Approvefy-managed approval tags (preserves unrelated merchant tags).
 * - Re-queries Shopify to verify targeted roles were actually revoked.
 * - Reports clearly when independent Shopify permissions remain.
 * - NEVER deletes a Shopify company!
 */
export async function executeRejectionOrRevocation(
  admin: EngineAdminGraphQL,
  input: RejectionOrRevocationInput,
): Promise<RejectionOrRevocationResult> {
  const shop = normalizeTenantShop(input.shop);
  const db = input.db ?? prisma;
  const nowFn = input.now ?? (() => new Date());
  const opId = (input.operationId || "").trim() || `revoke_${randomUUID()}`;

  const reg = await db.registration.findFirst({
    where: { id: input.registrationId, shop },
    select: {
      id: true,
      shop: true,
      customerId: true,
      email: true,
      firstName: true,
      status: true,
      customData: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
      registrationType: true,
      approvalState: true,
      passwordHash: true,
    },
  });

  if (!reg) {
    return {
      ok: false,
      operationId: opId,
      approvalState: "revocation_failed",
      status: "pending",
      revokedRoleAssignmentIds: [],
      removedApprovalTags: [],
      independentPermissionsRemaining: false,
      independentRoleCount: 0,
      errorCode: "CROSS_TENANT_OR_NOT_FOUND",
      safeError: "Registration not found for this store.",
    };
  }

  const claim = await claimApprovalOperationLease(shop, reg.id, {
    mode: "revoke",
    operationId: opId,
    leaseDurationMs: input.leaseDurationMs,
    now: nowFn(),
    db,
  });

  if (!claim.acquired || !claim.lease) {
    if (claim.reason === "already_revoked") {
      const meta = readWorkflowMeta(reg.customData);
      return {
        ok: true,
        operationId: opId,
        approvalState: "revocation_completed",
        status: "denied",
        revokedRoleAssignmentIds: [],
        removedApprovalTags: [],
        independentPermissionsRemaining: Boolean(meta.independentPermissionsRemaining),
        independentRoleCount: meta.independentRoleCount ?? 0,
      };
    }
    return {
      ok: false,
      operationId: opId,
      approvalState: claim.activeState ?? normalizeApprovalState(reg.approvalState, reg.status),
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      revokedRoleAssignmentIds: [],
      removedApprovalTags: [],
      independentPermissionsRemaining: false,
      independentRoleCount: 0,
      errorCode: claim.reason === "lease_active" ? "LEASE_ACTIVE" : "INELIGIBLE_STATE",
      safeError:
        claim.reason === "lease_active"
          ? "Cannot reject or revoke while another approval or revocation operation is active."
          : "Registration cannot be rejected or revoked right now.",
    };
  }

  const lease: ApprovalOperationLease = claim.lease;
  const customData = cloneCustomData(reg.customData);
  const meta = readWorkflowMeta(customData);
  const ids = readRegistrationCompanyIds(reg);
  const customerGid = normalizeShopifyCustomerIdentifiers(reg.customerId).gid;
  const isCompany = readRegistrationType(reg) === "company";

  await appendApprovalAuditLog(
    {
      shop,
      registrationId: reg.id,
      operationId: opId,
      eventType: "revocation.started",
      previousState: lease.previousState,
      newState: "revocation_in_progress",
      outcome: "started",
      actorType: input.actorType,
      actorId: input.actorId ?? null,
    },
    db,
  ).catch(() => {});

  const revokedRoleIds: string[] = [];
  let removedApprovalTags: string[] = [];
  let independentPermissionsRemaining = false;
  let independentRoleCount = 0;

  try {
    // 1. Scoped B2B Company Contact Role Revocation (NEVER delete the company!)
    if (isCompany && ids.shopifyCompanyContactId) {
      const contactBefore = await fetchCompanyContactVerificationSnapshot(
        admin,
        ids.shopifyCompanyContactId,
      );

      if (contactBefore) {
        const trackedRoleIds = new Set(
          (meta.grantedRoleAssignmentIds ?? []).map((id) => id.trim()).filter(Boolean),
        );

        let targetRoleIds: string[];
        if (trackedRoleIds.size > 0) {
          // Strictest scope: revoke ONLY the exact role assignments recorded as granted by Approvefy!
          targetRoleIds = contactBefore.roleAssignments
            .filter((ra) => trackedRoleIds.has(ra.id))
            .map((ra) => ra.id);
        } else if (ids.shopifyCompanyLocationId) {
          // Legacy pre-V2 approved company row: revoke ONLY ordering role assignments at this registration's location!
          targetRoleIds = contactBefore.roleAssignments
            .filter(
              (ra) =>
                ra.companyLocationId === ids.shopifyCompanyLocationId &&
                isVerifiedOrderingRoleName(ra.roleName),
            )
            .map((ra) => ra.id);
        } else {
          targetRoleIds = [];
        }

        if (targetRoleIds.length > 0) {
          const revokeRes = await runGraphql<{
            companyContactRevokeRoles?: {
              revokedRoleAssignmentIds?: string[];
              userErrors?: Array<{ field?: string[]; message?: string }>;
            };
          }>(
            admin,
            `#graphql
            mutation V2CompanyContactRevokeRoles(
              $companyContactId: ID!
              $roleAssignmentIds: [ID!]!
            ) {
              companyContactRevokeRoles(
                companyContactId: $companyContactId
                roleAssignmentIds: $roleAssignmentIds
                revokeAll: false
              ) {
                revokedRoleAssignmentIds
                userErrors { field message }
              }
            }`,
            {
              companyContactId: ids.shopifyCompanyContactId,
              roleAssignmentIds: targetRoleIds,
            },
          );
          assertNoTopLevelErrors(
            revokeRes.errors,
            "Could not revoke company contact ordering permissions.",
          );
          assertNoUserErrors(
            revokeRes.data?.companyContactRevokeRoles?.userErrors,
            "Could not revoke company contact ordering permissions.",
          );

          for (const id of revokeRes.data?.companyContactRevokeRoles?.revokedRoleAssignmentIds ??
            targetRoleIds) {
            if (id) revokedRoleIds.push(id.trim());
          }
        }

        // Re-query Shopify to VERIFY targeted roles are actually gone AND detect remaining independent permissions!
        const contactAfter = await fetchCompanyContactVerificationSnapshot(
          admin,
          ids.shopifyCompanyContactId,
        );
        if (contactAfter) {
          const stillActiveTargeted = contactAfter.roleAssignments.filter((ra) =>
            targetRoleIds.includes(ra.id),
          );
          if (stillActiveTargeted.length > 0) {
            throw new B2bApprovalEngineError({
              code: "REVOCATION_VERIFICATION_FAILED",
              targetState: "recoverable_failure",
              retryable: true,
              safeMessage:
                "Shopify verification found that one or more targeted B2B purchasing roles are still active. Retry revocation.",
            });
          }

          independentRoleCount = contactAfter.roleAssignments.length;
          independentPermissionsRemaining = independentRoleCount > 0;
        }
      }
    }

    // 2. Scoped approval tag removal (preserves unrelated merchant tags!)
    if (customerGid) {
      const trackedTags = meta.grantedApprovalTags ?? [];
      const fallbackApprovedTags = input.approvedTagsToRemove ?? ["status:approved"];
      const managedTagsToRemove = mergeUniqueCustomerTags(
        ["status:pending", "status:approved"],
        trackedTags.length > 0 ? trackedTags : fallbackApprovedTags,
      );
      await updateShopifyCustomerTagsStrict(
        admin,
        customerGid,
        managedTagsToRemove,
        ["status:denied"],
      );
      removedApprovalTags = managedTagsToRemove;
    }

    // 2B. Phase 05 / Phase 07: Revoke & verify removal of Approvefy checkout approval grant ONLY for
    // this specific (customer, company, location, contact) tuple with a monotonic `revocationRevision`
    // tombstone so delayed approval workers CANNOT resurrect this revoked grant!
    const revocationRevision = Math.max(meta.checkoutGrantRevision ?? 0, lease.approvalVersion) + 1;
    if (
      typeof revokeCheckoutApprovalGrantInShopify === "function" &&
      isCompany &&
      customerGid &&
      ids.shopifyCompanyId &&
      ids.shopifyCompanyLocationId &&
      ids.shopifyCompanyContactId
    ) {
      const revokeGrantRes = await revokeCheckoutApprovalGrantInShopify(admin, {
        customerGid,
        companyGid: ids.shopifyCompanyId,
        locationGid: ids.shopifyCompanyLocationId,
        contactGid: ids.shopifyCompanyContactId,
        revocationRevision,
      });
      if (!revokeGrantRes.ok || !revokeGrantRes.verifiedRemoved) {
        writeWorkflowMeta(customData, {
          checkoutGrantRevocationIncomplete: true,
          checkoutGrantRevision: revocationRevision,
          grantSyncStatus: "failed",
        });
        throw new B2bApprovalEngineError({
          code: "CHECKOUT_GRANT_REVOCATION_FAILED",
          targetState: "recoverable_failure",
          retryable: true,
          safeMessage:
            revokeGrantRes.error ||
            "Security risk: Approvefy checkout authorization could not be confirmed as removed in Shopify. Retry revocation immediately.",
        });
      }
      writeWorkflowMeta(customData, {
        checkoutGrantSynced: false,
        checkoutGrantRevision: revocationRevision,
        checkoutGrantRevocationIncomplete: false,
        grantSyncStatus: "revoked",
        grantOutbox: null,
      });
    }

    if (input.hooks?.afterStep) {
      await input.hooks.afterStep("before_revocation_commit", lease);
    }

    // 3. Fenced final commit in PostgreSQL
    const completedAt = nowFn();
    const remainingTrackedIds = (meta.grantedRoleAssignmentIds ?? []).filter(
      (id) => !revokedRoleIds.includes(id),
    );
    writeWorkflowMeta(customData, {
      lastOperationId: opId,
      lastOutcomeCode: independentPermissionsRemaining
        ? "REVOKED_WITH_INDEPENDENT_PERMISSIONS"
        : "REVOCATION_COMPLETED",
      grantedRoleAssignmentIds: remainingTrackedIds,
      independentPermissionsRemaining,
      independentRoleCount,
    });

    const diagnosticNotice = independentPermissionsRemaining
      ? `Approvefy permissions were revoked, but ${independentRoleCount} independently assigned Shopify B2B role(s) remain on this contact.`
      : null;

    const commit = await advanceFencedApprovalOperation(
      lease,
      {
        status: "denied",
        approvalState: "revocation_completed",
        approvalError: diagnosticNotice,
        reviewedAt: completedAt,
        // Historical credential values predate this workflow and stay untouched.
        ...(isStoredRegistrationPassword(reg.passwordHash) ? { passwordHash: null } : {}),
        customData,
        releaseLease: true,
        now: completedAt,
      },
      db,
    );

    if (!commit.ok) {
      return {
        ok: false,
        operationId: opId,
        approvalState: "revocation_in_progress",
        status: (reg.status as "pending" | "approved" | "denied") || "pending",
        revokedRoleAssignmentIds: revokedRoleIds,
        removedApprovalTags,
        independentPermissionsRemaining,
        independentRoleCount,
        errorCode: "STALE_WORKER_FENCED",
        safeError: "Revocation lost its active lease and aborted safely.",
      };
    }

    // 4. Trigger rejection email ONLY after confirmed revocation commit (idempotent!)
    let notification: DispatchNotificationResult | undefined;
    if (input.sendNotification !== false) {
      notification = await dispatchRegistrationNotification(admin, {
        shop,
        registrationId: reg.id,
        kind: "rejection",
        operationId: opId,
        actorType: input.actorType,
        actorId: input.actorId,
        shopName: input.shopName,
        shopEmail: input.shopEmail,
        notificationAdapter: input.notificationAdapter,
        db,
      });
    }

    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "revocation.completed",
        previousState: "revocation_in_progress",
        newState: "revocation_completed",
        outcome: "succeeded",
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        metadata: {
          revokedRoleCount: revokedRoleIds.length,
          removedTagCount: removedApprovalTags.length,
          independentPermissionsRemaining,
          independentRoleCount,
          notificationStatus: notification?.status ?? "not_requested",
        },
      },
      db,
    ).catch(() => {});

    try {
      const { syncCustomerPriceAccessBestEffort } = await import("./price-visibility.server");
      syncCustomerPriceAccessBestEffort(admin as never, {
        shop,
        registrationId: reg.id,
        customerGid: reg.customerId,
      });
    } catch (priceAccessErr) {
      console.warn("[PriceVisibility] revocation sync skipped:", priceAccessErr);
    }

    return {
      ok: true,
      operationId: opId,
      approvalState: "revocation_completed",
      status: "denied",
      revokedRoleAssignmentIds: revokedRoleIds,
      removedApprovalTags,
      independentPermissionsRemaining,
      independentRoleCount,
      safeError: diagnosticNotice ?? undefined,
      notification,
    };
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);
    const errorCode: ApprovalErrorCode =
      classified.code === "CHECKOUT_GRANT_REVOCATION_FAILED"
        ? "CHECKOUT_GRANT_REVOCATION_FAILED"
        : classified.code === "REVOCATION_VERIFICATION_FAILED"
          ? "REVOCATION_VERIFICATION_FAILED"
          : classified.code === "STALE_WORKER_FENCED"
            ? "STALE_WORKER_FENCED"
            : "REVOCATION_FAILED";

    if (errorCode !== "STALE_WORKER_FENCED") {
      writeWorkflowMeta(customData, {
        lastOperationId: opId,
        lastOutcomeCode: errorCode,
      });
      await advanceFencedApprovalOperation(
        lease,
        {
          approvalState: "revocation_failed",
          approvalError: classified.safeMessage,
          customData,
          releaseLease: true,
          now: nowFn(),
        },
        db,
      ).catch(() => {});
    }

    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "revocation.failed",
        previousState: "revocation_in_progress",
        newState: "revocation_failed",
        outcome: "failed",
        errorCode,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
      },
      db,
    ).catch(() => {});

    return {
      ok: false,
      operationId: opId,
      approvalState: "revocation_failed",
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      revokedRoleAssignmentIds: revokedRoleIds,
      removedApprovalTags,
      independentPermissionsRemaining,
      independentRoleCount,
      errorCode,
      safeError: classified.safeMessage,
    };
  }
}

/**
 * Phase 07: Durable Crash-Recovery Worker for Commit-Before-Grant Outbox (`grant_sync_pending`).
 *
 * Safely resumes registrations whose process terminated (`SIGKILL` / `OOM` / network timeout)
 * after Step 12 durably committed `grant_sync_pending` + `grantOutbox` in PostgreSQL and before
 * Step 14 finalized `verified_approved`.
 *
 * Guarantees:
 * - Idempotent across repeated invocations & expired leases.
 * - Uses monotonic `expectedRevision` + `compareDigest` CAS so stale recovery cannot resurrect
 *   a grant that was revoked in the meantime.
 * - Never sends approval notifications until the checkout grant is independently verified in Shopify
 *   and `verified_approved` is durably committed in PostgreSQL.
 */
export async function syncPendingCheckoutGrantOutbox(
  admin: EngineAdminGraphQL,
  input: {
    shop: string;
    registrationId: string;
    actorType: AuditActorType;
    actorId?: string | null;
    sendNotification?: boolean;
    shopName?: string;
    shopEmail?: string;
    notificationAdapter?: NotificationAdapter;
    leaseDurationMs?: number;
    now?: () => Date;
    db?: typeof prisma;
  },
): Promise<{
  ok: boolean;
  recovered: boolean;
  approvalState: ApprovalState;
  status: "pending" | "approved" | "denied";
  errorCode?: ApprovalErrorCode;
  safeError?: string;
}> {
  const db = input.db ?? prisma;
  const nowFn = input.now ?? (() => new Date());
  const shop = normalizeTenantShop(input.shop);
  const opId = `outbox_${randomUUID()}`;

  const reg = await db.registration.findFirst({
    where: { id: input.registrationId, shop },
    select: {
      id: true,
      shop: true,
      status: true,
      approvalState: true,
      customData: true,
      customerId: true,
      shopifyCompanyId: true,
      shopifyCompanyLocationId: true,
      shopifyCompanyContactId: true,
    },
  });

  if (!reg) {
    return {
      ok: false,
      recovered: false,
      approvalState: "recoverable_failure",
      status: "pending",
      errorCode: "CROSS_TENANT_OR_NOT_FOUND",
      safeError: "Registration not found for this store.",
    };
  }

  const prevState = normalizeApprovalState(reg.approvalState, reg.status);
  if (prevState === "verified_approved" && reg.status === "approved") {
    return {
      ok: true,
      recovered: false,
      approvalState: "verified_approved",
      status: "approved",
    };
  }

  const meta = readWorkflowMeta(reg.customData);
  const outbox = meta.grantOutbox;
  if (prevState !== "grant_sync_pending" || !outbox || outbox.action !== "publish") {
    return {
      ok: false,
      recovered: false,
      approvalState: prevState,
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      errorCode: "INELIGIBLE_STATE",
      safeError: "Registration does not have a pending checkout grant outbox entry to recover.",
    };
  }

  const claim = await claimApprovalOperationLease(shop, reg.id, {
    mode: "approve",
    operationId: opId,
    leaseDurationMs: input.leaseDurationMs,
    now: nowFn(),
    db,
  });

  if (!claim.acquired || !claim.lease) {
    return {
      ok: false,
      recovered: false,
      approvalState: claim.activeState ?? prevState,
      status: (reg.status as "pending" | "approved" | "denied") || "pending",
      errorCode: claim.reason === "lease_active" ? "LEASE_ACTIVE" : "INELIGIBLE_STATE",
      safeError: "Another worker currently holds an active lease for this registration.",
    };
  }

  const lease = claim.lease;
  const customData = cloneCustomData(reg.customData);
  const recoveryRevision = Math.max(outbox.grantRevision, lease.approvalVersion) + 1;

  try {
    const grantRes = await publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid: outbox.customerGid,
      companyGid: outbox.companyGid,
      locationGid: outbox.locationGid,
      contactGid: outbox.contactGid,
      expectedRevision: recoveryRevision,
    });

    if (grantRes.staleRevisionBlocked) {
      await advanceFencedApprovalOperation(
        lease,
        {
          approvalState: "manual_review_required",
          approvalError:
            "Checkout grant recovery was blocked because a newer approval or revocation exists in Shopify.",
          releaseLease: true,
          now: nowFn(),
        },
        db,
      ).catch(() => {});
      return {
        ok: false,
        recovered: false,
        approvalState: "manual_review_required",
        status: "pending",
        errorCode: "STALE_WORKER_FENCED",
        safeError:
          "Checkout grant recovery was blocked because a newer approval or revocation exists in Shopify.",
      };
    }

    if (!grantRes.ok) {
      throw new B2bApprovalEngineError({
        code: "CHECKOUT_GRANT_SYNC_FAILED",
        targetState: "recoverable_failure",
        retryable: true,
        safeMessage: grantRes.error || "Could not publish pending checkout grant during recovery.",
      });
    }

    const tagsToApplyFinal =
      outbox.tagsToApply && outbox.tagsToApply.length > 0 ? outbox.tagsToApply : ["status:approved"];
    await updateShopifyCustomerTagsStrict(
      admin,
      outbox.customerGid,
      ["status:pending", "status:denied"],
      tagsToApplyFinal,
    );

    const verifiedAt = nowFn();
    writeWorkflowMeta(customData, {
      lastOperationId: opId,
      lastOutcomeCode: "VERIFIED_APPROVED",
      checkoutGrantSynced: true,
      checkoutGrantRevision: grantRes.revision ?? recoveryRevision,
      checkoutGrantVerifiedAt: verifiedAt.toISOString(),
      checkoutGrantRevocationIncomplete: false,
      grantSyncStatus: "synced",
      grantOutbox: null,
    });

    const finalCommit = await advanceFencedApprovalOperation(
      lease,
      {
        status: "approved",
        approvalState: "verified_approved",
        approvalError: null,
        approvalVerifiedAt: verifiedAt,
        reviewedAt: verifiedAt,
        passwordHash: null,
        customerId: outbox.customerGid,
        shopifyCompanyId: outbox.companyGid,
        shopifyCompanyLocationId: outbox.locationGid,
        shopifyCompanyContactId: outbox.contactGid,
        registrationType: "company",
        customData,
        releaseLease: true,
        now: verifiedAt,
      },
      db,
    );

    if (!finalCommit.ok) {
      await revokeCheckoutApprovalGrantInShopify(admin, {
        customerGid: outbox.customerGid,
        companyGid: outbox.companyGid,
        locationGid: outbox.locationGid,
        contactGid: outbox.contactGid,
        revocationRevision: recoveryRevision,
      }).catch(() => {});
      // Roll back approval tags so Legacy Tag mode cannot authorize an uncommitted recovery.
      await updateShopifyCustomerTagsStrict(
        admin,
        outbox.customerGid,
        tagsToApplyFinal,
        ["status:pending"],
      ).catch(() => {});
      return {
        ok: false,
        recovered: false,
        approvalState: "grant_sync_pending",
        status: "pending",
        errorCode: "STALE_WORKER_FENCED",
        safeError: "Grant outbox recovery lost its lease before finalization.",
      };
    }

    if (input.sendNotification !== false) {
      await dispatchRegistrationNotification(admin, {
        shop,
        registrationId: reg.id,
        kind: "approval",
        operationId: opId,
        actorType: input.actorType,
        actorId: input.actorId,
        shopName: input.shopName,
        shopEmail: input.shopEmail,
        notificationAdapter: input.notificationAdapter,
        db,
      });
    }

    await appendApprovalAuditLog(
      {
        shop,
        registrationId: reg.id,
        operationId: opId,
        eventType: "approval.grant_outbox_recovered",
        previousState: "grant_sync_pending",
        newState: "verified_approved",
        outcome: "succeeded",
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        metadata: { grantRevision: grantRes.revision ?? recoveryRevision },
      },
      db,
    ).catch(() => {});

    try {
      const { syncCustomerPriceAccessBestEffort } = await import("./price-visibility.server");
      syncCustomerPriceAccessBestEffort(admin as never, {
        shop,
        registrationId: reg.id,
        customerGid: outbox.customerGid,
      });
    } catch (priceAccessErr) {
      console.warn("[PriceVisibility] recovered approval sync skipped:", priceAccessErr);
    }

    return {
      ok: true,
      recovered: true,
      approvalState: "verified_approved",
      status: "approved",
    };
  } catch (err) {
    const classified = classifyAndSanitizeShopifyError(err);
    // Preserve grant_sync_pending + outbox so subsequent retries can safely finish!
    await advanceFencedApprovalOperation(
      lease,
      {
        approvalState: "grant_sync_pending",
        approvalError: classified.safeMessage,
        customData,
        releaseLease: true,
        now: nowFn(),
      },
      db,
    ).catch(() => {});
    return {
      ok: false,
      recovered: false,
      approvalState: "grant_sync_pending",
      status: "pending",
      errorCode: classified.code,
      safeError: classified.safeMessage,
    };
  }
}
