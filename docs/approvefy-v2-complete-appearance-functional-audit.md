# Approvefy V2 — Complete Appearance Customization Functional Audit

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Environment:** isolated `test-kqnmlfaz` only  
> **Method:** Source inspection + pipeline tracing + automated regression tests. **No GUI / CDP / Computer Use.**  
> **Owner browser visual QA:** NOT claimed (checklist at end)

## Executive summary

The prior Borderless mismatch was caused by Admin preview using `#custom-registration-container` while Liquid always mounts `#custom-registration-container-{blockId}`. That selector gap made **many** appearance tokens look correct in preview while storefront fell back to base CSS defaults.

This audit inventories every Appearance control, traces Admin → DB → snapshot → Liquid → JS → CSS, fixes additional confirmed base-CSS overrides (accent focus, button hover, control heights, border-width tokens), and records remaining architectural limits.

| Gate | Result |
|------|--------|
| Isolated suite | **1149/1149** |
| Rust checkout | **7/7** |
| typecheck / lint / i18n / storefront / build | PASS |
| Liquid+JSON | **85,229** B (&lt; 95,000) |
| JS raw / gzip | **185,624** / **52,363** (was 183,910 / 51,956 before parity work) |
| CSS raw / gzip | **50,276** / **9,363** (was 48,843 / ~9,154 before parity + token wiring) |

---

## 1. Control inventory (from `FormAppearancePanel.tsx` + `ThemeSettings`)

| # | Setting | Theme key | Admin control | Section |
|---|---------|-----------|---------------|---------|
| 1 | Appearance mode | `appearanceMode` | Select | Appearance |
| 2 | Reset to theme defaults | → `THEME_DEFAULTS` | Button | Appearance |
| 3 | Max width | `containerMaxWidth` | px | Form dimensions |
| 4 | Field spacing | `spacingDensity` | Select | Form dimensions |
| 5 | Card layout | `cardLayout` | Select | Form dimensions |
| 6 | Card shadow | `cardShadow` | Select (Card only) | Form dimensions |
| 7 | Card radius | `cardRadius` | px (Card only) | Form dimensions |
| 8 | Card padding | `cardPadding` | px | Form dimensions |
| 9–22 | Colours (14) | `cardBg`, `cardBorder`, `cardText`, `headingColor`, `formDescriptionColor`, `labelColor`, `inputBg`, `inputText`, `inputBorder`, `accentColor`, `primaryButtonBg`, `primaryButtonText`, `errorColor`, `successColor` | Color fields | Colours |
| 23 | Inherit font | `inheritThemeFont` | Checkbox | Typography |
| 24 | Font family | `fontFamily` | Select | Typography |
| 25–29 | Type sizes | `formTitleFontSize`, `formDescriptionFontSize`, `labelFontSize`, `inputFontSize`, `buttonFontSize` | px | Typography |
| 30–33 | Title/desc align (desktop/mobile) | `formTitleTextAlign*`, `formDescriptionTextAlign*` | Select | Typography |
| 34–36 | Input height / radius / border width | `inputHeight`, `inputRadius`, `inputBorderWidth` | px | Fields |
| 37 | Border style | `inputBorderStyle` | Select | Fields |
| 38–41 | Button style / height / radius / width | `buttonStyle`, `buttonHeight`, `buttonRadius`, `buttonWidth` | Select + px | Buttons |
| 42 | Appearance template | `appearanceTemplateId` (CAS) | Select | Advanced |
| 43 | Custom CSS | `customCss` | Textarea | Advanced |

**Intentionally not in UI (not defects):** `formAlign` (defaults center), `baseFontSize` (driven by mode / sizes).

---

## 2. Pipeline contract (shared)

```
Admin control → themeSettings/customCss draft
  → Live Preview: resolveStorefrontAppearanceCss(theme) + storefront base CSS
  → Save → persistShopAppearance (AppSettings.themeSettings / customCss)
  → publishStorefrontFormSnapshot (appearanceCss + cardLayout)
  → shop metafield
  → Liquid injects appearanceCss + card layout class on [data-approvefy-registration-root]
  → JS enhance: syncApprovefyCardLayout; refreshThemeCssFromConfig only when shared roots present
  → Final CSS: base registration-form.css + scoped appearanceCss
```

**Shared selectors:** `#custom-registration-container`, `[id^="custom-registration-container-"]`, `[data-approvefy-registration-root]` (+ `.custom-registration-form-el` for fields).

---

## 3. Option-by-option verification matrix

**Legend**

- **PASS** = automated source/CSS/pipeline evidence  
- **FIXED** = defect confirmed and patched this session (or immediately prior parity fix)  
- **LIMIT** = works as designed but product constraint  
- **NOT VERIFIED** = requires owner browser visual check  

