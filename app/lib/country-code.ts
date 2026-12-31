/**
 * Complete ISO 3166-1 alpha-2 (+ XK, AC, TA) country catalog and resolver for
 * Approvefy registration forms, Form Builder, conditional rules, and Shopify Admin APIs.
 */

export type CountryCatalogEntry = {
    code: string;
    name: string;
    dial: string;
};

/**
 * Canonical ISO 3166-1 alpha-2 country & territory catalog (252 entries).
 * Single source of truth shared across Form Builder, Country Requirements,
 * Test Registration, Admin Customer Details, and Shopify address normalization.
 */
export const COUNTRY_ENTRIES: CountryCatalogEntry[] = [
    { code: "AF", name: "Afghanistan", dial: "+93" },
    { code: "AX", name: "Åland Islands", dial: "+358" },
    { code: "AL", name: "Albania", dial: "+355" },
    { code: "DZ", name: "Algeria", dial: "+213" },
    { code: "AS", name: "American Samoa", dial: "+1684" },
    { code: "AD", name: "Andorra", dial: "+376" },
    { code: "AO", name: "Angola", dial: "+244" },
    { code: "AI", name: "Anguilla", dial: "+1264" },
    { code: "AQ", name: "Antarctica", dial: "+672" },
    { code: "AG", name: "Antigua & Barbuda", dial: "+1268" },
    { code: "AR", name: "Argentina", dial: "+54" },
    { code: "AM", name: "Armenia", dial: "+374" },
    { code: "AW", name: "Aruba", dial: "+297" },
    { code: "AC", name: "Ascension Island", dial: "+247" },
    { code: "AU", name: "Australia", dial: "+61" },
    { code: "AT", name: "Austria", dial: "+43" },
    { code: "AZ", name: "Azerbaijan", dial: "+994" },
    { code: "BS", name: "Bahamas", dial: "+1242" },
    { code: "BH", name: "Bahrain", dial: "+973" },
    { code: "BD", name: "Bangladesh", dial: "+880" },
    { code: "BB", name: "Barbados", dial: "+1246" },
    { code: "BY", name: "Belarus", dial: "+375" },
    { code: "BE", name: "Belgium", dial: "+32" },
    { code: "BZ", name: "Belize", dial: "+501" },
    { code: "BJ", name: "Benin", dial: "+229" },
    { code: "BM", name: "Bermuda", dial: "+1441" },
    { code: "BT", name: "Bhutan", dial: "+975" },
    { code: "BO", name: "Bolivia", dial: "+591" },
    { code: "BQ", name: "Caribbean Netherlands", dial: "+599" },
    { code: "BA", name: "Bosnia & Herzegovina", dial: "+387" },
    { code: "BW", name: "Botswana", dial: "+267" },
    { code: "BV", name: "Bouvet Island", dial: "+47" },
    { code: "BR", name: "Brazil", dial: "+55" },
    { code: "IO", name: "British Indian Ocean Territory", dial: "+246" },
    { code: "VG", name: "British Virgin Islands", dial: "+1284" },
    { code: "BN", name: "Brunei", dial: "+673" },
    { code: "BG", name: "Bulgaria", dial: "+359" },
    { code: "BF", name: "Burkina Faso", dial: "+226" },
    { code: "BI", name: "Burundi", dial: "+257" },
    { code: "KH", name: "Cambodia", dial: "+855" },
    { code: "CM", name: "Cameroon", dial: "+237" },
    { code: "CA", name: "Canada", dial: "+1" },
    { code: "CV", name: "Cape Verde", dial: "+238" },
    { code: "KY", name: "Cayman Islands", dial: "+1345" },
    { code: "CF", name: "Central African Republic", dial: "+236" },
    { code: "TD", name: "Chad", dial: "+235" },
    { code: "CL", name: "Chile", dial: "+56" },
    { code: "CN", name: "China", dial: "+86" },
    { code: "CX", name: "Christmas Island", dial: "+61" },
    { code: "CC", name: "Cocos (Keeling) Islands", dial: "+61" },
    { code: "CO", name: "Colombia", dial: "+57" },
    { code: "KM", name: "Comoros", dial: "+269" },
    { code: "CG", name: "Congo - Brazzaville", dial: "+242" },
    { code: "CD", name: "Congo - Kinshasa", dial: "+243" },
    { code: "CK", name: "Cook Islands", dial: "+682" },
    { code: "CR", name: "Costa Rica", dial: "+506" },
    { code: "CI", name: "Côte d’Ivoire", dial: "+225" },
    { code: "HR", name: "Croatia", dial: "+385" },
    { code: "CU", name: "Cuba", dial: "+53" },
    { code: "CW", name: "Curaçao", dial: "+599" },
    { code: "CY", name: "Cyprus", dial: "+357" },
    { code: "CZ", name: "Czechia", dial: "+420" },
    { code: "DK", name: "Denmark", dial: "+45" },
    { code: "DJ", name: "Djibouti", dial: "+253" },
    { code: "DM", name: "Dominica", dial: "+1767" },
    { code: "DO", name: "Dominican Republic", dial: "+1809" },
    { code: "EC", name: "Ecuador", dial: "+593" },
    { code: "EG", name: "Egypt", dial: "+20" },
    { code: "SV", name: "El Salvador", dial: "+503" },
    { code: "GQ", name: "Equatorial Guinea", dial: "+240" },
    { code: "ER", name: "Eritrea", dial: "+291" },
    { code: "EE", name: "Estonia", dial: "+372" },
    { code: "SZ", name: "Eswatini", dial: "+268" },
    { code: "ET", name: "Ethiopia", dial: "+251" },
    { code: "FK", name: "Falkland Islands", dial: "+500" },
    { code: "FO", name: "Faroe Islands", dial: "+298" },
    { code: "FJ", name: "Fiji", dial: "+679" },
    { code: "FI", name: "Finland", dial: "+358" },
    { code: "FR", name: "France", dial: "+33" },
    { code: "GF", name: "French Guiana", dial: "+594" },
    { code: "PF", name: "French Polynesia", dial: "+689" },
    { code: "TF", name: "French Southern Territories", dial: "+262" },
    { code: "GA", name: "Gabon", dial: "+241" },
    { code: "GM", name: "Gambia", dial: "+220" },
    { code: "GE", name: "Georgia", dial: "+995" },
    { code: "DE", name: "Germany", dial: "+49" },
    { code: "GH", name: "Ghana", dial: "+233" },
    { code: "GI", name: "Gibraltar", dial: "+350" },
    { code: "GR", name: "Greece", dial: "+30" },
    { code: "GL", name: "Greenland", dial: "+299" },
    { code: "GD", name: "Grenada", dial: "+1473" },
    { code: "GP", name: "Guadeloupe", dial: "+590" },
    { code: "GU", name: "Guam", dial: "+1671" },
    { code: "GT", name: "Guatemala", dial: "+502" },
    { code: "GG", name: "Guernsey", dial: "+44" },
    { code: "GN", name: "Guinea", dial: "+224" },
    { code: "GW", name: "Guinea-Bissau", dial: "+245" },
    { code: "GY", name: "Guyana", dial: "+592" },
    { code: "HT", name: "Haiti", dial: "+509" },
    { code: "HM", name: "Heard & McDonald Islands", dial: "+672" },
    { code: "HN", name: "Honduras", dial: "+504" },
    { code: "HK", name: "Hong Kong", dial: "+852" },
    { code: "HU", name: "Hungary", dial: "+36" },
    { code: "IS", name: "Iceland", dial: "+354" },
    { code: "IN", name: "India", dial: "+91" },
    { code: "ID", name: "Indonesia", dial: "+62" },
    { code: "IR", name: "Iran", dial: "+98" },
    { code: "IQ", name: "Iraq", dial: "+964" },
    { code: "IE", name: "Ireland", dial: "+353" },
    { code: "IM", name: "Isle of Man", dial: "+44" },
    { code: "IL", name: "Israel", dial: "+972" },
    { code: "IT", name: "Italy", dial: "+39" },
    { code: "JM", name: "Jamaica", dial: "+1876" },
    { code: "JP", name: "Japan", dial: "+81" },
    { code: "JE", name: "Jersey", dial: "+44" },
    { code: "JO", name: "Jordan", dial: "+962" },
    { code: "KZ", name: "Kazakhstan", dial: "+7" },
    { code: "KE", name: "Kenya", dial: "+254" },
    { code: "KI", name: "Kiribati", dial: "+686" },
    { code: "XK", name: "Kosovo", dial: "+383" },
    { code: "KW", name: "Kuwait", dial: "+965" },
    { code: "KG", name: "Kyrgyzstan", dial: "+996" },
    { code: "LA", name: "Laos", dial: "+856" },
    { code: "LV", name: "Latvia", dial: "+371" },
    { code: "LB", name: "Lebanon", dial: "+961" },
    { code: "LS", name: "Lesotho", dial: "+266" },
    { code: "LR", name: "Liberia", dial: "+231" },
    { code: "LY", name: "Libya", dial: "+218" },
    { code: "LI", name: "Liechtenstein", dial: "+423" },
    { code: "LT", name: "Lithuania", dial: "+370" },
    { code: "LU", name: "Luxembourg", dial: "+352" },
    { code: "MO", name: "Macau", dial: "+853" },
    { code: "MG", name: "Madagascar", dial: "+261" },
    { code: "MW", name: "Malawi", dial: "+265" },
    { code: "MY", name: "Malaysia", dial: "+60" },
    { code: "MV", name: "Maldives", dial: "+960" },
    { code: "ML", name: "Mali", dial: "+223" },
    { code: "MT", name: "Malta", dial: "+356" },
    { code: "MH", name: "Marshall Islands", dial: "+692" },
    { code: "MQ", name: "Martinique", dial: "+596" },
    { code: "MR", name: "Mauritania", dial: "+222" },
    { code: "MU", name: "Mauritius", dial: "+230" },
    { code: "YT", name: "Mayotte", dial: "+262" },
    { code: "MX", name: "Mexico", dial: "+52" },
    { code: "FM", name: "Micronesia", dial: "+691" },
    { code: "MD", name: "Moldova", dial: "+373" },
    { code: "MC", name: "Monaco", dial: "+377" },
    { code: "MN", name: "Mongolia", dial: "+976" },
    { code: "ME", name: "Montenegro", dial: "+382" },
    { code: "MS", name: "Montserrat", dial: "+1664" },
    { code: "MA", name: "Morocco", dial: "+212" },
    { code: "MZ", name: "Mozambique", dial: "+258" },
    { code: "MM", name: "Myanmar", dial: "+95" },
    { code: "NA", name: "Namibia", dial: "+264" },
    { code: "NR", name: "Nauru", dial: "+674" },
    { code: "NP", name: "Nepal", dial: "+977" },
    { code: "NL", name: "Netherlands", dial: "+31" },
    { code: "NC", name: "New Caledonia", dial: "+687" },
    { code: "NZ", name: "New Zealand", dial: "+64" },
    { code: "NI", name: "Nicaragua", dial: "+505" },
    { code: "NE", name: "Niger", dial: "+227" },
    { code: "NG", name: "Nigeria", dial: "+234" },
    { code: "NU", name: "Niue", dial: "+683" },
    { code: "NF", name: "Norfolk Island", dial: "+672" },
    { code: "KP", name: "North Korea", dial: "+850" },
    { code: "MK", name: "North Macedonia", dial: "+389" },
    { code: "MP", name: "Northern Mariana Islands", dial: "+1670" },
    { code: "NO", name: "Norway", dial: "+47" },
    { code: "OM", name: "Oman", dial: "+968" },
    { code: "PK", name: "Pakistan", dial: "+92" },
    { code: "PW", name: "Palau", dial: "+680" },
    { code: "PS", name: "Palestinian Territories", dial: "+970" },
    { code: "PA", name: "Panama", dial: "+507" },
    { code: "PG", name: "Papua New Guinea", dial: "+675" },
    { code: "PY", name: "Paraguay", dial: "+595" },
    { code: "PE", name: "Peru", dial: "+51" },
    { code: "PH", name: "Philippines", dial: "+63" },
    { code: "PN", name: "Pitcairn Islands", dial: "+64" },
    { code: "PL", name: "Poland", dial: "+48" },
    { code: "PT", name: "Portugal", dial: "+351" },
    { code: "PR", name: "Puerto Rico", dial: "+1787" },
    { code: "QA", name: "Qatar", dial: "+974" },
    { code: "RE", name: "Réunion", dial: "+262" },
    { code: "RO", name: "Romania", dial: "+40" },
    { code: "RU", name: "Russia", dial: "+7" },
    { code: "RW", name: "Rwanda", dial: "+250" },
    { code: "BL", name: "St. Barthélemy", dial: "+590" },
    { code: "SH", name: "St. Helena", dial: "+290" },
    { code: "KN", name: "St. Kitts & Nevis", dial: "+1869" },
    { code: "LC", name: "St. Lucia", dial: "+1758" },
    { code: "MF", name: "St. Martin", dial: "+590" },
    { code: "PM", name: "St. Pierre & Miquelon", dial: "+508" },
    { code: "VC", name: "St. Vincent & Grenadines", dial: "+1784" },
    { code: "WS", name: "Samoa", dial: "+685" },
    { code: "SM", name: "San Marino", dial: "+378" },
    { code: "ST", name: "São Tomé & Príncipe", dial: "+239" },
    { code: "SA", name: "Saudi Arabia", dial: "+966" },
    { code: "SN", name: "Senegal", dial: "+221" },
    { code: "RS", name: "Serbia", dial: "+381" },
    { code: "SC", name: "Seychelles", dial: "+248" },
    { code: "SL", name: "Sierra Leone", dial: "+232" },
    { code: "SG", name: "Singapore", dial: "+65" },
    { code: "SX", name: "Sint Maarten", dial: "+1721" },
    { code: "SK", name: "Slovakia", dial: "+421" },
    { code: "SI", name: "Slovenia", dial: "+386" },
    { code: "SB", name: "Solomon Islands", dial: "+677" },
    { code: "SO", name: "Somalia", dial: "+252" },
    { code: "ZA", name: "South Africa", dial: "+27" },
    { code: "GS", name: "South Georgia & South Sandwich Islands", dial: "+500" },
    { code: "KR", name: "South Korea", dial: "+82" },
    { code: "SS", name: "South Sudan", dial: "+211" },
    { code: "ES", name: "Spain", dial: "+34" },
    { code: "LK", name: "Sri Lanka", dial: "+94" },
    { code: "SD", name: "Sudan", dial: "+249" },
    { code: "SR", name: "Suriname", dial: "+597" },
    { code: "SJ", name: "Svalbard & Jan Mayen", dial: "+47" },
    { code: "SE", name: "Sweden", dial: "+46" },
    { code: "CH", name: "Switzerland", dial: "+41" },
    { code: "SY", name: "Syria", dial: "+963" },
    { code: "TW", name: "Taiwan", dial: "+886" },
    { code: "TJ", name: "Tajikistan", dial: "+992" },
    { code: "TZ", name: "Tanzania", dial: "+255" },
    { code: "TH", name: "Thailand", dial: "+66" },
    { code: "TL", name: "Timor-Leste", dial: "+670" },
    { code: "TG", name: "Togo", dial: "+228" },
    { code: "TK", name: "Tokelau", dial: "+690" },
    { code: "TO", name: "Tonga", dial: "+676" },
    { code: "TT", name: "Trinidad & Tobago", dial: "+1868" },
    { code: "TA", name: "Tristan da Cunha", dial: "+290" },
    { code: "TN", name: "Tunisia", dial: "+216" },
    { code: "TR", name: "Turkey", dial: "+90" },
    { code: "TM", name: "Turkmenistan", dial: "+993" },
    { code: "TC", name: "Turks & Caicos Islands", dial: "+1649" },
    { code: "TV", name: "Tuvalu", dial: "+688" },
    { code: "UM", name: "U.S. Outlying Islands", dial: "+1" },
    { code: "VI", name: "U.S. Virgin Islands", dial: "+1340" },
    { code: "UG", name: "Uganda", dial: "+256" },
    { code: "UA", name: "Ukraine", dial: "+380" },
    { code: "AE", name: "United Arab Emirates", dial: "+971" },
    { code: "GB", name: "United Kingdom", dial: "+44" },
    { code: "US", name: "United States", dial: "+1" },
    { code: "UY", name: "Uruguay", dial: "+598" },
    { code: "UZ", name: "Uzbekistan", dial: "+998" },
    { code: "VU", name: "Vanuatu", dial: "+678" },
    { code: "VA", name: "Vatican City", dial: "+379" },
    { code: "VE", name: "Venezuela", dial: "+58" },
    { code: "VN", name: "Vietnam", dial: "+84" },
    { code: "WF", name: "Wallis & Futuna", dial: "+681" },
    { code: "EH", name: "Western Sahara", dial: "+212" },
    { code: "YE", name: "Yemen", dial: "+967" },
    { code: "ZM", name: "Zambia", dial: "+260" },
    { code: "ZW", name: "Zimbabwe", dial: "+263" },
];

