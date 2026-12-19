"use strict";

/**
 * Authenticated encryption (AES-256-GCM + scrypt KDF) and SHA-256 integrity utilities
 * for Approvefy database and Supabase Storage backups.
 *
 * Security properties:
 * - Uses AEAD (AES-256-GCM) providing BOTH confidentiality AND cryptographic integrity/authentication.
 * - Does NOT rely on unauthenticated AES-CBC.
 * - Uses scrypt (N=32768, r=8, p=1) with a fresh 32-byte random salt and 12-byte random IV per file.
 * - Binds the entire binary header (magic, version, KDF parameters, salt, IV) as GCM Additional Authenticated Data (AAD).
 * - Never overwrites existing output files (uses exclusive-create `wx` file flags).
 * - Removes any partial output file if decryption authentication fails (e.g., tampered ciphertext or wrong passphrase).
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAGIC = Buffer.from("AFYENC1\0", "ascii"); // 8 bytes
const FORMAT_VERSION = 1;
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SALT_LEN = 32;
const IV_LEN = 12;
const AUTH_TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + 1 + 4 + 2 + 2 + SALT_LEN + IV_LEN; // 61 bytes
const MIN_PASSPHRASE_LENGTH = 16;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

function readPassphraseFromFile(passphraseFile) {
  if (!passphraseFile || typeof passphraseFile !== "string") {
    throw new Error("Backup passphrase file path is required.");
  }
  if (!fs.existsSync(passphraseFile)) {
    throw new Error(`Backup passphrase file does not exist: "${passphraseFile}".`);
  }
  const st = fs.lstatSync(passphraseFile);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error("Backup passphrase file must be a regular file (symlinks are rejected).");
  }
  const raw = fs.readFileSync(passphraseFile, "utf8").replace(/[\r\n]+$/, "");
  if (raw.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Backup passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters long.`);
  }
  return raw;
}

function deriveKey(passphrase, salt, n = SCRYPT_N, r = SCRYPT_R, p = SCRYPT_P) {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters long.`);
  }
  return crypto.scryptSync(Buffer.from(passphrase, "utf8"), salt, 32, {
    N: n,
    r,
    p,
    maxmem: SCRYPT_MAXMEM,
  });
}

function buildHeader(salt, iv) {
  const header = Buffer.alloc(HEADER_LEN);
  let off = 0;
  MAGIC.copy(header, off);
  off += MAGIC.length;
  header.writeUInt8(FORMAT_VERSION, off);
  off += 1;
  header.writeUInt32BE(SCRYPT_N, off);
  off += 4;
  header.writeUInt16BE(SCRYPT_R, off);
  off += 2;
  header.writeUInt16BE(SCRYPT_P, off);
  off += 2;
  salt.copy(header, off);
  off += SALT_LEN;
  iv.copy(header, off);
  return header;
}

function parseHeader(header) {
  if (!Buffer.isBuffer(header) || header.length < HEADER_LEN) {
    throw new Error("Encrypted archive is truncated (header incomplete).");
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Invalid encrypted archive magic header (expected AFYENC1).");
  }
  let off = MAGIC.length;
  const version = header.readUInt8(off);
  off += 1;
  if (version !== FORMAT_VERSION) {
    throw new Error(`Unsupported encrypted archive version: ${version}.`);
  }
  const n = header.readUInt32BE(off);
  off += 4;
  const r = header.readUInt16BE(off);
  off += 2;
  const p = header.readUInt16BE(off);
  off += 2;
  if (n < 16384 || n > 131072 || r < 1 || r > 16 || p < 1 || p > 8) {
    throw new Error("Invalid scrypt KDF parameters in encrypted archive header.");
  }
  const salt = header.subarray(off, off + SALT_LEN);
  off += SALT_LEN;
  const iv = header.subarray(off, off + IV_LEN);
  return { version, n, r, p, salt, iv, rawHeader: header.subarray(0, HEADER_LEN) };
}

function encryptBufferAuthenticated(plaintextBuffer, passphrase) {
  const buf = Buffer.isBuffer(plaintextBuffer)
    ? plaintextBuffer
    : Buffer.from(plaintextBuffer);
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const header = buildHeader(salt, iv);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LEN });
  cipher.setAAD(header);
  const ct1 = cipher.update(buf);
  const ct2 = cipher.final();
  const authTag = cipher.getAuthTag();
  key.fill(0);
  return Buffer.concat([header, ct1, ct2, authTag]);
}

function decryptBufferAuthenticated(encryptedBuffer, passphrase) {
  const buf = Buffer.isBuffer(encryptedBuffer)
    ? encryptedBuffer
    : Buffer.from(encryptedBuffer);
  if (buf.length < HEADER_LEN + AUTH_TAG_LEN) {
    throw new Error("Encrypted archive is truncated or corrupted.");
  }
  const parsed = parseHeader(buf.subarray(0, HEADER_LEN));
  const ciphertext = buf.subarray(HEADER_LEN, buf.length - AUTH_TAG_LEN);
  const authTag = buf.subarray(buf.length - AUTH_TAG_LEN);
  const key = deriveKey(passphrase, parsed.salt, parsed.n, parsed.r, parsed.p);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, parsed.iv, { authTagLength: AUTH_TAG_LEN });
    decipher.setAAD(parsed.rawHeader);
    decipher.setAuthTag(authTag);
    const pt1 = decipher.update(ciphertext);
    const pt2 = decipher.final();
    return Buffer.concat([pt1, pt2]);
  } catch (err) {
    throw new Error(
      `Authenticated decryption failed (wrong passphrase or tampered archive): ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    key.fill(0);
  }
}

/**
 * Streams a file through AES-256-GCM authenticated encryption without overwriting any existing file.
 */
