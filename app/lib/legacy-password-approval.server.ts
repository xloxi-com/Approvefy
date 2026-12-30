/**
 * Approves a newly created Classic customer with the original registration password.
 * Uses customerGenerateAccountActivationUrl + customerActivateByUrl.
 * Does not send activation emails or write passwords through deprecated REST.
 * Never overwrites an existing enabled customer's password.
 */

import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  generateClassicAccountActivationUrl,
  readShopifyCustomerAccountState,
  type ClassicActivationAdmin,
} from "./classic-account-activation.server";
import { isLegacyPasswordWorkflowEnabledForShop } from "./legacy-password-workflow";
import { decryptRegistrationPassword } from "./registration-password-crypto.server";
import {
  activateClassicCustomerByUrl,
  resolveStorefrontAccessToken,
} from "./storefront-customer-activation.server";
import { resolveStorefrontCustomerAccountsVersion } from "./shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "./storefront-auth";
import { readWorkflowMeta, writeWorkflowMeta } from "./b2b-approval-state";
import { purgeExpiredRegistrationPasswords } from "./registration-password-persist.server";

const CLAIM_PREFIX = "claim:regpwd:v3:";

export type LegacyPasswordApprovalResult = {
  activated: boolean;
  usedPasswordWorkflow: boolean;
  activationUrl: null;
};

async function clearStoredPassword(shop: string, registrationId: string): Promise<void> {
  await prisma.registration.updateMany({
    where: { id: registrationId, shop },
    data: { passwordHash: null },
  });
}

