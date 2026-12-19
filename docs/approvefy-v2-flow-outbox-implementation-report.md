# Approvefy V2 — Phase 04C: Durable FlowOutbox Implementation Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; **no commit / push / merge / deploy**)  
> **Scope approved:** Local FlowOutbox implementation, additive Prisma migration, isolated staging/shadow apply only, local worker + gated Cron prep  
> **Not approved / not done:** Production migration, production Cron activation, production secrets, live merchant data changes  
> **Status:** **LOCAL IMPLEMENTATION COMPLETE** — durable queue + worker verified in isolated staging. Shopify Flow remains **PARTIAL** until live Flow run history is verified.

---

## 1. Baseline verification

| Metric | Baseline (task brief) | Measured after Phase 04C |
|---|---:|---:|
| Isolated `npm test` | 416/416 | **426/426** |
| Lint | 0 errors / 0 warnings | **0 errors / 0 warnings** |
| Typecheck | — | **PASS** (`react-router typegen && tsc --noEmit`) |
| Storefront JS | 158,243 B | **158,243 B** (Δ0) |
| Storefront CSS | 43,720 B | **43,720 B** (Δ0) |
| `npm run check:storefront` | — | **PASS** |
| App build | — | **PASS** via `npx react-router build` (full `npm run build` blocked by Prisma query-engine **EPERM** while `shopify app dev` holds the DLL lock — regenerate when unlocked) |
| Branch | `feature/approvefy-v2` | Confirmed |
| Production DB / secrets / Cron | untouched | Confirmed |

New automated coverage is additive (Phase 04C suite + migration-count update). Existing tests were not weakened.

---

## 2. Exact schema and migration

**Migration:** `prisma/migrations/20261206163000_phase04c_flow_outbox/migration.sql`

### Registration

```sql
ALTER TABLE "Registration" ADD COLUMN "flowLifecycleSeq" INTEGER NOT NULL DEFAULT 0;
```

- Default `0` preserves historical rows without rewrite.
- Incremented only on authoritative Flow-emitting transitions.

### FlowOutbox

Additive table with:

| Field | Purpose |
|---|---|
| `id` | Primary key |
| `shop`, `registrationId` | Tenant isolation + composite FK → `Registration(id, shop)` **ON DELETE RESTRICT** |
| `eventId` | Unique per shop (`flow_<kind>_<regId>_s<seq>`) |
| `kind`, `transitionKey`, `lifecycleSeq`, `handle` | Transition identity + Flow handle |
| `payload` | Minimal validated JSONB |
| `status` | `queued` \| `sending` \| `delivered` \| `failed` \| `ambiguous` \| `cancelled` |
| `attempts`, `maxAttempts` | Retry budget (default max 5) |
| `nextAttemptAt` | Due scheduling |
| `leaseOwner`, `leaseExpiresAt` | Expiring claim |
| `claimGeneration` | Fencing token |
| `dispatchStarted` | Distinguishes claim-only crashes vs possible external accept |
| `lastErrorCode`, `lastError` | Sanitized classification |
| `deliveredAt`, `payloadScrubbed`, timestamps | Delivery + retention |

Indexes: unique `(shop, eventId)`, unique `(shop, registrationId, lifecycleSeq, kind)`, plus due-selection / lease / retention indexes (see migration SQL).

**Prisma:** `prisma/schema.prisma` mirrors the SQL (model `FlowOutbox` + `Registration.flowLifecycleSeq`).

---

## 3. Local backup verification

Pre-migration backup (off-repo):

`D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\flow-outbox-pre-20261206-160255`

| Artifact | Notes |
|---|---|
| `approvefy_v2_staging.dump` | SHA-256 in `SHA256SUMS.txt` |
| `approvefy_v2_shadow.dump` | SHA-256 in `SHA256SUMS.txt` |
| `migration-count.txt` | **27** (pre-migration) |
| `migrate-status-before.txt` | Staging up-to-date at 27 |

Safety gate: loopback `127.0.0.1:55433` only; databases `approvefy_v2_staging` / `approvefy_v2_shadow`; no credentials printed; no `migrate reset` / destructive `db push`.

---

