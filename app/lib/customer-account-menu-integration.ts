/**
 * Native Shopify customer-account menu integration (pure helpers).
 *
 * Horizon / Hyper / Theme Store headers use `<shopify-account menu="…">`.
 * Approvefy adds a Register item to that Online Store navigation menu via
 * Admin `menuUpdate` — never by replacing or hiding the native component.
 *
 * @see https://shopify.dev/docs/storefronts/themes/customer-engagement/account-component
 * @see https://shopify.dev/docs/api/storefront-web-components/components/shopify-account
 * @see https://shopify.dev/docs/api/admin-graphql/latest/mutations/menuUpdate
 */

import { findMissingScopes, parseScopeList } from "./optional-feature-scopes";

export const DEFAULT_CUSTOMER_ACCOUNT_MENU_HANDLE = "customer-account-main-menu";

/** Required for menus / menuUpdate. Granted on demand through optional_scopes. */
export const OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES = [
  "read_online_store_navigation",
  "write_online_store_navigation",
] as const;

export type OnlineStoreNavigationScope =
  (typeof OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES)[number];

export type MenuItemSnapshot = {
  id?: string | null;
  title: string;
  type: string;
  url?: string | null;
  resourceId?: string | null;
  tags?: string[] | null;
  items?: MenuItemSnapshot[] | null;
};

export type MenuItemUpdatePayload = {
  id?: string;
  title: string;
  type: string;
  url?: string | null;
  resourceId?: string | null;
  tags?: string[];
  items?: MenuItemUpdatePayload[];
};

export type RegisterMenuLinkInput = {
  title: string;
  registrationPath: string;
  pageResourceId?: string | null;
};

export function sessionHasOnlineStoreNavigationScopes(
  scopeCsv: string | null | undefined,
): { granted: string[]; missing: OnlineStoreNavigationScope[]; ok: boolean } {
  const granted = parseScopeList(scopeCsv);
  const missing = findMissingScopes(granted, OPTIONAL_ONLINE_STORE_NAVIGATION_SCOPES);
  return { granted, missing, ok: missing.length === 0 };
}

export function normalizeMenuHandle(raw: string | null | undefined): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^#+/, "");
}

/**
 * Accept the Shopify default handle and any non-empty custom handle a theme
 * may pass to `<shopify-account menu="…">` (verified by Admin menus lookup).
 */
export function isUsableCustomerAccountMenuHandle(handle: string | null | undefined): boolean {
  const h = normalizeMenuHandle(handle);
  return h.length > 0 && /^[a-z0-9][a-z0-9-_]*$/i.test(h);
}

export function parseShopifyAccountMenuAttribute(
  menuAttr: string | null | undefined,
): string | null {
  const h = normalizeMenuHandle(menuAttr);
  if (!isUsableCustomerAccountMenuHandle(h)) return null;
  return h;
}

export function normalizeStorefrontPath(pathOrUrl: string | null | undefined): string {
  const raw = String(pathOrUrl || "").trim();
  if (!raw) return "";
  try {
    if (/^https?:\/\//i.test(raw) || raw.startsWith("//")) {
      const u = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
      return (u.pathname || "/").replace(/\/+$/, "") || "/";
    }
  } catch {
    /* fall through */
  }
  const bare = raw.split(/[?#]/)[0] || "/";
  const path = bare.startsWith("/") ? bare : `/${bare}`;
  return path.replace(/\/+$/, "") || "/";
}

export function pathsMatchRegistration(
  candidate: string | null | undefined,
  registrationPath: string,
): boolean {
  const a = normalizeStorefrontPath(candidate).toLowerCase();
  const b = normalizeStorefrontPath(registrationPath).toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  // A home link must never match every other menu item.
  if (a === "/" || b === "/") return false;
  // Locale-prefixed storefront paths: /fr/pages/customer-registration
  return a.endsWith(b) || b.endsWith(a);
}

function walkItems(
  items: MenuItemSnapshot[] | null | undefined,
  visit: (item: MenuItemSnapshot) => boolean,
): boolean {
  if (!Array.isArray(items)) return false;
  for (const item of items) {
    if (!item) continue;
    if (visit(item)) return true;
    if (walkItems(item.items || [], visit)) return true;
  }
  return false;
}

export function menuContainsRegistrationLink(
  items: MenuItemSnapshot[] | null | undefined,
  registrationPath: string,
  pageResourceId?: string | null,
): boolean {
  const pageId = String(pageResourceId || "").trim();
  return walkItems(items, (item) => {
    if (pageId && String(item.resourceId || "").trim() === pageId) return true;
    if (pathsMatchRegistration(item.url, registrationPath)) return true;
    return false;
  });
}

export function flattenMenuItemIds(items: MenuItemSnapshot[] | null | undefined): string[] {
  const out: string[] = [];
  walkItems(items, (item) => {
    if (item.id) out.push(String(item.id));
    return false;
  });
  return out;
}

/** Stable fingerprint to detect concurrent merchant edits before menuUpdate. */
export function menuItemsFingerprint(items: MenuItemSnapshot[] | null | undefined): string {
  const parts: string[] = [];
  const walk = (list: MenuItemSnapshot[] | null | undefined, depth: number) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item) continue;
      parts.push(
        [
          depth,
          item.id || "",
          item.type || "",
          item.title || "",
          item.url || "",
          item.resourceId || "",
        ].join("|"),
      );
      walk(item.items || [], depth + 1);
    }
  };
  walk(items, 0);
  return parts.join("\n");
}

