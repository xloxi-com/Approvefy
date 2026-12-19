# Approvefy V2 — Phase 13J.2 AppInstall Checkout-Guard GraphQL Fix Report

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Status:** GraphQL syntax defect **FIXED** · Read-only validation/snapshot probes **PASS** · Suite **738/738** · Build **PASS** · Preview reused

---

## Evidence classification

| Class | Status |
|---|---|
| Local implementation | `#graphql` same-line comment bug fix + safer error logging + regression tests |
| Authenticated development-store read-only verification | **PASS** — validations / snapshots / scopes / session |
| Live end-to-end verification | Not started |
| Production verification | None |

---

## 1. Baseline

| Check | Actual |
|---|---|
| Branch | `feature/approvefy-v2` |
| Preview | Reused single process (`PID=20832`); no second `shopify app dev` |
| Offline Session | Valid · Admin GraphQL **HTTP 200** · `expiredByClock=false` |
| Staging DB | `approvefy_v2_staging` @ `127.0.0.1:55433` |
| Migrations | **32/32** unchanged |
| Liquid TAE | **99333** bytes (limit 102400; headroom **3067**) |
| Storefront JS/CSS | Unchanged targets (Δ0 this phase) |

---

## 2. Exact GraphQL error and root cause

### Observed failure

```
[AppInstall] checkout guard metafield/theme sync failed: GraphqlQueryError: syntax error, unexpected end of file
  at syncCheckoutGuardMetafield (...)
  HTTP 200 · Admin API 2026-10 · graphQLErrors present
```

### Classification

| Candidate | Verdict |
|---|---|
| GraphQL **parser syntax error** | **CONFIRMED** |
| Unsupported field | No |
| Invalid input type | No |
| Missing variable | No |
| Access scope failure (403) | No |
| Shopify userErrors | No (parser failed before execution) |
| Unsupported shop capability | No |

### Root cause

In GraphQL, `#` starts a **line comment**. The owner-id lookup used a **same-line** document:

```ts
`#graphql query { currentAppInstallation { id } shop { id } }`
```

Shopify therefore treated the **entire operation** as a comment, sending an **empty document**, which yields:

`syntax error, unexpected end of file`

Multiline documents (`#graphql` alone on the first line, operation below) were already safe. The AppInstall path failed on the owner-id query inside `syncCheckoutGuardMetafield` (`app/lib/checkout-guard-metafield.server.ts`), aborting metafield/theme sync while later storefront setup could still complete.

Same antipattern also existed in:

- `app/lib/shop-meta.server.ts`
- `app/routes/app.form-builder.tsx` (query + mutation literals)

---

## 3. Official Shopify schema verification

Shopify Dev MCP unavailable. Verified via shopify.dev Admin GraphQL **2026-10**:

| Operation | Schema status |
|---|---|
| `metafieldDefinitionCreate(definition: MetafieldDefinitionInput!)` | Supported |
| `MetafieldDefinitionInput.access.storefront = PUBLIC_READ` | Supported |
| `ownerType: SHOP` | Supported (`APP` is **not** a valid owner type for definition create) |
| `metafieldsSet(metafields: [MetafieldsSetInput!]!)` | Supported |
| `currentAppInstallation { id }` / `shop { id }` | Supported |
| `validations { nodes { id title enabled blockOnFailure shopifyFunction {…} } }` | Supported (read-only probe) |

No invented fields.

---

## 4. Minimal code correction

1. Exported static multiline GraphQL documents from `checkout-guard-metafield.server.ts`.  
2. Added `hasGraphqlCommentSwallowingOperation` / `assertSafeGraphqlDocument`.  
3. Hardened GraphQL/`userErrors` logging (truncated, token-redacted).  
4. Fixed same-line `#graphql` documents in `shop-meta.server.ts` and `app.form-builder.tsx`.  
5. Sanitized AppInstall guard-error logging.

**No** checkout policy changes. **No** `blockOnFailure` changes. **No** live mutations executed by this phase. **No** new dependencies/migrations.

---

## 5. AppInstall lifecycle / idempotency

| Behavior | Evidence |
|---|---|
| afterAuth / embedded admin load calls `runAppInstallSetup` | `app/routes/app.tsx` |
| Performs live mutations when cache cold | Yes: `metafieldDefinitionCreate` (best-effort), `metafieldsSet`, snapshot publish (`force: true`), theme/page setup |
| Does **not** create/enable Checkout Validations | Confirmed (no `validationCreate`/`validationUpdate`) |
| In-process idempotency | `installSetupInflight` + `installSetupDone` cache |
| Vite reload / new process | Clears memory cache → may re-run setup on next admin request |
| This phase | **Did not** force re-auth or replay install mutations |

---

## 6. Checkout validation (read-only)

| Field | Value |
|---|---|
| Title | `Approvefy Checkout Protection` |
| Count | **1** (no duplicates observed) |
| `enabled` | **true** |
| `blockOnFailure` | **false** |
| Function title | `Approvefy B2B Checkout Validation` |
| Function `apiType` | `cart_checkout_validation` |
| Function API version | `2026-10` |
| Scopes | `read_validations` + `write_validations` granted |

