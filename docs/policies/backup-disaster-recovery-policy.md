# Approvefy — Backup & Disaster Recovery Policy

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Contact:** approvefy@xloxi.com  

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN (owner):** RPO/RTO numeric targets; restore-drill cadence; failover runbook owner; ongoing provider backup encryption attestation for the live project.

## Objectives

| Metric | Target |
|---|---|
| RPO | **OPEN** |
| RTO | **OPEN** |

## Backups

| Layer | Status |
|---|---|
| Hosted Postgres (Supabase) automated backups | Provider feature per Supabase docs; **this project’s plan/PITR NOT VERIFIED** this session |
| Provider encryption of DB/backups | Supabase docs: AES-256 at rest for data and backups — **platform claim**; attach project attestation for PCD #10 honesty |
| Object storage | Registration files in `b2b-uploads` (configured); durability + app delete on redaction; live private flag **NOT VERIFIED** |
| Off-repo AFYENC1 encrypted backups | Engineering evidence: `pg-backup-2026-12-03T23-23-29Z` and `storage-all-buckets-2026-12-04T08-50-44Z` under off-repo backup root (Phase 02D) |
| Application artifacts | Git + Vercel deployments (`sin1` Functions region configured) |

## Disaster scenarios

1. Region outage → redeploy / failover per hosting runbook (**OPEN** owner)  
2. Data corruption → restore encrypted backup to isolated environment, verify, promote  
3. Credential compromise → rotate `APPROVEFY_ENCRYPTION_KEY` / Shopify secrets with dual-read decrypt compatibility where applicable (**production key presence NOT VERIFIED** in this session)

## Testing

Restore drills: **OPEN** frequency. Phase 02D completed an isolated restore rehearsal historically; ongoing cadence is owner-owned.

## Relation to PCD questionnaire

Item 10 (encrypt backups): answer **Yes** only with provider attestation + AFYENC1 evidence retained in the review packet.
