/**
 * Address autocomplete, country-aware postal validation, and B2B location country sync.
 * Google and Shopify are mocked. No live customer or storefront traffic.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const autocomplete = await loadTsModule("app/lib/address-autocomplete.ts");
const intl = await loadTsModule("app/lib/international-address.ts");
const cti = await loadTsModule("app/lib/company-tax-information.server.ts", {
  keepServerModules: ["company-tax-information.server"],
});
const catalog = await loadTsModule("app/lib/b2b-catalog-assignment.ts");
const places = await loadTsModule("app/lib/google-places.server.ts", {
  keepServerModules: ["google-places.server"],
});

test("autocomplete stays off unless the Address field explicitly enables it", () => {
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "address" }), false);
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "address", addressAutocomplete: true }), true);
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "city", addressAutocomplete: true }), false);
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /addressAutocompleteEnable/);
  assert.match(builder, /normalizedType === "address" \? o.addressAutocomplete === true/);
});

test("Places region codes follow ccTLD rules and suggestion parsing caps at five", () => {
  assert.equal(autocomplete.normalizePlacesRegionCode("GB"), "uk");
  assert.equal(autocomplete.normalizePlacesRegionCode("Réunion"), "re");
  assert.equal(autocomplete.ADDRESS_AUTOCOMPLETE_MIN_CHARS, 3);
  assert.equal(autocomplete.ADDRESS_AUTOCOMPLETE_DEBOUNCE_MS, 350);
  const suggestions = autocomplete.parseAutocompleteSuggestions({
    suggestions: Array.from({ length: 7 }, (_, i) => ({
      placePrediction: {
        placeId: `placeId${i}xxxx`,
        text: { text: `Street ${i}` },
      },
    })),
  });
  assert.equal(suggestions.length, 5);
});

test("place details map onto existing address fields without inventing extras", () => {
  const mapped = autocomplete.mapPlaceAddressComponents([
    { longText: "12", types: ["street_number"] },
    { longText: "Rue de Paris", types: ["route"] },
    { longText: "Apt 4", types: ["subpremise"] },
    { longText: "Saint-Denis", types: ["locality"] },
    { longText: "97400", types: ["postal_code"] },
    { shortText: "RE", longText: "Réunion", types: ["country"] },
  ]);
  assert.equal(mapped.address1, "12 Rue de Paris");
  assert.equal(mapped.address2, "Apt 4");
  assert.equal(mapped.city, "Saint-Denis");
  assert.equal(mapped.zip, "97400");
  assert.equal(mapped.countryCode, "RE");
});

test("country-aware postal validation accepts Réunion and rejects invalid formats", () => {
  assert.equal(intl.validateInternationalPostalCode("97400", "RE").ok, true);
  assert.equal(intl.validateInternationalPostalCode("9740", "RE").ok, false);
  assert.equal(intl.validateInternationalPostalCode("75008", "FR").ok, true);
  assert.equal(intl.validateInternationalPostalCode("", "HK").ok, true);
  assert.equal(intl.validateInternationalPostalCode("ABCDE", "US").ok, false);
  const fr = intl.validateInternationalPostalCode("12", "FR", "fr");
  assert.equal(fr.ok, false);
  assert.match(fr.message, /code postal/i);
});

test("registration country names normalize before Shopify company address assignment", () => {
  const input = cti.buildCompanyAddressInputFromCustomData({
    address: "12 Rue de Paris",
    city: "Saint-Denis",
    zipCode: "97400",
    country: "Réunion",
  });
  assert.equal(input.countryCode, "RE");
  assert.equal(input.address1, "12 Rue de Paris");
  assert.equal(input.zip, "97400");
});

test("company location assignment uses shipping only and reports Shopify errors", async () => {
  const calls = [];
  const admin = {
    graphql: async (_query, opts) => {
      calls.push(opts.variables);
      return {
        json: async () => ({
          data: {
            companyLocationAssignAddress: {
              addresses: [],
              userErrors: [{ field: ["address", "zip"], message: "Zip is invalid" }],
            },
          },
        }),
      };
    },
  };
  const result = await cti.assignCompanyLocationAddressFromRegistration(
    admin,
    "gid://shopify/CompanyLocation/11",
    {
      address: "12 Rue de Paris",
      city: "Saint-Denis",
      zipCode: "97400",
      country: "RE",
    },
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /Zip is invalid/);
  assert.deepEqual(calls[0].addressTypes, ["SHIPPING"]);
});

test("catalog assignment no longer hides address failures behind missing country", () => {
  const server = read("app/lib/b2b-catalog-assignment.server.ts");
  assert.doesNotMatch(server, /Address assignment is best-effort/);
  assert.match(server, /Shopify did not save the registration country/);
  assert.match(server, /readRegistrationCountryRaw/);
  const membership = catalog.evaluateMarketMembership({
    marketStatus: "ACTIVE",
    marketType: "COMPANY_LOCATION",
    conditionTypes: ["REGION"],
    companyLocationApplicationLevel: "ALL",
    specifiedCompanyLocationIds: [],
    regionApplicationLevel: "ALL",
    regionCountryCodes: [],
    companyLocationId: "gid://shopify/CompanyLocation/11",
    shippingCountryCode: null,
  });
  assert.equal(membership.missingAddress, true);
});

test("storefront autocomplete is lazy, uses the existing Address input, and never requires a Place ID", () => {
  const main = read("extensions-src/registration-form/registration-form.js");
  const ac = read("extensions-src/registration-form/address-autocomplete.js");
  const register = read("app/routes/api.register.tsx");
  const route = read("app/routes/api.address-autocomplete.tsx");
  const places = read("app/lib/google-places.server.ts");
  assert.match(main, /maybeInitAddressAutocomplete/);
  assert.match(main, /address-autocomplete\.js/);
  assert.match(ac, /350/);
  assert.match(ac, /q\.length < 3/);
  assert.match(ac, /Google Maps/);
  assert.match(ac, /\/address-autocomplete/);
  assert.doesNotMatch(ac, /\/api\/address-autocomplete/);
  assert.doesNotMatch(ac, /GOOGLE_PLACES_API_KEY/);
  assert.match(route, /authenticate\.public\.appProxy/);
  assert.match(places, /GOOGLE_PLACES_API_KEY/);
  assert.doesNotMatch(register, /placeId/);
  assert.doesNotMatch(register, /GOOGLE_PLACES_API_KEY/);
});

test("missing Google credentials and mock mode never block manual registration", async () => {
  const previousKey = process.env.GOOGLE_PLACES_API_KEY;
  const previousMock = process.env.APPROVEFY_PLACES_MOCK;
  delete process.env.GOOGLE_PLACES_API_KEY;
  delete process.env.APPROVEFY_PLACES_MOCK;
  const empty = await places.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    sessionToken: "sessiontoken1",
    country: "RE",
  });
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.data, []);

  process.env.APPROVEFY_PLACES_MOCK = "1";
  const mocked = await places.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    sessionToken: "sessiontoken1",
    country: "Réunion",
  });
  assert.equal(mocked.ok, true);
  assert.equal(mocked.data.length, 1);
  const details = await places.fetchPlaceAddressDetails({
    placeId: mocked.data[0].placeId,
    sessionToken: "sessiontoken1",
    country: "RE",
  });
  assert.equal(details.ok, true);
  assert.equal(details.data.countryCode, "RE");
  assert.equal(details.data.zip, "97400");

  if (previousKey == null) delete process.env.GOOGLE_PLACES_API_KEY;
  else process.env.GOOGLE_PLACES_API_KEY = previousKey;
  if (previousMock == null) delete process.env.APPROVEFY_PLACES_MOCK;
  else process.env.APPROVEFY_PLACES_MOCK = previousMock;
});

test("mocked Places requests use session tokens, country filters, and a details field mask", async () => {
  const previousKey = process.env.GOOGLE_PLACES_API_KEY;
  const previousMock = process.env.APPROVEFY_PLACES_MOCK;
  process.env.GOOGLE_PLACES_API_KEY = "test-key";
  delete process.env.APPROVEFY_PLACES_MOCK;
  const calls = [];
  places.setPlacesFetchForTests(async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes(":autocomplete")) {
      return {
        ok: true,
        json: async () => ({
          suggestions: [
            {
              placePrediction: {
                placeId: "ChIJExamplePlace1",
                text: { text: "12 Rue de Paris" },
              },
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        addressComponents: [
          { longText: "12", types: ["street_number"] },
          { longText: "Rue de Paris", types: ["route"] },
          { longText: "Saint-Denis", types: ["locality"] },
          { longText: "97400", types: ["postal_code"] },
          { shortText: "RE", types: ["country"] },
        ],
      }),
    };
  });
  const suggestions = await places.fetchAddressSuggestions({
    input: "12 Rue",
    sessionToken: "sessiontoken1",
    country: "RE",
    language: "fr",
  });
  assert.equal(suggestions.ok, true);
  assert.equal(suggestions.data[0].placeId, "ChIJExamplePlace1");
  const autoBody = JSON.parse(String(calls[0].init.body));
  assert.equal(autoBody.sessionToken, "sessiontoken1");
  assert.deepEqual(autoBody.includedRegionCodes, ["re"]);
  assert.equal(calls[0].init.headers["X-Goog-FieldMask"].includes("placeId"), true);
  const details = await places.fetchPlaceAddressDetails({
    placeId: "ChIJExamplePlace1",
    sessionToken: "sessiontoken1",
    country: "GB",
    language: "en",
  });
  assert.equal(details.data.address1, "12 Rue de Paris");
  assert.match(String(calls[1].url), /sessionToken=sessiontoken1/);
  assert.match(String(calls[1].url), /regionCode=uk/);
  places.setPlacesFetchForTests(null);
  if (previousKey == null) delete process.env.GOOGLE_PLACES_API_KEY;
  else process.env.GOOGLE_PLACES_API_KEY = previousKey;
  if (previousMock == null) delete process.env.APPROVEFY_PLACES_MOCK;
  else process.env.APPROVEFY_PLACES_MOCK = previousMock;
});

test("duplicate catalog retry still skips Classic password activation", () => {
  const retry = read("app/routes/app.customers.$id.tsx");
  const retryBlock = retry.slice(retry.indexOf('intent === "retryCatalogSync"'), retry.indexOf('intent === "retryApproval"'));
  assert.doesNotMatch(retryBlock, /activateNewClassicCustomerWithStoredPassword/);
  assert.match(retryBlock, /assignAddressFromRegistration: true/);
});
