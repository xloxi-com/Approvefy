/**
 * Phase 2 — Customer-Specific API Caching & Shared CDN Isolation Regression Suite
 *
 * Verifies:
 * - `vercel.json` removes the unsafe `/api/config` `public, s-maxage=300` static override and enforces
 *   `private, no-store` on authenticated/sensitive routes.
 * - End-to-end execution of `app/routes/api.config.tsx` `loader` across:
 *   1. Anonymous guest storefront requests (revalidating `s-maxage=0`, `must-revalidate`, strong ETag).
 *   2. Logged-in customers (generic, approved, pending, rejected) -> `private, no-cache, no-store, must-revalidate`,
 *      `CDN-Cache-Control: no-store`, `Vercel-CDN-Cache-Control: no-store`, NO `ETag`, NEVER `304`.
 *   3. Different customers within the same shop -> strict per-customer isolation, zero cross-customer leakage.
 *   4. Different shops -> isolated payloads and distinct shop-bound ETags.
 *   5. Requests carrying `Authorization` or `Cookie` headers -> forced `private, no-store`, bypass shared cache & `304`.
 *   6. Conditional requests (`If-None-Match`) -> `304` ONLY for anonymous verified-shop guests when ETag matches.
 *   7. Immediate configuration read after customer approval/rejection state change -> reflects updated state immediately.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { describe } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const cacheSec = await loadTsModule("app/lib/config-cache-security.ts");

async function loadCompiledApiConfigRoute() {
  const entry = path.join(repoRoot, "app/routes/api.config.tsx");
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node22",
    logLevel: "silent",
    plugins: [
      {
        name: "phase2-api-config-mocks",
        setup(build) {
          const stubs = {
            "shopify.server": `
              export const authenticate = {
                public: {
                  appProxy: async (request) => globalThis.__p2ConfigMock.appProxy(request),
                },
              };
              export const unauthenticated = {
                admin: async () => ({ admin: { graphql: async () => new Response("{}") } }),
              };
            `,
            "db.server": `
              export default {
                registration: {
                  findFirst: async ({ where }) => globalThis.__p2ConfigMock.findRegistration(where),
                  findMany: async () => [],
                  updateMany: async () => ({ count: 0 }),
                },
                formConfig: {
                  findMany: async () => [],
                },
              };
            `,
            "cached-settings.server": `
              export async function getCachedAppSettings(shop) {
                return globalThis.__p2ConfigMock.getSettings(shop);
              }
              export async function getCachedFormConfig(shop) {
                return globalThis.__p2ConfigMock.getForm(shop);
              }
              export async function getStorefrontAppSettings(shop) {
                return globalThis.__p2ConfigMock.getSettings(shop);
              }
              export async function getStorefrontFormConfig(shop) {
                return globalThis.__p2ConfigMock.getForm(shop);
              }
            `,
            "app-subscription.server": `
              export async function shopHasActiveAppSubscription() { return true; }
              export async function resolveStorefrontBillingAccess() { return "active"; }
            `,
            "shopify-customer-accounts.server": `
              export async function detectShopifyCustomerAccountsVersion() {
                return { version: "unknown" };
              }
              export async function resolveStorefrontCustomerAccountsVersion() {
                return "unknown";
              }
            `,
            "merchant-plan.server": `
              export async function getMerchantPlanForShop(shop) {
                return globalThis.__p2ConfigMock.getPlan(shop);
              }
              export function filterStorefrontFieldsForPlan(fields) { return fields; }
              export function sanitizeFormTypeForPlan(formType) { return formType || "wholesale"; }
            `,
            "plan-limits.server": `
              export async function buildPlanLimitsPayload(shop, plan) {
                const closed = Boolean(await globalThis.__p2ConfigMock.isQuotaExceeded(shop));
                return {
                  plan,
                  registrationClosed: closed,
                  registrationClosedMessage: closed ? "Monthly limit reached." : null,
                };
              }
              export function planAllowsCustomManualLanguages() { return true; }
              export function planAllowsMultipleStorefrontLanguages() { return true; }
            `,
            "enforce-plan-limits.server": `
              export async function enforceFormPlanLimitsForShop() {}
              export async function isFormIdAllowedForPlan() { return true; }
            `,
            "storefront-customer-tags.server": `
              export async function fetchStorefrontCustomerTags(shop, digits) {
                return globalThis.__p2ConfigMock.getCustomerTags(shop, digits);
              }
            `,
            "shopify-market-countries.server": `
              export async function fetchActiveMarketCountryCodes(admin, shop) {
                return globalThis.__p2ConfigMock.getMarketCountries?.(shop) ?? null;
              }
            `,
            "rate-limit-durable.server": `
              export async function checkConfigShopRateLimit() {
                return { allowed: true, retryAfterSeconds: 0 };
              }
            `,
            "storefront-form-snapshot.server": `
              export function scheduleStorefrontFormSnapshotEnsure() {}
            `,
            "upload-intent.server": `
              export function isDirectUploadEnabled() { return true; }
            `,
          };

          build.onResolve({ filter: /.*/ }, (args) => {
            const base = path.basename(args.path);
            if (Object.prototype.hasOwnProperty.call(stubs, base)) {
              return { path: base, namespace: "p2-cfg-stub", pluginData: stubs[base] };
            }
            return undefined;
          });
          build.onLoad({ filter: /.*/, namespace: "p2-cfg-stub" }, (args) => ({
            contents: args.pluginData,
            loader: "js",
          }));
        },
      },
    ],
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approvefy-p2-cfg-"));
  const file = path.join(dir, "api-config.mjs");
  fs.writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function assertPrivateNoStoreHeaders(res) {
  assert.equal(res.headers.get("Cache-Control"), "private, no-cache, no-store, must-revalidate");
  assert.equal(res.headers.get("CDN-Cache-Control"), "no-store");
  assert.equal(res.headers.get("Vercel-CDN-Cache-Control"), "no-store");
  assert.equal(res.headers.get("Pragma"), "no-cache");
  assert.equal(res.headers.get("ETag"), null, "customer/auth/cookie response must never emit ETag");
  const vary = res.headers.get("Vary") || "";
  assert.ok(vary.includes("Origin") && vary.includes("Cookie") && vary.includes("Authorization"));
}

