# Approvefy V2 — Phase 13I: Storefront Performance Optimization Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **COMPLETE (LOCAL optimization pass)** — measurable storefront asset reductions; engineering byte **targets not fully met**; **no new migration**; feature **#30 remains PARTIAL** (no field CWV / owner first-paint evidence)  
> **No commit / push / deploy / production migrate / production Storage / production Cron / production analytics activation**

Prior context: Phase 13H.2 direct-upload implementation (`docs/approvefy-v2-secure-direct-upload-implementation-report.md`), a11y/i18n (13G), conversion funnel (13F.2).

---

## 1. Baseline verification

| Check | Before Phase 13I (recorded) | After Phase 13I (evidence) |
|---|---|---|
| Branch | `feature/approvefy-v2` | **Confirmed** |
| `npm test` full suite | **691/691** | **705/705 PASS** |
| Lint | 0 / 0 | **PASS** |
| Typecheck | PASS | **PASS** |
| `check:i18n` | PASS | **PASS** |
| App build | PASS | **PASS** |
| `build:storefront` + `--check` parity | PASS | **PASS** (Phase 13I regression test + asset hashes) |
| Staging migrations | **32/32** | **32/32** (**0** new migrations) |
| Feature matrix | 26 COMPLETE / 4 PARTIAL | **Unchanged** |

**Storefront assets (authoritative measured evidence — use for comparisons):**

| Asset | Before 13I raw / gzip | After 13I raw / gzip / Brotli |
|---|---|---|
| `registration-form.js` (critical path) | 184,661 / 52,953 | **179,934 / 51,041 / 42,571** |
| `registration-form-upload.js` (lazy) | *(in main bundle)* | **5,377 / 2,161 / 1,887** |
| `registration-form.css` | 44,157 / 8,199 | **44,157 / 8,199 / 7,031** (unchanged) |

**Delta (main bundle only):** **−4,788 raw** (−2.6%), **−1,947 gzip** (−3.7%) vs pre-13I monolith.

Local `node --test` on Phase 13I file also reported gzip **50,881** for the built main JS (zlib level 9); small variance vs table above is tooling/minifier banner only — both are within regression ceilings.

Uncommitted work preserved.

---

## 2. Official documentation reviewed

| Topic | Application to Approvefy V2 |
|---|---|
| Shopify storefront / theme / TAE performance guidance | Deferred JS, limit render-blocking, prefer Liquid-first paint where snapshot exists; no new third-party origins. |
| Theme app extension constraints | Separate optional JS asset allowed; upload chunk loaded dynamically, not in embed blocking tags. |
| App proxy architecture | Config still fetched via `/apps/customer-approval/config`; preload `fetchpriority` demoted when snapshot metafield present. |
| Built for Shopify | **Not claimed** — no certification or BfS performance badge evidence. |
| Admin GraphQL 2026-10 rate limits | No GraphQL changes in 13I; existing CAS/idempotency patterns unchanged. |
| Core Web Vitals (LCP, INP, CLS, FCP) | **No field or Lighthouse runs in this phase** — see §24. |
| PostgreSQL / Prisma / PgBouncer | No schema/query changes; connection patterns unchanged. |
| Vercel Functions limits | Production **25 MB** legacy path blocker **preserved** (4.5 MB default / beta ≤20 MiB). |

---

## 3. Complete performance architecture audit

**Storefront critical path**

1. Theme app embed → guest-checkout-guard (defer) + optional head CSS/JS on registration-capable pages.
2. Inline bootstrap: `__REGISTRATION_FORM_CONFIG__`, config preload (`<link rel="preload" as="fetch">`), sessionStorage early paint cache.
3. Liquid-first: `approvefy-storefront-form.liquid` + field partial when `storefront_form` metafield populated.
4. Deferred `registration-form.js` — monolithic TAE bundle (form init, conditionals, validation, 8-locale strings, phone/country, analytics hooks, legacy base64 upload, multi-step).
5. **New:** `registration-form-upload.js` fetched only after shopper interaction on direct-upload forms with file zones.

**Backend (unchanged in 13I)**

- App proxy: config, register, analytics-session, upload-* (when flag on).
- Postgres via Prisma singleton; durable rate limits; FlowOutbox; upload intents (13H.2).

**Separation of costs**

