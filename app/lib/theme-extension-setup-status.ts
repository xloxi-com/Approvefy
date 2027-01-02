/** Block / embed filenames from extensions/registration-form/blocks/*.liquid */
export const APP_EMBED_BLOCK_HANDLE = "app-embed";
export const REGISTRATION_FORM_BLOCK_HANDLE = "registration-form";
export const THEME_EXTENSION_HANDLE = "registration-form";

export type ThemeExtensionSetupFlags = {
  appEmbedEnabled: boolean;
  registrationFormBlockOnPage: boolean;
};

function normalizeHandle(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function activationIsActive(status: unknown): boolean {
  return status === "active";
}

function embedTarget(target: unknown): boolean {
  return target === "body" || target === "head" || target === "compliance_head";
}

/**
 * Parse `shopify.app.extensions()` (App Home App API) for theme setup steps.
 * Theme app extension activation data reflects the published theme.
 */
export function parseThemeExtensionSetupStatus(extensions: unknown[]): ThemeExtensionSetupFlags {
  const result: ThemeExtensionSetupFlags = {
    appEmbedEnabled: false,
    registrationFormBlockOnPage: false,
  };

  for (const ext of extensions) {
    if (!ext || typeof ext !== "object") continue;
    const extension = ext as Record<string, unknown>;
    if (extension.type !== "theme_app_extension") continue;

    const activations = extension.activations;
    if (!Array.isArray(activations)) continue;

    for (const activation of activations) {
      if (!activation || typeof activation !== "object") continue;
      const act = activation as Record<string, unknown>;
      if (!activationIsActive(act.status)) continue;

      const handle = normalizeHandle(act.handle);
      const target = act.target;

      if (embedTarget(target) && (handle === APP_EMBED_BLOCK_HANDLE || handle.endsWith("app-embed"))) {
        result.appEmbedEnabled = true;
        continue;
      }

      if (
        target === "section" &&
        (handle === REGISTRATION_FORM_BLOCK_HANDLE || handle.endsWith("registration-form"))
      ) {
        result.registrationFormBlockOnPage = true;
      }
    }
  }

  return result;
}

/**
 * Theme JSON stores app blocks as `shopify://apps/{app-handle}/blocks/{block-handle}/{extension-uid}`.
 * Several Approvefy apps (production/local `approvefy`, hosted `approvefy-preview`) can be installed
 * on one store with identical block handles, so only the app segment identifies the owner.
 */
export type ThemeAppIdentity = {
  appHandle?: string | null;
  apiKey?: string | null;
};

export type ParsedAppBlockType = {
  appSegment: string;
  blockHandle: string;
  extensionUid: string | null;
};

const APP_BLOCK_TYPE_RE = /^shopify:\/\/apps\/([^/]+)\/blocks\/([^/]+)(?:\/([^/]+))?\/?$/i;

export function parseAppBlockType(type: unknown): ParsedAppBlockType | null {
  if (typeof type !== "string") return null;
  const match = APP_BLOCK_TYPE_RE.exec(type.trim());
  if (!match) return null;
  return {
    appSegment: match[1].toLowerCase(),
    blockHandle: match[2].toLowerCase(),
    extensionUid: match[3] ? match[3].toLowerCase() : null,
  };
}

let resolvedAppHandle: string | null = null;

/** Records `currentAppInstallation.app.handle` (constant for a deployment's API key). */
export function setResolvedThemeAppHandle(handle: unknown): void {
  const normalized = normalizeHandle(handle);
  if (normalized) resolvedAppHandle = normalized;
}

export function resetResolvedThemeAppHandleForTests(): void {
  resolvedAppHandle = null;
}

export function currentThemeAppIdentity(): ThemeAppIdentity {
  const env = typeof process !== "undefined" ? process.env : undefined;
  return {
    appHandle: resolvedAppHandle || normalizeHandle(env?.SHOPIFY_APP_HANDLE) || null,
    apiKey: normalizeHandle(env?.SHOPIFY_API_KEY) || null,
  };
}

export function blockTypeMatchesApprovefyBlock(
  type: unknown,
  blockHandle: string,
  identity: ThemeAppIdentity = currentThemeAppIdentity(),
): boolean {
  const parsed = parseAppBlockType(type);
  if (!parsed || parsed.blockHandle !== blockHandle.toLowerCase()) return false;
  const appHandle = normalizeHandle(identity.appHandle);
  const apiKey = normalizeHandle(identity.apiKey);
  if (appHandle && parsed.appSegment === appHandle) return true;
  if (apiKey && parsed.appSegment === apiKey) return true;
  return false;
}

export type RegistrationTemplateBlockScan = {
  /** Enabled Registration Form blocks of this app in enabled sections. */
  activeBlocks: number;
  inAppsSection: boolean;
  /** e.g. Horizon `main-page`, which accepts `@app` blocks. */
  inOtherSection: boolean;
};

/**
 * Shopify validates template JSON on save, so an app block stored in any section is one the
 * section accepts — not only dedicated `apps` sections.
 */
export function scanRegistrationTemplateBlocks(
  template: unknown,
  identity: ThemeAppIdentity = currentThemeAppIdentity(),
): RegistrationTemplateBlockScan {
  const scan: RegistrationTemplateBlockScan = {
    activeBlocks: 0,
    inAppsSection: false,
    inOtherSection: false,
  };
  if (!template || typeof template !== "object") return scan;
  const sections = (template as { sections?: unknown }).sections;
  if (!sections || typeof sections !== "object") return scan;

  for (const section of Object.values(sections as Record<string, unknown>)) {
    if (!section || typeof section !== "object") continue;
    const s = section as { type?: unknown; disabled?: unknown; blocks?: unknown };
    if (s.disabled === true || !s.blocks || typeof s.blocks !== "object") continue;
    for (const block of Object.values(s.blocks as Record<string, unknown>)) {
      if (!block || typeof block !== "object") continue;
      const b = block as { type?: unknown; disabled?: unknown };
      if (b.disabled === true) continue;
      if (!blockTypeMatchesApprovefyBlock(b.type, REGISTRATION_FORM_BLOCK_HANDLE, identity)) continue;
      scan.activeBlocks += 1;
      if (s.type === "apps") scan.inAppsSection = true;
      else scan.inOtherSection = true;
    }
  }
  return scan;
}

export type RegistrationPageSetupVerificationInput = {
  pageExists: boolean;
  pageUsesDedicatedTemplate: boolean;
  templateFileExists: boolean;
  blockOnTemplate: boolean;
  themeCheckAvailable: boolean;
  extensionBlockActive?: boolean;
};

/**
 * Verifies that "Add registration page" is genuinely complete on the published theme:
 * - /pages/customer-registration exists
 * - the page uses template suffix "customer-registration"
 * - the dedicated template file exists and contains an active Registration Form block
 *   (or, when theme file reads are unavailable, the extension activation API reports it active)
 */
export function isRegistrationPageSetupComplete(
  input: RegistrationPageSetupVerificationInput,
): boolean {
  if (!input.pageExists || !input.pageUsesDedicatedTemplate) return false;
  if (input.themeCheckAvailable) {
    return input.templateFileExists && input.blockOnTemplate;
  }
  return input.extensionBlockActive === true;
}
