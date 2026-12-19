# Approvefy V2 — Email template system redesign

**Date:** 2026-12-07  
**Branch:** `feature/approvefy-v2`  
**Store:** isolated development store `test-kqnmlfaz.myshopify.com` only  
**Status:** local implementation complete, then **stabilization complete**, then **unified Content + Branding editor** (same day). Owner browser checks and live email-client checks are **not done**.

No commit, push, merge, release, or deployment was performed. Production databases, production Supabase, production SMTP, and the Plus development store were not accessed. No production email was sent.

### Stabilization / unified editor (same day)

| Item | Result |
|---|---|
| TypeScript | `npm run typecheck` **0 errors** |
| Full ESLint | **PASS** |
| `npm run check:i18n` | **PASS** |
| Admin i18n prose gaps | **0** |
| `npm test` | **1049 / 1049**, **0 skipped** |
| Rust `cargo test` (`extensions/checkout-validation`) | **7 / 7** |
| Storefront asset delta | **0** (js 178016 / css 47556 / gzip js 50500) |
| Migrations | **none added** |
| Commit / push / deploy | **none** |

### Unified editor architecture

- Settings → Email nav: **Notifications** | **Delivery** only.
- Legacy `?section=email&sub=branding` → `/app/settings/email/approval?tab=branding`.
- Approval/rejection customizer: left **Content | Branding** tabs, right single live preview.
- Branding remains global (`emailBranding` on CAS); notice: “Branding applies to all customer notifications.”
- One App Bridge Save Bar for content + branding; Discard restores both; concurrent CAS revision conflict preserved.
- Reset content ≠ reset branding (separate confirms, draft-only).
- Persist: Prisma `$transaction` for CAS + `EmailTemplate` mirror (no partial “ok”).

### CTA / footer spacing

- **Root cause:** footer `border-top` shared the same cell as top padding, so the rule sat flush under the CTA.
- **Fix:** separate CTA row (24px above), 24px spacer, then bordered footer block (16px to copy, 8px to Powered by). No empty CTA wrapper when the button is omitted.

### Removed / retained

- Removed: standalone `EmailBrandingPanel`, Branding sidebar leaf, duplicate branding preview.
- Retained: logo serving routes (`/api/email-branding-logo/...`), logo validators, saved `logoUrl`, five layouts, custom HTML mode, SMTP delivery.

---

## Functional audit — Enable checkbox 500 (2026-12-07)

### Exact error (redacted)

- **Surface:** Customize approval email (`/app/settings/email/approval`)
- **Action:** Click “Enable this notification” to uncheck
- **Symptom:** App error page “Something went wrong” (looks like a 500 to merchants)
- **Classification:** **Client-side TypeError**, not an HTTP 500 from the email customizer action/loader
- **Stack (pattern):** `TypeError: Cannot read properties of null (reading 'checked')` inside a React `setDraft` updater after Polaris cleared `event.currentTarget`

### Root cause

```tsx
onChange={(event) =>
  setDraft((prev) => ({
    ...prev,
    emailOnApprove: Boolean(event.currentTarget.checked), // currentTarget already null here
  }))
}
```

Polaris / React SyntheticEvent: `currentTarget` is only valid synchronously during the listener. Reading it inside a deferred state updater throws and hits the shared App error boundary.

### Fix

- Read with `readPolarisCheckboxChecked(event)` **before** `setDraft`.
- Applied to approval/rejection customizer + notification overview cards.
- Persist normalizes `"emailOnApprove" / "emailOnReject" in draft` with `=== true` so explicit `false` is never dropped.
- Outbound already gates on `=== true` (disabled emails do not send; approval/rejection business logic unchanged).

### Additional hardening in this audit

| Item | Status |
|---|---|
| Content field handlers use sync Polaris value readers | **PASS** (code) |
| Branding color changes ignore invalid hex (no crash) | **PASS** (code) |
| SMTP TLS checkbox uses sync checkbox reader | **PASS** (code) |
| Preview width does not dirty CAS draft | **PASS** (code + test) |
| Disabled notification still previewable | **PASS** (test) |
| Explicit `false` JSON round-trip | **PASS** (test) |

### Option-by-option matrix (evidence-based)

Legend: **PASS** = automated/source-contract evidence; **NOT_CHECKED** = needs owner browser / mailbox.

