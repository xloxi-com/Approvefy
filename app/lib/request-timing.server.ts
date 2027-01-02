/**
 * Request-scoped, sanitized Server-Timing.
 * Records durations and counts only. Never stores credentials, PII, shop domains,
 * GraphQL documents, or query variables.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { isCloudflareWorkersRuntime } from "./runtime.server";

export type RequestNavKind = "embed" | "app" | "other";
export type RequestBootKind = "cold" | "warm";

export type RequestTimingStore = {
  startedAt: number;
  boot: RequestBootKind;
  nav: RequestNavKind;
  authMs: number;
  sessionMs: number;
  billingMs: number;
  prismaMs: number;
  prismaCount: number;
  graphqlMs: number;
  graphqlCount: number;
  ssrMs: number;
  loaderMs: number;
};

const timingAls = new AsyncLocalStorage<RequestTimingStore>();
const timingByRequest = new WeakMap<Request, RequestTimingStore>();
const requestByStore = new WeakMap<RequestTimingStore, Request>();
let processRequestCount = 0;

function nowMs(): number {
  return performance.now();
}

function roundMs(value: number): number {
  return Math.max(0, Math.round(value * 10) / 10);
}

export function classifyRequestNav(request: Request): RequestNavKind {
  try {
    const url = new URL(request.url);
    const dest = (request.headers.get("sec-fetch-dest") || "").toLowerCase();
    if (url.searchParams.has("appLoadId") || dest === "document") return "embed";
    if (url.pathname.endsWith(".data") || dest === "empty") return "app";
    return "other";
  } catch {
    return "other";
  }
}

function createStore(request?: Request): RequestTimingStore {
  const boot: RequestBootKind = processRequestCount === 0 ? "cold" : "warm";
  processRequestCount += 1;
  return {
    startedAt: nowMs(),
    boot,
    nav: request ? classifyRequestNav(request) : "other",
    authMs: 0,
    sessionMs: 0,
    billingMs: 0,
    prismaMs: 0,
    prismaCount: 0,
    graphqlMs: 0,
    graphqlCount: 0,
    ssrMs: 0,
    loaderMs: 0,
  };
}

export function getRequestTimingStore(): RequestTimingStore | undefined {
  return timingAls.getStore();
}

function bindStore(request: Request | undefined, store: RequestTimingStore): void {
  if (!request) return;
  timingByRequest.set(request, store);
  requestByStore.set(store, request);
}

function activateStore(store: RequestTimingStore): RequestTimingStore {
  if (timingAls.getStore() === store) return store;
  // Cloudflare Workers does not implement AsyncLocalStorage.enterWith().
  // The Worker fetch handler must wrap the request with runWithRequestTiming().
  if (!isCloudflareWorkersRuntime()) {
    timingAls.enterWith(store);
  }
  return store;
}

export function beginRequestTiming(request?: Request): RequestTimingStore {
  const existing = timingAls.getStore();
  if (existing) {
    if (isCloudflareWorkersRuntime()) {
      bindStore(request, existing);
      return existing;
    }
    const owner = requestByStore.get(existing);
    if (!request || !owner || owner === request) {
      bindStore(request, existing);
      return existing;
    }
  }
  if (request) {
    const bound = timingByRequest.get(request);
    if (bound) return activateStore(bound);
  }
  const store = createStore(request);
  bindStore(request, store);
  return activateStore(store);
}

export function runWithRequestTiming<T>(request: Request, work: () => T): T {
  const existing = timingAls.getStore();
  if (existing) {
    bindStore(request, existing);
    return work();
  }
  const bound = timingByRequest.get(request);
  if (bound) return timingAls.run(bound, work);
  const store = createStore(request);
  bindStore(request, store);
  return timingAls.run(store, work);
}

export function addTimingMs(
  key: "authMs" | "sessionMs" | "billingMs" | "ssrMs" | "loaderMs",
  durationMs: number,
): void {
  const store = timingAls.getStore();
  if (!store) return;
  store[key] += durationMs;
}

export function recordPrismaQuery(durationMs: number): void {
  const store = timingAls.getStore();
  if (!store) return;
  store.prismaCount += 1;
  store.prismaMs += durationMs;
}

export function recordGraphqlCall(durationMs: number): void {
  const store = timingAls.getStore();
  if (!store) return;
  store.graphqlCount += 1;
  store.graphqlMs += durationMs;
}

export async function timeAsync<T>(
  key: "authMs" | "sessionMs" | "billingMs" | "ssrMs" | "loaderMs",
  work: () => Promise<T>,
): Promise<T> {
  const started = nowMs();
  try {
    return await work();
  } finally {
    addTimingMs(key, nowMs() - started);
  }
}

export function formatServerTimingHeader(
  store: RequestTimingStore | undefined = timingAls.getStore(),
  existing?: string | null,
): string | null {
  if (!store) return existing?.trim() || null;
  const parts = [
    `app;dur=${roundMs(nowMs() - store.startedAt)}`,
    `auth;dur=${roundMs(store.authMs)}`,
    `sess;dur=${roundMs(store.sessionMs)}`,
    `billing;dur=${roundMs(store.billingMs)}`,
    `prisma;dur=${roundMs(store.prismaMs)};desc="n=${store.prismaCount}"`,
    `gql;dur=${roundMs(store.graphqlMs)};desc="n=${store.graphqlCount}"`,
    `loader;dur=${roundMs(store.loaderMs)}`,
    `ssr;dur=${roundMs(store.ssrMs)}`,
    `boot;desc="${store.boot}"`,
    `nav;desc="${store.nav}"`,
  ];
  const prior = String(existing || "").trim();
  return prior ? `${prior}, ${parts.join(", ")}` : parts.join(", ");
}

function hasInstrumentation(header: string | null): boolean {
  return Boolean(header && /(?:^|,\s*)boot;desc="(?:cold|warm)"/.test(header));
}

export function applyServerTimingHeaders(headers: Headers): void {
  const existing = headers.get("Server-Timing");
  if (hasInstrumentation(existing)) return;
  const value = formatServerTimingHeader(timingAls.getStore(), existing);
  if (value) headers.set("Server-Timing", value);
}

export function wrapAdminGraphql<T extends { graphql: (...args: never[]) => unknown }>(
  admin: T,
): T {
  if (!admin || typeof admin.graphql !== "function") return admin;
  return new Proxy(admin, {
    get(target, property, receiver) {
      if (property !== "graphql") {
        return Reflect.get(target, property, receiver);
      }
      return async (...args: never[]) => {
        const started = nowMs();
        try {
          return await target.graphql(...args);
        } finally {
          recordGraphqlCall(nowMs() - started);
        }
      };
    },
  });
}

export function resetRequestTimingForTests(): void {
  processRequestCount = 0;
}
