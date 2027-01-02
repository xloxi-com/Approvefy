import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useFetcher, useLocation, useNavigate } from "react-router";
import { AppSaveBar, useProgrammaticSaveBar } from "../AppSaveBar";
import { EmailBrandingFields, resetEmailBrandingDraft } from "./EmailBrandingFields";
import { EmailLivePreview } from "./EmailLivePreview";
import type { RichTextEditorHandle } from "../RichTextEditor";
import { useAdminUiLanguage, useAdminUiStrings } from "../../lib/use-admin-ui";
import { getEmailCustomizerUiStrings } from "../../lib/email-customizer-ui-i18n";
import { getEmailManagementUiStrings } from "../../lib/email-management-ui-i18n";
import { htmlToPlainText, isComplexEmailHtml } from "../../lib/email-v2";
import {
  applyEmailBranding,
  readEmailTranslationPacks,
  writeEmailLocalePack,
  type EmailKind,
  type EmailLocalePack,
  type EmailTranslatableField,
  type StoreBrandSnapshot,
} from "../../lib/email-v2";
import type { EmailBranding } from "../../lib/email-v2/branding";
import {
  resolveEffectiveEmailContent,
  resetNotificationContentDraft,
  storageValueForEditorInput,
} from "../../lib/email-v2/effective-content";
import {
  bodyModeKey,
  isFullDocumentEmailHtml,
  resolveEmailBodyMode,
  type EmailBodyMode,
} from "../../lib/email-v2/full-html";
import { EMAIL_VARIABLES, findUnknownVariables } from "../../lib/email-v2/variables";
import type { EmailCopyField } from "../../lib/email-v2/default-copy";
import { readPolarisCheckboxChecked, readPolarisFieldValue } from "../../lib/polaris-field-events";

type EditorTab = "content" | "branding";

function editorTabFromSearch(search: string): EditorTab {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return params.get("tab") === "branding" ? "branding" : "content";
}

const RichTextEditor = lazy(async () => {
  const mod = await import("../RichTextEditor");
  return { default: mod.RichTextEditor };
});

const SAVE_BAR_ID = "email-customizer-save-bar";

type OverlayModalElement = HTMLElement & { showOverlay?: () => void; hideOverlay?: () => void };
type LanguageOption = { code: string; name: string };

type Props = {
  kind: EmailKind;
  initialCas: Record<string, unknown>;
  brand: StoreBrandSnapshot;
  planLocked: boolean;
  smtpConfigured: boolean;
  shopDisplayName: string;
  storeDomain: string;
  savedAt: string | null;
  languages: LanguageOption[];
  defaultLanguage: string;
  deeplConfigured: boolean;
  planLanguageLocked?: boolean;
  classicCustomerAccounts?: boolean;
};

const FIELD_SUFFIX: Record<EmailTranslatableField, string> = {
  subject: "Subject",
  preheader: "Preheader",
  headerTitle: "HeaderTitle",
  bodyHtml: "Body",
  buttonText: "ButtonText",
  footerText: "FooterText",
  copyright: "Copyright",
};

const EDITOR_TO_COPY: Record<"subject" | "headerTitle" | "bodyHtml" | "buttonText" | "buttonUrl" | "footerText", EmailCopyField> = {
  subject: "subject",
  headerTitle: "heading",
  bodyHtml: "message",
  buttonText: "buttonText",
  buttonUrl: "buttonUrl",
  footerText: "footer",
};

function prefixFor(kind: EmailKind): "approveEmail" | "rejectEmail" {
  return kind === "approval" ? "approveEmail" : "rejectEmail";
}

