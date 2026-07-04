/** Newsletter / marketing channel opt-ins from registration customData. */

export type MarketingOptIns = {
    email: boolean;
    sms: boolean;
    whatsapp: boolean;
};

export const MARKETING_CHANNEL_VALUES = ["email", "sms", "whatsapp"] as const;
export type MarketingChannel = (typeof MARKETING_CHANNEL_VALUES)[number];

export const DEFAULT_NEWSLETTER_OPTION_LABELS = [
    "Email marketing",
    "SMS marketing",
    "WhatsApp marketing",
] as const;

/** Tag applied on Shopify customers who opt into WhatsApp marketing (no native consent API). */
export const WHATSAPP_MARKETING_TAG = "whatsapp-marketing";

/** Admin-only newsletter value when the storefront form has no newsletter field (B2B company detail). */
export const ADMIN_NEWSLETTER_CUSTOM_DATA_KEY = "_approvefyNewsletter";

/** Explicit opt-in flags stored on Registration.customData (set at submit, read on approve). */
export const MARKETING_EMAIL_CUSTOM_DATA_KEY = "_approvefyMarketingEmail";
export const MARKETING_SMS_CUSTOM_DATA_KEY = "_approvefyMarketingSms";
export const MARKETING_WHATSAPP_CUSTOM_DATA_KEY = "_approvefyMarketingWhatsapp";

const EMPTY_OPT_INS: MarketingOptIns = { email: false, sms: false, whatsapp: false };

function isTruthyFlag(raw: unknown): boolean {
    if (raw === true || raw === 1) return true;
    if (typeof raw === "string") {
        const v = raw.trim().toLowerCase();
        return v === "1" || v === "true" || v === "yes" || v === "on";
    }
    return false;
}

function normalizeToken(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ");
}

function channelFromToken(raw: string): MarketingChannel | null {
    const t = normalizeToken(raw);
    if (!t) return null;

    // Fixed checkbox values + common aliases
    if (t === "email" || t === "mail" || t === "e mail" || t === "e-mail") return "email";
    if (t === "sms" || t === "text" || t === "text message" || t === "text messages") return "sms";
    if (t === "whatsapp" || t === "whats app" || t === "wa") return "whatsapp";

    // Legacy single-checkbox newsletter stored "yes" / "true"
    if (t === "yes" || t === "true" || t === "1" || t === "on") return "email";

    // Labels merchants may customize (still map by channel keywords)
    if (/\bwhats?\s*app\b/.test(t) || t.includes("whatsapp")) return "whatsapp";
    if (/\bsms\b/.test(t) || /\btext message/.test(t)) return "sms";
    if (/\bemail\b/.test(t) || /\be-?mail\b/.test(t) || t.includes("newsletter")) return "email";

    return null;
}

function collectTokens(raw: unknown): string[] {
    if (raw == null) return [];
    if (Array.isArray(raw)) {
        return raw.flatMap((item) => collectTokens(item));
    }
    if (typeof raw === "string") {
        const s = raw.trim();
        if (!s) return [];
        if (s.startsWith("[")) {
            try {
                const parsed = JSON.parse(s);
                if (Array.isArray(parsed)) return collectTokens(parsed);
            } catch {
                /* treat as plain string */
            }
        }
        if (s.includes("\n") || s.includes(",")) {
            return s
                .split(/[\n,]+/)
                .map((part) => part.trim())
                .filter(Boolean);
        }
        return [s];
    }
    return [];
}

/** Selected marketing channels from a newsletter customData value. */
export function parseNewsletterSelectedChannels(raw: unknown): MarketingChannel[] {
    const selected: MarketingChannel[] = [];
    const seen = new Set<MarketingChannel>();
    for (const token of collectTokens(raw)) {
        const channel = channelFromToken(token);
        if (!channel || seen.has(channel)) continue;
        seen.add(channel);
        selected.push(channel);
    }
    return selected;
}

