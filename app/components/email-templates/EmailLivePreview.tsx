import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { replaceLiquidPlaceholders } from "../../lib/liquid-placeholders";
import { buildEmailPreviewLiquidVars, sanitizeEmailPreviewHtml } from "../../lib/email-template-ui";
import { applyEmailLocaleToCas, renderEmailHtml, resolveEmailRenderModel } from "../../lib/email-v2";
import type { EmailKind, EmailRenderModel, StoreBrandSnapshot } from "../../lib/email-v2";
import { sanitizeFullEmailHtml } from "../../lib/email-v2/sanitize-full-email";

type Props = {
  kind: EmailKind;
  casDraft: Record<string, unknown>;
  brand?: StoreBrandSnapshot | null;
  model?: EmailRenderModel | null;
  widthMode?: "desktop" | "mobile";
  shopDisplayName?: string;
  storeDomain?: string;
  includeActivation?: boolean;
  classicActivation?: boolean;
  locale?: string | null;
  defaultLanguage?: string | null;
  title?: string;
};

/**
 * Measure the rendered email content only — not the iframe viewport.
 * Using documentElement.scrollHeight can inflate height to the iframe frame size.
 */
export function measureEmailPreviewDocument(doc: Document): number {
  const body = doc.body;
  if (!body) return 0;
  const bodyTop = body.getBoundingClientRect().top;
  const table = body.querySelector("table");
  if (table) {
    const height = table.getBoundingClientRect().height;
    if (height > 0) return Math.ceil(height);
  }
  let maxBottom = 0;
  for (const child of Array.from(body.children)) {
    const rect = (child as HTMLElement).getBoundingClientRect();
    maxBottom = Math.max(maxBottom, rect.bottom - bodyTop);
  }
  if (maxBottom > 0) return Math.ceil(maxBottom);
  return Math.ceil(body.scrollHeight) || 0;
}

function withSampleData(
  model: EmailRenderModel,
  shopDisplayName: string,
  includeActivation: boolean,
): EmailRenderModel {
  const vars = buildEmailPreviewLiquidVars({ shopDisplayName, includeActivation });
  const isCustom = model.bodyMode === "customHtml";
  const replacedFull =
    isCustom && model.fullHtmlDocument
      ? sanitizeFullEmailHtml(
          replaceLiquidPlaceholders(model.fullHtmlDocument, vars, { escapeValues: true }),
        )
      : model.fullHtmlDocument || "";

  return {
    ...model,
    subject: replaceLiquidPlaceholders(model.subject, vars),
    preheader: replaceLiquidPlaceholders(model.preheader, vars),
    bodyHtml: replaceLiquidPlaceholders(model.bodyHtml, vars, { escapeValues: true }),
    fullHtmlDocument: replacedFull,
    footerText: replaceLiquidPlaceholders(model.footerText, vars),
    headerTitle: replaceLiquidPlaceholders(model.headerTitle, vars),
    brandName: replaceLiquidPlaceholders(model.brandName, vars),
    buttonText: replaceLiquidPlaceholders(model.buttonText, vars),
    buttonUrl: replaceLiquidPlaceholders(model.buttonUrl, vars),
  };
}

