# Approvefy V2 — Phase 04 Shopify Flow Integration Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **PARTIAL** — local triggers, delivery service, lifecycle wiring, Settings UI, and automated tests implemented. **Live Shopify Flow workflow execution on `test-kqnmlfaz.myshopify.com` is NOT verified** (manual merchant Flow setup required; no Computer Use).  
> **No commit / push / deploy / production migration.**

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Git branch | `feature/approvefy-v2` |
| Uncommitted work | Preserved (dirty tree retained) |
| Prior suite | 400/400 |
| After this phase | **416/416** (`+16` Flow tests) |
| Lint | 0 errors / 0 warnings |
| Typecheck (isolated) | PASS |
| Storefront build | PASS — JS **158,243** B / CSS **43,720** B (**Δ 0 / 0**) |
| App build (isolated) | PASS |
| Shopify CLI | **5.2.0** |
| Admin API | **2026-10** (`flowTriggerReceive`) |
| Preview store | `test-kqnmlfaz.myshopify.com` (isolated staging-dev) |

---

## 2. Lifecycle architecture audit

| Path | Authoritative transition | Flow emit |
|---|---|---|
| Storefront `api.register` → `saveRegistration` (create) | New row `status=pending` | **submitted** |
| Logged-in re-apply / orphan merge (update existing) | Status reset; not a new registration id | **No new submitted** (stable event id per registration) |
| Invalid / duplicate / failed save | No successful create | **None** |
| Manual / detail / bulk `approveCustomer` | Successful approve after pending | **approved** |
| Auto-approve (`actorType: auto_approval`) | Successful approve | **submitted → approved** (ordered) |
| Auto-approve failure with deferred submitted | Pending remains or early return | **submitted** only (deferred schedule) |
| Auto-approve reconcile-after-error | DB marked approved without normal return | **approved** (+ prior submitted) |
| `denyCustomer` → `executeRejectionOrRevocation` | Transition to `denied` when previous ≠ denied | **rejected** |
| Already revoked / unchanged denied | No-op success | **None** |
| Transaction / validation failures | Throw / no status change | **None** |

Shared services only: `saveRegistration`, `approveCustomer`, `denyCustomer` (+ auto-approve reconcile emit in `api.register`). No per-route duplicate emitters for bulk (bulk loops shared services with `flowApprovalMethod: "bulk"`).

---

## 3. Official documentation reviewed

| Topic | URL |
|---|---|
| Flow overview | https://shopify.dev/docs/apps/build/flow |
| Flow development | https://shopify.dev/docs/apps/build/flow/development |
| Create triggers | https://shopify.dev/docs/apps/build/flow/triggers/create |
| Trigger reference | https://shopify.dev/docs/apps/build/flow/triggers/reference |
| Lifecycle events | https://shopify.dev/docs/apps/build/flow/track-lifecycle-events |
| `flowTriggerReceive` (2026-10) | https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/flowTriggerReceive |

Verified constraints:

- Payload **&lt; 50,000 bytes** (keys included).
- `customer_reference` → payload key **`customer_id`** (numeric).
- Custom apps: Flow tasks available on **Plus** and **dev stores on Plus plan**.
- Draft extensions via `shopify app dev` on the linked development store.
- `read_customers` required when using customer reference (already in OAuth scopes).

---

## 4. Trigger names and stable handles

| Merchant name | Handle (public contract) | Extension dir |
|---|---|---|
| Registration submitted | `approvefy-registration-submitted` | `extensions/approvefy-registration-submitted/` |
| Registration approved | `approvefy-registration-approved` | `extensions/approvefy-registration-approved/` |
| Registration rejected | `approvefy-registration-rejected` | `extensions/approvefy-registration-rejected/` |

---

## 5. Trigger payload schemas

### Registration submitted

| Field | Type | Notes |
|---|---|---|
| Registration ID | single_line_text_field | App registration id |
| Form ID | single_line_text_field | FormConfig id or `unknown` |
| Form name | single_line_text_field | |
| Form type | single_line_text_field | e.g. wholesale / company |
| Registration status | single_line_text_field | `pending` |
| Approval method | single_line_text_field | `storefront_registration` |
| Event ID | single_line_text_field | `flow_submitted_<registrationId>` |
| Event timestamp | single_line_text_field | ISO-8601 |

No `customer_reference` (customer may not exist yet).

