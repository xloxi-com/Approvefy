/**
 * Classic customer accounts: Admin GraphQL customerCreate cannot set a password.
 * Newly created customers stay DISABLED until they activate through Shopify and
 * choose a password. Never log activation tokens or passwords.
 * New Customer Accounts stay passwordless — never generate Classic activation
 * URLs or send Classic invite emails for those shops.
 */

import { resolveStorefrontCustomerAccountsVersion } from "./shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "./storefront-auth";

export type ClassicActivationAdmin = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type ClassicActivationResult = {
  activationUrl: string | null;
  state: string | null;
  inviteSent: boolean;
};

const CUSTOMER_STATE_QUERY = `#graphql
  query ApprovefyClassicCustomerState($id: ID!) {
    customer(id: $id) {
      id
      state
    }
  }
`;

const GENERATE_ACTIVATION_MUTATION = `#graphql
  mutation ApprovefyClassicAccountActivation($customerId: ID!) {
    customerGenerateAccountActivationUrl(customerId: $customerId) {
      accountActivationUrl
      userErrors {
        field
        message
      }
    }
  }
`;

const SEND_INVITE_MUTATION = `#graphql
  mutation ApprovefyClassicAccountInvite($customerId: ID!) {
    customerSendAccountInviteEmail(customerId: $customerId) {
      customer {
        id
        state
      }
      userErrors {
        field
        message
      }
    }
  }
`;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export async function readShopifyCustomerAccountState(
  admin: ClassicActivationAdmin,
  customerGid: string,
): Promise<string | null> {
  const id = customerGid.trim();
  if (!id) return null;
  try {
    const res = await admin.graphql(CUSTOMER_STATE_QUERY, { variables: { id } });
    const json = asRecord(await res.json());
    const data = asRecord(json?.data);
    const customer = asRecord(data?.customer);
    const state = typeof customer?.state === "string" ? customer.state.trim().toUpperCase() : "";
    return state || null;
  } catch {
    return null;
  }
}

export async function generateClassicAccountActivationUrl(
  admin: ClassicActivationAdmin,
  customerGid: string,
): Promise<string | null> {
  const id = customerGid.trim();
  if (!id) return null;
  try {
    const res = await admin.graphql(GENERATE_ACTIVATION_MUTATION, {
      variables: { customerId: id },
    });
    const json = asRecord(await res.json());
    const data = asRecord(json?.data);
    const payload = asRecord(data?.customerGenerateAccountActivationUrl);
    const url =
      typeof payload?.accountActivationUrl === "string" ? payload.accountActivationUrl.trim() : "";
    return url || null;
  } catch {
    return null;
  }
}

export async function sendClassicAccountInviteEmail(
  admin: ClassicActivationAdmin,
  customerGid: string,
): Promise<boolean> {
  const id = customerGid.trim();
  if (!id) return false;
  try {
    const res = await admin.graphql(SEND_INVITE_MUTATION, {
      variables: { customerId: id },
    });
    const json = asRecord(await res.json());
    const data = asRecord(json?.data);
    const payload = asRecord(data?.customerSendAccountInviteEmail);
    const errors = Array.isArray(payload?.userErrors) ? payload.userErrors : [];
    return errors.length === 0 && !!asRecord(payload?.customer)?.id;
  } catch {
    return false;
  }
}

/**
 * Returns a Shopify activation URL when the Classic account is not yet enabled.
 * ENABLED customers already have a password and can use native login.
 */
async function shopUsesClassicCustomerAccounts(
  admin: ClassicActivationAdmin,
  shop: string | undefined,
): Promise<boolean> {
  const shopDomain = (shop || "").trim();
  if (!shopDomain) return false;
  const version = await resolveStorefrontCustomerAccountsVersion(admin, shopDomain);
  return isClassicCustomerAccounts(version);
}

/** Activation links may be issued only after the registration is approved. */
export function canIssueClassicActivation(status: string | null | undefined): boolean {
  return String(status || "").trim().toLowerCase() === "approved";
}

export async function resolveClassicCustomerActivation(
  admin: ClassicActivationAdmin,
  customerGid: string,
  opts?: {
    shop?: string;
    sendInviteIfActivationUnavailable?: boolean;
    registrationStatus?: string | null;
  },
): Promise<ClassicActivationResult> {
  if (!canIssueClassicActivation(opts?.registrationStatus)) {
    return { activationUrl: null, state: null, inviteSent: false };
  }
  if (!(await shopUsesClassicCustomerAccounts(admin, opts?.shop))) {
    return { activationUrl: null, state: null, inviteSent: false };
  }
  const state = await readShopifyCustomerAccountState(admin, customerGid);
  if (state === "ENABLED") {
    return { activationUrl: null, state, inviteSent: false };
  }
  const activationUrl = await generateClassicAccountActivationUrl(admin, customerGid);
  if (activationUrl) {
    return { activationUrl, state, inviteSent: false };
  }
  if (opts?.sendInviteIfActivationUnavailable) {
    const inviteSent = await sendClassicAccountInviteEmail(admin, customerGid);
    return { activationUrl: null, state, inviteSent };
  }
  return { activationUrl: null, state, inviteSent: false };
}

/**
 * When the merchant approval email did not send, Shopify's invite is the
 * supported Classic activation path. Do not generate a new activation URL here:
 * a later URL invalidates any unused link already issued.
 */
export async function inviteClassicCustomerIfNotEnabled(
  admin: ClassicActivationAdmin,
  shop: string,
  customerGid: string,
  opts?: { registrationStatus?: string | null },
): Promise<boolean> {
  if (!canIssueClassicActivation(opts?.registrationStatus)) return false;
  if (!(await shopUsesClassicCustomerAccounts(admin, shop))) return false;
  const state = await readShopifyCustomerAccountState(admin, customerGid);
  if (state === "ENABLED") return false;
  return sendClassicAccountInviteEmail(admin, customerGid);
}
