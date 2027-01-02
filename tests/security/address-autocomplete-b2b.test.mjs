/**
 * Address autocomplete, country-aware postal validation, and B2B location country sync.
 * Géoplateforme and Shopify are mocked. No live customer or storefront traffic.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadTsModule } from "../lib/load-ts.mjs";
import { readFormFieldsLiquid } from "../lib/read-form-fields.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

const autocomplete = await loadTsModule("app/lib/address-autocomplete.ts");
const intl = await loadTsModule("app/lib/international-address.ts");
const cti = await loadTsModule("app/lib/company-tax-information.server.ts", {
  keepServerModules: ["company-tax-information.server"],
});
const catalog = await loadTsModule("app/lib/b2b-catalog-assignment.ts");
const geopf = await loadTsModule("app/lib/geopf-autocomplete.server.ts", {
  keepServerModules: ["geopf-autocomplete.server"],
});

test("autocomplete stays off unless the Address field explicitly enables it", () => {
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "address" }), false);
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "address", addressAutocomplete: true }), true);
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "address1", addressAutocomplete: true }), true);
  assert.equal(autocomplete.isAddressAutocompleteEnabled({ type: "city", addressAutocomplete: true }), false);
  const builder = read("app/routes/app.form-builder.tsx");
  assert.match(builder, /addressAutocompleteEnable/);
  assert.match(builder, /normalizedFieldType === "address"/);
  assert.match(builder, /normalizedType === "address" \? o.addressAutocomplete === true/);
  assert.match(builder, /"address1"/);
});

test("BAN completion mapping is country-aware and caps suggestions at five", () => {
  assert.equal(autocomplete.geopfTerrForCountry("FR"), "METROPOLE");
  assert.equal(autocomplete.geopfTerrForCountry("RE"), "974");
  assert.equal(autocomplete.geopfSearchDepcodeForCountry("RE"), "97");
  assert.equal(autocomplete.geopfSearchDepcodeForCountry("FR"), null);
  assert.equal(autocomplete.isBanCoveredCountry("US"), false);
  assert.equal(autocomplete.isBanCoveredCountry("RE"), true);
  assert.equal(autocomplete.ADDRESS_AUTOCOMPLETE_MIN_CHARS, 3);
  assert.equal(autocomplete.ADDRESS_AUTOCOMPLETE_DEBOUNCE_MS, 350);
  const suggestions = autocomplete.parseGeopfCompletionSuggestions({
    status: "OK",
    results: Array.from({ length: 7 }, (_, i) => ({
      fulltext: `${i} Rue de Paris, 97400 Saint-Denis`,
      city: "Saint-Denis",
      zipcode: "97400",
      street: "Rue de Paris",
      kind: "housenumber",
    })),
  }, "RE");
  assert.equal(suggestions.length, 5);
  assert.equal(suggestions[0].address.countryCode, "RE");
  assert.equal(suggestions[0].address.address1, "0 Rue de Paris");
});

test("Géoplateforme completion maps onto existing address fields without inventing extras", () => {
  const mapped = autocomplete.mapGeopfCompletionRow({
    fulltext: "12 Rue de Paris, 97400 Saint-Denis",
    city: "Saint-Denis",
    zipcode: "97400",
    street: "Rue de Paris",
    kind: "housenumber",
    metropole: false,
  }, "RE");
  assert.equal(mapped.address1, "12 Rue de Paris");
  assert.equal(mapped.address2, "");
  assert.equal(mapped.city, "Saint-Denis");
  assert.equal(mapped.zip, "97400");
  assert.equal(mapped.countryCode, "RE");
  const municipality = autocomplete.mapGeopfCompletionRow({
    fulltext: "Saint-Denis, 97400 Saint-Denis",
    city: "Saint-Denis",
    zipcode: "97400",
    kind: "municipality",
  }, "RE");
  assert.equal(municipality.address1, "");
  assert.equal(municipality.city, "Saint-Denis");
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

test("storefront autocomplete is lazy, uses the existing Address input, and never requires a paid provider", () => {
  const main = read("extensions-src/registration-form/registration-form.js");
  const ac = read("extensions-src/registration-form/address-autocomplete.js");
  const register = read("app/routes/api.register.tsx");
  const route = read("app/routes/api.address-autocomplete.tsx");
  const client = read("app/lib/geopf-autocomplete.server.ts");
  const helpers = read("app/lib/address-autocomplete.ts");
  assert.match(main, /maybeInitAddressAutocomplete/);
  assert.match(main, /address-autocomplete\.js/);
  assert.match(read("extensions-src/registration-form/registration-form-fields.js"), /addrType === 'address1'/);
  assert.match(main, /address1: 'address'/);
  const liquid = readFormFieldsLiquid(repoRoot);
  assert.match(liquid, /ftype == 'address1'/);
  assert.match(ac, /350/);
  assert.match(ac, /q\.length < 3/);
  assert.match(ac, /Base Adresse Nationale/);
  assert.match(ac, /\/address-autocomplete/);
  assert.match(ac, /if \(address\.address1\) input\.value = address\.address1/);
  assert.doesNotMatch(ac, /else if \(row\.label\) input\.value = row\.label/);
  assert.match(ac, /hasAddress2\(form\)/);
  assert.match(ac, /if \(el\.disabled\) continue/);
  assert.doesNotMatch(ac, /\/api\/address-autocomplete/);
  assert.doesNotMatch(ac, /GOOGLE_PLACES_API_KEY/);
  assert.doesNotMatch(ac, /Google Maps/);
  assert.doesNotMatch(ac, /sessionToken/);
  assert.match(route, /authenticate\.public\.appProxy/);
  assert.match(route, /checkGeopfOutboundRateLimit/);
  const durable = read("app/lib/rate-limit-durable.server.ts");
  assert.match(durable, /address_autocomplete_geopf/);
  assert.match(durable, /windowSeconds: 1/);
  const packager = read("scripts/package-preview-storefront.mjs");
  assert.match(packager, /address-autocomplete\.js/);
  assert.match(packager, /customer-approval-preview/);
  assert.match(helpers, /data\.geopf\.fr\/geocodage\/completion/);
  assert.match(helpers, /data\.geopf\.fr\/geocodage\/search/);
  assert.match(client, /GEOPF_COMPLETION_URL/);
  assert.match(client, /GEOPF_SEARCH_URL/);
  assert.match(main, /maybeInitAddressAutocomplete\(getRegistrationFormElement\(\)/);
  assert.match(main, /if \(fresh\.fields && fresh\.fields\.length\)/);
  assert.doesNotMatch(client, /api-adresse\.data\.gouv\.fr/);
  assert.doesNotMatch(client, /googleapis\.com/);
  assert.doesNotMatch(helpers, /api-adresse\.data\.gouv\.fr/);
  assert.doesNotMatch(helpers, /googleapis\.com/);
  assert.doesNotMatch(register, /placeId/);
  assert.doesNotMatch(register, /GOOGLE_PLACES_API_KEY/);
  assert.equal(fs.existsSync(path.join(repoRoot, "app/lib/google-places.server.ts")), false);
});

test("unsupported countries, mock mode, and empty BAN coverage never block manual registration", async () => {
  const previousMock = process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  geopf.setAutocompleteFetchForTests(async () => {
    throw new Error("live Géoplateforme must not be called in tests");
  });

  const unsupported = await geopf.fetchAddressSuggestions({
    input: "12 Main Street",
    country: "US",
  });
  assert.equal(unsupported.ok, true);
  assert.deepEqual(unsupported.data, []);

  process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = "1";
  const mocked = await geopf.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    country: "Réunion",
  });
  assert.equal(mocked.ok, true);
  assert.equal(mocked.data.length, 1);
  assert.equal(mocked.data[0].address.countryCode, "RE");
  assert.equal(mocked.data[0].address.zip, "97400");

  if (previousMock == null) delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  else process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = previousMock;
  geopf.setAutocompleteFetchForTests(null);
});

test("mocked Géoplateforme requests use the official completion endpoint and country filters", async () => {
  const previousMock = process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  geopf.resetAutocompleteOutboundLimitForTests();
  const calls = [];
  geopf.setAutocompleteFetchForTests(async (url, init) => {
    calls.push({ url: String(url), init });
    return {
      ok: true,
      json: async () => ({
        status: "OK",
        results: [
          {
            fulltext: "12 Rue de Paris, 97400 Saint-Denis",
            city: "Saint-Denis",
            zipcode: "97400",
            street: "Rue de Paris",
            kind: "housenumber",
            metropole: false,
          },
        ],
      }),
    };
  });
  const suggestions = await geopf.fetchAddressSuggestions({
    input: "12 Rue",
    country: "RE",
  });
  assert.equal(suggestions.ok, true);
  assert.equal(suggestions.data[0].address.address1, "12 Rue de Paris");
  assert.match(String(calls[0].url), /https:\/\/data\.geopf\.fr\/geocodage\/completion\/\?/);
  assert.match(String(calls[0].url), /text=12/);
  assert.match(String(calls[0].url), /type=StreetAddress/);
  assert.match(String(calls[0].url), /maximumResponses=5/);
  assert.match(String(calls[0].url), /terr=974/);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls.length, 1);
  assert.doesNotMatch(String(calls[0].url), /api-adresse\.data\.gouv\.fr/);
  assert.doesNotMatch(String(calls[0].url), /googleapis/);

  geopf.setAutocompleteFetchForTests(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  const limited = await geopf.fetchAddressSuggestions({
    input: "12 Rue",
    country: "FR",
  });
  assert.equal(limited.ok, false);
  assert.equal(limited.unavailable, true);

  geopf.setAutocompleteFetchForTests(null);
  if (previousMock == null) delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  else process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = previousMock;
});

test("Réunion completion misses fall back to official Géoplateforme search", async () => {
  const previousMock = process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  geopf.resetAutocompleteOutboundLimitForTests();
  const calls = [];
  geopf.setAutocompleteFetchForTests(async (url) => {
    calls.push(String(url));
    if (String(url).includes("/completion/")) {
      return { ok: true, json: async () => ({ status: "OK", results: [] }) };
    }
    return {
      ok: true,
      json: async () => ({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              label: "16 Rue Henri Leveneur 97400 Saint-Denis",
              name: "16 Rue Henri Leveneur",
              postcode: "97400",
              city: "Saint-Denis",
              street: "Rue Henri Leveneur",
              type: "housenumber",
              housenumber: "16",
            },
          },
          {
            type: "Feature",
            properties: {
              label: "16 Rue Henri Becquerel 97122 Baie-Mahault",
              name: "16 Rue Henri Becquerel",
              postcode: "97122",
              city: "Baie-Mahault",
              street: "Rue Henri Becquerel",
              type: "housenumber",
            },
          },
        ],
      }),
    };
  });
  const suggestions = await geopf.fetchAddressSuggestions({
    input: "16 rue henr",
    country: "La Réunion",
  });
  assert.equal(suggestions.ok, true);
  assert.equal(suggestions.data.length, 1);
  assert.equal(suggestions.data[0].address.address1, "16 Rue Henri Leveneur");
  assert.equal(suggestions.data[0].address.city, "Saint-Denis");
  assert.equal(suggestions.data[0].address.zip, "97400");
  assert.equal(suggestions.data[0].address.countryCode, "RE");
  assert.match(calls[0], /\/completion\/\?/);
  assert.match(calls[0], /terr=974/);
  assert.match(calls[1], /\/search\?/);
  assert.match(calls[1], /depcode=97/);
  assert.doesNotMatch(calls[1], /depcode=974/);
  geopf.setAutocompleteFetchForTests(null);
  if (previousMock == null) delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  else process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = previousMock;
});

test("unsupported-country and provider-failure paths keep empty suggestions", async () => {
  const previousMock = process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  geopf.resetAutocompleteOutboundLimitForTests();
  geopf.setAutocompleteFetchForTests(async () => {
    throw new Error("timeout");
  });
  const timedOut = await geopf.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    country: "FR",
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.unavailable, true);

  geopf.setAutocompleteFetchForTests(async () => ({
    ok: true,
    json: async () => ({ status: "OK", results: [] }),
  }));
  const empty = await geopf.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    country: "FR",
  });
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.data, []);

  const france = autocomplete.geopfTerrForCountry(autocomplete.resolveAutocompleteCountry("France"));
  const reunion = autocomplete.geopfTerrForCountry(autocomplete.resolveAutocompleteCountry("Réunion"));
  assert.equal(france, "METROPOLE");
  assert.equal(reunion, "974");
  assert.equal(autocomplete.resolveAutocompleteCountry("La Réunion"), "RE");
  assert.equal(autocomplete.resolveAutocompleteCountry("la reunion"), "RE");
  assert.equal(autocomplete.isBanCoveredCountry(autocomplete.resolveAutocompleteCountry("US")), false);

  geopf.setAutocompleteFetchForTests(null);
  if (previousMock == null) delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  else process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = previousMock;
});

test("duplicate catalog retry still skips Classic password activation", () => {
  const retry = read("app/routes/app.customers.$id.tsx");
  const retryBlock = retry.slice(retry.indexOf('intent === "retryCatalogSync"'), retry.indexOf('intent === "retryApproval"'));
  assert.doesNotMatch(retryBlock, /activateNewClassicCustomerWithStoredPassword/);
  assert.match(retryBlock, /assignAddressFromRegistration: true/);
});
