import { useMemo, useState, type ReactNode } from "react";
import { SettingsCollapsibleSection } from "./SettingsCollapsibleSection";
import type {
  DiscoveredTranslationEntry,
  TranslationFormSummary,
  TranslationSectionId,
} from "../lib/translation-content-discovery.server";
import type { CustomFieldIdentityIssue } from "../lib/custom-field-translations";
import {
  calculateTranslationProgress,
  classifyTranslationKey,
  inheritedTranslationValue,
} from "../lib/translation-admin";
import { resolveLanguagePack } from "../lib/translation-resolver";
import { readPackValue } from "../lib/translation-keys";
import { normalizeLangCode } from "../lib/languages";

type LangOption = { code: string; name: string };
type ProgressFilter = "all" | "missing" | "needs_review";

export function LanguageTranslationsPanel({
  forms,
  selectedFormId,
  onSelectForm,
  entries,
  sections,
  selectedLangTab,
  onSelectLang,
  enabledLangs,
  translations,
  sourceLanguage,
  defaultLanguage,
  defaultTranslationsEn,
  defaultTranslationsByLang,
  onUpdateTranslation,
  translationSearch,
  onSearchChange,
  translationProviderConfigured,
  translationProviderMessage,
  autoTranslateError,
  onDismissAutoTranslateError,
  autoTranslateNotice,
  isAutoTranslating,
  isResettingLanguage,
  planLanguageLocked,
  onAutoTranslate,
  onReviewOutdated,
  onOpenReset,
  onSaveTranslations,
  isSavingTranslations,
  showAutoTranslateButton,
  identityIssues = [],
  onRepairIdentities,
  isRepairingIdentities = false,
  identityRepairNotice = null,
}: {
  forms: TranslationFormSummary[];
  selectedFormId: string | null;
  onSelectForm: (formId: string) => void;
  entries: DiscoveredTranslationEntry[];
  sections: Array<{ id: TranslationSectionId; heading: string; entryKeys: string[] }>;
  selectedLangTab: string;
  onSelectLang: (code: string) => void;
  enabledLangs: LangOption[];
  translations: Record<string, Record<string, string>>;
  sourceLanguage: string;
  defaultLanguage: string;
  defaultTranslationsEn: Record<string, string>;
  defaultTranslationsByLang: Record<string, Record<string, string>>;
  onUpdateTranslation: (lang: string, key: string, value: string) => void;
  translationSearch: string;
  onSearchChange: (q: string) => void;
  translationProviderConfigured: boolean;
  translationProviderMessage: string;
  autoTranslateError: string | null;
  onDismissAutoTranslateError: () => void;
  autoTranslateNotice: string | null;
  isAutoTranslating: boolean;
  isResettingLanguage: boolean;
  planLanguageLocked: boolean;
  onAutoTranslate: () => void;
  onReviewOutdated?: () => void;
  onOpenReset: () => void;
  onSaveTranslations: () => void;
  isSavingTranslations: boolean;
  showAutoTranslateButton: boolean;
  identityIssues?: CustomFieldIdentityIssue[];
  onRepairIdentities?: () => void;
  isRepairingIdentities?: boolean;
  identityRepairNotice?: string | null;
}) {
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    form_fields: true,
    form_chrome: true,
    validation: false,
    approval: false,
    auth: false,
    checkout_popup: false,
    price_visibility: false,
  });
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>("all");

  const sourceLang = normalizeLangCode(sourceLanguage) || "en";
  const targetLang = normalizeLangCode(selectedLangTab) || "en";
  const merchantPack = translations[targetLang] || {};

  const inheritedPack = useMemo(
    () =>
      resolveLanguagePack({
        formTranslations: translations,
        lang: targetLang,
        sourceLang,
        catalogEn: defaultTranslationsEn,
        catalogByLang: defaultTranslationsByLang,
      }),
    [translations, targetLang, sourceLang, defaultTranslationsEn, defaultTranslationsByLang],
  );

  const sourceByKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const e of entries) map[e.key] = e.sourceText;
    return map;
  }, [entries]);

  const outdatedKeys = useMemo(
    () => new Set(entries.filter((e) => e.outdated).map((e) => e.key)),
    [entries],
  );

  const entryByKey = useMemo(() => {
    const m = new Map<string, DiscoveredTranslationEntry>();
    for (const e of entries) m.set(e.key, e);
    return m;
  }, [entries]);

  const statusByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof classifyTranslationKey>>();
    for (const e of entries) {
      map.set(
        e.key,
        classifyTranslationKey({
          key: e.key,
          lang: targetLang,
          sourceLang,
          merchantPack,
          inheritedValue: inheritedPack[e.key] || "",
          sourceText: e.sourceText,
          outdated: e.outdated,
        }),
      );
    }
    return map;
  }, [entries, targetLang, sourceLang, merchantPack, inheritedPack]);

  const filteredEntries = useMemo(() => {
    const raw = translationSearch.trim().toLowerCase();
    return entries.filter((e) => {
      const status = statusByKey.get(e.key);
      if (progressFilter === "missing" && status !== "missing" && status !== "inherited") return false;
      if (progressFilter === "needs_review" && status !== "needs_review") return false;
      if (!raw) return true;
      const translated = readPackValue(merchantPack, e.key).toLowerCase();
      return (
        e.key.toLowerCase().includes(raw) ||
        e.label.toLowerCase().includes(raw) ||
        e.sourceText.toLowerCase().includes(raw) ||
        translated.includes(raw)
      );
    });
  }, [entries, translationSearch, merchantPack, progressFilter, statusByKey]);

  const filteredKeys = useMemo(() => new Set(filteredEntries.map((e) => e.key)), [filteredEntries]);

  const completion = useMemo(
    () =>
      calculateTranslationProgress({
        keys: entries.map((e) => e.key),
        lang: targetLang,
        sourceLang,
        merchantPack,
        inheritedPack,
        sourceByKey,
        outdatedKeys,
      }),
    [entries, targetLang, sourceLang, merchantPack, inheritedPack, sourceByKey, outdatedKeys],
  );

  const visibleSections = sections
    .map((s) => ({
      ...s,
      entryKeys: s.entryKeys.filter((k) => filteredKeys.has(k)),
    }))
    .filter((s) => s.entryKeys.length > 0);

  const toggle = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const selectedLangName =
    enabledLangs.find((l) => l.code === targetLang)?.name || targetLang;
  const defaultLangName =
    enabledLangs.find((l) => l.code === (normalizeLangCode(defaultLanguage) || "en"))?.name ||
    defaultLanguage;

  const renderField = (key: string, code: string): ReactNode => {
    const meta = entryByKey.get(key);
    const sourceText = meta?.sourceText || defaultTranslationsEn[key] || key;
    const label = meta?.label || sourceText;
    const merchantValue = readPackValue(merchantPack, key);
    const inherited = inheritedTranslationValue({
      key,
      lang: code,
      sourceLang,
      formTranslations: translations,
      catalogEn: defaultTranslationsEn,
      catalogByLang: defaultTranslationsByLang,
      sourceText,
    });
    const status = statusByKey.get(key) || "missing";
    const statusLabel =
      status === "translated"
        ? "Translated"
        : status === "needs_review"
          ? "Needs review"
          : status === "inherited"
            ? "Inherited fallback"
            : status === "intentionally_empty"
              ? "Empty"
              : "Missing";
    return (
      <s-stack key={key} gap="small-200">
        <s-text color="subdued">Source: {sourceText}</s-text>
        <s-text-field
          label={label}
          details={`${statusLabel} · Key: ${key}`}
          value={merchantValue}
          placeholder={code !== sourceLang ? inherited || sourceText : sourceText}
          onInput={(e) => onUpdateTranslation(code, key, e.currentTarget.value)}
        />
      </s-stack>
    );
  };

  return (
    <s-stack gap="base">
      <s-heading>Form Translations</s-heading>
      <s-paragraph color="subdued">
        Source language is {defaultLangName}. Only fields from the saved Form Builder configuration
        appear here. Auto-translate fills missing values for review. Use Review outdated after a
        source label change. Save when ready.
      </s-paragraph>
      <s-badge tone="info">Default language: {defaultLangName}</s-badge>

      {forms.length > 1 ? (
        <s-select
          label="Form"
          value={selectedFormId || forms[0]?.id || ""}
          onChange={(e) => onSelectForm(e.currentTarget.value)}
        >
          {forms.map((f) => (
            <s-option key={f.id} value={f.id}>
              {f.name}
              {f.isDefault ? " (default)" : ""}
              {f.enabled === false ? " — disabled" : ""}
            </s-option>
          ))}
        </s-select>
      ) : null}

      {identityIssues.length > 0 ? (
        <s-banner tone="warning" heading="Field identities need repair">
          <s-paragraph>
            {identityIssues.length} custom field
            {identityIssues.length === 1 ? "" : "s"} or option
            {identityIssues.length === 1 ? "" : "s"}{" "}
            {identityIssues.length === 1 ? "is" : "are"} missing a unique translation identity and
            stay hidden here until repaired. Existing translations are kept on their original keys —
            nothing is copied into unrelated fields.
          </s-paragraph>
          {onRepairIdentities ? (
            <s-button
              variant="primary"
              onClick={onRepairIdentities}
              loading={isRepairingIdentities}
              disabled={isRepairingIdentities || !selectedFormId}
            >
              Repair field identities
            </s-button>
          ) : null}
        </s-banner>
      ) : null}
      {identityRepairNotice ? (
        <s-banner tone="success">
          <s-paragraph>{identityRepairNotice}</s-paragraph>
        </s-banner>
      ) : null}
      {!translationProviderConfigured ? (
        <s-banner tone="warning" heading="Auto-translate unavailable">
          <s-paragraph>{translationProviderMessage}</s-paragraph>
        </s-banner>
      ) : null}
      {autoTranslateError ? (
        <s-banner tone="critical" dismissible onDismiss={onDismissAutoTranslateError}>
          <s-paragraph>{autoTranslateError}</s-paragraph>
        </s-banner>
      ) : null}
      {isAutoTranslating ||
      (autoTranslateNotice && autoTranslateNotice.includes("Translating")) ? (
        <s-banner tone="info">
          <s-paragraph>{autoTranslateNotice || "Translating missing fields…"}</s-paragraph>
        </s-banner>
      ) : null}

      <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="small">
        <s-stack direction="inline" gap="small-200">
          {enabledLangs.map((lang) => (
            <s-button
              key={lang.code}
              variant={selectedLangTab === lang.code ? "primary" : "secondary"}
              onClick={() => onSelectLang(lang.code)}
            >
              {lang.name}
              {lang.code === (normalizeLangCode(defaultLanguage) || "en") ? " · default" : ""}
            </s-button>
          ))}
        </s-stack>
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text color="subdued">
            {completion.translated}/{completion.total} translated · {completion.missing} missing ·{" "}
            {completion.needsReview} need review · {completion.inherited} inherited
          </s-text>
          <s-button
            variant="secondary"
            onClick={onOpenReset}
            loading={isResettingLanguage}
            disabled={isResettingLanguage || isAutoTranslating || planLanguageLocked}
          >
            Reset language
          </s-button>
          {showAutoTranslateButton ? (
            <s-button
              variant="primary"
              onClick={onAutoTranslate}
              loading={isAutoTranslating}
              disabled={
                isAutoTranslating ||
                isResettingLanguage ||
                planLanguageLocked ||
                !translationProviderConfigured
              }
            >
              {isAutoTranslating ? "Translating…" : "Auto-translate missing"}
            </s-button>
          ) : null}
          {showAutoTranslateButton && onReviewOutdated ? (
            <s-button
              variant="secondary"
              onClick={onReviewOutdated}
              disabled={
                isAutoTranslating ||
                isResettingLanguage ||
                planLanguageLocked ||
                !translationProviderConfigured ||
                completion.needsReview === 0
              }
            >
              Review outdated
            </s-button>
          ) : null}
        </s-stack>
      </s-stack>

      <s-stack direction="inline" gap="small-200">
        <s-button
          variant={progressFilter === "all" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("all")}
        >
          All
        </s-button>
        <s-button
          variant={progressFilter === "missing" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("missing")}
        >
          Missing
        </s-button>
        <s-button
          variant={progressFilter === "needs_review" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("needs_review")}
        >
          Needs review
        </s-button>
      </s-stack>

      <s-search-field
        label="Search translations"
        labelAccessibilityVisibility="exclusive"
        value={translationSearch}
        placeholder="Search by source label or key…"
        onInput={(e) => onSearchChange(e.currentTarget.value)}
      />

      {visibleSections.length === 0 ? (
        <s-banner tone="info">
          <s-paragraph>
            {entries.length === 0
              ? "No translation fields match this form. Add fields in Form Builder and save."
              : `No ${selectedLangName} translations match this search or filter.`}
          </s-paragraph>
        </s-banner>
      ) : (
        visibleSections.map((section) => (
          <SettingsCollapsibleSection
            key={section.id}
            id={`lang-section-${section.id}`}
            heading={section.heading}
            subheading={`${section.entryKeys.length} field${section.entryKeys.length === 1 ? "" : "s"}`}
            open={openSections[section.id] !== false}
            onToggle={() => toggle(section.id)}
          >
            <s-stack gap="small">
              {section.entryKeys.map((key) => renderField(key, selectedLangTab))}
            </s-stack>
          </SettingsCollapsibleSection>
        ))
      )}

      <s-stack direction="inline">
        <s-button
          variant="primary"
          onClick={onSaveTranslations}
          loading={isSavingTranslations}
          disabled={isSavingTranslations}
        >
          Save translations
        </s-button>
      </s-stack>
    </s-stack>
  );
}
