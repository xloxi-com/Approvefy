/**
 * Publish public storefront form snapshots to Shopify metafields for Liquid-first rendering.
 * Dual-write: app-owned `$app:approvefy.storefront_form` (primary) + shop `approvefy.storefront_form`
 * (best-effort — theme app extensions can read either).
 *
 * Merchant-owned SHOP definitions must NOT set `access.admin` (Shopify 2026-10 rejects
 * `MERCHANT_READ` with INVALID / "must be one of [\"public_read_write\"]"). Use storefront-only
 * access for shop definitions. App-owned `$app:*` metafields are written via metafieldsSet without
 * metafieldDefinitionCreate (APP is not a MetafieldOwnerType for definition create).
 */

import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import { getAppearanceTemplateId } from "./appearance-templates";
import { CACHE_TTL, getCache, setCache, shopKey } from "./cache.server";
import {
  clearRequestInflight,
  dedupeRequestInflight,
} from "./request-inflight.server";
import { resolveStorefrontAppearanceCss } from "./storefront-appearance-css";
import {
  buildPublicStorefrontFormSnapshot,
  isValidPublicStorefrontFormSnapshot,
  snapshotHasEnabledLocalePacks,
  type PublicStorefrontFormSnapshot,
} from "./storefront-form-snapshot";
import { normalizeThemeSettings, type ThemeSettings } from "./theme-settings";
import {
  DEFAULT_TRANSLATIONS_BY_LANG,
  DEFAULT_TRANSLATIONS_EN,
} from "./translations.server";
import { readStorefrontCopyFromDb } from "./storefront-form-defaults";
import {
  detectStorefrontDescriptionKey,
  detectStorefrontHeadingKey,
  isBuiltinStorefrontSubmit,
} from "./storefront-form-copy.server";
import {
  isPermanentSnapshotPublishError,
  isTransientSnapshotPublishError,
  sanitizeSnapshotPublishError,
} from "./storefront-form-snapshot-errors";
import { resolveStorefrontCustomerAccountsVersion } from "./shopify-customer-accounts.server";
import { resolveRegistrationPasswordEligibility } from "./legacy-password-permission.server";
import { formHasVisiblePasswordField } from "./legacy-password-workflow";

export {
  isPermanentSnapshotPublishError,
  isTransientSnapshotPublishError,
  sanitizeSnapshotPublishError,
} from "./storefront-form-snapshot-errors";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export const STOREFRONT_FORM_SNAPSHOT_NAMESPACE = "$app:approvefy";
export const STOREFRONT_FORM_SNAPSHOT_KEY = "storefront_form";
export const STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE = "approvefy";

export type SnapshotPublishResult =
  | {
      ok: true;
      revision: string;
      bytes: number;
      skipped?: boolean;
      shopDualWriteOk?: boolean;
      warnings?: string[];
    }
  | { ok: false; error: string; revision?: string; permanent?: boolean; warnings?: string[] };

type GraphqlUserError = { field?: string[]; message?: string; code?: string };
type MetafieldSlot = {
  ownerId: string;
  namespace: string;
  key: string;
  compareDigest: string | null;
  jsonValue: unknown;
};

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function langCodesFromOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ["en"];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim().toLowerCase());
      continue;
    }
    const o = asRecord(item);
    if (o && typeof o.code === "string" && o.code.trim()) {
      out.push(o.code.trim().toLowerCase());
    }
  }
  return out.length ? [...new Set(out)] : ["en"];
}

function parseFormTranslations(raw: unknown): Record<string, Record<string, string>> {
  const o = asRecord(raw);
  if (!o) return {};
  const out: Record<string, Record<string, string>> = {};
  for (const [lang, pack] of Object.entries(o)) {
    const p = asRecord(pack);
    if (!p) continue;
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(p)) {
      if (typeof v === "string") cleaned[k] = v;
    }
    if (Object.keys(cleaned).length) out[lang.toLowerCase()] = cleaned;
  }
  return out;
}

function revisionFromDates(formUpdatedAt: Date | null | undefined, settingsUpdatedAt: Date | null | undefined): string {
  const a = formUpdatedAt ? formUpdatedAt.getTime() : 0;
  const b = settingsUpdatedAt ? settingsUpdatedAt.getTime() : 0;
  return String(Math.max(a, b) || Date.now());
}

function sanitizePublishError(message: string): string {
  return sanitizeSnapshotPublishError(message);
}

