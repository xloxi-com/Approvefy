/**
 * Send rejection email via Custom SMTP using the centralized email v2 renderer.
 */

import prisma from "../db.server";
import { getEmailTemplateBySlug } from "../models/email-template.server";
import { getSmtpRowForSend, sendMailViaSmtp } from "./smtp.server";
import { isOutboundEmailDisabled } from "./security.server";
import { type LiquidReplacementVars } from "./liquid-placeholders";
import { withEmailSendTimeout } from "./email-timeout.server";
import { fetchStoreBrandSnapshot } from "./email-v2/branding.server";
import { buildOutboundEmailPayload } from "./email-v2/outbound-render.server";
import { resolveEmailLocale } from "./email-v2/email-translations";
import { normalizeLangCode } from "./locale-normalize";

export type SendRejectionEmailResult = { sent: boolean; reason?: string };

export type { LiquidReplacementVars } from "./liquid-placeholders";

export type SendRejectionEmailOptions = {
  shopName?: string;
  shopEmail?: string;
  shopDomain?: string;
  customerFirstName?: string;
  /** Registration / preferred language — never sent to DeepL. */
  locale?: string | null;
};

function readLanguageOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => {
      if (!row || typeof row !== "object") return "";
      const code = (row as { code?: unknown }).code;
      return typeof code === "string" ? normalizeLangCode(code) : "";
    })
    .filter(Boolean);
}

export async function sendRejectionEmail(
  shop: string,
  toEmail: string,
  opts?: SendRejectionEmailOptions,
): Promise<SendRejectionEmailResult> {
  if (isOutboundEmailDisabled()) {
    return { sent: false, reason: "Outbound email suppressed in staging/local mode." };
  }
  const email = toEmail?.trim();
  if (!email) return { sent: false, reason: "No email address." };

  try {
    const [settings, template, smtpRow, brand] = await Promise.all([
      prisma.appSettings.findUnique({
        where: { shop },
        select: {
          customerApprovalSettings: true,
          defaultLanguage: true,
          languageOptions: true,
        },
      }),
      getEmailTemplateBySlug(shop, "rejection"),
      getSmtpRowForSend(shop),
      fetchStoreBrandSnapshot(null, shop),
    ]);
    const cas = (settings as { customerApprovalSettings?: unknown })?.customerApprovalSettings;
    const emailOnReject =
      cas && typeof cas === "object" && !Array.isArray(cas)
        ? (cas as Record<string, unknown>).emailOnReject === true
        : false;
    if (!emailOnReject) return { sent: false, reason: "Rejection email is disabled in Settings." };

    const defaultLanguage =
      typeof settings?.defaultLanguage === "string" ? settings.defaultLanguage : "en";
    const activeLanguages = readLanguageOptions(settings?.languageOptions);
    const locale = resolveEmailLocale({
      registrationLanguage: opts?.locale,
      defaultLanguage,
      activeLanguages,
    });

    const shopDomain = shop.replace(/\.myshopify\.com$/i, "") || shop;
    const shopUrl = `https://${shop}`;
    const replVars: LiquidReplacementVars = {
      email,
      shopName: opts?.shopName ?? brand.shopName ?? "Store",
      shopEmail: opts?.shopEmail ?? brand.contactEmail ?? "",
      shopDomain: opts?.shopDomain ?? shopDomain,
      shopUrl,
      customerFirstName: opts?.customerFirstName ?? "Customer",
      customerEmail: email,
      currentYear: String(new Date().getFullYear()),
    };

    const { subject, html, text } = await buildOutboundEmailPayload(
      "rejection",
      cas,
      template,
      brand,
      replVars,
      {
        logPrefix: "[Rejection Email]",
        locale,
        defaultLanguage,
      },
    );

    const result = await withEmailSendTimeout(
      sendMailViaSmtp(shop, {
        to: email,
        subject,
        html,
        text,
        smtpRow,
      }),
    );

    if (result.success) {
      console.log(`[Rejection Email] Sent to ${email} via SMTP (locale=${locale})`);
      return { sent: true };
    }
    return { sent: false, reason: result.error ?? "Send failed" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Rejection Email] Error:", err);
    return { sent: false, reason: msg };
  }
}
