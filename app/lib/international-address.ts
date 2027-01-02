/**
 * International address requirements, subdivision (province/state) resolution,
 * postal code validation, and Shopify Admin GraphQL 2026-10 address normalization.
 *
 * Verified against Shopify Admin GraphQL 2026-10 (`MailingAddressInput`, `CompanyAddressInput`,
 * and `CountryCode` enum — all 252 ISO codes validated). Zero external network calls or paid APIs.
 */

import { resolveCountryCode } from "./country-code";

export type SubdivisionEntry = {
    code: string;
    name: string;
};

/**
 * Countries & territories that genuinely have NO national postal/ZIP code system.
 * Note: Ireland (`IE`) is intentionally NOT in this set because Ireland uses Eircode
 * (`D02 X285`) — see `OPTIONAL_SHOPIFY_POSTAL_CODE_COUNTRIES` for composite address blocks.
 */
export const NO_POSTAL_CODE_COUNTRIES: ReadonlySet<string> = new Set([
    "AE", "AG", "AO", "AW", "BF", "BI", "BJ", "BO", "BQ", "BS", "BV", "BW", "BZ",
    "CD", "CF", "CG", "CI", "CK", "CM", "CW", "DJ", "DM", "ER", "FJ", "GA", "GD",
    "GH", "GM", "GQ", "GY", "HK", "JM", "KI", "KM", "KN", "KP", "LC", "ML", "MO",
    "MR", "MS", "MW", "NA", "NR", "NU", "PA", "QA", "RW", "SB", "SC", "SL", "SO",
    "SR", "SS", "ST", "SX", "SY", "TF", "TG", "TK", "TL", "TO", "TT", "TV", "TZ",
    "UG", "VU", "YE", "ZW",
]);

/**
 * Countries that HAVE postal codes (e.g. Ireland's Eircode) which Shopify treats as optional
 * in composite address blocks (`company_tax_information`), while standalone `zip_code` fields
 * honor the merchant's explicit `required` setting and validate the format when entered.
 */
export const OPTIONAL_SHOPIFY_POSTAL_CODE_COUNTRIES: ReadonlySet<string> = new Set([
    "IE",
]);

/**
 * All 8 USPS / US-associated ISO 3166-1 alpha-2 codes absent from Shopify's `CountryCode`
 * GraphQL enum that Shopify represents under `countryCode: "US"` with `provinceCode` / `zoneCode`
 * equal to the territory/state code.
 * Verified across all 252 ISO codes via Shopify Admin GraphQL 2026-10 schema validator:
 * `AS`, `FM`, `GU`, `MH`, `MP`, `PR`, `PW`, `VI`.
 */
export const SHOPIFY_US_TERRITORY_SUBDIVISIONS: ReadonlySet<string> = new Set([
    "AS",
    "FM",
    "GU",
    "MH",
    "MP",
    "PR",
    "PW",
    "VI",
]);

/**
 * ISO codes absent from Shopify's `CountryCode` enum with NO parent country subdivision
 * (verified across all 252 ISO codes against Admin GraphQL 2026-10: only `AQ`).
 * Native Shopify `MailingAddressInput` / `CompanyAddressInput` sync must be skipped rather than
 * omitting `countryCode` (which would silently assign the store's home country).
 */
export const SHOPIFY_UNSUPPORTED_ADDRESS_COUNTRY_CODES: ReadonlySet<string> = new Set([
    "AQ",
]);

/**
 * Canonical Shopify province/state/region subdivisions for major B2B & retail markets
 * where Shopify validates `MailingAddressInput.provinceCode` and `CompanyAddressInput.zoneCode`.
 */
