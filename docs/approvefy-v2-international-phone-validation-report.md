# Approvefy V2 — International Phone Validation Rewrite

**Branch:** `feature/approvefy-v2`  
**Date:** 2026-12-07  
**Scope:** Replace country-specific phone validation with one shared international format contract.

## Removed

- NANP / India / Sri Lanka pattern rules in `app/lib/registration-phone.ts`
- Storefront `PHONE_NSN_LENGTH` country table + `getPhoneNsnRule`
- Country-specific NSN min/max enforcement and truncation messaging
- “US or Canadian / Indian mobile / Sri Lanka mobile” error copy

**Preserved:** `country-phones.json` dial metadata, native flag | dial | dropdown UI, check-phone “already registered” lookup (not format verification).

## New architecture

Shared module: `app/lib/registration-phone.ts`

| API | Role |
|-----|------|
| `composeInternationalPhone` | dial + national → E.164 |
| `validateInternationalPhone` | full-string validate |
| `validateStoredRegistrationPhone` | admin/API compat (`string \| null`) |
| `ensureE164RegistrationPhone` | canonical `+digits` for Shopify |
| `stripDuplicateDialPrefix` | prevent dial+dial duplication |
| `SYNTHETIC_TEST_PHONE_E164` | `+15555550100` test sample |

Rules: formatting chars allowed; letters / malformed `+` rejected; max **15** digits including calling code; empty OK when optional; nonempty subscriber when required; **no** country subscriber patterns.

Storefront mirrors the same contract in `extensions-src/registration-form/registration-form.js` (`validatePhoneInput`, `getFullPhoneValue`).

Wired through: registration validation, `api.register`, customer admin edits, Test Registration / fill-sample, storefront submit.

## Asset sizes

| Asset | Before (approx) | After |
|-------|-----------------|-------|
| `registration-form.js` (min) | ~181112 | **178016** (−~3KB from NSN table removal) |
| `registration-form.css` | ~47557 | **47556** |

## Test Registration

- Sample phone updated to `+15555550100` (passes shared validation).
- Former `+15551234567` also passes (NANP exchange rule removed).
- Idempotency warning clarified: markers stripped / not applied as customer tags; durable create idempotency unchanged.

## Gates

| Gate | Result |
|------|--------|
| `phase13e13` + phone-related suites | PASS |
| `npm test` | **969 pass / 0 fail** |
| `typecheck` | PASS |
| `lint` | PASS |
| `check:i18n` / `check:storefront` / `build:storefront` | PASS |
| `npm run build` | PASS |
| Rust (`cargo`) | Not available in this shell PATH — skipped |
| Commit / push / deploy | **Not performed** |

## Manual browser checks

1. Storefront: paste `+44 7911 123456`, change country, submit.
2. National entry with US dial + sample `5555550100`.
3. Letters / 16+ digits show localized errors.
4. Test Registration → Fill sample → Run (must pass).
5. Optional phone field empty submit OK.

## Restrictions honored

No new deps, migrations, external phone APIs, commit/push/deploy, production access, SMS, or GUI automation.
