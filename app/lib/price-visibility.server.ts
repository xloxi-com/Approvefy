/**
 * App-owned Shopify metafield sync for storefront price visibility.
 *
 * Shop / app-installation JSON drives Liquid-first rendering.
 * Customer `price_access` is compact, non-PII, and written only by Approvefy.
 * Failures never grant price access and never change checkout authorization.
 */

import prisma from "../db.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { normalizeShopifyCustomerIdentifiers } from "./b2b-persistence.server";
import { resolveCustomerRegistration } from "./customer-registration-lookup.server";
import {
  PRICE_ACCESS_KEY,
  PRICE_VISIBILITY_KEY,
  PRICE_VISIBILITY_METAFIELD_NAMESPACE,
  PRICE_VISIBILITY_SHOP_NAMESPACE,
  buildPriceAccessFromRegistration,
  buildPriceVisibilityI18n,
  parsePriceAccessPayload,
  priceVisibilityPayloadFromSettings,
  type PriceAccessPayload,
} from "./price-visibility";
import { scheduleBackgroundTask } from "./background-task.server";
import { DEFAULT_TRANSLATIONS_BY_LANG } from "./translations.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

const OWNER_IDS_QUERY = `#graphql
query ApprovefyPriceVisibilityOwnerIds {
  currentAppInstallation { id }
  shop { id }
}`;

const DEFINITION_MUTATION = `#graphql
mutation ApprovefyPriceVisibilityDefinition($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition { id }
    userErrors { field message code }
  }
}`;

const METAFIELDS_SET = `#graphql
mutation ApprovefyPriceVisibilitySet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { id key value }
    userErrors { field message }
  }
}`;

const CUSTOMER_ACCESS_QUERY = `#graphql
query ApprovefyPriceAccessCustomer($id: ID!) {
  customer(id: $id) {
    id
    priceAccess: metafield(namespace: "$app:approvefy", key: "price_access") {
      value
    }
  }
}`;

const METAFIELDS_SET_BATCH = 25;

function toCustomerGid(raw: string | null | undefined): string | null {
  return normalizeShopifyCustomerIdentifiers(raw).gid;
}

function customerIdVariants(raw: string | null | undefined): string[] {
  return normalizeShopifyCustomerIdentifiers(raw).variants;
}

async function runGraphql<T>(
  admin: AdminGraphqlClient,
  query: string,
  variables?: Record<string, unknown>,
): Promise<{ data?: T; errors?: Array<{ message?: string }> }> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  return (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
}

function isDefinitionTaken(errors: Array<{ message?: string; code?: string }>): boolean {
  return errors.some((e) =>
    /taken|already exists|duplicate/i.test(`${e.message ?? ""} ${e.code ?? ""}`),
  );
}

async function ensureDefinition(
  admin: AdminGraphqlClient,
  definition: Record<string, unknown>,
): Promise<void> {
  try {
    const json = await runGraphql<{
      metafieldDefinitionCreate?: {
        userErrors?: Array<{ message?: string; code?: string }>;
      };
    }>(admin, DEFINITION_MUTATION, { definition });
    const userErrors = json.data?.metafieldDefinitionCreate?.userErrors ?? [];
    if (userErrors.length > 0 && !isDefinitionTaken(userErrors)) {
      console.warn(
        "[PriceVisibility] definition ensure skipped:",
        userErrors[0]?.message || "definition_failed",
      );
    }
  } catch (error) {
    console.warn("[PriceVisibility] definition ensure skipped:", error);
  }
}

export async function syncPriceVisibilityMetafield(
  admin: AdminGraphqlClient,
  customerApprovalSettings: unknown,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const parsed = parseCustomerApprovalSettings(customerApprovalSettings);
    const payload = priceVisibilityPayloadFromSettings(parsed, {
      registrationUrl:
        typeof parsed.guestCheckoutRedirectUrl === "string"
          ? parsed.guestCheckoutRedirectUrl
          : undefined,
      i18n: buildPriceVisibilityI18n(DEFAULT_TRANSLATIONS_BY_LANG),
    });

    await ensureDefinition(admin, {
      name: "Approvefy price visibility",
      namespace: PRICE_VISIBILITY_SHOP_NAMESPACE,
      key: PRICE_VISIBILITY_KEY,
      type: "json",
      ownerType: "SHOP",
      access: { storefront: "PUBLIC_READ" },
    });

    const ids = await runGraphql<{
      currentAppInstallation?: { id?: string };
      shop?: { id?: string };
    }>(admin, OWNER_IDS_QUERY);
    const appOwnerId = ids.data?.currentAppInstallation?.id;
    const shopOwnerId = ids.data?.shop?.id;
    if (!appOwnerId && !shopOwnerId) {
      return { ok: false, error: "owner_ids_missing" };
    }

    const value = JSON.stringify(payload);
    const metafields: Array<Record<string, string>> = [];
    if (appOwnerId) {
      metafields.push({
        namespace: PRICE_VISIBILITY_METAFIELD_NAMESPACE,
        key: PRICE_VISIBILITY_KEY,
        type: "json",
        value,
        ownerId: appOwnerId,
      });
    }
    if (shopOwnerId) {
      metafields.push({
        namespace: PRICE_VISIBILITY_SHOP_NAMESPACE,
        key: PRICE_VISIBILITY_KEY,
        type: "json",
        value,
        ownerId: shopOwnerId,
      });
    }

    const written = await runGraphql<{
      metafieldsSet?: { userErrors?: Array<{ message?: string }> };
    }>(admin, METAFIELDS_SET, { metafields });
    const userErrors = written.data?.metafieldsSet?.userErrors ?? [];
    if ((written.errors ?? []).length > 0 || userErrors.length > 0) {
      return {
        ok: false,
        error: written.errors?.[0]?.message || userErrors[0]?.message || "metafields_set_failed",
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "price_visibility_sync_failed",
    };
  }
}

