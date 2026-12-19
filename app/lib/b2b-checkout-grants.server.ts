/**
 * Phase 05: Trusted App-Owned Customer Checkout Approval Evidence Metafield Service.
 *
 * Writes and verifies compact `$app:approvefy / b2b_checkout_grants` JSON metafields
 * on Shopify Customer resources so the native Cart & Checkout Validation Function can
 * enforce Strict B2B mode strictly on verified `(customer, company, contact, location)` tuples.
 *
 * Security Invariants:
 * 1. App-owned reserved namespace (`$app:approvefy`) with `customerAccount: NONE`, `storefront: NONE`,
 *    `admin: MERCHANT_READ` — customers, storefront JS, and other apps CANNOT modify approval grants.
 * 2. Every publish and revoke is followed by an independent Shopify read-back verification.
 * 3. Multi-company safe: publishing or revoking one company/location tuple preserves grants for other
 *    companies/locations owned by the same customer.
 * 4. Contains zero secrets, passwords, emails, or unnecessary PII (only GIDs, status, revision).
 */

import {
  B2B_CHECKOUT_GRANTS_KEY,
  CHECKOUT_VALIDATION_METAFIELD_NAMESPACE,
  hasMatchingCheckoutApprovalGrant,
  parseCheckoutApprovalGrantsPayload,
  removeCheckoutApprovalGrant,
  upsertCheckoutApprovalGrant,
  type CheckoutApprovalGrantsPayload,
} from "./checkout-validation-config";
import { sanitizeDiagnosticMessage } from "./b2b-approval-state";

export type GrantsAdminGraphQL = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

async function runGraphql<T>(
  admin: GrantsAdminGraphQL,
  query: string,
  variables?: Record<string, unknown>,
): Promise<{ data?: T; errors?: Array<{ message?: string }> }> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  return (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
}

/**
 * Ensures the app-owned metafield definition exists with non-editable access restrictions
 * (`admin: MERCHANT_READ`, `customerAccount: NONE`, `storefront: NONE`).
 * Idempotent: treats "already exists / taken" userErrors as success.
 */
