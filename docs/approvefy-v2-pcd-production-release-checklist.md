# Approvefy — PCD Production Release Checklist

> Phase 17 staging remediation complete in code. **Do not** treat this as authorization to deploy or submit review. Owner must complete each gate deliberately.

## A. Staging readiness (engineering)

- [x] Migration `20261208050000_phase17_pcd_privacy_controls` on `approvefy_v2_staging`
- [x] `customers/data_request` encrypted package + Privacy admin download path
- [x] `customers/redact` / `shop/redact` include new privacy tables
- [x] Personal data access logging wired
- [x] Auto-approval customer opt-out (storefront + server)
- [x] Retention settings + dry-run cleanup
- [x] Policy drafts under `docs/policies/` with owner placeholders
- [x] Isolated tests **1187/1187**; Rust **7/7**; typecheck / lint / i18n / storefront check **PASS**
- [ ] Restart Shopify preview / release DLL lock, then `node scripts/prisma-generate-safe.cjs --force` + full `npm run build`
- [ ] Manual staging smoke: Privacy page list/download DSAR; opt-out checkbox on auto shop; access log row after viewing a registration

## B. External Shopify permission gates (app-wide `client_id`)

- [ ] Partner Dashboard Protected Customer Data — **Email** field access granted (live SELECT no longer ACCESS_DENIED)
- [ ] Partner Dashboard — **Phone** field access granted
- [ ] Re-run `node scripts/staging/phase17-pcd-level2-probe.cjs` → Email/Phone **PASS**
- [ ] Remember staging + production share client ID — Dashboard changes affect both

## C. Owner legal / ops gates

- [ ] Replace all `[OWNER_CONFIRM:*]` in `docs/policies/*`
- [ ] Publish Privacy Policy URL on App Store listing
- [ ] Finalize Merchant DPA acceptance mechanism
- [ ] Attach provider encryption-at-rest + backup encryption attestations
- [ ] Attest staff MFA / access inventory (questionnaire items 13–14)
- [ ] Fill incident response contacts; schedule tabletop
- [ ] Confirm Resend (or SMTP) configured for DSAR merchant notices in production

## D. Production release (only when A–C ready)

- [ ] Backup checksum / production migrate confirmation per `safe-db-migrate` guards
- [ ] Deploy app build containing Phase 17
- [ ] `prisma migrate deploy` on production (explicit owner approval)
- [ ] Verify compliance webhook URI still points at production `/api/webhooks`
- [ ] Trigger test `customers/data_request` via Shopify CLI webhook trigger on a **non-prod** shop first; then controlled prod verification without logging PII
- [ ] Retention: dry-run only first; execute only with explicit allow + change window
- [ ] Update Partner Dashboard questionnaire using `docs/approvefy-v2-pcd-questionnaire-final-verification.md`

## E. Forbidden in this phase (still)

- No production DB/storage modifications from this workspace session without new owner order
- No commit / push / merge / deploy / review submit unless explicitly requested
- No bypass of Shopify PCD ACCESS_DENIED

## Release verdict today

**Staging code:** ready for owner QA after prisma generate unlock  
**Production / PCD review:** **NOT READY**