export const COUNTRY_DIAL_BY_CODE: Readonly<Record<string, string>> = Object.freeze(
    Object.fromEntries(COUNTRY_ENTRIES.map((e) => [e.code, e.dial])),
);

export const COUNTRY_NAME_BY_CODE: Readonly<Record<string, string>> = Object.freeze(
    Object.fromEntries(COUNTRY_ENTRIES.map((e) => [e.code, e.name])),
);

/** Extra English & international names / abbreviations merchants or customers may submit. */
const COUNTRY_NAME_ALIASES: Record<string, string> = {
    uk: "GB",
    "u.k.": "GB",
    "u.k": "GB",
    britain: "GB",
    "great britain": "GB",
    england: "GB",
    scotland: "GB",
    wales: "GB",
    "northern ireland": "GB",
    usa: "US",
    "u.s.a.": "US",
    "u.s.a": "US",
    "u.s.": "US",
    "u.s": "US",
    america: "US",
    "united states of america": "US",
    uae: "AE",
    "united arab emirates": "AE",
    antigua: "AG",
    "antigua and barbuda": "AG",
    bosnia: "BA",
    "bosnia and herzegovina": "BA",
    "central african rep": "CF",
    congo: "CG",
    "republic of the congo": "CG",
    "dr congo": "CD",
    drc: "CD",
    "democratic republic of the congo": "CD",
    "cote d'ivoire": "CI",
    "côte d'ivoire": "CI",
    "ivory coast": "CI",
    "czech republic": "CZ",
    czechia: "CZ",
    "dominican rep": "DO",
    "hong kong sar": "HK",
    "hong kong sar china": "HK",
    macao: "MO",
    "macau sar": "MO",
    "macao sar china": "MO",
    burma: "MM",
    "myanmar (burma)": "MM",
    "the netherlands": "NL",
    holland: "NL",
    macedonia: "MK",
    "republic of north macedonia": "MK",
    palestine: "PS",
    "state of palestine": "PS",
    reunion: "RE",
    "la reunion": "RE",
    "ile de la reunion": "RE",
    russia: "RU",
    "russian federation": "RU",
    "saint barthelemy": "BL",
    "saint helena": "SH",
    "saint kitts": "KN",
    "saint kitts and nevis": "KN",
    "saint lucia": "LC",
    "saint martin": "MF",
    "saint pierre and miquelon": "PM",
    "saint vincent": "VC",
    "saint vincent and the grenadines": "VC",
    "sao tome": "ST",
    "sao tome and principe": "ST",
    "south korea": "KR",
    "republic of korea": "KR",
    "korea, south": "KR",
    "north korea": "KP",
    swaziland: "SZ",
    "timor leste": "TL",
    "east timor": "TL",
    trinidad: "TT",
    "trinidad and tobago": "TT",
    turkiye: "TR",
    "türkiye": "TR",
    "turks and caicos": "TC",
    "turks and caicos islands": "TC",
    "us virgin islands": "VI",
    "u.s. virgin islands": "VI",
    "united states virgin islands": "VI",
    "british virgin islands": "VG",
    vatican: "VA",
    "holy see": "VA",
    vietnam: "VN",
    "viet nam": "VN",
    curacao: "CW",
    "aland islands": "AX",
    "wallis and futuna": "WF",
    "svalbard and jan mayen": "SJ",
};

