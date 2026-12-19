/**
 * Phase 12 — Atomic FormConfig persistence with durable revision history.
 * Shopify snapshot publication must remain OUTSIDE these transactions.
 */

import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  FORM_CONFIG_REVISION_RETENTION,
  FORM_CONFIG_REVISION_SCHEMA_VERSION,
  assertSnapshotSize,
  buildFormConfigRevisionSnapshot,
  diffFormConfigSnapshots,
  hashFormConfigRevisionSnapshot,
  summarizeFormConfigDiff,
  type FormConfigRevisionChangeSource,
  type FormConfigRevisionSnapshot,
  type FormConfigRevisionSnapshotInput,
} from "./form-config-revision-snapshot";

export {
  FORM_CONFIG_REVISION_RETENTION,
  FORM_CONFIG_REVISION_SCHEMA_VERSION,
  buildFormConfigRevisionSnapshot,
  diffFormConfigSnapshots,
  hashFormConfigRevisionSnapshot,
  summarizeFormConfigDiff,
};
export type { FormConfigRevisionChangeSource, FormConfigRevisionSnapshot };

type Tx = Prisma.TransactionClient;
type DbClient = typeof prisma;

export type FormConfigPersistData = {
  name: string;
  formType: string;
  fields: unknown;
  isDefault?: boolean;
  enabled?: boolean;
  showProgressBar?: boolean;
  storefrontHeading?: string | null;
  storefrontDescription?: string | null;
  storefrontSubmitButtonText?: string | null;
  customerTags?: unknown;
};

export type PersistFormConfigResult =
  | {
      ok: true;
      formId: string;
      saveGeneration: number;
      version: number | null;
      revisionId: string | null;
      unchanged: boolean;
      baselineCreated: boolean;
      updatedAt: Date;
      configHash: string;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "CONFLICT" | "SNAPSHOT_TOO_LARGE" | "DB";
      error: string;
      currentSaveGeneration?: number;
      currentUpdatedAt?: string;
    };

function rowToSnapshotInput(row: {
  name: string;
  formType: string;
  fields: unknown;
  isDefault: boolean;
  enabled: boolean;
  showProgressBar: boolean;
  storefrontHeading: string | null;
  storefrontDescription: string | null;
  storefrontSubmitButtonText: string | null;
  customerTags: unknown;
}): FormConfigRevisionSnapshotInput {
  return {
    name: row.name,
    formType: row.formType,
    fields: row.fields,
    isDefault: row.isDefault,
    enabled: row.enabled,
    showProgressBar: row.showProgressBar,
    storefrontHeading: row.storefrontHeading,
    storefrontDescription: row.storefrontDescription,
    storefrontSubmitButtonText: row.storefrontSubmitButtonText,
    customerTags: row.customerTags,
  };
}

async function nextVersion(tx: Tx, shop: string, formId: string): Promise<number> {
  const agg = await tx.formConfigRevision.aggregate({
    where: { shop, formId },
    _max: { version: true },
  });
  return (agg._max.version ?? 0) + 1;
}

async function pruneOldRevisions(tx: Tx, shop: string, formId: string): Promise<number> {
  const keep = await tx.formConfigRevision.findMany({
    where: { shop, formId },
    orderBy: { version: "desc" },
    take: FORM_CONFIG_REVISION_RETENTION,
    select: { id: true },
  });
  if (keep.length < FORM_CONFIG_REVISION_RETENTION) return 0;
  const keepIds = keep.map((r) => r.id);
  const deleted = await tx.formConfigRevision.deleteMany({
    where: { shop, formId, id: { notIn: keepIds } },
  });
  return deleted.count;
}

async function insertRevision(
  tx: Tx,
  args: {
    shop: string;
    formId: string;
    version: number;
    snapshot: FormConfigRevisionSnapshot;
    configHash: string;
    changeSource: FormConfigRevisionChangeSource;
    changeSummary?: string | null;
    actorId?: string | null;
    restoredFromId?: string | null;
    restoredFromVersion?: number | null;
  },
) {
  assertSnapshotSize(args.snapshot);
  return tx.formConfigRevision.create({
    data: {
      shop: args.shop,
      formId: args.formId,
      version: args.version,
      schemaVersion: FORM_CONFIG_REVISION_SCHEMA_VERSION,
      configHash: args.configHash,
      snapshot: args.snapshot as unknown as Prisma.InputJsonValue,
      changeSummary: args.changeSummary ?? null,
      changeSource: args.changeSource,
      actorId: args.actorId ?? null,
      restoredFromId: args.restoredFromId ?? null,
      restoredFromVersion: args.restoredFromVersion ?? null,
    },
  });
}

