/**
 * Approves a newly created Classic customer with the original registration password.
 * Uses customerGenerateAccountActivationUrl + customerActivateByUrl.
 * Does not send activation emails or write passwords through deprecated REST.
 * Never overwrites an existing enabled customer's password.
 * Never silently discards a stored password: approval stops with an explanation.
 */

import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  generateClassicAccountActivationUrl,
  readShopifyCustomerAccountState,
  type ClassicActivationAdmin,
} from "./classic-account-activation.server";
import {
  isLegacyPasswordWorkflowEnabledForShop,
  isStoredRegistrationPassword,
  REGISTRATION_PASSWORD_CLAIM_PREFIX,
  REGISTRATION_PASSWORD_EXPIRED_MARKER,
  storedRegistrationPasswordWhere,
} from "./legacy-password-workflow";
import { resolveRegistrationPasswordEligibility } from "./legacy-password-permission.server";
import { decryptRegistrationPassword } from "./registration-password-crypto.server";
import {
  activateClassicCustomerByUrl,
  resolveStorefrontAccessToken,
} from "./storefront-customer-activation.server";
import { resolveStorefrontCustomerAccountsVersion } from "./shopify-customer-accounts.server";
import { isClassicCustomerAccounts } from "./storefront-auth";
import { readWorkflowMeta, writeWorkflowMeta } from "./b2b-approval-state";
import { purgeExpiredRegistrationPasswords } from "./registration-password-persist.server";

const CLAIM_PREFIX = REGISTRATION_PASSWORD_CLAIM_PREFIX;

export const LEGACY_PASSWORD_APPROVAL_ERRORS = {
  workflowDisabled:
    "This applicant chose a password, but password activation is currently turned off. The password was kept. Try again once password activation is available.",
  permissionMissing:
    "This applicant chose a password, but Approvefy needs the updated Shopify permission to set it. Reopen Approvefy and approve the permission request, then approve again.",
  unavailable:
    "Shopify could not confirm this customer's account status. The password was kept. Try approving again shortly.",
  expired:
    "Stored registration password is missing, expired, or invalid. It was removed. Approve again to let the customer set a password through Shopify.",
  notClassic:
    "This store no longer uses Classic customer accounts, so the applicant's password was removed. Approve again to continue without it.",
  existingCustomer:
    "A Shopify customer with this email already exists, so the applicant's password was not applied and was removed. Approve again to link the existing customer.",
  alreadyEnabled:
    "This customer already activated their Shopify account, so the applicant's password was not applied and was removed. Approve again to continue.",
} as const;

export class LegacyPasswordApprovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyPasswordApprovalError";
  }
}

export type LegacyPasswordApprovalResult = {
  activated: boolean;
  usedPasswordWorkflow: boolean;
  activationUrl: null;
};

async function clearStoredPassword(shop: string, registrationId: string): Promise<void> {
  await prisma.registration.updateMany({
    where: { id: registrationId, shop, ...storedRegistrationPasswordWhere() },
    data: { passwordHash: null },
  });
}

/** Removes an unusable password and stops this attempt so the merchant sees why. */
async function discardAndNotify(
  shop: string,
  registrationId: string,
  message: string,
): Promise<never> {
  await clearStoredPassword(shop, registrationId);
  throw new LegacyPasswordApprovalError(message);
}