function isRevisionNewerOrEqual(candidate: string, existing: string | null): boolean {
  if (!existing) return true;
  const a = Number(candidate);
  const b = Number(existing);
  if (Number.isFinite(a) && Number.isFinite(b)) return a >= b;
  return candidate >= existing;
}

function revisionFromJsonValue(raw: unknown): string | null {
  if (isValidPublicStorefrontFormSnapshot(raw)) return raw.revision;
  if (raw && typeof raw === "object" && typeof (raw as { revision?: unknown }).revision === "string") {
    return String((raw as { revision: string }).revision);
  }
  return null;
}

async function parseGraphqlJson<T>(res: Response): Promise<{
  data?: T;
  errors?: Array<{ message?: string }>;
  parseError?: string;
}> {
  let text = "";
  try {
    text = await res.text();
  } catch (error) {
    return { parseError: sanitizePublishError(error instanceof Error ? error.message : String(error)) };
  }
  if (!text || !String(text).trim()) {
    return { parseError: `Empty GraphQL response (HTTP ${res.status || "?"})` };
  }
  try {
    return JSON.parse(text) as { data?: T; errors?: Array<{ message?: string }> };
  } catch (error) {
    return {
      parseError: sanitizePublishError(
        `GraphQL JSON parse failed: ${error instanceof Error ? error.message : String(error)} (HTTP ${res.status || "?"}, bodyLen=${text.length})`,
      ),
    };
  }
}

/**
 * Merchant-owned SHOP definition: storefront PUBLIC_READ only.
 * Do not set access.admin — Shopify rejects MERCHANT_READ on merchant-owned definitions
 * (INVALID: must be one of ["public_read_write"]).
 */
async function ensureShopSnapshotDefinition(admin: AdminGraphqlClient): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await admin.graphql(
      `#graphql
      mutation ApprovefyStorefrontFormDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id }
          userErrors { field message code }
        }
      }`,
      {
        variables: {
          definition: {
            name: "Approvefy storefront form",
            namespace: STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE,
            key: STOREFRONT_FORM_SNAPSHOT_KEY,
            type: "json",
            ownerType: "SHOP",
            access: {
              storefront: "PUBLIC_READ",
            },
          },
        },
      },
    );
    const json = await parseGraphqlJson<{
      metafieldDefinitionCreate?: {
        userErrors?: GraphqlUserError[];
      };
    }>(res);
    if (json.parseError) {
      return { ok: false, error: json.parseError };
    }
    const errors = json.data?.metafieldDefinitionCreate?.userErrors ?? [];
    const taken = errors.some((e) =>
      /taken|already exists|duplicate/i.test(`${e.message ?? ""} ${e.code ?? ""}`),
    );
    if (errors.length > 0 && !taken) {
      const msg = errors.map((e) => e.message).filter(Boolean).join("; ") || "definition create failed";
      console.warn("[StorefrontFormSnapshot] metafield definition create:", errors);
      return { ok: false, error: sanitizePublishError(msg) };
    }
    return { ok: true };
  } catch (error) {
    const message = sanitizePublishError(error instanceof Error ? error.message : String(error));
    console.warn("[StorefrontFormSnapshot] metafield definition create failed:", message);
    return { ok: false, error: message };
  }
}