### Registration approved

Same text fields as above, plus:

| Field | Type | Notes |
|---|---|---|
| Previous status | single_line_text_field | typically `pending` |
| Approval method | single_line_text_field | `manual` \| `automatic` \| `bulk` |
| customer_id | customer_reference | Required real Shopify numeric customer id |

### Registration rejected

Text fields including Previous status / Approval method (`manual` \| `bulk`).  
**No** `customer_reference` — pending applications may lack a Shopify customer; IDs are never fabricated.

**Excluded from all payloads:** passwords, tokens, document URLs, uploads, raw customData, approval notes, email/phone PII.

---

## 6. Event emission locations

| Event | Code location |
|---|---|
| submitted | `app/models/approval.server.ts` → `saveRegistration` |
| approved | `app/models/approval.server.ts` → `approveCustomer` success returns; reconcile path in `app/routes/api.register.tsx` |
| rejected | `app/models/approval.server.ts` → `denyCustomer` after successful transition |

Delivery helpers: `app/lib/shopify-flow.server.ts`, contracts: `app/lib/shopify-flow-triggers.ts`.

**Automatic approval ordering:** save uses `flowEmitMode: "queue-only"`; approve uses `awaitPriorSubmitted: true` so background delivery runs **submitted then approved**. If auto-approve fails, `scheduleDeferredSubmittedDelivery` delivers submitted alone.

---

## 7. Delivery architecture

1. Build payload (`buildFlowTriggerPayload`).
2. Append idempotent `ApprovalAuditLog` marker `flow.queued.<handle>` with `operationId = eventId`.
3. Deliver via Admin GraphQL `flowTriggerReceive(handle, payload)` using:
   - authenticated `admin` when available, else
   - `unauthenticated.admin(shop)` offline session (never customer-supplied shop trust beyond authenticated tenant context on server paths).
4. Markers: `flow.delivered.*` | `flow.failed.*` | `flow.ambiguous.*`.
5. Storefront / auto paths: **non-blocking** (`deliverInline: false`). Admin approve/deny: inline best-effort with bounded retries.
6. Failures **never** throw to registration/approval/rejection callers.

---

## 8. Duplicate prevention and retry policy

| Concern | Policy |
|---|---|
| Logical idempotency | `eventId = flow_<kind>_<registrationId>`; delivered marker skips re-send |
| Concurrent approve | Unique audit `(shop, operationId, eventType)` + lease engine on revoke |
| Bulk | One event per successful registration transition |
| Retries | Max 2 inline retries for transient errors only |
| Permanent errors | No indefinite retry (`ACCESS_DENIED`, missing offline session, invalid payload, etc.) |
| Ambiguous (empty/lost response) | `flow.ambiguous.*`; **stop retries** (Shopify may have accepted) |
| Exactly-once | **Not claimed** — Shopify Flow is at-least-once; ambiguous outcomes may cause rare duplicate workflow runs |
| Serverless note | Queue markers are durable in `ApprovalAuditLog`; background `void` delivery is best-effort without a worker poller |

### Proposed durable outbox (requires approval — **not implemented**)

```
FlowOutbox(
  id, shop, registrationId, kind, handle, eventId,
  payloadJson, status(queued|sending|delivered|failed|ambiguous),
  attempts, nextAttemptAt, lastError, createdAt, updatedAt
)
UNIQUE(shop, eventId)
```

Plus a bounded cron/worker to drain `queued` / retryable `failed`.  
**Do not silently rely on in-memory timers alone for production multi-instance.** Current phase reuses `ApprovalAuditLog` intentionally to avoid an unapproved migration.

---

## 9. Scopes and plan restrictions

| Requirement | Status |
|---|---|
| `read_customers` | Present in app OAuth scopes |
| Shopify Flow installed by merchant | Merchant-side |
| Plus / Plus-plan dev store for custom app Flow tasks | Documented Shopify restriction |
| Draft triggers with `shopify app dev` | Supported on linked preview store |

No new scopes added this phase. Production scope changes remain subject to prior P0 approval checklist.

---

## 10. Merchant UI changes

- Settings → **Approval**: read-only **Shopify Flow integration** card (`ShopifyFlowIntegrationSection`).
- Lists triggers, example workflows, setup steps, docs links.
- Explicitly does **not** claim workflows are active.
- No merchant toggle (would be incomplete without persistence/semantics).

