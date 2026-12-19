/**
 * Shared customer-list Prisma filter/order helpers (tenant-scoped callers supply `shop`).
 * Extracted for unit testing without bundling the full approval model + Prisma client.
 */

import { FORM_TYPE_CUSTOM_DATA_KEY } from "./form-customer-tags";

const KNOWN_FORM_TYPES = new Set(["wholesale", "multi_step", "company"]);

/** Prisma where fragment for registration form type (stored in customData JSON). */
export function buildFormTypeWhere(
  formType: string | null | undefined,
): Record<string, unknown> | null {
  const normalized = String(formType || "").trim().toLowerCase();
  if (!normalized || normalized === "all" || !KNOWN_FORM_TYPES.has(normalized)) {
    return null;
  }

  // Legacy rows may omit `_approvefyFormType`; treat those as wholesale.
  if (normalized === "wholesale") {
    return {
      NOT: {
        OR: [
          { customData: { path: [FORM_TYPE_CUSTOM_DATA_KEY], equals: "company" } },
          { customData: { path: [FORM_TYPE_CUSTOM_DATA_KEY], equals: "multi_step" } },
        ],
      },
    };
  }

  return {
    customData: {
      path: [FORM_TYPE_CUSTOM_DATA_KEY],
      equals: normalized,
    },
  };
}

/** Parse date-only `YYYY-MM-DD` (or Date-parseable) into UTC day bounds. */
export function parseRegistrationListDateBound(
  raw: string,
  endOfDay: boolean,
): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return endOfDay
      ? new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999))
      : new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  }
  const fallback = new Date(raw);
  if (Number.isNaN(fallback.getTime())) return null;
  if (endOfDay) {
    fallback.setUTCHours(23, 59, 59, 999);
  } else {
    fallback.setUTCHours(0, 0, 0, 0);
  }
  return fallback;
}

export function applyRegistrationListFilters(
  where: Record<string, unknown>,
  opts: {
    query?: string;
    status?: string;
    from?: string | null;
    to?: string | null;
    formType?: string | null;
  },
): void {
  const { query, status, from, to, formType } = opts;

  if (status && status !== "all") {
    where.status = status;
  }

  const createdAtFilter: Record<string, Date> = {};
  if (from) {
    const fromDate = parseRegistrationListDateBound(from, false);
    if (fromDate) createdAtFilter.gte = fromDate;
  }
  if (to) {
    const toDate = parseRegistrationListDateBound(to, true);
    if (toDate) createdAtFilter.lte = toDate;
  }
  if (Object.keys(createdAtFilter).length > 0) {
    where.createdAt = createdAtFilter;
  }

  const andConditions: Record<string, unknown>[] = [];
  const formTypeWhere = buildFormTypeWhere(formType);
  if (formTypeWhere) {
    andConditions.push(formTypeWhere);
  }
  if (query) {
    andConditions.push({
      OR: [
        { firstName: { contains: query, mode: "insensitive" } },
        { lastName: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { company: { contains: query, mode: "insensitive" } },
        { phone: { contains: query, mode: "insensitive" } },
      ],
    });
  }
  if (andConditions.length === 1) {
    Object.assign(where, andConditions[0]);
  } else if (andConditions.length > 1) {
    where.AND = andConditions;
  }
}

/** Stable cursor order — `createdAt` alone is not unique. */
export const REGISTRATION_LIST_ORDER_DESC = [
  { createdAt: "desc" as const },
  { id: "desc" as const },
];

export const REGISTRATION_LIST_ORDER_ASC = [
  { createdAt: "asc" as const },
  { id: "asc" as const },
];