async function readRemoteSnapshotSlots(
  admin: AdminGraphqlClient,
  shopOwnerId: string | undefined,
): Promise<{ app: MetafieldSlot | null; shop: MetafieldSlot | null; error?: string }> {
  try {
    const res = await admin.graphql(
      `#graphql
      query ApprovefyStorefrontFormRevision($shopId: ID!) {
        shop: node(id: $shopId) {
          ... on Shop {
            id
            metafield(namespace: "approvefy", key: "storefront_form") {
              jsonValue
              compareDigest
            }
          }
        }
        currentAppInstallation {
          id
          metafield(namespace: "$app:approvefy", key: "storefront_form") {
            jsonValue
            compareDigest
          }
        }
      }`,
      { variables: { shopId: shopOwnerId || "gid://shopify/Shop/0" } },
    );
    const json = await parseGraphqlJson<{
      shop?: {
        id?: string;
        metafield?: { jsonValue?: unknown; compareDigest?: string | null } | null;
      } | null;
      currentAppInstallation?: {
        id?: string;
        metafield?: { jsonValue?: unknown; compareDigest?: string | null } | null;
      } | null;
    }>(res);
    if (json.parseError) {
      return { app: null, shop: null, error: json.parseError };
    }
    if (json.errors?.length) {
      return {
        app: null,
        shop: null,
        error: sanitizePublishError(json.errors.map((e) => e.message).filter(Boolean).join("; ")),
      };
    }

    const appInst = json.data?.currentAppInstallation;
    const shopNode = json.data?.shop;
    const app: MetafieldSlot | null =
      appInst?.id
        ? {
            ownerId: appInst.id,
            namespace: STOREFRONT_FORM_SNAPSHOT_NAMESPACE,
            key: STOREFRONT_FORM_SNAPSHOT_KEY,
            compareDigest: appInst.metafield?.compareDigest ?? null,
            jsonValue: appInst.metafield?.jsonValue ?? null,
          }
        : null;
    const shop: MetafieldSlot | null =
      shopNode?.id
        ? {
            ownerId: shopNode.id,
            namespace: STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE,
            key: STOREFRONT_FORM_SNAPSHOT_KEY,
            compareDigest: shopNode.metafield?.compareDigest ?? null,
            jsonValue: shopNode.metafield?.jsonValue ?? null,
          }
        : null;
    return { app, shop };
  } catch (error) {
    const message = sanitizePublishError(error instanceof Error ? error.message : String(error));
    console.warn("[StorefrontFormSnapshot] revision read failed:", message);
    return { app: null, shop: null, error: message };
  }
}

async function metafieldsSetOne(
  admin: AdminGraphqlClient,
  input: {
    ownerId: string;
    namespace: string;
    key: string;
    type: string;
    value: string;
    compareDigest: string | null;
  },
): Promise<{ ok: boolean; conflict?: boolean; error?: string; codes?: string[] }> {
  const metafield: Record<string, unknown> = {
    ownerId: input.ownerId,
    namespace: input.namespace,
    key: input.key,
    type: input.type,
    value: input.value,
  };
  // CAS: existing digest; null compareDigest for first create (Shopify docs).
  if (input.compareDigest !== null) {
    metafield.compareDigest = input.compareDigest;
  } else {
    metafield.compareDigest = null;
  }

  const res = await admin.graphql(
    `#graphql
    mutation ApprovefyStorefrontFormSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id compareDigest }
        userErrors { field message code }
      }
    }`,
    { variables: { metafields: [metafield] } },
  );
  const json = await parseGraphqlJson<{
    metafieldsSet?: {
      userErrors?: GraphqlUserError[];
    };
  }>(res);
  if (json.parseError) {
    return { ok: false, error: json.parseError };
  }
  const top = (json.errors ?? []).map((e) => e.message || "").filter(Boolean);
  const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
  if (userErrors.length > 0 || top.length > 0) {
    const codes = userErrors.map((e) => e.code || "").filter(Boolean);
    const msg =
      userErrors.map((e) => e.message).filter(Boolean).join("; ") ||
      top.join("; ") ||
      "metafieldsSet failed";
    const conflict = codes.some((c) => /COMPARE|DIGEST|STALE|CONCURRENT/i.test(c)) || /compare.?digest|stale/i.test(msg);
    return { ok: false, conflict, error: sanitizePublishError(msg), codes };
  }
  return { ok: true };
}

/**
 * Build + publish the public snapshot for a shop from authoritative DB state.
 * Idempotent: skips metafield write when remote revision is already newer.
 * App-owned write is required for success; shop dual-write is best-effort.
 */
