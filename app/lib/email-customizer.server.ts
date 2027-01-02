import prisma from "../db.server";
import { getEmailTemplateBySlug } from "../models/email-template.server";
import { parseCustomerApprovalSettings } from "./customer-approval-settings.server";
import {
  isStaleSettingsSectionRevision,
  optimisticLockHeld,
  settingsSectionRevision,
} from "./settings-optimistic-lock";
import { toDbJson } from "./prisma-json.server";
import { fetchStoreBrandSnapshot, invalidateStoreBrandCache } from "./email-v2/branding.server";
import { buildOutboundEmailPayload } from "./email-v2/outbound-render.server";
import type { EmailKind } from "./email-v2/types";
import { isAllowedLogoUrl, isSvgLogoUrl } from "./email-template-ui";
import { parseEmailBranding, validateEmailBranding, validateEmailUrl } from "./email-v2/branding";
import { isIntentionalEmptyEmailCopy } from "./email-v2/empty-copy";
import { resolveEmailBodyMode } from "./email-v2/full-html";
import { isComplexEmailHtml, sanitizeMerchantHtml } from "./email-v2/sanitize";
import { sanitizeFullEmailHtml } from "./email-v2/sanitize-full-email";
import { subjectHasHeaderInjection } from "./email-v2/variables";
import { getEmailDeliveryPublicStatus, sendShopTransactionalEmail } from "./email-delivery.server";
import { checkRateLimit, isOutboundEmailDisabled } from "./security.server";
import { withEmailSendTimeout } from "./email-timeout.server";
import { shopKey, invalidateCache } from "./cache.server";
import { invalidateCustomerApprovalModeCache } from "../models/approval.server";

interface AdminGraphQL {
  graphql: (query: string) => Promise<Response>;
}

const TEST_EMAIL_RATE_WINDOW_MS = 60_000;
const TEST_EMAIL_RATE_LIMIT = 1;

export function parseEmailCustomizerKind(raw: string | undefined): EmailKind | null {
  if (raw === "approval" || raw === "rejection") return raw;
  return null;
}

function prefixForKind(kind: EmailKind): "approveEmail" | "rejectEmail" {
  return kind === "approval" ? "approveEmail" : "rejectEmail";
}

function designIdKey(kind: EmailKind): string {
  return kind === "approval" ? "approveEmailDesignId" : "rejectEmailDesignId";
}

function presetIdKey(kind: EmailKind): string {
  return kind === "approval" ? "approvalEmailPresetId" : "rejectionEmailPresetId";
}

function subjectKey(kind: EmailKind): string {
  return kind === "approval" ? "approveEmailSubject" : "rejectEmailSubject";
}

