/**
 * Shopify session storage wiring.
 *
 * Vercel/Node keeps one PrismaSessionStorage for the process.
 * Cloudflare Workers cannot reuse Prisma sockets or I/O across requests, and
 * stock PrismaSessionStorage starts pollForTable() in the constructor. A
 * module-level instance would bind `ready` to the first request's client and
 * then reject later authenticated loads with MissingSessionTableError.
 */
import type { SessionStorage } from "@shopify/shopify-app-session-storage";
import type { Session } from "@shopify/shopify-api";
import prisma from "../db.server";
import { FencedPrismaSessionStorage } from "./fenced-prisma-session-storage.server";
import { getWorkersRequestStore } from "./request-context.server";
import { isCloudflareWorkersRuntime } from "./runtime.server";

function createFencedSessionStorage(): FencedPrismaSessionStorage {
  return new FencedPrismaSessionStorage(prisma);
}

class RequestScopedShopifySessionStorage implements SessionStorage {
  private resolve(): FencedPrismaSessionStorage {
    const store = getWorkersRequestStore();
    if (!store) {
      throw new Error(
        "Shopify session storage was used outside a Cloudflare request context.",
      );
    }
    if (!store.sessionStorage) {
      store.sessionStorage = createFencedSessionStorage();
    }
    return store.sessionStorage as FencedPrismaSessionStorage;
  }

  storeSession(session: Session): Promise<boolean> {
    return this.resolve().storeSession(session);
  }

  loadSession(id: string): Promise<Session | undefined> {
    return this.resolve().loadSession(id);
  }

  deleteSession(id: string): Promise<boolean> {
    return this.resolve().deleteSession(id);
  }

  deleteSessions(ids: string[]): Promise<boolean> {
    return this.resolve().deleteSessions(ids);
  }

  findSessionsByShop(shop: string): Promise<Session[]> {
    return this.resolve().findSessionsByShop(shop);
  }

  isReady(): Promise<boolean> {
    return this.resolve().isReady();
  }
}

export function createShopifySessionStorage(): SessionStorage {
  if (isCloudflareWorkersRuntime()) {
    return new RequestScopedShopifySessionStorage();
  }
  return createFencedSessionStorage();
}
