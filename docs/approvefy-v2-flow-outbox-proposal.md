# Approvefy V2 — Phase 04B: Shopify Flow Durable Delivery Proposal

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Baseline:** 416/416 tests, zero lint errors/warnings  
> **Mode:** Audit + architecture only — **no migration applied, no implementation, no commit/push/deploy**  
> **Related:** `docs/approvefy-v2-shopify-flow-report.md`

---

## Executive verdict

Current Flow delivery is **correct for best-effort local/dev** and correctly avoids blocking storefront responses, but it is **not production-durable** on Vercel serverless:

1. Delivery depends on fire-and-forget in-process promises.
2. `ApprovalAuditLog` markers are not a claimable outbox (no payload, lease, `nextAttemptAt`, or drain worker).
3. Event IDs of the form `flow_<kind>_<registrationId>` can **suppress legitimate repeated transitions** of the same kind.
4. Shopify `flowTriggerReceive` has **no documented idempotency key** — app-level Event ID fields do **not** prevent duplicate workflow runs.

**Recommendation:** Approve a minimal additive `FlowOutbox` table + bounded drain worker (Vercel Cron + lease claim), modeled after the existing grant-outbox recovery pattern, before calling Flow production-ready.

---

## 1. Confirmed reliability gaps (file / line evidence)

### G1 — Fire-and-forget delivery is the only async mechanism

```395:433:app/lib/shopify-flow.server.ts
export function scheduleShopifyFlowDelivery(args: { ... }): void {
  void (async () => {
    if (args.awaitPriorSubmitted) {
      await deliverPriorSubmittedIfQueued({ ... });
    }
    await deliverShopifyFlowTrigger(args);
  })().catch((err) => { ... });
}
```

Also `scheduleDeferredSubmittedDelivery` at lines 488–497 (`void deliverPriorSubmittedIfQueued...`).

**Impact:** On Vercel/serverless, the request isolate may freeze/terminate after the HTTP response. Undelivered `flow.queued.*` markers remain with **no production worker** to drain them.

**Evidence of no Flow worker / cron:**

- `vercel.json` — no `crons` section (headers/build only).
- Grant recovery exists only as **dev-only** `POST /api/dev/recover-grants` (`app/routes/api.dev.recover-grants.tsx` lines 20–25: “NOT a production Vercel Cron endpoint”).
- No `waitUntil` / `@vercel/functions` usage in Flow paths.

### G2 — Business transition and event enqueue are not atomic

```2274:2295:app/models/approval.server.ts
const registration = await prisma.registration.create({ data: createData });
// ... then separately:
await emitRegistrationFlowEvent({ kind: "submitted", ... deliverInline: false ... });
```

Approve/deny emit **after** successful Shopify/DB work, outside the status-transition transaction.

**Impact:** Process crash between commit and enqueue → lifecycle succeeded, Flow never queued. Crash after queue marker but before `flowTriggerReceive` → marker orphaned (G1).

### G3 — Audit markers ≠ durable outbox

`ApprovalAuditLog` (`prisma/schema.prisma` ~188–206):

| Present | Missing for outbox |
|---|---|
| `shop`, `operationId`, `eventType`, unique `(shop, operationId, eventType)` | Claim/lease columns |
| Append-only outcomes | Mutable `status` / `attempts` / `nextAttemptAt` |
| Optional `metadata` JSON | Guaranteed minimal validated payload for rebuild |
| | Efficient “due work” index |

Failed deliveries write `flow.failed.*` / `flow.ambiguous.*` (`shopify-flow.server.ts` ~309–370) but **nothing polls them**.

### G4 — Event identity suppresses repeated legitimate transitions

```49:56:app/lib/shopify-flow-triggers.ts
return `flow_${kind}_${id}`;
// One logical event per registration × transition kind
```

Skip-if-delivered (`shopify-flow.server.ts` ~208–210, ~303–305):

```ts
if (await hasAuditEvent(shop, eventId, flowDeliveredEventType(input.kind))) {
  return { ok: true, ..., skipped: true };
}
```

**Business paths that can re-enter the same kind:**

| Scenario | Current behavior |
|---|---|
| pending → approved (first) | Emits approved |
| approved → denied (revoke) → logged-in re-apply resets `status: "pending"` (`api.register.tsx` update paths) → approve again | Second **approved** uses same `flow_approved_<id>` → **skipped** if first was delivered |
| pending → denied → re-apply pending → approve | First approved OK (approved never delivered before) |
| Re-apply after deny without new `saveRegistration` create | **No second submitted** today (updates skip emit); if later added, same ID would suppress |