function normalizeCustomerGid(value: string | null | undefined): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("gid://shopify/Customer/")) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/Customer/${raw}`;
  return raw;
}

function normalizeShop(shop: string | null | undefined): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

export async function markCreatedCustomerForPasswordActivation(
  shop: string,
  registrationId: string,
  customerGid: string,
): Promise<void> {
  const shopDomain = normalizeShop(shop);
  const id = String(registrationId || "").trim();
  const gid = normalizeCustomerGid(customerGid);
  if (!shopDomain || !id || !gid) return;
  const row = await prisma.registration.findFirst({
    where: { id, shop: shopDomain },
    select: { customData: true, passwordHash: true },
  });
  if (!isStoredRegistrationPassword(row?.passwordHash)) return;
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
  const shopDomain = normalizeShop(shop);
  const id = String(registrationId || "").trim();
  const gid = normalizeCustomerGid(customerGid);
  if (!shopDomain || !id || !gid) return false;
  const row = await prisma.registration.findFirst({
    where: { id, shop: shopDomain },
    select: { customData: true, passwordHash: true, status: true },
  });
  if (!isStoredRegistrationPassword(row?.passwordHash) || row?.status !== "pending") return false;
  return normalizeCustomerGid(readWorkflowMeta(row.customData).legacyPasswordCreatedCustomerId) === gid;
}

/** Confirms the stored password can still be applied. Throws when it cannot. */
async function assertStoredPasswordUsable(
  admin: ClassicActivationAdmin,
  shop: string,
  registrationId: string,
  stored: string,
): Promise<{ password: string; originalHash: string }> {
  if (!isLegacyPasswordWorkflowEnabledForShop(shop)) {
    throw new LegacyPasswordApprovalError(LEGACY_PASSWORD_APPROVAL_ERRORS.workflowDisabled);
  }
  if (stored === REGISTRATION_PASSWORD_EXPIRED_MARKER) {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.expired);
  }

  const version = await resolveStorefrontCustomerAccountsVersion(admin, shop);
  if (!version || version === "unknown") {
    throw new LegacyPasswordApprovalError(LEGACY_PASSWORD_APPROVAL_ERRORS.unavailable);
  }
  if (!isClassicCustomerAccounts(version)) {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.notClassic);
  }
  const eligibility = await resolveRegistrationPasswordEligibility(admin, shop, version);
  if (eligibility === "not_classic") {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.notClassic);
  }
  if (eligibility === "permission_missing") {
    throw new LegacyPasswordApprovalError(LEGACY_PASSWORD_APPROVAL_ERRORS.permissionMissing);
  }
  if (eligibility !== "eligible") {
    throw new LegacyPasswordApprovalError(LEGACY_PASSWORD_APPROVAL_ERRORS.unavailable);
  }

  const originalHash = stored.startsWith(CLAIM_PREFIX) ? stored.slice(CLAIM_PREFIX.length) : stored;
  const decrypted = originalHash
    ? decryptRegistrationPassword(originalHash, { shop, registrationId })
    : null;
  if (!decrypted) {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.expired);
  }
  return { password: decrypted.password, originalHash };
}

/** Runs before a Shopify customer is created, so a blocked approval leaves nothing behind. */
export async function assertStoredRegistrationPasswordUsable(
  admin: ClassicActivationAdmin,
  shop: string,
  registrationId: string,
): Promise<void> {
  const shopDomain = normalizeShop(shop);
  const id = String(registrationId || "").trim();
  if (!shopDomain || !id) return;
  await purgeExpiredRegistrationPasswords(shopDomain).catch(() => {});
  const row = await prisma.registration.findFirst({
    where: { id, shop: shopDomain },
    select: { passwordHash: true },
  });
  const stored = row?.passwordHash;
  if (!isStoredRegistrationPassword(stored) || stored.startsWith(CLAIM_PREFIX)) return;
  await assertStoredPasswordUsable(admin, shopDomain, id, stored);
}

export async function activateNewClassicCustomerWithStoredPassword(opts: {
  admin: ClassicActivationAdmin;
  shop: string;
  registrationId: string;
  customerGid: string;
  createdNewCustomer: boolean;
}): Promise<LegacyPasswordApprovalResult> {
  const shop = normalizeShop(opts.shop);
  const registrationId = String(opts.registrationId || "").trim();
  const customerGid = String(opts.customerGid || "").trim();
  const idle: LegacyPasswordApprovalResult = {
    activated: false,
    usedPasswordWorkflow: false,
    activationUrl: null,
  };
  const done: LegacyPasswordApprovalResult = {
    activated: true,
    usedPasswordWorkflow: true,
    activationUrl: null,
  };
  if (!shop || !registrationId || !customerGid) return idle;

  const row = await prisma.registration.findFirst({
    where: { id: registrationId, shop },
    select: { passwordHash: true, status: true, customData: true },
  });
  if (!row || !isStoredRegistrationPassword(row.passwordHash)) return idle;
  const storedHash = String(row.passwordHash);
  await purgeExpiredRegistrationPasswords(shop).catch(() => {});

  const createdByThisRegistration =
    opts.createdNewCustomer ||
    normalizeCustomerGid(readWorkflowMeta(row.customData).legacyPasswordCreatedCustomerId) ===
      normalizeCustomerGid(customerGid);
  if (!createdByThisRegistration) {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.existingCustomer);
  }

  if (storedHash.startsWith(CLAIM_PREFIX)) {
    // A previous attempt may have activated the account before it was interrupted.
    const claimedState = await readShopifyCustomerAccountState(opts.admin, customerGid);
    if (claimedState === "ENABLED") {
      await clearStoredPassword(shop, registrationId);
      return done;
    }
  }

  const { password, originalHash } = await assertStoredPasswordUsable(
    opts.admin,
    shop,
    registrationId,
    storedHash,
  );

  const claim = `${CLAIM_PREFIX}${originalHash}`;
  const claimed = await prisma.registration.updateMany({
    where: { id: registrationId, shop, passwordHash: storedHash },
    data: { passwordHash: claim },
  });
  if (claimed.count < 1) {
    throw new LegacyPasswordApprovalError("Classic password activation is already in progress.");
  }

  let activationAttempted = false;
  let enabledElsewhere = false;
  try {
    const state = await readShopifyCustomerAccountState(opts.admin, customerGid);
    if (!state) {
      throw new LegacyPasswordApprovalError(LEGACY_PASSWORD_APPROVAL_ERRORS.unavailable);
    }
    if (state === "ENABLED") {
      if (storedHash.startsWith(CLAIM_PREFIX)) {
        await clearStoredPassword(shop, registrationId);
        return done;
      }
      enabledElsewhere = true;
    } else {
      if (state !== "DISABLED" && state !== "INVITED") {
        throw new LegacyPasswordApprovalError(
          "Classic customer account is not eligible for password activation.",
        );
      }
      const storefrontToken = await resolveStorefrontAccessToken(opts.admin, shop);
      if (!storefrontToken) {
        throw new LegacyPasswordApprovalError(
          "Storefront customer activation permission is unavailable.",
        );
      }
      const activationUrl = await generateClassicAccountActivationUrl(opts.admin, customerGid);
      if (!activationUrl) {
        throw new LegacyPasswordApprovalError("Could not generate a Classic account activation URL.");
      }

      activationAttempted = true;
      const activated = await activateClassicCustomerByUrl({
        shop,
        storefrontAccessToken: storefrontToken,
        activationUrl,
        password,
      });
      if (!activated.ok) {
        if (activated.rejected) activationAttempted = false;
        else if ((await readShopifyCustomerAccountState(opts.admin, customerGid)) === "ENABLED") {
          await clearStoredPassword(shop, registrationId);
          return done;
        }
        throw new LegacyPasswordApprovalError(activated.error);
      }

      await clearStoredPassword(shop, registrationId);
      return done;
    }
  } catch (err) {
    // Keep the claim after an ambiguous outcome so a retry can recognize our activation.
    if (!activationAttempted) {
      await prisma.registration.updateMany({
        where: { id: registrationId, shop, passwordHash: claim },
        data: { passwordHash: originalHash },
      });
    }
    throw err instanceof LegacyPasswordApprovalError
      ? err
      : new LegacyPasswordApprovalError("Classic password activation failed.");
  }

  if (enabledElsewhere) {
    return discardAndNotify(shop, registrationId, LEGACY_PASSWORD_APPROVAL_ERRORS.alreadyEnabled);
  }
  return idle;
}

export async function deleteStoredRegistrationPassword(
  shop: string,
  registrationId: string,
): Promise<void> {
  const shopDomain = normalizeShop(shop);
  const id = String(registrationId || "").trim();
  if (!shopDomain || !id) return;
  await clearStoredPassword(shopDomain, id);
}
