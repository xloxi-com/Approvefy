# Approvefy V2 — Technical Compliance Evidence (read-only)

> **Updated:** 2026-12-08 (production security evidence collection)  
> **Method:** Repository inspection; local `.env` **presence/host metadata only** (no secret values printed); Supabase Storage `getBucket` metadata; read-only Prisma `$queryRaw` against configured DB for `_prisma_migrations` + table-name existence; off-repo AFYENC1 checksum verify; GitHub Deployments API; official vendor docs.  
> **No** writes, env changes, key rotation, migrations, publishes, commits, or PII queries.

## Important scope note

Local `.env` in this workspace points at the **production Supabase project** (`*.supabase.co`, region `ap-southeast-1`). Probes below therefore reflect that database/storage. They do **not** prove Vercel Production environment variable values (CLI session is linked to a different Vercel account/team without the Approvefy project).

Production GitHub Deployment tip: latest `vercel[bot]` Production deploy remains **`871f329`** (2026-09-07) — Phase 17/18 code is **not** on that tip.

---

## Proposed owner policy targets — NOT YET APPROVED

Do **not** treat as implemented or owner-approved controls:

| Target | Proposed value |
|---|---|
| Refunds / cancellation | Shopify Billing terms, subject to law + existing merchant commitments |
| Merchant DPA | Explicit in-app acceptance |
| Crisp | Prohibit sharing protected customer data |
| Subprocessor notice | 30 days |
| Staff MFA | Mandatory |
| Staff access review | Every 90 days |
| Backup target | Daily |
| RPO | 24 hours |
| RTO | 8 hours |
| Restore testing | Every 90 days |
| Production retention cleanup | Dry-run only |

**Still unresolved until counsel/owner confirm:** governing law, international transfer mechanisms, liability clauses, counsel approval.

---

## Evidence results

### Vercel

| Item | Status | Evidence |
|---|---|---|
| Functions region (repo) | **VERIFIED** | `vercel.json` → `"regions": ["sin1"]` |
| Production deploy tip | **VERIFIED (stale)** | GitHub Deployments: Production `871f329` @ 2026-09-07 |
| Plan / team / contracting entity | **NOT VERIFIED** | `vercel` CLI logged in as `alonenirojan-8483`; project list has **no** Approvefy; cannot `env ls` production |
| Provider encryption / TLS | **PROVIDER DOCS** | Vercel AES-256 at rest; TLS in transit |

**Manual steps:** Vercel Dashboard → team that owns `approvefy.vercel.app` → Project → Settings → General (plan/team) → Environment Variables (Production) → Functions region. Screenshot for review packet; do not paste secret values into chat/docs.

### Encryption key / DSAR

| Item | Status | Evidence |
|---|---|---|
| `APPROVEFY_ENCRYPTION_KEY` in local `.env` | **NOT SET** | Presence probe: `set=false` |
| Fallback key material locally | **PRESENT** | `SHOPIFY_API_SECRET` set, length **38** (≥16) — value not disclosed |
| Code requirements | **VERIFIED** | `crypto.server.ts`: dedicated key preferred; else `SHOPIFY_API_SECRET` ≥16; AES-256-GCM `enc:v2` + purpose `gdpr-dsar`; no hardcoded fallback string |
| Staging/unit DSAR tests | **USE TEST KEY** | `phase17-pcd-privacy-controls.test.mjs` sets `APPROVEFY_ENCRYPTION_KEY \|\| "phase17-pcd-test-encryption-key-0123456789"` (and similar in phase18 tests) — **not** production keys |
| Production Vercel `APPROVEFY_ENCRYPTION_KEY` | **NOT VERIFIED** | Wrong Vercel CLI account; no env listing |

**DSAR key-management requirement (code):** Production should set dedicated `APPROVEFY_ENCRYPTION_KEY` (≥16) for SMTP + DSAR; webhook still ACKs if encrypt unavailable, but merchant package staging fails closed on missing key.

### Resend

| Item | Status | Evidence |
|---|---|---|
| Local Resend env present | **PARTIAL** | `RESEND_API_KEY` set (len 36); `RESEND_FROM_EMAIL` set (len 21) — values not disclosed |
| Production Vercel Resend | **NOT VERIFIED** | Needs Dashboard on correct team |
| Code path | **VERIFIED** | `gdpr-data-request.server.ts` → Resend HTTP; returns `RESEND_NOT_CONFIGURED` if missing |

