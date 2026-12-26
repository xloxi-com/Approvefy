import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const PREVIEW_API_KEY = "d45d785991a477fcd9ce2bdca1d1d691";
const LOCAL_API_KEY = "d915bdc3b1b08393f68636970989c5e8";

const extStatus = await loadTsModule("app/lib/theme-extension-setup-status.ts");
const themeSetup = await loadTsModule("app/lib/theme-setup-status.server.ts", {
  keepServerModules: ["cache.server"],
});
const embedNav = await loadTsModule("app/lib/shopify-embed-navigation.ts");
const routeError = await loadTsModule("app/lib/route-error.ts");

/** Published TEST theme observed during hosted preview QA (Preview embed OFF, local embed ON). */
const observedSettingsData = {
  current: {
    blocks: {
      preview_embed: {
        type: "shopify://apps/approvefy-preview/blocks/app-embed/01a2939f-0d7f-7126-a918-0f77848ad58e",
        disabled: true,
      },
      local_embed: {
        type: "shopify://apps/approvefy/blocks/app-embed/019dee22-b1c3-7c17-a586-74db1c7ae006",
        disabled: false,
      },
    },
  },
};
const observedRegistrationTemplate = {
  sections: {
    main: { type: "main-page" },
    approvefy_apps: {
      type: "apps",
      blocks: {
        approvefy_registration_form: {
          type: "shopify://apps/approvefy/blocks/registration-form/019dee22-b1c3-7c17-a586-74db1c7ae006",
          disabled: false,
        },
      },
      block_order: ["approvefy_registration_form"],
    },
  },
  order: ["main", "approvefy_apps"],
};

const PREVIEW_REG_BLOCK =
  "shopify://apps/approvefy-preview/blocks/registration-form/01a2939f-0d7f-7126-a918-0f77848ad58e";

/** TEST theme after switching to Preview: merchant added the block inside Horizon's main section. */
const previewOnlySettingsData = {
  current: {
    blocks: {
      preview_embed: { ...observedSettingsData.current.blocks.preview_embed, disabled: false },
      local_embed: { ...observedSettingsData.current.blocks.local_embed, disabled: true },
    },
  },
};
const horizonMainSectionTemplate = {
  sections: {
    main: {
      type: "main-page",
      blocks: { approvefy_preview_registration_form_t3bgVD: { type: PREVIEW_REG_BLOCK } },
      block_order: ["approvefy_preview_registration_form_t3bgVD"],
    },
  },
  order: ["main"],
};