export function serializeNewsletterSelectedChannels(channels: readonly string[]): string {
    const order = DEFAULT_NEWSLETTER_CHANNEL_ORDER;
    const selected = new Set(
        channels
            .map((c) => channelFromToken(c))
            .filter((c): c is MarketingChannel => c != null),
    );
    return JSON.stringify(order.filter((channel) => selected.has(channel)));
}

/** Serialize marketing opt-ins for admin newsletter storage. */
export function marketingOptInsToSerialized(optIns: MarketingOptIns): string {
    return serializeNewsletterSelectedChannels(
        MARKETING_CHANNEL_VALUES.filter((channel) => optIns[channel]),
    );
}

function isNewsletterCustomDataKey(key: string): boolean {
    const lower = key.toLowerCase();
    return lower.includes("newsletter") || lower.includes("marketing");
}

function applyTokensToOptIns(optIns: MarketingOptIns, tokens: string[]): void {
    for (const token of tokens) {
        const channel = channelFromToken(token);
        if (channel) optIns[channel] = true;
    }
}

/**
 * Read email / SMS / WhatsApp marketing opt-ins from registration customData.
 * Newsletter field values win over cached `_approvefyMarketing*` flags so unchecking
 * in admin and saving correctly clears SMS/WhatsApp (and email) on Shopify sync.
 */
export function getMarketingOptIns(customData: unknown): MarketingOptIns {
    const cd =
        customData && typeof customData === "object" && !Array.isArray(customData)
            ? (customData as Record<string, unknown>)
            : {};

    const optIns: MarketingOptIns = { ...EMPTY_OPT_INS };
    let hasNewsletterField = false;

    for (const [rawKey, rawVal] of Object.entries(cd)) {
        if (rawKey.startsWith("_approvefyMarketing")) continue;
        if (!isNewsletterCustomDataKey(rawKey)) continue;
        hasNewsletterField = true;
        // Empty `[]` / "" means all channels off — do not fall back to stale flags.
        applyTokensToOptIns(optIns, collectTokens(rawVal));
    }

    if (hasNewsletterField) return optIns;

    // Legacy rows without a newsletter field: use explicit flags only.
    if (isTruthyFlag(cd[MARKETING_EMAIL_CUSTOM_DATA_KEY])) optIns.email = true;
    if (isTruthyFlag(cd[MARKETING_SMS_CUSTOM_DATA_KEY])) optIns.sms = true;
    if (isTruthyFlag(cd[MARKETING_WHATSAPP_CUSTOM_DATA_KEY])) optIns.whatsapp = true;
    return optIns;
}

/** Persist marketing opt-ins under stable internal keys for approve-time Shopify sync. */
export function stashMarketingOptInsInCustomData(
    customData: Record<string, string>,
    optIns: MarketingOptIns,
): void {
    if (optIns.email) customData[MARKETING_EMAIL_CUSTOM_DATA_KEY] = "1";
    else delete customData[MARKETING_EMAIL_CUSTOM_DATA_KEY];
    if (optIns.sms) customData[MARKETING_SMS_CUSTOM_DATA_KEY] = "1";
    else delete customData[MARKETING_SMS_CUSTOM_DATA_KEY];
    if (optIns.whatsapp) customData[MARKETING_WHATSAPP_CUSTOM_DATA_KEY] = "1";
    else delete customData[MARKETING_WHATSAPP_CUSTOM_DATA_KEY];
}

export function isMarketingConsentCustomDataKey(key: string): boolean {
    return (
        key === MARKETING_EMAIL_CUSTOM_DATA_KEY ||
        key === MARKETING_SMS_CUSTOM_DATA_KEY ||
        key === MARKETING_WHATSAPP_CUSTOM_DATA_KEY
    );
}

export function hasAnyMarketingOptIn(customData: unknown): boolean {
    const o = getMarketingOptIns(customData);
    return o.email || o.sms || o.whatsapp;
}

/** Labels for the three newsletter checkboxes (options[0..2] or defaults). */
export function resolveNewsletterOptionLabels(options: unknown): [string, string, string] {
    const list = Array.isArray(options)
        ? options.map((o) => String(o ?? "").trim()).filter(Boolean)
        : [];
    return [
        list[0] || DEFAULT_NEWSLETTER_OPTION_LABELS[0],
        list[1] || DEFAULT_NEWSLETTER_OPTION_LABELS[1],
        list[2] || DEFAULT_NEWSLETTER_OPTION_LABELS[2],
    ];
}

