/**
 * Fenced Prisma session storage (Phase 13J.7E).
 *
 * When APPROVEFY_OFFLINE_REFRESH_COORDINATOR is enabled:
 * - Near-expired offline sessions are refreshed under a DB lease BEFORE returning
 *   from loadSession, so SDK ensureOfflineTokenIsNotExpired becomes a no-op and
 *   refreshStarted is durable before Shopify HTTP.
 * - storeSession for offline sessions uses refreshToken CAS + lease fencing so
 *   token-exchange / SDK writes cannot blindly overwrite a newer rotation.
 *
 * When disabled: delegates entirely to stock PrismaSessionStorage.
 */
import { Session } from "@shopify/shopify-api";
import type { SessionStorage } from "@shopify/shopify-app-session-storage";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import type { PrismaClient } from "@prisma/client";
import prisma from "../db.server";
import { scheduleBackgroundTask } from "./background-task.server";
import { timeAsync } from "./request-timing.server";
import {
  OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS,
  OFFLINE_TOKEN_REFRESH_WAIT_POLL_MS,
  OFFLINE_TOKEN_REFRESH_WITHIN_MS,
  isOfflineRefreshCoordinatorEnabled,
} from "./offline-token-refresh-flag.server";
import {
  claimOfflineRefreshLease,
  clearRevokedOfflineRefreshLeaseForInstall,
  completeOfflineRefreshLease,
  findOfflineRefreshLeaseOwnership,
  markOfflineRefreshDispatchStarted,
  opportunisticCleanupIdleOfflineRefreshLeases,
  releaseOfflineRefreshLeaseIfOwned,
} from "./offline-token-refresh-lease.server";
import { refreshOfflineSessionOfficial } from "./offline-token-official-refresh.server";

export type OfflineRefreshFn = (
  shop: string,
  refreshToken: string,
) => Promise<Session>;

export class OfflineRefreshCoordinatorError extends Error {
  readonly code:
    | "SCHEMA_MISSING"
    | "NEEDS_REAUTH"
    | "AMBIGUOUS_REFRESH"
    | "REFRESH_FAILED"
    | "LEASE_LOST"
    | "PERSIST_FAILED";

  constructor(
    code: OfflineRefreshCoordinatorError["code"],
    message: string,
  ) {
    super(message);
    this.name = "OfflineRefreshCoordinatorError";
    this.code = code;
  }
}

