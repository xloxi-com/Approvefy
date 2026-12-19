import { randomBytes } from "node:crypto";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { STOREFRONT_REDIRECT_DEFAULTS } from "./storefront-redirect-settings";
import { readCheckoutApprovalPopupSettings } from "./checkout-approval-popup";
import {
  redirectSignInLinksFromExperience,
  resolveCustomerAccountExperience,
} from "./customer-account-experience";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

/** App-owned JSON (`app.metafields["$app:approvefy"].checkout_guard`). */
export const CHECKOUT_GUARD_NAMESPACE = "$app:approvefy";
export const CHECKOUT_GUARD_KEY = "checkout_guard";

/** Shop metafield — readable in all storefront Liquid, including the app embed. */
export const CHECKOUT_GUARD_SHOP_NAMESPACE = "approvefy";

/**
 * `#graphql` is a GraphQL line comment. It MUST be alone on its line (or omitted).
 * Same-line `#graphql query { ... }` comments out the operation → empty document →
 * "syntax error, unexpected end of file".
 */
export const CHECKOUT_GUARD_OWNER_IDS_QUERY = `#graphql
query ApprovefyCheckoutGuardOwnerIds {
  currentAppInstallation { id }
  shop { id }
}`;

export const CHECKOUT_GUARD_DEFINITION_MUTATION = `#graphql
mutation ApprovefyCheckoutGuardDefinition($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition { id }
    userErrors { field message code }
  }
}`;

export const CHECKOUT_GUARD_METAFIELDS_SET_MUTATION = `#graphql
mutation ApprovefyCheckoutGuardSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    userErrors { field message }
  }
}`;

export type CheckoutGuardMetafieldValue = {
  redirectGuestsFromCheckout: boolean;
  blockLoggedInWithoutApprovedTag: boolean;
  guestCheckoutRedirectUrl: string;
  loggedInCheckoutBlockedMessage: string;
  approvedTag: string;
  redirectSignInLinksToFormPage: boolean;
  /** Header account UX — Admin Store settings. */
  customerAccountExperience: "shopify_default" | "approvefy_account_menu" | "direct_registration";
  /** False when the configured registration page is missing/unpublished — storefront keeps native account links. */
  registrationDestinationAvailable: boolean;
  showCheckoutApprovalPopup: boolean;
  checkoutApprovalPopupTitle: string;
  checkoutApprovalPopupMessage: string;
  checkoutApprovalPopupPendingMessage: string;
  checkoutApprovalPopupRegisterLabel: string;
  checkoutApprovalPopupSignInLabel: string;
};

export type CheckoutGuardSyncStatus =
  | "ok"
  | "owner_ids_graphql_error"
  | "owner_ids_missing"
  | "metafields_set_graphql_error"
  | "metafields_set_user_errors"
  | "exception";

export type CheckoutGuardSyncResult = {
  ok: boolean;
  status: CheckoutGuardSyncStatus;
  correlationId: string;
  shop?: string;
  ownersAttempted: number;
  appOwnerWritten: boolean;
  shopOwnerWritten: boolean;
  graphqlErrorCount: number;
  userErrorCount: number;
  /** Sanitized, truncated diagnostic — never credentials or payload contents. */
  detail?: string;
};

/** Detects the `#graphql`-same-line antipattern that produces empty GraphQL documents. */
export function hasGraphqlCommentSwallowingOperation(document: string): boolean {
  return /(?:^|\n)[^\S\n]*#graphql[^\S\n]+(?:query|mutation|subscription|fragment)\b/.test(
    document,
  );
}

export function assertSafeGraphqlDocument(document: string, label: string): void {
  if (!document || !String(document).trim()) {
    throw new Error(`[CheckoutGuard] empty GraphQL document (${label})`);
  }
  if (hasGraphqlCommentSwallowingOperation(document)) {
    throw new Error(
      `[CheckoutGuard] unsafe GraphQL document (${label}): #graphql must be alone on its line`,
    );
  }
}

export function checkoutGuardPayloadFromSettings(input: unknown): CheckoutGuardMetafieldValue {
  const parsed = parseCustomerApprovalSettings(input);
  const popup = readCheckoutApprovalPopupSettings(parsed);
  const customerAccountExperience = resolveCustomerAccountExperience(parsed);
  return {
    redirectGuestsFromCheckout: parsed.redirectGuestsFromCheckout === true,
    blockLoggedInWithoutApprovedTag: parsed.blockLoggedInWithoutApprovedTag === true,
    guestCheckoutRedirectUrl:
      typeof parsed.guestCheckoutRedirectUrl === "string" && parsed.guestCheckoutRedirectUrl.trim()
        ? parsed.guestCheckoutRedirectUrl.trim()
        : STOREFRONT_REDIRECT_DEFAULTS.guestCheckoutRedirectUrl,
    loggedInCheckoutBlockedMessage:
      typeof parsed.loggedInCheckoutBlockedMessage === "string"
        ? parsed.loggedInCheckoutBlockedMessage
        : popup.checkoutApprovalPopupMessage,
    approvedTag: typeof parsed.approvedTag === "string" ? parsed.approvedTag.trim() : "status:approved",
    customerAccountExperience,
    redirectSignInLinksToFormPage: redirectSignInLinksFromExperience(customerAccountExperience),
    // Default true when unset so legacy metafields keep prior behavior; Admin Save sets false when page is unavailable.
    registrationDestinationAvailable: parsed.registrationDestinationAvailable !== false,
    ...popup,
  };
}

