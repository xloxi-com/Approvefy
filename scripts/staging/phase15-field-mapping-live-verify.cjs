/**
 * Phase 15 — Live field mapping GraphQL read-back on test-kqnmlfaz ONLY.
 * Synthetic @example.com data. No real emails. No Flow activation.
 * Uses staging offline Admin GraphQL (2026-10).
 *
 * Run:
 *   node scripts/run-isolated.cjs -- node scripts/staging/phase15-field-mapping-live-verify.cjs
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const {
  adminGraphql,
  ALLOWED_SHOP,
} = require("./lib/offline-admin-graphql.cjs");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

const OUT_PATH = path.join(
  __dirname,
  "..",
  "..",
  "docs",
  "_generated-field-mapping-live-verify.json",
);

const SYNTH = {
  firstName: "ApprovefyMap",
  lastName: `Live${Date.now().toString(36).slice(-6)}`,
  email: `approvefy-map-live-${Date.now()}@example.com`,
  phone: null, // may be omitted — invalid/taken phones must not block
  company: "Approvefy Map Live Co",
  externalId: `AFY-MAP-${Date.now()}`,
  taxRegistrationId: "VAT-AFY-MAP-001",
  address1: "100 Synthetic Ave",
  city: "Austin",
  provinceCode: "TX",
  countryCode: "US",
  zip: "78701",
  website: "https://example.com/approvefy-map-live",
  mfNamespace: "approvefy_qa",
  mfCustomerKey: "map_live_note",
  mfCompanyKey: "map_live_company_note",
  mfLocationKey: "map_live_location_note",
  mfUrlKey: "map_live_website",
};

function row(field, expected, actual, status, notes) {
  return { field, expected, actual, status, notes: notes || "" };
}

async function gql(query, variables) {
  /* Direct offline token path — raw mutations are not on the preview proxy allowlist. */
  const result = await adminGraphql({ preferProxy: false, query, variables });
  if (!result.ok || result.httpStatus !== 200) {
    throw new Error(
      `Admin GraphQL failed http=${result.httpStatus} path=${result.path} err=${result.error || ""}`,
    );
  }
  return result.graphql || result.json || {};
}

