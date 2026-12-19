# Approvefy V2 — Phase 13E: Responsive Desktop, Tablet & Mobile Form Previews

> **Status:** LOCAL COMPLETE (2026-12-06) — code + suite verified; **manual browser QA left to owner**  
> **Branch:** `feature/approvefy-v2`  
> **Baseline:** 618/618 → **632/632** (+14 Phase 13E)  
> **Migrations:** **0 new**  
> **Storefront:** JS/CSS **Δ0** (171,473 raw · 44,157 raw)

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Dirty tree | Preserved (no commit/push) |
| Prior matrix | 23 COMPLETE / 7 PARTIAL / 0 MISSING / 0 BROKEN |
| Migrations | **30/30** local staging up to date |
| Storefront JS | 171,473 raw (Δ0) |
| Storefront CSS | 44,157 raw (Δ0) |

---

## 2. Existing preview architecture audit

**Before Phase 13E**

- Live preview injected storefront base + appearance CSS into the admin DOM.
- Device toggle: `previewViewport: "desktop" | "mobile"` only.
- Mobile used `maxWidth: 375px` on a div — **viewport `@media` queries do not fire** when a div is narrowed.
- Only title/description mobile alignment was mirrored via `[data-fb-preview-mode="mobile"]`.
- Half-width stacking (`@media max-width: 640px`) was **not** simulated in preview.
- No tablet mode; no expanded preview; no fit-to-panel scale of an authoritative internal width.

**Storefront responsive contract (unchanged)**

| Breakpoint | Behavior |
|---|---|
| `max-width: 749px` | Mobile title/description text-align tokens |
| `max-width: 640px` | `field-w-30` / `field-w-50` → `span 12`; 16px inputs; denser gaps |
| `max-width: 280px` | Native phone dial row wrap |

---

## 3. Official documentation reviewed

| Source | Use |
|---|---|
| Shopify Polaris App Home — Button group | Segmented Desktop/Tablet/Mobile controls (`s-button-group`, `accessibilityLabel`) |
| Shopify Polaris App Home — Modal | Expanded preview (`s-modal` `size="large-100"`, `commandFor` `--show`/`--hide`, `onHide`) |
| Shopify App Home design / App Bridge | Embedded admin; Save Bar isolation |
| Theme app extensions | No storefront asset change; Liquid-first preserved |
| CSS Viewport vs container sizing | Confirmed: narrowing a div ≠ viewport media queries; mirrored rules + internal device width used |

Polaris JSX was validated against App Home docs patterns already used in-repo. Temporary validate.mjs JSX-runtime noise does not indicate invalid props for `s-button-group` / `s-modal` / `s-button`.

---

## 4. Selected responsive viewport architecture

**Choice:** Authoritative **internal device width** + admin-only **mirrored breakpoint CSS** keyed by `data-fb-preview-mode`, with optional **CSS scale** to fit the admin panel.

**Why not iframe**

- Existing React preview already owns transient values, multi-step step, conditional evaluation, and native phone/country controls.
- An iframe would remount state, complicate CSP, and risk a second renderer drifting from `FormBuilderLivePreviewField`.

**Why not converting storefront to container queries**

- Would change live storefront behavior; no confirmed defect authorizing a storefront breakpoint change this phase.

**Semantics**

| Device | Internal width × height | Stacking (≤640) | Title mobile align (≤749) |
|---|---|---|---|
| Desktop | 1280 × 800 | No | No |
| Tablet | 768 × 1024 | No | No |
| Mobile | 390 × 844 | Yes | Yes |

Fit scale = `min(1, max(0.35, availableWidth / deviceWidth))` applied **after** layout so breakpoints stay tied to internal width, not the admin column width.

---

## 5. Merchant UI implementation

- `FormBuilderPreviewDeviceControls` — compact Desktop / Tablet / Mobile `s-button-group` + viewport size label + Expand.
- `FormBuilderLivePreviewCanvas` — shared canvas for panel + expanded modal (only one mounted at a time to keep `#custom-registration-container` unique).
- Expanded `s-modal` (`fb-preview-expand-modal`, `large-100`) with device switching, Close / Escape via `onHide`.
- Preview-only hint distinguishes Live preview from Test Registration Mode.

