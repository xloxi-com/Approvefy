import assert from "node:assert/strict";
import test from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const { fetchActiveMarketCountryCodes } = await loadTsModule("app/lib/shopify-market-countries.server.ts");

function page(code, hasNextPage, endCursor) {
  return new Response(JSON.stringify({ data: { markets: {
    nodes: [{ regions: { nodes: [{ code }] } }],
    pageInfo: { hasNextPage, endCursor },
  } } }));
}

test("Markets follows advancing cursors and caches complete results only", async () => {
  const cursors = [];
  const admin = { graphql: async (_query, { variables }) => {
    cursors.push(variables.cursor);
    return variables.cursor === null ? page("FR", true, "next") : page("DE", false, null);
  } };
  assert.deepEqual(await fetchActiveMarketCountryCodes(admin, "markets-complete.myshopify.com"), ["DE", "FR"]);
  assert.deepEqual(cursors, [null, "next"]);
  assert.deepEqual(await fetchActiveMarketCountryCodes(admin, "markets-complete.myshopify.com"), ["DE", "FR"]);
  assert.equal(cursors.length, 2);
});

test("Markets stops malformed or repeated pagination without caching a partial result", async () => {
  for (const cursor of [null, "repeat"]) {
    const shop = `markets-malformed-${cursor}.myshopify.com`;
    let calls = 0;
    const admin = { graphql: async () => {
      calls++;
      assert.ok(calls <= 2, "must stop before requesting the same cursor again");
      return page("FR", true, cursor);
    } };
    assert.equal(await fetchActiveMarketCountryCodes(admin, shop), null);
    assert.equal(calls, cursor === null ? 1 : 2);
    assert.deepEqual(await fetchActiveMarketCountryCodes({ graphql: async () => page("DE", false, null) }, shop), ["DE"]);
  }
});