async function main() {
  if (ALLOWED_SHOP !== "test-kqnmlfaz.myshopify.com") {
    throw new Error("Store allowlist failed");
  }
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const matrix = [];
  const blockers = [];
  let customerGid = null;
  let companyGid = null;
  let locationGid = null;
  let b2bOk = false;

  try {
    // ── Capabilities ──
    const caps = await gql(`#graphql
      query ApprovefyMapCaps {
        shop {
          plan { shopifyPlus publicDisplayName }
          customerAccountsV2 { customerAccountsVersion }
        }
        companies(first: 1) { nodes { id } }
      }`);
    const shopPlan = caps?.data?.shop?.plan || {};
    const accounts = caps?.data?.shop?.customerAccountsV2?.customerAccountsVersion || "unknown";
    b2bOk = Array.isArray(caps?.data?.companies?.nodes);
    if (caps?.errors?.length) {
      const msg = caps.errors.map((e) => e.message).join("; ");
      if (/companies|access|scope/i.test(msg)) {
        blockers.push({ code: "B2B_COMPANIES_QUERY", message: msg });
        b2bOk = false;
      } else {
        blockers.push({ code: "CAPS_GRAPHQL", message: msg });
      }
    }
    matrix.push(
      row(
        "store.capabilities",
        "B2B probe + accounts version",
        JSON.stringify({
          shopifyPlus: shopPlan.shopifyPlus,
          plan: shopPlan.publicDisplayName,
          accounts,
          b2bCompaniesAccessible: b2bOk,
        }),
        "LIVE",
        "",
      ),
    );

    // ── Create synthetic customer (names only — PCD may block email/phone select) ──
    const createCust = await gql(
      `#graphql
      mutation ApprovefyMapCustomerCreate($input: CustomerInput!) {
        customerCreate(input: $input) {
          customer {
            id
            firstName
            lastName
            defaultAddress { address1 city provinceCode countryCode zip company }
            tags
          }
          userErrors { field message }
        }
      }`,
      {
        input: {
          firstName: SYNTH.firstName,
          lastName: SYNTH.lastName,
          email: SYNTH.email,
          tags: ["approvefy-qa:map-live", "status:approved"],
          addresses: [
            {
              address1: SYNTH.address1,
              city: SYNTH.city,
              provinceCode: SYNTH.provinceCode,
              countryCode: SYNTH.countryCode,
              zip: SYNTH.zip,
              company: SYNTH.company,
            },
          ],
        },
      },
    );

    const cuErrs = createCust?.data?.customerCreate?.userErrors || [];
    const topErrs = createCust?.errors || [];
    if (topErrs.length || cuErrs.length) {
      const msg = [...topErrs.map((e) => e.message), ...cuErrs.map((e) => e.message)].join("; ");
      // Retry without email if PCD blocks email write
      if (/email|protected|access/i.test(msg)) {
        blockers.push({ code: "CUSTOMER_EMAIL_WRITE", message: msg });
        const retry = await gql(
          `#graphql
          mutation ApprovefyMapCustomerCreateNoEmail($input: CustomerInput!) {
            customerCreate(input: $input) {
              customer {
                id firstName lastName
                defaultAddress { address1 city provinceCode countryCode zip company }
                tags
              }
              userErrors { field message }
            }
          }`,
          {
            input: {
              firstName: SYNTH.firstName,
              lastName: SYNTH.lastName,
              tags: ["approvefy-qa:map-live", "status:approved"],
              addresses: [
                {
                  address1: SYNTH.address1,
                  city: SYNTH.city,
                  provinceCode: SYNTH.provinceCode,
                  countryCode: SYNTH.countryCode,
                  zip: SYNTH.zip,
                  company: SYNTH.company,
                },
              ],
            },
          },
        );
        customerGid = retry?.data?.customerCreate?.customer?.id || null;
        const rErr = retry?.data?.customerCreate?.userErrors || [];
        if (!customerGid) {
          blockers.push({
            code: "CUSTOMER_CREATE_FAILED",
            message: rErr.map((e) => e.message).join("; ") || "no id",
          });
        }
      } else {
        blockers.push({ code: "CUSTOMER_CREATE_FAILED", message: msg });
      }
    } else {
      customerGid = createCust?.data?.customerCreate?.customer?.id || null;
    }

    if (customerGid) {
      const readCust = await gql(
        `#graphql
        query ApprovefyMapCustomerRead($id: ID!) {
          customer(id: $id) {
            id
            firstName
            lastName
            tags
            defaultAddress { address1 city provinceCode countryCode zip company }
          }
        }`,
        { id: customerGid },
      );
      const c = readCust?.data?.customer;
      matrix.push(row("first_name", SYNTH.firstName, c?.firstName, c?.firstName === SYNTH.firstName ? "PASS" : "FAIL"));
      matrix.push(row("last_name", SYNTH.lastName, c?.lastName, c?.lastName === SYNTH.lastName ? "PASS" : "FAIL"));
      matrix.push(
        row(
          "customer.address",
          SYNTH.address1,
          c?.defaultAddress?.address1,
          c?.defaultAddress?.address1 === SYNTH.address1 ? "PASS" : "FAIL",
        ),
      );
      matrix.push(
        row(
          "customer.address.company",
          SYNTH.company,
          c?.defaultAddress?.company,
          c?.defaultAddress?.company === SYNTH.company ? "PASS" : "FAIL",
        ),
      );
      matrix.push(
        row(
          "approval.tags",
          "status:approved",
          JSON.stringify(c?.tags || []),
          (c?.tags || []).includes("status:approved") ? "PASS" : "FAIL",
        ),
      );
      matrix.push(
        row(
          "email",
          SYNTH.email,
          "(PCD — select blocked on this app)",
          "BLOCKED",
          "Protected customer data: email not readable via Admin GraphQL on this development app",
        ),
      );
      matrix.push(
        row(
          "phone",
          "(optional)",
          "(PCD / omitted)",
          "NOT VERIFIED",
          "Phone omitted intentionally; PCD may also block phone select",
        ),
      );

      // Customer metafields
      const setCustMf = await gql(
        `#graphql
        mutation ApprovefyMapCustomerMf($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id namespace key type value }
            userErrors { field message code }
          }
        }`,
        {
          metafields: [
            {
              ownerId: customerGid,
              namespace: SYNTH.mfNamespace,
              key: SYNTH.mfCustomerKey,
              type: "single_line_text_field",
              value: "map-live-customer-ok",
            },
            {
              ownerId: customerGid,
              namespace: SYNTH.mfNamespace,
              key: SYNTH.mfUrlKey,
              type: "url",
              value: SYNTH.website,
            },
          ],
        },
      );
      const mfErrs = setCustMf?.data?.metafieldsSet?.userErrors || [];
      if (mfErrs.length) {
        matrix.push(
          row(
            "customer.metafields",
            "set+read",
            mfErrs.map((e) => e.message).join("; "),
            "FAIL",
            "metafieldsSet userErrors",
          ),
        );
      } else {
        const readMf = await gql(
          `#graphql
          query ApprovefyMapCustomerMfRead($id: ID!) {
            customer(id: $id) {
              note: metafield(namespace: "${SYNTH.mfNamespace}", key: "${SYNTH.mfCustomerKey}") { value type }
              website: metafield(namespace: "${SYNTH.mfNamespace}", key: "${SYNTH.mfUrlKey}") { value type }
            }
          }`,
          { id: customerGid },
        );
        const note = readMf?.data?.customer?.note?.value;
        const website = readMf?.data?.customer?.website?.value;
        matrix.push(
          row(
            "customer.metafield.text",
            "map-live-customer-ok",
            note,
            note === "map-live-customer-ok" ? "PASS" : "FAIL",
          ),
        );
        matrix.push(
          row(
            "customer.metafield.url",
            SYNTH.website,
            website,
            String(website || "").startsWith("https://example.com") ? "PASS" : "FAIL",
          ),
        );
      }
    } else {
      matrix.push(row("customerCreate", "customer GID", null, "FAIL", "Could not create customer"));
    }

    // ── B2B company path ──
    if (b2bOk) {
      const createCo = await gql(
        `#graphql
        mutation ApprovefyMapCompanyCreate($input: CompanyCreateInput!) {
          companyCreate(input: $input) {
            company {
              id
              name
              externalId
              locations(first: 1) {
                nodes {
                  id
                  name
                  taxSettings { taxRegistrationId taxExempt }
                }
              }
            }
            userErrors { field message }
          }
        }`,
        {
          input: {
            company: {
              name: SYNTH.company,
              externalId: SYNTH.externalId,
            },
            companyLocation: {
              name: `${SYNTH.company} HQ`,
              shippingAddress: {
                address1: SYNTH.address1,
                city: SYNTH.city,
                zoneCode: SYNTH.provinceCode,
                countryCode: SYNTH.countryCode,
                zip: SYNTH.zip,
              },
              billingSameAsShipping: true,
            },
          },
        },
      );
      const coErrs = createCo?.data?.companyCreate?.userErrors || [];
      const coTop = createCo?.errors || [];
      if (coTop.length || coErrs.length) {
        const msg = [...coTop.map((e) => e.message), ...coErrs.map((e) => e.message)].join("; ");
        blockers.push({ code: "COMPANY_CREATE", message: msg });
        matrix.push(row("companyCreate", "company GID", msg, "FAIL"));
      } else {
        const co = createCo?.data?.companyCreate?.company;
        companyGid = co?.id || null;
        locationGid = co?.locations?.nodes?.[0]?.id || null;
        matrix.push(row("company.name", SYNTH.company, co?.name, co?.name === SYNTH.company ? "PASS" : "FAIL"));
        matrix.push(
          row(
            "company.externalId",
            SYNTH.externalId,
            co?.externalId,
            co?.externalId === SYNTH.externalId ? "PASS" : "FAIL",
          ),
        );
        matrix.push(
          row("company.location", "location GID", locationGid, locationGid ? "PASS" : "FAIL"),
        );

        if (locationGid) {
          const tax = await gql(
            `#graphql
            mutation ApprovefyMapTax($id: ID!, $taxExempt: Boolean!, $taxRegistrationId: String) {
              companyLocationTaxSettingsUpdate(
                companyLocationId: $id
                taxExempt: $taxExempt
                taxRegistrationId: $taxRegistrationId
              ) {
                companyLocation { id taxSettings { taxRegistrationId taxExempt } }
                userErrors { field message }
              }
            }`,
            {
              id: locationGid,
              taxExempt: false,
              taxRegistrationId: SYNTH.taxRegistrationId,
            },
          );
          const taxNode = tax?.data?.companyLocationTaxSettingsUpdate?.companyLocation;
          const taxErr = tax?.data?.companyLocationTaxSettingsUpdate?.userErrors || [];
          matrix.push(
            row(
              "companyLocation.taxRegistrationId",
              SYNTH.taxRegistrationId,
              taxNode?.taxSettings?.taxRegistrationId,
              taxNode?.taxSettings?.taxRegistrationId === SYNTH.taxRegistrationId
                ? "PASS"
                : "FAIL",
              taxErr.map((e) => e.message).join("; "),
            ),
          );
          matrix.push(
            row(
              "companyLocation.taxExempt",
              false,
              taxNode?.taxSettings?.taxExempt,
              taxNode?.taxSettings?.taxExempt === false ? "PASS" : "FAIL",
              "Must remain false — VAT alone must not grant exemption",
            ),
          );
        }

        if (companyGid) {
          const setCoMf = await gql(
            `#graphql
            mutation ApprovefyMapCompanyMf($metafields: [MetafieldsSetInput!]!) {
              metafieldsSet(metafields: $metafields) {
                metafields { id namespace key value }
                userErrors { field message }
              }
            }`,
            {
              metafields: [
                {
                  ownerId: companyGid,
                  namespace: SYNTH.mfNamespace,
                  key: SYNTH.mfCompanyKey,
                  type: "single_line_text_field",
                  value: "map-live-company-ok",
                },
                ...(locationGid
                  ? [
                      {
                        ownerId: locationGid,
                        namespace: SYNTH.mfNamespace,
                        key: SYNTH.mfLocationKey,
                        type: "single_line_text_field",
                        value: "map-live-location-ok",
                      },
                    ]
                  : []),
              ],
            },
          );
          const coMfErr = setCoMf?.data?.metafieldsSet?.userErrors || [];
          if (coMfErr.length) {
            matrix.push(
              row(
                "company/location.metafields",
                "set",
                coMfErr.map((e) => e.message).join("; "),
                "FAIL",
              ),
            );
          } else {
            const readCo = await gql(
              `#graphql
              query ApprovefyMapCompanyMfRead($cid: ID!, $lid: ID!) {
                company(id: $cid) {
                  mf: metafield(namespace: "${SYNTH.mfNamespace}", key: "${SYNTH.mfCompanyKey}") { value }
                }
                companyLocation(id: $lid) {
                  mf: metafield(namespace: "${SYNTH.mfNamespace}", key: "${SYNTH.mfLocationKey}") { value }
                }
              }`,
              { cid: companyGid, lid: locationGid },
            );
            const cVal = readCo?.data?.company?.mf?.value;
            const lVal = readCo?.data?.companyLocation?.mf?.value;
            matrix.push(
              row(
                "company.metafield",
                "map-live-company-ok",
                cVal,
                cVal === "map-live-company-ok" ? "PASS" : "FAIL",
              ),
            );
            matrix.push(
              row(
                "companyLocation.metafield",
                "map-live-location-ok",
                lVal,
                lVal === "map-live-location-ok" ? "PASS" : "FAIL",
              ),
            );
          }
        }

        // Contact assign if customer exists
        if (customerGid && companyGid) {
          const assign = await gql(
            `#graphql
            mutation ApprovefyMapAssignContact($companyId: ID!, $customerId: ID!) {
              companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) {
                companyContact { id }
                userErrors { field message }
              }
            }`,
            { companyId: companyGid, customerId: customerGid },
          );
          const contactId = assign?.data?.companyAssignCustomerAsContact?.companyContact?.id;
          const aErr = assign?.data?.companyAssignCustomerAsContact?.userErrors || [];
          matrix.push(
            row(
              "company.contact",
              "companyContact id",
              contactId || aErr.map((e) => e.message).join("; "),
              contactId ? "PASS" : "FAIL",
            ),
          );
        }
      }
    } else {
      matrix.push(
        row(
          "b2b.company",
          "company resources",
          "unavailable",
          "BLOCKED",
          "Store does not expose companies query / B2B not accessible",
        ),
      );
    }

    // Checkout grant probe (read-only)
    const grantProbe = await gql(`#graphql
      query ApprovefyMapGrantProbe {
        currentAppInstallation {
          id
          metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
            type
            jsonValue
          }
        }
      }`);
    const grantMf = grantProbe?.data?.currentAppInstallation?.metafield;
    matrix.push(
      row(
        "checkout.grants.metafield",
        "readable app-owned metafield",
        grantMf ? `type=${grantMf.type}` : "null",
        grantMf ? "PASS" : "NOT VERIFIED",
        "Does not assert a grant for this synthetic customer — only that the metafield is readable",
      ),
    );

    // Password never in registration rows for this synth marker
    const badPw = await prisma.registration.count({
      where: {
        shop: ALLOWED_SHOP,
        OR: [
          { email: { contains: "approvefy-map-live-" } },
          { lastName: { startsWith: "Live" } },
        ],
        NOT: { passwordHash: null },
      },
    });
    matrix.push(
      row(
        "password.storage",
        "no passwordHash on map-live regs",
        String(badPw),
        badPw === 0 ? "PASS" : "FAIL",
      ),
    );
  } finally {
    await prisma.$disconnect().catch(() => {});
  }

  const summary = {
    shop: ALLOWED_SHOP,
    apiVersion: "2026-10",
    at: new Date().toISOString(),
    customerGid,
    companyGid,
    locationGid,
    blockers,
    matrix,
    counts: {
      PASS: matrix.filter((r) => r.status === "PASS").length,
      FAIL: matrix.filter((r) => r.status === "FAIL").length,
      BLOCKED: matrix.filter((r) => r.status === "BLOCKED").length,
      NOT_VERIFIED: matrix.filter((r) => r.status === "NOT VERIFIED" || r.status === "LIVE").length,
    },
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ok: true, out: OUT_PATH, counts: summary.counts, blockers }, null, 2));
  if (summary.counts.FAIL > 0) process.exitCode = 2;
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
