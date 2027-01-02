/**
 * Built-in per-shop email templates (approval & rejection) persisted by slug.
 */

import prisma from "../db.server";

export type EmailTemplateRecord = {
  id: string;
  shop: string;
  slug: string;
  name: string;
  subject: string;
  bodyHtml: string;
  bodyText: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const emailTemplateSelect = {
  id: true,
  shop: true,
  slug: true,
  name: true,
  subject: true,
  bodyHtml: true,
  bodyText: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function getEmailTemplateBySlug(
  shop: string,
  slug: string
): Promise<EmailTemplateRecord | null> {
  const row = await prisma.emailTemplate.findUnique({
    where: { shop_slug: { shop, slug } },
    select: emailTemplateSelect,
  });
  return row;
}

/** One round-trip for rejection + approval templates (settings loader). */
export async function getEmailTemplatesBySlugs(
  shop: string,
  slugs: string[],
): Promise<Map<string, EmailTemplateRecord>> {
  const unique = [...new Set(slugs.map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!unique.length) return new Map();

  const rows = await prisma.emailTemplate.findMany({
    where: { shop, slug: { in: unique } },
    select: emailTemplateSelect,
  });

  const out = new Map<string, EmailTemplateRecord>();
  for (const row of rows) {
    out.set(row.slug, row);
  }
  return out;
}

async function upsertBuiltinEmailTemplate(
  shop: string,
  slug: "rejection" | "approval",
  name: string,
  defaultSubject: string,
  defaultBodyHtml: string,
  data: { subject: string; bodyHtml: string },
): Promise<{ template: EmailTemplateRecord }> {
  const subject = data.subject.trim() || defaultSubject;
  const bodyHtml = data.bodyHtml.trim() || defaultBodyHtml;
  const existing = await prisma.emailTemplate.findUnique({
    where: { shop_slug: { shop, slug } },
  });
  if (existing) {
    const template = await prisma.emailTemplate.update({
      where: { id: existing.id },
      data: { subject, bodyHtml },
    });
    return { template };
  }
  const template = await prisma.emailTemplate.create({
    data: { shop, slug, name, subject, bodyHtml },
  });
  return { template };
}

/** Create or update the built-in "rejection" template (used by Settings). */
export async function upsertRejectionTemplate(
  shop: string,
  data: { subject: string; bodyHtml: string }
): Promise<{ template: EmailTemplateRecord }> {
  return upsertBuiltinEmailTemplate(
    shop,
    "rejection",
    "Rejection",
    "Your account registration update",
    "Unfortunately, your registration was not approved at this time.",
    data,
  );
}

/** Create or update the built-in "approval" template (used by Settings for approval success email). */
export async function upsertApprovalTemplate(
  shop: string,
  data: { subject: string; bodyHtml: string }
): Promise<{ template: EmailTemplateRecord }> {
  return upsertBuiltinEmailTemplate(
    shop,
    "approval",
    "Approval",
    "Your account has been approved",
    "Congratulations! Your registration has been approved. You can now log in to your account.",
    data,
  );
}
