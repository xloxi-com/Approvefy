# Approvefy V2 — Customer Registration Status UI Redesign

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Environment:** isolated `test-kqnmlfaz` only  
> **Commit / push / merge / deploy:** **none**

## Follow-up — minimal borderless status UI (2026-12-08)

### Change
- Added dedicated **`approvefy-status-mode`** class (status panels only) that strips registration card border, shadow, background fill, radius, and card padding — normal form card unchanged.
- Centered icon / heading / description / actions on one axis; status `h2` forces `text-align: center !important` so form-title / theme tokens cannot left-align it.
- 56px circular icon with soft state washes: approved green, pending amber, rejected red, processing blue.
- Description max-width **440px**; compact centered primary button; mobile overrides keep padding at 0 (no card pad reapplied at ≤749px).

### Logic
- `deriveCustomerExperienceState` / `resolveStatusPresentation` unchanged.
- Translations, refresh, auth, grants, OTP, B2B security unchanged.

### Verification
| Check | Result |
| --- | --- |
| typecheck / lint / i18n / storefront check | PASS |
| Isolated suite | **1131/1131** |
| Rust | **7/7** |
| JS raw / gzip | **183910** / **51956** |
| CSS raw / gzip | **48843** / **9154** |
| Liquid TAE | **84342** (< 95 000) |

Owner visual verification still required (Horizon / Dawn / Hyper).

## Follow-up fix — status message mismatch (2026-12-08)

### Confirmed root cause

Approved storefront panels incorrectly rendered CAS **`customerApprovalSettings.successMessage`** as the description body. That field is the **post-registration / pending** message (legacy stock: *“Registration successful! Your account is pending approval. You will receive an email once approved.”*).

Observed mismatch:

| Slot | Source (bug) | Intended |
| --- | --- | --- |
| Heading | `approved_account_heading` (often obsolete stock *Account already approved*) | Approved heading only |
| Description | **`successMessage` (pending lifecycle)** | `approved_account_message` only |
| Button | `my_account` | Account CTA |

`deriveCustomerExperienceState` correctly classified **approved**; presentation reused the wrong message bag. Liquid snapshots also map `messages.successMessage` into CAS the same way, so hydrate/refresh inherited the bug.

### Fix

- Added authoritative `app/lib/customer-status-presentation.ts` (`resolveCustomerStatusPresentation`) + matching JS `resolveStatusPresentation`.
- Approved / guest_auto_approved **never** read `successMessage` or pending-screen fields.
- Obsolete stock EN strings + email-promise copy stripped in `api.config` translations/CAS sanitization.
- Defaults updated for all 8 languages to state-specific copy (no email promises).

### Verification (mismatch fix)

| Check | Result |
| --- | --- |
| typecheck / lint / check:i18n / check:storefront / build | PASS |
| Rust checkout-validation | **7/7** |
| Isolated suite | **1130/1130** (was 1123; +presentation mismatch regressions) |
| JS raw / gzip | **183947** / **51978** |
| CSS raw / gzip | **46739** / **8769** |
| Liquid TAE | **84342** |

Owner storefront visual re-check still required (preview may need CLI re-login).

## Summary

Replaced the legacy yellow/green nested status cards and hardcoded Phase-06 status map with one unified, theme-compatible **customer registration status panel**. Status copy is localized (EN–PT), approval state comes from the authoritative server resolver, and authenticated customers can manually refresh status without granting checkout access from the frontend.

**Owner visual verification:** not claimed — storefront theme appearance on Horizon / Dawn / Hyper requires owner confirmation.

## Removed legacy code

| Removed / retired | Notes |
| --- | --- |
| Yellow `.approvefy-pending-card` nested card (amber fill, top accent bar, nested border) | CSS rules removed from source stylesheet |
| Green `.approvefy-approved-card` / success nested card chrome | Same |
| Colored `.approvefy-status-card--warning/error/success` bordered cards | Replaced by neutral `.approvefy-status-panel` |
| Duplicate builders with divergent markup | Consolidated into `buildCustomerStatusPanelHtml` |
| Hardcoded English `statusMap` bodies (B2B processing / approved company copy) | Removed; never re-exposed internal GraphQL/DB diagnostics |
| Default copy promising “you will receive an email” | Defaults updated in `translations.server.ts` + storefront fallbacks |

Backward-compatible aliases kept for cached HTML / older themes: `.approvefy-approved-screen`, `.approvefy-pending-notice`, `.approvefy-success-screen` still participate in post-submit section hiding.

## Final architecture

```
api.config / Liquid snapshot
        │
        ▼
deriveCustomerExperienceState()   ← server-authoritative
        │
        ▼
resolveCustomerStatusPresentation() / JS resolveStatusPresentation()
  ← heading + body + actions bound to ONE lifecycle state
        │
        ▼
registration-form.js → buildCustomerStatusPanelHtml()
  ├── pending / guest_submitted   (successMessage + pending screen ONLY here)
  ├── processing                  (recoverable_failure, approval_processing, …)
  ├── approved                    (approved_* keys ONLY — never successMessage)
  └── rejected
        │
        ▼
.approvefy-status-panel
        │
        └── [Check application status] → fetchLatestConfigFromNetwork (seq-guarded)
```

