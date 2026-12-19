# Approvefy V2 — Phase 13J.7B Offline Authentication Security Audit & Checkout E2E Readiness

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Preview:** reused `PID=20832` — no second process  
> **Status:** Proxy hardened (named ops) · Fixture read-back **PASS** · Policy preserved · Manual checkout package ready · **No** email/OTP mutations

---

## 1. Verified environment

| Check | Result |
|---|---|
| App client | `d915bdc3b1b08393f68636970989c5e8` |
| Store | `test-kqnmlfaz.myshopify.com` |
| Admin API | **2026-10** · HTTP **200** (SDK proxy) |
| Offline session | Present · refresh metadata present · not clock-expired at probe |
| Staging PG | `127.0.0.1:55433/approvefy_v2_staging` |
| Local Storage | `_approvefy-v2-staging/storage` |
| Production | Not used |
| Duplicate preview | None |

---

## 2. Development-only GraphQL proxy — findings & hardening

### Findings (pre-hardening)

| Risk | Severity | Evidence |
|---|---|---|
| Arbitrary GraphQL document forwarding | **High** | Route accepted caller `query` string |
| Soft shop allowlist | **High** | If `APPROVEFY_DEV_ALLOWED_SHOP` unset, any `*.myshopify.com` could pass |
| NODE_ENV-only mental model | **Medium** | Production/Vercel signals were not explicitly denied |
| Mutation capability via proxy | **High** (potential) | Generic forwarder could run Admin mutations with offline session |
| Credential leakage | Low (mitigated) | Response already omitted tokens; still redacted payloads |

### Minimal safe architecture (implemented)

Replace generic forwarding with **named read-only operation allowlist**:

- Fail-closed unless `APPROVEFY_DEV_ENV=local`
- Deny when `VERCEL` / `VERCEL_ENV` / `NODE_ENV=production` present
- Require `APPROVEFY_DEV_ALLOWED_SHOP === test-kqnmlfaz.myshopify.com`
- Require recovery bearer token (≥16)
- Exact shop hard-gate
- Reject any caller `query` document
- Allow only: `shopIdentity`, `customerById`, `customersSearch`, `checkoutGuards`, `validationsSnapshot`, `validationConfigMetafield`
- No `customerCreate` / `tagsAdd` / deletes
- Customer selections omit PCD email/phone/address
- Response redaction for token-shaped strings

**Production exclusion:** React Router still compiles the route file, but availability checks return **404** under production/Vercel signals and non-local env. Do **not** set `APPROVEFY_DEV_ENV=local` or recovery tokens in production.

**Recommendation:** Keep as local diagnostic only; do not expand to writes. Prefer deleting the route before public release if unused.

---

## 3. Remaining raw-token usage audit

| Path | Assessment |
|---|---|
| Prisma Session storage / SDK `storeSession` | **Legitimate** persistence |
| `getOfflineAccessTokenForShop` | **SDK-backed** via `getValidOfflineAccessTokenForShop` |
| Storefront customer tags | **SDK** `getOfflineAdminForShop().admin.graphql` |
| FlowOutbox / Flow triggers | **SDK** `unauthenticated.admin` |
| `resolveThemeWriteAccessToken` | Uses SDK-backed offline helper after session token; Theme REST still needs a token string — acceptable if obtained via SDK refresh |
| Embedded loaders | Use `session.accessToken` from **authenticated** request context (SDK already refreshed) |
| Staging helper direct path | Uses DB token only when not near expiry; otherwise OAuth refresh or named proxy |

No remaining app runtime path found that `prisma.session.findFirst({ select: { accessToken: true }})` for Admin clients.

---

## 4. Refresh concurrency & rotation evidence