`approveCustomer` still enforces `reg.status === "pending"` before approve (`approval.server.ts` ~1686–1689), so repeated approval is only valid after a return to pending — which the event ID does not model.

### G5 — Concurrent duplicate Shopify sends possible

Idempotency is “check delivered marker → send → write delivered”. Two concurrent deliverers can both pass the check before either writes `flow.delivered.*`, both calling `flowTriggerReceive`.

Unique audit `(shop, operationId, eventType)` only dedupes **markers**, not Shopify side effects.

### G6 — Ambiguous outcomes correctly stop retries (keep this)

Empty GraphQL body / parse / network throw → `ambiguous: true` (`sendFlowTriggerReceive` ~119–161); delivery stops and writes `flow.ambiguous.*` (~348–366).

**Do not auto-resend ambiguous** — Shopify may have accepted the trigger. Preserve in outbox design as terminal-ish status `ambiguous` (manual review / metric only).

### G7 — Offline session failure is permanent with no recovery path

Missing offline admin → `NO_OFFLINE_SESSION` + `flow.failed.*` (`~308–320`). When the merchant reinstalls / session returns, **no worker** requeues those events.

### G8 — Automatic ordering is process-local only

Auto path: `queue-only` submitted then `awaitPriorSubmitted` on approved (`api.register.tsx` + `deliverPriorSubmittedIfQueued` ~439–475). Ordering holds only while the same isolate runs both delivers. After crash, no durable “approved waits for submitted seq” scheduler exists.

### G9 — Shopify does not treat payload Event ID as idempotency

Official docs for `flowTriggerReceive` / trigger reference:

- Require `handle` + full payload (&lt; 50KB).
- Describe rate limits.
- **Do not** document an idempotency key or “dedupe by Event ID”.

Our `Event ID` field is only a **custom single_line_text_field** for merchants — not a Shopify dedupe contract. Each successful mutation can start workflows again.

**Preserved handles / payload keys remain compatible;** Event ID *format* can change if documented as app-generated opaque identity (still under 96 chars).

---

## 2. Current infrastructure suitability

| Asset | Suitable for Flow? | Notes |
|---|---|---|
| `ApprovalAuditLog` | Partial | Keep as audit trail; **not** claimable work queue |
| Grant outbox in `Registration.customData.grantOutbox` + `grant_sync_pending` | Pattern only | Works for **one** pending remote sync per registration; Flow needs many events / statuses / retry clocks |
| `claimApprovalOperationLease` / `approvalVersion` | Reuse pattern | Good lease semantics; don’t overload approval leases for Flow delivery |
| `b2b-grant-outbox-worker.server.ts` | Blueprint | Bounded batch, shop-scoped, lease skip — mirror for Flow |
| `api.dev.recover-grants` | Not prod | Shows auth pattern; Flow needs **production** Cron + secret |
| Vercel (`sin1`, React Router) | Yes | Add Cron route; keep batches small for serverless budgets |
| External queue (SQS/Redis) | Not required | Postgres outbox + Cron is enough; avoid new paid infra |

**Conclusion:** Prefer **new minimal `FlowOutbox` table** over stuffing Flow into `customData` or overloading `ApprovalAuditLog`.

---

## 3. Recommended event identity design

### Problem with current ID

`flow_<kind>_<registrationId>` = at most one successful delivery intent per kind per registration lifetime.

### Proposed identity

Allocate a monotonic **lifecycle sequence** per registration at the authoritative local transition, then:

```text
eventId = flow_<kind>_<registrationId>_s<lifecycleSeq>
```

Examples:

| Transition | seq | eventId |
|---|---:|---|
| create → pending (submitted) | 1 | `flow_submitted_<id>_s1` |
| pending → approved | 2 | `flow_approved_<id>_s2` |
| approved → denied | 3 | `flow_rejected_<id>_s3` |
| denied → pending (re-apply) → approved | 5 | `flow_approved_<id>_s5` |

**Rules:**

1. `lifecycleSeq` increments **only** with successful local status transitions that are allowed to emit Flow.
2. Retries **reuse** the same `eventId` / outbox row (never mint a new seq on retry).
3. Concurrent transitions: CAS on `(id, shop, expectedStatus)` + `lifecycleSeq = lifecycleSeq + 1` in one `UPDATE … RETURNING` so only one winner creates the outbox row.
4. Payload field `Event ID` continues to carry this string (opaque; merchants may log it).
5. Optional payload field later (not required for TOML change): keep handles/fields stable; only value format evolves.

