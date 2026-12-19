# Approvefy V2 — Phase 13G Accessibility & Localization Hardening

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (uncommitted work preserved; **no** commit/push/deploy)  
> **Dev store:** `test-kqnmlfaz.myshopify.com` (manual QA left to owner)  
> **Production:** untouched  
> **Feature #29:** **COMPLETE LOCAL** — automated contracts + advertised locale packs done; **manual AT / contrast / zoom verification outstanding**. **Not** WCAG certification.

---

## 1. Baseline verification

| Check | Reported baseline | Actual after 13G |
|---|---|---|
| Suite | 664/664 | **677/677** (+13 Phase 13G) |
| Lint | 0 errors/warnings | **0/0 PASS** |
| Typecheck | PASS | **PASS** |
| Full build | PASS | **PASS** |
| Migrations | 31/31 | **31/31** unchanged |
| Storefront JS | 174,016 / 50,017 gzip | **175,009 / 50,291 gzip** (+993 / +274) |
| Storefront CSS | 44,157 / 8,199 gzip | **44,157 / 8,199 gzip** (Δ0) |
| Feature matrix | 25 COMPLETE / 5 PARTIAL | **26 COMPLETE / 4 PARTIAL** (#29 promoted LOCAL) |

---

## 2. Official documentation reviewed

Reviewed (Shopify.dev + W3C targets; Shopify MCP discovery was unavailable this session — used published docs + installed stack):

- Shopify app accessibility best practices (WCAG-minded; **no full-compliance guarantee**).
- Shopify app internationalization / localize-your-app (externalize strings; admin `locale` query).
- Theme app extension locale patterns / Liquid escaping.
- Polaris App Home / App Bridge usage already in-tree (web components).
- Customer privacy / analytics consent (`Shopify.customerPrivacy`).
- Built for Shopify expectations (performance, a11y, i18n) as evaluation targets — **not claimed certified**.
- WCAG 2.2 Level AA as **evaluation target** only.
- Installed: `@shopify/app-bridge-react` ^4.2.4; React Router 7; Polaris web components in Admin.

---

## 3–7. Localization architecture

### Sources

| Layer | Location | Notes |
|---|---|---|
| Admin chrome packs | `app/lib/*-ui-i18n.ts`, `admin-ui-i18n.ts` | 8 core languages |
| Admin resolution | `admin-locale.server.ts` + `useAdminUiLanguage` | Independent of storefront |
| Storefront catalogs | `translations.server.ts` `DEFAULT_TRANSLATIONS_*` | 117 keys × 8 locales |
| Resolution | `translation-resolver.ts` | Merchant override → locale catalog → source → EN |
| Liquid | snapshot `translations` + Markets locale | Escaped output |
| JS fallbacks | `extensions-src/.../registration-form.js` `TRANSLATIONS` | Progressive enhancement |

### Default / fallback

- Default: `en`.
- Normalization: `normalizeLangCode` / `mapShopLocaleToAppLanguage` (primary subtag; unsupported → `en`).
- **Do not** infer language from country ISO or phone dial code (regression covered).

### Coverage

See `docs/approvefy-v2-locale-coverage-report.md`.  
`npm run check:i18n` → **PASS**.

### Hardcoded strings addressed

- Login panel CTA/descriptions now use storefront translation keys.
- Analytics table headers use `ui.colMetric` / `ui.colValue`.
- Form Builder missing chrome packs filled for all advertised locales.

### Identifiers never translated

Field type values, operators, validation rule types, revision IDs, analytics event names, metafield namespace/key, ISO country codes — preserved (regression tests).

---

## 8. Translation tooling

| Item | Detail |
|---|---|
| Script | `scripts/verify-i18n-coverage.mjs` |
| npm | `npm run check:i18n` |
| Detects | Missing keys, empty values (via flatten), placeholder mismatches, storefront key parity |
| Allowlist | Brand/technical cognates to reduce false positives |
| Not claimed | Native-speaker review; paid MT quality |

---

## 9–18. Accessibility

### Confirmed issues addressed

1. Duplicate HTML IDs when multiple registration blocks — Liquid now suffixes IDs with `block_id`; fields use `field_id_prefix`.
2. Form lookup relied on global `getElementById('custom-registration-form')` — scoped/`data-approvefy-liquid-form` preferred.
3. Login copy hardcoded English — localized via catalog.
4. Analytics funnel table headers hardcoded English — i18n.
5. Admin Form Builder chrome English fallbacks for health/version/preview — packs completed.
6. Preview phone: accessible name props + `inputMode`/`autocomplete` on tel input.
7. Status message region: `role="status"` + `aria-live="polite"` on Liquid message node.
8. Consent withdrawal: `analyticsSessionKey` only attached when `approvefyAnalyticsProcessingAllowed()`.

### Preserved / verified by contract

- Native phone country `<select>` (no custom popover regression).
- Conditional fields `aria-hidden` when hidden; errors cleared via existing invalid cleanup.
- Multi-step `role="progressbar"` + step nav buttons.
- Form Builder `moveUp` / `moveDown` keyboard reorder alternatives.
- Flag images `alt=""` / `aria-hidden` decorative patterns kept.

### Not claimed without owner evidence

- Measured contrast ratios on rendered themes.
- Screen-reader walkthroughs (NVDA/VoiceOver/TalkBack).
- 320–1440 px visual reflow screenshots.
- Full WCAG 2.2 AA conformance.

---

## 19. RTL

**Not supported.** No `dir="rtl"` admin/storefront claim. Long LTR labels covered by natural wrapping; no critical truncation of instructions intentionally introduced.

---

## 20. Analytics privacy follow-up

| Check | Status |
|---|---|
| Collection disabled | Existing 13F.2 gates preserved |
| Consent denied / unknown | No posts; no session key on submit |
| Consent withdrawal | Key omitted when processing not allowed |
| Max 2 logical behavioral events/session | Unchanged (`form_view` / `form_start`) |
| Registration without analytics | Unchanged |
| Preview / Test Mode exclusion | Design-mode + test runner paths preserved |
| No new migrations / prod activation | Confirmed |

---

## 21–22. Security / performance

- No new migrations, deps, paid translation APIs, or third-party origins.
- Translation strings escaped in Liquid / `escapeHtml` in JS.
- Storefront JS +993 B raw / +274 B gzip justified by localized login strings + form lookup hardening.
- CSS Δ0.
- Admin locale packs remain server/admin-bundled; not shipped as complete catalogs in storefront assets.

---

## 23. Regression tests added

`tests/security/phase13g-accessibility-localization.test.mjs` (13 cases):

- Admin locale isolation + unsupported fallback  
- Storefront mapping ≠ country/dial  
- Merchant label override preservation  
- Form Builder chrome completeness + placeholder parity  
- Canonical field option values  
- Liquid unique IDs  
- Analytics consent gate + a11y ARIA contracts  
- Conditional `aria-hidden`  
- Keyboard reorder alternatives  
- Analytics summaries + localized metric labels  
- `check:i18n` wiring  
- Isolation documentation contracts  

Updated: `phase12-liquid-first-storefront.test.mjs` for dynamic ID attrs.

---

## 24. Full verification results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS (0/0) |
| `npm run check:i18n` | PASS |
| `npm run build:storefront` | PASS |
| `npm run build` | PASS |
| `npm test` | **677/677** |
| `npx prisma migrate status` | **31/31** up to date |

---

## 25. Manual browser checklist (`test-kqnmlfaz.myshopify.com`)

1. Change admin language (`locale` / staff language) → merchant UI follows.
2. Change storefront / Markets language independently.
3. Confirm admin language unchanged after storefront change.
4. Verify merchant-customized field labels survive locale switches.
5. Spot-check all 8 language packs in Settings + Form Builder.
6. Trigger translated validation errors on storefront.
7. Native phone selector keyboard navigation.
8. Keyboard-only registration (Tab / Shift+Tab / Enter).
9. Conditional field show/hide + SR experience.
10. Multi-step focus after Next/Back + first-invalid focus.
11. Form Builder move up/down + expand/collapse focus.
12. Modal focus / Esc / restore (templates, test mode, health, versions, preview expand).
13. Long translated labels (de/pl/fr).
14. 320 px and 390 px layouts.
15. Tablet + desktop previews.
16. Browser zoom / text enlargement.
17. Screen reader (at least one AT).
18. Analytics consent allow → events; deny → no tracking.
19. Denied consent still allows registration.
20. Test Mode does not write analytics sessions.

---

## 26. Deliverables summary

### Changed files (high level)

- Admin i18n packs (Form Builder chrome; checkout/approval/nav/preheader; analytics headers)
- `translations.server.ts` (+3 storefront keys × 8 locales)
- Liquid form/fields unique IDs
- Storefront JS (lookup, login i18n, consent attribution)
- `FormBuilderLivePreviewField.tsx` phone a11y props
- `app.analytics.tsx` localized table headers
- `scripts/verify-i18n-coverage.mjs` + `package.json` `check:i18n`
- Tests phase13g + phase12 liquid updates
- Docs: this report, locale coverage, gap audit, checkpoint

### Database

**None.** 31/31 unchanged.

### Production release blockers (preserved)

- Phase 08B production hotfix stopped by owner.
- Flow live run-history (#15) unverified.
- Production analytics collection / migrate / Cron **not** activated.
- Partner Dashboard / Storage containment ops.
- Manual AT + contrast + zoom for #29.
- Storefront first-paint owner visual (#30 PARTIAL).

### Remaining translation review

Native-speaker QA; exceptional Liquid recovery English string; optional DeepL polish for long help copy.

### Remaining manual accessibility

Owner checklist §25; no automated claim of full WCAG 2.2 AA.
