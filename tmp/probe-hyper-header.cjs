/* eslint-disable no-console */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

const HYPER_ID = "gid://shopify/OnlineStoreTheme/160362922031";
const HORIZON_MAIN_ID = "gid://shopify/OnlineStoreTheme/161549811759";
const OUT = path.join(__dirname, "hyper-header-probe.json");

function summarize(nodes) {
  return (nodes || []).map((n) => {
    const content = n.body?.content || "";
    const matches = [];
    const re = /<shopify-account\b[^>]*(?:\/>|>[\s\S]*?<\/shopify-account>)/gi;
    let m;
    while ((m = re.exec(content)) && matches.length < 4) {
      matches.push(m[0].replace(/\s+/g, " ").slice(0, 360));
    }
    return {
      filename: n.filename,
      size: content.length,
      hasShopifyAccount: /shopify-account/i.test(content),
      hasRoutesAccount: /routes\.account_url|routes\.account_login_url|\/account\/login/i.test(content),
      matches,
      lines: content
        .split(/\r?\n/)
        .map((line, idx) => ({ n: idx + 1, line: line.trim() }))
        .filter(({ line }) =>
          /shopify-account|account_url|account_login|customer_authentication|header__icon--account|Sign in|Register|customer.accounts/i.test(
            line,
          ),
        )
        .slice(0, 60),
      contentPreview: content.slice(0, 2500),
    };
  });
}

async function readFiles(themeId, filenames) {
  const result = await adminGraphql({
    query: `query ThemeFiles($id: ID!, $filenames: [String!]!) {
      theme(id: $id) {
        id
        name
        files(filenames: $filenames, first: 50) {
          nodes {
            filename
            body { ... on OnlineStoreThemeFileBodyText { content } }
          }
          userErrors { code filename }
        }
      }
    }`,
    variables: { id: themeId, filenames },
  });
  const g = result.graphql || {};
  return {
    httpStatus: result.httpStatus,
    path: result.path,
    errors: g.errors,
    themeId: g.data?.theme?.id,
    themeName: g.data?.theme?.name,
    userErrors: g.data?.theme?.files?.userErrors || [],
    files: summarize(g.data?.theme?.files?.nodes),
  };
}

async function main() {
  const filenames = [
    "sections/header.liquid",
    "sections/header-group.json",
    "snippets/header-actions.liquid",
    "snippets/header-icons.liquid",
    "snippets/account-icon.liquid",
    "snippets/header-customer.liquid",
    "snippets/customer-account.liquid",
    "snippets/icon-account.liquid",
    "snippets/account.liquid",
    "blocks/_header-account.liquid",
    "blocks/header-account.liquid",
    "layout/theme.liquid",
    "config/settings_data.json",
  ];

  const hyper = await readFiles(HYPER_ID, filenames);
  const horizon = await readFiles(HORIZON_MAIN_ID, [
    "sections/header.liquid",
    "sections/header-group.json",
    "snippets/header-actions.liquid",
    "blocks/_header-account.liquid",
    "layout/theme.liquid",
  ]);

  // Pull full Hyper header.liquid / header-group if present
  const interesting = (hyper.files || []).filter(
    (f) => f.size > 0 && (f.hasShopifyAccount || f.hasRoutesAccount || /header/i.test(f.filename)),
  );

  const out = { hyper, horizon, interesting };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(
    JSON.stringify(
      {
        hyper: {
          httpStatus: hyper.httpStatus,
          path: hyper.path,
          themeName: hyper.themeName,
          errors: hyper.errors,
          userErrors: hyper.userErrors,
          files: (hyper.files || []).map((f) => ({
            filename: f.filename,
            size: f.size,
            hasShopifyAccount: f.hasShopifyAccount,
            hasRoutesAccount: f.hasRoutesAccount,
            matches: f.matches,
            lines: f.lines.slice(0, 25),
          })),
        },
        horizon: {
          httpStatus: horizon.httpStatus,
          themeName: horizon.themeName,
          errors: horizon.errors,
          files: (horizon.files || []).map((f) => ({
            filename: f.filename,
            size: f.size,
            hasShopifyAccount: f.hasShopifyAccount,
            hasRoutesAccount: f.hasRoutesAccount,
            matches: f.matches,
            lines: f.lines.slice(0, 25),
          })),
        },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
