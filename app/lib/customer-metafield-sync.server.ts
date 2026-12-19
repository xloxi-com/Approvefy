/**
 * Phase 06 — Customer metafield synchronization after approval.
 * Uses metafieldsSet (≤25 per mutation) + compareDigest CAS.
 * Durable status lives in Registration.customData._approvefyV2Workflow (no new migration).
 */

import prisma from "../db.server";
import {
  evaluateAllVisibility,
  isFieldApplicable,
  resolveFieldKey,
  type ConditionalFieldMeta,
} from "./conditional-logic";
import {
  attachCustomerMetafieldPlanToCustomData,
  buildCustomerMetafieldPlanSnapshot,
  isMetafieldValueEmpty,
  isReservedCustomerMetafieldDestination,
  metafieldDestinationKey,
  normalizeMetafieldMappingOwner,
  readCustomerMetafieldPlanSnapshot,
  sanitizeMetafieldSyncErrorMessage,
  serializeValueForMetafieldType,
  type CustomerMetafieldOverwritePolicy,
  type CustomerMetafieldPlanSnapshot,
  type CustomerMetafieldSyncStatus,
  type MappingFieldMeta,
  type MetafieldMappingOwner,
} from "./customer-metafield-mapping";
import {
  readWorkflowMeta,
  writeWorkflowMeta,
  type ApprovefyV2WorkflowMeta,
} from "./b2b-approval-state";
import type { AdminGraphQL } from "./customer-metafield-definitions.server";

export const METAFIELDS_SET_MAX_BATCH = 25;
export const CUSTOMER_METAFIELD_SYNC_MAX_ATTEMPTS = 5;

export type MetafieldItemOutcome =
  | "synced"
  | "skipped_empty"
  | "skipped_only_if_empty"
  | "skipped_inapplicable"
  | "skipped_invalid"
  | "conflict"
  | "failed";

export type MetafieldItemResult = {
  namespace: string;
  key: string;
  fieldKey: string;
  outcome: MetafieldItemOutcome;
  code?: string;
};

export type CustomerMetafieldSyncResult = {
  status: CustomerMetafieldSyncStatus;
  itemResults: MetafieldItemResult[];
  errorCode?: string;
  errorMessage?: string;
  attempts: number;
};

type ExistingMetafield = {
  id: string;
  namespace: string;
  key: string;
  type: string;
  value: string;
  compareDigest: string;
};

type SetInput = {
  ownerId: string;
  namespace: string;
  key: string;
  type: string;
  value: string;
  compareDigest?: string | null;
};

function newOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `cmf_${crypto.randomUUID()}`;
  }
  return `cmf_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function toCustomerGid(id: string): string | null {
  const raw = String(id || "").trim();
  if (!raw) return null;
  if (raw.startsWith("gid://shopify/Customer/")) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/Customer/${raw}`;
  const m = raw.match(/Customer\/(\d+)/);
  if (m) return `gid://shopify/Customer/${m[1]}`;
  return null;
}

function toCompanyGid(id: string | null | undefined): string | null {
  const raw = String(id || "").trim();
  if (!raw) return null;
  if (raw.startsWith("gid://shopify/Company/")) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/Company/${raw}`;
  const m = raw.match(/Company\/(\d+)/);
  if (m) return `gid://shopify/Company/${m[1]}`;
  return null;
}

function toCompanyLocationGid(id: string | null | undefined): string | null {
  const raw = String(id || "").trim();
  if (!raw) return null;
  if (raw.startsWith("gid://shopify/CompanyLocation/")) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/CompanyLocation/${raw}`;
  const m = raw.match(/CompanyLocation\/(\d+)/);
  if (m) return `gid://shopify/CompanyLocation/${m[1]}`;
  return null;
}

/**
 * Generic metafield read for Customer / Company / CompanyLocation owners.
 */
async function readExistingOwnerMetafields(
  admin: AdminGraphQL,
  owner: MetafieldMappingOwner,
  ownerGid: string,
  destinations: Array<{ namespace: string; key: string }>,
): Promise<
  | { ok: true; byDest: Map<string, ExistingMetafield> }
  | { ok: false; code: string; message: string; retryable: boolean }
