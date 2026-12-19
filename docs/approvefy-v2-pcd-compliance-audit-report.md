# Approvefy — Protected Customer Data Compliance & API Access Audit

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Live probe store:** `test-kqnmlfaz.myshopify.com` (isolated staging offline Admin GraphQL 2026-10)  
> **App client_id (prod + staging TOML):** `d915bdc3b1b08393f68636970989c5e8`  
> **Method:** Code inspection + terminal + live Admin GraphQL only. No browser/CDP. No production DB queries. No commit/push/deploy/review submission.  
> **Artifacts:** `docs/_generated-pcd-level2-probe.json`, `docs/_generated-pcd-config-inspect.json`

---

## Final recommendation

### **NOT READY** for Shopify Protected Customer Data review submission

Blockers that must be closed before answering “Yes” honestly on Level 2 review:

1. **Email + Phone Level 2 fields** return `ACCESS_DENIED` on live Admin GraphQL (Partner Dashboard field approval incomplete for this app).
2. **`customers/data_request`** acknowledges but **does not send stored customer data to the merchant** (Shopify mandatory privacy requirement).
3. **Privacy policy** in-repo is a **draft with legal-entity / date placeholders** — not review-ready as a merchant agreement.
4. **No security incident response policy** document found in the repository.
5. **No access log of who viewed protected customer data** (ApprovalAuditLog deliberately strips PII and records workflow events only).

Do **not** submit PCD review claiming full Level 1+2 compliance until the gaps below are remediated or consciously scoped with accurate questionnaire answers + evidence packs.

---

## Live API Level 2 field access (test-kqnmlfaz)

Probe: `scripts/staging/phase17-pcd-level2-probe.cjs`  
Customer object: **readable**. Tags: **readable**. Errors use official `ACCESS_DENIED` wording.

| Field | Live read-back | Status | Evidence |
|---|---|---|---|
| Customer object | Readable | **PASS** | `pcd.customer_object_access` |
| Name (`firstName`/`lastName`) | Readable (redacted sample only) | **PASS** | No ACCESS_DENIED; value present |
| Address (`defaultAddress` lines/city/zip) | Readable | **PASS** | No ACCESS_DENIED; value present |
| Email (`email` / `defaultEmailAddress.emailAddress`) | Redacted | **BLOCKED** | `This app is not approved to use the email/emailAddress field` |
| Phone (`phone`) | Redacted | **BLOCKED** | `This app is not approved to use the phone field` |

**Implication:** Name + Address Level 2 fields appear granted for this app; **Email + Phone are not**. Same `client_id` is used in production `shopify.app.toml` and staging-dev — treat this as **app-wide**, not staging-only.

**Production API:** Live GraphQL against production merchant shops was **not** executed (would risk real customer PII). Production TOML scopes + compliance webhook URI were inspected read-only. PCD field gates follow the Partner app record for `d915bdc3…`, so email/phone denial observed on the authorized dev store applies until Dashboard access is saved for those fields.

---

## The 16 data-protection questionnaire requirements

Source: [Work with protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data) — Level 1 (9) + Level 2 (7).

Legend for **Implementation status:** PASS / FAIL / BLOCKED / NOT VERIFIED  
**Recommended answer** = what you should select on the Partner/Dev Dashboard questionnaire **today** (honest).

### Level 1