**Distinctions preserved:**

- Resource **exists** and is **enabled** — verified.  
- Function configuration **exists** — verified.  
- Actual checkout **enforcement** / buyer experience — **not** verified (no orders).  
- `blockOnFailure=false` means soft failure mode; do not infer hard blocking.

---

## 7. Checkout guard consistency notes

| Layer | Status |
|---|---|
| Merchant settings → payload | Preserved (`checkoutGuardPayloadFromSettings`) |
| App-owned `$app:approvefy.checkout_guard` | **Absent** on store after failed sync (read-only) |
| Merchant-owned `approvefy.checkout_guard` | **Absent** (same) |
| Theme / Liquid guest guard assets | Present in extension; themeFilesUpsert may still be exemption-denied |
| Validation Function | Enabled resource present |

**Owner follow-up (non-mutating unless approved):** open Settings → Checkout Protection → Save (or explicitly authorize AppInstall re-sync) so `checkout_guard` metafields are written after the GraphQL fix. Do not create paid orders.

---

## 8. Snapshot comparison (read-only)

| Slot | schemaVersion | revision | formId | fieldCount | identityHash |
|---|---|---|---|---|---|
| App-owned `$app:approvefy.storefront_form` | 1 | present (len 13) | present | 7 | `8483b8b9db2b99a4` |
| Merchant-owned `approvefy.storefront_form` | 1 | same | same | 7 | same |

| Check | Result |
|---|---|
| identityMatch | **true** |
| revisionMatch | **true** |
| formIdMatch | **true** |
| schemaVersionMatch | **true** |
| compareDigest present | both |

Field values / private config **not** printed. Matching field counts alone would be insufficient; identity hash confirms allowlisted identity fields match.

---

## 9. Flow readiness

| Item | Status |
|---|---|
| Handles | `approvefy-registration-submitted` / `-approved` / `-rejected` |
| Preview | Extension initialized during Ready |
| FlowOutbox | Table present; count **0** ≠ workflow success |
| `#15` | Remains **PARTIAL** until run-history evidence |

---

## 10. B2B capability

| Item | Status |
|---|---|
| Plan | Basic · `shopifyPlus=false` · partnerDevelopment |
| Companies / locations readable | Yes (prior 13J.1) |
| Full B2B lifecycle | **Not** verified |
| `#18` | Remains **PARTIAL** |

---

## 11. Customer metafield readiness

| Item | Status |
|---|---|
| Definition sample | `b2b_checkout_grants` metadata (prior) |
| Live customer value write/read-back | **Not** executed |
| Mapping E2E | Requires separate owner authorization |

---

## 12. Changed files

- `app/lib/checkout-guard-metafield.server.ts`  
- `app/lib/shop-meta.server.ts`  
- `app/lib/app-install.server.ts`  
- `app/routes/app.form-builder.tsx`  
- `tests/security/phase13j2-appinstall-checkout-guard-graphql.test.mjs`  
- `scripts/staging/phase13j2-readonly-validation-snapshot.cjs`  
- Docs: this report + recovery / integration / checklist / checkpoint / gap  

---

## 13. Asset sizes

| Asset | Result |
|---|---|
| Main JS / upload / CSS | Unchanged this phase (Δ0 intended) |
| Liquid TAE | **99333** / 102400 (Δ0 vs 13J.1) |

---

## 14. Regression tests

`tests/security/phase13j2-appinstall-checkout-guard-graphql.test.mjs` — **12/12**:

- Antipattern detector  
- Static document safety  
- Source scan for same-line `#graphql`  
- Mocked sync variables / userErrors  
- GraphQL error abort before `metafieldsSet`  
- Definition failure recovery  
- AppInstall idempotency contracts  
- Repeated sync owner reuse  
- Payload preservation  
- Mock-only suite contract  
- Liquid size guard  
- Snapshot identity ≠ fieldCount alone  

---

## 15. Verification results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | 0 errors / 0 warnings |
| i18n | PASS |
| Storefront check | PASS |
| Phase 13J.2 tests | **12/12** |
| Full suite | **738/738** |
| Build | **PASS** |

---

## 16. Preview health

| Item | Status |
|---|---|
| Isolated preview | Running (reused) |
| Admin GraphQL | HTTP 200 |
| Session | Valid offline token |
| Duplicate preview | None |

---

## Remaining blockers

1. `checkout_guard` metafields still **absent** until authorized post-fix sync/save.  
2. Non-fatal `themeFilesUpsert` exemption denial may persist.  
3. `#15` Flow run-history, `#18` Plus lifecycle, `#30` CWV, `#5` safePattern.  
4. Prior production blockers unchanged.  
5. Live mutations still require explicit owner approval.

## Feature-gap matrix

**26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN** — GraphQL fix does **not** promote PARTIAL features.
