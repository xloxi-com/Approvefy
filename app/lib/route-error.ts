import { isRouteErrorResponse } from "react-router";

export type AppErrorKind =
  | "bad-request"
  | "unauthorized"
  | "forbidden"
  | "not-found"
  | "rate-limit"
  | "server"
  | "unavailable"
  | "network"
  | "unknown";

/** Polaris App Home `s-icon` `type` values used by the shared error page. */
export type AppErrorIcon =
  | "alert-circle"
  | "alert-triangle"
  | "alert-octagon"
  | "disabled"
  | "lock"
  | "search"
  | "clock"
  | "wifi"
  | "globe";

export interface AppErrorDetails {
  kind: AppErrorKind;
  /** HTTP status when known; 0 for pure network/offline failures. */
  status: number;
  title: string;
  /** Merchant-safe explanation — never includes stacks, SQL, secrets, or route IDs. */
  message: string;
  icon: AppErrorIcon;
  iconTone: "critical" | "warning" | "caution" | "neutral" | "info";
  showRetry: boolean;
  showGoBack: boolean;
  /** Parsed Retry-After seconds when present (429). */
  retryAfterSeconds: number | null;
}

const INTERNAL_MESSAGE =
  /\b(stack|prisma|sql|password|secret|token|authorization|routeid|routes\/|at\s+\w+\s*\(|node_modules|econnrefused|enotfound)\b/i;

function isNetworkErrorMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("network") ||
    normalized.includes("failed to fetch") ||
    normalized.includes("load failed") ||
    normalized.includes("networkerror") ||
    normalized.includes("connection") ||
    normalized.includes("timeout") ||
    normalized.includes("offline")
  );
}

/** Strip internal diagnostics before showing copy to merchants. */
export function sanitizeMerchantErrorMessage(
  raw: unknown,
  fallback: string,
): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.length > 180) return fallback;
  if (INTERNAL_MESSAGE.test(trimmed)) return fallback;
  if (trimmed.includes("\n") || trimmed.includes("\r")) return fallback;
  return trimmed;
}

function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const asInt = Number.parseInt(headerValue, 10);
  if (Number.isFinite(asInt) && asInt >= 0) return asInt;
  const asDate = Date.parse(headerValue);
  if (!Number.isFinite(asDate)) return null;
  const seconds = Math.ceil((asDate - Date.now()) / 1000);
  return seconds > 0 ? seconds : 0;
}

function readRetryAfter(error: unknown): number | null {
  if (error instanceof Response) {
    return parseRetryAfterSeconds(error.headers.get("Retry-After"));
  }
  if (isRouteErrorResponse(error)) {
    const data = error.data;
    if (data && typeof data === "object" && "retryAfter" in data) {
      const value = (data as { retryAfter?: unknown }).retryAfter;
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        return Math.floor(value);
      }
      if (typeof value === "string") return parseRetryAfterSeconds(value);
    }
  }
  return null;
}

function detailsFromStatus(
  status: number,
  statusText?: string,
  data?: unknown,
  retryAfterSeconds: number | null = null,
): AppErrorDetails {
  const safeStatusText = sanitizeMerchantErrorMessage(statusText, "");
  const safeDataMessage = sanitizeMerchantErrorMessage(data, "");

  if (status === 400) {
    return {
      kind: "bad-request",
      status: 400,
      title: "Bad request",
      message:
        safeDataMessage ||
        safeStatusText ||
        "That request could not be understood. Check the page and try again.",
      icon: "alert-circle",
      iconTone: "warning",
      showRetry: false,
      showGoBack: true,
      retryAfterSeconds: null,
    };
  }

  if (status === 401) {
    return {
      kind: "unauthorized",
      status: 401,
      title: "Authentication required",
      message:
        "Your Shopify session needs to be refreshed. Sign in again to continue.",
      icon: "lock",
      iconTone: "caution",
      showRetry: false,
      showGoBack: false,
      retryAfterSeconds: null,
    };
  }

  if (status === 403) {
    return {
      kind: "forbidden",
      status: 403,
      title: "Access denied",
      message:
        safeDataMessage ||
        safeStatusText ||
        "You don't have permission to view this page. Ask a store owner if you need access.",
      icon: "disabled",
      iconTone: "critical",
      showRetry: false,
      showGoBack: true,
      retryAfterSeconds: null,
    };
  }

  if (status === 404) {
    return {
      kind: "not-found",
      status: 404,
      title: "Page not found",
      message: "This page doesn't exist or may have been moved.",
      icon: "search",
      iconTone: "neutral",
      showRetry: false,
      showGoBack: true,
      retryAfterSeconds: null,
    };
  }

  if (status === 429) {
    const wait =
      retryAfterSeconds != null && retryAfterSeconds > 0
        ? ` Try again in about ${retryAfterSeconds} second${retryAfterSeconds === 1 ? "" : "s"}.`
        : " Wait a moment, then try again.";
    return {
      kind: "rate-limit",
      status: 429,
      title: "Too many requests",
      message: `You've reached a temporary limit.${wait}`,
      icon: "clock",
      iconTone: "warning",
      showRetry: true,
      showGoBack: true,
      retryAfterSeconds,
    };
  }

  if (status === 503) {
    return {
      kind: "unavailable",
      status: 503,
      title: "Service temporarily unavailable",
      message:
        safeDataMessage ||
        "Approvefy is temporarily unavailable. Please try again in a moment.",
      icon: "globe",
      iconTone: "warning",
      showRetry: true,
      showGoBack: false,
      retryAfterSeconds: null,
    };
  }

  if (status >= 500) {
    return {
      kind: "server",
      status,
      title: "Something went wrong",
      message:
        "Something went wrong on our side. Your data was not changed. Please try again.",
      icon: "alert-octagon",
      iconTone: "critical",
      showRetry: true,
      showGoBack: false,
      retryAfterSeconds: null,
    };
  }

  return {
    kind: "unknown",
    status: status > 0 ? status : 500,
    title: "Request failed",
    message:
      safeDataMessage ||
      safeStatusText ||
      "The request could not be completed. Please try again.",
    icon: "alert-triangle",
    iconTone: "warning",
    showRetry: true,
    showGoBack: true,
    retryAfterSeconds: null,
  };
}

