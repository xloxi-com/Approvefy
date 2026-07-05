/**
 * Fixed copy for the in-app Pricing page (Basic · Standard · Premium).
 * Keep in sync with APPROVEFY-FEATURES-AND-PRICING.txt (feature comparison table).
 */

/** Page title (Polaris Page heading) */
export const PRICING_PAGE_TITLE = "Pricing";

/** Hero subtext — one paragraph (no copyright or legal footer on this page) */
export const PRICING_PAGE_INTRO =
  "Pick a plan that fits your store. You can change plans anytime. Support is included on every plan.";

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
    tagline: "Good for starting out — 30 customers & requests, one form, auto approval.",
    features: [
      "1 registration form (wholesale)",
      "Starter field types (name, email, phone, company, address, text)",
      "30 customers & registration requests per month",
      "Shopify B2B company form (within monthly cap)",
      "Theme app embed & storefront registration",
      "Auto approval only · English-only storefront",
      "Home setup guide & registration analytics",
      "Customers: search, filters, bulk actions & CSV export",
      "Guest checkout guard",
      "Customer support",
    ],
    ctaLabel: "Subscribe — Basic",
  },
  {
    id: "standard",
    name: "Standard",
    priceDisplay: "$14.99",
    periodNote: "per month",
    tagline: "Unlimited customers, full form builder, templates, and email control.",
    badge: "Most popular",
    highlight: true,
    features: [
      "Unlimited registration forms",
      "Unlimited customers & registration requests",
      "All field types except file upload",
      "Wholesale, multi-step & B2B company forms",
      "Registration form templates",
      "Form appearance & custom CSS",
      "Manual + automatic approval",
      "Approved customer tag (Shopify)",
      "SMTP & custom approval/rejection emails",
      "Resend approval email from customer detail",
      "English storefront (multi-language on Premium)",
      "Customer support",
    ],
    ctaLabel: "Subscribe — Standard",
  },
  {
    id: "premium",
    name: "Premium",
    priceDisplay: "$24.99",
    periodNote: "per month",
    tagline: "For busy stores — multilingual forms, file uploads, webhooks, priority help.",
    features: [
      "Everything in Standard",
      "Multiple storefront languages & translations",
      "File upload field (unlimited storage)",
      "View & download customer uploads",
      "Webhooks & Shopify privacy (GDPR) requests",
      "Built for high-volume stores & large exports",
      "Priority support & onboarding",
      "Early access to new features",
      "Customer support",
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
  {
    feature: "Customers & registration requests/month (30 on Basic)",
    basic: true,
    standard: true,
    premium: true,
  },
  { feature: "Theme app embed & storefront registration", basic: true, standard: true, premium: true },
  {
    feature: "Registration forms (1 on Basic; unlimited on Standard & Premium)",
    basic: true,
    standard: true,
    premium: true,
  },
  { feature: "Wholesale registration form", basic: true, standard: true, premium: true },
  { feature: "Multi-step registration form", basic: false, standard: true, premium: true },
  { feature: "Shopify B2B company form type", basic: true, standard: true, premium: true },
  { feature: "Starter field types (names, address, text)", basic: true, standard: true, premium: true },
  { feature: "All field types (number, date, dropdown…)", basic: false, standard: true, premium: true },
  { feature: "File upload field", basic: false, standard: false, premium: true },
  { feature: "Form appearance & custom CSS", basic: false, standard: true, premium: true },
  { feature: "Registration form templates", basic: false, standard: true, premium: true },
  { feature: "Auto approval", basic: true, standard: true, premium: true },
  { feature: "Manual approval", basic: false, standard: true, premium: true },
  { feature: "Approved customer tag (Shopify)", basic: false, standard: true, premium: true },
  { feature: "Multiple storefront languages", basic: false, standard: false, premium: true },
  { feature: "SMTP & custom email designs", basic: false, standard: true, premium: true },
  { feature: "Resend approval email", basic: false, standard: true, premium: true },
  { feature: "Home setup guide & analytics", basic: true, standard: true, premium: true },
  { feature: "Customers: search, filters, bulk actions", basic: true, standard: true, premium: true },
  { feature: "CSV export", basic: true, standard: true, premium: true },
  { feature: "Guest checkout guard", basic: true, standard: true, premium: true },
  { feature: "Webhooks & privacy (data) requests", basic: false, standard: false, premium: true },
  { feature: "Priority support & onboarding", basic: false, standard: false, premium: true },
  { feature: "Early access to new features", basic: false, standard: false, premium: true },
  { feature: "Customer support (all plans)", basic: true, standard: true, premium: true },
];
