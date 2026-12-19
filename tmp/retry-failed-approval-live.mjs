/* eslint-disable no-console */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { loadTsModule } from "../tests/lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client");
const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging";
const REG_ID = "cmxdo8ti00009ux9o9kdddbup";
const SHOP = "test-kqnmlfaz.myshopify.com";

const admin = {
  async graphql(query, options) {
    const result = await adminGraphql({
      query,
      variables: options?.variables,
    });
    return {
      ok: true,
      status: 200,
      async json() {
        return result.graphql;
      },
      async text() {
        return JSON.stringify(result.graphql ?? {});
      },
    };
  },
};

const prisma = new PrismaClient({
  datasources: { db: { url: STAGING_URL } },
});

const before = await prisma.registration.findUnique({ where: { id: REG_ID } });
console.log("before", {
  status: before?.status,
  approvalState: before?.approvalState,
  approvalError: before?.approvalError,
  phone: before?.phone,
  companyId: before?.shopifyCompanyId,
  contactId: before?.shopifyCompanyContactId,
});

const engine = await loadTsModule("app/lib/b2b-approval-engine.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "approval-audit.server",
    "form-customer-tags.server",
    "b2b-company-settings.server",
    "company-cti.server",
    "shopify-b2b-capabilities.server",
    "b2b-checkout-grants.server",
    "checkout-validation-config",
    "form-config-labels.server",
    "company-tax-information.server",
    "customer-metafield-sync.server",
  ],
});

const result = await engine.executeVerifiedCompanyApproval(admin, {
  shop: SHOP,
  registrationId: REG_ID,
  actorType: "merchant_admin",
  sendNotification: false,
  db: prisma,
});

console.log("result", {
  ok: result.ok,
  approvalState: result.approvalState,
  status: result.status,
  errorCode: result.errorCode,
  safeError: result.safeError,
  companyGid: result.companyGid,
  locationGid: result.locationGid,
  companyContactGid: result.companyContactGid,
});

const after = await prisma.registration.findUnique({ where: { id: REG_ID } });
console.log("after", {
  status: after?.status,
  approvalState: after?.approvalState,
  approvalError: after?.approvalError,
  workflow: after?.customData?._approvefyV2Workflow,
});

await prisma.$disconnect();
process.exit(result.ok ? 0 : 1);