export function toMenuItemUpdatePayload(item: MenuItemSnapshot): MenuItemUpdatePayload {
  const payload: MenuItemUpdatePayload = {
    title: String(item.title || "").trim() || "Link",
    type: String(item.type || "HTTP").toUpperCase(),
  };
  if (item.id) payload.id = String(item.id);
  if (item.url != null && String(item.url).trim()) payload.url = String(item.url);
  if (item.resourceId != null && String(item.resourceId).trim()) {
    payload.resourceId = String(item.resourceId);
  }
  if (Array.isArray(item.tags) && item.tags.length > 0) payload.tags = [...item.tags];
  const children = Array.isArray(item.items) ? item.items : [];
  payload.items = children.map((child) => toMenuItemUpdatePayload(child));
  return payload;
}

export function buildRegisterMenuItem(input: RegisterMenuLinkInput): MenuItemUpdatePayload {
  const title = String(input.title || "").trim() || "Register";
  const pageId = String(input.pageResourceId || "").trim();
  const path = normalizeStorefrontPath(input.registrationPath) || "/pages/customer-registration";
  if (pageId) {
    return {
      title,
      type: "PAGE",
      resourceId: pageId,
      url: path,
      items: [],
    };
  }
  return {
    title,
    type: "HTTP",
    url: path,
    items: [],
  };
}

/**
 * Preserve every existing item (ids, order, nesting). Append Register only when absent.
 */
export function appendRegisterLinkIfMissing(
  items: MenuItemSnapshot[] | null | undefined,
  input: RegisterMenuLinkInput,
): { items: MenuItemUpdatePayload[]; alreadyPresent: boolean } {
  const existing = Array.isArray(items) ? items : [];
  if (menuContainsRegistrationLink(existing, input.registrationPath, input.pageResourceId)) {
    return {
      items: existing.map((item) => toMenuItemUpdatePayload(item)),
      alreadyPresent: true,
    };
  }
  return {
    items: [...existing.map((item) => toMenuItemUpdatePayload(item)), buildRegisterMenuItem(input)],
    alreadyPresent: false,
  };
}

function itemMatchesRegistration(
  item: MenuItemSnapshot,
  registrationPath: string,
  pageResourceId?: string | null,
): boolean {
  const pageId = String(pageResourceId || "").trim();
  if (pageId && String(item.resourceId || "").trim() === pageId) return true;
  return pathsMatchRegistration(item.url, registrationPath);
}

/**
 * Remove only top-level and nested items that point at the Approvefy registration
 * destination. Preserve all other items, IDs, order, and nesting.
 * Disabling Approvefy account menu in Settings does NOT auto-remove Shopify menu links.
 */
export function removeRegisterLinksFromItems(
  items: MenuItemSnapshot[] | null | undefined,
  registrationPath: string,
  pageResourceId?: string | null,
): { items: MenuItemUpdatePayload[]; removedCount: number } {
  let removedCount = 0;
  const walk = (list: MenuItemSnapshot[] | null | undefined): MenuItemUpdatePayload[] => {
    if (!Array.isArray(list)) return [];
    const out: MenuItemUpdatePayload[] = [];
    for (const item of list) {
      if (!item) continue;
      if (itemMatchesRegistration(item, registrationPath, pageResourceId)) {
        removedCount += 1;
        // Keep unrelated links nested under the removed item.
        out.push(...walk(item.items || []));
        continue;
      }
      const payload = toMenuItemUpdatePayload({ ...item, items: [] });
      payload.items = walk(item.items || []);
      out.push(payload);
    }
    return out;
  };
  return { items: walk(items), removedCount };
}

/**
 * Shopify opens the account sheet only for New Customer Accounts. On Classic
 * accounts the avatar links straight to the sign-in page.
 * https://shopify.dev/docs/storefronts/themes/customer-engagement/account-component
 */
export function customerAccountsSupportMenu(version: string | null | undefined): boolean {
  return version !== "classic" && version !== "disabled";
}

export type CustomerAccountMenuIntegrationStatusCode =
  | "unsupported_accounts"
  | "missing_scopes"
  | "unpublished_registration_page"
  | "missing_registration_page"
  | "menu_not_found"
  | "register_link_present"
  | "register_link_missing"
  | "error";
