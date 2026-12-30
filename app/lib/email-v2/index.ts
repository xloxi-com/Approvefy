export type {
  EmailDesignId,
  EmailKind,
  EmailLayoutId,
  EmailNotificationDefinition,
  EmailRenderModel,
  StoreBrandSnapshot,
} from "./types";

export { EMAIL_NOTIFICATIONS } from "./types";

export {
  EMAIL_DESIGNS,
  GALLERY_DESIGN_IDS,
  LEGACY_PRESET_TO_DESIGN,
  getEmailDesignById,
  isLegacyPresetId,
  resolveDesignId,
} from "./designs";

export {
  clampNumber,
  escapeHtml,
  htmlToPlainText,
  isComplexEmailHtml,
  isSafeMerchantHref,
  isSafeMerchantImageSrc,
  isSimpleEmailRichHtml,
  safeFontFamily,
  safeHex,
  sanitizeInlineStyle,
  sanitizeMerchantHtml,
  validateMerchantHtmlSource,
} from "./sanitize";

export { sanitizeFullEmailHtml, fullEmailHtmlLooksHostile } from "./sanitize-full-email";

export {
  bodyFieldKey,
  bodyModeKey,
  isFullDocumentEmailHtml,
  parseEmailBodyMode,
  resolveEmailBodyMode,
  withEmailBodyMode,
} from "./full-html";
export type { EmailBodyMode } from "./full-html";

export { renderEmailHtml, renderEmailText } from "./render-email";

export { applyDesignDefaultsToCas, resolveEmailRenderModel } from "./resolve-content";
export type { ResolveEmailOptions } from "./resolve-content";

export {
  applyEmailBranding,
  brandingFromLayout,
  brandingUsesSavedColors,
  parseEmailBranding,
  resolveEmailBranding,
  validateEmailBranding,
  validateEmailUrl,
} from "./branding";
export type { EmailBranding, EmailBrandHints } from "./branding";
export { EMAIL_DEFAULT_PALETTE, EMAIL_LAYOUTS, EMAIL_LAYOUT_IDS } from "./layouts";

export { builtinEmailCopy, builtinEmailStatusLabel, classicApprovalEmailCopy, isUncustomizedEmailField, supportedEmailCopyLanguages } from "./default-copy";
export type { EmailBuiltinCopy, EmailCopyField } from "./default-copy";

export {
  INTENTIONAL_EMPTY_EMAIL_COPY,
  isIntentionalEmptyEmailCopy,
  isSemanticallyEmptyRichContent,
  normalizeEditorContentOutput,
  resolveEffectiveCopyField,
  resolveEffectiveEmailContent,
  resetNotificationContentDraft,
  storageValueForEditorInput,
} from "./effective-content";
export type { EffectiveEmailContent, EffectiveEmailField, EffectiveFieldSource } from "./effective-content";

export { EMAIL_VARIABLES, findUnknownVariables, sanitizeEmailSubject, subjectHasHeaderInjection } from "./variables";

export {
  EMAIL_TRANSLATABLE_FIELDS,
  applyEmailLocaleToCas,
  emailTranslationsKey,
  protectLiquidTokens,
  readEmailSourceStrings,
  readEmailTranslationPacks,
  resolveEmailLocale,
  writeEmailLocalePack,
} from "./email-translations";
export type { EmailLocalePack, EmailTranslatableField, EmailTranslationPacks } from "./email-translations";