### Supabase DB / storage / TLS / migrations

| Item | Status | Evidence |
|---|---|---|
| Region | **VERIFIED** | Pooler host `aws-1-ap-southeast-1.pooler.supabase.com` |
| TLS to Postgres | **VERIFIED** | `SHOW ssl` → `on` (read-only session) |
| Provider encryption at rest | **PROVIDER DOCS** | Supabase AES-256 for data + backups |
| Plan / PITR / backup retention | **NOT VERIFIED** | Needs Supabase Dashboard |
| `b2b-uploads` public flag | **FAIL (public=true)** | `storage.getBucket('b2b-uploads')` → `bucket_public=true` (metadata only; no object bodies) |
| Prisma migrations applied | **VERIFIED = 26** | Read-only count on `_prisma_migrations` |
| Phase 17/18 privacy tables | **NONE on this DB** | `PersonalDataAccessLog`, `GdprDataRequestDelivery`, `MerchantAgreementAcceptance` absent |
| Staging contrast | Staging **35/35** with Phase 17/18 | Isolated `approvefy_v2_staging` |

**Manual steps (Supabase):** Project Settings → General (region/plan) → Database → Backups (daily/PITR) → Storage → `b2b-uploads` → make private **only when owner authorizes a change** (this session did **not** change it) → Authentication/Logs for audit log retention.

### GDPR webhooks

| Item | Status | Evidence |
|---|---|---|
| Subscription topics + URI in prod TOML | **VERIFIED** | `shopify.app.toml` compliance_topics → `https://approvefy.vercel.app/api/webhooks` |
| Live Partner Dashboard delivery health | **NOT VERIFIED** | Needs Shopify Partner → App → Webhooks |
| Phase 17 DSAR encrypt path on prod deploy | **NOT VERIFIED / NOT DEPLOYED** | Prod tip pre-dates Phase 17/18; DB lacks privacy tables |

### Backups (off-repo AFYENC1)

| Item | Status | Evidence |
|---|---|---|
| PG encrypted backup present | **VERIFIED** | `pg-backup-2026-12-03T23-23-29Z` (`*.afyenc` + toc) |
| PG SHA-256 | **VERIFIED 3/3 OK** | Matches `SHA256SUMS.txt` |
| Storage encrypted backup | **VERIFIED** | `storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads` |
| Storage SHA-256 | **VERIFIED 5/5 OK** | Matches `SHA256SUMS.txt` |
| Ongoing provider backup + restore drill cadence | **NOT VERIFIED** | Owner; Phase 02D restore rehearsal is historical engineering evidence |

### Staff access / MFA / audit logs / vendor DPAs

| Item | Status | Evidence |
|---|---|---|
| Publisher MFA enabled | **NOT VERIFIED** | Org console attestation required |
| Provider audit-log retention | **NOT VERIFIED** | Vercel/Supabase/GitHub audit settings |
| Vercel DPA (public text) | **AVAILABLE (URL)** | https://vercel.com/legal/dpa — **signed acceptance by XLOXI NOT VERIFIED** |
| Supabase DPA (public text) | **AVAILABLE (URL)** | https://supabase.com/legal/customer-resources/data-processing-addendum — acceptance **NOT VERIFIED** |
| Resend DPA (public text) | **AVAILABLE (URL)** | https://resend.com/legal/dpa — acceptance **NOT VERIFIED** |
| Crisp DPA | **DASHBOARD** | Download/sign in Crisp → Settings → Workspace Settings → Data, Limits & Legal — **NOT VERIFIED** |

### Product controls (staging code; production Phase 17/18 undeployed)

| Item | Status |
|---|---|
| Personal data access logging | Staging **VERIFIED**; prod tables **absent** |
| Auto-approval opt-out | Staging **VERIFIED**; prod deploy gated |
| Retention dry-run default | Staging **VERIFIED**; prod execute must stay off until approved |

---

## Concise requirement table

