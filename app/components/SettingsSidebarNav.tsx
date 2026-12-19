/**
 * Settings in-page section navigation using Polaris App Home interstitial-nav.
 * Active destination is derived from URL search params only (no mirrored state).
 * Email → Notifications | Delivery. Branding lives in the notification editor.
 */

import type { SettingsNavUiStrings } from "../lib/settings-nav-ui-i18n";
import { getSettingsNavUiStrings } from "../lib/settings-nav-ui-i18n";

export const SETTINGS_SIDEBAR_NAV = [
  {
    id: "store-setting" as const,
    section: "store",
    label: "Store",
    icon: "store" as const,
  },
  {
    id: "checkout-protection" as const,
    section: "checkout-protection",
    label: "Checkout Protection",
    icon: "lock" as const,
  },
  {
    id: "language" as const,
    section: "language",
    label: "Language",
    icon: "language" as const,
  },
  {
    id: "customer-approval" as const,
    section: "approval",
    label: "Approval",
    icon: "check-circle" as const,
  },
  {
    id: "email-setting" as const,
    section: "email",
    label: "Email",
    icon: "email" as const,
  },
  {
    id: "legal" as const,
    section: "legal",
    label: "Legal",
    icon: "note" as const,
  },
] as const;

export type SettingsSidebarSectionId = (typeof SETTINGS_SIDEBAR_NAV)[number]["id"];

/** Notifications = 0, Delivery = 1. Legacy branding bookmarks redirect elsewhere. */
export type EmailSettingsSubIndex = 0 | 1;

const SECTION_ALIASES: Record<string, SettingsSidebarSectionId> = {
  store: "store-setting",
  "store-setting": "store-setting",
  "checkout-protection": "checkout-protection",
  language: "language",
  approval: "customer-approval",
  "customer-approval": "customer-approval",
  email: "email-setting",
  "email-setting": "email-setting",
  legal: "legal",
  privacy: "legal",
};

export type SettingsNavDestination =
  | { sectionId: Exclude<SettingsSidebarSectionId, "email-setting">; emailSub?: undefined }
  | { sectionId: "email-setting"; emailSub: EmailSettingsSubIndex };

/** Leaf destinations for the compact mobile selector. */
export const SETTINGS_MOBILE_NAV_OPTIONS: Array<{
  value: string;
  label: string;
  sectionId: SettingsSidebarSectionId;
  emailSub?: EmailSettingsSubIndex;
}> = [
  { value: "store", label: "Store", sectionId: "store-setting" },
  {
    value: "checkout-protection",
    label: "Checkout Protection",
    sectionId: "checkout-protection",
  },
  { value: "language", label: "Language", sectionId: "language" },
  { value: "approval", label: "Approval", sectionId: "customer-approval" },
  {
    value: "email-notifications",
    label: "Email · Notifications",
    sectionId: "email-setting",
    emailSub: 0,
  },
  {
    value: "email-delivery",
    label: "Email · Delivery",
    sectionId: "email-setting",
    emailSub: 1,
  },
  { value: "legal", label: "Legal", sectionId: "legal" },
];

/** Compatibility: old ?section=email&sub=branding bookmarks → unified editor Branding tab. */
export function legacyEmailBrandingRedirectPath(search: string): string | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const section = (params.get("section") ?? "").toLowerCase();
  const sub = (params.get("sub") ?? "").toLowerCase();
  const sectionId = SECTION_ALIASES[section];
  if (sectionId === "email-setting" && sub === "branding") {
    return "/app/settings/email/approval?tab=branding";
  }
  return null;
}

export function resolveSettingsSectionFromSearch(search: string): {
  sectionId: SettingsSidebarSectionId;
  emailSub: EmailSettingsSubIndex;
} {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const section = (params.get("section") ?? "").toLowerCase();
  const sub = (params.get("sub") ?? "").toLowerCase();
  const sectionId = SECTION_ALIASES[section] || "store-setting";
  let emailSub: EmailSettingsSubIndex = 0;
  if (sectionId === "email-setting") {
    // Legacy branding → treated as notifications until the redirect effect fires.
    if (sub === "delivery" || sub === "smtp") emailSub = 1;
    else emailSub = 0;
  }
  return { sectionId, emailSub };
}

export function mobileNavValueFromSearch(search: string): string {
  const { sectionId, emailSub } = resolveSettingsSectionFromSearch(search);
  if (sectionId === "email-setting") {
    if (emailSub === 1) return "email-delivery";
    return "email-notifications";
  }
  const item = SETTINGS_SIDEBAR_NAV.find((entry) => entry.id === sectionId);
  return item?.section ?? "store";
}

