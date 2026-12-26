import {
  APP_EMBED_BLOCK_HANDLE,
  blockTypeMatchesApprovefyBlock,
  currentThemeAppIdentity,
  setResolvedThemeAppHandle,
} from "./theme-extension-setup-status";
import {
  isThemeFileWriteCurrentlyDenied,
  upsertThemeFileByFilename,
} from "./theme-registration-template.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

const SETTINGS_DATA_FILE = "config/settings_data.json";
const APP_EMBED_BLOCK_ID = "approvefy_app_embed";
const DEFAULT_EXTENSION_UID = "3652577f-2032-d1e3-5a01-bb879c40fe5c31a53853";

function stripJsonComments(raw: string): string {
  return raw.replace(/\/\*[\s\S]*?\*\//g, "").trim();
}

function decodeThemeFileBody(body: { content?: string; contentBase64?: string } | undefined): string {
  if (!body) return "";
  if (typeof body.content === "string" && body.content.length > 0) return body.content;
  if (typeof body.contentBase64 === "string" && body.contentBase64.length > 0) {
    try {
      return Buffer.from(body.contentBase64, "base64").toString("utf8");
    } catch {
      return "";
    }
  }
  return "";
}

function appEmbedBlockType(): string {
  const { appHandle, apiKey } = currentThemeAppIdentity();
  const appSegment = appHandle || apiKey || "";
  const extensionUid =
    (process.env.SHOPIFY_REGISTRATION_EXTENSION_UID || "").trim() ||
    DEFAULT_EXTENSION_UID;
  if (appSegment && extensionUid) {
    return `shopify://apps/${appSegment}/blocks/${APP_EMBED_BLOCK_HANDLE}/${extensionUid}`;
  }
  return `shopify://apps/registration-form/blocks/${APP_EMBED_BLOCK_HANDLE}`;
}

function appEmbedBlockPayload(): {
  type: string;
  disabled: boolean;
  settings: Record<string, never>;
} {
  // Theme Editor schema is guidance-only; Admin metafields own configuration.
  return {
    type: appEmbedBlockType(),
    disabled: false,
    settings: {},
  };
}

function readSettingsBlocks(settingsData: Record<string, unknown>): Record<string, unknown> | null {
  const current = settingsData.current as Record<string, unknown> | undefined;
  if (current?.blocks && typeof current.blocks === "object") {
    return current.blocks as Record<string, unknown>;
  }
  if (settingsData.blocks && typeof settingsData.blocks === "object") {
    return settingsData.blocks as Record<string, unknown>;
  }
  return null;
}

function settingsBlocksRoot(
  settingsData: Record<string, unknown>,
): Record<string, unknown> {
  if (!settingsData.current || typeof settingsData.current !== "object") {
    settingsData.current = {};
  }
  const current = settingsData.current as Record<string, unknown>;
  if (!current.blocks || typeof current.blocks !== "object") {
    current.blocks = {};
  }
  return current.blocks as Record<string, unknown>;
}

function hasActiveAppEmbedInSettings(settingsData: Record<string, unknown> | null): boolean {
  if (!settingsData) return false;
  const blocks = readSettingsBlocks(settingsData);
  if (!blocks) return false;
  for (const block of Object.values(blocks)) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (
      blockTypeMatchesApprovefyBlock(b.type, APP_EMBED_BLOCK_HANDLE) &&
      b.disabled !== true
    ) {
      return true;
    }
  }
  return false;
}

