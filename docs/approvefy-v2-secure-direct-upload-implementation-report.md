# Approvefy V2 — Phase 13H.2: Secure Direct Document Upload Implementation Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **COMPLETE (LOCAL)** — isolated staging + shadow migration; local private Storage verified; **production release readiness NOT met**  
> **No commit / push / deploy / production migrate / production Storage / production `network_access` activation / Cron / secrets**

Prior architecture: `docs/approvefy-v2-secure-direct-upload-proposal.md` (Phase 13H).

**Classification summary**

| Layer | Verdict |
|---|---|
| Direct-upload architecture (code + migration + local Storage) | **COMPLETE (LOCAL)** |
| Feature **#26** secure handling when bytes arrive | **COMPLETE** (unchanged) |
| Advertised **25 MB** via legacy base64 → `api.register` on Vercel | **Production blocker REMAINS** |
| Full **25 MB** end-to-end on hosted Supabase | **NOT claimed** (remote verification **BLOCKED**) |
| Production large-file upload readiness | **NOT approved** |

---

## 1. Baseline verification

| Check | Reported baseline | After Phase 13H.2 (evidence) |
|---|---|---|
| Branch | `feature/approvefy-v2` | **Confirmed** |
| `npm test` suite | **677/677** | **691/691 PASS** (includes Phase 13H.2 **14** tests) |
| Lint | 0 errors / 0 warnings | **PASS** (0 errors / 0 warnings) |
| Typecheck | PASS | **PASS** |
| App build | PASS | **PASS** (`react-router build`) |
| Migrations (staging) | **31/31** | **32/32** on `approvefy_v2_staging` (`127.0.0.1:55433`) |
| Shadow DB | — | `RegistrationUploadIntent` applied via **additive SQL** (shadow had no `_prisma_migrations` baseline) |
| Storefront JS | 175,009 / 50,291 gzip | **184,661 / 52,953 gzip** (+9,652 raw / +2,662 gzip) |
| Storefront CSS | 44,157 / 8,199 gzip | **44,157 / 8,199 gzip** (unchanged) |
| Feature matrix | 26 COMPLETE / 4 PARTIAL | **Unchanged** (see §29) |
| Uncommitted work | Preserve | **Preserved** |

Docs reviewed before implementation: accessibility/localization, durable rate limit, conversion funnel, feature gap audit, checkpoint, Phase 13H proposal.

---

## 2. Reviewed architecture proposal

Phase **13H** proposed: app-proxy authorize/verify, Supabase `createSignedUploadUrl` (browser upload), `RegistrationUploadIntent`, atomic claim into `RegistrationFile`, durable rate limits, lazy cleanup respecting **2 h** signed-token TTL, feature flag, Shopify `network_access` for Storage origin — **without** implementing migration in the proposal phase.

Phase **13H.2** implemented that design with these concrete choices:

- **Transport (isolated staging):** `local_app_proxy` — bytes via `POST/PUT` app-proxy `api.upload-put` into `APPROVEFY_LOCAL_STORAGE_DIR` (no new Shopify `allowed_sources` entry required).
- **Transport (remote mode, when local dir unset):** `supabase_signed` — server mints `createSignedUploadUrl` with `{ upsert: false }`; browser uses documented signed upload flow (not implemented against live remote project in this phase).
- **Registration path:** verified `intentId` references + HMAC **attempt token** (`afy_attempt_token`); legacy base64 path retained when flag off or on older assets.
- **Out of scope (not approved):** TUS/resumable client libraries, production TOML deploy, production migration, production Supabase project tests.

---

## 3. Official documentation reviewed

