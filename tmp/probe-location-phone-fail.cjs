/* eslint-disable no-console */
"use strict";

const { adminGraphql } = require("../scripts/staging/lib/offline-admin-graphql.cjs");

async function main() {
  const locId = "gid://shopify/CompanyLocation/248480923695";
  const phone = "+947637985543242";

  const withPhone = await adminGraphql({
    query: `mutation($companyLocationId: ID!, $input: CompanyLocationUpdateInput!) {
      companyLocationUpdate(companyLocationId: $companyLocationId, input: $input) {
        companyLocation { id phone }
        userErrors { field message code }
      }
    }`,
    variables: {
      companyLocationId: locId,
      input: {
        name: "asdasd",
        phone,
        buyerExperienceConfiguration: {
          editableShippingAddress: false,
          checkoutToDraft: false,
          paymentTermsTemplateId: null,
        },
      },
    },
  });
  console.log("withPhone", JSON.stringify(withPhone.graphql, null, 2));

  // Also try ensure metafield definition + grant publish
  const def = await adminGraphql({
    query: `mutation {
      metafieldDefinitionCreate(definition: {
        namespace: "$app:approvefy"
        key: "b2b_checkout_grants"
        name: "Approvefy B2B Checkout Grants"
        type: "json"
        ownerType: CUSTOMER
      }) {
        createdDefinition { id }
        userErrors { field message code }
      }
    }`,
  });
  console.log("metafieldDef", JSON.stringify(def.graphql, null, 2));

  const grantWrite = await adminGraphql({
    query: `mutation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key namespace value compareDigest }
        userErrors { field message code }
      }
    }`,
    variables: {
      metafields: [
        {
          ownerId: "gid://shopify/Customer/9677356400687",
          namespace: "$app:approvefy",
          key: "b2b_checkout_grants",
          type: "json",
          value: JSON.stringify({
            v: 1,
            grants: [
              {
                companyId: "gid://shopify/Company/20631027759",
                locationId: "gid://shopify/CompanyLocation/248480923695",
                contactId: "gid://shopify/CompanyContact/4137877551",
                status: "active",
                rev: 1,
              },
            ],
          }),
        },
      ],
    },
  });
  console.log("grantWrite", JSON.stringify(grantWrite.graphql, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