> {
  if (destinations.length === 0) {
    return { ok: true, byDest: new Map() };
  }

  const aliases: string[] = [];
  destinations.forEach((d, i) => {
    const alias = `mf${i}`;
    aliases.push(
      `${alias}: metafield(namespace: ${JSON.stringify(d.namespace)}, key: ${JSON.stringify(d.key)}) { id namespace key type value compareDigest }`,
    );
  });

  const rootField =
    owner === "COMPANY"
      ? "company"
      : owner === "COMPANY_LOCATION"
        ? "companyLocation"
        : "customer";

  let response: Response;
  try {
    response = await admin.graphql(
      `#graphql
      query ApprovefyOwnerMetafieldsRead($id: ID!) {
        ${rootField}(id: $id) {
          id
          ${aliases.join("\n")}
        }
      }`,
      { variables: { id: ownerGid } },
    );
  } catch {
    return {
      ok: false,
      code: "TRANSPORT",
      message: `Could not read existing ${owner.toLowerCase()} metafields.`,
      retryable: true,
    };
  }

  let data: {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: Record<string, Record<string, ExistingMetafield | string | null> | null>;
  };
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      code: "TRANSPORT",
      message: `Invalid response reading ${owner.toLowerCase()} metafields.`,
      retryable: true,
    };
  }

  if (data.errors?.length) {
    const msg = data.errors.map((e) => e.message || "").join("; ");
    const throttled = data.errors.some(
      (e) =>
        String(e.extensions?.code || "").includes("THROTTLE") ||
        msg.toLowerCase().includes("throttl"),
    );
    return {
      ok: false,
      code: throttled ? "THROTTLED" : "GRAPHQL",
      message: sanitizeMetafieldSyncErrorMessage(msg),
      retryable: throttled,
    };
  }

  const root = data.data?.[rootField];
  if (!root) {
    return {
      ok: false,
      code: "OWNER_NOT_FOUND",
      message: `Shopify ${owner.toLowerCase()} was not found for metafield sync.`,
      retryable: false,
    };
  }

  const byDest = new Map<string, ExistingMetafield>();
  destinations.forEach((d, i) => {
    const node = root[`mf${i}`];
    if (node && typeof node === "object" && "namespace" in node) {
      byDest.set(metafieldDestinationKey(owner, d.namespace, d.key), node as ExistingMetafield);
    }
  });
  return { ok: true, byDest };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function persistWorkflowPatch(
  shop: string,
  registrationId: string,
  patch: Partial<ApprovefyV2WorkflowMeta>,
): Promise<void> {
  const row = await prisma.registration.findFirst({
    where: { id: registrationId, shop },
    select: { customData: true },
  });
  if (!row) return;
  const cd =
    row.customData && typeof row.customData === "object" && !Array.isArray(row.customData)
      ? { ...(row.customData as Record<string, unknown>) }
      : {};
  writeWorkflowMeta(cd, patch);
  await prisma.registration.updateMany({
    where: { id: registrationId, shop },
    data: { customData: cd as object },
  });
}

async function metafieldsSetBatch(
  admin: AdminGraphQL,
  metafields: SetInput[],
): Promise<
  | { ok: true; userErrors: Array<{ field?: string[]; message: string; code?: string }> }
  | { ok: false; code: string; message: string; retryable: boolean; userErrors?: Array<{ message: string; code?: string }> }
