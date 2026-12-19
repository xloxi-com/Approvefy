# Approvefy V2 — P0 Reliability & Shopify Integration Hardening

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (isolated staging DB `127.0.0.1:55433`)  
> **Production / `main`:** untouched (no commit, push, merge, migrate, or deploy)

---

## 1. Exact root causes

### Phase A — StorefrontFormSnapshot publish failure

| Finding | Evidence |
|---|---|
| **Primary:** Merchant-owned SHOP metafield definition used illegal `access.admin: MERCHANT_READ` | Live Admin API `2026-10` `metafieldDefinitionCreate` userError **code `INVALID`**, message: `Setting this access control is not permitted. It must be one of ["public_read_write"].` Captured via `scripts/staging/diagnose-storefront-snapshot.cjs` against offline session. |
| Official docs: merchant-owned definitions use **storefront access only** (no `access.admin`) | https://shopify.dev/docs/apps/build/metafields/definitions · https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/metafieldsSet |
| **Fix verification:** `access: { storefront: "PUBLIC_READ" }` creates definition successfully | Same diagnostic: `userErrors: []`, created definition with `admin: PUBLIC_READ_WRITE` (Shopify-assigned) + `storefront: PUBLIC_READ` |
| Dual `metafieldsSet` was atomic — shop definition/access issues could fail the whole write | Pre-fix publisher bundled app + shop metafields in one mutation (`storefront-form-snapshot.server.ts` prior ~L316–340) |
| Secondary historical log `syntax error, unexpected end of file` | Observed in preview server logs during failed ensure/publish; empty/truncated GraphQL body parse path hardened. **Not reproduced** after definition fix + real publish (see §5). |
| Code sites (pre-fix) | `app/lib/storefront-form-snapshot.server.ts` definition `access.admin` (~L107–110); checkout guard shared the same bug (`checkout-guard-metafield.server.ts` ~L76–79) |

### Phase B — Checkout validation scopes

| Finding | Evidence |
|---|---|
| Required for Function lifecycle | `REQUIRED_VALIDATION_SCOPES = read_validations, write_validations` (`checkout-validation-config.ts` ~L18) |
| Staging TOML declares them | `shopify.app.staging-dev.toml` scopes line |
| Production TOML does **not** | `shopify.app.toml` — intentional until owner-authorized expansion |
| Preview install **has** both scopes | Live `currentAppInstallation.accessScopes` includes `read_validations` + `write_validations` |
| Session.scope string can omit reads | Offline session stored a shorter CSV; **installation scopes** are authoritative (lifecycle already queries installation) |
| Admin UI already surfaces missing scopes | `CheckoutProtectionSection.tsx` banner when `!hasRequiredScopes` |

### Phase C — Env consistency

| Finding | Evidence |
|---|---|
| `.env.example` SCOPES omitted companies/markets | Corrected to match `APP_OAUTH_SCOPES` |
| Validation scopes must stay optional | Documented as commented optional line + `OPTIONAL_CHECKOUT_VALIDATION_SCOPES` |

---

## 2. Sanitized Shopify errors (captured)

```json
{
  "phase": "definition_create_with_admin_MERCHANT_READ",
  "userErrors": [{
    "field": ["definition"],
    "message": "Setting this access control is not permitted. It must be one of [\"public_read_write\"].",
    "code": "INVALID"
  }]
}
```

```json
{
  "phase": "definition_create_storefront_PUBLIC_READ_only",
  "userErrors": [],
  "created": {
    "namespace": "approvefy",
    "key": "storefront_form",
    "access": { "admin": "PUBLIC_READ_WRITE", "storefront": "PUBLIC_READ" }
  }
}
```

No access tokens logged.

---

## 3. Implemented fixes

