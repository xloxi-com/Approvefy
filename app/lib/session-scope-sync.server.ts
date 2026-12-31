import prisma from "../db.server";
import { reconcileSessionFeatureScopes } from "./optional-feature-scopes";

/**
 * Refresh the stored session scopes after Shopify confirms the live grant.
 * Live `currentAppInstallation.accessScopes` stays authoritative, so a failed
 * write here never blocks the merchant.
 */
export async function syncSessionFeatureScopes(
  session: { id?: string | null; shop?: string | null; scope?: string | null } | null | undefined,
  liveGranted: readonly string[] | null | undefined,
  db: Pick<typeof prisma, "session"> = prisma,
): Promise<boolean> {
  if (!session?.id || !session.shop || !liveGranted?.length) return false;
  const next = reconcileSessionFeatureScopes(session.scope, liveGranted);
  if (next === null) return false;
  try {
    const res = await db.session.updateMany({
      where: { id: session.id, shop: session.shop },
      data: { scope: next },
    });
    return res.count > 0;
  } catch (err) {
    console.warn(
      "[Scopes] session scope sync failed:",
      err instanceof Error ? err.message.slice(0, 200) : "unknown",
    );
    return false;
  }
}