| Setting | Draft | Preview | Save/DB | Snapshot | Liquid | JS | Responsive CSS | Status | Evidence / notes |
|---------|-------|---------|---------|----------|--------|----|----------------|--------|------------------|
| Appearance mode | Yes | Yes | AppSettings | `appearanceMode` | data attr | reads mode | inherit vs custom CSS | **PASS** | `normalizeThemeSettings` + `buildThemeCss` |
| Reset to defaults | Yes | Yes | on Save | republish | — | — | — | **PASS** | sets `THEME_DEFAULTS`; needs Save |
| Max width | Yes | Yes | Yes | CSS var | Yes | refresh OK | `max-width: min(100%, var)` | **PASS** | `--approvefy-form-max-width` |
| Field spacing | Yes | Yes | Yes | CSS var | Yes | Yes | stack-gap tokens | **PASS** | prior spacing fix + tests |
| Card layout | Yes | Yes + class | Yes | `cardLayout` + CSS | class + heuristic | sync class | mobile gutters kept | **FIXED** | selector + borderless chrome |
| Card shadow | Yes (hidden if borderless) | Yes | preserved | CSS | Yes | Yes | — | **FIXED** | borderless forces `none`; value retained |
| Card radius | Yes (hidden if borderless) | Yes | preserved | CSS | Yes | Yes | — | **FIXED** | borderless forces `0`; value retained |
| Card padding | Yes | Yes | Yes | CSS | Yes | Yes | kept in borderless | **PASS** | |
| Card / text / heading / desc / label colours | Yes | Yes | Yes | CSS | Yes | Yes | — | **PASS*** | *visual NOT VERIFIED |
| Input bg/text/border colours | Yes | Yes | Yes | CSS | Yes | Yes | — | **PASS*** | |
| Accent | Yes | Yes | Yes | CSS + focus-ring | Yes | Yes | focus rings | **FIXED** | base CSS now uses accent/focus-ring |
| Button bg/text | Yes | Yes | Yes | CSS | Yes | Yes | hover no longer slate | **FIXED** | removed `#1e293b` hover |
| Error / Success | Yes | Yes | Yes | CSS | error msgs / success accent | Yes | — | **PASS*** | |
| Inherit font / Font family | Yes | Yes | Yes | CSS | Yes | Google font defer | — | **PASS** | |
| Type sizes | Yes | Yes | Yes | CSS | Yes | Yes | mobile align media | **PASS** | |
| Title/desc aligns | Yes | Yes | Yes | CSS | Yes | Yes | `@media (max-width: 749px)` | **PASS** | |
| Input height | Yes | Yes | Yes | CSS | Yes | Yes | control-height | **FIXED** | dropdown/date fallbacks were 36px → 44px/control-height |
| Input radius | Yes | Yes | Yes | CSS | Yes | Yes | — | **PASS** | |
| Input border width | Yes | Yes | Yes | CSS | base uses var | Yes | underline via generated | **FIXED** | base used hardcoded `1px` shorthand |
| Border style underline | Yes | Yes | Yes | CSS | Yes | Yes | — | **PASS** | generated `0 0 1px 0` |
| Button style/height/radius/width | Yes | Yes | Yes | CSS | Yes | Yes | width auto/full | **FIXED** | hover/focus respect tokens; btn-radius alias |
| Templates | Yes | Yes | CAS id | via theme | Yes | Yes | — | **PASS** | |
| Custom CSS | Yes | Yes | Yes | as-is if hand-written | Yes | scopeThemeCssToForm | — | **PASS*** | merchant-authored; not auto-expanded |
| Discard | restores saved theme | Yes | N/A | N/A | N/A | N/A | — | **PASS** | `discardChanges` + `themeSettingsEqual` |
| Explicit `0px` / `false` | preserved | Yes | Yes | Yes | Yes | Yes | — | **PASS** | normalizePx min 0; boolean false |

\* Automated CSS emission verified; storefront pixel look still **NOT VERIFIED** in browser.

---

## 4. Form element coverage (CSS token consumers)

| Element | Tokenized? | Status |
|---------|------------|--------|
| Text / email / number / textarea | border/width/radius/height/font/colors/focus | **FIXED** / **PASS** |
| Phone country + tel | control-height, border-width, accent focus | **FIXED** |
| Dropdown / country triggers | control-height 44px fallback, accent focus | **FIXED** |
| Checkbox / radio | accent checked + focus-ring | **FIXED** |
| Date wrap | control-height + border-width + accent focus | **FIXED** |
| File upload / address panels | borders/colors; some decorative slate remains | **PASS*** (decorative chrome not merchant controls) |
| Headings / descriptions | size/color/align | **PASS** |
| Multi-step progress / nav / submit | accent bar; button tokens; brightness hover | **FIXED** |
| Validation messages | error color via generated CSS | **PASS** |
| Conditional fields | same field chrome | **PASS** (no separate appearance path) |
| Customer status UI | independent `.approvefy-status-mode` !important | **PASS** (preserved) |

