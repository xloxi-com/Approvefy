import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const isCloudflareBuild = process.env.APPROVEFY_RUNTIME === "cloudflare";
const previewBillingFlag = ["1", "true", "yes"].includes(
  String(process.env.APPROVEFY_PREVIEW_TEST_BILLING || "")
    .trim()
    .toLowerCase(),
);
const previewClientId = "d45d785991a477fcd9ce2bdca1d1d691";
const isIsolatedLocalPreviewBilling =
  String(process.env.APPROVEFY_DEV_ENV || "")
    .trim()
    .toLowerCase() === "local" &&
  previewBillingFlag &&
  String(process.env.SHOPIFY_API_KEY || process.env.SHOPIFY_CLIENT_ID || "").trim() ===
    previewClientId;
const isPreviewBillingBuild =
  process.env.APPROVEFY_PREVIEW_BUILD === "1" || isIsolatedLocalPreviewBilling;

function previewTestBillingIsolation(): Plugin {
  const stubServer = path.resolve(repoRoot, "app/lib/preview-test-billing.stub.server.ts");
  const stubPanel = path.resolve(repoRoot, "app/components/PreviewTestModePanel.stub.tsx");
  return {
    name: "approvefy-preview-test-billing-isolation",
    enforce: "pre",
    resolveId(source) {
      if (isPreviewBillingBuild) return null;
      if (
        source.endsWith("/preview-test-billing.server") ||
        source.endsWith("\\preview-test-billing.server") ||
        source.endsWith("/preview-test-billing.server.ts") ||
        source.endsWith("\\preview-test-billing.server.ts") ||
        source === "./preview-test-billing.server" ||
        source === "../lib/preview-test-billing.server"
      ) {
        return stubServer;
      }
      if (
        source.endsWith("/PreviewTestModePanel") ||
        source.endsWith("\\PreviewTestModePanel") ||
        source.endsWith("/PreviewTestModePanel.tsx") ||
        source.endsWith("\\PreviewTestModePanel.tsx") ||
        source === "../components/PreviewTestModePanel"
      ) {
        return stubPanel;
      }
      return null;
    },
  };
}

function cloudflareRuntimeAliases(): Plugin {
  const workersEntry = path.resolve(repoRoot, "app/entry.server.workers.tsx");
  const workersShopifyAdapter = path.resolve(
    repoRoot,
    "app/lib/shopify-cf-adapter.server.ts",
  );
  const prismaWasmClient = path.resolve(
    repoRoot,
    "node_modules/.prisma/client/wasm.js",
  );
  const prismaWasmLoader = path.resolve(
    repoRoot,
    "node_modules/.prisma/client/wasm-worker-loader.mjs",
  );
  const sharpStub = path.resolve(repoRoot, "app/lib/sharp-workers-stub.ts");

  return {
    name: "approvefy-cloudflare-runtime-aliases",
    enforce: "pre",
    resolveId(source) {
      // Client bundles must keep browser-safe React Router resolution.
      if (this.environment?.name === "client") return null;
      if (
        source === "@shopify/shopify-app-react-router/adapters/node" ||
        source.endsWith("/adapters/node")
      ) {
        return workersShopifyAdapter;
      }
      if (
        source.endsWith("/app/entry.server.tsx") ||
        source.endsWith("\\app\\entry.server.tsx") ||
        source === "./entry.server" ||
        source === "./entry.server.tsx" ||
        source.endsWith("/entry.server") ||
        source.endsWith("/entry.server.tsx")
      ) {
        return workersEntry;
      }
      // Prisma's default CJS entry resolves to the native Node engine. Workers
      // must bundle the wasm client generated with engineType = "client".
      if (
        source === ".prisma/client/default" ||
        source === ".prisma/client" ||
        source === ".prisma/client/index" ||
        source === "@prisma/client" ||
        source === "@prisma/client/default"
      ) {
        return prismaWasmClient;
      }
      if (source === "#wasm-engine-loader" || source === "#wasm-compiler-loader") {
        return prismaWasmLoader;
      }
      if (source === "sharp") {
        return sharpStub;
      }
      return null;
    },
  };
}

// Related: https://github.com/remix-run/remix/issues/2835#issuecomment-1144102176
// Replace the HOST env var with SHOPIFY_APP_URL so that it doesn't break the Vite server.
// The CLI will eventually stop passing in HOST,
// so we can remove this workaround after the next major release.
if (
  process.env.HOST &&
  (!process.env.SHOPIFY_APP_URL ||
    process.env.SHOPIFY_APP_URL === process.env.HOST)
) {
  process.env.SHOPIFY_APP_URL = process.env.HOST;
  delete process.env.HOST;
}

const host = new URL(process.env.SHOPIFY_APP_URL || "http://localhost")
  .hostname;

let hmrConfig;
if (host === "localhost") {
  hmrConfig = {
    protocol: "ws",
    host: "localhost",
    port: 64999,
    clientPort: 64999,
  };
} else {
  hmrConfig = {
    protocol: "wss",
    host: host,
    port: parseInt(process.env.FRONTEND_PORT!) || 8002,
    clientPort: 443,
  };
}

export default defineConfig({
  server: {
    allowedHosts: [host],
    cors: {
      preflightContinue: true,
    },
    port: Number(process.env.PORT || 3000),
    hmr: hmrConfig,
    fs: {
      // See https://vitejs.dev/config/server-options.html#server-fs-allow for more information
      allow: ["app", "node_modules"],
    },
  },
  define: {
    "process.env.APPROVEFY_PREVIEW_BUILD": JSON.stringify(
      isPreviewBillingBuild ? "1" : "0",
    ),
  },
  plugins: [
    previewTestBillingIsolation(),
    // Cloudflare plugin must run before reactRouter() and only on the Workers build.
    ...(isCloudflareBuild
      ? [
          cloudflare({ viteEnvironment: { name: "ssr" } }),
          cloudflareRuntimeAliases(),
        ]
      : []),
    reactRouter(),
    tsconfigPaths(),
  ],
  build: {
    assetsInlineLimit: 0,
    target: "es2022",
    cssMinify: true,
    cssCodeSplit: true,
    sourcemap: false,
    reportCompressedSize: false,
    modulePreload: { polyfill: true },
    rollupOptions: {
      output: {
        // Function-based splitting: object keys fail for packages without a "." export
        // (e.g. @shopify/shopify-app-react-router breaks Vercel builds).
        manualChunks: (id) => {
          if (!id.includes("node_modules")) return;
          // Stylesheet `?url` imports must stay with their importer; grouping them into the
          // Polaris chunk would make every page download Polaris React JS.
          if (/\.css($|\?)/.test(id)) return;
          if (
            id.includes("react-dom") ||
            id.includes("node_modules/react/") ||
            id.includes("react-router")
          ) {
            return "vendor";
          }
          if (id.includes("@shopify/polaris")) {
            return "polaris";
          }
          if (id.includes("@shopify/app-bridge") || id.includes("@shopify/shopify-app")) {
            return "shopify-bridge";
          }
          if (id.includes("@dnd-kit")) return "dnd";
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      "@shopify/app-bridge-react",
      "@shopify/polaris",
      "@prisma/client",
      "react",
      "react-dom",
    ],
    esbuildOptions: {
      target: "es2020",
    },
  },
}) satisfies UserConfig;