export const COUNTRY_SUBDIVISIONS: Readonly<Record<string, ReadonlyArray<SubdivisionEntry>>> = Object.freeze({
    US: [
        { code: "AL", name: "Alabama" }, { code: "AK", name: "Alaska" }, { code: "AZ", name: "Arizona" },
        { code: "AR", name: "Arkansas" }, { code: "CA", name: "California" }, { code: "CO", name: "Colorado" },
        { code: "CT", name: "Connecticut" }, { code: "DE", name: "Delaware" }, { code: "DC", name: "District of Columbia" },
        { code: "FL", name: "Florida" }, { code: "GA", name: "Georgia" }, { code: "HI", name: "Hawaii" },
        { code: "ID", name: "Idaho" }, { code: "IL", name: "Illinois" }, { code: "IN", name: "Indiana" },
        { code: "IA", name: "Iowa" }, { code: "KS", name: "Kansas" }, { code: "KY", name: "Kentucky" },
        { code: "LA", name: "Louisiana" }, { code: "ME", name: "Maine" }, { code: "MD", name: "Maryland" },
        { code: "MA", name: "Massachusetts" }, { code: "MI", name: "Michigan" }, { code: "MN", name: "Minnesota" },
        { code: "MS", name: "Mississippi" }, { code: "MO", name: "Missouri" }, { code: "MT", name: "Montana" },
        { code: "NE", name: "Nebraska" }, { code: "NV", name: "Nevada" }, { code: "NH", name: "New Hampshire" },
        { code: "NJ", name: "New Jersey" }, { code: "NM", name: "New Mexico" }, { code: "NY", name: "New York" },
        { code: "NC", name: "North Carolina" }, { code: "ND", name: "North Dakota" }, { code: "OH", name: "Ohio" },
        { code: "OK", name: "Oklahoma" }, { code: "OR", name: "Oregon" }, { code: "PA", name: "Pennsylvania" },
        { code: "RI", name: "Rhode Island" }, { code: "SC", name: "South Carolina" }, { code: "SD", name: "South Dakota" },
        { code: "TN", name: "Tennessee" }, { code: "TX", name: "Texas" }, { code: "UT", name: "Utah" },
        { code: "VT", name: "Vermont" }, { code: "VA", name: "Virginia" }, { code: "WA", name: "Washington" },
        { code: "WV", name: "West Virginia" }, { code: "WI", name: "Wisconsin" }, { code: "WY", name: "Wyoming" },
        { code: "AS", name: "American Samoa" }, { code: "FM", name: "Federated States of Micronesia" },
        { code: "GU", name: "Guam" }, { code: "MH", name: "Marshall Islands" },
        { code: "MP", name: "Northern Mariana Islands" }, { code: "PW", name: "Palau" },
        { code: "PR", name: "Puerto Rico" }, { code: "VI", name: "U.S. Virgin Islands" },
        { code: "AA", name: "Armed Forces Americas" }, { code: "AE", name: "Armed Forces Europe" }, { code: "AP", name: "Armed Forces Pacific" },
    ],
    CA: [
        { code: "AB", name: "Alberta" }, { code: "BC", name: "British Columbia" }, { code: "MB", name: "Manitoba" },
        { code: "NB", name: "New Brunswick" }, { code: "NL", name: "Newfoundland and Labrador" },
        { code: "NT", name: "Northwest Territories" }, { code: "NS", name: "Nova Scotia" },
        { code: "NU", name: "Nunavut" }, { code: "ON", name: "Ontario" }, { code: "PE", name: "Prince Edward Island" },
        { code: "QC", name: "Quebec" }, { code: "SK", name: "Saskatchewan" }, { code: "YT", name: "Yukon" },
    ],
    AU: [
        { code: "ACT", name: "Australian Capital Territory" }, { code: "NSW", name: "New South Wales" },
        { code: "NT", name: "Northern Territory" }, { code: "QLD", name: "Queensland" },
        { code: "SA", name: "South Australia" }, { code: "TAS", name: "Tasmania" },
        { code: "VIC", name: "Victoria" }, { code: "WA", name: "Western Australia" },
    ],
    BR: [
        { code: "AC", name: "Acre" }, { code: "AL", name: "Alagoas" }, { code: "AP", name: "Amapá" },
        { code: "AM", name: "Amazonas" }, { code: "BA", name: "Bahia" }, { code: "CE", name: "Ceará" },
        { code: "DF", name: "Distrito Federal" }, { code: "ES", name: "Espírito Santo" }, { code: "GO", name: "Goiás" },
        { code: "MA", name: "Maranhão" }, { code: "MT", name: "Mato Grosso" }, { code: "MS", name: "Mato Grosso do Sul" },
        { code: "MG", name: "Minas Gerais" }, { code: "PA", name: "Pará" }, { code: "PB", name: "Paraíba" },
        { code: "PR", name: "Paraná" }, { code: "PE", name: "Pernambuco" }, { code: "PI", name: "Piauí" },
        { code: "RJ", name: "Rio de Janeiro" }, { code: "RN", name: "Rio Grande do Norte" },
        { code: "RS", name: "Rio Grande do Sul" }, { code: "RO", name: "Rondônia" }, { code: "RR", name: "Roraima" },
        { code: "SC", name: "Santa Catarina" }, { code: "SP", name: "São Paulo" }, { code: "SE", name: "Sergipe" },
        { code: "TO", name: "Tocantins" },
    ],
    MX: [
        { code: "AGS", name: "Aguascalientes" }, { code: "BC", name: "Baja California" },
        { code: "BCS", name: "Baja California Sur" }, { code: "CAMP", name: "Campeche" },
        { code: "CHIS", name: "Chiapas" }, { code: "CHIH", name: "Chihuahua" },
        { code: "CDMX", name: "Ciudad de México" }, { code: "COAH", name: "Coahuila" },
        { code: "COL", name: "Colima" }, { code: "DGO", name: "Durango" }, { code: "GTO", name: "Guanajuato" },
        { code: "GRO", name: "Guerrero" }, { code: "HGO", name: "Hidalgo" }, { code: "JAL", name: "Jalisco" },
        { code: "MEX", name: "México" }, { code: "MICH", name: "Michoacán" }, { code: "MOR", name: "Morelos" },
        { code: "NAY", name: "Nayarit" }, { code: "NL", name: "Nuevo León" }, { code: "OAX", name: "Oaxaca" },
        { code: "PUE", name: "Puebla" }, { code: "QRO", name: "Querétaro" }, { code: "Q ROO", name: "Quintana Roo" },
        { code: "SLP", name: "San Luis Potosí" }, { code: "SIN", name: "Sinaloa" }, { code: "SON", name: "Sonora" },
        { code: "TAB", name: "Tabasco" }, { code: "TAMPS", name: "Tamaulipas" }, { code: "TLAX", name: "Tlaxcala" },
        { code: "VER", name: "Veracruz" }, { code: "YUC", name: "Yucatán" }, { code: "ZAC", name: "Zacatecas" },
    ],
    IN: [
        { code: "AN", name: "Andaman and Nicobar Islands" }, { code: "AP", name: "Andhra Pradesh" },
        { code: "AR", name: "Arunachal Pradesh" }, { code: "AS", name: "Assam" }, { code: "BR", name: "Bihar" },
        { code: "CH", name: "Chandigarh" }, { code: "CT", name: "Chhattisgarh" },
        { code: "DN", name: "Dadra and Nagar Haveli and Daman and Diu" }, { code: "DL", name: "Delhi" },
        { code: "GA", name: "Goa" }, { code: "GJ", name: "Gujarat" }, { code: "HR", name: "Haryana" },
        { code: "HP", name: "Himachal Pradesh" }, { code: "JK", name: "Jammu and Kashmir" },
        { code: "JH", name: "Jharkhand" }, { code: "KA", name: "Karnataka" }, { code: "KL", name: "Kerala" },
        { code: "LA", name: "Ladakh" }, { code: "LD", name: "Lakshadweep" }, { code: "MP", name: "Madhya Pradesh" },
        { code: "MH", name: "Maharashtra" }, { code: "MN", name: "Manipur" }, { code: "ML", name: "Meghalaya" },
        { code: "MZ", name: "Mizoram" }, { code: "NL", name: "Nagaland" }, { code: "OR", name: "Odisha" },
        { code: "PY", name: "Puducherry" }, { code: "PB", name: "Punjab" }, { code: "RJ", name: "Rajasthan" },
        { code: "SK", name: "Sikkim" }, { code: "TN", name: "Tamil Nadu" }, { code: "TG", name: "Telangana" },
        { code: "TR", name: "Tripura" }, { code: "UP", name: "Uttar Pradesh" }, { code: "UT", name: "Uttarakhand" },
        { code: "WB", name: "West Bengal" },
    ],
    AE: [
        { code: "AZ", name: "Abu Dhabi" }, { code: "AJ", name: "Ajman" }, { code: "DU", name: "Dubai" },
        { code: "FU", name: "Fujairah" }, { code: "RK", name: "Ras Al Khaimah" },
        { code: "SH", name: "Sharjah" }, { code: "UQ", name: "Umm Al Quwain" },
    ],
    HK: [
        { code: "HK", name: "Hong Kong Island" },
        { code: "KL", name: "Kowloon" },
        { code: "NT", name: "New Territories" },
    ],
    IE: [
        { code: "CW", name: "Carlow" }, { code: "CN", name: "Cavan" }, { code: "CE", name: "Clare" },
        { code: "CO", name: "Cork" }, { code: "DL", name: "Donegal" }, { code: "D", name: "Dublin" },
        { code: "G", name: "Galway" }, { code: "KY", name: "Kerry" }, { code: "KE", name: "Kildare" },
        { code: "KK", name: "Kilkenny" }, { code: "LS", name: "Laois" }, { code: "LM", name: "Leitrim" },
        { code: "LK", name: "Limerick" }, { code: "LD", name: "Longford" }, { code: "LH", name: "Louth" },
        { code: "MO", name: "Mayo" }, { code: "MH", name: "Meath" }, { code: "MN", name: "Monaghan" },
        { code: "OY", name: "Offaly" }, { code: "RN", name: "Roscommon" }, { code: "SO", name: "Sligo" },
        { code: "TA", name: "Tipperary" }, { code: "WD", name: "Waterford" }, { code: "WH", name: "Westmeath" },
        { code: "WX", name: "Wexford" }, { code: "WW", name: "Wicklow" },
    ],
    JP: [
        { code: "JP-01", name: "Hokkaido" }, { code: "JP-02", name: "Aomori" }, { code: "JP-03", name: "Iwate" },
        { code: "JP-04", name: "Miyagi" }, { code: "JP-05", name: "Akita" }, { code: "JP-06", name: "Yamagata" },
        { code: "JP-07", name: "Fukushima" }, { code: "JP-08", name: "Ibaraki" }, { code: "JP-09", name: "Tochigi" },
        { code: "JP-10", name: "Gunma" }, { code: "JP-11", name: "Saitama" }, { code: "JP-12", name: "Chiba" },
        { code: "JP-13", name: "Tokyo" }, { code: "JP-14", name: "Kanagawa" }, { code: "JP-15", name: "Niigata" },
        { code: "JP-16", name: "Toyama" }, { code: "JP-17", name: "Ishikawa" }, { code: "JP-18", name: "Fukui" },
        { code: "JP-19", name: "Yamanashi" }, { code: "JP-20", name: "Nagano" }, { code: "JP-21", name: "Gifu" },
        { code: "JP-22", name: "Shizuoka" }, { code: "JP-23", name: "Aichi" }, { code: "JP-24", name: "Mie" },
        { code: "JP-25", name: "Shiga" }, { code: "JP-26", name: "Kyoto" }, { code: "JP-27", name: "Osaka" },
        { code: "JP-28", name: "Hyogo" }, { code: "JP-29", name: "Nara" }, { code: "JP-30", name: "Wakayama" },
        { code: "JP-31", name: "Tottori" }, { code: "JP-32", name: "Shimane" }, { code: "JP-33", name: "Okayama" },
        { code: "JP-34", name: "Hiroshima" }, { code: "JP-35", name: "Yamaguchi" }, { code: "JP-36", name: "Tokushima" },
        { code: "JP-37", name: "Kagawa" }, { code: "JP-38", name: "Ehime" }, { code: "JP-39", name: "Kochi" },
        { code: "JP-40", name: "Fukuoka" }, { code: "JP-41", name: "Saga" }, { code: "JP-42", name: "Nagasaki" },
        { code: "JP-43", name: "Kumamoto" }, { code: "JP-44", name: "Oita" }, { code: "JP-45", name: "Miyazaki" },
        { code: "JP-46", name: "Kagoshima" }, { code: "JP-47", name: "Okinawa" },
    ],
    MY: [
        { code: "JHR", name: "Johor" }, { code: "KDH", name: "Kedah" }, { code: "KTN", name: "Kelantan" },
        { code: "KUL", name: "Kuala Lumpur" }, { code: "LBN", name: "Labuan" }, { code: "MLK", name: "Melaka" },
        { code: "NSN", name: "Negeri Sembilan" }, { code: "PHG", name: "Pahang" }, { code: "PNG", name: "Penang" },
        { code: "PRK", name: "Perak" }, { code: "PLS", name: "Perlis" }, { code: "PJY", name: "Putrajaya" },
        { code: "SBH", name: "Sabah" }, { code: "SWK", name: "Sarawak" }, { code: "SGR", name: "Selangor" },
        { code: "TRG", name: "Terengganu" },
    ],
    NZ: [
        { code: "AUK", name: "Auckland" }, { code: "BOP", name: "Bay of Plenty" }, { code: "CAN", name: "Canterbury" },
        { code: "GIS", name: "Gisborne" }, { code: "HKB", name: "Hawke's Bay" },
        { code: "MWT", name: "Manawatu-Wanganui" }, { code: "MBH", name: "Marlborough" },
        { code: "NSN", name: "Nelson" }, { code: "NTL", name: "Northland" }, { code: "OTA", name: "Otago" },
        { code: "STL", name: "Southland" }, { code: "TKI", name: "Taranaki" }, { code: "TAS", name: "Tasman" },
        { code: "WKO", name: "Waikato" }, { code: "WGN", name: "Wellington" }, { code: "WTC", name: "West Coast" },
    ],
    ZA: [
        { code: "EC", name: "Eastern Cape" }, { code: "FS", name: "Free State" }, { code: "GP", name: "Gauteng" },
        { code: "KZN", name: "KwaZulu-Natal" }, { code: "LP", name: "Limpopo" }, { code: "MP", name: "Mpumalanga" },
        { code: "NW", name: "North West" }, { code: "NC", name: "Northern Cape" }, { code: "WC", name: "Western Cape" },
    ],
});

