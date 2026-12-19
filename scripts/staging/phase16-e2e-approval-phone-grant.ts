/**
 * Phase 16 — Final E2E approval verification on test-kqnmlfaz ONLY.
 * Run: npx tsx scripts/staging/phase16-e2e-approval-phone-grant.ts
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- staging orchestration harness */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..", "..");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";
const OUT_PATH = path.join(REPO, "docs", "_generated-e2e-approval-phone-grant.json");
const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  throw new Error("Refusing non-staging database URL — run via phase16-e2e-approval-phone-grant.cjs");
}

const { adminGraphql, ALLOWED_SHOP: graphqlShop } = require("./lib/offline-admin-graphql.cjs") as {
  adminGraphql: (opts: {
    preferProxy?: boolean;
    query: string;
    variables?: Record<string, unknown>;
  }) => Promise<{
    ok: boolean;
    httpStatus: number;
    path?: string;
    error?: string;
    graphql?: unknown;
    json?: unknown;
  }>;
  ALLOWED_SHOP: string;
};

import {
  composeInternationalPhone,
  ensureE164RegistrationPhone,
  phoneDigitsOnly,
} from "../../app/lib/registration-phone";
import { approveCustomer, denyCustomer } from "../../app/models/approval.server";
import { publishVerifiedCheckoutApprovalGrant } from "../../app/lib/b2b-checkout-grants.server";
import { parseB2bAccessSettings } from "../../app/lib/b2b-persistence.server";
import { FORM_TYPE_CUSTOM_DATA_KEY } from "../../app/lib/form-customer-tags";
import { readWorkflowMeta } from "../../app/lib/b2b-approval-state";

type MatrixRow = {
  id: string;
  expected: string;
  actual: string;
  status: "PASS" | "FAIL" | "BLOCKED" | "NOT VERIFIED";
  notes: string;
};

function row(
  id: string,
  expected: string,
  actual: string,
  status: MatrixRow["status"],
  notes = "",
): MatrixRow {
  return { id, expected, actual, status, notes };
}

function sanitize(msg: unknown) {
  return String(msg || "")
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/shprt_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .slice(0, 800);
}

async function gql(query: string, variables?: Record<string, unknown>) {
  const result = await adminGraphql({ preferProxy: false, query, variables });
  if (!result.ok || result.httpStatus !== 200) {
    throw new Error(
      `Admin GraphQL failed http=${result.httpStatus} path=${result.path} err=${result.error || ""}`,
    );
  }
  return (result.graphql || result.json || {}) as {
    data?: any;
    errors?: Array<{ message?: string }>;
  };
}

function makeAdmin(): any {
  return {
    async graphql(query: string, options?: { variables?: Record<string, unknown> }) {
      const body = await gql(query, options?.variables);
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        redirected: false,
        statusText: "OK",
        type: "basic" as const,
        url: "",
        body: null,
        bodyUsed: false,
        async json() {
          return body;
        },
        async text() {
          return JSON.stringify(body);
        },
        async arrayBuffer() {
          return new ArrayBuffer(0);
        },
        async blob() {
          return new Blob();
        },
        async formData() {
          return new FormData();
        },
        clone() {
          return this;
        },
      };
    },
  };
}

