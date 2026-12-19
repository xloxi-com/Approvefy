/* eslint-disable no-console */
"use strict";

const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

async function main() {
  const q = await adminGraphql({
    query: `query {
      customer(id: "gid://shopify/Customer/9677356400687") {
        id
        tags
        metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
          value
        }
      }
    }`,
  });
  console.log(JSON.stringify(q.graphql?.data || q.graphql, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