/**
 * Create a new FormConfig + initial revision (version 1) atomically.
 */
export async function createFormConfigWithRevision(opts: {
  shop: string;
  data: FormConfigPersistData;
  changeSource: Exclude<FormConfigRevisionChangeSource, "save" | "restore">;
  changeSummary?: string;
  actorId?: string | null;
  /** Optional outer transaction (e.g. form-create lock). */
  tx?: Tx;
  /** Injectable client for isolated staging tests. */
  db?: DbClient;
}): Promise<PersistFormConfigResult> {
  const db = opts.db ?? prisma;
  const run = async (tx: Tx): Promise<PersistFormConfigResult> => {
    try {
      if (opts.data.isDefault) {
        await tx.formConfig.updateMany({
          where: { shop: opts.shop },
          data: { isDefault: false },
        });
      }

      const snapshot = buildFormConfigRevisionSnapshot(opts.data);
      const configHash = hashFormConfigRevisionSnapshot(snapshot);
      assertSnapshotSize(snapshot);

      const created = await tx.formConfig.create({
        data: {
          shop: opts.shop,
          name: snapshot.name,
          formType: snapshot.formType,
          fields: opts.data.fields as Prisma.InputJsonValue,
          isDefault: snapshot.isDefault,
          enabled: snapshot.enabled,
          showProgressBar: snapshot.showProgressBar,
          storefrontHeading: snapshot.storefrontHeading,
          storefrontDescription: snapshot.storefrontDescription,
          storefrontSubmitButtonText: snapshot.storefrontSubmitButtonText,
          customerTags: (opts.data.customerTags ?? snapshot.customerTags) as Prisma.InputJsonValue,
          saveGeneration: 1,
        },
      });

      const revision = await insertRevision(tx, {
        shop: opts.shop,
        formId: created.id,
        version: 1,
        snapshot,
        configHash,
        changeSource: opts.changeSource,
        changeSummary: opts.changeSummary ?? initialSummaryForSource(opts.changeSource),
        actorId: opts.actorId,
      });

      return {
        ok: true,
        formId: created.id,
        saveGeneration: 1,
        version: 1,
        revisionId: revision.id,
        unchanged: false,
        baselineCreated: false,
        updatedAt: created.updatedAt,
        configHash,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to create form";
      if (msg.includes("snapshot exceeds")) {
        return { ok: false, code: "SNAPSHOT_TOO_LARGE", error: msg };
      }
      console.error("[form-config-revision] create failed:", e);
      return { ok: false, code: "DB", error: "Failed to create form configuration." };
    }
  };

  if (opts.tx) return run(opts.tx);
  try {
    return await db.$transaction((tx) => run(tx));
  } catch (e) {
    console.error("[form-config-revision] create txn failed:", e);
    return { ok: false, code: "DB", error: "Failed to create form configuration." };
  }
}

function initialSummaryForSource(source: FormConfigRevisionChangeSource): string {
  switch (source) {
    case "template":
      return "Created from template";
    case "import":
      return "Created from import";
    case "clone":
      return "Created from clone";
    case "restore":
      return "Restored configuration saved";
    case "create":
      return "Initial configuration";
    default:
      return "Configuration saved";
  }
}

/**
 * Update FormConfig with CAS on saveGeneration + durable revision.
 * Lazy-initializes a baseline revision for pre-Phase-12 forms before the first change.
 */
export async function updateFormConfigWithRevision(opts: {
  shop: string;
  formId: string;
  data: FormConfigPersistData;
  /** Required for editor saves; omit for system repairs (still CAS against current). */
  expectedSaveGeneration?: number | null;
  changeSource?: Extract<FormConfigRevisionChangeSource, "save" | "restore">;
  changeSummary?: string;
  actorId?: string | null;
  restoredFromId?: string | null;
  restoredFromVersion?: number | null;
  /** When true (default for save), skip revision if configHash unchanged. */
  skipIfUnchanged?: boolean;
  clearOtherDefaults?: boolean;
  tx?: Tx;
  db?: DbClient;
}): Promise<PersistFormConfigResult> {
  const changeSource = opts.changeSource ?? "save";
  const skipIfUnchanged = opts.skipIfUnchanged !== false;
  const db = opts.db ?? prisma;

  const run = async (tx: Tx): Promise<PersistFormConfigResult> => {
    try {
      // Row lock for concurrent baseline + save safety.
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          shop: string;
          name: string;
          formType: string;
          fields: unknown;
          isDefault: boolean;
          enabled: boolean;
          showProgressBar: boolean;
          storefrontHeading: string | null;
          storefrontDescription: string | null;
          storefrontSubmitButtonText: string | null;
          customerTags: unknown;
          saveGeneration: number;
          updatedAt: Date;
        }>
      >`
        SELECT id, shop, name, "formType", fields, "isDefault", enabled, "showProgressBar",
               "storefrontHeading", "storefrontDescription", "storefrontSubmitButtonText",
               "customerTags", "saveGeneration", "updatedAt"
        FROM "FormConfig"
        WHERE id = ${opts.formId} AND shop = ${opts.shop}
        FOR UPDATE
      `;

      const existing = locked[0];
      if (!existing) {
        return { ok: false, code: "NOT_FOUND", error: "Form not found." };
      }

      if (
        opts.expectedSaveGeneration != null &&
        Number(opts.expectedSaveGeneration) !== Number(existing.saveGeneration)
      ) {
        return {
          ok: false,
          code: "CONFLICT",
          error:
            "This form was saved elsewhere. Reload the latest version, then re-apply your changes.",
          currentSaveGeneration: existing.saveGeneration,
          currentUpdatedAt: existing.updatedAt.toISOString(),
        };
      }

      const nextSnapshot = buildFormConfigRevisionSnapshot({
        ...opts.data,
        // Preserve isDefault/enabled from write data when provided.
      });
      const nextHash = hashFormConfigRevisionSnapshot(nextSnapshot);
      assertSnapshotSize(nextSnapshot);

      const revisionCount = await tx.formConfigRevision.count({
        where: { shop: opts.shop, formId: opts.formId },
      });

      let baselineCreated = false;
      let baselineVersion: number | null = null;

      if (revisionCount === 0) {
        const baselineSnapshot = buildFormConfigRevisionSnapshot(rowToSnapshotInput(existing));
        const baselineHash = hashFormConfigRevisionSnapshot(baselineSnapshot);
        // Only insert a distinct baseline when the incoming config differs.
        // If hashes match, a single revision for the current state is enough.
        if (baselineHash !== nextHash) {
          const rev = await insertRevision(tx, {
            shop: opts.shop,
            formId: opts.formId,
            version: 1,
            snapshot: baselineSnapshot,
            configHash: baselineHash,
            changeSource: "save",
            changeSummary: "Initial configuration",
            actorId: opts.actorId,
          });
          baselineCreated = true;
          baselineVersion = rev.version;
        }
      } else if (skipIfUnchanged) {
        const latest = await tx.formConfigRevision.findFirst({
          where: { shop: opts.shop, formId: opts.formId },
          orderBy: { version: "desc" },
          select: { configHash: true, version: true, id: true },
        });
        if (latest && latest.configHash === nextHash) {
          // Still allow metadata-only DB sync of non-snapshot columns if needed — but
          // when hash matches, treat as unchanged and skip write + revision.
          return {
            ok: true,
            formId: opts.formId,
            saveGeneration: existing.saveGeneration,
            version: latest.version,
            revisionId: latest.id,
            unchanged: true,
            baselineCreated: false,
            updatedAt: existing.updatedAt,
            configHash: nextHash,
          };
        }
      }

      if (opts.clearOtherDefaults || opts.data.isDefault) {
        await tx.formConfig.updateMany({
          where: { shop: opts.shop, id: { not: opts.formId } },
          data: { isDefault: false },
        });
      }

      const newGeneration = existing.saveGeneration + 1;
      const updated = await tx.formConfig.update({
        where: { id: opts.formId },
        data: {
          name: nextSnapshot.name,
          formType: nextSnapshot.formType,
          fields: opts.data.fields as Prisma.InputJsonValue,
          isDefault: nextSnapshot.isDefault,
          enabled: nextSnapshot.enabled,
          showProgressBar: nextSnapshot.showProgressBar,
          storefrontHeading: nextSnapshot.storefrontHeading,
          storefrontDescription: nextSnapshot.storefrontDescription,
          storefrontSubmitButtonText: nextSnapshot.storefrontSubmitButtonText,
          customerTags: (opts.data.customerTags ?? nextSnapshot.customerTags) as Prisma.InputJsonValue,
          saveGeneration: newGeneration,
        },
      });

      const version = await nextVersion(tx, opts.shop, opts.formId);
      let summary = opts.changeSummary;
      if (!summary) {
        if (baselineCreated && baselineVersion != null) {
          const baselineSnap = buildFormConfigRevisionSnapshot(rowToSnapshotInput(existing));
          summary = summarizeFormConfigDiff(diffFormConfigSnapshots(baselineSnap, nextSnapshot));
        } else {
          const prev = await tx.formConfigRevision.findFirst({
            where: { shop: opts.shop, formId: opts.formId },
            orderBy: { version: "desc" },
            select: { snapshot: true },
          });
          if (prev?.snapshot) {
            summary = summarizeFormConfigDiff(
              diffFormConfigSnapshots(
                prev.snapshot as unknown as FormConfigRevisionSnapshot,
                nextSnapshot,
              ),
            );
          } else {
            summary = changeSource === "restore" ? "Restored configuration saved" : "Configuration saved";
          }
        }
      }

      const revision = await insertRevision(tx, {
        shop: opts.shop,
        formId: opts.formId,
        version,
        snapshot: nextSnapshot,
        configHash: nextHash,
        changeSource,
        changeSummary: summary,
        actorId: opts.actorId,
        restoredFromId: opts.restoredFromId,
        restoredFromVersion: opts.restoredFromVersion,
      });

      await pruneOldRevisions(tx, opts.shop, opts.formId);

      return {
        ok: true,
        formId: opts.formId,
        saveGeneration: newGeneration,
        version: revision.version,
        revisionId: revision.id,
        unchanged: false,
        baselineCreated,
        updatedAt: updated.updatedAt,
        configHash: nextHash,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to save form";
      if (msg.includes("snapshot exceeds")) {
        return { ok: false, code: "SNAPSHOT_TOO_LARGE", error: msg };
      }
      // Unique version race — surface as conflict for retry.
      if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") {
        return {
          ok: false,
          code: "CONFLICT",
          error: "A concurrent save conflicted. Reload and try again.",
        };
      }
      console.error("[form-config-revision] update failed:", e);
      return { ok: false, code: "DB", error: "Failed to save form configuration." };
    }
  };

  if (opts.tx) return run(opts.tx);
  try {
    return await db.$transaction((tx) => run(tx), { isolationLevel: "ReadCommitted" });
  } catch (e) {
    console.error("[form-config-revision] update txn failed:", e);
    return { ok: false, code: "DB", error: "Failed to save form configuration." };
  }
}

