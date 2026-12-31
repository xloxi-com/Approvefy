/**
 * Phase 2 — Atomic registration persistence, duplicate re-verification, upload-intent claiming,
 * and Basic-plan monthly quota enforcement.
 *
 * Concurrency & safety invariants:
 * - Uses PostgreSQL transaction-scoped two-key advisory lock:
 *     `SELECT pg_advisory_xact_lock(hashtext('afy-reg-persist:v1'), hashtext(<normalizedShop>))`
 *   which automatically releases on COMMIT/ROLLBACK (100% Hyperdrive transaction-pool compatible)
 *   and isolates locks strictly per shop without colliding with single-key `FormConfig` locks.
 * - Executes ZERO external network I/O (no Shopify GraphQL, no Supabase Storage HTTP, no SMTP)
 *   inside the database transaction.
 * - Atomically prevents Basic-plan stores from exceeding `BASIC_MONTHLY_REGISTRATION_LIMIT` (30/UTC month)
 *   under arbitrary concurrent submission bursts.
 * - Atomically prevents concurrent duplicate guest email/phone submissions from inserting duplicate rows
 *   or consuming extra Basic-plan quota slots.
 * - Atomically claims verified `RegistrationUploadIntent` rows inside the same transaction so a claim
 *   conflict rolls back the `Registration` insert cleanly without leaking quota.
 */

import type { Prisma, Registration } from "@prisma/client";
import prisma from "../db.server";
import type { MerchantPlanId } from "./merchant-plan";
import {
  BASIC_MONTHLY_REGISTRATION_LIMIT,
  getUtcMonthRange,
  planHasUnlimitedRegistrations,
} from "./plan-limits";
import { claimVerifiedIntentsInTx, type ClaimableIntent } from "./upload-intent.server";
import {
  insertSubmittedFlowOutboxInTx,
  resolveFlowFormContext,
  scheduleFlowOutboxDrainBestEffort,
} from "./shopify-flow-outbox.server";
import { sanitizeErrorForLog } from "./security.server";
import { shopifyCustomerIdsMatch } from "./b2b-persistence.server";

export const REGISTRATION_PERSIST_LOCK_NAMESPACE = "afy-reg-persist:v1";

type DbClient = typeof prisma;
type TxClient = Prisma.TransactionClient;

export class RegistrationUploadClaimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistrationUploadClaimError";
  }
}

export type DuplicateEmailErrorCode =
  | "email_already_pending_registration"
  | "email_registration_rejected"
  | "email_already_registered";

export type PersistNewRegistrationResult =
  | {
      ok: true;
      registration: Registration;
      intentsClaimed: boolean;
      flowQueued: boolean;
    }
  | {
      ok: false;
      reason: "quota_exceeded";
      usedThisMonth: number;
      monthlyLimit: number;
    }
  | {
      ok: false;
      reason: "duplicate_email";
      errorCode: DuplicateEmailErrorCode;
    }
  | {
      ok: false;
      reason: "duplicate_phone";
      errorCode: "phone_already_registered";
    }
  | {
      ok: false;
      reason: "upload_claim_failed";
      error: string;
    }
  | {
      ok: false;
      reason: "persistence_failed";
      error: string;
    };

export interface PersistNewRegistrationInput {
  shop: string;
  merchantPlan: MerchantPlanId;
  hasUserEmail: boolean;
  userEmail?: string;
  ownerForWrite?: string | null;
  data: {
    customerId?: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string;
    company?: string;
    passwordHash?: string;
    customData?: Record<string, string>;
    note?: string;
  };
  flowEmitMode?: "schedule" | "queue-only" | "none";
  formContext?: {
    formId?: string | null;
    formName?: string | null;
    formType?: string | null;
  };
  claimUploadIntents?: {
    attemptId: string;
    intents: ClaimableIntent[];
  };
  /** Optional clock override for deterministic UTC month boundary tests. */
  now?: Date;
  /** Optional DB client override for isolated integration/unit harnesses. */
  db?: DbClient;
  /** Runs inside the transaction after insert. Throwing rolls back the whole registration. */
  afterCreateInTx?: (tx: TxClient, registrationId: string) => Promise<void>;
  /** Optional test-only hook invoked inside the transaction after Registration insert (for rollback verification). */
  afterCreateInTxForTest?: (tx: TxClient, registrationId: string) => Promise<void>;
}

export function normalizeRegistrationShopKey(shop: string): string {
  return (shop || "").trim().toLowerCase();
}

function classifyExistingGuestEmailRows(
  rows: Array<{ status: string | null }>,
): DuplicateEmailErrorCode {
  const hasApproved = rows.some((r) => String(r.status || "").toLowerCase() === "approved");
  const allPending = rows.every((r) => String(r.status || "pending").toLowerCase() === "pending");
  const hasDenied = rows.some((r) => String(r.status || "").toLowerCase() === "denied");
  if (!hasApproved && allPending) {
    return "email_already_pending_registration";
  }
  if (!hasApproved && hasDenied) {
    return "email_registration_rejected";
  }
  return "email_already_registered";
}