function readStr(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

export function EmailCustomizerWorkspace({
  kind,
  initialCas,
  brand,
  planLocked,
  smtpConfigured,
  shopDisplayName,
  storeDomain,
  savedAt,
  languages,
  defaultLanguage,
  deeplConfigured,
  planLanguageLocked = false,
  classicCustomerAccounts = false,
}: Props) {
  const adminUi = useAdminUiStrings();
  const adminUiLanguage = useAdminUiLanguage();
  const ecUi = useMemo(() => getEmailCustomizerUiStrings(adminUiLanguage), [adminUiLanguage]);
  const copy = useMemo(() => getEmailManagementUiStrings(adminUiLanguage), [adminUiLanguage]);
  const location = useLocation();
  const navigate = useNavigate();
  const fetcher = useFetcher<{
    ok?: boolean;
    error?: string;
    conflict?: boolean;
    updatedAt?: string | null;
    emailSectionRevision?: string | null;
    testSent?: boolean;
    renderOnly?: boolean;
    message?: string;
    emailTranslationDraft?: EmailLocalePack;
    targetLang?: string;
  }>();

  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({ ...initialCas }));
  const [baseline, setBaseline] = useState(() => JSON.stringify(initialCas));
  const [revision, setRevision] = useState(savedAt);
  const [previewWidth, setPreviewWidth] = useState<"desktop" | "mobile">("desktop");
  const [editorTab, setEditorTab] = useState<EditorTab>(() => editorTabFromSearch(location.search));
  const [editLang, setEditLang] = useState(defaultLanguage || "en");
  const [testEmail, setTestEmail] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBrandingOpen, setResetBrandingOpen] = useState(false);
  const [modeConfirmOpen, setModeConfirmOpen] = useState(false);
  const [pendingMode, setPendingMode] = useState<EmailBodyMode | null>(null);
  const [showCustomDestination, setShowCustomDestination] = useState(false);
  const [variablePick, setVariablePick] = useState("");
  const messageEditorRef = useRef<RichTextEditorHandle | null>(null);
  const htmlSourceRef = useRef<HTMLTextAreaElement | null>(null);
  const testModalId = useId();
  const resetModalId = useId();
  const resetBrandingModalId = useId();
  const modeModalId = useId();
  const testModalRef = useRef<OverlayModalElement | null>(null);
  const resetModalRef = useRef<OverlayModalElement | null>(null);
  const resetBrandingModalRef = useRef<OverlayModalElement | null>(null);
  const modeModalRef = useRef<OverlayModalElement | null>(null);
  const p = prefixFor(kind);
  const isBaseLang = editLang === (defaultLanguage || "en");
  const languageChoices = languages.length > 0 ? languages : [{ code: defaultLanguage || "en", name: "English" }];

  const hasUnsaved = JSON.stringify(draft) !== baseline;
  const isSaving = fetcher.state !== "idle" && fetcher.formData?.get("intent") === "save";
  useProgrammaticSaveBar(SAVE_BAR_ID, hasUnsaved, isSaving);

  const bodyMode = useMemo(() => resolveEmailBodyMode(kind, draft), [draft, kind]);
  const isCustomHtml = bodyMode === "customHtml";

  const effective = useMemo(
    () =>
      resolveEffectiveEmailContent(kind, draft, {
        locale: editLang,
        defaultLanguage: defaultLanguage || "en",
        classicActivation: classicCustomerAccounts && kind === "approval",
      }),
    [classicCustomerAccounts, draft, defaultLanguage, editLang, kind],
  );

  useEffect(() => {
    if (effective.hasCustomButtonUrl) setShowCustomDestination(true);
  }, [effective.hasCustomButtonUrl]);

  useEffect(() => {
    if (fetcher.data?.ok && fetcher.formData?.get("intent") === "save") {
      setBaseline(JSON.stringify(draft));
      if (fetcher.data.emailSectionRevision) setRevision(fetcher.data.emailSectionRevision);
      else if (fetcher.data.updatedAt) setRevision(fetcher.data.updatedAt);
    }
  }, [draft, fetcher.data, fetcher.formData]);

  useEffect(() => {
    const pack = fetcher.data?.emailTranslationDraft;
    const lang = fetcher.data?.targetLang;
    if (pack && lang && fetcher.formData?.get("intent") === "auto-translate-email") {
      setDraft((prev) => writeEmailLocalePack(prev, kind, lang, pack));
      setEditLang(lang);
    }
  }, [fetcher.data, fetcher.formData, kind]);

  useEffect(() => {
    if (testOpen) testModalRef.current?.showOverlay?.();
    else testModalRef.current?.hideOverlay?.();
  }, [testOpen]);

  useEffect(() => {
    if (resetOpen) resetModalRef.current?.showOverlay?.();
    else resetModalRef.current?.hideOverlay?.();
  }, [resetOpen]);

  useEffect(() => {
    if (resetBrandingOpen) resetBrandingModalRef.current?.showOverlay?.();
    else resetBrandingModalRef.current?.hideOverlay?.();
  }, [resetBrandingOpen]);

  useEffect(() => {
    if (modeConfirmOpen) modeModalRef.current?.showOverlay?.();
    else modeModalRef.current?.hideOverlay?.();
  }, [modeConfirmOpen]);

  // Keep tab in sync with URL (bookmarks / branding redirect) without touching the draft.
  useEffect(() => {
    const fromUrl = editorTabFromSearch(location.search);
    setEditorTab((prev) => (prev === fromUrl ? prev : fromUrl));
  }, [location.search]);

  const setEditorTabAndUrl = useCallback(
    (next: EditorTab) => {
      setEditorTab(next);
      const params = new URLSearchParams(
        location.search.startsWith("?") ? location.search.slice(1) : location.search,
      );
      if (next === "branding") params.set("tab", "branding");
      else params.delete("tab");
      const qs = params.toString();
      navigate(`${location.pathname}${qs ? `?${qs}` : ""}`, { replace: true });
    },
    [location.pathname, location.search, navigate],
  );

  const commitBranding = useCallback((next: EmailBranding) => {
    setDraft((prev) => applyEmailBranding(prev, next));
  }, []);

  const setStoredField = useCallback(
    (field: "subject" | "headerTitle" | "bodyHtml" | "buttonText" | "buttonUrl" | "footerText", rawValue: string) => {
      const copyField = EDITOR_TO_COPY[field];
      const stored =
        field === "bodyHtml" && bodyMode === "customHtml"
          ? rawValue
          : storageValueForEditorInput(kind, copyField, rawValue, editLang);
      if (field === "buttonUrl" || isBaseLang) {
        const suffix = field === "buttonUrl" ? "ButtonUrl" : FIELD_SUFFIX[field];
        setDraft((prev) => {
          const key = `${p}${suffix}`;
          if (prev[key] === stored) return prev;
          return { ...prev, [key]: stored };
        });
        return;
      }
      const packs = readEmailTranslationPacks(draft, kind);
      const nextPack: EmailLocalePack = { ...(packs[editLang] || {}) };
      const packKey = field as EmailTranslatableField;
      if (!stored) delete nextPack[packKey];
      else nextPack[packKey] = stored;
      setDraft((prev) => writeEmailLocalePack(prev, kind, editLang, nextPack));
    },
    [bodyMode, draft, editLang, isBaseLang, kind, p],
  );

  const storedBody = readStr(draft, `${p}Body`);
  // Legacy overwrite gate only for visual mode editing complex non-document HTML.
  const complexHtml =
    !isCustomHtml &&
    isComplexEmailHtml(storedBody) &&
    !isFullDocumentEmailHtml(storedBody) &&
    draft[`${p}ReplaceLegacyHtml`] !== true;
  const messageValue = complexHtml
    ? htmlToPlainText(effective.message.value || storedBody)
    : isCustomHtml
      ? storedBody
      : effective.message.value;
  const unknown = findUnknownVariables(
    [
      effective.subject.value,
      isCustomHtml ? messageValue : effective.heading.value,
      /<\s*[a-z]/i.test(messageValue) ? (isCustomHtml ? messageValue : htmlToPlainText(messageValue)) : messageValue,
      isCustomHtml ? "" : effective.buttonText.value,
    ].join("\n"),
  );
  const showCta = !isCustomHtml && (kind === "approval" || effective.buttonText.value.trim().length > 0);

  const settingsBack = (() => {
    const params = new URLSearchParams(location.search);
    params.set("section", "email");
    params.set("sub", "notifications");
    return `/app/settings?${params.toString()}`;
  })();

  const applyBodyMode = useCallback(
    (next: EmailBodyMode) => {
      setDraft((prev) => {
        const currentBody = readStr(prev, `${p}Body`);
        const nextDraft: Record<string, unknown> = {
          ...prev,
          [bodyModeKey(kind)]: next,
        };
        if (next === "visual" && resolveEmailBodyMode(kind, prev) === "customHtml") {
          // Avoid feeding a full document into TipTap / rich sanitizer.
          nextDraft[`${p}Body`] = htmlToPlainText(currentBody).trim();
          nextDraft[`${p}ReplaceLegacyHtml`] = true;
        }
        return nextDraft;
      });
      setPendingMode(null);
      setModeConfirmOpen(false);
    },
    [kind, p],
  );

  const requestBodyMode = useCallback(
    (next: EmailBodyMode) => {
      if (next === bodyMode || planLocked) return;
      const body = storedBody.trim();
      const wouldTransform =
        (next === "customHtml" && body.length > 0 && !isFullDocumentEmailHtml(body)) ||
        (next === "visual" && (isCustomHtml || isFullDocumentEmailHtml(body)));
      if (wouldTransform) {
        setPendingMode(next);
        setModeConfirmOpen(true);
        return;
      }
      applyBodyMode(next);
    },
    [applyBodyMode, bodyMode, isCustomHtml, planLocked, storedBody],
  );

  const insertVariableIntoHtml = useCallback(() => {
    if (!variablePick) return;
    const token = variablePick;
    const el = htmlSourceRef.current;
    if (el && typeof el.selectionStart === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${storedBody.slice(0, start)}${token}${storedBody.slice(end)}`;
      setStoredField("bodyHtml", next);
      requestAnimationFrame(() => {
        el.focus();
        const caret = start + token.length;
        el.setSelectionRange(caret, caret);
      });
    } else {
      setStoredField("bodyHtml", `${storedBody}${token}`);
    }
    setVariablePick("");
  }, [setStoredField, storedBody, variablePick]);

  const handleSave = useCallback(() => {
    if (fetcher.state !== "idle") return;
    const fd = new FormData();
    fd.set("intent", "save");
    fd.set("casDraft", JSON.stringify(draft));
    if (revision) {
      fd.set("expectedUpdatedAt", revision);
      fd.set("expectedEmailRevision", revision);
    }
    fetcher.submit(fd, { method: "POST" });
  }, [draft, fetcher, revision]);

  const handleDiscard = useCallback(() => {
    setDraft(JSON.parse(baseline) as Record<string, unknown>);
    setShowCustomDestination(false);
    setPendingMode(null);
    setModeConfirmOpen(false);
  }, [baseline]);

  const confirmReplaceHtml = () => {
    setDraft((prev) => ({
      ...prev,
      [`${p}LegacyBodyHtml`]: readStr(prev, `${p}Body`),
      [`${p}Body`]: htmlToPlainText(readStr(prev, `${p}Body`)),
      [`${p}ReplaceLegacyHtml`]: true,
    }));
  };

  const variableOptions = EMAIL_VARIABLES.filter((variable) => !variable.kinds || variable.kinds.includes(kind));

  const contentEditor = (
    <s-stack gap="base">
      <s-paragraph color="subdued">{copy.contentIntro}</s-paragraph>
      <s-select
        label={ecUi.emailLanguage}
        value={editLang}
        disabled={planLocked || planLanguageLocked}
        details={
          isBaseLang
            ? copy.baseLanguageNote
            : copy.editingTranslationNote.replace("{lang}", editLang).replace("{base}", defaultLanguage || "en")
        }
        onChange={(event) => setEditLang(readPolarisFieldValue(event) || editLang)}
      >
        {languageChoices.map((lang) => (
          <s-option key={lang.code} value={lang.code}>
            {lang.name}
          </s-option>
        ))}
      </s-select>
      {!isBaseLang ? (
        <s-stack gap="small-100">
          <s-button
            type="button"
            variant="secondary"
            disabled={planLocked || planLanguageLocked || editLang === (defaultLanguage || "en")}
            onClick={() => {
              const fd = new FormData();
              fd.set("intent", "auto-translate-email");
              fd.set("targetLang", editLang);
              fd.set("sourceLang", defaultLanguage || "en");
              fd.set("casDraft", JSON.stringify(draft));
              fetcher.submit(fd, { method: "POST" });
            }}
          >
            {ecUi.autoTranslateDeepL}
          </s-button>
          {!deeplConfigured ? <s-paragraph color="subdued">{ecUi.deeplNotConfigured}</s-paragraph> : null}
        </s-stack>
      ) : null}

      <s-text-field
        label={copy.subject}
        value={effective.subject.value}
        disabled={planLocked}
        onInput={(event) => setStoredField("subject", readPolarisFieldValue(event))}
      />

      <s-stack direction="inline" gap="small">
        <s-button
          type="button"
          variant={isCustomHtml ? "secondary" : "primary"}
          disabled={planLocked}
          onClick={() => requestBodyMode("visual")}
        >
          {copy.visualEditor}
        </s-button>
        <s-button
          type="button"
          variant={isCustomHtml ? "primary" : "secondary"}
          disabled={planLocked}
          onClick={() => requestBodyMode("customHtml")}
        >
          {copy.customHtmlMode}
        </s-button>
      </s-stack>

      {isCustomHtml ? (
        <s-stack gap="small-100">
          <s-banner tone="info">{copy.customHtmlInfo}</s-banner>
          <s-stack direction="inline" gap="small" alignItems="end">
            <s-select
              label={copy.insertVariable}
              value={variablePick}
              disabled={planLocked}
              onChange={(event) => setVariablePick(readPolarisFieldValue(event))}
            >
              <s-option value=""> </s-option>
              {variableOptions.map((variable) => (
                <s-option key={variable.token} value={variable.token}>
                  {variable.label}
                </s-option>
              ))}
            </s-select>
            <s-button type="button" variant="secondary" disabled={planLocked || !variablePick} onClick={insertVariableIntoHtml}>
              {copy.insertVariable}
            </s-button>
          </s-stack>
          <label style={{ display: "block" }}>
            <span style={{ display: "block", marginBottom: 6, fontSize: 13 }}>{copy.customHtmlSource}</span>
            <textarea
              ref={htmlSourceRef}
              value={messageValue}
              disabled={planLocked}
              rows={22}
              spellCheck={false}
              onChange={(event) => setStoredField("bodyHtml", event.currentTarget.value)}
              style={{
                width: "100%",
                minHeight: 360,
                boxSizing: "border-box",
                padding: 12,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                fontSize: 13,
                lineHeight: 1.45,
                borderRadius: 8,
                border: "1px solid var(--p-color-border, #c9cccf)",
                background: "var(--p-color-bg-surface, #fff)",
                color: "inherit",
                resize: "vertical",
              }}
            />
          </label>
        </s-stack>
      ) : (
        <s-stack gap="small-100">
          <s-text-field
            label={copy.heading}
            value={effective.heading.value}
            disabled={planLocked}
            onInput={(event) => setStoredField("headerTitle", readPolarisFieldValue(event))}
          />

          {complexHtml ? <s-banner tone="warning">{copy.legacyHtml}</s-banner> : null}
          {complexHtml ? (
            <s-checkbox
              label={copy.replaceHtml}
              checked={false}
              disabled={planLocked}
              onChange={() => confirmReplaceHtml()}
            />
          ) : null}

          {complexHtml ? (
            <s-text-area label={copy.message} value={messageValue} disabled rows={5} />
          ) : (
            <Suspense fallback={<s-spinner accessibilityLabel="Loading editor" />}>
              <RichTextEditor
                ref={messageEditorRef}
                label={copy.message}
                value={messageValue}
                disabled={planLocked}
                minHeight={160}
                insertVariableLabel={copy.insertVariable}
                variables={variableOptions.map((variable) => ({
                  token: variable.token,
                  label: variable.label,
                  description: variable.description,
                }))}
                onChange={(html) => setStoredField("bodyHtml", html)}
              />
            </Suspense>
          )}

          {showCta ? (
            <s-text-field
              label={copy.buttonLabel}
              value={effective.buttonText.value}
              disabled={planLocked}
              onInput={(event) => setStoredField("buttonText", readPolarisFieldValue(event))}
            />
          ) : null}

          {showCta ? (
            <s-stack gap="small-100">
              {!showCustomDestination && !effective.hasCustomButtonUrl ? (
                <s-stack gap="small-100">
                  <s-paragraph color="subdued">{copy.destinationHint}</s-paragraph>
                  <s-button type="button" variant="tertiary" disabled={planLocked} onClick={() => setShowCustomDestination(true)}>
                    {copy.customDestination}
                  </s-button>
                </s-stack>
              ) : (
                <s-stack gap="small-100">
                  <s-text-field
                    label={copy.buttonDestination}
                    value={effective.buttonUrl.value}
                    disabled={planLocked}
                    onInput={(event) => setStoredField("buttonUrl", readPolarisFieldValue(event))}
                  />
                  <s-button
                    type="button"
                    variant="tertiary"
                    disabled={planLocked}
                    onClick={() => {
                      setStoredField("buttonUrl", "");
                      setShowCustomDestination(false);
                    }}
                  >
                    {copy.resetDestination}
                  </s-button>
                </s-stack>
              )}
            </s-stack>
          ) : null}

          {effective.hasNotificationFooter ? (
            <s-stack gap="small-100">
              <s-text-area
                label={copy.customFooter}
                value={effective.footer.value}
                disabled={planLocked}
                rows={2}
                onInput={(event) => setStoredField("footerText", readPolarisFieldValue(event))}
              />
              <s-button type="button" variant="tertiary" disabled={planLocked} onClick={() => setStoredField("footerText", "")}>
                {copy.resetFooter}
              </s-button>
            </s-stack>
          ) : (
            <s-paragraph color="subdued">{copy.footerFromBranding}</s-paragraph>
          )}
        </s-stack>
      )}

      <s-switch
        label={ecUi.showPoweredBy}
        checked={draft[`${p}ShowPoweredBy`] !== false}
        disabled={planLocked}
        onChange={(event) => {
          const show = readPolarisCheckboxChecked(event);
          const key = `${p}ShowPoweredBy`;
          setDraft((prev) => {
            if (prev[key] === show) return prev;
            return { ...prev, [key]: show };
          });
        }}
      />

      {unknown.length ? (
        <s-banner tone="warning">{copy.unknownVariables.replace("{tokens}", unknown.join(", "))}</s-banner>
      ) : null}

      <s-stack direction="inline" gap="small">
        <s-button type="button" variant="secondary" disabled={planLocked} onClick={() => setTestOpen(true)}>
          {ecUi.sendTestEmail}
        </s-button>
        <s-button type="button" variant="tertiary" disabled={planLocked} onClick={() => setResetOpen(true)}>
          {ecUi.resetContent}
        </s-button>
      </s-stack>
    </s-stack>
  );

  const editor = (
    <s-stack gap="small">
      <s-stack direction="inline" gap="small">
        <s-button
          type="button"
          variant={editorTab === "content" ? "primary" : "secondary"}
          onClick={() => setEditorTabAndUrl("content")}
        >
          {copy.contentTab}
        </s-button>
        <s-button
          type="button"
          variant={editorTab === "branding" ? "primary" : "secondary"}
          onClick={() => setEditorTabAndUrl("branding")}
        >
          {copy.brandingTab}
        </s-button>
      </s-stack>

      {fetcher.data?.error ? <s-banner tone="critical">{fetcher.data.error}</s-banner> : null}
      {fetcher.data?.testSent ? <s-banner tone="success">{copy.testSent}</s-banner> : null}
      {fetcher.data?.renderOnly ? <s-banner tone="info">{copy.renderOnly}</s-banner> : null}
      {fetcher.data?.conflict ? (
        <s-banner tone="warning">
          These email settings were saved somewhere else. Reload before saving again.
        </s-banner>
      ) : null}

      {editorTab === "content" ? (
        contentEditor
      ) : (
        <EmailBrandingFields
          disabled={planLocked}
          casDraft={draft}
          shopDisplayName={shopDisplayName}
          onChange={commitBranding}
          onRequestReset={() => setResetBrandingOpen(true)}
        />
      )}
    </s-stack>
  );

  const preview = (
    <s-section padding="none" accessibilityLabel={copy.preview}>
      <s-stack gap="small">
        <s-stack direction="inline" gap="small" justifyContent="space-between" alignItems="center">
          <s-stack direction="inline" gap="small-200" alignItems="center" accessibilityLabel={copy.preview}>
            <s-button
              type="button"
              variant={previewWidth === "desktop" ? "primary" : "secondary"}
              icon="desktop"
              accessibilityLabel={copy.desktop}
              onClick={() => setPreviewWidth("desktop")}
            />
            <s-button
              type="button"
              variant={previewWidth === "mobile" ? "primary" : "secondary"}
              icon="mobile"
              accessibilityLabel={copy.mobile}
              onClick={() => setPreviewWidth("mobile")}
            />
          </s-stack>
          <s-switch
            label={copy.enableNotification}
            checked={draft[kind === "approval" ? "emailOnApprove" : "emailOnReject"] === true}
            disabled={planLocked}
            onChange={(event) => {
              // Read checked synchronously — currentTarget is null inside deferred setState updaters.
              const enabled = readPolarisCheckboxChecked(event);
              const key = kind === "approval" ? "emailOnApprove" : "emailOnReject";
              setDraft((prev) => {
                if (prev[key] === enabled) return prev;
                return { ...prev, [key]: enabled };
              });
            }}
          />
        </s-stack>
        <s-box background="subdued" padding="small" borderRadius="base">
          <EmailLivePreview
            kind={kind}
            casDraft={draft}
            brand={brand}
            widthMode={previewWidth}
            shopDisplayName={shopDisplayName}
            storeDomain={storeDomain}
            locale={editLang}
            defaultLanguage={defaultLanguage}
            includeActivation={classicCustomerAccounts && kind === "approval"}
            classicActivation={classicCustomerAccounts && kind === "approval"}
          />
        </s-box>
      </s-stack>
    </s-section>
  );

  return (
    <s-page heading={kind === "approval" ? ecUi.customizeApproval : ecUi.customizeRejection}>
      <s-link slot="breadcrumb-actions" href={settingsBack}>
        {ecUi.backToEmailTemplates}
      </s-link>
      <AppSaveBar id={SAVE_BAR_ID} isSaving={isSaving} onSave={handleSave} onDiscard={handleDiscard} />
      {planLocked ? <s-banner tone="warning">{ecUi.upgradeSmtpRequired}</s-banner> : null}
      <s-query-container>
        {/* Polaris has no sticky prop. Keep the live preview in view on wide layouts. */}
        <style dangerouslySetInnerHTML={{ __html: `
          .email-customizer-preview-sticky {
            min-width: 0;
            max-width: 100%;
          }
          @container (inline-size > 800px) {
            .email-customizer-preview-sticky {
              position: sticky;
              top: 1rem;
              z-index: 1;
              align-self: start;
            }
          }
          @media (min-width: 900px) {
            .email-customizer-preview-sticky {
              position: sticky;
              top: 1rem;
              z-index: 1;
              align-self: start;
            }
          }
        ` }} />
        <s-grid gridTemplateColumns="@container (inline-size > 800px) 1fr 1fr, 1fr" gap="small" alignItems="start">
          {editor}
          <div className="email-customizer-preview-sticky">{preview}</div>
        </s-grid>
      </s-query-container>

      <s-modal
        id={testModalId}
        ref={(element) => {
          testModalRef.current = element as OverlayModalElement | null;
        }}
        heading={adminUi.sendTestEmail}
        size="small-100"
      >
        <s-stack gap="small">
          <s-email-field
            label={ecUi.recipient}
            value={testEmail}
            onInput={(event) => setTestEmail(event.currentTarget.value)}
          />
          {!smtpConfigured ? <s-paragraph color="subdued">{ecUi.configureSmtpBeforeTest}</s-paragraph> : null}
        </s-stack>
        <s-button slot="secondary-actions" commandFor={testModalId} command="--hide" onClick={() => setTestOpen(false)}>
          {ecUi.close}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          disabled={fetcher.state !== "idle" || !testEmail.trim()}
          onClick={() => {
            const fd = new FormData();
            fd.set("intent", "send-test");
            fd.set("testEmail", testEmail.trim());
            fd.set("casDraft", JSON.stringify(draft));
            fetcher.submit(fd, { method: "POST" });
            setTestOpen(false);
          }}
        >
          {ecUi.send}
        </s-button>
      </s-modal>

      <s-modal
        id={resetModalId}
        ref={(element) => {
          resetModalRef.current = element as OverlayModalElement | null;
        }}
        heading={ecUi.resetContentHeading}
        size="small-100"
      >
        <s-paragraph>{ecUi.resetContentBody}</s-paragraph>
        <s-button slot="secondary-actions" commandFor={resetModalId} command="--hide" onClick={() => setResetOpen(false)}>
          {ecUi.cancel}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={() => {
            setDraft((prev) => resetNotificationContentDraft(kind, prev, editLang, defaultLanguage || "en"));
            setShowCustomDestination(false);
            setResetOpen(false);
          }}
        >
          {ecUi.resetContent}
        </s-button>
      </s-modal>

      <s-modal
        id={resetBrandingModalId}
        ref={(element) => {
          resetBrandingModalRef.current = element as OverlayModalElement | null;
        }}
        heading={copy.resetBrandingHeading}
        size="small-100"
      >
        <s-paragraph>{copy.resetBrandingBody}</s-paragraph>
        <s-button
          slot="secondary-actions"
          commandFor={resetBrandingModalId}
          command="--hide"
          onClick={() => setResetBrandingOpen(false)}
        >
          {ecUi.cancel}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={() => {
            commitBranding(resetEmailBrandingDraft(draft, shopDisplayName));
            setResetBrandingOpen(false);
          }}
        >
          {copy.confirmReset}
        </s-button>
      </s-modal>

      <s-modal
        id={modeModalId}
        ref={(element) => {
          modeModalRef.current = element as OverlayModalElement | null;
        }}
        heading={copy.modeSwitchHeading}
        size="small-100"
      >
        <s-paragraph>
          {pendingMode === "customHtml" ? copy.modeSwitchToCustomHtml : copy.modeSwitchToVisual}
        </s-paragraph>
        <s-button
          slot="secondary-actions"
          commandFor={modeModalId}
          command="--hide"
          onClick={() => {
            setPendingMode(null);
            setModeConfirmOpen(false);
          }}
        >
          {ecUi.cancel}
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          onClick={() => {
            if (pendingMode) applyBodyMode(pendingMode);
          }}
        >
          {copy.confirmModeSwitch}
        </s-button>
      </s-modal>
    </s-page>
  );
}
