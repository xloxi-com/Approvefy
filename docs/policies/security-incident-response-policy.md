# Approvefy — Security Incident Response Policy

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Operational contact (privacy/legal mailbox):** approvefy@xloxi.com  

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN (owner/counsel):** named Incident Lead + 24/7 contact; external counsel; regulator timelines by jurisdiction; tabletop cadence/date.

## Purpose

Define how XLOXI PVT LTD detects, contains, eradicates, recovers from, and notifies regarding security incidents affecting Approvefy or protected customer data.

## Definitions

- **Security incident:** unauthorized access, disclosure, alteration, or loss of systems or data.  
- **Personal data breach:** a security incident leading to accidental or unlawful destruction, loss, alteration, unauthorized disclosure of, or access to, personal data.

## Roles

| Role | Responsibility |
|---|---|
| Incident Lead | **OPEN** — name/role |
| Engineering On-call | Containment / forensics |
| Privacy / Legal | Merchant & regulator notification decisions (mailbox: approvefy@xloxi.com until roles named) |
| Communications | Merchant messaging |

## Severity

- **SEV1:** Confirmed production PCD exposure or ransomware  
- **SEV2:** Suspected unauthorized access; credential leak  
- **SEV3:** Contained attempt; no data exposure evidence

## Process

1. **Detect** — alerts, merchant report, anomaly in access logs / provider logs  
2. **Triage** — severity within 1 hour of awareness for SEV1/2  
3. **Contain** — rotate secrets, revoke sessions, block IOCs, take systems offline if needed  
4. **Eradicate / recover** — patch, restore from encrypted backups if required  
5. **Notify** — affected merchants without undue delay; Shopify Partner support as required; regulators per **OPEN** counsel timelines  
6. **Post-incident** — root cause report within 10 business days; track corrective actions

## Evidence preservation

Preserve logs (including `PersonalDataAccessLog`), webhook delivery records, and hosting audit trails. Do not destroy evidence during investigation.

## Testing

Tabletop exercise cadence: **OPEN** (recommended at least annually — not automatically approved).
