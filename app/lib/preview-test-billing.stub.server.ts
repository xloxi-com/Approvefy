import type { PricingTierId } from "./pricing-tiers";

export function developerIdFromAuthenticatedAdmin(_auth: {
  session?: unknown;
  sessionToken?: { sub?: unknown } | null;
}): string | null {
  return null;
}

export function isPreviewTestBillingRuntimeForShop(_shop: string): boolean {
  return false;
}

export async function resolvePreviewSimulatedPlanForShop(
  _shop: string,
): Promise<PricingTierId | null> {
  return null;
}

export async function readPreviewTestModeForAdmin(_input: {
  request: Request;
  shop: string;
  developerUserId?: string | null;
}): Promise<{
  enabled: false;
  activePlan: null;
  status: null;
}> {
  return { enabled: false, activePlan: null, status: null };
}

export async function previewTestBillingAction(_args: {
  request: Request;
}): Promise<Response> {
  return Response.json({ ok: false, error: "Not found" }, { status: 404 });
}

export function isPreviewTestBillingIntent(_intent: unknown): boolean {
  return false;
}
