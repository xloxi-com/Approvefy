# Approvefy V2 — Appearance Preview ↔ Storefront Parity Audit

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Environment:** isolated `test-kqnmlfaz` only  
> **Scope:** Admin Appearance live preview vs storefront registration form  
> **Owner visual QA:** NOT claimed (checklist below for merchant confirmation)

## Root cause

Two compounding defects caused Borderless (and other appearance tokens) to look correct in Admin but wrong on the storefront:

1. **Selector miss (primary)**  
   Theme app blocks always suffix the form root id (`#custom-registration-container-{blockId}`). Generated `appearanceCss` / `buildThemeCss()` only targeted the exact id `#custom-registration-container` (Admin preview uses that exact id). CSS variables and chrome rules therefore never attached to the Liquid root, so base CSS fallbacks won: white fill, 1px border, soft shadow, 12px radius.

2. **Incomplete Borderless contract (secondary)**  
   Borderless only zeroed `--approvefy-card-border-width` and `--approvefy-card-shadow`. It still emitted solid `--approvefy-card-bg` and merchant `--approvefy-card-radius`. The base class `.approvefy-card-layout--borderless` existed but was **never applied** to DOM in Liquid or Admin preview.

`scopeThemeCssToForm` early-returned whenever CSS already contained `#custom-registration-container`, so JS never expanded selectors to the block-suffixed / data-root surface either.

Explicit saved `themeSettings` were not overwritten by defaults; the failure was apply-path targeting, not persistence.

## Fix summary

| Area | Change |
|------|--------|
| Shared contract | `app/lib/appearance-selectors.ts` — `#custom-registration-container`, `[id^="custom-registration-container-"]`, `[data-approvefy-registration-root]` (+ form el selectors) |
| CSS generation | `buildThemeCss` / `themeVariableBlock` use shared selectors; Borderless forces transparent bg, 0 radius, no border/shadow while **preserving** saved `cardBg` / `cardRadius` / `cardShadow` in ThemeSettings |
| Liquid first paint | Snapshot `cardLayout`; class + `data-approvefy-card-layout`; heuristic from `--approvefy-card-border-width: 0px` for older snapshots |
| Base CSS | Borderless rules strip border, radius, shadow, fill; keep padding |
| Admin | Hide Card shadow / Card radius when Borderless; preview mounts `data-approvefy-registration-root` + layout class |
| JS | `syncApprovefyCardLayout` / `refreshThemeCssFromConfig` — refresh only when CSS includes the shared root contract (does not restore obsolete card chrome) |
| api.config | Publishes `cardLayout` |

Status UI (`.approvefy-status-mode`) remains independently borderless and was not coupled to registration card layout.

## Changed files

- `app/lib/appearance-selectors.ts` (new)
- `app/lib/theme-settings.ts`
- `app/lib/storefront-form-snapshot.ts`
- `app/lib/storefront-form-snapshot.server.ts`
- `app/routes/api.config.tsx`
- `app/routes/app.form-builder.tsx`
- `app/components/FormAppearancePanel.tsx`
- `app/components/FormBuilderLivePreviewCanvas.tsx`
- `extensions/registration-form/snippets/approvefy-storefront-form.liquid`
- `extensions/registration-form/snippets/registration-form-embed.liquid`
- `extensions-src/registration-form/styles/registration-form.css` (+ built asset)
- `extensions-src/registration-form/registration-form.js` (+ built asset)
- `tests/security/phase12-appearance-parity.test.mjs` (new)
- Budget / contract updates: `phase13e9`, `phase13e11`, `phase13i`, `phase13j7f`, `phase15`, `phase16`

## Appearance audit matrix (code-level parity)

| Setting | Shared CSS vars / rules | Preview | Storefront Liquid | Notes |
|---------|-------------------------|---------|-------------------|-------|
| Maximum width | `--approvefy-form-max-width` | Yes | Yes (shared roots) | |
| Field spacing | `--approvefy-grid-gap` / field-stack | Yes | Yes | |
| Card layout | vars + class | Yes | Yes | Borderless strips chrome |
| Card shadow | var (card only) | Hidden when borderless | Applied when card | Values preserved in state |
| Card radius | var (card only) | Hidden when borderless | Applied when card | Values preserved in state |
| Card padding | `--approvefy-card-padding` | Yes | Yes | Kept in borderless |
| Colours | color vars | Yes | Yes | |
| Typography | font / size / align | Yes | Yes | |
| Input appearance | input vars on `.custom-registration-form-el` | Yes | Yes | Input borders kept |
| Button appearance | button rules | Yes | Yes | |
| Theme inheritance | `theme_inherit` wiring | Yes | Yes | |
| Custom appearance | `resolveStorefrontAppearanceCss` | Yes | Yes | Auto CSS regenerates |
| Reset to theme defaults | `THEME_DEFAULTS` | Admin | After save/publish | |
| Save / Discard | existing Form Builder | — | Snapshot republish on save | |
| Per-form isolation | formId + settings row | Yes | Snapshot `formId` | Different layouts → different CSS |

## Verification

| Check | Result |
|-------|--------|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS (138 EN) |
| `npm run check:storefront` | PASS |
| Isolated `npm test` | **1141/1141** |
| Rust `cargo test` (checkout-validation) | **7/7** |
| `npm run build` | PASS |
| Liquid+JSON extension bytes | **85,229** (&lt; 95,000) |
| JS / CSS | raw **185,624** / **49,184**; gzip **52,363** / **9,225** |

No GUI automation, migrations, commit, push, or deploy.

## Owner visual checklist

Confirm on `test-kqnmlfaz` after Appearance **Save** (republishes snapshot):

1. [ ] Admin preview Borderless — no outer border, shadow, fill, or card radius; inputs still bordered  
2. [ ] Storefront same form — matches Admin Borderless chrome  
3. [ ] Switch back to Card — previous shadow/radius/background restore  
4. [ ] Max width, field spacing, colours, typography, inputs, buttons match preview  
5. [ ] Theme inherit vs Custom still distinct  
6. [ ] Reset to theme defaults then Save — storefront matches defaults  
7. [ ] Mobile gutters preserved; no theme CSS regressions on Horizon / Dawn / Hyper  
8. [ ] Logged-in customer status panel still independently borderless (not tied to form Card layout)  
9. [ ] OTP / validation / conditional logic / approval / checkout protection unchanged  
