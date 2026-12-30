/**
 * Persist or expire the encrypted Classic registration password.
 * Only touches ciphertext written by this workflow; historical values stay untouched.
 * Never logs plaintext or ciphertext.
 */

import prisma from "../db.server";
import {
  isLegacyPasswordWorkflowEnabledForShop,
  isRegistrationPasswordShapeValid,
  REGISTRATION_PASSWORD_CIPHER_PREFIX,
  REGISTRATION_PASSWORD_CLAIM_PREFIX,
  REGISTRATION_PASSWORD_EXPIRED_MARKER,
  REGISTRATION_PASSWORD_LENGTH_ERROR,
  REGISTRATION_PASSWORD_STORE_ERROR,
  REGISTRATION_PASSWORD_TTL_MS,
  storedRegistrationPasswordWhere,
} from "./legacy-password-workflow";
import { encryptRegistrationPassword } from "./registration-password-crypto.server";

type PasswordDb = {
  registration: {
    updateMany: (args: {
      where: { id: string; shop: string; status: string; passwordHash: null };
      data: { passwordHash: string };
    }) => Promise<{ count: number }>;
  };
};

/**
 * Destroys expired ciphertext. Pending registrations keep a marker without any
 * secret so the next approval tells the merchant the password expired.
 */
export async function purgeExpiredRegistrationPasswords(shop?: string): Promise<void> {
  const cutoff = new Date(Date.now() - REGISTRATION_PASSWORD_TTL_MS);
  const shopDomain = String(shop || "")
    .trim()
    .toLowerCase();
  if (!shopDomain) return;
  await prisma.registration.updateMany({
    where: {
      shop: shopDomain,
      status: "pending",
      createdAt: { lt: cutoff },
      OR: [
        { passwordHash: { startsWith: REGISTRATION_PASSWORD_CIPHER_PREFIX } },
        { passwordHash: { startsWith: REGISTRATION_PASSWORD_CLAIM_PREFIX } },
      ],
    },
    data: { passwordHash: REGISTRATION_PASSWORD_EXPIRED_MARKER },
  });
  await prisma.registration.updateMany({
    where: {
      shop: shopDomain,
      status: { not: "pending" },
      createdAt: { lt: cutoff },
      ...storedRegistrationPasswordWhere(),
    },
    data: { passwordHash: null },
  });
}

export async function persistEncryptedRegistrationPassword(opts: {
  shop: string;
  registrationId: string;
  password: string;
  collect: boolean;
  db?: PasswordDb;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase();
  const registrationId = String(opts.registrationId || "").trim();
  if (!opts.password) return { ok: true };
  if (!shop || !registrationId) {
    return { ok: false, error: REGISTRATION_PASSWORD_STORE_ERROR };
  }
  if (!opts.collect || !isLegacyPasswordWorkflowEnabledForShop(shop)) {
    return { ok: false, error: REGISTRATION_PASSWORD_STORE_ERROR };
  }
  if (!isRegistrationPasswordShapeValid(opts.password)) {
    return { ok: false, error: REGISTRATION_PASSWORD_LENGTH_ERROR };
  }
  try {
    const passwordHash = encryptRegistrationPassword(opts.password, {
      shop,
      registrationId,
    });
    const db = (opts.db ?? prisma) as unknown as PasswordDb;
    const written = await db.registration.updateMany({
      where: { id: registrationId, shop, status: "pending", passwordHash: null },
      data: { passwordHash },
    });
    if (written.count < 1) {
      return { ok: false, error: REGISTRATION_PASSWORD_STORE_ERROR };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: REGISTRATION_PASSWORD_STORE_ERROR };
  }
}
