import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { STOREFRONT_REDIRECT_DEFAULTS } from "./storefront-redirect-settings";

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

export type CheckoutGuardMetafieldValue = {
  redirectGuestsFromCheckout: boolean;
  blockLoggedInWithoutApprovedTag: boolean;
  guestCheckoutRedirectUrl: string;
  loggedInCheckoutBlockedMessage: string;
  approvedTag: string;
  redirectSignInLinksToFormPage: boolean;
};

export function checkoutGuardPayloadFromSettings(input: unknown): CheckoutGuardMetafieldValue {
  const parsed = parseCustomerApprovalSettings(input);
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
        : "",
    approvedTag: typeof parsed.approvedTag === "string" ? parsed.approvedTag.trim() : "status:approved",
    redirectSignInLinksToFormPage: parsed.redirectSignInLinksToFormPage === true,
  };
}

async function ensureCheckoutGuardDefinition(
  admin: AdminGraphqlClient,
  ownerType: "APP" | "SHOP",
  namespace: string,
): Promise<void> {
  try {
    const res = await admin.graphql(
      `#graphql
      mutation ApprovefyCheckoutGuardDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id }
          userErrors { field message code }
        }
      }`,
      {
        variables: {
          definition: {
            name: "Checkout guard",
            namespace,
            key: CHECKOUT_GUARD_KEY,
            type: "json",
            ownerType,
            access: {
              admin: "MERCHANT_READ",
              storefront: "PUBLIC_READ",
            },
          },
        },
      },
    );
    const json = (await res.json()) as {
      data?: {
        metafieldDefinitionCreate?: {
          userErrors?: Array<{ message?: string; code?: string }>;
        };
      };
    };
    const errors = json.data?.metafieldDefinitionCreate?.userErrors ?? [];
    const taken = errors.some((e) =>
      /taken|already exists|duplicate/i.test(`${e.message ?? ""} ${e.code ?? ""}`),
    );
    if (errors.length > 0 && !taken) {
      console.warn("[CheckoutGuard] metafield definition create:", ownerType, errors);
    }
  } catch (error) {
    console.warn("[CheckoutGuard] metafield definition create failed:", ownerType, error);
  }
}

/**
 * Writes storefront-readable app metafields so Liquid can inject/remove the
 * checkout guard without waiting for the app-proxy config fetch.
 */
export async function syncCheckoutGuardMetafield(
  admin: AdminGraphqlClient,
  customerApprovalSettings: unknown,
): Promise<void> {
  await Promise.all([
    ensureCheckoutGuardDefinition(admin, "APP", CHECKOUT_GUARD_NAMESPACE),
    ensureCheckoutGuardDefinition(admin, "SHOP", CHECKOUT_GUARD_SHOP_NAMESPACE),
  ]);

  const idsResponse = await admin.graphql(
    `#graphql query { currentAppInstallation { id } shop { id } }`,
  );
  const idsData = (await idsResponse.json()) as {
    data?: { currentAppInstallation?: { id?: string }; shop?: { id?: string } };
  };
  const appOwnerId = idsData.data?.currentAppInstallation?.id;
  const shopOwnerId = idsData.data?.shop?.id;
  if (!appOwnerId && !shopOwnerId) {
    console.warn("[CheckoutGuard] metafield owner ids missing");
    return;
  }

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

  const res = await admin.graphql(
    `#graphql
    mutation ApprovefyCheckoutGuardSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }`,
    { variables: { metafields } },
  );
  const json = (await res.json()) as {
    data?: { metafieldsSet?: { userErrors?: Array<{ message?: string }> } };
  };
  const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    console.warn("[CheckoutGuard] metafieldsSet userErrors:", userErrors);
  }
}
