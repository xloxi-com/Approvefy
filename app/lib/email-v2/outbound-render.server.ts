import type { EmailTemplateRecord } from "../../models/email-template.server";
import {
  replaceLiquidPlaceholders,
  type LiquidReplacementVars,
} from "../liquid-placeholders";
import { applyEmailLocaleToCas } from "./email-translations";
import { resolveLogoUrlForEmail } from "./logo.server";
import { renderEmailHtml, renderEmailText } from "./render-email";
import { resolveEmailRenderModel } from "./resolve-content";
import { sanitizeFullEmailHtml } from "./sanitize-full-email";
import type { EmailKind, EmailRenderModel, StoreBrandSnapshot } from "./types";
import { sanitizeEmailSubject } from "./variables";

export type BuildOutboundEmailOptions = {
  activationUrlFallback?: string;
  logPrefix?: string;
  /** Customer preferred / registration locale (never sent to DeepL). */
  locale?: string | null;
  /** Merchant default storefront language. */
  defaultLanguage?: string | null;
  /** Classic shops: uncustomized approval CTA becomes Activate Account & Set Password. */
  classicActivation?: boolean;
};

function applyLiquidToModel(
  model: EmailRenderModel,
  vars: LiquidReplacementVars,
  opts?: BuildOutboundEmailOptions,
): EmailRenderModel {
  let buttonUrl = replaceLiquidPlaceholders(model.buttonUrl, vars).trim();
  if (!buttonUrl && opts?.activationUrlFallback?.trim()) {
    buttonUrl = opts.activationUrlFallback.trim();
  }

  const replacedFull =
    model.bodyMode === "customHtml" && model.fullHtmlDocument
      ? sanitizeFullEmailHtml(
          replaceLiquidPlaceholders(model.fullHtmlDocument, vars, { escapeValues: true }),
        )
      : model.fullHtmlDocument || "";

  return {
    ...model,
    subject: sanitizeEmailSubject(replaceLiquidPlaceholders(model.subject, vars)),
    preheader: replaceLiquidPlaceholders(model.preheader, vars),
    // Body HTML is inserted raw by the renderer — escape dynamic values here.
    bodyHtml: replaceLiquidPlaceholders(model.bodyHtml, vars, { escapeValues: true }),
    fullHtmlDocument: replacedFull,
    footerText: replaceLiquidPlaceholders(model.footerText, vars),
    headerTitle: replaceLiquidPlaceholders(model.headerTitle, vars),
    brandName: replaceLiquidPlaceholders(model.brandName, vars),
    buttonText: replaceLiquidPlaceholders(model.buttonText, vars),
    buttonUrl,
  };
}

export async function buildOutboundEmailPayload(
  kind: EmailKind,
  cas: unknown,
  template: EmailTemplateRecord | null,
  brand: StoreBrandSnapshot | null,
  vars: LiquidReplacementVars,
  opts?: BuildOutboundEmailOptions,
): Promise<{ subject: string; html: string; text: string }> {
  const casRecord =
    cas && typeof cas === "object" && !Array.isArray(cas)
      ? (cas as Record<string, unknown>)
      : {};
  const localizedCas = applyEmailLocaleToCas(
    casRecord,
    kind,
    opts?.locale,
    opts?.defaultLanguage,
  );
  const classicActivation =
    opts?.classicActivation === true || Boolean((opts?.activationUrlFallback || vars.activationUrl || "").trim());
  const base = resolveEmailRenderModel(kind, localizedCas, template, brand, {
    locale: opts?.locale || opts?.defaultLanguage,
    classicActivation: kind === "approval" && classicActivation,
  });
  let model = applyLiquidToModel(base, vars, opts);

  if (kind === "approval" && model.showCta && model.buttonText.trim()) {
    const activationUrl = (opts?.activationUrlFallback || vars.activationUrl || "").trim();
    if (activationUrl) {
      model = { ...model, buttonUrl: activationUrl };
    } else if (!model.buttonUrl.trim()) {
      const shopUrl = vars.shopUrl?.trim() || "";
      if (shopUrl) model = { ...model, buttonUrl: `${shopUrl}/account` };
    }
  }

  const logoUrl = await resolveLogoUrlForEmail(
    model.logoUrl,
    160,
    opts?.logPrefix ?? "[Email]",
  );
  if (logoUrl) model = { ...model, logoUrl };

  return {
    subject: model.subject,
    html: renderEmailHtml(model),
    text: renderEmailText(model),
  };
}