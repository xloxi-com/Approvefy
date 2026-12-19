/* eslint-disable no-console */
"use strict";

require("dotenv").config();
const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

async function main() {
  const result = await adminGraphql({
    query: `query {
      theme(id: "gid://shopify/OnlineStoreTheme/161549811759") {
        name
        files(filenames: ["config/settings_data.json"], first: 1) {
          nodes {
            body { ... on OnlineStoreThemeFileBodyText { content } }
          }
        }
      }
    }`,
  });
  const content = result.graphql?.data?.theme?.files?.nodes?.[0]?.body?.content || "";
  const lower = content.toLowerCase();
  const idx = lower.indexOf("approvefy");
  const idx2 = lower.indexOf("registration-form");
  const blocks = [];
  const re = /"type"\s*:\s*"shopify:\/\/apps\/[^"]+"/g;
  let m;
  while ((m = re.exec(content)) && blocks.length < 40) blocks.push(m[0]);
  console.log(
    JSON.stringify(
      {
        httpStatus: result.httpStatus,
        size: content.length,
        approvefyIdx: idx,
        registrationFormIdx: idx2,
        aroundApprovefy:
          idx >= 0 ? content.slice(Math.max(0, idx - 180), idx + 500).replace(/\s+/g, " ") : null,
        aroundRegistration:
          idx2 >= 0
            ? content.slice(Math.max(0, idx2 - 180), idx2 + 500).replace(/\s+/g, " ")
            : null,
        appBlocks: blocks,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