| Option | Result | Evidence |
|---|---|---|
| Enable notification checkbox | **PASS** | Reproduced deferred-null crash in test; fixed handlers; phase21 |
| Enable false persistence | **PASS** | Persist normalize + JSON round-trip tests |
| Disabled skips outbound email | **PASS** | approval/rejection `=== true` gates |
| Email language / subject / heading / RTE / Custom HTML | **PASS*** | Existing phase16–19 + no new crash paths; *deep toolbar clicks **NOT_CHECKED** in browser |
| Button label / destination / reset content / test email | **PASS*** | Handlers sync; send-test still mocked path; live send **NOT_CHECKED** |
| Content / Branding tabs | **PASS** | phase20 |
| Layouts Minimal→Bold + colors + footer + reset branding | **PASS** | phase14/15/20 + invalid hex guard |
| Unified Save Bar dirty / discard | **PASS*** | Dirty toggle tests; conflict CAS revision retained; browser leave confirm **NOT_CHECKED** |
| Desktop/Mobile preview | **PASS** | phase15/20; does not write draft |
| CTA/footer spacing | **PASS** | phase20 |
| Notifications overview status | **PASS** | cards use same sync checkbox + badges |
| Legacy branding URL redirect | **PASS** | phase20 |
| Delivery / SMTP load + TLS checkbox | **PASS*** | TLS reader fixed; full SMTP connection test UI **NOT_CHECKED** live |
| Eight admin languages / i18n | **PASS** | `check:i18n` PASS; admin prose gaps 0 |

### Verification (this audit)

| Check | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS |
| Admin i18n prose gaps | 0 |
| `npm run check:storefront` | PASS |
| `npm test` | **1061 / 1061**, 0 skipped |
| Rust checkout validation | **7 / 7** |
| `npm run build` | PASS |
| Storefront assets | js **178016**, css **47556**, gzip js **50500** (unchanged) |
| Migrations / scopes / real email / commit / push / deploy | none |

### Remaining limitations / owner checklist

1. Re-open Customize approval → toggle Enable → page must **not** crash; Save → reload shows disabled.
2. Same for rejection.
3. Discard after toggle restores prior enable state.
4. With SMTP configured, confirm disabled approval does not send on approve (dev store only).
5. Spot-check Visual RTE toolbar and Custom HTML insert-variable in Admin UI.
6. Spot-check Delivery SMTP connection test feedback (no credentials in UI errors).

---

## 1. Previous architecture and identified problems

The working tree already contained an uncommitted email-v2 customizer on top of the committed template editor. Two presentation layers were active at once:

- The older editor (`EmailTemplateEditor`, chooser modal, color fields, collapsible sections, `app.api.email-templates` routes) still existed in git history and as deleted working-tree files.
- The newer customizer exposed a ten-design gallery, design-specific appearance fields, and a render model that mixed layout, typography, padding, and notification copy.

Delivery was already separate and sound: approval and rejection sends go through `sendApprovalEmail` / `sendRejectionEmail` and `sendMailViaSmtp`, with Shopify Flow outbox, retry, and idempotency left on those paths. Persistence is `AppSettings.customerApprovalSettings` JSON plus `EmailTemplate` rows (`shop` + slug). SMTP credentials stay encrypted on `SmtpSettings`.

Problems this redesign removes:

- More than one active way to turn a notification into HTML.
- A design gallery larger than the five layouts merchants need.
- Raw HTML / CSS editing and design controls that are not safe for non-technical merchants.
- Settings saves that could drop email translation packs and design ids because they were outside the whitelist.
- Stock English copy that could not follow the recipient locale unless the merchant saved a translation.

What was kept: SMTP and sender settings, credential encryption, tenant isolation, CSRF on admin actions, approval and rejection triggers, recipient rules, Flow, workers, and existing merchant copy.

## 2. Legacy code removed

Removed from the active UI (working tree no longer uses them):

- `app/components/email-templates/EmailTemplateEditor.tsx`
- `EmailTemplateChooserModal.tsx`
- `EmailTemplatePreview.tsx`
- `EmailTemplatesPanel.tsx`
- `EmailTemplateColorField.tsx`
- `EmailTemplateCollapsibleSection.tsx`
- `EmailBodyLiquidHelp.tsx`
- `app/routes/app.api.email-templates.tsx`
- `app/routes/app.api.email-templates.$id.tsx`

The ten-design gallery is no longer a rendering system. `app/lib/email-v2/designs.ts` is a compatibility shim that maps old ids onto the five layouts. `email-customizer-ui-i18n.ts` remains because the editor still uses its language, DeepL, and test-modal strings.

Not removed: SMTP UI, `smtp.server.ts`, approval and rejection senders, Flow outbox, `EmailTemplate` persistence, logo fetch, translation packs, and preset inference that fills empty bodies. Changing preset inference would risk rewriting saved merchant copy.

## 3. New centralized email architecture

One server-safe renderer:

- `app/lib/email-v2/layouts.ts` — five layout tokens.
- `app/lib/email-v2/resolve-content.ts` — notification copy, locale builtins, merchant overrides.
- `app/lib/email-v2/render-email.ts` — `renderEmailHtml` and `renderEmailText`.
- `app/lib/email-v2/outbound-render.server.ts` — liquid replacement, subject sanitizing, logo resolution, then the same renderer.
- `app/lib/email-v2/branding.ts` — global branding parse, validation, and preservation of omitted email keys.
- `app/components/email-templates/EmailLivePreview.tsx` — the same renderer, sample data only, iframe `sandbox=""`.

