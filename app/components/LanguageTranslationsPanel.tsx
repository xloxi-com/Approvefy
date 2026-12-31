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
  isTranslationOutdated,
} from "../lib/translation-admin";
import { resolveLanguagePack } from "../lib/translation-resolver";
import { applyDiscoveredSourcePresentation } from "../lib/field-presentation";
import { formScopedCatalogIdentity, readPackValue } from "../lib/translation-keys";
import { normalizeLangCode } from "../lib/languages";
import { getTranslationPanelUiStrings } from "../lib/translation-panel-i18n";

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
  onMarkReviewed,
  onOpenReset,
  onSaveTranslations,
  isSavingTranslations,
  showAutoTranslateButton,
  identityIssues = [],
  onRepairIdentities,
  isRepairingIdentities = false,
  identityRepairNotice = null,
  adminLanguage = "en",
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
  onMarkReviewed?: () => void;
  onOpenReset: () => void;
  onSaveTranslations: () => void;
  isSavingTranslations: boolean;
  showAutoTranslateButton: boolean;
  identityIssues?: CustomFieldIdentityIssue[];
  onRepairIdentities?: () => void;
  isRepairingIdentities?: boolean;
  identityRepairNotice?: string | null;
  adminLanguage?: string;
}) {
  const ui = getTranslationPanelUiStrings(adminLanguage);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    form_fields: true,
    form_chrome: false,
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

  const sourceByKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const e of entries) map[e.key] = e.sourceText;
    return map;
  }, [entries]);

  const inheritedPack = useMemo(
    () =>
      applyDiscoveredSourcePresentation(
        resolveLanguagePack({
          formTranslations: translations,
          lang: targetLang,
          sourceLang,
          catalogEn: defaultTranslationsEn,
          catalogByLang: defaultTranslationsByLang,
          formId: selectedFormId,
        }),
        sourceByKey,
        {
          lang: targetLang,
          sourceLang,
          formId: selectedFormId,
          merchantPacks: translations,
          catalogEn: defaultTranslationsEn,
          catalogByLang: defaultTranslationsByLang,
        },
      ),
    [
      translations,
      targetLang,
      sourceLang,
      defaultTranslationsEn,
      defaultTranslationsByLang,
      selectedFormId,
      sourceByKey,
    ],
  );

  const outdatedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (
        isTranslationOutdated({
          key: e.key,
          lang: targetLang,
          sourceText: e.sourceText,
          formTranslations: translations,
        })
      ) {
        set.add(e.key);
      }
    }
    return set;
  }, [entries, targetLang, translations]);

  const entryByKey = useMemo(() => {
    const m = new Map<string, DiscoveredTranslationEntry>();
    for (const e of entries) m.set(e.key, e);
    return m;
  }, [entries]);

  const statusByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof classifyTranslationKey>>();
    for (const e of entries) {
      const identity = formScopedCatalogIdentity(e.key);
      map.set(
        e.key,
        classifyTranslationKey({
          key: e.key,
          lang: targetLang,
          sourceLang,
          merchantPack,
          inheritedValue:
            inheritedPack[e.key] ||
            (identity ? inheritedPack[identity] || "" : "") ||
            "",
          sourceText: e.sourceText,
          outdated: outdatedKeys.has(e.key),
          catalogEn: defaultTranslationsEn,
          catalogByLang: defaultTranslationsByLang,
        }),
      );
    }
    return map;
  }, [entries, targetLang, sourceLang, merchantPack, inheritedPack, outdatedKeys, defaultTranslationsEn, defaultTranslationsByLang]);

  const filteredEntries = useMemo(() => {
    const raw = translationSearch.trim().toLowerCase();
    return entries.filter((e) => {
      const status = statusByKey.get(e.key);
      if (progressFilter === "missing" && status !== "missing" && status !== "inherited") return false;
      if (progressFilter === "needs_review" && status !== "needs_review") return false;
      if (!raw) return true;
      const translated = readPackValue(merchantPack, e.key).toLowerCase();
      return (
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
        catalogEn: defaultTranslationsEn,
        catalogByLang: defaultTranslationsByLang,
      }),
    [entries, targetLang, sourceLang, merchantPack, inheritedPack, sourceByKey, outdatedKeys, defaultTranslationsEn, defaultTranslationsByLang],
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

  const selectedLangName = enabledLangs.find((l) => l.code === targetLang)?.name || targetLang;
  const defaultLangName =
    enabledLangs.find((l) => l.code === (normalizeLangCode(defaultLanguage) || "en"))?.name ||
    defaultLanguage;
  const sourceLangName =
    enabledLangs.find((l) => l.code === sourceLang)?.name || sourceLang;

  const statusLabel = (status: ReturnType<typeof classifyTranslationKey>) =>
    status === "translated"
      ? ui.translated
      : status === "needs_review"
        ? ui.needsReview
        : status === "inherited"
          ? ui.inherited
          : status === "intentionally_empty"
            ? ui.empty
            : ui.missing;

  const statusTone = (status: ReturnType<typeof classifyTranslationKey>) =>
    status === "translated"
      ? "success"
      : status === "needs_review"
        ? "warning"
        : status === "inherited"
          ? "info"
          : "info";

  const renderField = (key: string, code: string): ReactNode => {
    const meta = entryByKey.get(key);
    const sourceText = meta?.sourceText || defaultTranslationsEn[key] || "";
    const label = meta?.label || sourceText;
    const merchantValue = readPackValue(merchantPack, key);
    const identity = formScopedCatalogIdentity(key);
    const inherited = inheritedTranslationValue({
      key: identity || key,
      lang: code,
      sourceLang,
      formTranslations: translations,
      catalogEn: defaultTranslationsEn,
      catalogByLang: defaultTranslationsByLang,
      sourceText,
      formId: selectedFormId,
    });
    const status = statusByKey.get(key) || "missing";
    return (
      <s-stack key={key} gap="small-200">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text type="strong">{label}</s-text>
          <s-badge tone={statusTone(status)}>{statusLabel(status)}</s-badge>
        </s-stack>
        <s-text color="subdued">
          {ui.sourcePrefix}: {sourceText}
        </s-text>
        <s-text-field
          label={label}
          labelAccessibilityVisibility="exclusive"
          value={merchantValue}
          placeholder={code !== sourceLang ? inherited || sourceText : sourceText}
          onInput={(e) => onUpdateTranslation(code, key, e.currentTarget.value)}
        />
      </s-stack>
    );
  };

  return (
    <s-stack gap="base">
      <s-heading>{ui.heading}</s-heading>
      <s-paragraph color="subdued">{ui.help}</s-paragraph>
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-badge tone="info">
          {ui.sourceLanguage}: {sourceLangName}
        </s-badge>
        <s-badge>
          {ui.defaultLanguage}: {defaultLangName}
        </s-badge>
      </s-stack>

      {forms.length > 1 ? (
        <s-select
          label={ui.form}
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

      <s-select
        label={ui.language}
        value={selectedLangTab}
        onChange={(e) => onSelectLang(e.currentTarget.value)}
      >
        {enabledLangs.map((lang) => (
          <s-option key={lang.code} value={lang.code}>
            {lang.name}
            {lang.code === (normalizeLangCode(defaultLanguage) || "en") ? " · default" : ""}
          </s-option>
        ))}
      </s-select>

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
          <s-paragraph>{autoTranslateNotice || ui.translating}</s-paragraph>
        </s-banner>
      ) : null}

      <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="small">
        <s-text color="subdued">
          {ui.progress
            .replace("{translated}", String(completion.translated))
            .replace("{missing}", String(completion.missing))
            .replace("{needsReview}", String(completion.needsReview))
            .replace("{inherited}", String(completion.inherited))}
        </s-text>
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-button
            variant="secondary"
            onClick={onOpenReset}
            loading={isResettingLanguage}
            disabled={isResettingLanguage || isAutoTranslating || planLanguageLocked}
          >
            {ui.resetLanguage}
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
              {isAutoTranslating ? ui.translating : ui.autoTranslateMissing}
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
              {ui.reviewOutdated}
            </s-button>
          ) : null}
          {onMarkReviewed ? (
            <s-button
              variant="secondary"
              onClick={onMarkReviewed}
              disabled={completion.needsReview === 0}
            >
              {ui.markReviewed}
            </s-button>
          ) : null}
        </s-stack>
      </s-stack>

      <s-stack direction="inline" gap="small-200">
        <s-button
          variant={progressFilter === "all" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("all")}
        >
          {ui.all}
        </s-button>
        <s-button
          variant={progressFilter === "missing" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("missing")}
        >
          {ui.missing}
        </s-button>
        <s-button
          variant={progressFilter === "needs_review" ? "primary" : "secondary"}
          onClick={() => setProgressFilter("needs_review")}
        >
          {ui.needsReview}
        </s-button>
      </s-stack>

      <s-search-field
        label={ui.search}
        labelAccessibilityVisibility="exclusive"
        value={translationSearch}
        placeholder={ui.search}
        onInput={(e) => onSearchChange(e.currentTarget.value)}
      />

      {visibleSections.length === 0 ? (
        <s-banner tone="info">
          <s-paragraph>{entries.length === 0 ? ui.emptyForm : ui.emptyFilter}</s-paragraph>
        </s-banner>
      ) : (
        visibleSections.map((section) => (
          <SettingsCollapsibleSection
            key={section.id}
            id={`lang-section-${section.id}`}
            heading={section.heading}
            subheading={`${section.entryKeys.length}`}
            open={openSections[section.id] === true}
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
          {ui.saveTranslations}
        </s-button>
      </s-stack>
    </s-stack>
  );
}