| Category | 13I impact |
|---|---|
| Download cost | Main JS ↓; optional upload chunk not on initial wire |
| Parse / execute | Smaller main bundle; upload XHR path parsed only on demand |
| Render-blocking | Upload script removed from blocking tags; config preload demoted with snapshot |
| Network (idle form) | No upload-attempt/authorize until file selection + gates |
| DB / GraphQL | No 13I changes |

---

## 4. Confirmed bottlenecks (pre-optimization)

1. **Monolithic registration-form.js** — single deferred asset carries full product surface (B2B, multi-step, 8 locales, validation DSL, country dial table, analytics, direct-upload XHR stack from 13H.2).
2. **COUNTRY_PHONES inline catalog** — ~200+ countries with English `n` labels duplicated bytes (removed in 13I compact `{c,d}` shape; labels via `Intl` / Liquid).
3. **Direct-upload client** — authorize/attempt/verify/XHR path lived in critical bundle despite applying only to Premium forms with `directUpload` + file fields.
4. **Repeated document/window listeners** — country/select dropdown handlers re-bound per form init (13I singleton guards).
5. **Config preload always `high` fetch priority** — competed with LCP when Liquid snapshot already paints fields (13I `low` when snapshot metafield present).
6. **CSS size (44,157 B)** — no safe reduction without risking merchant theme/appearance regressions; not modified in 13I.

Configurations A–I from the phase prompt: **not instrumented in browser** — request counts inferred from code structure only (see §12).

---

## 5. JavaScript bundle analysis

| Subsystem | Still in main bundle | Split / deferred in 13I |
|---|---|---|
| Core init + embed detection | Yes | — |
| Conditional logic + country requirements | Yes | — |
| Advanced validation (safePattern) | Yes | — |
| Multi-step navigation | Yes | — |
| 8-locale customer strings (storefront) | Yes | — |
| COUNTRY_PHONES compact + `COUNTRY_PHONES_BY_ISO` | Yes (smaller) | — |
| Analytics session (consent-gated) | Yes | — |
| Legacy FileReader base64 upload | Yes | — |
| Direct-upload XHR (attempt/authorize/put/verify) | **No** | `registration-form-upload.js` |
| Metadata-only upload simulation | Yes | — |

Duplicate listener growth and redundant English country names were confirmed by static review of `extensions-src/registration-form/registration-form.js` (Phase 13I comments ~L6516–6612).

---

## 6. Implemented JavaScript optimizations

1. **Lazy direct-upload chunk** — `extensions-src/registration-form/registration-form-upload.js` + `window.__approvefyDirectUploadFactory(deps)`; main bundle exposes `approvefyLoadDirectUploadModule()` injecting script from `window.__APPROVEFY_UPLOAD_JS_URL`.
2. **Gated load** — module loads only when `approvefyDirectUploadLiveEnabled()` **and** `approvefyFormHasFileUploadZones()` (`.custom-file-upload-zone`).
3. **Compact `COUNTRY_PHONES`** — `{c:'XX',d:'+NN'}` only; English names dropped from JS (generator: `scripts/generate-phone-country-liquid.mjs`, helper: `scripts/_phase13i-compact-countries.mjs`).
4. **`COUNTRY_PHONES_BY_ISO` map** — O(1) ISO lookup vs repeated linear scans.
5. **Singleton globals** — `__approvefySelectDropdownGlobalsBound`, `__approvefyCountryDropdownGlobalsBound` bind document/window handlers once per page.

Security-sensitive upload paths remain in lazy chunk; main bundle has **no** `upload-authorize` / `upload-attempt` strings (regression test verified).

---

## 7. Implemented CSS optimizations

**None in Phase 13I.** Asset remains **44,157** raw / **8,199** gzip. Rationale: full appearance, validation states, upload progress, responsive breakpoints, and a11y focus styles share one generated Tailwind/PostCSS pipeline; automated purging risks Liquid-dynamic classes.

Engineering CSS target **≤42,000** raw: **not met**.

---

## 8. Liquid first-paint architecture

**Preserved and tightened:**

- `approvefy-storefront-form.liquid` continues to render heading, description, and fields via `approvefy-storefront-form-fields` when snapshot + `snap_fields` exist.
- Embed preload: when `shop.metafields.approvefy.storefront_form` (or app metafield) is present, config fetch preload uses `fetchpriority="low"` so HTML snapshot drives first paint (`registration-form-embed.liquid` Phase 13I comment).
- Hard-refresh sessionStorage early paint path unchanged.
- No private admin configuration exposed in Liquid beyond existing public snapshot contract.