---

## 5. Isolation, save, themes

| Requirement | Result | Notes |
|-------------|--------|-------|
| Save + reload | **PASS** | AppSettings + snapshot publish |
| Discard | **PASS** | restores `savedState.themeSettings` |
| Reset to theme defaults | **PASS** | draft only until Save |
| Theme inherit ↔ Custom | **PASS** | distinct CSS wiring |
| Card ↔ Borderless | **FIXED** | values retained; chrome stripped |
| Per-form independent appearance | **LIMIT** | Appearance is **shop-level** (`AppSettings`), not `FormConfig`. All forms on a shop share one appearance. Multi-block style leak fixed via scoped roots; form A vs form B appearance divergence is **not** supported. |
| Cross-shop isolation | **PASS** | shop-keyed AppSettings + metafields |
| Horizon / Dawn / Hyper | **NOT VERIFIED** visually | scoped CSS; no global theme edits |
| 320 / 375 / 768 / 1024 / desktop | **PASS*** CSS contracts | gutters + mobile title align in CSS; visual **NOT VERIFIED** |

---

## 6. Defects fixed in this audit wave

| Defect | Root cause | Fix |
|--------|------------|-----|
| Preview≠storefront for most tokens | Exact-id CSS vs block-suffixed Liquid root | Shared selectors + snapshot `cardLayout` + Liquid class (prior parity) |
| Borderless still painted card | Incomplete vars + unused class | Transparent bg, 0 radius, layout class |
| Button hover ignored merchant colour | Hardcoded `#1e293b` | `filter: brightness(1.08)` |
| Focus rings ignored Accent | Hardcoded slate rgba | `--approvefy-focus-ring` + accent border |
| Dropdown/date shorter than inputs | `36px` fallbacks | `--approvefy-control-height` / `44px` |
| Input border width ignored on first paint | Base `border: 1px solid` shorthand | `border-width: var(--approvefy-input-border-width)` |
| Radio/checkbox ignored Accent | Hardcoded `#0f172a` fills | `var(--approvefy-accent-color)` |
| Status CTA radius alias drift | `--approvefy-btn-radius` unset | Alias = `buttonRadius` |

---

## 7. Remaining limitations (not redesigned)

1. **Shop-level appearance** — not per-form; changing Appearance on any Form Builder save updates the shop’s single themeSettings.  
2. **Hand-written Custom CSS** with only `#custom-registration-container` may still miss block-suffixed roots until rewritten; auto-generated CSS regenerates.  
3. **Decorative panels** (file list chips, date picker chrome, dropdown panels) keep some non-tokenized radii/shadows by design.  
4. **Browser visual matrix** (themes, dark backgrounds, long i18n labels) remains owner checklist.

---

## 8. Regression tests added/updated

- `tests/security/phase12-appearance-parity.test.mjs` (prior)  
- `tests/security/phase12-complete-appearance-functional-audit.test.mjs` (**new**)  
- Budget updates: phase13a/b/i/j7f, phase15, phase16  

---

## 9. Owner manual visual QA checklist (`test-kqnmlfaz`)

After Appearance **Save** (republishes snapshot):

1. [ ] Borderless: Admin preview and storefront both have no outer border/shadow/fill/radius; inputs still bordered  
2. [ ] Card: restore previous shadow/radius/background  
3. [ ] Accent colour visible on input focus, checkbox/radio checked, button focus ring  
4. [ ] Custom button background does **not** turn slate on hover  
5. [ ] Dropdown / country / date / phone heights match text inputs  
6. [ ] Input border width 2px and Underline style visible on storefront  
7. [ ] Max width + Compact spacing match preview  
8. [ ] Mobile 375px: gutters, centered title/description when configured  
9. [ ] Horizon / Dawn / Hyper: form readable; no theme CSS breakage  
10. [ ] Logged-in status panel still independently borderless  
11. [ ] Second registration block does not inherit broken chrome; styles stay scoped  
12. [ ] Discard restores prior saved Appearance without Save  

---

## 10. Changed files (this audit)

- `app/lib/theme-settings.ts` — `--approvefy-focus-ring`, `--approvefy-btn-radius`  
- `extensions-src/registration-form/styles/registration-form.css` (+ built asset)  
- `tests/security/phase12-complete-appearance-functional-audit.test.mjs`  
- Asset ceiling updates in phase13a/b/i/j7f, phase15, phase16  

Prior parity files remain as documented in `docs/approvefy-v2-appearance-parity-audit-report.md`.

**No commit / push / deploy / migrations / GUI automation.**
