/**
 * Request-scoped Workers context. Node/Vercel keeps process-level singletons.
 * Workers sockets cannot be reused across requests, so Prisma lives here.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";

export type WorkersRequestStore = {
  prisma?: PrismaClient;
  waitUntil?: (promise: Promise<unknown>) => void;
  pendingTasks: Promise<unknown>[];
  sessionStorage?: unknown;
  inflightMaps?: Map<string, Map<string, Promise<unknown>>>;
  billingActiveMemo?: Map<string, unknown>;
};

export const workersRequestAls = new AsyncLocalStorage<WorkersRequestStore>();

export function getWorkersRequestStore(): WorkersRequestStore | undefined {
  return workersRequestAls.getStore();
}

export function getWorkersWaitUntil():
  | ((promise: Promise<unknown>) => void)
  | undefined {
  return workersRequestAls.getStore()?.waitUntil;
}

export function getRequestScopedPrisma(): PrismaClient | undefined {
  return workersRequestAls.getStore()?.prisma;
}
