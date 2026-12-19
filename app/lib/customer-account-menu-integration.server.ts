/**
 * Admin GraphQL helpers for native Shopify customer-account menu Register link.
 * Requires optional scopes read/write_online_store_navigation — never auto-added.
 */
import {
  DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE,
  OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
  appendRegisterLinkIfMissing,
  isUsableCustomerAccountMenuHandle,
  menuItemsFingerprint,
  normalizeMenuHandle,
  normalizeStorefrontPath,
  removeRegisterLinksFromItems,
  type CustomerAccountMenuIntegrationStatusCode,
  type MenuItemSnapshot,
  type MenuItemUpdatePayload,
} from "./customer-account-menu-integration";
import { REGISTRATION_PAGE_PATH } from "./registration-page.constants";
import { findRegistrationPage } from "./registration-page.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type CustomerAccountMenuSummary = {
  id: string;
  handle: string;
  title: string;
  isDefault: boolean;
  itemCount: number;
  fingerprint: string;
  hasRegisterLink: boolean;
};

export type CustomerAccountMenuIntegrationInspection = {
  ok: boolean;
  status: CustomerAccountMenuIntegrationStatusCode;
  requiredScopes: readonly string[];
  missingScopes: string[];
  hasNavigationScopes: boolean;
  menuHandle: string;
  menus: CustomerAccountMenuSummary[];
  selectedMenu: CustomerAccountMenuSummary | null;
  registrationPath: string;
  registrationPageId: string | null;
  registrationPagePublished: boolean;
  message: string | null;
  manualSetupSteps: string[];
  error?: string;
};

export type AddRegisterToMenuResult = {
  ok: boolean;
  status:
    | "added"
    | "already_present"
    | "removed"
    | "not_present"
    | "missing_scopes"
    | "confirmation_required"
    | "concurrent_change"
    | "unpublished_registration_page"
    | "missing_registration_page"
    | "menu_not_found"
    | "mutation_failed"
    | "error";
  missingScopes: string[];
  menuHandle: string | null;
  menuId: string | null;
  userErrors: Array<{ field?: string[] | null; message?: string; code?: string }>;
  message: string | null;
  removedCount?: number;
};

type GraphqlJson<T> = {
  data?: T;
  errors?: Array<{ message?: string }>;
};

async function runGraphql<T>(
  admin: AdminGraphqlClient,
  query: string,
  variables?: Record<string, unknown>,
): Promise<GraphqlJson<T>> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  return (await res.json()) as GraphqlJson<T>;
}

function sanitizeMessage(raw: unknown): string {
  return String(raw ?? "")
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .slice(0, 400);
}

function countItems(items: MenuItemSnapshot[] | null | undefined): number {
  if (!Array.isArray(items)) return 0;
  let n = 0;
  for (const item of items) {
    n += 1;
    n += countItems(item.items || []);
  }
  return n;
}

