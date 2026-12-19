# Approvefy V2 — Form Builder Column Layout Fix

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE**  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (isolated preview reused)

---

## Root cause

The Form Builder used a two-column `s-grid`, but **Form health**, **Version history**, and **Live preview** were additional **direct grid children** after the left stack.

With `grid-template-columns: 1fr 1fr`, auto-placement put:

1. Left stack (tall) | Form health  
2. Version history | Live preview  

Row 1 height equaled the tall left column, so Live preview started in row 2 — creating a large empty region under Form health.

---

## Fix

Two independent vertical `s-stack`s inside one responsive Polaris grid (`alignItems="start"`):

| Column | Contents |
|---|---|
| Left | Tabs, Form status, Form details, Form elements / Appearance, Version history |
| Right | Form health → Live preview (sticky on desktop ≥641px) |

### Desktop stacking regression (follow-up)

**Cause:** `gridTemplateColumns="@container … minmax(0, 1fr) minmax(0, 1fr), 1fr"` — Polaris responsive values are **comma-delimited**, so commas inside `minmax()` broke the two-column branch and the grid fell back to a single column. Combined with `s-page inlineSize="base"`, the layout looked stacked on desktop.

**Correction:**

- `s-page inlineSize="large"` for a wider supported Admin layout
- `gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr, 1fr"` (no commas inside a branch)
- Column wrappers: `s-box minInlineSize="0" maxInlineSize="100%" overflow="hidden"`
- Preview shell uses `overflow: hidden` when `fitToPanel` so the 1280px device frame cannot expand the grid

Preview controls (Desktop / Tablet / Mobile / Expand / Test form) use compact `small-200` spacing and stay in one aligned toolbar row.

Sticky uses a minimal scoped rule (`.fb-preview-sticky`) because Polaris App Home has no sticky layout prop; `top: 1rem` keeps the rail clear of overlapping admin chrome inside the embedded iframe.

---

## Changed files

- `app/routes/app.form-builder.tsx`
- `app/components/FormBuilderPreviewDeviceControls.tsx`
- `tests/security/phase13e2-form-builder-column-layout.test.mjs`
- `docs/approvefy-v2-form-builder-column-layout-fix-report.md`

---

## Regression

| Check | Result |
|---|---|
| Application tests | **863/863** (prior 862 preserved + layout containment test) |
| typecheck / lint / i18n | PASS |
| Storefront check | PASS (Δ0) |
| Migrations / dependencies | None |

Preserved: live preview, device scaling, expand modal, health check, version restore, form settings, Save Bar.
