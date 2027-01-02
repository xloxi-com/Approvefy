/**
 * Single table-based email renderer for all five layout presets.
 * Inline CSS, with a small style block only for responsive and dark-mode fallbacks.
 * No scripts, web fonts, SVG, or external stylesheets.
 */
import { EMAIL_DEFAULT_PALETTE, getEmailLayout } from "./layouts";
import type { EmailRenderModel } from "./types";
import { escapeHtml, htmlToPlainText, safeHex } from "./sanitize";
import { validateEmailUrl } from "./branding";

const FONT_FALLBACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const PAD_DESKTOP = 32;
const PAD_MOBILE = 20;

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

function wrapStyle(): string {
  return "word-break:break-word;overflow-wrap:break-word;";
}

function logoHtml(model: EmailRenderModel, color: string, align: "left" | "center"): string {
  const url = model.logoUrl.trim();
  const name = model.brandName.trim() || "Store";
  const alignCss = align === "center" ? "margin:0 auto;" : "margin:0;";
  if (!url) {
    return `<p style="margin:0;font-size:16px;font-weight:700;line-height:1.35;color:${color};font-family:${fontFamily(model)};text-align:${align};${wrapStyle()}">${escapeHtml(name)}</p>`;
  }
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" width="160" style="display:block;${alignCss}width:160px;max-width:160px;height:auto;border:0;outline:none;text-decoration:none;" />`;
}

function statusChip(model: EmailRenderModel, align: "left" | "center"): string {
  const label = model.statusLabel.trim();
  if (!label) return "";
  const tone = model.statusTone;
  const fg =
    tone === "approved"
      ? EMAIL_DEFAULT_PALETTE.approved
      : tone === "rejected"
        ? EMAIL_DEFAULT_PALETTE.rejected
        : tone === "pending"
          ? EMAIL_DEFAULT_PALETTE.pending
          : EMAIL_DEFAULT_PALETTE.info;
  const bg =
    tone === "approved"
      ? EMAIL_DEFAULT_PALETTE.approvedBg
      : tone === "rejected"
        ? EMAIL_DEFAULT_PALETTE.rejectedBg
        : tone === "pending"
          ? EMAIL_DEFAULT_PALETTE.pendingBg
          : EMAIL_DEFAULT_PALETTE.infoBg;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" align="${align}" style="margin:${align === "center" ? "16px auto 0 auto" : "16px 0 0 0"};"><tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:999px;padding:4px 10px;font-family:${fontFamily(model)};font-size:12px;font-weight:700;line-height:1.4;color:${fg};">${escapeHtml(label)}</td></tr></table>`;
}

/**
 * CTA row only — no empty wrapper when the button is omitted.
 * Height is at least 44px for accessible tap targets, including Outlook.
 */
function buttonSection(model: EmailRenderModel, padX: string, align: "left" | "center"): string {
  if (!model.showCta) return "";
  const text = model.buttonText.trim();
  const url = model.buttonUrl.trim();
  if (!text || !url || validateEmailUrl(url)) return "";
  const bg = safeHex(model.buttonColor, EMAIL_DEFAULT_PALETTE.button);
  const fg = readableOn(
    safeHex(model.buttonTextColor, EMAIL_DEFAULT_PALETTE.buttonText),
    bg,
    contrast("#ffffff", bg) >= contrast("#182A25", bg) ? "#ffffff" : "#182A25",
  );
  const radius = getEmailLayout(model.layoutId).buttonRadius;
  const font = fontFamily(model);
  return `<tr><td class="afy-pad" align="${align}" style="padding:24px ${padX} 0 ${padX};"><table role="presentation" border="0" cellpadding="0" cellspacing="0" align="${align}"><tr><td bgcolor="${bg}" height="44" style="height:44px;border-radius:${radius}px;background-color:${bg};"><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 28px;font-family:${font};font-size:16px;font-weight:700;line-height:18px;mso-line-height-rule:exactly;color:${fg};text-decoration:none;border-radius:${radius}px;">${escapeHtml(text)}</a></td></tr></table></td></tr>`;
}

function footerSection(
  model: EmailRenderModel,
  border: string,
  color: string,
  padX: string,
  align: "left" | "center",
): string {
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
      `<tr><td align="${align}" style="padding:16px 0 0 0;font-size:12px;line-height:1.5;color:${color};font-family:${fontFamily(model)};${wrapStyle()}">${inner}</td></tr>`,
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
      `<tr><td align="${align}" style="padding:${padTop} 0 0 0;font-size:11px;line-height:1.5;color:${color};font-family:${fontFamily(model)};">Powered by ${brand}</td></tr>`,
    );
  }

  return `<tr><td class="afy-pad" style="padding:24px ${padX} 0 ${padX};font-size:0;line-height:0;">&nbsp;</td></tr><tr><td class="afy-pad" style="padding:0 ${padX} 32px ${padX};border-top:1px solid ${border};"><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">${rows.join("")}</table></td></tr>`;
}