function mergeAppEmbedIntoSettingsData(settingsRaw: string): string | null {
  try {
    const parsed = JSON.parse(stripJsonComments(settingsRaw)) as Record<string, unknown>;
    const blocks = settingsBlocksRoot(parsed);
    const payload = appEmbedBlockPayload();

    let existingKey: string | null = null;
    for (const [key, block] of Object.entries(blocks)) {
      if (!block || typeof block !== "object") continue;
      if (blockTypeMatchesApprovefyBlock((block as Record<string, unknown>).type, APP_EMBED_BLOCK_HANDLE)) {
        existingKey = key;
        break;
      }
    }

    if (existingKey) {
      const existing = blocks[existingKey] as Record<string, unknown>;
      blocks[existingKey] = {
        ...existing,
        ...payload,
        type: typeof existing.type === "string" ? existing.type : payload.type,
        settings: {
          ...(typeof existing.settings === "object" && existing.settings
            ? (existing.settings as Record<string, unknown>)
            : {}),
          ...payload.settings,
        },
      };
    } else {
      blocks[APP_EMBED_BLOCK_ID] = payload;
    }

    // Compact JSON — settings_data can be large; pretty-print slows the upsert.
    return JSON.stringify(parsed);
  } catch (error) {
    console.warn("[ThemeAppEmbed] mergeAppEmbedIntoSettingsData failed:", error);
    return null;
  }
}

/** One GraphQL round-trip: MAIN theme id + settings_data.json body. */
async function readMainThemeSettingsData(
  admin: AdminGraphqlClient,
): Promise<{ themeId: string; raw: string } | null> {
  const res = await admin.graphql(
    `#graphql
    query ApprovefyMainThemeSettingsData($filenames: [String!]!) {
      currentAppInstallation {
        app {
          handle
        }
      }
      themes(first: 1, roles: [MAIN]) {
        nodes {
          id
          files(filenames: $filenames) {
            nodes {
              filename
              body {
                ... on OnlineStoreThemeFileBodyText {
                  content
                }
                ... on OnlineStoreThemeFileBodyBase64 {
                  contentBase64
                }
              }
            }
          }
        }
      }
    }`,
    { variables: { filenames: [SETTINGS_DATA_FILE] } },
  );
  const json = (await res.json()) as {
    data?: {
      currentAppInstallation?: { app?: { handle?: string } };
      themes?: {
        nodes?: Array<{
          id?: string;
          files?: {
            nodes?: Array<{
              filename?: string;
              body?: { content?: string; contentBase64?: string };
            }>;
          };
        }>;
      };
    };
    errors?: unknown;
  };
  if (json.errors) {
    console.warn("[ThemeAppEmbed] main theme settings read failed:", json.errors);
    return null;
  }
  setResolvedThemeAppHandle(json.data?.currentAppInstallation?.app?.handle);
  const theme = json.data?.themes?.nodes?.[0];
  const themeId = theme?.id;
  if (!themeId) return null;
  const raw = decodeThemeFileBody(theme.files?.nodes?.[0]?.body);
  if (!raw.trim()) return null;
  return { themeId, raw };
}

export type EnsureAppEmbedResult = {
  enabled: boolean;
  writeFailed: boolean;
};

/**
 * Enables the Approvefy app embed in config/settings_data.json on the live theme.
 * Requires write_themes (and theme file exemption for App Store apps).
 *
 * Fast path: 1 read query + optional upsert (no job wait, no post-write re-read).
 */
export async function ensureAppEmbedEnabled(
  admin: AdminGraphqlClient,
): Promise<EnsureAppEmbedResult> {
  const fallback: EnsureAppEmbedResult = { enabled: false, writeFailed: true };
  try {
    const themeFile = await readMainThemeSettingsData(admin);
    if (!themeFile) {
      console.warn("[ThemeAppEmbed] settings_data.json not found or empty");
      return fallback;
    }

    const { themeId, raw: existingRaw } = themeFile;
    const parsed = JSON.parse(stripJsonComments(existingRaw)) as Record<string, unknown>;
    if (hasActiveAppEmbedInSettings(parsed)) {
      return { enabled: true, writeFailed: false };
    }

    // Don't attempt writes that we already know Shopify will deny.
    if (isThemeFileWriteCurrentlyDenied()) {
      return fallback;
    }

    const merged = mergeAppEmbedIntoSettingsData(existingRaw);
    if (!merged) return fallback;

    const upsert = await upsertThemeFileByFilename(admin, themeId, SETTINGS_DATA_FILE, merged, {
      skipJobWait: true,
    });
    if (!upsert.ok) {
      return fallback;
    }

    const verified = JSON.parse(stripJsonComments(merged)) as Record<string, unknown>;
    const enabled = hasActiveAppEmbedInSettings(verified);
    return { enabled, writeFailed: !enabled };
  } catch (error) {
    console.warn("[ThemeAppEmbed] ensureAppEmbedEnabled failed:", error);
    return fallback;
  }
}