| Layer | Behaviour |
|---|---|
| Shopify SDK | `ensureOfflineTokenIsNotExpired` refreshes within 5 minutes of expiry; rotates refresh token; persists via session storage |
| App process | Per-shop in-flight coalescing in `getOfflineAdminForShop` |
| Staging helper | Per-shop refresh lock + `updateMany` conditioned on prior `refreshToken` (stale overwrite protection) |
| Multi-instance | **Not** distributed-locked. Shopify docs: transient refresh retries with the same refresh token return the same rotated pair; presenting a newer refresh retires the old one. **Proposal (separate):** optional DB advisory lock / version column if multi-instance refresh races are observed in production — **no migration this phase**. |

Mocked tests cover coalescing classification, staging lock serialization, and stale overwrite prevention.

---

## 5. Authentication error recovery

| Condition | Behaviour |
|---|---|
| HTTP 401 | Bounded single offline re-resolve / refresh then one retry; then terminal |
| HTTP 403 | Terminal (`authorization_or_scope_failure`) — no refresh loop |
| Expired access + valid refresh | SDK / helper refresh |
| Expired / missing refresh | Terminal — merchant re-OAuth required |
| Revoked credentials / uninstall | Session missing or refresh 400 → terminal |
| Transient network / ambiguous mutation failure | **No** blind mutation replay |
| FlowOutbox / approval recovery | Existing permanent vs transient classification preserved; proxy hardening does not redispatch |

No scheduled refresh polling added.

---

## 6. Protected Customer Data limitations

| Layer | Status |
|---|---|
| Local implementation | Customer create/approve/tag flows implemented; GDPR webhooks present |
| Development store access | Customer **email field reads** denied (“app is not approved to use the email field”) |
| PCD approval | Partner Dashboard Level 2 (name/email/phone/address) still **owner/manual** for public app eligibility |
| Production merchant eligibility | Requires completed PCD review + privacy policy — unchanged |

**Do not bypass.** Fixtures identified by QA names + tags; planned emails were write-only on create.

---

## 7. Existing fixture read-back (no creates)

| ID | Suffix | Tags | Approved tag | Duplicates |
|---|---|---|---|---|
| T2 | `10189888454703` | `approvefy-qa:pending`, `status:pending` | **No** | 0 |
| T3 | `10189890551855` | `approvefy-qa:rejected`, `status:pending` | **No** | 0 |
| T4 | `10189890584623` | `approvefy-qa:approved`, `status:approved`, `status:pending` | **Yes** (`status:approved`) | 0 |

FlowOutbox: **0**. Real non-QA customers unchanged.

---

## 8. Owner-controlled OTP email requirements

New Customer Accounts OTP needs a real mailbox the owner controls.

**Prefer three distinct addresses** (one per fixture) to preserve identity isolation. Do **not** assume `+alias` works for the owner’s provider.

### Email mutation proposal (STOP — needs separate approval)

| Fixture | ID suffix | Proposed owner email | Mutation | Side effects | PCD | Cleanup |
|---|---|---|---|---|---|---|
| T2 | `…54703` | `(owner mailbox 1)` | `customerUpdate` setting `email` | Possible Shopify account notifications; uniqueness enforced | Email write under protected customer data | Revert email or delete QA customer after E2E (separate auth) |
| T3 | `…51855` | `(owner mailbox 2)` | same | same | same | same |
| T4 | `…84623` | `(owner mailbox 3)` | same | same | same | same |

**Not performed this phase.** No OTP bypass.

---

## 9. Guest checkout manual steps (owner)

Storefront: `https://test-kqnmlfaz.myshopify.com`  
Keep preview running. Incognito recommended. **No paid orders.**

| ID | Steps | Expected storefront UX | Expected Function | Evidence |
|---|---|---|---|---|
| T1 | Product → Add to cart → Checkout | Popup/redirect to registration (guest intercept) | Block if checkout interaction/completion reached | Screenshot of popup + URL |
| T5 | Navigate directly to `/checkout` while guest | Same intercept or Function block | Block | Screenshot |
| T6 | Product → Buy Now (guest) | Same | Block | Screenshot |