> {
  let response: Response;
  try {
    response = await admin.graphql(
      `#graphql
      mutation CustomerMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id namespace key compareDigest }
          userErrors { field message code }
        }
      }`,
      { variables: { metafields } },
    );
  } catch {
    return {
      ok: false,
      code: "TRANSPORT",
      message: "Could not write customer metafields.",
      retryable: true,
    };
  }

  let data: {
    errors?: Array<{ message?: string; extensions?: { code?: string } }>;
    data?: {
      metafieldsSet?: {
        metafields?: Array<{ id?: string }>;
        userErrors?: Array<{ field?: string[]; message: string; code?: string }>;
      };
    };
  };
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      code: "TRANSPORT",
      message: "Invalid response writing customer metafields.",
      retryable: true,
    };
  }

  if (data.errors?.length) {
    const msg = data.errors.map((e) => e.message || "").join("; ");
    const throttled = data.errors.some(
      (e) =>
        String(e.extensions?.code || "").includes("THROTTLE") ||
        msg.toLowerCase().includes("throttl"),
    );
    return {
      ok: false,
      code: throttled ? "THROTTLED" : "GRAPHQL",
      message: sanitizeMetafieldSyncErrorMessage(msg),
      retryable: throttled,
    };
  }

  const userErrors = data.data?.metafieldsSet?.userErrors ?? [];
  return { ok: true, userErrors };
}

function readValueFromRegistration(
  submitName: string,
  fieldKey: string,
  reg: {
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    company?: string | null;
    customData: unknown;
  },
): unknown {
  const builtins: Record<string, unknown> = {
    email: reg.email,
    firstName: reg.firstName,
    lastName: reg.lastName,
    phone: reg.phone,
    company: reg.company,
  };
  if (Object.prototype.hasOwnProperty.call(builtins, submitName)) {
    return builtins[submitName];
  }
  const cd =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};
  if (Object.prototype.hasOwnProperty.call(cd, submitName)) return cd[submitName];
  if (Object.prototype.hasOwnProperty.call(cd, fieldKey)) return cd[fieldKey];
  // companyId / taxId often in customData
  if (submitName === "companyId") return cd.companyId ?? cd.company_id;
  if (submitName === "taxId") return cd.taxId ?? cd.tax_id;
  if (submitName === "zipCode") return cd.zipCode ?? cd.zip_code;
  if (submitName === "address") return cd.address;
  if (submitName === "city") return cd.city;
  if (submitName === "state") return cd.state;
  if (submitName === "country") return cd.country;
  return undefined;
}

function buildPayloadForConditions(reg: {
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  company?: string | null;
  customData: unknown;
}): Record<string, unknown> {
  const cd =
    reg.customData && typeof reg.customData === "object" && !Array.isArray(reg.customData)
      ? (reg.customData as Record<string, unknown>)
      : {};
  return {
    email: reg.email,
    firstName: reg.firstName,
    lastName: reg.lastName,
    phone: reg.phone,
    company: reg.company,
    ...cd,
  };
}

/**
 * Resolve plan: prefer submission snapshot; optionally fall back to current form fields.
 */
export function resolveCustomerMetafieldPlan(opts: {
  customData: unknown;
  formFields?: MappingFieldMeta[] | null;
  formId?: string | null;
}): CustomerMetafieldPlanSnapshot | null {
  const snap = readCustomerMetafieldPlanSnapshot(opts.customData);
  if (snap) return snap;
  if (opts.formFields?.length) {
    return buildCustomerMetafieldPlanSnapshot(opts.formFields, { formId: opts.formId });
  }
  return null;
}

/**
 * Core sync — call only after a valid Shopify customer GID exists for this shop.
 * Approval status must already be approved (or approving); sync status is independent.
 */
