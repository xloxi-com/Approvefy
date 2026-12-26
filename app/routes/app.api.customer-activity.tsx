import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { listApprovalAuditLogsForRegistration } from "../lib/approval-audit.server";
import { CUSTOMER_ACTIVITY_AUDIT_FETCH_LIMIT } from "../lib/customer-approval-activity";
import { getRegistrationDetails } from "../models/approval.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop ?? "";
  const url = new URL(request.url);
  const id = String(url.searchParams.get("id") || "").trim();
  if (!shop || !id) {
    return Response.json({ ok: false, logs: [] }, { status: 400 });
  }

  const details = await getRegistrationDetails(id, shop);
  if (!details) {
    return Response.json({ ok: false, logs: [] }, { status: 404 });
  }

  const rows = await listApprovalAuditLogsForRegistration(
    shop,
    details.registrationId,
    CUSTOMER_ACTIVITY_AUDIT_FETCH_LIMIT,
  ).catch(() => []);

  return Response.json(
    {
      ok: true,
      logs: rows.map((row) => ({
        id: row.id,
        eventType: row.eventType,
        previousState: row.previousState ?? null,
        newState: row.newState ?? null,
        outcome: row.outcome,
        errorCode: row.errorCode ?? null,
        actorType: row.actorType,
        createdAt: row.createdAt.toISOString(),
        operationId: row.operationId ?? null,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
