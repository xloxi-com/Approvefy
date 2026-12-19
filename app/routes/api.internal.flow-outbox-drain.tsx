/**
 * Durable FlowOutbox drain endpoint.
 *
 * - Authenticated via CRON_SECRET / APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN
 * - Gated by APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1 (or local APPROVEFY_DEV_ENV=local)
 * - Does NOT accept shop credentials from the caller for Admin GraphQL
 * - Production Vercel Cron schedule is prepared but must stay inactive until release approval
 */

import type { ActionFunctionArgs } from "react-router";
import { verifyFlowOutboxDrainAuth } from "../lib/flow-outbox-cron-auth.server";
import {
  FLOW_OUTBOX_BATCH_SIZE,
  runFlowOutboxDrainBatch,
  runFlowOutboxRetentionCleanup,
} from "../lib/shopify-flow-outbox.server";

const JSON_NO_STORE = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-store, max-age=0",
} as const;

export const loader = () =>
  new Response(JSON.stringify({ error: "Method Not Allowed" }), {
    status: 405,
    headers: JSON_NO_STORE,
  });

export const action = async ({ request }: ActionFunctionArgs) => {
  const auth = verifyFlowOutboxDrainAuth(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: JSON_NO_STORE,
    });
  }

  let body: { shop?: string; maxBatchSize?: number; runRetention?: boolean } = {};
  try {
    if (request.headers.get("content-type")?.includes("application/json")) {
      body = (await request.json()) as typeof body;
    }
  } catch {
    body = {};
  }

  const shop =
    typeof body.shop === "string" && body.shop.trim().endsWith(".myshopify.com")
      ? body.shop.trim().toLowerCase()
      : null;

  const limit =
    typeof body.maxBatchSize === "number" && Number.isFinite(body.maxBatchSize)
      ? Math.max(1, Math.min(FLOW_OUTBOX_BATCH_SIZE, Math.floor(body.maxBatchSize)))
      : FLOW_OUTBOX_BATCH_SIZE;

  try {
    const report = await runFlowOutboxDrainBatch({
      shop,
      limit,
      concurrency: 2,
    });

    let retention: { scrubbed: number; deleted: number } | null = null;
    if (body.runRetention === true) {
      retention = await runFlowOutboxRetentionCleanup({ shop, batchSize: 100 });
    }

    // Rate-limit bucket cleanup does NOT depend exclusively on this worker.
    // Opportunistic cleanup also runs on ~2% of durable register/config checks.
    // While Flow Cron is inactive, local/staging can still prune via register traffic or tests.
    let rateLimitCleanup: { deleted: number } | null = null;
    try {
      const { runRateLimitBucketCleanup } = await import("../lib/rate-limit-durable.server");
      rateLimitCleanup = await runRateLimitBucketCleanup({ shop, batchSize: 100 });
    } catch {
      rateLimitCleanup = null;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        report,
        retention,
        rateLimitCleanup,
        // Explicit: accepting a trigger ≠ verifying merchant workflow execution.
        note: "Drain marks Shopify trigger acceptance only; Flow run history is merchant-side.",
      }),
      { status: 200, headers: JSON_NO_STORE },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "FlowOutbox drain failed",
      }),
      { status: 500, headers: JSON_NO_STORE },
    );
  }
};
