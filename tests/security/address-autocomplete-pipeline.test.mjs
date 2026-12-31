/**
 * Configuration-to-storefront address autocomplete contract.
 * Covers Form Builder persistence, public snapshot, Liquid first paint,
 * lazy init, Réunion country handling, and Géoplateforme mapping.
 * No live customer data and no storefront browser session.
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

const snapshotMod = await loadTsModule("app/lib/storefront-form-snapshot.ts");
const autocomplete = await loadTsModule("app/lib/address-autocomplete.ts");
const geopf = await loadTsModule("app/lib/geopf-autocomplete.server.ts", {
  keepServerModules: ["geopf-autocomplete.server"],
});

function snapshotInput(fields) {
  return {
    formId: "form_b2b_address",
    fields,
    defaultLanguage: "fr",
    languages: ["fr", "en"],
    appearanceCss: "",
    collectRegistrationPassword: false,
    accountVersion: "new",
  };
}

test("saved B2B address1 forms publish addressAutocomplete without recreation", () => {
  const built = snapshotMod.buildPublicStorefrontFormSnapshot(
    snapshotInput([
      { type: "address1", label: "Address", enabled: true, addressAutocomplete: true },
      { type: "city", label: "City", enabled: true },
      { type: "zip_code", label: "Postal code", enabled: true },
      { type: "country", label: "Country", enabled: true },
    ]),
  );
  assert.equal("error" in built, false);
  const address = built.snapshot.fields.find((field) => field.type === "address");
  assert.ok(address);
  assert.equal(address.addressAutocomplete, true);
  assert.equal(built.snapshot.formId, "form_b2b_address");
});

test("Liquid first paint and storefront JS keep native address aliases", () => {
  const liquid = readFormFieldsLiquid(repoRoot);
  const main = read("extensions-src/registration-form/registration-form.js");
  const ac = read("extensions-src/registration-form/address-autocomplete.js");
  const embed = read("extensions/registration-form/snippets/registration-form-embed.liquid");
  const block = read("extensions/registration-form/blocks/registration-form.liquid");
  assert.match(liquid, /if ftype == 'address1' or ftype == 'address_1'/);
  assert.match(liquid, /when 'address'/);
  assert.match(liquid, /assign fname = 'address'/);
  assert.match(main, /address1: 'address'/);
  assert.match(main, /maybeInitAddressAutocomplete/);
  assert.match(main, /config\.fields = fresh\.fields/);
  assert.match(ac, /AbortError/);
  assert.match(main, /address-autocomplete\.js/);
  assert.match(ac, /input\[name="address"\]/);
  assert.match(ac, /input\[name="address1"\]/);
  assert.match(ac, /custom-country-select-dropdown input\[name="country"\]/);
  assert.doesNotMatch(ac, /phoneCountryIso/);
  assert.match(embed, /registration-form\.js/);
  assert.match(block, /registration-form\.js/);
  assert.equal(
    fs.existsSync(path.join(repoRoot, "extensions/registration-form/assets/address-autocomplete.js")),
    true,
  );
});

test("preview packaging keeps autocomplete on the preview App Proxy path", () => {
  const packager = read("scripts/package-preview-storefront.mjs");
  const previewFixture = read("tests/fixtures/shopify-preview/registration-form-embed.liquid");
  assert.match(packager, /customer-approval-preview/);
  assert.match(packager, /address-autocomplete\.js/);
  assert.match(previewFixture, /customer-approval-preview/);
});

test("Géoplateforme completion and search fixtures map Réunion addresses", () => {
  const completion = autocomplete.parseGeopfCompletionSuggestions(
    {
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
    },
    "RE",
  );
  assert.equal(completion[0].address.address1, "12 Rue de Paris");
  assert.equal(completion[0].address.zip, "97400");
  assert.equal(completion[0].address.countryCode, "RE");

  const emptyCompletion = autocomplete.parseGeopfCompletionSuggestions(
    { status: "OK", results: [] },
    "RE",
  );
  assert.deepEqual(emptyCompletion, []);

  const search = autocomplete.parseGeopfSearchSuggestions(
    {
      type: "FeatureCollection",
      features: [
        {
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
          properties: {
            label: "16 Rue Henri Ghesquière 59160 Lille",
            name: "16 Rue Henri Ghesquière",
            postcode: "59160",
            city: "Lille",
            type: "housenumber",
          },
        },
      ],
    },
    "RE",
  );
  assert.equal(search.length, 1);
  assert.equal(search[0].address.address1, "16 Rue Henri Leveneur");
  assert.equal(search[0].address.city, "Saint-Denis");
  assert.equal(search[0].address.zip, "97400");
});

test("mocked Worker lookup uses completion then search for the merchant Réunion query", async () => {
  const previousMock = process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  geopf.resetAutocompleteOutboundLimitForTests();
  const calls = [];
  geopf.setAutocompleteFetchForTests(async (url) => {
    calls.push(String(url));
    if (String(url).includes("/geocodage/completion/")) {
      return { ok: true, json: async () => ({ status: "OK", results: [] }) };
    }
    return {
      ok: true,
      json: async () => ({
        type: "FeatureCollection",
        features: [
          {
            properties: {
              label: "12 Rue de Paris 97400 Saint-Denis",
              name: "12 Rue de Paris",
              postcode: "97400",
              city: "Saint-Denis",
              street: "Rue de Paris",
              type: "housenumber",
            },
          },
        ],
      }),
    };
  });
  const paris = await geopf.fetchAddressSuggestions({
    input: "12 Rue de Paris",
    country: "RE",
  });
  assert.equal(paris.ok, true);
  assert.equal(paris.data[0].address.address1, "12 Rue de Paris");
  assert.match(calls[0], /text=12/);
  assert.match(calls[0], /terr=974/);
  geopf.setAutocompleteFetchForTests(null);
  if (previousMock == null) delete process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK;
  else process.env.APPROVEFY_ADDRESS_AUTOCOMPLETE_MOCK = previousMock;
});
