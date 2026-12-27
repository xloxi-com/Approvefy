#!/usr/bin/env node
"use strict";

/**
 * Vercel rollback helper: re-encrypts `SmtpSettings.passwordEncrypted` rows written by the
 * Worker (`enc:v2:` AES-256-GCM) into the legacy `enc:<iv>:<ct>` AES-256-CBC format that the
 * pre-V2 Vercel release decrypts with `scrypt(SHOPIFY_API_SECRET, "b2b-smtp-salt")`.
 *
 * Run only during an owner-authorized rollback to the pre-V2 Vercel release.
 * Default mode is a read-only dry run. Never prints secrets or plaintext.
 *
 *   node scripts/db-rollback/smtp-v2-to-legacy.cjs
 *   APPROVEFY_ALLOW_SMTP_ROLLBACK_REENCRYPT=1 node scripts/db-rollback/smtp-v2-to-legacy.cjs --execute --confirm-vercel-rollback
 *
 * Reads DIRECT_URL, APPROVEFY_ENCRYPTION_KEY and SHOPIFY_API_SECRET from the environment.
 */

const crypto = require("node:crypto");

const V2_PREFIX = "enc:v2:";
const V2_SALT = "approvefy-v2-smtp-gcm-salt";
const V2_AAD = "approvefy:v2:smtp";
const LEGACY_SALT = "b2b-smtp-salt";
const MIN_SECRET_LENGTH = 16;

function usableSecret(value) {
  const s = String(value || "").trim();
  return s.length >= MIN_SECRET_LENGTH ? s : "";
}

function decryptV2(stored, { encryptionKey, shopifySecret }) {
  if (typeof stored !== "string" || !stored.startsWith(V2_PREFIX)) return null;
  const parts = stored.slice(V2_PREFIX.length).split(":");
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, ctHex] = parts;
  if (!/^[a-f0-9]{24}$/i.test(ivHex) || !/^[a-f0-9]{32}$/i.test(tagHex) || !/^[a-f0-9]*$/i.test(ctHex) || ctHex.length % 2 !== 0) {
    return null;
  }
  const candidates = [usableSecret(encryptionKey), usableSecret(shopifySecret)].filter(Boolean);
  for (const secret of [...new Set(candidates)]) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", crypto.scryptSync(secret, V2_SALT, 32), Buffer.from(ivHex, "hex"));
      decipher.setAAD(Buffer.from(V2_AAD, "utf8"));
      decipher.setAuthTag(Buffer.from(tagHex, "hex"));
      return Buffer.concat([decipher.update(Buffer.from(ctHex, "hex")), decipher.final()]).toString("utf8");
    } catch {
      // try the next configured secret
    }
  }
  return null;
}

/** Mirrors the pre-V2 Vercel `encryptSmtpPassword`. */
function encryptLegacy(plain, shopifySecret) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", crypto.scryptSync(shopifySecret, LEGACY_SALT, 32), iv);
  return `enc:${iv.toString("hex")}:${cipher.update(plain, "utf8", "hex")}${cipher.final("hex")}`;
}

/** Mirrors the pre-V2 Vercel `decryptSmtpPassword`. */
function decryptLegacy(stored, shopifySecret) {
  if (!stored || !stored.startsWith("enc:") || stored.startsWith(V2_PREFIX)) return null;
  try {
    const parts = stored.split(":");
    const decipher = crypto.createDecipheriv("aes-256-cbc", crypto.scryptSync(shopifySecret, LEGACY_SALT, 32), Buffer.from(parts[1], "hex"));
    return decipher.update(parts[2], "hex", "utf8") + decipher.final("utf8");
  } catch {
    return null;
  }
}

/** Returns a verified legacy ciphertext for an `enc:v2:` value, or null if it cannot be converted. */
function convertV2ToLegacy(stored, keys) {
  const shopifySecret = usableSecret(keys.shopifySecret);
  if (!shopifySecret) throw new Error("SHOPIFY_API_SECRET (>= 16 chars) is required for the legacy format.");
  const plain = decryptV2(stored, keys);
  if (plain === null) return null;
  const legacy = encryptLegacy(plain, shopifySecret);
  return decryptLegacy(legacy, shopifySecret) === plain ? legacy : null;
}

async function main() {
  const argv = process.argv.slice(2);
  const execute = argv.includes("--execute");
  const keys = { encryptionKey: process.env.APPROVEFY_ENCRYPTION_KEY, shopifySecret: process.env.SHOPIFY_API_SECRET };
  if (execute && (process.env.APPROVEFY_ALLOW_SMTP_ROLLBACK_REENCRYPT !== "1" || !argv.includes("--confirm-vercel-rollback"))) {
    console.error("Blocked: --execute requires APPROVEFY_ALLOW_SMTP_ROLLBACK_REENCRYPT=1 and --confirm-vercel-rollback.");
    process.exit(1);
  }
  if (!usableSecret(keys.shopifySecret)) {
    console.error("Blocked: SHOPIFY_API_SECRET is missing or shorter than 16 characters.");
    process.exit(1);
  }
  const directUrl = String(process.env.DIRECT_URL || "").trim();
  if (!directUrl) {
    console.error("Blocked: DIRECT_URL is required.");
    process.exit(1);
  }

  const { Client } = require("pg");
  const url = new URL(directUrl);
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("uselibpqcompat", "true");
  const client = new Client({ connectionString: url.toString(), application_name: "approvefy-smtp-rollback-reencrypt" });
  await client.connect();
  try {
    await client.query(execute ? "BEGIN" : "BEGIN READ ONLY");
    const rows = (await client.query('SELECT "id", "passwordEncrypted" FROM public."SmtpSettings" FOR UPDATE')).rows;
    const summary = { total: rows.length, legacy: 0, empty: 0, v2: 0, converted: 0, unconvertible: 0 };
    for (const row of rows) {
      const stored = row.passwordEncrypted;
      if (!stored) summary.empty += 1;
      else if (!stored.startsWith(V2_PREFIX)) summary.legacy += 1;
      else {
        summary.v2 += 1;
        const legacy = convertV2ToLegacy(stored, keys);
        if (!legacy) {
          summary.unconvertible += 1;
          continue;
        }
        if (execute) {
          const res = await client.query(
            'UPDATE public."SmtpSettings" SET "passwordEncrypted" = $1 WHERE "id" = $2 AND "passwordEncrypted" = $3',
            [legacy, row.id, stored],
          );
          summary.converted += res.rowCount;
        } else {
          summary.converted += 1;
        }
      }
    }
    if (summary.unconvertible > 0) {
      await client.query("ROLLBACK");
      console.error(`Blocked: ${summary.unconvertible} enc:v2 row(s) could not be decrypted with the configured keys. Nothing was changed.`);
      console.log(JSON.stringify(summary));
      process.exit(1);
    }
    await client.query(execute ? "COMMIT" : "ROLLBACK");
    console.log(`${execute ? "Committed" : "Dry run (no changes)"}: ${JSON.stringify(summary)}`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Failed: ${String(error && error.message ? error.message : error).replace(/postgres(ql)?:\/\/[^\s]+/g, "<redacted-url>")}`);
    process.exit(1);
  });
}

module.exports = { convertV2ToLegacy, decryptLegacy, decryptV2, encryptLegacy };