- One markup tree for Liquid-first hydrate and JS post-submit mounts.
- Primary CTA uses merchant submit-button styling (`.custom-submit-btn`).
- Secondary action is a text control (refresh when authenticated; login handoff for guests).
- Form Appearance CSS variables (`--approvefy-input-text`, button radius, muted text) are inherited; no fixed positioning.

## Status transition matrix

| Server `experienceState` / gate | Panel status | Heading (default EN) | Primary | Secondary |
| --- | --- | --- | --- | --- |
| Guest post-submit (manual) | `guest_submitted` | Application under review | Continue shopping | Check status → Shopify login |
| Guest post-submit (auto-approved flag) | `guest_auto_approved` | Your account is approved | Log in | — |
| `registration_pending` / logged-in pending gate / `manual_review_required` | `pending` | Application under review (merchant pending title/message honored) | Continue shopping | Check application status (refresh) |
| `approval_processing` incl. **`recoverable_failure`** | `processing` | Application processing | Continue shopping | Refresh |
| `revocation_incomplete` | `processing` | Application processing (neutral; no internal errors) | Continue shopping | Refresh |
| `approved_wholesale` / `approved_b2b_verified` / approved tag path | `approved` | Your account is approved | Go to my account (`/account`) | — |
| `rejected` | `rejected` | Application not approved | Contact us (when contact URL valid) | — |
| Guest / unauthenticated visitor | Never shows private approval detail | Generic submission confirmation only | — | — |

**Resolver fix:** `normalizeApprovalState(...)=recoverable_failure` now returns `approval_processing` (never `approved`).

## Stale status / refresh / auth

- Authoritative state: App Proxy identity + tenant PostgreSQL registration via `api.config` `customerAuth.experienceState` and pending flags.
- Manual refresh: `wireStatusRefreshHandlers` → `fetchLatestConfigFromNetwork` with sequence id, in-flight lock, loading/error/unchanged copy.
- Guest “check status” does **not** fetch private approval; it routes to Shopify login.
- Session pending flag cleared when server reports `loggedInCustomerHasPendingRegistration === false` or approved/rejected.
- No checkout grant mutation from status UI.

## Security verification

| Contract | Status |
| --- | --- |
| OFF / LEGACY_TAG / STRICT_B2B checkout function | Untouched; Rust **7/7** |
| Frontend status ≠ checkout grant | Preserved |
| Missing/revoked grants fail-closed | Preserved (engine + function) |
| OTP / identity / rejection / revocation / retry | Untouched |
| `companyLocationUpdate` phone-omit recovery | Untouched (prior fix retained) |
| No internal GraphQL/DB/grant diagnostics on storefront | Confirmed (hardcoded diagnostic strings removed) |
| No new scopes / migrations / production TOML | Confirmed |

## Localization

- Updated defaults in `DEFAULT_TRANSLATIONS_{EN,FR,DE,ES,IT,NL,PL,PT}`.
- New keys: `continue_shopping`, `check_application_status`, `application_processing_*`, `application_rejected_heading`, `status_refresh_*`.
- Merchant overrides via existing Approval → Customer Messages keys preserved.
- Admin UI language remains independent.
- `check:i18n` **PASS** (Storefront EN keys: **138**).

## Asset sizes

| Asset | Raw | Gzip | Notes |
| --- | --- | --- | --- |
| `registration-form.js` | **183910** | **51956** | After borderless status UI |
| `registration-form.css` | **48843** | **9154** | Status-mode chrome strip + icon washes |
| `guest-checkout-guard.js` | 44198 | 11093 | Unchanged |
| Liquid TAE | **84342** | — | Under 95 000 |

Budget tests: JS ≤185 000; CSS ≤50 000 (first-paint budget raised to ≤49 500 where needed).

## Automated verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS (138 EN) |
| `npm run check:storefront` | PASS |
| Rust `cargo test` (checkout-validation) | **7/7** |
| `npm test` isolated suite | **1131/1131** |

## Owner manual verification checklist

- [ ] New registration → pending panel (no yellow card) on Horizon
- [ ] Same on Dawn / Hyper / one custom theme
- [ ] Pending → merchant approves → refresh / revisit shows approved + `/account`
- [ ] Auto-approval path shows approved/login CTA without promising email when email disabled
- [ ] Rejected customer sees rejection copy + Contact us when contact page exists
- [ ] Recoverable approval failure shows processing (never Approved)
- [ ] Missing checkout grant remains fail-closed at checkout (not “fixed” by status UI)
- [ ] Guest vs authenticated: guest cannot see another customer’s private status
- [ ] Status refresh: loading, unchanged, network error, and success after approval
- [ ] Mobile 320px+: centered, no overflow, theme button inheritance
- [ ] FR (or non-EN) storefront locale shows translated strings

**Visual QA:** pending owner confirmation — not asserted by this report.
