# Approvefy V2 — Full custom HTML email template support

**Branch:** `feature/approvefy-v2`  
**Status:** local implementation complete (no commit / push / deploy)

## Root cause

Full-document merchant HTML was stored in `approveEmailBody` / `rejectEmailBody` and treated as TipTap / rich-text **message** content. `sanitizeMerchantHtml` stripped document chrome (`style`, SVG, CTA colours). `renderEmailHtml` then wrapped the fragment in the Approvefy layout (header, heading, Sign in button, footer), duplicating chrome the merchant already designed.

## Fix

Two explicit body modes (`approveEmailBodyMode` / `rejectEmailBodyMode`: `visual` | `customHtml`):

| Mode | Editor | Render |
|------|--------|--------|
| Visual | TipTap rich text | Sanitized fragment inside Approvefy wrapper |
| Custom HTML | Monospace source editor | `sanitizeFullEmailHtml` document returned as-is |

Existing full documents without a mode auto-select Custom HTML via `isFullDocumentEmailHtml`.

## Security

- Dedicated `sanitizeFullEmailHtml` (scripts, handlers, iframes, forms, meta-refresh, `@import`, unsafe URLs stripped).
- Preview iframe for custom HTML: **empty sandbox** (no `allow-scripts`, no `allow-same-origin`), `referrerPolicy="no-referrer"`.
- Visual preview keeps `allow-same-origin` only for height measurement.
- Liquid replacement with HTML escaping; URL placeholders validated as href-safe.

## Compatibility

- CAS JSON keys only (no Prisma migration).
- Aliases: `{{ shop_name }}`, `{{ customer_first_name }}`, `{{ account_url }}` → canonical tokens.
- Mode switch confirms before discarding / transforming content.
- Legacy overwrite banner is visual-only; not shown while editing Custom HTML.

## Verification

- Fixture: `tests/fixtures/email-custom-html/approval-full-document.html`
- Tests: `tests/security/phase19-custom-html-email.test.mjs`
- Manual: open Customize approval → Custom HTML → paste fixture → Desktop/Mobile preview → Send test → Save/Discard/Reload.