export type AppEmbedGuardSettings = {
  redirectGuestsFromCheckout: boolean;
  blockLoggedInWithoutApprovedTag: boolean;
  guestCheckoutRedirectUrl: string;
  loggedInCheckoutBlockedMessage: string;
  approvedTag: string;
};

/**
 * Writes checkout-guard toggles onto the live theme's Approvefy app embed block
 * (config/settings_data.json). Liquid reads these as block.settings — no metafield wait.
 */
export async function syncAppEmbedCheckoutGuardSettings(
  admin: AdminGraphqlClient,
  guard: AppEmbedGuardSettings,
): Promise<boolean> {
  try {
    const themeFile = await readMainThemeSettingsData(admin);
    if (!themeFile) {
      console.warn("[ThemeAppEmbed] settings_data.json not found for guard sync");
      return false;
    }
    const parsed = JSON.parse(stripJsonComments(themeFile.raw)) as Record<string, unknown>;
    if (!parsed.current || typeof parsed.current !== "object") {
      console.warn("[ThemeAppEmbed] settings_data current is not an object; skip guard sync");
      return false;
    }
    const blocks = settingsBlocksRoot(parsed);
    let existingKey: string | null = null;
    for (const [key, block] of Object.entries(blocks)) {
      if (!block || typeof block !== "object") continue;
      if (blockTypeMatchesApprovefyBlock((block as Record<string, unknown>).type, APP_EMBED_BLOCK_HANDLE)) {
        existingKey = key;
        break;
      }
    }

    const guardSettings = {
      redirect_guests_from_checkout: guard.redirectGuestsFromCheckout === true,
      block_logged_in_without_tag: guard.blockLoggedInWithoutApprovedTag === true,
      guest_checkout_redirect_url: guard.guestCheckoutRedirectUrl || "/pages/customer-registration",
      checkout_blocked_message:
        guard.loggedInCheckoutBlockedMessage ||
        "Please complete the registration form after your order.",
      approved_tag: guard.approvedTag || "status:approved",
    };

    if (existingKey) {
      const existing = blocks[existingKey] as Record<string, unknown>;
      const prevSettings =
        typeof existing.settings === "object" && existing.settings
          ? (existing.settings as Record<string, unknown>)
          : {};
      blocks[existingKey] = {
        ...existing,
        disabled: false,
        settings: {
          ...prevSettings,
          ...guardSettings,
        },
      };
    } else {
      const payload = appEmbedBlockPayload();
      blocks[APP_EMBED_BLOCK_ID] = {
        ...payload,
        settings: {
          ...payload.settings,
          ...guardSettings,
        },
      };
    }

    const merged = JSON.stringify(parsed);
    const upsert = await upsertThemeFileByFilename(admin, themeFile.themeId, SETTINGS_DATA_FILE, merged, {
      skipJobWait: true,
    });
    if (!upsert.ok) {
      console.warn("[ThemeAppEmbed] guard settings write failed");
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[ThemeAppEmbed] syncAppEmbedCheckoutGuardSettings failed:", error);
    return false;
  }
}

export function buildAppEmbedThemeEditorUrl(shop: string): string {
  const storeHandle = shop.replace(/\.myshopify\.com$/i, "");
  const apiKey = (process.env.SHOPIFY_API_KEY || "").trim();
  const params = ["context=apps"];
  if (apiKey.length > 0) {
    params.push(`activateAppId=${encodeURIComponent(`${apiKey}/${APP_EMBED_BLOCK_HANDLE}`)}`);
  }
  return `https://admin.shopify.com/store/${storeHandle}/themes/current/editor?${params.join("&")}`;
}