function encryptFileAuthenticated(inputPath, outputPath, passphrase) {
  if (fs.existsSync(outputPath)) {
    throw new Error(`Refusing to overwrite existing encrypted file: "${outputPath}".`);
  }
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const header = buildHeader(salt, iv);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LEN });
  cipher.setAAD(header);

  const inFd = fs.openSync(inputPath, "r");
  let outFd = null;
  try {
    outFd = fs.openSync(outputPath, "wx", 0o600);
    fs.writeSync(outFd, header);
    const chunk = Buffer.allocUnsafe(65536);
    let bytesRead;
    while ((bytesRead = fs.readSync(inFd, chunk, 0, chunk.length, null)) > 0) {
      const enc = cipher.update(chunk.subarray(0, bytesRead));
      if (enc.length > 0) fs.writeSync(outFd, enc);
    }
    const finalEnc = cipher.final();
    if (finalEnc.length > 0) fs.writeSync(outFd, finalEnc);
    const authTag = cipher.getAuthTag();
    fs.writeSync(outFd, authTag);
  } catch (err) {
    if (outFd !== null) {
      try {
        fs.closeSync(outFd);
      } catch {
        // ignore close error during cleanup
      }
      outFd = null;
    }
    if (fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
    throw err;
  } finally {
    key.fill(0);
    fs.closeSync(inFd);
    if (outFd !== null) fs.closeSync(outFd);
  }
}

/**
 * Streams AES-256-GCM authenticated decryption; deletes output immediately if authTag verification fails.
 */
