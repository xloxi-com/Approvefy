/**
 * Registration counts for admin dashboard — isolated so routes like `/app` do not import the full approval model.
 */
import prisma from "../db.server";
import { shopKey, invalidateCache } from "../lib/cache.server";
import { dedupeRequestInflight } from "../lib/request-inflight.server";

export interface AnalyticsResponse {
    total: number;
    pending: number;
    approved: number;
    denied: number;
    failed?: boolean;
}

export function invalidateAnalyticsCache(shop: string): void {
    invalidateCache(shopKey(shop, "analytics"));
}

export async function getAnalytics(shop: string): Promise<AnalyticsResponse> {
    const key = (shop || "").trim().toLowerCase();
    if (!key) return { total: 0, pending: 0, approved: 0, denied: 0, failed: true };
    return dedupeRequestInflight("analytics", key, () => getAnalyticsOnce(key));
}

async function getAnalyticsOnce(shop: string): Promise<AnalyticsResponse> {
    try {
        // Always read from the database. In-memory cache is isolate-local on
        // Cloudflare and Vercel, so a delete on one instance must not leave
        // another instance serving stale Total/Pending/Approved/Rejected counts.
        const groups = await prisma.registration.groupBy({
            by: ["status"],
            where: { shop },
            _count: { status: true },
        });

        let total = 0;
        let pending = 0;
        let approved = 0;
        let denied = 0;

        for (const g of groups) {
            total += g._count.status;
            const st = (g.status || "").toLowerCase();
            if (st === "pending") pending += g._count.status;
            else if (st === "approved") approved += g._count.status;
            else if (st === "denied") denied += g._count.status;
        }

        return { total, pending, approved, denied };
    } catch (error) {
        console.error("Error fetching analytics:", error);
        return { total: 0, pending: 0, approved: 0, denied: 0, failed: true };
    }
}
