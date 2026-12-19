# Approvefy V2 — Phase 13A: Flow Verification Prep & Registration Spam Hardening

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** LOCAL hardening COMPLETE; Flow live run-history still **owner-gated**  
> **No commit / push / deploy / production migrate / Cron / third-party CAPTCHA**

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Suite before | **554/554** |
| Suite after | **566/566** (+12 Phase 13A) |
| Lint | **0 / 0** |
| Typecheck | **PASS** |
| Build | **PASS** |
| Migrations | **29/29** (unchanged; no new migration) |
| Storefront JS | 171,076 → **171,473** (+397) / gzip 48,996 → **49,239** (+243) |
| Storefront CSS | 43,930 → **44,157** (+227) / gzip 8,075 → **8,199** (+124) |
| Extra storefront network requests | **0** |
| Preview process | Existing `run-shopify-dev-isolated` for `test-kqnmlfaz` **reused** (no second instance) |

---

## 2. Official documentation reviewed

- Shopify Flow create / reference / development  
- `flowTriggerReceive` Admin GraphQL **2026-10**  
- App proxies, protected customer data  
- OWASP Bot Management, DoS, Input Validation cheat sheets  

No invented Shopify APIs. CAPTCHA providers not introduced.

---

## 3. Shopify Flow preview availability

With isolated app dev running, draft Flow trigger extensions are expected on `test-kqnmlfaz.myshopify.com` (draft badge). Code audit confirms three handles, durable outbox, claim/fencing, retries, and drain auth.

**Live workflow run-history evidence was not collected in this agent session** (manual Shopify Admin). Procedure: `docs/approvefy-v2-shopify-flow-live-verification.md`.

---

## 4. Live integration evidence / blockers

| Level | Status |
|---|---|
| Local outbox persistence | Code + prior Phase 04C tests |
| Trigger acceptance path | Drain endpoint + worker present |
| Merchant Flow **run history** | **BLOCKED on owner manual checklist** |

**Feature #15 stays PARTIAL.** No Flow actions implemented.

---

## 5. Confirmed registration abuse risks (code evidence)

| Risk | Evidence | Severity |
|---|---|---|
| Process-local rate limiter only | `security.server.ts` `Map` store — ineffective across serverless instances / cold starts | **Confirmed** |
| Client IP from `X-Forwarded-For` treated as network key | `extractClientIp` / prior `register:${shop}:${clientIp}` — header forgeable without edge trust | **Confirmed** (mitigated: shop + hashed email dimensions; IP demoted to secondary untrusted label) |
| No honeypot / bot trap | Pre-13A gap audit #25 | **Confirmed** (mitigated this phase) |
| Oversized body parsed before size gate | `formData()` before Content-Length check | **Confirmed** (mitigated: early Content-Length gate) |
| CAPTCHA absence | Intentional — not a confirmed vulnerability by itself | N/A |

Hypothetical-only items (CDN-wide DDoS, etc.) are **not** claimed as confirmed app bugs.

---

## 6. Threat model (priority controls)

Layered low-friction controls preferred: verified app-proxy shop identity → size gates → multi-dimension rate limits → honeypot → existing duplicate / validation / upload limits. CAPTCHA deferred pending abuse evidence. Durable shared limiter proposed (needs migration approval).

---

## 7. Implemented security controls

- Early `Content-Length` rejection (`REGISTRATION_MAX_BODY_BYTES`)  
- Shop-scoped burst rate limit (no IP required)  
- Secondary untrusted network-label limit (hashed)  
- Email flood limit (privacy-hashed email + shop)  
- Honeypot `afy_hp_extra` (Liquid + JS fallback); server reject if filled — **no** registration / customer / email / Flow / metafield side effects  
- Soft render-timestamp field recorded but **never** sole reject reason  
- Settings **Spam protection** informational card  
- Clarified untrusted network label API naming  

---

## 8. Distributed rate-limiter design

**Current:** in-memory sliding window (instance-local).  

**Detailed proposal (Phase 13A.2 — needs explicit approval — not implemented):** additive `RateLimitBucket` + atomic fixed-window Postgres upserts; HMAC key hashes; fail-closed register; Content-Length required gap documented. Full design: `docs/approvefy-v2-distributed-rate-limit-proposal.md`. No external Redis/CAPTCHA service.

Until approved, multi-dimension in-memory limits + DB duplicate constraints remain the durable aspects of abuse resistance.

---

## 9. Bot protection decision

Lightweight honeypot + layered rate limits shipped. No device fingerprinting, no tracking cookies, no extra storefront fetch for tokens.

---

## 10. CAPTCHA decision