### Transition matrix (preserve existing business rules)

| From → To | Emit | Notes |
|---|---|---|
| (new) → pending | submitted | Create only |
| pending → approved | approved | Manual / auto / bulk |
| pending → denied | rejected | Manual / bulk |
| approved → denied | rejected | Revocation |
| denied → pending | none today / optional submitted later | Re-apply update; if submitted added, new seq |
| unchanged / failed / rollback | none | |

Do **not** emit for validation errors, duplicates, or lease conflicts.

---

## 4. Exact proposed database schema

### Prisma model (proposed — not applied)

```prisma
/// Durable Shopify Flow trigger outbox. Payload must exclude secrets/PII beyond declared Flow fields.
model FlowOutbox {
  id              String    @id @default(cuid())
  shop            String
  registrationId  String
  eventId         String
  /// submitted | approved | rejected
  kind            String
  /// e.g. none_pending | pending_approved | approved_denied
  transitionKey   String
  lifecycleSeq    Int
  handle          String
  /// Minimal validated JSON matching Flow trigger fields only
  payload         Json
  /// queued | sending | delivered | failed | ambiguous | cancelled
  status          String    @default("queued")
  attempts        Int       @default(0)
  maxAttempts     Int       @default(8)
  nextAttemptAt   DateTime  @default(now())
  leaseOwner      String?
  leaseExpiresAt  DateTime?
  lastErrorCode   String?
  lastError       String?
  deliveredAt     DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@unique([shop, eventId], map: "FlowOutbox_shop_eventId_key")
  @@unique([shop, registrationId, lifecycleSeq, kind], map: "FlowOutbox_shop_reg_seq_kind_key")
  @@index([shop, status, nextAttemptAt], map: "FlowOutbox_shop_status_nextAttemptAt_idx")
  @@index([shop, leaseExpiresAt], map: "FlowOutbox_shop_leaseExpiresAt_idx")
  @@index([shop, registrationId, createdAt(sort: Desc)], map: "FlowOutbox_shop_registrationId_createdAt_desc_idx")
  @@index([status, nextAttemptAt], map: "FlowOutbox_status_nextAttemptAt_idx")
}
```

### Additive Registration field (proposed)

```prisma
// on Registration
flowLifecycleSeq  Int  @default(0)
```

### Proposed SQL migration (illustrative)

```sql
-- Additive only; no destructive changes.
ALTER TABLE "Registration"
  ADD COLUMN IF NOT EXISTS "flowLifecycleSeq" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "FlowOutbox" (
  "id" TEXT PRIMARY KEY,
  "shop" TEXT NOT NULL,
  "registrationId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "transitionKey" TEXT NOT NULL,
  "lifecycleSeq" INTEGER NOT NULL,
  "handle" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 8,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastError" TEXT,
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "FlowOutbox_shop_eventId_key"
  ON "FlowOutbox" ("shop", "eventId");
CREATE UNIQUE INDEX "FlowOutbox_shop_reg_seq_kind_key"
  ON "FlowOutbox" ("shop", "registrationId", "lifecycleSeq", "kind");
CREATE INDEX "FlowOutbox_shop_status_nextAttemptAt_idx"
  ON "FlowOutbox" ("shop", "status", "nextAttemptAt");
CREATE INDEX "FlowOutbox_shop_leaseExpiresAt_idx"
  ON "FlowOutbox" ("shop", "leaseExpiresAt");
CREATE INDEX "FlowOutbox_shop_registrationId_createdAt_desc_idx"
  ON "FlowOutbox" ("shop", "registrationId", "createdAt" DESC);
CREATE INDEX "FlowOutbox_status_nextAttemptAt_idx"
  ON "FlowOutbox" ("status", "nextAttemptAt");
```

Optional FK (tenant-safe):

```sql
-- Only if Registration (id, shop) unique already exists (it does):
ALTER TABLE "FlowOutbox"
  ADD CONSTRAINT "FlowOutbox_registration_shop_fkey"
  FOREIGN KEY ("registrationId", "shop")
  REFERENCES "Registration"("id", "shop")
  ON DELETE RESTRICT ON UPDATE CASCADE;
```

