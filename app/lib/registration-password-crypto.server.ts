/**
 * Dedicated AES-256-GCM storage for Classic registration passwords.
 * Uses APPROVEFY_REGISTRATION_PASSWORD_KEY only. Never falls back to
 * APPROVEFY_ENCRYPTION_KEY or SHOPIFY_API_SECRET.
 * Ciphertext is bound to shop + registration id. Never log plaintext.
 */

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import {
  REGISTRATION_PASSWORD_KEY_ENV,
  REGISTRATION_PASSWORD_TTL_MS,
} from "./legacy-password-workflow";

const PREFIX = "enc:regpwd:v3:";
const SALT = "approvefy-v3-registration-pwd-gcm-salt";
const MIN_KEY_LENGTH = 32;

export type RegistrationPasswordBinding = {
  shop: string;
  registrationId: string;
};

type PasswordEnvelope = {
  v: 1;
  exp: number;
  p: string;
};

const keyCache = new Map<string, Buffer>();

function normalizeShop(shop: string): string {
  return String(shop || "")
    .trim()
    .toLowerCase();
}

function requireDedicatedKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = (env[REGISTRATION_PASSWORD_KEY_ENV] || "").trim();
  if (key.length < MIN_KEY_LENGTH) {
    throw new Error("Missing dedicated registration password encryption key.");
  }
  return key;
}

function deriveKey(secret: string): Buffer {
  const cached = keyCache.get(secret);
  if (cached) return cached;
  const derived = scryptSync(secret, SALT, 32);
  if (keyCache.size > 8) keyCache.clear();
  keyCache.set(secret, derived);
  return derived;
}

function aadFor(binding: RegistrationPasswordBinding): Buffer {
  const shop = normalizeShop(binding.shop);
  const registrationId = String(binding.registrationId || "").trim();
  if (!shop || !registrationId) {
    throw new Error("Registration password binding requires shop and registration id.");
  }
  return Buffer.from(`approvefy:v3:registration-pwd:${shop}:${registrationId}`, "utf8");
}

export function encryptRegistrationPassword(
  password: string,
  binding: RegistrationPasswordBinding,
  opts?: { now?: number; ttlMs?: number; env?: NodeJS.ProcessEnv },
): string {
  const plain = String(password || "");
  if (!plain) throw new Error("Registration password is required.");
  const now = opts?.now ?? Date.now();
  const ttlMs = opts?.ttlMs ?? REGISTRATION_PASSWORD_TTL_MS;
  const envelope: PasswordEnvelope = { v: 1, exp: now + ttlMs, p: plain };
  const key = deriveKey(requireDedicatedKey(opts?.env));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aadFor(binding));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(envelope), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptRegistrationPassword(
  stored: string | null | undefined,
  binding: RegistrationPasswordBinding,
  opts?: { now?: number; env?: NodeJS.ProcessEnv },
): { password: string; expiresAt: number } | null {
  if (!stored || typeof stored !== "string" || !stored.startsWith(PREFIX)) return null;
  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, ctHex] = parts;
  if (
    !/^[a-f0-9]{24}$/i.test(ivHex) ||
    !/^[a-f0-9]{32}$/i.test(tagHex) ||
    !/^[a-f0-9]+$/i.test(ctHex) ||
    ctHex.length % 2 !== 0
  ) {
    return null;
  }
  try {
    const key = deriveKey(requireDedicatedKey(opts?.env));
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAAD(aadFor(binding));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ctHex, "hex")),
      decipher.final(),
    ]).toString("utf8");
    const envelope = JSON.parse(decrypted) as PasswordEnvelope;
    if (envelope?.v !== 1 || typeof envelope.p !== "string" || typeof envelope.exp !== "number") {
      return null;
    }
    const now = opts?.now ?? Date.now();
    if (now >= envelope.exp) return null;
    return { password: envelope.p, expiresAt: envelope.exp };
  } catch {
    return null;
  }
}

export function isRegistrationPasswordCiphertext(stored: string | null | undefined): boolean {
  return typeof stored === "string" && stored.startsWith(PREFIX);
}

export function clearRegistrationPasswordKeyCacheForTesting(): void {
  keyCache.clear();
}
