"use strict";
const { adminGraphql } = require("./lib/offline-admin-graphql.cjs");

async function main() {
  const r = await adminGraphql({
    preferProxy: true,
    query: `query {
      customers(first: 50) {
        nodes { id firstName lastName tags note }
        pageInfo { hasNextPage endCursor }
      }
    }`,
  });
  const nodes = r.graphql?.data?.customers?.nodes || [];
  const qa = nodes.filter(
    (n) =>
      String(n.firstName || "").includes("Approvefy") ||
      String(n.note || "").includes("Approvefy") ||
      (n.tags || []).some((t) => String(t).includes("approvefy-qa")),
  );

  const r2 = await adminGraphql({
    preferProxy: true,
    query: `query ApprovefySearch($q: String!) {
      customers(first: 10, query: $q) {
        nodes { id firstName lastName tags }
      }
    }`,
    variables: { q: "T2Pending" },
  });

  console.log(
    JSON.stringify(
      {
        listHttp: r.httpStatus,
        total: nodes.length,
        qa,
        all: nodes.map((n) => ({
          idSuffix: String(n.id).split("/").pop(),
          firstName: n.firstName,
          lastName: n.lastName,
          tags: n.tags,
          notePreview: String(n.note || "").slice(0, 80),
        })),
        search: {
          http: r2.httpStatus,
          ok: r2.ok,
          error: r2.error,
          errors: r2.graphql?.errors?.map((e) => e.message),
          nodes: r2.graphql?.data?.customers?.nodes,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(String(e.message || e));
  process.exit(1);
});
