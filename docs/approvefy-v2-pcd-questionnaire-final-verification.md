# Approvefy — PCD Questionnaire Final Verification (Phase 18)

> **Date:** 2026-12-08 (updated Phase 18)  
> **Authoritative refs:** [Protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data), [Privacy law compliance](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance)  
> **Live probe:** `docs/_generated-pcd-level2-probe.json`  
> **Owner checklist:** `docs/approvefy-v2-owner-action-checklist.md`  
> **Status legend:** PASS / FAIL / BLOCKED / NOT VERIFIED  
> **Layers:** Staging implemented+tested · Production verified · Owner confirm · Shopify permission pending

Answers below distinguish staging implementation from production verification. **Email/Phone ACCESS_DENIED is a Shopify permission gate — request approval using Name/Address evidence; it is not a circular blocker for filing the access request.** Do not submit App Store PCD review until production ships Phase 17/18, owner legal URLs are published, and Email/Phone SELECT passes (or questionnaire honestly reflects denied fields).

---

## Level 1

### 1. Process only minimum personal data required
| | |
|---|---|
| **Requirement** | Collect/process only data needed for the app’s stated purpose |
| **Implementation evidence** | Registration/approval purpose; form builder merchant-configured fields; scopes minimized historically |
| **Test evidence** | Existing security suite; no advertising/resale pipeline found (prior audit) |
| **Production verification** | **NOT VERIFIED** (no prod PCD query) |
| **Recommended answer** | **Yes** |
| **Owner actions** | Document merchant minimization guidance in App Store listing |

### 2. Inform merchants what data you process and why
| | |
|---|---|
| **Requirement** | Privacy disclosures for merchants |
| **Implementation evidence** | `docs/policies/privacy-policy.md` (implementation-backed draft) |
| **Test evidence** | Phase 17 policy file contracts |
| **Production verification** | **FAIL** until public URL published without placeholders |
| **Recommended answer** | **No** until published; then **Yes** |
| **Owner actions** | Replace `[OWNER_CONFIRM:*]`, publish App Store privacy URL |

### 3. Limit processing to stated purposes
| | |
|---|---|
| **Requirement** | Purpose limitation |
| **Implementation evidence** | Registration, approval, tags, B2B, optional marketing sync, consent-gated analytics |
| **Test evidence** | Prior phase suites |
| **Production verification** | **NOT VERIFIED** live prod |
| **Recommended answer** | **Yes** |
| **Owner actions** | None beyond keeping scope discipline |

### 4. Respect customer consent decisions
| | |
|---|---|
| **Requirement** | Honour consent where applicable |
| **Implementation evidence** | Marketing consent sync; analytics consent gates; auto-approval opt-out is **not** marketing |
| **Test evidence** | Phase 17 opt-out tests; prior marketing/analytics tests |
| **Production verification** | **NOT VERIFIED** |
| **Recommended answer** | **Yes** |
| **Owner actions** | None |

### 5. Respect opt-out of data sale / similar sharing
| | |
|---|---|
| **Requirement** | Sale/share opt-out or N/A if no sale |
| **Implementation evidence** | Policy: do not sell; no broker integrations |
| **Test evidence** | Code inspection (prior audit) |
| **Production verification** | N/A |
| **Recommended answer** | We do **not** sell → sale question **No**; opt-out mechanism **N/A** |
| **Owner actions** | Confirm questionnaire wording matches “no sale” |

### 6. Automated decision-making opt-out
| | |
|---|---|
| **Requirement** | Opt-out of automated decisions with legal/significant effects |
| **Implementation evidence** | Storefront opt-out + `api.register` forces manual; Privacy setting `showAutoApprovalOptOut` |
| **Test evidence** | `phase17-pcd-privacy-controls.test.mjs` |
| **Production verification** | **NOT VERIFIED** (not deployed) |
| **Recommended answer** | **Yes** after production deploy of Phase 17 |
| **Owner actions** | Deploy; keep opt-out enabled for auto/conditional shops |

### 7. Privacy / data protection agreements with merchants
| | |
|---|---|
| **Requirement** | Merchant DPA / privacy agreement |
| **Implementation evidence** | Draft DPA + **in-app versioned acceptance** (`MerchantAgreementAcceptance`, version `2026-12-08.v1`, Privacy page, Home banner; never auto-accept) |
| **Test evidence** | `phase18-merchant-dpa-acceptance.test.mjs` |
| **Production verification** | **NOT VERIFIED** (undeployed); counsel placeholders remain |
| **Staging** | **PASS** (mechanism implemented) |
| **Recommended answer** | **No** until owner L1–L13 + production deploy; then **Yes** if counsel-approved text matches accepted version |
| **Owner actions** | Fill legal entity; publish; counsel sign-off on `docs/policies/merchant-dpa.md` text before merchants accept as final |

### 8. Apply retention periods
| | |
|---|---|
| **Requirement** | Documented + enforced retention |
| **Implementation evidence** | `privacySettings` defaults; retention job + Privacy admin; GDPR redact |
| **Test evidence** | Retention dry-run unit test |
| **Production verification** | **NOT VERIFIED** (no prod cleanup executed — intentional) |
| **Recommended answer** | **Yes** after production deploy + ops schedule for dry-run/execute |
| **Owner actions** | Schedule staging-proven cleanup; never unattended prod wipe without allow flag |