export function buildSettingsSectionHref(
  pathname: string,
  currentSearch: string,
  sectionId: SettingsSidebarSectionId,
  emailSub?: EmailSettingsSubIndex,
): string {
  const item = SETTINGS_SIDEBAR_NAV.find((entry) => entry.id === sectionId);
  if (!item) return pathname;
  const params = new URLSearchParams(
    currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch,
  );
  params.set("section", item.section);
  if (sectionId === "email-setting") {
    const subName = emailSub === 1 ? "delivery" : "notifications";
    params.set("sub", subName);
  } else {
    params.delete("sub");
  }
  if (sectionId !== "language") {
    params.delete("tf");
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

type SettingsSidebarNavProps = {
  activeSectionId: SettingsSidebarSectionId;
  emailSubIndex: EmailSettingsSubIndex;
  pathname: string;
  search: string;
  onSelect: (sectionId: SettingsSidebarSectionId, emailSub?: EmailSettingsSubIndex) => void;
  navUi?: SettingsNavUiStrings;
};

function sidebarLabel(itemId: SettingsSidebarSectionId, navUi: SettingsNavUiStrings): string {
  switch (itemId) {
    case "store-setting":
      return navUi.store;
    case "checkout-protection":
      return navUi.checkoutProtection;
    case "language":
      return navUi.language;
    case "customer-approval":
      return navUi.approval;
    case "email-setting":
      return navUi.email;
    case "legal":
      return navUi.legal;
    default:
      return itemId;
  }
}

function NavRow({
  label,
  icon,
  href,
  isActive,
  isSectionContext,
  onSelect,
  iconSize,
}: {
  label: string;
  icon: typeof SETTINGS_SIDEBAR_NAV[number]["icon"] | "send" | "theme-template";
  href: string;
  /** True only for the current leaf destination (single active highlight). */
  isActive: boolean;
  /** Parent context styling without competing with a leaf active row. */
  isSectionContext?: boolean;
  onSelect: () => void;
  iconSize?: "small" | "base";
}) {
  const emphasize = isActive || Boolean(isSectionContext);
  return (
    <s-clickable
      href={href}
      padding="small-200"
      borderRadius="base"
      background={isActive ? "subdued" : "transparent"}
      accessibilityLabel={label}
      onClick={(event) => {
        event.preventDefault?.();
        onSelect();
      }}
    >
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-icon
          type={icon}
          size={iconSize}
          tone={emphasize ? "info" : "neutral"}
          color={emphasize ? "base" : "subdued"}
        />
        <s-text type={emphasize ? "strong" : "generic"}>{label}</s-text>
      </s-stack>
    </s-clickable>
  );
}

/**
 * Desktop/tablet interstitial-nav sidebar for Settings sections.
 */
export function SettingsSidebarNav({
  activeSectionId,
  emailSubIndex,
  pathname,
  search,
  onSelect,
  navUi: navUiProp,
}: SettingsSidebarNavProps) {
  const navUi = navUiProp || getSettingsNavUiStrings("en");
  return (
    <s-section padding="none" accessibilityLabel="Settings sections">
      <s-box padding="small-200">
        <s-stack gap="small-100">
          {SETTINGS_SIDEBAR_NAV.map((item, index) => {
            const isSectionActive = activeSectionId === item.id;
            const isEmail = item.id === "email-setting";
            const isLeafActive = isSectionActive && !isEmail;
            const href = buildSettingsSectionHref(pathname, search, item.id);

            return (
              <s-stack key={item.id} gap="small-100">
                {index > 0 ? (
                  <s-box paddingInline="small-100">
                    <s-divider />
                  </s-box>
                ) : null}
                <NavRow
                  label={sidebarLabel(item.id, navUi)}
                  icon={item.icon}
                  href={href}
                  isActive={isLeafActive}
                  isSectionContext={isEmail && isSectionActive}
                  onSelect={() => onSelect(item.id)}
                />
                {isEmail && isSectionActive ? (
                  <s-box paddingInlineStart="base">
                    <s-stack gap="small-100">
                      <NavRow
                        label={navUi.notifications}
                        icon="email"
                        iconSize="small"
                        href={buildSettingsSectionHref(pathname, search, "email-setting", 0)}
                        isActive={emailSubIndex === 0}
                        onSelect={() => onSelect("email-setting", 0)}
                      />
                      <NavRow
                        label={navUi.delivery}
                        icon="send"
                        iconSize="small"
                        href={buildSettingsSectionHref(pathname, search, "email-setting", 1)}
                        isActive={emailSubIndex === 1}
                        onSelect={() => onSelect("email-setting", 1)}
                      />
                    </s-stack>
                  </s-box>
                ) : null}
              </s-stack>
            );
          })}
        </s-stack>
      </s-box>
    </s-section>
  );
}

type SettingsMobileNavSelectProps = {
  search: string;
  onSelect: (sectionId: SettingsSidebarSectionId, emailSub?: EmailSettingsSubIndex) => void;
  navUi?: SettingsNavUiStrings;
};

/**
 * Compact section selector shown when the Settings container is narrow.
 */
export function SettingsMobileNavSelect({
  search,
  onSelect,
  navUi: navUiProp,
}: SettingsMobileNavSelectProps) {
  const navUi = navUiProp || getSettingsNavUiStrings("en");
  const value = mobileNavValueFromSearch(search);
  const mobileLabels: Record<string, string> = {
    store: navUi.store,
    "checkout-protection": navUi.checkoutProtection,
    language: navUi.language,
    approval: navUi.approval,
    "email-notifications": navUi.emailNotifications,
    "email-delivery": navUi.emailDelivery,
    legal: navUi.legal,
  };
  return (
    <s-select
      label="Settings section"
      labelAccessibilityVisibility="exclusive"
      value={value}
      onChange={(event) => {
        const next = event.currentTarget.value;
        const option = SETTINGS_MOBILE_NAV_OPTIONS.find((entry) => entry.value === next);
        if (!option) return;
        onSelect(option.sectionId, option.emailSub);
      }}
    >
      {SETTINGS_MOBILE_NAV_OPTIONS.map((option) => (
        <s-option key={option.value} value={option.value}>
          {mobileLabels[option.value] || option.label}
        </s-option>
      ))}
    </s-select>
  );
}
