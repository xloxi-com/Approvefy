# Approvefy V2 — Phase 13H: Secure Large-File Direct-Upload Architecture Proposal

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Nature:** Architecture audit + proposal **only** — no migration created, no implementation of migration-dependent paths, no production storage/DB access, no deploy.  
> **Installed stack (local evidence):** `@supabase/supabase-js` `^2.98.0`; Vercel (`vercel.json` region `sin1`, React Router framework); Shopify theme extension `registration-form`; app proxy `apps/customer-approval` → `/api`.  
> **Feature matrix:** Unchanged (**26 COMPLETE / 4 PARTIAL**). Feature **#26** remains COMPLETE for secure document handling once bytes reach the app; this proposal addresses the **production hosting body-limit** blocker that prevents advertised large uploads from succeeding on Vercel.

---

## 1. Baseline verification

| Check | Reported | Actual (this audit) |
|---|---|---|
| Branch | `feature/approvefy-v2` | Confirmed |
| Suite | 677/677 | Spot-check Phase 13G **13/13**; full suite not re-run this proposal-only phase |
| Migrations | 31/31 | **31/31** up to date (staging) |
| Storefront JS | 175,009 / 50,291 gzip | Confirmed |
| Storefront CSS | 44,157 / 8,199 gzip | Confirmed |
| Languages | 8 | Confirmed (`CORE_LANGUAGES`) |
| Uncommitted work | Preserve | Preserved; **no** commit/push |

Prior reports reviewed: accessibility/localization, locale coverage, conversion funnel, durable rate limit, feature gap audit, checkpoint (incl. existing Vercel body-limit note).

---

## 2. Official documentation reviewed