## 4. Applied local migration details

| Target | Result |
|---|---|
| `approvefy_v2_staging` | Prisma migrate deploy → **28/28** migrations; `FlowOutbox` + `flowLifecycleSeq` present |
| `approvefy_v2_shadow` | Additive SQL applied directly (no `_prisma_migrations` table historically); `FlowOutbox` + indexes verified |
| Production | **Not touched** |

Fresh-bootstrap regression (Phase 03C suite updated): **28/28** + upgrade **27 → 28** preserves legacy registration rows (`flowLifecycleSeq` defaults to `0`).

---

## 5. Atomic lifecycle design

| Transition | Local durability |
|---|---|
| New registration submitted | `createRegistrationWithSubmittedFlowEvent` — Registration create + seq=1 + outbox insert in **one DB transaction** |
| Manual / automatic / bulk approve | After Shopify-side approval work completes and local status is approved, `enqueueFlowOutboxForCurrentStatus` CAS-increments seq + inserts outbox in one transaction |
| Manual / bulk reject | Same pattern for `rejected` |
| Valid re-application | `api.register.tsx` `enqueueReapplySubmitted` → new seq / new event ID |
| Duplicate form submit | No new authoritative transition → no new outbox row |

**Consistency boundary (documented, not falsely atomic):** Shopify Admin GraphQL (customer/company mutations, `flowTriggerReceive`) cannot join the PostgreSQL transaction. Local status + outbox are atomic; external Shopify acceptance is at-least-once with ambiguous handling when outcome is unknown.

Shopify API calls are **never** performed inside an open DB transaction.

Primary path removed fire-and-forget `emitRegistrationFlowEvent` from approve/reject/register; legacy helpers remain in `shopify-flow.server.ts` for compatibility / audit tooling only.

---

## 6. Worker architecture

Module: `app/lib/shopify-flow-outbox.server.ts`

1. Reclaim expired `sending` leases with `dispatchStarted=false` → `queued`.
2. Expired leases with `dispatchStarted=true` → **`ambiguous`** (no auto-resend).
3. Claim due rows with `FOR UPDATE SKIP LOCKED`, bounded batch (20), set lease + increment `claimGeneration` + `attempts`.
4. Group by registration; process groups with concurrency **2**; sort by `lifecycleSeq` so submitted precedes approved.
5. Mark `dispatchStarted` under fence **before** `flowTriggerReceive`.
6. Complete delivered / ambiguous / retry / permanent with claimGeneration fence checks.

Opportunistic drain: `scheduleFlowOutboxDrainBestEffort` (non-blocking) after storefront transitions; admin paths may await a small bounded `runFlowOutboxDrainBatch`.

Gated Cron route: `app/routes/api.internal.flow-outbox-drain.tsx` + `flow-outbox-cron-auth.server.ts`.

---

## 7. Event identity design

```
flow_<kind>_<registrationId>_s<lifecycleSeq>
```

- Seq increments only with CAS-protected authoritative transitions.
- Concurrent duplicates hit unique `(shop, eventId)` / `(shop, registrationId, lifecycleSeq, kind)` → no duplicate logical events.
- Retries reuse the same outbox row / event ID.
- Legitimate re-apply or later same-kind transition gets a new seq → new event ID.
- Legacy audit markers without `_s<seq>` remain readable; **no historical replay**.

---

## 8. Retry and ambiguous delivery policy

| Default | Value |
|---|---|
| Max attempts | 5 |
| Backoff | ~1m, 5m, 15m, 60m + bounded jitter |
| Batch size | 20 |
| Worker concurrency | 2 |
| Lease | 45s |

| Outcome | Action |
|---|---|
| Delivered | Terminal `delivered` |
| Safe transient (throttle / network) | Re-queue with backoff |
| Missing offline session | Bounded retries (`NO_OFFLINE_SESSION`), then failed — not endless |
| Permanent GraphQL / access errors | Terminal `failed` |
| Empty body / parse / network throw after dispatch started | Terminal **`ambiguous`** — never auto-resent |

**Not claimed:** exactly-once Shopify workflow execution. Payload `Event ID` is for merchant correlation only — Shopify does not dedupe on it.

