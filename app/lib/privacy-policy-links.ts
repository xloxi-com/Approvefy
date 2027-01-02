/**
 * Merchant-facing policy link catalog for Privacy / Settings → Legal.
 * Canonical public host: https://approvefy.xloxi.com
 * Never invent URLs; never expose repository paths in the UI layer.
 */
import fs from "node:fs";
import path from "node:path";
import { WORKERS_LEGAL_PUBLICATION_FILES } from "./workers-bundled-assets.generated";

function isWorkersLegalRuntime(): boolean {
  if ((process.env.APPROVEFY_RUNTIME || "").trim().toLowerCase() === "cloudflare") {
    return true;
  }
  const userAgent =
    typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  return userAgent === "Cloudflare-Workers";
}

export type PolicyPublicationStatus = "ready" | "unpublished" | "incomplete";

export type PrivacyPolicyLink = {
  id: string;
  title: string;
  description: string;
  /** Public URL when configured; null when no public URL has been designated. */
  url: string | null;
  status: PolicyPublicationStatus;
  statusLabel: string;
};

type PolicyDef = {
  id: string;
  title: string;
  description: string;
  /** Canonical public URL on approvefy.xloxi.com — do not invent hosts. */
  url: string | null;
  /** Server-only path used to detect incomplete drafts; never shown in UI. */
  sourceRel: string;
};

export const APPROVEFY_CANONICAL_ORIGIN = "https://approvefy.xloxi.com";

/** Configured publication targets on the canonical Approvefy public site. */
export const CONFIGURED_PRIVACY_POLICY_DEFS: ReadonlyArray<PolicyDef> = Object.freeze([
  {
    id: "privacy",
    title: "Privacy Policy",
    description: "How Approvefy handles personal data for your store.",
    url: `${APPROVEFY_CANONICAL_ORIGIN}/privacy`,
    sourceRel: "docs/legal-publication/privacy.md",
  },
  {
    id: "terms",
    title: "Terms of Service",
    description: "Terms that apply when you use Approvefy.",
    url: `${APPROVEFY_CANONICAL_ORIGIN}/terms`,
    sourceRel: "docs/legal-publication/terms.md",
  },
  {
    id: "dpa",
    title: "Merchant Data Processing Agreement",
    description: "Processor terms for customer registration data.",
    url: `${APPROVEFY_CANONICAL_ORIGIN}/dpa`,
    sourceRel: "docs/legal-publication/dpa.md",
  },
  {
    id: "subprocessors",
    title: "Subprocessors",
    description: "Vendors that may process data on Approvefy’s behalf.",
    url: `${APPROVEFY_CANONICAL_ORIGIN}/subprocessors`,
    sourceRel: "docs/legal-publication/subprocessors.md",
  },
]);

function isIncompleteDraft(body: string): boolean {
  return /OWNER_CONFIRM|\[OWNER|\*\*OPEN\*\*|not published|unpublished|pending publication/i.test(
    body,
  );
}

/**
 * Build merchant-safe policy links. Marks drafts with owner placeholders as incomplete.
 * Public pages on approvefy.xloxi.com are the canonical destinations (not xloxi.com/approvefy/…).
 */
export function buildPrivacyPolicyLinks(repoRoot: string = process.cwd()): PrivacyPolicyLink[] {
  return CONFIGURED_PRIVACY_POLICY_DEFS.map((def) => {
    let incomplete = false;
    try {
      if (isWorkersLegalRuntime()) {
        const bundled = WORKERS_LEGAL_PUBLICATION_FILES[def.sourceRel];
        incomplete = bundled ? isIncompleteDraft(bundled) : true;
      } else {
        const allowed = CONFIGURED_PRIVACY_POLICY_DEFS.some((item) => item.sourceRel === def.sourceRel);
        const abs = path.resolve(repoRoot, def.sourceRel);
        const allowedRoot = path.resolve(repoRoot, "docs", "legal-publication");
        if (
          allowed &&
          abs.startsWith(allowedRoot + path.sep) &&
          fs.existsSync(abs)
        ) {
          incomplete = isIncompleteDraft(fs.readFileSync(abs, "utf8"));
        } else {
          incomplete = true;
        }
      }
    } catch {
      incomplete = true;
    }

    let status: PolicyPublicationStatus = "ready";
    let statusLabel = "Available";
    if (incomplete) {
      status = "incomplete";
      statusLabel = "Draft — pending review";
    } else if (def.url) {
      // Pages exist on the public site; treat as available when draft markers cleared.
      status = "ready";
      statusLabel = "Available";
    }

    return {
      id: def.id,
      title: def.title,
      description: def.description,
      url: def.url,
      status,
      statusLabel,
    };
  });
}

/** True when retention execute is allowed (mirrors privacy/settings action safeguards). */
export function isPrivacyRetentionExecuteAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.APPROVEFY_ALLOW_PRIVACY_RETENTION_ON_ANY_DB === "1" ||
    env.APPROVEFY_ISOLATED_TEST === "1" ||
    (env.DATABASE_URL || "").includes("approvefy_v2_staging") ||
    (env.DATABASE_URL || "").includes("127.0.0.1")
  );
}
