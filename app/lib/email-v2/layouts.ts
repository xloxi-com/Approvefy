/**
 * Visual layout presets. Content, branding, and delivery stay outside these tokens.
 * Exactly five presets share one renderer.
 */

export const EMAIL_LAYOUT_IDS = ["minimal", "modern", "corporate", "elegant", "bold"] as const;

export type EmailLayoutId = (typeof EMAIL_LAYOUT_IDS)[number];

export type EmailLayoutHeader = "plain" | "card" | "band" | "rule" | "solid";

export type EmailLayoutDefinition = {
  id: EmailLayoutId;
  name: string;
  description: string;
  header: EmailLayoutHeader;
  fontFamily: string;
  emailBg: string;
  textColor: string;
  primaryColor: string;
  buttonColor: string;
  buttonTextColor: string;
  buttonRadius: number;
  cardRadius: number;
  contentWidth: number;
};

const SANS =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',Times,serif";

export const EMAIL_LAYOUTS: EmailLayoutDefinition[] = [
  {
    id: "minimal",
    name: "Minimal",
    description: "White background, simple logo, and a clear heading.",
    header: "plain",
    fontFamily: SANS,
    emailBg: "#ffffff",
    textColor: "#3f3f46",
    primaryColor: "#18181b",
    buttonColor: "#18181b",
    buttonTextColor: "#ffffff",
    buttonRadius: 4,
    cardRadius: 0,
    contentWidth: 600,
  },
  {
    id: "modern",
    name: "Modern",
    description: "Soft background with a rounded content card.",
    header: "card",
    fontFamily: SANS,
    emailBg: "#f4f4f5",
    textColor: "#3f3f46",
    primaryColor: "#18181b",
    buttonColor: "#18181b",
    buttonTextColor: "#ffffff",
    buttonRadius: 8,
    cardRadius: 16,
    contentWidth: 600,
  },
  {
    id: "corporate",
    name: "Corporate",
    description: "Branded header with a structured business layout.",
    header: "band",
    fontFamily: SANS,
    emailBg: "#eef2f6",
    textColor: "#334155",
    primaryColor: "#1e293b",
    buttonColor: "#1e293b",
    buttonTextColor: "#ffffff",
    buttonRadius: 2,
    cardRadius: 2,
    contentWidth: 600,
  },
  {
    id: "elegant",
    name: "Elegant",
    description: "Refined type, a subtle accent, and calm spacing.",
    header: "rule",
    fontFamily: SERIF,
    emailBg: "#f6f3ee",
    textColor: "#3f3a34",
    primaryColor: "#8a6a45",
    buttonColor: "#8a6a45",
    buttonTextColor: "#ffffff",
    buttonRadius: 0,
    cardRadius: 0,
    contentWidth: 600,
  },
  {
    id: "bold",
    name: "Bold",
    description: "Strong header, high-contrast button, and a clean footer.",
    header: "solid",
    fontFamily: SANS,
    emailBg: "#f8fafc",
    textColor: "#1f2937",
    primaryColor: "#111827",
    buttonColor: "#111827",
    buttonTextColor: "#ffffff",
    buttonRadius: 6,
    cardRadius: 0,
    contentWidth: 600,
  },
];

const LAYOUT_BY_ID = new Map(EMAIL_LAYOUTS.map((layout) => [layout.id, layout]));

/** Previous gallery ids and preset ids mapped onto the five layouts. */
export const LEGACY_DESIGN_TO_LAYOUT: Record<string, EmailLayoutId> = {
  signature: "modern",
  minimal: "minimal",
  corporate: "corporate",
  welcome: "modern",
  elegant: "elegant",
  commerce: "bold",
  wholesale: "corporate",
  "modern-dark": "bold",
  essential: "minimal",
  executive: "corporate",
  professional: "corporate",
  friendly: "modern",
  "b2b-formal": "corporate",
  "with-next-steps": "modern",
  empathetic: "elegant",
  reapply: "minimal",
  "legal-style": "corporate",
  "support-focused": "bold",
};

const LEGACY_IDS = new Set(
  Object.keys(LEGACY_DESIGN_TO_LAYOUT).filter((id) => !LAYOUT_BY_ID.has(id as EmailLayoutId)),
);

export function isEmailLayoutId(value: string | null | undefined): value is EmailLayoutId {
  return LAYOUT_BY_ID.has((value ?? "").trim() as EmailLayoutId);
}

export function isLegacyDesignId(value: string | null | undefined): boolean {
  return LEGACY_IDS.has((value ?? "").trim());
}

/** Empty or unknown ids resolve to Minimal (new-install default). */
export function resolveLayoutId(value: string | null | undefined): EmailLayoutId {
  const raw = (value ?? "").trim();
  if (isEmailLayoutId(raw)) return raw;
  const mapped = LEGACY_DESIGN_TO_LAYOUT[raw];
  if (mapped) return mapped;
  return "minimal";
}

export function getEmailLayout(id: string | null | undefined): EmailLayoutDefinition {
  return LAYOUT_BY_ID.get(resolveLayoutId(id)) ?? EMAIL_LAYOUTS[0];
}
