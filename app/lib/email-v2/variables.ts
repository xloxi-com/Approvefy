/**
 * Supported email template variables. Names match the existing liquid-placeholder contract.
 */

export type EmailVariable = {
  token: string;
  label: string;
  description: string;
  sample: string;
  /** Omit for variables available on every notification. */
  kinds?: Array<"approval" | "rejection">;
};

export const EMAIL_VARIABLES: EmailVariable[] = [
  {
    token: "{{ customer.first_name }}",
    label: "First name",
    description: "Customer first name",
    sample: "Alex",
  },
  {
    token: "{{ customer.email }}",
    label: "Customer email",
    description: "Customer email address",
    sample: "customer@example.com",
  },
  {
    token: "{{ shop.name }}",
    label: "Store name",
    description: "Your store name",
    sample: "Northwind",
  },
  {
    token: "{{ shop.email }}",
    label: "Store email",
    description: "Store contact email",
    sample: "hello@example.com",
  },
  {
    token: "{{ shop.url }}",
    label: "Store URL",
    description: "Store website address",
    sample: "https://example.com",
  },
  {
    token: "{{ shop.domain }}",
    label: "Store domain",
    description: "Store domain",
    sample: "example.com",
  },
  {
    token: "{{ activation_url }}",
    label: "Sign-in link",
    description: "Account activation or sign-in link",
    sample: "https://example.com/account/activate",
    kinds: ["approval"],
  },
  {
    token: "{{ 'now' | date: \"%Y\" }}",
    label: "Year",
    description: "Current year",
    sample: "2026",
  },
];

function isKnownInner(inner: string): boolean {
  const t = inner.trim().replace(/\s+/g, " ");
  if (/^customer\.first_name(\s*\|\s*default:\s*["'][^"']*["'])?$/i.test(t)) return true;
  if (/^(customer\.email|shop\.name|shop\.email|shop\.domain|shop\.url|activation_url|email)$/i.test(t)) {
    return true;
  }
  // Aliases supported for custom HTML templates
  if (/^(shop_name|customer_first_name|account_url)$/i.test(t)) return true;
  if (/^['"]now['"]\s*\|\s*date:\s*['"]%Y['"]$/i.test(t)) return true;
  return false;
}

/** Variables the renderer will not replace. They are left in the message. */
export function findUnknownVariables(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const patterns = [/\{\{\s*([^}]+?)\s*\}\}/g, /\(\(\s*([^)]+?)\s*\)\)/g, /\[\[\s*([^\]]+?)\s*\]\]/g];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const inner = match[1] ?? "";
      if (!isKnownInner(inner)) found.add(match[0]);
    }
  }
  return [...found];
}

export function sanitizeEmailSubject(subject: string): string {
  let out = "";
  for (const char of subject) {
    const code = char.charCodeAt(0);
    out += code < 32 || code === 127 ? " " : char;
  }
  return out.replace(/ {2,}/g, " ").trim();
}

export function subjectHasHeaderInjection(subject: string): boolean {
  return /[\r\n]/.test(subject);
}