export async function ensureCheckoutGrantsMetafieldDefinition(
  admin: GrantsAdminGraphQL,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const json = await runGraphql<{
      metafieldDefinitionCreate?: {
        createdDefinition?: { id?: string } | null;
        userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
      };
    }>(
      admin,
      `#graphql
      mutation ApprovefyEnsureMetafieldDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition {
            id
            namespace
            key
            ownerType
          }
          userErrors {
            field
            message
            code
          }
        }
      }`,
      {
        definition: {
          name: "Approvefy B2B Checkout Approval Grants",
          namespace: CHECKOUT_VALIDATION_METAFIELD_NAMESPACE,
          key: B2B_CHECKOUT_GRANTS_KEY,
          type: "json",
          ownerType: "CUSTOMER",
          access: {
            admin: "MERCHANT_READ",
            customerAccount: "NONE",
            storefront: "NONE",
          },
        },
      },
    );
    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      // Non-fatal if metafieldDefinitionCreate lacks optional permission, since $app metafields
      // can still be written via metafieldsSet directly; return warning string.
      return { ok: false, error: sanitizeDiagnosticMessage(topErr) };
    }
    const userErrors = json.data?.metafieldDefinitionCreate?.userErrors ?? [];
    const realErrors = userErrors.filter(
      (e) => !/taken|already exists|duplicate/i.test(`${e.message ?? ""} ${e.code ?? ""}`),
    );
    if (realErrors.length > 0) {
      return {
        ok: false,
        error: sanitizeDiagnosticMessage(realErrors.map((e) => e.message).join("; ")),
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function readCustomerCheckoutApprovalGrants(
  admin: GrantsAdminGraphQL,
  customerGid: string,
): Promise<{
  ok: boolean;
  customerExists: boolean;
  payload: CheckoutApprovalGrantsPayload;
  rawValue: string | null;
  compareDigest: string | null;
  error?: string;
}> {
  try {
    const json = await runGraphql<{
      customer?: {
        id?: string;
        approvalGrants?: {
          id?: string;
          value?: string;
          type?: string;
          compareDigest?: string | null;
        } | null;
      } | null;
    }>(
      admin,
      `#graphql
      query ApprovefyCustomerCheckoutGrants($id: ID!) {
        customer(id: $id) {
          id
          approvalGrants: metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
            id
            value
            type
            compareDigest
          }
        }
      }`,
      { id: customerGid },
    );

    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return {
        ok: false,
        customerExists: false,
        payload: { v: 1, grants: [] },
        rawValue: null,
        compareDigest: null,
        error: sanitizeDiagnosticMessage(topErr),
      };
    }

    const cust = json.data?.customer;
    if (!cust?.id) {
      return {
        ok: true,
        customerExists: false,
        payload: { v: 1, grants: [] },
        rawValue: null,
        compareDigest: null,
      };
    }

    const rawValue = cust.approvalGrants?.value ?? null;
    const compareDigest = cust.approvalGrants?.compareDigest ?? null;
    const parsed = parseCheckoutApprovalGrantsPayload(rawValue);
    if (!parsed.ok) {
      return {
        ok: false,
        customerExists: true,
        payload: { v: 1, grants: [] },
        rawValue,
        compareDigest,
        error: `Existing checkout grant metafield is invalid (${parsed.reason}).`,
      };
    }

    return {
      ok: true,
      customerExists: true,
      payload: parsed.payload,
      rawValue,
      compareDigest,
    };
  } catch (err) {
    return {
      ok: false,
      customerExists: false,
      payload: { v: 1, grants: [] },
      rawValue: null,
      compareDigest: null,
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function writeCustomerCheckoutApprovalGrants(
  admin: GrantsAdminGraphQL,
  customerGid: string,
  payload: CheckoutApprovalGrantsPayload,
  compareDigest: string | null,
): Promise<{ ok: boolean; conflict?: boolean; error?: string }> {
  const serialized = JSON.stringify(payload);
  try {
    const metafieldInput: Record<string, unknown> = {
      ownerId: customerGid,
      namespace: CHECKOUT_VALIDATION_METAFIELD_NAMESPACE,
      key: B2B_CHECKOUT_GRANTS_KEY,
      type: "json",
      value: serialized,
    };
    // Optimistic compare-and-set (CAS) using Shopify Admin API 2026-01 `compareDigest`
    // so concurrent updates for multiple companies never overwrite unrelated grants.
    if (compareDigest !== null) {
      metafieldInput.compareDigest = compareDigest;
    }

    const json = await runGraphql<{
      metafieldsSet?: {
        metafields?: Array<{ id?: string; value?: string; compareDigest?: string | null }>;
        userErrors?: Array<{ field?: string[]; message?: string; code?: string }>;
      };
    }>(
      admin,
      `#graphql
      mutation ApprovefySetCheckoutMetafields($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            namespace
            key
            value
            compareDigest
          }
          userErrors {
            field
            message
            code
          }
        }
      }`,
      {
        metafields: [metafieldInput],
      },
    );

    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return { ok: false, error: sanitizeDiagnosticMessage(topErr) };
    }
    const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
    if (userErrors.length > 0) {
      const isConflict = userErrors.some((e) => {
        const code = String(e.code ?? "").toUpperCase();
        const msg = String(e.message ?? "").toLowerCase();
        return (
          code === "COMPARE_DIGEST_MISMATCH" ||
          code === "CONCURRENT_MODIFICATION" ||
          msg.includes("compare_digest") ||
          msg.includes("comparedigest") ||
          msg.includes("concurrent")
        );
      });
      return {
        ok: false,
        conflict: isConflict,
        error: sanitizeDiagnosticMessage(userErrors.map((e) => e.message).join("; ")),
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: sanitizeDiagnosticMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

const MAX_CAS_RETRIES = 3;

/**
 * Publishes an Approvefy-verified checkout approval grant for the exact
 * `(customer, company, location, contact)` tuple using `compareDigest` CAS retries
 * and independently re-queries Shopify to verify persistence.
 */
export async function publishVerifiedCheckoutApprovalGrant(
  admin: GrantsAdminGraphQL,
  input: {
    customerGid: string;
    companyGid: string;
    locationGid: string;
    contactGid: string;
    /** Phase 07: Optional monotonic generation revision to block stale/delayed workers. */
    expectedRevision?: number;
  },
): Promise<{
  ok: boolean;
  verified: boolean;
  revision?: number;
  casAttempts?: number;
  staleRevisionBlocked?: boolean;
  error?: string;
}> {
  // Best-effort ensure locked definition exists before writing
  await ensureCheckoutGrantsMetafieldDefinition(admin);

  let revision = 1;
  let attempts = 0;

  for (let attempt = 1; attempt <= MAX_CAS_RETRIES; attempt++) {
    attempts = attempt;
    const current = await readCustomerCheckoutApprovalGrants(admin, input.customerGid);
    if (!current.ok && current.rawValue == null) {
      return {
        ok: false,
        verified: false,
        casAttempts: attempts,
        error: current.error || "Could not read existing checkout approval grants from Shopify.",
      };
    }
    if (!current.customerExists) {
      return {
        ok: false,
        verified: false,
        casAttempts: attempts,
        error: "Shopify customer could not be found when publishing checkout approval grant.",
      };
    }

    const basePayload = current.ok ? current.payload : { v: 1, grants: [] };
    const merged = upsertCheckoutApprovalGrant(basePayload, input);
    if (merged.blockedByStaleRevision) {
      return {
        ok: false,
        verified: false,
        revision: merged.blockingRevision,
        casAttempts: attempts,
        staleRevisionBlocked: true,
        error: `Blocked stale checkout grant publish (expected rev ${input.expectedRevision}, Shopify rev ${merged.blockingRevision}).`,
      };
    }
    revision = merged.revision;

    const writeRes = await writeCustomerCheckoutApprovalGrants(
      admin,
      input.customerGid,
      merged.payload,
      current.compareDigest,
    );
    if (writeRes.ok) {
      break;
    }
    if (writeRes.conflict && attempt < MAX_CAS_RETRIES) {
      // Another company grant or revocation updated concurrently — re-read latest digest & re-merge cleanly!
      continue;
    }
    return { ok: false, verified: false, casAttempts: attempts, error: writeRes.error };
  }

  // Independent Shopify read-back verification
  const verifiedRead = await readCustomerCheckoutApprovalGrants(admin, input.customerGid);
  if (!verifiedRead.ok || !hasMatchingCheckoutApprovalGrant(verifiedRead.payload, input)) {
    return {
      ok: false,
      verified: false,
      casAttempts: attempts,
      error:
        verifiedRead.error ||
        "Shopify read-back verification failed to confirm published checkout approval grant.",
    };
  }

  return { ok: true, verified: true, revision, casAttempts: attempts };
}

/**
 * Revokes ONLY the targeted Approvefy-managed checkout grant(s) using `compareDigest` CAS retries
 * while preserving grants for any unrelated companies/locations owned by the same customer.
 * When `revocationRevision` is supplied, preserves grants belonging to newer approvals (`rev > revocationRevision`)
 * and persists a monotonic tombstone so delayed workers cannot resurrect revoked grants.
 */
export async function revokeCheckoutApprovalGrantInShopify(
  admin: GrantsAdminGraphQL,
  input: {
    customerGid: string;
    companyGid?: string | null;
    locationGid?: string | null;
    contactGid?: string | null;
    /** Phase 07: Monotonic revocation revision floor. */
    revocationRevision?: number;
  },
): Promise<{
  ok: boolean;
  verifiedRemoved: boolean;
  removedCount: number;
  preservedNewerCount?: number;
  remainingGrantCount: number;
  casAttempts?: number;
  error?: string;
}> {
  let removedCount = 0;
  let preservedNewerCount = 0;
  let remainingCount = 0;
  let attempts = 0;
  const revFloor =
    typeof input.revocationRevision === "number" &&
    Number.isFinite(input.revocationRevision) &&
    input.revocationRevision > 0
      ? Math.floor(input.revocationRevision)
      : null;

  for (let attempt = 1; attempt <= MAX_CAS_RETRIES; attempt++) {
    attempts = attempt;
    const current = await readCustomerCheckoutApprovalGrants(admin, input.customerGid);
    if (!current.ok) {
      return {
        ok: false,
        verifiedRemoved: false,
        removedCount: 0,
        remainingGrantCount: 0,
        casAttempts: attempts,
        error: current.error || "Could not read customer checkout grants during revocation.",
      };
    }
    if (!current.customerExists) {
      return {
        ok: true,
        verifiedRemoved: true,
        removedCount: 0,
        remainingGrantCount: 0,
        casAttempts: attempts,
      };
    }

    const res = removeCheckoutApprovalGrant(current.payload, input);
    removedCount = res.removedCount;
    preservedNewerCount = res.preservedNewerCount;
    remainingCount = res.payload.grants.length;

    // If nothing matched, raw metafield was absent, and no revocation tombstone needs persisting, no write needed
    if (removedCount === 0 && current.rawValue === null && revFloor === null) {
      return {
        ok: true,
        verifiedRemoved: true,
        removedCount: 0,
        preservedNewerCount,
        remainingGrantCount: remainingCount,
        casAttempts: attempts,
      };
    }

    const writeRes = await writeCustomerCheckoutApprovalGrants(
      admin,
      input.customerGid,
      res.payload,
      current.compareDigest,
    );
    if (writeRes.ok) {
      break;
    }
    if (writeRes.conflict && attempt < MAX_CAS_RETRIES) {
      continue;
    }
    return {
      ok: false,
      verifiedRemoved: false,
      removedCount: 0,
      preservedNewerCount,
      remainingGrantCount: current.payload.grants.length,
      casAttempts: attempts,
      error: writeRes.error,
    };
  }

  // Independent read-back verification that no targeted grant at or below `revFloor` remains active
  const verifyRead = await readCustomerCheckoutApprovalGrants(admin, input.customerGid);
  if (!verifyRead.ok) {
    return {
      ok: false,
      verifiedRemoved: false,
      removedCount,
      preservedNewerCount,
      remainingGrantCount: remainingCount,
      casAttempts: attempts,
      error:
        verifyRead.error ||
        "Could not re-verify removal of Approvefy checkout grant in Shopify.",
    };
  }

  const stillActive = verifyRead.payload.grants.some(
    (g) =>
      g.s === "approved" &&
      g.cust === input.customerGid &&
      (!input.companyGid || g.c === input.companyGid) &&
      (!input.locationGid || g.l === input.locationGid) &&
      (!input.contactGid || g.ct === input.contactGid) &&
      (revFloor === null || g.rev <= revFloor),
  );

  if (stillActive) {
    return {
      ok: false,
      verifiedRemoved: false,
      removedCount,
      preservedNewerCount,
      remainingGrantCount: verifyRead.payload.grants.length,
      casAttempts: attempts,
      error: "Shopify read-back still shows an active Approvefy checkout grant after revocation.",
    };
  }

  return {
    ok: true,
    verifiedRemoved: true,
    removedCount,
    preservedNewerCount,
    remainingGrantCount: verifyRead.payload.grants.length,
    casAttempts: attempts,
  };
}

/**
 * Read-only check used by reconciliation to verify whether a customer has an active
 * Approvefy-verified checkout grant for a specific `(customer, company, location, contact)`.
 * Never grants or backfills missing metafields.
 */
export async function verifyCustomerCheckoutGrantInShopify(
  admin: GrantsAdminGraphQL,
  input: {
    customerGid: string;
    companyGid: string;
    locationGid: string;
    contactGid: string;
  },
): Promise<{ ok: boolean; hasGrant: boolean; error?: string }> {
  const read = await readCustomerCheckoutApprovalGrants(admin, input.customerGid);
  if (!read.ok) {
    return { ok: false, hasGrant: false, error: read.error };
  }
  return {
    ok: true,
    hasGrant: hasMatchingCheckoutApprovalGrant(read.payload, input),
  };
}
