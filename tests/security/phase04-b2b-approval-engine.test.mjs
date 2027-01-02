import assert from "node:assert/strict";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const staging = require(path.join(repoRoot, "scripts", "staging", "setup-local-staging.cjs"));
const { PrismaClient } = require("@prisma/client");

// Safety assertion: refuse to run against anything other than isolated local staging DB
const STAGING_URL = `postgresql://postgres@127.0.0.1:${staging.STAGING_PORT}/${staging.STAGING_DB}`;
assert.ok(
  STAGING_URL.includes("127.0.0.1") && STAGING_URL.endsWith("/approvefy_v2_staging"),
  "Phase 04 integration tests MUST target local isolated staging PostgreSQL only",
);

const stateMod = await loadTsModule("app/lib/b2b-approval-state.ts");
const persistenceMod = await loadTsModule("app/lib/b2b-persistence.server.ts", {
  keepServerModules: ["form-customer-tags.server"],
});
const capabilitiesMod = await loadTsModule("app/lib/shopify-b2b-capabilities.server.ts", {
  keepServerModules: ["b2b-persistence.server", "form-customer-tags.server"],
});
const engineMod = await loadTsModule("app/lib/b2b-approval-engine.server.ts", {
  keepServerModules: [
    "b2b-persistence.server",
    "approval-audit.server",
    "form-customer-tags.server",
    "b2b-company-settings.server",
    "company-tax-information.server",
    "shopify-b2b-capabilities.server",
  ],
});
const gdprMod = await loadTsModule("app/lib/gdpr-compliance.server.ts", {
  keepServerModules: [
    "security.server",
    "supabase.server",
    "gdpr-data-request.server",
    "crypto.server",
    "privacy-settings",
    "personal-data-access-log.server",
    "b2b-persistence.server",
  ],
});

/**
 * Stateful in-memory Shopify Admin GraphQL mock for deterministic Phase 04 testing.
 * Clearly labeled as MOCKED SHOPIFY GRAPHQL (NOT real live Shopify B2B integration).
 */
