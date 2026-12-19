/**
 * Phase 13J.7A — Create ≤3 authorized synthetic checkout fixtures (T2/T3/T4).
 * Uses SDK-backed preview proxy (refresh-aware). No OTP. No Flow activation.
 * Never prints access tokens.
 */
"use strict";

const { PrismaClient } = require("@prisma/client");
const {
  adminGraphql,
  ALLOWED_SHOP,
  EXPECTED_CLIENT,
} = require("./lib/offline-admin-graphql.cjs");

const STAGING_URL =
  process.env.APPROVEFY_STAGING_DATABASE_URL ||
  "postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging?schema=public";

const FIXTURES = [
  {
    id: "T2",
    email: "approvefy-qa-t2-pending@example.com",
    firstName: "ApprovefyQA",
    lastName: "T2Pending",
    tags: ["approvefy-qa:pending"],
    mustNotHave: ["status:approved"],
  },
  {
    id: "T3",
    email: "approvefy-qa-t3-rejected@example.com",
    firstName: "ApprovefyQA",
    lastName: "T3Rejected",
    tags: ["approvefy-qa:rejected"],
    mustNotHave: ["status:approved"],
  },
  {
    id: "T4",
    email: "approvefy-qa-t4-approved@example.com",
    firstName: "ApprovefyQA",
    lastName: "T4Approved",
    tags: ["status:approved", "approvefy-qa:approved"],
    mustNotHave: [],
  },
];

async function gql(query, variables) {
  const result = await adminGraphql({
    preferProxy: true,
    query,
    variables,
  });
  if (!result.ok || result.httpStatus !== 200) {
    throw new Error(
      `Admin GraphQL failed http=${result.httpStatus} path=${result.path} err=${result.error || ""}`,
    );
  }
  return result;
}

function assertNoApprovedLeak(tags, mustNotHave) {
  const set = new Set((tags || []).map((t) => String(t)));
  for (const banned of mustNotHave || []) {
    if (set.has(banned)) {
      throw new Error(`Fixture unexpectedly has banned tag: ${banned}`);
    }
  }
}

/**
 * Protected customer data: this development app cannot SELECT `email` on Customer.
 * Identify fixtures by QA lastName + dedicated tags (never by reading email).
 */
async function findExistingFixture(fixture) {
  // Avoid tag:foo:bar search syntax (colons break customer search). Match by QA name.
  const result = await gql(
    `query ApprovefyQaFindCustomer($q: String!) {
      customers(first: 25, query: $q) {
        nodes { id tags note firstName lastName createdAt }
      }
    }`,
    { q: fixture.lastName },
  );
  const nodes = result.graphql?.data?.customers?.nodes || [];
  return nodes.filter(
    (n) =>
      String(n.lastName || "") === fixture.lastName &&
      String(n.firstName || "") === fixture.firstName,
  );
}

async function createCustomer(fixture) {
  const result = await gql(
    `mutation ApprovefyQaCustomerCreate($input: CustomerInput!) {
      customerCreate(input: $input) {
        customer { id tags note firstName lastName }
        userErrors { field message }
      }
    }`,
    {
      input: {
        // Written into Shopify; not selected back (PCD restriction on email reads).
        email: fixture.email,
        firstName: fixture.firstName,
        lastName: fixture.lastName,
        tags: fixture.tags,
        note: `Approvefy V2 QA fixture ${fixture.id} — synthetic API-only; non-deliverable @example.com; plannedEmail=${fixture.email}`,
        addresses: [
          {
            address1: "1 Approvefy QA Lane",
            city: "Testville",
            provinceCode: "CA",
            countryCode: "US",
            zip: "90210",
          },
        ],
      },
    },
  );
  const payload = result.graphql?.data?.customerCreate;
  const errors = payload?.userErrors || [];
  if (errors.length) {
    const emailTaken = errors.some((e) =>
      String(e.message || "").toLowerCase().includes("email has already been taken"),
    );
    if (emailTaken) {
      const existing = await findExistingFixture(fixture);
      if (existing[0]) return { ...existing[0], _recoveredFromEmailTaken: true };
    }
    throw new Error(`customerCreate errors: ${JSON.stringify(errors).slice(0, 500)}`);
  }
  return payload.customer;
}

