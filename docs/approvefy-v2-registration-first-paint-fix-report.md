# Approvefy V2 — Registration Form First-Paint Fix (+ 13J.7G.1 Optimization)

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com`  
> **Page:** `/en/pages/customer-registration`  
> **Status:** LOCAL FIX + ASSET OPTIMIZATION · M5 remains **FAIL** until owner browser re-verify

---

## 1. Exact reason for CSS size increase (post-fix)

The first-paint correction broadened every `#custom-registration-container` / `#custom-registration-form` occurrence into long duplicated selectors:

```css
:is(#custom-registration-container, [data-approvefy-registration-root])
:is(#custom-registration-form, form.custom-registration-form-el)
```

That text was repeated ~75 / ~27 times → **~+5,062 B** compiled CSS without adding new visual rules.

---

## 2. Optimization changes (13J.7G.1)

| Area | Change |
|---|---|
| CSS | Collapse repeated `:is(#id, …)` to short `[data-approvefy-registration-root]` / `form.custom-registration-form-el`; keep **one** dual card-chrome group including `#custom-registration-container` for theme/id compatibility; shorten honeypot defense-in-depth rule |
| Liquid | Compact honeypot markup/comment/inline style (still hidden without CSS/JS) |
| JS | Stamp `data-approvefy-registration-root` on dynamic containers; `custom-registration-form-el` on JS forms; keep liquid-first detection + in-place enhance; shorter honeypot inline style |

Correct rendering retained priority over size.

---

## 3. Before / after asset sizes

| Asset | Pre-fix | After first-paint fix | After 13J.7G.1 opt | Δ vs pre-fix |
|---|---|---|---|---|
| Main JS raw | 179,934 | 180,963 | **181,112** | +1,178 |
| Main JS gzip | ~51,041 | — | **51,176** | +135 |
| Main JS brotli | — | — | **42,831** | — |
| Upload JS raw/gzip/br | 5,377 / 2,161 / — | unchanged | **5,377 / 2,161 / 1,900** | 0 |
| CSS raw | 44,157 | 49,219 | **45,452** | +1,295 |
| CSS gzip | ~8,199 | ~8,430 | **8,345** | +146 |
| CSS brotli | — | — | **7,198** | — |
| Liquid TAE | 99,509 | 100,109 | **99,655** | +146 |
| Liquid headroom | 2,891 | 2,291 | **2,745** | — |
| Migrations | 33/33 | 33/33 | **33/33** | 0 |

CSS recovered **~3.8 KB** from the inflated first-paint build while remaining safely above the functional baseline.

---

## 4. Initial HTML verification evidence

**Public curl** of `https://test-kqnmlfaz.myshopify.com/en/pages/customer-registration` returned HTTP 200 with a **Shopify password/interstitial** document (~11.7 KB) — not the theme registration form. That path cannot be used as storefront HTML evidence without the storefront password.

**Source / automated evidence (independent of JS execution):**

| Check | Evidence |
|---|---|
| Honeypot in Liquid first paint | `approvefy-storefront-form.liquid` emits `.afy-hp` with inline `left:-10000px` / `opacity:0` / `clip` / `pointer-events:none` |
| `inert` + `aria-hidden` + `tabindex=-1` | Present on honeypot wrapper/input |
| Root / form markers | `data-approvefy-registration-root`, `data-approvefy-liquid-rendered`, `custom-registration-form-el` |
| CSS targets markers | Compiled CSS uses `[data-approvefy-registration-root]` and `form.custom-registration-form-el` (not exact-id-only) |
| JS liquid-first | Queries `[data-approvefy-liquid-rendered="1"]`; progressive enhance without mandatory rebuild |

**Not claimed:** visual browser confirmation of first paint (M5 still FAIL pending owner).

---

## 5. Honeypot protection evidence

| Check | Result |
|---|---|
| Field name | `afy_hp_extra` |
| Label bait | “Company website” |
| Hidden without stylesheet | Inline styles on `.afy-hp` |
| CSS defense-in-depth | `.approvefy-registration .afy-hp` / `form.custom-registration-form-el .afy-hp` |
| A11y exclusion | `aria-hidden`, `inert`, `tabindex=-1` |
| Autofill mitigation | `autocomplete="new-password"`, `inputmode="none"` |
| Server reject non-empty | `evaluateRegistrationHoneypot` unit preserved |
| Merchant `key:"website"` | Separate; not honeypot name |

---

## 6. Phone selector initial rendering evidence

| Check | Result |
|---|---|
| Selected flag | `loading="eager"` in Liquid |
| Fallback ISO | Present without permanent `hidden` (under/behind reserved 20×15 face) |
| CSS reserve | `.custom-phone-country-flag` fixed geometry + fallback absolute layer |
| Native `<select>` | Preserved |
| No full flag sprite preload | Only selected ISO image URL |

---

## 7. Full regression results

| Check | Result |
|---|---|
| `npm test` | **840/840 PASS** |
| Rust `cargo test` | **7/7 PASS** |
| `tsc --noEmit` | PASS |
| ESLint (JS touched) | PASS |
| `check:i18n` | PASS |
| `check:storefront` | PASS |
| `react-router build` | PASS |
| Full `npm run build` (prisma generate) | Still **EPERM** while preview holds Prisma DLL — deferred (documented) |
| Preview | Isolated preview **Ready** on `test-kqnmlfaz` |

---

## 8. Remaining manual browser checks

| ID | Item | Status |
|---|---|---|
| M5 | Desktop registration hard refresh — no honeypot flash / layout jump | **FAIL** (awaiting owner re-verify after opt) |
| — | Slow network / disable CSS briefly — honeypot still off-layout | Owner |
| M6 | Mobile registration | Pending |
| M1–M4, M7–M9 | Checkout evidence matrix | Unchanged |

Owner URL: `https://test-kqnmlfaz.myshopify.com/en/pages/customer-registration` (hard refresh).

---

## Appendix — root cause (unchanged)

Block-suffixed Liquid IDs (`custom-registration-form-<blockId>`) did not match exact `#custom-registration-*` CSS/JS → honeypot visible + incomplete chrome until late JS path. Fix: marker-based CSS/JS + inline honeypot hide. Optimization: stop repeating long `:is()` pairs on every rule.