Layout, copy, branding, localization, and delivery are separate. There is no second HTML pipeline for outgoing mail or for the admin preview.

## 4. Five new template designs

All five are visual presets. Both notification events use the same renderer. New installs and unknown layout ids resolve to **Minimal**. Selecting a layout updates the draft only. It does not save, send, or replace subjects and messages.

| Id | Header | Intent |
|---|---|---|
| `minimal` | plain | White background, brand name or logo, heading, message, left-aligned button, compact footer. |
| `modern` | card | Soft neutral page background, rounded white card, modern button. |
| `corporate` | band | Branded header band, structured body, small button radius. |
| `elegant` | rule | Warm background, serif stack, accent rule, restrained button. |
| `bold` | solid | Full-width dark header, light body, high-contrast button. |

Width is 600px. CSS is inline. Fonts are system stacks (Georgia / Times only on Elegant). Sample HTML and plain text for both events and all five layouts are in `tests/fixtures/email-layouts/`.

These fixtures were rendered by the shared engine with synthetic data (Alex, `customer@example.com`, Northwind, `https://example.com`). They were **not** opened in Gmail, Apple Mail, or Outlook.

## 5. Admin UI structure

Settings → Email uses the existing sidebar. Three areas, no extra tabs:

1. **Email notifications** (default). Old `sub=template` still opens this area.
2. **Email branding.**
3. **Delivery settings.** The existing SMTP panel. Old `sub=smtp` still opens it.

Notifications list: name, description, customer badge, enabled/disabled badge, enable checkbox, Edit. Edit goes to `/app/settings/email/approval` or `/app/settings/email/rejection`.

Branding: `s-select` Email layout dropdown, one live Desktop/Mobile preview from `EmailLivePreview`, logo upload/URL, brand name, compact color fields, and footer. Reset opens a confirmation modal and applies Minimal defaults in the draft. It does not save by itself.

Editor: enable, language, DeepL when configured, insert variable, subject, heading, message (`**bold**` and paragraphs), button label and URL when the notification has a button, footer. Unknown variables stay in the text and show a warning. Complex legacy HTML is kept until the merchant confirms replacement; the previous HTML is stored in `approveEmailLegacyBodyHtml` or `rejectEmailLegacyBodyHtml`.

Desktop preview sits beside the editor. Narrow widths stack, with Editor / Preview controls. Preview uses the draft layout, draft branding, selected language, and sample customer data.

Save and discard use the existing App Bridge save bar. The editor sends `expectedUpdatedAt`. A mismatch returns a conflict and does not write. Saving does not send a customer notification. There is no auto-save.

Components are Polaris App Home web components already used in this app (`s-page`, `s-grid`, `s-stack`, `s-box`, `s-text-field`, `s-text-area`, `s-color-field`, `s-select`, `s-checkbox`, `s-button`, `s-badge`, `s-banner`, `s-modal`, `s-email-field`, `s-link`). Polaris React was not added for this work. `@shopify/polaris` remains in `package.json` from earlier app code and was not newly installed here.

## 6. Existing notification event coverage

The codebase has two customer notification events. Both are preserved. No merchant notification event exists, and none was added.

| Event | Audience | Enable flag | When it sends |
|---|---|---|---|
| Account approved | Customer | `emailOnApprove` | Existing approval path only |
| Registration not approved | Customer | `emailOnReject` | Existing rejection path only |

Test email does not call those paths. It does not create or update a customer, and it does not emit Flow events.

## 7. Merchant compatibility strategy

No database migration. Branding and layout live on the existing `customerApprovalSettings` JSON (`emailLayoutId`, `emailBranding`, `emailLegacyDesignSnapshot`, translation packs, legacy HTML fields).

- Saved subjects, headings, messages, translations, enable flags, logo, sender, and SMTP credentials are not overwritten by opening the new UI or by selecting a layout.
- Empty, unknown, or old stock strings render with the recipient locale builtin. Any other merchant string wins, including an `EmailTemplate` subject or body when the settings JSON is still a builtin.
- Legacy design ids map at read time (`signature` / `welcome` / `friendly` → modern, corporate family → corporate, `elegant` / `empathetic` → elegant, commerce / dark / support → bold, minimal family → minimal). The previous id is snapshotted once when the merchant saves a new layout.
- If the previous body is complex HTML and the merchant changes it without confirming replacement, the save is rejected. On confirmation, the original HTML is stored and the replace flag is cleared before write.
- Settings save restores omitted email keys from the previous row so a Store or Approval save cannot drop them.
- New installs with no layout id get Minimal.

## 8. Localization coverage

Built-in email copy and the new admin strings exist for English, French, German, Spanish, Italian, Dutch, Polish, and Portuguese (`default-copy.ts`, `email-management-ui-i18n.ts`, settings nav labels).

Admin UI language stays independent of the email language selector. Recipient language resolution and fallback are unchanged. Merchant-authored translations are not replaced with builtins.