function normalizeCountryKey(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/['’`]/g, "'")
        .replace(/\s*&\s*/g, " and ")
        .replace(/\bst\.\s+/g, "saint ")
        .replace(/\s+/g, " ");
}

export const SUPPORTED_COUNTRY_CODE_SET: ReadonlySet<string> = new Set(
    COUNTRY_ENTRIES.map((e) => e.code),
);

let localizedLookupBuilt = false;
const NAME_TO_CODE = (() => {
    const map = new Map<string, string>();
    for (const { code, name } of COUNTRY_ENTRIES) {
        map.set(normalizeCountryKey(name), code);
        map.set(
            name
                .trim()
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, ""),
            code,
        );
    }
    for (const [alias, code] of Object.entries(COUNTRY_NAME_ALIASES)) {
        map.set(normalizeCountryKey(alias), code);
    }
    return map;
})();

function ensureLocalizedCountryNamesIndexed(): void {
    if (localizedLookupBuilt) return;
    localizedLookupBuilt = true;
    if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") return;
    const locales = ["en", "fr", "de", "es", "it", "nl", "pl", "pt"];
    for (const locale of locales) {
        try {
            const dn = new Intl.DisplayNames([locale], { type: "region" });
            for (const { code } of COUNTRY_ENTRIES) {
                const label = dn.of(code);
                if (typeof label === "string" && label.trim() && label.toUpperCase() !== code) {
                    const norm = normalizeCountryKey(label);
                    if (!NAME_TO_CODE.has(norm)) {
                        NAME_TO_CODE.set(norm, code);
                    }
                }
            }
        } catch {
            /* ignore unsupported locale */
        }
    }
}

/**
 * Returns ISO 3166-1 alpha-2 when `raw` is a known code or country name (English or localized).
 * Examples: "FR", "France", "united kingdom", "Deutschland", "Türkiye", "Côte d'Ivoire" → "FR" / "GB" / "DE" / "TR" / "CI".
 */
export function resolveCountryCode(raw: unknown): string | null {
    if (raw == null) return null;
    const str = String(raw).trim();
    if (!str) return null;

    if (str.length === 2) {
        const code = str.toUpperCase();
        if (code === "UK") return "GB";
        return SUPPORTED_COUNTRY_CODE_SET.has(code) ? code : null;
    }

    const norm = normalizeCountryKey(str);
    const direct = NAME_TO_CODE.get(norm);
    if (direct) return direct;

    ensureLocalizedCountryNamesIndexed();
    return NAME_TO_CODE.get(norm) ?? null;
}