/**
 * Countries where Shopify supports `provinceCode` / `zoneCode` subdivisions.
 * All other countries do not use Shopify province codes (omitting `provinceCode` / `zoneCode`
 * prevents Shopify `userErrors`).
 */
export const COUNTRIES_REQUIRING_PROVINCE: ReadonlySet<string> = new Set([
    "AE", "AR", "AU", "BO", "BR", "CA", "CL", "CN", "CO", "CR", "EC", "EG", "ES", "GT",
    "HK", "ID", "IE", "IN", "IT", "JP", "KR", "MY", "MX", "NG", "NI", "NZ", "PA", "PE",
    "PH", "PT", "PY", "RO", "RU", "SV", "TH", "US", "UY", "VE", "ZA",
]);

/** Countries where Shopify does NOT accept `provinceCode` / `zoneCode`. */
export const COUNTRIES_WITHOUT_PROVINCES: ReadonlySet<string> = new Set([
    "AC", "AD", "AI", "AL", "AM", "AT", "AW", "AX", "AZ", "BA", "BB", "BD", "BE", "BF", "BG", "BH",
    "BI", "BJ", "BL", "BM", "BN", "BQ", "BS", "BT", "BV", "BW", "BY", "BZ", "CC", "CD", "CF", "CG",
    "CH", "CI", "CK", "CM", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EE", "ER",
    "ET", "FI", "FJ", "FK", "FO", "FR", "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM",
    "GN", "GP", "GQ", "GR", "GS", "GW", "GY", "HM", "HN", "HR", "HT", "HU", "IL", "IM", "IO",
    "IQ", "IS", "JE", "JM", "JO", "KE", "KG", "KH", "KI", "KM", "KN", "KW", "KY", "LA", "LB", "LC",
    "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MK",
    "ML", "MM", "MN", "MO", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MZ", "NA", "NC", "NE", "NF",
    "NL", "NO", "NP", "NR", "NU", "OM", "PK", "PL", "PM", "PN", "PS", "QA", "RE", "RS", "RW",
    "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
    "ST", "SX", "SY", "SZ", "TA", "TC", "TD", "TF", "TG", "TJ", "TK", "TL", "TM", "TN", "TO", "TR",
    "TT", "TV", "TZ", "UA", "UG", "UM", "VA", "VC", "VG", "VN", "VU", "WF", "WS", "XK", "YE", "YT",
    "ZM", "ZW",
]);

