# Approvefy V2 — Phase 13J.7 / 13J.7A / 13J.7B Synthetic Checkout Fixtures

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Status:** **FIXTURES READY** · 13J.7B read-back **PASS** · OTP/browser **OWNER-GATED** · No further mutations this phase

---

## Fixture inventory (read-back verified)

| ID | Customer id suffix | Tags | `status:approved` | Duplicates |
|---|---|---|---|---|
| T2 | `10189888454703` | `approvefy-qa:pending`, `status:pending` | no | 0 |
| T3 | `10189890551855` | `approvefy-qa:rejected`, `status:pending` | no | 0 |
| T4 | `10189890584623` | `approvefy-qa:approved`, `status:approved`, `status:pending` | **yes** | 0 |

Planned emails remain `@example.com` (non-deliverable). Email field **not readable** (PCD). FlowOutbox **0**.

## Checkout policy (unchanged)

- `legacy_tag` · revision **8** · enabled · `requireAuthentication=true` · `blockOnFailure=false`
- One validation · Function `Approvefy B2B Checkout Validation`
- Both `checkout_guard` metafields present · matching hash `fd12211228758da2`

## Manual owner next steps

1. Guest T1/T5/T6 on `https://test-kqnmlfaz.myshopify.com` (no customer create).  
2. Separate approval for owner-controlled emails + `customerUpdate` on T2/T3/T4.  
3. OTP login + authenticated cart / direct / Buy Now for T2 (block), T3 (block), T4 (allow).  
4. Theme Editor exclusion + mobile checks.

Full security + instruction package: `docs/approvefy-v2-offline-auth-security-audit-report.md`.

## Regression baseline (13J.7B)

See security audit report §14 and checkpoint for suite totals after final verification.
