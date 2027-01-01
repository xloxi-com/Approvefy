#!/usr/bin/env node
/**
 * Read-only Local Preview theme validator.
 *
 * Checks the Shopify CLI development theme served at http://127.0.0.1:9293.
 * Never writes theme files, never publishes, and never targets the MAIN theme.
 *
 * Usage:
 *   node scripts/staging/validate-local-preview-theme.mjs
 *   node scripts/staging/validate-local-preview-theme.mjs --graphiql-key=<cli-graphiql-key>
 */
import fs from "node:fs";

const PREVIEW_ORIGIN = process.env.APPROVEFY_LOCAL_PREVIEW_ORIGIN || "http://127.0.0.1:9293";
const EXPECTED_DEV_THEME_ID = "161700347951";
const MAIN_THEME_ID = "161549811759";
const STORE = "test-kqnmlfaz.myshopify.com";

function arg(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : "";
}

function markers(html) {
  const themeMatch =
    html.match(/Shopify\.theme\s*=\s*\{[^}]*id:\s*(\d+)/) ||
    html.match(/"theme_id":(\d+)/) ||
    html.match(/themeId["']?\s*[:=]\s*["']?(\d+)/);
  return {
    themeId: themeMatch ? themeMatch[1] : null,
    approvefy: (html.match(/approvefy/gi) || []).length,
    appEmbed: (html.match(/__APPROVEFY_APP_EMBED_ENABLED/g) || []).length,
    registrationRoot: (html.match(/data-approvefy-registration-block/g) || []).length,
    snapshot: (html.match(/data-approvefy-storefront-snapshot/g) || []).length,
    registrationJs: (html.match(/registration-form\.js/g) || []).length,
    guestGuard: (html.match(/guest-checkout-guard/g) || []).length,
    priceVisibility: (html.match(/price-visibility/g) || []).length,
    checkoutEarly: (html.match(/checkout-guard-early/g) || []).length,
  };
}

async function get(url) {
  const response = await fetch(url, { redirect: "manual" });
  const body = await response.text();
  return { status: response.status, location: response.headers.get("location"), body };
}

async function graphiql(key, query, variables) {
  const endpoints = [
    `http://localhost:3457/graphiql/graphql.json?key=${key}`,
    `http://[::1]:3457/graphiql/graphql.json?key=${key}`,
  ];
  let lastError = null;
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables }),
      });
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("GraphiQL unavailable");
}

const report = {
  at: new Date().toISOString(),
  previewOrigin: PREVIEW_ORIGIN,
  expectedDevelopmentThemeId: EXPECTED_DEV_THEME_ID,
  mainThemeId: MAIN_THEME_ID,
  store: STORE,
  pages: {},
  themeFiles: null,
  missing: [],
  editor: {
    themeId: EXPECTED_DEV_THEME_ID,
    editorUrl: `https://${STORE}/admin/themes/${EXPECTED_DEV_THEME_ID}/editor`,
    registrationPreviewUrl: `${PREVIEW_ORIGIN}/pages/customer-registration`,
    requiredSteps: [
      "Open the App Ext. Host development theme editor, not the MAIN Horizon theme.",
      "Enable the Approvefy Preview app embed and keep the preview proxy path /apps/customer-approval-preview.",
      "Create or assign the customer-registration page template.",
      "Add the Registration Form app block to that template.",
    ],
  },
};

for (const path of ["/", "/pages/customer-registration", "/collections/all"]) {
  const page = await get(`${PREVIEW_ORIGIN}${path}`);
  report.pages[path] = {
    status: page.status,
    markers: markers(page.body),
  };
}

const home = report.pages["/"];
const registration = report.pages["/pages/customer-registration"];
if (home.markers.themeId && home.markers.themeId !== EXPECTED_DEV_THEME_ID) {
  report.missing.push(
    `Local Preview is serving theme ${home.markers.themeId}, expected development theme ${EXPECTED_DEV_THEME_ID}.`,
  );
}
if (home.markers.themeId === MAIN_THEME_ID) {
  report.missing.push("Local Preview is serving the MAIN theme. Stop and do not modify MAIN.");
}
if (!home.markers.appEmbed) report.missing.push("Development theme is missing the Approvefy app embed.");
if (!registration.markers.registrationRoot) {
  report.missing.push("Registration page is missing the Registration Form block.");
}
if (!registration.markers.snapshot) {
  report.missing.push("Registration page is missing the Liquid snapshot payload.");
}
if (!registration.markers.registrationJs) {
  report.missing.push("Registration page is missing registration-form.js.");
}

const graphiqlKey = arg("graphiql-key") || process.env.SHOPIFY_GRAPHIQL_KEY || "";
if (graphiqlKey) {
  const files = await graphiql(
    graphiqlKey,
    `query ThemeFiles($id: ID!, $filenames: [String!]!) {
      theme(id: $id) {
        id
        name
        role
        files(filenames: $filenames, first: 10) {
          nodes { filename }
        }
      }
    }`,
    {
      id: `gid://shopify/OnlineStoreTheme/${EXPECTED_DEV_THEME_ID}`,
      filenames: ["config/settings_data.json", "templates/page.customer-registration.json"],
    },
  );
  const theme = files?.data?.theme || null;
  const present = new Set((theme?.files?.nodes || []).map((node) => node.filename));
  report.themeFiles = {
    id: theme?.id || null,
    name: theme?.name || null,
    role: theme?.role || null,
    hasSettings: present.has("config/settings_data.json"),
    hasRegistrationTemplate: present.has("templates/page.customer-registration.json"),
    errors: files?.errors || null,
  };
  if (theme?.role === "MAIN") {
    report.missing.push("Refusing MAIN theme inspection as a Local Preview target.");
  }
  if (!present.has("templates/page.customer-registration.json")) {
    report.missing.push("Development theme is missing templates/page.customer-registration.json.");
  }
}

report.ok = report.missing.length === 0;
const out = arg("out");
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 2);
