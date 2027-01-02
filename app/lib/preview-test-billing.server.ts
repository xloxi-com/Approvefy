import { createHmac, timingSafeEqual } from "node:crypto";

import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";

import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { SHOPIFY_TRIAL_DAYS } from "./billing-lifecycle";
import {
  acquireBillingCreateLock,
  releaseBillingCreateLock,
} from "./billing-create-lock.server";
import { invalidateCache, shopKey } from "./cache.server";
import {
  APP_EMBED_ENTRY_PATH,
  APP_PRICING_PATH,
  mergeEmbedParamsForServerPath,
} from "./shopify-embed-navigation";
import type { PricingTierId } from "./pricing-tiers";
import {
  evaluateIsolatedLocalPreviewBillingEligibility,
  evaluatePreviewMutationEligibility,
  evaluatePreviewRuntimeEligibility,
  isPreviewTestPlan,
  parseDeveloperAllowlist,
  readPreviewRuntimeFromEnv,
  simulatedPlanFromState,
  type PreviewTestBillingState,
  type PreviewTestBillingStatus,
} from "./preview-test-billing.shared";

const PREVIEW_TEST_INTENTS = new Set([
  "preview_test_activate",
  "preview_test_reset",
  "preview_test_expire",
  "preview_test_cancel",
]);

let tableReady = false;

function previewBuildEnabled(): boolean {
  return process.env.APPROVEFY_PREVIEW_BUILD === "1";
}

function runtimeIdentity(shop: string) {
  return readPreviewRuntimeFromEnv(shop, process.env, previewBuildEnabled());
}

function isolatedLocalPreviewIdentity(shop: string) {
  return {
    devEnv: process.env.APPROVEFY_DEV_ENV || "",
    previewTestBillingFlag: process.env.APPROVEFY_PREVIEW_TEST_BILLING || "",
    shopifyApiKey: process.env.SHOPIFY_API_KEY || "",
    shop,
    databaseUrl: process.env.DATABASE_URL || process.env.DIRECT_URL || "",
  };
}

function previewBillingRuntimeOk(shop: string): boolean {
  if (evaluatePreviewRuntimeEligibility(runtimeIdentity(shop)).ok) return true;
  return evaluateIsolatedLocalPreviewBillingEligibility(isolatedLocalPreviewIdentity(shop)).ok;
}

async function previewMutationAllowed(shop: string, developerUserId: string | null): Promise<boolean> {
  const allowedDeveloperIds = await resolveAllowedDeveloperIds(shop, developerUserId);
  if (
    evaluatePreviewMutationEligibility({
      ...runtimeIdentity(shop),
      developerUserId,
      allowedDeveloperIds,
    }).ok
  ) {
    return true;
  }
  if (!evaluateIsolatedLocalPreviewBillingEligibility(isolatedLocalPreviewIdentity(shop)).ok) {
    return false;
  }
  const id = String(developerUserId || "").trim();
  return Boolean(id) && allowedDeveloperIds.includes(id);
}

export function isPreviewTestBillingIntent(intent: unknown): boolean {
  return typeof intent === "string" && PREVIEW_TEST_INTENTS.has(intent);
}

function base64UrlToBuffer(value: string): Buffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

function readRawSessionToken(request: Request): string | null {
  const header = request.headers.get("authorization") || request.headers.get("Authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function developerIdFromAuthenticatedAdmin(auth: {
  session?: unknown;
  sessionToken?: { sub?: unknown } | null;
}): string | null {
  const fromToken = String(auth.sessionToken?.sub || "").trim();
  if (fromToken) return fromToken;
  const session = auth.session as { userId?: bigint | number | string | null } | undefined;
  if (session?.userId != null && String(session.userId).trim()) {
    return String(session.userId).trim();
  }
  return null;
}

/** Verify the Shopify session token after authenticate.admin; never trust an unsigned header. */
export function readVerifiedShopifyUserId(request: Request, shop: string): string | null {
  const token = readRawSessionToken(request);
  const secret = process.env.SHOPIFY_API_SECRET?.trim() || "";
  const apiKey = process.env.SHOPIFY_API_KEY?.trim() || "";
  if (!token || !secret || !apiKey) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) return null;

  const expected = createHmac("sha256", secret)
    .update(`${headerPart}.${payloadPart}`)
    .digest();
  const actual = base64UrlToBuffer(signaturePart);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlToBuffer(payloadPart).toString("utf8")) as {
      aud?: unknown;
      dest?: unknown;
      exp?: unknown;
      nbf?: unknown;
      sub?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    if (typeof payload.nbf === "number" && payload.nbf > now + 5) return null;
    if (String(payload.aud || "") !== apiKey) return null;
    const dest = String(payload.dest || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/$/, "");
    if (dest !== shop.trim().toLowerCase()) return null;
    const sub = String(payload.sub || "").trim();
    return sub || null;
  } catch {
    return null;
  }
}

