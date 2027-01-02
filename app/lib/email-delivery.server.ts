/**
 * Central transactional email delivery.
 * Routes to Custom SMTP or Approvefy Email (Resend). Never falls back across providers.
 */

import { randomBytes } from "node:crypto";
import prisma from "../db.server";
import { isOutboundEmailDisabled, sanitizeErrorForLog } from "./security.server";
import { getSmtpRowForSend, sendMailViaSmtp, type SendMailOptions } from "./smtp.server";
import { sendResendEmail, hashEmailIdempotencyKey } from "./resend.server";
import { reserveResendUsage, readResendUsageSnapshot } from "./email-usage.server";
import {
  type EmailDeliveryProvider,
  type EmailDeliveryStatus,
  inferEmailDeliveryProvider,
  isResendDefaultEnabled,
  isSmtpRowConfigured,
  normalizeShopDomain,
  parseEmailDeliveryProvider,
  redactEmailAddress,
  redactEmailSecrets,
  resolveReplyToAddress,
  resolveResendFromIdentity,
  resendApiKeyConfigured,
} from "./email-delivery-routing";

export type ShopEmailSendOptions = SendMailOptions & {
  shopName?: string | null;
  eventKey?: string | null;
};

export type ShopEmailSendResult = {
  success: boolean;
  error?: string;
  provider: EmailDeliveryProvider | null;
  status: EmailDeliveryStatus;
  providerMessageId?: string;
};

export type EmailDeliveryPublicStatus = {
  provider: EmailDeliveryProvider;
  smtpConfigured: boolean;
  resendEnabled: boolean;
  resendConfigured: boolean;
  defaultFromEmail: string;
  usageLimited: boolean;
  canSendTest: boolean;
};

function envFromEmail(env: NodeJS.ProcessEnv = process.env): string {
  return resolveResendFromIdentity({
    fromEmail: env.RESEND_FROM_EMAIL,
    fallbackName: env.RESEND_FROM_NAME,
  }).fromEmail;
}

export async function getSavedEmailDeliveryProvider(shop: string): Promise<EmailDeliveryProvider | null> {
  const tenant = normalizeShopDomain(shop);
  if (!tenant) return null;
  try {
    const row = await prisma.emailDeliverySettings.findUnique({ where: { shop: tenant } });
    return parseEmailDeliveryProvider(row?.provider);
  } catch {
    return null;
  }
}

export async function upsertEmailDeliveryProvider(
  shop: string,
  provider: EmailDeliveryProvider,
): Promise<void> {
  const tenant = normalizeShopDomain(shop);
  if (!tenant) throw new Error("Missing shop.");
  await prisma.emailDeliverySettings.upsert({
    where: { shop: tenant },
    create: { shop: tenant, provider },
    update: { provider },
  });
}

export async function resolveShopEmailProvider(shop: string): Promise<{
  provider: EmailDeliveryProvider;
  smtpConfigured: boolean;
  smtpRow: Awaited<ReturnType<typeof getSmtpRowForSend>>;
}> {
  const [saved, smtpRow] = await Promise.all([
    getSavedEmailDeliveryProvider(shop).catch(() => null),
    getSmtpRowForSend(shop),
  ]);
  const smtpConfigured = isSmtpRowConfigured(smtpRow);
  return {
    provider: inferEmailDeliveryProvider({ savedProvider: saved, smtpConfigured }),
    smtpConfigured,
    smtpRow,
  };
}

export async function getEmailDeliveryPublicStatus(shop: string): Promise<EmailDeliveryPublicStatus> {
  const resolved = await resolveShopEmailProvider(shop);
  const usage = await readResendUsageSnapshot(shop);
  const resendEnabled = isResendDefaultEnabled();
  const resendConfigured = resendApiKeyConfigured();
  const canSendTest =
    resolved.provider === "smtp"
      ? resolved.smtpConfigured
      : resendEnabled && resendConfigured && !usage.limited;
  return {
    provider: resolved.provider,
    smtpConfigured: resolved.smtpConfigured,
    resendEnabled,
    resendConfigured,
    defaultFromEmail: envFromEmail(),
    usageLimited: usage.limited,
    canSendTest,
  };
}

async function claimSendEvent(opts: {
  shop: string;
  eventKey: string;
  provider: EmailDeliveryProvider;
}): Promise<"claimed" | "duplicate" | "retry"> {
  const existing = await prisma.emailSendEvent.findUnique({
    where: { shop_eventKey: { shop: opts.shop, eventKey: opts.eventKey } },
  });
  if (existing?.status === "accepted") return "duplicate";
  if (existing?.status === "in_progress") {
    const ageMs = Date.now() - existing.updatedAt.getTime();
    if (ageMs < 60_000) return "duplicate";
  }
  if (existing) {
    await prisma.emailSendEvent.update({
      where: { shop_eventKey: { shop: opts.shop, eventKey: opts.eventKey } },
      data: { status: "in_progress", provider: opts.provider, providerMessageId: null },
    });
    return "retry";
  }
  try {
    await prisma.emailSendEvent.create({
      data: {
        shop: opts.shop,
        eventKey: opts.eventKey,
        provider: opts.provider,
        status: "in_progress",
      },
    });
    return "claimed";
  } catch {
    const raced = await prisma.emailSendEvent.findUnique({
      where: { shop_eventKey: { shop: opts.shop, eventKey: opts.eventKey } },
    });
    if (raced?.status === "accepted" || raced?.status === "in_progress") return "duplicate";
    return "retry";
  }
}

