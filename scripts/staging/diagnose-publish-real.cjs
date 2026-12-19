/**
 * Call publishStorefrontFormSnapshot against the preview store using the
 * real DB form + offline session. Captures sanitized result.
 */
"use strict";

const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { PrismaClient } = require("@prisma/client");

const SHOP = "test-kqnmlfaz.myshopify.com";
const API_VERSION = "2026-10";
const REPO = path.resolve(__dirname, "..", "..");

function sanitize(msg) {
  return String(msg || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED_TOKEN]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED_JWT]")
    .slice(0, 1000);
}

async function main() {
  const prisma = new PrismaClient();
  const session = await prisma.session.findFirst({
    where: { shop: SHOP, isOnline: false },
  });
  if (!session?.accessToken) {
    console.log(JSON.stringify({ ok: false, error: "No offline session" }));
    await prisma.$disconnect();
    process.exit(1);
  }
  const token = session.accessToken;
  await prisma.$disconnect();

  const admin = {
    async graphql(query, options) {
      const url = `https://${SHOP}/admin/api/${API_VERSION}/graphql.json`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({
          query: String(query).replace(/^#graphql\s*/m, ""),
          variables: options?.variables,
        }),
      });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        async json() {
          try {
            return JSON.parse(text);
          } catch (e) {
            throw new Error(sanitize(e.message) + " bodyLen=" + text.length);
          }
        },
        async text() {
          return text;
        },
      };
    },
  };

  require("tsx/cjs/api").register();
  const mod = require(path.join(REPO, "app/lib/storefront-form-snapshot.server.ts"));
  const publish = mod.publishStorefrontFormSnapshot;
  if (typeof publish !== "function") {
    const url = pathToFileURL(path.join(REPO, "app/lib/storefront-form-snapshot.server.ts")).href;
    const esm = await import(url);
    const result = await esm.publishStorefrontFormSnapshot(admin, SHOP, { force: true });
    console.log(
      JSON.stringify(
        {
          phase: "publishStorefrontFormSnapshot",
          ok: result.ok,
          skipped: result.skipped || false,
          revision: result.revision || null,
          bytes: result.bytes || null,
          shopDualWriteOk: result.shopDualWriteOk,
          warnings: result.warnings || null,
          error: result.ok ? null : sanitize(result.error),
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = await publish(admin, SHOP, { force: true });
  console.log(
    JSON.stringify(
      {
        phase: "publishStorefrontFormSnapshot",
        ok: result.ok,
        skipped: result.skipped || false,
        revision: result.revision || null,
        bytes: result.bytes || null,
        shopDualWriteOk: result.shopDualWriteOk,
        warnings: result.warnings || null,
        error: result.ok ? null : sanitize(result.error),
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, thrown: sanitize(e.message) }, null, 2));
  process.exit(1);
});
