import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadTsModule } from "../lib/load-ts.mjs";

describe("Cloudflare runtime security", () => {
  test("SMTP host validation blocks private targets and port 25", async () => {
    const security = await loadTsModule("app/lib/security.server.ts", {
      keepServerModules: ["security.server"],
    });

    for (const [host, port] of [
      ["127.0.0.1", 587],
      ["localhost", 587],
      ["10.0.0.8", 465],
      ["169.254.169.254", 587],
      ["192.168.1.20", 587],
      ["smtp.example.com", 25],
      ["smtp://evil.test", 587],
    ]) {
      const result = await security.assertSafePublicSmtpHost(host, port, {
        skipDns: true,
      });
      assert.equal(result.ok, false, `Expected SMTP SSRF block for ${host}:${port}`);
    }

    const allowed = await security.assertSafePublicSmtpHost("smtp.gmail.com", 587, {
      skipDns: true,
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.equal(allowed.host, "smtp.gmail.com");
      assert.equal(allowed.port, 587);
    }
  });

  test("background tasks re-enter Workers ALS and stay pending until settled", async () => {
    const runtime = await loadTsModule("tests/lib/workers-als-harness.ts", {
      keepServerModules: ["request-context.server", "background-task.server"],
    });

    const waited = [];
    const store = {
      prisma: { marker: "request-a" },
      pendingTasks: [],
      waitUntil(promise) {
        waited.push(promise);
      },
    };

    let seenMarker = null;
    await runtime.workersRequestAls.run(store, async () => {
      runtime.scheduleBackgroundTask(
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          seenMarker = runtime.getRequestScopedPrisma()?.marker ?? null;
        })(),
      );
    });

    assert.equal(store.pendingTasks.length, 1);
    assert.equal(waited.length, 1);
    await Promise.all(store.pendingTasks);
    assert.equal(seenMarker, "request-a");
  });

  test("concurrent Workers stores keep separate Prisma clients", async () => {
    const context = await loadTsModule("app/lib/request-context.server.ts", {
      keepServerModules: ["request-context.server"],
    });

    const [first, second] = await Promise.all([
      context.workersRequestAls.run(
        { prisma: { marker: "shop-a" }, pendingTasks: [] },
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return context.getRequestScopedPrisma()?.marker ?? null;
        },
      ),
      context.workersRequestAls.run(
        { prisma: { marker: "shop-b" }, pendingTasks: [] },
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          return context.getRequestScopedPrisma()?.marker ?? null;
        },
      ),
    ]);

    assert.equal(first, "shop-a");
    assert.equal(second, "shop-b");
  });
});