async function finishSendEvent(opts: {
  shop: string;
  eventKey: string;
  status: EmailDeliveryStatus | "in_progress";
  providerMessageId?: string;
}): Promise<void> {
  await prisma.emailSendEvent
    .update({
      where: { shop_eventKey: { shop: opts.shop, eventKey: opts.eventKey } },
      data: {
        status: opts.status,
        providerMessageId: opts.providerMessageId ?? null,
      },
    })
    .catch(() => undefined);
}

export async function sendShopTransactionalEmail(
  shop: string,
  options: ShopEmailSendOptions,
): Promise<ShopEmailSendResult> {
  const tenant = normalizeShopDomain(shop);
  if (isOutboundEmailDisabled()) {
    return {
      success: false,
      status: "suppressed",
      provider: null,
      error: "Outbound email suppressed in staging/local mode.",
    };
  }

  const to = Array.isArray(options.to) ? options.to[0] : options.to;
  const recipient = String(to || "").trim();
  if (!tenant || !recipient) {
    return { success: false, status: "failed", provider: null, error: "No email address." };
  }

  const resolved = await resolveShopEmailProvider(tenant);
  const eventKey = String(options.eventKey || "").trim().slice(0, 180);

  if (eventKey) {
    try {
      const claim = await claimSendEvent({
        shop: tenant,
        eventKey,
        provider: resolved.provider,
      });
      if (claim === "duplicate") {
        return {
          success: true,
          status: "accepted",
          provider: resolved.provider,
        };
      }
    } catch {
      // Missing ledger tables must not reverse an already completed approval.
    }
  }

  if (resolved.provider === "smtp") {
    if (!resolved.smtpConfigured) {
      if (eventKey) {
        await finishSendEvent({ shop: tenant, eventKey, status: "failed" });
      }
      return {
        success: false,
        status: "failed",
        provider: "smtp",
        error: "Custom SMTP is selected but not configured for this shop.",
      };
    }
    const smtpResult = await sendMailViaSmtp(tenant, {
      ...options,
      smtpRow: options.smtpRow ?? resolved.smtpRow,
    });
    const status: EmailDeliveryStatus = smtpResult.success ? "accepted" : "failed";
    if (eventKey) {
      await finishSendEvent({ shop: tenant, eventKey, status });
    }
    if (!smtpResult.success) {
      console.error("[Email] Custom SMTP send failed:", redactEmailSecrets(smtpResult.error || "Send failed"));
    } else {
      console.info(`[Email] Accepted via Custom SMTP (${redactEmailAddress(recipient)})`);
    }
    return {
      success: smtpResult.success,
      status,
      provider: "smtp",
      error: smtpResult.error,
    };
  }

  if (!isResendDefaultEnabled()) {
    if (eventKey) await finishSendEvent({ shop: tenant, eventKey, status: "failed" });
    return {
      success: false,
      status: "failed",
      provider: "approvefy",
      error: "Approvefy Email is currently disabled.",
    };
  }
  if (!resendApiKeyConfigured()) {
    if (eventKey) await finishSendEvent({ shop: tenant, eventKey, status: "failed" });
    return {
      success: false,
      status: "failed",
      provider: "approvefy",
      error: "Approvefy Email is not configured. The default sending key is missing.",
    };
  }

  const usage = await reserveResendUsage(tenant);
  if (!usage.ok) {
    if (eventKey) await finishSendEvent({ shop: tenant, eventKey, status: usage.status });
    return {
      success: false,
      status: usage.status,
      provider: "approvefy",
      error: usage.error,
    };
  }

  const identity = resolveResendFromIdentity({
    shopName: options.shopName,
    fromEmail: process.env.RESEND_FROM_EMAIL,
    fallbackName: process.env.RESEND_FROM_NAME,
  });
  const replyTo = resolveReplyToAddress(options.replyTo, identity.fromEmail);
  const idempotencyKey = hashEmailIdempotencyKey(
    `${tenant}|${eventKey || randomBytes(16).toString("hex")}|${recipient}|${options.subject}`,
  );

  try {
    const sent = await sendResendEmail({
      from: identity.fromHeader,
      to: recipient,
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo,
      idempotencyKey,
    });
    if (eventKey) {
      await finishSendEvent({
        shop: tenant,
        eventKey,
        status: sent.status,
        providerMessageId: sent.providerMessageId,
      });
    }
    if (sent.success) {
      console.info(`[Email] Accepted via Approvefy Email (${redactEmailAddress(recipient)})`);
    } else {
      console.error("[Email] Approvefy Email send failed:", redactEmailSecrets(sent.error || "Send failed"));
    }
    return {
      success: sent.success,
      status: sent.status,
      provider: "approvefy",
      error: sent.error,
      providerMessageId: sent.providerMessageId,
    };
  } catch (err) {
    const message = sanitizeErrorForLog(err);
    if (eventKey) await finishSendEvent({ shop: tenant, eventKey, status: "failed" });
    console.error("[Email] Approvefy Email send error:", message);
    return {
      success: false,
      status: "failed",
      provider: "approvefy",
      error: "Approvefy Email send failed.",
    };
  }
}