function assertGuestRevalidatingHeaders(res) {
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
  assert.equal(
    res.headers.get("CDN-Cache-Control"),
    "public, max-age=0, s-maxage=0, must-revalidate",
  );
  assert.equal(
    res.headers.get("Vercel-CDN-Cache-Control"),
    "public, s-maxage=0, must-revalidate",
  );
  assert.ok(!String(res.headers.get("Cache-Control")).includes("s-maxage=300"));
  assert.ok(!String(res.headers.get("Cache-Control")).includes("stale-while-revalidate"));
  assert.match(res.headers.get("ETag") || "", /^"[a-z0-9.-]+-[a-z0-9-]+-[0-9a-f]{24}"$/);
  const vary = res.headers.get("Vary") || "";
  assert.ok(vary.includes("Origin") && vary.includes("Cookie") && vary.includes("Authorization"));
}

describe("Phase 2 — Customer-Specific API Caching & CDN Isolation", () => {
  test("vercel.json removes static public caching on /api/config and enforces private no-store on sensitive routes", () => {
    const vercelCfg = JSON.parse(read("vercel.json"));
    const headerRules = vercelCfg.headers || [];

    const configOverride = headerRules.find((r) => r.source === "/api/config");
    assert.equal(
      configOverride,
      undefined,
      "vercel.json must not override /api/config with static public CDN headers",
    );

    for (const rule of headerRules) {
      for (const h of rule.headers || []) {
        if (h.key.toLowerCase() === "cache-control" && String(rule.source).startsWith("/api")) {
          assert.ok(
            !h.value.includes("public"),
            `API route ${rule.source} in vercel.json must not force public Cache-Control`,
          );
        }
      }
    }

    const downloadRule = headerRules.find((r) => r.source === "/app/download-file");
    assert.ok(downloadRule, "vercel.json must protect /app/download-file");
    const customerFileRule = headerRules.find((r) => r.source === "/app/customer-file/(.*)");
    assert.ok(customerFileRule, "vercel.json must protect /app/customer-file/(.*)");
  });

  test("unit invariants: shouldBypassConfigSharedCache and matchesConfigIfNoneMatch block all customer/header/unverified vectors", () => {
    const makeInput = (urlStr, headers = {}, extra = {}) => {
      const req = new Request(urlStr, { headers });
      return {
        request: req,
        url: new URL(req.url),
        verifiedShop: "shop-a.myshopify.com",
        pendingCheckDigits: "",
        themeEditorPreview: false,
        ...extra,
      };
    };

    assert.equal(
      cacheSec.shouldBypassConfigSharedCache(
        makeInput("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id="),
      ),
      false,
    );

    // Unverified App Proxy fallback must never enter shared cache
    assert.equal(
      cacheSec.shouldBypassConfigSharedCache(
        makeInput("https://app.example/api/config?shop=shop-a.myshopify.com", {}, { verifiedShop: "" }),
      ),
      true,
    );

    // Any logged_in_customer_id (numeric or malformed) bypasses shared cache
    for (const cid of ["12345", "gid://shopify/Customer/99", "unexpected-token"]) {
      assert.equal(
        cacheSec.shouldBypassConfigSharedCache(
          makeInput(
            `https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=${encodeURIComponent(cid)}`,
          ),
        ),
        true,
      );
    }

    // Authorization or Cookie headers bypass shared cache
    assert.equal(
      cacheSec.shouldBypassConfigSharedCache(
        makeInput("https://app.example/api/config?shop=shop-a.myshopify.com", {
          Authorization: "Bearer eyJ...",
        }),
      ),
      true,
    );
    assert.equal(
      cacheSec.shouldBypassConfigSharedCache(
        makeInput("https://app.example/api/config?shop=shop-a.myshopify.com", {
          Cookie: "_shopify_s=abc123",
        }),
      ),
      true,
    );

    // Conditional If-None-Match never returns true when configNoStore is true
    assert.equal(cacheSec.matchesConfigIfNoneMatch('"afy-cfg-123"', '"afy-cfg-123"', true), false);
    assert.equal(cacheSec.matchesConfigIfNoneMatch('"afy-cfg-123"', '"afy-cfg-123"', false), true);
    assert.equal(
      cacheSec.matchesConfigIfNoneMatch('W/"afy-cfg-123"', '"afy-cfg-123"', false),
      true,
    );
  });

  test("end-to-end api.config loader: guest, approved, pending, rejected, multi-customer, multi-shop, Auth/Cookie headers, ETag, and immediate post-approval read", async () => {
    const state = {
      settingsUpdatedAt: new Date("2026-12-19T10:00:00.000Z"),
      formUpdatedAt: new Date("2026-12-19T10:00:00.000Z"),
      quotaExceededByShop: {
        "shop-a.myshopify.com": false,
        "shop-b.myshopify.com": false,
      },
      planByShop: {
        "shop-a.myshopify.com": "premium",
        "shop-b.myshopify.com": "basic",
      },
      tagsByCustomerDigits: {
        "shop-a.myshopify.com::101": ["status:approved"],
        "shop-a.myshopify.com::202": ["status:pending"],
        "shop-a.myshopify.com::303": [],
        "shop-b.myshopify.com::101": [],
      },
      registrations: [
        {
          id: "reg_101",
          shop: "shop-a.myshopify.com",
          customerId: "gid://shopify/Customer/101",
          status: "approved",
          approvalState: "approved",
          registrationType: "wholesale",
          customData: {},
        },
        {
          id: "reg_202",
          shop: "shop-a.myshopify.com",
          customerId: "gid://shopify/Customer/202",
          status: "pending",
          approvalState: "pending_review",
          registrationType: "wholesale",
          customData: {},
        },
        {
          id: "reg_303",
          shop: "shop-a.myshopify.com",
          customerId: "gid://shopify/Customer/303",
          status: "denied",
          approvalState: "rejected",
          registrationType: "wholesale",
          customData: {},
        },
      ],
    };

    globalThis.__p2ConfigMock = {
      appProxy: async (request) => {
        const u = new URL(request.url);
        const shop = u.searchParams.get("shop") || "shop-a.myshopify.com";
        return {
          session: { shop },
          admin: {
            graphql: async (query, options) => {
              const source = String(query || "");
              if (source.includes("ApprovefyRegistrationIdentity") || source.includes("defaultEmailAddress")) {
                const id = String(options?.variables?.id || "");
                const digits = id.replace(/^gid:\/\/shopify\/Customer\//, "");
                return new Response(
                  JSON.stringify({
                    data: {
                      customer: {
                        id: `gid://shopify/Customer/${digits}`,
                        defaultEmailAddress: { emailAddress: `customer-${digits}@example.test` },
                      },
                    },
                  }),
                  { status: 200, headers: { "Content-Type": "application/json" } },
                );
              }
              return new Response(
                JSON.stringify({
                  data: { shop: { billingAddress: { countryCodeV2: "US" } } },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
              );
            },
          },
        };
      },
      getSettings: (shop) => ({
        shop,
        defaultLanguage: "en",
        enabledLanguages: ["en"],
        formTranslations: {},
        customerApprovalSettings: {
          approvedTag: "status:approved",
          pendingTag: "status:pending",
        },
        b2bAccessSettings: {
          checkoutProtectionMode: "require_approval",
          strictB2bMode: false,
        },
        customerAccountsSettings: {
          version: "NEW_CUSTOMER_ACCOUNTS",
        },
        updatedAt: state.settingsUpdatedAt,
      }),
      getForm: (shop) => ({
        id: `form_${shop.split(".")[0]}`,
        shop,
        name: `Wholesale (${shop})`,
        formType: "wholesale",
        enabled: true,
        isDefault: true,
        showProgressBar: true,
        fields: [
          { type: "email", label: "Email", required: true, enabled: true },
          { type: "first_name", label: "First name", required: true, enabled: true },
        ],
        updatedAt: state.formUpdatedAt,
      }),
      getPlan: (shop) => state.planByShop[shop] || "basic",
      isQuotaExceeded: (shop) => Boolean(state.quotaExceededByShop[shop]),
      getCustomerTags: (shop, digits) => state.tagsByCustomerDigits[`${shop}::${digits}`] ?? [],
      findRegistration: (where) => {
        const candidateIds = [
          ...(where?.OR || []).map((c) => c.customerId),
          ...((where?.customerId && typeof where.customerId === "object" && Array.isArray(where.customerId.in))
            ? where.customerId.in
            : []),
        ];
        return (
          state.registrations.find(
            (r) => r.shop === where.shop && candidateIds.includes(r.customerId),
          ) || null
        );
      },
    };

    try {
      const apiConfig = await loadCompiledApiConfigRoute();

      // 1. Guest request on shop-a -> revalidating cache headers + strong ETag
      const guestRes1 = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=",
        ),
      });
      assert.equal(guestRes1.status, 200);
      assertGuestRevalidatingHeaders(guestRes1);
      const guestEtagShopA = guestRes1.headers.get("ETag");
      const guestBodyA = await guestRes1.json();
      assert.equal(guestBodyA.customerAuth.experienceState, "guest");
      assert.equal(guestBodyA.customerAuth.hasApprovedTag, undefined);

      // 2. Guest conditional request with matching If-None-Match -> 304 Not Modified
      const guest304 = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=",
          { headers: { "If-None-Match": guestEtagShopA } },
        ),
      });
      assert.equal(guest304.status, 304);
      assertGuestRevalidatingHeaders(guest304);

      // 3. Different shop (shop-b) with shop-a's ETag -> MUST NOT return 304; returns shop-b payload & distinct ETag
      const guestShopB = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-b.myshopify.com&logged_in_customer_id=",
          { headers: { "If-None-Match": guestEtagShopA } },
        ),
      });
      assert.equal(guestShopB.status, 200);
      assertGuestRevalidatingHeaders(guestShopB);
      const guestEtagShopB = guestShopB.headers.get("ETag");
      assert.notEqual(guestEtagShopB, guestEtagShopA, "ETag must be strictly isolated per shop");
      const guestBodyB = await guestShopB.json();
      assert.equal(guestBodyB.id, "form_shop-b");

      // 4. Approved customer (101) on shop-a -> private no-store, NO ETag, NEVER 304 even with guest ETag
      const approvedRes = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=101",
          { headers: { "If-None-Match": guestEtagShopA } },
        ),
      });
      assert.equal(approvedRes.status, 200);
      assertPrivateNoStoreHeaders(approvedRes);
      const approvedBody = await approvedRes.json();
      assert.equal(approvedBody.customerAuth.experienceState, "approved_wholesale");
      assert.equal(approvedBody.customerAuth.hasApprovedTag, true);

      // 5. Pending customer (202) on same shop-a -> private no-store, isolated from customer 101
      const pendingRes = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=202",
          { headers: { "If-None-Match": guestEtagShopA } },
        ),
      });
      assert.equal(pendingRes.status, 200);
      assertPrivateNoStoreHeaders(pendingRes);
      const pendingBody = await pendingRes.json();
      assert.equal(pendingBody.customerAuth.experienceState, "registration_pending");
      assert.equal(pendingBody.customerAuth.hasApprovedTag, false);
      assert.equal(pendingBody.loggedInCustomerHasPendingRegistration, true);

      // 5b. Generic logged-in unregistered customer (404) -> private no-store, experienceState = authenticated_unregistered
      const unregRes = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=404",
          { headers: { "If-None-Match": guestEtagShopA } },
        ),
      });
      assert.equal(unregRes.status, 200);
      assertPrivateNoStoreHeaders(unregRes);
      const unregBody = await unregRes.json();
      assert.equal(unregBody.customerAuth.experienceState, "authenticated_unregistered");
      assert.equal(unregBody.customerAuth.hasApprovedTag, false);

      // Cold signed-in config: independent reads must start while slow I/O is
      // pending, but the response must still wait for live authorization and quota.
      const mock = globalThis.__p2ConfigMock;
      const originalPlan = mock.getPlan;
      const originalTags = mock.getCustomerTags;
      const originalQuota = mock.isQuotaExceeded;
      let releaseTags;
      let releaseQuota;
      const tagsGate = new Promise((resolve) => { releaseTags = resolve; });
      const quotaGate = new Promise((resolve) => { releaseQuota = resolve; });
      let planStarted = false;
      let marketsStarted = false;
      let quotaStarted = false;
      let completed = false;
      mock.getPlan = (shop) => { planStarted = true; return originalPlan(shop); };
      mock.getCustomerTags = () => tagsGate;
      mock.isQuotaExceeded = () => { quotaStarted = true; return quotaGate; };
      mock.getMarketCountries = () => { marketsStarted = true; return ["FR"]; };
      const parallelRead = apiConfig.loader({
        request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=404"),
      }).then((response) => { completed = true; return response; });
      try {
        await new Promise(setImmediate);
        assert.equal(planStarted, true, "plan lookup must overlap live tags");
        assert.equal(marketsStarted, true, "Markets must start before live tags resolve");
        assert.equal(quotaStarted, true, "quota must start before live tags resolve");
        assert.equal(completed, false, "must not expose config before live tags");
        releaseTags([]);
        await new Promise(setImmediate);
        assert.equal(marketsStarted, true, "Markets must overlap quota lookup");
        assert.equal(completed, false, "must still await registration quota");
        releaseQuota(false);
        const res = await parallelRead;
        assertPrivateNoStoreHeaders(res);
        const body = await res.json();
        assert.equal(body.customerAuth.experienceState, "authenticated_unregistered");
        assert.deepEqual(body.marketCountryCodes, ["FR"]);
        assert.match(res.headers.get("Server-Timing") || "", /cfg-auth;dur=\d+, cfg-gate;dur=\d+, cfg-lookup;dur=\d+, cfg-enrich;dur=\d+/);
      } finally {
        releaseTags([]);
        releaseQuota(false);
        await parallelRead;
        mock.getPlan = originalPlan;
        mock.getCustomerTags = originalTags;
        mock.isQuotaExceeded = originalQuota;
        delete mock.getMarketCountries;
      }

      // Registered customers and checkout guard requests must not start the
      // Markets enrichment, even when they share the parallel config path.
      let unusedMarketsCalls = 0;
      mock.getMarketCountries = () => { unusedMarketsCalls++; return ["FR"]; };
      try {
        const pending = await apiConfig.loader({
          request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=202"),
        });
        assert.equal((await pending.json()).customerAuth.experienceState, "registration_pending");
        const guard = await apiConfig.loader({
          request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=404&guardOnly=1"),
        });
        assert.equal((await guard.json()).customerAuth.experienceState, "authenticated_unregistered");
        assert.equal(unusedMarketsCalls, 0);
      } finally {
        delete mock.getMarketCountries;
      }

      // A failed registration DB read must never masquerade as "no registration".
      // A failed Shopify tag read must likewise never grant eligibility.
      const originalRegistrationLookup = mock.findRegistration;
      const originalCustomerTags = mock.getCustomerTags;
      const signedRequest = () => ({
        request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=404"),
      });
      try {
        mock.findRegistration = () => { throw new Error("temporary DB failure"); };
        const failedRegistration = await apiConfig.loader(signedRequest());
        assertPrivateNoStoreHeaders(failedRegistration);
        assert.equal((await failedRegistration.json()).customerAuth.experienceState, "");
        mock.findRegistration = originalRegistrationLookup;
        mock.getCustomerTags = () => null;
        const failedTags = await apiConfig.loader(signedRequest());
        assertPrivateNoStoreHeaders(failedTags);
        assert.equal((await failedTags.json()).customerAuth.experienceState, "");
      } finally {
        mock.findRegistration = originalRegistrationLookup;
        mock.getCustomerTags = originalCustomerTags;
      }
      // The same merchant-selected appearance must survive a temporary
      // settings lookup failure without the API inventing a card layout.
      const originalSettings = mock.getSettings;
      const appearanceRequest = () => apiConfig.loader({
        request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=404"),
      });
      try {
        mock.getSettings = (shop) => ({
          ...originalSettings(shop),
          themeSettings: { appearanceMode: "custom", cardLayout: "borderless", inputBorder: "#d1d5db" },
        });
        const styled = await (await appearanceRequest()).json();
        assert.equal(styled.cardLayout, "borderless");
        assert.match(styled.customCss, /--approvefy-card-border-width:\s*0px/);
        mock.getSettings = () => null;
        const missing = await (await appearanceRequest()).json();
        assert.equal(Object.hasOwn(missing, "cardLayout"), false);
        assert.equal(Object.hasOwn(missing, "customCss"), false);
      } finally {
        mock.getSettings = originalSettings;
      }

      // 6. Rejected customer (303) on same shop-a -> private no-store, isolated from 101 & 202
      const rejectedRes = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=303",
        ),
      });
      assert.equal(rejectedRes.status, 200);
      assertPrivateNoStoreHeaders(rejectedRes);
      const rejectedBody = await rejectedRes.json();
      assert.equal(rejectedBody.customerAuth.experienceState, "rejected");
      assert.equal(rejectedBody.customerAuth.hasApprovedTag, false);
      assert.equal(rejectedBody.loggedInCustomerHasPendingRegistration, false);

      // 7. Authorization & Cookie headers on guest URL -> forced private no-store & never 304
      const authHeaderRes = await apiConfig.loader({
        request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com", {
          headers: {
            Authorization: "Bearer customer-session-token",
            "If-None-Match": guestEtagShopA,
          },
        }),
      });
      assert.equal(authHeaderRes.status, 200);
      assertPrivateNoStoreHeaders(authHeaderRes);

      const cookieHeaderRes = await apiConfig.loader({
        request: new Request("https://app.example/api/config?shop=shop-a.myshopify.com", {
          headers: {
            Cookie: "_shopify_s=session123; secure_customer_sig=abc",
            "If-None-Match": guestEtagShopA,
          },
        }),
      });
      assert.equal(cookieHeaderRes.status, 200);
      assertPrivateNoStoreHeaders(cookieHeaderRes);

      // 8. Approval change followed by immediate configuration read (customer 202: pending -> approved)
      const reg202 = state.registrations.find((r) => r.id === "reg_202");
      reg202.status = "approved";
      reg202.approvalState = "approved";
      state.tagsByCustomerDigits["shop-a.myshopify.com::202"] = ["status:approved"];

      const postApprovalRes = await apiConfig.loader({
        request: new Request(
          "https://app.example/api/config?shop=shop-a.myshopify.com&logged_in_customer_id=202",
        ),
      });
      assert.equal(postApprovalRes.status, 200);
      assertPrivateNoStoreHeaders(postApprovalRes);
      const postApprovalBody = await postApprovalRes.json();
      assert.equal(postApprovalBody.customerAuth.experienceState, "approved_wholesale");
      assert.equal(postApprovalBody.customerAuth.hasApprovedTag, true);
      assert.equal(postApprovalBody.loggedInCustomerHasPendingRegistration, false);

      // 9. Basic-plan quota exhaustion on shop-b immediately invalidates shop-b guest ETag
      state.quotaExceededByShop["shop-b.myshopify.com"] = true;
      const postQuotaShopB = await apiConfig.loader({
        request: new Request("https://app.example/api/config?shop=shop-b.myshopify.com", {
          headers: { "If-None-Match": guestEtagShopB },
        }),
      });
      assert.equal(postQuotaShopB.status, 200);
      assert.notEqual(postQuotaShopB.headers.get("ETag"), guestEtagShopB);
      const postQuotaBodyB = await postQuotaShopB.json();
      assert.equal(postQuotaBodyB.registrationClosed, true);
    } finally {
      delete globalThis.__p2ConfigMock;
    }
  });
});
