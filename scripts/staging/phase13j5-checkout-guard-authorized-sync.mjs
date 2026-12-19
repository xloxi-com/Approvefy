/**
 * Phase 13J.5 — Owner-authorized ONE-SHOT checkout_guard metafield sync.
 * Scope: test-kqnmlfaz.myshopify.com ONLY · uses existing syncCheckoutGuardMetafield.
 * Does NOT mutate validation config, blockOnFailure, revision, customers, Flow, or unrelated defs.
 */
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { loadTsModule } from "../../tests/lib/load-ts.mjs";

const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const ALLOWED_CLIENT_ID = "d915bdc3b1b08393f68636970989c5e8";
const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  console.error(JSON.stringify({ ok: false, stop: "non_staging_database" }));
  process.exit(2);
}

function flagSummary(v) {
  if (!v || typeof v !== "object") return null;
  return {
    redirectGuestsFromCheckout: v.redirectGuestsFromCheckout === true,
    blockLoggedInWithoutApprovedTag: v.blockLoggedInWithoutApprovedTag === true,
    showCheckoutApprovalPopup: v.showCheckoutApprovalPopup === true,
    approvedTagPresent: typeof v.approvedTag === "string" && v.approvedTag.length > 0,
    guestCheckoutRedirectUrlPresent:
      typeof v.guestCheckoutRedirectUrl === "string" && v.guestCheckoutRedirectUrl.length > 0,
    topLevelKeyCount: Object.keys(v).length,
  };
}

function publicContentHash(payload) {
  // Hash only public boolean/string policy flags — never secrets (there are none in this schema).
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

function flagsEqual(a, b) {
  if (!a || !b) return false;
  return (
    a.redirectGuestsFromCheckout === b.redirectGuestsFromCheckout &&
    a.blockLoggedInWithoutApprovedTag === b.blockLoggedInWithoutApprovedTag &&
    a.showCheckoutApprovalPopup === b.showCheckoutApprovalPopup &&
    a.approvedTagPresent === b.approvedTagPresent
  );
}

async function gql(shop, token, query, variables) {
  const res = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify(variables ? { query, variables } : { query }),
  });
  const json = await res.json().catch(() => ({}));
  const errors = Array.isArray(json.errors)
    ? json.errors.map((e) => String(e.message || e).slice(0, 240))
    : [];
  return { httpStatus: res.status, data: json.data || null, errors, raw: json };
}

const READ_QUERY = `#graphql
query Phase13j5CheckoutGuardRead {
  currentAppInstallation {
    id
    accessScopes { handle }
    checkoutGuard: metafield(namespace: "$app:approvefy", key: "checkout_guard") {
      id
      type
      updatedAt
      compareDigest
      jsonValue
    }
  }
  shop {
    id
    myshopifyDomain
    plan { displayName partnerDevelopment shopifyPlus }
    checkoutGuard: metafield(namespace: "approvefy", key: "checkout_guard") {
      id
      type
      updatedAt
      compareDigest
      jsonValue
    }
  }
  shopDefs: metafieldDefinitions(first: 25, ownerType: SHOP, namespace: "approvefy") {
    nodes { namespace key type { name } access { storefront } }
  }
  validations(first: 10) {
    nodes {
      id
      title
      enabled
      blockOnFailure
      shopifyFunction { id title apiType apiVersion }
      metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
        id
        type
        compareDigest
        jsonValue
      }
    }
  }
}`;

function summarizeValidation(nodes) {
  return (nodes || []).map((n) => {
    const v = n.metafield?.jsonValue;
    return {
      idPresent: Boolean(n.id),
      title: n.title || null,
      enabled: n.enabled === true,
      blockOnFailure: n.blockOnFailure === true,
      functionTitle: n.shopifyFunction?.title || null,
      functionApiType: n.shopifyFunction?.apiType || null,
      functionApiVersion: n.shopifyFunction?.apiVersion || null,
      config: v && typeof v === "object"
        ? {
            mode: v.mode ?? null,
            enabled: v.enabled === true,
            configRevision: v.configRevision ?? null,
            requireAuthentication: v.requireAuthentication === true,
            requireCompanyApproval: v.requireCompanyApproval === true,
            approvedTagCount: Array.isArray(v.approvedTags) ? v.approvedTags.length : null,
            topLevelKeyCount: Object.keys(v).length,
            // deliberately omit message bodies
          }
        : null,
    };
  });
}

function summarizeGuardSide(guard) {
  const flags = flagSummary(guard?.jsonValue);
  return {
    present: Boolean(guard?.id),
    type: guard?.type || null,
    hasCompareDigest: Boolean(guard?.compareDigest),
    updatedAtPresent: Boolean(guard?.updatedAt),
    flags,
    contentHash: flags && guard?.jsonValue ? publicContentHash(guard.jsonValue) : null,
  };
}

