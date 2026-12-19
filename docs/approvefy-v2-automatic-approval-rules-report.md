# Approvefy V2 — Phase 13C: Advanced Automatic Approval Rules

> **Status:** LOCAL COMPLETE (2026-12-06)  
> **Branch:** `feature/approvefy-v2`  
> **Baseline:** 578/578 → **598/598** (+20 Phase 13C)  
> **Migrations:** **0 new** (shop-scoped JSON in existing `AppSettings.customerApprovalSettings`)  
> **Storefront:** JS/CSS **Δ0** (171,473 / 49,239 gzip · 44,157 / 8,199 gzip)

---

## 1. Baseline verification

Verified locally before/during Phase 13C:

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Uncommitted work | Preserved (no commit/push) |
| Isolated typecheck | PASS |
| Full-project lint | 0 errors / 0 warnings |
| Storefront `--check` | PASS · Δ0 bytes |
| Full `npm run build` (isolated) | PASS |
| Full `npm test` | **598/598** |
| Prisma migrations on disk | 30 (unchanged; no Phase 13C migration) |

---

## 2. Existing approval architecture audit

**Authoritative lifecycle (unchanged pipeline):**

1. `api.register` authenticates request, applies durable rate limits, honeypot/body gates, duplicate checks.
2. Server evaluates conditional visibility + advanced field validation (`registration-validation` / `conditional-logic`).
3. Registration persisted as `pending` via `saveRegistration` (FlowOutbox `submitted` queued; auto path uses `queue-only`).
4. When effective mode is auto, **existing** `approveCustomer` runs (`actorType: auto_approval`, Flow `automatic`).
5. Side effects remain centralized: tags, customer create, metafields, emails, audit logs, FlowOutbox `approved`, B2B engine, checkout grants.

**Configuration storage (shop-scoped):**

- `AppSettings.customerApprovalSettings` JSON
- Prior: `approvalMode: "manual" | "auto"`
- Phase 13C: adds `"conditional"` + `automaticApprovalRules` blob
- **Outside** `FormConfigRevision` / form import-export / templates (documented)

**No second approval execution pipeline** was created.

---

## 3. Official Shopify documentation reviewed

Validated against Approvefy’s Admin API version **`2026-10`** (`app/lib/shopify-api-version.ts`):

