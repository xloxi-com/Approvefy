import prisma from "../db.server";
import { getOfflineAdminForShop } from "./offline-admin.server";
import { normalizeApprovalState } from "./b2b-approval-state";

type AdminGraphql = {
  graphql(query: string, options?: { variables?: Record<string, unknown> }): Promise<Response>;
};

const registrationSelect = {
  id: true,
  customerId: true,
  status: true,
  approvalState: true,
  approvalVersion: true,
  registrationType: true,
  shopifyCompanyId: true,
  shopifyCompanyLocationId: true,
  shopifyCompanyContactId: true,
  customData: true,
} as const;

/** The caller must already have verified the shop and Shopify customer identity.
 *  An unclaimed legacy submission can establish a restricted status, never a grant.
 *  Read only: reconciliation, approval and ownership writes remain admin operations.
 */
export async function resolveCustomerRegistration(
  shop: string,
  customerId: string,
  admin: AdminGraphql | null,
) {
  const digits = customerId.replace(/^gid:\/\/shopify\/Customer\//, "");
  if (!shop || !/^\d{1,20}$/.test(digits)) throw new Error("customer_identity_unverified");
  const gid = `gid://shopify/Customer/${digits}`;
  const linked = await prisma.registration.findFirst({
    where: { shop, customerId: { in: [gid, digits] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: registrationSelect,
  });
  if (linked) return linked;

  const client = admin ?? (await getOfflineAdminForShop(shop)).admin;
  const response = await client.graphql(
    `#graphql
      query ApprovefyRegistrationIdentity($id: ID!) {
        customer(id: $id) { id defaultEmailAddress { emailAddress } }
      }`,
    { variables: { id: gid } },
  );
  if (!response.ok) throw new Error("customer_identity_unavailable");
  const body = (await response.json()) as {
    data?: {
      customer?: {
        id?: string;
        defaultEmailAddress?: { emailAddress?: string | null } | null;
      } | null;
    };
    errors?: unknown[];
  };
  const customer = body.data?.customer;
  const email = customer?.defaultEmailAddress?.emailAddress;
  if (body.errors?.length || customer?.id !== gid || typeof email !== "string" || !email.trim()) {
    throw new Error("customer_identity_unavailable");
  }

  const matching = await prisma.registration.findMany({
    where: { shop, email: { equals: email.trim(), mode: "insensitive" } },
    select: registrationSelect,
    take: 2,
  });
  if (matching.length === 0) return null;
  const row = matching[0];
  if (matching.length !== 1 || (row.customerId && row.customerId !== gid && row.customerId !== digits)) {
    throw new Error("customer_registration_conflict");
  }
  // Never turn email-only matching into approved access, even for a legacy approved row.
  const unlinked = !row.customerId;
  if (unlinked && (!(["pending", "denied"].includes(row.status)) || normalizeApprovalState(row.approvalState, row.status) === "verified_approved")) {
    throw new Error("customer_registration_requires_link");
  }
  return row;
}
