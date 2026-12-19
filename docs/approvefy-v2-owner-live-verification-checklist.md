# Approvefy V2 — Owner Live Verification Checklist

> **Store:** `test-kqnmlfaz.myshopify.com` only  
> **Branch:** `feature/approvefy-v2`  
> **Date:** 2026-12-07 (Phase 13J.7C)  
> **Rule:** Leave browser interaction to the owner. No computer-use automation.  
> **Rule:** Live mutations (customers, companies, metafields, Flow activation, workflows) require **explicit owner authorization** before each mutating section.

### Prerequisites (non-mutating)

| Step | Path | Expected | Evidence | Changes store? | Auth needed? |
|---|---|---|---|---|---|
| P0 Partner CLI login | Device-code URL if prompted | CLI `✔ Logged in` | Terminal | No | **Yes** (done in 13J.1) |
| P1 Isolated preview running | Do not start a duplicate | `✅ Ready, watching for changes` | Terminal | No | — |
| P2 Open Preview URL (OAuth) | `https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3b1b08393f68636970989c5e8?dev-console=show` | Embedded admin loads; scopes accepted | Screenshot | Maybe install | **Done** (13J.1 + 13J.7A re-auth) |
| P3 Confirm Admin GraphQL | Prefer SDK proxy / refresh-aware helper (not raw expired AT alone) | HTTP 200; shop `test-kqnmlfaz` | Probe JSON | No | **PASS 13J.7A** |
| P4 Confirm staging DB | Local only `approvefy_v2_staging` | App uses staging | Env / logs | No | No |

**Phase 13J.7C:** Checkout guard hash discrepancy = **hashing-method difference** (not drift). Diagnostic route behavioral security **10/10**. Fixtures T2/T3/T4 read-back **PASS**. Policy `legacy_tag` / rev **8** / `requireAuthentication=true` / `blockOnFailure=false` preserved. Reports: `docs/approvefy-v2-final-auth-integrity-report.md`, `docs/approvefy-v2-distributed-token-refresh-proposal.md`.

**Do this next (no agent mutations):**
1. Guest T1 / T5 / T6 + Theme Editor + mobile on `https://test-kqnmlfaz.myshopify.com` (incognito; stop before payment). Record storefront vs Function evidence separately.
2. Supply three owner-controlled emails and **separately authorize** `customerUpdate` for T2 `…54703`, T3 `…51855`, T4 `…84623` (mutations prepared, not executed).
3. OTP login; cart / direct checkout / Buy Now — expect T2/T3 block, T4 allow.
4. Keep the healthy isolated preview running (do not start a duplicate). Do **not** change `blockOnFailure` or rewrite `checkout_guard`.
5. Phase **13J.8** Flow live verification only after separate authorization (checklist §A).

---

## A. Shopify Flow

| # | Navigation / action | Required config | Expected result | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|---|
| A1 | Admin → **Flow** → Create workflow | Preview running | Three Approvefy triggers visible (draft badge) | Screenshot of trigger picker | No | No |
| A2 | Inspect each trigger’s fields | — | Submitted/Approved/Rejected fields match TOML (Approved has customer) | Field list screenshot | No | No |
| A3 | Create workflow: **Registration submitted** → harmless Log / internal note | No marketing email | Workflow saves | Workflow ID | Yes (workflow draft) | **Yes** to create |
| A4 | Activate submitted workflow | Owner approval | Status On | Screenshot | Yes | **Yes** |
| A5 | Submit **synthetic** registration | Test email only | FlowOutbox `submitted` + Flow **run history** entry | Outbox row + run history | Yes (registration + run) | **Yes** |
| A6 | Create/activate **Registration approved** workflow | Harmless action | Ready | Screenshot | Yes | **Yes** |
| A7 | Approve synthetic registration in Approvefy | — | Outbox `approved` + run history; submitted event precedes approved | Event IDs + timestamps | Yes | **Yes** |
| A8 | Separate reject scenario | Rejected workflow On | Outbox `rejected` + run history | Screenshots | Yes | **Yes** |
| A9 | Compare Event IDs | — | Match `flow_<kind>_<id>_s<seq>` | Side-by-side note | No | No |
| A10 | Cleanup | Disable/delete test workflows; remove synthetic customers | Clean store | Confirmation | Yes | **Yes** |

**#15 stays PARTIAL until A5–A8 run-history evidence exists.**

---

## B. Shopify Plus B2B

| # | Action | Required config | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|---|
| B1 | Settings → plan / B2B capability | Preview + valid session | Confirm Plus or B2B-capable dev | Plan name screenshot | No | No |
| B2 | Probe Companies (Admin or app capability panel) | `write_companies` | Companies accessible **or** clear access-denied | Screenshot / error | No (read) | No |
| B3 | Configure synthetic B2B company form | Template / fields | Form published | Form ID | Yes (config) | **Yes** |
| B4 | Submit synthetic company registration | After explicit approval | Pending registration | Registration ID | Yes | **Yes** |
| B5 | Approve | Plus B2B path | Company + location + contact + role | Admin Company page | Yes | **Yes** |
| B6 | Verify metafields / status / tags | — | Consistent with approval | Customer + company screens | No | No |
| B7 | Retry / duplicate protection | Re-approve or duplicate externalId | No second company | Company count | Maybe | **Yes** |
| B8 | Cleanup synthetic company/customer | — | Removed | Confirmation | Yes | **Yes** |

**#18 stays PARTIAL until B5 evidence on a supported store.** If store is not Plus/B2B-capable, record blocker and stop — do not force mutations.