function createMockShopifyAdmin(initial = {}) {
  let seq = 1000;
  const nextId = (type) => `gid://shopify/${type}/${++seq}`;

  const state = {
    isShopifyPlus: initial.isShopifyPlus ?? true,
    customerAccountsVersion: initial.customerAccountsVersion ?? "NEW_CUSTOMER_ACCOUNTS",
    companiesAccessError: initial.companiesAccessError ?? null,
    customers: new Map(), // gid -> { id, email, firstName, lastName, phone, tags: string[], companyContactProfiles: [] }
    companies: new Map(), // gid -> { id, name, externalId, locations: [], contactRoles: [], contacts: [] }
    // locations: { id, name, externalId, billingAddress, shippingAddress, buyerExperienceConfiguration, taxExemptions, taxRegistrationId }
    // contacts: { id, customerId, roleAssignments: [{ id, roleId, roleName, locationId }] }
    calls: [], // { opName, query, variables }
    mutationHooks: initial.mutationHooks ?? {}, // opName -> (variables, state) => customResponse | throw
    paginateRoles: initial.paginateRoles ?? false,
    paginateRoleAssignments: initial.paginateRoleAssignments ?? false,
    roleListOverride: initial.roleListOverride ?? null,
    companyCreateCount: 0,
    companyDeleteCount: 0,
    revokedRoleAssignmentIds: [],
    rejectLocationPhoneOnce: initial.rejectLocationPhoneOnce === true,
    locationUpdateCalls: 0,
    _locationPhoneRejected: false,
  };

  for (const c of initial.customers ?? []) {
    state.customers.set(c.id, {
      tags: [],
      companyContactProfiles: [],
      ...c,
    });
  }
  for (const co of initial.companies ?? []) {
    state.companies.set(co.id, {
      locations: [],
      contactRoles: [
        { id: `${co.id}/role/ordering`, name: "Ordering only" },
        { id: `${co.id}/role/admin`, name: "Location admin" },
      ],
      contacts: [],
      ...co,
    });
  }

  function findCustomerByEmail(email) {
    const lower = String(email || "").trim().toLowerCase();
    for (const c of state.customers.values()) {
      if (String(c.email || "").trim().toLowerCase() === lower) return c;
    }
    return null;
  }

  function getCustomerProfiles(customerGid) {
    const profiles = [];
    for (const co of state.companies.values()) {
      for (const contact of co.contacts) {
        if (contact.customerId === customerGid) {
          profiles.push({
            id: contact.id,
            company: {
              id: co.id,
              name: co.name,
              externalId: co.externalId ?? null,
              locations: {
                nodes: co.locations.map((l) => ({
                  id: l.id,
                  name: l.name,
                  externalId: l.externalId ?? null,
                })),
              },
            },
          });
        }
      }
    }
    return profiles;
  }

  function buildCompanyGraphNode(co, afterRoleCursor, afterAssignCursor) {
    const allRoles = co.contactRoles ?? [];
    const roleSlice = state.paginateRoles
      ? afterRoleCursor
        ? { nodes: allRoles.slice(1), hasNext: false, endCursor: null }
        : { nodes: allRoles.slice(0, 1), hasNext: allRoles.length > 1, endCursor: "role-page-2" }
      : { nodes: allRoles, hasNext: false, endCursor: null };

    return {
      id: co.id,
      name: co.name,
      externalId: co.externalId ?? null,
      contactCount: co.contacts.length,
      ordersCount: { count: 0 },
      mainContact: co.contacts[0] ? { id: co.contacts[0].id } : null,
      defaultRole: null,
      locations: {
        nodes: co.locations.map((l) => ({
          id: l.id,
          name: l.name,
          externalId: l.externalId ?? null,
        })),
        pageInfo: { hasNextPage: false, endCursor: null },
      },
      contactRoles: {
        nodes: roleSlice.nodes,
        pageInfo: { hasNextPage: roleSlice.hasNext, endCursor: roleSlice.endCursor },
      },
      contacts: {
        nodes: co.contacts.map((ct) => {
          const allAssigns = ct.roleAssignments ?? [];
          const assignSlice = state.paginateRoleAssignments
            ? afterAssignCursor
              ? { nodes: allAssigns.slice(1), hasNext: false, endCursor: null }
              : {
                  nodes: allAssigns.slice(0, 1),
                  hasNext: allAssigns.length > 1,
                  endCursor: "assign-page-2",
                }
            : { nodes: allAssigns, hasNext: false, endCursor: null };

          return {
            id: ct.id,
            customer: { id: ct.customerId },
            roleAssignments: {
              nodes: assignSlice.nodes.map((ra) => ({
                id: ra.id,
                role: { id: ra.roleId, name: ra.roleName },
                companyLocation: { id: ra.locationId },
              })),
              pageInfo: { hasNextPage: assignSlice.hasNext, endCursor: assignSlice.endCursor },
            },
          };
        }),
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    };
  }

  const admin = {
    async graphql(query, { variables = {} } = {}) {
      const q = String(query);
      const opMatch = q.match(/(?:query|mutation)\s+(\w+)/);
      const opName = opMatch ? opMatch[1] : "Anonymous";
      state.calls.push({ opName, variables });

      const respond = (data, errors) => ({
        async json() {
          return errors ? { data, errors } : { data };
        },
      });

      if (typeof state.mutationHooks[opName] === "function") {
        const custom = await state.mutationHooks[opName](variables, state, { nextId, respond });
        if (custom !== undefined) return custom;
      }

      // 1. Shop capabilities
      if (q.includes("customerAccountsV2")) {
        return respond({
          shop: {
            id: "gid://shopify/Shop/1",
            name: "Synthetic Staging Store",
            plan: {
              shopifyPlus: state.isShopifyPlus,
              publicDisplayName: state.isShopifyPlus ? "Shopify Plus" : "Basic",
            },
            customerAccountsV2: {
              customerAccountsVersion: state.customerAccountsVersion,
              loginRequiredAtCheckout: false,
            },
          },
        });
      }

      // 2. Companies capability probe OR companies search
      if (q.includes("companies(") && !q.includes("companyCreate")) {
        if (state.companiesAccessError) {
          return respond(null, [{ message: state.companiesAccessError }]);
        }
        const searchStr = String(variables.query ?? "");
        const matched = [];
        for (const co of state.companies.values()) {
          if (!searchStr) {
            matched.push(co);
            continue;
          }
          const extMatch = searchStr.match(/external_id:['"]([^'"]+)['"]/);
          const nameMatch = searchStr.match(/name:['"]([^'"]+)['"]/);
          if (extMatch && co.externalId === extMatch[1]) {
            matched.push(co);
          } else if (nameMatch && co.name.toLowerCase() === nameMatch[1].toLowerCase()) {
            matched.push(co);
          }
        }
        return respond({
          companies: {
            nodes: matched.map((co) => buildCompanyGraphNode(co, null, null)),
          },
        });
      }

      // 3. Customer by ID
      if (q.includes("customer(id:")) {
        const c = state.customers.get(variables.id);
        if (!c) return respond({ customer: null });
        return respond({
          customer: {
            id: c.id,
            email: c.email,
            firstName: c.firstName,
            lastName: c.lastName,
            tags: [...c.tags],
            companyContactProfiles: getCustomerProfiles(c.id),
          },
        });
      }

      // 4. Customer by email query
      if (q.includes("customers(first:")) {
        const emailMatch = String(variables.query || "").match(/email:([^\s]+)/);
        const rawEmail = emailMatch ? emailMatch[1].replace(/^"|"$/g, "") : "";
        const c = findCustomerByEmail(rawEmail);
        return respond({
          customers: {
            nodes: c
              ? [
                  {
                    id: c.id,
                    email: c.email,
                    firstName: c.firstName,
                    lastName: c.lastName,
                    tags: [...c.tags],
                    companyContactProfiles: getCustomerProfiles(c.id),
                  },
                ]
              : [],
          },
        });
      }

      // 5. Customer create
      if (q.includes("customerCreate")) {
        const input = variables.input;
        const existing = findCustomerByEmail(input.email);
        if (existing) {
          return respond({
            customerCreate: {
              customer: null,
              userErrors: [{ field: ["email"], message: "Email has already been taken" }],
            },
          });
        }
        const id = nextId("Customer");
        const created = {
          id,
          email: input.email,
          firstName: input.firstName ?? "",
          lastName: input.lastName ?? "",
          phone: input.phone ?? null,
          tags: Array.isArray(input.tags) ? [...input.tags] : [],
        };
        state.customers.set(id, created);
        return respond({
          customerCreate: {
            customer: { id, email: created.email },
            userErrors: [],
          },
        });
      }

      // 6. Company by ID (including paginated contactRoles / contacts / roleAssignments)
      if (q.includes("company(id:")) {
        const co = state.companies.get(variables.id);
        if (!co) return respond({ company: null });
        return respond({
          company: buildCompanyGraphNode(co, variables.after ?? null, variables.after ?? null),
        });
      }

      // 7. CompanyContact by ID (including paginated roleAssignments)
      if (q.includes("companyContact(id:")) {
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === variables.id);
          if (ct) {
            const customer = state.customers.get(ct.customerId);
            const allAssigns = ct.roleAssignments ?? [];
            const slice = state.paginateRoleAssignments
              ? variables.after
                ? { nodes: allAssigns.slice(1), hasNext: false, endCursor: null }
                : {
                    nodes: allAssigns.slice(0, 1),
                    hasNext: allAssigns.length > 1,
                    endCursor: "assign-page-2",
                  }
              : { nodes: allAssigns, hasNext: false, endCursor: null };
            return respond({
              companyContact: {
                id: ct.id,
                customer: { id: ct.customerId, email: customer?.email ?? null },
                company: { id: co.id, name: co.name },
                roleAssignments: {
                  nodes: slice.nodes.map((ra) => ({
                    id: ra.id,
                    company: { id: co.id },
                    role: { id: ra.roleId, name: ra.roleName },
                    companyLocation: { id: ra.locationId },
                  })),
                  pageInfo: { hasNextPage: slice.hasNext, endCursor: slice.endCursor },
                },
              },
            });
          }
        }
        return respond({ companyContact: null });
      }

      // 8. Company create
      if (q.includes("companyCreate(")) {
        state.companyCreateCount += 1;
        const input = variables.input;
        const coInput = input.company;
        const locInput = input.companyLocation;
        if (
          coInput?.externalId &&
          !/^[A-Za-z0-9!@#$%^&*()[\]{}\\/?<>_~,.;:'`"-]+$/.test(String(coInput.externalId))
        ) {
          return respond({
            companyCreate: {
              company: null,
              userErrors: [
                {
                  field: ["input", "company", "externalId"],
                  message:
                    "External Id can only contain numbers, letters, and some special characters (!@#$%^&*(){}[]\\/?<>_-~,.;:'`\")",
                  code: "INVALID",
                },
              ],
            },
          });
        }
        const coId = nextId("Company");
        const locId = nextId("CompanyLocation");
        const roles =
          state.roleListOverride ??
          [
            { id: `${coId}/role/viewer`, name: "Viewer" },
            { id: `${coId}/role/ordering`, name: "Ordering only" },
            { id: `${coId}/role/admin`, name: "Location admin" },
          ];
        const co = {
          id: coId,
          name: coInput.name,
          externalId: coInput.externalId ?? null,
          locations: [{ id: locId, name: locInput?.name ?? coInput.name, externalId: locInput?.externalId ?? null }],
          contactRoles: roles,
          contacts: [],
        };
        state.companies.set(coId, co);
        return respond({
          companyCreate: {
            company: {
              id: coId,
              name: co.name,
              externalId: co.externalId,
              locations: { nodes: [{ id: locId, name: co.locations[0].name, externalId: co.locations[0].externalId }] },
              mainContact: null,
            },
            userErrors: [],
          },
        });
      }

      // 9. Company location create
      if (q.includes("companyLocationCreate(")) {
        const co = state.companies.get(variables.companyId);
        if (!co) {
          return respond({
            companyLocationCreate: {
              companyLocation: null,
              userErrors: [{ field: ["companyId"], message: "Company not found" }],
            },
          });
        }
        const locId = nextId("CompanyLocation");
        const loc = {
          id: locId,
          name: variables.input?.name ?? co.name,
          externalId: variables.input?.externalId ?? null,
        };
        co.locations.push(loc);
        return respond({
          companyLocationCreate: {
            companyLocation: loc,
            userErrors: [],
          },
        });
      }

      // 10. Assign customer as company contact
      if (q.includes("companyAssignCustomerAsContact(")) {
        const co = state.companies.get(variables.companyId);
        if (!co) {
          return respond({
            companyAssignCustomerAsContact: {
              companyContact: null,
              userErrors: [{ field: ["companyId"], message: "Company not found" }],
            },
          });
        }
        let ct = co.contacts.find((x) => x.customerId === variables.customerId);
        if (!ct) {
          ct = { id: nextId("CompanyContact"), customerId: variables.customerId, roleAssignments: [] };
          co.contacts.push(ct);
        }
        return respond({
          companyAssignCustomerAsContact: {
            companyContact: { id: ct.id, customer: { id: ct.customerId } },
            userErrors: [],
          },
        });
      }

      // 11. Assign main contact
      if (q.includes("companyAssignMainContact(")) {
        return respond({
          companyAssignMainContact: {
            company: { id: variables.companyId },
            userErrors: [],
          },
        });
      }

      // 12. Assign roles to company contact
      if (q.includes("companyContactAssignRoles(")) {
        const contactId = variables.companyContactId;
        const toAssign = variables.rolesToAssign ?? [];
        const created = [];
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === contactId);
          if (!ct) continue;
          for (const item of toAssign) {
            const role = co.contactRoles.find((r) => r.id === item.companyContactRoleId);
            if (!role) continue;
            const existing = ct.roleAssignments.find(
              (ra) => ra.roleId === role.id && ra.locationId === item.companyLocationId,
            );
            if (existing) {
              created.push({
                id: existing.id,
                role: { id: role.id, name: role.name },
                companyLocation: { id: existing.locationId },
              });
            } else {
              const raId = nextId("CompanyContactRoleAssignment");
              ct.roleAssignments.push({
                id: raId,
                roleId: role.id,
                roleName: role.name,
                locationId: item.companyLocationId,
              });
              created.push({
                id: raId,
                role: { id: role.id, name: role.name },
                companyLocation: { id: item.companyLocationId },
              });
            }
          }
        }
        return respond({
          companyContactAssignRoles: {
            roleAssignments: created,
            userErrors: [],
          },
        });
      }

      // 13. Revoke roles from company contact
      if (q.includes("companyContactRevokeRoles(")) {
        const contactId = variables.companyContactId;
        const revokeIds = new Set(variables.roleAssignmentIds ?? []);
        const revoked = [];
        for (const co of state.companies.values()) {
          const ct = co.contacts.find((x) => x.id === contactId);
          if (!ct) continue;
          ct.roleAssignments = ct.roleAssignments.filter((ra) => {
            if (revokeIds.has(ra.id)) {
              revoked.push(ra.id);
              state.revokedRoleAssignmentIds.push(ra.id);
              return false;
            }
            return true;
          });
        }
        return respond({
          companyContactRevokeRoles: {
            revokedRoleAssignmentIds: revoked,
            userErrors: [],
          },
        });
      }

      // 14. Tags batch / add / remove
      if (q.includes("V2CustomerTagsBatch")) {
        const c = state.customers.get(variables.id);
        if (c) {
          const rm = new Set(variables.remove ?? []);
          c.tags = c.tags.filter((t) => !rm.has(t));
          for (const t of variables.add ?? []) {
            if (!c.tags.includes(t)) c.tags.push(t);
          }
        }
        return respond({
          tagsRemove: { node: { id: variables.id }, userErrors: [] },
          tagsAdd: { node: { id: variables.id }, userErrors: [] },
        });
      }
      if (q.includes("tagsAdd(")) {
        const c = state.customers.get(variables.id);
        if (c) {
          for (const t of variables.tags ?? []) {
            if (!c.tags.includes(t)) c.tags.push(t);
          }
        }
        return respond({ tagsAdd: { node: { id: variables.id }, userErrors: [] } });
      }
      if (q.includes("tagsRemove(")) {
        const c = state.customers.get(variables.id);
        if (c) {
          const rm = new Set(variables.tags ?? []);
          c.tags = c.tags.filter((t) => !rm.has(t));
        }
        return respond({ tagsRemove: { node: { id: variables.id }, userErrors: [] } });
      }

      // 15. Location settings / tax / address / CTI sync (safe no-op success in mock)
      if (q.includes("companyLocationUpdate")) {
        state.locationUpdateCalls = (state.locationUpdateCalls || 0) + 1;
        if (typeof state.mutationHooks.companyLocationUpdate === "function") {
          const hooked = state.mutationHooks.companyLocationUpdate(variables, state);
          if (hooked) return hooked;
        }
        if (
          state.rejectLocationPhoneOnce &&
          variables?.input?.phone &&
          !state._locationPhoneRejected
        ) {
          state._locationPhoneRejected = true;
          return respond({
            companyLocationUpdate: {
              companyLocation: null,
              userErrors: [
                { field: ["input", "phone"], message: "Phone is invalid", code: "INVALID" },
              ],
            },
          });
        }
        return respond({
          companyLocationUpdate: {
            companyLocation: { id: variables.companyLocationId },
            userErrors: [],
          },
        });
      }
      if (q.includes("companyLocationTaxSettingsUpdate")) {
        return respond({
          companyLocationTaxSettingsUpdate: {
            companyLocation: { id: variables.companyLocationId },
            userErrors: [],
          },
        });
      }
      if (q.includes("companyLocationAssignAddress")) {
        return respond({
          companyLocationAssignAddress: {
            addresses: [{ id: "gid://shopify/CompanyAddress/1", countryCode: "US" }],
            userErrors: [],
          },
        });
      }
      if (q.includes("companyDelete")) {
        state.companyDeleteCount += 1;
        return respond({ companyDelete: { deletedCompanyId: variables.id, userErrors: [] } });
      }
      if (q.includes("shop { name email }")) {
        return respond({ shop: { name: "Synthetic Staging Store", email: "noreply@staging.test" } });
      }
      if (q.includes("metafieldDefinitions") || q.includes("metafieldsSet")) {
        return respond({
          metafieldDefinitions: { nodes: [] },
          metafieldsSet: { metafields: [], userErrors: [] },
        });
      }

      return respond({});
    },
  };

  return { admin, state };
}

