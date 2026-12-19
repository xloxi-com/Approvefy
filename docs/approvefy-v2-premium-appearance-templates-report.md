# Approvefy V2 — Premium Appearance Templates (5)

**Branch:** `feature/approvefy-v2`  
**Date:** 2026-12-07  
**Scope:** Replace the 10 decorative Appearance templates with five schema-driven premium presets.

## Catalogue

| ID | Label | Card | Button |
|----|-------|------|--------|
| `classic-minimal` | Classic Minimal (default) | White | Charcoal/black |
| `modern-slate` | Modern Slate | Light slate | Slate |
| `business-blue` | Business Blue | White | Professional blue |
| `soft-neutral` | Soft Neutral | Warm off-white | Brown-grey |
| `forest-studio` | Forest Studio | Soft green | Deep forest green |

Shared contract: 44px inputs/buttons, comfortable 16px field stack, 8px label gap, 32px card padding, 8px radii, soft shadow, **no** gradients / glass / neon / pill buttons. `extraCss` is empty — colours and chrome come from `ThemeSettings` only.

## Compatibility

- Selectable catalogue = the five IDs above only.
- Legacy IDs (`clean`, `aurora`, `midnight`, `sand`, `ocean`, `blush`, `graphite`, `emerald`, `violet`, `neo`) remap via `LEGACY_APPEARANCE_TEMPLATE_ALIASES` so saved forms and imports keep working.
- Merchant theme JSON is not bulk-rewritten; remapping only normalizes the template id on read/save paths that already called `getAppearanceTemplateId`.

## Verification

- `tests/security/phase13e12-premium-appearance-templates.test.mjs`
- Existing e8/e9/e11/e12 + phase09/phase12 appearance assertions updated
- Commit / push / deploy: **not performed**