`node scripts/verify-i18n-coverage.mjs` printed `I18N VERIFY PASS` (storefront EN keys: 128).

`node scripts/audit-admin-i18n-completeness.mjs`: `email-management-ui-i18n` has 58 keys and 0 prose gaps in all seven non-English languages. The audit still reports 5 pre-existing form-builder gaps (`previewTablet`). Those files were not part of this redesign.

## 9. Security verification

Preserved: shop-scoped reads and writes, admin auth, CSRF on settings and editor actions, revision check via `updatedAt`.

Added or kept in the renderer:

- HTML escape of merchant text. Rich fragments are sanitized. Footer HTML is flattened to text.
- `javascript:`, `data:`, and `vbscript:` button URLs are omitted.
- Logo URLs in settings are https and limited to png, jpg, or webp. SVG is rejected.
- Subjects strip control characters, including CR/LF, so a subject cannot inject headers.
- Unknown `{{ }}` tokens are kept and warned. They are not evaluated as code.
- Preview iframe uses `sandbox=""` and `srcDoc`. Sample values are Alex and `customer@example.com`. The confirmed test recipient is not copied into the sample body.
- SMTP passwords and provider tokens are not added to loaders, previews, or responses by this change. Existing SMTP rows were not rewritten.

Automated coverage is in `tests/security/phase14-email-template-system.test.mjs` plus the updated phase 09, 10, and 11 email tests.

## 10. Email delivery safety

Delivery settings are the existing SMTP panel: sender name, sender address, reply-to, host, port, and connection test. No new provider was added. Stored credentials were not rotated.

Test email:

- Requires an explicit, validated recipient.
- Rate limit is one send per 60 seconds per shop, after the address is validated.
- Uses synthetic body variables.
- If `APPROVEFY_DISABLE_OUTBOUND_EMAIL` is set, the handler renders and returns `{ ok: true, renderOnly: true }` and does not call SMTP.
- It does not approve, reject, register, or notify the real customer.

`isOutboundEmailDisabled` inside `sendMailViaSmtp` still short-circuits live sends. The test path does not bypass that guard.

## 11. Changed and removed files

Email-specific working-tree changes. The branch also contains a large amount of unrelated uncommitted work that this pass did not edit.

Replaced or added for this system:

- `app/lib/email-v2/*` (layouts, renderer, branding, variables, default copy, outbound render, designs shim)
- `app/lib/email-management-ui-i18n.ts`
- `app/lib/email-customizer.server.ts`
- `app/components/email-templates/EmailBrandingPanel.tsx`
- `EmailNotificationCards.tsx`, `EmailCustomizerWorkspace.tsx`, `EmailLivePreview.tsx`
- `app/components/SettingsSidebarNav.tsx`
- `app/lib/settings-nav-ui-i18n.ts`
- `app/routes/app.settings.tsx`
- `app/routes/app.settings.email.$kind.tsx`
- `scripts/verify-i18n-coverage.mjs`, `scripts/audit-admin-i18n-completeness.mjs` (pack registration)
- `tests/security/phase09-email-template-v2.test.mjs`
- `tests/security/phase10-email-customizer-ui.test.mjs`
- `tests/security/phase11-email-multilingual.test.mjs`
- `tests/security/phase14-email-template-system.test.mjs`
- `tests/security/phase08-store-settings-layout.test.mjs` (nav assertion now requires notifications, branding, and delivery, and still requires the SMTP bookmark and the old `emailSmtp` string)
- `tests/fixtures/email-layouts/` (10 HTML + 10 plain-text samples)

Removed from the active tree: the legacy editor components and `app.api.email-templates` routes listed in section 2.

Not modified for this work: form builder, appearance, checkout protection, approval lifecycle, health check, and storefront extension source.

## 12. Database changes

None. No Prisma migration was added. No migration was run.

On disk there are **33** migration directories. The reported baseline of **28** matches the Flow outbox checkpoint. The extra files (`RateLimitBucket`, form revision, analytics session, upload intent, offline token lease) were already in the uncommitted tree from later local phases. This redesign did not add or edit them.

Rollback for the JSON fields is to stop reading `emailBranding` / `emailLayoutId`. Older code that ignores unknown JSON keys keeps the previous subjects, messages, and SMTP rows.

## 13. Before-and-after asset sizes

`npm run check:storefront` passed. Storefront source was not edited. Delta versus the files on disk at the start of this work is **0**.

The reported baseline (registration JS 171,076 bytes, CSS 43,930 bytes) is smaller than the current files because other uncommitted storefront work is already in the tree. This redesign did not move those numbers.

| File | Raw bytes | Gzip bytes |
|---|---:|---:|
| `registration-form.js` | 178,016 | 50,500 |
| `registration-form.css` | 47,556 | 8,837 |
| `registration-form-upload.js` | 5,377 | 2,161 |
| `guest-checkout-guard.js` | 39,117 | 10,121 |
| `guest-checkout-guard.css` | 3,501 | 1,158 |

