"use strict";
const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  const s = await prisma.session.findFirst({
    where: { shop: "test-kqnmlfaz.myshopify.com", isOnline: false },
  });
  const token = s.accessToken;
  const shop = s.shop;
  const sessionScope = s.scope;
  await prisma.$disconnect();

  const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({
      query: `{ currentAppInstallation { accessScopes { handle } } }`,
    }),
  });
  const json = await res.json();
  const granted = (json.data?.currentAppInstallation?.accessScopes || [])
    .map((x) => x.handle)
    .sort();
  const needed = ["read_validations", "write_validations"];
  console.log(
    JSON.stringify(
      {
        sessionScope,
        installationScopes: granted,
        validation: {
          read: granted.includes("read_validations"),
          write: granted.includes("write_validations"),
          missing: needed.filter((n) => !granted.includes(n)),
        },
        companies: {
          read: granted.includes("read_companies"),
          write: granted.includes("write_companies"),
        },
        markets: granted.includes("read_markets"),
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
