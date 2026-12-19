/** Read-only: local CAS + accounts version + b2b remote snapshot (no tokens printed). */
"use strict";
const { PrismaClient } = require("@prisma/client");
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
const SHOP = "test-kqnmlfaz.myshopify.com";
if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  process.exit(2);
}
(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const s = await prisma.appSettings.findUnique({
      where: { shop: SHOP },
      select: {
        customerAccountsVersion: true,
        b2bAccessSettings: true,
        customerApprovalSettings: true,
        updatedAt: true,
      },
    });
    const cas = s?.customerApprovalSettings || {};
    const b2b =
      s?.b2bAccessSettings && typeof s.b2bAccessSettings === "object" ? s.b2bAccessSettings : {};
    const remote = b2b.checkoutValidationRemote || {};
    console.log(
      JSON.stringify(
        {
          shop: SHOP,
          updatedAt: s?.updatedAt?.toISOString() || null,
          customerAccountsVersion: s?.customerAccountsVersion || null,
          experienceMode: cas.checkoutExperienceMode || null,
          redirectGuests: cas.redirectGuestsFromCheckout === true,
          blockUnapproved: cas.blockLoggedInWithoutApprovedTag === true,
          showPopup: cas.showCheckoutApprovalPopup === true,
          approvedTagPresent: typeof cas.approvedTag === "string" && cas.approvedTag.length > 0,
          redirectSignInLinks: cas.redirectSignInLinksToFormPage === true,
          localProtectionMode: cas.checkoutProtectionMode || b2b.checkoutProtectionMode || null,
          localConfigRevision: b2b.checkoutConfigRevision ?? null,
          remote: {
            remoteEnabled: remote.remoteEnabled === true,
            remoteMode: remote.remoteMode || null,
            remoteBlockOnFailure: remote.remoteBlockOnFailure === true,
            activationStatus: remote.activationStatus || null,
            remoteConfigRevision: remote.remoteConfigRevision ?? null,
          },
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