function sanitizeGraphqlFailure(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  return raw
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted-token]")
    .replace(
      /X-Shopify-Access-Token["']?\s*[:=]\s*["']?[^\s"']+/gi,
      "X-Shopify-Access-Token:[redacted]",
    )
    .slice(0, 400);
}

function newCorrelationId(): string {
  return `cg_${randomBytes(6).toString("hex")}`;
}

function logSync(
  level: "info" | "warn",
  message: string,
  fields: Record<string, unknown>,
): void {
  const line = {
    scope: "CheckoutGuard",
    message,
    ...fields,
  };
  if (level === "warn") console.warn("[CheckoutGuard]", line);
  else console.info("[CheckoutGuard]", line);
}

async function ensureCheckoutGuardDefinition(
  admin: AdminGraphqlClient,
  ownerType: "SHOP",
  namespace: string,
  correlationId: string,
): Promise<void> {
  try {
    assertSafeGraphqlDocument(CHECKOUT_GUARD_DEFINITION_MUTATION, "definition");
    const res = await admin.graphql(CHECKOUT_GUARD_DEFINITION_MUTATION, {
      variables: {
        definition: {
          name: "Checkout guard",
          namespace,
          key: CHECKOUT_GUARD_KEY,
          type: "json",
          ownerType,
          // Merchant-owned SHOP definitions: storefront only. Setting access.admin
          // (e.g. MERCHANT_READ) is rejected on API 2026-10 with INVALID
          // "must be one of [\"public_read_write\"]".
          access: {
            storefront: "PUBLIC_READ",
          },
        },
      },
    });
    const json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        metafieldDefinitionCreate?: {
          userErrors?: Array<{ message?: string; code?: string }>;
        };
      };
    };
    const topErrors = (json.errors ?? [])
      .map((e) => e.message)
      .filter(Boolean)
      .map((m) => String(m).slice(0, 200));
    if (topErrors.length > 0) {
      logSync("warn", "definition_graphql_errors", {
        correlationId,
        ownerType,
        graphqlErrorCount: topErrors.length,
        detail: topErrors[0],
      });
    }
    const errors = json.data?.metafieldDefinitionCreate?.userErrors ?? [];
    const taken = errors.some((e) =>
      /taken|already exists|duplicate/i.test(`${e.message ?? ""} ${e.code ?? ""}`),
    );
    if (errors.length > 0 && !taken) {
      logSync("warn", "definition_user_errors", {
        correlationId,
        ownerType,
        userErrorCount: errors.length,
        detail: String(errors[0]?.message ?? "").slice(0, 200),
      });
    }
  } catch (error) {
    logSync("warn", "definition_exception", {
      correlationId,
      ownerType,
      detail: sanitizeGraphqlFailure(error),
    });
  }
}

/**
 * Writes storefront-readable app + shop metafields so Liquid can inject/remove the
 * checkout guard without waiting for the app-proxy config fetch.
 *
 * Idempotent: repeated calls overwrite the same namespace/key on the same owners.
 * Does not change Checkout Validation Function policy / blockOnFailure.
 */
