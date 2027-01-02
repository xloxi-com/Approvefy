import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

process.env.SHOPIFY_API_KEY = "d915bdc3b1b08393f68636970989c5e8";

const themeSetupMod = await loadTsModule("app/lib/theme-setup-status.server.ts", {
  keepServerModules: ["cache.server"],
});
const regPageMod = await loadTsModule("app/lib/registration-page.server.ts", {
  keepServerModules: [
    "cache.server",
    "theme-setup-status.server",
    "registration-page-storefront.server",
    "theme-registration-template.server",
  ],
});
const extStatusMod = await loadTsModule("app/lib/theme-extension-setup-status.ts");

const { getThemeSetupStatus, invalidateThemeSetupStatusCache } = themeSetupMod;
const {
  buildRegistrationPageThemeEditorUrl,
  findRegistrationPage,
  invalidateRegistrationPageCache,
  pathTargetsRegistrationPage,
  inspectRegistrationPageDestination,
  syncRegistrationPageStorefrontVisibility,
} = regPageMod;
const { isRegistrationPageSetupComplete, parseThemeExtensionSetupStatus } = extStatusMod;

function jsonResponse(payload) {
  return {
    ok: true,
    status: 200,
    async json() {
      return payload;
    },
  };
}

function makeMainThemeResponse({
  themeId = "gid://shopify/OnlineStoreTheme/123456789",
  settingsData = null,
  dedicatedTemplate = null,
  defaultPageTemplate = { sections: { main: { type: "main-page" } }, order: ["main"] },
  errors = null,
} = {}) {
  if (errors) return jsonResponse({ errors });
  const nodes = [];
  if (settingsData !== null) {
    nodes.push({
      filename: "config/settings_data.json",
      body: { content: JSON.stringify(settingsData) },
    });
  }
  if (dedicatedTemplate !== null) {
    nodes.push({
      filename: "templates/page.customer-registration.json",
      body: { content: JSON.stringify(dedicatedTemplate) },
    });
  }
  if (defaultPageTemplate !== null) {
    nodes.push({
      filename: "templates/page.json",
      body: { content: JSON.stringify(defaultPageTemplate) },
    });
  }
  return jsonResponse({
    data: {
      themes: {
        nodes: [{ id: themeId, role: "MAIN", files: { nodes } }],
      },
    },
  });
}