function normalizeSubdivisionKey(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/['’`.]/g, "")
        .replace(/\b(?:prefecture|province|county|state|emirate)\b/g, "")
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

const SUBDIVISION_INDEX_BY_COUNTRY: Readonly<Record<string, Map<string, string>>> = (() => {
    const out: Record<string, Map<string, string>> = {};
    for (const [country, list] of Object.entries(COUNTRY_SUBDIVISIONS)) {
        const map = new Map<string, string>();
        for (const item of list) {
            map.set(item.code.toLowerCase(), item.code);
            map.set(normalizeSubdivisionKey(item.code), item.code);
            map.set(normalizeSubdivisionKey(item.name), item.code);
        }
        out[country] = map;
    }
    out.CA?.set("quebec", "QC");
    out.CA?.set("pei", "PE");
    out.CA?.set("newfoundland", "NL");
    out.US?.set("washington dc", "DC");
    out.US?.set("d c", "DC");
    out.JP?.set("東京都", "JP-13");
    out.JP?.set("大阪府", "JP-27");
    out.JP?.set("京都府", "JP-26");
    out.JP?.set("北海道", "JP-01");
    out.JP?.set("神奈川県", "JP-14");
    out.JP?.set("愛知県", "JP-23");
    out.JP?.set("福岡県", "JP-40");
    out.MX?.set("cdmx", "CDMX");
    out.MX?.set("df", "CDMX");
    out.MX?.set("mexico city", "CDMX");
    out.IE?.set("co dublin", "D");
    out.IE?.set("co cork", "CO");
    out.IE?.set("co galway", "G");
    return out;
})();

/** True ONLY for countries/territories that have no national postal code system at all. */
export function isNoPostalCodeCountry(countryRaw: unknown): boolean {
    const cc = resolveCountryCode(countryRaw);
    if (!cc) return false;
    return NO_POSTAL_CODE_COUNTRIES.has(cc);
}

/**
 * Whether postal code is optional for `countryRaw`.
 * - Default (`compositeBlock` false/omitted): true ONLY when the country has no postal code system
 *   (`NO_POSTAL_CODE_COUNTRIES`). Countries like Ireland (`IE`, Eircode) return `false` so a
 *   merchant's standalone `zip_code` (`required: true`) is honored!
 * - `compositeBlock: true` (`company_tax_information`): also true for `OPTIONAL_SHOPIFY_POSTAL_CODE_COUNTRIES` (`IE`).
 */
export function isPostalCodeOptionalForCountry(
    countryRaw: unknown,
    opts?: { compositeBlock?: boolean },
): boolean {
    const cc = resolveCountryCode(countryRaw);
    if (!cc) return false;
    if (NO_POSTAL_CODE_COUNTRIES.has(cc)) return true;
    if (opts?.compositeBlock && OPTIONAL_SHOPIFY_POSTAL_CODE_COUNTRIES.has(cc)) return true;
    return false;
}

export function isProvinceOptionalForCountry(countryRaw: unknown): boolean {
    const cc = resolveCountryCode(countryRaw);
    if (!cc) return false;
    if (SHOPIFY_US_TERRITORY_SUBDIVISIONS.has(cc)) return true;
    return COUNTRIES_WITHOUT_PROVINCES.has(cc) || !COUNTRIES_REQUIRING_PROVINCE.has(cc);
}

/**
 * Determine whether a standalone `zip_code` or `state` field's generic `required: true` flag
 * should be relaxed for the selected `country`.
 *
 * CRITICAL INVARIANT: Never override explicit merchant validation rules (`field.validation`),
 * explicit Country Requirements (`field.countryRequirements.enabled`), or explicit Conditional
 * Logic (`field.conditionalLogic.enabled`).
 */
export function shouldRelaxAddressFieldRequired(
    field: Record<string, unknown>,
    normalizedType: string,
    countryRaw: unknown,
): boolean {
    if (normalizedType !== "zip_code" && normalizedType !== "state") return false;
    const val = field.validation;
    if (
        val &&
        typeof val === "object" &&
        Array.isArray((val as { rules?: unknown[] }).rules) &&
        (val as { rules: unknown[] }).rules.length > 0
    ) {
        return false;
    }
    const cr = field.countryRequirements;
    if (cr && typeof cr === "object" && (cr as { enabled?: boolean }).enabled === true) {
        return false;
    }
    const cl = field.conditionalLogic;
    if (
        cl &&
        typeof cl === "object" &&
        (cl as { enabled?: boolean }).enabled === true &&
        Array.isArray((cl as { rules?: unknown[] }).rules) &&
        (cl as { rules: unknown[] }).rules.length > 0
    ) {
        return false;
    }
    if (normalizedType === "zip_code") return isNoPostalCodeCountry(countryRaw);
    if (normalizedType === "state") return isProvinceOptionalForCountry(countryRaw);
    return false;
}

/** Official Irish Eircode format: 3-char routing key (`A65`, `D02`, `D6W`) + optional space/hyphen + 4-char unique ID. */
const IE_EIRCODE_RE = /^(?:[AC-FHKNPRTV-Y]\d{2}|D6W)[ -]?[0-9AC-FHKNPRTV-Y]{4}$/i;

const FIVE_DIGIT_POSTAL_COUNTRIES = new Set([
    "FR", "RE", "GP", "MQ", "GF", "YT", "PM", "BL", "MF", "DE", "IT", "ES", "FI", "EE",
    "LT", "MX", "KR", "TR", "MY", "TH", "UA", "HR", "RS", "BA", "ME", "MK", "AL", "XK",
    "DZ", "MA", "TN", "SN", "CI", "CM", "KE", "NG",
]);
const FOUR_DIGIT_POSTAL_COUNTRIES = new Set([
    "AU", "NZ", "AT", "BE", "CH", "DK", "NO", "HU", "LU", "SI", "BG", "ZA", "CY", "LI",
]);
const SIX_DIGIT_POSTAL_COUNTRIES = new Set(["IN", "SG", "CN", "RU", "RO", "KZ", "BY"]);

const POSTAL_FORMAT_MESSAGES: Record<string, Record<string, string>> = {
    en: {
        generic: "Enter a valid postal or ZIP code.",
        country: "Enter a valid postal code for the selected country.",
        us: "Enter a valid US ZIP code (e.g. 10001 or 10001-1234).",
        ca: "Enter a valid Canadian postal code (e.g. K1A 0B1).",
        ie: "Enter a valid Irish Eircode (e.g. D02 X285).",
        lk: "Enter a valid 5-digit Sri Lanka postal code.",
    },
    fr: {
        generic: "Saisissez un code postal valide.",
        country: "Saisissez un code postal valide pour le pays sélectionné.",
        us: "Saisissez un code ZIP américain valide (ex. 10001).",
        ca: "Saisissez un code postal canadien valide (ex. K1A 0B1).",
        ie: "Saisissez un Eircode irlandais valide (ex. D02 X285).",
        lk: "Saisissez un code postal sri-lankais à 5 chiffres.",
    },
    de: {
        generic: "Geben Sie eine gültige Postleitzahl ein.",
        country: "Geben Sie eine gültige Postleitzahl für das ausgewählte Land ein.",
        us: "Geben Sie eine gültige US-ZIP-Nummer ein (z. B. 10001).",
        ca: "Geben Sie eine gültige kanadische Postleitzahl ein (z. B. K1A 0B1).",
        ie: "Geben Sie einen gültigen irischen Eircode ein (z. B. D02 X285).",
        lk: "Geben Sie eine 5-stellige sri-lankische Postleitzahl ein.",
    },
    es: {
        generic: "Introduce un código postal válido.",
        country: "Introduce un código postal válido para el país seleccionado.",
        us: "Introduce un código ZIP de EE. UU. válido (p. ej. 10001).",
        ca: "Introduce un código postal canadiense válido (p. ej. K1A 0B1).",
        ie: "Introduce un Eircode irlandés válido (p. ej. D02 X285).",
        lk: "Introduce un código postal de Sri Lanka de 5 dígitos.",
    },
    it: {
        generic: "Inserisci un CAP valido.",
        country: "Inserisci un CAP valido per il paese selezionato.",
        us: "Inserisci un codice ZIP USA valido (es. 10001).",
        ca: "Inserisci un codice postale canadese valido (es. K1A 0B1).",
        ie: "Inserisci un Eircode irlandese valido (es. D02 X285).",
        lk: "Inserisci un codice postale dello Sri Lanka a 5 cifre.",
    },
    nl: {
        generic: "Voer een geldige postcode in.",
        country: "Voer een geldige postcode in voor het geselecteerde land.",
        us: "Voer een geldige Amerikaanse ZIP-code in (bijv. 10001).",
        ca: "Voer een geldige Canadese postcode in (bijv. K1A 0B1).",
        ie: "Voer een geldige Ierse Eircode in (bijv. D02 X285).",
        lk: "Voer een 5-cijferige Sri Lankaanse postcode in.",
    },
    pl: {
        generic: "Wpisz prawidłowy kod pocztowy.",
        country: "Wpisz prawidłowy kod pocztowy dla wybranego kraju.",
        us: "Wpisz prawidłowy kod ZIP USA (np. 10001).",
        ca: "Wpisz prawidłowy kanadyjski kod pocztowy (np. K1A 0B1).",
        ie: "Wpisz prawidłowy irlandzki Eircode (np. D02 X285).",
        lk: "Wpisz 5-cyfrowy kod pocztowy Sri Lanki.",
    },
    pt: {
        generic: "Insira um código postal válido.",
        country: "Insira um código postal válido para o país selecionado.",
        us: "Insira um código ZIP dos EUA válido (ex.: 10001).",
        ca: "Insira um código postal canadense válido (ex.: K1A 0B1).",
        ie: "Insira um Eircode irlandês válido (ex.: D02 X285).",
        lk: "Insira um código postal do Sri Lanka com 5 dígitos.",
    },
};

function postalMessage(locale: unknown, key: string): string {
    const lang = String(locale || "en").trim().toLowerCase().slice(0, 2);
    return POSTAL_FORMAT_MESSAGES[lang]?.[key] || POSTAL_FORMAT_MESSAGES.en[key] || POSTAL_FORMAT_MESSAGES.en.generic;
}

/**
 * Validate an international postal/ZIP code without imposing US-only 5-digit rules.
 * Format checks do not prove that an address exists.
 */
export function validateInternationalPostalCode(
    rawZip: unknown,
    countryRaw?: unknown,
    locale?: unknown,
): { ok: true } | { ok: false; message: string } {
    const zip = typeof rawZip === "string" ? rawZip.trim() : String(rawZip ?? "").trim();
    if (!zip) return { ok: true };
    if (zip.length < 2 || zip.length > 16) {
        return { ok: false, message: postalMessage(locale, "generic") };
    }
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\s-]{0,14}[\p{L}\p{N}]$/u.test(zip)) {
        return { ok: false, message: postalMessage(locale, "generic") };
    }
    const cc = resolveCountryCode(countryRaw);
    if (cc && NO_POSTAL_CODE_COUNTRIES.has(cc)) return { ok: true };
    if (cc === "US" && !/^\d{5}(?:-\d{4})?$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "us") };
    }
    if (cc === "CA" && !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i.test(zip)) {
        return { ok: false, message: postalMessage(locale, "ca") };
    }
    if (cc === "IE" && !IE_EIRCODE_RE.test(zip)) {
        return { ok: false, message: postalMessage(locale, "ie") };
    }
    if (cc === "LK" && !/^\d{5}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "lk") };
    }
    if (cc === "GB" && !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc === "NL" && !/^\d{4}\s?[A-Z]{2}$/i.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc === "JP" && !/^\d{3}-?\d{4}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc === "BR" && !/^\d{5}-?\d{3}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc === "PT" && !/^\d{4}-?\d{3}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc === "PL" && !/^\d{2}-?\d{3}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc && FIVE_DIGIT_POSTAL_COUNTRIES.has(cc) && !/^\d{5}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc && FOUR_DIGIT_POSTAL_COUNTRIES.has(cc) && !/^\d{4}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    if (cc && SIX_DIGIT_POSTAL_COUNTRIES.has(cc) && !/^\d{6}$/.test(zip)) {
        return { ok: false, message: postalMessage(locale, "country") };
    }
    return { ok: true };
}

