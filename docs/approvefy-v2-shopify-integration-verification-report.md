# Approvefy V2 — Phase 13J Shopify Integration Compatibility & Controlled Live Verification Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (uncommitted work preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com` only  
> **Shopify Dev MCP:** unavailable (`plugin-shopify-plugin-shopify` namespace error) — docs reviewed via official shopify.dev + local Shopify skill  
> **Scope:** Verification + minimal confirmed bug fixes; **no** new features, migrations, dependencies, scopes, or network origins

---

## Evidence classification legend

| Label | Meaning |
|---|---|
| **Code implemented** | Present in repository on this branch |
| **Locally tested** | Isolated suite / staging PG / mocked GraphQL |
| **Live development verified** | Confirmed against `test-kqnmlfaz` Admin / Flow / storefront |
| **Production verified** | Confirmed on production merchants — **none this phase** |

---

## 1. Baseline verification

| Check | Reported (13I) | Actual (13J) | Verdict |
|---|---|---|---|
| Branch | `feature/approvefy-v2` | `feature/approvefy-v2` | PASS |
| Staging migrations | 32/32 | **32/32** (`approvefy_v2_staging` @ `127.0.0.1:55433`) | PASS |
| Main storefront JS | 179,934 / 51,041 gzip | **179,934 / 51,041** gzip (SHA `ece48af1ab90a6b4…`) | PASS |
| Lazy upload JS | 5,377 / 2,161 gzip | **5,377 / 2,161** gzip (SHA `3d13a595859b9a6b…`) | PASS |
| Storefront CSS | 44,157 / 8,199 gzip | **44,157 / 8,199** gzip (SHA `539261235e7dbe1b…`) | PASS |
| Feature matrix | 26 COMPLETE / 4 PARTIAL | **26 / 4 / 0 / 0** (#5, #15, #18, #30 PARTIAL) | PASS |
| Suite baseline | 705/705 | **725/725** (705 + 20 Phase 13J) | PASS |

Uncommitted dirty tree preserved (no commit).

---

## 2. Authorization boundaries (development environment)

| Item | Evidence | Status |
|---|---|---|
| Authorized store | `test-kqnmlfaz.myshopify.com` | Configured in `shopify.app.staging-dev.toml` + isolated preview scripts |
| Active preview process | Phase **13J.1**: Partner login OK; preview **Ready** + Updated on `test-kqnmlfaz` (Liquid ≤100 KB); OAuth refreshed offline Session | **RUNNING** |
| Staging DB identity | `approvefy_v2_staging` @ `127.0.0.1:55433` | PASS |
| Local Storage | Phase 13H.2 local private Storage path (no production Storage) | PASS (config) |
| Admin API version (runtime / staging) | `2026-10` (`shopify-api-version.ts`, staging TOML, checkout Function) | PASS |
| Production TOML API version | `2026-04` in `shopify.app.toml` (legacy; not modified) | Documented drift |
| Staging session shop | Offline session for `test-kqnmlfaz.myshopify.com` refreshed via Preview URL OAuth | PASS |
| Live Admin GraphQL | **HTTP 200** after OAuth; shop `TEST` / `test-kqnmlfaz.myshopify.com`; plan Basic partner-dev; capability probe `ok: true` | **AUTHENTICATED (read-only)** — see `docs/approvefy-v2-preview-auth-recovery-report.md` |
| Live mutations | Not executed (requires separate owner authorization) | Honored |

**Phase 13J.1:** Auth recovery complete. Read-only capability matrix collected. Flow run-history / Plus lifecycle / CWV still outstanding. Do not promote PARTIAL features from auth alone.

---

## 3. Official Shopify documentation reviewed

Shopify Dev MCP tools were **unavailable**. Reviewed via official docs / WebFetch / local skill:

| Topic | URL / source | Notes |
|---|---|---|
| Admin GraphQL 2026-10 | https://shopify.dev/docs/api/admin-graphql/2026-10 | Runtime target |
| `flowTriggerReceive` | https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/flowTriggerReceive | Empty `userErrors` = acceptance ≠ workflow run |
| Flow triggers create | https://shopify.dev/docs/apps/build/flow/triggers/create | Draft via `app dev`; payload &lt; 50 KB; `customer_id` for references |
| Flow development | https://shopify.dev/docs/apps/build/flow/development | Custom app Flow tasks: Plus / Plus-plan dev stores |
| Apps and B2B | https://shopify.dev/docs/apps/build/b2b | Plan must support B2B; Plus partner / Plus-capable dev stores |
| Cart & Checkout Validation | Function API 2026-10 | Metafield-fed (no Function network access) |
| Protected customer data | https://shopify.dev/docs/apps/launch/protected-customer-data | Partner Dashboard approval is owner/manual |
| Network access declarations | https://shopify.dev/docs/apps/build/security/storefront/declare-network-access | App proxy hosts must not be listed |
| Access scopes | https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes | Staging may differ from production |

**Limitation:** Initial Phase 13J pass could not introspect live schema (401). Phase **13J.1** recovered Admin auth; read-only capability probes ran. Full schema dump still not claimed — documents audited against code + published 2026-10 docs + live shop/plan/scopes/companies/metafield-def/validation probes.

---

## 4. Shopify capability / plan matrix

| Capability | Basic / Standard | Plus | Dev store (general) | Plus-capable / Plus partner dev | New customer accounts | Classic accounts | Public app | Custom app |
|---|---|---|---|---|---|---|---|---|
| Registration forms + tags | Yes | Yes | Yes | Yes | Yes | Yes (password paths) | Yes | Yes |
| Customer metafields mapping | Yes (PCD) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Theme app extension + Liquid snapshot | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| App proxy register/config | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Shopify Flow **triggers** (draft via app dev) | Limited* | Yes | Limited* | Yes | N/A | N/A | Yes (after deploy) | Plus / Plus-plan dev* |
| Flow **run history** proof | Requires Flow + active workflow | Same | Same | Same | — | — | — | — |
| B2B Companies / Locations / Contacts | **No** | Yes | Only if B2B-capable | Yes | Required for Strict B2B | Not for Strict B2B | Plus merchants | Plus |
| Checkout Validation Function | Plan/Function availability | Same | Dev preview | Same | Preferred for Strict B2B | Guard degrades | Needs `read/write_validations` | Same |
| Protected customer data | Partner approval | Same | Dev may use PCD | Same | Same | Same | Required for App Store | Custom may differ |

\*Official Flow docs: custom-app Flow tasks are available on Plus stores and **dev stores on the Plus plan**. Do not treat a non-Plus development store as proof of production Flow eligibility.

### Per-feature detail (selected)

| Feature | Required plan / capability | Scopes | Merchant config | PCD | Code support | Local tests | Live dev | Limits |
|---|---|---|---|---|---|---|---|---|
| Flow triggers #15 | Flow + (Plus / Plus-plan dev for custom apps) | `read_customers` (approved reference) | Workflows On | Event IDs only (no PII secrets) | COMPLETE LOCAL | Yes | **No run history** | Actions not built |
| Plus B2B #18 | Shopify Plus + B2B Companies | `read/write_companies`, `read/write_customers` | Company form / Strict B2B opt-in | Name/email/phone/address | COMPLETE LOCAL | Mocked | **No lifecycle** | Non-Plus fail-closed |
| Metafield mapping #13 | Any + metafield defs | `write_customers` | Mapping in Form Builder | Mapped fields | COMPLETE LOCAL | Yes | **No read-back** | Owner approval for live defs |
| Checkout guard #17 | Function availability for native validation | Staging: `read/write_validations`; prod TOML omits until approved | Checkout Protection UI | Customer tags / grants | COMPLETE LOCAL | Yes | Preview needed | Storefront redirect ≠ Function enforcement |
| Safe pattern #5 | Any | None extra | Advanced validation | N/A | Safe DSL only | Yes | N/A | Unrestricted RegExp intentionally blocked |
| Perf #30 | Any | None | Liquid-first + lazy upload | N/A | LOCAL opts | Yes | **No CWV** | Engineering byte targets unmet |

---

## 5. Shopify Flow architecture audit

| Handle | Type | Customer reference | Status |
|---|---|---|---|
| `approvefy-registration-submitted` | `flow_trigger` | No | Stable — do not rename |
| `approvefy-registration-approved` | `flow_trigger` | Yes (`customer_id`) | Stable |
| `approvefy-registration-rejected` | `flow_trigger` | No (no fabricated IDs) | Stable |

- Extension TOML field keys ↔ `buildFlowTriggerPayload` keys: **aligned** (Phase 13J tests).
- Delivery: durable `FlowOutbox` → `flowTriggerReceive` (Admin **2026-10**).
- Settings UI + localization: existing Flow card preserved.
- **Merchant visibility:** draft badge only while `shopify app dev` / isolated preview runs. Preview **RUNNING** on `test-kqnmlfaz` → owner can open Flow → Create workflow to confirm draft triggers.

**Code implemented · Locally tested · Live development verified: NO (visibility/run history) · Production verified: NO**

---

## 6. FlowOutbox delivery semantics

| Concern | Implementation | Guarantee |
|---|---|---|
| Submitted / approved / rejected events | Transition-specific `flow_<kind>_<id>_s<seq>` | Distinct identities |
| Ordering | Lifecycle seq; submitted before approved on same registration | Preserved in enqueue design |
| Lease / fencing | SKIP LOCKED + fencing tokens | Locally tested |
| Retry | Bounded attempts + backoff | Transient vs permanent classifiers |
| Ambiguous delivery | Marked ambiguous; retryable | **Not** exactly-once external |
| Terminal failure | Permanent errors stop retry | Locally tested |
| Retention / GDPR | Outbox cleanup on shop/customer redact | Locally tested |
| Mutation acceptance | Empty `userErrors` | **≠** workflow execution |

Exactly-once external delivery is **not** claimed.

---

## 7. Controlled Flow verification plan

See `docs/approvefy-v2-owner-live-verification-checklist.md` §A and updated `docs/approvefy-v2-shopify-flow-live-verification.md`.

**Actual Flow run-history evidence:** **NONE** — blocker until owner activates preview, creates harmless workflows, and authorizes synthetic registration/approval/rejection.

Feature **#15 remains PARTIAL**.

---

## 8–11. Shopify Plus B2B architecture

| Area | Code | Notes |
|---|---|---|
| Capability detection | `inspectShopB2bCapabilities` | `shopifyPlus` + companies probe + New Customer Accounts for Strict B2B |
| Company / location / contact / roles | `b2b-approval-engine.server.ts`, `shopify-company.server.ts` | `companyCreate`, `companyLocationCreate`, `companyContactAssignRoles` |
| Duplicate prevention | `externalId` reconcile before create | Present |
| Partial failure | Workflow meta (`companyCreatedByApprovefy`) + durable status | Incomplete setup must not appear fully successful |
| Entitlements | Strict B2B opt-in default **false** | Non-Plus fail-closed |

**Live plan on `test-kqnmlfaz` (13J.1 read-only):** `publicDisplayName=Basic`, `shopifyPlus=false`, `partnerDevelopment=true`. Companies query **HTTP 200** / `accessible=true` / `nodeCount=1`. Do **not** treat companies access on a Basic partner-dev store as Plus B2B lifecycle evidence.

Feature **#18 remains PARTIAL** until authorized Plus B2B lifecycle evidence exists.

---

## 12. Customer metafield mapping

| Check | Result |
|---|---|
| Supported types / discovery / namespace validation | Code COMPLETE LOCAL |
| Reserved namespace exclusion | `$app:*` / `approvefy` blocked |
| Submission snapshot + conditional hidden exclusion | `CONDITIONAL_HIDDEN` path |
| Overwrite policies | `only_if_empty` / `overwrite` |
| `compareDigest` CAS | Implemented |
| Live Shopify read-back | **Definitions / snapshot slots present** (13J.1); customer field values **not** read; mapping E2E **not** claimed |

---

## 13–14. Checkout guard

| Layer | Enforcement | Authoritative? |
|---|---|---|
| Storefront UI / guest-checkout-guard | Redirect / UX | **No** |
| Server registration / tags | Approval state | Partial |
| Cart & Checkout Validation Function | Metafield config `$app:approvefy.checkout_validation_config` | **Yes** when activated |
| Production scopes | Prod TOML **omits** `read/write_validations` | Activation gated |

Do not claim checkout validation is live without remote Function + metafield evidence. Manual matrix in owner checklist §D.

---

## 15. Liquid snapshot

| Check | Result |
|---|---|
| App-owned + merchant-owned fallback | Implemented |
| Schema version | `1` |
| Privacy allowlist | Password values / secret keys stripped |
| Private auto-approval / SMTP / credentials | Not in public snapshot |
| Live read-back this phase | **Slot/definition metadata OK** (13J.1); publish E2E not re-run |

Prior P0 report claimed publish/read-back PASS on this store — re-verify after preview restart.

---

## 16. First-paint / app proxy

| Check | Result |
|---|---|
| Liquid-first path | Preserved (Phase 13I) |
| App proxy auth | `authenticate.public.appProxy` on config/register |
| Durable rate limit | Local COMPLETE; prod pepper/flag blocked |
| Lazy upload | Separate chunk; URL via Liquid |
| Field CWV / Lighthouse | **Not measured** → #30 PARTIAL |

---

## 17. Customer accounts

| Check | Result |
|---|---|
| Detection | `shop.customerAccountsV2` |
| New vs Classic | Password-free New accounts; Classic compatibility retained |
| Live OTP / account type on store | Account version **NEW_CUSTOMER_ACCOUNTS** (13J.1 read); OTP E2E still manual |

Do not assume legacy activation APIs apply to New Customer Accounts.

---

## 18. Access scope differences

| Surface | Scopes | Notes |
|---|---|---|
| `APP_OAUTH_SCOPES` | customers, companies, locales, markets, pages, themes, app_proxy, products (read/write mix) | Canonical |
| Staging TOML | + `read_validations`, `write_validations` | Dev-only until prod approved |
| Production TOML | No validation scopes | Intentional |
| Staging offline session (observed) | Includes `write_validations`, `write_companies`, `write_customers`, … | Token **valid** after OAuth (HTTP 200); API also returns matching `read_*` scopes |

No scope escalation performed.

---

## 19. Network access declaration audit

**Active `allowed_sources` (staging + prod):**

- `https://flagcdn.com`
- `https://fonts.googleapis.com`
- `https://fonts.gstatic.com`
- `https://nominatim.openstreetmap.org`

**Not activated:** Supabase Storage origins (comment-only proposal). No wildcards. App proxy hosts correctly omitted.

**Future (owner approval + deploy):** exact `https://<project-ref>.supabase.co` and/or `https://<project-ref>.storage.supabase.co` if browser signed uploads target those hosts.

---

## 20. Protected customer data & privacy

| Data class | Handling |
|---|---|
| Registration PII | Shop-scoped DB; GDPR redact webhooks |
| Metafields | Mapped fields only; reserved namespaces blocked |
| Uploads | Private Storage; signed URLs not in Flow payloads |
| Flow payloads | IDs / status / timestamps — secret-like values refused |
| Analytics | Consent-gated; collection flag default off |
| Rate-limit IDs | HMAC |
| Passwords / tokens / private rules | Excluded from snapshots & Flow |

Partner Dashboard PCD approval: **not claimed** without dashboard evidence.

---

## 21. Safe pattern DSL (#5)

| Item | Detail |
|---|---|
| Tokens | `#` digit, `@` letter, `*` alnum, `.` any, `?` optional, `\` escape, literals |
| Complexity | Linear-time matcher; no backtracking |
| Rejected | `()[]{}+|^$`, unrestricted RegExp rules |
| Product stance | Sufficient safe alternative for common formats; **#5 stays PARTIAL** |
| Unrestricted regex | Requires separate architecture proposal (linear-time runtime + sandbox) — **not** introduced |

---

## 22. Confirmed bugs & minimal fixes

| Finding | Severity | Action |
|---|---|---|
| Isolated preview / offline session 401 | **Resolved** in 13J.1 | — |
| AppInstall checkout-guard GraphQL EOF | **Resolved** in 13J.2 — same-line `#graphql` emptied owner-id query | See `docs/approvefy-v2-appinstall-checkout-guard-fix-report.md` |
| Shopify Dev MCP unavailable | Tooling | Documented; used shopify.dev |
| Gap-audit Stage 3 text claimed “Flow extensions: None” | Doc drift | Corrected in feature-gap audit |
| Production vs staging API version / validation scopes | Known drift | Preserved (no prod TOML change) |

**No confirmed GraphQL/runtime compatibility defect** was fixed in application code this phase (verification-first; live schema probe blocked).

---

## 23. Database / connection safety

Preserved: singleton Prisma, staging-only PG, FlowOutbox fencing, upload intent cleanup, analytics retention, version history CAS. No production SQL/Storage. No new migrations.

---

## 24. Automated regression tests

- Added: `tests/security/phase13j-shopify-integration-compat.test.mjs` (**20** tests).
- Existing suite preserved (baseline 705).
- Source-string assertions used only for contracts that cannot be live-verified without owner auth; they **do not** replace Flow run-history or Plus lifecycle evidence.

---

## 25. Final verification results

| Check | Result |
|---|---|
| Typecheck | **PASS** |
| Lint | **PASS** (0 errors / 0 warnings) |
| `check:i18n` | **PASS** |
| Storefront check / asset sizes | **PASS** — JS 179934/51041 gzip, upload 5377/2161, CSS 44157/8199 (Δ0 vs 13I) |
| `npm run build` | **PASS** |
| `npm test` | **725/725 PASS** (705 + 20 Phase 13J) |
| Migrations | **32/32** unchanged |

---

## 26. Manual verification package

`docs/approvefy-v2-owner-live-verification-checklist.md`

---

## 27. Production blockers (preserved)

1. Unapplied production DB migrations (FormConfigRevision, RateLimitBucket, FlowOutbox, RegistrationAnalyticsSession, RegistrationUploadIntent, …).  
2. Durable rate-limit production pepper + activation.  
3. Analytics collection activation.  
4. FlowOutbox production Cron / secrets.  
5. Actual Flow workflow run history.  
6. Actual Plus B2B lifecycle evidence.  
7. Customer metafield live read-back.  
8. Checkout validation production scopes + activation.  
9. Remote isolated Supabase Storage verification + real 25 MB upload.  
10. Production Storage `network_access` origin.  
11. Manual a11y / native-speaker QA.  
12. Storefront first-paint / CWV evidence.  
13. ~~Preview Partner CLI login + OAuth~~ **DONE** (13J.1). ~~AppInstall GraphQL EOF~~ **DONE** (13J.2). Phase **13J.3–13J.4**: diagnosis + local recovery. Phase **13J.5**: Option B `checkout_guard` live sync **SUCCESS** (dual read-back). Remaining: storefront/checkout enforcement E2E; Flow run-history; Plus lifecycle; CWV; remote Storage.

---

## 28. Updated feature-gap matrix

**26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN**

| # | Status | Reason unchanged |
|---|---|---|
| 5 | PARTIAL | Safe pattern DSL only |
| 15 | PARTIAL | No Flow run-history evidence |
| 18 | PARTIAL | No Plus B2B lifecycle evidence |
| 30 | PARTIAL | No field CWV / first-paint evidence |

---

## Changed files (this phase)

- `tests/security/phase13j-shopify-integration-compat.test.mjs` (new)
- `scripts/staging/phase13j-readonly-capability-probe.cjs` (new; read-only; no tokens logged)
- `docs/approvefy-v2-shopify-integration-verification-report.md` (new)
- `docs/approvefy-v2-owner-live-verification-checklist.md` (new)
- `docs/approvefy-v2-shopify-flow-live-verification.md` (updated)
- `docs/approvefy-v2-feature-gap-audit.md` (updated)
- `docs/approvefy-v2-checkpoint.md` (updated)
