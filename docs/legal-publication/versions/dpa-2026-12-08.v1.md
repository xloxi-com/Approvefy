# Merchant Data Processing Agreement — Approvefy

**XLOXI PVT LTD** · Product: **Approvefy**  
**Agreement version:** **`2026-12-08.v1`** (must match in-app `CURRENT_DPA_VERSION`)  
**Effective date:** pending publication + counsel approval  
**Proposed URL:** https://approvefy.xloxi.com/dpa  
**Status:** Draft — **not activated**; merchants must not be treated as having accepted until they explicitly Accept this published text in Admin → Privacy

**Processor contact:** approvefy@xloxi.com  
**Processor address:** Kanagarayankulam South, Kanagarayankulam, Sri Lanka

---

## Table of contents

1. [Parties](#1-parties)  
2. [Subject matter and duration](#2-subject-matter-and-duration)  
3. [Nature, purpose, and data](#3-nature-purpose-and-data)  
4. [Processor obligations](#4-processor-obligations)  
5. [Controller obligations](#5-controller-obligations)  
6. [Hosting locations](#6-hosting-locations)  
7. [Subprocessors](#7-subprocessors)  
8. [Security incidents](#8-security-incidents)  
9. [Versioning and acceptance](#9-versioning-and-acceptance)

---

## 1. Parties

- **Controller:** Shopify merchant installing Approvefy  
- **Processor:** XLOXI PVT LTD

## 2. Subject matter and duration

Processor provides Approvefy. Processing covers registration, approval, tagging, B2B helpers, transactional email, consented analytics, privacy webhook fulfilment, and related security/operations.

Duration: while installed, plus time to complete `shop/redact` (Shopify targets deletion within 30 days of uninstall webhook), unless law requires longer retention of specific records.

## 3. Nature, purpose, and data

Hosting, storage, transmission, merchant-admin display, merchant-initiated export, DSAR package encryption, redaction deletion, privacy-safe access logging.

Data types: as configured by Controller forms (identity/contact, company, uploads, custom fields, approval metadata). Special categories are not intentionally collected.

Data subjects: Controller’s customers/applicants and Controller staff using Shopify Admin.

## 4. Processor obligations

1. Process only on documented instructions (app configuration + Shopify events).  
2. Confidentiality of authorized persons (Staff Access Policy — org MFA/roles owner-attested).  
3. Technical/organizational measures in the Privacy Policy.  
4. Use subprocessors listed in the Subprocessor inventory; notify of material changes.  
5. Assist with data subject requests via Shopify compliance webhooks and Admin Privacy.  
6. Delete/return data on termination per `shop/redact`.  
7. Provide compliance information subject to confidentiality.

## 5. Controller obligations

Lawful collection; field minimization; customer request handling; secure Shopify admin accounts; appropriate retention settings.

## 6. Hosting locations

| System | Evidence |
|---|---|
| Vercel Functions | Configured region `sin1` (Singapore) |
| Supabase Postgres / Storage | Project region evidence `ap-southeast-1` |

**OPEN — counsel:** SCCs / UK IDTA / DPF / other transfer tool wording.

## 7. Subprocessors

https://approvefy.xloxi.com/subprocessors (proposed). Notice period for material additions: **OPEN**.

## 8. Security incidents

Notify Controller without undue delay after becoming aware of a personal data breach affecting Controller data. Incident Lead / regulator timelines: **OPEN**.

## 9. Versioning and acceptance

This version string is **`2026-12-08.v1`**. Material post-acceptance changes require a new version and renewed explicit Accept. Acceptance is tenant-scoped, recorded with timestamp and authorized actor identity, and is **never** silent or automatic.