Distinguish **Approvefy popup** (storefront JS/Liquid) from **Shopify validation error** (Function). With `blockOnFailure=false`, soft behaviour applies only if Function fails to execute — returned errors still block.

---

## 10. Authenticated checkout manual steps (owner)

Requires OTP login after approved email mutation (separate auth).

| Scenario | Customer | Cart / Direct / Buy Now | Expected UX | Expected Function | Auth needed? |
|---|---|---|---|---|---|
| T2 pending | `…54703` | All three | Intercept / pending copy | Block (no `status:approved`) | OTP + email auth |
| T3 rejected | `…51855` | All three | Intercept | Block | OTP + email auth |
| T4 approved | `…84623` | All three | Allow through Approvefy guards | Allow | OTP + email auth |
| Theme Editor | any | Open theme editor preview | Guard excluded (`designMode`) | N/A / not storefront | No |
| Mobile | T2 + T4 | Cart checkout | Same as desktop expectations | Same | OTP |

Evidence: sanitized screenshots only; stop before payment.

---

## 11. Checkout policy preservation (read-only)

| Field | Live value |
|---|---|
| mode | `legacy_tag` |
| configRevision | **8** |
| enabled | true |
| requireAuthentication | true |
| blockOnFailure | **false** |
| Validation resources | **1** (`Approvefy Checkout Protection`, id suffix `172130351`) |
| Function | `Approvefy B2B Checkout Validation` (`01a24252-…`) |
| checkout_guard (app + merchant) | Both present · matching hash `fd12211228758da2` |

No sync / policy mutation performed.

---

## 12. Theme rebuild ENOENT diagnosis

| Hypothesis | Verdict |
|---|---|
| Missing source file | **No** — `extensions/registration-form/snippets/checkout-guard-early.liquid` exists (~14 KB) and is rendered from `app-embed.liquid` |
| Persistent packaging defect | **No** — subsequent `✅ Updated dev preview` succeeded; preview remains Ready |
| CLI staging bundle race (`chmod` on `.shopify/dev-bundle/...`) | **Most likely** — transient ENOENT during concurrent rebuild/HMR |

**Action:** No preview restart; no code change required for a confirmed local race. Monitor only if ENOENT becomes sticky.

---

## 13. Confirmed fixes & changed files

| File | Change |
|---|---|
| `app/lib/dev-offline-admin-graphql.server.ts` | **New** fail-closed policy + named op allowlist |
| `app/routes/api.dev.offline-admin-graphql.tsx` | Hardened to named ops only |
| `scripts/staging/lib/offline-admin-graphql.cjs` | Proxy uses named ops; rejects raw query on proxy |
| `scripts/staging/phase13j7b-fixture-and-policy-readonly.cjs` | **New** read-only verification |
| `tests/security/phase13j7b-offline-auth-security.test.mjs` | **New** security regressions |
| Docs | This report + lifecycle / fixtures / checklist / checkpoint / gap updates |

---

## 14. Regression results

| Check | Result |
|---|---|
| Full application suite | **795/795 PASS** at 13J.7B; later **817/817** after 13J.7E coordinator tests |
| Rust Checkout Function | **7/7 PASS** |
| Typecheck / lint / i18n / storefront check / build | **PASS** |
| Main JS / upload / CSS | 179934 / 5377 / 44157 (**Δ0**) |
| Liquid | **99509** / 102400 |
| Migrations | **32/32** |
| New dependencies | **0** |
| Preview PID 20832 | Still running |

---

## 15. Remaining production blockers

- Feature matrix **#5 / #15 / #18 / #30 PARTIAL**
- Partner PCD Level 2 approval for email reads in public distribution
- Owner OTP mailboxes + browser enforcement evidence
- Plus B2B live store
- Remote Storage / production Cron still gated
- Distributed refresh lock proposal only if multi-instance races appear