**Not introduced.** Prefer layered controls. If later required: report cost, a11y, privacy, network origins, failure modes — then obtain separate approval. CAPTCHA would not eliminate automation alone.

---

## 11. Duplicate prevention evidence

Existing email/phone duplicate paths and concurrency tags retained. Case-normalized email rate keys align with duplicate checks without merging distinct local-parts incorrectly. No broad identity-collapse rules added.

---

## 12. File upload protection

Existing magic-byte validation, size/count, plan gates, tenant paths unchanged. Upload still behind app-proxy authenticated registration path.

---

## 13. Version history follow-up (Phase 12B)

- Snapshot allowlist still strips `_afy_idem:*` (regression test).  
- No FormConfig write-path bypass introduced.  
- Honeypot is storefront-only; not persisted into FormConfig revisions.  
- No Phase 12 regressions found requiring code fixes.

---

## 14. Merchant UI

`SpamProtectionSection` on Settings (near Flow): mandatory vs active vs not-enabled CAPTCHA; no threshold disclosure; no switches that disable mandatory security.

---

## 15. Changed files (primary)

| Path | Role |
|---|---|
| `app/lib/registration-abuse.ts` | Pure abuse helpers |
| `app/lib/security.server.ts` | Untrusted network label clarity |
| `app/routes/api.register.tsx` | Multi-dimension RL + honeypot + body gate |
| `app/components/SpamProtectionSection.tsx` | Settings UI |
| `app/routes/app.settings.tsx` | Mount section |
| `extensions/.../approvefy-storefront-form.liquid` | Honeypot markup |
| `extensions-src/.../registration-form.js` / `.css` | Fallback honeypot + CSS |
| `extensions/.../assets/*` | Rebuilt storefront assets |
| `tests/security/phase13a-spam-protection-and-flow.test.mjs` | New tests |
| Docs | This report + Flow live verification + gap/checkpoint |

---

## 16. Database requirements

**No new migration.** Durable distributed limiter proposed only.

---

## 17. Privacy implications

Rate keys use SHA-256 truncated hashes of email/network labels scoped by shop. Honeypot values are not stored. No new PCD collection. GDPR paths unchanged.

---

## 18. Performance measurements

| Metric | Before | After |
|---|---|---|
| Storefront JS raw/gzip | 171076 / 48996 | **171473 / 49239** |
| Storefront CSS raw/gzip | 43930 / 8075 | **44157 / 8199** |
| Extra SF requests | 0 | **0** |
| New npm deps | 0 | **0** |
| Abusive honeypot path | — | Rejects before registration write / Flow |

---

## 19. Added regression tests

12 tests in `phase13a-spam-protection-and-flow.test.mjs` (honeypot, timing combo, body gate, rate keys, limiter expiry, register wiring, liquid/JS honeypot, revision idem strip, Flow handles/payload, drain note, no CAPTCHA, asset bound). Phase 03B register rate-limit assertion updated for multi-dimension keys; Phase 12 absolute storefront byte pin replaced with revision-path isolation check.

---

## 20. Full verification results

| Check | Result |
|---|---|
| Isolated `tsc --noEmit` | **PASS** |
| `npm run lint` | **0 errors / 0 warnings** |
| `npm run build` | **PASS** |
| Full `npm test` (isolated) | **566/566** |
| Phase 13A security file | **12/12** |
| Preview `test-kqnmlfaz` | Existing isolated app-dev process **still running** (reused; not restarted) |

---

## 21. Manual verification checklist

1. ☐ Flow draft triggers + run history (see Flow live verification doc)  
2. ☐ Submit legitimate registration with empty honeypot  
3. ☐ Fill honeypot via DevTools → generic error, no new Registration/Flow row  
4. ☐ Rapid submits → 429 with Retry-After  
5. ☐ Settings → Spam protection section readable  

---

## 22. Remaining limitations

- In-memory RL not multi-instance durable  
- No CAPTCHA  
- Flow #15 still PARTIAL pending run history  
- Agent did not claim browser verification  

---

## 23. Feature-gap matrix impact

| Feature | Status |
|---|---|
| **#25 Spam protection / rate limiting** | **PARTIAL → strengthened PARTIAL (LOCAL)** — honeypot + multi-dimension RL; durable shared limiter still pending migration approval |
| **#15 Shopify Flow** | **PARTIAL** (unchanged) — wait for run-history evidence |

Matrix remains **20 COMPLETE / 10 PARTIAL / 0 MISSING / 0 BROKEN** (no COMPLETE promotion for #25 without durable multi-instance limiter + optional live abuse evidence).