| Source | Finding applied |
|---|---|
| [createSignedUploadUrl](https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl) | Signed upload tokens valid **~2 hours**; options are path + optional **`upsert`** — **no** documented `expiresIn` for upload URLs. Implementation sets `upsert: false`. |
| [uploadToSignedUrl](https://supabase.com/docs/reference/javascript/file-buckets-uploadtosignedurl) | Browser may PUT via returned URL/token; service role stays server-side. |
| [Standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) | Direct PUT suitable for smaller files; docs recommend TUS for **> 6 MB** (TUS **not** added this phase). |
| [Resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads) | TUS + optional signed headers; upload URL up to **24 h** — deferred; not installed. |
| [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) | Private bucket; no public anon write; server verify via service role. |
| [Shopify network access](https://shopify.dev/docs/apps/build/security/storefront/declare-network-access) | Exact HTTPS origins; no app-proxy URL in list; project-specific Supabase hosts only (no wildcards). |
| [App proxies](https://shopify.dev/docs/apps/build/online-store/app-proxies) | Authorize/verify/attempt/cancel/put remain on store-served proxy path. |
| [Protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data) | No file bytes in logs/analytics/Flow; attempt tokens not logged. |
| [Vercel Functions limitations](https://vercel.com/docs/functions/limitations) | Default **4.5 MB** body; beta **≤ 20 MiB** — still **< 25 MB**; direct upload avoids large `api.register` bodies when flag on. |
| [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Allowlist MIME/extensions; magic bytes; server paths; size caps; no malware scan claimed. |

Installed: `@supabase/supabase-js` `^2.98.0` (per repo). Remote signed minting disabled automatically when `APPROVEFY_LOCAL_STORAGE_DIR` is set.

---

## 4. Exact Prisma schema and SQL

**Model:** `RegistrationUploadIntent` in `prisma/schema.prisma`  
**Migration:** `prisma/migrations/20261206220000_phase13h2_registration_upload_intent/migration.sql`

Key fields: `attemptId`, `attemptKeyHash`, `bucket`, `objectPath`, declared/verified MIME and sizes, `state`, `expiresAt`, `tokenValidUntil`, `cleanupEligibleAt` (= token validity + **15 min** grace), `claimRegistrationId`, cleanup metadata.

**No FK to `Registration`** — avoids cascade orphaning Storage without cleanup records.

Indexes: unique `(bucket, objectPath)`; shop+attempt+state; shop+state+expiresAt; shop+form+field+state; shop+state+cleanupEligibleAt; claim+shop; tokenValidUntil.

RLS enabled; `REVOKE ALL` from PUBLIC / anon / authenticated (mirror Phase 03C / 13B / 13F.2).

---

## 5. Local backup and checksum verification

**Directory:** `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging\backups\phase13h2-20261206-214500`

| Artifact | SHA-256 |
|---|---|
| Staging DB dump | `D93F338C8B1FF776928237528BD3C09FE2CE15C7F8DDD44444CAF820F3A01188` |
| Shadow DB dump | `D0A5FE9C4E49A96EB59FE52B4C6DB56C6876A848D34C2FB4AF8997F055B71DC4` |

Safety gate: branch `feature/approvefy-v2`; hosts `127.0.0.1:55433` only; DBs `approvefy_v2_staging` / `approvefy_v2_shadow`.

**Storage for tests:** `APPROVEFY_LOCAL_STORAGE_DIR` → `_approvefy-v2-staging/storage` — **not** production Supabase (`yxdupqvjaubmqrolppkx` in workspace `.env` must **not** be used for Phase 13H.2 testing).

**Real remote non-prod Supabase verification:** **BLOCKED** — no verified isolated remote Supabase project available for signed-upload E2E in this phase.

---

## 6. Applied migration count

| Database | Result |
|---|---|
| `approvefy_v2_staging` | `migrate deploy` → **32/32** (adds `20261206220000_phase13h2_registration_upload_intent`) |
| `approvefy_v2_shadow` | Additive SQL applied directly; table verified |

Production migrate **not** run.

---

## 7. Upload ownership architecture

- **Shop context:** Shopify app-proxy authentication (`authenticate.public.appProxy`) on all upload routes.
- **Attempt ownership:** `mintRegistrationAttemptToken` / `parseRegistrationAttemptToken` — HMAC-SHA256 (`v1:` prefix) bound to **shop + formId**; high-entropy `ua_*` attempt id; optional `APPROVEFY_UPLOAD_ATTEMPT_PEPPER` (≥32) or domain-separated derive from rate-limit pepper / encryption key.
- **Intent binding:** authorize stores `attemptId` + `attemptKeyHash`; verify/put/cancel/claim require matching attempt token.
- **Replay / cross-visitor:** cross-shop, cross-form, and cross-attempt verify/claim rejected (isolated PG tests).
- **No** raw customer PII, device fingerprints, or `X-Forwarded-For` dimensions for upload auth.

---

## 8. Signed authorization implementation

**Flag:** `APPROVEFY_DIRECT_UPLOAD` — **default off** (`isDirectUploadEnabled`).

**Endpoints (app proxy):**

| Route | Role |
|---|---|
| `api.upload-attempt.tsx` | Mint attempt token (`formId`) |
| `api.upload-authorize.tsx` | Create intent + return upload target |
| `api.upload-put.tsx` | Local transport PUT body |
| `api.upload-verify.tsx` | Magic-byte + size verify → `verified` |
| `api.upload-cancel.tsx` | Cancel / reject intent |

**Local mode:** returns proxy-relative put URL; `putLocalAuthorizedUpload` writes with **exclusive create** (overwrite → **409**).

**Remote mode:** `createSignedUploadUrl` in `app/lib/supabase.server.ts` with `{ upsert: false }`; fails closed when local storage dir configured.

**TTL alignment:** `SIGNED_UPLOAD_TOKEN_TTL_MS = 2 h`; `UPLOAD_CLEANUP_GRACE_MS = 15 min`; `cleanupEligibleAt = tokenValidUntil + grace`.

---

## 9. Actual file size enforcement

| Layer | Enforcement |
|---|---|
| Authorize | `declaredByteSize` ≤ field max ≤ `MAX_UPLOAD_BYTES` (**25 MiB** product interpretation preserved) |
| Authorize reject | `MAX_UPLOAD_BYTES + 1` → **400** (isolated PG test) |
| Local PUT | Streamed body cap; actual size on disk |
| Verify | Actual size ≤ declared; magic-byte read ≤ **64** bytes |
| Shop quotas | `MAX_OUTSTANDING_INTENTS_PER_SHOP` (40), `MAX_OUTSTANDING_TEMP_BYTES_PER_SHOP` (200 MB), `MAX_CONCURRENT_UPLOADS_PER_ATTEMPT` (4) |

**Documented gap:** Supabase signed upload URLs do not reserve exact byte capacity; enforcement is application quotas + post-upload verify, not Storage-side reservation.

---

## 10. Server-side verification

`verifyDirectUpload` (in `app/lib/upload-intent.server.ts`):

1. Shop + attempt token + intent ownership.
2. State ∈ allowed pre-verify; `now < expiresAt`.
3. Object exists (local fs or Storage head/download).
4. Bounded magic-byte read (`detectFileMagicMime` / `validateUploadedFileBuffer`).
5. Optional SHA-256 of full object (streaming).
6. Transition to `verified` with `verifiedMimeType`, `verifiedByteSize`.

**Not claimed:** malware scanning, PDF structural validation beyond magic bytes, or document authenticity.

---

## 11. Object immutability evidence

| Control | Evidence |
|---|---|
| Local PUT after first write | Second PUT → **409** (PG integration test) |
| Local PUT after verify | Rejected (PG integration test) |
| Remote signing | `upsert: false` at mint time |
| Claim guard | Only `state = verified` + unexpired + matching attempt |
| Post-verify replacement | State machine blocks further puts |

Verified content is not replaceable between verify and claim under local adapter semantics tested.

---

## 12. Atomic document claim architecture

`claimVerifiedIntentsInTx` inside short Postgres transaction with `api.register`:

- `UPDATE … WHERE state = 'verified' AND expiresAt > now() AND claimRegistrationId IS NULL` with expected row count.
- Double claim → failure (PG test).
- Cross-attempt claim → failure.
- `RegistrationFile` rows created from server metadata (not client paths).
- **No** Storage I/O or Shopify API inside claim transaction.

Hidden / conditionally skipped fields: intents for stripped keys not claimed (`api.register`).

---

## 13. Durable abuse controls

Reuses `RateLimitBucket` (Phase 13B). New scopes:

| Scope | Limit | Window |
|---|---|---|
| `upload_auth_shop` | 60 | 60s |
| `upload_verify_shop` | 90 | 60s |
| `upload_put_shop` | 120 | 60s |

Requires `APPROVEFY_DURABLE_RATE_LIMIT=1` for distributed enforcement (isolated tests enable with test pepper).

DB-enforced caps: outstanding intents/bytes per shop (see §9).

---

## 14. Cleanup and token-expiration race handling

`cleanupExpiredUploadIntents`:

- Deletes Storage objects + marks intents only when `now > cleanupEligibleAt` (respects **tokenValidUntil + 15m**).
- Early cleanup after cancel **does not** delete while token still valid (PG test: `cleaned === 0` then later `cleaned ≥ 1`).
- Claimed intents never deleted by temp cleaner (PG test).
- Compare-and-set / state guards reduce claim vs cleanup races.

No production Cron introduced; opportunistic cleanup on authorize path (pattern reuse).

---

## 15. GDPR integration

`gdpr-compliance.server.ts` extended:

- Shop/customer redact paths delete `RegistrationUploadIntent` rows and attempt Storage deletes for temp objects.
- Ordering preserves references until delete attempted (consistent with existing `RegistrationFile` cleanup patterns).
- No upload tokens, signed URLs, or paths in Flow/analytics payloads.

Historical production documents untouched.

---

## 16. Exact isolated network origin changes

**`shopify.app.staging-dev.toml`:** **No new `allowed_sources` entry.**

Isolated implementation uses **app-proxy** `upload-put` to the app server → local filesystem adapter. Comments document that app-proxy URLs must not be listed (Shopify docs).

Existing origins preserved: `flagcdn.com`, Google Fonts, Nominatim.

Tests assert **no** `yxdupqvjaubmqrolppkx` host in staging TOML and **no** wildcard Supabase entries.

---

## 17. Proposed production network declaration diff (not applied)

When browser uploads target hosted Supabase (remote mode), **owner-approved** production `shopify.app.toml` would add **only** the exact host(s) used by signed URLs, for example:

```toml
# PROPOSED — NOT DEPLOYED
[network_access]
allowed_sources = [
  # ... existing entries ...
  "https://<project-ref>.supabase.co",
  # and/or, if PUT host differs:
  "https://<project-ref>.storage.supabase.co",
]
```

Also required: Supabase project CORS for merchant storefront origins; private bucket; **no** wildcards; separate `shopify app deploy` approval.

---

## 18. Upload UI and localization

**Storefront** (`extensions-src/registration-form/registration-form.js`):

- When `config.directUpload === true`: attempt → authorize → XHR PUT (progress) → verify; concurrent upload slots (bounded).
- Legacy FileReader base64 when flag false / config absent.
- **Preview / Test Mode / designMode:** metadata-only simulation — **no** upload API calls (`approvefyIsMetadataOnlyFileSimulation`).

**i18n:** eight storefront languages — keys including `upload_complete`, `upload_verifying`, `upload_verify_failed`, `upload_retry`, `upload_cancel`, `upload_remove`, `upload_incomplete_block`, `select_file` in `app/lib/translations.server.ts` (≥8 occurrences each per regression test).

**Config API:** `api.config.tsx` exposes `directUpload: true` only when `APPROVEFY_DIRECT_UPLOAD` enabled server-side.

Accessible status / keyboard remove patterns preserved in line with Phase 13G contracts.

---

## 19. Existing document compatibility

- Historical `RegistrationFile`, `storage://` refs, authenticated merchant downloads: **unchanged**.
- `api.register` accepts **either** verified intent refs **or** legacy base64 when flag off or during asset overlap.
- Premium gate `planAllowsFileUpload` unchanged.
- Test Registration Mode: still no real Storage writes.
- Do **not** claim production 25 MB success until hosting + migration + network + flag + theme release complete.

---

## 20. Changed files (primary)

| Area | Paths |
|---|---|
| Schema / migration | `prisma/schema.prisma`, `prisma/migrations/20261206220000_phase13h2_registration_upload_intent/` |
| Core lifecycle | `app/lib/upload-intent.server.ts` |
| Storage mint | `app/lib/supabase.server.ts` |
| Rate limits | `app/lib/rate-limit-durable.server.ts` |
| Proxy helpers | `app/lib/upload-proxy-api.server.ts` |
| Routes | `app/routes/api.upload-attempt.tsx`, `api.upload-authorize.tsx`, `api.upload-put.tsx`, `api.upload-verify.tsx`, `api.upload-cancel.tsx` |
| Register / config | `app/routes/api.register.tsx`, `app/routes/api.config.tsx` |
| GDPR | `app/lib/gdpr-compliance.server.ts` |
| Storefront | `extensions-src/registration-form/registration-form.js`, built `extensions/registration-form/assets/registration-form.js` (if rebuilt) |
| i18n | `app/lib/translations.server.ts` |
| Staging TOML comments | `shopify.app.staging-dev.toml` |
| Env docs | `.env.example` |
| Tests | `tests/security/phase13h2-secure-direct-upload.test.mjs` |
| Docs | this report, gap audit, checkpoint |

---

## 21. Before/after performance measurements

| Metric | Before (13G baseline) | After 13H.2 |
|---|---|---|
| Storefront JS raw / gzip | 175,009 / 50,291 | **184,661 / 52,953** |
| Storefront CSS raw / gzip | 44,157 / 8,199 | **44,157 / 8,199** |
| `api.register` body (direct-upload path) | Large base64 possible | **Small JSON** intent refs + attempt token only |
| Extra requests (forms with files) | 0 until submit | **≥3/file** (attempt optional per session, authorize, put, verify) + register |
| Forms without file fields | 0 upload traffic | Lazy-gated — **0** upload API calls if no file fields |
| New npm storefront deps | — | **0** (no TUS / no browser Supabase SDK) |
| Vercel function memory for 25 MB files | High if base64 path | **Low** on authorize/verify-only path when direct upload active |

---

## 22. Real isolated Storage test evidence or blockers

| Test | Result |
|---|---|
| **1 MB** synthetic PDF — authorize → local PUT → verify | **PASS** (isolated PG + `APPROVEFY_LOCAL_STORAGE_DIR`) |
| **25 MB + 1 byte** at authorize | **Rejected 400** (isolated PG) |
| **5 / 10 / 20 / 25 MB** full E2E local | **NOT run** in automated suite (only 1 MB + oversize authorize) |
| **25 MB** E2E on remote Supabase signed URL | **NOT claimed** — remote non-prod project **BLOCKED** |
| Production Supabase (`yxdupqvjaubmqrolppkx`) | **NOT used** for tests |

---

## 23. Added regression tests

**File:** `tests/security/phase13h2-secure-direct-upload.test.mjs` — **14/14 PASS**

Coverage includes: additive schema + RLS; flag default off; attempt token shop/form binding; rate-limit scopes; route presence; no service role in storefront JS; 8-language keys; staging TOML network assertions; register intent wiring; isolated PG authorize→put→verify→claim atomicity; overwrite **409**; cross-attempt rejection; magic-byte failure; cleanup deferral until `tokenValidUntil + grace`; 1 MB PDF; oversize authorize; non-Premium **403**; local storage mode isolation.

Full suite after Phase 13H.2: **691/691 PASS** (prior 677 + new coverage including 14 Phase 13H.2 tests and prior phase additions already in tree).

---

## 24. Full verification results

| Check | Result |
|---|---|
| Staging migrations | **32/32** |
| Shadow table | Applied via SQL |
| Phase 13H.2 tests | **14/14 PASS** |
| `npm test` (full suite) | **691/691 PASS** |
| `tsc --noEmit` | **PASS** |
| `npm run lint` | **PASS** (0 / 0) |
| `check:i18n` | **PASS** |
| `build:storefront` | **PASS** |
| `react-router build` | **PASS** |

---

## 25. Rollback strategy

1. Set `APPROVEFY_DIRECT_UPLOAD=0` (default) → storefront uses legacy base64 path; server rejects direct-only references when flag off.
2. Application code rollback: leave additive `RegistrationUploadIntent` table in place (preferred).
3. Run bounded cleanup to drain outstanding temp objects before any future table drop.
4. **Do not** drop migration table while unclaimed Storage objects may exist.
5. Production rollback N/A (never migrated / never flag-enabled in prod).

Legacy base64 path remains subject to **Vercel body limits** in production.

---

## 26. Manual browser checklist (`test-kqnmlfaz.myshopify.com`)

Preview store only. Enable isolated env: `APPROVEFY_DIRECT_UPLOAD=1`, `APPROVEFY_LOCAL_STORAGE_DIR`, durable RL as needed. **Owner executes** — not claimed automated.

1. ☐ Open a registration form that includes a **file_upload** field (Premium plan).
2. ☐ Upload a **small** synthetic image or PDF; confirm “uploaded/verified” UI.
3. ☐ Upload a **~10 MB** synthetic file (if direct upload enabled on preview).
4. ☐ Upload a **maximum-size (25 MB)** synthetic file — **expect success only if** full local/remote Storage path is configured; do **not** claim prod.
5. ☐ Observe **progress** during transfer.
6. ☐ **Cancel** mid-upload and **retry** after failure.
7. ☐ Reject **unsupported** format (e.g. `.exe` / wrong MIME).
8. ☐ Reject **oversized** file (> field max / 25 MB).
9. ☐ Confirm **required** file blocks submit until verified upload completes.
10. ☐ Change **country** to hide a file field; confirm hidden field’s upload cannot attach.
11. ☐ Submit a **dedicated test registration** with verified uploads.
12. ☐ Confirm attachment appears on registration / `RegistrationFile` metadata in Admin.
13. ☐ **Merchant download** of attached document still works (authenticated route).
14. ☐ Network: `api.register` payload uses **intent references**, not base64 blobs (direct-upload path).
15. ☐ Review browser **network** tab: put goes to **app-proxy local put** or approved Storage origin; no service-role leakage.
16. ☐ Switch storefront **locale** — upload strings localized (8 languages).
17. ☐ **Mobile** layout + screen-reader/keyboard spot check on upload controls.
18. ☐ **Form Builder preview / Test Registration Mode** — confirm **no** real upload API calls (metadata-only).

---

## 27. Remaining limitations

- **Production large-file hosting blocker** remains until prod migration + private Storage + `network_access` + CORS + theme asset deploy + flag enablement.
- Legacy **base64** path still subject to **4.5 MB / ≤20 MiB** Vercel limits.
- **No TUS** — large files on flaky networks may fail mid-upload; standard PUT only.
- Signed upload token cannot be revoked individually (Supabase platform behavior); cleanup uses time + grace.
- **5 / 10 / 20 / 25 MB** automated E2E: only **1 MB** + oversize authorize verified locally.
- Remote Supabase signed-upload path implemented in code but **not** verified against isolated remote project.
- Malware scanning **not** implemented.

---

## 28. Production release prerequisites (not performed)

1. Owner approval of production **migration** `20261206220000_phase13h2_registration_upload_intent`.
2. Private bucket + **CORS** for merchant storefront origins on Supabase.
3. Confirm hosted `createSignedUploadUrl` behavior (**2 h** TTL, `upsert: false`) on **non-prod** then prod project.
4. Update production `shopify.app.toml` **`network_access`** with exact Storage host(s); `shopify app deploy` (separate approval).
5. Deploy server + **theme extension assets** with direct-upload JS.
6. Set `APPROVEFY_DIRECT_UPLOAD=1` only after above; never auto-enable in production `.env` by default.
7. Optional: dedicated upload attempt pepper in Vercel.
8. Manual checklist §26 on preview including **25 MB** on **remote** Storage when available.
9. Monitor temp Storage growth + cleanup under abuse.
10. **Do not** advertise production **25 MB** readiness until all gates pass.

---

## 29. Updated feature-gap matrix

**Aggregate unchanged:** **26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN**

| Feature | Status after 13H.2 | Notes |
|---|---|---|
| **#26 Secure document uploads** | **COMPLETE** | Security-when-bytes-arrive unchanged. **Direct-upload architecture: COMPLETE (LOCAL).** Production **25 MB reliability** still blocked separately (Vercel legacy path + prod gates). |
| #5, #15, #18, #30 | **PARTIAL** | Unchanged |
| All other COMPLETE features | **COMPLETE** | Unchanged |

**Do not** upgrade #26 to “production 25 MB complete” or remove checkpoint §4A item 7 merely because local code and migration exist.

---

*End of Phase 13H.2 implementation report.*