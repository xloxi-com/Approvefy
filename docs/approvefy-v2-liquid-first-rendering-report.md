# Approvefy V2 — Liquid-First Storefront Rendering Report

> **Date:** 2026-12-06 (updated — layout + translation regressions fixed)  
> **Branch:** `feature/approvefy-v2`  
> **Dev store:** `test-kqnmlfaz.myshopify.com`  
> **Scope:** Storefront registration form rendering architecture (Liquid-first)  
> **Production:** untouched (no push, deploy, merge, or production metafield/DB writes)

---

## 1. Original loading bottleneck

The theme app extension block rendered only a **“Loading form…”** spinner. Visible form HTML required:

1. Deferred `registration-form.js` download/parse
2. Authenticated app-proxy `GET /apps/customer-approval/config`
3. JavaScript building the entire form DOM from the JSON response

Until those completed, buyers saw a spinner—not the registration form.

**Baseline (pre-change, local assets):**

| Asset | Approx size |
|---|---|
| `registration-form.js` (built) | ~149,247 bytes |
| `registration-form.css` (built) | ~41,165 bytes |
| Mandatory config request before first paint | **Yes** (blocking for form visibility) |

Storefront HTML curl against the live store hit the password wall (~204 B redirect body), so live TTFB/HTML size for the registration page could not be measured without owner password access.

---

## 1b. Follow-up root cause (2026-12-06) — “Preparing registration form…”

**Symptom:** Storefront showed `Preparing registration form…` instead of fields.

**Exact trigger:** Liquid branch when `shop.metafields.approvefy.storefront_form` / app metafield was blank (`snap` empty → exceptional recovery markup).

**Why metafield was blank:** Snapshot publish was only wired into Form Builder/Settings saves and `runAppInstallSetup`. Existing shops hit `installSetupDone` cache early-return, so publish never ran unless the merchant saved Form Builder.

**Evidence before publish (GraphQL on `test-kqnmlfaz`):**
```json
{"shopMf":false,"appMf":false}
```

**Fix:**
1. Published the missing snapshot to the isolated store (shop + app metafields; 7 fields; 14,140 bytes).
2. Added `ensureStorefrontFormSnapshotPublished` / `scheduleStorefrontFormSnapshotEnsure` — independent of `installSetupDone`.
3. Scheduled ensure from `app/routes/app.tsx` and `api.config.tsx` (background; does not block responses).
4. Removed normal-path “Preparing registration form…” string; exceptional missing-snapshot copy is a bounded unavailable notice only.

**Liquid HTML evidence (liquidjs render of published snapshot, no JS/config):**  
`tmp/liquid-form-html-evidence.html` / `.json` — contains `data-approvefy-liquid-rendered`, `#custom-registration-form`, `name="company"`, `name="email"`, `name="phone"`, `#custom-submit-btn`, **no** Preparing/Loading text.  
Live storefront page HTML still password-gated (HTTP 302 → `/password`); not marked PASS for live page source.

---

## 1c. Layout + translation regressions (2026-12-06)

**Symptoms (owner screenshot):**
1. All registration fields in one horizontal row with extremely narrow inputs.
2. French storefront locale with English heading/labels but French submit button.

### Exact layout root cause

Liquid field wrappers used CSS class names `width-100` / `width-50` / `width-30`, while the shared storefront stylesheet (JS renderer + Admin Appearance contract) only defines:

- `.custom-form-field.field-w-100` → `grid-column: span 12`
- `.custom-form-field.field-w-50` → `span 6`
- `.custom-form-field.field-w-30` → `span 4`

Without a matching span class, each `.custom-form-field` inside the 12-column `.form-fields-grid` collapsed to the browser default of **one column** → 12 tiny fields in a single row.

### Exact translation root cause

1. Snapshot stored English `heading` / field `label` strings, and Liquid only localized submit via `pack.submit` when `submitBuiltin` / default `"Submit"` matched.
2. Field labels did not look up `pack[field.type]` consistently until the fields snippet preferred translationKey / type-key packs.
3. Snapshot lacked `headingKey` / `descriptionKey` / `submitBuiltin`, so Liquid could not re-resolve heading/description from the active storefront locale pack (French submit worked; heading stayed English).

### Fixes applied

| Area | Change |
|---|---|
| Layout | Liquid emits `field-w-*`; CSS defaults `.form-fields-grid > .custom-form-field` to `span 12`; Tailwind content scans Liquid snippets/blocks |
| Phone | Liquid shell with flag + dial code + `data-approvefy-phone-dd-shell`; JS `hydrateLiquidPhoneDropdownShells` replaces shell without rebuilding the form |
| i18n | Snapshot publishes `headingKey` / `descriptionKey` / `submitBuiltin` + field-type keys in locale packs; Liquid resolves one locale pack then applies keys |
| Contract | Liquid / CSS / progressive JS share `field-w-*` + phone shell markup |

**Republished snapshot on `test-kqnmlfaz`:** 17,825 bytes; `headingKey=b2b_company_heading`; shop+app metafields present; 7 fields.