export function EmailLivePreview({
  kind,
  casDraft,
  brand = null,
  model: modelOverride,
  widthMode = "desktop",
  shopDisplayName = "Store",
  storeDomain,
  includeActivation,
  classicActivation = false,
  locale = null,
  defaultLanguage = "en",
  title = "Email preview",
}: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);

  const { html, isCustomHtml } = useMemo(() => {
    const localized = applyEmailLocaleToCas(casDraft, kind, locale, defaultLanguage);
    const base =
      modelOverride ??
      resolveEmailRenderModel(kind, localized, null, brand ?? null, {
        locale: locale || defaultLanguage,
        classicActivation: classicActivation && kind === "approval",
      });
    const custom = base.bodyMode === "customHtml";
    const rendered = renderEmailHtml(
      withSampleData(base, shopDisplayName, includeActivation ?? kind === "approval"),
    );
    return {
      html: sanitizeEmailPreviewHtml(rendered, storeDomain),
      isCustomHtml: custom,
    };
  }, [
    brand,
    casDraft,
    defaultLanguage,
    classicActivation,
    includeActivation,
    kind,
    locale,
    modelOverride,
    shopDisplayName,
    storeDomain,
  ]);

  const syncHeight = useCallback(() => {
    // Custom HTML uses a locked sandbox (no same-origin) — height cannot be measured.
    if (isCustomHtml) return;
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc?.body) return;
      const next = measureEmailPreviewDocument(doc);
      if (next > 0) setContentHeight(next);
    } catch {
      // Preview stays at the last known height if the document is not readable.
    }
  }, [isCustomHtml]);

  useEffect(() => {
    setContentHeight(null);
  }, [html, widthMode, isCustomHtml]);

  useEffect(() => {
    if (isCustomHtml) return;
    const iframe = iframeRef.current;
    if (!iframe) return;

    const imageCleanups: Array<() => void> = [];
    let observer: ResizeObserver | null = null;

    const attachImageListeners = (doc: Document) => {
      for (const img of Array.from(doc.images || [])) {
        if (img.complete) continue;
        const onDone = () => syncHeight();
        img.addEventListener("load", onDone);
        img.addEventListener("error", onDone);
        imageCleanups.push(() => {
          img.removeEventListener("load", onDone);
          img.removeEventListener("error", onDone);
        });
      }
    };

    const onLoad = () => {
      for (const cleanup of imageCleanups.splice(0)) cleanup();
      observer?.disconnect();
      observer = null;

      syncHeight();
      const doc = iframe.contentDocument;
      if (!doc?.body) return;
      attachImageListeners(doc);
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => syncHeight());
        observer.observe(doc.body);
        const table = doc.body.querySelector("table");
        if (table) observer.observe(table);
      }
    };

    iframe.addEventListener("load", onLoad);
    if (iframe.contentDocument?.readyState === "complete") {
      onLoad();
    }
    const raf = requestAnimationFrame(() => syncHeight());

    let visibility: IntersectionObserver | null = null;
    const wrap = wrapRef.current;
    if (wrap && typeof IntersectionObserver !== "undefined") {
      visibility = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0)) {
            requestAnimationFrame(() => syncHeight());
          }
        },
        { threshold: [0, 0.01, 1] },
      );
      visibility.observe(wrap);
    }

    return () => {
      cancelAnimationFrame(raf);
      iframe.removeEventListener("load", onLoad);
      for (const cleanup of imageCleanups) cleanup();
      observer?.disconnect();
      visibility?.disconnect();
    };
  }, [html, widthMode, syncHeight, isCustomHtml]);

  const isMobile = widthMode === "mobile";
  const frameWidth = isMobile ? 375 : 600;
  // Merchant HTML: empty sandbox (no scripts, no same-origin).
  // Visual emails: allow-same-origin only so we can measure static layout height.
  const sandbox = isCustomHtml ? "" : "allow-same-origin";
  const iframeHeight = isCustomHtml ? (isMobile ? 640 : 720) : contentHeight;

  return (
    <div
      ref={wrapRef}
      style={{
        width: frameWidth,
        maxWidth: "100%",
        marginInline: "auto",
      }}
    >
      <s-box padding="none" border="base" borderRadius="base" background="base" overflow="hidden">
        <iframe
          ref={iframeRef}
          title={title}
          sandbox={sandbox}
          srcDoc={html}
          scrolling={isCustomHtml ? "yes" : "no"}
          referrerPolicy="no-referrer"
          style={{
            display: "block",
            width: "100%",
            height: iframeHeight ?? undefined,
            minHeight: iframeHeight ? undefined : 1,
            border: "none",
            overflow: isCustomHtml ? "auto" : "hidden",
            pointerEvents: isCustomHtml ? "auto" : "none",
            background: "#F4F6F5",
          }}
        />
      </s-box>
    </div>
  );
}