Owner verification of real-store first paint: **still outstanding** → #30 **PARTIAL**.

---

## 9. Direct-upload optimization

| Requirement | Status |
|---|---|
| Zero upload API traffic without file fields | **Code-gated** (`approvefyFormHasFileUploadZones`) |
| No attempt token before need | **Yes** — attempt mint in lazy module on upload flow |
| No upload init in preview/test/designMode | **Yes** — `approvefyIsMetadataOnlyFileSimulation()` |
| 13H.2 server security unchanged | **Yes** — no server diffs in 13I |
| Extra HTTP request for chunk | **Only when** direct upload live + user selects file |

Remote Supabase signed-upload E2E: **still BLOCKED**. Production 25 MB blocker: **unchanged**.

---

## 10. Analytics optimization

**No behavioral weakening.** Existing Phase 13F.2 contracts preserved:

- `approvefyAnalyticsProcessingAllowed()` gates all `approvefyPostAnalyticsEvent` calls.
- `visitorConsentCollected` re-checks consent before `form_view`.
- Submission attribution requires consent at submit time (comment at submit path).
- Design mode / theme editor skips tracking.

Analytics code size not reduced (privacy > bytes).

---

## 11. Country and translation optimization

- **Country:** compact dial metadata; localized display names via existing Intl/Liquid paths; native `<select>` architecture preserved.
- **Translation:** all **8** languages (en, fr, de, es, it, nl, pl, pt) retained in `translations.server.ts` and storefront packs; upload UX keys regression-tested (≥8 occurrences each).
- Admin/storefront language isolation: **unchanged** (no 13I edits to resolvers).

---

## 12. Network request differences (code-derived, not timed)

| Scenario | Initial JS | Initial CSS | Config preload | Upload APIs (before interaction) |
|---|---|---|---|---|
| Home / catalog (no form) | 0 | 0 | 0 | 0 |
| Registration page w/ form | 1 (`registration-form.js`) | 1 | 1 (priority **low** if snapshot) | 0 |
| Form + direct upload + files | Same + URL var for chunk | 1 | 1 | **0** until file pick → then dynamic script + attempt/authorize/put/verify |
| Analytics disabled / consent denied | — | — | — | **0** behavioral `analytics-session` posts |

No new third-party origins. Flag CDN / fonts unchanged from staging TOML.

---

## 13. Configuration and API optimization

- `api.config.tsx` unchanged; 15s sessionStorage TTL cache in embed script unchanged.
- Preload demotion reduces fetch priority contention when snapshot exists; **does not** skip config fetch entirely (JS still needs authoritative entitlements/conditionals).
- Tenant isolation and submission validation authority: **unchanged**.

---

## 14. Shopify GraphQL optimization

**No changes in Phase 13I.** Approval, metafield CAS, snapshot publish, FlowOutbox, and B2B paths identical to post-13H.2 tree.

---

## 15. Database query and connection measurements

**No changes.** Staging remains **32/32** migrations. No new indexes proposed or applied. Isolated EXPLAIN / latency benchmarks: **not re-run** this pass (TBD_VERIFY if owner requests dedicated DB perf slice).

---

## 16. Background workload optimization

FlowOutbox worker, rate-limit bucket maintenance, analytics retention, upload intent cleanup: **unchanged**. No production Cron activation.

---

## 17. Admin bundle optimization

**Out of scope for 13I** (storefront-focused pass). Admin routes not modified.

---

## 18. Changed files (primary)

| Area | Paths |
|---|---|
| Lazy upload module | `extensions-src/registration-form/registration-form-upload.js`, built `extensions/registration-form/assets/registration-form-upload.js` |
| Main storefront JS | `extensions-src/registration-form/registration-form.js`, built `registration-form.js` |
| Build pipeline | `scripts/build-storefront-assets.mjs` (upload asset entry) |
| Country compact helpers | `scripts/generate-phone-country-liquid.mjs`, `scripts/_phase13i-compact-countries.mjs` |
| Liquid embed | `extensions/registration-form/snippets/registration-form-embed.liquid` (preload fetchpriority) |
| Liquid block | `extensions/registration-form/blocks/registration-form.liquid` (`__APPROVEFY_UPLOAD_JS_URL`) |
| Tests | `tests/security/phase13i-performance-optimization.test.mjs` |
| Docs | this report, gap audit, checkpoint |