export type FormConfigRevisionListItem = {
  id: string;
  version: number;
  createdAt: string;
  changeSource: string;
  changeSummary: string | null;
  configHash: string;
  actorId: string | null;
  restoredFromId: string | null;
  restoredFromVersion: number | null;
  isCurrent: boolean;
};

export async function listFormConfigRevisions(opts: {
  shop: string;
  formId: string;
  cursor?: number | null;
  limit?: number;
  db?: DbClient;
}): Promise<{
  ok: true;
  items: FormConfigRevisionListItem[];
  currentVersion: number | null;
  saveGeneration: number;
  nextCursor: number | null;
} | { ok: false; error: string }> {
  const db = opts.db ?? prisma;
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 30);
  const form = await db.formConfig.findFirst({
    where: { id: opts.formId, shop: opts.shop },
    select: { id: true, saveGeneration: true },
  });
  if (!form) return { ok: false, error: "Form not found." };

  const latest = await db.formConfigRevision.findFirst({
    where: { shop: opts.shop, formId: opts.formId },
    orderBy: { version: "desc" },
    select: { version: true },
  });

  const where: Prisma.FormConfigRevisionWhereInput = {
    shop: opts.shop,
    formId: opts.formId,
  };
  if (opts.cursor != null) {
    where.version = { lt: opts.cursor };
  }

  const rows = await db.formConfigRevision.findMany({
    where,
    orderBy: { version: "desc" },
    take: limit + 1,
    select: {
      id: true,
      version: true,
      createdAt: true,
      changeSource: true,
      changeSummary: true,
      configHash: true,
      actorId: true,
      restoredFromId: true,
      restoredFromVersion: true,
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const currentVersion = latest?.version ?? null;

  return {
    ok: true,
    items: page.map((r) => ({
      id: r.id,
      version: r.version,
      createdAt: r.createdAt.toISOString(),
      changeSource: r.changeSource,
      changeSummary: r.changeSummary,
      configHash: r.configHash,
      actorId: r.actorId,
      restoredFromId: r.restoredFromId,
      restoredFromVersion: r.restoredFromVersion,
      isCurrent: currentVersion != null && r.version === currentVersion,
    })),
    currentVersion,
    saveGeneration: form.saveGeneration,
    nextCursor: hasMore ? page[page.length - 1]?.version ?? null : null,
  };
}

export async function getFormConfigRevision(opts: {
  shop: string;
  formId: string;
  revisionId: string;
  db?: DbClient;
}): Promise<
  | {
      ok: true;
      revision: FormConfigRevisionListItem & {
        snapshot: FormConfigRevisionSnapshot;
        schemaVersion: number;
      };
      saveGeneration: number;
    }
  | { ok: false; error: string }
> {
  const db = opts.db ?? prisma;
  const form = await db.formConfig.findFirst({
    where: { id: opts.formId, shop: opts.shop },
    select: { saveGeneration: true },
  });
  if (!form) return { ok: false, error: "Form not found." };

  const row = await db.formConfigRevision.findFirst({
    where: { id: opts.revisionId, shop: opts.shop, formId: opts.formId },
  });
  if (!row) return { ok: false, error: "Version not found." };

  const latest = await db.formConfigRevision.findFirst({
    where: { shop: opts.shop, formId: opts.formId },
    orderBy: { version: "desc" },
    select: { version: true },
  });

  return {
    ok: true,
    saveGeneration: form.saveGeneration,
    revision: {
      id: row.id,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      changeSource: row.changeSource,
      changeSummary: row.changeSummary,
      configHash: row.configHash,
      actorId: row.actorId,
      restoredFromId: row.restoredFromId,
      restoredFromVersion: row.restoredFromVersion,
      isCurrent: latest?.version === row.version,
      schemaVersion: row.schemaVersion,
      snapshot: row.snapshot as unknown as FormConfigRevisionSnapshot,
    },
  };
}

export async function compareFormConfigRevisions(opts: {
  shop: string;
  formId: string;
  leftRevisionId: string;
  rightRevisionId: string;
  db?: DbClient;
}) {
  const [left, right] = await Promise.all([
    getFormConfigRevision({
      shop: opts.shop,
      formId: opts.formId,
      revisionId: opts.leftRevisionId,
      db: opts.db,
    }),
    getFormConfigRevision({
      shop: opts.shop,
      formId: opts.formId,
      revisionId: opts.rightRevisionId,
      db: opts.db,
    }),
  ]);
  if (!left.ok) return left;
  if (!right.ok) return right;
  const diff = diffFormConfigSnapshots(left.revision.snapshot, right.revision.snapshot);
  return {
    ok: true as const,
    left: left.revision,
    right: right.revision,
    diff,
    summary: summarizeFormConfigDiff(diff),
  };
}

/** Delete revisions for a shop (explicit GDPR path; CASCADE also covers form delete). */
export async function deleteFormConfigRevisionsForShop(
  shop: string,
  db: { formConfigRevision?: { deleteMany: (args: { where: { shop: string } }) => Promise<{ count: number }> } } = prisma,
): Promise<number> {
  if (!db.formConfigRevision) return 0;
  const res = await db.formConfigRevision.deleteMany({ where: { shop } });
  return res.count;
}
