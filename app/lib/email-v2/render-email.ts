/**
 * Single table-based email renderer for all five layout presets.
 * Inline CSS only. No scripts, web fonts, or external stylesheets.
 */
import type { EmailLayoutHeader } from "./layouts";
import { getEmailLayout } from "./layouts";
import type { EmailRenderModel } from "./types";
import { escapeHtml, htmlToPlainText, safeHex } from "./sanitize";
import { validateEmailUrl } from "./branding";

const FONT_FALLBACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function hexToRgb(hex: string): [number, number, number] {
  const h = safeHex(hex, "#000000").slice(1);
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function readableOn(foreground: string, background: string, fallback: string): string {
  return contrast(foreground, background) >= 4.5 ? foreground : fallback;
}

function fontFamily(model: EmailRenderModel): string {
  return getEmailLayout(model.layoutId).fontFamily || FONT_FALLBACK;
}

function headerMode(model: EmailRenderModel): EmailLayoutHeader {
  return getEmailLayout(model.layoutId).header;
}

function logoHtml(model: EmailRenderModel, color: string): string {
  const url = model.logoUrl.trim();
  const name = model.brandName.trim() || "Store";
  if (!url) {
    return `<p style="margin:0;font-size:16px;font-weight:700;line-height:1.3;color:${color};font-family:${fontFamily(model)};">${escapeHtml(name)}</p>`;
  }
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" width="160" style="display:block;width:160px;max-width:160px;height:auto;border:0;outline:none;text-decoration:none;" />`;
}

/**
 * CTA row only — no empty wrapper when the button is omitted.
 * Spacing: 24px above CTA (message → button). CTA → footer divider is handled in footerSection.
 */
function buttonSection(model: EmailRenderModel, padX: string): string {
  if (!model.showCta) return "";
  const text = model.buttonText.trim();
  const url = model.buttonUrl.trim();
  if (!text || !url || validateEmailUrl(url)) return "";
  const bg = safeHex(model.buttonColor, "#18181b");
  const fg = readableOn(
    safeHex(model.buttonTextColor, "#ffffff"),
    bg,
    contrast("#ffffff", bg) >= contrast("#111827", bg) ? "#ffffff" : "#111827",
  );
  const radius = getEmailLayout(model.layoutId).buttonRadius;
  const align = headerMode(model) === "plain" || headerMode(model) === "band" ? "left" : "center";
  return `<tr><td align="${align}" style="padding:24px ${padX} 0 ${padX};"><table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td bgcolor="${bg}" style="border-radius:${radius}px;background-color:${bg};"><a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 28px;font-family:${fontFamily(model)};font-size:16px;font-weight:700;line-height:1.2;color:${fg};text-decoration:none;border-radius:${radius}px;">${escapeHtml(text)}</a></td></tr></table></td></tr>`;
}

/**
 * Footer is a separate structural section from the CTA.
 * Root cause of CTA touching the divider: border-top lived on the same cell as
 * padding-top, so the rule sat flush under the button. Fix: 24px spacer row,
 * then a bordered footer cell with content padding (16px / 8px to Powered by).
 */
function footerSection(model: EmailRenderModel, border: string, color: string, padX: string): string {
  const hasFooter = Boolean(model.footerText.trim());
  const hasPowered = Boolean(model.showPoweredBy && model.poweredByAppName.trim());
  if (!hasFooter && !hasPowered) {
    return `<tr><td style="padding:0 0 32px 0;font-size:0;line-height:0;">&nbsp;</td></tr>`;
  }

  const rows: string[] = [];
  if (hasFooter) {
    const footer = model.footerText.trim();
    const inner = footer.includes("<") ? escapeHtml(htmlToPlainText(footer)) : escapeHtml(footer);
    rows.push(
      `<tr><td style="padding:16px 0 0 0;font-size:12px;line-height:1.5;color:${color};font-family:${fontFamily(model)};">${inner}</td></tr>`,
    );
  }
  if (hasPowered) {
    const appUrl = model.poweredByAppUrl.trim();
    const name = escapeHtml(model.poweredByAppName.trim());
    const brand = appUrl
      ? `<a href="${escapeHtml(appUrl)}" style="color:${color};text-decoration:underline;">${name}</a>`
      : name;
    const padTop = hasFooter ? "8px" : "16px";
    rows.push(
      `<tr><td style="padding:${padTop} 0 0 0;font-size:11px;line-height:1.5;color:${color};font-family:${fontFamily(model)};">Powered by ${brand}</td></tr>`,
    );
  }

  return `<tr><td style="padding:24px ${padX} 0 ${padX};font-size:0;line-height:0;">&nbsp;</td></tr><tr><td style="padding:0 ${padX} 32px ${padX};border-top:1px solid ${border};"><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">${rows.join("")}</table></td></tr>`;
}

function shell(model: EmailRenderModel, inner: string): string {
  const emailBg = safeHex(model.emailBg, "#ffffff");
  const preheader = model.preheader.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${emailBg};">${escapeHtml(model.preheader)}</div>`
    : "";
  const subject = escapeHtml(model.subject.replace(/[\r\n]+/g, " "));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:${emailBg};">
${preheader}
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${emailBg}" style="background-color:${emailBg};">
<tr>
<td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
${inner}
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

export function renderEmailHtml(model: EmailRenderModel): string {
  // Custom HTML mode: return the merchant document as-is (already sanitized upstream).
  if (model.bodyMode === "customHtml") {
    return (model.fullHtmlDocument || "").trim();
  }

  const layout = getEmailLayout(model.layoutId);
  const mode = layout.header;
  const font = fontFamily(model);
  const text = safeHex(model.textColor, layout.textColor);
  const accent = safeHex(model.accentColor, layout.primaryColor);
  const emailBg = safeHex(model.emailBg, layout.emailBg);
  const whiteCard = mode !== "plain";
  const surface = whiteCard && contrast(text, "#ffffff") >= 4.5 ? "#ffffff" : emailBg;
  const heading = readableOn(safeHex(model.headingColor, text), mode === "solid" || mode === "band" ? accent : surface, text);
  const headerFg = readableOn("#ffffff", accent, "#111827");
  const muted = contrast("#64748b", surface) >= 4.5 ? "#64748b" : text;
  const radius = layout.cardRadius;
  const border = "#e4e4e7";

  const titleSize = model.layoutId === "elegant" ? 28 : 24;
  const title = model.headerTitle.trim()
    ? `<h1 style="margin:12px 0 0 0;font-size:${titleSize}px;line-height:1.25;font-weight:700;color:${mode === "solid" || mode === "band" ? headerFg : heading};font-family:${font};">${escapeHtml(model.headerTitle.trim())}</h1>`
    : "";

  let header = "";
  if (mode === "band" || mode === "solid") {
    header = `<tr><td bgcolor="${accent}" style="background-color:${accent};padding:${mode === "solid" ? "32px 28px" : "22px 28px"};font-family:${font};">${logoHtml({ ...model, brandName: model.brandName }, headerFg)}${title}</td></tr>`;
  } else if (mode === "rule") {
    header = `<tr><td style="padding:28px 36px 0 36px;border-top:3px solid ${accent};font-family:${font};">${logoHtml(model, heading)}${title}</td></tr>`;
  } else if (mode === "card") {
    header = `<tr><td style="padding:28px 32px 0 32px;font-family:${font};" align="center">${logoHtml(model, heading)}${title}</td></tr>`;
  } else {
    header = `<tr><td style="padding:8px 0 0 0;font-family:${font};">${logoHtml(model, heading)}${title}</td></tr>`;
  }

  // Body pad bottom stays tight; CTA/footer own their vertical rhythm as separate rows.
  const bodyPad =
    mode === "rule" ? "28px 36px 0 36px" : mode === "plain" ? "20px 0 0 0" : "24px 32px 0 32px";
  const sectionPadX = mode === "rule" ? "36px" : mode === "plain" ? "0" : "32px";
  const button = buttonSection(model, sectionPadX);
  const footer = footerSection(model, border, muted, sectionPadX);
  const body = `<tr><td style="padding:${bodyPad};color:${text};font-size:16px;line-height:1.6;font-family:${font};">${model.bodyHtml}</td></tr>
${button}${footer}`;

  const cardInner = `${header}${body}`;
  const framed =
    whiteCard && surface === "#ffffff"
      ? `<tr><td bgcolor="${surface}" style="background-color:${surface};border:1px solid ${border};border-radius:${radius}px;">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">${cardInner}</table>
</td></tr>`
      : cardInner;

  return shell({ ...model, emailBg }, framed);
}

export function renderEmailText(model: EmailRenderModel): string {
  if (model.bodyMode === "customHtml") {
    return htmlToPlainText(model.fullHtmlDocument || "").trim();
  }
  const lines: string[] = [];
  if (model.brandName.trim()) lines.push(model.brandName.trim(), "");
  if (model.headerTitle.trim()) lines.push(model.headerTitle.trim(), "");
  const bodyText = htmlToPlainText(model.bodyHtml).trim();
  if (bodyText) lines.push(bodyText, "");
  if (model.showCta && model.buttonText.trim() && model.buttonUrl.trim() && !validateEmailUrl(model.buttonUrl)) {
    lines.push(`${model.buttonText.trim()}: ${model.buttonUrl.trim()}`, "");
  }
  if (model.footerText.trim()) lines.push(htmlToPlainText(model.footerText));
  if (model.showPoweredBy && model.poweredByAppName.trim()) {
    lines.push(`Powered by ${model.poweredByAppName.trim()}`);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