---

## 6. Desktop, tablet and mobile dimensions

Defaults (Phase 13E brief):

- Desktop: **1280 × 800**
- Tablet: **768 × 1024**
- Mobile: **390 × 844**

Displayed next to the device controls when useful.

---

## 7. Responsive breakpoint behavior

Admin preview CSS (`FORM_BUILDER_PREVIEW_RESPONSIVE_CSS`) mirrors storefront `@media (max-width: 749px)` and `@media (max-width: 640px)` rules under `[data-fb-preview-mode="mobile"]` only.

Tablet at 768 intentionally does **not** apply those rules — matching storefront at a 768px viewport.

---

## 8. Full / half-width compatibility

- Desktop & tablet: configured `field-w-30` / `field-w-50` / `field-w-100` honored via injected storefront grid CSS.
- Mobile: half-width fields stack to `span 12` via mirrored preview CSS.
- Device switching does not mutate saved `width` settings.

---

## 9. Native phone selector protection

- Continues to use `FormBuilderLivePreviewField` scoped `.approvefy-preview-phone` overlay native `<select>`.
- No custom country dropdown reintroduced.
- Mobile 390 > 280 ⇒ phone dial row does **not** wrap (matches storefront).
- No geolocation / IP / locale inference.

---

## 10. Conditional logic and country requirements compatibility

- Visibility still via `evaluateAllVisibility(enabledPreviewFields, previewValues)` (Phase 05).
- Country requirements remain compiled conditionals (Phase 13D); preview does not add a second country engine.
- Device mode is independent of business country, phone dial country, and admin language.

---

## 11. Advanced validation and multi-step compatibility

- Preview fields / validation UI unchanged in `FormBuilderLivePreviewField`.
- Multi-step progress, Next/Back, and `previewStep` state are preserved across device switches (parent state).
- Expanded modal remounts the canvas but keeps step/device/previewValues in the parent.

---

## 12. Preview state isolation

| Concern | Behavior |
|---|---|
| Device selection | Transient React state only |
| Preview field values | Transient; excluded from `hasUnsavedChanges` |
| Save Bar | Not dirtied |
| Revisions | Not created |
| Snapshot publish | Not triggered |
| Customers / emails / Flow / metafields / uploads | None |
| Submit control | `type="button"` only — no `/api/register` |

Synthetic registration remains **Test form** (`TestRegistrationModal`).

---

## 13. Template and version history compatibility

- No portable schema / revision allowlist changes (preview is admin chrome only).
- Version history restore-as-draft and template creation paths untouched.
- Device switching cannot create a revision.

---

## 14. Accessibility and localization

- Device group `accessibilityLabel`; each device button labeled with name + dimensions.
- Selected device uses `variant="primary"` (not color-only).
- Expanded modal restores via standard dismiss / Close / Escape (`onHide`).
- New EN chrome keys with merge fallbacks for fr/de/es/it/nl/pl/pt packs (English until translated).
- Storefront language remains independent.

**Not claimed:** full WCAG audit or assistive-technology verification (owner browser check required).

---

## 15. Security analysis

- Authenticated admin Form Builder only.
- No merchant HTML/JS injection beyond existing trusted CSS injection paths.
- No credentials in preview content.
- No live registration / approval / Flow / metafield mutations from preview.
- CSP unchanged (no iframe).
- Storefront XSS / Liquid escaping / rate limits preserved (untouched assets).

---

## 16. Changed files

| Path | Change |
|---|---|
| `app/lib/form-builder-preview-viewport.ts` | **New** — devices, breakpoints, fit scale, responsive CSS |
| `app/components/FormBuilderPreviewDeviceControls.tsx` | **New** — device + expand controls |
| `app/components/FormBuilderLivePreviewCanvas.tsx` | **New** — shared preview canvas |
| `app/lib/storefront-appearance-css.ts` | Re-export responsive CSS alias |
| `app/lib/form-builder-admin-ui-i18n.ts` | Preview chrome strings + EN fallbacks |
| `app/routes/app.form-builder.tsx` | Wire tablet/expand/canvas; remove old 375px frame |
| `tests/security/phase13e-responsive-device-preview.test.mjs` | **New** — 14 tests |
| `docs/approvefy-v2-responsive-device-preview-report.md` | **New** |
| `docs/approvefy-v2-feature-gap-audit.md` | Feature #10 update |
| `docs/approvefy-v2-checkpoint.md` | Phase 13E checkpoint |

