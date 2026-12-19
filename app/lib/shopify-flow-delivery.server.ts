/**
 * Low-level Shopify Flow GraphQL delivery (no outbox / no DB).
 * Shared by legacy helpers and the durable FlowOutbox worker.
 */

import type { FlowTriggerPayload } from "./shopify-flow-triggers";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

function sanitizeFlowLog(message: string): string {
  return String(message || "")
    .replace(/shpat_[a-zA-Z0-9]+/gi, "[REDACTED]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[REDACTED]")
    .slice(0, 400);
}

export async function sendFlowTriggerReceive(
  admin: AdminGraphqlClient,
  handle: string,
  payload: FlowTriggerPayload,
): Promise<{ ok: true } | { ok: false; error: string; ambiguous?: boolean }> {
  try {
    const res = await admin.graphql(
      `#graphql
      mutation ApprovefyFlowTriggerReceive($handle: String, $payload: JSON) {
        flowTriggerReceive(handle: $handle, payload: $payload) {
          userErrors { field message }
        }
      }`,
      { variables: { handle, payload } },
    );
    let json: {
      data?: { flowTriggerReceive?: { userErrors?: Array<{ message?: string }> } };
      errors?: Array<{ message?: string }>;
    };
    try {
      const text = await res.text();
      if (!text?.trim()) {
        return {
          ok: false,
          error: "Empty GraphQL response from flowTriggerReceive",
          ambiguous: true,
        };
      }
      json = JSON.parse(text);
    } catch (e) {
      return {
        ok: false,
        error: sanitizeFlowLog(e instanceof Error ? e.message : String(e)),
        ambiguous: true,
      };
    }

    const userErrors = json.data?.flowTriggerReceive?.userErrors ?? [];
    const top = (json.errors ?? []).map((e) => e.message || "").filter(Boolean);
    if (userErrors.length > 0 || top.length > 0) {
      const msg =
        userErrors.map((e) => e.message).filter(Boolean).join("; ") ||
        top.join("; ") ||
        "flowTriggerReceive failed";
      return { ok: false, error: sanitizeFlowLog(msg) };
    }
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: sanitizeFlowLog(e instanceof Error ? e.message : String(e)),
      ambiguous: true,
    };
  }
}