| Source | Finding used |
|---|---|
| [Vercel Functions limitations](https://vercel.com/docs/functions/limitations) | Default request body **4.5 MB**. Opt-in Public Beta **20 MiB** requires Fluid Compute + Performance **4 GB** memory + `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`. Edge remains 4.5 MB. Oversize → `FUNCTION_PAYLOAD_TOO_LARGE` / 413. |
| [Vercel changelog — 20 MiB bodies](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib) | Beta; project-wide env opt-in; not assumed enabled on production. |
| [Vercel KB — bypass body limit](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions) | Recommended pattern: **upload directly to storage**, not through the function. |
| [Supabase standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) | Multipart upload; recommends TUS for **> 6 MB**; supports **presigned** `createSignedUploadUrl` + `uploadToSignedUrl`. |
| [Supabase resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads) | TUS protocol; prefer `https://<project>.storage.supabase.co`; upload URL up to **24 h**; signed token via `x-signature`. |
| [Supabase upload FAQ](https://supabase.com/docs/guides/storage/uploads/faq) | **Signed upload expiry = 2 hours** (not arbitrary). Resumable+signed also **2 h** for the signature. Cannot revoke a single signed URL (rotate signing key). |
| [supabase-js `createSignedUploadUrl`](https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl) | Valid **2 hours**; SDK options are path + optional `upsert` — **no** documented `expiresIn` for upload tokens (unlike download `createSignedUrl`). |
| [Shopify declare network access](https://shopify.dev/docs/apps/build/security/storefront/declare-network-access) | Theme app extensions / app proxy apps must declare `allowed_sources` (required from **2026-12-08** for public apps). Exact HTTPS origins; wildcards allowed for subdomains you control. |
| [Shopify app configuration — `network_access`](https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration) | Do **not** list shared multi-tenant hosts like `https://s3.amazonaws.com`; use project-owned hosts. App proxy URL itself is not listed. |
| Shopify app proxy | Existing Approvefy proxy auth remains the authorization front door for storefront → app. |
| Shopify PCD / GDPR webhooks | Existing `customers/redact`, `shop/redact` subscriptions in `shopify.app.toml`. |
| [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Allowlist extensions/MIME; never trust client Content-Type; magic-byte validation; server-generated names; size limits; store outside webroot / separate host; antivirus/CDR **not** claimed unless implemented. |
| OWASP DoS guidance (general) | Bound upload authorizations, concurrent outstanding uploads, temporary storage growth; rate-limit authorization endpoints. |

**Do not assume** production has `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1` or Performance 4 GB memory. Even if enabled, **20 MiB < 25 MB** advertised max file size.

---

## 3. Existing upload architecture (code evidence)

### Lifecycle today

```text
Customer selects file
  → storefront JS client checks type/size (ALLOWED_TYPES JPG/PNG/PDF; max MB from field)
  → FileReader.readAsDataURL → base64 data URL stored in fileDataMap
  → on submit: FormData appends JSON { name, type, size, data: base64 } under custom_* / cti_*
  → POST /apps/customer-approval/... → api.register (app proxy authenticated)
  → assertContentLengthAllowed + parseRegistrationFormData (REGISTRATION_MAX_BODY_BYTES = 27 MiB)
  → planAllowsFileUpload(Premium)
  → Buffer.from(base64) → uploadFileToSupabase (magic-byte validate again) → storage:// or public URL
  → URLs written into registration customData
  → RegistrationFile metadata path available via uploadAndRecordRegistrationFile (tenant FK)
  → Merchant download: authenticated app routes + createSignedStorageUrl (TTL 15–300s)
  → GDPR / reject cleanup: deleteSupabaseFilesFromCustomData + RegistrationFile delete-before-registration
```

### Key constants / files

| Concern | Evidence |
|---|---|
| App body budget | `REGISTRATION_MAX_BODY_BYTES = 27 * 1024 * 1024` — `app/lib/registration-abuse.ts` (explicit Vercel note in comments) |
| Per-file max | `MAX_UPLOAD_BYTES = 25 * 1024 * 1024` — `app/lib/security.server.ts`; mirrored in `api.register.tsx` |
| Types | JPG / PNG / PDF — magic bytes `detectFileMagicMime`; client allowlist in `registration-form.js` |
| Count | Form Builder `maxFileCount` 1–20; zone `data-max-file-count` |
| Transport | **Base64 JSON inside multipart FormData** (not native `File` parts) — inflates ~**33%** vs raw bytes |
| Storage | Bucket default `b2b-uploads`; tenant path `tenants/<shopHash>/registrations/<uuid>.<ext>`; service-role server upload |
| Private mode | `APPROVEFY_STORAGE_PRIVATE_MODE=1` or `*-private` bucket → `storage://` refs; signed download URLs |
| Local staging | `APPROVEFY_LOCAL_STORAGE_DIR` private filesystem adapter |
| Plan gate | `planAllowsFileUpload` — Premium |
| Network declarations | `shopify.app.toml` `[network_access].allowed_sources` = flagcdn, Google Fonts, Nominatim — **no Supabase origin today** |
| Test Mode | Side-effect-free; no Storage writes (Phase 10) |
| Preview | Theme editor / designMode blocks real submit |

### Document ownership model today

- Durable claim: `RegistrationFile` (`shop` + `registrationId` composite FK, unique `(bucket, objectPath)`).
- No durable **pre-registration** upload-intent table exists.
- Temporary / abandoned base64 never reaches Storage unless `api.register` accepts the request.

### Feature #26 status

**No regression found** in magic-byte validation, tenant paths, authenticated downloads, or GDPR file cleanup relative to the COMPLETE local design.

**Production reliability gap (already recorded in checkpoint):** advertised **25 MB** uploads **cannot** be guaranteed through Vercel Functions because platform body limits are **4.5 MB** (default) or **≤ 20 MiB** (beta opt-in), and base64 encoding worsens payload size. That is a **hosting architecture blocker**, not a downgrade of #26’s security controls. **Matrix unchanged.**

---

## 4. Confirmed hosting limitation

| Layer | Limit | Implication |
|---|---|---|
| Vercel Function body (default) | **4.5 MB** | Most Premium file uploads fail in production with 413 before app code runs |
| Vercel large body beta | **20 MiB** (Fluid + 4 GB + env flag) | Still **below** 25 MB product max; not confirmed enabled on Approvefy production |
| App streamed body | **27 MB** | Correct for local/dev; **does not override** Vercel edge/function gate |
| Product file max | **25 MB** | Unreachable via proxied multipart/base64 on current hosting |
| Aggregate | Multiple files × base64 + form fields | Even more likely to exceed 4.5 MB |

**Why local success ≠ production:** Local Node/dev servers accept the 27 MB app budget. Vercel rejects oversized bodies at the platform layer.

**Preserve:** Small-file Premium uploads that fit under platform limits; all non-file registration paths; existing stored documents.

---

## 5. Architecture alternatives

| Option | Max practical size | Reliability | Hosting memory | Security | Bundle / deps | Shopify network | Verdict |
|---|---|---|---|---|---|---|---|
| **A. Keep multipart/base64 via Vercel** | ≤ ~3–4 MB practical (default); ≤ ~15 MB raw with beta+base64 overhead still awkward | Poor for large files | High (full body in function) | Existing magic-byte path OK | No new deps | No new origins | **Insufficient** for advertised 25 MB |
| **B. Supabase signed direct upload** (`createSignedUploadUrl` + `uploadToSignedUrl` / PUT) | Up to product 25 MB (Storage-side) | Good for ≤6 MB; OK for larger single PUT | Low on Vercel (authorize + verify only) | Strong if path server-minted + verify | Native `fetch` / supabase-js **server-only** for minting; browser uses returned URL/token — **no service role in browser** | Requires declaring project Storage HTTPS origin | **Recommended primary** |
| **C. Supabase resumable TUS + signed token** | Large files; chunked | Best for >6 MB / flaky networks | Low | Same as B + TUS concurrency rules | May need `tus-js-client` (**approval required**) or minimal TUS client | Same Storage origin (+ possibly `.storage.supabase.co`) | **Recommended for files > 6 MB** (phase-able) |
| **D. Other infra (Vercel Blob, new CDN)** | Varies | Good | Low | New vendor surface | New paid dependency | New origins | **Reject** unless Supabase blocked — prefer reuse of existing private bucket |

**Recommendation:** **B for all files, with C as an enhancement for >6 MB**, gated by feature flag. Reuse existing private `b2b-uploads` / private-mode bucket. Do **not** introduce a second paid storage provider.

---

## 6. Proposed upload lifecycle

### States (durable)

```text
authorized → uploaded → verified → claimed
                ↘ rejected
authorized → expired → cleaned
uploaded / verified (unclaimed) → expired → cleaned
```

### Steps

1. Customer selects file(s); client checks declared type/size/count (UX only).
2. For each file, storefront calls app-proxy **`POST /apps/customer-approval/upload-authorize`** (name TBD) with shop proxy auth, `formId`, stable `fieldKey`, declared MIME, declared byte size, original filename (sanitized server-side).
3. Server verifies: proxy shop, form ownership/enabled, Premium entitlement, field is `file_upload` and currently applicable (enabled; not conditionally excluded at authorize time as soft check), declared size ≤ field max ≤ 25 MB, count budget, durable rate limits, outstanding temp bytes/files caps.
4. Server creates `RegistrationUploadIntent` row + **server-generated** object path under `tenants/<shopHash>/uploads/tmp/<intentId>.<ext>` (or `/pending/`).
5. Server mints Supabase **signed upload** via service role (`createSignedUploadUrl`, `upsert: false`). Returns to client: `intentId`, `token`/`signedUrl`, `path` (informational), `expiresAt` (**≈ authorizeAt + 2h**, matching Supabase docs — **not** arbitrary).
6. Browser uploads **directly** to Supabase (standard signed PUT/uploadToSignedUrl; TUS+`x-signature` if flagged for large files). Progress UI local.
7. Client calls **`POST .../upload-verify`** with `intentId` only (no client-supplied path trust).
8. Server loads intent, checks not expired/claimed, **lists/downloads object metadata**, confirms size ≤ authorized, performs **bounded magic-byte read**, updates intent → `verified`.
9. Registration submit sends **small JSON references** `{ intentId }` (or opaque claim tokens) instead of base64.
10. In a short DB transaction: re-validate form/field/conditional applicability; atomically transition intents `verified` → `claimed` with `registrationId`; insert `RegistrationFile` rows; commit registration. **No** Storage I/O and **no** Shopify API calls inside that transaction.
11. Background/bounded cleanup deletes expired unclaimed objects + intent rows.

**Never trust** client “upload complete” alone. Verification is mandatory before claim.

---

## 7. Upload authorization design

| Requirement | Design |
|---|---|
| App proxy auth | Reuse existing register proxy verification; reject missing/invalid signature |
| Shop identity | Server-authoritative from proxy; ignore client shop spoof |
| Form ownership | `FormConfig` by id + shop; must be enabled |
| Field | Stable field identity; type `file_upload`; Premium `planAllowsFileUpload` |
| Declared MIME/size | Allowlist JPG/PNG/PDF; size ≤ field max ≤ `MAX_UPLOAD_BYTES` |
| Count / bytes budget | Per-field remaining slots; shop outstanding temp caps |
| Object identity | Server UUID path only; client cannot choose bucket/path |
| Permissions | Signed upload scoped to that exact path; `upsert: false` |
| Credentials | Service role **only on server**; browser receives signed token/URL only |
| Expiry | Document as **Supabase fixed ~2 hours** for signed upload tokens; align intent `expiresAt` to mint time + 2h (and refuse claim after expiry even if object exists) |

---

## 8. Database model proposal (not created)

Existing models are insufficient for safe temp ownership (`RegistrationFile` requires `registrationId`; rate-limit / analytics / FlowOutbox must not be overloaded).

### Proposed Prisma (additive)

```prisma
/// Temporary storefront upload authorization + verification (Phase 13H+).
/// Untrusted until verified; claimed rows link to Registration via claimRegistrationId.
model RegistrationUploadIntent {
  id                   String    @id @default(cuid())
  shop                 String
  formId               String
  /// Stable Form Builder field identity (not array index).
  fieldKey             String
  bucket               String
  objectPath           String
  originalFilename     String
  declaredMimeType     String
  declaredByteSize     Int
  /// authorized | uploaded | verified | claimed | rejected | expired | cleaned
  state                String    @default("authorized")
  authorizedAt         DateTime  @default(now())
  expiresAt            DateTime
  verifiedAt           DateTime?
  verifiedMimeType     String?
  verifiedByteSize     Int?
  sha256               String?
  claimRegistrationId  String?
  claimedAt            DateTime?
  cleanedAt            DateTime?
  createdAt            DateTime  @default(now())
  updatedAt            DateTime  @updatedAt

  @@unique([bucket, objectPath], map: "RegistrationUploadIntent_bucket_objectPath_key")
  @@index([shop, state, expiresAt], map: "RegistrationUploadIntent_shop_state_expires_idx")
  @@index([shop, formId, fieldKey, state], map: "RegistrationUploadIntent_shop_form_field_state_idx")
  @@index([claimRegistrationId, shop], map: "RegistrationUploadIntent_claim_shop_idx")
}
```

### Additive SQL sketch (future migration only)

```sql
-- CREATE TABLE "RegistrationUploadIntent" ( ... );
-- CREATE UNIQUE INDEX ... ON ("bucket", "objectPath");
-- CREATE INDEX ... ON ("shop", "state", "expiresAt");
-- Day-1: REVOKE ALL FROM PUBLIC; no broad anon grants; app role only.
```

**No migration file is created in this phase.**

---

## 9. Storage security model

- Keep / move toward **private** bucket (`APPROVEFY_STORAGE_PRIVATE_MODE` / private naming). **No** public bucket conversion.
- Deny public list/read/write; service role for mint + verify + cleanup only.
- Paths: `tenants/<shopHash>/uploads/tmp/<intentId>.<ext>` — unpredictable IDs; no user path segments.
- `upsert: false` to prevent overwrite races.
- Treat objects as untrusted until verify.
- Claimed documents may be **copied or renamed** into final `.../registrations/<uuid>.<ext>` **or** left in place with metadata-only claim — prefer **metadata claim + optional rename after commit** to avoid long transactions; if rename used, do it **after** DB claim with compensating cleanup on failure.
- Cross-shop isolation via shopHash prefix + intent.shop checks.

---

## 10. Server-side file verification (mandatory)

After client upload, **`upload-verify`**:

1. Load intent by `intentId` + shop; state ∈ {`authorized`,`uploaded`}; `now < expiresAt`.
2. Confirm object exists (Storage list/head or download).
3. Read **actual** byte size from Storage metadata; reject if `> declaredByteSize` or `> MAX_UPLOAD_BYTES` or `> field max`.
4. **Magic bytes:** perform a **bounded Range GET** (first 16–64 bytes) via Storage REST with service role (`Range: bytes=0-63`). Reuse `detectFileMagicMime`.  
   - If Range unsupported on the deployed Storage path, fall back to streaming download with early abort after N bytes (do **not** buffer full 25 MB into the function for signature-only checks).
5. Compare detected MIME to allowlist; optionally require match with declared MIME.
6. Optionally compute SHA-256 via streaming hash for claim integrity (memory-friendly stream; still avoid holding full file if possible).
7. Set `state=verified`, persist `verifiedMimeType`, `verifiedByteSize`, `sha256`.

**Full content verification:** Not required for JPG/PNG/PDF signature gate beyond magic bytes + size. **Malware scanning / CDR:** **not implemented** and **not claimed**.

---

## 11. Registration submission architecture

- `api.register` accepts `uploadIntentIds[]` (or per-field map) instead of base64 blobs when feature flag on.
- Server for each id: shop match; state=`verified`; not expired; fieldKey still on form; **conditional/country applicability** re-evaluated with submitted values; count limits; Premium.
- Hidden/`data-approvefy-cond-skip` fields: reject attached intents for those keys.
- Preserve existing validation, honeypot, durable rate limits, approval/Flow semantics.
- Legacy base64 path: remain for backward compatibility behind flag / until storefront assets propagate (see §19).

**Reject** client-provided `storage://` URLs or raw object paths as attachments.

---

## 12. Atomic document claim

Inside one short Postgres transaction:

1. Insert/update `Registration` (existing path).
2. `UPDATE RegistrationUploadIntent SET state='claimed', claimRegistrationId=$reg, claimedAt=now() WHERE id IN (...) AND shop=$shop AND state='verified' AND expiresAt > now() AND claimRegistrationId IS NULL` with row locks / `RETURNING`.
3. If row count ≠ expected → rollback (concurrent claim / expiry).
4. Insert `RegistrationFile` rows from verified metadata.
5. Commit.

**Outside** transaction: optional Storage rename; Shopify customer create; Flow enqueue (existing outbox patterns).

**Partial failures:**

- DB commit OK, rename fail → file still addressable at tmp path recorded in `RegistrationFile.objectPath`; retry rename in cleanup worker or leave path as-is.
- Verify OK, register fail → intent remains `verified` until expiry cleanup.
- Double submit / retry: same intent cannot be claimed twice (`claimRegistrationId` unique use + state guard).

---

## 13. Conditional logic & country requirements

- Authorize may allow upload when field is currently visible.
- At **verify** and especially at **claim**, re-run Phase 05 / 13D evaluators; if field no longer applicable → do **not** claim; leave intent for cleanup.
- Country change mid-form: previously uploaded docs for now-hidden required fields become non-attachable.
- Multi-step: intents survive step navigation; claim only on final successful register.
- Remove file in UI: call optional `upload-cancel` to mark rejected + schedule delete (or wait for expiry).
- Abandon: expiry cleanup.
- Form config change before submit: claim re-validates against **current** form snapshot used by register.
- **Never** authorize/upload from admin Live Preview or Test Registration Mode.

---

## 14. Durable rate limiting & abuse protection

Reuse `RateLimitBucket` (Phase 13B) with **low-cardinality** scopes:

| Scope | Purpose |
|---|---|
| `upload_auth_shop` | Cap authorize requests / shop / window |
| `upload_verify_shop` | Cap verify storms |
| `upload_auth_form` | Optional form-scoped burst |

Additional **DB-enforced** caps (not only RL):

- Max outstanding `authorized|uploaded|verified` intents per shop (e.g. tens, not thousands).
- Max outstanding temporary bytes per shop (sum `declaredByteSize`).
- Max intents per form session / field.

Failed verify increments verify RL; does not block unrelated non-file registrations (separate scopes from `register_shop`).

**Estimate:** 1–2 small upserts per authorize/verify — same order as existing durable register limits; negligible vs registration write path.

---

## 15. Temporary retention & cleanup

| Object | Retention |
|---|---|
| Signed token | ~2 h (Supabase) |
| Intent row | `expiresAt` = authorize + 2 h (+ small grace ≤ 15 min for in-flight verify) |
| Unclaimed Storage object | Delete after expiry + grace |
| Claimed | Never deleted by temp cleaner |
| Rejected / cancel | Delete ASAP in bounded batches |

**Cleanup strategy without production Cron:**

- Lazy cleanup on authorize (probabilistic / rate-limited batch per request).
- Reuse existing internal maintenance patterns where present (Flow outbox drain style) **behind inactive flags**.
- Optional future Cron — **not activated** in this phase.

Race: claim uses `expiresAt > now()` and state guards; cleaner only deletes `state IN (...)` AND `expiresAt < now() - grace` AND `claimRegistrationId IS NULL`.

---

## 16. GDPR & privacy

| Event | Behavior |
|---|---|
| Customer redact | Delete claimed `RegistrationFile` + Storage; delete open intents for that shop’s registrations / email-linked if any |
| Shop redact / uninstall | Existing shop wipe extended to `RegistrationUploadIntent` + tmp objects |
| Logging | Log intent ids / states only — **never** signed URLs, tokens, or file bytes |
| Analytics / Flow | **No** upload tokens or Storage URLs in payloads |
| Merchant access | Unchanged authenticated download + short-lived signed download URLs |
| Backups | Temp objects may appear in Storage backups until cleanup; claimed docs follow existing backup policy |

---

## 17. Shopify network access declarations

**Existing `allowed_sources`:**

```toml
https://flagcdn.com
https://fonts.googleapis.com
https://fonts.gstatic.com
https://nominatim.openstreetmap.org
```

**Proposed additions (require explicit owner approval before production deploy):**

| Origin | Why |
|---|---|
| `https://<project-ref>.supabase.co` | If signed upload URL host is API host |
| `https://<project-ref>.storage.supabase.co` | Recommended direct Storage hostname for large uploads |

Exact hosts must be taken from the shop’s configured `SUPABASE_URL` (derive storage host). Prefer **project-specific** origins (Shopify discourages shared multi-tenant cloud hosts).

**Also:**

- CORS: Supabase Storage signed upload endpoints must allow browser origins of merchant storefronts (Supabase project CORS config) — document as storage console prerequisite.
- CSP: fed by `allowed_sources` under Network access testing / future enforcement.
- App proxy authorize/verify stay on store origin → **no** proxy URL declaration needed.
- Theme assets remain undeclared (Shopify-hosted).

**Release step:** update `shopify.app.toml` → `shopify app deploy` **only when approved**. Do not activate new origins in this phase.

---

## 18. Storefront UX proposal

- Keep existing dropzone / progress / list UI patterns.
- Replace base64 staging with: select → authorize → direct upload (progress from `xhr`/`fetch` upload progress or TUS) → verify → mark chip “Uploaded”.
- Errors: size, type, auth, network, expired, verify fail — use eight storefront languages (new keys: `upload_authorizing`, `upload_uploading`, `upload_verifying`, `upload_failed`, `upload_expired`, `upload_remove`, etc.).
- Accessible: `aria-live` status on progress/success/failure; keyboard operable remove.
- Respect merchant appearance CSS.
- Lazy-load upload module **only if** form snapshot includes a `file_upload` field (no cost on forms without files).
- **No** large third-party uploader without approval; prefer native `fetch` for signed standard upload.

---

## 19. Backward compatibility

| Concern | Plan |
|---|---|
| Historical `RegistrationFile` / `storage://` / legacy URLs | Untouched; no rewrite |
| Merchant downloads | Existing routes remain |
| Older storefront JS | Keep base64 register path until asset deploy; server accepts **either** verified intent ids **or** legacy base64 while flag `APPROVEFY_DIRECT_UPLOAD=1` and during overlap window |
| Premium entitlement | Unchanged |
| Feature flag | Off by default in production until network origins + migration + CORS approved |
| Ordering | (1) staging migrate + private bucket CORS (2) server authorize/verify/claim behind flag (3) storefront asset with lazy upload (4) declare network origins + deploy (5) enable flag on preview store (6) production |

---

## 20. Performance & cost estimates

**Assumptions (labeled):** typical form 0–2 files; median file ≪ 5 MB; authorize+verify only when file fields present.

| Metric | Estimate |
|---|---|
| Storefront JS | **+3–8 KB gzip** for signed upload helper; **+15–40 KB gzip** if `tus-js-client` approved for large files — prefer phase without TUS first |
| Storefront CSS | ~0–1 KB |
| Extra requests / file | 1 authorize + 1 Storage upload + 1 verify; register body **small** |
| Forms without files | **0** upload requests if lazy-gated |
| Vercel memory | Large drop vs buffering 25 MB / base64 |
| DB | +1 insert authorize, +1 update verify, +1 update claim; cleanup batches |
| Temp storage growth | Bounded by shop caps × 2 h retention |
| Cost | Supabase Storage egress/ops scale with uploads; Vercel invocation cost falls for large-file path. **No invented $ figures.** |

---

## 21. Hosting / storage cost implications

- Shifts bytes from Vercel Function ingress to Supabase Storage ingress (appropriate).
- Temporary unclaimed objects add short-lived storage until cleanup.
- Abuse caps required to prevent authorization spam filling the bucket.
- Enabling Vercel 20 MiB beta alone is **not** a substitute (still < 25 MB; still holds body in function; still base64-inflated if legacy path kept).

---

## 22. Regression testing plan (future implementation)

Preserve **all 677** existing tests; add suites for:

- Valid authorize / verify / claim  
- Invalid proxy auth; cross-shop form; invalid field; non-Premium  
- Oversized declared vs actual; MIME spoof; bad magic bytes  
- Invalid/expired/replayed intent; path tampering  
- Duplicate / concurrent claim  
- Registration retry; hidden/conditional/country exclusion  
- Multi-step; failed registration cleanup; expiry cleanup race  
- Claimed doc preservation; GDPR wipe; Storage/DB outage behavior  
- Rate limits; no service role / signed URL in analytics  
- Preview & Test Mode isolation  
- Legacy base64 compatibility; download compatibility  
- i18n upload strings; bundle size gate for forms without files  

---

## 23. Production release prerequisites (not performed)

1. Owner approval of this architecture.  
2. Additive migration for `RegistrationUploadIntent` on staging → later production.  
3. Private bucket + CORS for storefront origins.  
4. Confirm Supabase signed upload behavior on **hosted** project (2 h expiry).  
5. Env: no new secrets strictly required if service role already present; optional `APPROVEFY_DIRECT_UPLOAD` flag.  
6. `shopify.app.toml` `allowed_sources` update + app deploy.  
7. Storefront asset deploy with lazy upload.  
8. Cleanup strategy (lazy + optional Cron later).  
9. Preview-store manual upload at 5 / 10 / 25 MB.  
10. Rollback: flag off → legacy base64 (still subject to Vercel limit).  

---

## 24. Required approvals

| Approval | Why |
|---|---|
| Architecture accept / reject | Gates any implementation phase |
| Database migration (staging then prod) | New intent table |
| Shopify `allowed_sources` change + deploy | New Supabase Storage origins |
| Supabase CORS / private bucket settings | Browser direct upload |
| Optional `tus-js-client` (or equivalent) dependency | Only if >6 MB resumable phase approved |
| Production feature flag enable | After preview verification |
| Production Cron (optional later) | Not required for MVP cleanup |

---

## Summary recommendation

**Adopt Supabase signed direct uploads into the existing private bucket**, with a new `RegistrationUploadIntent` table, app-proxy authorize/verify endpoints, mandatory server-side size + magic-byte verification, atomic claim into `RegistrationFile`, durable rate limits, and Shopify network-origin declarations — behind a feature flag.

**Do not** rely on Vercel’s 20 MiB beta to meet the 25 MB product promise.  
**Do not** change the 30-feature matrix for this proposal.  
**Recorded production blocker:** large Premium document uploads via current base64→`api.register` path are **not production-safe** under Vercel’s request body limits.

---

*End of Phase 13H proposal.*
