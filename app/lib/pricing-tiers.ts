/**
 * Fixed copy for the in-app Pricing page (Basic · Standard · Premium).
 * Keep in sync with APPROVEFY-FEATURES-AND-PRICING.txt (feature comparison table).
 */

/** Page title (Polaris Page heading) */
export const PRICING_PAGE_TITLE = "Pricing";

/** Hero subtext — one paragraph (no copyright or legal footer on this page) */
export const PRICING_PAGE_INTRO =
  "Choose a plan and switch anytime. Every plan includes support.";

/** Shown in small text under each Subscribe button */
export const PRICING_TRIAL_CTA_NOTE = "7-day free trial";

export type PricingTierId = "basic" | "standard" | "premium";

export type PricingTier = {
  id: PricingTierId;
  name: string;
  /** e.g. "$4.99" — shown above period note */
  priceDisplay: string;
  /** Shown beside price, e.g. "per month" */
  periodNote: string;
  /** One-line hook under the name */
  tagline: string;
  badge?: string;
  /** Slightly emphasizes this column (recommended tier) */
  highlight?: boolean;
  features: string[];
  ctaLabel: string;
};

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "basic",
    name: "Basic",
    priceDisplay: "$4.99",
    periodNote: "per month",
    tagline: "Start small — 1 form, 30 customers/month.",
    features: [
      "1 registration form",
      "Limited field types",
      "30 customers per month",
      "B2B company form",
      "Storefront registration widget",
      "Form appearance (templates, colors, fonts)",
      "Auto or manual approval",
      "Approved customer tag",
      "Multiple storefront languages",
      "Setup guide & analytics",
      "Customer list & CSV export",
      "Guest checkout guard",
    ],
    ctaLabel: "Subscribe — Basic",
  },
  {
    id: "standard",
    name: "Standard",
    priceDisplay: "$14.99",
    periodNote: "per month",
    tagline: "No limits — full builder, emails & manual approval.",
    badge: "Most popular",
    highlight: true,
    features: [
      "Unlimited forms & customers",
      "All fields except file upload",
      "Multi-step & B2B forms",
      "Form templates & custom design",
      "Auto or manual approval",
      "Multiple storefront languages",
      "Shopify customer tags",
      "Custom approval & rejection emails",
      "Resend approval email",
    ],
    ctaLabel: "Subscribe — Standard",
  },
  {
    id: "premium",
    name: "Premium",
    priceDisplay: "$24.99",
    periodNote: "per month",
    tagline: "For bigger stores — languages, uploads & priority help.",
    features: [
      "Everything in Standard",
      "Custom manual language codes",
      "File upload on forms",
      "Download customer uploads",
      "Webhooks & GDPR requests",
      "Priority support & onboarding",
      "Early access to new features",
    ],
    ctaLabel: "Subscribe — Premium",
  },
];

/** Section heading above the comparison table */
export const PRICING_COMPARE_TITLE = "Compare plans";

/** Rows: feature label + included on each tier (true = included at that plan level) */
export type PricingCompareRow = {
  feature: string;
  basic: boolean;
  standard: boolean;
  premium: boolean;
};

/** Mirrors APPROVEFY-FEATURES-AND-PRICING.txt feature comparison table. */
export const PRICING_COMPARE_ROWS: PricingCompareRow[] = [
  { feature: "7-day free trial", basic: true, standard: true, premium: true },
  { feature: "30 customers/month (Basic only)", basic: true, standard: false, premium: false },
  { feature: "Storefront registration widget", basic: true, standard: true, premium: true },
  { feature: "Registration forms (1 on Basic)", basic: true, standard: true, premium: true },
  { feature: "Wholesale form", basic: true, standard: true, premium: true },
  { feature: "Multi-step form", basic: false, standard: true, premium: true },
  { feature: "B2B company form", basic: true, standard: true, premium: true },
  { feature: "Limited field types", basic: true, standard: true, premium: true },
  { feature: "Advanced fields (date, dropdown…)", basic: false, standard: true, premium: true },
  { feature: "File upload", basic: false, standard: false, premium: true },
  { feature: "Custom form design & CSS", basic: false, standard: true, premium: true },
  { feature: "Form templates", basic: false, standard: true, premium: true },
  { feature: "Auto approval", basic: true, standard: true, premium: true },
  { feature: "Manual approval", basic: true, standard: true, premium: true },
  { feature: "Shopify customer tags", basic: true, standard: true, premium: true },
  { feature: "Multiple languages", basic: true, standard: true, premium: true },
  { feature: "Custom manual languages", basic: false, standard: false, premium: true },
  { feature: "Custom emails (SMTP)", basic: false, standard: true, premium: true },
  { feature: "Resend approval email", basic: false, standard: true, premium: true },
  { feature: "Setup guide & analytics", basic: true, standard: true, premium: true },
  { feature: "Customer search & filters", basic: true, standard: true, premium: true },
  { feature: "CSV export", basic: true, standard: true, premium: true },
  { feature: "Guest checkout guard", basic: true, standard: true, premium: true },
  { feature: "Webhooks & GDPR requests", basic: false, standard: false, premium: true },
  { feature: "Priority support", basic: false, standard: false, premium: true },
  { feature: "Early access to new features", basic: false, standard: false, premium: true },
];