**Terminal evidence (no browser GUI):** `tmp/liquid-form-html-evidence.json` — `hasFieldW100`, `noWidth100Class`, `hasPhoneDialCode`, `frHasFrenchCompanyLabel/Heading/Submit/FirstName`, `enHasEnglishCompanyLabel/Heading`, `singleCardContainer`, `noPreparingText` all **true**. Live visual browser PASS not claimed.

---

## 1d. Missing placeholder text (2026-12-06)

**Symptom:** Most inputs had no placeholder after Liquid-first migration.

**Exact root cause:** Liquid used only `field.placeholder`. Form Builder fields often omit `placeholder` (unset). The previous JS renderer (`resolveTextFieldPlaceholder`) fell back to the **localized field label** (and type/`*_placeholder` translation keys). Liquid did not, so attributes were empty.

**Fix:** Liquid mirrors JS resolution order — intentional empty (`placeholderEmpty`) → pack `translationKey_placeholder` / `type_placeholder` → merchant `field.placeholder` → type pack keys (phone/address/…) → localized label. Snapshot preserves empty placeholders + `*_placeholder` keys; Form Builder keeps intentional `""`; placeholder CSS uses `--approvefy-secondary-text`.

**Evidence:** EN placeholders e.g. `Company Name` / `Phone number`; FR `Nom de l'entreprise` / `Numéro de téléphone`. Suite includes placeholder regression tests.

---

## 2. Old architecture removed (normal path)

- Normal-path Liquid spinner markup (`approvefy-form-loading` / “Loading form…”) removed from `blocks/registration-form.liquid`
- Normal-path “Preparing registration form…” removed
- Normal path no longer waits on the config API before the form is **visible**
- JS no longer replaces Liquid-rendered form HTML on the happy path (`liquidEnhanceOnly`)

Legacy JS form builder remains as the **recovery / missing-snapshot** path only (when Liquid cannot render a valid snapshot).

---

## 3. New architecture implemented

1. **DB remains authoritative** for Form Builder, Appearance, Languages, Translations, messages.
2. On successful saves (Form Builder, Settings/Appearance/Languages/Translations) and install setup, the app publishes a **public allowlisted snapshot** to Shopify metafields.
3. Theme Liquid reads the snapshot and renders heading, description, fields, labels, inputs, and submit button in the **initial HTML**.
4. Scoped appearance CSS from the snapshot is injected with the form.
5. Deferred JS **progressively enhances** the existing DOM (validation, phone/country, uploads, submission) without rebuilding the form.
6. Config API fetch becomes **background enrichment** (customer-specific approval state, etc.), not a gate for first paint.
7. Server-side registration validation is unchanged and remains authoritative.

---

## 4. Shopify metafield access mechanism (verified)

Verified against Shopify docs (local AI Toolkit search) and existing checkout-guard pattern:

| Mechanism | Namespace / key | Liquid access |
|---|---|---|
| App-owned (preferred write) | `$app:approvefy` / `storefront_form` | `app.metafields["$app:approvefy"].storefront_form.value` |
| Shop dual-write (storefront fallback) | `approvefy` / `storefront_form` | `shop.metafields.approvefy.storefront_form.value` |

- Same dual-write pattern as `checkout_guard` (no `write_themes` required).
- JSON type; budget capped at **60,000** characters with bounded degradation (drop non-default locale packs → help texts → appearance CSS) rather than silent truncation of fields.
- Docs confirm Liquid can read app-owned metafields in theme app extensions; values rendered as markup/CSS/JS must stay allowlisted (not secrets).

Pinned Admin API version for writes: project `2026-10`.

---

## 5. Configuration synchronization design

| Concern | Approach |
|---|---|
| Trigger | Form Builder save/create; Settings save; Translations save; app install setup |
| Revision | `max(form.updatedAt, settings.updatedAt)` millis string |
| Idempotency | Skip write when remote revision is already newer |
| Out-of-order | Numeric revision compare before `metafieldsSet` |
| Retry | `publishStorefrontFormSnapshotSafe` retries once with `force` |
| Failure | Preserve last good metafield; return `storefrontSnapshotPublished: false` + error to admin action |
| Preview | Only publishes after successful DB persist (never unsaved Admin preview) |

Modules:

- `app/lib/storefront-form-snapshot.ts` — pure allowlist builder
- `app/lib/storefront-form-snapshot.server.ts` — GraphQL publish

---

## 6. Security and privacy protections

Explicit allowlist only — never serialize full `AppSettings` / SMTP / tokens.

Excluded from snapshot (non-exhaustive): access tokens, API secrets, SMTP credentials, DB credentials, customer PII, approval records, private notes/URLs, checkout protection internals.

Additional controls:

- Secret-like translation keys stripped via regex allowlist
- Merchant text escaped in Liquid (`escape`) for labels/attributes
- Appearance CSS is app-generated / merchant custom CSS (same trust model as prior API CSS injection)
- Tenant isolation preserved: metafields are per-shop / per-app-installation; publish uses the authenticated admin session for that shop only

---

## 7. Files changed