function bodyKey(kind: EmailKind): string {
  return kind === "approval" ? "approveEmailBody" : "rejectEmailBody";
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

export function validateCustomizerLogo(kind: EmailKind, draft: Record<string, unknown>): string | null {
  const p = prefixForKind(kind);
  const logoRaw = draft[`${p}LogoUrl`];
  const logoUrl = typeof logoRaw === "string" ? logoRaw.trim() : "";
  if (!logoUrl) return null;
  if (isSvgLogoUrl(logoUrl)) {
    return "Email logo URL must be PNG, JPG or WebP only. SVG is not allowed in settings.";
  }
  if (!isAllowedLogoUrl(logoUrl)) {
    return "Email logo URL must be a PNG, JPG or WebP image link.";
  }
  return null;
}

export async function loadEmailCustomizerContext(
  admin: AdminGraphQL,
  shop: string,
  kind: EmailKind,
) {
  const [row, template, brand, delivery] = await Promise.all([
    prisma.appSettings.findUnique({
      where: { shop },
      select: {
        customerApprovalSettings: true,
        defaultLanguage: true,
        languageOptions: true,
        updatedAt: true,
      },
    }),
    getEmailTemplateBySlug(shop, kind),
    fetchStoreBrandSnapshot(admin, shop),
    getEmailDeliveryPublicStatus(shop),
  ]);
  const cas = parseCustomerApprovalSettings(row?.customerApprovalSettings);
  return {
    cas,
    template,
    brand,
    smtpConfigured: delivery.canSendTest,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
    emailSectionRevision: settingsSectionRevision("email", row),
    kind,
  };
}

export async function persistEmailCustomizerDraft(
  shop: string,
  kind: EmailKind,
  draftEmailFields: Record<string, unknown>,
  options?: { expectedUpdatedAt?: string | null; expectedEmailRevision?: string | null },
): Promise<{ error?: string; updatedAt?: string | null; emailSectionRevision?: string | null; conflict?: boolean }> {
  const logoErr = validateCustomizerLogo(kind, draftEmailFields);
  if (logoErr) return { error: logoErr };

  const branding = parseEmailBranding(draftEmailFields.emailBranding);
  if (draftEmailFields.emailBranding != null) {
    if (!branding) return { error: "Email branding is invalid." };
    const brandingErr = validateEmailBranding(branding);
    if (brandingErr) return { error: brandingErr };
  }

  const subjectDraft = typeof draftEmailFields[subjectKey(kind)] === "string"
    ? draftEmailFields[subjectKey(kind)]
    : "";
  if (typeof subjectDraft === "string" && subjectHasHeaderInjection(subjectDraft)) {
    return { error: "Subject cannot contain line breaks." };
  }
  const buttonUrl = typeof draftEmailFields[`${prefixForKind(kind)}ButtonUrl`] === "string"
    ? draftEmailFields[`${prefixForKind(kind)}ButtonUrl`]
    : "";
  if (typeof buttonUrl === "string" && buttonUrl.trim()) {
    const urlErr = validateEmailUrl(buttonUrl);
    if (urlErr) return { error: urlErr };
  }

  const clientEmailRevision = String(
    options?.expectedEmailRevision || options?.expectedUpdatedAt || "",
  ).trim();
  const clientEmailRevisionIsIso = /^\d{4}-\d{2}-\d{2}T/.test(clientEmailRevision);
  let existing = await prisma.appSettings.findUnique({ where: { shop } });
  if (
    clientEmailRevision &&
    !clientEmailRevisionIsIso &&
    isStaleSettingsSectionRevision(settingsSectionRevision("email", existing), clientEmailRevision)
  ) {
    return {
      error: "These email settings were saved somewhere else. Reload the page before saving again.",
      conflict: true,
    };
  }
  const current = parseCustomerApprovalSettings(existing?.customerApprovalSettings);
  const merged = { ...current, ...draftEmailFields };
  // Explicit false must persist; never coerce missing/falsey into enabled.
  if ("emailOnApprove" in draftEmailFields) {
    merged.emailOnApprove = draftEmailFields.emailOnApprove === true;
  }
  if ("emailOnReject" in draftEmailFields) {
    merged.emailOnReject = draftEmailFields.emailOnReject === true;
  }
  if ("approveEmailShowPoweredBy" in draftEmailFields) {
    merged.approveEmailShowPoweredBy = draftEmailFields.approveEmailShowPoweredBy === true;
  }
  if ("rejectEmailShowPoweredBy" in draftEmailFields) {
    merged.rejectEmailShowPoweredBy = draftEmailFields.rejectEmailShowPoweredBy === true;
  }

  const bodyField = bodyKey(kind);
  const previousBody = typeof current[bodyField] === "string" ? current[bodyField] : "";
  const nextBody = typeof merged[bodyField] === "string" ? merged[bodyField] : "";
  const nextMode = resolveEmailBodyMode(kind, merged);
  const replaceKey = kind === "approval" ? "approveEmailReplaceLegacyHtml" : "rejectEmailReplaceLegacyHtml";
  const legacyKey = kind === "approval" ? "approveEmailLegacyBodyHtml" : "rejectEmailLegacyBodyHtml";
  // Visual mode still protects complex legacy HTML unless the merchant confirmed replacement.
  // Custom HTML mode owns the document and does not require the legacy overwrite gate.
  if (
    nextMode === "visual" &&
    previousBody !== nextBody &&
    isComplexEmailHtml(previousBody) &&
    merged[replaceKey] !== true
  ) {
    return {
      error: "This notification still has custom HTML. Confirm replacement before saving a new message.",
    };
  }
  if (
    nextMode === "visual" &&
    previousBody !== nextBody &&
    isComplexEmailHtml(previousBody) &&
    !readString(merged, legacyKey)
  ) {
    merged[legacyKey] = previousBody;
  }
  delete merged[replaceKey];

  const dKey = designIdKey(kind);
  const designId = typeof merged[dKey] === "string" ? merged[dKey].trim() : "";
  if (designId) {
    merged[presetIdKey(kind)] = designId;
  }

  const sKey = subjectKey(kind);
  const bKey = bodyKey(kind);
  const subject = typeof merged[sKey] === "string" ? merged[sKey].trim() : "";
  const rawBody = typeof merged[bKey] === "string" ? merged[bKey] : "";
  const trimmedBody = rawBody.trim();
  let body = trimmedBody;
  if (isIntentionalEmptyEmailCopy(trimmedBody)) {
    body = trimmedBody;
  } else if (nextMode === "customHtml") {
    body = sanitizeFullEmailHtml(rawBody);
  } else if (/<\s*[a-z]/i.test(trimmedBody)) {
    body = sanitizeMerchantHtml(trimmedBody);
  }
  merged[bKey] = body;
  const modeKey = kind === "approval" ? "approveEmailBodyMode" : "rejectEmailBodyMode";
  merged[modeKey] = nextMode;

  try {
    let persisted = false;
    for (let attempt = 0; attempt < 3 && !persisted; attempt++) {
      if (attempt > 0) {
        existing = await prisma.appSettings.findUnique({ where: { shop } });
        if (
          clientEmailRevision &&
          !clientEmailRevisionIsIso &&
          isStaleSettingsSectionRevision(settingsSectionRevision("email", existing), clientEmailRevision)
        ) {
          return {
            error: "These email settings were saved somewhere else. Reload the page before saving again.",
            conflict: true,
          };
        }
      }
      const latestCurrent = parseCustomerApprovalSettings(existing?.customerApprovalSettings);
      const latestMerged = { ...latestCurrent, ...draftEmailFields, ...merged };
      try {
        await prisma.$transaction(async (tx) => {
          if (existing) {
            const locked = await tx.appSettings.updateMany({
              where: { shop, updatedAt: existing.updatedAt },
              data: { customerApprovalSettings: toDbJson(latestMerged), updatedAt: new Date() },
            });
            if (!optimisticLockHeld(locked.count)) {
              throw new Error("EMAIL_SETTINGS_LOCK_MISS");
            }
          } else {
            await tx.appSettings.create({
              data: { shop, customerApprovalSettings: toDbJson(latestMerged) },
            });
          }

          const slug = kind === "approval" ? "approval" : "rejection";
          const name = kind === "approval" ? "Approval" : "Rejection";
          const fallbackSubject =
            kind === "approval" ? "Your account has been approved" : "Your account registration update";
          const fallbackBody =
            kind === "approval"
              ? "Congratulations! Your registration has been approved. You can now log in to your account."
              : "Unfortunately, your registration was not approved at this time.";
          const subjectFinal = subject.trim() || fallbackSubject;
          // Preserve intentional-empty message sentinel; only revive fallback when truly missing.
          const bodyFinal = isIntentionalEmptyEmailCopy(body)
            ? body
            : body.trim() || fallbackBody;
          const existingTemplate = await tx.emailTemplate.findUnique({
            where: { shop_slug: { shop, slug } },
          });
          if (existingTemplate) {
            await tx.emailTemplate.update({
              where: { id: existingTemplate.id },
              data: { subject: subjectFinal, bodyHtml: bodyFinal },
            });
          } else {
            await tx.emailTemplate.create({
              data: { shop, slug, name, subject: subjectFinal, bodyHtml: bodyFinal },
            });
          }
        });
        persisted = true;
      } catch (err) {
        if (err instanceof Error && err.message === "EMAIL_SETTINGS_LOCK_MISS") {
          continue;
        }
        throw err;
      }
    }
    if (!persisted) {
      return {
        error: "These email settings were saved somewhere else. Reload the page before saving again.",
        conflict: true,
      };
    }
  } catch {
    return {
      error: "Could not save email settings completely. Nothing was partially reported as saved — try again.",
    };
  }

  invalidateCustomerApprovalModeCache(shop);
  invalidateCache(shopKey(shop, "appSettings"));

  const fresh = await prisma.appSettings.findUnique({
    where: { shop },
    select: {
      updatedAt: true,
      defaultLanguage: true,
      languageOptions: true,
      customerApprovalSettings: true,
    },
  });
  return {
    updatedAt: fresh?.updatedAt?.toISOString() ?? null,
    emailSectionRevision: settingsSectionRevision("email", fresh),
  };
}

export function isValidTestRecipient(email: string): boolean {
  const t = email.trim();
  if (!t || t.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
}

export async function sendCustomizerTestEmail(
  shop: string,
  kind: EmailKind,
  toEmail: string,
  casDraft: Record<string, unknown>,
  brand: Awaited<ReturnType<typeof fetchStoreBrandSnapshot>>,
  opts?: { classicActivation?: boolean },
): Promise<{ ok: boolean; error?: string; renderOnly?: boolean }> {
  const classicActivation = opts?.classicActivation === true && kind === "approval";
  const sampleVars = {
    email: "customer@example.com",
    shopName: brand.shopName || "Northwind",
    shopEmail: "hello@example.com",
    shopDomain: shop.replace(/\.myshopify\.com$/i, "") || "example",
    shopUrl: "https://example.com",
    customerFirstName: "Alex",
    customerEmail: "customer@example.com",
    currentYear: String(new Date().getFullYear()),
    ...(classicActivation ? { activationUrl: "https://example.com/account/activate" } : {}),
  };

  if (!isValidTestRecipient(toEmail)) {
    return { ok: false, error: "Enter a valid recipient email address." };
  }

  if (isOutboundEmailDisabled()) {
    try {
      await buildOutboundEmailPayload(kind, casDraft, null, brand, sampleVars, {
        logPrefix: "[Email test render]",
        classicActivation,
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not render the test email.",
      };
    }
    return {
      ok: true,
      renderOnly: true,
      error:
        "Outbound email is disabled in this environment. The test was rendered and was not sent.",
    };
  }

  const rate = checkRateLimit(`email-test:${shop}`, TEST_EMAIL_RATE_LIMIT, TEST_EMAIL_RATE_WINDOW_MS);
  if (!rate.allowed) {
    return {
      ok: false,
      error: `Please wait ${rate.retryAfterSeconds}s before sending another test email.`,
    };
  }

  const delivery = await getEmailDeliveryPublicStatus(shop);
  if (!delivery.canSendTest) {
    return {
      ok: false,
      error: delivery.usageLimited
        ? "Approvefy Email sending limit reached."
        : "Configure email delivery in Settings before sending a test email.",
    };
  }

  const template = await getEmailTemplateBySlug(shop, kind);
  const payload = await buildOutboundEmailPayload(
    kind,
    casDraft,
    template,
    brand,
    sampleVars,
    {
      logPrefix: kind === "approval" ? "[Approval Email Test]" : "[Rejection Email Test]",
      classicActivation,
    },
  );

  const result = await withEmailSendTimeout(
    sendShopTransactionalEmail(shop, {
      to: toEmail,
      subject: `[Test] ${payload.subject}`,
      html: payload.html,
      text: payload.text,
      replyTo: brand.contactEmail,
      shopName: brand.shopName,
    }),
  );

  if (result.success) return { ok: true };
  return { ok: false, error: result.error ?? "Send failed" };
}

export async function refreshBrandForCustomizer(
  admin: AdminGraphQL,
  shop: string,
  cas: Record<string, unknown>,
  kind: EmailKind,
) {
  invalidateStoreBrandCache(shop);
  const brand = await fetchStoreBrandSnapshot(admin, shop);
  const p = prefixForKind(kind);
  const useBranding = cas[`${p}UseStoreBranding`] !== false;
  const manualLogoRaw = cas[`${p}LogoUrl`];
  const manualLogo = typeof manualLogoRaw === "string" ? manualLogoRaw.trim() : "";
  return {
    brand,
    suggestedLogoUrl: useBranding && !manualLogo ? brand.logoUrl : "",
    suggestedPrimaryColor: brand.primaryColor,
  };
}