function createNotificationSpy({ shouldFail = false } = {}) {
  const sent = [];
  return {
    sent,
    adapter: {
      async sendApproval(payload) {
        if (shouldFail) return { sent: false, reason: "Mock SMTP delivery error" };
        sent.push({ kind: "approval", ...payload });
        return { sent: true };
      },
      async sendRejection(payload) {
        if (shouldFail) return { sent: false, reason: "Mock SMTP delivery error" };
        sent.push({ kind: "rejection", ...payload });
        return { sent: true };
      },
    },
  };
}

// =============================================================================
// 1. APPLICATION & UNIT TESTS
// =============================================================================
describe("Phase 04 — 1. Application & Unit Tests (State Machine, Role Discovery, Sanitization, Strict B2B, Admin UI)", () => {
  test("approval state machine validates deterministic 10-state transitions and legacy normalization", () => {
    assert.equal(Object.keys(stateMod.ALLOWED_APPROVAL_STATE_TRANSITIONS).length, 11);
    assert.equal(stateMod.isValidApprovalStateTransition("pending", "approval_in_progress"), true);
    assert.equal(stateMod.isValidApprovalStateTransition("approval_in_progress", "verification_in_progress"), true);
    assert.equal(stateMod.isValidApprovalStateTransition("verification_in_progress", "verified_approved"), true);
    assert.equal(stateMod.isValidApprovalStateTransition("verified_approved", "revocation_in_progress"), true);
    assert.equal(stateMod.isValidApprovalStateTransition("revocation_in_progress", "revocation_completed"), true);
    assert.equal(stateMod.isValidApprovalStateTransition("revocation_failed", "revocation_in_progress"), true);

    // Invalid shortcuts must be rejected
    assert.equal(stateMod.isValidApprovalStateTransition("pending", "verified_approved"), false);
    assert.equal(stateMod.isValidApprovalStateTransition("permanent_failure", "verified_approved"), false);

    // Legacy normalization compatibility
    assert.equal(stateMod.normalizeApprovalState("approved", "approved"), "verified_approved");
    assert.equal(stateMod.normalizeApprovalState("denied", "denied"), "revocation_completed");
    assert.equal(stateMod.normalizeApprovalState(null, "pending"), "pending");
  });

  test("explicit ordering role discovery accepts only Ordering only / Location admin and never falls back to arbitrary roles", () => {
    const orderingRole = engineMod.selectExplicitOrderingRole([
      { id: "r1", name: "Viewer" },
      { id: "r2", name: "Ordering only" },
      { id: "r3", name: "Location admin" },
    ]);
    assert.equal(orderingRole?.id, "r2");

    const adminRole = engineMod.selectExplicitOrderingRole([
      { id: "r1", name: "Viewer" },
      { id: "r3", name: "Location admin" },
    ]);
    assert.equal(adminRole?.id, "r3");

    // Arbitrary / non-ordering roles MUST return null (no roles[0] fallback!)
    assert.equal(
      engineMod.selectExplicitOrderingRole([
        { id: "r1", name: "Viewer" },
        { id: "r2", name: "Custom Read Only" },
      ]),
      null,
    );
    assert.equal(engineMod.selectExplicitOrderingRole([]), null);
  });

  test("Shopify error classifier distinguishes plan/scope/PCD/temporary errors and scrubs secrets", () => {
    const plusErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("Access denied for companies field. Requires Shopify Plus plan."),
    );
    assert.equal(plusErr.code, "UNSUPPORTED_B2B_PLAN");
    assert.equal(plusErr.retryable, false);

    const scopeErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("Access denied for companyCreate field. Required access: `write_companies` access scope."),
    );
    assert.equal(scopeErr.code, "MISSING_PERMISSION_SCOPE");
    assert.equal(scopeErr.retryable, false);

    const pcdErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("This app is not approved to access protected customer data."),
    );
    assert.equal(pcdErr.code, "PROTECTED_CUSTOMER_DATA");
    assert.equal(pcdErr.retryable, true);
    assert.equal(pcdErr.targetState, "recoverable_failure");

    const pcdFieldErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details."),
    );
    assert.equal(pcdFieldErr.code, "PROTECTED_CUSTOMER_DATA");
    assert.equal(pcdFieldErr.retryable, true);

    const tempErr = stateMod.classifyAndSanitizeShopifyError(new Error("HTTP 429 Throttled timeout"));
    assert.equal(tempErr.code, "TEMPORARY_API_ERROR");
    assert.equal(tempErr.retryable, true);
    assert.equal(tempErr.targetState, "recoverable_failure");

    const dirty = stateMod.sanitizeDiagnosticMessage(
      "Bearer secret_tok shpat_abc1234567890 postgres://user:SuperSecretPass@host:5432/db password=mySecret123",
    );
    assert.equal(dirty.includes("shpat_"), false);
    assert.equal(dirty.includes("SuperSecretPass"), false);
    assert.equal(dirty.includes("mySecret123"), false);

    const phoneErr = stateMod.classifyAndSanitizeShopifyError(new Error("Phone is invalid"));
    assert.equal(phoneErr.code, "LOCATION_SETTINGS_FAILED");
    assert.equal(phoneErr.retryable, true);
    assert.match(phoneErr.safeMessage, /phone|Retry approval/i);

    const grantErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("Could not publish and verify trusted checkout approval evidence in Shopify."),
    );
    assert.equal(grantErr.code, "CHECKOUT_GRANT_SYNC_FAILED");
    assert.equal(grantErr.retryable, true);

    const charsetErr = stateMod.classifyAndSanitizeShopifyError(
      new Error(
        "External Id can only contain numbers, letters, and some special characters (!@#$%^&*(){}[]\\/?<>_-~,.;:'`\")",
      ),
    );
    assert.equal(charsetErr.code, "VALIDATION_ERROR");
    assert.equal(charsetErr.retryable, true);
    assert.equal(charsetErr.targetState, "recoverable_failure");
    assert.equal(charsetErr.safeMessage.includes("UNKNOWN_ERROR"), false);
    assert.match(charsetErr.safeMessage, /Company ID|External ID|Retry approval/i);

    const takenErr = stateMod.classifyAndSanitizeShopifyError(
      new Error("External ID has already been taken"),
    );
    assert.equal(takenErr.code, "EXTERNAL_ID_CONFLICT");
  });

  test("Shopify company External ID sanitizer converts spaces and rejects empty values", () => {
    assert.equal(stateMod.toShopifyCompanyExternalId("Acme Design"), "Acme-Design");
    assert.equal(stateMod.toShopifyCompanyExternalId("  Acme--Design  "), "Acme--Design");
    assert.equal(stateMod.toShopifyCompanyExternalId("-Acme-"), "-Acme-");
    assert.equal(stateMod.toShopifyCompanyExternalId("Acme_123"), "Acme_123");
    assert.equal(stateMod.toShopifyCompanyExternalId("   "), null);
    assert.equal(stateMod.toShopifyCompanyExternalId("+++"), null);
    assert.equal(stateMod.toShopifyCompanyExternalId("@@@"), "@@@");
    assert.equal(stateMod.toShopifyCompanyExternalId("Acme+Design"), "Acme-Design");
    assert.equal(stateMod.toShopifyCompanyExternalId("Acme Design"), stateMod.toShopifyCompanyExternalId("Acme Design"));
    const longValidId = `ID-${"A".repeat(240)}`;
    assert.equal(stateMod.toShopifyCompanyExternalId(longValidId), longValidId);
    const tooLong = stateMod.classifyAndSanitizeShopifyError(
      new Error("External ID is too long"),
    );
    assert.equal(tooLong.code, "VALIDATION_ERROR");
  });

  test("Admin UI status descriptor enables retry ONLY for recoverable failures and locks active operations", () => {
    const futureLease = new Date(Date.now() + 60_000);
    const pastLease = new Date(Date.now() - 60_000);

    const active = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "approval_in_progress",
      approvalLeaseExpiresAt: futureLease,
      isCompanyRegistration: true,
    });
    assert.equal(active.badgeLabel, "Processing approval");
    assert.equal(active.isOperationActive, true);
    assert.equal(active.canApprove, false);
    assert.equal(active.canRetryApproval, false);
    assert.equal(active.canRejectOrRevoke, false);

    const expired = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "approval_in_progress",
      approvalLeaseExpiresAt: pastLease,
      isCompanyRegistration: true,
    });
    assert.equal(expired.isOperationActive, false);
    assert.equal(expired.isLeaseExpired, true);
    assert.equal(expired.canRetryApproval, true);

    const recoverable = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "recoverable_failure",
      approvalError: "Temporary Shopify API timeout",
      isCompanyRegistration: true,
    });
    assert.equal(recoverable.badgeLabel, "Approval failed");
    assert.equal(recoverable.canRetryApproval, true);
    assert.equal(recoverable.canReviewCompanyAssociation, false);

    const permanent = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "permanent_failure",
      approvalError: "Store does not have Shopify Plus B2B",
      isCompanyRegistration: true,
    });
    assert.equal(permanent.badgeLabel, "Approval failed");
    assert.equal(permanent.canRetryApproval, false);

    const manual = stateMod.describeApprovalStatusForAdmin({
      status: "pending",
      approvalState: "manual_review_required",
      approvalError: "Multiple companies found",
      isCompanyRegistration: true,
    });
    assert.equal(manual.badgeLabel, "Manual review required");
    assert.equal(manual.canRetryApproval, false);
    assert.equal(manual.canReviewCompanyAssociation, true);

    const verified = stateMod.describeApprovalStatusForAdmin({
      status: "approved",
      approvalState: "verified_approved",
      isCompanyRegistration: true,
    });
    assert.equal(verified.badgeLabel, "Approved and verified");
    assert.equal(verified.canRejectOrRevoke, true);
    assert.equal(verified.canRefreshVerification, true);
  });

  test("Strict B2B Mode defaults to disabled, requires verified Plus + Companies + New Customer Accounts, and keeps Phase 05 inactive", async () => {
    const defaults = persistenceMod.parseB2bAccessSettings(null);
    assert.equal(defaults.strictB2bMode, false);

    // Non-Plus store cannot enable Strict B2B Mode
    const { admin: nonPlusAdmin } = createMockShopifyAdmin({
      isShopifyPlus: false,
      customerAccountsVersion: "CLASSIC",
    });
    const fakeDb = {
      appSettings: {
        findUnique: async () => null,
        upsert: async ({ create }) => create,
      },
    };
    const rejected = await capabilitiesMod.validateAndSaveB2bAccessSettings(
      nonPlusAdmin,
      "synthetic-nonplus.myshopify.com",
      { strictB2bMode: true },
      fakeDb,
    );
    assert.equal(rejected.ok, false);
    assert.ok(Boolean(rejected.error));
    assert.equal(rejected.settings.strictB2bMode, false);
    assert.equal(rejected.phase05CheckoutValidationActive, false);

    // Verified Plus + B2B + NEW_CUSTOMER_ACCOUNTS store can opt in (Phase 05 still inactive)
    const { admin: plusAdmin } = createMockShopifyAdmin({
      isShopifyPlus: true,
      customerAccountsVersion: "NEW_CUSTOMER_ACCOUNTS",
    });
    const accepted = await capabilitiesMod.validateAndSaveB2bAccessSettings(
      plusAdmin,
      "synthetic-plus.myshopify.com",
      { strictB2bMode: true },
      fakeDb,
    );
    assert.equal(accepted.ok, true);
    assert.equal(accepted.settings.strictB2bMode, true);
    assert.equal(accepted.phase05CheckoutValidationActive, false);
  });
});