| # | Requirement | Impl status | Recommended answer | Evidence / gap |
|---|---|---|---|---|
| 1 | Process only minimum personal data required | **PASS** (with merchant risk) | **Yes** | App purpose is registration/approval; form builder lets merchants add fields — document minimization guidance for merchants. Do not request unused Shopify scopes beyond need. |
| 2 | Inform merchants what data you process and why | **FAIL** | **No** (until published) | `docs/privacy-policy.md` exists but has placeholders (`[Insert date]`, `[Company legal name]`, address). Privacy does **not** claim encryption at rest. Publish a finalized policy URL on the App Store listing before answering Yes. |
| 3 | Limit processing to stated purposes | **PASS** | **Yes** | Processing paths are registration, approval, tags, B2B company, optional marketing consent sync, optional analytics (consent-gated). No advertising/resale pipeline found. |
| 4 | Respect customer consent decisions where applicable | **PASS** | **Yes** | Marketing opt-ins (`app/lib/marketing-consent.ts`) synced to Shopify consent APIs; Phase 13F.2 analytics consent-gated. Core registration is merchant-configured collection (merchant controller). |
| 5 | Respect opt-out of data sale / similar sharing | **PASS** | **Yes** / sale = **No** | Policy: “We do **not** sell…”. No data-broker integration found. If asked “Do you sell?”, answer **No**; opt-out mechanism **N/A** if you never sell/share for sale. |
| 6 | Automated decision-making opt-out (legal/significant effects) | **FAIL** | **No** (or **N/A** only if you disable auto-approval for reviewed distribution) | Auto-approval exists (`approvalMode: auto` / automatic rules in `api.register.tsx`). Checkout gating can be significant. **Customers cannot opt out** of automated approval themselves; only merchant can switch to manual. No end-customer opt-out UI. |
| 7 | Privacy / data protection agreements with merchants | **FAIL** | **No** | Draft privacy policy only; no signed DPA template / in-app acceptance evidence found. |
| 8 | Apply retention periods | **PARTIAL → treat as FAIL for “fully met”** | **No** (until documented TTLs + enforcement) | Analytics sessions: 90d; form revisions: 30d; GDPR `shop/redact` / `customers/redact` delete. Registration PII has **no fixed TTL** while installed — “as long as needed” only. |
| 9 | Encrypt data at rest and in transit | **PARTIAL** | **Yes** only if you document provider disk encryption + TLS; else **No** | **Transit:** HTTPS / Vercel TLS — **PASS**. **App-level at rest:** SMTP secrets via AES-256-GCM (`app/lib/crypto.server.ts`) — **PASS** for secrets. **Registration email/phone/name/address/customData are plaintext columns** in Postgres (`prisma/schema.prisma`) — **not** app-encrypted. Supabase/Vercel volume encryption: **NOT VERIFIED** in this audit (ops attestation required). Privacy policy does **not** claim at-rest encryption. |

### Level 2

| # | Requirement | Impl status | Recommended answer | Evidence / gap |
|---|---|---|---|---|
| 10 | Encrypt data backups | **PASS** (ops evidence) / prod automation **NOT VERIFIED** | **Yes** with backup runbook evidence | Off-repo `AFYENC1` AES-256-GCM + scrypt backups documented (Phase 02D checkpoint). Confirm ongoing Supabase/Vercel backup encryption with provider attestation for review packet. |
| 11 | Keep test and production data separate | **PASS** (process) / **RISK** | **Yes** | Isolated staging DB `127.0.0.1:55433/approvefy_v2_staging`, `run-isolated.cjs` / `run-shopify-dev-isolated.cjs` scrub prod env. **Risk:** workspace `.env` contains production `DATABASE_URL` — discipline required; never load into PCD probes. |
| 12 | Data loss prevention strategy | **FAIL** | **No** | Technical scraps exist (audit metadata PII strip, secret redaction, scope minimization) but **no DLP policy/standard** document. |
| 13 | Limit staff access to protected customer data | **NOT VERIFIED** | **No** until documented | No staff RBAC / least-privilege policy in repo. Access is via Shopify Admin (merchant) + Partner/Vercel/Supabase consoles (publisher). Need org access inventory for review. |
| 14 | Require strong passwords for staff accounts | **NOT VERIFIED** | **Yes** only if org SSO/password policy attested | App has no separate staff login (Shopify session). Publisher accounts (GitHub, Vercel, Supabase, Partner) are **owner-controlled** — not verified here. |
| 15 | Keep an access log to protected customer data | **FAIL** | **No** | `ApprovalAuditLog` is append-only **workflow** audit and **explicitly strips email/phone/name/address** (`approval-audit.server.ts`). No log of merchant/staff **reads** of Registration PII. |
| 16 | Security incident response policy | **FAIL** | **No** | No incident-response / breach playbook found under `docs/` (search for incident/breach empty). |