export async function publishStorefrontFormSnapshot(
  admin: AdminGraphqlClient,
  shop: string,
  opts?: { formId?: string | null; force?: boolean },
): Promise<SnapshotPublishResult> {
  const shopNorm = (shop || "").trim().toLowerCase();
  if (!shopNorm) {
    return { ok: false, error: "Missing shop", permanent: true };
  }

  const formIdHint = opts?.formId?.trim() || null;

  const [settings, form] = await Promise.all([
    prisma.appSettings.findUnique({ where: { shop: shopNorm } }),
    formIdHint
      ? prisma.formConfig.findFirst({ where: { id: formIdHint, shop: shopNorm } })
      : prisma.formConfig.findFirst({
          where: { shop: shopNorm, enabled: true },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] as Prisma.FormConfigOrderByWithRelationInput[],
        }),
  ]);

  // Cross-shop isolation: formId hint must belong to this shop (findFirst already scoped).
  if (formIdHint && !form) {
    return {
      ok: false,
      error: "Form configuration not found for this shop",
      permanent: true,
    };
  }

  const resolvedForm =
    form ||
    (await prisma.formConfig.findFirst({
      where: { shop: shopNorm },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] as Prisma.FormConfigOrderByWithRelationInput[],
    }));

  if (!resolvedForm) {
    return { ok: false, error: "No form configuration found for shop", permanent: true };
  }

  const theme = normalizeThemeSettings(settings?.themeSettings as ThemeSettings | undefined);
  const cas = asRecord(settings?.customerApprovalSettings) || {};
  const appearanceTemplateId = getAppearanceTemplateId(cas.appearanceTemplateId);
  const appearanceCss = resolveStorefrontAppearanceCss(
    theme,
    typeof settings?.customCss === "string" ? settings.customCss : "",
    appearanceTemplateId,
  );
  const formType = String(resolvedForm.formType || "wholesale");
  const heading = readStorefrontCopyFromDb(
    (resolvedForm as { storefrontHeading?: string | null }).storefrontHeading,
    formType,
    "heading",
  );
  const description = readStorefrontCopyFromDb(
    (resolvedForm as { storefrontDescription?: string | null }).storefrontDescription,
    formType,
    "description",
  );
  const submitButtonText =
    typeof (resolvedForm as { storefrontSubmitButtonText?: string | null }).storefrontSubmitButtonText ===
      "string" &&
    String((resolvedForm as { storefrontSubmitButtonText?: string | null }).storefrontSubmitButtonText).trim()
      ? String((resolvedForm as { storefrontSubmitButtonText: string }).storefrontSubmitButtonText).trim()
      : "Submit";

  const revision = revisionFromDates(resolvedForm.updatedAt, settings?.updatedAt);
  const formTranslations = parseFormTranslations(settings?.formTranslations);
  const headingKey = detectStorefrontHeadingKey(heading || "", formType, formTranslations);
  const descriptionKey = detectStorefrontDescriptionKey(
    description || "",
    formType,
    formTranslations,
  );
  const submitBuiltin = isBuiltinStorefrontSubmit(submitButtonText, formTranslations);
  const accountVersion = await resolveStorefrontCustomerAccountsVersion(admin, shopNorm);
  const passwordEligibility = formHasVisiblePasswordField(resolvedForm.fields)
    ? await resolveRegistrationPasswordEligibility(admin, shopNorm, accountVersion)
    : "workflow_disabled";
  if (passwordEligibility === "unavailable" && accountVersion === "classic") {
    // Keep the published snapshot through a temporary lookup failure.
    return {
      ok: false,
      error: "Password eligibility is temporarily unavailable",
      revision,
      permanent: false,
    };
  }
  const collectRegistrationPassword = passwordEligibility === "eligible";
  const built = buildPublicStorefrontFormSnapshot({
    revision,
    formId: resolvedForm.id,
    formType,
    heading: heading || "",
    description: description || "",
    submitButtonText,
    headingKey,
    descriptionKey,
    submitBuiltin,
    fields: resolvedForm.fields,
    appearanceMode: theme.appearanceMode === "theme_inherit" ? "theme_inherit" : "custom",
    cardLayout: theme.cardLayout === "borderless" ? "borderless" : "card",
    appearanceCss,
    defaultLanguage: String(settings?.defaultLanguage || "en"),
    languages: langCodesFromOptions(settings?.languageOptions),
    formTranslations,
    catalogByLang: DEFAULT_TRANSLATIONS_BY_LANG,
    catalogEn: DEFAULT_TRANSLATIONS_EN,
    messages: {
      pendingTitle:
        typeof cas.pendingRegistrationScreenTitle === "string"
          ? cas.pendingRegistrationScreenTitle
          : "",
      pendingMessage:
        typeof cas.pendingRegistrationScreenMessage === "string"
          ? cas.pendingRegistrationScreenMessage
          : "",
      successMessage: typeof cas.successMessage === "string" ? cas.successMessage : "",
    },
    showAuthTabs: cas.showAuthTabsOnRegistration !== false,
    collectRegistrationPassword,
    accountVersion,
  });

  if ("error" in built) {
    return { ok: false, error: built.error, revision, permanent: true };
  }

  // Best-effort shop definition (does not block app-owned publish).
  const defResult = await ensureShopSnapshotDefinition(admin);
  const warnings: string[] = [];
  if (!defResult.ok && defResult.error) {
    warnings.push(`shop_definition: ${defResult.error}`);
  }

  const idsResponse = await admin.graphql(
    `#graphql
    query ApprovefyStorefrontFormOwners {
      currentAppInstallation { id }
      shop { id }
    }`,
  );
  const idsData = await parseGraphqlJson<{
    currentAppInstallation?: { id?: string };
    shop?: { id?: string };
  }>(idsResponse);
  if (idsData.parseError) {
    return {
      ok: false,
      error: idsData.parseError,
      revision,
      permanent: isPermanentSnapshotPublishError(idsData.parseError),
      warnings,
    };
  }
  const appOwnerId = idsData.data?.currentAppInstallation?.id;
  const shopOwnerId = idsData.data?.shop?.id;
  if (!appOwnerId && !shopOwnerId) {
    return { ok: false, error: "Missing metafield owner ids", revision, permanent: true, warnings };
  }

  const slots = await readRemoteSnapshotSlots(admin, shopOwnerId);
  if (slots.error) {
    warnings.push(`revision_read: ${slots.error}`);
  }

  if (!opts?.force) {
    // Only the current app installation can fence its own publication.
    const remoteRev = revisionFromJsonValue(slots.app?.jsonValue);
    const remoteLocalesComplete = snapshotHasEnabledLocalePacks(slots.app?.jsonValue);
    if (remoteRev && !isRevisionNewerOrEqual(revision, remoteRev) && remoteLocalesComplete) {
      return {
        ok: true,
        revision: remoteRev,
        bytes: built.bytes,
        skipped: true,
        shopDualWriteOk: Boolean(revisionFromJsonValue(slots.shop?.jsonValue)),
        warnings: warnings.length ? warnings : undefined,
      };
    }
  }

  const value = JSON.stringify(built.snapshot);

  // Primary: app-owned metafield (Liquid can read app.metafields['$app:approvefy'].storefront_form).
  if (!appOwnerId) {
    return {
      ok: false,
      error: "Missing app installation owner id for storefront snapshot",
      revision,
      permanent: true,
      warnings,
    };
  }

  const appWrite = await metafieldsSetOne(admin, {
    ownerId: appOwnerId,
    namespace: STOREFRONT_FORM_SNAPSHOT_NAMESPACE,
    key: STOREFRONT_FORM_SNAPSHOT_KEY,
    type: "json",
    value,
    compareDigest: slots.app?.compareDigest ?? null,
  });

  if (!appWrite.ok) {
    // One CAS conflict retry with fresh digest.
    if (appWrite.conflict) {
      const fresh = await readRemoteSnapshotSlots(admin, shopOwnerId);
      const remoteRev = revisionFromJsonValue(fresh.app?.jsonValue);
      if (remoteRev && !isRevisionNewerOrEqual(revision, remoteRev) && snapshotHasEnabledLocalePacks(fresh.app?.jsonValue)) {
        return {
          ok: true,
          revision: remoteRev,
          bytes: built.bytes,
          skipped: true,
          warnings: [...warnings, "stale_local_after_cas"],
        };
      }
      const retry = await metafieldsSetOne(admin, {
        ownerId: appOwnerId,
        namespace: STOREFRONT_FORM_SNAPSHOT_NAMESPACE,
        key: STOREFRONT_FORM_SNAPSHOT_KEY,
        type: "json",
        value,
        compareDigest: fresh.app?.compareDigest ?? null,
      });
      if (!retry.ok) {
        console.warn("[StorefrontFormSnapshot] app metafieldsSet failed:", retry.error);
        return {
          ok: false,
          error: retry.error || "metafieldsSet failed",
          revision,
          permanent: isPermanentSnapshotPublishError(retry.error || "", retry.codes),
          warnings,
        };
      }
    } else {
      console.warn("[StorefrontFormSnapshot] app metafieldsSet failed:", appWrite.error);
      return {
        ok: false,
        error: appWrite.error || "metafieldsSet failed",
        revision,
        permanent: isPermanentSnapshotPublishError(appWrite.error || "", appWrite.codes),
        warnings,
      };
    }
  }

  // Best-effort shop dual-write (non-atomic with app — preserves Liquid shop.metafields path).
  let shopDualWriteOk = false;
  if (shopOwnerId && !isRevisionNewerOrEqual(revision, revisionFromJsonValue(slots.shop?.jsonValue))) {
    warnings.push("shop_dual_write: newer shared snapshot preserved");
  } else if (shopOwnerId) {
    const shopWrite = await metafieldsSetOne(admin, {
      ownerId: shopOwnerId,
      namespace: STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE,
      key: STOREFRONT_FORM_SNAPSHOT_KEY,
      type: "json",
      value,
      compareDigest: slots.shop?.compareDigest ?? null,
    });
    if (shopWrite.ok) {
      shopDualWriteOk = true;
    } else if (shopWrite.conflict) {
      const fresh = await readRemoteSnapshotSlots(admin, shopOwnerId);
      if (!isRevisionNewerOrEqual(revision, revisionFromJsonValue(fresh.shop?.jsonValue))) {
        warnings.push("shop_dual_write: newer shared snapshot preserved after CAS");
      } else {
        const retry = await metafieldsSetOne(admin, {
          ownerId: shopOwnerId,
          namespace: STOREFRONT_FORM_SNAPSHOT_SHOP_NAMESPACE,
          key: STOREFRONT_FORM_SNAPSHOT_KEY,
          type: "json",
          value,
          compareDigest: fresh.shop?.compareDigest ?? null,
        });
        shopDualWriteOk = retry.ok;
        if (!retry.ok) {
          warnings.push(`shop_dual_write: ${retry.error || "failed"}`);
        }
      }
    } else {
      warnings.push(`shop_dual_write: ${shopWrite.error || "failed"}`);
      console.warn("[StorefrontFormSnapshot] shop metafieldsSet failed (non-fatal):", shopWrite.error);
    }
  }

  return {
    ok: true,
    revision,
    bytes: built.bytes,
    shopDualWriteOk,
    warnings: warnings.length ? warnings : undefined,
  };
}