async function tagsAdd(customerId, tags) {
  const result = await gql(
    `mutation ApprovefyQaTagsAdd($id: ID!, $tags: [String!]!) {
      tagsAdd(id: $id, tags: $tags) {
        node { ... on Customer { id tags firstName lastName } }
        userErrors { field message }
      }
    }`,
    { id: customerId, tags },
  );
  const payload = result.graphql?.data?.tagsAdd;
  const errors = payload?.userErrors || result.graphql?.errors || [];
  if (errors.length) {
    throw new Error(`tagsAdd errors: ${JSON.stringify(errors).slice(0, 500)}`);
  }
  return payload?.node;
}

async function readCustomer(id) {
  const result = await gql(
    `query ApprovefyQaReadCustomer($id: ID!) {
      customer(id: $id) { id tags note firstName lastName }
    }`,
    { id },
  );
  return result.graphql?.data?.customer || null;
}

async function readCheckoutGuards() {
  const result = await gql(
    `query ApprovefyQaCheckoutGuards {
      shop { myshopifyDomain }
      appInstall: currentAppInstallation {
        appGuard: metafield(namespace: "$app:approvefy", key: "checkout_guard") {
          id type updatedAt
        }
      }
      merchantGuard: shop {
        metafield(namespace: "approvefy", key: "checkout_guard") {
          id type updatedAt
        }
      }
    }`,
  );
  return {
    shop: result.graphql?.data?.shop?.myshopifyDomain || null,
    appGuardPresent: Boolean(result.graphql?.data?.appInstall?.appGuard?.id),
    merchantGuardPresent: Boolean(result.graphql?.data?.merchantGuard?.metafield?.id),
  };
}

async function main() {
  if (process.env.APPROVEFY_CONFIRM_SYNTHETIC_FIXTURES !== "1") {
    console.error("Set APPROVEFY_CONFIRM_SYNTHETIC_FIXTURES=1 to run.");
    process.exit(2);
  }

  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const report = {
    phase: "13J.7A",
    shop: ALLOWED_SHOP,
    expectedClientPrefix: EXPECTED_CLIENT.slice(0, 8),
    fixtures: [],
    guards: null,
    flowOutboxBefore: null,
    flowOutboxAfter: null,
  };

  try {
    report.flowOutboxBefore = await prisma.flowOutbox.count();

    const identity = await gql(`{ shop { myshopifyDomain name } }`);
    const domain = identity.graphql?.data?.shop?.myshopifyDomain;
    if (domain !== ALLOWED_SHOP) {
      throw new Error(`Shop identity mismatch: ${domain}`);
    }

    for (const fixture of FIXTURES) {
      const existing = await findExistingFixture(fixture);
      let customer = existing[0] || null;
      let action = "reused";

      if (existing.length > 1) {
        throw new Error(
          `Ambiguous existing fixtures for ${fixture.id}: ${existing.length}`,
        );
      }

      if (!customer) {
        customer = await createCustomer(fixture);
        action = "created";
      } else {
        const have = new Set((customer.tags || []).map(String));
        const missing = fixture.tags.filter((t) => !have.has(t));
        if (missing.length) {
          customer = (await tagsAdd(customer.id, missing)) || customer;
          action = "reused_tags_added";
        }
        if (
          String(customer.firstName || "") !== fixture.firstName ||
          String(customer.lastName || "") !== fixture.lastName
        ) {
          throw new Error("Refusing to modify non-matching QA fixture identity");
        }
      }

      const readBack = await readCustomer(customer.id);
      assertNoApprovedLeak(readBack?.tags, fixture.mustNotHave);
      for (const required of fixture.tags) {
        if (!(readBack?.tags || []).includes(required)) {
          throw new Error(`Missing required tag ${required} on ${fixture.id}`);
        }
      }

      report.fixtures.push({
        id: fixture.id,
        action,
        plannedEmail: fixture.email,
        emailReadBack: "omitted_pcd_restriction",
        customerIdSuffix: String(readBack.id || "").split("/").pop(),
        firstName: readBack.firstName,
        lastName: readBack.lastName,
        tags: readBack.tags || [],
        hasApprovedTag: (readBack.tags || []).includes("status:approved"),
        noteContainsPlannedEmail: String(readBack.note || "").includes(fixture.email),
      });
    }

    report.guards = await readCheckoutGuards();

    report.flowOutboxAfter = await prisma.flowOutbox.count();
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(String(e && e.message ? e.message : e).slice(0, 800));
  process.exit(1);
});