export async function syncCustomerMetafieldsForRegistration(
  admin: AdminGraphQL,
  opts: {
    shop: string;
    registrationId: string;
    customerGidOrId: string;
    /** B2B company GID — required for COMPANY owner mappings. */
    companyGidOrId?: string | null;
    /** B2B company location GID — required for COMPANY_LOCATION owner mappings. */
    companyLocationGidOrId?: string | null;
    registration: {
      email?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      phone?: string | null;
      company?: string | null;
      customData: unknown;
      status?: string | null;
      shopifyCompanyId?: string | null;
      shopifyCompanyLocationId?: string | null;
    };
    /** Optional current form fields — used only when no submission snapshot exists. */
    formFields?: MappingFieldMeta[] | null;
    formId?: string | null;
    /** When true, skip if status already synced (idempotent). */
    skipIfSynced?: boolean;
  },
): Promise<CustomerMetafieldSyncResult> {
  const shop = opts.shop.trim().toLowerCase();
  const customerGid = toCustomerGid(opts.customerGidOrId);
  const companyGid =
    toCompanyGid(opts.companyGidOrId) ||
    toCompanyGid(opts.registration.shopifyCompanyId);
  const companyLocationGid =
    toCompanyLocationGid(opts.companyLocationGidOrId) ||
    toCompanyLocationGid(opts.registration.shopifyCompanyLocationId);
  const meta = readWorkflowMeta(opts.registration.customData);
  const priorAttempts = meta.customerMetafieldSync?.attempts ?? 0;

  // Never sync rejected / denied
  const registrationStatus = String(opts.registration.status || "").toLowerCase();
  if (registrationStatus === "rejected" || registrationStatus === "denied") {
    return {
      status: "skipped",
      itemResults: [],
      errorCode: "REJECTED",
      errorMessage: "Rejected registrations are not synchronized.",
      attempts: priorAttempts,
    };
  }

  const plan = resolveCustomerMetafieldPlan({
    customData: opts.registration.customData,
    formFields: opts.formFields,
    formId: opts.formId,
  });

  if (!plan || plan.mappings.length === 0) {
    await persistWorkflowPatch(shop, opts.registrationId, {
      customerMetafieldSyncStatus: "not_configured",
      customerMetafieldSync: null,
    });
    return {
      status: "not_configured",
      itemResults: [],
      attempts: priorAttempts,
    };
  }

  const needsCustomer = plan.mappings.some(
    (m) => normalizeMetafieldMappingOwner(m.mapping.owner) === "CUSTOMER",
  );
  if (needsCustomer && !customerGid) {
    const result: CustomerMetafieldSyncResult = {
      status: "failed",
      itemResults: [],
      errorCode: "MISSING_CUSTOMER_ID",
      errorMessage: "No Shopify customer ID available for customer metafield sync.",
      attempts: priorAttempts,
    };
    await persistWorkflowPatch(shop, opts.registrationId, {
      customerMetafieldSyncStatus: "failed",
      customerMetafieldSync: {
        opId: meta.customerMetafieldSync?.opId || newOpId(),
        customerGid: "",
        committedAt: new Date().toISOString(),
        attempts: priorAttempts,
        lastErrorCode: result.errorCode,
        lastErrorMessage: result.errorMessage,
        itemResults: [],
      },
    });
    return result;
  }

  if (
    opts.skipIfSynced !== false &&
    meta.customerMetafieldSyncStatus === "synced" &&
    (meta.customerMetafieldSync?.customerGid === customerGid ||
      (!needsCustomer && meta.customerMetafieldSyncStatus === "synced"))
  ) {
    return {
      status: "synced",
      itemResults: (meta.customerMetafieldSync?.itemResults as MetafieldItemResult[]) || [],
      attempts: priorAttempts,
    };
  }

  const attempts = priorAttempts + 1;
  const opId = meta.customerMetafieldSync?.opId || newOpId();

  // Commit pending before GraphQL (crash-safe marker)
  await persistWorkflowPatch(shop, opts.registrationId, {
    customerMetafieldSyncStatus: "pending",
    customerMetafieldSync: {
      opId,
      customerGid: customerGid || "",
      committedAt: new Date().toISOString(),
      attempts,
      itemResults: [],
    },
  });

  // Conditional applicability using persisted answers + optional form field metas from plan
  const fieldMetas: ConditionalFieldMeta[] = (opts.formFields || []).map((f) => ({
    type: String(f.type || ""),
    sortKey: typeof f.sortKey === "string" ? f.sortKey : null,
    translationKey: typeof f.translationKey === "string" ? f.translationKey : null,
    label: typeof f.label === "string" ? f.label : null,
    enabled: f.enabled !== false,
    conditionalLogic: (f as { conditionalLogic?: unknown }).conditionalLogic,
  }));
  const payload = buildPayloadForConditions(opts.registration);
  const visibility =
    fieldMetas.length > 0 ? evaluateAllVisibility(fieldMetas, payload) : null;

  const itemResults: MetafieldItemResult[] = [];
  const toWrite: Array<
    SetInput & {
      fieldKey: string;
      policy: CustomerMetafieldOverwritePolicy;
      owner: MetafieldMappingOwner;
    }
  > = [];

  for (const row of plan.mappings) {
    const { mapping, fieldKey, fieldType, submitName } = row;
    const owner = normalizeMetafieldMappingOwner(mapping.owner);
    if (isReservedCustomerMetafieldDestination(mapping.namespace, mapping.key)) {
      itemResults.push({
        namespace: mapping.namespace,
        key: mapping.key,
        fieldKey,
        outcome: "skipped_invalid",
        code: "RESERVED",
      });
      continue;
    }

    // Conditional gate when form fields available
    if (fieldMetas.length > 0) {
      const metaField = fieldMetas.find((f) => resolveFieldKey(f) === fieldKey);
      if (metaField) {
        if (
          !isFieldApplicable(
            metaField,
            fieldMetas,
            payload,
            visibility ?? undefined,
          )
        ) {
          itemResults.push({
            namespace: mapping.namespace,
            key: mapping.key,
            fieldKey,
            outcome: "skipped_inapplicable",
            code: "CONDITIONAL_HIDDEN",
          });
          continue;
        }
      }
    }

    const ownerId =
      owner === "COMPANY"
        ? companyGid
        : owner === "COMPANY_LOCATION"
          ? companyLocationGid
          : customerGid;
    if (!ownerId) {
      itemResults.push({
        namespace: mapping.namespace,
        key: mapping.key,
        fieldKey,
        outcome: "skipped_invalid",
        code:
          owner === "COMPANY"
            ? "MISSING_COMPANY_ID"
            : owner === "COMPANY_LOCATION"
              ? "MISSING_COMPANY_LOCATION_ID"
              : "MISSING_CUSTOMER_ID",
      });
      continue;
    }

    const raw = readValueFromRegistration(submitName, fieldKey, opts.registration);
    const serialized = serializeValueForMetafieldType(mapping.type, fieldType, raw);
    if (!serialized.ok) {
      itemResults.push({
        namespace: mapping.namespace,
        key: mapping.key,
        fieldKey,
        outcome: serialized.skip ? "skipped_empty" : "skipped_invalid",
        code: serialized.skip ? "EMPTY" : "SERIALIZE",
      });
      continue;
    }

    toWrite.push({
      ownerId,
      owner,
      namespace: mapping.namespace,
      key: mapping.key,
      type: mapping.type,
      value: serialized.value,
      fieldKey,
      policy: mapping.overwritePolicy,
    });
  }

  if (toWrite.length === 0) {
    const allSkipped = itemResults.every((r) =>
      ["skipped_empty", "skipped_inapplicable", "skipped_invalid", "skipped_only_if_empty"].includes(
        r.outcome,
      ),
    );
    const status: CustomerMetafieldSyncStatus = allSkipped ? "skipped" : "synced";
    await persistWorkflowPatch(shop, opts.registrationId, {
      customerMetafieldSyncStatus: status,
      customerMetafieldSync: {
        opId,
        customerGid: customerGid || "",
        committedAt: new Date().toISOString(),
        attempts,
        itemResults,
        syncedAt: new Date().toISOString(),
      },
    });
    return { status, itemResults, attempts };
  }

  // Read existing values per owner for compareDigest + only_if_empty
  const byOwner = new Map<MetafieldMappingOwner, typeof toWrite>();
  for (const w of toWrite) {
    const list = byOwner.get(w.owner) || [];
    list.push(w);
    byOwner.set(w.owner, list);
  }

  const existingByDest = new Map<string, ExistingMetafield>();
  for (const [owner, writes] of byOwner) {
    const ownerGid = writes[0]?.ownerId;
    if (!ownerGid) continue;
    const dests = writes.map((w) => ({ namespace: w.namespace, key: w.key }));
    const existing = await readExistingOwnerMetafields(admin, owner, ownerGid, dests);
    if (!existing.ok) {
      const status: CustomerMetafieldSyncStatus =
        attempts >= CUSTOMER_METAFIELD_SYNC_MAX_ATTEMPTS ? "failed" : "pending";
      await persistWorkflowPatch(shop, opts.registrationId, {
        customerMetafieldSyncStatus: status,
        customerMetafieldSync: {
          opId,
          customerGid: customerGid || "",
          committedAt: new Date().toISOString(),
          attempts,
          lastErrorCode: existing.code,
          lastErrorMessage: existing.message,
          itemResults,
        },
      });
      return {
        status,
        itemResults,
        errorCode: existing.code,
        errorMessage: existing.message,
        attempts,
      };
    }
    for (const [k, v] of existing.byDest) existingByDest.set(k, v);
  }

  const finalInputs: SetInput[] = [];
  for (const w of toWrite) {
    const destKey = metafieldDestinationKey(w.owner, w.namespace, w.key);
    const cur = existingByDest.get(destKey);
    if (cur && w.policy === "only_if_empty" && !isMetafieldValueEmpty(cur.value)) {
      itemResults.push({
        namespace: w.namespace,
        key: w.key,
        fieldKey: w.fieldKey,
        outcome: "skipped_only_if_empty",
        code: "PRESERVE_EXISTING",
      });
      continue;
    }
    const input: SetInput = {
      ownerId: w.ownerId,
      namespace: w.namespace,
      key: w.key,
      type: w.type,
      value: w.value,
    };
    // CAS when updating existing
    if (cur?.compareDigest) {
      input.compareDigest = cur.compareDigest;
    } else {
      input.compareDigest = null;
    }
    finalInputs.push(input);
  }

  if (finalInputs.length === 0) {
    await persistWorkflowPatch(shop, opts.registrationId, {
      customerMetafieldSyncStatus: "skipped",
      customerMetafieldSync: {
        opId,
        customerGid: customerGid || "",
        committedAt: new Date().toISOString(),
        attempts,
        itemResults,
        syncedAt: new Date().toISOString(),
      },
    });
    return { status: "skipped", itemResults, attempts };
  }

  let hadConflict = false;
  let hadFailure = false;
  let lastErrorCode: string | undefined;
  let lastErrorMessage: string | undefined;
  let batchesSucceeded = 0;
  const batches = chunk(finalInputs, METAFIELDS_SET_MAX_BATCH);

  for (const batch of batches) {
    const res = await metafieldsSetBatch(admin, batch);
    if (!res.ok) {
      hadFailure = true;
      lastErrorCode = res.code;
      lastErrorMessage = res.message;
      for (const b of batch) {
        itemResults.push({
          namespace: b.namespace,
          key: b.key,
          fieldKey: toWrite.find((t) => t.namespace === b.namespace && t.key === b.key)?.fieldKey || "",
          outcome: "failed",
          code: res.code,
        });
      }
      // Do not continue claiming success after a failed batch (atomic per batch only)
      break;
    }

    const conflictErrors = res.userErrors.filter((e) => {
      const code = String(e.code || "").toUpperCase();
      const msg = String(e.message || "").toLowerCase();
      return (
        code.includes("COMPARE") ||
        code.includes("STALE") ||
        msg.includes("comparedigest") ||
        msg.includes("compare digest") ||
        msg.includes("stale")
      );
    });
    const otherErrors = res.userErrors.filter((e) => !conflictErrors.includes(e));

    if (conflictErrors.length > 0) {
      hadConflict = true;
      for (const b of batch) {
        itemResults.push({
          namespace: b.namespace,
          key: b.key,
          fieldKey: toWrite.find((t) => t.namespace === b.namespace && t.key === b.key)?.fieldKey || "",
          outcome: "conflict",
          code: "COMPARE_DIGEST",
        });
      }
      lastErrorCode = "COMPARE_DIGEST";
      lastErrorMessage = sanitizeMetafieldSyncErrorMessage(
        conflictErrors[0]?.message || "Concurrent metafield modification detected.",
      );
      // Preserve merchant edits — do not retry overwrite
      break;
    }

    if (otherErrors.length > 0) {
      hadFailure = true;
      lastErrorCode = otherErrors[0]?.code || "USER_ERROR";
      lastErrorMessage = sanitizeMetafieldSyncErrorMessage(otherErrors[0]?.message);
      for (const b of batch) {
        itemResults.push({
          namespace: b.namespace,
          key: b.key,
          fieldKey: toWrite.find((t) => t.namespace === b.namespace && t.key === b.key)?.fieldKey || "",
          outcome: "failed",
          code: lastErrorCode,
        });
      }
      break;
    }

    batchesSucceeded += 1;
    for (const b of batch) {
      itemResults.push({
        namespace: b.namespace,
        key: b.key,
        fieldKey: toWrite.find((t) => t.namespace === b.namespace && t.key === b.key)?.fieldKey || "",
        outcome: "synced",
      });
    }
  }

  let syncStatus: CustomerMetafieldSyncStatus;
  if (hadConflict) {
    syncStatus = "conflict";
  } else if (hadFailure) {
    syncStatus =
      attempts >= CUSTOMER_METAFIELD_SYNC_MAX_ATTEMPTS || batchesSucceeded === 0
        ? "failed"
        : "pending";
  } else if (batchesSucceeded === batches.length) {
    syncStatus = "synced";
  } else {
    syncStatus = "failed";
  }

  await persistWorkflowPatch(shop, opts.registrationId, {
    customerMetafieldSyncStatus: syncStatus,
    customerMetafieldSync: {
      opId,
      customerGid: customerGid || "",
      committedAt: new Date().toISOString(),
      attempts,
      lastErrorCode,
      lastErrorMessage,
      itemResults,
      syncedAt: syncStatus === "synced" ? new Date().toISOString() : undefined,
    },
  });

  return {
    status: syncStatus,
    itemResults,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
    attempts,
  };
}