/** Fire-and-forget publish with one transient retry; never throws to callers. */
export async function publishStorefrontFormSnapshotSafe(
  admin: AdminGraphqlClient | null | undefined,
  shop: string,
  opts?: { formId?: string | null; force?: boolean },
): Promise<SnapshotPublishResult> {
  if (!admin) {
    return { ok: false, error: "Admin GraphQL client unavailable", permanent: true };
  }
  try {
    const first = await publishStorefrontFormSnapshot(admin, shop, opts);
    if (first.ok) return first;
    if (first.permanent || !isTransientSnapshotPublishError(first.error || "")) {
      return first;
    }
    await new Promise((r) => setTimeout(r, 250));
    return await publishStorefrontFormSnapshot(admin, shop, { ...opts, force: true });
  } catch (error) {
    const message = sanitizePublishError(error instanceof Error ? error.message : String(error));
    console.warn("[StorefrontFormSnapshot] publish failed:", message);
    return {
      ok: false,
      error: message,
      permanent: isPermanentSnapshotPublishError(message),
    };
  }
}

/**
 * Existing-store reconciliation: publish a public snapshot when missing/stale.
 * Independent of installSetupDone cache so merchants do not need a Form Builder save.
 */
export async function ensureStorefrontFormSnapshotPublished(
  admin: AdminGraphqlClient | null | undefined,
  shop: string,
  opts?: { force?: boolean },
): Promise<SnapshotPublishResult> {
  const shopNorm = (shop || "").trim().toLowerCase();
  if (!shopNorm) {
    return { ok: false, error: "Missing shop", permanent: true };
  }
  if (!admin) {
    return { ok: false, error: "Admin GraphQL client unavailable", permanent: true };
  }

  const cacheKey = shopKey(shopNorm, "storefrontFormSnapshot");
  if (!opts?.force) {
    const cached = getCache<SnapshotPublishResult>(cacheKey);
    if (cached?.ok) return { ...cached, skipped: true };
  }

  if (opts?.force) {
    clearRequestInflight("storefront-snapshot", shopNorm);
  }

  // snapshotEnsureInflight: coalesce concurrent snapshot publishes for this shop.
  return dedupeRequestInflight("storefront-snapshot", shopNorm, async () => {
    const result = await publishStorefrontFormSnapshotSafe(admin, shopNorm, {
      force: opts?.force === true,
    });
    if (result.ok) {
      setCache(cacheKey, result, CACHE_TTL.storefrontFormSnapshot);
    }
    return result;
  });
}

/** Non-blocking ensure for loaders — never throws, never delays the response path. */
export function scheduleStorefrontFormSnapshotEnsure(
  admin: AdminGraphqlClient | null | undefined,
  shop: string,
): void {
  if (!admin || !shop) return;
  scheduleBackgroundTask(
    ensureStorefrontFormSnapshotPublished(admin, shop),
    (err) => {
      console.warn("[StorefrontFormSnapshot] background ensure failed:", err);
    },
  );
}

export type { PublicStorefrontFormSnapshot };