async function ensureCustomerPriceAccessDefinition(admin: AdminGraphqlClient): Promise<void> {
  await ensureDefinition(admin, {
    name: "Approvefy storefront price access",
    namespace: PRICE_VISIBILITY_METAFIELD_NAMESPACE,
    key: PRICE_ACCESS_KEY,
    type: "json",
    ownerType: "CUSTOMER",
    access: {
      admin: "MERCHANT_READ",
      customerAccount: "NONE",
      storefront: "NONE",
    },
  });
}

async function writeCustomerPriceAccessBatch(
  admin: AdminGraphqlClient,
  entries: Array<{ customerGid: string; payload: PriceAccessPayload }>,
): Promise<{ synced: number; failed: number }> {
  let synced = 0;
  let failed = 0;
  for (let i = 0; i < entries.length; i += METAFIELDS_SET_BATCH) {
    const chunk = entries.slice(i, i + METAFIELDS_SET_BATCH);
    try {
      const written = await runGraphql<{
        metafieldsSet?: { userErrors?: Array<{ message?: string }> };
      }>(admin, METAFIELDS_SET, {
        metafields: chunk.map((entry) => ({
          namespace: PRICE_VISIBILITY_METAFIELD_NAMESPACE,
          key: PRICE_ACCESS_KEY,
          type: "json",
          value: JSON.stringify(entry.payload),
          ownerId: entry.customerGid,
        })),
      });
      const userErrors = written.data?.metafieldsSet?.userErrors ?? [];
      if ((written.errors ?? []).length > 0 || userErrors.length > 0) {
        failed += chunk.length;
        console.warn(
          "[PriceVisibility] customer access batch failed:",
          written.errors?.[0]?.message || userErrors[0]?.message || "metafields_set_failed",
        );
        continue;
      }
      synced += chunk.length;
    } catch (error) {
      failed += chunk.length;
      console.warn("[PriceVisibility] customer access batch failed:", error);
    }
  }
  return { synced, failed };
}

export async function writeCustomerPriceAccess(
  admin: AdminGraphqlClient,
  customerGid: string,
  payload: PriceAccessPayload,
): Promise<{ ok: boolean; error?: string }> {
  const id = toCustomerGid(customerGid);
  if (!id) return { ok: false, error: "invalid_customer" };
  try {
    await ensureCustomerPriceAccessDefinition(admin);
    const written = await runGraphql<{
      metafieldsSet?: { userErrors?: Array<{ message?: string }> };
    }>(admin, METAFIELDS_SET, {
      metafields: [
        {
          namespace: PRICE_VISIBILITY_METAFIELD_NAMESPACE,
          key: PRICE_ACCESS_KEY,
          type: "json",
          value: JSON.stringify(payload),
          ownerId: id,
        },
      ],
    });
    const userErrors = written.data?.metafieldsSet?.userErrors ?? [];
    if ((written.errors ?? []).length > 0 || userErrors.length > 0) {
      return {
        ok: false,
        error: written.errors?.[0]?.message || userErrors[0]?.message || "metafields_set_failed",
      };
    }

    const readBack = await runGraphql<{
      customer?: { id?: string; priceAccess?: { value?: string | null } | null } | null;
    }>(admin, CUSTOMER_ACCESS_QUERY, { id });
    if (!readBack.data?.customer?.id) {
      return { ok: false, error: "customer_readback_failed" };
    }
    const verified = parsePriceAccessPayload(readBack.data.customer.priceAccess?.value);
    if (
      !verified ||
      verified.src !== payload.src ||
      verified.st !== payload.st ||
      verified.ok !== payload.ok ||
      verified.rev !== payload.rev
    ) {
      return { ok: false, error: "price_access_readback_mismatch" };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "price_access_write_failed",
    };
  }
}