/**
 * Resolve a province/state input (code or full name) to a canonical Shopify subdivision code.
 * Returns `null` when the country does not support provinces in Shopify or when an unrecognized
 * free-text name cannot be safely sent as `provinceCode` / `zoneCode`.
 */
export function resolveShopifyProvinceCode(
    countryRaw: unknown,
    provinceRaw: unknown,
): string | null {
    const cc = resolveCountryCode(countryRaw);
    if (cc && SHOPIFY_US_TERRITORY_SUBDIVISIONS.has(cc)) {
        return cc;
    }
    if (cc && (COUNTRIES_WITHOUT_PROVINCES.has(cc) || !COUNTRIES_REQUIRING_PROVINCE.has(cc))) {
        return null;
    }
    const raw = typeof provinceRaw === "string" ? provinceRaw.trim() : String(provinceRaw ?? "").trim();
    if (!raw) return null;

    if (cc && SUBDIVISION_INDEX_BY_COUNTRY[cc]) {
        const idx = SUBDIVISION_INDEX_BY_COUNTRY[cc];
        const byLower = idx.get(raw.toLowerCase()) || idx.get(normalizeSubdivisionKey(raw));
        return byLower || null;
    }

    if (/^[A-Za-z0-9]{1,3}$/.test(raw)) {
        return raw.toUpperCase();
    }
    if (cc && new RegExp(`^${cc}-[A-Za-z0-9]{1,3}$`, "i").test(raw)) {
        return raw.toUpperCase();
    }
    return null;
}

