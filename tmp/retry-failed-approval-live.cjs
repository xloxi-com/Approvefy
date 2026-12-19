/* eslint-disable no-console */
"use strict";

/**
 * Live retry of the failed company approval on isolated staging only.
 * sendNotification: false — no customer email.
 */
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
const REG_ID = "cmxdo8ti00009ux9o9kdddbup";
const SHOP = "test-kqnmlfaz.myshopify.com";

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });

  // Build admin client compatible with engine (Response-like graphql)
  const admin = {
    async graphql(query, options) {
      const result = await adminGraphql({
        query,
        variables: options?.variables,
      });
      return {
        ok: true,
        status: 200,
        async json() {
          return result.graphql;
        },
        async text() {
          return JSON.stringify(result.graphql);
        },
      };
    },
  };

  const { pathToFileURL } = require("url");
  const { createRequire } = require("module");
  // Use dynamic import of compiled path via loadTs helper pattern from tests
  const { register } = require("node:module");
  // Prefer calling through shopify-company approveCompanyRegistration via tsx-less load
  const loadTs = require("../tests/lib/load-ts.cjs");
  // Fallback: use node's experimental - actually use the project's loadTsModule from mjs via spawn

  console.log("Use engine via child process instead");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