/**
 * Acquires the shop-scoped PostgreSQL transaction advisory lock and runs `work(tx)`.
 */
export async function withShopRegistrationPersistLock<T>(
  shop: string,
  work: (tx: TxClient) => Promise<T>,
  opts?: { db?: DbClient; timeoutMs?: number },
): Promise<T> {
  const normalizedShop = normalizeRegistrationShopKey(shop);
  if (!normalizedShop) {
    throw new Error("Shop domain is required for registration persistence lock.");
  }
  const db = opts?.db ?? prisma;
  const timeout = opts?.timeoutMs ?? 15_000;
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${REGISTRATION_PERSIST_LOCK_NAMESPACE}), hashtext(${normalizedShop}))`;
      return work(tx);
    },
    { timeout },
  );
}

/**
 * Atomically enforces duplicate invariants + Basic-plan 30/month quota + Registration creation
 * + Submitted FlowOutbox queueing + verified UploadIntent claiming in a single short DB transaction.
 */
export async function persistNewRegistrationAtomically(
  input: PersistNewRegistrationInput,
): Promise<PersistNewRegistrationResult> {
  const db = input.db ?? prisma;
  const normalizedShop = normalizeRegistrationShopKey(input.shop);
  if (!normalizedShop) {
    return { ok: false, reason: "persistence_failed", error: "Missing shop context." };
  }

  const flowMode = input.flowEmitMode ?? "schedule";
  const now = input.now ?? new Date();

  // Pre-resolve FormConfig outside the lock when Flow emission is enabled (keeps lock hold time minimal).
  let resolvedForm: { formId: string | null; formName: string | null; formType: string | null } = {
    formId: null,
    formName: null,
    formType: null,
  };
  if (flowMode !== "none") {
    try {
      resolvedForm = await resolveFlowFormContext(
        normalizedShop,
        input.data.customData,
        db,
        input.formContext,
      );
    } catch {
      resolvedForm = {
        formId: input.formContext?.formId ?? null,
        formName: input.formContext?.formName ?? null,
        formType: input.formContext?.formType ?? null,
      };
    }
  }

  const trimmedUserEmail = (input.userEmail ?? input.data.email ?? "").trim();
  const normalizedPhone = (input.data.phone ?? "").trim();

  try {
    const txOutcome = await withShopRegistrationPersistLock(
      normalizedShop,
      async (tx): Promise<PersistNewRegistrationResult> => {
        // 1. Re-verify duplicates inside the lock for guests AND authenticated submissions.
        // Existing owner reapplications are updates before this insert path, not new rows.
        if (input.hasUserEmail && trimmedUserEmail) {
          const existingByEmail = await tx.registration.findMany({
            where: {
              shop: normalizedShop,
              email: { equals: trimmedUserEmail, mode: "insensitive" },
            },
            select: { id: true, status: true },
          });
          if (existingByEmail.length > 0) {
            return {
              ok: false,
              reason: "duplicate_email",
              errorCode: classifyExistingGuestEmailRows(existingByEmail),
            };
          }
        }
        if (input.ownerForWrite) {
          const digits = input.ownerForWrite.replace(/^gid:\/\/shopify\/Customer\//, "");
          if (!/^\d{1,20}$/.test(digits)) return { ok: false, reason: "persistence_failed", error: "invalid_customer_id" };
          const existingByCustomer = await tx.registration.findMany({
            where: { shop: normalizedShop, customerId: { in: [digits, `gid://shopify/Customer/${digits}`] } },
            select: { id: true, status: true },
          });
          if (existingByCustomer.length) return { ok: false, reason: "duplicate_email", errorCode: classifyExistingGuestEmailRows(existingByCustomer) };
        }

        // 2. Re-verify phone duplicate invariant inside the shop advisory lock.
        if (normalizedPhone) {
          const phoneRows = await tx.registration.findMany({
            where: {
              shop: normalizedShop,
              phone: normalizedPhone,
            },
            select: { id: true, customerId: true },
          });
          const phoneConflict = phoneRows.some((row) => {
            const cid = row.customerId?.trim() || null;
            if (!input.ownerForWrite) return true;
            if (!cid) return false;
            return !shopifyCustomerIdsMatch(cid, input.ownerForWrite);
          });
          if (phoneConflict) {
            return {
              ok: false,
              reason: "duplicate_phone",
              errorCode: "phone_already_registered",
            };
          }
        }

        // 3. Enforce Basic-plan monthly quota atomically inside the shop advisory lock.
        if (!planHasUnlimitedRegistrations(input.merchantPlan)) {
          const { start, end } = getUtcMonthRange(now);
          const usedThisMonth = await tx.registration.count({
            where: {
              shop: normalizedShop,
              createdAt: { gte: start, lt: end },
            },
          });
          if (usedThisMonth >= BASIC_MONTHLY_REGISTRATION_LIMIT) {
            return {
              ok: false,
              reason: "quota_exceeded",
              usedThisMonth,
              monthlyLimit: BASIC_MONTHLY_REGISTRATION_LIMIT,
            };
          }
        }

        // 4. Create the Registration row.
        const created = await tx.registration.create({
          data: {
            shop: normalizedShop,
            customerId: input.data.customerId || undefined,
            email: input.data.email,
            firstName: input.data.firstName,
            lastName: input.data.lastName,
            phone: normalizedPhone || null,
            company: input.data.company || null,
            passwordHash: input.data.passwordHash || null,
            customData:
              input.data.customData === undefined
                ? undefined
                : (input.data.customData as Prisma.InputJsonValue),
            note: input.data.note || null,
            status: "pending",
            ...(input.now ? { createdAt: input.now } : {}),
          },
        });

        if (input.afterCreateInTx) {
          await input.afterCreateInTx(tx, created.id);
        }

        // 5. Queue durable FlowOutbox submitted event behind a SAVEPOINT so non-fatal Flow issues
        //    cannot abort the enclosing PostgreSQL transaction while genuine rollback errors still abort.
        let flowQueued = false;
        let finalRegistration = created;
        if (flowMode !== "none") {
          await tx.$executeRawUnsafe("SAVEPOINT afy_reg_flow_outbox");
          try {
            await insertSubmittedFlowOutboxInTx(tx, {
              shop: normalizedShop,
              registrationId: created.id,
              form: resolvedForm,
            });
            await tx.$executeRawUnsafe("RELEASE SAVEPOINT afy_reg_flow_outbox");
            flowQueued = true;
            const refreshed = await tx.registration.findFirst({
              where: { id: created.id, shop: normalizedShop },
            });
            if (refreshed) finalRegistration = refreshed;
          } catch (flowErr) {
            await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT afy_reg_flow_outbox").catch(() => {});
            await tx.$executeRawUnsafe("RELEASE SAVEPOINT afy_reg_flow_outbox").catch(() => {});
            console.warn(
              "[FlowOutbox] Submitted enqueue inside atomic persist skipped:",
              sanitizeErrorForLog(flowErr),
            );
          }
        }

        // 6. Claim verified direct-upload intents + insert RegistrationFile rows atomically.
        //    Failure throws RegistrationUploadClaimError to roll back the entire transaction (zero leaked quota).
        let intentsClaimed = false;
        const intents = input.claimUploadIntents?.intents ?? [];
        const attemptId = input.claimUploadIntents?.attemptId ?? "";
        if (intents.length > 0 && attemptId) {
          const claimed = await claimVerifiedIntentsInTx(tx, {
            shop: normalizedShop,
            registrationId: created.id,
            intentIds: intents.map((i) => i.id),
            attemptId,
          });
          if (!claimed.ok) {
            throw new RegistrationUploadClaimError(claimed.error);
          }
          const storageProvider = process.env.APPROVEFY_LOCAL_STORAGE_DIR?.trim()
            ? "local_private"
            : "supabase_private";
          for (const intent of intents) {
            await tx.registrationFile.create({
              data: {
                shop: normalizedShop,
                registrationId: created.id,
                fieldKey: intent.fieldKey,
                storageProvider,
                bucket: intent.bucket,
                objectPath: intent.objectPath,
                originalFilename: intent.originalFilename,
                mimeType: intent.verifiedMimeType,
                byteSize: intent.verifiedByteSize,
                sha256: intent.sha256,
                migrationStatus: "active",
              },
            });
          }
          intentsClaimed = true;
        }

        if (input.afterCreateInTxForTest) {
          await input.afterCreateInTxForTest(tx, created.id);
        }

        return {
          ok: true,
          registration: finalRegistration,
          intentsClaimed,
          flowQueued,
        };
      },
      { db },
    );

    // Post-commit best-effort Flow outbox drain (strictly outside DB transaction).
    if (txOutcome.ok && txOutcome.flowQueued && flowMode === "schedule") {
      scheduleFlowOutboxDrainBestEffort({ shop: normalizedShop, limit: 5 });
    }

    return txOutcome;
  } catch (err) {
    if (err instanceof RegistrationUploadClaimError) {
      return {
        ok: false,
        reason: "upload_claim_failed",
        error: err.message,
      };
    }
    console.error("[RegistrationPersist] Atomic persistence error:", sanitizeErrorForLog(err));
    return {
      ok: false,
      reason: "persistence_failed",
      error: "Failed to save registration. Please try again.",
    };
  }
}

