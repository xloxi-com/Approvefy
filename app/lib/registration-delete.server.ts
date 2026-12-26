/**
 * Tenant-scoped registration erasure.
 * FlowOutbox and RegistrationFile use ON DELETE RESTRICT, so they must be
 * removed before the Registration row. Callers must pass the authenticated shop.
 */
import prisma from "../db.server";

type RegistrationDeleteDb = {
  flowOutbox?: {
    deleteMany: (args: {
      where: { shop: string; registrationId: { in: string[] } };
    }) => Promise<{ count: number }>;
  };
  registrationFile?: {
    deleteMany: (args: {
      where: { shop: string; registrationId: { in: string[] } };
    }) => Promise<{ count: number }>;
  };
  registration: {
    findMany: (args: {
      where: { shop: string; id: { in: string[] } };
      select: { id: true };
    }) => Promise<Array<{ id: string }>>;
    deleteMany: (args: {
      where: { shop: string; id: { in: string[] } };
    }) => Promise<{ count: number }>;
    count: (args: {
      where: { shop: string; id: { in: string[] } };
    }) => Promise<number>;
  };
  $queryRawUnsafe?: <T>(query: string, ...values: unknown[]) => Promise<T>;
  $transaction?: <T>(
    fn: (tx: RegistrationDeleteDb) => Promise<T>,
    options?: { timeout?: number },
  ) => Promise<T>;
};

export type DeleteShopRegistrationsResult = {
  requested: number;
  matched: number;
  deleted: number;
  remaining: number;
};

function normalizeIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => String(id || "").trim()).filter(Boolean))];
}

async function lockOwnedRegistrationIds(
  db: RegistrationDeleteDb,
  shop: string,
  registrationIds: string[],
): Promise<string[]> {
  if (typeof db.$queryRawUnsafe === "function") {
    const placeholders = registrationIds.map((_, index) => `$${index + 2}`).join(", ");
    const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM "Registration" WHERE shop = $1 AND id IN (${placeholders}) FOR UPDATE`,
      shop,
      ...registrationIds,
    );
    return (rows || []).map((row) => row.id);
  }
  const owned = await db.registration.findMany({
    where: { shop, id: { in: registrationIds } },
    select: { id: true },
  });
  return owned.map((row) => row.id);
}

async function eraseMatchedRegistrations(
  db: RegistrationDeleteDb,
  shop: string,
  registrationIds: string[],
): Promise<DeleteShopRegistrationsResult> {
  const ownedIds = await lockOwnedRegistrationIds(db, shop, registrationIds);
  if (ownedIds.length === 0) {
    return { requested: registrationIds.length, matched: 0, deleted: 0, remaining: 0 };
  }

  if (db.flowOutbox) {
    await db.flowOutbox.deleteMany({
      where: { shop, registrationId: { in: ownedIds } },
    });
  }
  if (db.registrationFile) {
    await db.registrationFile.deleteMany({
      where: { shop, registrationId: { in: ownedIds } },
    });
  }

  const deleted = await db.registration.deleteMany({
    where: { shop, id: { in: ownedIds } },
  });
  const remaining = await db.registration.count({
    where: { shop, id: { in: ownedIds } },
  });
  if (remaining > 0) {
    throw new Error("Customer registration could not be deleted.");
  }
  return {
    requested: registrationIds.length,
    matched: ownedIds.length,
    deleted: deleted.count,
    remaining: 0,
  };
}

export async function deleteShopRegistrations(args: {
  shop: string;
  registrationIds: string[];
  db?: RegistrationDeleteDb;
}): Promise<DeleteShopRegistrationsResult> {
  const shop = String(args.shop || "").trim();
  if (!shop) {
    throw new Error("Shop tenant is required to delete a customer.");
  }
  const registrationIds = normalizeIds(args.registrationIds);
  if (registrationIds.length === 0) {
    return { requested: 0, matched: 0, deleted: 0, remaining: 0 };
  }

  const db = (args.db ?? prisma) as RegistrationDeleteDb;
  if (typeof db.$transaction === "function") {
    return db.$transaction((tx) => eraseMatchedRegistrations(tx, shop, registrationIds), {
      timeout: 15000,
    });
  }
  return eraseMatchedRegistrations(db, shop, registrationIds);
}
