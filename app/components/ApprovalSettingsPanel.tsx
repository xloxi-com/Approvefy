import { useMemo, useState, type Dispatch, type SetStateAction, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { mergeEmbedParamsForAppHref } from "../lib/shopify-embed-navigation";
import type { CustomerApprovalSettings } from "../routes/app.settings";
import {
  getApprovalCustomerMessageMeta,
  applyAfterRegistrationBehavior,
  resolveAfterRegistrationBehavior,
  type AfterRegistrationBehavior,
  type ApprovalCustomerMessageKey,
} from "../lib/after-registration-behavior";
import {
  isAllowedSameStoreRegistrationRedirect,
  isUnsafeRegistrationRedirectUrl,
} from "../lib/safe-registration-redirect";
import { sanitizeMerchantHtml } from "../lib/email-v2/sanitize";
import {
  getSettingsApprovalUiStrings,
  type SettingsApprovalUiStrings,
} from "../lib/settings-approval-ui-i18n";
import { SettingsSectionCard } from "./SettingsSectionCard";
import {
  AutomaticApprovalRulesEditor,
  type ApprovalRuleEditorField,
} from "./AutomaticApprovalRulesEditor";
import {
  emptyAutomaticApprovalRules,
  sanitizeAutomaticApprovalRules,
} from "../lib/automatic-approval-rules";

function stripToPreviewText(htmlOrText: string): string {
  return htmlOrText
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

function StorefrontPreviewCard({
  title,
  body,
  tone,
  ui,
}: {
  title: string;
  body: string;
  tone: "pending" | "success" | "info";
  ui: SettingsApprovalUiStrings;
}) {
  const accent =
    tone === "success" ? "success" : tone === "pending" ? "warning" : "info";
  const badge =
    tone === "success"
      ? ui.previewSuccessBadge
      : tone === "pending"
        ? ui.previewPendingBadge
        : ui.previewLabel;
  return (
    <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
      <s-stack gap="small">
        <s-stack direction="inline" gap="small" alignItems="center">
          <s-badge tone={accent}>{badge}</s-badge>
          <s-text color="subdued">{ui.previewLabel}</s-text>
        </s-stack>
        <s-heading>{title || "—"}</s-heading>
        <s-paragraph color="subdued">{body || "—"}</s-paragraph>
      </s-stack>
    </s-box>
  );
}

function ExpandableRow({
  id,
  heading,
  open,
  onToggle,
  ui,
  children,
}: {
  id: string;
  heading: string;
  open: boolean;
  onToggle: () => void;
  ui: SettingsApprovalUiStrings;
  children: ReactNode;
}) {
  return (
    <s-stack gap="small">
      <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
        <s-text type="strong">{heading}</s-text>
        <s-button
          type="button"
          variant="tertiary"
          icon={open ? "chevron-up" : "chevron-down"}
          accessibilityLabel={`${open ? ui.collapseLabel : ui.expandLabel} ${heading}`}
          onClick={onToggle}
        >
          {open ? ui.hideLabel : ui.showLabel}
        </s-button>
      </s-stack>
      {open ? (
        <s-stack id={id} gap="small">
          {children}
        </s-stack>
      ) : null}
    </s-stack>
  );
}

function messageKeysForBehavior(
  behavior: AfterRegistrationBehavior,
): ApprovalCustomerMessageKey[] {
  if (behavior === "success") {
    return [
      "success_message",
      "registration_pending_heading",
      "registration_pending_message",
      "pending_submitted_account_message",
      "processing",
      "approved_account_heading",
      "approved_account_message",
      "notice_message",
      "email_registration_rejected",
      "email_approval_removed_contact_support",
    ];
  }
  if (behavior === "redirect") {
    return [
      "registration_pending_heading",
      "registration_pending_message",
      "pending_submitted_account_message",
      "processing",
      "approved_account_heading",
      "approved_account_message",
      "notice_message",
      "email_registration_rejected",
      "email_approval_removed_contact_support",
      "success_message",
    ];
  }
  return [
    "registration_pending_heading",
    "registration_pending_message",
    "pending_submitted_account_message",
    "processing",
    "approved_account_heading",
    "approved_account_message",
    "notice_message",
    "email_registration_rejected",
    "email_approval_removed_contact_support",
    "success_message",
  ];
}

export function ApprovalSettingsPanel({
  settings,
  setSettings,
  planManualApprovalLocked,
  emailOnApprove,
  translations,
  defaultLanguage,
  defaultTranslationsEn,
  onUpdateTranslation,
  onResetCustomerMessages,
  storeDomain,
  allowedRedirectHosts,
  adminUiLanguage,
  ruleSourceFields,
}: {
  settings: CustomerApprovalSettings;
  setSettings: Dispatch<SetStateAction<CustomerApprovalSettings>>;
  planManualApprovalLocked: boolean;
  emailOnApprove: boolean;
  translations: Record<string, Record<string, string>>;
  defaultLanguage: string;
  defaultTranslationsEn: Record<string, string>;
  onUpdateTranslation: (lang: string, key: string, value: string) => void;
  onResetCustomerMessages: () => void;
  storeDomain: string;
  allowedRedirectHosts: string[];
  /** Admin Settings chrome language (independent of storefront customer locale). */
  adminUiLanguage?: string;
  /** Primary form fields for custom-field rule sources (shop-scoped rules). */
  ruleSourceFields?: ApprovalRuleEditorField[];
}) {
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [searchParams] = useSearchParams();

  const ui = useMemo(
    () => getSettingsApprovalUiStrings(adminUiLanguage || "en"),
    [adminUiLanguage],
  );

  const behavior = resolveAfterRegistrationBehavior(settings);
  const lang = defaultLanguage || "en";
  const langPack = translations[lang] || {};

  const redirectInvalid = useMemo(() => {
    if (behavior !== "redirect") return false;
    const url = (settings.redirectUrl || "").trim();
    if (!url) return true;
    return !isAllowedSameStoreRegistrationRedirect(url, allowedRedirectHosts);
  }, [allowedRedirectHosts, behavior, settings.redirectUrl]);

  const emailDeliveryNote = emailOnApprove ? null : ui.emailOffWarning;

  const setBehavior = (next: AfterRegistrationBehavior) => {
    // Keep redirectUrl / successMessage / pending fields when switching options.
    setSettings((prev) => ({
      ...prev,
      ...applyAfterRegistrationBehavior(next),
    }));
  };

  const readMessage = (key: ApprovalCustomerMessageKey): string => {
    const fromPack = langPack[key];
    if (typeof fromPack === "string") return fromPack;
    return defaultTranslationsEn[key] || "";
  };

  const metaByKey = useMemo(() => {
    const map = new Map(
      getApprovalCustomerMessageMeta(adminUiLanguage || "en").map((row) => [row.key, row]),
    );
    return map;
  }, [adminUiLanguage]);

  const orderedMessageKeys = messageKeysForBehavior(behavior);

  const pendingPreviewTitle =
    (settings.pendingRegistrationScreenTitle || "").trim() ||
    readMessage("registration_pending_heading");
  const pendingPreviewBody =
    (settings.pendingRegistrationScreenMessage || "").trim() ||
    readMessage("registration_pending_message");
  const successPreviewBody = stripToPreviewText(
    sanitizeMerchantHtml(settings.successMessage || readMessage("success_message")),
  );

  return (
    <s-stack gap="base">
      <SettingsSectionCard heading={ui.registrationApprovalHeading}>
        <s-stack gap="base">
          {planManualApprovalLocked ? (
            <s-banner tone="info">
              <s-paragraph>{ui.planManualLockedBody}</s-paragraph>
            </s-banner>
          ) : null}

          <s-grid
            gridTemplateColumns="@container (inline-size > 480px) 1fr 1fr, 1fr"
            gap="base"
          >
            <s-select
              label={ui.approvalMethodLabel}
              name="approval-method"
              value={settings.approvalMode === "conditional" ? "conditional" : settings.approvalMode === "auto" ? "auto" : "manual"}
              disabled={planManualApprovalLocked}
              details={ui.approvalMethodHelp}
              onChange={(e) => {
                const raw = e.currentTarget.value;
                const next =
                  raw === "auto" ? "auto" : raw === "conditional" ? "conditional" : "manual";
                setSettings((prev) => {
                  const rules =
                    sanitizeAutomaticApprovalRules(prev.automaticApprovalRules) ??
                    emptyAutomaticApprovalRules();
                  return {
                    ...prev,
                    approvalMode: next,
                    automaticApprovalRules:
                      next === "conditional"
                        ? {
                            ...rules,
                            enabled: true,
                            rules:
                              rules.rules.length > 0
                                ? rules.rules
                                : [
                                    {
                                      sourceKey: "builtin:country",
                                      sourceKind: "country" as const,
                                      operator: "equals" as const,
                                      value: "",
                                    },
                                  ],
                          }
                        : { ...rules, enabled: false },
                  };
                });
              }}
            >
              <s-option value="manual">{ui.manualApprovalOption}</s-option>
              <s-option value="auto">{ui.automaticApprovalOption}</s-option>
              <s-option value="conditional">{ui.conditionalApprovalOption}</s-option>
            </s-select>

            <s-select
              label={ui.afterRegistrationLabel}
              name="after-registration"
              value={behavior}
              details={ui.afterRegistrationHelp}
              onChange={(e) => {
                const next = (e.currentTarget.value as AfterRegistrationBehavior) || "status";
                setBehavior(next);
              }}
            >
              <s-option value="status">{ui.afterStatusOption}</s-option>
              <s-option value="success">{ui.afterSuccessOption}</s-option>
              <s-option value="redirect">{ui.afterRedirectOption}</s-option>
            </s-select>
          </s-grid>

          {behavior === "redirect" ? (
            <s-stack gap="small">
              <s-text-field
                label={ui.redirectUrlLabel}
                value={settings.redirectUrl}
                placeholder="/pages/thank-you"
                error={redirectInvalid ? ui.redirectUrlError : undefined}
                details={`${ui.redirectUrlHelp}${storeDomain ? ` (${storeDomain})` : ""}`}
                onInput={(e) => {
                  const redirectUrl = e.currentTarget.value;
                  setSettings((prev) => ({ ...prev, redirectUrl }));
                }}
              />
              {(settings.redirectUrl || "").trim() &&
              isUnsafeRegistrationRedirectUrl(settings.redirectUrl) ? (
                <s-banner tone="critical">
                  <s-paragraph>{ui.redirectUnsafeBanner}</s-paragraph>
                </s-banner>
              ) : null}
            </s-stack>
          ) : null}

          {settings.approvalMode === "conditional" && !planManualApprovalLocked ? (
            <s-stack gap="base">
              <s-heading>{ui.conditionalHeading}</s-heading>
              <AutomaticApprovalRulesEditor
                value={settings.automaticApprovalRules}
                availableFields={ruleSourceFields}
                ui={{
                  conditionalHeading: ui.conditionalHeading,
                  conditionalHelp: ui.conditionalHelp,
                  matchAllOption: ui.matchAllOption,
                  matchAnyOption: ui.matchAnyOption,
                  matchLabel: ui.matchLabel,
                  addConditionLabel: ui.addConditionLabel,
                  removeConditionLabel: ui.removeConditionLabel,
                  sourceLabel: ui.sourceLabel,
                  operatorLabel: ui.operatorLabel,
                  valueLabel: ui.valueLabel,
                  valueHelp: ui.valueHelp,
                  onMatchLabel: ui.onMatchLabel,
                  onMatchApprove: ui.onMatchApprove,
                  onNoMatchLabel: ui.onNoMatchLabel,
                  onNoMatchPending: ui.onNoMatchPending,
                  sourceCountry: ui.sourceCountry,
                  sourceEmailDomain: ui.sourceEmailDomain,
                  sourceCompany: ui.sourceCompany,
                  sourceTaxId: ui.sourceTaxId,
                  sourceCustomField: ui.sourceCustomField,
                  emptyRulesWarning: ui.emptyRulesWarning,
                  verificationDisclaimer: ui.verificationDisclaimer,
                  noCustomFields: ui.noCustomFields,
                }}
                onChange={(next) => {
                  setSettings((prev) => ({
                    ...prev,
                    automaticApprovalRules: next,
                  }));
                }}
              />
            </s-stack>
          ) : null}
        </s-stack>
      </SettingsSectionCard>

      <SettingsSectionCard heading={ui.customizationHeading}>
        <s-stack gap="base">
          <ExpandableRow
            id="approval-customer-messages"
            heading={ui.customerMessagesHeading}
            open={messagesOpen}
            onToggle={() => setMessagesOpen((v) => !v)}
            ui={ui}
          >
            <s-stack gap="base">
              {emailDeliveryNote ? (
                <s-banner tone="warning">
                  <s-paragraph>{emailDeliveryNote}</s-paragraph>
                </s-banner>
              ) : null}

              {behavior === "status" ? (
                <s-stack gap="small">
                  <s-text-area
                    label={ui.pendingTitleLabel}
                    value={settings.pendingRegistrationScreenTitle}
                    rows={2}
                    details={ui.pendingTitleHelp}
                    onInput={(e) => {
                      const pendingRegistrationScreenTitle = e.currentTarget.value;
                      setSettings((prev) => ({ ...prev, pendingRegistrationScreenTitle }));
                    }}
                  />
                  <s-text-area
                    label={ui.pendingMessageLabel}
                    value={settings.pendingRegistrationScreenMessage}
                    rows={3}
                    details={ui.pendingMessageHelp}
                    onInput={(e) => {
                      const pendingRegistrationScreenMessage = e.currentTarget.value;
                      setSettings((prev) => ({ ...prev, pendingRegistrationScreenMessage }));
                    }}
                  />
                  <StorefrontPreviewCard
                    tone="pending"
                    title={pendingPreviewTitle}
                    body={pendingPreviewBody}
                    ui={ui}
                  />
                </s-stack>
              ) : null}

              {behavior === "success" ? (
                <s-stack gap="small">
                  <s-text-area
                    label={ui.successMessageLabel}
                    value={settings.successMessage}
                    rows={3}
                    details={ui.successMessageHelp}
                    onInput={(e) => {
                      const successMessage = e.currentTarget.value;
                      setSettings((prev) => ({ ...prev, successMessage }));
                      onUpdateTranslation(lang, "success_message", stripToPreviewText(successMessage));
                    }}
                  />
                  <StorefrontPreviewCard
                    tone="success"
                    title={ui.previewSuccessTitle}
                    body={successPreviewBody}
                    ui={ui}
                  />
                </s-stack>
              ) : null}

              {behavior === "redirect" ? (
                <s-paragraph color="subdued">{ui.redirectActiveHelp}</s-paragraph>
              ) : null}

              <s-divider />

              {orderedMessageKeys.map((key) => {
                const row = metaByKey.get(key);
                if (!row) return null;
                return (
                  <s-text-area
                    key={row.key}
                    label={row.label}
                    value={readMessage(row.key)}
                    rows={row.isTitle ? 2 : 3}
                    details={row.help}
                    onInput={(e) => onUpdateTranslation(lang, row.key, e.currentTarget.value)}
                  />
                );
              })}

              <s-stack direction="inline" gap="small" alignItems="center">
                <s-button type="button" variant="secondary" onClick={onResetCustomerMessages}>
                  {ui.resetDefaultsLabel}
                </s-button>
                <s-link href={mergeEmbedParamsForAppHref("/app/settings?section=language", searchParams)}>
                  {ui.languageSettingsLink}
                </s-link>
              </s-stack>
            </s-stack>
          </ExpandableRow>

          <s-divider />

          <ExpandableRow
            id="approval-advanced"
            heading={ui.advancedHeading}
            open={advancedOpen}
            onToggle={() => setAdvancedOpen((v) => !v)}
            ui={ui}
          >
            <s-stack gap="small">
              <s-text-field
                label={ui.approvedTagLabel}
                value={settings.approvedTag}
                disabled={planManualApprovalLocked}
                placeholder="status:approved"
                details={
                  planManualApprovalLocked ? ui.approvedTagLockedHelp : ui.approvedTagHelp
                }
                onInput={(e) => {
                  const approvedTag = e.currentTarget.value;
                  setSettings((prev) => ({ ...prev, approvedTag }));
                }}
              />
            </s-stack>
          </ExpandableRow>
        </s-stack>
      </SettingsSectionCard>
    </s-stack>
  );
}
