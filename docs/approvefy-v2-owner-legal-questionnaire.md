# Approvefy V2 — Owner Legal & Compliance Questionnaire

> Updated with owner-confirmed company facts (2026-12-08).  
> Unresolved items remain blank or marked **OPEN**.  
> In-app DPA version: **`2026-12-08.v1`** (must match published Merchant DPA; bump only with owner approval if text changes after merchants accept).  
> Canonical public host: **https://approvefy.xloxi.com** (company site: https://xloxi.com).

## A. Legal entity & contacts

| # | Question | Status / answer |
|---|---|---|
| A1 | Exact legal / trading name | **CONFIRMED:** XLOXI PVT LTD |
| A2 | Registered postal address | **CONFIRMED:** Kanagarayankulam South, Kanagarayankulam, Sri Lanka |
| A3 | Privacy contact email | **CONFIRMED:** approvefy@xloxi.com |
| A4 | Legal / ToS contact email | **CONFIRMED:** approvefy@xloxi.com |
| A5 | Governing law and venue | **OPEN** — do not infer from Sri Lanka registration alone |
| A6 | Processor name for DPA if ≠ A1 | **CONFIRMED default:** XLOXI PVT LTD (same as A1) |
| A7 | International transfer tool (SCCs / UK IDTA / DPF / other / N/A) | **OPEN** — counsel |
| A8 | Refund / cancellation wording vs Shopify Billing | **OPEN** |
| A9 | Liability lookback (e.g. 3 or 12 months of fees) | **OPEN** |
| A10 | Binding path = in-app DPA `2026-12-08.v1`? | **OPEN** — recommend Yes (see remaining decisions) |

## B. Hosting, regions & subprocessors

| # | Question | Status / answer |
|---|---|---|
| B1 | Vercel region(s) / contracting entity | **PARTIAL:** `vercel.json` → Functions region **`sin1`** (Singapore). Contracting entity / team plan **NOT VERIFIED** in this session |
| B2 | Supabase region(s) / entity | **PARTIAL:** pooler host indicates **`ap-southeast-1`**. Legal entity / plan **NOT VERIFIED** |
| B3 | Prod uses Supabase Postgres + object storage? | **PARTIAL:** local `.env` points at Supabase hosts + bucket `b2b-uploads`. Live bucket privacy **NOT VERIFIED** |
| B4 | Resend vs merchant SMTP | **PARTIAL:** Resend env keys present locally; merchant SMTP supported in app. Production Vercel env **NOT VERIFIED** |
| B5 | Crisp + PCD-in-chat policy | **PARTIAL:** Crisp widget enabled in Admin (default website id). Staff paste policy **OPEN** |
| B6 | Subprocessor change notice period | **OPEN** |
| B7 | Vendor DPAs on file | **OPEN** |

## C. Security / ops attestations

| # | Status |
|---|---|
| C1–C20 | Mostly **OPEN** / **NOT VERIFIED** for production — see `docs/approvefy-v2-technical-compliance-evidence.md` and remaining owner decisions |

## D. Publication

| # | Question | Status / answer |
|---|---|---|
| D1 | Approve proposed public URLs? | **PROPOSED (owner):** see below — pages **not** live-verified |
| D2 | Legal host | **CONFIRMED:** https://approvefy.xloxi.com |
| D3 | Counsel sign-off date | **OPEN** |

### Proposed public URLs (owner-selected; unpublished)

| Document | URL |
|---|---|
| Privacy Policy | https://approvefy.xloxi.com/privacy |
| Terms of Service | https://approvefy.xloxi.com/terms |
| Merchant DPA | https://approvefy.xloxi.com/dpa |
| Subprocessors | https://approvefy.xloxi.com/subprocessors |

Production app host (not the legal host): https://approvefy.vercel.app  
Company website: https://xloxi.com  
Product: Approvefy

## Implemented vs planned (do not over-claim)

**Implemented in product code (staging-verified Phase 17/18; production Phase 17/18 deploy still owner-gated):** B2B registration/approval; Shopify compliance webhooks handlers; DSAR encrypt + Privacy admin download; access logs; retention defaults + dry-run; auto-approval opt-out; in-app DPA accept `2026-12-08.v1`; Vercel host + Supabase-oriented storage design.

**Provider-documented (not Approvefy-specific attestation):** Vercel AES-256 at rest + TLS; Supabase AES-256 at rest + TLS + regional DB/storage (see evidence doc).

**Owner / production / planned:** deploy `/dpa` + `/subprocessors` on approvefy.xloxi.com; set App Store Privacy URL to https://approvefy.xloxi.com/privacy (Partner Dashboard); counsel law/venue/transfers/liability/refunds; staff MFA inventory; IR tabletop; prod migrate of Phase 17/18; live webhook smoke; Email/Phone Level 2 permission (Shopify gate).