No new storefront script or request was added. Preview HTML is built in the admin from the shared renderer. It does not call the storefront.

## 14. Actual automated test results

### After redesign (first report)

Full suite was 993 tests. Transient failures: settings nav assertion (fixed), then staging rate-limit flake (left open). TypeScript had one gallery `borderColor="primary"` error. Form Builder had five `previewTablet` prose gaps. The redesign report incorrectly stated that no Rust checkout project existed.

### After stabilization (this update)

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** (react-router typegen + `tsc --noEmit`, 0 errors) |
| `npm run lint` | **PASS** |
| `node scripts/verify-i18n-coverage.mjs` | `I18N VERIFY PASS` (storefront EN keys: 128) |
| `node scripts/audit-admin-i18n-completeness.mjs` | **Total prose gaps: 0** (including form-builder `previewTablet`) |
| `npm run check:storefront` | **PASS** |
| Storefront sizes | Unchanged vs redesign baseline (see §13) |
| `npm run build` | **PASS** |
| `cargo test --manifest-path extensions/checkout-validation/Cargo.toml` | **7 passed, 0 failed** (PATH must include `%USERPROFILE%\.cargo\bin`) |
| `npm test` | **993 passed, 0 failed, 0 skipped** |
| Rate-limit file, 5 consecutive runs | **12/12** each run |
| Email phase 09 + 10 + 14 | **25/25** |

### Stabilization root causes and fixes

1. **TypeScript (`RegistrationFormTemplateGallery.tsx`)**  
   Root cause: selected cards used `borderColor="primary"`. Polaris App Home `ColorKeyword` is only `'subdued' \| 'base' \| 'strong'`.  
   Fix: `borderColor={selected ? "strong" : undefined}`. No `any`, `@ts-ignore`, or cast. Gallery selection styling and click behaviour unchanged.  
   Test update: `phase08b-create-form-modal-polaris.test.mjs` now expects `"strong"`.

2. **Staging rate-limit flake (`phase13b-distributed-rate-limit.test.mjs`)**  
   Root cause: durable buckets key on `floor(epoch / windowSeconds)`. Fifty-five sequential increments plus a production `checkRegisterShopRateLimit` could straddle a 60s window, reset the count, and leave `allowed === true`. Cleanup then failed when expired-row updates did not line up with leftover window state. Shop ids from `Date.now()` alone were also weak under parallel suite pressure.  
   Fix (test only; production limits unchanged): wait until the current durable window has enough remaining time; use unique `runId` shop names; seed the live window to `REGISTER_RATE_SHOP_LIMIT` with one upsert + SQL count pin; then call `checkRegisterShopRateLimit`; assert expire `UPDATE` rowcount before cleanup; always delete shop buckets in `finally`. No assertion removed, no skip, no production bypass.

3. **Form Builder localization**  
   Root cause: `previewTablet` was still the English loanword `"Tablet"` in de/it/nl/pl/pt while fr/es already used Tablette/Tableta. The audit treats that as a prose gap (Desktop/Mobile are allow-listed cognates; Tablet was not).  
   Fix: de `Tabletgerät`, it `Tavoletta`, nl `Tabletcomputer`, pl `Tablet PC`, pt `Táblete`. Merchant-authored translations untouched. Admin UI language remains independent of storefront language.

4. **Rust checkout audit**  
   Finding: `extensions/checkout-validation/` is present (Rust/WASM Cart & Checkout Validation Function, `Cargo.toml`, 7 unit tests in `cart_validations_generate_run.rs`). Earlier redesign wording that claimed “no Rust sources” was **wrong** — `cargo` was simply missing from the shell PATH. With `%USERPROFILE%\.cargo\bin` on PATH, `cargo test` reports **7/7**. Checkout Protection code was not redesigned or deleted.

### Email system regression check (stabilization)

Phase 09/10/14 confirm: five layouts, one renderer, approval + rejection only, branding validation, eight-language builtins, merchant copy wins, unknown variables kept, preview `sandbox=""`, test-email path does not call approval/registration lifecycle, storefront assets not imported by the renderer. Delivery/SMTP and save/discard contracts were not changed in stabilization.

Polaris toolkit `validate.mjs` remains blocked by missing `preact/jsx-runtime` in the validator host; project `tsc` with `@shopify/polaris-types` is green.

## 15. Remaining owner manual checks

Do not treat any row as passed. Browser automation and live mailbox checks were intentionally not run.

