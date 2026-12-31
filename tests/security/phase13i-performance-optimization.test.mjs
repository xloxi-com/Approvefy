/**
 * Phase 13I — Storefront performance optimization regression contracts.
 * Byte thresholds guard regressions; no browser timing claims.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ASSETS,
  CSS_ASSET,
  PRIVATE_FORM_PROPS,
  buildAsset,
  buildStorefrontCss,
  packCountryPhones,
} from "../../scripts/build-storefront-assets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const readBuf = (rel) => fs.readFileSync(path.join(root, rel));

const MAIN_JS = "extensions/registration-form/assets/registration-form.js";
const UPLOAD_JS = "extensions/registration-form/assets/registration-form-upload.js";
const MAIN_CSS = "extensions/registration-form/assets/registration-form.css";

/** Raised for appearance parity card-layout sync + theme CSS refresh helpers. */
/** Raised for the storefront registration state controller and identity-safe revalidation. */
/** Raised for the environment-aware App Proxy base resolver. */
/** Raised for register-page visibility reconcile so a form stays on screen until a replacement exists. */
/** Raised so leftover Classic registration password fields can be stripped after first paint. */
/** Raised for the padded phone country list that replaces the native select popup. */
/** Raised for the optional lazy address-autocomplete loader. Autocomplete UI stays in a separate asset. */
const JS_RAW_CEILING = 195_000;
const JS_GZIP_CEILING = 56_900;
/** Raised for appearance accent/focus/border-width token wiring in base CSS. */
const CSS_RAW_CEILING = 51_000;

function compressedSizes(buf) {
  return {
    raw: buf.length,
    gzip: zlib.gzipSync(buf, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(buf).length,
  };
}

test("main registration-form.js raw and gzip within Phase 13I regression ceilings (reports actual)", () => {
  const sizes = compressedSizes(readBuf(MAIN_JS));
  assert.ok(
    sizes.raw <= JS_RAW_CEILING,
    `main JS raw ${sizes.raw} exceeds ceiling ${JS_RAW_CEILING}`,
  );
  assert.ok(
    sizes.gzip <= JS_GZIP_CEILING,
    `main JS gzip ${sizes.gzip} exceeds ceiling ${JS_GZIP_CEILING}`,
  );
  // Visible in `node --test` output for evidence tables.
  console.log(
    `phase13i asset sizes: registration-form.js raw=${sizes.raw} gzip=${sizes.gzip} brotli=${sizes.brotli}`,
  );
});

test("storefront CSS raw within baseline (unchanged target)", () => {
  const sizes = compressedSizes(readBuf(MAIN_CSS));
  assert.ok(sizes.raw <= CSS_RAW_CEILING, `CSS raw ${sizes.raw} exceeds ${CSS_RAW_CEILING}`);
  console.log(
    `phase13i asset sizes: registration-form.css raw=${sizes.raw} gzip=${sizes.gzip} brotli=${sizes.brotli}`,
  );
});

test("lazy upload chunk exists with expected order-of-magnitude size", () => {
  assert.ok(fs.existsSync(path.join(root, UPLOAD_JS)), UPLOAD_JS);
  const sizes = compressedSizes(readBuf(UPLOAD_JS));
  assert.ok(sizes.raw > 2_000 && sizes.raw < 20_000, `upload chunk raw ${sizes.raw}`);
  console.log(
    `phase13i asset sizes: registration-form-upload.js raw=${sizes.raw} gzip=${sizes.gzip} brotli=${sizes.brotli}`,
  );
});

test("upload chunk is not a blocking embed script — URL var only in Liquid", () => {
  for (const rel of [
    "extensions/registration-form/snippets/registration-form-embed.liquid",
    "extensions/registration-form/blocks/registration-form.liquid",
  ]) {
    const liquid = read(rel);
    assert.match(liquid, /__APPROVEFY_UPLOAD_JS_URL/);
    assert.doesNotMatch(
      liquid,
      /<script[^>]+src=["'][^"']*registration-form-upload\.js/,
      `${rel} must not synchronously load upload chunk`,
    );
  }
});

test("main JS delegates direct upload — no authorize path in critical bundle", () => {
  const srcJs = read("extensions-src/registration-form/registration-form.js");
  const builtJs = read(MAIN_JS);
  assert.match(srcJs, /approvefyLoadDirectUploadModule/);
  assert.match(srcJs, /__APPROVEFY_UPLOAD_JS_URL/);
  assert.doesNotMatch(srcJs, /upload-authorize/);
  assert.doesNotMatch(srcJs, /upload-attempt/);
  assert.doesNotMatch(builtJs, /upload-authorize/);
  assert.doesNotMatch(builtJs, /upload-attempt/);
  const uploadSrc = read("extensions-src/registration-form/registration-form-upload.js");
  assert.match(uploadSrc, /upload-authorize/);
  assert.match(uploadSrc, /upload-attempt/);
});

test("direct upload module load is gated on live flag and file zones", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  const fnStart = src.indexOf("function approvefyLoadDirectUploadModule()");
  assert.ok(fnStart > 0, "approvefyLoadDirectUploadModule missing");
  const fnBody = src.slice(fnStart, fnStart + 1200);
  assert.match(fnBody, /approvefyDirectUploadLiveEnabled/);
  assert.match(fnBody, /approvefyFormHasFileUploadZones/);
  assert.match(src, /function approvefyDirectUploadLiveEnabled\(\)/);
  assert.match(src, /function approvefyFormHasFileUploadZones\(\)/);
  assert.match(src, /\.custom-file-upload-zone/);
});

test("analytics consent gates remain on storefront behavioral events", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /function approvefyAnalyticsProcessingAllowed\(\)/);
  assert.match(src, /analyticsProcessingAllowed\(\)/);
  assert.match(src, /function approvefyPostAnalyticsEvent/);
  assert.match(src, /if \(!approvefyAnalyticsProcessingAllowed\(\)\) return/);
  assert.match(src, /visitorConsentCollected/);
  assert.match(src, /Consent withdrawal \/ deny/);
});

