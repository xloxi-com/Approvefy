import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getRequestScopedPrisma } from "./lib/request-context.server";
import { recordPrismaQuery } from "./lib/request-timing.server";
import { isCloudflareWorkersRuntime } from "./lib/runtime.server";

/**
 * Dual-runtime Prisma access.
 *
 * Vercel/Node: one PrismaClient per process using the native engine and the
 * existing DATABASE_URL pool settings.
 *
 * Cloudflare Workers: request-scoped PrismaClient + `@prisma/adapter-pg`.
 * Hyperdrive provides the Postgres connection string. A module-level client
 * would hang later requests because Workers cannot reuse sockets across I/O
 * contexts. Prisma major version is unchanged (6.19.x).
 */
declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

/**
 * Build DB URL with connection pool settings to avoid
 * "Timed out fetching a new connection from the connection pool" errors.
 * When `pgbouncer=true` is already set we keep the user-supplied connection_limit
 * (typically 1 for serverless). Otherwise fall back to a generous default for
 * long-running Node servers.
 */
function getDatabaseUrlWithPool(): string {
  const url = process.env.DATABASE_URL ?? "";
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const usingPgBouncer = parsed.searchParams.get("pgbouncer") === "true";
    const defaultLimit = usingPgBouncer ? "1" : "10";
    const connLimit = (process.env.DATABASE_CONNECTION_LIMIT ?? defaultLimit).trim();
    const poolTimeout = (process.env.DATABASE_POOL_TIMEOUT ?? "20").trim();
    if (!parsed.searchParams.has("connection_limit")) parsed.searchParams.set("connection_limit", connLimit);
    if (!parsed.searchParams.has("pool_timeout")) parsed.searchParams.set("pool_timeout", poolTimeout);
    if (!parsed.searchParams.has("connect_timeout")) parsed.searchParams.set("connect_timeout", "10");
    return parsed.toString();
  } catch {
    return url;
  }
}

function instrumentPrismaClient(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      async $allOperations({ args, query }) {
        const started = performance.now();
        try {
          return await query(args);
        } finally {
          recordPrismaQuery(performance.now() - started);
        }
      },
    },
  }) as unknown as PrismaClient;
}

const prismaClientSingleton = (): PrismaClient => {
  const url = getDatabaseUrlWithPool();
  return instrumentPrismaClient(
    new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
      ...(url ? { datasources: { db: { url } } } : {}),
    }),
  );
};

export function createRequestScopedPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({
    connectionString,
    max: 1,
    idleTimeoutMillis: 0,
    connectionTimeoutMillis: 10_000,
  });
  return instrumentPrismaClient(
    new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    }),
  );
}

function resolvePrismaClient(): PrismaClient {
  if (isCloudflareWorkersRuntime()) {
    const requestClient = getRequestScopedPrisma();
    if (!requestClient) {
      throw new Error(
        "Prisma was used outside a Cloudflare request context or Hyperdrive is not configured.",
      );
    }
    return requestClient;
  }

  const globalForPrisma = globalThis as unknown as { prismaGlobal?: PrismaClient };
  if (!globalForPrisma.prismaGlobal) {
    globalForPrisma.prismaGlobal = prismaClientSingleton();
  }
  return globalForPrisma.prismaGlobal;
}

const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = resolvePrismaClient();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export default prisma;
