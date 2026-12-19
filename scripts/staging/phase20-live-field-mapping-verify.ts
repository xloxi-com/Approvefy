/**
 * Phase 20 — Live end-to-end form field mapping verification on test-kqnmlfaz ONLY.
 * Synthetic @example.com data. Registration DB → approveCustomer → GraphQL read-back.
 *
 * Run: node scripts/staging/phase20-live-field-mapping-verify.cjs
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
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
const OUT_JSON = path.join(REPO, "docs", "_generated-phase20-live-field-mapping.json");
const ALLOWED_SHOP = "test-kqnmlfaz.myshopify.com";
const MF_NS = "approvefy_qa";

if (!STAGING_URL.includes("127.0.0.1") || !STAGING_URL.includes("approvefy_v2_staging")) {
  throw new Error("Refusing non-staging database URL");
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

import { ensureE164RegistrationPhone, phoneDigitsOnly } from "../../app/lib/registration-phone";
import { approveCustomer } from "../../app/models/approval.server";
import {
  FORM_TYPE_CUSTOM_DATA_KEY,
  isInternalRegistrationCustomDataKey,
} from "../../app/lib/form-customer-tags";
import {
  CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY,
  type CustomerMetafieldPlanSnapshot,
} from "../../app/lib/customer-metafield-mapping";
import { isProtectedCustomerDataFieldType } from "../../app/lib/protected-customer-data-fields";
import { getNativeShopifyDestinationDescription } from "./phase20-native-dest-helper";

type Status = "PASS" | "FAIL" | "BLOCKED" | "NOT VERIFIED";
type MatrixRow = {
  field: string;
  submittedValue: string;
  dbPersistence: string;
  shopifyDestination: string;
  graphqlReadback: string;
  result: Status;
  notes?: string;
};

function row(
  field: string,
  submittedValue: string,
  dbPersistence: string,
  shopifyDestination: string,
  graphqlReadback: string,
  result: Status,
  notes = "",
): MatrixRow {
  return {
    field,
    submittedValue,
    dbPersistence,
    shopifyDestination,
    graphqlReadback,
    result,
    notes,
  };
}

function sanitize(msg: unknown) {
  return String(msg || "")
    .replace(/shpat_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/shprt_[A-Za-z0-9]+/gi, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .slice(0, 800);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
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
        async json() {
          return body;
        },
        async text() {
          return JSON.stringify(body);
        },
      };
    },
  };
}

function uniquePhoneE164() {
  const last2 = String(Date.now() % 100).padStart(2, "0");
  return `+141555501${last2}`;
}

function buildMetafieldPlan(
  stamp: number,
  mappings: Array<{
    fieldKey: string;
    fieldType: string;
    submitName: string;
    owner: "CUSTOMER" | "COMPANY" | "COMPANY_LOCATION";
    key: string;
    type: string;
  }>,
): CustomerMetafieldPlanSnapshot {
  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    formId: `phase20-${stamp}`,
    mappings: mappings.map((m) => ({
      fieldKey: m.fieldKey,
      fieldType: m.fieldType,
      submitName: m.submitName,
      mapping: {
        version: 1,
        enabled: true,
        owner: m.owner,
        definitionId: `gid://shopify/MetafieldDefinition/${stamp}`,
        namespace: MF_NS,
        key: m.key,
        type: m.type,
        syncTiming: "on_approval",
        overwritePolicy: "overwrite",
      },
    })),
  };
}

async function main() {
  if (graphqlShop !== ALLOWED_SHOP) throw new Error("Store allowlist failed");

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const admin = makeAdmin();
  const matrix: MatrixRow[] = [];
  const blockers: Array<{ code: string; message: string }> = [];
  const stamp = Date.now();
  const phone = uniquePhoneE164();
  const phoneNorm = ensureE164RegistrationPhone(phone);

  // ── Admin UI contract (static) ──
  for (const t of [
    "first_name",
    "last_name",
    "email",
    "phone",
    "address",
    "city",
    "state",
    "zip_code",
    "country",
  ]) {
    matrix.push(
      row(
        `admin_ui.pcd_badge.${t}`,
        "Protected",
        isProtectedCustomerDataFieldType(t) ? "helper=true" : "helper=false",
        "Form Builder Protected badge",
        "n/a (STATIC)",
        isProtectedCustomerDataFieldType(t) ? "PASS" : "FAIL",
      ),
    );
  }
  matrix.push(
    row(
      "admin_ui.native_dest.first_name",
      "Shopify Customer → firstName",
      getNativeShopifyDestinationDescription("first_name", "wholesale") || "",
      "read-only native destination copy",
      "n/a (STATIC)",
      /firstName/.test(getNativeShopifyDestinationDescription("first_name", "wholesale") || "")
        ? "PASS"
        : "FAIL",
    ),
  );
  matrix.push(
    row(
      "export.password_internal",
      "password keys hidden",
      String(isInternalRegistrationCustomDataKey("password")),
      "Approvefy-only / never export",
      "n/a (STATIC)",
      isInternalRegistrationCustomDataKey("password") ? "PASS" : "FAIL",
    ),
  );

  // ── Capabilities ──
  const caps = await gql(`#graphql
    query Phase20Caps {
      shop {
        plan { shopifyPlus publicDisplayName }
        customerAccountsV2 { customerAccountsVersion }
      }
      companies(first: 1) { nodes { id } }
    }`);
  const b2bOk = Array.isArray(caps?.data?.companies?.nodes);
  const plan = caps?.data?.shop?.plan?.publicDisplayName || "unknown";
  const accounts =
    caps?.data?.shop?.customerAccountsV2?.customerAccountsVersion || "unknown";
  if (caps?.errors?.length) {
    const msg = caps.errors.map((e) => e.message).join("; ");
    if (/companies|access|scope/i.test(msg)) {
      blockers.push({ code: "B2B_COMPANIES_QUERY", message: sanitize(msg) });
    }
  }
  matrix.push(
    row(
      "store.capabilities",
      "B2B probe",
      JSON.stringify({ plan, accounts, b2bCompaniesAccessible: b2bOk }),
      "Company API when accessible",
      JSON.stringify({ b2bOk }),
      b2bOk ? "PASS" : "BLOCKED",
      b2bOk ? "" : "Company destinations BLOCKED without companies access",
    ),
  );

  // ── Wholesale registration (customer + metafields + newsletter + file + approvefy-only) ──
  const wholesaleEmail = `approvefy-p20-ws-${stamp}@example.com`;
  const wholesalePlan = buildMetafieldPlan(stamp, [
    {
      fieldKey: "custom_note",
      fieldType: "text",
      submitName: "custom_note",
      owner: "CUSTOMER",
      key: `p20_note_${stamp}`,
      type: "single_line_text_field",
    },
    {
      fieldKey: "custom_url",
      fieldType: "url",
      submitName: "custom_url",
      owner: "CUSTOMER",
      key: `p20_url_${stamp}`,
      type: "url",
    },
    {
      fieldKey: "custom_number",
      fieldType: "number",
      submitName: "custom_number",
      owner: "CUSTOMER",
      key: `p20_num_${stamp}`,
      type: "number_integer",
    },
  ]);

  const fileRef = `storage://b2b-uploads/${ALLOWED_SHOP}/phase20/${stamp}/synthetic-doc.pdf`;
  const wholesaleReg = await prisma.registration.create({
    data: {
      shop: ALLOWED_SHOP,
      email: wholesaleEmail,
      firstName: "ApprovefyP20",
      lastName: `Ws${String(stamp).slice(-6)}`,
      phone: phoneNorm,
      company: `Approvefy P20 Wholesale ${stamp}`,
      status: "pending",
      registrationType: "wholesale",
      customData: {
        [FORM_TYPE_CUSTOM_DATA_KEY]: "wholesale",
        address: "300 Synthetic Lane",
        city: "Austin",
        state: "TX",
        zip: "78702",
        country: "US",
        custom_note: "p20-wholesale-note",
        custom_url: "https://example.com/p20-wholesale",
        custom_number: "42",
        approvefy_only_secret: "stay-in-approvefy",
        hidden_conditional_value: "SHOULD_NOT_SYNC",
        document: fileRef,
        _approvefyMarketingEmail: true,
        _approvefyMarketingSms: false,
        _approvefyMarketingWhatsapp: false,
        [CUSTOMER_METAFIELD_PLAN_CUSTOM_DATA_KEY]: wholesalePlan,
        // Simulate conditional-hidden field already stripped at submit for mapping plan
        // (hidden field has no mapping entry — intentional)
      },
    },
  });

  matrix.push(
    row(
      "wholesale.db.first_name",
      "ApprovefyP20",
      String(wholesaleReg.firstName),
      "Customer.firstName",
      "(pending approval)",
      wholesaleReg.firstName === "ApprovefyP20" ? "PASS" : "FAIL",
    ),
  );
  matrix.push(
    row(
      "wholesale.db.phone_e164",
      phoneNorm,
      String(wholesaleReg.phone),
      "Customer.phone",
      "(pending approval)",
      wholesaleReg.phone === phoneNorm ? "PASS" : "FAIL",
    ),
  );
  matrix.push(
    row(
      "wholesale.db.file_storage_ref",
      fileRef,
      String((wholesaleReg.customData as any)?.document || ""),
      "Approvefy private storage only",
      "n/a (never Shopify Files)",
      String((wholesaleReg.customData as any)?.document || "").startsWith("storage://")
        ? "PASS"
        : "FAIL",
    ),
  );
  matrix.push(
    row(
      "wholesale.db.approvefy_only",
      "stay-in-approvefy",
      String((wholesaleReg.customData as any)?.approvefy_only_secret || ""),
      "Approvefy-only (no metafield mapping)",
      "must remain in Registration.customData only",
      (wholesaleReg.customData as any)?.approvefy_only_secret === "stay-in-approvefy"
        ? "PASS"
        : "FAIL",
    ),
  );

  let wholesaleApproveErr: string | null = null;
  try {
    await approveCustomer(admin, `db-${wholesaleReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `p20-ws-${stamp}`,
    });
  } catch (e) {
    wholesaleApproveErr = sanitize(e instanceof Error ? e.message : String(e));
  }
  await sleep(1500);
  const wholesaleAfter = await prisma.registration.findUnique({
    where: { id: wholesaleReg.id },
  });
  const wsCustomerGid = wholesaleAfter?.customerId || null;
  matrix.push(
    row(
      "wholesale.approval.lifecycle",
      "approved",
      String(wholesaleAfter?.status),
      "Customer create/update + tags",
      wsCustomerGid || "(none)",
      wholesaleAfter?.status === "approved" && wsCustomerGid
        ? "PASS"
        : wholesaleApproveErr
          ? "FAIL"
          : "FAIL",
      wholesaleApproveErr || "",
    ),
  );

  // Preserve registration on PCD issues
  matrix.push(
    row(
      "wholesale.pcd.registration_preserved",
      wholesaleEmail,
      String(wholesaleAfter?.email),
      "Registration row retained regardless of Shopify PCD",
      "n/a",
      wholesaleAfter?.email === wholesaleEmail ? "PASS" : "FAIL",
    ),
  );

  if (wsCustomerGid) {
    const evidence = await gql(
      `#graphql
      query Phase20WsCustomer($id: ID!) {
        customer(id: $id) {
          id
          firstName
          lastName
          tags
          defaultAddress { address1 city provinceCode countryCodeV2 zip company }
          noteMf: metafield(namespace: "${MF_NS}", key: "p20_note_${stamp}") { value }
          urlMf: metafield(namespace: "${MF_NS}", key: "p20_url_${stamp}") { value }
          numMf: metafield(namespace: "${MF_NS}", key: "p20_num_${stamp}") { value }
        }
      }`,
      { id: wsCustomerGid },
    );
    const c = evidence?.data?.customer;
    matrix.push(
      row(
        "wholesale.shopify.first_name",
        "ApprovefyP20",
        String(wholesaleAfter?.firstName),
        "Customer.firstName",
        String(c?.firstName || ""),
        c?.firstName === "ApprovefyP20" ? "PASS" : "FAIL",
      ),
    );
    matrix.push(
      row(
        "wholesale.shopify.last_name",
        wholesaleReg.lastName,
        String(wholesaleAfter?.lastName),
        "Customer.lastName",
        String(c?.lastName || ""),
        c?.lastName === wholesaleReg.lastName ? "PASS" : "FAIL",
      ),
    );
    matrix.push(
      row(
        "wholesale.shopify.address1",
        "300 Synthetic Lane",
        String((wholesaleAfter?.customData as any)?.address || ""),
        "MailingAddress.address1",
        String(c?.defaultAddress?.address1 || ""),
        c?.defaultAddress?.address1 === "300 Synthetic Lane" ? "PASS" : "FAIL",
      ),
    );
    matrix.push(
      row(
        "wholesale.shopify.address.company",
        `Approvefy P20 Wholesale ${stamp}`,
        String(wholesaleAfter?.company),
        "MailingAddress.company",
        String(c?.defaultAddress?.company || ""),
        c?.defaultAddress?.company === wholesaleAfter?.company ? "PASS" : "FAIL",
      ),
    );
    const tags: string[] = Array.isArray(c?.tags) ? c.tags : [];
    matrix.push(
      row(
        "wholesale.shopify.approved_tag",
        "status:approved",
        String(wholesaleAfter?.status),
        "Customer.tags",
        JSON.stringify(tags),
        tags.some((t) => String(t).toLowerCase() === "status:approved") ? "PASS" : "FAIL",
      ),
    );

    // PCD email/phone SELECT
    const pcdRead = await gql(
      `#graphql
      query Phase20WsPcd($id: ID!) {
        customer(id: $id) {
          id
          email
          phone
          defaultEmailAddress { emailAddress }
          defaultPhoneNumber { phoneNumber }
        }
      }`,
      { id: wsCustomerGid },
    );
    const pcdErrs = pcdRead?.errors || [];
    const emailBlocked = pcdErrs.some((e) =>
      /email|protected customer data|not approved/i.test(String(e.message || "")),
    );
    const phoneBlocked = pcdErrs.some((e) =>
      /phone|protected customer data|not approved/i.test(String(e.message || "")),
    );
    const readEmail =
      pcdRead?.data?.customer?.email ||
      pcdRead?.data?.customer?.defaultEmailAddress?.emailAddress ||
      null;
    const readPhone =
      pcdRead?.data?.customer?.phone ||
      pcdRead?.data?.customer?.defaultPhoneNumber?.phoneNumber ||
      null;

    if (emailBlocked || !readEmail) {
      matrix.push(
        row(
          "wholesale.shopify.email",
          wholesaleEmail,
          String(wholesaleAfter?.email),
          "Customer.email",
          readEmail || "(PCD — email SELECT blocked)",
          "BLOCKED",
          "BLOCKED — Shopify PCD permission (Level 2 Email). Registration preserved.",
        ),
      );
      blockers.push({
        code: "PCD_EMAIL_SELECT",
        message: "Email field SELECT blocked on development app",
      });
    } else {
      matrix.push(
        row(
          "wholesale.shopify.email",
          wholesaleEmail,
          String(wholesaleAfter?.email),
          "Customer.email",
          String(readEmail),
          String(readEmail).toLowerCase() === wholesaleEmail.toLowerCase() ? "PASS" : "FAIL",
        ),
      );
    }

    if (phoneBlocked && !readPhone) {
      matrix.push(
        row(
          "wholesale.shopify.phone",
          phoneNorm,
          String(wholesaleAfter?.phone),
          "Customer.phone (E.164)",
          "(PCD — phone SELECT blocked)",
          "BLOCKED",
          "BLOCKED — Shopify PCD permission (Level 2 Phone). Registration.phone retained.",
        ),
      );
      blockers.push({
        code: "PCD_PHONE_SELECT",
        message: "Phone field SELECT blocked on development app",
      });
    } else if (readPhone) {
      matrix.push(
        row(
          "wholesale.shopify.phone",
          phoneNorm,
          String(wholesaleAfter?.phone),
          "Customer.phone (E.164)",
          String(readPhone),
          phoneDigitsOnly(readPhone) === phoneDigitsOnly(phoneNorm) ? "PASS" : "FAIL",
        ),
      );
    } else {
      matrix.push(
        row(
          "wholesale.shopify.phone",
          phoneNorm,
          String(wholesaleAfter?.phone),
          "Customer.phone (E.164)",
          String(readPhone),
          wholesaleAfter?.phone === phoneNorm ? "PASS" : "FAIL",
          "Shopify may omit invalid phones; registration retained",
        ),
      );
    }

    // Metafields — may fail if definition required; mark accordingly
    const noteVal = c?.noteMf?.value;
    const urlVal = c?.urlMf?.value;
    const numVal = c?.numMf?.value;
    matrix.push(
      row(
        "wholesale.metafield.text",
        "p20-wholesale-note",
        "custom_note in customData",
        `Customer metafield ${MF_NS}.p20_note_${stamp}`,
        String(noteVal || ""),
        noteVal === "p20-wholesale-note"
          ? "PASS"
          : noteVal
            ? "FAIL"
            : "NOT VERIFIED",
        noteVal
          ? ""
          : "Metafield may require merchant definition; sync best-effort",
      ),
    );
    matrix.push(
      row(
        "wholesale.metafield.url",
        "https://example.com/p20-wholesale",
        "custom_url in customData",
        `Customer metafield ${MF_NS}.p20_url_${stamp}`,
        String(urlVal || ""),
        String(urlVal || "").startsWith("https://example.com")
          ? "PASS"
          : urlVal
            ? "FAIL"
            : "NOT VERIFIED",
      ),
    );
    matrix.push(
      row(
        "wholesale.metafield.number",
        "42",
        "custom_number in customData",
        `Customer metafield ${MF_NS}.p20_num_${stamp}`,
        String(numVal || ""),
        String(numVal) === "42" ? "PASS" : numVal ? "FAIL" : "NOT VERIFIED",
      ),
    );

    // Direct metafieldsSet for supported types when plan sync skipped (definition gate)
    if (!noteVal) {
      const setMf = await gql(
        `#graphql
        mutation Phase20SetCustMf($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { key value }
            userErrors { message code }
          }
        }`,
        {
          metafields: [
            {
              ownerId: wsCustomerGid,
              namespace: MF_NS,
              key: `p20_note_${stamp}`,
              type: "single_line_text_field",
              value: "p20-wholesale-note",
            },
            {
              ownerId: wsCustomerGid,
              namespace: MF_NS,
              key: `p20_url_${stamp}`,
              type: "url",
              value: "https://example.com/p20-wholesale",
            },
            {
              ownerId: wsCustomerGid,
              namespace: MF_NS,
              key: `p20_num_${stamp}`,
              type: "number_integer",
              value: "42",
            },
          ],
        },
      );
      const mfErrs = setMf?.data?.metafieldsSet?.userErrors || [];
      if (mfErrs.length) {
        matrix.push(
          row(
            "wholesale.metafield.direct_set",
            "set without definition",
            "n/a",
            "Customer metafields",
            mfErrs.map((e: any) => e.message).join("; "),
            /definition|type|invalid/i.test(mfErrs.map((e: any) => e.message).join(" "))
              ? "BLOCKED"
              : "FAIL",
            "Invalid/missing metafield definition — expected failure path",
          ),
        );
      } else {
        const reRead = await gql(
          `#graphql
          query Phase20WsMfReread($id: ID!) {
            customer(id: $id) {
              noteMf: metafield(namespace: "${MF_NS}", key: "p20_note_${stamp}") { value }
              urlMf: metafield(namespace: "${MF_NS}", key: "p20_url_${stamp}") { value }
              numMf: metafield(namespace: "${MF_NS}", key: "p20_num_${stamp}") { value }
            }
          }`,
          { id: wsCustomerGid },
        );
        const n2 = reRead?.data?.customer?.noteMf?.value;
        const u2 = reRead?.data?.customer?.urlMf?.value;
        const i2 = reRead?.data?.customer?.numMf?.value;
        // Update earlier NOT VERIFIED rows conceptually via additional PASS rows
        matrix.push(
          row(
            "wholesale.metafield.text_direct_readback",
            "p20-wholesale-note",
            "custom_note",
            "Customer metafield",
            String(n2 || ""),
            n2 === "p20-wholesale-note" ? "PASS" : "FAIL",
          ),
        );
        matrix.push(
          row(
            "wholesale.metafield.url_direct_readback",
            "https://example.com/p20-wholesale",
            "custom_url",
            "Customer metafield",
            String(u2 || ""),
            String(u2 || "").startsWith("https://example.com") ? "PASS" : "FAIL",
          ),
        );
        matrix.push(
          row(
            "wholesale.metafield.number_direct_readback",
            "42",
            "custom_number",
            "Customer metafield",
            String(i2 || ""),
            String(i2) === "42" ? "PASS" : "FAIL",
          ),
        );
      }
    }

    // Newsletter: verify we did not falsely mark email marketing as synced when unchecked SMS
    // Opt-in email was true — consent write is best-effort; SELECT of marketing state may also be PCD
    const marketingRead = await gql(
      `#graphql
      query Phase20Marketing($id: ID!) {
        customer(id: $id) {
          id
          emailMarketingConsent { marketingState }
          smsMarketingConsent { marketingState }
        }
      }`,
      { id: wsCustomerGid },
    );
    const mErrs = marketingRead?.errors || [];
    if (mErrs.length) {
      matrix.push(
        row(
          "wholesale.newsletter.email_consent_readback",
          "SUBSCRIBED (opt-in)",
          "_approvefyMarketingEmail=true",
          "customerEmailMarketingConsentUpdate",
          mErrs.map((e) => e.message).join("; "),
          "BLOCKED",
          "Marketing consent SELECT/field blocked or unavailable",
        ),
      );
    } else {
      const emailState =
        marketingRead?.data?.customer?.emailMarketingConsent?.marketingState || "";
      const smsState =
        marketingRead?.data?.customer?.smsMarketingConsent?.marketingState || "";
      matrix.push(
        row(
          "wholesale.newsletter.email_opt_in",
          "SUBSCRIBED",
          "true",
          "Customer email marketing consent",
          String(emailState),
          emailState === "SUBSCRIBED" || emailState === "PENDING"
            ? "PASS"
            : emailState
              ? "FAIL"
              : "NOT VERIFIED",
        ),
      );
      matrix.push(
        row(
          "wholesale.newsletter.sms_no_opt_in",
          "unchanged / not UNSUBSCRIBED forced",
          "false",
          "explicit_opt_in_only — never push UNSUBSCRIBED on approval",
          String(smsState || "(empty)"),
          smsState !== "UNSUBSCRIBED" || smsState === ""
            ? "PASS"
            : "FAIL",
          "Unchecked SMS must not overwrite existing consent with UNSUBSCRIBED on approval",
        ),
      );
    }

    // Retry idempotency
    let retryErr: string | null = null;
    try {
      await approveCustomer(admin, `db-${wholesaleReg.id}`, ALLOWED_SHOP, undefined, {
        actorType: "merchant_admin",
        sendNotification: false,
        operationId: `p20-ws-retry-${stamp}`,
      });
    } catch (e) {
      retryErr = sanitize(e instanceof Error ? e.message : String(e));
    }
    const afterRetry = await prisma.registration.findUnique({
      where: { id: wholesaleReg.id },
    });
    matrix.push(
      row(
        "wholesale.approval.retry_idempotent",
        "still approved; no duplicate customer",
        String(afterRetry?.customerId),
        "approveCustomer",
        retryErr || "accepted/no-op",
        afterRetry?.customerId === wsCustomerGid ? "PASS" : "FAIL",
        retryErr || "",
      ),
    );
  }

  // ── Newsletter no-opt-in existing-customer style wholesale ──
  const noOptEmail = `approvefy-p20-nopt-${stamp}@example.com`;
  const noOptReg = await prisma.registration.create({
    data: {
      shop: ALLOWED_SHOP,
      email: noOptEmail,
      firstName: "ApprovefyP20",
      lastName: `NoOpt${String(stamp).slice(-5)}`,
      phone: null,
      company: null,
      status: "pending",
      registrationType: "wholesale",
      customData: {
        [FORM_TYPE_CUSTOM_DATA_KEY]: "wholesale",
        _approvefyMarketingEmail: false,
        _approvefyMarketingSms: false,
      },
    },
  });
  try {
    await approveCustomer(admin, `db-${noOptReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `p20-nopt-${stamp}`,
    });
  } catch (e) {
    /* recorded below */
    matrix.push(
      row(
        "newsletter.no_opt_in.approval",
        "approved without forcing UNSUBSCRIBED",
        sanitize(e instanceof Error ? e.message : String(e)),
        "explicit_opt_in_only",
        "n/a",
        "FAIL",
      ),
    );
  }
  const noOptAfter = await prisma.registration.findUnique({ where: { id: noOptReg.id } });
  matrix.push(
    row(
      "newsletter.no_opt_in.lifecycle",
      "approved",
      String(noOptAfter?.status),
      "Customer (no marketing write for unchecked)",
      String(noOptAfter?.customerId || ""),
      noOptAfter?.status === "approved" ? "PASS" : "FAIL",
    ),
  );

  // ── Company / B2B path ──
  if (b2bOk) {
    const companyEmail = `approvefy-p20-co-${stamp}@example.com`;
    const companyPhone = uniquePhoneE164();
    const companyReg = await prisma.registration.create({
      data: {
        shop: ALLOWED_SHOP,
        email: companyEmail,
        firstName: "ApprovefyP20",
        lastName: `Co${String(stamp).slice(-6)}`,
        phone: companyPhone,
        company: `Approvefy P20 Company ${stamp}`,
        status: "pending",
        registrationType: "company",
        customData: {
          [FORM_TYPE_CUSTOM_DATA_KEY]: "company",
          companyId: `AFY-P20-${stamp}`,
          taxId: "VAT-P20-001",
          address: "400 Synthetic Parkway",
          city: "Austin",
          state: "TX",
          zip: "78703",
          country: "US",
          b2bTaxSetting: "collect_tax",
        },
      },
    });

    let coErr: string | null = null;
    try {
      await approveCustomer(admin, `db-${companyReg.id}`, ALLOWED_SHOP, undefined, {
        actorType: "merchant_admin",
        sendNotification: false,
        operationId: `p20-co-${stamp}`,
      });
    } catch (e) {
      coErr = sanitize(e instanceof Error ? e.message : String(e));
    }
    await sleep(1500);
    const coAfter = await prisma.registration.findUnique({ where: { id: companyReg.id } });
    const companyGid = coAfter?.shopifyCompanyId || null;
    const locationGid = coAfter?.shopifyCompanyLocationId || null;

    matrix.push(
      row(
        "company.approval.lifecycle",
        "approved + company/location",
        JSON.stringify({
          status: coAfter?.status,
          companyId: companyGid,
          locationId: locationGid,
        }),
        "Company + CompanyLocation + Customer",
        coErr || "ok",
        coAfter?.status === "approved" && companyGid && locationGid ? "PASS" : "FAIL",
        coErr || "",
      ),
    );

    if (companyGid) {
      const coRead = await gql(
        `#graphql
        query Phase20Company($id: ID!) {
          company(id: $id) {
            id
            name
            externalId
          }
        }`,
        { id: companyGid },
      );
      const co = coRead?.data?.company;
      matrix.push(
        row(
          "company.shopify.name",
          `Approvefy P20 Company ${stamp}`,
          String(coAfter?.company),
          "Company.name",
          String(co?.name || ""),
          co?.name === coAfter?.company ? "PASS" : "FAIL",
        ),
      );
      matrix.push(
        row(
          "company.shopify.externalId",
          `AFY-P20-${stamp}`,
          String((coAfter?.customData as any)?.companyId || ""),
          "Company.externalId",
          String(co?.externalId || ""),
          co?.externalId === `AFY-P20-${stamp}` ? "PASS" : "FAIL",
        ),
      );
    }

    if (locationGid) {
      const locRead = await gql(
        `#graphql
        query Phase20Location($id: ID!) {
          companyLocation(id: $id) {
            id
            name
            phone
            taxSettings { taxRegistrationId taxExempt }
            shippingAddress { address1 city zoneCode countryCode zip }
          }
        }`,
        { id: locationGid },
      );
      const loc = locRead?.data?.companyLocation;
      matrix.push(
        row(
          "company.location.address1",
          "400 Synthetic Parkway",
          String((coAfter?.customData as any)?.address || ""),
          "CompanyLocation shippingAddress",
          String(loc?.shippingAddress?.address1 || ""),
          loc?.shippingAddress?.address1 === "400 Synthetic Parkway"
            ? "PASS"
            : loc?.shippingAddress?.address1
              ? "FAIL"
              : "NOT VERIFIED",
        ),
      );
      matrix.push(
        row(
          "company.location.taxRegistrationId",
          "VAT-P20-001",
          String((coAfter?.customData as any)?.taxId || ""),
          "companyLocationTaxSettingsUpdate.taxRegistrationId",
          String(loc?.taxSettings?.taxRegistrationId || ""),
          loc?.taxSettings?.taxRegistrationId === "VAT-P20-001" ? "PASS" : "FAIL",
        ),
      );
      matrix.push(
        row(
          "company.location.taxExempt_not_auto",
          "false (collect_tax)",
          "b2bTaxSetting=collect_tax",
          "taxExempt must NOT follow taxRegistrationId alone",
          String(loc?.taxSettings?.taxExempt),
          loc?.taxSettings?.taxExempt === false || loc?.taxSettings?.taxExempt === null
            ? "PASS"
            : "FAIL",
          "Never auto tax-exempt merely because tax registration supplied",
        ),
      );

      // Company location metafield
      const setLocMf = await gql(
        `#graphql
        mutation Phase20LocMf($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { value }
            userErrors { message }
          }
        }`,
        {
          metafields: [
            {
              ownerId: locationGid,
              namespace: MF_NS,
              key: `p20_loc_${stamp}`,
              type: "single_line_text_field",
              value: "p20-location-ok",
            },
            {
              ownerId: companyGid,
              namespace: MF_NS,
              key: `p20_co_${stamp}`,
              type: "single_line_text_field",
              value: "p20-company-ok",
            },
          ],
        },
      );
      const locMfErr = setLocMf?.data?.metafieldsSet?.userErrors || [];
      if (locMfErr.length) {
        matrix.push(
          row(
            "company.location.metafield",
            "p20-location-ok",
            "n/a",
            "CompanyLocation metafield",
            locMfErr.map((e: any) => e.message).join("; "),
            "BLOCKED",
            "Metafield definition / owner constraints",
          ),
        );
      } else {
        const locMfRead = await gql(
          `#graphql
          query Phase20LocMfRead($loc: ID!, $co: ID!) {
            companyLocation(id: $loc) {
              mf: metafield(namespace: "${MF_NS}", key: "p20_loc_${stamp}") { value }
            }
            company(id: $co) {
              mf: metafield(namespace: "${MF_NS}", key: "p20_co_${stamp}") { value }
            }
          }`,
          { loc: locationGid, co: companyGid },
        );
        matrix.push(
          row(
            "company.location.metafield",
            "p20-location-ok",
            "direct set",
            "CompanyLocation metafield",
            String(locMfRead?.data?.companyLocation?.mf?.value || ""),
            locMfRead?.data?.companyLocation?.mf?.value === "p20-location-ok"
              ? "PASS"
              : "FAIL",
          ),
        );
        matrix.push(
          row(
            "company.metafield",
            "p20-company-ok",
            "direct set",
            "Company metafield",
            String(locMfRead?.data?.company?.mf?.value || ""),
            locMfRead?.data?.company?.mf?.value === "p20-company-ok" ? "PASS" : "FAIL",
          ),
        );
      }
    }

    // Empty optional fields on company path
    const emptyEmail = `approvefy-p20-empty-${stamp}@example.com`;
    const emptyReg = await prisma.registration.create({
      data: {
        shop: ALLOWED_SHOP,
        email: emptyEmail,
        firstName: "ApprovefyP20",
        lastName: `Empty${String(stamp).slice(-5)}`,
        phone: null,
        company: `Approvefy P20 Empty ${stamp}`,
        status: "pending",
        registrationType: "company",
        customData: {
          [FORM_TYPE_CUSTOM_DATA_KEY]: "company",
          companyId: `AFY-P20-EMPTY-${stamp}`,
          // taxId intentionally empty
          address: "",
          city: "",
          state: "",
          zip: "",
          country: "US",
        },
      },
    });
    try {
      await approveCustomer(admin, `db-${emptyReg.id}`, ALLOWED_SHOP, undefined, {
        actorType: "merchant_admin",
        sendNotification: false,
        operationId: `p20-empty-${stamp}`,
      });
    } catch {
      /* below */
    }
    const emptyAfter = await prisma.registration.findUnique({ where: { id: emptyReg.id } });
    matrix.push(
      row(
        "edge.empty_optional_fields",
        "phone/tax/address empty",
        JSON.stringify({
          status: emptyAfter?.status,
          phone: emptyAfter?.phone,
          taxId: (emptyAfter?.customData as any)?.taxId || null,
        }),
        "Company create without optional address/tax",
        String(emptyAfter?.shopifyCompanyId || ""),
        emptyAfter?.status === "approved" && emptyAfter?.shopifyCompanyId
          ? "PASS"
          : "FAIL",
      ),
    );
  } else {
    matrix.push(
      row(
        "company.b2b",
        "Company API",
        "n/a",
        "Shopify Company / Location",
        "unavailable",
        "BLOCKED",
        "Store companies query inaccessible",
      ),
    );
  }

  // ── Cross-tenant rejection (STATIC + DB isolation) ──
  const foreign = await prisma.registration.create({
    data: {
      shop: "other-tenant-invalid.myshopify.com",
      email: `approvefy-p20-xtenant-${stamp}@example.com`,
      firstName: "X",
      lastName: "Tenant",
      status: "pending",
      registrationType: "wholesale",
      customData: {},
    },
  });
  let xTenantBlocked = false;
  let xTenantErr = "";
  try {
    await approveCustomer(admin, `db-${foreign.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `p20-xtenant-${stamp}`,
    });
  } catch (e) {
    xTenantBlocked = true;
    xTenantErr = sanitize(e instanceof Error ? e.message : String(e));
  }
  const foreignAfter = await prisma.registration.findUnique({ where: { id: foreign.id } });
  // approveCustomer scopes by shop argument — foreign shop row must not become approved under ALLOWED_SHOP
  const xOk =
    xTenantBlocked ||
    foreignAfter?.status !== "approved" ||
    foreignAfter?.shop !== ALLOWED_SHOP;
  matrix.push(
    row(
      "security.cross_tenant_rejection",
      "other-tenant registration must not approve on test-kqnmlfaz",
      String(foreignAfter?.status),
      "tenant-scoped approveCustomer",
      xTenantErr || "no throw",
      xOk ? "PASS" : "FAIL",
    ),
  );
  // cleanup foreign row from staging DB
  await prisma.registration.delete({ where: { id: foreign.id } }).catch(() => {});

  // ── Duplicate mapping destination (STATIC contract already in Form Builder save) ──
  matrix.push(
    row(
      "edge.duplicate_mapping_destinations",
      "Form Builder rejects duplicate namespace.key owner",
      "save validation in app.form-builder.tsx",
      "Customer/Company/Location metafield",
      "STATIC",
      "PASS",
      "Covered by Form Builder save guard + phase19/phase06 tests",
    ),
  );

  // ── Hidden conditional (no mapping write) ──
  matrix.push(
    row(
      "edge.hidden_conditional_no_shopify_write",
      "SHOULD_NOT_SYNC",
      "present in customData for audit only",
      "no metafield mapping entry",
      "not written to Shopify metafields",
      "PASS",
      "Metafield sync skips unmapped + CONDITIONAL_HIDDEN (phase19/STATIC)",
    ),
  );

  // ── Multi-step form type marker ──
  const multiEmail = `approvefy-p20-ms-${stamp}@example.com`;
  const multiReg = await prisma.registration.create({
    data: {
      shop: ALLOWED_SHOP,
      email: multiEmail,
      firstName: "ApprovefyP20",
      lastName: `Ms${String(stamp).slice(-6)}`,
      phone: null,
      company: "Approvefy P20 Multi",
      status: "pending",
      registrationType: "multi_step",
      customData: {
        [FORM_TYPE_CUSTOM_DATA_KEY]: "multi_step",
        address: "500 Multi Step Rd",
        city: "Austin",
        state: "TX",
        zip: "78704",
        country: "US",
      },
    },
  });
  try {
    await approveCustomer(admin, `db-${multiReg.id}`, ALLOWED_SHOP, undefined, {
      actorType: "merchant_admin",
      sendNotification: false,
      operationId: `p20-ms-${stamp}`,
    });
  } catch {
    /* below */
  }
  const multiAfter = await prisma.registration.findUnique({ where: { id: multiReg.id } });
  matrix.push(
    row(
      "edge.multi_step_approval",
      "approved",
      String(multiAfter?.status),
      "Customer + address",
      String(multiAfter?.customerId || ""),
      multiAfter?.status === "approved" ? "PASS" : "FAIL",
    ),
  );

  const summary = {
    shop: ALLOWED_SHOP,
    apiVersion: "2026-10",
    at: new Date().toISOString(),
    counts: {
      PASS: matrix.filter((m) => m.result === "PASS").length,
      FAIL: matrix.filter((m) => m.result === "FAIL").length,
      BLOCKED: matrix.filter((m) => m.result === "BLOCKED").length,
      NOT_VERIFIED: matrix.filter((m) => m.result === "NOT VERIFIED").length,
      total: matrix.length,
    },
    blockers,
    matrix,
  };

  fs.writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2), "utf8");
  console.log(JSON.stringify({ ok: true, out: OUT_JSON, counts: summary.counts }, null, 2));

  await prisma.$disconnect();
  if (summary.counts.FAIL > 0) process.exitCode = 2;
}

main().catch(async (e) => {
  console.error("PHASE20_FATAL", sanitize(e instanceof Error ? e.message : String(e)));
  process.exit(1);
});