export async function syncCustomerPriceAccessFromRegistration(
  admin: AdminGraphqlClient,
  opts: {
    shop: string;
    registrationId?: string | null;
    customerGid?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const shop = String(opts.shop ?? "").trim();
  if (!shop) return { ok: false, error: "shop_required" };

  const registrationId = String(opts.registrationId ?? "").trim();
  let customerGid = toCustomerGid(opts.customerGid);
  let registration:
    | {
        id: string;
        customerId: string | null;
        status: string;
        approvalState: string | null;
        approvalVersion: number;
      }
    | null = null;

  if (registrationId) {
    registration = await prisma.registration.findFirst({
      where: { id: registrationId, shop },
      select: {
        id: true,
        customerId: true,
        status: true,
        approvalState: true,
        approvalVersion: true,
      },
    });
    if (!customerGid) customerGid = toCustomerGid(registration?.customerId);
  } else if (customerGid) {
    const variants = customerIdVariants(customerGid);
    registration = await prisma.registration.findFirst({
      where: { shop, customerId: { in: variants.length > 0 ? variants : [customerGid] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        customerId: true,
        status: true,
        approvalState: true,
        approvalVersion: true,
      },
    });
    if (!registration) {
      // Same identity/legacy lookup as config. Failure must not publish unregistered.
      try {
        registration = await resolveCustomerRegistration(shop, customerGid, admin);
      } catch {
        return { ok: false, error: "customer_registration_unverified" };
      }
    }
  }

  if (!customerGid) return { ok: false, error: "customer_missing" };

  const payload = buildPriceAccessFromRegistration({
    hasRegistration: Boolean(registration),
    status: registration?.status,
    approvalState: registration?.approvalState,
    approvalVersion: registration?.approvalVersion,
  });
  return writeCustomerPriceAccess(admin, customerGid, payload);
}

export function syncCustomerPriceAccessBestEffort(
  admin: AdminGraphqlClient,
  opts: {
    shop: string;
    registrationId?: string | null;
    customerGid?: string | null;
  },
): void {
  scheduleBackgroundTask(
    syncCustomerPriceAccessFromRegistration(admin, opts).then((result) => {
      if (!result.ok) {
        console.warn("[PriceVisibility] customer access sync failed:", result.error);
      }
    }),
    (error) => {
      console.warn("[PriceVisibility] customer access sync failed:", error);
    },
  );
}

export async function backfillCustomerPriceAccessForShop(
  admin: AdminGraphqlClient,
  shop: string,
): Promise<{ attempted: number; synced: number }> {
  await ensureCustomerPriceAccessDefinition(admin);

  const latestByCustomer = new Map<string, { payload: PriceAccessPayload; updatedAt: number }>();
  let cursor: string | undefined;

  for (;;) {
    const rows = await prisma.registration.findMany({
      where: { shop, customerId: { not: null } },
      orderBy: { id: "asc" },
      take: 100,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: {
        id: true,
        customerId: true,
        status: true,
        approvalState: true,
        approvalVersion: true,
        updatedAt: true,
      },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]?.id;

    for (const row of rows) {
      const customerGid = toCustomerGid(row.customerId);
      if (!customerGid) continue;
      const payload = buildPriceAccessFromRegistration({
        hasRegistration: true,
        status: row.status,
        approvalState: row.approvalState,
        approvalVersion: row.approvalVersion,
      });
      const existing = latestByCustomer.get(customerGid);
      const updatedAt = row.updatedAt.getTime();
      if (!existing || updatedAt >= existing.updatedAt) {
        latestByCustomer.set(customerGid, { payload, updatedAt });
      }
    }
    if (rows.length < 100) break;
  }

  const entries = [...latestByCustomer.entries()].map(([customerGid, row]) => ({
    customerGid,
    payload: row.payload,
  }));
  const result = await writeCustomerPriceAccessBatch(admin, entries);
  return { attempted: entries.length, synced: result.synced };
}

export function schedulePriceVisibilityStorefrontSync(
  admin: AdminGraphqlClient,
  shop: string,
  customerApprovalSettings: unknown,
): void {
  scheduleBackgroundTask(
    (async () => {
      const shopSync = await syncPriceVisibilityMetafield(admin, customerApprovalSettings);
      if (!shopSync.ok) {
        console.warn("[PriceVisibility] shop metafield sync failed:", shopSync.error);
      }
      const settings = parseCustomerApprovalSettings(customerApprovalSettings);
      if (settings.priceRestrictionEnabled === true) {
        await backfillCustomerPriceAccessForShop(admin, shop);
      }
    })(),
    (error) => {
      console.warn("[PriceVisibility] storefront sync failed:", error);
    },
  );
}

