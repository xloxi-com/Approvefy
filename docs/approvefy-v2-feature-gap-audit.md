# Approvefy V2 — Complete Feature Gap Audit

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (local dirty tree preserved; HEAD base `3b06b804`)  
> **Dev store:** `test-kqnmlfaz.myshopify.com` (preview only; no deploy)  
> **Production / `main`:** untouched (no commit, push, merge, migrate, or deploy)  
> **Scope:** Feature gap matrix kept current through Phase **13J.7B** (offline auth security hardening + fixture read-back; checkout E2E still owner-gated; Flow/Plus/B2B/CWV still PARTIAL). Production untouched.

---

## Executive summary

Stage 1 Form Elements verification **passed**. P0 snapshot reliability **passed**. Phase 04/04C FlowOutbox local. Phase 05 conditional AND/OR **COMPLETE locally**. Customer metafield mapping **COMPLETE locally** (live GraphQL read-back not claimed). Advanced field validation **COMPLETE locally**; unrestricted custom regex **PARTIAL** (safe patterns only). Registration form templates **COMPLETE locally**. Form import/export **COMPLETE locally**. Safe test registration mode **COMPLETE locally** (no live Shopify side effects by design). Smart form health check **COMPLETE locally**. Form version history **COMPLETE locally** (staging/shadow migrate only). Phase 13B durable rate limiter **COMPLETE locally** (#25). Phase 13C conditional automatic approval **COMPLETE locally** (#19). Phase 13D country-based requirements **COMPLETE locally** (#6). Flow triggers remain **PARTIAL** until live runs.

Of the 30 audited product features (**reconciled enumeration; 26+4+0+0=30** after Phase 13G):

| Status | Count |
|---|---:|
| **COMPLETE** | 26 |
| **PARTIAL** | 4 |
| **MISSING** | 0 |
| **BROKEN** | 0 |

**P0 reliability (2026-12-06):** StorefrontFormSnapshot shop definition access + CAS/split-write fixed; live preview publish + read-back **PASS**. See `docs/approvefy-v2-p0-reliability-report.md`.

**Shopify Flow (2026-12-06):** Three native triggers + durable `FlowOutbox` (staging/shadow migration 28/28) + gated Cron prep. Live workflow execution **not verified**.

**Conditional logic (2026-12-06):** AND/OR show-when rules COMPLETE locally — suite **436/436**. Report: `docs/approvefy-v2-conditional-logic-report.md`.

**Form version history (2026-12-06):** Durable `FormConfigRevision` + restore-as-draft LOCAL COMPLETE — suite **554/554**; staging/shadow **29/29**; storefront Δ0. Production migrate **not** approved. Report: `docs/approvefy-v2-form-version-history-report.md`.

**Phase 13A spam + Flow verification prep (2026-12-06):** Honeypot + Content-Length gate + multi-dimension in-memory RL + Settings spam card; suite **566/566**; storefront JS **171473/49239** gzip, CSS **44157/8199** gzip; **0** new migrations; **no CAPTCHA**. Flow live procedure authored; #15 stays PARTIAL. Report: `docs/approvefy-v2-phase13a-spam-protection-report.md`.

**Phase 13H.2 secure direct document upload (2026-12-06):** `RegistrationUploadIntent` migration on isolated staging/shadow (**32/32** staging); app-proxy authorize/verify/claim + local private Storage transport; feature flag `APPROVEFY_DIRECT_UPLOAD` default off; Phase 13H.2 tests **14/14 PASS**; suite **691/691** at 13H.2 close. **#26 stays COMPLETE** for secure handling once bytes arrive; **COMPLETE (LOCAL)** for direct-upload architecture. **Production large-file / 25 MB hosting blocker remains** (prod migrate, Storage, `network_access`, CORS, theme deploy, flag — not approved). Remote non-prod Supabase E2E **BLOCKED**. Report: `docs/approvefy-v2-secure-direct-upload-implementation-report.md`.

**Phase 13I storefront performance optimization (2026-12-06):** Lazy `registration-form-upload.js` chunk; compact `COUNTRY_PHONES` + ISO map; singleton dropdown globals; config preload `fetchpriority` low when Liquid `storefront_form` snapshot exists; **0** new migrations. Main JS **179,934 / 51,041** gzip (−4,788 raw vs 13H.2); lazy upload **5,377 / 2,161** gzip; CSS **44,157 / 8,199** unchanged. Engineering targets 160k/46k gzip/42k CSS **not met**. Phase 13I tests **14/14 PASS**; full suite **705/705**. **#30 stays PARTIAL** (no field CWV / owner first-paint). Report: `docs/approvefy-v2-performance-optimization-report.md`.

**Phase 13J Shopify integration compatibility (2026-12-06):** Read-only audit of Flow/B2B/metafields/checkout/snapshot/scopes/network/PCD/safePattern against Admin API **2026-10** docs. Shopify Dev MCP unavailable. Initial live probes blocked on preview/401. Phase 13J contract tests **20/20**; suite advanced to **726/726** after 13J.1 Liquid guard. **#5/#15/#18/#30 remain PARTIAL**. Reports: `docs/approvefy-v2-shopify-integration-verification-report.md`, `docs/approvefy-v2-owner-live-verification-checklist.md`.

**Phase 13J.1 preview auth recovery (2026-12-06):** 401 root cause = invalid offline token. Partner login OK; TAE Liquid fixed (**99333** B); preview **RUNNING** (reused). Owner OAuth confirmed → Admin GraphQL **HTTP 200**. Report: `docs/approvefy-v2-preview-auth-recovery-report.md`.

**Phase 13J.2 AppInstall GraphQL fix (2026-12-07):** Same-line `#graphql` EOF bug fixed. Report: `docs/approvefy-v2-appinstall-checkout-guard-fix-report.md`.

**Phase 13J.3 controlled live verification (2026-12-07):** Validation enabled / mode **`legacy_tag`** / configRevision 8. `checkout_guard` **definition** present, **values absent** (Settings Save did not update staging `updatedAt`). Rust Function 7/7 fail-closed on bad config. Flow/Plus/CWV still PARTIAL. Report: `docs/approvefy-v2-controlled-live-verification-report.md`.

**Phase 13J.4 checkout-guard sync recovery (2026-12-07):** Confirmed prior Save never reached this isolated preview. Added structured diagnostics + idempotent `resyncCheckoutGuardMetafields` (no policy/`blockOnFailure` change). Suite **747/747**; assets/Liquid Δ0. Report: `docs/approvefy-v2-checkout-guard-sync-recovery-report.md`.

**Phase 13J.5 authorized live sync (2026-12-07):** Option B `checkout_guard` metafieldsSet **SUCCESS**; app + merchant values present on Shopify read-back; Validation revision 8 / `blockOnFailure=false` preserved. Report: `docs/approvefy-v2-checkout-guard-live-sync-report.md`.

**Phase 13J.6 enforcement verification (2026-12-07):** Storefront vs Function vs soft `blockOnFailure` contracts documented; Theme Editor exclusion patched; suite **759/759**; Liquid **99509**. Live enforcement evidence still owner-gated. Report: `docs/approvefy-v2-checkout-enforcement-verification-report.md`.

**Phase 13J.7A/B offline auth + fixtures (2026-12-07):** Expiring offline token root cause + SDK refresh path; T2/T3/T4 fixtures ready; diagnostic GraphQL proxy hardened to named read-only ops; fixture/policy read-back PASS. OTP/browser E2E still owner-gated. PCD email reads still blocked on this app. **#5/#15/#18/#30 remain PARTIAL**. Reports: `docs/approvefy-v2-offline-token-lifecycle-report.md`, `docs/approvefy-v2-offline-auth-security-audit-report.md`.

**Phase 13J.7C final auth integrity (2026-12-07):** Guard hash discrepancy diagnosed as hashing-method difference (not drift); diagnostic behavioral security 10/10; distributed refresh proposal only; PCD owner requirements documented; suite **805/805**; browser/email/Flow still owner-gated. Reports: `docs/approvefy-v2-final-auth-integrity-report.md`, `docs/approvefy-v2-distributed-token-refresh-proposal.md`.

**Phase 13J.7E distributed offline refresh (2026-12-07):** Owner-approved `OfflineTokenRefreshLease` + fenced sessionStorage implemented on isolated staging (**33/33**); multi-process contention verified (1 external refresh); flag default off; production migrate/flag **not** activated; suite **817/817**. Report: `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`. Matrix **26/4** unchanged.

**Phase 13J.7E.1 token-exchange race finalization (2026-12-07):** Supported prewarm before `authenticate.admin` + revoke tombstones + wait≈TTL; **LOCAL PARTIAL** (stock SDK has no pre-HTTP lease for first-install exchange); suite **830/830**; migrations **33/33** (+0); storefront Δ0. Report: `docs/approvefy-v2-token-exchange-race-finalization-report.md`. Matrix **26/4** unchanged.

**Phase 13J.7F auth freeze + manual checkout package (2026-12-07):** Authentication frozen **LOCAL PARTIAL**; no further speculative auth refactoring; fixtures/policy read-back PASS; browser evidence matrix NOT_TESTED/BLOCKED pending owner. Report: `docs/approvefy-v2-manual-checkout-evidence-report.md`. Matrix **26/4** unchanged.

**Registration first-paint fix (2026-12-07):** Block-suffixed Liquid IDs caused honeypot/CSS miss + JS liquid-first miss; fixed with inline honeypot hide + broadened selectors + liquid detection. M5 remains **FAIL** until owner hard-refresh re-verify. Report: `docs/approvefy-v2-registration-first-paint-fix-report.md`.

**Single most valuable next feature:** Owner browser enforcement (guest T1/T5/T6 + authenticated T2–T4 after owner-controlled OTP emails), then Flow run-history (§A).

---

## Stage 1 — Final Form Elements verification

### Baseline vs actual

| Check | Previous reported | Actual (this audit) |
|---|---|---|
| Isolated `tsc --noEmit` | PASS | **PASS** |
| Isolated `npm run lint` | PASS (0 errors / 9 warnings) | **PASS** (0 errors / 9 warnings) |
| Isolated `npm run build:storefront` | PASS | **PASS** (JS 158,243 / CSS 43,720) |
| Isolated `npm run build` | PASS | **PASS** |
| Isolated `npm test` | 385/385 | **386/386 PASS** (0 fail / 0 skip) |

Confirmed: **+1** test from the preview phone layout follow-up (`tests/security/phase08-preview-phone-layout.test.mjs`) relative to the prior 385 baseline. No tests removed or weakened.

### Form Elements contracts (code-verified)

| Requirement | Verdict | Evidence |
|---|---|---|
| Stable field identity across reorder / edit / duplicate / delete | **PASS** | `expandedSortKey` + `sortKey` DnD (`app/routes/app.form-builder.tsx` ~L459–495, L2412, L2605–2608, L2740, L3251–3255); regression `tests/security/phase13-form-elements-ux.test.mjs` |
| Protected email field constraints | **PASS** | `LOCKED_REQUIRED_FIELD_TYPES = email` (~L236, L736, L1709, L2782) |
| Hidden + required behavior | **PASS (intentional)** | Storefront/API require only when `enabled && required`; hiding email opts into generated-email path (documented in form-elements report §13) |
| Add-field search + singleton restrictions | **PASS** | Categorized picker + search (`form-builder-field-categories.ts`); singleton gate in phase13 tests |
| Save / Discard / dirty state | **PASS** | `useProgrammaticSaveBar` + dirty JSON (~L2877–2990) |
| Live preview ↔ storefront parity | **PASS (contracts)** | Preview injects storefront CSS; phone dial `fit-content`; owner visual still manual |
| Complete phone dial rendering | **PASS** | Storefront CSS `min-width: fit-content` (~L558–568); preview CSS follow-up |
| Native country selector | **PASS** | Liquid-first options + native `<select>` architecture (phase12 phone tests) |
| Liquid-first + snippet comment protection | **PASS (code)** | Snapshot + `strip_html` dial capture; **live metafield publish** has open store warnings (below) |
| Admin vs storefront localization independence | **PASS** | Separate admin i18n packs vs storefront translation pipeline |
| Tenant isolation + server-side validation | **PASS** | Shop-scoped Prisma; `api.register` rate limit + field validation |

### Confirmed regressions this run

**None in the isolated suite.** Live preview logs show `[StorefrontFormSnapshot]` metafield definition / publish failures on `test-kqnmlfaz` (access control + GraphQL syntax). Treated as an **open integration limitation**, not a suite regression. No code fix applied during this audit (no feature work).

### Remaining Form Builder limitations (manual)

- Owner visual/keyboard/200% zoom checklist in `docs/approvefy-v2-form-elements-report.md` §14.
- Large `app.form-builder.tsx` route (extraction deferred).
- New chrome i18n keys may fall back to English until packs filled.
- Liquid-first metafield publish on the preview store needs manual verification after access/definition fix.

---

## Stage 3 — Official Shopify documentation verification

### Configured API versions (confirmed in repo)

| Surface | Configured version | Source |
|---|---|---|
| Admin GraphQL (runtime) | **2026-10** | `app/lib/shopify-api-version.ts` (`ApiVersion.October26`) |
| Checkout Validation Function | **2026-10** | `extensions/checkout-validation/shopify.extension.toml` + `SHOPIFY_FUNCTION_API_VERSION` |
| Staging app TOML webhooks/API | **2026-10** | `shopify.app.staging-dev.toml` |
| Production app TOML webhooks | **2026-04** | `shopify.app.toml` (legacy prod config; not modified) |
| Partner/prod alternate TOML | **2026-01** | `shopify.app.approvefy.toml` |

**Assumption vs confirmed:** Runtime V2 code targets **2026-10**. Production TOML still lists older webhook API versions until a separately authorized deploy syncs them.

### Access scopes (confirmed)

Canonical list: `app/lib/app-scopes.server.ts` → `APP_OAUTH_SCOPES`  
Mirrored in `shopify.app.toml`:  
`read_companies, read_customers, read_locales, read_markets, read_online_store_pages, read_themes, write_app_proxy, write_companies, write_customers, write_online_store_pages, write_products, write_themes`

Staging adds `read_validations, write_validations` for checkout validation lifecycle (`shopify.app.staging-dev.toml`). Production `shopify.app.toml` does **not** declare those validation scopes; `checkout-validation-lifecycle.server.ts` / Settings UI treat them as required when enabling the Function — **re-auth / scope-merge risk** until production TOML is intentionally updated (owner-authorized).

**Ops drift (confirmed):** `.env.example` `SCOPES=` omits `read_companies`, `write_companies`, and `read_markets` vs `APP_OAUTH_SCOPES` / `shopify.app.toml` — documentation/onboarding hazard only until someone copies the stale example into a live env.

### Plan / Plus restrictions (confirmed from Shopify docs)

- **B2B Company / CompanyLocation APIs require a plan that supports B2B** (Shopify Plus / eligible Plus partner / Plus-capable dev stores). Not available to Basic merchants.  
  Docs: [Apps and B2B](https://shopify.dev/docs/apps/build/b2b)
- **Cart & Checkout Validation Function network access** is enterprise-gated; Approvefy uses **metafield-fed** validation (no Function network access).  
  Docs: [Network access for Functions](https://shopify.dev/docs/apps/build/functions/input-output/network-access)

### Verified documentation URLs

| Topic | URL |
|---|---|
| API versioning (2026-10 latest stable) | https://shopify.dev/docs/api/usage/versioning |
| Admin GraphQL 2026-10 | https://shopify.dev/docs/api/admin-graphql/2026-10 |
| Cart & Checkout Validation Function | https://shopify.dev/docs/api/functions/latest/cart-and-checkout-validation |
| Protected customer data | https://shopify.dev/docs/apps/launch/protected-customer-data |
| Access scopes | https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes |
| Apps and B2B (Plus) | https://shopify.dev/docs/apps/build/b2b |
| Theme app extensions | https://shopify.dev/docs/apps/build/online-store/theme-app-extensions |
| Network access declarations (`allowed_sources`) | https://shopify.dev/docs/apps/build/security/storefront/declare-network-access |
| Built for Shopify requirements | https://shopify.dev/docs/apps/launch/built-for-shopify/requirements |
| Shopify Flow development | https://shopify.dev/docs/apps/build/flow/development |
| Flow triggers | https://shopify.dev/docs/apps/build/flow/triggers/reference |
| Flow actions | https://shopify.dev/docs/apps/build/flow/actions/reference |
| App Bridge / App Home forms UX | https://shopify.dev/docs/apps/design/user-experience/forms |
| Accessibility | https://shopify.dev/docs/apps/build/accessibility |
| Polaris web components migration | https://shopify.dev/docs/apps/build/app-home/migrate-from-polaris-react |
| App configuration TOML | https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration |

### Compliance notes vs current app

| Requirement | Status in codebase |
|---|---|
| PCD Level 2 (name/email/phone/address) | App processes these; GDPR webhooks implemented (`gdpr-compliance.server.ts`). Partner Dashboard PCD approval is **manual / owner**. |
| Theme app extension | Present: `extensions/registration-form/` |
| Network access declarations | Present in `shopify.app.toml` `[network_access] allowed_sources` (flagcdn, fonts, nominatim) |
| `write_themes` / Asset API | Used for registration template upsert; Built for Shopify prefers TAE-only — **manual risk** (logs already show themeFilesUpsert access denials on preview) |
| Flow extensions | **Three** `flow_trigger` extensions under `extensions/approvefy-registration-{submitted,approved,rejected}/` (handles stable). Live run history **not** verified. |
| App Bridge + Polaris web components | App Home uses `s-*` components + Save Bar |

---

## Stage 4 — Feature status matrix (30 features)

Legend: **FE** frontend · **BE** backend · **SF** storefront · **DB** database · **API** Shopify API · **Tests** coverage · **Pri** priority

Complexity: **S** small · **M** medium · **L** large · **XL** extra-large

### Advanced Form Builder

#### 1. Conditional field logic (AND/OR) — **COMPLETE** · P2 · —

| Dimension | Assessment |
|---|---|
| Evidence | `app/lib/conditional-logic.ts` shared evaluator; Advanced editor; snapshot + Liquid `data-field-key`; storefront JS hide/disable; server `api.register` re-evaluation + hidden value strip. Report: `docs/approvefy-v2-conditional-logic-report.md`. |
| FE / BE / SF / DB | Admin Advanced UI / server enforce / JS+Liquid / **no migration** (field JSON) |
| API | Registration contract evaluates visibility independently of client |
| Tests | `phase05-conditional-logic.test.mjs` (+ suite **436/436**) |
| Security | Graph validation, protected targets, no eval/regex DSL |
| Performance | JS +5,865 B / CSS +210 B; zero extra network |
| Merchant benefit | Show fields by AND/OR rules on preceding sources |
| Confirmed | **Complete locally**; manual preview-store checklist in report §17. |

#### 2. Full-width and half-width fields — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Builder width `30`/`50`/`100` (`app.form-builder.tsx` ~L432, L999–1036, L1715); snapshot persists width (`storefront-form-snapshot.ts` ~L224–225); storefront `field-w-*` grid (`registration-form.js` ~L2633; CSS ~L277–279, mobile collapse ~L992). |
| FE / BE / SF / DB | Ready / Ready (JSON in FormConfig.fields) / Ready / FormConfig.fields Json |
| Tests | Indirect via storefront/build; no dedicated width unit test |
| Confirmed | **Complete** (30/50/100; half = 50). |

#### 3. Multi-step registration forms — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | `formType: multi_step`, plan gate `planAllowsMultiStepForm` (Standard+), progress bar, storefront steps (`registration-form.js` ~L2969, L4403–4447), builder preview steps. |
| FE / BE / SF / DB | Ready / Ready / Ready / FormConfig.formType + showProgressBar |
| Tests | Covered via form config / plan / storefront contracts |
| Confirmed | **Complete** (plan-gated). |

#### 4. Field-specific validation rules — **COMPLETE (LOCAL)** · P1 · —

| Dimension | Assessment |
|---|---|
| Evidence | Advanced `fields[].validation` engine (`field-validation.ts`) + Form Builder Advanced UI + tester; storefront inline/`aria-invalid` + multi-step gate; authoritative `api.register` enforcement; Unicode length; email domain policies; numeric/date/URL rules; preserves legacy `textFormat`. |
| FE / BE / SF | Ready / Ready / Ready (JS +6,968 B) |
| Tests | `phase07-advanced-field-validation.test.mjs`; suite **465/465** |
| Confirmed | **Local complete.** Report: `docs/approvefy-v2-advanced-validation-report.md`. |

#### 5. Custom regular expression validation (security-limited) — **PARTIAL** · P2 · M

| Dimension | Assessment |
|---|---|
| Evidence | **No** unrestricted merchant `RegExp`. Shipped ReDoS-safe **safePattern** DSL (`#@*.?` + literals) + charset/format presets with linear matching. |
| Security | Merchant RegExp intentionally blocked; adversarial bound tests included. |
| Confirmed | **Partial** — safe structured patterns only. Unrestricted regex requires separately approved linear-time runtime. |

#### 6. Country-based registration requirements — **COMPLETE (LOCAL)** · P2 · M

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13D: field-scoped `countryRequirements` compiles to Phase 05 `conditionalLogic` + required (ISO sources; never IP/phone/locale). Form Builder Advanced UI + format-only presets; server/Test/Health/import/version/template integration; storefront Δ0; suite **618/618**. Report: `docs/approvefy-v2-country-requirements-report.md`. |
| Confirmed | **LOCAL COMPLETE**. No official tax/company verification. Owner browser checklist pending. |

#### 7. Reusable form templates — **COMPLETE (LOCAL)** · P2 · M

| Dimension | Assessment |
|---|---|
| Evidence | Code-defined catalog (`app/lib/registration-form-templates.ts`) with 9 built-in templates; gallery + preview in Create form modal; server `createFromTemplate` with plan gates, remapped IDs/conditionals, disabled non-default creates. Clone remains a separate path. |
| Confirmed | **LOCAL COMPLETE** — suite includes Phase 08 template tests; storefront JS/CSS Δ0; no DB migration. Manual browser QA left to owner. Report: `docs/approvefy-v2-form-templates-report.md`. |

#### 8. Form configuration import / export — **COMPLETE (LOCAL)** · P3 · S

| Dimension | Assessment |
|---|---|
| Evidence | Versioned `approvefy-form` v1 portable JSON; export/import UI on Form configuration; server validate/remap; disabled draft create; durable create locks shared with templates. Custom CSS excluded from v1. |
| Security | Untrusted JSON bounds, allowlist, pollution/nesting guards, no definition IDs, no secrets. |
| Confirmed | **LOCAL COMPLETE** — suite includes Phase 09 tests; storefront Δ0; no DB migration. Report: `docs/approvefy-v2-form-import-export-report.md`. |

#### 9. Form version history and restore — **COMPLETE (LOCAL)** · P3 · L

| Dimension | Assessment |
|---|---|
| Evidence | Additive `FormConfigRevision` + `FormConfig.saveGeneration` + `@@unique([id, shop])`; atomic CAS saves; lazy baseline for pre-Phase-12 forms; preview/compare/restore-as-draft UI; retention 30; CASCADE on form delete; GDPR `shop/redact` cleanup. Storefront Δ0. |
| DB | Migration `20261206190000_phase12_form_config_revision` applied to **isolated staging/shadow only** (29/29). Production migrate **not** approved. |
| FE / BE / SF / API | Ready / Ready / Δ0 / Admin version-history API (read + restorePreview only) |
| Tests | `phase12-form-version-history.test.mjs` (9) + suite **554/554** |
| Confirmed | **LOCAL COMPLETE.** Manual browser QA left to owner. Report: `docs/approvefy-v2-form-version-history-report.md`. |

#### 10. Desktop, tablet and mobile previews — **COMPLETE (LOCAL)** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13E: Desktop 1280×800 / Tablet 768×1024 / Mobile 390×844; authoritative internal width + mirrored storefront breakpoint CSS (`data-fb-preview-mode`); fit-to-panel scale; expanded `s-modal`; shared `FormBuilderLivePreviewCanvas`; device selection transient (Save Bar / revisions untouched). Storefront Δ0. |
| FE / BE / SF / API | Ready / N/A (admin chrome) / Δ0 / none |
| Tests | `phase13e-responsive-device-preview.test.mjs` (14) |
| Confirmed | **LOCAL COMPLETE.** Manual browser / AT / theme-parity QA left to owner. Report: `docs/approvefy-v2-responsive-device-preview-report.md`. |

#### 11. Safe test registration mode — **COMPLETE (LOCAL)** · P2 · —

| Dimension | Assessment |
|---|---|
| Evidence | Admin-only Test form modal + `POST /app/api/test-registration`; shared pure validation (`registration-validation.ts`) + `runTestRegistration` side-effect-free runner; draft/saved sources; conditional/advanced/metafield/approval/Flow/file-metadata simulation; never persists submissions or calls Shopify writes. Storefront Δ0. |
| FE / BE / SF / API | Ready / Ready / Δ0 / Admin test API only (not `api.register`) |
| Tests | `phase10-test-registration-mode.test.mjs` (25); suite **521/521** |
| Confirmed | **Local complete.** Live Shopify create/Flow/email paths are intentionally **not** exercised. Report: `docs/approvefy-v2-test-registration-mode-report.md`. |

#### 12. Smart form configuration health checks — **COMPLETE (LOCAL)** · P2 · —

| Dimension | Assessment |
|---|---|
| Evidence | Form Builder health panel + `POST /app/api/form-health-check`; deterministic `runFormHealthCheck` reuses Phase 05–07/plan/metafield validators; draft/saved sources; Review field navigation; Test Registration Mode handoff; live integrations marked `NOT_CHECKED`. Storefront Δ0. |
| FE / BE / SF / API | Ready / Ready / Δ0 / Admin health API only |
| Tests | `phase11-form-health-check.test.mjs` (24); suite **545/545** |
| Confirmed | **Local complete.** Live Shopify definition/Flow/snapshot verification intentionally `NOT_CHECKED`. Report: `docs/approvefy-v2-form-health-check-report.md`. |

---

### Shopify Integration

#### 13. Customer metafield mapping — **COMPLETE (LOCAL)** · P1 · —

| Dimension | Assessment |
|---|---|
| Evidence | Form field JSON `customerMetafieldMapping` + Advanced UI (`CustomerMetafieldMappingEditor`); definition discovery `app.api.customer-metafield-definitions`; plan snapshot `_approvefyCustomerMetafieldPlan` at register; sync via `customer-metafield-sync.server.ts` (`metafieldsSet` ≤25 + compareDigest) on manual/auto/bulk/B2B approval; status in `_approvefyV2Workflow`; CTI company metafields unchanged. Live Admin GraphQL read-back **not claimed**. |
| API | `write_customers` / `read_customers` (existing); Admin `metafieldDefinitions` + `metafieldsSet` 2026-10 |
| FE / BE / SF / API | Ready / Ready / Δ0 assets / Ready |
| Tests | `phase06-customer-metafield-mapping.test.mjs`; suite **448/448** |
| Confirmed | **Local complete.** Report: `docs/approvefy-v2-customer-metafield-mapping-report.md`. |

#### 14. Customer tag mapping — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Per-form `customerTags` on FormConfig (`prisma` + builder UI); `addCustomerTagsToShopifyCustomer` / approval tag swap (`approval.server.ts` ~L739–793; engine ~L2318–2320); Settings `approvedTag`. |
| FE / BE / SF / API | Ready / Ready / N/A / tagsAdd/tagsRemove |
| Tests | Approval / PCD tests cover tag paths |
| Confirmed | **Complete.** |

#### 15. Shopify Flow triggers and actions — **PARTIAL** · P1 · M

| Dimension | Assessment |
|---|---|
| Evidence | Three `flow_trigger` extensions; durable `FlowOutbox` + `flowLifecycleSeq` (migration `20261206163000_phase04c_flow_outbox` on isolated staging/shadow only); `shopify-flow-outbox.server.ts` SKIP LOCKED worker; gated drain route; lifecycle wiring via `createRegistrationWithSubmittedFlowEvent` / `enqueueFlowOutboxForCurrentStatus`; Settings Flow card; tests `phase04-shopify-flow-triggers.test.mjs` + `phase04c-flow-outbox.test.mjs`. |
| API | Admin GraphQL `flowTriggerReceive` (2026-10); Plus / Plus-plan dev store for custom app Flow tasks; draft via `shopify app dev` |
| Gaps | Incoming Flow **actions** not built; live Flow run history **not verified** (13J.1: preview + Admin auth ready — owner Flow UI / authorized runs still required); production migration / Cron / secrets **not approved**. Local durable delivery implemented. |
| Confirmed | **Partial.** Reports: `docs/approvefy-v2-shopify-flow-report.md`, `docs/approvefy-v2-flow-outbox-proposal.md`, `docs/approvefy-v2-flow-outbox-implementation-report.md`, `docs/approvefy-v2-shopify-integration-verification-report.md`. |

#### 16. Shopify customer account compatibility — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | `shopify-customer-accounts.server.ts` (`customerAccountsV2`); New vs Classic handling; OTP handoff (`storefront-auth.ts`); Phase 06 tests. |
| Live | OTP on real storefront = **manual / Phase 08C pending** |
| Confirmed | Code **complete**; live OTP **not claimed**. |

#### 17. Checkout guard compatibility — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Theme embed + `guest-checkout-guard.js`; early Liquid snippet; Cart Validation Function (`extensions/checkout-validation`); metafield config; Phase 05/06/08 tests. |
| Confirmed | **Complete** (Strict B2B opt-in, Plus-gated). |

#### 18. Shopify Plus B2B company / location integration — **PARTIAL** · P1 · —

| Dimension | Assessment |
|---|---|
| Evidence | Full engine (`b2b-approval-engine.server.ts` `companyCreate` ~L1866+), capabilities inspector (`shopify-b2b-capabilities.server.ts` — `shopifyPlus` required for Strict B2B), company helpers, checkout grants, scopes `read/write_companies`. Disabled by default for non-Plus. Unit/mocked coverage: `phase04-b2b-approval-engine.test.mjs`. |
| Live | Plus lifecycle **not run**. 13J.1 read-only: plan **Basic** (`shopifyPlus=false`, partnerDevelopment); companies query **accessible** (`nodeCount=1`). Do not treat Basic partner-dev companies access as Plus lifecycle evidence. |
| Confirmed | Code path is effectively **COMPLETE**; status kept **PARTIAL** until live Plus verification. Checklist: owner live verification §B. |

---

### Approval Management

#### 19. Automatic approval rules — **COMPLETE (LOCAL)** · P1 · L

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13C: shop-scoped `approvalMode: manual \| auto \| conditional` + versioned `automaticApprovalRules` in `customerApprovalSettings` JSON (**0** migrations). Pure evaluator `automatic-approval-rules.ts` (AND/OR, allowlisted sources/operators, fail-closed pending). Settings rules editor; `api.register` evaluates after validation then reuses existing `approveCustomer` path. Test Registration Mode + Form Health Check integrated. Storefront Δ0; suite **598/598**. Report: `docs/approvefy-v2-automatic-approval-rules-report.md`. |
| Confirmed | Local engine + UI + lifecycle wiring **complete**. Live owner browser lifecycle on `test-kqnmlfaz` left to manual checklist. No auto-reject; no official company/VAT verification claimed. |

#### 20. Approval and rejection email notifications — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | `approval-email.server.ts`, rejection paths in engine notifications, EmailTemplate model, SMTP, email customizer UI, multilingual email tests (phase09–11). |
| Confirmed | **Complete** (SMTP/plan gated for customization). |

#### 21. Customer application status tracking — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Registration.status; Customers list filters; detail page; storefront status cards; Shopify tags `status:pending/approved`. |
| Confirmed | **Complete.** |

#### 22. Approval audit logs — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | `ApprovalAuditLog` model; `appendApprovalAuditLog`; customer detail UI (`app.customers.$id.tsx`); Phase 03C/04 tests. |
| Confirmed | **Complete.** |

#### 23. Bulk approve and reject operations — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Customers index selection + bulk menu (`app.customers._index.tsx` ~L832+, L1404, L1924+); i18n `bulkApprove`/`bulkReject`. |
| Confirmed | **Complete.** |

#### 24. Duplicate registration prevention — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | `api.register.tsx` duplicate email paths (~L586, L657 `email_already_registered`); guest vs owner nuances. |
| Confirmed | **Complete** for email-centric duplicates. |

---

### Security and Performance

#### 25. Spam protection and rate limiting — **COMPLETE (LOCAL)** · P1 · M

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13B durable `RateLimitBucket` (staging/shadow **30/30**), atomic fixed-window upserts, HMAC keys, streamed body limits, shop-first before email, fail-closed register/phone, honeypot, Settings status. Flag `APPROVEFY_DURABLE_RATE_LIMIT`. **No** CAPTCHA/Redis. Production migrate + pepper + flag still required. Report: `docs/approvefy-v2-distributed-rate-limit-implementation-report.md`. |
| Confirmed | **LOCAL COMPLETE** — multi-instance durable limiter verified on isolated PG; not a claim of complete bot prevention or production activation. |

#### 26. Secure business document uploads — **COMPLETE** · P3 · —

| Dimension | Assessment |
|---|---|
| Evidence | Magic-byte MIME validation (`validateUploadedFileBuffer`); tenant-scoped paths; `RegistrationFile`; private storage adapter; authenticated downloads; Premium plan gate `planAllowsFileUpload`. **Phase 13H.2 (LOCAL):** `RegistrationUploadIntent` + app-proxy authorize/verify/claim; HMAC attempt tokens; local `APPROVEFY_LOCAL_STORAGE_DIR` transport; remote `createSignedUploadUrl` (`upsert: false`) code path; durable upload rate limits; 8-language upload UX behind `APPROVEFY_DIRECT_UPLOAD`. Tests: `phase13h2-secure-direct-upload.test.mjs` **14/14**. |
| Confirmed | **Complete** (Premium) for **security when bytes arrive**. **Direct-upload path: COMPLETE (LOCAL)** — 1 MB PDF verified on local Storage; 25 MB+1 rejected at authorize; **not** production 25 MB ready. Legacy base64→`api.register` **production body-limit blocker unchanged** (Vercel 4.5 MB / beta ≤20 MiB). Prod migrate, Storage, `network_access`, flag, theme release **not** approved. Report: `docs/approvefy-v2-secure-direct-upload-implementation-report.md`. Prod Storage public-bucket containment still an **owner ops** item (Phase 08B). |

#### 27. Protected customer data + GDPR — **COMPLETE** · P0 ops · —

| Dimension | Assessment |
|---|---|
| Evidence | Compliance webhooks in TOML; `gdpr-compliance.server.ts` for data_request / redact / shop_redact; encryption; audit redaction patterns. |
| Manual | Partner PCD Level 2 approval + privacy policy are **owner**. |
| Confirmed | Code path **complete**. |

#### 28. Registration conversion analytics — **COMPLETE (LOCAL)** · P2 · M

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13F lifecycle + Phase 13F.2 consented `RegistrationAnalyticsSession` funnel (views/starts/tracked submits, rates, retention 90d, app-proxy ingest, server attribution, GDPR wipe). Staging migrate **31/31**. Storefront JS +2,543 B / CSS Δ0. Production migrate **not** done. |
| FE / BE / SF / API | Ready / Ready / consent-gated beacon / Admin analytics + `/api/analytics-session` |
| Tests | `phase13f-conversion-analytics.test.mjs` + `phase13f2-analytics-session-funnel.test.mjs` · suite **664/664** |
| Confirmed | **LOCAL COMPLETE** for accurate conversion tracking + privacy + DB performance + authoritative attribution. Production collection gated. Report: `docs/approvefy-v2-conversion-funnel-implementation-report.md`. |

#### 29. Form accessibility and localization — **COMPLETE (LOCAL)** · P1 · M

| Dimension | Assessment |
|---|---|
| Evidence | Phase 13G: 8-locale admin/storefront packs complete (`check:i18n` PASS); admin↔storefront language isolation regressions; Liquid unique IDs; storefront login i18n; Form Builder chrome packs; consent-gated analytics attribution; keyboard reorder alternatives; analytics accessible summaries. Suite **677/677**. Manual AT/contrast/zoom outstanding. |
| FE / BE / SF / API | Ready / Ready / localized Liquid+JS / Admin i18n packs |
| Tests | `phase13g-accessibility-localization.test.mjs` (+ updated liquid-first ID contracts) |
| Confirmed | **LOCAL COMPLETE** for advertised locale packs + a11y contracts. **Not** WCAG certification. Reports: `docs/approvefy-v2-accessibility-localization-report.md`, `docs/approvefy-v2-locale-coverage-report.md`. |

#### 30. Storefront rendering and loading performance — **PARTIAL** · P1 · M

| Dimension | Assessment |
|---|---|
| Evidence | Deferred main JS; lazy direct-upload chunk (not render-blocking); compact country metadata; singleton document listeners; config preload demoted when snapshot metafield present; Liquid-first `approvefy-storefront-form` field render. **P0 fix:** snapshot publish/read-back PASS (`docs/approvefy-v2-p0-reliability-report.md`). **13I:** main JS **179,934 / 51,041** gzip (targets 160k / 46k gzip **not met**); CSS unchanged **44,157**. Tests: `phase13i-performance-optimization.test.mjs` **14/14**; storefront asset placement tests unchanged. |
| FE / BE / SF / API | Ready / Ready / smaller critical JS + optional upload chunk / unchanged proxy |
| Tests | `phase13i-performance-optimization.test.mjs` + existing storefront harness tests |
| Confirmed | **LOCAL** byte + architectural improvements; **no** Lighthouse/CrUX/owner first-paint evidence → **PARTIAL**. Report: `docs/approvefy-v2-performance-optimization-report.md`. |

---

## Aggregate matrix (quick view)

| # | Feature | Status | Pri |
|---|---|---|---|
| 1 | Conditional field logic AND/OR | COMPLETE | P2 |
| 2 | Full / half width fields | COMPLETE | P3 |
| 3 | Multi-step forms | COMPLETE | P3 |
| 4 | Field-specific validation rules | COMPLETE (LOCAL) | P1 |
| 5 | Custom regex validation | PARTIAL | P2 |
| 6 | Country-based requirements | COMPLETE (LOCAL) | P2 |
| 7 | Reusable form templates | COMPLETE (LOCAL) | P2 |
| 8 | Form import / export | COMPLETE (LOCAL) | P3 |
| 9 | Form version history | COMPLETE (LOCAL) | P3 |
| 10 | Desktop / tablet / mobile previews | COMPLETE (LOCAL) | P3 |
| 11 | Safe test registration mode | COMPLETE (LOCAL) | P2 |
| 12 | Smart form health checks | COMPLETE (LOCAL) | P2 |
| 13 | Customer metafield mapping | COMPLETE (LOCAL) | P1 |
| 14 | Customer tag mapping | COMPLETE | P3 |
| 15 | Shopify Flow triggers/actions | PARTIAL | P1 |
| 16 | Customer account compatibility | COMPLETE | P3 |
| 17 | Checkout guard compatibility | COMPLETE | P3 |
| 18 | Plus B2B company/location | PARTIAL | P1 |
| 19 | Automatic approval rules | COMPLETE (LOCAL) | P1 |
| 20 | Approval/rejection emails | COMPLETE | P3 |
| 21 | Application status tracking | COMPLETE | P3 |
| 22 | Approval audit logs | COMPLETE | P3 |
| 23 | Bulk approve/reject | COMPLETE | P3 |
| 24 | Duplicate prevention | COMPLETE | P3 |
| 25 | Spam protection / rate limiting | COMPLETE (LOCAL) | P1 |
| 26 | Secure document uploads | COMPLETE | P3 |
| 27 | PCD / GDPR handling | COMPLETE | P0* |
| 28 | Conversion analytics | COMPLETE (LOCAL) | P2 |
| 29 | Accessibility + localization | COMPLETE (LOCAL) | P1 |
| 30 | Storefront render performance | PARTIAL | P1 |

**Reconciled totals: COMPLETE 26 · PARTIAL 4 · MISSING 0 · BROKEN 0** (#29 a11y+i18n LOCAL COMPLETE; #28 conversion funnel LOCAL; #10 responsive previews LOCAL; #6 country requirements LOCAL; #19 conditional auto-approval LOCAL; #25 spam durable LOCAL; #5 safe-pattern PARTIAL; #15 Flow PARTIAL; #18 Plus B2B PARTIAL; #30 storefront perf PARTIAL).

\*Code complete; Partner Dashboard / production Storage containment remain owner ops (P0 ops, not product rebuild).

---

## Stage 5 — Dependency-aware implementation roadmap

### P0 — Bugs, security, data integrity (do first)

#### Phase A — Liquid-first snapshot publish reliability — **DONE (P0 2026-12-06)**
- Implemented: storefront-only shop definition access; app-primary + shop best-effort; `compareDigest` CAS; permanent/transient retry policy; form-builder sync status toast.
- Live preview publish + metafield read-back **PASS**. Owner Liquid paint still manual.
- Report: `docs/approvefy-v2-p0-reliability-report.md`.

#### Phase B — Production containment (owner-authorized, separate track)
- Storage public→private, `vercel.json` cache, encryption key — already documented in Phase 08B docs. **Out of scope for feature work; still P0 ops.**

### P1 — High-value merchant features

#### Phase C — Shopify Flow triggers (recommended next product feature)
- **Status (2026-12-06):** **PARTIAL locally** — three triggers + durable FlowOutbox (staging/shadow only) + gated Cron prep + **426/426** tests. Remaining: owner manual Flow run verification; production migration/Cron approval; Flow actions later.
- **Reports:** `docs/approvefy-v2-shopify-flow-report.md`, `docs/approvefy-v2-flow-outbox-implementation-report.md`.

#### Phase D — Stronger spam protection — **LOCAL COMPLETE (2026-12-06 Phase 13B)**
- **Shipped:** Durable `RateLimitBucket` + HMAC + streamed body limits + honeypot + Settings status. Report: `docs/approvefy-v2-distributed-rate-limit-implementation-report.md`.
- **Remaining for production:** migrate + `APPROVEFY_RATE_LIMIT_PEPPER` + `APPROVEFY_DURABLE_RATE_LIMIT=1`; optional CAPTCHA only with separate approval.
- **Status:** Feature **#25 COMPLETE (LOCAL)**.

#### Phase E — Customer metafield mapping — **LOCAL COMPLETE (2026-12-06)**
- Implemented: Form Builder Advanced mapper; definition discovery; on-approval sync with overwrite policies + compareDigest; conditional exclusion; durable status in workflow meta (**no DB migration**).
- Remaining: owner live read-back on `test-kqnmlfaz`; optional dedicated outbox worker only if approved later.
- Report: `docs/approvefy-v2-customer-metafield-mapping-report.md`.

#### Phase F — Field validation enhancements + auto-approval rules (ordered)
1. ~~Extend field validation (min/max length, custom messages) without freeform regex~~ — **DONE locally** (`docs/approvefy-v2-advanced-validation-report.md`).
2. Then optional auto-approve rules on tags/fields (server-side only), reusing approvalMode.

#### Phase G — Live Plus B2B verification
- **Scope:** Run Phase 08C on Plus-capable store; no product rewrite if engine already complete.
- **Dependencies:** Owner authorization for Plus store.

### P2 — Advanced automation

- Conditional field logic (AND/OR) — **DONE (Phase 05 local)** — `docs/approvefy-v2-conditional-logic-report.md`.
- Country-based requirements — can share condition engine with #1.
- Form health checks — **LOCAL COMPLETE** (`docs/approvefy-v2-form-health-check-report.md`).
- Safe test mode — **LOCAL COMPLETE** (`docs/approvefy-v2-test-registration-mode-report.md`).
- Conversion analytics — **LOCAL COMPLETE** (13F.2 session funnel); production migrate/collection still gated.
- Form templates gallery — **LOCAL COMPLETE** (Standard+ catalog; blank on Basic; Premium file template).

### P3 — Premium / optional

- Tablet preview width.
- Form import/export (with schema validation).
- Version history/restore (new table; migrate carefully).
- Unrestricted custom regex only via separately approved linear-time runtime (safePattern already shipped; #5 remains PARTIAL).

### Recommended single next feature

**Verify live Shopify Flow workflows on the preview store** using `docs/approvefy-v2-shopify-flow-live-verification.md`, then decide on durable rate-limit migration approval or Flow actions if authorized.

Flow triggers + local durable outbox remain PARTIAL until live Flow evidence. Spam protection durable RL is COMPLETE locally (#25); production activation still gated.

---

## Stage 6 — Manual verification still required (owner)

1. Form Elements visual checklist (`docs/approvefy-v2-form-elements-report.md` §14).
2. Soft-refresh registration page after snapshot publish fix (FR/EN).
3. Real Shopify OTP / Classic account walkthrough.
4. Checkout Validation Function on a live cart (non-Plus vs Plus Strict B2B).
5. Plus company approval on a Plus-capable store.
6. Partner Dashboard: PCD Level 2 field approvals.
7. Network access preview testing for `allowed_sources`.
8. Production Storage containment / Phase 08B blockers (separate from this audit).
9. Align production TOML / install scopes with `read_validations` + `write_validations` before relying on Checkout Function lifecycle in production (staging already declares them).
10. Refresh `.env.example` `SCOPES` to match `APP_OAUTH_SCOPES` (companies + markets) when next touching local onboarding docs.
11. Shopify Flow **run-history** checklist (`docs/approvefy-v2-shopify-flow-live-verification.md`) on `test-kqnmlfaz.myshopify.com` while preview runs.
12. Conditional logic manual checklist (`docs/approvefy-v2-conditional-logic-report.md` §17).
13. Phase 13A spam manual checks (`docs/approvefy-v2-phase13a-spam-protection-report.md` §21) — honeypot / 429 / Settings card.

---

## Safety confirmation

- Worked only on `feature/approvefy-v2`.
- Uncommitted work preserved (no stash/reset).
- Phase 13A local hardening implemented; **no** new migration, CAPTCHA, commits, pushes, merges, deploys, or production Cron.
- Isolated local staging/tests only.
- No computer-use / browser GUI automation.
- Confirmed findings labeled; live Shopify Flow run history explicitly pending owner verification.
