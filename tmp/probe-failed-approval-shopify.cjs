/* eslint-disable no-console */
"use strict";

const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

async function main() {
  const q = await adminGraphql({
    query: `query {
      customer(id: "gid://shopify/Customer/9677356400687") {
        id
        email
        tags
        companyContactProfiles {
          id
          company { id name }
        }
        metafield(namespace: "$app:approvefy", key: "b2b_checkout_grants") {
          id
          value
          type
          compareDigest
        }
      }
      company(id: "gid://shopify/Company/20631027759") {
        id
        name
        contactRoles(first: 20) {
          nodes { id name }
        }
        locations(first: 5) {
          nodes {
            id
            name
            phone
            buyerExperienceConfiguration {
              editableShippingAddress
              checkoutToDraft
              paymentTermsTemplate { id name }
            }
            taxSettings { taxExempt taxRegistrationId }
          }
        }
        contacts(first: 5) {
          nodes {
            id
            customer { id email }
            roleAssignments(first: 10) {
              nodes {
                id
                companyLocation { id }
                role { id name }
              }
            }
          }
        }
      }
    }`,
  });
  console.log(JSON.stringify(q.graphql, null, 2));

  // Reproduce location update / tax update that approval Step 11 runs
  const locId = "gid://shopify/CompanyLocation/248480923695";
  const locUpdate = await adminGraphql({
    query: `mutation($companyLocationId: ID!, $input: CompanyLocationUpdateInput!) {
      companyLocationUpdate(companyLocationId: $companyLocationId, input: $input) {
        companyLocation { id }
        userErrors { field message code }
      }
    }`,
    variables: {
      companyLocationId: locId,
      input: {
        name: "asdasd",
        buyerExperienceConfiguration: {
          editableShippingAddress: false,
          checkoutToDraft: false,
          paymentTermsTemplateId: null,
        },
      },
    },
  });
  console.log("locUpdate", JSON.stringify(locUpdate.graphql, null, 2));

  const taxUpdate = await adminGraphql({
    query: `mutation($companyLocationId: ID!, $taxExempt: Boolean!, $taxRegistrationId: String) {
      companyLocationTaxSettingsUpdate(
        companyLocationId: $companyLocationId
        taxExempt: $taxExempt
        taxRegistrationId: $taxRegistrationId
      ) {
        companyLocation { id }
        userErrors { field message code }
      }
    }`,
    variables: {
      companyLocationId: locId,
      taxExempt: false,
      taxRegistrationId: null,
    },
  });
  console.log("taxUpdate", JSON.stringify(taxUpdate.graphql, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