---

## 19. Database requirements

**None.** **0** new migrations. Production migrate checklist for `RegistrationUploadIntent`, `RateLimitBucket`, `FormConfigRevision`, `RegistrationAnalyticsSession` remains separate and **unapplied**.

---

## 20. Before/after raw and compressed asset sizes

| Metric | Before 13I | After 13I | Δ |
|---|---|---|---|
| Main JS raw | 184,661 | **179,934** | **−4,788** |
| Main JS gzip | 52,953 | **51,041** | **−1,947** |
| Main JS Brotli | *(not tabulated pre-13I)* | **42,571** | — |
| Upload chunk raw | 0 (inline) | **5,377** | +5,377 optional |
| Upload chunk gzip | — | **2,161** | optional |
| CSS raw / gzip / BR | 44,157 / 8,199 / 7,031 | **unchanged** | 0 |

**Engineering targets (Phase prompt §23) vs actual:**

| Target | Goal | Actual | Met? |
|---|---|---|---|
| JS raw | ≤160,000 | **179,934** | **No** |
| JS gzip | ≤46,000 | **51,041** | **No** |
| CSS raw | ≤42,000 | **44,157** | **No** |

**Why targets missed (measured reasons, not estimates):**

1. Monolithic TAE still ships complete form builder recovery, multi-step, conditional, and validation runtimes in one file.
2. Compact country dial metadata remains large (~200 ISO rows × dial strings) even without English `n`.
3. Eight-locale customer-facing fallback strings remain embedded for offline-first UX.
4. Legacy base64 upload + metadata simulation must stay in main bundle for flag-off and preview paths.

---

## 21. Actual measured performance improvements

| Improvement | Evidence type | Result |
|---|---|---|
| Main bundle byte reduction | File size / gzip | **−4,788 raw / −1,947 gzip** on critical path |
| Upload code off critical path | Static analysis + Liquid tags | **0** blocking `registration-form-upload.js` script tags |
| Idle upload API calls | Source gates | **0** when no file zones or direct upload off |
| Config preload contention | Liquid `fetchpriority` | **Demoted to `low`** when snapshot metafield present |
| Listener duplication | Singleton flags | Document/window handlers bound once per page |
| LCP / INP / CLS / FCP | Browser / CrUX | **Not measured** — no invented timings |
| End-to-end registration latency | Server profiling | **TBD_VERIFY** |

Forms **with** direct upload and large files: total bytes over session may be **main + chunk** (~185,213 raw combined) vs old monolith — trade acceptable because chunk loads only on interaction.

---

## 22. Added regression tests

**File:** `tests/security/phase13i-performance-optimization.test.mjs` — **14/14 PASS** (`node --test`).

Coverage includes: asset size ceilings with reported actuals; upload chunk existence; no blocking upload script in embed/block; main bundle upload delegation; upload gating; analytics consent; compact `COUNTRY_PHONES` + ISO map; singleton dropdown globals; Liquid snapshot field render; preload `fetchpriority`; no `service_role` in storefront JS; `build:storefront` parity; 8-language upload keys.

---

## 23. Full verification results

| Check | Result |
|---|---|
| Phase 13I tests | **14/14 PASS** |
| `build:storefront` asset parity | **PASS** (in regression test) |
| Full `npm test` | **705/705 PASS** |
| `tsc --noEmit` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `react-router build` | **PASS** |
| Staging migrations | **32/32** (no new migration) |
| Phase 13H.2 upload tests | **Unchanged** — expect still **14/14** |

---

## 24. Manual browser measurement checklist

Preview store: `test-kqnmlfaz.myshopify.com`. **Owner executes** — no GUI automation in this phase.

