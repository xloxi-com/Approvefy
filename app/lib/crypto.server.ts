/**
 * Authenticated encryption utilities for Approvefy sensitive server-side secrets
 * (e.g., merchant SMTP passwords and legacy registration password handoff).
 *
 * Security invariants:
 * - Dedicated server-side key (`APPROVEFY_ENCRYPTION_KEY`), falling back ONLY to an
 *   explicitly configured `SHOPIFY_API_SECRET` (NEVER a hardcoded fallback string).
 * - Fails closed when required key material is missing or too short (< 16 chars).
 * - New writes ALWAYS use versioned authenticated AES-256-GCM (`enc:v2:<iv>:<tag>:<ct>`)
 *   with random 12-byte nonces and domain-separated scrypt keys.
 * - Backward-compatible decryption of existing legacy `enc:<iv>:<ct>` (AES-256-CBC)
 *   records without requiring automatic bulk re-encryption of production rows.
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

export type EncryptionPurpose = "smtp" | "registration-pwd" | "gdpr-dsar";

const V2_PREFIX = "enc:v2:";
const LEGACY_PREFIX = "enc:";
const MIN_SECRET_LENGTH = 16;

const PURPOSE_CONFIG: Record<
  EncryptionPurpose,
  { v2Salt: string; legacySalt: string; aad: string }
> = {
  smtp: {
    v2Salt: "approvefy-v2-smtp-gcm-salt",
    legacySalt: "b2b-smtp-salt",
    aad: "approvefy:v2:smtp",
  },
  "registration-pwd": {
    v2Salt: "approvefy-v2-regpwd-gcm-salt",
    legacySalt: "b2b-pwd-salt",
    aad: "approvefy:v2:registration-pwd",
  },
  "gdpr-dsar": {
    v2Salt: "approvefy-v2-gdpr-dsar-gcm-salt",
    legacySalt: "approvefy-v2-gdpr-dsar-legacy-unused",
    aad: "approvefy:v2:gdpr-dsar",
  },
};

const keyCache = new Map<string, Buffer>();

function getPrimarySecret(env: NodeJS.ProcessEnv = process.env): string {
  const dedicated = (env.APPROVEFY_ENCRYPTION_KEY || "").trim();
  if (dedicated) {
    if (dedicated.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `APPROVEFY_ENCRYPTION_KEY must be at least ${MIN_SECRET_LENGTH} characters.`
      );
    }
    return dedicated;
  }
  const shopifySecret = (env.SHOPIFY_API_SECRET || "").trim();
  if (shopifySecret && shopifySecret.length >= MIN_SECRET_LENGTH) {
    return shopifySecret;
  }
  throw new Error(
    "Missing encryption key: configure APPROVEFY_ENCRYPTION_KEY (or SHOPIFY_API_SECRET >= 16 chars). Hardcoded fallback keys are disabled."
  );
}

function getLegacySecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const shopifySecret = (env.SHOPIFY_API_SECRET || "").trim();
  if (shopifySecret && shopifySecret.length >= MIN_SECRET_LENGTH) {
    return shopifySecret;
  }
  const dedicated = (env.APPROVEFY_ENCRYPTION_KEY || "").trim();
  if (dedicated && dedicated.length >= MIN_SECRET_LENGTH) {
    return dedicated;
  }
  return null;
}

function deriveKey(secret: string, salt: string): Buffer {
  const cacheKey = `${salt}\0${secret}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const derived = scryptSync(secret, salt, 32);
  if (keyCache.size > 16) keyCache.clear();
  keyCache.set(cacheKey, derived);
  return derived;
}

/**
 * Encrypts a UTF-8 secret string using versioned authenticated AES-256-GCM.
 * Format: `enc:v2:<24-hex-iv>:<32-hex-authTag>:<hex-ciphertext>`
 */
export function encryptSecretV2(
  plain: string,
  purpose: EncryptionPurpose,
  env: NodeJS.ProcessEnv = process.env
): string {
  const cfg = PURPOSE_CONFIG[purpose];
  const secret = getPrimarySecret(env);
  const key = deriveKey(secret, cfg.v2Salt);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(cfg.aad, "utf8"));
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${V2_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts versioned AES-256-GCM (`enc:v2:...`) OR legacy AES-256-CBC (`enc:...`) ciphertext.
 * Returns `null` on missing key, malformed input, wrong purpose, or GCM tamper detection.
 */
export function decryptSecretCompat(
  stored: string | null | undefined,
  purpose: EncryptionPurpose,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (!stored || typeof stored !== "string") return null;
  const cfg = PURPOSE_CONFIG[purpose];

  if (stored.startsWith(V2_PREFIX)) {
    const rest = stored.slice(V2_PREFIX.length);
    const parts = rest.split(":");
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, ctHex] = parts;
    if (
      !/^[a-f0-9]{24}$/i.test(ivHex) ||
      !/^[a-f0-9]{32}$/i.test(tagHex) ||
      (ctHex.length > 0 && !/^[a-f0-9]+$/i.test(ctHex)) ||
      ctHex.length % 2 !== 0
    ) {
      return null;
    }
    const candidateSecrets: string[] = [];
    try {
      candidateSecrets.push(getPrimarySecret(env));
    } catch {
      return null;
    }
    const fallbackSecret = getLegacySecret(env);
    if (fallbackSecret && !candidateSecrets.includes(fallbackSecret)) {
      candidateSecrets.push(fallbackSecret);
    }
    for (const secret of candidateSecrets) {
      try {
        const key = deriveKey(secret, cfg.v2Salt);
        const decipher = createDecipheriv(
          "aes-256-gcm",
          key,
          Buffer.from(ivHex, "hex")
        );
        decipher.setAAD(Buffer.from(cfg.aad, "utf8"));
        decipher.setAuthTag(Buffer.from(tagHex, "hex"));
        const decrypted = Buffer.concat([
          decipher.update(Buffer.from(ctHex, "hex")),
          decipher.final(),
        ]);
        return decrypted.toString("utf8");
      } catch {
        // Try next configured key (supports zero-downtime rotation from SHOPIFY_API_SECRET -> APPROVEFY_ENCRYPTION_KEY)
      }
    }
    return null;
  }

  // Backward-compatible legacy AES-256-CBC (`enc:<ivHex>:<ctHex>`) — requires real configured key.
  if (stored.startsWith(LEGACY_PREFIX)) {
    const parts = stored.split(":");
    if (parts.length !== 3) return null;
    const [, ivHex, ctHex] = parts;
    if (
      !/^[a-f0-9]{32}$/i.test(ivHex) ||
      !/^[a-f0-9]+$/i.test(ctHex) ||
      ctHex.length % 2 !== 0
    ) {
      return null;
    }
    const legacySecret = getLegacySecret(env);
    if (!legacySecret) return null;
    try {
      const key = deriveKey(legacySecret, cfg.legacySalt);
      const decipher = createDecipheriv(
        "aes-256-cbc",
        key,
        Buffer.from(ivHex, "hex")
      );
      let decrypted = decipher.update(ctHex, "hex", "utf8");
      decrypted += decipher.final("utf8");
      return decrypted;
    } catch {
      return null;
    }
  }

  return null;
}

export function clearEncryptionKeyCacheForTesting(): void {
  keyCache.clear();
}
