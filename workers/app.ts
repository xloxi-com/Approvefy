/**
 * Cloudflare Workers entry. Vercel continues to use React Router's Node/Vercel
 * handler. This file is loaded only by the Cloudflare Vite plugin / Wrangler.
 */
import { createRequestHandler } from "react-router";
import {
  applyCloudflareEnv,
  type CloudflareWorkerEnv,
} from "../app/lib/cloudflare-env.server";
import {
  workersRequestAls,
  type WorkersRequestStore,
} from "../app/lib/request-context.server";
import { createRequestScopedPrismaClient } from "../app/db.server";
import {
  applyPreviewSecurityHeaders,
  assertPreviewRequestAllowed,
} from "../app/lib/preview-shop-allowlist.server";
import { assertCloudflareRuntimeIsolation } from "../app/lib/cloudflare-production-guard.server";
import {
  applyServerTimingHeaders,
  runWithRequestTiming,
} from "../app/lib/request-timing.server";

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: CloudflareWorkerEnv;
      ctx: WorkerExecutionContext;
    };
  }
}

type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

let requestHandler:
  | ReturnType<typeof createRequestHandler>
  | undefined;

function getRequestHandler() {
  if (!requestHandler) {
    requestHandler = createRequestHandler(
      // eslint-disable-next-line import/no-unresolved -- React Router Cloudflare virtual module
      () => import("virtual:react-router/server-build"),
      import.meta.env.MODE,
    );
  }
  return requestHandler;
}

async function settlePendingTasks(store: WorkersRequestStore): Promise<void> {
  while (store.pendingTasks.length > 0) {
    const batch = store.pendingTasks.splice(0, store.pendingTasks.length);
    await Promise.allSettled(batch);
  }
}

async function disconnectRequestPrisma(
  store: WorkersRequestStore,
  prisma: ReturnType<typeof createRequestScopedPrismaClient> | undefined,
): Promise<void> {
  await settlePendingTasks(store);
  if (prisma) {
    await prisma.$disconnect().catch(() => undefined);
  }
}

function finalizeWorkersResponse(
  response: Response,
  cleanup: () => Promise<void>,
  ctx: WorkerExecutionContext,
): Response {
  if (!response.body) {
    ctx.waitUntil(cleanup());
    return response;
  }

  // Streamed SSR keeps the invocation alive while the client reads the body.
  // Disconnect Prisma only after the stream ends and waitUntil work settles.
  const { readable, writable } = new TransformStream();
  ctx.waitUntil(
    response.body.pipeTo(writable).then(
      () => cleanup(),
      () => cleanup(),
    ),
  );
  const streamed = new Response(readable, response);
  applyPreviewSecurityHeaders(streamed.headers);
  return streamed;
}

async function handleWorkerFetch(
  request: Request,
  env: CloudflareWorkerEnv,
  ctx: WorkerExecutionContext,
): Promise<Response> {
  return runWithRequestTiming(request, () =>
    handleWorkerFetchTimed(request, env, ctx),
  );
}

async function handleWorkerFetchTimed(
  request: Request,
  env: CloudflareWorkerEnv,
  ctx: WorkerExecutionContext,
): Promise<Response> {
    applyCloudflareEnv(env);

    try {
      assertCloudflareRuntimeIsolation();
      assertPreviewRequestAllowed(request);
    } catch (error) {
      if (error instanceof Response) {
        applyPreviewSecurityHeaders(error.headers);
        applyServerTimingHeaders(error.headers);
        return error;
      }
      throw error;
    }

    const connectionString = env.HYPERDRIVE?.connectionString?.trim() || "";
    if (!connectionString) {
      const unavailable = new Response("Service Unavailable: Hyperdrive is not configured.", {
        status: 503,
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      });
      applyPreviewSecurityHeaders(unavailable.headers);
      applyServerTimingHeaders(unavailable.headers);
      return unavailable;
    }
    if (
      (process.env.APPROVEFY_WORKER_NAME || "").trim().toLowerCase() ===
      "approvefy-production"
    ) {
      const normalizedConnection = connectionString.toLowerCase();
      if (
        normalizedConnection.includes("ipuvtyqtrlilycehinab") ||
        normalizedConnection.includes("1c8fe8a2a9034ada83d59e8bad200b45") ||
        normalizedConnection.includes("127.0.0.1:55433") ||
        normalizedConnection.includes("localhost:55433") ||
        normalizedConnection.includes("approvefy_v2_staging") ||
        normalizedConnection.includes(":6543") ||
        normalizedConnection.includes("replace_with_production_approvefy_hyperdrive_id")
      ) {
        const unavailable = new Response(
          "Service Unavailable: Production Hyperdrive binding is invalid.",
          {
            status: 503,
            headers: {
              "Cache-Control": "private, no-store, max-age=0",
              "X-Content-Type-Options": "nosniff",
            },
          },
        );
        applyPreviewSecurityHeaders(unavailable.headers);
        applyServerTimingHeaders(unavailable.headers);
        return unavailable;
      }
    }
    const prisma = createRequestScopedPrismaClient(connectionString);
    const store: WorkersRequestStore = {
      prisma,
      waitUntil: (promise) => ctx.waitUntil(promise),
      pendingTasks: [],
    };
    const cleanup = () => disconnectRequestPrisma(store, prisma);

    try {
      const response = await workersRequestAls.run(store, () =>
        getRequestHandler()(request, {
          cloudflare: { env, ctx },
        }),
      );
      const finalized = finalizeWorkersResponse(response, cleanup, ctx);
      applyPreviewSecurityHeaders(finalized.headers);
      applyServerTimingHeaders(finalized.headers);
      return finalized;
    } catch (error) {
      ctx.waitUntil(cleanup());
      if (error instanceof Response) {
        applyPreviewSecurityHeaders(error.headers);
        applyServerTimingHeaders(error.headers);
        return error;
      }
      throw error;
    }
}

export default {
  fetch: handleWorkerFetch,

  // Cron stays inactive until wrangler triggers are approved at cutover.
  // The drain route remains fail-closed unless APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1.
  async scheduled(
    _controller: { cron: string; scheduledTime: number },
    env: CloudflareWorkerEnv,
    ctx: WorkerExecutionContext,
  ) {
    applyCloudflareEnv(env);
    if ((process.env.APPROVEFY_FLOW_OUTBOX_CRON_ENABLED || "").trim() !== "1") {
      return;
    }
    const secret = (process.env.CRON_SECRET || process.env.APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN || "").trim();
    if (secret.length < 16) {
      return;
    }
    const appUrl = String(process.env.SHOPIFY_APP_URL || "").replace(/\/+$/, "");
    if (!appUrl) {
      return;
    }
    const drainRequest = new Request(`${appUrl}/api/internal/flow-outbox-drain`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ runRetention: true }),
    });
    await handleWorkerFetch(drainRequest, env, ctx);
  },
};
