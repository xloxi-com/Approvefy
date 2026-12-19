# Approvefy — Legal Publication Checklist

> **Do not publish** until owner + counsel sign-off. Engineering must not push to live xloxi.com from this session.

## Confirmed

| Item | Value |
|---|---|
| Legal entity | XLOXI PVT LTD |
| Product | Approvefy |
| Address | Kanagarayankulam South, Kanagarayankulam, Sri Lanka |
| Privacy / legal email | approvefy@xloxi.com |
| Company site | https://xloxi.com |
| App host | https://approvefy.vercel.app |
| Legal host (canonical) | https://approvefy.xloxi.com |
| App Store Privacy URL | https://approvefy.xloxi.com/privacy |

## Canonical public URLs

| Doc | URL | Source draft |
|---|---|---|
| Privacy | https://approvefy.xloxi.com/privacy | `docs/legal-publication/privacy.md` |
| Terms | https://approvefy.xloxi.com/terms | `docs/legal-publication/terms.md` |
| DPA | https://approvefy.xloxi.com/dpa | `docs/legal-publication/dpa.md` |
| Subprocessors | https://approvefy.xloxi.com/subprocessors | `docs/legal-publication/subprocessors.md` |

Do **not** use `https://xloxi.com/approvefy/…`. Do **not** change `shopify.app.toml` for listing Privacy URL — set it in Partner Dashboard only.

## Pre-publish gates

- [ ] Counsel resolves OPEN items (law/venue, transfers, liability lookback, refunds, notice period)
- [ ] Confirm DPA version strategy for `2026-12-08.v1` (keep vs bump)
- [ ] Deploy Approvefy-documentation so `/dpa` and `/subprocessors` return HTTP 200
- [ ] Smoke: URLs return 200 without login; no OPEN/OWNER_CONFIRM markers
- [ ] Set Shopify App Store Privacy URL → `https://approvefy.xloxi.com/privacy` (Partner Dashboard)
- [ ] Link Terms + DPA + Subprocessors from Privacy footer / support
- [ ] After Phase 17/18 prod deploy: Admin Legal links already use canonical URLs

## Internal (not required public unless Shopify asks)

- Staff Access, DLP, Incident Response, Backup/DR, Retention → `docs/policies/` (+ optional `docs/legal-publication/internal/`)

## Verdict

**Publication readiness:** **NOT READY** until OPEN counsel/owner decisions are closed and `/dpa` + `/subprocessors` are live on approvefy.xloxi.com.