| File | Role |
|---|---|
| `app/lib/storefront-form-snapshot.ts` | **New** — public snapshot builder |
| `app/lib/storefront-form-snapshot.server.ts` | **New** — metafield publisher |
| `app/routes/app.form-builder.tsx` | Publish after form/appearance save |
| `app/routes/app.settings.tsx` | Publish after settings/translations save |
| `app/lib/app-install.server.ts` | Initial snapshot on install setup |
| `extensions/registration-form/snippets/approvefy-storefront-form.liquid` | Liquid form renderer + locale key resolution |
| `extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid` | Field loop: `field-w-*`, pack labels, phone shell |
| `extensions/registration-form/blocks/registration-form.liquid` | Render snippet; remove spinner |
| `extensions-src/registration-form/styles/registration-form.css` | Default span-12 + `field-w-*` grid contract |
| `extensions-src/registration-form/registration-form.js` | Progressive enhancement + phone shell hydrate |
| `extensions/registration-form/assets/*` | Rebuilt storefront assets |
| `tailwind.storefront.config.cjs` | Content scan includes Liquid blocks/snippets |
| `app/lib/storefront-form-copy.server.ts` | headingKey / descriptionKey / submitBuiltin detect |
| `tests/security/phase12-liquid-first-storefront.test.mjs` | Layout / phone / EN-FR / appearance regressions |
| `docs/approvefy-v2-liquid-first-rendering-report.md` | This report |
| `docs/approvefy-v2-checkpoint.md` | Checkpoint update |

No Prisma migration required.

---

## 8. Before / after asset sizes

| Asset | Before | After |
|---|---|---|
| `registration-form.js` (built) | ~149,247 B | **152,586 B** (liquid-first + phone hydrate) |
| `registration-form.css` (built) | ~41,165 B | **41,389 B** (default span-12 + grid contract) |
| `guest-checkout-guard.js` | ~39,117 B | **39,117 B** |

Sample public snapshot (7 fields, en+fr UI keys): on the order of **a few KB** (well under 60 KB budget).

---

## 9. Before / after request dependencies (normal path)

| Step | Before | After |
|---|---|---|
| Form visible in initial HTML | No | **Yes** (when snapshot published) |
| Config API required before form visibility | **Yes** | **No** |
| Config API still available | Yes | Yes (background / recovery) |
| JS required for interactivity | Yes | Yes (enhancement only) |

---

## 10. Performance measurements (code / terminal)

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | PASS (0 errors; pre-existing warnings only) |
| Storefront build | PASS |
| App build | PASS |
| Isolated `npm test` | **362/362 PASS** |
| Live storefront HTML without password | **Not measured** (password wall) |
| Liquid EN/FR evidence (liquidjs) | **PASS** (`tmp/liquid-form-html-evidence*.html`) |
| Owner browser visual confirmation | **Not claimed** |

Do **not** claim zero load time or guaranteed simultaneous paint on all devices. The architectural win is: **form markup is in the first Shopify HTML response** when a valid snapshot exists.

---

## 11. Automated test results

Suite: `tests/security/phase12-liquid-first-storefront.test.mjs` (**15** tests)

- Public snapshot serialization + secret exclusion
- Revision versioning; Theme Inherit / Custom
- Liquid spinner removal + auto-reconcile contracts
- JS progressive enhancement (no mandatory config for first paint)
- Publish wiring (Form Builder / Settings / install / ensure)
- Liquid HTML evidence without config API
- **`field-w-*` wrappers + default single-column CSS + Tailwind Liquid content scan**
- **Phone shell (flag/dial/dropdown) + hydrate contract**
- **headingKey / descriptionKey / submitBuiltin locale consistency**
- **EN/FR evidence + no loader + single card**
- Appearance CSS / no-duplicate-card shell

Full isolated suite: **362/362 PASS**.

---

## 12. Remaining manual verification (owner)

Not marked PASS until owner confirms:

1. Soft-refresh `/pages/customer-registration` on `test-kqnmlfaz` (FR + EN) — fields stacked full-width; French labels/heading/submit consistent.
2. View Page Source **before** JS: `#custom-registration-form`, `field-w-*`, phone flag/dial shell, **no** Loading/Preparing text.
3. Network: form visible while `/apps/customer-approval/config` may still be pending.
4. Phone dropdown (flags, search, dial codes) works after enhance without layout jump.
5. Appearance width/padding/radius/colors match Admin; single outer card only.
6. Submit still validates server-side.

---

## 13. Known limitations

- Until the first successful snapshot publish, Liquid shows a bounded unavailable notice and JS falls back to the config API path.
- Multi-step progress UI and auth tabs remain JS-enhanced (not fully duplicated in Liquid HTML).
- Phone full country list / search is enhanced by JS (Liquid renders a dial+flag shell first).
- Live HTML timing on the password-protected storefront was not captured in this session.
- Visual browser verification is owner-only (no Computer Use / CDP in this work).

---

## 14. Production safety confirmation

- Work confined to `feature/approvefy-v2`
- No `git push`, merge, deploy, or app release
- No production database / Supabase / Shopify production metafield writes
- No destructive git operations
- Existing uncommitted project work preserved
- Isolated test + typecheck + lint + storefront/app builds only