/** Per-channel show/hide for newsletter field (default: all enabled). */
export type NewsletterChannelEnabled = {
    email: boolean;
    sms: boolean;
    whatsapp: boolean;
};

export const DEFAULT_NEWSLETTER_CHANNEL_ENABLED: NewsletterChannelEnabled = {
    email: true,
    sms: true,
    whatsapp: true,
};

function readChannelEnabledFlag(raw: unknown, fallback: boolean): boolean {
    if (raw === false || raw === 0) return false;
    if (raw === true || raw === 1) return true;
    if (typeof raw === "string") {
        const s = raw.trim().toLowerCase();
        if (s === "false" || s === "0" || s === "off" || s === "no") return false;
        if (s === "true" || s === "1" || s === "on" || s === "yes") return true;
    }
    return fallback;
}

export function normalizeNewsletterChannelEnabled(raw: unknown): NewsletterChannelEnabled {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { ...DEFAULT_NEWSLETTER_CHANNEL_ENABLED };
    }
    const o = raw as Record<string, unknown>;
    return {
        email: readChannelEnabledFlag(o.email, true),
        sms: readChannelEnabledFlag(o.sms, true),
        whatsapp: readChannelEnabledFlag(o.whatsapp, true),
    };
}

export function isNewsletterChannelEnabled(raw: unknown, channel: MarketingChannel): boolean {
    return normalizeNewsletterChannelEnabled(raw)[channel];
}

export const DEFAULT_NEWSLETTER_CHANNEL_ORDER: MarketingChannel[] = [
    "email",
    "sms",
    "whatsapp",
];

const CHANNEL_SET = new Set<string>(MARKETING_CHANNEL_VALUES);

export function isMarketingChannel(raw: unknown): raw is MarketingChannel {
    return typeof raw === "string" && CHANNEL_SET.has(raw);
}

/** Display order for newsletter checkboxes (always includes all three channels). */
export function normalizeNewsletterChannelOrder(raw: unknown): MarketingChannel[] {
    const order: MarketingChannel[] = [];
    const seen = new Set<MarketingChannel>();
    if (Array.isArray(raw)) {
        for (const item of raw) {
            const key = String(item ?? "")
                .trim()
                .toLowerCase();
            if (!isMarketingChannel(key) || seen.has(key)) continue;
            seen.add(key);
            order.push(key);
        }
    }
    for (const channel of DEFAULT_NEWSLETTER_CHANNEL_ORDER) {
        if (!seen.has(channel)) order.push(channel);
    }
    return order;
}

export function defaultLabelForMarketingChannel(channel: MarketingChannel): string {
    const idx = MARKETING_CHANNEL_VALUES.indexOf(channel);
    return DEFAULT_NEWSLETTER_OPTION_LABELS[idx] ?? channel;
}

/** Labels keyed by channel, using options[] aligned with `order`. */
export function resolveNewsletterLabelsByChannel(
    order: MarketingChannel[],
    options: unknown,
): Record<MarketingChannel, string> {
    const list = Array.isArray(options)
        ? options.map((o) => String(o ?? "").trim())
        : [];
    const map = {
        email: defaultLabelForMarketingChannel("email"),
        sms: defaultLabelForMarketingChannel("sms"),
        whatsapp: defaultLabelForMarketingChannel("whatsapp"),
    } satisfies Record<MarketingChannel, string>;
    order.forEach((channel, index) => {
        const label = list[index]?.trim();
        if (label) map[channel] = label;
    });
    return map;
}

export function newsletterOptionsFromOrder(
    order: MarketingChannel[],
    labelsByChannel: Record<MarketingChannel, string>,
): string[] {
    return order.map(
        (channel) => labelsByChannel[channel] || defaultLabelForMarketingChannel(channel),
    );
}