function isOfflineSessionId(id: string): boolean {
  return id.startsWith("offline_");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sessionNeedsCoordinatedRefresh(session: Session): boolean {
  if (session.isOnline) return false;
  if (!session.refreshToken) return false;
  return session.isExpired(OFFLINE_TOKEN_REFRESH_WITHIN_MS);
}

export class FencedPrismaSessionStorage implements SessionStorage {
  private readonly inner: PrismaSessionStorage<PrismaClient>;
  private refreshFn: OfflineRefreshFn;

  constructor(
    private readonly db: PrismaClient = prisma,
    options?: {
      refreshFn?: OfflineRefreshFn;
      inner?: PrismaSessionStorage<PrismaClient>;
    },
  ) {
    this.inner = options?.inner ?? new PrismaSessionStorage(db);
    this.refreshFn = options?.refreshFn ?? refreshOfflineSessionOfficial;
  }

  /** Test / DI seam for mocked Shopify refresh. */
  setRefreshFn(fn: OfflineRefreshFn): void {
    this.refreshFn = fn;
  }

  async storeSession(session: Session): Promise<boolean> {
    if (!isOfflineRefreshCoordinatorEnabled() || session.isOnline) {
      return this.inner.storeSession(session);
    }
    return this.fencedStoreOfflineSession(session);
  }

  async loadSession(id: string): Promise<Session | undefined> {
    return timeAsync("sessionMs", async () => {
      const session = await this.inner.loadSession(id);
      if (!session) return undefined;
      if (!isOfflineRefreshCoordinatorEnabled() || !isOfflineSessionId(id)) {
        return session;
      }
      if (!sessionNeedsCoordinatedRefresh(session)) {
        return session;
      }
      return this.coordinateOfflineRefreshOnLoad(session);
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    return this.inner.deleteSession(id);
  }

  async deleteSessions(ids: string[]): Promise<boolean> {
    return this.inner.deleteSessions(ids);
  }

  async findSessionsByShop(shop: string): Promise<Session[]> {
    return this.inner.findSessionsByShop(shop);
  }

  async isReady(): Promise<boolean> {
    if (typeof (this.inner as { isReady?: () => Promise<boolean> }).isReady === "function") {
      return (this.inner as { isReady: () => Promise<boolean> }).isReady();
    }
    return true;
  }

  private async coordinateOfflineRefreshOnLoad(session: Session): Promise<Session> {
    scheduleBackgroundTask(opportunisticCleanupIdleOfflineRefreshLeases(this.db));

    const shop = session.shop;
    const sessionId = session.id;

    // Re-read before claim — a peer may have already refreshed.
    const beforeClaim = await this.inner.loadSession(sessionId);
    if (beforeClaim && !sessionNeedsCoordinatedRefresh(beforeClaim)) {
      return beforeClaim;
    }
    const working = beforeClaim || session;
    const preRefreshToken = working.refreshToken || "";
    if (!preRefreshToken) {
      throw new OfflineRefreshCoordinatorError(
        "NEEDS_REAUTH",
        "Offline session lacks refresh token; merchant reauthorization required.",
      );
    }

    const claim = await claimOfflineRefreshLease(shop, sessionId, this.db);
    if (!claim.ok) {
      if (claim.code === "SCHEMA_MISSING") {
        throw new OfflineRefreshCoordinatorError("SCHEMA_MISSING", claim.error);
      }
      throw new OfflineRefreshCoordinatorError(
        "REFRESH_FAILED",
        claim.error || "Lease claim failed",
      );
    }

    if (!claim.won) {
      if (claim.reason === "revoked") {
        throw new OfflineRefreshCoordinatorError(
          "NEEDS_REAUTH",
          "Offline refresh lease revoked (uninstall or shop redact).",
        );
      }
      if (claim.reason === "needs_reauth" || claim.reason === "ambiguous_refresh") {
        throw new OfflineRefreshCoordinatorError(
          claim.reason === "needs_reauth" ? "NEEDS_REAUTH" : "AMBIGUOUS_REFRESH",
          "Offline refresh requires merchant reauthorization after ambiguous token rotation.",
        );
      }
      const waited = await this.waitForFreshOfflineSession(sessionId);
      if (waited) return waited;
      throw new OfflineRefreshCoordinatorError(
        "AMBIGUOUS_REFRESH",
        "Timed out waiting for peer offline token refresh.",
      );
    }

    const { leaseOwner, claimGeneration } = claim;

    // Won the lease, but a peer may have finished between claim attempts across processes.
    const afterClaim = await this.inner.loadSession(sessionId);
    if (afterClaim && !sessionNeedsCoordinatedRefresh(afterClaim)) {
      await releaseOfflineRefreshLeaseIfOwned(
        shop,
        sessionId,
        leaseOwner,
        claimGeneration,
        "refreshed",
        "PEER_ALREADY_FRESH",
        this.db,
      );
      return afterClaim;
    }

    const marked = await markOfflineRefreshDispatchStarted(
      shop,
      sessionId,
      leaseOwner,
      claimGeneration,
      this.db,
    );
    if (!marked) {
      await releaseOfflineRefreshLeaseIfOwned(
        shop,
        sessionId,
        leaseOwner,
        claimGeneration,
        "failed",
        "LOST_LEASE_BEFORE_DISPATCH",
        this.db,
      );
      throw new OfflineRefreshCoordinatorError(
        "LEASE_LOST",
        "Lost offline refresh lease before Shopify dispatch.",
      );
    }

    let refreshed: Session;
    try {
      refreshed = await this.refreshFn(shop, preRefreshToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "refresh_failed";
      const needsReauth =
        /invalid_subject_token|invalid_grant|401|403/i.test(msg) ||
        (err as { response?: { code?: number } })?.response?.code === 400;
      await completeOfflineRefreshLease(
        shop,
        sessionId,
        leaseOwner,
        claimGeneration,
        needsReauth ? "needs_reauth" : "failed",
        needsReauth ? "REFRESH_REJECTED" : "REFRESH_ERROR",
        this.db,
      );
      // Peer may have won a race and persisted — try adopt once.
      const peer = await this.waitForFreshOfflineSession(sessionId, 400);
      if (peer) return peer;
      throw new OfflineRefreshCoordinatorError(
        needsReauth ? "NEEDS_REAUTH" : "REFRESH_FAILED",
        "Official offline token refresh failed.",
      );
    }

    const persisted = await this.casPersistOfflineSession(
      refreshed,
      preRefreshToken,
      leaseOwner,
      claimGeneration,
    );
    if (!persisted) {
      // Shopify may have rotated RT; do not replay refresh. Attempt in-memory CAS retry once
      // only while we still hold the lease generation (credentials still in memory).
      const retry = await this.casPersistOfflineSession(
        refreshed,
        preRefreshToken,
        leaseOwner,
        claimGeneration,
      );
      if (!retry) {
        await completeOfflineRefreshLease(
          shop,
          sessionId,
          leaseOwner,
          claimGeneration,
          "needs_reauth",
          "PERSIST_FAILED_AFTER_ROTATION",
          this.db,
        );
        throw new OfflineRefreshCoordinatorError(
          "PERSIST_FAILED",
          "Shopify refresh succeeded but session persistence failed; merchant reauthorization may be required.",
        );
      }
    }

    await completeOfflineRefreshLease(
      shop,
      sessionId,
      leaseOwner,
      claimGeneration,
      "refreshed",
      null,
      this.db,
    );
    return refreshed;
  }

  private async waitForFreshOfflineSession(
    sessionId: string,
    budgetMs = OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS,
  ): Promise<Session | undefined> {
    const deadline = Date.now() + budgetMs;
    while (Date.now() <= deadline) {
      const current = await this.inner.loadSession(sessionId);
      if (current && !sessionNeedsCoordinatedRefresh(current)) {
        return current;
      }
      await sleep(OFFLINE_TOKEN_REFRESH_WAIT_POLL_MS);
    }
    return undefined;
  }

  /**
   * Persist offline session only if refreshToken still matches the preimage
   * (refresh path) OR the row is unchanged create. Never uses expiry-alone as proof.
   */
  private async casPersistOfflineSession(
    session: Session,
    expectedRefreshToken: string,
    leaseOwner: string,
    claimGeneration: number,
  ): Promise<boolean> {
    const stillOwns = await findOfflineRefreshLeaseOwnership(
      session.shop,
      session.id,
      leaseOwner,
      claimGeneration,
      this.db,
    );
    if (!stillOwns) return false;

    const accessToken = session.accessToken || "";
    const refreshToken = session.refreshToken || "";
    const expires = session.expires ?? null;
    const refreshTokenExpires = session.refreshTokenExpires ?? null;
    const scope = session.scope || null;
    const state = session.state || "";

    const updated = await this.db.$executeRaw`
      UPDATE "Session"
      SET
        "accessToken" = ${accessToken},
        "expires" = ${expires},
        "refreshToken" = ${refreshToken},
        "refreshTokenExpires" = ${refreshTokenExpires},
        "scope" = ${scope},
        "state" = ${state},
        "shop" = ${session.shop}
      WHERE "id" = ${session.id}
        AND "isOnline" = false
        AND (
          ("refreshToken" IS NULL AND ${expectedRefreshToken} = '')
          OR "refreshToken" = ${expectedRefreshToken}
        )
    `;

    if (typeof updated === "number" && updated > 0) return true;

    // Idempotent: already persisted identical rotation.
    const row = await this.db.session.findUnique({
      where: { id: session.id },
      select: { refreshToken: true, accessToken: true },
    });
    return Boolean(
      row &&
        row.refreshToken === refreshToken &&
        row.accessToken === accessToken,
    );
  }

  private async fencedStoreOfflineSession(session: Session): Promise<boolean> {
    const existing = await this.db.session.findUnique({
      where: { id: session.id },
      select: {
        refreshToken: true,
        accessToken: true,
        isOnline: true,
      },
    });

    // Create path — no prior offline credentials.
    // Refresh workers persist via CAS UPDATE only; they never reach create.
    // Legitimate reinstall/token-exchange create clears a revoked tombstone
    // (generation bump) so pre-revoke workers remain fenced by ownership checks.
    if (!existing) {
      await clearRevokedOfflineRefreshLeaseForInstall(
        session.shop,
        session.id,
        this.db,
      ).catch(() => false);
      return this.inner.storeSession(session);
    }
    if (existing.isOnline) {
      return this.inner.storeSession(session);
    }

    const incomingRt = session.refreshToken || "";
    const currentRt = existing.refreshToken || "";

    // Idempotent no-op.
    if (
      incomingRt &&
      incomingRt === currentRt &&
      (session.accessToken || "") === (existing.accessToken || "")
    ) {
      return true;
    }

    // Token exchange / other writers: claim lease so we don't race an in-flight refresh.
    const claim = await claimOfflineRefreshLease(session.shop, session.id, this.db);
    if (!claim.ok) {
      if (claim.code === "SCHEMA_MISSING") {
        throw new OfflineRefreshCoordinatorError("SCHEMA_MISSING", claim.error);
      }
      // Flag off shouldn't reach here; fail closed for DB errors.
      throw new OfflineRefreshCoordinatorError("REFRESH_FAILED", claim.error);
    }

    if (!claim.won) {
      if (claim.reason === "revoked") {
        return false;
      }
      if (claim.reason === "held_by_other") {
        // Peer refresh in flight — do not overwrite; adopt if peer finishes.
        const peer = await this.waitForFreshOfflineSession(session.id);
        return Boolean(peer);
      }
      // Ambiguous / needs_reauth: refuse clobber.
      return false;
    }

    const { leaseOwner, claimGeneration } = claim;
    try {
      // Token-exchange HTTP already happened inside the SDK before storeSession.
      // We only fence persistence here (no refreshStarted — that marker is reserved
      // for refresh_token dispatch started from loadSession coordination).
      // Limitation: stock SDK token-exchange cannot be pre-leased before its HTTP;
      // loadSession near-expiry refresh makes that path skip exchange when a session exists.
      const ok = await this.casPersistOfflineSession(
        session,
        currentRt,
        leaseOwner,
        claimGeneration,
      );
      await completeOfflineRefreshLease(
        session.shop,
        session.id,
        leaseOwner,
        claimGeneration,
        ok ? "refreshed" : "failed",
        ok ? null : "STORE_CAS_MISMATCH",
        this.db,
      );
      return ok;
    } catch (err) {
      await releaseOfflineRefreshLeaseIfOwned(
        session.shop,
        session.id,
        leaseOwner,
        claimGeneration,
        "failed",
        "STORE_ERROR",
        this.db,
      );
      throw err;
    }
  }
}
