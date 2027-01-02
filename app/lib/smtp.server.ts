/**
 * SMTP sender (nodemailer). Sender email option + send via configured SMTP.
 * Password stored encrypted in SmtpSettings; use same cipher as app (different salt).
 */

import type { Transporter } from "nodemailer";
import type { Socket } from "node:net";
// `nodemailer` is loaded lazily in `buildTransporter` — settings/save endpoints touch
// this module without ever sending mail, so paying its load cost on every cold start
// (the import resolves crypto + DNS + zlib helpers) is wasted ms.
import prisma from "../db.server";
import { decryptSecretCompat, encryptSecretV2 } from "./crypto.server";
import { isCloudflareWorkersRuntime } from "./runtime.server";
import {
  assertSafePublicSmtpHost,
  isOutboundEmailDisabled,
} from "./security.server";

export function encryptSmtpPassword(plain: string): string {
  return encryptSecretV2(plain, "smtp");
}

export function decryptSmtpPassword(stored: string | null): string | null {
  return decryptSecretCompat(stored, "smtp");
}

export async function getSmtpSettings(shop: string) {
  const row = await prisma.smtpSettings.findUnique({ where: { shop } });
  if (!row) return null;
  return {
    id: row.id,
    shop: row.shop,
    host: row.host,
    port: row.port,
    secure: row.secure,
    user: row.user,
    fromEmail: row.fromEmail,
    fromName: row.fromName,
    hasPassword: Boolean(row.passwordEncrypted),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function upsertSmtpSettings(
  shop: string,
  data: {
    host: string;
    port: number;
    secure: boolean;
    user?: string | null;
    password?: string | null;
    fromEmail: string;
    fromName?: string | null;
  }
) {
  const smtpCheck = await assertSafePublicSmtpHost(data.host, data.port);
  if (!smtpCheck.ok) {
    throw new Error(smtpCheck.error);
  }

  const passwordEncrypted =
    data.password != null && data.password !== ""
      ? encryptSmtpPassword(data.password)
      : undefined;

  await prisma.smtpSettings.upsert({
    where: { shop },
    create: {
      shop,
      host: smtpCheck.host,
      port: smtpCheck.port,
      secure: data.secure,
      user: data.user?.trim() || null,
      passwordEncrypted: passwordEncrypted ?? null,
      fromEmail: data.fromEmail.trim(),
      fromName: data.fromName?.trim() || null,
    },
    update: {
      host: smtpCheck.host,
      port: smtpCheck.port,
      secure: data.secure,
      user: data.user?.trim() || null,
      fromEmail: data.fromEmail.trim(),
      fromName: data.fromName?.trim() || null,
      ...(passwordEncrypted !== undefined && { passwordEncrypted }),
    },
  });
  return getSmtpSettings(shop);
}

type SmtpRowForSend = {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  passwordEncrypted: string | null;
  fromEmail: string;
  fromName: string | null;
};

function smtpUsesImplicitTls(port: number): boolean {
  return port === 465 || port === 2465;
}

async function buildTransporter(row: SmtpRowForSend): Promise<Transporter> {
  const password = decryptSmtpPassword(row.passwordEncrypted);
  const auth =
    row.user && password
      ? { user: row.user, pass: password }
      : undefined;
  // Port 465/2465 uses implicit TLS. Other allowed submission ports use STARTTLS.
  const useSecure = smtpUsesImplicitTls(row.port);
  const { default: nodemailer } = await import("nodemailer");
  return nodemailer.createTransport({
    host: row.host,
    port: row.port,
    secure: useSecure,
    requireTLS: !useSecure,
    auth,
    tls: {
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      servername: row.host,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    ...(isCloudflareWorkersRuntime()
      ? {
          // Workers expose Node net/tls through nodejs_compat. Connect by
          // hostname so implicit TLS is not attempted against a bare IP.
          pool: false,
          getSocket(
            _options: { host?: string; port?: number },
            callback: (
              err: Error | null,
              socketOptions?: { connection?: Socket; secured?: boolean } | false,
            ) => void,
          ) {
            const host = row.host;
            const port = row.port;
            if (useSecure) {
              void import("node:tls").then(({ connect }) => {
                const socket = connect({
                  host,
                  port,
                  servername: host,
                  rejectUnauthorized: true,
                  minVersion: "TLSv1.2",
                });
                socket.once("secureConnect", () =>
                  callback(null, { connection: socket, secured: true }),
                );
                socket.once("error", (error) => callback(error));
              }, (error: Error) => callback(error));
              return;
            }
            void import("node:net").then(({ connect }) => {
              const socket = connect({ host, port });
              socket.once("connect", () => callback(null, { connection: socket }));
              socket.once("error", (error) => callback(error));
            }, (error: Error) => callback(error));
          },
        }
      : {}),
  });
}

export type SendMailOptions = {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  /**
   * Optional pre-fetched SmtpSettings row. When provided, the send path skips its own
   * `prisma.smtpSettings.findUnique` lookup — used by approval/rejection email helpers
   * that already pulled the row alongside template+settings to send N emails per request
   * with a single DB read.
   */
  smtpRow?: SmtpRowForSend | null;
};

/**
 * Send email via shop's SMTP settings. Returns { success, error? }.
 *
 * Optimisation: previously this function plus its helpers performed three separate
 * `prisma.smtpSettings.findUnique` queries per email (one in `sendMailViaSmtp`, two via
 * `getTransporter`). Now collapsed to one — or zero when the caller pre-fetched the row.
 */
export async function sendMailViaSmtp(
  shop: string,
  options: SendMailOptions
): Promise<{ success: boolean; error?: string }> {
  if (isOutboundEmailDisabled()) {
    console.info("[SMTP] Outbound email suppressed (APPROVEFY_DISABLE_OUTBOUND_EMAIL=1).");
    return { success: true };
  }
  const row =
    options.smtpRow ??
    (await prisma.smtpSettings.findUnique({
      where: { shop },
      select: {
        host: true,
        port: true,
        secure: true,
        user: true,
        passwordEncrypted: true,
        fromEmail: true,
        fromName: true,
      },
    }));
  if (!row) {
    return { success: false, error: "SMTP not configured for this shop. Configure in Settings." };
  }
  const smtpCheck = await assertSafePublicSmtpHost(row.host, row.port);
  if (!smtpCheck.ok) {
    return { success: false, error: smtpCheck.error };
  }
  const transporter = await buildTransporter(row);
  const to = Array.isArray(options.to) ? options.to : [options.to];
  const from =
    row.fromName && row.fromName.trim()
      ? `"${row.fromName.replace(/"/g, '\\"')}" <${row.fromEmail}>`
      : row.fromEmail;
  try {
    await transporter.sendMail({
      from,
      to,
      subject: options.subject,
      html: options.html ?? options.text ?? "",
      text: options.text,
      replyTo: options.replyTo,
    });
    return { success: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[SMTP] Send failed:", message.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]"));
    return { success: false, error: message };
  }
}

/** Internal helper — fetch the slim row once and pass it to `sendMailViaSmtp`. */
export async function getSmtpRowForSend(shop: string): Promise<SmtpRowForSend | null> {
  return prisma.smtpSettings.findUnique({
    where: { shop },
    select: {
      host: true,
      port: true,
      secure: true,
      user: true,
      passwordEncrypted: true,
      fromEmail: true,
      fromName: true,
    },
  });
}