---

## Mandatory GDPR / privacy webhooks

| Topic | Configured (prod TOML) | Handler | Status | Notes |
|---|---|---|---|---|
| `customers/data_request` | Yes → `https://approvefy.vercel.app/api/webhooks` | `gdpr-compliance.server.ts` | **FAIL** (fulfillment) | Counts matches only; Shopify requires finding stored personal data and **sending it to the store owner** (not in webhook body). |
| `customers/redact` | Yes | Same | **PASS** (code + tests) | Deletes Registration + files + audit + upload intents; Storage cleanup; idempotent. |
| `shop/redact` | Yes | Same | **PASS** (code + tests) | Shop-wide wipe path including sessions/leases/analytics (per implementation). |
| HMAC verify | — | `verifyShopifyWebhookHmac` | **PASS** (code) | Rejects invalid HMAC with 401 path in request handler. |
| Live webhook delivery to prod | — | — | **NOT VERIFIED** | No production webhook fire in this audit. |

Privacy law compliance reference: [Privacy law compliance](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance).

---

## Production vs staging (read-only)

| Check | Result |
|---|---|
| Prod `shopify.app.toml` compliance topics present | **PASS** |
| Prod compliance URI points at Vercel `/api/webhooks` | **PASS** (config) |
| Staging TOML also lists compliance topics | **PASS** |
| Same Shopify `client_id` for prod + staging-dev | **PASS** (identity) / means PCD field gates are shared |
| Production Postgres PII queried | **NOT VERIFIED** (intentionally skipped — real customer data) |
| Assume staging fixes are in production | **Forbidden** — note many V2 migrations are staging-only per checkpoint; GDPR handler code is in the shared app tree deployed via Vercel when that commit is live |

---

## Security risks & unsupported claims

| Risk / claim | Assessment |
|---|---|
| “We have Level 2 email/phone access” | **Unsupported** — live `ACCESS_DENIED` |
| “Privacy policy is complete for merchants” | **Unsupported** — placeholders remain |
| “customers/data_request fully compliant” | **Unsupported** — no merchant export/send path |
| “PII encrypted at rest by the app” | **Unsupported** for Registration rows (plaintext) |
| “Access to customer data is logged” | **Unsupported** — audit log is not a PII access log |
| “Incident response policy in place” | **Unsupported** — missing document |
| “Customers can opt out of automated approval” | **Unsupported** — merchant-only control |
| Backup encryption for disaster recovery | **Supported** by Phase 02D ops docs (keep evidence pack for review) |
| Test/prod separation for V2 work | **Supported** by isolated runners (guard against `.env` footguns) |

---

## Recommended Partner Dashboard answers (today)

Use these until remediations land. Prefer honesty over optimistic Yes.

| Questionnaire theme | Answer now |
|---|---|
| Collect/process protected customer data? | **Yes** (registrations + Shopify Customer APIs) |
| Need Name field? | **Yes** — live read **PASS** |
| Need Address field? | **Yes** — live read **PASS** |
| Need Email field? | **Yes** (functionally required) — access **not yet granted**; complete Access request before relying on SELECT |
| Need Phone field? | **Yes** (functionally required when forms collect phone) — access **not yet granted** |
| Minimum data / purpose limitation / no sale | **Yes** / **Yes** / **No (we do not sell)** |
| Consent respected where applicable | **Yes** (marketing + analytics) |
| Automated decision opt-out | **No** (until customer or explicit product opt-out exists, or auto-approval disabled for storefront) |
| Merchant privacy agreement published | **No** (finalize + publish URL first) |
| Retention periods enforced | **No** / partial — document Registration TTL or justify install-lifetime + redact webhooks |
| Encrypt transit | **Yes** |
| Encrypt at rest | **Yes** only with provider attestation; disclose app does not field-encrypt Registration PII |
| Backup encryption | **Yes** (with AFYENC1 / provider evidence) |
| Test/prod separation | **Yes** |
| DLP strategy | **No** until written |
| Limit staff access | **No** until documented controls |
| Strong staff passwords | **Yes** if org policy attested; else **No** |
| Access logs for PCD | **No** |
| Incident response policy | **No** |

