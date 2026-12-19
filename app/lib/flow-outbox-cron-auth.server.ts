/**
 * Fail-closed authentication for the FlowOutbox drain endpoint.
 * Production Cron must remain gated until separate release approval.
 */

import { timingSafeEqual } from "node:crypto";

export function verifyFlowOutboxDrainAuth(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): { ok: true } | { ok: false; status: number; error: string } {
  const enabled =
    (env.APPROVEFY_FLOW_OUTBOX_CRON_ENABLED || "").trim() === "1" ||
    (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase() === "local";

  if (!enabled) {
    return {
      ok: false,
      status: 404,
      error: "FlowOutbox drain endpoint is disabled (set APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1 to enable).",
    };
  }

  const expected =
    (env.CRON_SECRET || "").trim() ||
    (env.APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN || "").trim();

  if (expected.length < 16) {
    return {
      ok: false,
      status: 503,
      error: "CRON_SECRET or APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN (>=16 chars) is required.",
    };
  }

  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
  const headerToken = (request.headers.get("x-approvefy-flow-drain-token") || "").trim();
  const supplied = bearer || headerToken;

  if (!supplied) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(supplied, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}