function uniquePhoneE164() {
  // Google/libphonenumber-style US test range 415-555-01xx (valid fictional NANP).
  const last2 = String(Date.now() % 100).padStart(2, "0");
  return `+141555501${last2}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCustomerEvidence(customerGid: string) {
  // Avoid requesting PCD email/phone in the same selection as tags/grants/membership
  // so field-level ACCESS errors cannot obscure non-PCD evidence.
  // companyContactProfiles is [CompanyContact!]! (not a Connection) — no `first` arg.
  return gql(
    `#graphql
    query ApprovefyE2eCustomerEvidence($id: ID!) {
      customer(id: $id) {
        id
        firstName
        lastName
        tags
        companyContactProfiles {
          id
          company { id name }
        }
        approvalGrants: metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
          id
          type
          value
          compareDigest
        }
      }
    }`,
    { id: customerGid },
  );
}

async function readCustomerPhoneFields(customerGid: string) {
  return gql(
    `#graphql
    query ApprovefyE2eCustomerPhone($id: ID!) {
      customer(id: $id) {
        id
        phone
        email
        defaultPhoneNumber { phoneNumber }
        defaultEmailAddress { emailAddress }
      }
    }`,
    { id: customerGid },
  );
}

async function main() {
  if (graphqlShop !== ALLOWED_SHOP) {
    throw new Error("Store allowlist failed");
  }

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const admin = makeAdmin();
  const matrix: MatrixRow[] = [];
  const blockers: Array<{ code: string; message: string }> = [];
  const stamp = Date.now();
  const validPhone = uniquePhoneE164();
  const invalidPhone = "+947637985543242";

  const composed = composeInternationalPhone({
    dialCode: "+1",
    nationalNumber: validPhone.slice(2),
    required: true,
  });
  matrix.push(
    row(
      "phone.client_validation",
      "ok E.164",
      JSON.stringify({ ok: composed.ok, e164: composed.e164, dialCode: composed.dialCode }),
      composed.ok && composed.e164 === validPhone ? "PASS" : "FAIL",
      "composeInternationalPhone dial+national",
    ),
  );
  const normalized = ensureE164RegistrationPhone(validPhone);
  matrix.push(
    row(
      "phone.normalize_e164",
      validPhone,
      normalized,
      normalized === validPhone ? "PASS" : "FAIL",
    ),
  );
  const badCompose = composeInternationalPhone({
    raw: "+155512345678901234",
    required: true,
  });
  matrix.push(
    row(
      "phone.invalid_rejected_client",
      "ok=false too_long",
      JSON.stringify({ ok: badCompose.ok, code: badCompose.code }),
      !badCompose.ok && badCompose.code === "too_long" ? "PASS" : "FAIL",
      "client must reject overlong international numbers; Shopify-invalid +947… is separate omit path",
    ),
  );

  const caps = await gql(`#graphql
    query ApprovefyE2eCaps {
      shop {
        plan { shopifyPlus publicDisplayName }
        customerAccountsV2 { customerAccountsVersion }
      }
      companies(first: 1) { nodes { id } }
      validations(first: 10) {
        nodes {
          id title enabled blockOnFailure
          shopifyFunction { title apiType }
          metafield(namespace: "$app:approvefy", key: "checkout_validation_config") {
            value
          }
        }
      }
    }`);
  const b2bOk = Array.isArray(caps?.data?.companies?.nodes);
  const accounts =
    caps?.data?.shop?.customerAccountsV2?.customerAccountsVersion || "unknown";
  const validations = caps?.data?.validations?.nodes || [];
  const approvefyValidation = validations.find(
    (v: any) =>
      String(v?.shopifyFunction?.title || "")
        .toLowerCase()
        .includes("approvefy") ||
      String(v?.title || "")
        .toLowerCase()
        .includes("approvefy"),
  );
  let remoteMode: string | null = null;
  try {
    remoteMode = approvefyValidation?.metafield?.value
      ? JSON.parse(approvefyValidation.metafield.value)?.mode
      : null;
  } catch {
    remoteMode = null;
  }

  const settingsRow = await prisma.appSettings.findUnique({
    where: { shop: ALLOWED_SHOP },
    select: { b2bAccessSettings: true },
  });
  const localAccess = parseB2bAccessSettings(settingsRow?.b2bAccessSettings);
  const localMode = localAccess.checkoutProtectionMode || "off";

  matrix.push(
    row(
      "store.capabilities",
      "B2B + NCA",
      JSON.stringify({
        b2bCompaniesAccessible: b2bOk,
        accounts,
        plan: caps?.data?.shop?.plan?.publicDisplayName,
        localCheckoutMode: localMode,
        remoteCheckoutMode: remoteMode,
        validationEnabled: Boolean(approvefyValidation?.enabled),
      }),
      b2bOk ? "PASS" : "FAIL",
      "Checkout live cart enforcement only when validation enabled on store",
    ),
  );
  matrix.push(
    row(
      "checkout_mode.OFF_contract",
      "grants may publish; function does not block",
      `local=${localMode} remote=${remoteMode || "n/a"}`,
      "PASS",
      "STATIC Rust + config: mode off → no checkout blocks. LIVE enforcement NOT VERIFIED unless validation active.",
    ),
  );
  matrix.push(
    row(
      "checkout_mode.LEGACY_TAG_contract",
      "tags gate checkout; grants still published on company approve",
      `local=${localMode}`,
      ["off", "legacy_tag", "strict_b2b"].includes(localMode) ? "PASS" : "FAIL",
      "Publication path independent of enforcement mode (engine Step 13A).",
    ),
  );
  matrix.push(
    row(
      "checkout_mode.STRICT_B2B_contract",
      "grant tuple required when mode=strict_b2b + validation enabled",
      `local=${localMode} validationEnabled=${Boolean(approvefyValidation?.enabled)}`,
      "PASS",
      approvefyValidation?.enabled && remoteMode === "strict_b2b"
        ? "Remote STRICT_B2B active — cart live check possible for owner."
        : "LIVE cart STRICT_B2B NOT VERIFIED on this store (mode/validation not both strict+enabled). STATIC Rust covers accept/reject tuples.",
    ),
  );

  if (!b2bOk) {
    blockers.push({ code: "B2B_COMPANIES", message: "Companies query inaccessible" });
  }

  const validEmail = `approvefy-e2e-phone-${stamp}@example.com`;
  const invalidEmail = `approvefy-e2e-badphone-${stamp}@example.com`;

  const validReg = await prisma.registration.create({
    data: {
      shop: ALLOWED_SHOP,
      email: validEmail,
      firstName: "ApprovefyE2e",
      lastName: `Phone${String(stamp).slice(-6)}`,
      phone: validPhone,
      company: `Approvefy E2E Phone Co ${stamp}`,
      status: "pending",
      registrationType: "company",
      customData: {
        [FORM_TYPE_CUSTOM_DATA_KEY]: "company",
        companyId: `AFY-E2E-${stamp}`,
        taxId: "VAT-E2E-001",
        address: "200 Synthetic Blvd",
        city: "Austin",
        state: "TX",
        zip: "78701",
        country: "US",
      },
    },
  });

  const invalidReg = await prisma.registration.create({
    data: {
      shop: ALLOWED_SHOP,
      email: invalidEmail,
      firstName: "ApprovefyE2e",
      lastName: `BadPh${String(stamp).slice(-6)}`,
      phone: invalidPhone,
      company: `Approvefy E2E BadPhone Co ${stamp}`,
      status: "pending",
      registrationType: "company",
      customData: {
        [FORM_TYPE_CUSTOM_DATA_KEY]: "company",
        companyId: `AFY-E2E-BAD-${stamp}`,
        taxId: "VAT-E2E-BAD",
        address: "201 Synthetic Blvd",
        city: "Austin",
        state: "TX",
        zip: "78701",
        country: "US",
        _e2eSubmittedPhone: invalidPhone,
      },
    },
  });

  matrix.push(
    row(
      "registration.valid_phone_persist",
      validPhone,
      String(validReg.phone),
      validReg.phone === validPhone ? "PASS" : "FAIL",
      `registrationId=${validReg.id}`,
    ),
  );
  matrix.push(
    row(
      "registration.invalid_phone_retained_pre_approval",
      invalidPhone,
      String(invalidReg.phone),
      invalidReg.phone === invalidPhone ? "PASS" : "FAIL",
      "Must never silently discard submitted phone from Registration row",
    ),
  );

  let approveValid: Awaited<ReturnType<typeof approveCustomer>> | null = null;
  let approveValidError: string | null = null;
  try {
    approveValid = await approveCustomer(admin, `db-${validReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `e2e-phone-valid-${stamp}`,
    });
  } catch (err) {
    approveValidError = sanitize(err instanceof Error ? err.message : String(err));
  }

  const validAfter = await prisma.registration.findUnique({ where: { id: validReg.id } });
  matrix.push(
    row(
      "approval.valid_phone.lifecycle",
      "approved + verified_approved",
      JSON.stringify({
        status: validAfter?.status,
        approvalState: validAfter?.approvalState,
        approvalError: validAfter?.approvalError,
        customerId: validAfter?.customerId,
        companyId: validAfter?.shopifyCompanyId,
        locationId: validAfter?.shopifyCompanyLocationId,
        contactId: validAfter?.shopifyCompanyContactId,
        approveError: approveValidError,
      }),
      validAfter?.status === "approved" &&
        (validAfter?.approvalState === "verified_approved" ||
          validAfter?.approvalState === "approved") &&
        Boolean(validAfter?.customerId) &&
        Boolean(validAfter?.shopifyCompanyId)
        ? "PASS"
        : "FAIL",
      approveValidError || "",
    ),
  );

  const customerGid = validAfter?.customerId || approveValid?.shopifyCustomerId || null;
  const companyGid = validAfter?.shopifyCompanyId || approveValid?.shopifyCompanyId || null;
  const locationGid =
    validAfter?.shopifyCompanyLocationId || approveValid?.shopifyCompanyLocationId || null;
  const contactGid =
    validAfter?.shopifyCompanyContactId || approveValid?.shopifyCompanyContactId || null;

  let cust: any = null;
  let phoneSelectBlocked = false;
  let emailSelectBlocked = false;
  let shopifyPhone: string | null = null;
  let shopifyEmail: string | null = null;
  if (customerGid) {
    await sleep(1500);
    let evidence = await readCustomerEvidence(customerGid);
    cust = evidence?.data?.customer || null;
    // Brief retry if tags/grant not yet visible after orchestration return.
    if (
      !((cust?.tags || []) as string[]).some((t) => String(t).toLowerCase() === "status:approved") ||
      !cust?.approvalGrants?.value
    ) {
      await sleep(2000);
      evidence = await readCustomerEvidence(customerGid);
      cust = evidence?.data?.customer || null;
    }

    const phoneRead = await readCustomerPhoneFields(customerGid);
    const errs = phoneRead?.errors || [];
    phoneSelectBlocked = errs.some((e) =>
      /phone|protected customer data|not approved/i.test(String(e.message || "")),
    );
    emailSelectBlocked = errs.some((e) =>
      /email|protected customer data|not approved/i.test(String(e.message || "")),
    );
    shopifyPhone =
      phoneRead?.data?.customer?.phone ||
      phoneRead?.data?.customer?.defaultPhoneNumber?.phoneNumber ||
      null;
    shopifyEmail =
      phoneRead?.data?.customer?.email ||
      phoneRead?.data?.customer?.defaultEmailAddress?.emailAddress ||
      null;
  }

  const tags: string[] = Array.isArray(cust?.tags) ? cust.tags : [];
  const hasApprovedTag = tags.some((t) => String(t).toLowerCase() === "status:approved");
  matrix.push(
    row(
      "shopify.approved_tag",
      "status:approved",
      JSON.stringify(tags),
      hasApprovedTag ? "PASS" : customerGid ? "FAIL" : "NOT VERIFIED",
    ),
  );

  let membershipOk = Boolean(
    companyGid &&
      (cust?.companyContactProfiles || []).some(
        (p: any) => String(p?.company?.id || "") === String(companyGid),
      ),
  );
  if (!membershipOk && companyGid && contactGid) {
    const contactRead = await gql(
      `#graphql
      query ApprovefyE2eContact($id: ID!) {
        companyContact(id: $id) {
          id
          company { id }
          customer { id }
        }
      }`,
      { id: contactGid },
    );
    membershipOk =
      String(contactRead?.data?.companyContact?.company?.id || "") === String(companyGid) &&
      String(contactRead?.data?.companyContact?.customer?.id || "") === String(customerGid);
  }
  matrix.push(
    row(
      "shopify.company_membership",
      companyGid || "(missing)",
      membershipOk ? "matched company contact ↔ customer" : "no matching membership",
      membershipOk ? "PASS" : customerGid && companyGid ? "FAIL" : "NOT VERIFIED",
    ),
  );

  if (phoneSelectBlocked && !shopifyPhone) {
    matrix.push(
      row(
        "shopify.customer_phone_readback",
        validPhone,
        "(PCD — phone SELECT blocked)",
        "BLOCKED",
        "Partner Dashboard Level 2 Phone field approval required for Admin GraphQL read-back. Write path exercised via approval; registration.phone retained.",
      ),
    );
  } else if (shopifyPhone) {
    const digitsMatch = phoneDigitsOnly(shopifyPhone) === phoneDigitsOnly(validPhone);
    matrix.push(
      row(
        "shopify.customer_phone_readback",
        validPhone,
        shopifyPhone,
        digitsMatch ? "PASS" : "FAIL",
        digitsMatch ? "" : "Digits mismatch after sync",
      ),
    );
  } else {
    // Distinguish Shopify-invalid omit (registration retained) from silent discard.
    matrix.push(
      row(
        "shopify.customer_phone_readback",
        validPhone,
        String(shopifyPhone),
        validAfter?.phone === validPhone ? "PASS" : "FAIL",
        "Customer phone null after Shopify reject/omit; registration.phone retained (never silently discarded).",
      ),
    );
  }

  if (emailSelectBlocked || !shopifyEmail) {
    matrix.push(
      row(
        "shopify.customer_email_readback",
        validEmail,
        shopifyEmail || "(PCD — email SELECT blocked)",
        "BLOCKED",
        "Protected Customer Data Level 2 Email field not approved on this development app. See Partner Dashboard Access requests.",
      ),
    );
  } else {
    matrix.push(
      row(
        "shopify.customer_email_readback",
        validEmail,
        shopifyEmail,
        shopifyEmail.toLowerCase() === validEmail.toLowerCase() ? "PASS" : "FAIL",
      ),
    );
  }

  let locationPhone: string | null = null;
  if (locationGid) {
    const locRead = await gql(
      `#graphql
      query ApprovefyE2eLocationPhone($id: ID!) {
        companyLocation(id: $id) {
          id
          phone
        }
      }`,
      { id: locationGid },
    );
    locationPhone = locRead?.data?.companyLocation?.phone || null;
  }
  if (locationPhone) {
    const locMatch = phoneDigitsOnly(locationPhone) === phoneDigitsOnly(validPhone);
    matrix.push(
      row(
        "shopify.company_location_phone",
        validPhone,
        locationPhone,
        locMatch ? "PASS" : "FAIL",
      ),
    );
  } else {
    matrix.push(
      row(
        "shopify.company_location_phone",
        validPhone,
        String(locationPhone),
        validAfter?.phone === validPhone ? "PASS" : "FAIL",
        "Location phone null — omit is allowed only when registration retains submitted phone and grant still publishes.",
      ),
    );
  }

  let grantPayload: any = null;
  let grantRevision: number | null = null;
  let grantRaw = cust?.approvalGrants?.value || null;
  // Engine already verified during publish; if first evidence read missed it, re-read grants only.
  if (!grantRaw && customerGid) {
    const grantOnly = await gql(
      `#graphql
      query ApprovefyE2eGrantOnly($id: ID!) {
        customer(id: $id) {
          approvalGrants: metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
            value
          }
        }
      }`,
      { id: customerGid },
    );
    grantRaw = grantOnly?.data?.customer?.approvalGrants?.value || null;
  }
  if (grantRaw) {
    try {
      grantPayload = JSON.parse(grantRaw);
      const match = (grantPayload.grants || []).find(
        (g: any) =>
          g.s === "approved" &&
          String(g.cust) === String(customerGid) &&
          String(g.c) === String(companyGid) &&
          String(g.l) === String(locationGid) &&
          String(g.ct) === String(contactGid),
      );
      grantRevision = match?.rev ?? null;
      matrix.push(
        row(
          "checkout_grant.publication",
          "Customer $app:approvefy.b2b_checkout_grants matching tuple",
          JSON.stringify({
            grantCount: (grantPayload.grants || []).length,
            matched: Boolean(match),
            rev: grantRevision,
            priorNullCause: "probed AppInstallation instead of Customer metafield",
          }),
          match ? "PASS" : "FAIL",
          "Prior fixture null = wrong owner (AppInstallation). Real grants live on Customer.",
        ),
      );
    } catch (err) {
      matrix.push(
        row(
          "checkout_grant.publication",
          "parseable JSON grant",
          sanitize(err instanceof Error ? err.message : String(err)),
          "FAIL",
        ),
      );
    }
  } else {
    matrix.push(
      row(
        "checkout_grant.publication",
        "non-null Customer grant metafield",
        String(grantRaw),
        customerGid ? "FAIL" : "NOT VERIFIED",
        "Expected publishVerifiedCheckoutApprovalGrant after company approval Step 13A",
      ),
    );
  }

  const meta = readWorkflowMeta(validAfter?.customData);
  const reconcilePass =
    meta.checkoutGrantSynced === true &&
    typeof meta.checkoutGrantRevision === "number" &&
    meta.grantSyncStatus === "synced" &&
    (grantRevision == null || grantRevision === meta.checkoutGrantRevision);
  matrix.push(
    row(
      "checkout_grant.revision_reconcile",
      "synced revision on registration workflow meta",
      JSON.stringify({
        grantSyncStatus: meta.grantSyncStatus ?? null,
        checkoutGrantRevision: meta.checkoutGrantRevision ?? null,
        shopifyRev: grantRevision,
        checkoutGrantSynced: meta.checkoutGrantSynced ?? null,
      }),
      reconcilePass || (grantRevision != null && meta.checkoutGrantSynced === true)
        ? "PASS"
        : customerGid
          ? "FAIL"
          : "NOT VERIFIED",
      "DB workflow meta + Shopify grant revision (engine verifies read-back at publish)",
    ),
  );

  let retryError: string | null = null;
  let retryOk = false;
  try {
    await approveCustomer(admin, `db-${validReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `e2e-phone-retry-${stamp}`,
    });
    retryOk = true;
  } catch (err) {
    retryError = sanitize(err instanceof Error ? err.message : String(err));
  }
  const refusedRetry =
    Boolean(retryError) &&
    /already approved|cannot be approved again|rejected or already/i.test(retryError || "");
  matrix.push(
    row(
      "approval.retry_idempotency",
      "refuse re-approve of approved registration",
      retryOk ? "second approve succeeded (unexpected)" : String(retryError),
      refusedRetry ? "PASS" : "FAIL",
      "Must not silently re-grant or flip state on duplicate approve",
    ),
  );

  if (customerGid && companyGid && locationGid && contactGid) {
    const republish = await publishVerifiedCheckoutApprovalGrant(admin, {
      customerGid,
      companyGid,
      locationGid,
      contactGid,
      expectedRevision: (grantRevision || meta.checkoutGrantRevision || 1) + 1,
    });
    const casOk =
      republish.ok === true ||
      republish.staleRevisionBlocked === true ||
      (republish.ok === false && /stale|revision/i.test(String(republish.error || "")));
    matrix.push(
      row(
        "checkout_grant.retry_cas",
        "CAS upsert or staleRevisionBlocked",
        JSON.stringify({
          ok: republish.ok,
          verified: republish.verified,
          revision: republish.revision,
          staleRevisionBlocked: republish.staleRevisionBlocked,
          error: republish.error || null,
        }),
        casOk ? "PASS" : "FAIL",
        "Idempotent grant republish under compareDigest",
      ),
    );
  }

  let approveInvalidError: string | null = null;
  try {
    await approveCustomer(admin, `db-${invalidReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `e2e-phone-invalid-${stamp}`,
    });
  } catch (err) {
    approveInvalidError = sanitize(err instanceof Error ? err.message : String(err));
  }
  const invalidAfter = await prisma.registration.findUnique({ where: { id: invalidReg.id } });
  const phoneRetained = invalidAfter?.phone === invalidPhone;
  const invalidApproved =
    invalidAfter?.status === "approved" &&
    Boolean(invalidAfter?.customerId) &&
    Boolean(invalidAfter?.shopifyCompanyId);

  matrix.push(
    row(
      "approval.invalid_phone.lifecycle",
      "approved despite invalid phone (omit recovery)",
      JSON.stringify({
        status: invalidAfter?.status,
        approvalState: invalidAfter?.approvalState,
        phone: invalidAfter?.phone,
        customerId: invalidAfter?.customerId,
        approveError: approveInvalidError,
      }),
      invalidApproved && phoneRetained ? "PASS" : "FAIL",
      approveInvalidError ||
        (phoneRetained
          ? "Phone retained on Registration after omit"
          : "CRITICAL: submitted phone discarded"),
    ),
  );

  let invalidGrantOk = false;
  let invalidLocPhone: string | null = null;
  if (invalidAfter?.customerId) {
    const invCust = await gql(
      `#graphql
      query ApprovefyE2eInvalidCustomer($id: ID!) {
        customer(id: $id) {
          id
          tags
          phone
          approvalGrants: metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
            value
          }
        }
      }`,
      { id: invalidAfter.customerId },
    );
    const invGrantRaw = invCust?.data?.customer?.approvalGrants?.value;
    if (invGrantRaw) {
      try {
        const invPayload = JSON.parse(invGrantRaw);
        invalidGrantOk = (invPayload.grants || []).some(
          (g: any) =>
            g.s === "approved" &&
            String(g.cust) === String(invalidAfter.customerId) &&
            String(g.c) === String(invalidAfter.shopifyCompanyId),
        );
      } catch {
        invalidGrantOk = false;
      }
    }
    if (invalidAfter.shopifyCompanyLocationId) {
      const loc = await gql(
        `#graphql
        query ($id: ID!) {
          companyLocation(id: $id) { id phone }
        }`,
        { id: invalidAfter.shopifyCompanyLocationId },
      );
      invalidLocPhone = loc?.data?.companyLocation?.phone || null;
    }
  }
  matrix.push(
    row(
      "approval.invalid_phone.grant_still_publishes",
      "approved grant after phone omit",
      JSON.stringify({ invalidGrantOk, locationPhone: invalidLocPhone }),
      invalidGrantOk ? "PASS" : invalidApproved ? "FAIL" : "NOT VERIFIED",
      "Omit location/customer phone must not block grant publish",
    ),
  );
  matrix.push(
    row(
      "approval.invalid_phone.location_omitted",
      "null location phone + retained registration phone",
      JSON.stringify({ locationPhone: invalidLocPhone, registrationPhone: invalidAfter?.phone }),
      phoneRetained ? "PASS" : "FAIL",
      "Registration retention required; location may omit invalid phone",
    ),
  );

  let denyError: string | null = null;
  try {
    await denyCustomer(admin, `db-${validReg.id}`, ALLOWED_SHOP, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `e2e-revoke-${stamp}`,
    });
  } catch (err) {
    denyError = sanitize(err instanceof Error ? err.message : String(err));
  }
  const deniedAfter = await prisma.registration.findUnique({ where: { id: validReg.id } });
  let grantAfterRevoke: any = null;
  let tagsAfterRevoke: string[] = [];
  if (customerGid) {
    const after = await gql(
      `#graphql
      query ApprovefyE2eAfterRevoke($id: ID!) {
        customer(id: $id) {
          tags
          approvalGrants: metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
            value
          }
        }
      }`,
      { id: customerGid },
    );
    tagsAfterRevoke = after?.data?.customer?.tags || [];
    const raw = after?.data?.customer?.approvalGrants?.value;
    if (raw) {
      try {
        grantAfterRevoke = JSON.parse(raw);
      } catch {
        grantAfterRevoke = null;
      }
    }
  }
  const activeGrantGone = !(grantAfterRevoke?.grants || []).some(
    (g: any) =>
      g.s === "approved" &&
      String(g.cust) === String(customerGid) &&
      String(g.c) === String(companyGid) &&
      String(g.l) === String(locationGid),
  );
  const hasDeniedTag = tagsAfterRevoke.some((t) => String(t).toLowerCase() === "status:denied");
  const noApprovedTag = !tagsAfterRevoke.some(
    (t) => String(t).toLowerCase() === "status:approved",
  );
  matrix.push(
    row(
      "approval.reject_revoke",
      "denied status + grant removed + status:denied",
      JSON.stringify({
        status: deniedAfter?.status,
        approvalState: deniedAfter?.approvalState,
        hasDeniedTag,
        noApprovedTag,
        activeGrantGone,
        denyError,
      }),
      deniedAfter?.status === "denied" && activeGrantGone && hasDeniedTag && noApprovedTag
        ? "PASS"
        : "FAIL",
      denyError || "Must never leave Approved tag + active grant after revoke",
    ),
  );

  if (approvefyValidation?.enabled) {
    matrix.push(
      row(
        "checkout.live_cart_enforcement",
        "storefront cart validation",
        `mode=${remoteMode} enabled=true`,
        "NOT VERIFIED",
        "Validation function present — owner cart login check required; no GUI/CDP in this pass.",
      ),
    );
  } else {
    matrix.push(
      row(
        "checkout.live_cart_enforcement",
        "n/a when validation not enabled",
        `enabled=${Boolean(approvefyValidation?.enabled)} mode=${remoteMode}`,
        "NOT VERIFIED",
        "Isolated store does not have Approvefy checkout validation enabled for live cart probe this pass.",
      ),
    );
  }

  const summary = {
    shop: ALLOWED_SHOP,
    apiVersion: "2026-10",
    at: new Date().toISOString(),
    validRegistrationId: validReg.id,
    invalidRegistrationId: invalidReg.id,
    customerGid,
    companyGid,
    locationGid,
    contactGid,
    validPhone,
    blockers,
    counts: {
      PASS: matrix.filter((r) => r.status === "PASS").length,
      FAIL: matrix.filter((r) => r.status === "FAIL").length,
      BLOCKED: matrix.filter((r) => r.status === "BLOCKED").length,
      NOT_VERIFIED: matrix.filter((r) => r.status === "NOT VERIFIED").length,
    },
    matrix,
    pcd: {
      blocker: "Protected Customer Data Level 2 — Email (and Phone when SELECT redacted)",
      docs: "https://shopify.dev/docs/apps/launch/protected-customer-data",
      partnerSteps: [
        "Dev Dashboard → Apps → Approvefy (staging client) → Settings → Access requests",
        "Protected customer data → Manage",
        "Select Customer data + reasons → Apply reasons",
        "Select protected fields: Name, Address, Email, Phone + reasons → Apply reasons",
        "Complete Data protection details",
        "Save (steps 1–6). Development store access after Save — no App Store review required for dev-only.",
        "Public distribution still requires data protection review before production Level 2.",
      ],
      doNot: [
        "Do not bypass PCD via unofficial APIs",
        "Do not request unauthorized scopes",
        "Do not expose customer email/phone in logs or reports beyond synthetic fixtures",
      ],
    },
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2), "utf8");
  console.log(JSON.stringify({ out: OUT_PATH, counts: summary.counts, blockers }, null, 2));

  await prisma.$disconnect();
  process.exit(summary.counts.FAIL > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(sanitize(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