---

## Remediation checklist (before READY)

1. Dev Dashboard → Access requests → Protected customer data → enable **Email** + **Phone** (and confirm Name/Address) → Save (steps 1–6). Re-run `phase17-pcd-level2-probe.cjs` until email/phone **PASS**.
2. Implement `customers/data_request` fulfillment: locate Registration (+ files metadata) and **email/export to the merchant**; keep webhook response as 200 ack only.
3. Finalize and publish privacy policy (remove placeholders; add at-rest/retention specifics); link on App Store / Partner listing.
4. Add written **incident response** + **DLP** + **staff access** policies (even short ops runbooks).
5. Add **PCD access logging** for admin views/exports of Registration PII (who/when/shop/registrationId — avoid logging raw email/phone values if possible, or protect logs).
6. Decide auto-approval: ship customer/merchant-visible opt-out **or** keep manual-only for reviewed distribution and answer N/A/No accurately.
7. Document Registration retention (TTL job or explicit “retained while installed; deleted on redact/uninstall”).
8. Assemble review evidence pack: probe JSON, webhook tests, backup encryption checksums, provider encryption attestations.

---

## Verdict summary table

| Area | Status |
|---|---|
| Live Name SELECT | **PASS** |
| Live Address SELECT | **PASS** |
| Live Email SELECT | **BLOCKED** |
| Live Phone SELECT | **BLOCKED** |
| GDPR redact webhooks (code) | **PASS** |
| GDPR data_request fulfillment | **FAIL** |
| Privacy policy publish-ready | **FAIL** |
| Encryption in transit | **PASS** |
| App-level PII at-rest encryption | **FAIL** |
| Backup encryption (documented ops) | **PASS** |
| Test/prod separation (V2 tooling) | **PASS** |
| Access logging of PCD reads | **FAIL** |
| Incident response policy | **FAIL** |
| Automated approval customer opt-out | **FAIL** |
| Production live PII API | **NOT VERIFIED** (by design) |
| **READY for PCD review?** | **NOT READY** |

---

## Additional corroboration (repo deep-dive)

Cross-check from independent code/docs pass ([PCD repo evidence](8484bdf9-eb1d-4e94-aa3e-fcd0be8dd48c)) — does **not** change the **NOT READY** verdict:

| Finding | Impact |
|---|---|
| Staging compliance URI is `/webhooks/compliance` (prod: absolute `https://approvefy.vercel.app/api/webhooks`); both handlers call the same `handleShopifyComplianceRequest` | Config difference only; fulfillment gap on `data_request` remains |
| `crypto.server.ts` purposes cover SMTP / registration-password secrets only — not Registration identity columns | Reinforces at-rest **PARTIAL** |
| `Registration` has no RLS in migrations; newer tables (`ApprovalAuditLog`, `RegistrationFile`, analytics) do | Any shop staff with embedded-app access can view/export PCD |
| `app/routes/app.export-customers.tsx` CSV export has no `appendApprovalAuditLog` / access-log write | Reinforces access-log **FAIL** |
| `docs/terms-of-service.md` also carries placeholders alongside privacy draft | Merchant agreement packaging still incomplete |
| No CCPA “Do Not Sell/Share” preference endpoint (policy says no sale) | Keep sale answer **No**; dedicated opt-out UX still N/A unless you later share for sale |

---

*This audit is technical evidence for the publisher. It is not legal advice. Have counsel review questionnaire answers and policies before submission.*