---

## 17. Database requirements

**None.** 0 migrations. 30/30 remain.

---

## 18. Before / after asset measurements

| Asset | Before | After | Δ |
|---|---|---|---|
| Storefront JS raw | 171,473 | 171,473 | **0** |
| Storefront CSS raw | 44,157 | 44,157 | **0** |
| Storefront network requests | — | — | **0** |
| External deps / services | — | — | **0** |

Admin-only bundle growth: new viewport helper + controls + canvas (no Shopify API calls on device switch).

---

## 19. Added regression tests

`tests/security/phase13e-responsive-device-preview.test.mjs` — **14** tests covering devices, dimensions, breakpoints, fit scale, mirrored CSS, dirty-path exclusion, a11y control wiring, canvas isolation, phone protection, storefront Δ0 guard, conditional/multi-step wiring.

---

## 20. Full verification results

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | 0 errors / 0 warnings |
| `npm run check:storefront` | PASS |
| `npm run build` | PASS (see session log) |
| `npm test` | **632/632** (see session log) |
| Prisma migrate status | 30 migrations; schema up to date |
| Duplicate `shopify app dev` | Not started |

---

## 21. Manual verification checklist

Store: `test-kqnmlfaz.myshopify.com`

1. Open an existing registration form in Form Builder.
2. Select **Desktop** — confirm 1280×800 label; half-width side-by-side when configured.
3. Select **Tablet** — confirm 768×1024; half-width still side-by-side.
4. Select **Mobile** — confirm 390×844; half-width stacks.
5. Verify full/half-width field behavior across devices.
6. Optionally narrow further / compare ~320px storefront in a real theme (preview mobile is 390).
7. Verify phone selector flag + dial + chevron remain visible.
8. Verify long dropdown labels.
9. Verify country-based fields (Phase 13D).
10. Verify conditional field visibility.
11. Verify inline validation presentation.
12. Verify multi-step Next/Back; switch devices mid-step.
13. Enter preview values; switch devices; confirm Save Bar stays clean.
14. Open **Expand** preview; switch devices; Close / Escape; focus returns.
15. Keyboard: tab through device controls.
16. Compare with actual isolated storefront form (theme CSS may differ).
17. Confirm no live registration / customer was created from preview interactions.
18. Use **Test form** separately for synthetic registration prediction.

---

## 22. Preview versus actual storefront limitations

- Preview mirrors Approvefy registration CSS + appearance tokens; **merchant theme chrome** (section width, fonts, competing CSS) is not reproduced.
- Preview uses `data-fb-preview-mode` equivalents of viewport `@media` — not a live browser viewport or iframe.
- Pixel-perfect parity is **not** claimed.
- Visual layout correctness requires owner browser verification (unit tests do not prove reflow).

---

## 23. Remaining production release blockers

Preserved from prior checkpoints (unchanged by 13E):

- Phase 08B production hotfix NO-GO / owner-stopped.
- Production migrate for FlowOutbox / FormConfigRevision / RateLimitBucket **not** done.
- Production Cron / RL pepper / feature flags **not** activated.
- Shopify Flow live run-history evidence still outstanding (#15 PARTIAL).
- Plus B2B live (#18), analytics (#28), a11y/i18n completeness (#29), Liquid first-paint owner check (#30) remain PARTIAL.
- No commit / push / deploy performed this phase.

---

## 24. Updated 30-feature gap matrix

| # | Feature | Status |
|---|---|---|
| 10 | Desktop / tablet / mobile previews | **COMPLETE (LOCAL)** |

**Totals after 13E:** **24 COMPLETE / 6 PARTIAL / 0 MISSING / 0 BROKEN**

Unrelated PARTIAL features were not marked COMPLETE.