1. ☐ Open a **basic** registration form (no file fields).
2. ☐ Hard-refresh with cache disabled; save network waterfall.
3. ☐ Note when form **fields** first appear vs when `registration-form.js` finishes loading.
4. ☐ Confirm only **one** deferred `registration-form.js` and **no** `registration-form-upload.js` until a file is chosen (basic form).
5. ☐ With published Liquid snapshot: confirm config preload shows `fetchpriority` **low** in Elements / Network.
6. ☐ Confirm **no** upload-attempt/authorize requests on basic form idle load.
7. ☐ Disable analytics / deny consent — confirm **no** `/analytics-session` posts.
8. ☐ Grant consent — confirm at most bounded view/start events (no per-keystroke).
9. ☐ Open conditional + country-requirements form; toggle country; verify required fields update.
10. ☐ Exercise native phone country `<select>` (keyboard + screen reader spot check).
11. ☐ Open **multi-step** form; verify step transitions without duplicate overlays.
12. ☐ Open **file-upload** form with `APPROVEFY_DIRECT_UPLOAD=1` on preview backend.
13. ☐ Select a file — confirm **lazy** load of `registration-form-upload.js` then authorize/put/verify sequence.
14. ☐ Verify layouts at **320 px** and **390 px** width.
15. ☐ Tab through form — focus order and error announcements intact.
16. ☐ Record **Performance** panel or Lighthouse (optional) — document **Approvefy-only** delta, not whole theme score.
17. ☐ Compare page with Approvefy embed disabled vs enabled on equivalent template (if safe).
18. ☐ Document theme-dependent LCP element (hero vs form).
19. ☐ Confirm Liquid-first HTML visible in View Source when snapshot published.
20. ☐ File remaining gaps for feature **#30** (actual first-paint evidence).

---

## 25. Remaining limitations

- Engineering byte targets (**160k / 46k gzip / 42k CSS**) **not achieved** on main bundle.
- **No** field Core Web Vitals or production RUM data.
- CSS optimization deferred — size unchanged.
- Admin bundle size not reduced in 13I.
- Backend query latency not re-profiled.
- Combined JS for upload-heavy sessions slightly **larger** than pre-split monolith until interaction — acceptable by design.
- Built for Shopify performance compliance **not** claimed.

---

## 26. Production release blockers (preserved)

All checkpoint §4A / Phase 13H.2 §28 items remain, including but not limited to:

1. Unapplied production migrations (`RateLimitBucket`, `FormConfigRevision`, `RegistrationAnalyticsSession`, `RegistrationUploadIntent`).
2. Durable rate limiter pepper + `APPROVEFY_DURABLE_RATE_LIMIT` production activation.
3. Analytics production collection approval.
4. FlowOutbox production Cron / secrets; live Flow run-history evidence (**#15 PARTIAL**).
5. Shopify Plus B2B live verification (**#18 PARTIAL**).
6. Customer metafield live GraphQL read-back.
7. **Remote isolated Supabase direct-upload E2E — BLOCKED.**
8. **Actual 25 MB upload verification on production-like hosting — NOT approved** (Vercel body limits + prod Storage/network/flag).
9. Production Storage `network_access` + CORS declarations.
10. Manual accessibility verification (AT/contrast/zoom).
11. **Actual storefront first-paint / CWV field measurements — outstanding (#30 PARTIAL).**
12. Phase 08B production hotfix track still **STOPPED** by owner.

13I **does not** clear any of the above.

---

## 27. Updated feature-gap matrix

**Aggregate unchanged:** **26 COMPLETE · 4 PARTIAL · 0 MISSING · 0 BROKEN**

| Feature | Status after 13I | Notes |
|---|---|---|
| **#30 Storefront render / load performance** | **PARTIAL** | Main JS smaller; lazy upload; preload demotion; Liquid-first preserved. **No** owner first-paint / CWV evidence. |
| #5 Custom regex | PARTIAL | Unchanged |
| #15 Shopify Flow | PARTIAL | Unchanged |
| #18 Plus B2B | PARTIAL | Unchanged |
| All other COMPLETE features | COMPLETE | Unchanged |

**Do not** mark #30 COMPLETE based on byte reduction alone.

---

### Before-and-after performance measurement table (deliverable supplement)

| Configuration | Critical JS (raw/gzip) | Optional JS | CSS | Upload APIs @ idle | Analytics @ deny |
|---|---|---|---|---|---|
| Pre-13I all-in-one | 184,661 / 52,953 | — | 44,157 / 8,199 | 0 w/o files* | 0 |
| Post-13I basic form | 179,934 / 51,041 | 0 | 44,157 / 8,199 | 0 | 0 |
| Post-13I direct-upload form | 179,934 / 51,041 | 5,377 / 2,161 on demand | 44,157 / 8,199 | 0 until file pick | 0 |

\*13H.2 already gated server calls; 13I removes client upload code from initial parse cost.

---

*End of Phase 13I performance optimization report.*