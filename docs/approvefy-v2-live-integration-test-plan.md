# Approvefy V2 — Live Shopify Dev-Store & Non-Production Supabase Integration Test Plan

> **Date:** 2026-12-04 | **Execution Status:** **NOT RUN** (requires explicit separate authorization for isolated dev store & non-prod Supabase project)
> **Rule:** Never run destructive tests against production Shopify or production Supabase. Use synthetic test customers, test emails, and Bogus Gateway test payment methods only.

---

## 1. Required Isolated Test Environments

1. **Shopify Plus B2B Development Store (New Customer Accounts):**
   - Partner Sandbox / Plus Dev Store with B2B Companies & New Customer Accounts enabled, linked ONLY to non-production `shopify.app.staging-dev.toml` (`api_version = "2026-10"`).
2. **Non-B2B Standard Development Store (New Customer Accounts + Legacy Tag Mode):**
   - Verifies graceful B2B capability gating (`strictB2bSupported: false`), Legacy Tag checkout protection, and standard wholesale registration.
3. **Classic Customer Accounts Test Store (where still supported in Partner Sandbox):**
   - Verifies Classic account detection (`customerAccountsVersion = "classic"`), direct `/account/login` handoff, deprecation warning in Admin Settings, and GraphQL `customerGenerateAccountActivationUrl`.
4. **Isolated Non-Production Supabase Project (Free/Staging Tier):**
   - Mirrors `b2b-uploads` bucket and `ApprovalAuditLog` / `RegistrationFile` tables for real PostgREST + Storage RLS integration testing.

---

## 2. Live Shopify Integration Test Matrix (All Currently `NOT RUN`)

| ID | Area | Procedure | Expected Pass Criterion | Status |
|---|---|---|---|---|
| **SH-01** | Install, OAuth & Expiring Offline Tokens | Install staging app via `shopify.app.staging-dev.toml` | Session stored in PostgreSQL; scopes include `read/write_customers`, `read/write_companies`, `read/write_validations`; zero install errors | **NOT RUN** |
| **SH-02** | Protected Customer Data & Registration | Submit standard, multi-step, and B2B company registration forms with file uploads | Pending row created; zero password stored (`passwordHash IS NULL`); files stored privately | **NOT RUN** |
| **SH-03** | Verified Company Approval & Ordering Role | Approve B2B company registration (manual + auto) | Company, Location, Contact, and `Ordering only`/`Location admin` role created & independently verified; `$app:approvefy.b2b_checkout_grants` published with `rev`; approval email sent only post-commit | **NOT RUN** |
| **SH-04** | Safe Retry & Company Reconciliation | Trigger reconciliation + retry after removing role in Shopify Admin | Reconcile detects drift (`MISSING_ORDERING_ROLE` / `MISSING_CHECKOUT_GRANT`) without silent overwrite; retry repairs idempotently | **NOT RUN** |
| **SH-05** | Scoped Revocation & Tombstone | Revoke approved B2B contact who also has a second unrelated company | Targeted role + grant removed & tombstone recorded; unrelated company grant preserved; customer blocked in Strict B2B checkout | **NOT RUN** |
| **SH-06** | Native Checkout Validation — Off / Legacy Tag / Strict B2B | Test guest, pending, approved-tag-only, verified B2B, and revoked buyers through real Shopify Checkout & accelerated checkout surfaces | Off allows all; Legacy Tag blocks unapproved & allows tagged; Strict B2B requires verified `(customer, company, location, contact)` grant and rejects approved-tag-only & revoked buyers | **NOT RUN** |
| **SH-07** | Real Shopify-Hosted OTP & Return Navigation | On storefront Login tab, enter test email -> click Continue to Sign In -> complete real Shopify 6-digit OTP code -> return to `/collections/wholesale` / `/cart` | Redirects to official `/customer_authentication/login`; cart preserved; returns to safe relative path; zero login redirect loops; `<shopify-account>` works normally; App Proxy displays verified status | **NOT RUN** |
| **SH-08** | App Blocks, App Embeds & Theme Editor | Install Registration Form block + Checkout Guard embed via Theme Editor deep link | Renders responsively on mobile/desktop; Theme Editor preview works; translations render accurately | **NOT RUN** |
| **SH-09** | Uninstall & GDPR Compliance Webhooks | Trigger `customers/data_request`, `customers/redact`, `shop/redact`, and `app/uninstalled` | HMAC verified; works post-uninstall without active Session; deletes `RegistrationFile`, `ApprovalAuditLog`, and Storage objects cleanly | **NOT RUN** |

---

## 3. Real Non-Production Supabase Security Verification Matrix (All Currently `NOT RUN`)

| ID | Check | Procedure | Expected Pass Criterion | Status |
|---|---|---|---|---|
| **SB-01** | Private Bucket Enforcement | Set `public = false` on staging `b2b-uploads`; attempt unauthenticated `GET`, `POST`, `DELETE`, `LIST` | HTTP `400`/`403` for every unauthenticated operation | **NOT RUN** |
| **SB-02** | `anon` & `authenticated` PostgREST Denials | Query `Registration`, `RegistrationFile`, `ApprovalAuditLog`, `AppSettings` with `anon` and `authenticated` JWTs | `0` rows returned / permission denied (`REVOKE ALL` + deny-by-default RLS active) | **NOT RUN** |
| **SB-03** | `service_role` Tenant-Scoped Signed URLs | Upload file via server adapter, fetch signed URL (short TTL), verify expiry and cross-tenant rejection | Authorized tenant download succeeds before TTL, fails after TTL; Tenant B cannot access Tenant A's object | **NOT RUN** |
| **SB-04** | `RegistrationFile` Metadata & GDPR Cleanup | Upload -> verify DB row -> trigger `customers/redact` -> verify both Storage object & `RegistrationFile` row deleted | Zero orphaned objects or dangling metadata rows | **NOT RUN** |
