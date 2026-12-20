/**
 * Keep fire-and-forget work alive on Cloudflare Workers via waitUntil.
 * On Vercel/Node the promise is still started immediately and not awaited.
 */
import {
  getWorkersRequestStore,
  getWorkersWaitUntil,
  workersRequestAls,
} from "./request-context.server";

export function scheduleBackgroundTask(
  work: Promise<unknown>,
  onError?: (error: unknown) => void,
): void {
  const store = getWorkersRequestStore();
  const start = () =>
    Promise.resolve(work).catch((error) => {
      if (onError) {
        onError(error);
        return;
      }
      console.error("[background-task]", error);
    });

  // Re-enter ALS so waitUntil work can still use request-scoped Prisma after
  // the fetch handler has returned a streamed Response.
  const guarded = store ? workersRequestAls.run(store, start) : start();

  if (store) {
    if (!store.pendingTasks) store.pendingTasks = [];
    store.pendingTasks.push(guarded);
  }

  const waitUntil = getWorkersWaitUntil();
  if (waitUntil) {
    waitUntil(guarded);
    return;
  }

  void guarded;
}