test("COUNTRY_PHONES compact shape and ISO lookup map present", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /var COUNTRY_PHONES = \[\{c:/);
  assert.match(src, /var COUNTRY_PHONES_BY_ISO/);
  const phonesBlock = src.slice(src.indexOf("var COUNTRY_PHONES"), src.indexOf("var COUNTRY_PHONES") + 8000);
  assert.doesNotMatch(phonesBlock, /\bn:/, "English name field `n` must not be inlined in COUNTRY_PHONES");
  assert.match(src, /\{c:'[A-Z]{2}',d:'\+/);
});

test("packed COUNTRY_PHONES table expands to the same entries in the same order", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  const original = src.match(/var COUNTRY_PHONES = \[[^\n;]+\];/)[0];
  const packed = packCountryPhones(original);
  assert.notEqual(packed, original);
  const evaluate = (decl) => new Function(`${decl} return COUNTRY_PHONES;`)();
  assert.deepEqual(evaluate(packed), evaluate(original));
  assert.ok(read(MAIN_JS).includes(packed.match(/'([^']+)'/)[1]));
});

test("shortened private properties are used only inside registration-form.js", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  const built = read(MAIN_JS);
  const others = ["extensions-src/registration-form", "extensions/registration-form/blocks", "extensions/registration-form/snippets"]
    .flatMap((dir) => fs.readdirSync(path.join(root, dir)).map((f) => `${dir}/${f}`))
    .filter((rel) => /\.(js|liquid)$/.test(rel) && !rel.endsWith("/registration-form.js"))
    .map(read)
    .join("\n");
  for (const name of PRIVATE_FORM_PROPS) {
    const word = new RegExp(`\\b${name}\\b`, "g");
    const uses = src.match(word) || [];
    assert.ok(uses.length > 0, `${name} is unused`);
    assert.equal((src.match(new RegExp(`\\.${name}\\b`, "g")) || []).length, uses.length, `${name} must be dot access only`);
    assert.doesNotMatch(others, new RegExp(`\\b${name}\\b`), `${name} is shared`);
    assert.doesNotMatch(built, new RegExp(`\\b${name}\\b`));
  }
});

test("singleton document/window dropdown listeners for multi-form safety", () => {
  const src = read("extensions-src/registration-form/registration-form.js");
  assert.match(src, /__approvefySelectDropdownGlobalsBound/);
  assert.match(src, /__approvefyCountryDropdownGlobalsBound/);
  assert.match(src, /Phase 13I/);
});

test("Liquid-first snapshot snippet still renders fields when snapshot present", () => {
  const snap = read("extensions/registration-form/snippets/approvefy-storefront-form.liquid");
  assert.match(snap, /snap_fields/);
  assert.match(snap, /approvefy-storefront-form-fields/);
  const fields = read("extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid");
  assert.match(fields, /for field in snap_fields|snap_fields/);
});

test("config preload fetchpriority demoted when Liquid snapshot may exist", () => {
  const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  assert.match(embed, /approvefy_has_snap/);
  assert.match(embed, /storefront_form/);
  assert.match(
    embed,
    /fetchpriority="\{% if approvefy_has_snap %}low\{% else %}high\{% endif %\}"/,
  );
});

test("no service_role material in storefront JS assets", () => {
  for (const rel of [
    "extensions-src/registration-form/registration-form.js",
    "extensions-src/registration-form/registration-form-upload.js",
    MAIN_JS,
    UPLOAD_JS,
  ]) {
    const body = read(rel);
    assert.doesNotMatch(body, /SERVICE_ROLE|service_role|SUPABASE_SERVICE_ROLE/);
  }
});

test("generated storefront assets match extensions-src (build:storefront parity)", async () => {
  for (const asset of ASSETS) {
    const current = read(asset.out);
    const expected = await buildAsset(asset);
    assert.equal(current, expected, `${asset.out} stale — run npm run build:storefront`);
  }
  const cssCurrent = read(CSS_ASSET.out);
  const cssExpected = await buildStorefrontCss();
  assert.equal(cssCurrent, cssExpected, `${CSS_ASSET.out} stale — run npm run build:storefront`);
});

test("eight-language upload UX keys still in translations.server", () => {
  const src = read("app/lib/translations.server.ts");
  for (const key of [
    "upload_complete",
    "upload_verifying",
    "upload_verify_failed",
    "upload_retry",
    "upload_cancel",
    "upload_remove",
    "upload_incomplete_block",
    "select_file",
  ]) {
    assert.equal((src.match(new RegExp(`${key}:`, "g")) || []).length >= 8, true, key);
  }
});