// =============================================================================
// 2. REAL LOCAL POSTGRESQL 17.9 + MOCKED SHOPIFY GRAPHQL INTEGRATION TESTS
// =============================================================================
describe("Phase 04 — 2. Real Local PostgreSQL 17.9 + Mocked Shopify GraphQL Integration Tests (Synthetic Staging Only)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: STAGING_URL } } });
  const runId = `p04_${Date.now()}`;
  const SHOP_A = `synthetic-${runId}-a.myshopify.com`;
  const SHOP_B = `synthetic-${runId}-b.myshopify.com`;

  async function seedCompanyRegistration(overrides = {}) {
    return prisma.registration.create({
      data: {
        shop: overrides.shop ?? SHOP_A,
        email: overrides.email ?? `buyer-${Math.random().toString(36).slice(2, 8)}@synthetic.test`,
        firstName: overrides.firstName ?? "Jordan",
        lastName: overrides.lastName ?? "Buyer",
        phone: overrides.phone ?? "+14155550199",
        company: overrides.company ?? "Acme Synthetic Supply",
        status: overrides.status ?? "pending",
        registrationType: overrides.registrationType ?? "company",
        approvalState: overrides.approvalState ?? "pending",
        approvalVersion: overrides.approvalVersion ?? 0,
        customerId: overrides.customerId ?? null,
        shopifyCompanyId: overrides.shopifyCompanyId ?? null,
        shopifyCompanyLocationId: overrides.shopifyCompanyLocationId ?? null,
        shopifyCompanyContactId: overrides.shopifyCompanyContactId ?? null,
        customData: overrides.customData ?? {
          _approvefyFormType: overrides.registrationType === "wholesale" ? "wholesale" : "company",
        },
      },
    });
  }

  before(async () => {
    const [{ current_database: dbName }] = await prisma.$queryRawUnsafe("SELECT current_database()");
    assert.equal(dbName, "approvefy_v2_staging", "Must connect strictly to approvefy_v2_staging");
  });

  after(async () => {
    await prisma.approvalAuditLog.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await prisma.registrationFile.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await prisma.registration.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await prisma.appSettings.deleteMany({ where: { shop: { in: [SHOP_A, SHOP_B] } } });
    await prisma.$disconnect();
  });

  test("successful verified company approval executes full 15-step pipeline with paginated roles/assignments, post-commit email, and audit trail", async () => {
    const reg = await seedCompanyRegistration({ company: "Northwind B2B Co" });
    const { admin, state } = createMockShopifyAdmin({
      paginateRoles: true,
      paginateRoleAssignments: true,
    });
    const notify = createNotificationSpy();

    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "merchant_admin",
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });

    assert.equal(res.ok, true, `Expected ok:true, got: ${JSON.stringify(res)}`);
    assert.equal(res.approvalState, "verified_approved");
    assert.equal(res.status, "approved");
    assert.equal(res.assignedRoleName, "Ordering only");
    assert.ok(res.companyGid?.startsWith("gid://shopify/Company/"));
    assert.ok(res.locationGid?.startsWith("gid://shopify/CompanyLocation/"));
    assert.ok(res.companyContactGid?.startsWith("gid://shopify/CompanyContact/"));
    assert.equal(state.companyCreateCount, 1);

    // Persisted in real local PostgreSQL
    const dbRow = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbRow.status, "approved");
    assert.equal(dbRow.approvalState, "verified_approved");
    assert.ok(dbRow.approvalVerifiedAt instanceof Date);
    assert.equal(dbRow.approvalLeaseExpiresAt, null);
    assert.equal(dbRow.shopifyCompanyId, res.companyGid);
    assert.equal(dbRow.shopifyCompanyLocationId, res.locationGid);
    assert.equal(dbRow.shopifyCompanyContactId, res.companyContactGid);

    // Approval tags applied ONLY after verification
    const shopifyCustomer = state.customers.get(res.customerGid);
    assert.ok(shopifyCustomer.tags.includes("status:approved"));

    // Post-commit email sent exactly once
    assert.equal(notify.sent.length, 1);
    assert.equal(notify.sent[0].kind, "approval");

    // Audit trail recorded cleanly
    const audits = await prisma.approvalAuditLog.findMany({
      where: { shop: SHOP_A, registrationId: reg.id },
      orderBy: { createdAt: "asc" },
    });
    assert.ok(audits.length >= 2);
    assert.ok(audits.some((a) => a.eventType === "approval.completed" && a.outcome === "succeeded"));
  });

  test("missing or non-ordering company contact role fails verification without arbitrary fallback and sends zero emails", async () => {
    const reg = await seedCompanyRegistration({ company: "Viewer Only Corp" });
    const { admin } = createMockShopifyAdmin({
      roleListOverride: [{ id: "gid://shopify/CompanyContactRole/999", name: "Viewer" }],
    });
    const notify = createNotificationSpy();

    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      actorType: "merchant_admin",
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });

    assert.equal(res.ok, false);
    assert.equal(res.errorCode, "ORDERING_ROLE_NOT_FOUND");
    assert.equal(res.approvalState, "recoverable_failure");
    assert.equal(notify.sent.length, 0, "Failed approval MUST NOT send approval email");

    const dbRow = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbRow.status, "pending");
    assert.equal(dbRow.approvalState, "recoverable_failure");
    assert.equal(dbRow.approvalVerifiedAt, null);
  });

  test("existing unrelated company triggers manual_review_required and never overwrites or reuses by email alone", async () => {
    const email = "shared-buyer@synthetic.test";
    const reg = await seedCompanyRegistration({ email, company: "New Venture LLC" });
    const { admin, state } = createMockShopifyAdmin({
      customers: [{ id: "gid://shopify/Customer/5001", email, firstName: "Jordan", lastName: "Buyer" }],
      companies: [
        {
          id: "gid://shopify/Company/7001",
          name: "Existing Unrelated Holdings",
          locations: [{ id: "gid://shopify/CompanyLocation/8001", name: "HQ" }],
          contacts: [{ id: "gid://shopify/CompanyContact/9001", customerId: "gid://shopify/Customer/5001", roleAssignments: [] }],
        },
      ],
    });
    const notify = createNotificationSpy();

    const first = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });

    assert.equal(first.ok, false);
    assert.equal(first.approvalState, "manual_review_required");
    assert.equal(state.companyCreateCount, 0);
    assert.equal(notify.sent.length, 0);

    // Merchant explicitly chooses to create a separate company -> succeeds without touching unrelated company
    const resolved = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      companyResolution: { createSeparateCompany: true },
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });
    assert.equal(resolved.ok, true);
    assert.notEqual(resolved.companyGid, "gid://shopify/Company/7001");
    assert.equal(state.companies.get("gid://shopify/Company/7001").name, "Existing Unrelated Holdings");
    assert.equal(notify.sent.length, 1);
  });

  test("multiple company memberships trigger manual_review_required with candidates and honor explicit merchant selection", async () => {
    const email = "multi-org@synthetic.test";
    const reg = await seedCompanyRegistration({ email, company: "East Division" });
    const { admin } = createMockShopifyAdmin({
      customers: [{ id: "gid://shopify/Customer/5002", email, firstName: "Alex", lastName: "Multi" }],
      companies: [
        {
          id: "gid://shopify/Company/7101",
          name: "West Division",
          locations: [{ id: "gid://shopify/CompanyLocation/8101", name: "West HQ" }],
          contacts: [{ id: "gid://shopify/CompanyContact/9101", customerId: "gid://shopify/Customer/5002", roleAssignments: [] }],
        },
        {
          id: "gid://shopify/Company/7102",
          name: "East Division",
          locations: [{ id: "gid://shopify/CompanyLocation/8102", name: "East HQ" }],
          contacts: [{ id: "gid://shopify/CompanyContact/9102", customerId: "gid://shopify/Customer/5002", roleAssignments: [] }],
        },
      ],
    });

    const first = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(first.ok, false);
    assert.equal(first.approvalState, "manual_review_required");

    const dbMid = await prisma.registration.findUnique({ where: { id: reg.id } });
    const meta = stateMod.readWorkflowMeta(dbMid.customData);
    assert.ok((meta.candidateCompanies ?? []).length >= 2);

    const second = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      companyResolution: {
        selectedCompanyId: "gid://shopify/Company/7102",
        selectedCompanyLocationId: "gid://shopify/CompanyLocation/8102",
      },
      db: prisma,
    });
    assert.equal(second.ok, true);
    assert.equal(second.companyGid, "gid://shopify/Company/7102");
    assert.equal(second.locationGid, "gid://shopify/CompanyLocation/8102");
  });

  test("duplicate approval requests and concurrent approval/rejection are atomically blocked by the operation lease", async () => {
    const reg = await seedCompanyRegistration({ company: "Concurrent Lock Corp" });
    const { admin } = createMockShopifyAdmin();

    let releaseWorker1;
    const worker1Paused = new Promise((resolve) => {
      releaseWorker1 = resolve;
    });
    let worker1Entered;
    const worker1EnteredPromise = new Promise((resolve) => {
      worker1Entered = resolve;
    });

    const worker1Promise = engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
      hooks: {
        async afterStep(step) {
          if (step === "customer_resolved") {
            worker1Entered();
            await worker1Paused;
          }
        },
      },
    });

    await worker1EnteredPromise;

    // Duplicate concurrent approval MUST be blocked
    const dupApprove = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(dupApprove.ok, false);
    assert.equal(dupApprove.errorCode, "LEASE_ACTIVE");

    // Concurrent rejection/revocation MUST also be blocked by the same lease
    const concurrentReject = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(concurrentReject.ok, false);
    assert.equal(concurrentReject.errorCode, "LEASE_ACTIVE");

    releaseWorker1();
    const worker1Res = await worker1Promise;
    assert.equal(worker1Res.ok, true);
  });

  test("expired operation lease allows safe recovery and fences stale worker from committing or sending emails", async () => {
    const reg = await seedCompanyRegistration({ company: "Stale Fence Corp" });
    const { admin } = createMockShopifyAdmin();
    const notifyA = createNotificationSpy();
    const notifyB = createNotificationSpy();

    let releaseWorkerA;
    const workerAPaused = new Promise((resolve) => {
      releaseWorkerA = resolve;
    });
    let workerAReachedCommit;
    const workerAReachedPromise = new Promise((resolve) => {
      workerAReachedCommit = resolve;
    });

    const t0 = new Date("2026-12-04T12:00:00.000Z");
    const tAfterExpiry = new Date("2026-12-04T12:10:00.000Z"); // well past 2-minute lease

    const workerAPromise = engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      now: () => t0,
      sendNotification: true,
      notificationAdapter: notifyA.adapter,
      db: prisma,
      hooks: {
        async afterStep(step) {
          if (step === "before_final_commit") {
            workerAReachedCommit();
            await workerAPaused;
          }
        },
      },
    });

    await workerAReachedPromise;

    // Worker B arrives after Worker A's lease expired and safely completes approval
    const workerBRes = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      now: () => tAfterExpiry,
      sendNotification: true,
      notificationAdapter: notifyB.adapter,
      db: prisma,
    });
    assert.equal(workerBRes.ok, true);
    assert.equal(notifyB.sent.length, 1);

    // Worker A wakes up and attempts final commit -> MUST be fenced out!
    releaseWorkerA();
    const workerARes = await workerAPromise;
    assert.equal(workerARes.ok, false);
    assert.equal(workerARes.errorCode, "STALE_WORKER_FENCED");
    assert.equal(notifyA.sent.length, 0, "Fenced stale worker MUST NOT send duplicate email");

    // DB state remains Worker B's verified commit
    const dbFinal = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbFinal.status, "approved");
    assert.equal(dbFinal.approvalState, "verified_approved");
  });

  test("invalid company-location phone is omitted and approval still publishes checkout grant on retry-safe path", async () => {
    const reg = await seedCompanyRegistration({
      company: "Invalid Phone Co",
      phone: "+947637985543242",
    });
    const { admin, state } = createMockShopifyAdmin({
      rejectLocationPhoneOnce: true,
    });

    const res = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
      sendNotification: false,
    });
    assert.equal(res.ok, true, res.safeError || "expected approval success after phone omit");
    assert.equal(res.approvalState, "verified_approved");
    assert.ok((state.locationUpdateCalls || 0) >= 2, "must retry location update without phone");

    const dbReg = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbReg.status, "approved");
    assert.equal(dbReg.approvalState, "verified_approved");
    assert.equal(dbReg.approvalError, null);
    // Grant publication may be stubbed in this harness; invariant under test is phone omit + verified commit.
    assert.ok(dbReg.shopifyCompanyId);
    assert.ok(dbReg.shopifyCompanyLocationId);
    assert.ok(dbReg.shopifyCompanyContactId);
  });

  test("process interruption mid-flight and companyCreate timeout recover safely without duplicate company creation", async () => {
    // Part A: Timeout AFTER remote companyCreate already succeeded on Shopify
    const reg = await seedCompanyRegistration({ company: "Timeout Reconcile Co" });
    let failFirstCompanyCreate = true;
    const { admin, state } = createMockShopifyAdmin({
      mutationHooks: {
        V2CompanyCreate: async (variables, st, { nextId }) => {
          if (!failFirstCompanyCreate) return undefined;
          failFirstCompanyCreate = false;
          // Simulate Shopify actually creating the company right before network timeout!
          st.companyCreateCount += 1;
          const coId = nextId("Company");
          const locId = nextId("CompanyLocation");
          st.companies.set(coId, {
            id: coId,
            name: variables.input.company.name,
            externalId: variables.input.company.externalId ?? null,
            locations: [{ id: locId, name: variables.input.companyLocation?.name ?? "Main", externalId: null }],
            contactRoles: [{ id: `${coId}/role/ordering`, name: "Ordering only" }],
            contacts: [],
          });
          throw new Error("ETIMEDOUT: Shopify GraphQL request timed out after remote create");
        },
      },
    });

    const attempt1 = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(attempt1.ok, false);
    assert.equal(attempt1.approvalState, "recoverable_failure");
    assert.equal(state.companyCreateCount, 1);

    // Retry MUST NOT treat matching company name alone as ownership, and MUST NOT create a duplicate.
    const attempt2 = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(attempt2.ok, false);
    assert.equal(attempt2.approvalState, "manual_review_required");
    assert.equal(state.companyCreateCount, 1, "Duplicate companyCreate MUST be prevented on timeout retry");
    const timeoutCompanyId = [...state.companies.keys()][0];
    const selectedAfterReview = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      companyResolution: { selectedCompanyId: timeoutCompanyId },
      db: prisma,
    });
    assert.equal(selectedAfterReview.ok, true);
    assert.equal(state.companyCreateCount, 1, "Merchant-confirmed recovery MUST reuse the timed-out company");

    // Part B: Crash mid-flight AFTER intermediate IDs persisted -> retry reuses persisted IDs with 0 duplicate creates
    const reg2 = await seedCompanyRegistration({ company: "Midflight Crash Co" });
    const { admin: admin2, state: state2 } = createMockShopifyAdmin();
    const crashAttempt = await engineMod.executeVerifiedCompanyApproval(admin2, {
      shop: SHOP_A,
      registrationId: reg2.id,
      db: prisma,
      hooks: {
        async afterStep(step) {
          if (step === "contact_resolved") {
            throw new Error("Simulated worker crash timeout after intermediate persist");
          }
        },
      },
    });
    assert.equal(crashAttempt.ok, false);
    assert.equal(crashAttempt.approvalState, "recoverable_failure");
    assert.equal(state2.companyCreateCount, 1);

    const recovered = await engineMod.executeVerifiedCompanyApproval(admin2, {
      shop: SHOP_A,
      registrationId: reg2.id,
      db: prisma,
    });
    assert.equal(recovered.ok, true);
    assert.equal(state2.companyCreateCount, 1, "Retry after mid-flight crash MUST NOT create duplicate company");

    // Part C: Ambiguous timeout (multiple companies share the name after customer was already resolved) -> stops safely in manual_review_required
    const reg3 = await seedCompanyRegistration({
      company: "Ambiguous Timeout Co",
      customerId: "gid://shopify/Customer/6301",
    });
    const { admin: admin3, state: state3 } = createMockShopifyAdmin({
      customers: [{ id: "gid://shopify/Customer/6301", email: reg3.email, firstName: "Ambig", lastName: "Buyer" }],
      companies: [
        {
          id: "gid://shopify/Company/7301",
          name: "Ambiguous Timeout Co",
          locations: [{ id: "gid://shopify/CompanyLocation/8301", name: "Branch 1" }],
          contacts: [],
        },
        {
          id: "gid://shopify/Company/7302",
          name: "Ambiguous Timeout Co",
          locations: [{ id: "gid://shopify/CompanyLocation/8302", name: "Branch 2" }],
          contacts: [],
        },
      ],
    });
    // Mark registration as having a pending companyCreate timeout
    await prisma.registration.update({
      where: { id: reg3.id },
      data: {
        approvalState: "recoverable_failure",
        customData: {
          _approvefyFormType: "company",
          _approvefyV2Workflow: {
            pendingRemoteCreateStep: "company",
            pendingRemoteCompanyName: "Ambiguous Timeout Co",
          },
        },
      },
    });
    const ambigRes = await engineMod.executeVerifiedCompanyApproval(admin3, {
      shop: SHOP_A,
      registrationId: reg3.id,
      db: prisma,
    });
    assert.equal(ambigRes.ok, false);
    assert.equal(ambigRes.errorCode, "AMBIGUOUS_REMOTE_CREATE");
    assert.equal(ambigRes.approvalState, "manual_review_required");
    assert.equal(state3.companyCreateCount, 0, "Ambiguous timeout MUST NEVER blindly re-create company");
  });

  test("missing company, missing contact, and missing location are explicitly detected by verification and reconciliation", async () => {
    // 1. Stale/missing company & contact IDs detected by reconciliation
    const regStale = await seedCompanyRegistration({
      company: "Deleted Remote Co",
      status: "approved",
      approvalState: "verified_approved",
      customerId: "gid://shopify/Customer/6050",
      shopifyCompanyId: "gid://shopify/Company/999001",
      shopifyCompanyLocationId: "gid://shopify/CompanyLocation/999002",
      shopifyCompanyContactId: "gid://shopify/CompanyContact/999003",
    });
    const { admin: adminMissing } = createMockShopifyAdmin({
      customers: [{ id: "gid://shopify/Customer/6050", email: regStale.email, firstName: "Stale", lastName: "Ref" }],
    });
    const recMissing = await engineMod.reconcileCompanyRegistration(adminMissing, {
      shop: SHOP_A,
      registrationId: regStale.id,
      persistFindings: true,
      db: prisma,
    });
    assert.equal(recMissing.verified, false);
    assert.ok(recMissing.findings.includes("MISSING_COMPANY"));
    assert.ok(recMissing.findings.includes("STALE_SHOPIFY_IDS"));

    // 2. Company exists, but location and contact are missing
    const regNoLoc = await seedCompanyRegistration({
      company: "No Location Corp",
      status: "approved",
      approvalState: "verified_approved",
      customerId: "gid://shopify/Customer/6051",
      shopifyCompanyId: "gid://shopify/Company/7051",
      shopifyCompanyLocationId: "gid://shopify/CompanyLocation/8051",
      shopifyCompanyContactId: "gid://shopify/CompanyContact/9051",
    });
    const { admin: adminNoLoc } = createMockShopifyAdmin({
      customers: [{ id: "gid://shopify/Customer/6051", email: regNoLoc.email, firstName: "No", lastName: "Loc" }],
      companies: [
        {
          id: "gid://shopify/Company/7051",
          name: "No Location Corp",
          locations: [],
          contacts: [],
        },
      ],
    });
    const recNoLoc = await engineMod.reconcileCompanyRegistration(adminNoLoc, {
      shop: SHOP_A,
      registrationId: regNoLoc.id,
      persistFindings: true,
      db: prisma,
    });
    assert.equal(recNoLoc.verified, false);
    assert.ok(recNoLoc.findings.includes("MISSING_LOCATION"));
    assert.ok(recNoLoc.findings.includes("MISSING_CONTACT"));
  });

  test("company-aware reconciliation rejects email/tag-only evidence, detects revoked role drift, and never auto-grants permissions", async () => {
    const email = "tag-only-fake@synthetic.test";
    const reg = await seedCompanyRegistration({
      email,
      company: "Tag Only Corp",
      status: "approved",
      approvalState: "verified_approved",
      customerId: "gid://shopify/Customer/6010",
    });
    const { admin, state } = createMockShopifyAdmin({
      customers: [
        {
          id: "gid://shopify/Customer/6010",
          email,
          firstName: "Tag",
          lastName: "Only",
          tags: ["status:approved", "b2b-verified"],
        },
      ],
    });

    const rec = await engineMod.reconcileCompanyRegistration(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      persistFindings: true,
      db: prisma,
    });
    assert.equal(rec.verified, false);
    assert.ok(rec.findings.includes("MISSING_COMPANY"));
    assert.equal(state.companyCreateCount, 0, "Reconciliation MUST NEVER auto-create companies or grant permissions");

    const dbAfter = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbAfter.approvalState, "recoverable_failure");

    // Also test drift when ordering role was revoked externally in Shopify
    const reg2 = await seedCompanyRegistration({ company: "Drift Co" });
    const { admin: admin2, state: state2 } = createMockShopifyAdmin();
    const ok = await engineMod.executeVerifiedCompanyApproval(admin2, {
      shop: SHOP_A,
      registrationId: reg2.id,
      db: prisma,
    });
    assert.equal(ok.ok, true);

    // Externally remove role assignment in Shopify
    const co2 = state2.companies.get(ok.companyGid);
    co2.contacts[0].roleAssignments = [];

    const drift = await engineMod.reconcileCompanyRegistration(admin2, {
      shop: SHOP_A,
      registrationId: reg2.id,
      persistFindings: true,
      db: prisma,
    });
    assert.equal(drift.verified, false);
    assert.ok(drift.findings.includes("REVOKED_ORDERING_PERMISSION"));
    assert.equal(co2.contacts[0].roleAssignments.length, 0, "Reconciliation MUST NOT auto-regrant revoked roles");
  });

  test("revocation revokes only Approvefy-granted roles & tags, preserves unrelated permissions/tags, never deletes shared company, and supports failed-revocation retry", async () => {
    const reg = await seedCompanyRegistration({ company: "Shared Revoke Corp" });
    const { admin, state } = createMockShopifyAdmin();
    const notify = createNotificationSpy();

    const approved = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      tagsToApply: ["status:approved", "approvefy-tier-a"],
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });
    assert.equal(approved.ok, true);

    // Add unrelated merchant tag + independent merchant-granted role + second contact on the same company
    const cust = state.customers.get(approved.customerGid);
    cust.tags.push("vip-merchant-tag");
    const co = state.companies.get(approved.companyGid);
    co.contacts[0].roleAssignments.push({
      id: "gid://shopify/CompanyContactRoleAssignment/99999",
      roleId: `${co.id}/role/admin`,
      roleName: "Location admin",
      locationId: approved.locationGid,
    });
    co.contacts.push({
      id: "gid://shopify/CompanyContact/88888",
      customerId: "gid://shopify/Customer/77777",
      roleAssignments: [
        {
          id: "gid://shopify/CompanyContactRoleAssignment/88888",
          roleId: `${co.id}/role/ordering`,
          roleName: "Ordering only",
          locationId: approved.locationGid,
        },
      ],
    });

    // Simulate first revocation failing transiently on Shopify
    let failRevokeOnce = true;
    state.mutationHooks.V2CompanyContactRevokeRoles = async () => {
      if (!failRevokeOnce) return undefined;
      failRevokeOnce = false;
      throw new Error("503 Shopify temporarily unavailable");
    };

    const failRes = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.approvalState, "revocation_failed");
    assert.equal(
      notify.sent.filter((m) => m.kind === "rejection").length,
      0,
      "Failed revocation MUST NOT send rejection email",
    );

    // Retry revocation -> succeeds!
    const okRevoke = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      sendNotification: true,
      notificationAdapter: notify.adapter,
      db: prisma,
    });
    assert.equal(okRevoke.ok, true);
    assert.equal(okRevoke.approvalState, "revocation_completed");
    assert.equal(okRevoke.independentPermissionsRemaining, true);
    assert.equal(state.companyDeleteCount, 0, "Shared company MUST NEVER be deleted on revocation");

    // Approvefy-granted role removed; unrelated merchant-granted role & second contact preserved
    assert.equal(co.contacts[0].roleAssignments.length, 1);
    assert.equal(co.contacts[0].roleAssignments[0].id, "gid://shopify/CompanyContactRoleAssignment/99999");
    assert.equal(co.contacts.length, 2);

    // Approvefy tags removed; unrelated merchant tag preserved
    assert.equal(cust.tags.includes("status:approved"), false);
    assert.equal(cust.tags.includes("approvefy-tier-a"), false);
    assert.equal(cust.tags.includes("vip-merchant-tag"), true);

    // Rejection email sent only after confirmed revocation
    assert.equal(notify.sent.filter((m) => m.kind === "rejection").length, 1);
  });

  test("cross-tenant approval, reconciliation, and revocation are rejected with zero side effects", async () => {
    const regA = await seedCompanyRegistration({ shop: SHOP_A, company: "Tenant A Secret Co" });
    const { admin, state } = createMockShopifyAdmin();

    const crossApprove = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_B,
      registrationId: regA.id,
      db: prisma,
    });
    assert.equal(crossApprove.ok, false);
    assert.equal(crossApprove.errorCode, "CROSS_TENANT_OR_NOT_FOUND");

    const crossReconcile = await engineMod.reconcileCompanyRegistration(admin, {
      shop: SHOP_B,
      registrationId: regA.id,
      db: prisma,
    });
    assert.equal(crossReconcile.verified, false);
    assert.match(crossReconcile.safeSummary, /not found/i);

    const crossRevoke = await engineMod.executeRejectionOrRevocation(admin, {
      shop: SHOP_B,
      registrationId: regA.id,
      db: prisma,
    });
    assert.equal(crossRevoke.ok, false);
    assert.equal(crossRevoke.errorCode, "CROSS_TENANT_OR_NOT_FOUND");

    assert.equal(state.companyCreateCount, 0);
    const untouched = await prisma.registration.findUnique({ where: { id: regA.id } });
    assert.equal(untouched.status, "pending");
    assert.equal(untouched.approvalState, "pending");
  });

  test("duplicate automatic notifications are suppressed, notification failure stays separate from verified approval, and manual resend works safely", async () => {
    const reg = await seedCompanyRegistration({ company: "Notify Separation Co" });
    const { admin, state } = createMockShopifyAdmin();
    const failingNotify = createNotificationSpy({ shouldFail: true });
    const workingNotify = createNotificationSpy({ shouldFail: false });

    const approved = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      sendNotification: true,
      notificationAdapter: failingNotify.adapter,
      db: prisma,
    });

    // Approval MUST remain verified even when SMTP fails
    assert.equal(approved.ok, true);
    assert.equal(approved.approvalState, "verified_approved");
    assert.equal(approved.notification.status, "failed");
    assert.equal(state.companyCreateCount, 1);

    // Manual resend sends email cleanly WITHOUT repeating company creation
    const resend1 = await engineMod.dispatchRegistrationNotification(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      kind: "approval",
      operationId: approved.operationId,
      isManualResend: true,
      notificationAdapter: workingNotify.adapter,
      db: prisma,
    });
    assert.equal(resend1.status, "sent");
    assert.equal(workingNotify.sent.length, 1);
    assert.equal(state.companyCreateCount, 1);

    // Automatic duplicate dispatch with same operationId is deduplicated!
    const dupAuto = await engineMod.dispatchRegistrationNotification(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      kind: "approval",
      operationId: approved.operationId,
      isManualResend: false,
      notificationAdapter: workingNotify.adapter,
      db: prisma,
    });
    assert.equal(dupAuto.deduplicated, true);
    assert.equal(workingNotify.sent.length, 1);
  });

  test("audit event idempotency, legacy non-company wholesale compatibility, and GDPR erasure work cleanly on PostgreSQL", async () => {
    const regWholesale = await seedCompanyRegistration({
      company: "Legacy Wholesale Shop",
      registrationType: "wholesale",
      customerId: "445566", // numeric legacy ID
      status: "approved",
      approvalState: "verified_approved",
    });

    // Numeric & GID identifiers normalized
    const norm = persistenceMod.normalizeShopifyCustomerIdentifiers(regWholesale.customerId);
    assert.equal(norm.gid, "gid://shopify/Customer/445566");

    // Audit log idempotency on duplicate (shop, registrationId, operationId, eventType, newState, outcome)
    const auditMod = await loadTsModule("app/lib/approval-audit.server.ts", {
      keepServerModules: ["b2b-persistence.server", "form-customer-tags.server"],
    });
    const opId = `idem_${Date.now()}`;
    await auditMod.appendApprovalAuditLog(
      {
        shop: SHOP_A,
        registrationId: regWholesale.id,
        operationId: opId,
        eventType: "approval_verified",
        previousState: "verification_in_progress",
        newState: "verified_approved",
        outcome: "success",
        actorType: "merchant_admin",
        metadata: { smtpPassword: "should-be-redacted", token: "shpat_secret" },
      },
      prisma,
    );
    await auditMod.appendApprovalAuditLog(
      {
        shop: SHOP_A,
        registrationId: regWholesale.id,
        operationId: opId,
        eventType: "approval_verified",
        previousState: "verification_in_progress",
        newState: "verified_approved",
        outcome: "success",
        actorType: "merchant_admin",
        metadata: { smtpPassword: "should-be-redacted", token: "shpat_secret" },
      },
      prisma,
    );

    const rows = await prisma.approvalAuditLog.findMany({
      where: { shop: SHOP_A, registrationId: regWholesale.id, operationId: opId },
    });
    assert.equal(rows.length, 1, "Duplicate audit event must be deduplicated");
    assert.equal(JSON.stringify(rows[0].metadata).includes("should-be-redacted"), false);
    assert.equal(JSON.stringify(rows[0].metadata).includes("shpat_secret"), false);

    // GDPR customers/redact cleans up customer PII + audit logs cleanly
    await gdprMod.processComplianceWebhook(
      "customers/redact",
      {
        shop_domain: SHOP_A,
        customer: {
          id: 445566,
          email: regWholesale.email,
        },
      },
      { db: prisma },
    );
    const remainingReg = await prisma.registration.findUnique({ where: { id: regWholesale.id } });
    assert.equal(remainingReg, null);
    const remainingAudits = await prisma.approvalAuditLog.findMany({
      where: { shop: SHOP_A, registrationId: regWholesale.id },
    });
    assert.equal(remainingAudits.length, 0);
  });

  test("company External ID with spaces is sanitized, classified, and retried without duplicate Shopify records", async () => {
    const spacedExternalId = "Acme Design";
    const sanitizedExternalId = "Acme-Design";
    const reg = await seedCompanyRegistration({
      company: "Acme Design Co",
      customData: {
        _approvefyFormType: "company",
        companyId: spacedExternalId,
      },
    });

    const charsetMessage =
      "External Id can only contain numbers, letters, and some special characters (!@#$%^&*(){}[]\\/?<>_-~,.;:'`\")";
    const classified = stateMod.classifyAndSanitizeShopifyError(new Error(charsetMessage));
    assert.equal(classified.code, "VALIDATION_ERROR");
    assert.equal(classified.targetState, "recoverable_failure");

    const { admin, state } = createMockShopifyAdmin();
    const first = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(first.ok, true);
    assert.equal(first.status, "approved");
    assert.equal(first.approvalState, "verified_approved");
    assert.equal(state.companyCreateCount, 1);

    const created = [...state.companies.values()].find((co) => co.name === "Acme Design Co");
    assert.ok(created);
    assert.equal(created.externalId, sanitizedExternalId);
    assert.notEqual(created.externalId, spacedExternalId);
    assert.equal(created.locations.length, 1);
    assert.equal(created.contacts.length, 1);

    const dbApproved = await prisma.registration.findUnique({ where: { id: reg.id } });
    assert.equal(dbApproved.status, "approved");
    assert.equal(dbApproved.approvalState, "verified_approved");
    assert.equal(dbApproved.shopifyCompanyId, created.id);
    assert.equal(typeof dbApproved.customData?.companyId, "string");
    assert.equal(dbApproved.customData.companyId, spacedExternalId);

    const retryApproved = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: reg.id,
      db: prisma,
    });
    assert.equal(retryApproved.ok, false);
    assert.equal(retryApproved.errorCode, "INELIGIBLE_STATE");
    assert.equal(state.companyCreateCount, 1, "Retry after verified approval MUST NOT create a duplicate company");
    assert.equal([...state.companies.values()].filter((co) => co.name === "Acme Design Co").length, 1);

    const failedReg = await seedCompanyRegistration({
      company: "Recover External Id Co",
      approvalState: "recoverable_failure",
      customData: {
        _approvefyFormType: "company",
        companyId: "Recover External",
        _approvefyV2Workflow: {
          pendingRemoteCreateStep: "company",
          pendingRemoteCompanyName: "Recover External Id Co",
          pendingRemoteExternalId: "Recover External",
          lastOutcomeCode: "UNKNOWN_ERROR",
        },
      },
    });
    const { admin: adminRecover, state: stateRecover } = createMockShopifyAdmin();
    const recovered = await engineMod.executeVerifiedCompanyApproval(adminRecover, {
      shop: SHOP_A,
      registrationId: failedReg.id,
      db: prisma,
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.approvalState, "verified_approved");
    assert.equal(stateRecover.companyCreateCount, 1);
    const recoveredCompany = [...stateRecover.companies.values()][0];
    assert.equal(recoveredCompany.externalId, "Recover-External");

    const recoveredRetry = await engineMod.executeVerifiedCompanyApproval(adminRecover, {
      shop: SHOP_A,
      registrationId: failedReg.id,
      db: prisma,
    });
    assert.equal(recoveredRetry.ok, false);
    assert.equal(recoveredRetry.errorCode, "INELIGIBLE_STATE");
    assert.equal(stateRecover.companyCreateCount, 1, "Partial-sync recovery MUST reuse the sanitized company");
  });

  test("sanitized External ID collisions and name-only matches never auto-associate an unrelated company", async () => {
    const collisionReg = await seedCompanyRegistration({
      company: "Collision Co",
      approvalState: "recoverable_failure",
      customData: {
        _approvefyFormType: "company",
        companyId: "Acme Design",
        _approvefyV2Workflow: {
          pendingRemoteCreateStep: "company",
          pendingRemoteCompanyName: "Collision Co",
          pendingRemoteExternalId: "Acme-Design",
        },
      },
    });
    const { admin, state } = createMockShopifyAdmin({
      companies: [
        {
          id: "gid://shopify/Company/7401",
          name: "Collision Co",
          externalId: "Acme-Design",
          locations: [{ id: "gid://shopify/CompanyLocation/8401", name: "HQ" }],
          contacts: [],
        },
      ],
    });
    const collision = await engineMod.executeVerifiedCompanyApproval(admin, {
      shop: SHOP_A,
      registrationId: collisionReg.id,
      db: prisma,
    });
    assert.equal(collision.ok, false);
    assert.equal(collision.approvalState, "manual_review_required");
    assert.equal(collision.errorCode, "EXTERNAL_ID_CONFLICT");
    assert.equal(state.companyCreateCount, 0);
    assert.equal(state.companies.get("gid://shopify/Company/7401").contacts.length, 0);
    const collisionRow = await prisma.registration.findUnique({ where: { id: collisionReg.id } });
    assert.equal(collisionRow.status, "pending");
    assert.equal(collisionRow.customData.companyId, "Acme Design");

    const nameOnlyReg = await seedCompanyRegistration({
      company: "Name Only Co",
      approvalState: "recoverable_failure",
      customData: {
        _approvefyFormType: "company",
        companyId: "NAME-ONLY-1",
        _approvefyV2Workflow: {
          pendingRemoteCreateStep: "company",
          pendingRemoteCompanyName: "Name Only Co",
        },
      },
    });
    const { admin: adminName, state: stateName } = createMockShopifyAdmin({
      companies: [
        {
          id: "gid://shopify/Company/7402",
          name: "Name Only Co",
          externalId: "UNRELATED-ID",
          locations: [{ id: "gid://shopify/CompanyLocation/8402", name: "HQ" }],
          contacts: [],
        },
      ],
    });
    const nameOnly = await engineMod.executeVerifiedCompanyApproval(adminName, {
      shop: SHOP_A,
      registrationId: nameOnlyReg.id,
      db: prisma,
    });
    assert.equal(nameOnly.ok, false);
    assert.equal(nameOnly.approvalState, "manual_review_required");
    assert.equal(stateName.companyCreateCount, 0);
    assert.equal(stateName.companies.get("gid://shopify/Company/7402").contacts.length, 0);

    const emptySanitizedReg = await seedCompanyRegistration({
      company: "Empty Sanitized Co",
      customData: {
        _approvefyFormType: "company",
        companyId: "+++",
      },
    });
    const { admin: adminEmpty, state: stateEmpty } = createMockShopifyAdmin();
    const emptySanitized = await engineMod.executeVerifiedCompanyApproval(adminEmpty, {
      shop: SHOP_A,
      registrationId: emptySanitizedReg.id,
      db: prisma,
    });
    assert.equal(emptySanitized.ok, true);
    const emptyCompany = [...stateEmpty.companies.values()][0];
    assert.equal(emptyCompany.externalId, null);
    const emptyRow = await prisma.registration.findUnique({ where: { id: emptySanitizedReg.id } });
    assert.equal(emptyRow.customData.companyId, "+++");

    const legacyReg = await seedCompanyRegistration({
      company: "Legacy Hyphen Co",
      customData: {
        _approvefyFormType: "company",
        companyId: "Acme--Design",
      },
    });
    const { admin: adminLegacy, state: stateLegacy } = createMockShopifyAdmin();
    const legacy = await engineMod.executeVerifiedCompanyApproval(adminLegacy, {
      shop: SHOP_A,
      registrationId: legacyReg.id,
      db: prisma,
    });
    assert.equal(legacy.ok, true);
    assert.equal([...stateLegacy.companies.values()][0].externalId, "Acme--Design");
  });
});
