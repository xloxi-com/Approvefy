/**
 * Visual layout presets. Content, branding, and delivery stay outside these tokens.
 * Exactly five presets share one renderer.
 */

export const EMAIL_LAYOUT_IDS = ["minimal", "modern", "corporate", "elegant", "bold"] as const;

export type EmailLayoutId = (typeof EMAIL_LAYOUT_IDS)[number];

export type EmailLayoutHeader = "plain" | "card" | "band" | "rule" | "solid";

/** Premium default palette. Saved merchant colors always win over these tokens. */
export const EMAIL_DEFAULT_PALETTE = {
  primary: "#174C3C",
  button: "#174C3C",
  buttonText: "#FFFFFF",
  emailBg: "#F4F6F5",
  contentBg: "#FFFFFF",
  heading: "#182A25",
  body: "#475569",
  secondary: "#64748B",
  border: "#E2E8E5",
  approved: "#15803D",
  approvedBg: "#ECFDF3",
  pending: "#B45309",
  pendingBg: "#FFFBEB",
  rejected: "#B91C1C",
  rejectedBg: "#FEF2F2",
  info: "#1D4ED8",
  infoBg: "#EFF6FF",
} as const;

export type EmailLayoutDefinition = {
  id: EmailLayoutId;
  name: string;
  description: string;
  header: EmailLayoutHeader;
  fontFamily: string;
  emailBg: string;
  textColor: string;
  headingColor: string;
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

const SHARED = {
  emailBg: EMAIL_DEFAULT_PALETTE.emailBg,
  textColor: EMAIL_DEFAULT_PALETTE.body,
  headingColor: EMAIL_DEFAULT_PALETTE.heading,
  primaryColor: EMAIL_DEFAULT_PALETTE.primary,
  buttonColor: EMAIL_DEFAULT_PALETTE.button,
  buttonTextColor: EMAIL_DEFAULT_PALETTE.buttonText,
  contentWidth: 600,
} as const;

export const EMAIL_LAYOUTS: EmailLayoutDefinition[] = [
  {
    id: "minimal",
    name: "Minimal",
    description: "Clean white surface, refined type, and quiet spacing.",
    header: "plain",
    fontFamily: SANS,
    ...SHARED,
    buttonRadius: 6,
    cardRadius: 8,
  },
  {
    id: "modern",
    name: "Modern",
    description: "Branded header, compact status, and a prominent action.",
    header: "card",
    fontFamily: SANS,
    ...SHARED,
    buttonRadius: 8,
    cardRadius: 12,
  },
  {
    id: "corporate",
    name: "Classic",
    description: "Structured business letter with a formal header and footer.",
    header: "band",
    fontFamily: SANS,
    ...SHARED,
    buttonRadius: 4,
    cardRadius: 4,
  },
  {
    id: "elegant",
    name: "Elegant",
    description: "Serif type, a fine accent rule, and calm correspondence.",
    header: "rule",
    fontFamily: SERIF,
    ...SHARED,
    buttonRadius: 2,
    cardRadius: 0,
  },
  {
    id: "bold",
    name: "Bold",
    description: "Strong brand header, high-contrast action, and a defined footer.",
    header: "solid",
    fontFamily: SANS,
    ...SHARED,
    buttonRadius: 6,
    cardRadius: 8,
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

export function isDefaultEmailBodyColor(value: string | null | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === EMAIL_DEFAULT_PALETTE.body.toLowerCase();
}
