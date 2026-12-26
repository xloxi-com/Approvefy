import { useMemo, useState, type ReactNode } from "react";
import { SettingsCollapsibleSection } from "./SettingsCollapsibleSection";
import type {
  DiscoveredTranslationEntry,
  TranslationFormSummary,
  TranslationSectionId,
} from "../lib/translation-content-discovery.server";
import type { CustomFieldIdentityIssue } from "../lib/custom-field-translations";

type LangOption = { code: string; name: string };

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

  const entryByKey = useMemo(() => {
    const m = new Map<string, DiscoveredTranslationEntry>();
    for (const e of entries) m.set(e.key, e);
    return m;
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const raw = translationSearch.trim().toLowerCase();
    if (!raw) return entries;
    return entries.filter((e) => {
      const translated = String((translations[selectedLangTab] || {})[e.key] ?? "").toLowerCase();
      return (
        e.key.toLowerCase().includes(raw) ||
        e.label.toLowerCase().includes(raw) ||
        e.sourceText.toLowerCase().includes(raw) ||
        translated.includes(raw)
      );
    });
  }, [entries, translationSearch, translations, selectedLangTab]);

  const filteredKeys = useMemo(() => new Set(filteredEntries.map((e) => e.key)), [filteredEntries]);

  const completion = useMemo(() => {
    const pack = translations[selectedLangTab] || {};
    let filled = 0;
    for (const e of entries) {
      const v = String(pack[e.key] ?? "").trim();
      if (v) filled += 1;
    }
    return { filled, total: entries.length };
  }, [entries, translations, selectedLangTab]);

  const visibleSections = sections
    .map((s) => ({
      ...s,
      entryKeys: s.entryKeys.filter((k) => filteredKeys.has(k)),
    }))
    .filter((s) => s.entryKeys.length > 0);

  const toggle = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderField = (key: string, code: string): ReactNode => {
    const meta = entryByKey.get(key);
    const englishText = meta?.sourceText || defaultTranslationsEn[key] || key;
    const label = meta?.label || englishText;
    const value =
      (translations[code] || {})[key] ??
      defaultTranslationsByLang[code]?.[key] ??
      defaultTranslationsEn[key] ??
      "";
    return (
      <s-stack key={key} gap="small-200">
        <s-text-field
          label={label}
          details={
            meta?.outdated
              ? "Source label changed — translation may be outdated"
              : code !== "en"
                ? `Key: ${key}`
                : undefined
          }
          value={value}
          placeholder={code !== "en" ? englishText : undefined}
          onInput={(e) => onUpdateTranslation(code, key, e.currentTarget.value)}
        />
      </s-stack>
    );
  };

  return (
    <s-stack gap="base">
      <s-heading>Form Translations</s-heading>
      <s-paragraph color="subdued">
        Only fields from your saved Form Builder configuration appear here. Auto-translate fills
        missing or outdated values for review — save when ready.
      </s-paragraph>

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
            </s-button>
          ))}
        </s-stack>
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-text color="subdued">
            {completion.filled}/{completion.total} translated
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
              {isAutoTranslating ? "Translating…" : "Auto-translate"}
            </s-button>
          ) : null}
        </s-stack>
      </s-stack>

      <s-search-field
        label="Search translations"
        labelAccessibilityVisibility="exclusive"
        value={translationSearch}
        placeholder="Search by label or key…"
        onInput={(e) => onSearchChange(e.currentTarget.value)}
      />

      {visibleSections.length === 0 ? (
        <s-banner tone="info">
          <s-paragraph>
            No translation fields match this form and search. Add fields in Form Builder and save.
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
