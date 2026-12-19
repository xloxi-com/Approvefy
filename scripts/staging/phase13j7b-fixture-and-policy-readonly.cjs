/**
 * Phase 13J.7B — Read-only fixture + checkout policy verification.
 * No customer creates/updates/deletes. Named allowlisted operations only.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");
const {
  adminGraphql,
  ALLOWED_SHOP,
  EXPECTED_CLIENT,
} = require("./lib/offline-admin-graphql.cjs");
const crypto = require("node:crypto");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

const EXPECTED = [
  {
    id: "T2",
    suffix: "10189888454703",
    lastName: "T2Pending",
    mustHave: ["approvefy-qa:pending"],
    mustNotHave: ["status:approved"],
  },
  {
    id: "T3",
    suffix: "10189890551855",
    lastName: "T3Rejected",
    mustHave: ["approvefy-qa:rejected"],
    mustNotHave: ["status:approved"],
  },
  {
    id: "T4",
    suffix: "10189890584623",
    lastName: "T4Approved",
    mustHave: ["status:approved", "approvefy-qa:approved"],
    mustNotHave: [],
  },
];

function hashGuardValue(value) {
  if (typeof value !== "string" || !value) return null;
  return crypto.createHash("sha256").update(value, "utf8").digest("hex").slice(0, 16);
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const report = {
    phase: "13J.7B",
    shop: ALLOWED_SHOP,
    expectedClientPrefix: EXPECTED_CLIENT.slice(0, 8),
    auth: null,
    fixtures: [],
    duplicates: [],
    guards: null,
    validations: null,
    flowOutbox: null,
    localPolicy: null,
  };

  try {
    const identity = await adminGraphql({
      preferProxy: true,
      operation: "shopIdentity",
    });
    report.auth = {
      ok: identity.ok,
      httpStatus: identity.httpStatus,
      path: identity.path,
      shop: identity.graphql?.data?.shop?.myshopifyDomain || null,
      name: identity.graphql?.data?.shop?.name || null,
      expiresIso: identity.expiresIso,
    };
    if (!identity.ok || identity.graphql?.data?.shop?.myshopifyDomain !== ALLOWED_SHOP) {
      throw new Error("Shop identity verification failed");
    }

    for (const fixture of EXPECTED) {
      const gid = `gid://shopify/Customer/${fixture.suffix}`;
      const byId = await adminGraphql({
        preferProxy: true,
        operation: "customerById",
        variables: { id: gid },
      });
      const customer = byId.graphql?.data?.customer || null;
      const tags = customer?.tags || [];
      const missing = fixture.mustHave.filter((t) => !tags.includes(t));
      const banned = fixture.mustNotHave.filter((t) => tags.includes(t));

      const search = await adminGraphql({
        preferProxy: true,
        operation: "customersSearch",
        variables: { q: fixture.lastName },
      });
      const matches = (search.graphql?.data?.customers?.nodes || []).filter(
        (n) =>
          String(n.lastName || "") === fixture.lastName &&
          String(n.firstName || "") === "ApprovefyQA",
      );
      if (matches.length > 1) {
        report.duplicates.push({
          id: fixture.id,
          count: matches.length,
          suffixes: matches.map((m) => String(m.id).split("/").pop()),
        });
      }

      report.fixtures.push({
        id: fixture.id,
        expectedSuffix: fixture.suffix,
        found: Boolean(customer),
        lastName: customer?.lastName || null,
        firstName: customer?.firstName || null,
        tags,
        missingRequiredTags: missing,
        bannedTagsPresent: banned,
        searchMatchCount: matches.length,
        ok:
          Boolean(customer) &&
          missing.length === 0 &&
          banned.length === 0 &&
          matches.length === 1,
      });
    }

    const guards = await adminGraphql({
      preferProxy: true,
      operation: "checkoutGuards",
    });
    const appValue = guards.graphql?.data?.currentAppInstallation?.appGuard?.value || null;
    const merchantValue = guards.graphql?.data?.shop?.merchantGuard?.value || null;
    report.guards = {
      ok: guards.ok,
      appGuardPresent: Boolean(guards.graphql?.data?.currentAppInstallation?.appGuard?.id),
      merchantGuardPresent: Boolean(guards.graphql?.data?.shop?.merchantGuard?.id),
      appHash: hashGuardValue(appValue),
      merchantHash: hashGuardValue(merchantValue),
      hashesMatch:
        Boolean(appValue) && Boolean(merchantValue) && appValue === merchantValue,
    };

    const validations = await adminGraphql({
      preferProxy: true,
      operation: "validationsSnapshot",
    });
    const nodes = validations.graphql?.data?.validations?.nodes || [];
    report.validations = {
      ok: validations.ok,
      count: nodes.length,
      nodes: nodes.map((n) => ({
        idSuffix: String(n.id || "").split("/").pop(),
        title: n.title,
        enabled: n.enabled,
        blockOnFailure: n.blockOnFailure,
      })),
    };

    const cfg = await adminGraphql({
      preferProxy: true,
      operation: "validationConfigMetafield",
    });
    const validationNodes = cfg.graphql?.data?.validations?.nodes || [];
    const primary =
      validationNodes.find((n) => String(n.title || "").includes("Approvefy")) ||
      validationNodes[0] ||
      null;
    let parsedCfg = null;
    const rawCfg = primary?.metafield?.value || null;
    if (typeof rawCfg === "string" && rawCfg.trim()) {
      try {
        parsedCfg = JSON.parse(rawCfg);
      } catch {
        parsedCfg = { parseError: true };
      }
    }
    report.validationConfig = {
      ok: cfg.ok,
      present: Boolean(primary?.metafield?.id),
      validationIdSuffix: primary ? String(primary.id || "").split("/").pop() : null,
      functionIdSuffix: primary?.shopifyFunction?.id
        ? String(primary.shopifyFunction.id).split("/").pop()
        : null,
      functionTitle: primary?.shopifyFunction?.title || null,
      validationEnabled: primary?.enabled === true,
      validationBlockOnFailure: primary?.blockOnFailure === true,
      mode: parsedCfg && typeof parsedCfg === "object" ? parsedCfg.mode || null : null,
      enabled: parsedCfg && typeof parsedCfg === "object" ? parsedCfg.enabled === true : null,
      requireAuthentication:
        parsedCfg && typeof parsedCfg === "object"
          ? parsedCfg.requireAuthentication === true
          : null,
      configRevision:
        parsedCfg && typeof parsedCfg === "object"
          ? parsedCfg.configRevision ?? parsedCfg.revision ?? null
          : null,
      blockOnFailure:
        parsedCfg && typeof parsedCfg === "object" ? parsedCfg.blockOnFailure === true : null,
      approvedTagCount:
        parsedCfg && typeof parsedCfg === "object" && Array.isArray(parsedCfg.approvedTags)
          ? parsedCfg.approvedTags.length
          : null,
    };

    const settings = await prisma.appSettings.findUnique({
      where: { shop: ALLOWED_SHOP },
      select: {
        customerApprovalSettings: true,
        b2bAccessSettings: true,
        updatedAt: true,
      },
    });
    const cas =
      settings?.customerApprovalSettings &&
      typeof settings.customerApprovalSettings === "object"
        ? settings.customerApprovalSettings
        : {};
    const b2b =
      settings?.b2bAccessSettings && typeof settings.b2bAccessSettings === "object"
        ? settings.b2bAccessSettings
        : {};
    const remote = b2b.checkoutValidationRemote || {};
    report.localPolicy = {
      updatedAt: settings?.updatedAt?.toISOString() || null,
      approvedTag: cas.approvedTag || null,
      experienceMode: cas.checkoutExperienceMode || null,
      redirectGuests: cas.redirectGuestsFromCheckout === true,
      blockUnapproved: cas.blockLoggedInWithoutApprovedTag === true,
      localProtectionMode: cas.checkoutProtectionMode || b2b.checkoutProtectionMode || null,
      localConfigRevision: b2b.checkoutConfigRevision ?? null,
      remoteMode: remote.remoteMode || null,
      remoteConfigRevision: remote.remoteConfigRevision ?? null,
      remoteBlockOnFailure: remote.remoteBlockOnFailure === true,
      remoteEnabled: remote.remoteEnabled === true,
    };

    report.flowOutbox = await prisma.flowOutbox.count();
    report.allFixturesOk = report.fixtures.every((f) => f.ok) && report.duplicates.length === 0;

    console.log(JSON.stringify(report, null, 2));
    if (!report.allFixturesOk || !report.guards?.hashesMatch) {
      process.exitCode = 2;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 800));
  process.exit(1);
});