/**
 * Best-effort wrapper for approval paths — never throws into approval lifecycle.
 */
export async function syncCustomerMetafieldsAfterApprovalBestEffort(
  admin: AdminGraphQL,
  opts: Parameters<typeof syncCustomerMetafieldsForRegistration>[1],
): Promise<CustomerMetafieldSyncResult | null> {
  try {
    return await syncCustomerMetafieldsForRegistration(admin, opts);
  } catch (err) {
    console.warn(
      "[Approvefy] customer metafield sync warning:",
      sanitizeMetafieldSyncErrorMessage(err instanceof Error ? err.message : "unknown"),
    );
    try {
      await persistWorkflowPatch(opts.shop.trim().toLowerCase(), opts.registrationId, {
        customerMetafieldSyncStatus: "failed",
        customerMetafieldSync: {
          opId: newOpId(),
          customerGid: toCustomerGid(opts.customerGidOrId) || "",
          committedAt: new Date().toISOString(),
          attempts: (readWorkflowMeta(opts.registration.customData).customerMetafieldSync?.attempts ?? 0) + 1,
          lastErrorCode: "UNEXPECTED",
          lastErrorMessage: sanitizeMetafieldSyncErrorMessage(
            err instanceof Error ? err.message : "Unexpected sync failure",
          ),
          itemResults: [],
        },
      });
    } catch {
      /* ignore */
    }
    return null;
  }
}

/** Helper for registration submit — snapshot plan into customData. */
export function stampCustomerMetafieldPlanOnCustomData(
  customData: Record<string, unknown>,
  formFields: MappingFieldMeta[],
  formId?: string | null,
): void {
  const plan = buildCustomerMetafieldPlanSnapshot(formFields, { formId });
  attachCustomerMetafieldPlanToCustomData(customData, plan);
}