Prefer **RESTRICT** + explicit GDPR deletes (same pattern as `RegistrationFile`).

---

## 5. Migration and rollback proposal

| Topic | Proposal |
|---|---|
| Type | Strictly **additive** |
| Backward compatibility | Old code ignores new table/column; new code dual-writes outbox then delivers |
| Deploy order | 1) migrate staging → 2) deploy app that writes+drains outbox → 3) enable Cron → 4) stop relying on `void` schedule as sole path |
| Rollback | Disable Cron; redeploy prior app; table can remain unused; column default 0 is harmless |
| Existing merchants | Zero backfill required; historical transitions are not retroactively emitted |
| Historical queued audit markers | Optional one-time best-effort rebuild job (out of scope unless approved) |
| Storage growth | ~0.5–2 KB/row × ~2–4 Flow events/registration; 100k regs ≈ tens of MB |
| Connections | Drain uses short transactions; batch ≤ 25; no Shopify calls inside DB tx |
| Cost | One Cron/min × short function + GraphQL calls only for due rows |

**Do not apply this migration until explicitly approved.**

---

## 6. Worker architecture

### Write path (same DB transaction as local transition)

```text
BEGIN
  CAS update Registration status + flowLifecycleSeq = flowLifecycleSeq + 1
    WHERE id/shop/expectedStatus
  INSERT FlowOutbox (eventId, payload, status='queued', ...)
COMMIT
-- THEN (outside tx) try opportunistic deliver OR return and let Cron drain
```

Never call Shopify inside the open transaction.

### Consistency with external Shopify

| Layer | Guarantee |
|---|---|
| Local status + outbox row | Atomic |
| Shopify customer create/tags + Flow | **Not** atomic with local DB (pre-existing for approvals) |
| Flow vs Shopify acceptance | At-least-once attempt; ambiguous = stop |

### Drain worker (production-compatible)

Mirror `runPendingCheckoutGrantRecoveryBatch`:

1. **Trigger:** Vercel Cron `POST /api/internal/flow-outbox-drain` with timing-safe bearer (`CRON_SECRET` / `APPROVEFY_FLOW_DRAIN_TOKEN`).
2. Optional opportunistic bounded drain on authenticated admin customers load (cooldown, like auto-approval reconcile) — secondary, not sole path.
3. **Claim:**  
   `UPDATE FlowOutbox SET status='sending', leaseOwner=?, leaseExpiresAt=now()+30s, attempts=attempts+1`  
   `WHERE id IN (SELECT id FROM … WHERE status IN ('queued','retry') AND nextAttemptAt<=now() AND (leaseExpiresAt IS NULL OR leaseExpiresAt<now()) ORDER BY nextAttemptAt FOR UPDATE SKIP LOCKED LIMIT N)`.
4. **Deliver:** `flowTriggerReceive` with stored payload.
5. **Complete:**
   - success → `delivered` + `deliveredAt`
   - transient → `queued`/`retry`, exponential backoff `nextAttemptAt`, clear lease
   - permanent → `failed` (no further auto retry)
   - ambiguous → `ambiguous` (**no auto resend**)
6. **Crash recovery:** expired `leaseExpiresAt` returns row to claimable set if still `sending`.
7. **Ordering:** For auto-approve, either:
   - enqueue submitted (seq n) and approved (seq n+1) in order; worker for approved claims only if submitted for same registration is `delivered` **or** not present; or
   - single drain pass processes due rows ordered by `(registrationId, lifecycleSeq)`.
8. **Per-shop isolation:** always `WHERE shop = $shop` on admin-triggered drains; Cron may iterate shops with due work via index `(status, nextAttemptAt)` then group by shop with cap.
9. **Uninstall / GDPR:** extend `gdpr-compliance.server.ts` shop redact to `flowOutbox.deleteMany({ where: { shop } })` alongside `approvalAuditLog`. Uninstall webhook today only deletes sessions — shop redact remains the hard delete path (document explicitly).
10. **No new paid broker** unless volume later justifies it.

### Retry / duplicate policy

| Case | Policy |
|---|---|
| Transient (throttle, 5xx, network) | Retry with exp backoff: `min(15m, 2^attempts * 5s)` + jitter; maxAttempts 8 |
| Permanent (ACCESS_DENIED, invalid payload, uninstalled) | `failed`; no auto retry |
| Ambiguous | `ambiguous`; **never** auto-resend |
| Already `delivered` | Skip |
| Concurrent claim | `SKIP LOCKED` / lease |
| Exactly-once | **Not claimed** — document at-least-once to Shopify |

