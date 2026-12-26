/**
 * Sanitized Server-Timing helpers. No credentials, PII, or GraphQL variables.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const timing = await loadTsModule("app/lib/request-timing.server.ts", {
  keepServerModules: ["request-timing.server", "runtime.server"],
});

test("classifies first embedded open and in-app navigation without reading shop data", () => {
  const embed = new Request("https://example.invalid/app?appLoadId=abc&shop=demo.myshopify.com", {
    headers: { "sec-fetch-dest": "document" },
  });
  const nav = new Request("https://example.invalid/app/customers.data", {
    headers: { "sec-fetch-dest": "empty" },
  });
  assert.equal(timing.classifyRequestNav(embed), "embed");
  assert.equal(timing.classifyRequestNav(nav), "app");
});

test("Server-Timing header contains durations and counts only", async () => {
  timing.resetRequestTimingForTests();
  await timing.runWithRequestTiming(
    new Request("https://example.invalid/app?appLoadId=1", {
      headers: { "sec-fetch-dest": "document" },
    }),
    async () => {
      timing.recordPrismaQuery(4.2);
      timing.recordGraphqlCall(11.5);
      await timing.timeAsync("authMs", async () => undefined);
      const header = timing.formatServerTimingHeader();
      assert.match(header, /auth;dur=/);
      assert.match(header, /prisma;dur=4\.2;desc="n=1"/);
      assert.match(header, /gql;dur=11\.5;desc="n=1"/);
      assert.match(header, /boot;desc="cold"/);
      assert.match(header, /nav;desc="embed"/);
      assert.doesNotMatch(header, /myshopify|token|secret|email|@|variables/i);
    },
  );

  await timing.runWithRequestTiming(
    new Request("https://example.invalid/app/customers.data", {
      headers: { "sec-fetch-dest": "empty" },
    }),
    async () => {
      const warm = timing.formatServerTimingHeader();
      assert.match(warm, /boot;desc="warm"/);
      assert.match(warm, /nav;desc="app"/);
    },
  );
});

test("existing route Server-Timing is preserved when instrumentation is appended", () => {
  timing.resetRequestTimingForTests();
  timing.runWithRequestTiming(new Request("https://example.invalid/app"), () => {
    const headers = new Headers({ "Server-Timing": "db;dur=9" });
    timing.applyServerTimingHeaders(headers);
    timing.applyServerTimingHeaders(headers);
    const header = headers.get("Server-Timing") || "";
    assert.match(header, /^db;dur=9, app;dur=/);
    assert.equal(header.match(/boot;desc=/g)?.length, 1);
  });
});

test("timing stores stay isolated across sequential Node requests", async () => {
  timing.resetRequestTimingForTests();
  const first = new Request("https://example.invalid/app?appLoadId=1", {
    headers: { "sec-fetch-dest": "document" },
  });
  const second = new Request("https://example.invalid/app/customers.data", {
    headers: { "sec-fetch-dest": "empty" },
  });

  timing.beginRequestTiming(first);
  timing.recordPrismaQuery(3);
  const firstHeader = timing.formatServerTimingHeader();
  assert.match(firstHeader, /nav;desc="embed"/);
  assert.match(firstHeader, /prisma;dur=3;desc="n=1"/);

  timing.beginRequestTiming(second);
  const secondHeader = timing.formatServerTimingHeader();
  assert.match(secondHeader, /nav;desc="app"/);
  assert.match(secondHeader, /prisma;dur=0;desc="n=0"/);
  assert.match(secondHeader, /boot;desc="warm"/);
});

test("nested request timing reuses the active store instead of creating a late empty one", async () => {
  timing.resetRequestTimingForTests();
  const outer = new Request("https://example.invalid/app", {
    headers: { "sec-fetch-dest": "document" },
  });
  const inner = new Request("https://example.invalid/app");
  await timing.runWithRequestTiming(outer, async () => {
    timing.recordPrismaQuery(8);
    await timing.runWithRequestTiming(inner, async () => {
      const header = timing.formatServerTimingHeader();
      assert.match(header, /prisma;dur=8;desc="n=1"/);
      assert.match(header, /boot;desc="cold"/);
    });
  });
});
