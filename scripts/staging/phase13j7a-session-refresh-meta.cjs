/** Read-only: offline session refresh metadata (never prints token values). */
"use strict";
const { PrismaClient } = require("@prisma/client");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
const SHOP = "test-kqnmlfaz.myshopify.com";
if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) process.exit(2);
(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const s = await prisma.session.findFirst({
      where: { shop: SHOP, isOnline: false },
      select: {
        id: true,
        shop: true,
        isOnline: true,
        expires: true,
        refreshToken: true,
        refreshTokenExpires: true,
        accessToken: true,
        scope: true,
      },
    });
    if (!s) {
      console.log(JSON.stringify({ ok: false, reason: "no_session" }));
      return;
    }
    const now = Date.now();
    console.log(
      JSON.stringify(
        {
          ok: true,
          shop: s.shop,
          isOnline: s.isOnline,
          idPrefix: String(s.id).slice(0, 12),
          scopeLen: typeof s.scope === "string" ? s.scope.length : 0,
          accessTokenPresent: Boolean(s.accessToken),
          accessTokenLen: s.accessToken ? String(s.accessToken).length : 0,
          accessTokenPrefixClass: /^shpat_/i.test(String(s.accessToken || ""))
            ? "shpat"
            : /^shp(ua|at)_/i.test(String(s.accessToken || ""))
              ? "expiring_style"
              : "other",
          expiresIso: s.expires ? s.expires.toISOString() : null,
          expiresInMs: s.expires ? s.expires.getTime() - now : null,
          expiredByClock: s.expires ? s.expires.getTime() <= now : null,
          refreshTokenPresent: typeof s.refreshToken === "string" && s.refreshToken.length > 0,
          refreshTokenLen: s.refreshToken ? String(s.refreshToken).length : 0,
          refreshTokenExpiresIso: s.refreshTokenExpires
            ? s.refreshTokenExpires.toISOString()
            : null,
          refreshTokenExpiresInMs: s.refreshTokenExpires
            ? s.refreshTokenExpires.getTime() - now
            : null,
          refreshExpiredByClock: s.refreshTokenExpires
            ? s.refreshTokenExpires.getTime() <= now
            : null,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(String(e.message || e).slice(0, 300));
  process.exit(1);
});