---

## 9. Concurrency and crash-recovery results

Isolated staging tests (`phase04c-flow-outbox.test.mjs`) verified:

- Unique event constraints
- SKIP LOCKED claim + `claimGeneration` increment
- Crash before dispatch → reclaim to `queued`
- Crash after possible dispatch (`dispatchStarted=true` + expired lease) → `ambiguous` / `LEASE_EXPIRED_AFTER_DISPATCH`
- Cross-shop isolation
- GDPR-ordered outbox delete before registration delete
- Historical registrations readable after additive migration

Source contracts cover fencing, ordering (`waiting_for_submitted`), Cron fail-closed auth, and inactive production `vercel.json`.

---

## 10. Vercel plan and Cron compatibility

| Item | Decision |
|---|---|
| Production `vercel.json` | **Unchanged** — no Cron entry |
| Prepared example | `docs/approvefy-v2-flow-outbox-cron.example.json` (`* * * * *`) |
| Auth | `CRON_SECRET` or `APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN` (≥16) + `APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1` |
| Default | Fail-closed 404 when disabled |

**Plan notes (official Vercel docs):**

- **Pro / Enterprise:** Cron minimum interval **1 minute** → example schedule is compatible.
- **Hobby (legacy Cron Jobs):** at most **once per day**; a `* * * * *` expression **fails deploy**. If production were Hobby, safest compatible schedule is daily (`0 * * * *` is still too frequent) → expect **up to ~24h** delivery latency unless upgraded or using non-Cron opportunistic drains.
- Newer **Schedules** Hobby minimum is every **15 minutes** (jitter 15m) if/when migrated.

Production scheduling remains **disabled** until separate release approval. No production secret changes.

---

## 11. GDPR and retention handling

| Retention | Default |
|---|---:|
| Delivered | 30 days (scrub/delete via cleanup) |
| Failed | 90 days |
| Ambiguous | 90 days |
| Pending / leased | **Never** routine-deleted |

`runFlowOutboxRetentionCleanup` uses bounded batches; never touches `queued`/`sending`.

`gdpr-compliance.server.ts` deletes FlowOutbox for the shop **before** Registration deletion (FK RESTRICT). Payload retention must not reintroduce deleted customer PII — payloads are minimal Flow fields only; scrub path keeps non-sensitive fingerprint fields when implemented.

---

## 12. Changed files (Phase 04C core)

**Schema / migration**

- `prisma/schema.prisma`
- `prisma/migrations/20261206163000_phase04c_flow_outbox/migration.sql`

**Runtime**

- `app/lib/shopify-flow-outbox.server.ts` (new)
- `app/lib/shopify-flow-delivery.server.ts` (shared `flowTriggerReceive`)
- `app/lib/shopify-flow-triggers.ts` (seq event IDs)
- `app/lib/shopify-flow.server.ts` (legacy helpers retained)
- `app/lib/flow-outbox-cron-auth.server.ts`
- `app/routes/api.internal.flow-outbox-drain.tsx`
- `app/models/approval.server.ts` (durable enqueue wiring)
- `app/routes/api.register.tsx` (re-apply + auto-approve drain)
- `app/lib/gdpr-compliance.server.ts`
- `app/components/ShopifyFlowIntegrationSection.tsx` (accurate durable wording)
- `.env.example` (gated Cron placeholders)

**Docs / tests**

- `docs/approvefy-v2-flow-outbox-implementation-report.md` (this file)
- `docs/approvefy-v2-flow-outbox-cron.example.json`
- `docs/approvefy-v2-flow-outbox-proposal.md` (prior)
- `tests/security/phase04c-flow-outbox.test.mjs`
- `tests/security/phase04-shopify-flow-triggers.test.mjs` (updated contracts)
- `tests/security/phase03c-additive-db-and-persistence.test.mjs` (28 migrations)
- `docs/approvefy-v2-feature-gap-audit.md`
- `docs/approvefy-v2-checkpoint.md`

---

## 13. Before/after performance measurements