/** Normalize React Router / fetch / thrown Response errors for UI. */
export function getAppErrorDetails(error: unknown): AppErrorDetails {
  const retryAfterSeconds = readRetryAfter(error);

  if (isRouteErrorResponse(error)) {
    return detailsFromStatus(
      error.status,
      error.statusText,
      error.data,
      retryAfterSeconds,
    );
  }

  if (error instanceof Response) {
    return detailsFromStatus(
      error.status,
      error.statusText,
      undefined,
      retryAfterSeconds,
    );
  }

  if (error instanceof TypeError && isNetworkErrorMessage(error.message)) {
    return {
      kind: "network",
      status: 0,
      title: "Network error",
      message:
        "We couldn't reach the server. Check your internet connection and try again.",
      icon: "wifi",
      iconTone: "warning",
      showRetry: true,
      showGoBack: true,
      retryAfterSeconds: null,
    };
  }

  if (error instanceof Error) {
    if (isNetworkErrorMessage(error.message)) {
      return {
        kind: "network",
        status: 0,
        title: "Network error",
        message:
          "We couldn't reach the server. Check your internet connection and try again.",
        icon: "wifi",
        iconTone: "warning",
        showRetry: true,
        showGoBack: true,
        retryAfterSeconds: null,
      };
    }

    return {
      kind: "unknown",
      status: 500,
      title: "Something went wrong",
      message:
        "An unexpected error occurred. Your data was not changed. Please try again.",
      icon: "alert-triangle",
      iconTone: "critical",
      showRetry: true,
      showGoBack: false,
      retryAfterSeconds: null,
    };
  }

  return {
    kind: "unknown",
    status: 500,
    title: "Something went wrong",
    message: "An unexpected error occurred. Please try again.",
    icon: "alert-triangle",
    iconTone: "critical",
    showRetry: true,
    showGoBack: false,
    retryAfterSeconds: null,
  };
}

/**
 * Log full error details for operators. Never send this payload to the merchant UI.
 */
export function logAppRouteError(scope: string, error: unknown): void {
  if (typeof console === "undefined") return;
  try {
    const details = getAppErrorDetails(error);
    console.error(`[${scope}]`, {
      kind: details.kind,
      status: details.status,
      error,
    });
  } catch {
    console.error(`[${scope}]`, error);
  }
}

/** App Bridge bounce / exit-iframe pages are thrown as HTML document responses (status 200). */
export function isShopifyAppBridgeDocumentError(error: unknown): boolean {
  if (!isRouteErrorResponse(error) || error.status !== 200) return false;
  const data = error.data;
  return (
    typeof data === "string" &&
    (data.includes("app-bridge") || data.includes("data-api-key"))
  );
}

/**
 * HTML for Shopify auth responses caught by a route boundary.
 * The library's `boundary.error` checks `constructor.name === "ErrorResponseImpl"`,
 * which is mangled in minified client bundles, so it rethrows after hydration.
 */
export function shopifyBoundaryHtml(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    return typeof error.data === "string" && error.data ? error.data : "Handling response";
  }
  return "Handling response";
}

/** Client must reload through Shopify's bounce flow to obtain a fresh session token. */
export function needsEmbeddedSessionRecovery(error: unknown): boolean {
  if (isShopifyAppBridgeDocumentError(error)) return true;
  return isRouteErrorResponse(error) && error.status === 401;
}

/**
 * Shopify OAuth/session flows must use the library error boundary — not AppErrorPage.
 * Includes App Bridge HTML (status 200), re-auth (401), and OAuth redirects (301/302).
 */
export function shouldUseShopifyBoundary(error: unknown): boolean {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) return false;
    if (
      error.status === 401 ||
      error.status === 302 ||
      error.status === 301 ||
      isShopifyAppBridgeDocumentError(error)
    ) {
      return true;
    }
    return false;
  }
  if (error instanceof Response) {
    if (error.status === 404) return false;
    if (error.status >= 500) return false;
    return (
      error.status === 401 ||
      error.status === 302 ||
      error.status === 301 ||
      error.status === 200
    );
  }
  return false;
}
