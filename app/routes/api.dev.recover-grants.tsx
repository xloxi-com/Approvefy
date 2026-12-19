import type { ActionFunctionArgs } from "react-router";
import { unauthenticated } from "../shopify.server";
import {
  runPendingCheckoutGrantRecoveryBatch,
  verifyDevRecoveryRequestAuth,
} from "../lib/b2b-grant-outbox-worker.server";

const JSON_NO_STORE = {
  "Content-Type": "application/json",
  "Cache-Control": "private, no-store, max-age=0",
} as const;

export const loader = () =>
  new Response(JSON.stringify({ error: "Method Not Allowed" }), {
    status: 405,
    headers: JSON_NO_STORE,
  });

/**
 * Development-only durable checkout grant recovery trigger (`POST /api/dev/recover-grants`).
 *
 * Strictly fail-closed outside local development (`APPROVEFY_DEV_ENV === "local"`).
 * Requires `Authorization: Bearer <APPROVEFY_DEV_RECOVERY_TOKEN>`.
 * NOT a production Vercel Cron endpoint.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const auth = verifyDevRecoveryRequestAuth(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: JSON_NO_STORE,
    });
  }

  let body: { shop?: string; maxBatchSize?: number; sendNotification?: boolean };
  try {
    body = (await request.json()) as {
      shop?: string;
      maxBatchSize?: number;
      sendNotification?: boolean;
    };
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON body." }), {
      status: 400,
      headers: JSON_NO_STORE,
    });
  }

  const shop = typeof body.shop === "string" ? body.shop.trim().toLowerCase() : "";
  if (!shop || !shop.endsWith(".myshopify.com")) {
    return new Response(
      JSON.stringify({ ok: false, error: "Valid development shop domain (*.myshopify.com) is required." }),
      { status: 400, headers: JSON_NO_STORE },
    );
  }

  try {
    const { admin } = await unauthenticated.admin(shop);
    const report = await runPendingCheckoutGrantRecoveryBatch(admin, {
      shop,
      maxBatchSize: body.maxBatchSize,
      actorType: "system",
      actorId: "dev-recovery-trigger",
      sendNotification: body.sendNotification ?? true,
    });
    return new Response(JSON.stringify({ ok: true, report }), {
      status: 200,
      headers: JSON_NO_STORE,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "Grant recovery execution failed.",
      }),
      { status: 500, headers: JSON_NO_STORE },
    );
  }
};
