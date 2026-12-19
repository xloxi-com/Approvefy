import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { assertSafeDevEnvironment, extractArgValue } = require("./dev-safety-guard.cjs");

const argv = process.argv.slice(2);

/**
 * Evaluates whether `diag-theme-template.mjs` is permitted to inspect or write to a theme.
 * Exported for automated safety testing without contacting Prisma or Shopify.
 */
export function evaluateDiagThemeSafety(env = process.env, cliArgs = []) {
  const errors = [];
  const shop = (extractArgValue(cliArgs, ["--shop"]) || env.SHOPIFY_SHOP || "").trim().toLowerCase();
  const devStoreAllowlist = (env.APPROVEFY_DEV_STORE || "").trim().toLowerCase();
  const allowWriteFlag = cliArgs.includes("--allow-theme-write");
  const allowWriteEnv = (env.APPROVEFY_ALLOW_DIAG_THEME_WRITE || "").trim() === "1";

  if (!shop || !shop.endsWith(".myshopify.com")) {
    errors.push(
      'Explicit development target shop is required via --shop=<dev-store>.myshopify.com or SHOPIFY_SHOP (no implicit default store).'
    );
  }
  if (!devStoreAllowlist || shop !== devStoreAllowlist) {
    errors.push(
      `Target shop "${shop || "<unset>"}" does not match APPROVEFY_DEV_STORE="${devStoreAllowlist || "<unset>"}". Refusing to access unverified store.`
    );
  }

  const writesAuthorized = allowWriteFlag && allowWriteEnv;
  if (allowWriteFlag && !allowWriteEnv) {
    errors.push(
      "Theme write flag (--allow-theme-write) also requires APPROVEFY_ALLOW_DIAG_THEME_WRITE=1."
    );
  }

  return { ok: errors.length === 0, shop, writesAuthorized, errors };
}

async function main() {
  assertSafeDevEnvironment({ mode: "diag-theme", argv });
  const targetCheck = evaluateDiagThemeSafety(process.env, argv);
  if (!targetCheck.ok) {
    console.error("\n[APPROVEFY SAFETY GUARD] Blocked diag-theme-template.mjs:\n");
    for (const err of targetCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const shop = targetCheck.shop;
  const prisma = new PrismaClient();
  try {
    const session = await prisma.session.findFirst({
      where: { shop, isOnline: false },
      orderBy: { expires: "desc" },
    });
    if (!session?.accessToken) {
      console.log("NO_OFFLINE_TOKEN", { shop });
      return;
    }
    console.log("SCOPE", session.scope);
    console.log("HAS_WRITE_THEMES", (session.scope || "").includes("write_themes"));

    const themesRes = await fetch(`https://${shop}/admin/api/2025-10/themes.json`, {
      headers: { "X-Shopify-Access-Token": session.accessToken },
    });
    const themesJson = await themesRes.json();
    const main = themesJson.themes?.find((t) => t.role === "main");
    console.log("MAIN_THEME", main?.id, main?.name);

    if (!main?.id) return;

    if (!targetCheck.writesAuthorized) {
      console.log(
        "READ_ONLY_MODE: Theme write operations skipped. Pass --allow-theme-write with APPROVEFY_ALLOW_DIAG_THEME_WRITE=1 on a verified dev store to test writes."
      );
      return;
    }

    const templatePath = path.join(
      process.cwd(),
      "theme/approvefy-registration/templates/page.customer-registration.json",
    );
    const value = fs.readFileSync(templatePath, "utf8");

    const putRes = await fetch(
      `https://${shop}/admin/api/2025-10/themes/${main.id}/assets.json`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": session.accessToken,
        },
        body: JSON.stringify({
          asset: { key: "templates/page.customer-registration.json", value },
        }),
      },
    );
    const putText = await putRes.text();
    console.log("REST_PUT_STATUS", putRes.status);
    console.log("REST_PUT_BODY", putText.slice(0, 500));

    for (const ver of ["2024-10", "2024-07", "2024-04"]) {
      const r = await fetch(
        `https://${shop}/admin/api/${ver}/themes/${main.id}/assets.json`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": session.accessToken,
          },
          body: JSON.stringify({
            asset: { key: "templates/page.customer-registration.json", value },
          }),
        },
      );
      const t = await r.text();
      console.log(`REST_${ver}`, r.status, t.slice(0, 200));
    }

    const gqlRes = await fetch(`https://${shop}/admin/api/2025-10/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": session.accessToken,
      },
      body: JSON.stringify({
        query: `mutation($themeId: ID!, $files: [ThemeFilesCopyFileInput!]!) {
          themeFilesCopy(themeId: $themeId, files: $files) {
            copiedThemeFiles { filename }
            userErrors { message }
          }
        }`,
        variables: {
          themeId: `gid://shopify/OnlineStoreTheme/${main.id}`,
          files: [
            {
              srcFilename: "templates/page.json",
              dstFilename: "templates/page.customer-registration.json",
            },
          ],
        },
      }),
    });
    const gqlJson = await gqlRes.json();
    console.log("COPY_RESULT", JSON.stringify(gqlJson, null, 2).slice(0, 800));
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

if (isDirectRun) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
