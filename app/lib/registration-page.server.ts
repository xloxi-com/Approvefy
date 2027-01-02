import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import { STOREFRONT_REDIRECT_DEFAULTS } from "./storefront-redirect-settings";
import { getOfflineAccessTokenForShop } from "../models/approval.server";
import {
  createCustomerRegistrationPageTemplate,
  ensureRegistrationPageThemeTemplate,
  isThemeFileWriteCurrentlyDenied,
  readRegistrationPageTemplateOnMainTheme,
  REGISTRATION_PAGE_TEMPLATE,
} from "./theme-registration-template.server";
import { buildAppEmbedThemeEditorUrl, ensureAppEmbedEnabled } from "./theme-app-embed.server";
import { canUseThemeCliPush, isServerlessRuntime } from "./theme-cli-push.server";
import { getThemeSetupStatus, invalidateThemeSetupStatusCache } from "./theme-setup-status.server";
import {
  canServeRegistrationPageViaAppEmbed,
  isRegistrationFormLiveOnStorefront,
  isRegistrationPageStorefrontReady,
} from "./registration-page-storefront.server";
import { REGISTRATION_FORM_BLOCK_HANDLE } from "./theme-extension-setup-status";
import {
  REGISTRATION_PAGE_HANDLE,
  REGISTRATION_PAGE_INTRO,
  REGISTRATION_PAGE_PATH,
  REGISTRATION_PAGE_TITLE,
} from "./registration-page.constants";
import { CACHE_TTL, getCache, invalidateCache, setCache, shopKey } from "./cache.server";

export { REGISTRATION_PAGE_HANDLE, REGISTRATION_PAGE_PATH, REGISTRATION_PAGE_TITLE };

/** Fresh session token first (install/OAuth), then offline token from DB. */
export async function resolveThemeWriteAccessToken(
  shop: string,
  sessionToken?: string | null,
): Promise<string | undefined> {
  const fromSession = typeof sessionToken === "string" ? sessionToken.trim() : "";
  if (fromSession) return fromSession;
  const offline = await getOfflineAccessTokenForShop(shop);
  return offline || undefined;
}

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

function storeHandleFromShop(shop: string): string {
  return shop.replace(/\.myshopify\.com$/i, "");
}