export type NormalizedShopifyRegion = {
    countryCode: string | null;
    provinceCode: string | null;
    /** True when ISO country was mapped onto `US` + territory `provinceCode` (`PR`, `GU`, `FM`, etc.). */
    isUsTerritory: boolean;
    /** True when the caller supplied a non-empty country that Shopify's `CountryCode` enum cannot represent (`AQ` or invalid). */
    unsupportedCountry: boolean;
};

/**
 * Normalize `{ country, province }` for Shopify Admin GraphQL `MailingAddressInput` / `CompanyAddressInput`:
 * - Maps all 8 US territories/FAS (`AS`, `FM`, `GU`, `MH`, `MP`, `PR`, `PW`, `VI`) to
 *   `{ countryCode: "US", provinceCode: "<TERRITORY>", isUsTerritory: true }`.
 * - Flags `AQ` (and any non-empty unresolvable country) with `unsupportedCountry: true` and `countryCode: null`
 *   so callers skip lossy Shopify address writes rather than silently defaulting to the store's home country.
 */
export function normalizeAddressRegionForShopify(
    countryRaw: unknown,
    provinceRaw: unknown,
): NormalizedShopifyRegion {
    const rawTrimmed = typeof countryRaw === "string" ? countryRaw.trim() : String(countryRaw ?? "").trim();
    const resolvedCountry = resolveCountryCode(countryRaw);
    if (!resolvedCountry) {
        return {
            countryCode: null,
            provinceCode: rawTrimmed ? null : resolveShopifyProvinceCode(null, provinceRaw),
            isUsTerritory: false,
            unsupportedCountry: rawTrimmed.length > 0,
        };
    }
    if (SHOPIFY_UNSUPPORTED_ADDRESS_COUNTRY_CODES.has(resolvedCountry)) {
        return {
            countryCode: null,
            provinceCode: null,
            isUsTerritory: false,
            unsupportedCountry: true,
        };
    }
    if (SHOPIFY_US_TERRITORY_SUBDIVISIONS.has(resolvedCountry)) {
        return {
            countryCode: "US",
            provinceCode: resolvedCountry,
            isUsTerritory: true,
            unsupportedCountry: false,
        };
    }
    return {
        countryCode: resolvedCountry,
        provinceCode: resolveShopifyProvinceCode(resolvedCountry, provinceRaw),
        isUsTerritory: false,
        unsupportedCountry: false,
    };
}
