import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useRevalidator, useSearchParams } from "react-router";

import {
  APP_DISPLAY_NAME,
  SUPPORT_CONTACT_URL,
} from "../lib/app-constants";
import {
  getAppErrorDetails,
  logAppRouteError,
} from "../lib/route-error";
import { mergeEmbedParamsForAppPath } from "../lib/shopify-embed-navigation";
import { POLARIS_URL } from "../polaris";

export type AppErrorPageProps = {
  error: unknown;
  /** Defaults to embedded app Home. May include a query string. */
  homePath?: string;
  /** Optional page title shown in the Polaris header. */
  pageTitle?: string;
  /** Optional secondary destination (defaults to safe back / home). */
  secondaryHref?: string;
  /** Label for the secondary action button. */
  secondaryLabel?: string;
  /** Log scope for secure server/dev diagnostics. */
  logScope?: string;
};

function ensurePolarisWebComponentsScript(): void {
  if (typeof document === "undefined") return;
  if (typeof customElements !== "undefined" && customElements.get("s-page")) return;
  if (document.querySelector('script[data-approvefy-polaris-error="1"]')) return;
  const script = document.createElement("script");
  script.src = POLARIS_URL;
  script.async = true;
  script.dataset.approvefyPolarisError = "1";
  document.head.appendChild(script);
}

/** Preserve path query params while attaching Shopify embed context (never produces `?...?...`). */
function withEmbedParams(target: string, searchParams: URLSearchParams): string {
  const qIndex = target.indexOf("?");
  const pathname = qIndex >= 0 ? target.slice(0, qIndex) : target;
  const explicitQuery = qIndex >= 0 ? target.slice(qIndex + 1) : "";
  const embedded = mergeEmbedParamsForAppPath(pathname, searchParams);
  if (!explicitQuery) return embedded;
  const eq = embedded.indexOf("?");
  const basePath = eq >= 0 ? embedded.slice(0, eq) : embedded;
  const merged = new URLSearchParams(eq >= 0 ? embedded.slice(eq + 1) : "");
  new URLSearchParams(explicitQuery).forEach((value, key) => {
    merged.set(key, value);
  });
  const qs = merged.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Shared merchant-facing error UI using Polaris App Home web components.
 * Does not use Polaris React, custom error CSS, or internal error payloads.
 */
export function AppErrorPage({
  error,
  homePath = "/app",
  pageTitle = APP_DISPLAY_NAME,
  secondaryHref,
  secondaryLabel,
  logScope = "AppErrorPage",
}: AppErrorPageProps) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams] = useSearchParams();
  const details = getAppErrorDetails(error);
  const homeHref = withEmbedParams(homePath, searchParams);
  const secondaryTarget = secondaryHref
    ? withEmbedParams(secondaryHref, searchParams)
    : homeHref;
  const loggedRef = useRef(false);
  const [retryArmed, setRetryArmed] = useState(
    () => details.retryAfterSeconds == null || details.retryAfterSeconds <= 0,
  );

  useEffect(() => {
    ensurePolarisWebComponentsScript();
  }, []);

  useEffect(() => {
    if (loggedRef.current) return;
    loggedRef.current = true;
    logAppRouteError(logScope, error);
  }, [error, logScope]);

  useEffect(() => {
    if (details.kind !== "rate-limit" || details.retryAfterSeconds == null) {
      setRetryArmed(true);
      return;
    }
    if (details.retryAfterSeconds <= 0) {
      setRetryArmed(true);
      return;
    }
    setRetryArmed(false);
    const timer = window.setTimeout(
      () => setRetryArmed(true),
      details.retryAfterSeconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [details.kind, details.retryAfterSeconds]);

  const isRetrying = revalidator.state === "loading";

  const goHome = useCallback(() => {
    navigate(homeHref);
  }, [homeHref, navigate]);

  const goBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate(homeHref);
  }, [homeHref, navigate]);

  const tryAgain = useCallback(() => {
    if (!retryArmed || isRetrying) return;
    revalidator.revalidate();
  }, [isRetrying, retryArmed, revalidator]);

  const statusLabel =
    details.status > 0
      ? String(details.status)
      : details.kind === "network"
        ? "Offline"
        : "Error";

  const primaryIsRetry = details.showRetry;
  const secondaryIsBack = details.showGoBack && !secondaryHref;

  return (
    <s-page heading={pageTitle} inlineSize="base">
      <s-section>
        <s-box padding="base">
          <s-stack gap="base" alignItems="center">
            <s-text color="subdued">{statusLabel}</s-text>

            <s-empty-state heading={details.title}>
              <s-icon
                slot="graphic"
                type={details.icon}
                tone={details.iconTone}
              />
              <s-text slot="subheading">{details.message}</s-text>

              {primaryIsRetry ? (
                <s-button
                  slot="primary-action"
                  type="button"
                  variant="primary"
                  disabled={!retryArmed || isRetrying}
                  loading={isRetrying}
                  onClick={tryAgain}
                >
                  {isRetrying ? "Retrying…" : "Try again"}
                </s-button>
              ) : (
                <s-button
                  slot="primary-action"
                  type="button"
                  variant="primary"
                  onClick={goHome}
                >
                  Go to Home
                </s-button>
              )}

              {secondaryHref ? (
                <s-button
                  slot="secondary-actions"
                  type="button"
                  variant="secondary"
                  onClick={() => navigate(secondaryTarget)}
                >
                  {secondaryLabel || "Go back"}
                </s-button>
              ) : primaryIsRetry ? (
                <s-button
                  slot="secondary-actions"
                  type="button"
                  variant="secondary"
                  onClick={goHome}
                >
                  Go to Home
                </s-button>
              ) : secondaryIsBack ? (
                <s-button
                  slot="secondary-actions"
                  type="button"
                  variant="secondary"
                  onClick={goBack}
                >
                  Go back
                </s-button>
              ) : null}
            </s-empty-state>

            <s-paragraph color="subdued">
              Need help?{" "}
              <s-link href={SUPPORT_CONTACT_URL} target="_blank">
                Contact support
              </s-link>
            </s-paragraph>
          </s-stack>
        </s-box>
      </s-section>
    </s-page>
  );
}
