import type { ActionFunctionArgs } from "react-router";
import {
  redactDevOfflineAdminGraphqlPayload,
  resolveDevOfflineAdminGraphqlRequest,
  verifyDevOfflineAdminGraphqlAuth,
} from "../lib/dev-offline-admin-graphql.server";
import { getOfflineAdminForShop } from "../lib/offline-admin.server";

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
 * Local-only named-operation Admin GraphQL diagnostic.
 *
 * - Fail-closed outside APPROVEFY_DEV_ENV=local
 * - Denied when Vercel/production signals are present
 * - Exact authorized shop only
 * - Bearer recovery token required
 * - No arbitrary GraphQL document forwarding
 * - Never returns access/refresh tokens
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const auth = verifyDevOfflineAdminGraphqlAuth(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: JSON_NO_STORE,
    });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON body." }), {
      status: 400,
      headers: JSON_NO_STORE,
    });
  }

  const resolved = resolveDevOfflineAdminGraphqlRequest(body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ ok: false, error: resolved.error }), {
      status: resolved.status,
      headers: JSON_NO_STORE,
    });
  }

  try {
    const { admin, session } = await getOfflineAdminForShop(resolved.shop);
    if (String(session.shop || "").trim().toLowerCase() !== resolved.shop) {
      return new Response(
        JSON.stringify({ ok: false, error: "Session shop mismatch." }),
        { status: 403, headers: JSON_NO_STORE },
      );
    }

    const res = await admin.graphql(resolved.query, {
      variables: resolved.variables,
    });
    const text = await res.text();
    let payload: unknown = null;
    try {
      payload = redactDevOfflineAdminGraphqlPayload(JSON.parse(text));
    } catch {
      payload = { parseError: true, bodyPreviewLen: text.length };
    }

    return new Response(
      JSON.stringify({
        ok: res.ok,
        httpStatus: res.status,
        shop: resolved.shop,
        operation: resolved.operationId,
        isOnline: Boolean(session.isOnline),
        sessionIdPrefix: String(session.id || "").slice(0, 12),
        expiresIso: session.expires ? new Date(session.expires).toISOString() : null,
        graphql: payload,
      }),
      { status: 200, headers: JSON_NO_STORE },
    );
  } catch (err) {
    if (err instanceof Response) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: err.statusText || "Offline admin resolution failed.",
          httpStatus: err.status,
        }),
        { status: err.status === 403 ? 403 : 500, headers: JSON_NO_STORE },
      );
    }
    const message = err instanceof Error ? err.message : "Offline admin GraphQL failed.";
    return new Response(
      JSON.stringify({
        ok: false,
        error: message
          .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
          .replace(/shprt_[A-Za-z0-9]+/gi, "[redacted]"),
      }),
      { status: 500, headers: JSON_NO_STORE },
    );
  }
};