---

## 11. Security analysis

- No storefront network calls for Flow.
- No credentials or raw payloads in logs (`sanitizeFlowLog`).
- Shop context from authenticated admin / offline session for the tenant — not from unauthenticated customer-supplied identity for Admin GraphQL.
- Minimized PCD: no email/phone/name in Flow payloads.
- Rejected trigger omits customer_reference when customer may be absent.
- Flow failure cannot roll back successful business transitions.

---

## 12. Changed / added files (high level)

**Added**

- `extensions/approvefy-registration-submitted/shopify.extension.toml`
- `extensions/approvefy-registration-approved/shopify.extension.toml`
- `extensions/approvefy-registration-rejected/shopify.extension.toml`
- `app/lib/shopify-flow-triggers.ts`
- `app/lib/shopify-flow.server.ts`
- `app/components/ShopifyFlowIntegrationSection.tsx`
- `tests/security/phase04-shopify-flow-triggers.test.mjs`
- `docs/approvefy-v2-shopify-flow-report.md`

**Updated**

- `app/models/approval.server.ts`
- `app/routes/api.register.tsx`
- `app/routes/app.customers._index.tsx`
- `app/routes/app.settings.tsx`
- `docs/approvefy-v2-feature-gap-audit.md`
- `docs/approvefy-v2-checkpoint.md`

---

## 13. Database requirements

| Item | Decision |
|---|---|
| New migration | **Not applied** — requires explicit approval |
| Current durability | `ApprovalAuditLog` queue/delivered/failed/ambiguous markers |
| Recommended next | Optional `FlowOutbox` table + worker (design in §8) |
| Flow lifecycle callback storage | **Not implemented** this phase (see § blockers) |

---

## 14. Performance

| Asset | Before | After | Δ |
|---|---|---|---|
| Storefront JS | 158,243 | 158,243 | **0** |
| Storefront CSS | 43,720 | 43,720 | **0** |
| Storefront network | — | no new Flow requests | **0** |
| Admin settings client chunk | (prior hash) | includes Flow UI | small admin-only increase |
| Server | new `shopify-flow.server` chunk ~13.5 kB | admin/server only | |

---

## 15. Automated verification

| Command | Result |
|---|---|
| `node scripts/run-isolated.cjs npm run typecheck` | PASS |
| `node scripts/run-isolated.cjs npm run lint` | PASS (0/0) |
| `node scripts/run-isolated.cjs npm run build:storefront` | PASS |
| `node scripts/run-isolated.cjs npm run build` | PASS |
| `node scripts/run-isolated.cjs npm test` | **416/416 PASS** |

---

## 16. Manual Shopify Flow testing checklist

Use only `test-kqnmlfaz.myshopify.com` with `shopify app dev` running (draft badge expected).

1. Open **Shopify Admin → Flow**.
2. Create workflow → trigger **Registration submitted** (Approvefy, draft).
3. Add a **safe internal** action (e.g. internal email / log — avoid marketing to real customers).
4. Turn workflow **On**.
5. Submit a test registration on the storefront.
6. Confirm **Run history** for the workflow.
7. Repeat for **Registration approved** (approve pending test row).
8. Repeat for **Registration rejected** (reject another test row).
9. Confirm payloads show Registration ID / Event ID / (approved) customer reference.

**Live execution evidence:** not collected in this phase (left for owner browser session).

---

## 17. Feature-gap status

Feature **#15 Shopify Flow triggers/actions** → **PARTIAL**

- Triggers: implemented locally.
- Actions (incoming approve/reject from Flow): **out of scope** this phase (still MISSING).
- Live Flow run verification: pending.

---

## 18. Remaining blockers and release requirements

1. **Manual Flow run history evidence** on preview store (owner).
2. **Optional `FlowOutbox` migration + worker** for multi-instance durable drain (approval required).
3. **Flow lifecycle callback extension** (enabled/disabled workflow tracking) — deferred; not required to emit triggers; would need storage design approval if we suppress sends based on lifecycle.
4. **Public App Store vs custom app** Flow availability rules for production distribution.
5. **Deploy** of flow_trigger extensions (explicit `shopify app deploy` — not run).
6. No Flow **actions** until a later authorized phase.

**Do not mark Shopify Flow fully COMPLETE until live workflow execution is verified.**