1. **Shop metafield definition access** → `{ storefront: "PUBLIC_READ" }` only (snapshot + checkout guard).
2. **Split metafieldsSet** → app-owned primary (required for `ok: true`); shop dual-write best-effort with warnings.
3. **`compareDigest` CAS** on both writes; one conflict refresh; stale remote revision skip.
4. **Permanent vs transient** classification — Safe publisher does not endlessly retry INVALID/ACCESS_DENIED.
5. **Empty GraphQL body** parse failure → explicit error (never silent success).
6. **Cross-shop formId** check (`id` + `shop`).
7. **Form Builder toast** — saved config acknowledged; sync failure shows “storefront sync pending” (`storefrontSnapshotPublished: false`).
8. **`.env.example` + `app-scopes.server.ts`** scope documentation; optional validation scopes helper.
9. **Lint** — fixed duplicate imports + hook dependency warnings that affected i18n toast correctness.

**Not done (by mandate):** production TOML scope expansion, merchant re-auth, Flow features, DB migrations.

---

## 4. Changed files

| Path | Change |
|---|---|
| `app/lib/storefront-form-snapshot.server.ts` | Definition access, CAS, split write, retry policy |
| `app/lib/storefront-form-snapshot-errors.ts` | **New** pure error helpers |
| `app/lib/checkout-guard-metafield.server.ts` | Same definition access fix |
| `app/lib/app-scopes.server.ts` | Scope map docs + optional validation helpers |
| `app/routes/app.form-builder.tsx` | Sync-failure toast; hook deps |
| `app/routes/app.settings.tsx` | Merge duplicate `storefront-auth` import |
| `app/routes/app.form-config.tsx` | Hook deps for toast i18n |
| `app/routes/app.customers.$id.tsx` | Hook deps |
| `app/routes/app.customers._index.tsx` | Hook deps |
| `app/components/email-templates/EmailCustomizerWorkspace.tsx` | Merge duplicate import |
| `.env.example` | Core scopes + optional validation docs |
| `tests/security/phase14-storefront-snapshot-reliability.test.mjs` | **New** regression suite |
| `scripts/staging/diagnose-*.cjs` | Isolated diagnostics (no secrets) |
| `docs/approvefy-v2-p0-reliability-report.md` | This report |
| `docs/approvefy-v2-feature-gap-audit.md` | Matrix reconcile + #30 note |
| `docs/approvefy-v2-checkpoint.md` | Checkpoint |

---

## 5. Snapshot publish & read-back (live preview)

| Check | Result |
|---|---|
| `publishStorefrontFormSnapshot(..., { force: true })` | **ok: true**, bytes **19583**, revision present |
| Definition create (fixed shape) | **userErrors: []** |
| App metafield read-back | **appHasSnapshot: true** |
| Shop metafield read-back | **shopHasSnapshot: true** (same revision) |
| Owner visual Liquid-first paint | **Manual — not claimed** |

Integration status for publish path: **PASS on authorized preview store** (API read-back). Theme Liquid paint remains owner manual verification.

---

## 6. Scope requirements & approval checklist

### Core (already in `APP_OAUTH_SCOPES` / `shopify.app.toml`)

`read_customers`, `write_customers`, `read_companies`, `write_companies`, `read_locales`, `read_markets`, `read_online_store_pages`, `write_online_store_pages`, `read_themes`, `write_themes`, `write_app_proxy`, `write_products`

### Optional — Checkout Validation Function lifecycle

`read_validations`, `write_validations`

**Owner approval checklist (do not auto-apply to production):**

1. Confirm Cart & Checkout Validation Function eligibility for target merchant plans.
2. Add both scopes to the **published** app configuration TOML intended for production release.
3. Deploy/release that app version (separate authorization).
4. Trigger merchant **re-authorization** so `currentAppInstallation.accessScopes` includes both.
5. Verify Checkout Protection Admin UI shows scopes granted (no `missing_permission` banner).
6. Enable validation only after readiness report is `active_verified`.

Preview store already has validation scopes via `shopify.app.staging-dev.toml`. Production TOML intentionally unchanged.

