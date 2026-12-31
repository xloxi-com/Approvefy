/**
 * Resend HTTP transactional email client.
 * Reads RESEND_API_KEY only from the server runtime. Never logs the key or bodies.
 */

import { createHash } from "node:crypto";
import {
  RESEND_API_URL,
  redactEmailSecrets,
  type EmailDeliveryStatus,
} from "./email-delivery-routing";

export type ResendSendInput = {
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  idempotencyKey: string;
};

export type ResendSendResult = {
  success: boolean;
  status: EmailDeliveryStatus;
  error?: string;
  providerMessageId?: string;
  httpStatus?: number;
};

export type ResendFetch = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

const RESEND_TIMEOUT_MS = 8000;
const RESEND_MAX_ATTEMPTS = 3;
const RETRY_AFTER_CAP_MS = 4000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readRetryAfterMs(headers: { get(name: string): string | null }): number {
  const raw = headers.get("retry-after") || headers.get("Retry-After") || "";
  const seconds = Number.parseInt(raw, 10);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(RETRY_AFTER_CAP_MS, seconds * 1000);
  }
  return 500;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function hashEmailIdempotencyKey(material: string): string {
  return createHash("sha256").update(String(material || ""), "utf8").digest("hex");
}

export async function sendResendEmail(
  input: ResendSendInput,
  opts?: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: ResendFetch;
    timeoutMs?: number;
  },
): Promise<ResendSendResult> {
  const env = opts?.env ?? process.env;
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    return {
      success: false,
      status: "failed",
      error: "Approvefy Email is not configured. The default sending key is missing.",
    };
  }

  const fetchImpl = opts?.fetchImpl ?? (globalThis.fetch as unknown as ResendFetch);
  const timeoutMs = Math.max(1000, Math.min(15000, opts?.timeoutMs ?? RESEND_TIMEOUT_MS));
  const payload = {
    from: input.from,
    to: [input.to],
    subject: input.subject,
    html: input.html ?? input.text ?? "",
    text: input.text,
    ...(input.replyTo ? { reply_to: input.replyTo } : {}),
  };

  let lastError = "Resend request failed.";
  for (let attempt = 1; attempt <= RESEND_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          status: "failed",
          httpStatus: response.status,
          error: "Approvefy Email credentials were rejected.",
        };
      }

      if (response.ok) {
        let providerMessageId: string | undefined;
        try {
          const body = (await response.json()) as { id?: unknown };
          if (typeof body?.id === "string" && body.id.trim()) {
            providerMessageId = body.id.trim();
          }
        } catch {
          providerMessageId = undefined;
        }
        return {
          success: true,
          status: "accepted",
          providerMessageId,
          httpStatus: response.status,
        };
      }

      lastError =
        response.status === 429
          ? "Approvefy Email rate limit reached. Try again shortly."
          : `Approvefy Email request failed (${response.status}).`;

      if (!isRetryableStatus(response.status) || attempt === RESEND_MAX_ATTEMPTS) {
        return {
          success: false,
          status: response.status === 429 ? "limited" : "failed",
          httpStatus: response.status,
          error: lastError,
        };
      }
      await sleep(readRetryAfterMs(response.headers));
    } catch (err) {
      const aborted = err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message));
      if (aborted) {
        return {
          success: false,
          status: "failed",
          error: "Approvefy Email request timed out.",
        };
      }
      lastError = "Approvefy Email network request failed.";
      if (attempt === RESEND_MAX_ATTEMPTS) {
        return { success: false, status: "failed", error: lastError };
      }
      await sleep(250 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }

  return { success: false, status: "failed", error: redactEmailSecrets(lastError) };
}