export async function fetchGrantedAccessScopeHandles(
  admin: AdminGraphqlClient,
): Promise<{ granted: string[]; error?: string }> {
  try {
    const json = await runGraphql<{
      currentAppInstallation?: { accessScopes?: Array<{ handle?: string }> | null } | null;
    }>(
      admin,
      `#graphql
      query ApprovefyNavigationAccessScopes {
        currentAppInstallation {
          accessScopes {
            handle
          }
        }
      }`,
    );
    const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
    if (topErr) {
      return { granted: [], error: sanitizeMessage(topErr) };
    }
    const granted = (json.data?.currentAppInstallation?.accessScopes ?? [])
      .map((s) => (s?.handle || "").trim().toLowerCase())
      .filter(Boolean);
    return { granted };
  } catch (err) {
    return {
      granted: [],
      error: sanitizeMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

function missingNavigationScopes(granted: string[]): string[] {
  const set = new Set(granted);
  return OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES.filter((s) => !set.has(s));
}

function manualSetupSteps(registrationPath: string, menuHandle: string): string[] {
  const path = normalizeStorefrontPath(registrationPath) || REGISTRATION_PAGE_PATH;
  return [
    `In Shopify admin open Content → Menus.`,
    `Open the menu used by your theme account component (usually “${menuHandle}”).`,
    `Add a menu item titled Register (or your storefront language equivalent) pointing to ${path}.`,
    `Save the menu. The native account sheet shows this link for guests (and may also show it when signed in — Shopify controls sheet layout).`,
    `Optional later: grant ${OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES.join(" + ")} so Approvefy can add the link for you after explicit confirmation.`,
  ];
}

function summarizeMenu(
  node: {
    id?: string;
    handle?: string;
    title?: string;
    isDefault?: boolean;
    items?: MenuItemSnapshot[] | null;
  },
  registrationPath: string,
  pageId: string | null,
): CustomerAccountMenuSummary | null {
  if (!node?.id || !node.handle) return null;
  const items = Array.isArray(node.items) ? node.items : [];
  const { alreadyPresent } = appendRegisterLinkIfMissing(items, {
    title: "Register",
    registrationPath,
    pageResourceId: pageId,
  });
  return {
    id: String(node.id),
    handle: String(node.handle),
    title: String(node.title || node.handle),
    isDefault: node.isDefault === true,
    itemCount: countItems(items),
    fingerprint: menuItemsFingerprint(items),
    hasRegisterLink: alreadyPresent,
  };
}

async function fetchMenus(
  admin: AdminGraphqlClient,
): Promise<{ menus: Array<{
  id: string;
  handle: string;
  title: string;
  isDefault: boolean;
  items: MenuItemSnapshot[];
}>; error?: string }> {
  const json = await runGraphql<{
    menus?: {
      nodes?: Array<{
        id?: string;
        handle?: string;
        title?: string;
        isDefault?: boolean;
        items?: MenuItemSnapshot[] | null;
      } | null> | null;
    } | null;
  }>(
    admin,
    `#graphql
    query ApprovefyCustomerAccountMenus($first: Int!) {
      menus(first: $first) {
        nodes {
          id
          handle
          title
          isDefault
          items {
            id
            title
            type
            url
            resourceId
            items {
              id
              title
              type
              url
              resourceId
              items {
                id
                title
                type
                url
                resourceId
              }
            }
          }
        }
      }
    }`,
    { first: 50 },
  );
  const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
  if (topErr) {
    return { menus: [], error: sanitizeMessage(topErr) };
  }
  const nodes = json.data?.menus?.nodes ?? [];
  const menus = [];
  for (const n of nodes) {
    if (!n?.id || !n.handle) continue;
    menus.push({
      id: String(n.id),
      handle: String(n.handle),
      title: String(n.title || n.handle),
      isDefault: n.isDefault === true,
      items: Array.isArray(n.items) ? n.items : [],
    });
  }
  return { menus };
}

export async function inspectCustomerAccountMenuIntegration(
  admin: AdminGraphqlClient,
  opts: {
    shop: string;
    preferredHandle?: string | null;
    registrationPath?: string | null;
  },
): Promise<CustomerAccountMenuIntegrationInspection> {
  const registrationPath =
    normalizeStorefrontPath(opts.registrationPath) || REGISTRATION_PAGE_PATH;
  const preferredHandle = isUsableCustomerAccountMenuHandle(opts.preferredHandle)
    ? normalizeMenuHandle(opts.preferredHandle)
    : DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE;

  const scopeProbe = await fetchGrantedAccessScopeHandles(admin);
  const missingScopes = missingNavigationScopes(scopeProbe.granted);
  const hasNavigationScopes = missingScopes.length === 0;

  const page = await findRegistrationPage(admin, opts.shop);
  const registrationPageId = page?.id || null;
  const registrationPagePublished = page?.isPublished === true;

  const baseManual = manualSetupSteps(registrationPath, preferredHandle);

  if (!hasNavigationScopes) {
    return {
      ok: false,
      status: "missing_scopes",
      requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
      missingScopes,
      hasNavigationScopes: false,
      menuHandle: preferredHandle,
      menus: [],
      selectedMenu: null,
      registrationPath,
      registrationPageId,
      registrationPagePublished,
      message:
        "Approvefy does not have Online Store navigation permissions yet. Use the manual menu steps below, or grant the listed scopes in a future owner-authorized re-auth — scopes are not added automatically.",
      manualSetupSteps: baseManual,
      error: scopeProbe.error,
    };
  }

  if (!page?.id) {
    return {
      ok: false,
      status: "missing_registration_page",
      requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
      missingScopes: [],
      hasNavigationScopes: true,
      menuHandle: preferredHandle,
      menus: [],
      selectedMenu: null,
      registrationPath,
      registrationPageId: null,
      registrationPagePublished: false,
      message:
        "Publish the Customer Registration page before adding it to the native account menu.",
      manualSetupSteps: baseManual,
    };
  }

  if (!registrationPagePublished) {
    return {
      ok: false,
      status: "unpublished_registration_page",
      requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
      missingScopes: [],
      hasNavigationScopes: true,
      menuHandle: preferredHandle,
      menus: [],
      selectedMenu: null,
      registrationPath,
      registrationPageId,
      registrationPagePublished: false,
      message:
        "The Customer Registration page is unpublished. Publish it before adding a native account menu link.",
      manualSetupSteps: baseManual,
    };
  }

  const fetched = await fetchMenus(admin);
  if (fetched.error) {
    const accessDenied = /access.?denied|permission|scope/i.test(fetched.error);
    return {
      ok: false,
      status: accessDenied ? "missing_scopes" : "error",
      requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
      missingScopes: accessDenied ? [...OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES] : [],
      hasNavigationScopes: !accessDenied,
      menuHandle: preferredHandle,
      menus: [],
      selectedMenu: null,
      registrationPath,
      registrationPageId,
      registrationPagePublished,
      message: accessDenied
        ? "Navigation menu access was denied. Grant the required scopes or use manual setup."
        : "Could not load Online Store menus.",
      manualSetupSteps: baseManual,
      error: fetched.error,
    };
  }

  const menus = fetched.menus
    .map((m) => summarizeMenu(m, registrationPath, registrationPageId))
    .filter((m): m is CustomerAccountMenuSummary => Boolean(m));

  const selected =
    menus.find((m) => normalizeMenuHandle(m.handle) === preferredHandle) ||
    menus.find((m) => normalizeMenuHandle(m.handle) === DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE) ||
    null;

  if (!selected) {
    return {
      ok: false,
      status: "menu_not_found",
      requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
      missingScopes: [],
      hasNavigationScopes: true,
      menuHandle: preferredHandle,
      menus,
      selectedMenu: null,
      registrationPath,
      registrationPageId,
      registrationPagePublished,
      message: `No menu with handle “${preferredHandle}” was found. Choose another customer account menu or create the default menu in Shopify admin.`,
      manualSetupSteps: baseManual,
    };
  }

  return {
    ok: true,
    status: selected.hasRegisterLink ? "register_link_present" : "register_link_missing",
    requiredScopes: OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES,
    missingScopes: [],
    hasNavigationScopes: true,
    menuHandle: selected.handle,
    menus,
    selectedMenu: selected,
    registrationPath,
    registrationPageId,
    registrationPagePublished,
    message: selected.hasRegisterLink
      ? "Register already appears on the selected customer account menu."
      : "The selected customer account menu does not include your registration page yet.",
    manualSetupSteps: baseManual,
  };
}

export async function addRegisterLinkToCustomerAccountMenu(
  admin: AdminGraphqlClient,
  opts: {
    shop: string;
    confirmed: boolean;
    menuHandle?: string | null;
    menuId?: string | null;
    expectedFingerprint?: string | null;
    registrationPath?: string | null;
    registerLabel: string;
  },
): Promise<AddRegisterToMenuResult> {
  if (!opts.confirmed) {
    return {
      ok: false,
      status: "confirmation_required",
      missingScopes: [],
      menuHandle: null,
      menuId: null,
      userErrors: [],
      message: "Confirm before Approvefy modifies the customer account navigation menu.",
    };
  }

  const inspection = await inspectCustomerAccountMenuIntegration(admin, {
    shop: opts.shop,
    preferredHandle: opts.menuHandle,
    registrationPath: opts.registrationPath,
  });

  if (!inspection.hasNavigationScopes) {
    return {
      ok: false,
      status: "missing_scopes",
      missingScopes: inspection.missingScopes,
      menuHandle: inspection.menuHandle,
      menuId: null,
      userErrors: [],
      message: inspection.message,
    };
  }
  if (inspection.status === "missing_registration_page") {
    return {
      ok: false,
      status: "missing_registration_page",
      missingScopes: [],
      menuHandle: inspection.menuHandle,
      menuId: null,
      userErrors: [],
      message: inspection.message,
    };
  }
  if (inspection.status === "unpublished_registration_page") {
    return {
      ok: false,
      status: "unpublished_registration_page",
      missingScopes: [],
      menuHandle: inspection.menuHandle,
      menuId: null,
      userErrors: [],
      message: inspection.message,
    };
  }

  const preferredId = String(opts.menuId || "").trim();
  const preferredHandle = normalizeMenuHandle(opts.menuHandle || inspection.menuHandle);
  const fetched = await fetchMenus(admin);
  if (fetched.error) {
    return {
      ok: false,
      status: "error",
      missingScopes: [],
      menuHandle: preferredHandle,
      menuId: null,
      userErrors: [],
      message: sanitizeMessage(fetched.error),
    };
  }

  const live =
    fetched.menus.find((m) => preferredId && m.id === preferredId) ||
    fetched.menus.find((m) => normalizeMenuHandle(m.handle) === preferredHandle) ||
    null;

  if (!live) {
    return {
      ok: false,
      status: "menu_not_found",
      missingScopes: [],
      menuHandle: preferredHandle,
      menuId: null,
      userErrors: [],
      message: `Menu “${preferredHandle}” was not found.`,
    };
  }

  const liveFingerprint = menuItemsFingerprint(live.items);
  const expected = String(opts.expectedFingerprint || "").trim();
  if (expected && expected !== liveFingerprint) {
    return {
      ok: false,
      status: "concurrent_change",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors: [],
      message:
        "The menu changed since it was last loaded. Refresh the status and confirm again so existing items are preserved.",
    };
  }

  const built = appendRegisterLinkIfMissing(live.items, {
    title: opts.registerLabel,
    registrationPath: inspection.registrationPath,
    pageResourceId: inspection.registrationPageId,
  });

  if (built.alreadyPresent) {
    return {
      ok: true,
      status: "already_present",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors: [],
      message: "Register link is already on this menu. No changes were made.",
    };
  }

  const json = await runGraphql<{
    menuUpdate?: {
      menu?: { id?: string; handle?: string } | null;
      userErrors?: Array<{ field?: string[] | null; message?: string; code?: string }>;
    } | null;
  }>(
    admin,
    `#graphql
    mutation ApprovefyUpdateCustomerAccountMenu(
      $id: ID!
      $title: String!
      $items: [MenuItemUpdateInput!]!
    ) {
      menuUpdate(id: $id, title: $title, items: $items) {
        menu {
          id
          handle
        }
        userErrors {
          field
          message
          code
        }
      }
    }`,
    {
      id: live.id,
      title: live.title,
      items: built.items as MenuItemUpdatePayload[],
    },
  );

  const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
  const userErrors = json.data?.menuUpdate?.userErrors ?? [];
  if (topErr || userErrors.length) {
    return {
      ok: false,
      status: "mutation_failed",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors,
      message: sanitizeMessage(topErr || userErrors.map((e) => e.message).join("; ")),
    };
  }

  return {
    ok: true,
    status: "added",
    missingScopes: [],
    menuHandle: live.handle,
    menuId: json.data?.menuUpdate?.menu?.id || live.id,
    userErrors: [],
    message: "Register link added to the customer account menu. Existing items were preserved.",
  };
}

/**
 * Merchant-confirmed removal of Approvefy registration links only.
 * Switching Customer account experience away from Approvefy account menu does not
 * auto-delete Shopify navigation items — call this explicitly after confirmation.
 */
export async function removeRegisterLinkFromCustomerAccountMenu(
  admin: AdminGraphqlClient,
  opts: {
    shop: string;
    confirmed: boolean;
    menuHandle?: string | null;
    menuId?: string | null;
    expectedFingerprint?: string | null;
    registrationPath?: string | null;
  },
): Promise<AddRegisterToMenuResult> {
  if (!opts.confirmed) {
    return {
      ok: false,
      status: "confirmation_required",
      missingScopes: [],
      menuHandle: null,
      menuId: null,
      userErrors: [],
      message: "Confirm before Approvefy removes the Register link from the customer account menu.",
    };
  }

  const inspection = await inspectCustomerAccountMenuIntegration(admin, {
    shop: opts.shop,
    preferredHandle: opts.menuHandle,
    registrationPath: opts.registrationPath,
  });

  if (!inspection.hasNavigationScopes) {
    return {
      ok: false,
      status: "missing_scopes",
      missingScopes: inspection.missingScopes,
      menuHandle: inspection.menuHandle,
      menuId: null,
      userErrors: [],
      message: inspection.message,
    };
  }

  const preferredId = String(opts.menuId || "").trim();
  const preferredHandle = normalizeMenuHandle(opts.menuHandle || inspection.menuHandle);
  const fetched = await fetchMenus(admin);
  if (fetched.error) {
    return {
      ok: false,
      status: "error",
      missingScopes: [],
      menuHandle: preferredHandle,
      menuId: null,
      userErrors: [],
      message: sanitizeMessage(fetched.error),
    };
  }

  const live =
    fetched.menus.find((m) => preferredId && m.id === preferredId) ||
    fetched.menus.find((m) => normalizeMenuHandle(m.handle) === preferredHandle) ||
    null;

  if (!live) {
    return {
      ok: false,
      status: "menu_not_found",
      missingScopes: [],
      menuHandle: preferredHandle,
      menuId: null,
      userErrors: [],
      message: `Menu “${preferredHandle}” was not found.`,
    };
  }

  const liveFingerprint = menuItemsFingerprint(live.items);
  const expected = String(opts.expectedFingerprint || "").trim();
  if (expected && expected !== liveFingerprint) {
    return {
      ok: false,
      status: "concurrent_change",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors: [],
      message:
        "The menu changed since it was last loaded. Refresh the status and confirm again so unrelated items are preserved.",
    };
  }

  const built = removeRegisterLinksFromItems(
    live.items,
    inspection.registrationPath,
    inspection.registrationPageId,
  );

  if (built.removedCount < 1) {
    return {
      ok: true,
      status: "not_present",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors: [],
      removedCount: 0,
      message: "No Approvefy registration link was found on this menu. No changes were made.",
    };
  }

  const json = await runGraphql<{
    menuUpdate?: {
      menu?: { id?: string; handle?: string } | null;
      userErrors?: Array<{ field?: string[] | null; message?: string; code?: string }>;
    } | null;
  }>(
    admin,
    `#graphql
    mutation ApprovefyRemoveCustomerAccountRegisterLink(
      $id: ID!
      $title: String!
      $items: [MenuItemUpdateInput!]!
    ) {
      menuUpdate(id: $id, title: $title, items: $items) {
        menu {
          id
          handle
        }
        userErrors {
          field
          message
          code
        }
      }
    }`,
    {
      id: live.id,
      title: live.title,
      items: built.items as MenuItemUpdatePayload[],
    },
  );

  const topErr = (json.errors ?? []).map((e) => e.message).filter(Boolean).join("; ");
  const userErrors = json.data?.menuUpdate?.userErrors ?? [];
  if (topErr || userErrors.length) {
    return {
      ok: false,
      status: "mutation_failed",
      missingScopes: [],
      menuHandle: live.handle,
      menuId: live.id,
      userErrors,
      message: sanitizeMessage(topErr || userErrors.map((e) => e.message).join("; ")),
    };
  }

  return {
    ok: true,
    status: "removed",
    missingScopes: [],
    menuHandle: live.handle,
    menuId: json.data?.menuUpdate?.menu?.id || live.id,
    userErrors: [],
    removedCount: built.removedCount,
    message: `Removed ${built.removedCount} Approvefy registration link(s). Orders, Profile, and other menu items were preserved.`,
  };
}