---

## 7. Remaining lint warnings

**None.** Isolated `npm run lint` → **0 errors, 0 warnings** after Phase D fixes.

---

## 8. Build & test results

| Check | Result |
|---|---|
| Isolated `tsc --noEmit` | **PASS** |
| Isolated `npm run lint` | **PASS** (0/0) |
| Isolated `npm run build:storefront` | **PASS** |
| Isolated `npm run build` | **PASS** |
| Isolated `npm test` | **400/400 PASS** (baseline 386; **+14** Phase 14 contracts) |

---

## 9. Asset sizes (before → after)

| Asset | Bytes |
|---|---:|
| `registration-form.js` | **158,243** (unchanged) |
| `guest-checkout-guard.js` | **39,117** (unchanged) |
| `registration-form.css` | **43,720** (unchanged) |

No storefront asset churn from this P0 (admin/server + docs/tests only).

---

## 10. Corrected 30-feature status matrix

Authoritative enumeration (exactly one status each; **12 + 10 + 8 + 0 = 30**):

| # | Feature | Status |
|---|---|---|
| 1 | Conditional field logic AND/OR | MISSING |
| 2 | Full / half width fields | COMPLETE |
| 3 | Multi-step forms | COMPLETE |
| 4 | Field-specific validation rules | PARTIAL |
| 5 | Custom regex validation | MISSING |
| 6 | Country-based requirements | PARTIAL |
| 7 | Reusable form templates | MISSING |
| 8 | Form import / export | MISSING |
| 9 | Form version history | MISSING |
| 10 | Desktop / tablet / mobile previews | PARTIAL |
| 11 | Safe test registration mode | MISSING |
| 12 | Smart form health checks | MISSING |
| 13 | Customer metafield mapping | PARTIAL |
| 14 | Customer tag mapping | COMPLETE |
| 15 | Shopify Flow triggers/actions | MISSING |
| 16 | Customer account compatibility | COMPLETE |
| 17 | Checkout guard compatibility | COMPLETE |
| 18 | Plus B2B company/location | PARTIAL |
| 19 | Automatic approval rules | PARTIAL |
| 20 | Approval/rejection emails | COMPLETE |
| 21 | Application status tracking | COMPLETE |
| 22 | Approval audit logs | COMPLETE |
| 23 | Bulk approve/reject | COMPLETE |
| 24 | Duplicate prevention | COMPLETE |
| 25 | Spam protection / rate limiting | PARTIAL |
| 26 | Secure document uploads | COMPLETE |
| 27 | PCD / GDPR handling | COMPLETE |
| 28 | Conversion analytics | PARTIAL |
| 29 | Accessibility + localization | PARTIAL |
| 30 | Storefront render performance | PARTIAL |

**Totals: COMPLETE 12 · PARTIAL 10 · MISSING 8 · BROKEN 0**

Prior summary “11 PARTIAL / 7 MISSING” was inconsistent with the numbered entries after template/metafield refinements; this table is the source of truth.

Feature **#30** remains PARTIAL: publish/read-back fixed; owner must still confirm Liquid-first first paint on the registration page.

---

## 11. Remaining manual verification

1. Soft-refresh registration page on `test-kqnmlfaz` — confirm Liquid renders fields before JS.
2. Form Builder save → toast when sync fails (force a transient fault only in staging if needed).
3. Checkout Protection UI with/without validation scopes on a store that lacks them.
4. Plus B2B live paths (still pending).
5. Owner decision on production validation scope expansion checklist (§6).

---

## 12. Readiness for Shopify Flow phase

**Ready to start Flow design/implementation after:**

- Owner accepts this P0 report.
- Optional: completes Liquid-first visual check (#11.1).

P0 publish reliability and scope clarity no longer block Flow triggers. Flow remains a **new feature** (audit #15 MISSING) — not implemented in this phase.