function shell(model: EmailRenderModel, inner: string, brandTitle = "#ffffff"): string {
  const emailBg = safeHex(model.emailBg, EMAIL_DEFAULT_PALETTE.emailBg);
  const contentBg = safeHex(model.contentBg, EMAIL_DEFAULT_PALETTE.contentBg);
  const text = safeHex(model.textColor, EMAIL_DEFAULT_PALETTE.body);
  const heading = safeHex(model.headingColor, EMAIL_DEFAULT_PALETTE.heading);
  const preheader = model.preheader.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${emailBg};">${escapeHtml(model.preheader)}</div>`
    : "";
  const subject = escapeHtml(model.subject.replace(/[\r\n]+/g, " "));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light only" />
<meta name="supported-color-schemes" content="light" />
<title>${subject}</title>
<style type="text/css">
  :root { color-scheme: light only; }
  body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table, td { mso-table-lspace:0pt; mso-table-rspace:0pt; }
  img { -ms-interpolation-mode:bicubic; }
  @media only screen and (max-width: 620px) {
    .afy-outer { padding:16px 8px !important; }
    .afy-pad { padding-left:${PAD_MOBILE}px !important; padding-right:${PAD_MOBILE}px !important; }
    .afy-title { font-size:24px !important; line-height:1.3 !important; }
  }
  @media (prefers-color-scheme: dark) {
    body, .afy-body { background-color:${emailBg} !important; color:${text} !important; }
    .afy-card { background-color:${contentBg} !important; }
    .afy-title { color:${heading} !important; }
    .afy-title-brand { color:${brandTitle} !important; }
  }
</style>
<!--[if mso]><style type="text/css">body,table,td,a{font-family:Arial,sans-serif !important;}</style><![endif]-->
</head>
<body class="afy-body" style="margin:0;padding:0;background-color:${emailBg};">
${preheader}
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${emailBg}" style="background-color:${emailBg};">
<tr>
<td class="afy-outer" align="center" style="padding:24px 12px;">
<table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
${inner}
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

function headingBlock(
  model: EmailRenderModel,
  color: string,
  align: "left" | "center",
  size: number,
  brand = false,
): string {
  if (!model.headerTitle.trim()) return "";
  const titleClass = brand ? "afy-title afy-title-brand" : "afy-title";
  return `<h1 class="${titleClass}" style="margin:16px 0 0 0;font-size:${size}px;line-height:1.3;font-weight:700;color:${color};font-family:${fontFamily(model)};text-align:${align};${wrapStyle()}">${escapeHtml(model.headerTitle.trim())}</h1>`;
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
  const contentBg = safeHex(model.contentBg, EMAIL_DEFAULT_PALETTE.contentBg);
  const surface = contrast(text, contentBg) >= 4.5 ? contentBg : emailBg;
  const heading = readableOn(safeHex(model.headingColor, layout.headingColor), surface, text);
  const headerFg = readableOn("#ffffff", accent, "#182A25");
  const muted = contrast(EMAIL_DEFAULT_PALETTE.secondary, surface) >= 4.5
    ? EMAIL_DEFAULT_PALETTE.secondary
    : text;
  const radius = layout.cardRadius;
  const border = EMAIL_DEFAULT_PALETTE.border;
  const padX = `${PAD_DESKTOP}px`;
  const titleSize = model.layoutId === "elegant" ? 28 : 26;
  const centerHeader = mode === "card" || mode === "rule";
  const headerAlign: "left" | "center" = centerHeader ? "center" : "left";
  const ctaAlign: "left" | "center" = mode === "card" || mode === "solid" ? "center" : "left";
  const footerAlign: "left" | "center" = mode === "rule" ? "center" : "left";

  const titleOnSurface = headingBlock(model, heading, headerAlign, titleSize);
  const titleOnBrand = headingBlock(model, headerFg, headerAlign, titleSize, true);
  const status = statusChip(model, headerAlign);

  let header = "";
  if (mode === "card") {
    header = `<tr><td class="afy-pad" bgcolor="${accent}" style="background-color:${accent};padding:28px ${padX};font-family:${font};" align="center">${logoHtml(model, headerFg, "center")}${titleOnBrand}${statusChip(model, "center")}</td></tr>`;
  } else if (mode === "solid") {
    header = `<tr><td class="afy-pad" bgcolor="${accent}" style="background-color:${accent};padding:32px ${padX};font-family:${font};">${logoHtml(model, headerFg, "left")}${titleOnBrand}${statusChip(model, "left")}</td></tr>`;
  } else if (mode === "band") {
    header = `<tr><td class="afy-pad" style="padding:24px ${padX} 16px ${padX};border-bottom:1px solid ${border};font-family:${font};">${logoHtml(model, heading, "left")}</td></tr><tr><td class="afy-pad" style="padding:20px ${padX} 0 ${padX};font-family:${font};">${titleOnSurface}${status}</td></tr>`;
  } else if (mode === "rule") {
    header = `<tr><td class="afy-pad" style="padding:32px ${padX} 0 ${padX};border-top:3px solid ${accent};font-family:${font};" align="center">${logoHtml(model, heading, "center")}${titleOnSurface}${status}</td></tr>`;
  } else {
    header = `<tr><td class="afy-pad" style="padding:32px ${padX} 0 ${padX};font-family:${font};">${logoHtml(model, heading, "left")}${titleOnSurface}${status}</td></tr>`;
  }

  const body = `<tr><td class="afy-pad" style="padding:20px ${padX} 0 ${padX};color:${text};font-size:16px;line-height:1.6;font-family:${font};${wrapStyle()}">${model.bodyHtml}</td></tr>
${buttonSection(model, padX, ctaAlign)}${footerSection(model, border, muted, padX, footerAlign)}`;

  const cardInner = `${header}${body}`;
  const framed = `<tr><td class="afy-card" bgcolor="${surface}" style="background-color:${surface};border:1px solid ${border};border-radius:${radius}px;">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">${cardInner}</table>
</td></tr>`;

  return shell({ ...model, emailBg, contentBg: surface, textColor: text, headingColor: heading }, framed, headerFg);
}

export function renderEmailText(model: EmailRenderModel): string {
  if (model.bodyMode === "customHtml") {
    return htmlToPlainText(model.fullHtmlDocument || "").trim();
  }
  const lines: string[] = [];
  if (model.brandName.trim()) lines.push(model.brandName.trim(), "");
  if (model.statusLabel.trim()) lines.push(model.statusLabel.trim(), "");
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
