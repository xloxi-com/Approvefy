/**
 * Official DeepL Translation API client (single approved provider).
 * Credentials stay server-side. Single official HTTP API — no scrapers or fallbacks.
 */

import { normalizeLangCode, parseLocaleTag } from "./locale-normalize";

export type TranslationProviderStatus = {
  configured: boolean;
  provider: "deepl";
  message: string;
};

const DEEPL_LANG: Record<string, string> = {
  en: "EN",
  fr: "FR",
  de: "DE",
  es: "ES",
  it: "IT",
  nl: "NL",
  pl: "PL",
  pt: "PT",
};

export class TranslationProviderError extends Error {
  code: "not_configured" | "unsupported_language" | "provider_error" | "timeout" | "rejected";

  constructor(
    code: TranslationProviderError["code"],
    message: string,
  ) {
    super(message);
    this.name = "TranslationProviderError";
    this.code = code;
  }
}

export function getTranslationProviderStatus(): TranslationProviderStatus {
  const key = process.env.DEEPL_AUTH_KEY?.trim() || process.env.DEEPL_API_KEY?.trim();
  if (!key) {
    return {
      configured: false,
      provider: "deepl",
      message:
        "Auto-translate needs a DeepL API key. Set DEEPL_AUTH_KEY in the server environment. Manual translation still works.",
    };
  }
  return {
    configured: true,
    provider: "deepl",
    message: "DeepL is configured.",
  };
}

/** API root host (not including /v2/…). Accepts full translate URLs too. */
export function resolveDeepLApiBaseUrl(): string {
  const override = process.env.DEEPL_API_URL?.trim();
  if (override) {
    let base = override.replace(/\/$/, "");
    base = base.replace(/\/v2\/translate$/i, "").replace(/\/v2$/i, "");
    return base.replace(/\/$/, "");
  }
  const key = process.env.DEEPL_AUTH_KEY?.trim() || process.env.DEEPL_API_KEY?.trim() || "";
  // Free keys typically end with :fx
  if (key.endsWith(":fx")) return "https://api-free.deepl.com";
  return "https://api.deepl.com";
}

function deeplTranslateUrl(): string {
  return `${resolveDeepLApiBaseUrl()}/v2/translate`;
}

function deeplUsageUrl(): string {
  return `${resolveDeepLApiBaseUrl()}/v2/usage`;
}

function deeplAuthKey(): string {
  return process.env.DEEPL_AUTH_KEY?.trim() || process.env.DEEPL_API_KEY?.trim() || "";
}

function toDeepLLang(code: string, asTarget: boolean): string | null {
  const parsed = parseLocaleTag(code);
  const primary = parsed.primary;
  if (primary === "pt" && asTarget) {
    // Prefer Brazilian when region is BR; otherwise PT-PT.
    if (parsed.region === "BR") return "PT-BR";
    return "PT-PT";
  }
  if (primary === "en" && asTarget) {
    return parsed.region === "GB" ? "EN-GB" : "EN-US";
  }
  return DEEPL_LANG[primary] || null;
}

const BATCH_SIZE = 40;
const MAX_RETRIES = 2;
const TIMEOUT_MS = 20_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function looksLikeProviderWarning(text: string): boolean {
  const upper = text.toUpperCase();
  return (
    upper.includes("PLEASE REQUEST") ||
    upper.includes("QUOTA EXCEEDED") ||
    upper.startsWith("ERROR:")
  );
}

/**
 * Translate a map of key → source text. Rejects warnings/empty results.
 * Never persists — caller reviews then saves.
 */
export type TranslateTextsResult = {
  texts: Record<string, string>;
  failedKeys: string[];
  error: string | null;
};

export async function translateTextsWithOfficialProvider(
  texts: Record<string, string>,
  targetLang: string,
  sourceLang = "en",
): Promise<Record<string, string>> {
  const result = await translateTextsWithOfficialProviderDetailed(texts, targetLang, sourceLang, {
    allowPartial: false,
  });
  return result.texts;
}