async function main() {
  const report = {
    phase: "13J.5",
    authorized: "Option B one-shot checkout_guard metafieldsSet",
    shop: ALLOWED_SHOP,
    appClientIdExpected: ALLOWED_CLIENT_ID,
    stopped: false,
  };

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  try {
    const session = await prisma.session.findFirst({
      where: { shop: ALLOWED_SHOP, isOnline: false },
      select: { shop: true, accessToken: true, scope: true, expires: true },
    });
    if (!session?.accessToken || session.shop !== ALLOWED_SHOP) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "missing_or_wrong_offline_session";
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }

    const settings = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
      select: { customerApprovalSettings: true, updatedAt: true, b2bAccessSettings: true },
    });
    if (!settings) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "missing_app_settings";
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }

    const cas = settings.customerApprovalSettings;
    report.environment = {
      stagingDb: "approvefy_v2_staging@127.0.0.1:55433",
      localStorageExpected: true,
      sessionShop: session.shop,
      sessionExpiresPresent: Boolean(session.expires),
      localSettingsUpdatedAt: settings.updatedAt?.toISOString() || null,
    };

    const pre = await gql(session.shop, session.accessToken, READ_QUERY);
    report.preflight = {
      httpStatus: pre.httpStatus,
      errors: pre.errors,
      shopDomain: pre.data?.shop?.myshopifyDomain || null,
      plan: pre.data?.shop?.plan
        ? {
            displayName: pre.data.shop.plan.displayName || null,
            partnerDevelopment: pre.data.shop.plan.partnerDevelopment === true,
            shopifyPlus: pre.data.shop.plan.shopifyPlus === true,
          }
        : null,
      appInstallationIdPresent: Boolean(pre.data?.currentAppInstallation?.id),
      shopIdPresent: Boolean(pre.data?.shop?.id),
      appOwned: summarizeGuardSide(pre.data?.currentAppInstallation?.checkoutGuard),
      merchantOwned: summarizeGuardSide(pre.data?.shop?.checkoutGuard),
      validations: summarizeValidation(pre.data?.validations?.nodes),
      definitionCheckoutGuardPresent: (pre.data?.shopDefs?.nodes || []).some(
        (n) => n.namespace === "approvefy" && n.key === "checkout_guard",
      ),
    };

    if (pre.httpStatus !== 200 || pre.errors.length > 0 || !pre.data?.shop?.id) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "admin_graphql_preflight_failed";
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }
    if (pre.data.shop.myshopifyDomain && pre.data.shop.myshopifyDomain !== ALLOWED_SHOP) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "shop_domain_mismatch";
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }

    const preVal = report.preflight.validations.find(
      (v) => v.title === "Approvefy Checkout Protection",
    );
    if (!preVal || preVal.config?.mode !== "legacy_tag" || preVal.config?.configRevision !== 8) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "unexpected_validation_baseline";
      report.expected = { mode: "legacy_tag", revision: 8 };
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }
    if (preVal.blockOnFailure !== false || preVal.enabled !== true) {
      report.ok = false;
      report.stopped = true;
      report.stopReason = "unexpected_validation_policy_flags";
      console.log(JSON.stringify(report, null, 2));
      process.exit(3);
    }

    const {
      syncCheckoutGuardMetafield,
      checkoutGuardPayloadFromSettings,
      CHECKOUT_GUARD_NAMESPACE,
      CHECKOUT_GUARD_SHOP_NAMESPACE,
      CHECKOUT_GUARD_KEY,
    } = await loadTsModule("app/lib/checkout-guard-metafield.server.ts", {
      keepServerModules: ["customer-approval-settings.server"],
    });

    const expectedPayload = checkoutGuardPayloadFromSettings(cas);
    const expectedFlags = flagSummary(expectedPayload);
    const expectedHash = publicContentHash(expectedPayload);
    report.expectedContract = {
      appNamespace: CHECKOUT_GUARD_NAMESPACE,
      shopNamespace: CHECKOUT_GUARD_SHOP_NAMESPACE,
      key: CHECKOUT_GUARD_KEY,
      expectedFlags,
      expectedContentHash: expectedHash,
      // no private fields in schema; confirm keys are storefront-safe
      publicKeysOnly: Object.keys(expectedPayload).every((k) =>
        /^(redirect|block|guest|logged|approved|show|checkout)/i.test(k),
      ),
    };

    const preApp = report.preflight.appOwned;
    const preShop = report.preflight.merchantOwned;
    if (preApp.present || preShop.present) {
      const appOk = !preApp.present || flagsEqual(preApp.flags, expectedFlags);
      const shopOk = !preShop.present || flagsEqual(preShop.flags, expectedFlags);
      if (!appOk || !shopOk) {
        report.ok = false;
        report.stopped = true;
        report.stopReason = "concurrent_divergent_metafield_detected";
        report.note =
          "Existing checkout_guard values diverge from local authoritative CAS; refusing overwrite.";
        console.log(JSON.stringify(report, null, 2));
        process.exit(4);
      }
      if (preApp.present && preShop.present && appOk && shopOk) {
        report.ok = true;
        report.skippedWrite = true;
        report.skipReason = "both_destinations_already_match_authoritative_policy";
        report.postflight = report.preflight;
        report.policyPreservation = {
          validationMode: preVal.config.mode,
          validationRevision: preVal.config.configRevision,
          blockOnFailure: preVal.blockOnFailure,
          enabled: preVal.enabled,
          validationCount: report.preflight.validations.length,
        };
        console.log(JSON.stringify(report, null, 2));
        return;
      }
    }

    // Admin client compatible with syncCheckoutGuardMetafield (Response.json()).
    const admin = {
      graphql: async (query, options) => {
        const res = await fetch(`https://${session.shop}/admin/api/2026-10/graphql.json`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": session.accessToken,
          },
          body: JSON.stringify({
            query,
            variables: options?.variables,
          }),
        });
        return res;
      },
    };

    const syncResult = await syncCheckoutGuardMetafield(admin, cas, {
      shop: ALLOWED_SHOP,
      source: "phase13j5_authorized_option_b",
      correlationId: `cg_13j5_${Date.now().toString(36)}`,
    });

    report.syncResult = {
      ok: syncResult.ok === true,
      status: syncResult.status,
      correlationId: syncResult.correlationId,
      ownersAttempted: syncResult.ownersAttempted,
      appOwnerWritten: syncResult.appOwnerWritten === true,
      shopOwnerWritten: syncResult.shopOwnerWritten === true,
      graphqlErrorCount: syncResult.graphqlErrorCount,
      userErrorCount: syncResult.userErrorCount,
      detail: syncResult.detail || null,
    };

    const post = await gql(session.shop, session.accessToken, READ_QUERY);
    const postApp = summarizeGuardSide(post.data?.currentAppInstallation?.checkoutGuard);
    const postShop = summarizeGuardSide(post.data?.shop?.checkoutGuard);
    const postValidations = summarizeValidation(post.data?.validations?.nodes);
    const postVal = postValidations.find((v) => v.title === "Approvefy Checkout Protection");

    report.postflight = {
      httpStatus: post.httpStatus,
      errors: post.errors,
      appOwned: postApp,
      merchantOwned: postShop,
      validations: postValidations,
      validationCount: postValidations.length,
    };

    report.policyPreservation = {
      validationModeUnchanged: postVal?.config?.mode === "legacy_tag",
      validationRevisionUnchanged: postVal?.config?.configRevision === 8,
      blockOnFailureUnchanged: postVal?.blockOnFailure === false,
      enabledUnchanged: postVal?.enabled === true,
      noDuplicateValidations: postValidations.length === 1,
      localSettingsUpdatedAtUnchanged:
        settings.updatedAt?.toISOString() === report.environment.localSettingsUpdatedAt,
    };

    const appMatch =
      postApp.present &&
      flagsEqual(postApp.flags, expectedFlags) &&
      postApp.contentHash === expectedHash;
    const shopMatch =
      postShop.present &&
      flagsEqual(postShop.flags, expectedFlags) &&
      postShop.contentHash === expectedHash;

    report.readBack = {
      appOwnedOk: appMatch,
      merchantOwnedOk: shopMatch,
      bothOk: appMatch && shopMatch,
      contentHashMatch: postApp.contentHash === expectedHash && postShop.contentHash === expectedHash,
    };

    // Success requires BOTH destinations + sync ok + policy preserved.
    report.ok =
      syncResult.ok === true &&
      appMatch &&
      shopMatch &&
      report.policyPreservation.validationModeUnchanged &&
      report.policyPreservation.validationRevisionUnchanged &&
      report.policyPreservation.blockOnFailureUnchanged &&
      report.policyPreservation.enabledUnchanged &&
      report.policyPreservation.noDuplicateValidations;

    if (!report.ok) {
      report.partial =
        (postApp.present || postShop.present) && !(appMatch && shopMatch);
    }

    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 5);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  const msg = String(e && e.message ? e.message : e)
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted-token]")
    .slice(0, 400);
  console.error(JSON.stringify({ ok: false, fatal: msg }));
  process.exit(1);
});