| Surface | Before | After |
|---|---:|---:|
| Storefront JS | 158,243 | 158,243 |
| Storefront CSS | 43,720 | 43,720 |
| Extra storefront network | 0 | 0 |
| Registration response path | Non-blocking schedule | Non-blocking outbox insert + best-effort drain (no await of Shopify Flow) |

**Rough cost assumptions (local estimate only):**

- ~0.5–2 KB JSON per queued event; 30–90 day retention → typically << 100 MB even at high volume for SMB merchants.
- Cron: 1 invoke/min × small DB batch + ≤2 concurrent GraphQL calls — within normal serverless budgets on Pro; avoid enabling on Hobby with 1-minute expressions.
- DB connections: short claim/update transactions; Shopify calls outside TX.

---

## 14. Full automated test results

```
node scripts/run-isolated.cjs -- npm test
# tests 426
# pass 426
# fail 0
```

Also: typecheck PASS; lint 0/0; storefront check PASS; react-router build PASS.

---

## 15. Local rollback rehearsal

| Scenario | Result |
|---|---|
| Stop worker / disable Cron gate | Queued events remain in `FlowOutbox`; no data loss |
| App rollback without dropping table | Additive columns/table remain; older app versions ignore them (defaults safe) |
| Restore staging dump | Backup dumps present with SHA-256; restore not executed against prod; rehearsal path is standard `pg_restore` to a throwaway local DB |
| Dropping `FlowOutbox` while undelivered | **Not a rollback strategy** — would lose durable queue |

---

## 16. Manual Shopify Flow verification checklist

On `test-kqnmlfaz.myshopify.com` with `shopify app dev` running:

1. Confirm draft Flow triggers appear for the three Approvefy handles.
2. Create test workflows (submitted → log; approved → tag/log; rejected → log).
3. Enable workflows.
4. Submit a test registration → confirm submitted run in Flow history **and** outbox `delivered` (or queued then drained).
5. Approve → confirm approved run; verify submitted preceded approved for auto-approve.
6. Reject another row → confirm rejected run.
7. Re-apply after denial → new submitted event ID (`_sN`).
8. Do **not** treat GraphQL acceptance alone as proof a merchant workflow ran — check Flow run history.

---

## 17. Remaining limitations

- Live Flow run history **not verified** in this phase.
- Flow **actions** (inbound approve/reject) not built.
- Complex approve paths enqueue after Shopify work (local outbox atomic with status CAS; not cross-system XA).
- Ambiguous events require human/ops review — no merchant resend UI in this phase.
- Prisma Client regenerate may need a brief stop of `shopify app dev` on Windows (EPERM).
- Production Cron still inactive; Hobby plans cannot use 1-minute cron expressions.

---

## 18. Production migration and release approval checklist

**Do not execute without explicit owner approval.**

1. ☐ Fresh production DB + Storage backups verified  
2. ☐ Additive migrate deploy of `20261206163000_phase04c_flow_outbox` only  
3. ☐ Deploy application build that understands FlowOutbox (compatible with additive schema)  
4. ☐ Cut over producers to durable enqueue (already in this branch) — avoid dual fire-and-forget emission  
5. ☐ Verify queue depth / delivered / failed / ambiguous metrics on a canary shop  
6. ☐ Confirm hosting plan supports chosen Cron interval (Pro → 1m; Hobby → daily or upgrade)  
7. ☐ Enable `APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1` + set `CRON_SECRET` (separate secret change approval)  
8. ☐ Merge Cron example into `vercel.json` / Schedules (separate scheduling approval)  
9. ☐ Manual Flow checklist on production-like Plus/dev store  
10. ☐ Rollback plan: disable Cron gate first; keep table; do not drop undelivered rows  

**Release ordering (required):**

1. Additive production migration  
2. Deploy compatible application  
3. Enable durable producer + worker with controlled cutover  
4. Verify delivery + queue health  
5. Enable production scheduling  

---

## Verdict

Phase 04C delivered a durable local FlowOutbox with additive staging/shadow migration, transition-specific event IDs, SKIP LOCKED worker, gated Cron prep, GDPR/retention hooks, and **426/426** isolated tests.  

**Shopify Flow feature #15 remains PARTIAL** until live Flow execution evidence exists and production release steps are separately approved.