- [ ] Open Settings → Email → Notifications on `test-kqnmlfaz`. Confirm approval and rejection, customer badge, enable state, and Edit.
- [ ] Open Branding. Confirm Email layout dropdown (five options), single live preview updates on selection without saving, and Desktop/Mobile modes work.
- [ ] Change logo, brand name, and colours. Confirm validation rejects a bad colour and a non-https or SVG logo.
- [ ] Edit a notification: subject, heading, message, button, footer, insert variable. Confirm an unknown token is warned and kept.
- [ ] Switch email language and confirm stock copy changes while a custom translation stays.
- [ ] Desktop: editor and preview side by side. Narrow viewport: stacked or Editor / Preview.
- [ ] Save, reload, and confirm the draft persisted. Discard and confirm the last save returns.
- [ ] Reset branding and confirm the modal. Confirm it does not save until the save bar is used.
- [ ] Send a test email to an explicit address. With outbound disabled, confirm the render-only message and that no customer email is sent.
- [ ] Open Delivery and confirm existing sender and SMTP values are unchanged and the password is not shown.
- [ ] Render one sample of each layout in Gmail, Apple Mail, Outlook, and a mobile client. Record broken images, button width, and dark-mode results. The fixtures in `tests/fixtures/email-layouts/` are the source to compare.

## 16. Known limitations

- Only approval and rejection exist. A merchant notification list was not invented.
- Layout colours apply automatically only when the merchant has not saved branding or legacy hex colours. After branding exists, only the layout id changes until the merchant edits colours.
- Message formatting is plain text plus `**bold**` and paragraphs. There is no HTML or CSS editor.
- Complex legacy HTML cannot be edited losslessly. It stays until the merchant confirms replacement, and the original is stored on the settings JSON.
- Preview is computed in the admin from the shared renderer. It is not a second template, and it is not debounced through a network request.
- Email-client compatibility is a design target (tables, inline CSS, 600px, system fonts, alt text, no scripts). It is **not verified** in real clients.
- Owner browser and live mailbox checks remain open (§15).
- Shopify Polaris `validate.mjs` still cannot typecheck App Home snippets in this host without `preact/jsx-runtime`; project TypeScript with `@shopify/polaris-types` is clean.
- Stabilization rate-limit helper may wait up to one window length when a run starts near a durable window boundary. That wait is for clock alignment, not a loosened production limit.

## 18. Stabilization changed files

- `app/components/RegistrationFormTemplateGallery.tsx` — valid `borderColor="strong"`
- `app/lib/form-builder-admin-ui-i18n.ts` — five `previewTablet` translations
- `tests/security/phase13b-distributed-rate-limit.test.mjs` — deterministic staging PG assertions
- `tests/security/phase08b-create-form-modal-polaris.test.mjs` — expect `"strong"`
- `docs/approvefy-v2-email-template-system-redesign-report.md` — this update
- `docs/approvefy-v2-checkpoint.md` — pointer and suite status

## 19. Compact branding UI & logo upload (2026-12-07)

Targeted Settings → Email → Branding improvement. Outgoing layout HTML was not redesigned.

### Gallery

- Responsive `s-grid`: 5 / 3 / 2 / 1 columns by container width.
- Entire card is `s-clickable` with strong border + check mark when selected.
- Descriptions and per-card Select buttons removed.
- Draft-only selection (existing save bar).

### Thumbnails

- `EmailLivePreview` `thumbnail` mode scales a 600×760 canvas with CSS `transform: scale(...)`, `overflow: hidden`, `pointer-events: none`, `sandbox=""`.
- Full-size preview via Polaris modal (`previewFullSize`).
- Same centralized renderer + sample data.

### Logo upload / URL

- Upload (`s-drop-zone`, PNG/JPEG, max 1 MB) and HTTPS URL modes share `emailBranding.logoUrl`.
- Client + server size/MIME/magic/header validation; upload race guarded with sequence counter.
- Replace via re-upload; Remove clears draft logo only.
- **Storage architecture (reported, not silently scoped):**
  - Shopify Files needs `write_files` / `read_files`. Current staging scopes do **not** include them. TOML was **not** modified.
  - Private registration/`b2b-uploads` bucket stays private.
  - Isolated local branding store: `APPROVEFY_LOCAL_STORAGE_DIR/email-branding/tenants/<shopHash>/logos/<opaque>.{png|jpg}` served at `/api/email-branding-logo/:shopHash/:fileId` (immutable cache, opaque ids, tenant hash isolation).
  - Without local storage configured, upload returns a clear 503 and URL mode remains available.

### Branding form

- Removed “More branding” disclosure.
- Flat compact fields: logo, brand name, five colors in a 2-column grid, footer, reset with confirm.
- Reset keeps the current draft logo URL (does not wipe a saved logo as a side effect of layout reset).

### Verification (this pass)

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| i18n verify + admin audit | PASS, prose gaps **0** |
| `npm run check:storefront` | PASS |
| Assets | JS 178,016 / gzip 50,500; CSS 47,556 / gzip 8,837 (**Δ0**) |
| `npm run build` | PASS |
| `cargo test` checkout-validation | **7/7** |
| `npm test` | **1001/1001**, 0 skipped |
| Phase 15 branding UI | **8/8** |

### Changed files (branding UI)