function normalizeCustomerGid(value: string | null | undefined): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("gid://shopify/Customer/")) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/Customer/${raw}`;
  return raw;
}

export async function markCreatedCustomerForPasswordActivation(
  shop: string,
  registrationId: string,
  customerGid: string,
): Promise<void> {
  const shopDomain = String(shop || "")
    .trim()
    .toLowerCase();
  const id = String(registrationId || "").trim();
  const gid = normalizeCustomerGid(customerGid);
  if (!shopDomain || !id || !gid) return;
  const row = await prisma.registration.findFirst({
    where: { id, shop: shopDomain },
    select: { customData: true },
  });
  const customData =
    row?.customData && typeof row.customData === "object" && !Array.isArray(row.customData)
      ? { ...(row.customData as Record<string, unknown>) }
      : {};
  writeWorkflowMeta(customData, { legacyPasswordCreatedCustomerId: gid });
  await prisma.registration.updateMany({
    where: { id, shop: shopDomain, status: "pending" },
    data: { customerId: gid, customData: customData as Prisma.InputJsonValue },
  });
}

export async function registrationCreatedCustomerForPasswordActivation(
  shop: string,
  registrationId: string,
  customerGid: string,
): Promise<boolean> {
  const shopDomain = String(shop || "")
    .trim()
    .toLowerCase();
  const id = String(registrationId || "").trim();
  const gid = normalizeCustomerGid(customerGid);
  if (!shopDomain || !id || !gid) return false;
  const row = await prisma.registration.findFirst({
    where: { id, shop: shopDomain },
    select: { customData: true, passwordHash: true, status: true },
  });
  if (!row?.passwordHash || row.status !== "pending") return false;
  return normalizeCustomerGid(readWorkflowMeta(row.customData).legacyPasswordCreatedCustomerId) === gid;
}

export async function activateNewClassicCustomerWithStoredPassword(opts: {
  admin: ClassicActivationAdmin;
  shop: string;
  registrationId: string;
  customerGid: string;
  createdNewCustomer: boolean;
}): Promise<LegacyPasswordApprovalResult> {
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase();
  const registrationId = String(opts.registrationId || "").trim();
  const customerGid = String(opts.customerGid || "").trim();
  const idle: LegacyPasswordApprovalResult = {
    activated: false,
    usedPasswordWorkflow: false,
    activationUrl: null,
  };
  if (!shop || !registrationId || !customerGid) return idle;
  if (!isLegacyPasswordWorkflowEnabledForShop(shop)) return idle;

  await purgeExpiredRegistrationPasswords(shop);

  const version = await resolveStorefrontCustomerAccountsVersion(opts.admin, shop);
  if (!isClassicCustomerAccounts(version)) {
    await clearStoredPassword(shop, registrationId);
    return idle;
  }

  const row = await prisma.registration.findFirst({
    where: { id: registrationId, shop },
    select: { passwordHash: true, status: true, customData: true },
  });
  if (!row?.passwordHash) return idle;

  const createdByThisRegistration =
    opts.createdNewCustomer ||
    normalizeCustomerGid(readWorkflowMeta(row.customData).legacyPasswordCreatedCustomerId) ===
      normalizeCustomerGid(customerGid);
  if (!createdByThisRegistration) {
    await clearStoredPassword(shop, registrationId);
    return { activated: false, usedPasswordWorkflow: true, activationUrl: null };
  }

  const storedHash = String(row.passwordHash);
  const originalHash = storedHash.startsWith(CLAIM_PREFIX)
    ? storedHash.slice(CLAIM_PREFIX.length)
    : storedHash;
  if (!originalHash) {
    await clearStoredPassword(shop, registrationId);
    throw new Error("Stored registration password is missing, expired, or invalid.");
  }
  if (storedHash.startsWith(CLAIM_PREFIX)) {
    const claimedState = await readShopifyCustomerAccountState(opts.admin, customerGid);
    if (claimedState === "ENABLED") {
      await clearStoredPassword(shop, registrationId);
      return { activated: true, usedPasswordWorkflow: true, activationUrl: null };
    }
  }

  const claim = `${CLAIM_PREFIX}${originalHash}`;
  const claimed = await prisma.registration.updateMany({
    where: { id: registrationId, shop, passwordHash: storedHash },
    data: { passwordHash: claim },
  });
  if (claimed.count < 1) {
    throw new Error("Classic password activation is already in progress.");
  }

  const decrypted = decryptRegistrationPassword(originalHash, {
    shop,
    registrationId,
  });
  if (!decrypted) {
    await clearStoredPassword(shop, registrationId);
    throw new Error("Stored registration password is missing, expired, or invalid.");
  }

  try {
    const state = await readShopifyCustomerAccountState(opts.admin, customerGid);
    if (state === "ENABLED") {
      await clearStoredPassword(shop, registrationId);
      return { activated: true, usedPasswordWorkflow: true, activationUrl: null };
    }
    if (state && state !== "DISABLED" && state !== "INVITED") {
      throw new Error("Classic customer account is not eligible for password activation.");
    }
    const activationUrl = await generateClassicAccountActivationUrl(opts.admin, customerGid);
    if (!activationUrl) {
      throw new Error("Could not generate a Classic account activation URL.");
    }

    const storefrontToken = await resolveStorefrontAccessToken(opts.admin, shop);
    if (!storefrontToken) {
      throw new Error("Storefront customer activation permission is unavailable.");
    }

    const activated = await activateClassicCustomerByUrl({
      shop,
      storefrontAccessToken: storefrontToken,
      activationUrl,
      password: decrypted.password,
    });
    if (!activated.ok) {
      throw new Error(activated.error);
    }

    await clearStoredPassword(shop, registrationId);
    return { activated: true, usedPasswordWorkflow: true, activationUrl: null };
  } catch (err) {
    await prisma.registration.updateMany({
      where: { id: registrationId, shop, passwordHash: claim },
      data: { passwordHash: originalHash },
    });
    throw err instanceof Error ? err : new Error("Classic password activation failed.");
  }
}

export async function deleteStoredRegistrationPassword(
  shop: string,
  registrationId: string,
): Promise<void> {
  const shopDomain = String(shop || "")
    .trim()
    .toLowerCase();
  const id = String(registrationId || "").trim();
  if (!shopDomain || !id) return;
  await clearStoredPassword(shopDomain, id);
}