| Requirement | Status | Evidence | Exact remaining owner action | Release blocker? |
|---|---|---|---|---|
| Vercel region | **VERIFIED** | `vercel.json` `sin1` | Confirm Dashboard matches repo | Soft |
| Vercel plan / entity | **NOT VERIFIED** | Wrong CLI team | Open Approvefy Vercel team → Settings; record plan | Soft (review evidence) |
| Prod `APPROVEFY_ENCRYPTION_KEY` | **NOT VERIFIED** | Local dedicated key unset; Vercel env inaccessible | In Vercel Production env: confirm dedicated key set (≥16); do not paste value | **Yes** (DSAR/SMTP hygiene) |
| Encryption strength / DSAR purpose | **VERIFIED** (code) | AES-256-GCM `enc:v2` / `gdpr-dsar` | Prefer dedicated prod key over API secret fallback | Soft if secret≥16 present |
| Staging DSAR test key | **VERIFIED** (test-only) | Hardcoded test key in phase17/18 tests | None (expected) | No |
| Prod Resend | **NOT VERIFIED** | Local keys only | Confirm Production `RESEND_*` or document SMTP-only / notify-error | Soft (DSAR notices) |
| Supabase region | **VERIFIED** | `ap-southeast-1` | None | No |
| DB TLS | **VERIFIED** | `SHOW ssl=on` | Optionally enforce SSL-only in Dashboard | Soft |
| DB encryption at rest | **PROVIDER DOCS** | Supabase AES-256 docs | Attach project attestation screenshot | Review |
| Supabase plan / PITR / backups | **NOT VERIFIED** | — | Dashboard → Backups; record plan/PITR | Review / release hygiene |
| Storage bucket private | **FAIL** | `b2b-uploads` **public=true** | Owner-authorized: set bucket private + CDN purge; do **not** change in this session | **Yes** (PCD / hotfix backlog) |
| Prod migrations / Phase 17–18 | **VERIFIED gap** | **26** migrations; privacy tables **NONE** | Authorize backup + migrate to 35 per release plan | **Yes** (PCD features) |
| GDPR webhook URI config | **VERIFIED** | prod TOML compliance topics | Confirm Partner delivery metrics | Soft |
| Prod DSAR path live | **NOT VERIFIED** | Undeployed / no tables | Deploy Phase 17/18 after migrate | **Yes** for PCD review |
| AFYENC1 backup checksums | **VERIFIED** | PG 3/3 + Storage 5/5 SHA-256 OK | Keep passphrase offline; schedule next drill | Soft |
| Restore cadence / RPO/RTO | **NOT VERIFIED** | Proposed 24h/8h/90d **not approved** | Approve targets + run/attest drill | Review |
| Staff MFA / 90d access review | **NOT VERIFIED** | Proposed **not approved** | Attest MFA + review process | Review |
| Provider audit logs | **NOT VERIFIED** | — | Enable/retain Vercel/Supabase/GitHub audit logs | Review |
| Vendor DPAs on file | **PARTIAL** | Public DPA URLs exist; Crisp in-app; XLOXI acceptance **NOT VERIFIED** | Confirm signed/accepted per vendor | Review |
| Crisp no-PCD policy | **NOT VERIFIED** | Proposed prohibit **not approved** | Approve + brief staff | Soft / review |
| Prod retention execute | **NOT VERIFIED** | Proposed dry-run-only **not approved** | Keep execute off until separate approval | Soft (do not enable) |

---

## Manual dashboard checklist (when CLI access unavailable)

1. **Vercel (Approvefy team):** Project → Settings → Environment Variables (Production): tick presence of `APPROVEFY_ENCRYPTION_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, Supabase keys — record **names only**.  
2. **Supabase:** Settings → Subscription (plan); Database → Backups (PITR?); Storage → `b2b-uploads` → Public toggle (currently true); Reports/Logs retention.  
3. **Shopify Partner:** Apps → Approvefy → Webhooks / GDPR delivery health for the three compliance topics.  
4. **Crisp:** Settings → Workspace Settings → Data, Limits & Legal → Contract Agreements.  
5. **Org MFA:** Shopify Partner, GitHub, Vercel, Supabase account security pages.

---

## Email/Phone Level 2

Still a separate Shopify permission gate (`ACCESS_DENIED` on last probe). Not expanded in this evidence pass.