### 9. Encrypt data at rest and in transit
| | |
|---|---|
| **Requirement** | Encryption in transit + at rest |
| **Implementation evidence** | TLS; AES-GCM for SMTP + DSAR; Registration PII relies on provider disk encryption (justified) |
| **Test evidence** | Crypto suite Phase 03B; DSAR encrypt round-trip Phase 17 |
| **Production verification** | Transit **PASS** (HTTPS). At-rest provider attestation **NOT VERIFIED** |
| **Recommended answer** | **Yes** only with provider attestation attached |
| **Owner actions** | Attach Supabase/Vercel encryption evidence |

---

## Level 2

### 10. Encrypt data backups
| | |
|---|---|
| **Requirement** | Encrypted backups |
| **Implementation evidence** | AFYENC1 ops docs (Phase 02D); provider backups; Backup/DR policy draft |
| **Test evidence** | Policy presence |
| **Production verification** | **NOT VERIFIED** restore drill |
| **Recommended answer** | **Yes** with evidence pack |
| **Owner actions** | Confirm ongoing encrypted backups + RPO/RTO |

### 11. Keep test and production data separate
| | |
|---|---|
| **Requirement** | Test/prod separation |
| **Implementation evidence** | Isolated staging DB `127.0.0.1:55433/approvefy_v2_staging`; isolated runners scrub prod env |
| **Test evidence** | Phase 03B staging isolation tests |
| **Production verification** | Process **PASS**; `.env` footgun remains risk |
| **Recommended answer** | **Yes** |
| **Owner actions** | Never load prod `DATABASE_URL` into PCD probes |

### 12. Data loss prevention strategy
| | |
|---|---|
| **Requirement** | DLP strategy |
| **Implementation evidence** | `docs/policies/data-loss-prevention-policy.md` + technical controls (no PII in DSAR emails/webhooks/logs) |
| **Test evidence** | Access-log sanitization tests; DSAR notice contract |
| **Production verification** | **NOT VERIFIED** org tooling |
| **Recommended answer** | **Yes** after owner attests org DLP |
| **Owner actions** | Confirm staff console DLP practices |

### 13. Limit staff access to protected customer data
| | |
|---|---|
| **Requirement** | Least-privilege staff access |
| **Implementation evidence** | Draft staff access policy; app has no separate staff login (Shopify session) |
| **Test evidence** | Policy draft |
| **Production verification** | **NOT VERIFIED** |
| **Recommended answer** | **No** until owner inventory + MFA attestation |
| **Owner actions** | Complete staff access inventory |

### 14. Require strong passwords for staff accounts
| | |
|---|---|
| **Requirement** | Strong staff passwords / MFA |
| **Implementation evidence** | Policy draft requires MFA on Partner/GitHub/Vercel/Supabase |
| **Test evidence** | N/A (org control) |
| **Production verification** | **NOT VERIFIED** |
| **Recommended answer** | **Yes** only if owner attests MFA/password policy |
| **Owner actions** | Attest org SSO/MFA |

### 15. Keep an access log to protected customer data
| | |
|---|---|
| **Requirement** | Access logging for PCD |
| **Implementation evidence** | `PersonalDataAccessLog`; wired to views/exports/files/DSAR/retention/webhooks |
| **Test evidence** | Phase 17 tests; route wiring contracts |
| **Production verification** | **NOT VERIFIED** (needs deploy + migrate) |
| **Recommended answer** | **Yes** after production deploy |
| **Owner actions** | Deploy Phase 17; confirm log writes in staging first |

### 16. Security incident response policy
| | |
|---|---|
| **Requirement** | Documented IR policy |
| **Implementation evidence** | `docs/policies/security-incident-response-policy.md` |
| **Test evidence** | Policy contract |
| **Production verification** | **NOT VERIFIED** tabletop |
| **Recommended answer** | **Yes** after owner fills contacts + runs tabletop |
| **Owner actions** | Fill `[OWNER_CONFIRM]` contacts; schedule tabletop |

---

## Level 2 field access (live)

| Field | Status |
|---|---|
| Customer object | **PASS** |
| Name | **PASS** |
| Address | **PASS** |
| Email | **BLOCKED** ACCESS_DENIED |
| Phone | **BLOCKED** ACCESS_DENIED |

---

## Mandatory privacy webhooks (code)

| Topic | Status |
|---|---|
| `customers/data_request` | **PASS** (encrypted merchant delivery + Privacy admin) |
| `customers/redact` | **PASS** |
| `shop/redact` | **PASS** (includes new privacy tables) |
| HMAC | **PASS** |
| Live prod webhook fire | **NOT VERIFIED** |

---

## Overall questionnaire readiness

| Layer | Status |
|---|---|
| Staging implementation | **READY** (Phase 18 verified: suite **1192/1192**, build PASS, migrations **35/35**, DPA mechanism tested) |
| Production readiness | **NOT READY** (undeployed; release plan prepared only) |
| External Shopify Email/Phone permission | **BLOCKED** (request approval — not circular) |
| Owner legal / attestation placeholders | **OPEN** (`docs/approvefy-v2-owner-action-checklist.md`) |
| Honest review submission today | **NOT READY** |

**Phase 18 report:** `docs/approvefy-v2-phase18-final-compliance-report.md`
