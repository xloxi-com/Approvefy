/**
 * Persist or clear the encrypted Classic registration password.
 * Never logs plaintext or ciphertext.
 */

import prisma from "../db.server";
import {
  isLegacyPasswordWorkflowEnabledForShop,
  isRegistrationPasswordShapeValid,
  REGISTRATION_PASSWORD_TTL_MS,
} from "./legacy-password-workflow";
import { encryptRegistrationPassword } from "./registration-password-crypto.server";

export async function purgeExpiredRegistrationPasswords(shop?: string): Promise<void> {
  const cutoff = new Date(Date.now() - REGISTRATION_PASSWORD_TTL_MS);
  const shopDomain = String(shop || "")
    .trim()
    .toLowerCase();
  await prisma.registration.updateMany({
    where: {
      ...(shopDomain ? { shop: shopDomain } : {}),
      passwordHash: { not: null },
      createdAt: { lt: cutoff },
    },
    data: { passwordHash: null },
  });
}

export async function persistEncryptedRegistrationPassword(opts: {
  shop: string;
  registrationId: string;
  password: string;
  collect: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const shop = String(opts.shop || "")
    .trim()
    .toLowerCase();
  const registrationId = String(opts.registrationId || "").trim();
  if (!shop || !registrationId) {
    return { ok: false, error: "Registration password could not be stored." };
  }
  await purgeExpiredRegistrationPasswords(shop);
  if (!opts.collect || !isLegacyPasswordWorkflowEnabledForShop(shop)) {
    await prisma.registration.updateMany({
      where: { id: registrationId, shop },
      data: { passwordHash: null },
    });
    return { ok: true };
  }
  if (!isRegistrationPasswordShapeValid(opts.password)) {
    return { ok: false, error: "Enter a password between 5 and 40 characters." };
  }
  try {
    const passwordHash = encryptRegistrationPassword(opts.password, {
      shop,
      registrationId,
    });
    const written = await prisma.registration.updateMany({
      where: { id: registrationId, shop, status: "pending" },
      data: { passwordHash },
    });
    if (written.count < 1) {
      return { ok: false, error: "Registration password could not be stored." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Registration password could not be stored." };
  }
}