---

## C. Customer metafield mapping

| # | Action | Required config | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|---|
| C1 | Create **synthetic** customer metafield definitions | Dedicated test namespace (not production defs) | Definitions exist | Admin metafields | Yes | **Yes** |
| C2 | Map fields in Form Builder Advanced | Compatible types | Mapping saves | Screenshot | Yes (form JSON) | **Yes** |
| C3 | Submit + approve synthetic registration | Mapping enabled | `metafieldsSet` + durable sync status | App status | Yes | **Yes** |
| C4 | **Read back** customer metafields in Admin | — | Values match (not mutation acceptance alone) | Admin customer metafields | No | No |
| C5 | Retest `only_if_empty` vs `overwrite` | Two policies | Preserve vs replace | Before/after values | Yes | **Yes** |
| C6 | Hidden conditional field | Field hidden | Mapping skipped (`CONDITIONAL_HIDDEN`) | Sync status | Yes | **Yes** |
| C7 | Cleanup synthetic defs/customers | — | Removed | Confirmation | Yes | **Yes** |

---

## D. Checkout guard

| # | Scenario | Config | Expected (per merchant policy) | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|---|
| D1 | Approved logged-in customer (T4 after OTP) | Guard on | Checkout allowed | Attempt cart→checkout (no paid order) | Cart only | Email+OTP |
| D2 | Unapproved logged-in (T2 pending after OTP) | Guard on | Blocked / redirected per policy | Screenshot | Cart only | Email+OTP |
| D3 | Pending registration (T2) | — | Treated as unapproved | Screenshot | No | Email+OTP |
| D4 | Rejected registration (T3) | — | Blocked per policy | Screenshot | No | Email+OTP |
| D5 | Guest checkout (T1/T5/T6) | Guard on | Matches Settings policy | Screenshot | Cart only | Careful |
| D6 | Guard disabled | Off | No Approvefy block | Screenshot | Config | **Yes** to toggle |
| D7 | Missing approval config | — | Fail-safe documented behavior | Note | No | No |
| D8 | Unsupported validation | No Function / missing scopes | UI reports missing permission; storefront redirect ≠ Function | Screenshot | No | No |
| D9 | Theme Editor exclusion | designMode | No Approvefy intercept in editor | Screenshot | No | No |
| D10 | Mobile storefront | Guard on | Same policy as desktop | Mobile screenshots | Cart only | Careful |

**Do not create paid orders.** Distinguish **storefront interception** (popup/redirect) from **Shopify Function** validation errors. Full evidence matrix: `docs/approvefy-v2-final-auth-integrity-report.md` §7.

---

## E. Customer accounts

| # | Action | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|
| E1 | Detect account type in Approvefy Settings | New or Classic shown | Screenshot | No | No |
| E2 | New accounts: registration without password | Succeeds / OTP handoff | Screenshot | Yes (synthetic) | **Yes** |
| E3 | Classic: password field behavior if Classic | Matches supported path | Screenshot | Yes | **Yes** |
| E4 | Login redirect / return_to | Safe return | URL | No | No |

---

## F. Liquid snapshot read-back

| # | Action | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|
| F1 | Open registration page with Liquid-first | Fields paint without waiting on JS config | View-source / network | No | No |
| F2 | Read app-owned metafield snapshot | Revision / schemaVersion present | Admin metafield or app logs | No | No |
| F3 | Confirm no private rules/credentials in snapshot | No SMTP / auto-approval secrets | JSON inspection | No | No |
| F4 | Publish new snapshot | Only after owner approval | Publish result | Yes | **Yes** |

---

## G. Storefront first-paint & network

| # | Action | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|
| G1 | Hard reload registration page | Liquid fields visible early | Filmstrip / DevTools | No | No |
| G2 | Network: main JS + lazy upload | Upload chunk only when file field used | DevTools waterfall | No | No |
| G3 | Network origins | Only declared hosts (+ same-origin proxy) | DevTools | No | No |
| G4 | Optional Lighthouse | Record scores if run | Report file | No | No |

**#30 stays PARTIAL without owner first-paint / CWV evidence.**

---

## H. Accessibility & localization

| # | Action | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|
| H1 | Keyboard through form | Focus visible; no traps | Notes | No | No |
| H2 | 200% zoom | Usable layout | Screenshot | No | No |
| H3 | Switch storefront locale (8 packs) | Correct strings; admin language independent | Screenshot | No | No |
| H4 | Screen reader spot-check | Labels announced | Notes | No | No |

---

## I. Local direct upload

| # | Action | Expected | Evidence | Changes state? | Auth? |
|---|---|---|---|---|---|
| I1 | Confirm `APPROVEFY_DIRECT_UPLOAD` local only | Flag on in isolated env only | Env note | No | No |
| I2 | Upload synthetic file via form | Intent authorize → PUT → claim | Network + registration | Yes | **Yes** |
| I3 | Confirm private Storage (local dir) | Object not public URL | Path / ACL note | Yes | No |
| I4 | Confirm production flag remains off | Prod not activated | Config | No | No |

Remote Supabase 25 MB remains a **production blocker** — not cleared by local upload.

---

## Evidence log (owner fill-in)

| Section | Date | Pass/Fail/Blocked | Notes / links |
|---|---|---|---|
| A Flow | | | |
| B Plus B2B | | | |
| C Metafields | | | |
| D Checkout | | | |
| E Accounts | | | |
| F Snapshot | | | |
| G First-paint | | | |
| H A11y/i18n | | | |
| I Direct upload | | | |