async function ensurePreviewTestBillingTable(): Promise<void> {
  if (tableReady) return;
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "PreviewTestBillingState" (
      "shop" TEXT PRIMARY KEY,
      "plan" TEXT,
      "status" TEXT NOT NULL,
      "trialEndsAt" TIMESTAMPTZ,
      "activatedBy" TEXT NOT NULL,
      "version" INTEGER NOT NULL DEFAULT 1,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS "PreviewTestDeveloperIdentity" (
      "shop" TEXT PRIMARY KEY,
      "developerUserId" TEXT NOT NULL,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  tableReady = true;
}

async function resolveAllowedDeveloperIds(shop: string, developerUserId: string | null): Promise<string[]> {
  const configured = parseDeveloperAllowlist(process.env.APPROVEFY_PREVIEW_DEVELOPER_IDS);
  if (configured.length > 0) return configured;
  if (!developerUserId) return [];
  await ensurePreviewTestBillingTable();
  const rows = await prisma.$queryRaw<Array<{ developerUserId: string }>>`
    SELECT "developerUserId"
    FROM "PreviewTestDeveloperIdentity"
    WHERE "shop" = ${shop}
    LIMIT 1
  `;
  if (rows[0]?.developerUserId) return [rows[0].developerUserId];
  await prisma.$executeRaw`
    INSERT INTO "PreviewTestDeveloperIdentity" ("shop", "developerUserId", "updatedAt")
    VALUES (${shop}, ${developerUserId}, NOW())
    ON CONFLICT ("shop") DO NOTHING
  `;
  const pinned = await prisma.$queryRaw<Array<{ developerUserId: string }>>`
    SELECT "developerUserId"
    FROM "PreviewTestDeveloperIdentity"
    WHERE "shop" = ${shop}
    LIMIT 1
  `;
  return pinned[0]?.developerUserId ? [pinned[0].developerUserId] : [];
}

function mapRow(row: {
  shop: string;
  plan: string | null;
  status: string;
  trialEndsAt: Date | string | null;
  activatedBy: string;
  version: number;
}): PreviewTestBillingState {
  const status: PreviewTestBillingStatus =
    row.status === "expired" || row.status === "cancelled" ? row.status : "active";
  return {
    shop: row.shop,
    plan: isPreviewTestPlan(row.plan) ? row.plan : null,
    status,
    trialEndsAt:
      row.trialEndsAt instanceof Date
        ? row.trialEndsAt.toISOString()
        : row.trialEndsAt
          ? String(row.trialEndsAt)
          : null,
    activatedBy: row.activatedBy,
    version: Number(row.version) || 1,
  };
}

async function readState(shop: string): Promise<PreviewTestBillingState | null> {
  await ensurePreviewTestBillingTable();
  const rows = await prisma.$queryRaw<
    Array<{
      shop: string;
      plan: string | null;
      status: string;
      trialEndsAt: Date | string | null;
      activatedBy: string;
      version: number;
    }>
  >`
    SELECT "shop", "plan", "status", "trialEndsAt", "activatedBy", "version"
    FROM "PreviewTestBillingState"
    WHERE "shop" = ${shop}
    LIMIT 1
  `;
  return rows[0] ? mapRow(rows[0]) : null;
}

async function writeState(state: PreviewTestBillingState): Promise<void> {
  await ensurePreviewTestBillingTable();
  await prisma.$executeRaw`
    INSERT INTO "PreviewTestBillingState"
      ("shop", "plan", "status", "trialEndsAt", "activatedBy", "version", "updatedAt")
    VALUES (
      ${state.shop},
      ${state.plan},
      ${state.status},
      ${state.trialEndsAt ? new Date(state.trialEndsAt) : null},
      ${state.activatedBy},
      ${state.version},
      NOW()
    )
    ON CONFLICT ("shop") DO UPDATE SET
      "plan" = EXCLUDED."plan",
      "status" = EXCLUDED."status",
      "trialEndsAt" = EXCLUDED."trialEndsAt",
      "activatedBy" = EXCLUDED."activatedBy",
      "version" = "PreviewTestBillingState"."version" + 1,
      "updatedAt" = NOW()
  `;
}

async function clearSimulatedEntitlement(shop: string): Promise<void> {
  invalidateCache(shopKey(shop, "billingStatus"));
  invalidateCache(shopKey(shop, "billingSnapshot"));
  invalidateCache(shopKey(shop, "merchantPlan"));
  invalidateCache(shopKey(shop, "appSettings"));
}

export function isPreviewTestBillingRuntimeForShop(shop: string): boolean {
  return previewBillingRuntimeOk(shop.trim().toLowerCase());
}

export async function resolvePreviewSimulatedPlanForShop(
  shop: string,
): Promise<PricingTierId | null> {
  const shopKey = shop.trim().toLowerCase();
  if (!previewBillingRuntimeOk(shopKey)) return null;
  try {
    const state = await readState(shopKey);
    const plan = simulatedPlanFromState(state);
    if (!plan && state?.status === "active" && state.trialEndsAt) {
      await writeState({
        ...state,
        plan: null,
        status: "expired",
        version: state.version + 1,
      });
    }
    return plan;
  } catch {
    return null;
  }
}

export async function readPreviewTestModeForAdmin(input: {
  request: Request;
  shop: string;
  developerUserId?: string | null;
}): Promise<{
  enabled: boolean;
  activePlan: PricingTierId | null;
  status: PreviewTestBillingStatus | null;
}> {
  const shop = input.shop.trim().toLowerCase();
  const developerUserId =
    String(input.developerUserId || "").trim() || readVerifiedShopifyUserId(input.request, shop);
  if (!(await previewMutationAllowed(shop, developerUserId))) {
    return { enabled: false, activePlan: null, status: null };
  }
  const state = await readState(shop).catch(() => null);
  return {
    enabled: true,
    activePlan: simulatedPlanFromState(state),
    status: state?.status ?? null,
  };
}

function jsonError(error: string, status: number): Response {
  return Response.json({ ok: false as const, error }, { status });
}

export async function previewTestBillingAction({
  request,
}: ActionFunctionArgs): Promise<Response> {
  if (request.method.toUpperCase() !== "POST") {
    return jsonError("Method not allowed", 405);
  }

  const auth = await authenticate.admin(request);
  const shop = auth.session.shop?.trim().toLowerCase() || "";
  const formData = await request.formData();
  const intent = formData.get("intent");
  if (!isPreviewTestBillingIntent(intent)) {
    return jsonError("Invalid preview test action.", 400);
  }

  const developerUserId =
    developerIdFromAuthenticatedAdmin(auth) || readVerifiedShopifyUserId(request, shop);
  if (!(await previewMutationAllowed(shop, developerUserId))) {
    return jsonError("Preview test billing is not available.", 403);
  }

  const lock = await acquireBillingCreateLock(shop);
  if (!lock.ok) {
    return jsonError(lock.error, 429);
  }

  try {
    const current = await readState(shop);
    const nextVersion = (current?.version || 0) + 1;
    const url = new URL(request.url);

    if (intent === "preview_test_activate") {
      const planRaw = formData.get("plan");
      if (!isPreviewTestPlan(planRaw)) {
        return jsonError("Invalid plan selected.", 400);
      }
      const trialEndsAt = new Date(
        Date.now() + SHOPIFY_TRIAL_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString();
      await writeState({
        shop,
        plan: planRaw,
        status: "active",
        trialEndsAt,
        activatedBy: developerUserId || "",
        version: nextVersion,
      });
      await clearSimulatedEntitlement(shop);
      throw redirect(mergeEmbedParamsForServerPath(APP_EMBED_ENTRY_PATH, url.searchParams));
    }

    const status: PreviewTestBillingStatus =
      intent === "preview_test_expire"
        ? "expired"
        : intent === "preview_test_cancel"
          ? "cancelled"
          : "cancelled";
    if (intent === "preview_test_reset") {
      await ensurePreviewTestBillingTable();
      await prisma.$executeRaw`
        DELETE FROM "PreviewTestBillingState" WHERE "shop" = ${shop}
      `;
    } else {
      await writeState({
        shop,
        plan: null,
        status,
        trialEndsAt: current?.trialEndsAt ?? null,
        activatedBy: developerUserId || current?.activatedBy || "",
        version: nextVersion,
      });
    }
    await clearSimulatedEntitlement(shop);
    throw redirect(mergeEmbedParamsForServerPath(APP_PRICING_PATH, url.searchParams));
  } finally {
    await releaseBillingCreateLock(shop);
  }
}
