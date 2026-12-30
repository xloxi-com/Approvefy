import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

// Mirrors @shopify/shopify-app-react-router: an invalid, tampered or >90 s old App Proxy
// signature makes `authenticate.public.appProxy` throw `new Response(undefined, { status: 400 })`.
const rejectingShopify = `
export const authenticate = { public: { appProxy: async () => { throw new Response(undefined, { status: 400, statusText: "Bad Request" }); } } };
`;
const crashingShopify = `
export const authenticate = { public: { appProxy: async () => { throw new Error("database unavailable"); } } };
`;
const refreshFailedShopify = `
export const authenticate = { public: { appProxy: async () => { throw new Response(undefined, { status: 500, statusText: "Internal Server Error" }); } } };
`;
const analyticsEnabled = `
export const ANALYTICS_INGEST_MAX_BODY_BYTES = 2048;
export const isAnalyticsCollectionEnabled = () => true;
export const isAnalyticsEventType = () => true;
export const ingestAnalyticsEvent = async () => { throw new Error("must not be reached"); };
`;

const routes = [
  { file: "app/routes/api.config.tsx", handler: "loader", url: "/api/config?shop=s.myshopify.com", softFail: (b) => b.error === "Failed to load config" },
  { file: "app/routes/api.check-phone.tsx", handler: "loader", url: "/api/check-phone?shop=s.myshopify.com&phone=1", softFail: (b) => b.taken === false && !b.error },
  { file: "app/routes/api.analytics-session.tsx", handler: "action", url: "/api/analytics-session", method: "POST", softFail: (b) => b.collected === false },
];

async function call(route, shopifyStub) {
  const mod = await loadTsModule(route.file, {
    stubs: { "shopify.server": shopifyStub, "registration-analytics-session.server": analyticsEnabled },
  });
  const request = new Request(`https://app.example${route.url}`, { method: route.method || "GET", body: route.method ? "{}" : undefined });
  return mod[route.handler]({ request, params: {}, context: {} });
}

for (const route of routes) {
  test(`${route.file} returns Shopify's App Proxy signature rejection instead of a 200 soft-fail`, async () => {
    const res = await call(route, rejectingShopify);
    assert.equal(res.status, 400);
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    const body = await res.json();
    assert.equal(route.softFail(body), false);
  });

  test(`${route.file} keeps its soft-fail for non-authentication errors`, async () => {
    const res = await call(route, crashingShopify);
    assert.equal(res.status, 200);
    assert.equal(route.softFail(await res.json()), true);
  });

  test(`${route.file} returns storefront-safe JSON when offline token refresh throws Response 500`, async () => {
    const res = await call(route, refreshFailedShopify);
    assert.equal(res.status, route.file.endsWith("api.config.tsx") ? 200 : 409);
    assert.match(res.headers.get("content-type") || "", /application\/json/);
    const body = await res.json();
    assert.equal(typeof body, "object");
    assert.ok(res.status < 500);
  });
}