Keep writing `ApprovalAuditLog` markers for human audit **in addition to** outbox status transitions (optional but useful).

---

## 7. Retry and duplicate prevention (summary)

1. **Logical uniqueness:** `(shop, eventId)` and `(shop, registrationId, lifecycleSeq, kind)`.
2. **Transition uniqueness:** CAS status + seq prevents two concurrent approvals from both inserting.
3. **Delivery uniqueness (app-side):** lease claim before send; mark delivered before release.
4. **Shopify-side:** still at-least-once if ambiguous then manual replay; Event ID in payload ≠ Shopify dedupe.
5. **Bulk:** one outbox row per successful CAS transition (unchanged product semantics).

---

## 8. Performance and operating cost estimates

| Metric | Estimate |
|---|---|
| Storefront JS/CSS | **Δ 0** (server-only) |
| Storefront network | **Δ 0** |
| Extra DB writes | +1 outbox insert per emitting transition |
| Cron | 1 invocation/minute/region; no-op when empty (indexed) |
| Batch | 10–25 rows (align grant worker) |
| GraphQL | 1 `flowTriggerReceive` per attempt |
| Admin latency | Optional opportunistic drain capped (&lt;100–200ms budget) |
| Storage | Low tens of MB at 100k registrations |

---

## 9. Security considerations

- Payload: only declared Flow fields (no passwords, tokens, document URLs, raw customData, notes, email/phone).
- Logs: keep `sanitizeFlowLog`; store only truncated `lastError`.
- Drain endpoint: fail-closed auth; not publicly callable without secret.
- Tenant isolation on every query.
- GDPR shop redact deletes outbox rows.
- Offline session: do not log access tokens when resolving `unauthenticated.admin`.
- Do not trust customer-supplied shop for Admin GraphQL.

---

## 10. Required approval before implementation

Explicit owner approval needed for:

1. **Additive migration** (`FlowOutbox` + `Registration.flowLifecycleSeq`).
2. **Production Cron** (or equivalent scheduled drain) + secret env vars.
3. **Event ID format change** (payload values; handles/TOML fields unchanged).
4. Whether **re-apply → pending** should emit a new **submitted** event (product decision).
5. Retention TTL for `delivered` rows (e.g. 90 days purge job) if desired.

**No implementation in Phase 04B.**

---

## 11. Manual Shopify Flow verification checklist

Use `test-kqnmlfaz.myshopify.com` with `shopify app dev` (draft triggers). Avoid real marketing sends.

1. Flow → create workflow on **Registration submitted** → safe internal action → On.
2. Submit new registration → confirm Run history + Event ID `…_s1` (after outbox impl) / current ID today.
3. Approve → **Registration approved** workflow runs; for auto shops confirm submitted then approved order.
4. Reject another pending → **Registration rejected** runs.
5. (If product allows) revoke → re-apply → approve again → confirm a **new** approved Event ID appears **after** outbox identity fix (today it may be skipped — known gap G4).
6. Stop `app dev` mid-delivery only in staging to observe orphaned queue markers (documents G1).
7. Do **not** mark Flow COMPLETE without run-history screenshots/evidence.

---

## 12. Proposed verification plan (when implementation is authorized)

Preserve all **416** existing tests; add behavioral coverage for:

- Atomic transition + outbox insert
- Rollback → no outbox row
- Concurrent CAS → single outbox
- Repeated legitimate transitions → distinct eventIds
- Duplicate HTTP approve → one event
- Worker crash + lease expiry reclaim
- Backoff scheduling
- Ambiguous → no auto resend
- Permanent errors → failed
- Cross-shop isolation
- Auto-approve ordering via seq
- Bulk approve/reject → N rows
- Uninstall/GDPR outbox delete

Targets: zero storefront JS/CSS increase; zero new storefront network requests.

---

## 13. Recommendation

| Option | Verdict |
|---|---|
| Ship current fire-and-forget to production as-is | **No** — event loss under serverless |
| Reuse only `ApprovalAuditLog` as queue | **No** — missing claim/retry/payload |
| Embed in `customData` like grantOutbox | **Poor fit** — multi-event, multi-status |
| **Additive `FlowOutbox` + Cron drain + seq event IDs** | **Yes — recommended** |

Phase 04 Flow remains **PARTIAL** until durable delivery is implemented **and** live Flow runs are verified.