function normalizeShopDomain(shop: string): string {
  const cleaned = (shop || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (!cleaned) return "";
  return cleaned.includes(".") ? cleaned : `${cleaned}.myshopify.com`;
}

function extractNumericThemeId(themeGid?: string | null): string | null {
  const raw = (themeGid || "").trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return raw;
  const match = /\/(\d+)$/.exec(raw);
  return match ? match[1] : null;
}

function buildThemeEditorBaseUrl(shop: string, themeGid?: string | null): string {
  const normalizedShop = normalizeShopDomain(shop);
  const themeSegment = extractNumericThemeId(themeGid) ?? "current";
  return `https://${normalizedShop}/admin/themes/${themeSegment}/editor`;
}

/** Theme editor deep link: Customer Registration page only — never Default page (Privacy Choices, etc.). */
export function buildRegistrationPageThemeEditorUrl(
  shop: string,
  opts?: {
    pageExists?: boolean;
    /** templates/page.customer-registration.json exists on the live theme */
    templateExists?: boolean;
    /** Registration Form block is already in that template file */
    blockOnTemplate?: boolean;
    /** Force addAppBlockId + newAppsSection (theme editor auto-adds Apps section) */
    forceAddAppsBlock?: boolean;
    /** Existing Apps section key from template JSON — prefer over newAppsSection */
    appsSectionId?: string | null;
    /** Published (MAIN) theme GID or numeric ID; falls back to "current" */
    themeGid?: string | null;
  },
): string {
  const base = buildThemeEditorBaseUrl(shop, opts?.themeGid);
  const apiKey = (process.env.SHOPIFY_API_KEY || "").trim();
  const params: string[] = [];
  const templateReady = opts?.templateExists === true;

  if (opts?.pageExists !== false) {
    params.push(`previewPath=${encodeURIComponent(REGISTRATION_PAGE_PATH)}`);
  }

  if (templateReady) {
    params.push(`template=${encodeURIComponent(REGISTRATION_PAGE_TEMPLATE)}`);
  }

  // Auto-insert Approvefy Registration Form into Apps (Add block → Apps → Registration Form).
  const shouldAutoAddAppsBlock =
    !!apiKey &&
    templateReady &&
    (opts?.forceAddAppsBlock === true || opts?.blockOnTemplate !== true);

  if (shouldAutoAddAppsBlock) {
    params.push(
      `addAppBlockId=${encodeURIComponent(`${apiKey}/${REGISTRATION_FORM_BLOCK_HANDLE}`)}`,
    );
    const appsSectionId = (opts?.appsSectionId || "").trim();
    if (appsSectionId) {
      // Add into the existing Apps section (matches merchant UI: Template → Apps → Add block).
      params.push(`target=${encodeURIComponent(`sectionId:${appsSectionId}`)}`);
    } else {
      params.push("target=newAppsSection");
    }
  }

  return `${base}?${params.join("&")}`;
}

/** Theme editor preview for Customer Registration — only targets customer-registration template when it exists on the theme. */
export function buildRegistrationPagePreviewThemeEditorUrl(
  shop: string,
  opts?: { templateExists?: boolean },
): string {
  return buildRegistrationPageThemeEditorUrl(shop, {
    pageExists: true,
    templateExists: opts?.templateExists === true,
  });
}

export function registrationStorefrontUrl(shop: string): string {
  const handle = storeHandleFromShop(shop);
  return `https://${handle}.myshopify.com${REGISTRATION_PAGE_PATH}`;
}

export type RegistrationPageSummary = {
  id: string;
  handle: string;
  isPublished: boolean;
  templateSuffix: string | null;
};

export function invalidateRegistrationPageCache(shop: string): void {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return;
  invalidateCache(shopKey(key, "registrationPage"));
  invalidateCache(shopKey(key, "ensureRegistrationDone"));
  invalidateThemeSetupStatusCache(key);
}

/** True when recent ensure finished or cached theme/page already look fully set up. */
export function shouldSkipEnsureRegistrationStorefront(shop: string): boolean {
  const key = (shop || "").trim().toLowerCase();
  if (!key) return true;
  if (getCache<boolean>(shopKey(key, "ensureRegistrationDone"))) return true;
  const theme = getCache<{
    registrationPageTemplateExists?: boolean;
    registrationFormBlockOnPage?: boolean;
  }>(shopKey(key, "themeSetupStatus"));
  const page = getCache<RegistrationPageSummary | null>(shopKey(key, "registrationPage"));
  return Boolean(
    theme?.registrationPageTemplateExists &&
      theme?.registrationFormBlockOnPage &&
      page?.id &&
      page.isPublished,
  );
}

export async function findRegistrationPage(
  admin: AdminGraphqlClient,
  shop?: string,
): Promise<RegistrationPageSummary | null> {
  const shopKeyNorm = (shop || "").trim().toLowerCase();
  if (shopKeyNorm) {
    const cached = getCache<RegistrationPageSummary | null>(shopKey(shopKeyNorm, "registrationPage"));
    if (cached !== undefined) return cached;
  }

  const page = await queryRegistrationPageByHandle(admin);
  if (shopKeyNorm) {
    setCache(shopKey(shopKeyNorm, "registrationPage"), page, CACHE_TTL.registrationPage);
  }
  return page;
}

async function queryRegistrationPageByHandle(
  admin: AdminGraphqlClient,
): Promise<RegistrationPageSummary | null> {
  const res = await admin.graphql(
    `#graphql
    query RegistrationPageByHandle($query: String!) {
      pages(first: 5, query: $query) {
        nodes {
          id
          handle
          isPublished
          templateSuffix
        }
      }
    }`,
    { variables: { query: `handle:${REGISTRATION_PAGE_HANDLE}` } },
  );
  const json = (await res.json()) as {
    data?: {
      pages?: {
        nodes?: Array<{
          id: string;
          handle: string;
          isPublished?: boolean;
          templateSuffix?: string | null;
        }>;
      };
    };
    errors?: unknown;
  };
  if (json.errors) {
    console.warn("[RegistrationPage] pages query failed:", json.errors);
    return null;
  }
  const nodes = json.data?.pages?.nodes ?? [];
  const exact =
    nodes.find((n) => n.handle?.toLowerCase() === REGISTRATION_PAGE_HANDLE) ?? nodes[0];
  if (exact?.handle) {
    return {
      id: exact.id,
      handle: exact.handle,
      isPublished: exact.isPublished === true,
      templateSuffix: exact.templateSuffix ?? null,
    };
  }
  return null;
}

function pagePublishInput(isPublished: boolean): { isPublished: boolean } {
  return { isPublished };
}

export type CreateCustomerRegistrationPageViaAdminApiResult = {
  ok: boolean;
  created: boolean;
  pageId: string | null;
  handle: string | null;
  userErrors: Array<{ message?: string; code?: string }>;
};

/**
 * Creates the Online Store page at `/pages/customer-registration` via Admin API `pageCreate`.
 * Title: "Customer Registration", handle: `customer-registration`.
 */
export async function createCustomerRegistrationPageViaAdminApi(
  admin: AdminGraphqlClient,
  opts?: { isPublished?: boolean; useDedicatedTemplate?: boolean },
): Promise<CreateCustomerRegistrationPageViaAdminApiResult> {
  const isPublished = opts?.isPublished !== false;
  const useDedicatedTemplate = opts?.useDedicatedTemplate === true;
  const res = await admin.graphql(
    `#graphql
    mutation CreateRegistrationPage($page: PageCreateInput!) {
      pageCreate(page: $page) {
        page {
          id
          handle
          isPublished
        }
        userErrors {
          field
          message
          code
        }
      }
    }`,
    {
      variables: {
        page: {
          title: REGISTRATION_PAGE_TITLE,
          handle: REGISTRATION_PAGE_HANDLE,
          ...pagePublishInput(isPublished),
          ...(useDedicatedTemplate ? { templateSuffix: REGISTRATION_PAGE_HANDLE } : {}),
          body: `<p>${REGISTRATION_PAGE_INTRO}</p>`,
        },
      },
    },
  );
  const json = (await res.json()) as {
    data?: {
      pageCreate?: {
        page?: { id: string; handle: string } | null;
        userErrors?: Array<{ message?: string; code?: string }>;
      };
    };
    errors?: unknown;
  };
  const empty: CreateCustomerRegistrationPageViaAdminApiResult = {
    ok: false,
    created: false,
    pageId: null,
    handle: null,
    userErrors: [],
  };
  if (json.errors) {
    console.warn("[RegistrationPage] pageCreate GraphQL errors:", json.errors);
    return empty;
  }
  const payload = json.data?.pageCreate;
  const userErrors = payload?.userErrors ?? [];
  if (userErrors.length > 0) {
    const alreadyExists = userErrors.some(
      (e) =>
        e.code === "TAKEN" ||
        (e.message && /handle.*taken|already exists/i.test(e.message)),
    );
    if (!alreadyExists) {
      console.warn("[RegistrationPage] pageCreate userErrors:", userErrors);
    }
    return { ...empty, userErrors };
  }
  const page = payload?.page;
  return {
    ok: !!page?.handle,
    created: !!page?.handle,
    pageId: page?.id ?? null,
    handle: page?.handle ?? null,
    userErrors: [],
  };
}

export async function isRegistrationPageRedirectEnabled(shop: string): Promise<boolean> {
  if (!shop) return false;
  const row = await prisma.appSettings.findUnique({
    where: { shop },
    select: { customerApprovalSettings: true },
  });
  const parsed = parseCustomerApprovalSettings(row?.customerApprovalSettings);
  return parsed.redirectSignInLinksToFormPage !== false;
}

/**
 * True when a relative storefront path targets Approvefy's Customer Registration page.
 * Locale prefixes (/en, /fr) are ignored for comparison.
 */
export function pathTargetsRegistrationPage(pathnameOrUrl: string | null | undefined): boolean {
  const raw = String(pathnameOrUrl || "").trim();
  if (!raw) return false;
  let pathOnly = raw.split(/[?#]/)[0] || "/";
  try {
    if (/^https?:\/\//i.test(pathOnly) || pathOnly.startsWith("//")) {
      pathOnly = new URL(pathOnly.startsWith("//") ? `https:${pathOnly}` : pathOnly).pathname || "/";
    }
  } catch {
    return false;
  }
  const stripped = pathOnly
    .replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  const expected = REGISTRATION_PAGE_PATH.replace(/\/+$/, "").toLowerCase();
  return stripped === expected || stripped.endsWith(expected);
}

export type RegistrationPageDestinationStatus = {
  path: string;
  targetsRegistrationPage: boolean;
  pageExists: boolean;
  pagePublished: boolean;
  templateSuffix: string | null;
  ok: boolean;
  warning: string | null;
};

/**
 * Validate a merchant destination path against the live Customer Registration page.
 * Does not create or mutate pages — read-only status for Settings warnings.
 */
export async function inspectRegistrationPageDestination(
  admin: AdminGraphqlClient,
  destinationPath: string,
  shop?: string,
): Promise<RegistrationPageDestinationStatus> {
  const path = String(destinationPath || "").trim() || REGISTRATION_PAGE_PATH;
  const targetsRegistrationPage = pathTargetsRegistrationPage(path);
  if (!targetsRegistrationPage) {
    return {
      path,
      targetsRegistrationPage: false,
      pageExists: false,
      pagePublished: false,
      templateSuffix: null,
      ok: true,
      warning: null,
    };
  }
  const page = await findRegistrationPage(admin, shop);
  if (!page?.id) {
    return {
      path,
      targetsRegistrationPage: true,
      pageExists: false,
      pagePublished: false,
      templateSuffix: null,
      ok: false,
      warning:
        "The Customer Registration page is missing. Create it from the app home (Set up registration page), or choose a different post-login destination.",
    };
  }
  if (!page.isPublished) {
    return {
      path,
      targetsRegistrationPage: true,
      pageExists: true,
      pagePublished: false,
      templateSuffix: page.templateSuffix,
      ok: false,
      warning:
        "The Customer Registration page is unpublished, so the storefront shows Page not found (404). Publish it in Shopify admin (Online Store → Pages) or save Settings after this app republishes it. Account-icon redirect does not control page visibility.",
    };
  }
  return {
    path,
    targetsRegistrationPage: true,
    pageExists: true,
    pagePublished: true,
    templateSuffix: page.templateSuffix,
    ok: true,
    warning: null,
  };
}

/**
 * Publish or unpublish ONLY the Approvefy Customer Registration page (`handle: customer-registration`).
 * Never touches unrelated merchant pages.
 *
 * Availability is independent of account-icon redirect and guest-checkout redirect toggles.
 * Default (when `published` is omitted) is to keep the page published.
 */
export async function syncRegistrationPageStorefrontVisibility(
  admin: AdminGraphqlClient,
  shop: string,
  published: boolean = true,
): Promise<void> {
  void shop;
  const isPublished = published === true;
  const existing = await findRegistrationPage(admin);
  if (!existing?.id) return;
  if (existing.handle?.toLowerCase() !== REGISTRATION_PAGE_HANDLE) return;
  if (existing.isPublished === isPublished) return;

  const res = await admin.graphql(
    `#graphql
    mutation SyncRegistrationPageVisibility($id: ID!, $page: PageUpdateInput!) {
      pageUpdate(id: $id, page: $page) {
        page {
          id
          isPublished
        }
        userErrors {
          message
        }
      }
    }`,
    { variables: { id: existing.id, page: pagePublishInput(isPublished) } },
  );
  const json = (await res.json()) as {
    data?: { pageUpdate?: { userErrors?: Array<{ message?: string }> } };
    errors?: unknown;
  };
  if (json.errors) {
    console.warn("[RegistrationPage] pageUpdate visibility failed:", json.errors);
    return;
  }
  const userErrors = json.data?.pageUpdate?.userErrors ?? [];
  if (userErrors.length > 0) {
    console.warn("[RegistrationPage] pageUpdate visibility userErrors:", userErrors);
    return;
  }
  invalidateRegistrationPageCache(shop);
}

/** Assign the dedicated registration page template suffix on the Shopify page resource. */
export async function syncRegistrationPageTemplateSuffix(
  admin: AdminGraphqlClient,
): Promise<boolean> {
  const existing = await findRegistrationPage(admin);
  if (!existing?.id) return false;
  if (existing.templateSuffix?.toLowerCase() === REGISTRATION_PAGE_HANDLE) {
    return true;
  }

  const res = await admin.graphql(
    `#graphql
    mutation SyncRegistrationPageTemplate($id: ID!, $page: PageUpdateInput!) {
      pageUpdate(id: $id, page: $page) {
        page {
          id
          templateSuffix
        }
        userErrors {
          message
        }
      }
    }`,
    {
      variables: {
        id: existing.id,
        page: { templateSuffix: REGISTRATION_PAGE_HANDLE },
      },
    },
  );
  const json = (await res.json()) as {
    data?: { pageUpdate?: { userErrors?: Array<{ message?: string }> } };
    errors?: unknown;
  };
  if (json.errors) {
    console.warn("[RegistrationPage] pageUpdate templateSuffix failed:", json.errors);
    return false;
  }
  const userErrors = json.data?.pageUpdate?.userErrors ?? [];
  if (userErrors.length > 0) {
    console.warn("[RegistrationPage] pageUpdate templateSuffix userErrors:", userErrors);
    return false;
  }
  return true;
}

/**
 * When redirect URL is still empty, point guest/sign-in redirects at the registration page
 * and enable sign-in link redirect so storefront links land on the form page.
 */
export async function syncRegistrationPageRedirectSettings(shop: string): Promise<void> {
  if (!shop) return;

  const row = await prisma.appSettings.findUnique({
    where: { shop },
    select: { customerApprovalSettings: true, defaultLanguage: true, languageOptions: true },
  });
  const parsed = parseCustomerApprovalSettings(row?.customerApprovalSettings);
  const existingRedirect =
    typeof parsed.guestCheckoutRedirectUrl === "string" ? parsed.guestCheckoutRedirectUrl.trim() : "";

  const next: Record<string, unknown> = {
    ...parsed,
    registrationPageHandle: REGISTRATION_PAGE_HANDLE,
    registrationPagePath: REGISTRATION_PAGE_PATH,
  };

  const signInRedirectExplicitlyDisabled = parsed.redirectSignInLinksToFormPage === false;

  if (!signInRedirectExplicitlyDisabled) {
    next.redirectSignInLinksToFormPage = STOREFRONT_REDIRECT_DEFAULTS.redirectSignInLinksToFormPage;
  }

  if (typeof parsed.redirectGuestsFromCheckout !== "boolean") {
    next.redirectGuestsFromCheckout = STOREFRONT_REDIRECT_DEFAULTS.redirectGuestsFromCheckout;
  }
  if (typeof parsed.blockLoggedInWithoutApprovedTag !== "boolean") {
    next.blockLoggedInWithoutApprovedTag = STOREFRONT_REDIRECT_DEFAULTS.blockLoggedInWithoutApprovedTag;
  }

  if (!existingRedirect) {
    next.guestCheckoutRedirectUrl = REGISTRATION_PAGE_PATH;
  }

  const stableJson = (value: Record<string, unknown>) =>
    JSON.stringify(value, Object.keys(value).sort());

  if (row && stableJson(parsed) === stableJson(next)) {
    return;
  }

  const approvalSettingsJson = next as Prisma.InputJsonValue;

  await prisma.appSettings.upsert({
    where: { shop },
    update: {
      customerApprovalSettings: approvalSettingsJson,
      updatedAt: new Date(),
    },
    create: {
      shop,
      defaultLanguage: row?.defaultLanguage || "en",
      languageOptions: row?.languageOptions ?? [],
      customerApprovalSettings: approvalSettingsJson,
    },
  });
  invalidateCache(shopKey(shop, "appSettings"));
}

export type EnsureRegistrationPageResult = {
  pagePath: string;
  created: boolean;
  pageExists: boolean;
  pagePublished: boolean;
  /** Page can load the registration form (theme template file and/or app embed). */
  templateExists: boolean;
  /** templates/page.customer-registration.json on the current published theme. */
  templateFileExists: boolean;
  storefrontReady: boolean;
  blockOnTemplate: boolean;
  themeEditorUrl: string;
  storefrontPageUrl: string;
  templateWriteFailed: boolean;
  /** Shopify blocked themeFilesUpsert — merchant must create the template in the theme editor */
  needsManualTemplate: boolean;
};

/**
 * Ensures the storefront registration page exists and default redirect settings reference it.
 * Requires `read_online_store_pages` + `write_online_store_pages` (or `read_content` / `write_content`).
 */
export async function ensureRegistrationStorefrontPage(
  admin: AdminGraphqlClient,
  shop: string,
  opts?: { accessToken?: string | null; installSetup?: boolean },
): Promise<EnsureRegistrationPageResult> {
  const storefrontPageUrl = registrationStorefrontUrl(shop);

  let created = false;
  let pageExists = false;
  let pagePublished = false;
  let templateExists = false;
  let blockOnTemplate = false;
  try {
    await syncRegistrationPageRedirectSettings(shop);
    // Page availability is independent of account-icon / guest-checkout redirect toggles.
    // Never unpublish the Customer Registration page from those settings (unpublished = storefront 404).
    const themeToken = await resolveThemeWriteAccessToken(shop, opts?.accessToken);
    const themeQuick = opts?.installSetup === true && !isServerlessRuntime();

    const verifiedInitial = await readRegistrationPageTemplateOnMainTheme(admin);
    templateExists = !!verifiedInitial.raw?.trim();
    blockOnTemplate = verifiedInitial.blockOnTemplate;

    if (!templateExists) {
      const write = await createCustomerRegistrationPageTemplate(admin, shop, {
        accessToken: themeToken,
        quick: themeQuick,
      });
      templateExists = write.templateExists;
      if (templateExists) {
        const verified = await readRegistrationPageTemplateOnMainTheme(admin);
        blockOnTemplate = verified.blockOnTemplate;
      }
      if (!blockOnTemplate && !write.themeFileWriteAccessDenied) {
        const templateResult = await ensureRegistrationPageThemeTemplate(admin, {
          quick: themeQuick,
          shop,
          accessToken: themeToken,
        });
        templateExists = templateResult.templateExists || templateExists;
        blockOnTemplate = templateResult.blockOnTemplate;
      }
    } else {
      const templateResult = await ensureRegistrationPageThemeTemplate(admin, {
        quick: themeQuick,
        shop,
        accessToken: themeToken,
      });
      templateExists = templateResult.templateExists || templateExists;
      blockOnTemplate = templateResult.blockOnTemplate || blockOnTemplate;
    }

    const pageWithEmbed = await createCustomerRegistrationPageWithAppEmbed(admin, shop);
    pageExists = pageWithEmbed.pageExists;
    pagePublished = pageWithEmbed.pagePublished;
    created = pageWithEmbed.pageCreated;

    if (templateExists) {
      await syncRegistrationPageTemplateSuffix(admin);
      const existing = await findRegistrationPage(admin);
      pagePublished = existing?.isPublished === true;
    }

    // If the page exists but was left unpublished (legacy account-icon coupling), republish it.
    if (pageExists && !pagePublished) {
      await syncRegistrationPageStorefrontVisibility(admin, shop, true);
      const existing = await findRegistrationPage(admin, shop);
      pagePublished = existing?.isPublished === true;
    }
  } catch (error) {
    console.warn("[RegistrationPage] ensureRegistrationStorefrontPage failed:", error);
  }

  let themeStatus: Awaited<ReturnType<typeof getThemeSetupStatus>> = {
    appEmbedEnabled: false,
    registrationFormBlockOnPage: false,
    registrationFormOnDefaultPage: false,
    registrationPageTemplateExists: false,
    themeSupportsJsonTemplates: true,
    mainThemeId: null,
    mainThemeName: null,
    themeCheckAvailable: false,
  };
  try {
    themeStatus = await getThemeSetupStatus(admin, shop);
  } catch (error) {
    console.warn("[RegistrationPage] getThemeSetupStatus failed:", error);
  }

  const templateFileOnTheme = templateExists;
  const storefrontReady = isRegistrationPageStorefrontReady({
    pageExists,
    pagePublished,
    templateFileExists: templateFileOnTheme,
    appEmbedEnabled: themeStatus.appEmbedEnabled,
  });
  const formLive = isRegistrationFormLiveOnStorefront({
    blockOnDedicatedTemplate: blockOnTemplate,
    pageExists,
    pagePublished,
    appEmbedEnabled: themeStatus.appEmbedEnabled,
  });

  const themeEditorUrl = buildRegistrationPageThemeEditorUrl(shop, {
    pageExists,
    templateExists: templateFileOnTheme,
    blockOnTemplate,
  });

  invalidateRegistrationPageCache(shop);
  setCache(shopKey(shop, "ensureRegistrationDone"), true, CACHE_TTL.ensureRegistrationDone);

  return {
    pagePath: REGISTRATION_PAGE_PATH,
    created,
    pageExists,
    pagePublished,
    templateExists: storefrontReady,
    templateFileExists: templateFileOnTheme,
    storefrontReady,
    blockOnTemplate: formLive,
    themeEditorUrl,
    storefrontPageUrl,
    templateWriteFailed: !storefrontReady,
    needsManualTemplate: !storefrontReady,
  };
}

type RegistrationPageTemplateSetup = {
  pageExists: boolean;
  pagePublished: boolean;
  pageCreated: boolean;
  pageUsesDedicatedTemplate: boolean;
  templateExists: boolean;
  templateCreated: boolean;
  blockOnTemplate: boolean;
  needsManualTemplate: boolean;
  themeFileWriteAccessDenied: boolean;
  mainThemeId: string | null;
};

/**
 * One-click setup core (public App Store safe):
 * 1) Create /pages/customer-registration (Admin API)
 * 2) Write templates/page.customer-registration.json + Registration Form block (theme API when allowed)
 * 3) Assign template suffix on the page
 *
 * Theme file writes require write_themes (+ Shopify theme-files exemption for App Store apps).
 * When denied, we still create the page and return a deep link so the merchant only clicks Save.
 */
async function ensureRegistrationPageAndTemplateForSetup(
  admin: AdminGraphqlClient,
  shop: string,
  opts?: { accessToken?: string },
): Promise<RegistrationPageTemplateSetup> {
  // Parallel cheap reads (do not clear write-denied cache — keeps repeat clicks fast).
  // Page publish state is independent of redirectSignInLinksToFormPage.
  const [, verified, pageInitial] = await Promise.all([
    syncRegistrationPageRedirectSettings(shop),
    readRegistrationPageTemplateOnMainTheme(admin),
    findRegistrationPage(admin, shop),
  ]);

  let page = pageInitial;
  let pageCreated = false;

  // --- 1) Page ---
  if (!page) {
    const createResult = await createCustomerRegistrationPageViaAdminApi(admin, {
      isPublished: true,
      useDedicatedTemplate: false,
    });
    if (createResult.created && createResult.pageId && createResult.handle) {
      pageCreated = true;
      page = {
        id: createResult.pageId,
        handle: createResult.handle,
        isPublished: true,
        templateSuffix: null,
      };
      invalidateRegistrationPageCache(shop);
      setCache(
        shopKey(shop.trim().toLowerCase(), "registrationPage"),
        page,
        CACHE_TTL.registrationPage,
      );
    } else {
      page = await findRegistrationPage(admin, shop);
    }
  }

  // --- 2) Template (create ONLY if missing; never overwrite an existing customized template) ---
  let templateExists = !!verified.raw?.trim();
  let blockOnTemplate = verified.blockOnTemplate;
  let templateCreated = false;
  let themeFileWriteAccessDenied = isThemeFileWriteCurrentlyDenied();

  if (!templateExists && !themeFileWriteAccessDenied) {
    const write = await createCustomerRegistrationPageTemplate(admin, shop, {
      accessToken: opts?.accessToken,
      quick: true,
    });
    templateExists = write.templateExists || templateExists;
    blockOnTemplate = write.blockOnTemplate || blockOnTemplate;
    templateCreated = write.savedViaApi || write.savedViaCli;
    themeFileWriteAccessDenied = write.themeFileWriteAccessDenied;
  }

  // --- 3) Assign dedicated template suffix when template exists ---
  let pageUsesDedicatedTemplate =
    page?.templateSuffix?.toLowerCase() === REGISTRATION_PAGE_HANDLE;
  if (page && templateExists && !pageUsesDedicatedTemplate) {
    try {
      const suffixUpdated = await syncRegistrationPageTemplateSuffix(admin);
      if (suffixUpdated) {
        page = { ...page, templateSuffix: REGISTRATION_PAGE_HANDLE };
        pageUsesDedicatedTemplate = true;
      }
    } catch (err) {
      console.warn("[RegistrationPage] syncRegistrationPageTemplateSuffix failed:", err);
    }
  }
  if (page && !page.isPublished) {
    scheduleBackgroundTask(
      syncRegistrationPageStorefrontVisibility(admin, shop, true),
      (err) => {
        console.warn("[RegistrationPage] syncRegistrationPageStorefrontVisibility failed:", err);
      },
    );
    page = { ...page, isPublished: true };
  }

  return {
    pageExists: !!page,
    pagePublished: page?.isPublished === true,
    pageCreated,
    pageUsesDedicatedTemplate,
    templateExists,
    templateCreated,
    blockOnTemplate,
    needsManualTemplate: !templateExists,
    themeFileWriteAccessDenied,
    mainThemeId: verified.themeId ?? null,
  };
}

/** Setup for "Add form to page" — ensures page + template, writes Apps block via API, then opens theme editor. */
export async function runAddRegistrationFormSetup(
  admin: AdminGraphqlClient,
  shop: string,
  accessToken?: string,
): Promise<{
  pageExists: boolean;
  templateExists: boolean;
  blockOnTemplate: boolean;
  themeEditorUrl: string;
  templateWriteFailed: boolean;
  needsManualTemplate: boolean;
  savedViaApi: boolean;
  needsEditorSave: boolean;
}> {
  const fallbackUrl = buildRegistrationPageThemeEditorUrl(shop, {
    pageExists: true,
    templateExists: false,
  });

  try {
    // Skip background theme cleanup/writes — they amplify write_themes denial retry storms.
    const setup = await ensureRegistrationPageAndTemplateForSetup(admin, shop, {
      accessToken,
    });

    let templateExists = setup.templateExists;
    let blockOnTemplate = setup.blockOnTemplate;
    let savedViaApi = setup.templateCreated;
    let themeFileWriteAccessDenied = setup.themeFileWriteAccessDenied;

    if (templateExists && !blockOnTemplate && !themeFileWriteAccessDenied) {
      const templateResult = await ensureRegistrationPageThemeTemplate(admin, {
        quick: true,
        shop,
        accessToken,
      });
      templateExists = templateResult.templateExists || templateExists;
      blockOnTemplate = templateResult.blockOnTemplate;
      savedViaApi = savedViaApi || templateResult.blockOnTemplate;
      themeFileWriteAccessDenied =
        themeFileWriteAccessDenied || templateResult.themeFileWriteAccessDenied;
    }

    const needsDeepLinkFallback = templateExists && !blockOnTemplate;
    const needsEditorSave = needsDeepLinkFallback && !themeFileWriteAccessDenied;
    const themeEditorUrl = buildRegistrationPageThemeEditorUrl(shop, {
      pageExists: setup.pageExists,
      templateExists,
      blockOnTemplate,
      forceAddAppsBlock: needsDeepLinkFallback,
    });

    console.info("[RegistrationPage] add-form-to-page setup:", {
      pageExists: setup.pageExists,
      templateExists,
      blockOnTemplate,
      themeEditorUrl,
      savedViaApi,
      needsEditorSave,
    });

    return {
      pageExists: setup.pageExists,
      templateExists,
      blockOnTemplate,
      themeEditorUrl,
      templateWriteFailed: !templateExists && canUseThemeCliPush(),
      needsManualTemplate: setup.needsManualTemplate,
      savedViaApi,
      needsEditorSave,
    };
  } catch (error) {
    console.warn("[RegistrationPage] runAddRegistrationFormSetup failed:", error);
    return {
      pageExists: false,
      templateExists: false,
      blockOnTemplate: false,
      themeEditorUrl: fallbackUrl,
      templateWriteFailed: true,
      needsManualTemplate: false,
      savedViaApi: false,
      needsEditorSave: false,
    };
  }
}

export type CreateCustomerRegistrationPageWithAppEmbedResult = {
  pageExists: boolean;
  pagePublished: boolean;
  pageCreated: boolean;
  pageId: string | null;
  pagePath: string;
  pageUrl: string;
  appEmbedEnabled: boolean;
  appEmbedWriteFailed: boolean;
  /** Page is published and Approvefy app embed is active — form scripts run on this page. */
  registrationFormVisible: boolean;
  appEmbedThemeEditorUrl: string;
};

/**
 * Creates (or ensures) the Customer Registration Online Store page via Admin API (`pageCreate`),
 * then enables the Approvefy theme app embed so the registration form is visible on
 * `/pages/customer-registration`.
 *
 * Note: Shopify app embeds are theme-wide (not per-page). The embed loads globally; storefront
 * JS detects the customer-registration path and renders the form there.
 */
export async function createCustomerRegistrationPageWithAppEmbed(
  admin: AdminGraphqlClient,
  shop: string,
): Promise<CreateCustomerRegistrationPageWithAppEmbedResult> {
  const pagePath = REGISTRATION_PAGE_PATH;
  const pageUrl = registrationStorefrontUrl(shop);
  const appEmbedThemeEditorUrl = buildAppEmbedThemeEditorUrl(shop);

  const empty: CreateCustomerRegistrationPageWithAppEmbedResult = {
    pageExists: false,
    pagePublished: false,
    pageCreated: false,
    pageId: null,
    pagePath,
    pageUrl,
    appEmbedEnabled: false,
    appEmbedWriteFailed: true,
    registrationFormVisible: false,
    appEmbedThemeEditorUrl,
  };

  try {
    await syncRegistrationPageRedirectSettings(shop);

    const themeState = await readRegistrationPageTemplateOnMainTheme(admin);
    let page = await findRegistrationPage(admin);
    let pageCreated = false;

    if (!page) {
      const createResult = await createCustomerRegistrationPageViaAdminApi(admin, {
        isPublished: true,
        useDedicatedTemplate: !!themeState.raw?.trim(),
      });
      if (createResult.created) {
        pageCreated = true;
      }
      page = await findRegistrationPage(admin);
    }

    if (!page) {
      return empty;
    }

    if (!page.isPublished) {
      await syncRegistrationPageStorefrontVisibility(admin, shop, true);
      page = await findRegistrationPage(admin);
    }

    const latestTheme = await readRegistrationPageTemplateOnMainTheme(admin);
    if (latestTheme.raw?.trim()) {
      await syncRegistrationPageTemplateSuffix(admin);
      page = await findRegistrationPage(admin);
    }

    const embed = await ensureAppEmbedEnabled(admin);

    const pageExists = !!page;
    const pagePublished = page?.isPublished === true;
    const registrationFormVisible = canServeRegistrationPageViaAppEmbed({
      pageExists,
      pagePublished,
      appEmbedEnabled: embed.enabled,
    });

    return {
      pageExists,
      pagePublished,
      pageCreated,
      pageId: page?.id ?? null,
      pagePath,
      pageUrl,
      appEmbedEnabled: embed.enabled,
      appEmbedWriteFailed: embed.writeFailed,
      registrationFormVisible,
      appEmbedThemeEditorUrl,
    };
  } catch (error) {
    console.warn("[RegistrationPage] createCustomerRegistrationPageWithAppEmbed failed:", error);
    return empty;
  }
}

/** Setup for "Set up registration page" — page + template + Registration Form + editor Save deep link. */
export async function runCreateRegistrationTemplateSetup(
  admin: AdminGraphqlClient,
  shop: string,
  accessToken?: string,
): Promise<{
  pageExists: boolean;
  pagePublished: boolean;
  pageCreated: boolean;
  templateExists: boolean;
  blockOnTemplate: boolean;
  savedViaApi: boolean;
  formSavedViaApi: boolean;
  needsManualTemplate: boolean;
  needsEditorSave: boolean;
  themeEditorUrl: string;
}> {
  const buildPreviewThemeEditorUrl = (hasTemplate: boolean) =>
    buildRegistrationPagePreviewThemeEditorUrl(shop, { templateExists: hasTemplate });

  const failure = {
    pageExists: false,
    pagePublished: false,
    pageCreated: false,
    templateExists: false,
    blockOnTemplate: false,
    savedViaApi: false,
    formSavedViaApi: false,
    needsManualTemplate: true,
    needsEditorSave: true,
    themeEditorUrl: buildPreviewThemeEditorUrl(false),
  };

  try {
    // Skip embed write when theme files already denied (avoids another slow GraphQL round-trip).
    const embedPromise = isThemeFileWriteCurrentlyDenied()
      ? Promise.resolve({ enabled: false, writeFailed: true as const })
      : ensureAppEmbedEnabled(admin).catch((err) => {
          console.warn("[RegistrationPage] ensureAppEmbedEnabled on setup failed:", err);
          return { enabled: false, writeFailed: true as const };
        });

    const setup = await ensureRegistrationPageAndTemplateForSetup(admin, shop, {
      accessToken,
    });
    scheduleBackgroundTask(embedPromise);

    if (!setup.pageExists) {
      console.warn("[RegistrationPage] create-template: Customer Registration page was not created");
      return failure;
    }

    const templateExists = setup.templateExists;
    const blockOnTemplate = setup.blockOnTemplate;
    const savedViaApi = setup.templateCreated;
    const needsManualTemplate = !templateExists;

    const themeEditorUrl = templateExists
      ? buildRegistrationPageThemeEditorUrl(shop, {
          pageExists: true,
          templateExists: true,
          blockOnTemplate,
          forceAddAppsBlock: !blockOnTemplate,
          themeGid: setup.mainThemeId,
        })
      : buildPreviewThemeEditorUrl(false);

    return {
      pageExists: true,
      pagePublished: setup.pagePublished,
      pageCreated: setup.pageCreated,
      templateExists,
      blockOnTemplate,
      savedViaApi,
      formSavedViaApi: savedViaApi && blockOnTemplate,
      needsManualTemplate,
      needsEditorSave: !blockOnTemplate || !savedViaApi,
      themeEditorUrl,
    };
  } catch (error) {
    console.warn("[RegistrationPage] runCreateRegistrationTemplateSetup failed:", error);
    return failure;
  }
}