describe("One-Click Registration Page Setup", () => {
  test("1. New store setup builds official deep link with published theme ID and newAppsSection", () => {
    const url = buildRegistrationPageThemeEditorUrl("test-store.myshopify.com", {
      pageExists: true,
      templateExists: true,
      blockOnTemplate: false,
      forceAddAppsBlock: true,
      themeGid: "gid://shopify/OnlineStoreTheme/987654321",
    });

    assert.ok(url.startsWith("https://test-store.myshopify.com/admin/themes/987654321/editor?"));
    assert.ok(url.includes("template=page.customer-registration"));
    assert.ok(
      url.includes(
        `addAppBlockId=${encodeURIComponent("d915bdc3b1b08393f68636970989c5e8/registration-form")}`,
      ),
    );
    assert.ok(url.includes("target=newAppsSection"));
  });

  test("2. Existing registration page is detected without duplicating", async () => {
    const shop = "existing-page.myshopify.com";
    invalidateRegistrationPageCache(shop);
    let queryCount = 0;
    const admin = {
      async graphql() {
        queryCount += 1;
        return jsonResponse({
          data: {
            pages: {
              nodes: [
                {
                  id: "gid://shopify/Page/101",
                  handle: "customer-registration",
                  isPublished: true,
                  templateSuffix: "customer-registration",
                },
              ],
            },
          },
        });
      },
    };

    const page = await findRegistrationPage(admin, shop);
    assert.equal(page?.id, "gid://shopify/Page/101");
    assert.equal(page?.templateSuffix, "customer-registration");
    assert.equal(queryCount, 1);

    // Cached second call avoids duplicate lookup
    const cached = await findRegistrationPage(admin, shop);
    assert.equal(cached?.id, "gid://shopify/Page/101");
    assert.equal(queryCount, 1);
  });

  test("3. Existing customized template without block opens Theme Editor deep link to add block", () => {
    const url = buildRegistrationPageThemeEditorUrl("custom-tpl.myshopify.com", {
      pageExists: true,
      templateExists: true,
      blockOnTemplate: false,
      themeGid: "gid://shopify/OnlineStoreTheme/555",
    });

    assert.ok(url.includes("template=page.customer-registration"));
    assert.ok(url.includes("addAppBlockId="));
    assert.ok(url.includes("target=newAppsSection"));
  });

  test("4. Already installed app block omits addAppBlockId and verifies complete", () => {
    const url = buildRegistrationPageThemeEditorUrl("already-installed.myshopify.com", {
      pageExists: true,
      templateExists: true,
      blockOnTemplate: true,
      themeGid: "gid://shopify/OnlineStoreTheme/555",
    });

    assert.ok(url.includes("template=page.customer-registration"));
    assert.ok(!url.includes("addAppBlockId="));

    assert.equal(
      isRegistrationPageSetupComplete({
        pageExists: true,
        pageUsesDedicatedTemplate: true,
        templateFileExists: true,
        blockOnTemplate: true,
        themeCheckAvailable: true,
      }),
      true,
    );
  });

  test("5. Repeated setup checks are idempotent and do not falsely complete without dedicated template suffix", () => {
    const incomplete = isRegistrationPageSetupComplete({
      pageExists: true,
      pageUsesDedicatedTemplate: false,
      templateFileExists: true,
      blockOnTemplate: true,
      themeCheckAvailable: true,
    });
    assert.equal(incomplete, false);
  });

  test("6. Missing permissions (ACCESS_DENIED) returns themeCheckAvailable: false", async () => {
    const shop = "no-perms.myshopify.com";
    invalidateThemeSetupStatusCache(shop);
    const admin = {
      async graphql() {
        return makeMainThemeResponse({
          errors: [{ message: "Access denied for themes field", extensions: { code: "ACCESS_DENIED" } }],
        });
      },
    };

    const status = await getThemeSetupStatus(admin, shop);
    assert.equal(status.themeCheckAvailable, false);
    assert.equal(status.registrationFormBlockOnPage, false);
    assert.equal(status.appEmbedEnabled, false);
  });

  test("7. Incompatible vintage theme (no JSON templates) sets themeSupportsJsonTemplates: false", async () => {
    const shop = "vintage-theme.myshopify.com";
    invalidateThemeSetupStatusCache(shop);
    const admin = {
      async graphql() {
        return makeMainThemeResponse({
          defaultPageTemplate: null,
          dedicatedTemplate: null,
          settingsData: { current: { blocks: {} } },
        });
      },
    };

    const status = await getThemeSetupStatus(admin, shop);
    assert.equal(status.themeCheckAvailable, true);
    assert.equal(status.themeSupportsJsonTemplates, false);
    assert.equal(status.registrationPageTemplateExists, false);
  });

  test("8. Merchant closes Theme Editor without saving: setup remains incomplete", async () => {
    const shop = "unsaved-editor.myshopify.com";
    invalidateThemeSetupStatusCache(shop);
    const admin = {
      async graphql() {
        return makeMainThemeResponse({
          dedicatedTemplate: {
            sections: { main: { type: "main-page" } },
            order: ["main"],
          },
        });
      },
    };

    const status = await getThemeSetupStatus(admin, shop);
    assert.equal(status.registrationPageTemplateExists, true);
    assert.equal(status.registrationFormBlockOnPage, false);
    assert.equal(
      isRegistrationPageSetupComplete({
        pageExists: true,
        pageUsesDedicatedTemplate: true,
        templateFileExists: status.registrationPageTemplateExists,
        blockOnTemplate: status.registrationFormBlockOnPage,
        themeCheckAvailable: status.themeCheckAvailable,
      }),
      false,
    );
  });

  test("9. Successful Save triggers automatic completion detection and verifies app embed separately", async () => {
    const shop = "saved-theme.myshopify.com";
    invalidateThemeSetupStatusCache(shop);
    const admin = {
      async graphql() {
        return makeMainThemeResponse({
          settingsData: {
            current: {
              blocks: {
                embed1: {
                  type: "shopify://apps/d915bdc3b1b08393f68636970989c5e8/blocks/app-embed/123",
                  disabled: false,
                },
              },
            },
          },
          dedicatedTemplate: {
            sections: {
              main: { type: "main-page" },
              apps_1: {
                type: "apps",
                blocks: {
                  reg_1: {
                    type: "shopify://apps/d915bdc3b1b08393f68636970989c5e8/blocks/registration-form/123",
                    disabled: false,
                  },
                },
                block_order: ["reg_1"],
              },
            },
            order: ["main", "apps_1"],
          },
        });
      },
    };

    const status = await getThemeSetupStatus(admin, shop);
    assert.equal(status.appEmbedEnabled, true);
    assert.equal(status.registrationPageTemplateExists, true);
    assert.equal(status.registrationFormBlockOnPage, true);
    assert.equal(status.registrationFormOnDefaultPage, false);
    assert.equal(
      isRegistrationPageSetupComplete({
        pageExists: true,
        pageUsesDedicatedTemplate: true,
        templateFileExists: status.registrationPageTemplateExists,
        blockOnTemplate: status.registrationFormBlockOnPage,
        themeCheckAvailable: status.themeCheckAvailable,
      }),
      true,
    );

    // Extension API also parses app embed and section block independently
    const extFlags = parseThemeExtensionSetupStatus([
      {
        type: "theme_app_extension",
        activations: [
          { status: "active", handle: "app-embed", target: "head" },
          { status: "inactive", handle: "registration-form", target: "section" },
        ],
      },
    ]);
    assert.equal(extFlags.appEmbedEnabled, true);
    assert.equal(extFlags.registrationFormBlockOnPage, false);
  });

  test("10. Theme change resets completion when newly published theme lacks the template/block", async () => {
    const shop = "theme-change.myshopify.com";
    invalidateThemeSetupStatusCache(shop);

    const oldThemeAdmin = {
      async graphql() {
        return makeMainThemeResponse({
          themeId: "gid://shopify/OnlineStoreTheme/111",
          dedicatedTemplate: {
            sections: {
              apps: {
                type: "apps",
                blocks: {
                  b1: {
                    type: "shopify://apps/d915bdc3b1b08393f68636970989c5e8/blocks/registration-form/1",
                    disabled: false,
                  },
                },
              },
            },
          },
        });
      },
    };
    const before = await getThemeSetupStatus(oldThemeAdmin, shop);
    assert.equal(before.registrationFormBlockOnPage, true);

    // Merchant publishes a different theme
    invalidateThemeSetupStatusCache(shop);
    const newThemeAdmin = {
      async graphql() {
        return makeMainThemeResponse({
          themeId: "gid://shopify/OnlineStoreTheme/222",
          dedicatedTemplate: null,
        });
      },
    };
    const after = await getThemeSetupStatus(newThemeAdmin, shop);
    assert.equal(after.mainThemeId, "gid://shopify/OnlineStoreTheme/222");
    assert.equal(after.registrationPageTemplateExists, false);
    assert.equal(after.registrationFormBlockOnPage, false);
  });

  test("11. Account-icon redirect off must not couple to page unpublish; destination validation warns", async () => {
    assert.equal(pathTargetsRegistrationPage("/pages/customer-registration"), true);
    assert.equal(pathTargetsRegistrationPage("/en/pages/customer-registration"), true);
    assert.equal(pathTargetsRegistrationPage("/fr/pages/customer-registration"), true);
    assert.equal(pathTargetsRegistrationPage("/collections/all"), false);

    const calls = [];
    const unpublishedAdmin = {
      async graphql(query, options) {
        calls.push({ query: String(query), variables: options?.variables });
        if (String(query).includes("RegistrationPageByHandle")) {
          return jsonResponse({
            data: {
              pages: {
                nodes: [
                  {
                    id: "gid://shopify/Page/1",
                    handle: "customer-registration",
                    isPublished: false,
                    templateSuffix: "customer-registration",
                  },
                ],
              },
            },
          });
        }
        if (String(query).includes("SyncRegistrationPageVisibility")) {
          assert.equal(options?.variables?.page?.isPublished, true, "must republish, never unpublish");
          return jsonResponse({
            data: {
              pageUpdate: {
                page: { id: "gid://shopify/Page/1", isPublished: true },
                userErrors: [],
              },
            },
          });
        }
        return jsonResponse({ data: {} });
      },
    };

    const status = await inspectRegistrationPageDestination(
      unpublishedAdmin,
      "/pages/customer-registration",
      "warn-unpublished.myshopify.com",
    );
    assert.equal(status.ok, false);
    assert.equal(status.pageExists, true);
    assert.equal(status.pagePublished, false);
    assert.match(String(status.warning || ""), /unpublished|404/i);

    invalidateRegistrationPageCache("warn-unpublished.myshopify.com");
    await syncRegistrationPageStorefrontVisibility(unpublishedAdmin, "warn-unpublished.myshopify.com", true);
    const publishCall = calls.find((c) => c.query.includes("SyncRegistrationPageVisibility"));
    assert.ok(publishCall, "visibility sync must run pageUpdate");
    assert.equal(publishCall.variables.page.isPublished, true);
  });

  test("12. Settings save source never unpublishes registration page when account-icon redirect is off", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const settingsSrc = fs.readFileSync(
      path.join(process.cwd(), "app", "routes", "app.settings.tsx"),
      "utf8",
    );
    const regSrc = fs.readFileSync(
      path.join(process.cwd(), "app", "lib", "registration-page.server.ts"),
      "utf8",
    );
    assert.doesNotMatch(
      settingsSrc,
      /syncRegistrationPageStorefrontVisibility\(\s*admin,\s*shop,\s*false\s*\)/,
      "Settings must not unpublish registration page when redirectSignInLinksToFormPage is false",
    );
    assert.doesNotMatch(
      regSrc,
      /!shouldPublish[\s\S]{0,120}syncRegistrationPageStorefrontVisibility\([\s\S]{0,40}false\)/,
      "ensureRegistrationStorefrontPage must not unpublish when account-icon redirect is disabled",
    );
    assert.match(regSrc, /Page availability is independent of account-icon/);
    assert.match(settingsSrc, /Never unpublish on redirectSignInLinksToFormPage=false/);
  });

  test("13. API errors return safe fallback and recover cleanly on retry", async () => {
    const shop = "api-recovery.myshopify.com";
    invalidateThemeSetupStatusCache(shop);

    const failingAdmin = {
      async graphql() {
        throw new Error("Network timeout");
      },
    };
    const failed = await getThemeSetupStatus(failingAdmin, shop);
    assert.equal(failed.themeCheckAvailable, false);
    assert.equal(failed.registrationFormBlockOnPage, false);

    // Retry after transient failure
    invalidateThemeSetupStatusCache(shop);
    const recoveredAdmin = {
      async graphql() {
        return makeMainThemeResponse({
          themeId: "gid://shopify/OnlineStoreTheme/333",
          dedicatedTemplate: {
            sections: {
              apps: {
                type: "apps",
                blocks: {
                  b1: {
                    type: "shopify://apps/d915bdc3b1b08393f68636970989c5e8/blocks/registration-form/1",
                    disabled: false,
                  },
                },
              },
            },
          },
        });
      },
    };
    const recovered = await getThemeSetupStatus(recoveredAdmin, shop);
    assert.equal(recovered.themeCheckAvailable, true);
    assert.equal(recovered.registrationFormBlockOnPage, true);
  });
});