| Topic | Notes |
|---|---|
| Customer account management / Admin customer mutations | Existing `approveCustomer` path unchanged |
| Customer metafields | Existing on-approval sync reused |
| Checkout validation | Guard unchanged; rules do not bypass |
| Shopify Flow triggers | Existing submitted/approved/rejected; method remains `automatic` for matched conditional |
| Protected customer data | Audit metadata sanitized; no new PCD surface |
| B2B / Companies | Plus verification still pending (feature #18 PARTIAL) |
| App Home settings | Polaris Web Components on existing Approval settings section |

Shopify Dev MCP was unavailable during this session; contracts follow already-validated V2 GraphQL surfaces and prior phase reports. No unsupported APIs invented.

---

## 4. Approval configuration schema

Shop-scoped JSON inside `customerApprovalSettings.automaticApprovalRules`:

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "match": "all",
  "rules": [
    {
      "sourceKey": "builtin:country",
      "sourceKind": "country",
      "operator": "equals",
      "value": "US"
    }
  ],
  "onMatch": "approve",
  "onNoMatch": "pending"
}
```

- `approvalMode`: `manual` | `auto` | `conditional`
- Existing merchants without `conditional` remain **manual** or **auto** as saved — **no silent mode switch**
- Conditional does **not** re-evaluate historical pending rows
- Invalid / future schema versions → fail closed to pending

---

## 5. Merchant UI

Settings → Customer approval (`ApprovalSettingsPanel` + `AutomaticApprovalRulesEditor`):

- Manual / Automatic (all) / Conditional automatic approval
- Match all (AND) / Match any (OR)
- Add / remove conditions (max 20)
- Source + operator + typed value
- Fixed outcomes: match → approve; no-match → pending
- Validation banners for empty/stale rules
- Verification disclaimer (not official company/VAT/document/email-ownership proof)
- Compact layout; no new navigation pages

---

## 6. Supported rule sources and operators

**Builtins:** `country` (ISO), `email_domain`, `company`, `tax_id` (presence only)

**Form fields:** stable `resolveFieldKey` identities (not labels). Excludes password, file upload, headings, and other unsafe types.

**Operators (allowlisted):** equals, not_equals, is_present, is_absent, is_in, is_not_in, gt/gte/lt/lte, is_checked/is_unchecked, email_domain_equals.

No merchant RegExp / JavaScript / executable expressions.

---

## 7. Authoritative evaluation architecture

Module: `app/lib/automatic-approval-rules.ts`

- Pure deterministic evaluator
- Bounded rules (20) and value/list sizes
- Hidden / disabled / missing sources → do not satisfy positive ops; negative list ops fail closed when missing
- Evaluation runs **after** auth, durable RL, duplicates, conditional applicability, and field validation
- Client-provided approval outcomes are ignored

---

## 8. Manual-review fallback semantics

| Situation | Outcome |
|---|---|
| Rules match | Eligible for existing auto-approve path |
| Rules do not match | Pending manual review |
| Invalid config / stale field / unsupported type | Pending |
| Missing required evaluation inputs | Pending |
| Empty enabled rule set | Pending |
| Evaluation failure | Pending |
| Auto-reject | **Not implemented** (this phase) |

---

## 9. Approval lifecycle integration

Conditional match sets effective pipeline mode to `auto` and calls the same `approveCustomer` path. Tags, metafields, emails, audit, Flow, B2B handling unchanged. Partial external failures reuse existing recovery/reconcile architecture. Idempotent CAS transitions preserved.

---

## 10. FlowOutbox ordering compatibility

- Submitted still enqueued before approved (`queue-only` + `awaitPriorSubmitted` on auto path)
- Approved event only after authoritative approved transition
- No live Flow calls in automated tests
- Feature **#15 remains PARTIAL** until run-history evidence

---

## 11. Test Registration Mode integration

Same evaluator; simulation-only categories for predicted outcome, matched/unmatched conditions, AND/OR, manual fallback. No customers, registrations, emails, Flow, or metafield writes.

---

## 12. Form Health Check integration

Diagnostics for invalid config, empty rules, missing/disabled/unsupported sources, and verification disclaimer. Does not auto-modify rules. Does not claim business-rule correctness.

---

## 13. Version history and portability

Rules are **shop-scoped**, therefore:

- Outside `FormConfigRevision` hashing / restore-as-draft
- Outside form import/export and template creation
- Form field key changes can stale-reference rules → health warnings + pending evaluation
- Import/template flows do **not** enable automatic approval

---

## 14. Audit trail changes

On conditional registrations, appends sanitized `automatic_approval_rules_evaluated` via existing `ApprovalAuditLog` (`approvalDecisionAuditMeta`). No new audit table. No passwords / raw emails in metadata.

---

## 15. Security analysis

- Authenticated Settings + tenant isolation preserved
- Server-authoritative rules; storefront never receives rule payloads (`api.config` maps conditional → manual messaging)
- Entitlement: Basic still may edit approval mode (prior contract); plan lock for manual-approval gate unchanged
- Forged client approval outcomes ignored
- Durable rate limiting (Phase 13B) preserved
- No new dependencies / network origins / CAPTCHA

---

## 16. Changed files (primary)

| Path | Role |
|---|---|
| `app/lib/automatic-approval-rules.ts` | Schema + evaluator |
| `app/lib/customer-approval-settings.server.ts` | Mode + rules read |
| `app/components/AutomaticApprovalRulesEditor.tsx` | Rules UI |
| `app/components/ApprovalSettingsPanel.tsx` | Mode + editor |
| `app/lib/settings-approval-ui-i18n.ts` | Admin i18n |
| `app/routes/app.settings.tsx` | Load/save/sanitize |
| `app/routes/api.register.tsx` | Evaluate → existing approve path |
| `app/models/approval.server.ts` | Mode type includes conditional |
| `app/lib/test-registration-mode.ts` | Simulation parity |
| `app/lib/form-health-check.ts` | Diagnostics |
| `app/routes/app.api.test-registration.tsx` | Pass rules |
| `app/routes/app.api.form-health-check.tsx` | Pass rules |
| `app/routes/app.api.form-version-history.tsx` | Health with rules |
| `app/routes/api.config.tsx` | No rule leakage |
| `tests/security/phase13c-automatic-approval-rules.test.mjs` | +20 tests |
| `docs/approvefy-v2-automatic-approval-rules-report.md` | This report |
| `docs/approvefy-v2-feature-gap-audit.md` | #19 update |
| `docs/approvefy-v2-checkpoint.md` | Phase + blockers |

---

## 17. Database requirements

**None.** No migration authorized or added. Production RateLimitBucket / FormConfigRevision migrations remain separate blockers (Phase 13B / 12B).

---

## 18. Performance measurements

| Metric | Result |
|---|---|
| Storefront JS | **Δ0** (171,473 raw / 49,239 gzip) |
| Storefront CSS | **Δ0** (44,157 raw / 8,199 gzip) |
| Extra storefront network | **0** |
| New dependencies | **0** |
| Extra Shopify API for rule eval | **0** |
| 200× max-rule (20) evaluations | **~8 ms** in unit test budget (&lt;500 ms gate) |

---

## 19. Added regression tests

`tests/security/phase13c-automatic-approval-rules.test.mjs` — 20 behavioral tests covering modes, AND/OR, match/non-match, empty/invalid, missing/hidden, normalization, numeric/checkbox, stale fields, sanitize, audit meta, Test Mode, Health Check, performance bound, register wiring, storefront isolation, UI, no migration.

---

## 20. Full verification results

| Gate | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | 0/0 |
| `npm run check:storefront` | PASS · Δ0 |
| Isolated `npm run build` | PASS |
| `npm test` | **598/598** |

---

## 21. Manual verification checklist (`test-kqnmlfaz.myshopify.com`)

1. Review existing Manual and Automatic modes (confirm no silent switch).
2. Enable **Conditional automatic approval** on a dedicated test configuration; Save.
3. Add country + business-type (or company) rules.
4. Test AND (`Match all`).
5. Test OR (`Match any`).
6. Run matching synthetic registration in **Test Registration Mode** — expect predicted approve; no side effects.
7. Run non-matching synthetic registration — expect predicted pending.
8. Verify missing-value behavior (omit country) → pending.
9. Verify hidden-field exclusion (conditional hide + rule on that field) → pending.
10. Remove a referenced custom field; open Form Health Check — expect missing-source diagnostic.
11. Verify Save and Discard on Settings.
12. Confirm prior Manual/Automatic settings still work after toggling back.
13. Prepare an authorized development-store live lifecycle test (register → conditional approve → tags/email/Flow) when owner-ready.
14. Verify no duplicate approval emails / Flow events on retry paths.

Leave browser interaction to the owner.

---

## 22. Remaining limitations

- No automatic rejection
- No official company / VAT / document / email-ownership verification
- Shop-scoped rules not versioned with forms
- Live Plus B2B + Flow run-history still pending
- Admin i18n: full EN + FR/DE strings; other admin languages fall back to English for new keys
- Storefront language independent (unchanged)

---

## 23. Production release blockers (recorded)

1. Production **RateLimitBucket** migration not applied  
2. Production **FormConfigRevision** migration not applied  
3. Production HMAC pepper not configured/verified  
4. Durable rate limiter production activation not approved  
5. Live Shopify Flow run-history evidence pending  
6. Shopify Plus B2B verification pending  
7. **Vercel request body limits vs advertised 25 MB uploads**  
   - Default Vercel Functions body: **4.5 MB**  
   - Public Beta larger body: up to **20 MiB** (Fluid Compute + Performance 4 GB + `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`) — still **below 25 MB**  
   - App-level ~27 MB request limit does **not** override hosting limits  
   - **Future evaluation (not this phase):** secure direct-upload architecture using existing private Storage infrastructure (browser → storage with server-issued constrained credentials / signed policy), keeping app server out of the large-body path  

---

## 24. Feature gap matrix impact

- **#19 Automatic approval rules** → **COMPLETE (LOCAL)**  
- Unrelated PARTIAL features unchanged (#5, #6, #10, #15, #18, #28, #29, #30, etc.)
