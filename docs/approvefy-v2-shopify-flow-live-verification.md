# Approvefy V2 — Shopify Flow Live Verification Procedure

> **Date:** 2026-12-06 (Phase 13J refresh)  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
> **Status:** Procedure ready — **live workflow run-history evidence not yet collected**  
> **Phase 13J.3 note:** Preview **RUNNING** and Admin auth **HTTP 200**. Use Log-only Flow actions. Do not treat trigger visibility as run-history. Full controlled checklist: `docs/approvefy-v2-controlled-live-verification-report.md` §6.  
> **Feature #15 remains PARTIAL** until merchant Flow run history confirms execution  
> **Owner checklist:** `docs/approvefy-v2-owner-live-verification-checklist.md` §A  
> **Integration report:** `docs/approvefy-v2-shopify-integration-verification-report.md`

---

## Official docs reviewed

- Create Flow triggers: https://shopify.dev/docs/apps/build/flow/triggers/create  
- Trigger reference: https://shopify.dev/docs/apps/build/flow/triggers/reference  
- Flow development: https://shopify.dev/docs/apps/build/flow/development  
- `flowTriggerReceive` (Admin GraphQL **2026-10**): https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/flowTriggerReceive  

Compatibility notes:

- App Admin API / Function surface is **2026-10**.
- Draft Flow trigger extensions appear on the development store while `shopify app dev` is running (draft badge). Deploy is **not** required for draft testing and was **not** performed.
- Payload must include every TOML field; size &lt; 50 KB.
- `customer_reference` → payload key `customer_id` (numeric legacy id).
- Empty `userErrors` means Shopify **accepted** the trigger request — **not** that a merchant workflow ran.

---

## Existing Approvefy Flow lifecycle (code)

1. Registration / approval / rejection transition succeeds  
2. Durable `FlowOutbox` row inserted (tenant-scoped, transition event id)  
3. Authenticated drain worker claims with SKIP LOCKED + fencing  
4. Offline shop session → Admin GraphQL `flowTriggerReceive(handle, payload)`  
5. Merchant Flow workflow (if enabled) executes — **merchant-side evidence only**

### Trigger extensions (draft via app dev)

| Handle | Customer reference | When |
|---|---|---|
| `approvefy-registration-submitted` | No | After successful registration persist |
| `approvefy-registration-approved` | Yes (`customer_id`) | After authoritative approved transition |
| `approvefy-registration-rejected` | No fabricated customer | After authoritative rejected transition |

Worker auth: `api.internal.flow-outbox-drain` via CRON/drain token; local `APPROVEFY_DEV_ENV=local` gate. **Production Cron must stay inactive.**

---

## Distinguishing three evidence levels

| Level | Meaning | How to prove |
|---|---|---|
| **1. Local persistence** | `FlowOutbox` row queued / delivered status in staging PG | SQL / Prisma on `approvefy_v2_staging` |
| **2. Trigger accepted** | `flowTriggerReceive` returned empty `userErrors` | Drain report / Admin GraphQL response |
| **3. Workflow executed** | Merchant Flow **run history** shows a completed run | Shopify Admin → Flow → workflow → run history |

Only **level 3** upgrades feature #15 toward COMPLETE.

---

## Preview availability

Phase 13J.1: isolated preview is **RUNNING** (`✅ Ready` + Updated on `test-kqnmlfaz`). Do **not** start a duplicate. If it exits, restart via `node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com` only.

With app dev running, draft Approvefy Flow triggers should appear in Flow editor on this store (draft badge). Custom-app Flow tasks require Plus / Plus-plan development stores per Shopify Flow docs — do not treat non-Plus eligibility as proven.

---

## Manual verification checklist (owner)

Use **synthetic** customers/emails only. Suppress marketing. No production Cron.

### A. Draft triggers visible

1. ☐ Open Shopify Admin → Flow → Create workflow  
2. ☐ Search Approvefy triggers; confirm all three with **draft** badge while preview runs  
3. ☐ If missing: confirm app embed/preview store match and app dev still running  

### B. Submitted workflow (level 3)

1. ☐ Create workflow: **Registration submitted** → safe internal action (e.g. Log output / Send internal email to you)  
2. ☐ Turn workflow **On**  
3. ☐ Submit a synthetic registration on the storefront form  
4. ☐ Confirm staging/local: `FlowOutbox` row for `submitted` (level 1)  
5. ☐ Optionally drain via authenticated local worker (level 2)  
6. ☐ Open Flow run history → confirm a **run** for this workflow (level 3)  

### C. Approved workflow (level 3)

1. ☐ Workflow: **Registration approved** → safe test action (customer reference available)  
2. ☐ Approve the synthetic registration in Approvefy admin  
3. ☐ Confirm outbox + drain acceptance + **run history**  

### D. Rejected workflow (level 3)

1. ☐ Workflow: **Registration rejected** → safe test action  
2. ☐ Reject a synthetic registration  
3. ☐ Confirm outbox + drain + **run history**  

### E. Ordering / identity

1. ☐ Submit then approve quickly → submitted event precedes approved; distinct event ids (`flow_<kind>_<id>_s<seq>`)  
2. ☐ Re-approve / bulk paths do not invent duplicate delivered event ids for the same transition  

### F. Cleanup

1. ☐ Delete synthetic registrations / customers used for the test  
2. ☐ Disable or delete temporary Flow workflows if desired  

---

## Local drain (optional, level 2 only)

Use the existing authenticated drain endpoint with local env gates only. Never enable production Cron.

Document any token usage privately — do not commit secrets.

Drain responses explicitly note: trigger acceptance ≠ workflow run history.

---

## Blockers for marking #15 COMPLETE

- Owner has not yet recorded Flow **run history** screenshots / IDs for all three workflows.  
- No deploy of Flow extensions to production app (not required for draft testing).  
- Incoming Flow **actions** are out of scope for Phase 13A.

---

## Related reports

- `docs/approvefy-v2-shopify-integration-verification-report.md`  
- `docs/approvefy-v2-owner-live-verification-checklist.md`  
- `docs/approvefy-v2-shopify-flow-report.md`  
- `docs/approvefy-v2-flow-outbox-implementation-report.md`  
- `docs/approvefy-v2-phase13a-spam-protection-report.md`
