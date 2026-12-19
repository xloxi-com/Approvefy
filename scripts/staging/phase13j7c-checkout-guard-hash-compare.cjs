/**
 * Phase 13J.7C — Read-only checkout_guard hash algorithm comparison.
 * Never prints metafield values or message strings.
 */
"use strict";

const { createHash } = require("node:crypto");
const { adminGraphql } = require("./lib/offline-admin-graphql.cjs");

function rawValueHash(value) {
  if (typeof value !== "string" || !value) return null;
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 16);
}

/** Matches phase13j5 publicContentHash — canonical public flags only. */
function publicContentHash(payload) {
  if (!payload || typeof payload !== "object") return null;
  const canon = {
    redirectGuestsFromCheckout: payload.redirectGuestsFromCheckout === true,
    blockLoggedInWithoutApprovedTag: payload.blockLoggedInWithoutApprovedTag === true,
    showCheckoutApprovalPopup: payload.showCheckoutApprovalPopup === true,
    approvedTag: typeof payload.approvedTag === "string" ? payload.approvedTag : "",
    guestCheckoutRedirectUrl:
      typeof payload.guestCheckoutRedirectUrl === "string" ? payload.guestCheckoutRedirectUrl : "",
    redirectSignInLinksToFormPage: payload.redirectSignInLinksToFormPage === true,
  };
  return createHash("sha256").update(JSON.stringify(canon)).digest("hex").slice(0, 16);
}

function summarize(payload) {
  if (!payload || typeof payload !== "object") return null;
  return {
    keyCount: Object.keys(payload).length,
    keysSorted: Object.keys(payload).sort(),
    redirectGuestsFromCheckout: payload.redirectGuestsFromCheckout === true,
    blockLoggedInWithoutApprovedTag: payload.blockLoggedInWithoutApprovedTag === true,
    showCheckoutApprovalPopup: payload.showCheckoutApprovalPopup === true,
    redirectSignInLinksToFormPage: payload.redirectSignInLinksToFormPage === true,
    approvedTagIsStatusApproved: payload.approvedTag === "status:approved",
    guestRedirectPathPresent:
      typeof payload.guestCheckoutRedirectUrl === "string" &&
      payload.guestCheckoutRedirectUrl.length > 0,
    popupTitlePresent:
      typeof payload.checkoutApprovalPopupTitle === "string" &&
      payload.checkoutApprovalPopupTitle.length > 0,
    popupMessagePresent:
      typeof payload.checkoutApprovalPopupMessage === "string" &&
      payload.checkoutApprovalPopupMessage.length > 0,
  };
}

async function main() {
  const guards = await adminGraphql({ preferProxy: true, operation: "checkoutGuards" });
  const appRaw = guards.graphql?.data?.currentAppInstallation?.appGuard?.value || null;
  const shopRaw = guards.graphql?.data?.shop?.merchantGuard?.value || null;

  let appJson = null;
  let shopJson = null;
  try {
    appJson = typeof appRaw === "string" ? JSON.parse(appRaw) : null;
  } catch {
    appJson = null;
  }
  try {
    shopJson = typeof shopRaw === "string" ? JSON.parse(shopRaw) : null;
  } catch {
    shopJson = null;
  }

  const report = {
    phase: "13J.7C",
    probe: "checkout_guard_hash_compare",
    httpOk: guards.ok === true && guards.httpStatus === 200,
    rawByteEqual: typeof appRaw === "string" && appRaw === shopRaw,
    jsonKeySetsEqual:
      Boolean(appJson) &&
      Boolean(shopJson) &&
      JSON.stringify(Object.keys(appJson).sort()) ===
        JSON.stringify(Object.keys(shopJson).sort()),
    algorithms: {
      phase13j5_publicContentHash: {
        app: publicContentHash(appJson),
        merchant: publicContentHash(shopJson),
        expectedHistorical: "fe64ae17416ed016",
      },
      phase13j7b_rawValueHash: {
        app: rawValueHash(appRaw),
        merchant: rawValueHash(shopRaw),
        expectedRecent: "fd12211228758da2",
      },
    },
    diagnosis: null,
    appSummary: summarize(appJson),
    merchantSummary: summarize(shopJson),
  };

  const p5 = report.algorithms.phase13j5_publicContentHash;
  const p7 = report.algorithms.phase13j7b_rawValueHash;
  const publicMatchesHistory =
    p5.app === "fe64ae17416ed016" && p5.merchant === "fe64ae17416ed016";
  const rawMatchesRecent =
    p7.app === "fd12211228758da2" && p7.merchant === "fd12211228758da2";

  if (publicMatchesHistory && rawMatchesRecent && report.rawByteEqual) {
    report.diagnosis =
      "hashing_method_difference_not_config_drift — same live values; 13J.5 hashed canonical public flags JSON; 13J.7B hashed raw metafield value string";
  } else if (!report.rawByteEqual) {
    report.diagnosis = "possible_app_vs_merchant_value_divergence";
  } else if (!publicMatchesHistory) {
    report.diagnosis =
      "public_flag_hash_changed_vs_13j5 — investigate actual policy flag drift (not assumed)";
  } else {
    report.diagnosis = "inconclusive_review_required";
  }

  console.log(JSON.stringify(report, null, 2));
  if (report.diagnosis.startsWith("hashing_method_difference")) process.exit(0);
  process.exit(2);
}

main().catch((e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 500));
  process.exit(1);
});