- `app/components/email-templates/EmailBrandingPanel.tsx`
- `app/components/email-templates/EmailLivePreview.tsx`
- `app/lib/email-branding-logo.server.ts`
- `app/lib/email-management-ui-i18n.ts`
- `app/routes/app.api.email-branding-logo.tsx`
- `app/routes/api.email-branding-logo.$shopHash.$fileId.tsx`
- `tests/security/phase15-email-branding-ui.test.mjs`
- `tests/security/phase10-email-customizer-ui.test.mjs`

### Owner manual checks (not automated)

- [ ] Layout dropdown shows five options and restores saved selection on `test-kqnmlfaz`
- [ ] Single live preview updates immediately on layout / branding / logo changes
- [ ] Desktop and Mobile preview modes; no internal preview scrollbars
- [ ] Full-size preview modal
- [ ] Upload PNG/JPEG under 1 MB; reject oversized / PDF
- [ ] URL mode HTTPS preview; Remove / Replace
- [ ] Save / Discard logo + layout
- [ ] Reset confirmation
- [ ] Confirm no customer notification on branding save

### Remaining limitations

- Shopify Files CDN path is **not** wired until `write_files` is explicitly approved and granted.
- Local branding CDN URLs depend on `SHOPIFY_APP_URL` / tunnel host for email clients.
- Abandoned draft uploads are orphan files under local branding storage (not auto-GC in this pass).
- Owner browser verification still open.

## 20. Simplify template selection (2026-12-07)

Targeted UI simplification only. Outgoing layouts and the centralized renderer were not redesigned.

### Removed

- Five-card gallery (`s-clickable` grid, selection borders, check indicators).
- Gallery-only `thumbnail` / `thumbnailWidth` scaling path in `EmailLivePreview`.
- Gallery-specific CSS and simultaneous five-template rendering.

### Added / kept

- Polaris App Home `s-select` + `s-option` labeled **Email layout** (`name="emailLayout"`), options Minimal / Modern / Corporate / Elegant / Bold.
- Draft-only `onChange` → `selectLayout` (existing save bar; no auto-save or send).
- Single live `EmailLivePreview` for the selected draft layout, with Desktop / Mobile toggles.
- Optional full-size modal preview retained.
- Logo upload/URL, colors, footer, reset, and local branding CDN unchanged (no new Shopify scopes).

### Verification (this pass)

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| i18n verify + admin audit | PASS, prose gaps **0** |
| `npm run check:storefront` | PASS |
| Assets | JS 178,016 / gzip 50,500; CSS 47,556 / gzip 8,837 (**Δ0**) |
| `npm run build` | PASS |
| `cargo test` checkout-validation | **7/7** |
| `npm test` | **1002/1002**, 0 skipped |

### Changed files (this pass)

- `app/components/email-templates/EmailBrandingPanel.tsx`
- `app/components/email-templates/EmailLivePreview.tsx`
- `tests/security/phase15-email-branding-ui.test.mjs`
- `tests/security/phase10-email-customizer-ui.test.mjs`
- `docs/approvefy-v2-email-template-system-redesign-report.md`
- `docs/approvefy-v2-checkpoint.md`

## 21. Remove email preview extra space (2026-12-07)

Targeted Admin preview sizing fix only. Outgoing layouts were not redesigned.

### Root cause

1. `EmailLivePreview` used **fixed iframe heights** (`720` mobile / `760` desktop), leaving a large empty region below the email footer.
2. A full-width `s-box` with `background="subdued"` wrapped a centered narrower frame, creating decorative left/right gutters outside the email.
3. Obsolete thumbnail scaling had already been removed; remaining empty space was Admin chrome, not intentional email padding (`body` / outer table padding in the renderer).

### Fix

- Auto-height via parent measurement of the preview document (`measureEmailPreviewDocument`), image load listeners, and `ResizeObserver`.
- Preview iframe `sandbox="allow-same-origin"` **without** `allow-scripts` (scripts stay blocked; same-origin only for height measurement). `pointer-events: none` retained.
- Wrapper hugs email width: desktop `max-width: 600` (renderer content max), mobile `375` centered; no subdued outer background; no fixed 500–800px heights.
- Preview remains below the Email layout dropdown (no right-side layout).

### Verification (this pass)

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| i18n verify + admin audit | PASS, prose gaps **0** |
| `npm run check:storefront` | PASS |
| Assets | JS 178,016; CSS 47,556 (**Δ0**) |
| `npm run build` | PASS |
| `cargo test` checkout-validation | **7/7** |
| `npm test` | **1002/1002**, 0 skipped |

### Changed files (this pass)

- `app/components/email-templates/EmailLivePreview.tsx`
- `tests/security/phase15-email-branding-ui.test.mjs`
- `tests/security/phase14-email-template-system.test.mjs`
- `tests/security/phase10-email-customizer-ui.test.mjs`
- `docs/approvefy-v2-email-template-system-redesign-report.md`
- `docs/approvefy-v2-checkpoint.md`

### Owner manual checks

