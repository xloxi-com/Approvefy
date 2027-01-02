/**
 * Send rejection email via the centralized shop delivery service.
 */

import prisma from "../db.server";
import { getEmailTemplateBySlug } from "../models/email-template.server";
import { sendShopTransactionalEmail } from "./email-delivery.server";
import { isOutboundEmailDisabled } from "./security.server";
import { type LiquidReplacementVars } from "./liquid-placeholders";
import { withEmailSendTimeout } from "./email-timeout.server";
import { fetchStoreBrandSnapshot } from "./email-v2/branding.server";
import { buildOutboundEmailPayload } from "./email-v2/outbound-render.server";
import { resolveEmailLocale } from "./email-v2/email-translations";
import { normalizeLangCode } from "./locale-normalize";
import { redactEmailAddress } from "./email-delivery-routing";

export type SendRejectionEmailResult = { sent: boolean; reason?: string };

export type { LiquidReplacementVars } from "./liquid-placeholders";

export type SendRejectionEmailOptions = {
  shopName?: string;
  shopEmail?: string;
  shopDomain?: string;
  customerFirstName?: string;
  /** Registration / preferred language — never sent to DeepL. */
  locale?: string | null;
  eventKey?: string | null;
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
    const [settings, template, brand] = await Promise.all([
      prisma.appSettings.findUnique({
        where: { shop },
        select: {
          customerApprovalSettings: true,
          defaultLanguage: true,
          languageOptions: true,
        },
      }),
      getEmailTemplateBySlug(shop, "rejection"),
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
    const shopName = opts?.shopName ?? brand.shopName ?? "Store";
    const shopEmail = opts?.shopEmail ?? brand.contactEmail ?? "";
    const replVars: LiquidReplacementVars = {
      email,
      shopName,
      shopEmail,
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
      sendShopTransactionalEmail(shop, {
        to: email,
        subject,
        html,
        text,
        replyTo: shopEmail,
        shopName,
        eventKey: opts?.eventKey,
      }),
    );

    if (result.success) {
      console.log(`[Rejection Email] Accepted for ${redactEmailAddress(email)} (locale=${locale})`);
      return { sent: true };
    }
    return { sent: false, reason: result.error ?? "Send failed" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Rejection Email] Error:", err);
    return { sent: false, reason: msg };
  }
}
