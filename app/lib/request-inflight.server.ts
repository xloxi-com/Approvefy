/**
 * Deduplicate identical in-flight I/O.
 *
 * Vercel/Node: process-local coalescing on a warm instance.
 * Cloudflare Workers: request-scoped coalescing only. Sharing a Promise that
 * owns Prisma, fetch, or Shopify I/O across requests is unsafe on Workers.
 */
import {
  getWorkersRequestStore,
  workersRequestAls,
  type WorkersRequestStore,
} from "./request-context.server";
import { isCloudflareWorkersRuntime } from "./runtime.server";

type InflightMap = Map<string, Promise<unknown>>;
type InflightNamespaces = Map<string, InflightMap>;

type InflightStore = WorkersRequestStore & {
  inflightMaps?: InflightNamespaces;
};

const nodeInflightMaps: InflightNamespaces = new Map();
let workersRuntimeForTests: boolean | null = null;

function shouldUseWorkersInflightScope(): boolean {
  if (workersRuntimeForTests != null) return workersRuntimeForTests;
  return isCloudflareWorkersRuntime();
}

function namespacesForCurrentScope(): InflightNamespaces {
  if (!shouldUseWorkersInflightScope()) return nodeInflightMaps;

  const store = getWorkersRequestStore() as InflightStore | undefined;
  if (!store) {
    // Fail closed: never attach I/O promises to module state on Workers.
    return new Map();
  }
  if (!store.inflightMaps) store.inflightMaps = new Map();
  return store.inflightMaps;
}

function inflightMap(namespace: string): InflightMap {
  const namespaces = namespacesForCurrentScope();
  let map = namespaces.get(namespace);
  if (!map) {
    map = new Map();
    namespaces.set(namespace, map);
  }
  return map;
}

export function dedupeRequestInflight<T>(
  namespace: string,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const map = inflightMap(namespace);
  const existing = map.get(key);
  if (existing) return existing as Promise<T>;

  const pending = load().finally(() => {
    if (map.get(key) === pending) map.delete(key);
  });
  map.set(key, pending);
  return pending;
}

export function clearRequestInflight(namespace: string, key?: string): void {
  const clear = (namespaces: InflightNamespaces | undefined) => {
    if (!namespaces) return;
    const map = namespaces.get(namespace);
    if (!map) return;
    if (key) map.delete(key);
    else map.clear();
  };

  clear(nodeInflightMaps);
  const store = getWorkersRequestStore() as InflightStore | undefined;
  clear(store?.inflightMaps);
}

export function resetNodeInflightForTests(): void {
  nodeInflightMaps.clear();
}

/** @internal test seam — avoids mutating process-wide runtime env. */
export function setWorkersInflightScopeForTests(enabled: boolean | null): void {
  workersRuntimeForTests = enabled;
}

/** @internal test seam — runs work inside a fresh Workers request store. */
export function runWithRequestInflightScopeForTests<T>(
  work: () => T,
): T {
  return workersRequestAls.run({ pendingTasks: [] }, work);
}
