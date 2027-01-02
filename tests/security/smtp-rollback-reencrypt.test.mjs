import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import process from "node:process";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const rollback = require("../../scripts/db-rollback/smtp-v2-to-legacy.cjs");

const env = {
  APPROVEFY_ENCRYPTION_KEY: "worker-dedicated-encryption-key-0123456789abcdef",
  SHOPIFY_API_SECRET: "shopify-client-secret-test-value-0001",
};
const keys = { encryptionKey: env.APPROVEFY_ENCRYPTION_KEY, shopifySecret: env.SHOPIFY_API_SECRET };

/** Byte-for-byte copy of the pre-V2 Vercel `decryptSmtpPassword`. */
function vercelDecrypt(stored, secret) {
  if (!stored || !stored.startsWith("enc:")) return null;
  try {
    const parts = stored.split(":");
    const decipher = crypto.createDecipheriv("aes-256-cbc", crypto.scryptSync(secret, "b2b-smtp-salt", 32), Buffer.from(parts[1], "hex"));
    return decipher.update(parts[2], "hex", "utf-8") + decipher.final("utf-8");
  } catch {
    return null;
  }
}

describe("SMTP rollback re-encryption (enc:v2 -> pre-V2 legacy)", () => {
  test("Worker enc:v2 SMTP passwords become readable by the pre-V2 Vercel release", async () => {
    const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");
    for (const plain of ["smtp-p@ss word!", "ünïcødé-密码", "x"]) {
      const v2 = cryptoMod.encryptSecretV2(plain, "smtp", env);
      assert.match(v2, /^enc:v2:/);
      assert.equal(vercelDecrypt(v2, env.SHOPIFY_API_SECRET), null);

      const legacy = rollback.convertV2ToLegacy(v2, keys);
      assert.match(legacy, /^enc:[a-f0-9]{32}:[a-f0-9]+$/);
      assert.equal(vercelDecrypt(legacy, env.SHOPIFY_API_SECRET), plain);
      assert.equal(cryptoMod.decryptSecretCompat(legacy, "smtp", env), plain);
    }
  });

  test("records encrypted with only SHOPIFY_API_SECRET still convert", async () => {
    const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");
    const v2 = cryptoMod.encryptSecretV2("fallback-key-record", "smtp", { SHOPIFY_API_SECRET: env.SHOPIFY_API_SECRET });
    assert.equal(vercelDecrypt(rollback.convertV2ToLegacy(v2, keys), env.SHOPIFY_API_SECRET), "fallback-key-record");
  });

  test("fails closed on wrong keys, tampering, other purposes and non-v2 input", async () => {
    const cryptoMod = await loadTsModule("app/lib/crypto.server.ts");
    const v2 = cryptoMod.encryptSecretV2("secret", "smtp", env);
    assert.equal(
      rollback.convertV2ToLegacy(v2, { encryptionKey: "a-completely-different-key-000000", shopifySecret: "another-shopify-secret-000" }),
      null,
    );
    const tampered = `${v2.slice(0, -2)}${v2.endsWith("00") ? "11" : "00"}`;
    assert.equal(rollback.convertV2ToLegacy(tampered, keys), null);
    assert.equal(rollback.convertV2ToLegacy(cryptoMod.encryptSecretV2("dsar", "gdpr-dsar", env), keys), null);
    const legacy = rollback.encryptLegacy("already-legacy", env.SHOPIFY_API_SECRET);
    assert.equal(rollback.convertV2ToLegacy(legacy, keys), null);
    assert.equal(rollback.convertV2ToLegacy(null, keys), null);
    assert.throws(() => rollback.convertV2ToLegacy(v2, { encryptionKey: keys.encryptionKey, shopifySecret: "short" }));
  });

  test("CLI is dry-run by default and guards --execute", () => {
    const { spawnSync } = require("node:child_process");
    const res = spawnSync(process.execPath, ["scripts/db-rollback/smtp-v2-to-legacy.cjs", "--execute"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, SHOPIFY_API_SECRET: env.SHOPIFY_API_SECRET },
    });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /APPROVEFY_ALLOW_SMTP_ROLLBACK_REENCRYPT=1 and --confirm-vercel-rollback/);
  });
});