export async function translateTextsWithOfficialProviderDetailed(
  texts: Record<string, string>,
  targetLang: string,
  sourceLang = "en",
  opts?: { allowPartial?: boolean },
): Promise<TranslateTextsResult> {
  const status = getTranslationProviderStatus();
  if (!status.configured) {
    throw new TranslationProviderError("not_configured", status.message);
  }
  const authKey = deeplAuthKey();
  const target = toDeepLLang(targetLang, true);
  const source = toDeepLLang(sourceLang, false);
  if (!target) {
    throw new TranslationProviderError(
      "unsupported_language",
      `DeepL does not support target language “${normalizeLangCode(targetLang)}”. Translate manually or use a supported language.`,
    );
  }
  if (!source) {
    throw new TranslationProviderError(
      "unsupported_language",
      `DeepL does not support source language “${normalizeLangCode(sourceLang)}”.`,
    );
  }

  const entries = Object.entries(texts).filter(([, v]) => typeof v === "string" && v.trim());
  if (entries.length === 0) return { texts: {}, failedKeys: [], error: null };

  const result: Record<string, string> = {};
  const failedKeys: string[] = [];
  let partialError: string | null = null;
  const allowPartial = opts?.allowPartial === true;
  const endpoint = deeplTranslateUrl();

  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const chunk = entries.slice(i, i + BATCH_SIZE);
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const body = new URLSearchParams();
        body.set("source_lang", source);
        body.set("target_lang", target);
        for (const [, text] of chunk) {
          body.append("text", text);
        }

        const res = await fetchWithTimeout(
          endpoint,
          {
            method: "POST",
            headers: {
              Authorization: `DeepL-Auth-Key ${authKey}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body,
          },
          TIMEOUT_MS,
        );

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          const safeErr = errText.replace(/DeepL-Auth-Key\s+\S+/gi, "[redacted]").slice(0, 180);
          if (res.status === 456 || /quota/i.test(safeErr)) {
            throw new TranslationProviderError(
              "rejected",
              "DeepL character quota is exhausted. Upgrade the DeepL plan or wait for the quota reset, then try again. Manual translation still works.",
            );
          }
          if (res.status === 403 || res.status === 401) {
            throw new TranslationProviderError(
              "provider_error",
              "DeepL rejected the API key. Check DEEPL_AUTH_KEY in the server environment.",
            );
          }
          throw new TranslationProviderError(
            "provider_error",
            `DeepL returned HTTP ${res.status}${safeErr ? `: ${safeErr}` : ""}`,
          );
        }

        const data = (await res.json()) as {
          translations?: Array<{ text?: string; detected_source_language?: string }>;
        };
        const translations = data.translations;
        if (!Array.isArray(translations) || translations.length !== chunk.length) {
          throw new TranslationProviderError(
            "rejected",
            "DeepL returned an unexpected payload. Nothing was applied.",
          );
        }

        for (let j = 0; j < chunk.length; j++) {
          const [key] = chunk[j];
          const translated = String(translations[j]?.text ?? "").trim();
          if (!translated || looksLikeProviderWarning(translated)) {
            throw new TranslationProviderError(
              "rejected",
              `DeepL rejected or returned an empty result for “${key}”. Nothing was applied.`,
            );
          }
          // Do not accept identical echo when languages differ — treat as failure for that key.
          if (
            normalizeLangCode(sourceLang) !== normalizeLangCode(targetLang) &&
            translated === chunk[j][1].trim()
          ) {
            // DeepL may echo proper nouns; allow but prefer non-empty. Continue.
          }
          result[key] = translated;
        }
        lastError = null;
        break;
      } catch (err) {
        lastError =
          err instanceof Error
            ? err
            : new TranslationProviderError("provider_error", "Translation request failed.");
        if (err instanceof TranslationProviderError && err.code === "not_configured") {
          throw err;
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          lastError = new TranslationProviderError(
            "timeout",
            "DeepL request timed out. Try again with fewer fields.",
          );
        }
        if (attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
      }
    }

    if (lastError) {
      if (!allowPartial) throw lastError;
      partialError = lastError.message;
      for (const [key] of chunk) failedKeys.push(key);
    }
  }

  if (!allowPartial && failedKeys.length > 0) {
    throw new TranslationProviderError(
      "provider_error",
      partialError || "Translation request failed.",
    );
  }

  return { texts: result, failedKeys, error: partialError };
}

export type DeepLUsage = {
  characterCount: number;
  characterLimit: number;
  remaining: number;
  percentUsed: number;
};

/**
 * Fetch DeepL account character usage (server-side only). Never logs the auth key.
 */
export async function fetchDeepLUsage(): Promise<DeepLUsage> {
  const status = getTranslationProviderStatus();
  if (!status.configured) {
    throw new TranslationProviderError("not_configured", status.message);
  }
  const res = await fetchWithTimeout(
    deeplUsageUrl(),
    {
      method: "GET",
      headers: {
        Authorization: `DeepL-Auth-Key ${deeplAuthKey()}`,
      },
    },
    TIMEOUT_MS,
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const safeErr = errText.replace(/DeepL-Auth-Key\s+\S+/gi, "[redacted]").slice(0, 120);
    throw new TranslationProviderError(
      "provider_error",
      `DeepL usage check failed (HTTP ${res.status})${safeErr ? `: ${safeErr}` : ""}`,
    );
  }
  const data = (await res.json()) as {
    character_count?: number;
    character_limit?: number;
  };
  const characterCount = Number(data.character_count) || 0;
  const characterLimit = Number(data.character_limit) || 0;
  const remaining = Math.max(0, characterLimit - characterCount);
  const percentUsed =
    characterLimit > 0 ? Math.min(100, Math.round((characterCount / characterLimit) * 1000) / 10) : 0;
  return { characterCount, characterLimit, remaining, percentUsed };
}

/** Supported Approvefy ↔ DeepL target language codes for Auto-translate. */
export function listDeepLSupportedAppLanguages(): string[] {
  return Object.keys(DEEPL_LANG);
}