function themeAdmin({ appHandle, settingsData, dedicatedTemplate }) {
  return {
    async graphql(query) {
      assert.match(String(query), /currentAppInstallation/);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              currentAppInstallation: { app: { handle: appHandle } },
              themes: {
                nodes: [
                  {
                    id: "gid://shopify/OnlineStoreTheme/1",
                    name: "Horizon",
                    role: "MAIN",
                    files: {
                      nodes: [
                        { filename: "config/settings_data.json", body: { content: JSON.stringify(settingsData) } },
                        {
                          filename: "templates/page.customer-registration.json",
                          body: { content: JSON.stringify(dedicatedTemplate) },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          };
        },
      };
    },
  };
}

describe("theme app identity (Preview vs local Approvefy)", () => {
  test("parses app block types", () => {
    assert.deepEqual(
      extStatus.parseAppBlockType("shopify://apps/approvefy-preview/blocks/app-embed/01a2939f"),
      { appSegment: "approvefy-preview", blockHandle: "app-embed", extensionUid: "01a2939f" },
    );
    assert.equal(extStatus.parseAppBlockType("main-page"), null);
    assert.equal(extStatus.parseAppBlockType(undefined), null);
  });

  test("matches only the current app handle or API key, never a prefix or another app", () => {
    const preview = { appHandle: "approvefy-preview", apiKey: PREVIEW_API_KEY };
    const local = { appHandle: "approvefy", apiKey: LOCAL_API_KEY };
    const m = extStatus.blockTypeMatchesApprovefyBlock;
    const previewEmbed = "shopify://apps/approvefy-preview/blocks/app-embed/01a2939f";
    const localEmbed = "shopify://apps/approvefy/blocks/app-embed/019dee22";

    assert.equal(m(previewEmbed, "app-embed", preview), true);
    assert.equal(m(localEmbed, "app-embed", preview), false);
    assert.equal(m(previewEmbed, "app-embed", local), false);
    assert.equal(m(localEmbed, "app-embed", local), true);
    assert.equal(m(`shopify://apps/${PREVIEW_API_KEY}/blocks/app-embed/x`, "app-embed", preview), true);
    assert.equal(m("shopify://apps/other-app/blocks/app-embed/x", "app-embed", preview), false);
    assert.equal(m("shopify://apps/registration-form/blocks/app-embed", "app-embed", preview), false);
    assert.equal(m(previewEmbed, "registration-form", preview), false);
    assert.equal(m(previewEmbed, "app-embed", {}), false);
  });

  test("Preview Home: local embed/block ON + Preview embed OFF reports both steps incomplete", async () => {
    const prevKey = process.env.SHOPIFY_API_KEY;
    process.env.SHOPIFY_API_KEY = PREVIEW_API_KEY;
    try {
      const shop = "identity-preview.myshopify.com";
      themeSetup.invalidateThemeSetupStatusCache(shop);
      const status = await themeSetup.getThemeSetupStatus(
        themeAdmin({
          appHandle: "approvefy-preview",
          settingsData: observedSettingsData,
          dedicatedTemplate: observedRegistrationTemplate,
        }),
        shop,
      );
      assert.equal(status.themeCheckAvailable, true);
      assert.equal(status.appEmbedEnabled, false, "local app embed must not satisfy Preview");
      assert.equal(status.registrationPageTemplateExists, true);
      assert.equal(status.registrationFormBlockOnPage, false, "local block must not satisfy Preview");
    } finally {
      process.env.SHOPIFY_API_KEY = prevKey;
      extStatus.resetResolvedThemeAppHandleForTests();
    }
  });

  test("Local Home on the same theme still sees its own embed and block", async () => {
    const prevKey = process.env.SHOPIFY_API_KEY;
    process.env.SHOPIFY_API_KEY = LOCAL_API_KEY;
    try {
      const shop = "identity-local.myshopify.com";
      themeSetup.invalidateThemeSetupStatusCache(shop);
      const status = await themeSetup.getThemeSetupStatus(
        themeAdmin({
          appHandle: "approvefy",
          settingsData: observedSettingsData,
          dedicatedTemplate: observedRegistrationTemplate,
        }),
        shop,
      );
      assert.equal(status.appEmbedEnabled, true);
      assert.equal(status.registrationFormBlockOnPage, true);
    } finally {
      process.env.SHOPIFY_API_KEY = prevKey;
      extStatus.resetResolvedThemeAppHandleForTests();
    }
  });

  test("Preview Home: Preview block inside Horizon main-page section counts as added", async () => {
    const prevKey = process.env.SHOPIFY_API_KEY;
    process.env.SHOPIFY_API_KEY = PREVIEW_API_KEY;
    try {
      const shop = "identity-preview-main.myshopify.com";
      themeSetup.invalidateThemeSetupStatusCache(shop);
      const status = await themeSetup.getThemeSetupStatus(
        themeAdmin({
          appHandle: "approvefy-preview",
          settingsData: previewOnlySettingsData,
          dedicatedTemplate: horizonMainSectionTemplate,
        }),
        shop,
      );
      assert.equal(status.appEmbedEnabled, true);
      assert.equal(status.registrationPageTemplateExists, true);
      assert.equal(status.registrationFormBlockOnPage, true);
    } finally {
      process.env.SHOPIFY_API_KEY = prevKey;
      extStatus.resetResolvedThemeAppHandleForTests();
    }
  });

  test("template scan ignores disabled blocks, disabled sections and other apps' blocks", () => {
    const preview = { appHandle: "approvefy-preview", apiKey: PREVIEW_API_KEY };
    const scan = (template) => extStatus.scanRegistrationTemplateBlocks(template, preview);
    const withBlock = (sectionPatch, blockPatch = {}) => ({
      sections: {
        main: {
          type: "main-page",
          ...sectionPatch,
          blocks: { b: { type: PREVIEW_REG_BLOCK, ...blockPatch } },
        },
      },
    });

    assert.deepEqual(scan(horizonMainSectionTemplate), {
      activeBlocks: 1,
      inAppsSection: false,
      inOtherSection: true,
    });
    assert.equal(scan(withBlock({}, { disabled: true })).activeBlocks, 0);
    assert.equal(scan(withBlock({ disabled: true })).activeBlocks, 0);
    assert.equal(scan(observedRegistrationTemplate).activeBlocks, 0, "local block is not Preview's");
    assert.equal(
      scan({
        sections: {
          main: { type: "main-page", blocks: { a: { type: PREVIEW_REG_BLOCK } } },
          apps: { type: "apps", blocks: { b: { type: PREVIEW_REG_BLOCK } } },
        },
      }).activeBlocks,
      2,
    );
    assert.equal(scan(null).activeBlocks, 0);
    assert.equal(scan({ sections: "x" }).activeBlocks, 0);
  });

  test("template writer keeps a main-section block and never adds a duplicate", async () => {
    const prevKey = process.env.SHOPIFY_API_KEY;
    process.env.SHOPIFY_API_KEY = PREVIEW_API_KEY;
    const writer = await loadTsModule("app/lib/theme-registration-template.server.ts");
    const queries = [];
    const admin = {
      async graphql(query) {
        const q = String(query);
        queries.push(q);
        assert.doesNotMatch(q, /mutation/i, "no theme write when the block already exists");
        const data = /ApprovefyMainThemeId/.test(q)
          ? {
              currentAppInstallation: { app: { handle: "approvefy-preview" } },
              themes: { nodes: [{ id: "gid://shopify/OnlineStoreTheme/1" }] },
            }
          : {
              theme: {
                files: {
                  nodes: [
                    {
                      filename: "templates/page.customer-registration.json",
                      body: { content: JSON.stringify(horizonMainSectionTemplate) },
                    },
                  ],
                },
              },
            };
        return { ok: true, status: 200, async json() { return { data }; } };
      },
    };
    try {
      const status = await writer.ensureRegistrationPageThemeTemplate(admin, { quick: true });
      assert.equal(status.templateExists, true);
      assert.equal(status.blockOnTemplate, true);
      assert.equal(status.created, false);
      assert.match(queries[0], /currentAppInstallation/, "app handle resolved before matching");
    } finally {
      process.env.SHOPIFY_API_KEY = prevKey;
      extStatus.resetResolvedThemeAppHandleForTests();
    }
  });

  test("theme writers never match another app's blocks by substring", () => {
    const template = read("app/lib/theme-registration-template.server.ts");
    const embed = read("app/lib/theme-app-embed.server.ts");
    assert.doesNotMatch(template, /\.includes\(REGISTRATION_FORM_BLOCK_HANDLE\)/);
    assert.doesNotMatch(read("app/lib/theme-extension-setup-status.ts"), /startsWith\("shopify:\/\/apps\/"\)/);
    assert.match(embed, /currentAppInstallation/);
    assert.match(read("app/lib/theme-setup-status.server.ts"), /currentAppInstallation/);
  });
});

describe("Workers SSR stream timeout", () => {
  test("abort timer is cancellable and cleared once rendering settles", () => {
    const src = read("app/entry.server.workers.tsx");
    assert.doesNotMatch(src, /signal:\s*AbortSignal\.timeout\(/);
    assert.match(src, /signal: abortController\.signal/);
    assert.match(src, /body\.allReady\.then\(settleRender, settleRender\)/);
    assert.match(src, /clearTimeout\(abortTimer\)/);
    assert.match(src, /if \(renderSettled\) return;/);
  });
});

describe("storefront config isolation between Approvefy apps", () => {
  test("Liquid reads app-owned ($app) config before the shared merchant namespace", () => {
    const files = {
      "extensions/registration-form/snippets/price-visibility-early.liquid": "price_visibility",
      "extensions/registration-form/snippets/checkout-guard-early.liquid": "checkout_guard",
      "extensions/registration-form/blocks/header-register.liquid": "checkout_guard",
      "extensions/registration-form/snippets/registration-form-embed.liquid": "storefront_form",
      "extensions/registration-form/snippets/approvefy-storefront-form.liquid": "storefront_form",
    };
    for (const [rel, key] of Object.entries(files)) {
      const src = read(rel);
      const appIdx = src.search(new RegExp(`app\\.metafields\\[['"]\\$app:approvefy['"]\\]\\.${key}`));
      const shopIdx = src.indexOf(`shop.metafields.approvefy.${key}`);
      assert.ok(appIdx >= 0, `${rel} reads $app:approvefy.${key}`);
      assert.ok(shopIdx > appIdx, `${rel} must only fall back to shop.metafields.approvefy.${key}`);
    }
  });
});

describe("embedded Form Builder navigation and auth recovery", () => {
  test("form links keep embed params and route params, drop session tokens", () => {
    const current = new URLSearchParams(
      "shop=test-kqnmlfaz.myshopify.com&host=abc&embedded=1&id_token=secret&shopify-reload=%2Fapp",
    );
    const href = embedNav.mergeEmbedParamsForAppHref("/app/form-builder?formId=form%201", current);
    const url = new URL(href, "https://example.test");
    assert.equal(url.pathname, "/app/form-builder");
    assert.equal(url.searchParams.get("formId"), "form 1");
    assert.equal(url.searchParams.get("shop"), "test-kqnmlfaz.myshopify.com");
    assert.equal(url.searchParams.get("host"), "abc");
    assert.equal(url.searchParams.get("embedded"), "1");
    assert.equal(url.searchParams.has("id_token"), false);
    assert.equal(url.searchParams.has("shopify-reload"), false);
  });

  test("reload URL re-enters embedded auth only for a valid shop", () => {
    const target = embedNav.buildEmbeddedReloadUrl({
      pathname: "/app/form-builder",
      search: "?formId=abc&id_token=stale",
      bridgeShop: "test-kqnmlfaz.myshopify.com",
    });
    const url = new URL(target, "https://example.test");
    assert.equal(url.searchParams.get("formId"), "abc");
    assert.equal(url.searchParams.get("shop"), "test-kqnmlfaz.myshopify.com");
    assert.equal(url.searchParams.get("embedded"), "1");
    assert.ok(url.searchParams.get("host"), "host derived from shop");
    assert.equal(url.searchParams.has("id_token"), false);

    assert.equal(
      embedNav.buildEmbeddedReloadUrl({ pathname: "/app", search: "", bridgeShop: "evil.example.com" }),
      null,
    );
    assert.equal(embedNav.buildEmbeddedReloadUrl({ pathname: "/app", search: "" }), null);
  });

  test("automatic recovery runs once per URL within the loop-guard window", () => {
    const t = "/app/form-builder?formId=1";
    const now = 1_000_000;
    assert.equal(embedNav.shouldAttemptEmbeddedRecovery(t, null, now), true);
    const prev = JSON.stringify({ target: t, at: now - 1_000 });
    assert.equal(embedNav.shouldAttemptEmbeddedRecovery(t, prev, now), false);
    assert.equal(embedNav.shouldAttemptEmbeddedRecovery("/app/other", prev, now), true);
    assert.equal(
      embedNav.shouldAttemptEmbeddedRecovery(t, prev, now + embedNav.EMBED_RECOVERY_WINDOW_MS),
      true,
    );
    assert.equal(embedNav.shouldAttemptEmbeddedRecovery(t, "not-json", now), true);
  });

  test("Shopify bounce responses (status 200) never render as a bare status page", () => {
    const bounce = {
      status: 200,
      statusText: "",
      internal: false,
      data: '<script data-api-key="x" src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>',
    };
    assert.equal(routeError.isShopifyAppBridgeDocumentError(bounce), true);
    assert.equal(routeError.needsEmbeddedSessionRecovery(bounce), true);
    assert.equal(routeError.shopifyBoundaryHtml(bounce), bounce.data);
    assert.equal(routeError.shopifyBoundaryHtml(new Error("x")), "Handling response");
  });

  test("auth-aware boundaries replace boundary.error (minified constructor.name check)", () => {
    for (const rel of [
      "app/routes/app.tsx",
      "app/routes/app.customers.$id.tsx",
      "app/routes/app.settings.email.$kind.tsx",
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /boundary\.error\(/, rel);
      assert.match(src, /<ShopifyAuthBoundary error=\{error\} \/>/, rel);
    }
    const rootSrc = read("app/root.tsx");
    assert.match(rootSrc, /<ShopifyAuthBoundary error=\{error\} \/>/);
    assert.doesNotMatch(rootSrc, /throw error;/);

    const formConfig = read("app/routes/app.form-config.tsx");
    assert.doesNotMatch(formConfig, /navigate\(`\/app\/form-builder\?formId=/);
    assert.doesNotMatch(formConfig, /href=\{`\/app\/form-builder/);
    assert.match(formConfig, /mergeEmbedParamsForAppHref/);
  });

  test("customer detail: unknown or deleted id renders not-found instead of a 500", () => {
    const src = read("app/routes/app.customers.$id.tsx");
    // The loader reports failures as { errorKey }; guards written for { error } let the page read
    // registration fields off the error payload during render.
    assert.match(src, /\| \{ errorKey: "missingIdOrShop" \| "customerNotFound" \| "loadDetailsFailed" \}/);
    assert.doesNotMatch(src, /"error" in data/);
    assert.doesNotMatch(src, /return \{ error:/);
    assert.match(src, /if \(!data \|\| "errorKey" in data\) \{/);
  });
});