export async function syncCheckoutGuardMetafield(
  admin: AdminGraphqlClient,
  customerApprovalSettings: unknown,
  options?: { shop?: string; correlationId?: string; source?: string },
): Promise<CheckoutGuardSyncResult> {
  const correlationId = options?.correlationId || newCorrelationId();
  const shop = options?.shop ? String(options.shop).slice(0, 80) : undefined;
  const source = options?.source ? String(options.source).slice(0, 64) : undefined;

  logSync("info", "sync_started", {
    correlationId,
    shop,
    source,
  });

  try {
    // Only SHOP supports metafieldDefinitionCreate (`APP` is not a valid MetafieldOwnerType in 2026-10;
    // app-owned `$app:approvefy` metafields on AppInstallation are written directly via metafieldsSet).
    await ensureCheckoutGuardDefinition(
      admin,
      "SHOP",
      CHECKOUT_GUARD_SHOP_NAMESPACE,
      correlationId,
    );

    assertSafeGraphqlDocument(CHECKOUT_GUARD_OWNER_IDS_QUERY, "owner-ids");
    const idsResponse = await admin.graphql(CHECKOUT_GUARD_OWNER_IDS_QUERY);
    const idsData = (await idsResponse.json()) as {
      errors?: Array<{ message?: string }>;
      data?: { currentAppInstallation?: { id?: string }; shop?: { id?: string } };
    };
    const idTopErrors = (idsData.errors ?? [])
      .map((e) => e.message)
      .filter(Boolean)
      .map((m) => String(m).slice(0, 200));
    if (idTopErrors.length > 0) {
      logSync("warn", "owner_ids_graphql_error", {
        correlationId,
        shop,
        source,
        graphqlErrorCount: idTopErrors.length,
        detail: idTopErrors[0],
      });
      return {
        ok: false,
        status: "owner_ids_graphql_error",
        correlationId,
        shop,
        ownersAttempted: 0,
        appOwnerWritten: false,
        shopOwnerWritten: false,
        graphqlErrorCount: idTopErrors.length,
        userErrorCount: 0,
        detail: idTopErrors[0],
      };
    }
    const appOwnerId = idsData.data?.currentAppInstallation?.id;
    const shopOwnerId = idsData.data?.shop?.id;
    if (!appOwnerId && !shopOwnerId) {
      logSync("warn", "owner_ids_missing", { correlationId, shop, source });
      return {
        ok: false,
        status: "owner_ids_missing",
        correlationId,
        shop,
        ownersAttempted: 0,
        appOwnerWritten: false,
        shopOwnerWritten: false,
        graphqlErrorCount: 0,
        userErrorCount: 0,
        detail: "owner_ids_missing",
      };
    }

    // Payload is built for Shopify write only — never logged.
    const payload = checkoutGuardPayloadFromSettings(customerApprovalSettings);
    const value = JSON.stringify(payload);
    const metafields: Array<{
      namespace: string;
      key: string;
      type: string;
      value: string;
      ownerId: string;
    }> = [];
    if (appOwnerId) {
      metafields.push({
        namespace: CHECKOUT_GUARD_NAMESPACE,
        key: CHECKOUT_GUARD_KEY,
        type: "json",
        value,
        ownerId: appOwnerId,
      });
    }
    if (shopOwnerId) {
      metafields.push({
        namespace: CHECKOUT_GUARD_SHOP_NAMESPACE,
        key: CHECKOUT_GUARD_KEY,
        type: "json",
        value,
        ownerId: shopOwnerId,
      });
    }

    assertSafeGraphqlDocument(CHECKOUT_GUARD_METAFIELDS_SET_MUTATION, "metafields-set");
    const res = await admin.graphql(CHECKOUT_GUARD_METAFIELDS_SET_MUTATION, {
      variables: { metafields },
    });
    const json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: { metafieldsSet?: { userErrors?: Array<{ message?: string }> } };
    };
    const topErrors = (json.errors ?? [])
      .map((e) => e.message)
      .filter(Boolean)
      .map((m) => String(m).slice(0, 200));
    if (topErrors.length > 0) {
      logSync("warn", "metafields_set_graphql_error", {
        correlationId,
        shop,
        source,
        ownersAttempted: metafields.length,
        graphqlErrorCount: topErrors.length,
        detail: topErrors[0],
      });
      return {
        ok: false,
        status: "metafields_set_graphql_error",
        correlationId,
        shop,
        ownersAttempted: metafields.length,
        appOwnerWritten: false,
        shopOwnerWritten: false,
        graphqlErrorCount: topErrors.length,
        userErrorCount: 0,
        detail: topErrors[0],
      };
    }
    const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
    if (userErrors.length > 0) {
      const detail = String(userErrors[0]?.message ?? "").slice(0, 200);
      logSync("warn", "metafields_set_user_errors", {
        correlationId,
        shop,
        source,
        ownersAttempted: metafields.length,
        userErrorCount: userErrors.length,
        detail,
      });
      return {
        ok: false,
        status: "metafields_set_user_errors",
        correlationId,
        shop,
        ownersAttempted: metafields.length,
        appOwnerWritten: false,
        shopOwnerWritten: false,
        graphqlErrorCount: 0,
        userErrorCount: userErrors.length,
        detail,
      };
    }

    const result: CheckoutGuardSyncResult = {
      ok: true,
      status: "ok",
      correlationId,
      shop,
      ownersAttempted: metafields.length,
      appOwnerWritten: Boolean(appOwnerId),
      shopOwnerWritten: Boolean(shopOwnerId),
      graphqlErrorCount: 0,
      userErrorCount: 0,
    };
    logSync("info", "sync_ok", {
      correlationId,
      shop,
      source,
      ownersAttempted: result.ownersAttempted,
      appOwnerWritten: result.appOwnerWritten,
      shopOwnerWritten: result.shopOwnerWritten,
    });
    return result;
  } catch (error) {
    const detail = sanitizeGraphqlFailure(error);
    logSync("warn", "sync_exception", {
      correlationId,
      shop,
      source,
      detail,
    });
    return {
      ok: false,
      status: "exception",
      correlationId,
      shop,
      ownersAttempted: 0,
      appOwnerWritten: false,
      shopOwnerWritten: false,
      graphqlErrorCount: 0,
      userErrorCount: 0,
      detail,
    };
  }
}

/** Merchant-safe summary for Admin UI (no credentials / payload). */
export function summarizeCheckoutGuardSyncForUi(
  result: CheckoutGuardSyncResult,
): { ok: boolean; status: CheckoutGuardSyncStatus; correlationId: string; detail?: string } {
  return {
    ok: result.ok,
    status: result.status,
    correlationId: result.correlationId,
    detail: result.detail ? String(result.detail).slice(0, 200) : undefined,
  };
}