- [ ] Desktop preview hugs content; no blank band under footer
- [ ] Mobile preview centered at ~375px with auto height
- [ ] Switch all five layouts; height updates
- [ ] Logo on/off and long/short copy; no clip or scrollbar
- [ ] Full-size modal still works

## 22. Simplified notification email editor (2026-12-07)

Targeted Customize approval / rejection editor improvement. Layouts and outbound renderer architecture preserved.

### Confirmed bugs / root causes

1. **Empty editor vs filled preview:** Workspace showed raw CAS strings while preview/outbound used builtin fallbacks via `resolveEmailRenderModel`.
2. **Legacy short copy:** Subjects/bodies like `Your account has been approved` were treated inconsistently versus current builtins.
3. **Logo upload POST** remained writable after UI removal — now disabled (410); public serve path retained.

### UI improvements

- Two-column editor + live preview; enable + language; subject / heading / message / button label.
- Insert variable via `s-menu` near Message.
- Default CTA destination hidden; conditional custom destination + reset.
- Branding footer by default; conditional legacy notification footer + reset.
- Reset content (draft only); compact test-email modal.

### Default-content contract

- `app/lib/email-v2/effective-content.ts` shared by editor, preview, and renderer.
- Opening the editor / Desktop|Mobile does not dirty the save bar; builtins are not persisted as overrides merely by display.

### Verification (this pass)

| Check | Result |
|---|---|
| Typecheck / lint / i18n | PASS (prose gaps **0**) |
| Storefront | JS 178,016; CSS 47,556 (**Δ0**) |
| Build | PASS |
| Rust | **7/7** |
| `npm test` | **1011/1011**, 0 skipped |

### Owner manual checks

- [ ] Approval editor Heading / Button label match preview defaults
- [ ] Insert variable; Reset content; Discard; test email safety
- [ ] Rejection editor parity

## 23. Notification Message rich text editor (Tiptap v3 + Polaris) (2026-12-07)

Reusable Shopify-native Message editor for Customize approval / rejection. Upgraded to Product Description-style chrome.

### Implementation

- `app/components/RichTextEditor.tsx` — Tiptap v3; Polaris App Home toolbar matching Product Description grouping (variables, paragraph, bold/italic/underline, colour, align, link, image, table, lists, indent, clear, HTML source); white shared border; compact overflow via ResizeObserver; HTML source mode with validation; Ctrl/Cmd+Z/Y undo/redo.
- Variables live in the toolbar (`hashtag` menu); obsolete plain-text help and below-editor Insert variable button removed.
- Sanitizer allows colour/text-align styles, tables, HTTPS images; rejects unsafe protocols; `validateMerchantHtmlSource` blocks destructive source switches.
- Liquid replacement escapes dynamic values in HTML body context (preview + outbound).
- Legacy plain text and complex legacy HTML paths preserved.

### Packages

TipTap **3.35.2**: react, pm, starter-kit, link, text-style, color, text-align, image, table (+ row/cell/header).

### Verification (this pass)

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run build` | PASS (RichTextEditor code-split chunk) |
| `npm test` | **1020/1020**, 0 skipped |
| Phase 17 RTE tests | PASS |

### Owner manual checks

- [ ] ~475px column: primary controls stay one row; overflow holds secondary actions
- [ ] Colour, align, link, HTTPS image, table, lists, indent, clear all apply
- [ ] HTML source toggle preserve content; unsafe HTML rejected without wiping draft
- [ ] Insert variable from toolbar; preview + test email match
- [ ] Save / Discard / Reset / translations unchanged

## 24. Editor ↔ preview sync (intentional empty Message) (2026-12-07)

### Root cause

`resolveEffectiveCopyField` treated any falsy / empty stored Body as “missing” and substituted built-in copy. Clearing the RTE wrote `""`, so the live preview immediately revived the default message.

### Fix

- CAS sentinel `__APPROVEFY_EMPTY__` (`INTENTIONAL_EMPTY_EMAIL_COPY`) = intentional empty (no migration).
- `""` / missing = uninitialized → builtins (Reset still clears to this).
- `storageValueForEditorInput` + `normalizeEditorContentOutput` map semantically empty TipTap HTML to the sentinel for message/subject/heading/buttonText.
- Preview, test email, and outbound all use the same resolver; empty body renders without default copy or empty `<p>` wrappers.

### Owner manual checks

- [ ] Delete all Message content → preview message disappears immediately; heading/CTA/footer remain
- [ ] Save empty → reload stays empty; Discard restores last saved; Reset restores builtins
- [ ] Undo after delete; HTML source clear; variable into empty editor

## 17. Production safety confirmation

- Branch worked: `feature/approvefy-v2`.
- No commit, push, merge, release, or deployment.
- No production database, production Supabase, production SMTP change, or production email.
- Plus development store was not used.
- No destructive git operation.
- Existing uncommitted work outside this redesign was left in place.
- No new migration, and no migration command was executed.
- Storefront asset bytes did not change.
