/* eslint-disable no-console */
"use strict";

const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

async function main() {
  // Remove the investigative grant write so the customer is not left with active evidence.
  const res = await adminGraphql({
    query: `mutation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id value }
        userErrors { field message }
      }
    }`,
    variables: {
      metafields: [
        {
          ownerId: "gid://shopify/Customer/9677356400687",
          namespace: "$app:approvefy",
          key: "b2b_checkout_grants",
          type: "json",
          value: JSON.stringify({ v: 1, grants: [], tombstoneRev: 1 }),
        },
      ],
    },
  });
  console.log(JSON.stringify(res.graphql, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