function decryptFileAuthenticated(inputPath, outputPath, passphrase) {
  if (fs.existsSync(outputPath)) {
    throw new Error(`Refusing to overwrite existing output file: "${outputPath}".`);
  }
  const totalSize = fs.statSync(inputPath).size;
  if (totalSize < HEADER_LEN + AUTH_TAG_LEN) {
    throw new Error("Encrypted archive is truncated or corrupted.");
  }

  const inFd = fs.openSync(inputPath, "r");
  let outFd = null;
  let key = null;
  try {
    const headerBuf = Buffer.alloc(HEADER_LEN);
    fs.readSync(inFd, headerBuf, 0, HEADER_LEN, 0);
    const parsed = parseHeader(headerBuf);

    const authTag = Buffer.alloc(AUTH_TAG_LEN);
    fs.readSync(inFd, authTag, 0, AUTH_TAG_LEN, totalSize - AUTH_TAG_LEN);

    key = deriveKey(passphrase, parsed.salt, parsed.n, parsed.r, parsed.p);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, parsed.iv, { authTagLength: AUTH_TAG_LEN });
    decipher.setAAD(parsed.rawHeader);
    decipher.setAuthTag(authTag);

    outFd = fs.openSync(outputPath, "wx", 0o600);
    let remaining = totalSize - HEADER_LEN - AUTH_TAG_LEN;
    let offset = HEADER_LEN;
    const chunk = Buffer.allocUnsafe(65536);
    while (remaining > 0) {
      const toRead = Math.min(chunk.length, remaining);
      const bytesRead = fs.readSync(inFd, chunk, 0, toRead, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
      remaining -= bytesRead;
      const pt = decipher.update(chunk.subarray(0, bytesRead));
      if (pt.length > 0) fs.writeSync(outFd, pt);
    }
    const finalPt = decipher.final();
    if (finalPt.length > 0) fs.writeSync(outFd, finalPt);
  } catch (err) {
    if (outFd !== null) {
      try {
        fs.closeSync(outFd);
      } catch {
        // ignore close error during cleanup
      }
      outFd = null;
    }
    if (fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
    throw new Error(
      `Authenticated decryption failed (wrong passphrase or tampered archive): ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    if (key) key.fill(0);
    fs.closeSync(inFd);
    if (outFd !== null) fs.closeSync(outFd);
  }
}

function inspectEncryptedFileHeader(filePath) {
  const st = fs.statSync(filePath);
  if (st.size < HEADER_LEN + AUTH_TAG_LEN) {
    return { valid: false, error: "File smaller than AFYENC1 minimum size." };
  }
  const fd = fs.openSync(filePath, "r");
  try {
    const headerBuf = Buffer.alloc(HEADER_LEN);
    fs.readSync(fd, headerBuf, 0, HEADER_LEN, 0);
    const parsed = parseHeader(headerBuf);
    return { valid: true, version: parsed.version, kdf: `scrypt(N=${parsed.n},r=${parsed.r},p=${parsed.p})`, cipher: "aes-256-gcm" };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    fs.closeSync(fd);
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.allocUnsafe(65536);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function verifyFileChecksum(filePath, expectedHex) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, error: `Backup file does not exist: "${filePath || "<empty>"}".` };
  }
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    return { ok: false, error: `Backup file must be a regular file (symlinks rejected): "${filePath}".` };
  }
  const expected = (expectedHex || "").trim().toLowerCase();
  if (!SHA256_HEX_PATTERN.test(expected)) {
    return { ok: false, error: "Expected SHA-256 checksum must be a 64-character hex string." };
  }
  const actual = sha256File(filePath).toLowerCase();
  if (actual !== expected) {
    return { ok: false, actual, expected, error: `SHA-256 mismatch for "${path.basename(filePath)}": expected ${expected}, got ${actual}.` };
  }
  return { ok: true, actual, expected };
}

function verifyChecksumManifest(manifestPath, baseDir = path.dirname(manifestPath)) {
  if (!manifestPath || !fs.existsSync(manifestPath)) {
    return { ok: false, verifiedCount: 0, errors: [`Checksum manifest not found: "${manifestPath}".`] };
  }
  const lines = fs
    .readFileSync(manifestPath, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { ok: false, verifiedCount: 0, errors: ["Checksum manifest is empty."] };
  }
  const errors = [];
  let verifiedCount = 0;
  for (const line of lines) {
    const m = line.match(/^([a-f0-9]{64})\s{2}(.+)$/i);
    if (!m) {
      errors.push(`Malformed checksum manifest line: "${line}".`);
      continue;
    }
    const expected = m[1].toLowerCase();
    const rel = m[2].trim();
    const full = path.resolve(baseDir, rel);
    const resolvedBase = path.resolve(baseDir);
    const relCheck = path.relative(resolvedBase, full);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
      errors.push(`Manifest entry escapes backup directory: "${rel}".`);
      continue;
    }
    const res = verifyFileChecksum(full, expected);
    if (!res.ok) {
      errors.push(res.error);
    } else {
      verifiedCount++;
    }
  }
  return { ok: errors.length === 0 && verifiedCount > 0, verifiedCount, errors };
}

module.exports = {
  MAGIC,
  FORMAT_VERSION,
  HEADER_LEN,
  AUTH_TAG_LEN,
  MIN_PASSPHRASE_LENGTH,
  readPassphraseFromFile,
  encryptBufferAuthenticated,
  decryptBufferAuthenticated,
  encryptFileAuthenticated,
  decryptFileAuthenticated,
  inspectEncryptedFileHeader,
  sha256File,
  verifyFileChecksum,
  verifyChecksumManifest,
};
