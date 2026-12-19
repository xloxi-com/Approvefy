import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { MerchantPlanId } from "../lib/merchant-plan";
import {
  evaluateTemplatePlanAccess,
  type TemplateCategoryId,
} from "../lib/registration-form-templates";
import {
  formatTemplateCount,
  localizeTemplateCategory,
  localizeTemplateCopy,
  type TemplateGalleryUiStrings,
} from "../lib/registration-form-template-ui-i18n";

export type TemplateGalleryCard = {
  id: string;
  version: number;
  category: TemplateCategoryId;
  formType: string;
  title: string;
  description: string;
  icon: "forms" | "organization" | "product" | "order" | "profile" | "file" | "store" | "tax";
  minPlan: MerchantPlanId;
  requiresPlusB2b?: boolean;
  requiresFileUpload?: boolean;
  fieldCount: number;
  requiredCount: number;
  multiStep: boolean;
  guidance: string[];
};

export type TemplatePreviewField = {
  key: string;
  type: string;
  label: string;
  required: boolean;
  step: number;
  hasValidation: boolean;
  hasConditional: boolean;
  options?: string[];
  placeholder?: string;
  helpText?: string;
  width?: "30" | "50" | "100";
};

type Props = {
  templates: TemplateGalleryCard[];
  previews: Record<string, { fields: TemplatePreviewField[] }>;
  merchantPlan: MerchantPlanId;
  adminLang: string;
  ui: TemplateGalleryUiStrings;
  basicBlocksNewForm: boolean;
  creating: boolean;
  active: boolean;
  selectedId: string | null;
  previewId: string | null;
  onSelect: (templateId: string) => void;
  onUpgrade: () => void;
};

const CATEGORIES: Array<TemplateCategoryId | "all"> = [
  "all",
  "starter",
  "wholesale",
  "b2b",
  "retail",
  "trade",
  "compliance",
];

function readFieldValue(event: Event): string {
  const target = event.currentTarget as HTMLElement & { value?: string };
  return String(target.value ?? "");
}

function formatStepLabel(template: string, step: number): string {
  return template.replace("{n}", String(step)).replace("{count}", String(step));
}

function isHalfWidth(field: TemplatePreviewField): boolean {
  return field.width === "50" || field.width === "30";
}

function PreviewControl({ field }: { field: TemplatePreviewField }) {
  const options =
    Array.isArray(field.options) && field.options.length > 0
      ? field.options
      : ["Option 1", "Option 2"];
  const details = field.helpText || undefined;
  const placeholder = field.placeholder || undefined;
  const required = field.required === true;
  const type = field.type;

  if (type === "email") {
    return (
      <s-email-field
        label={field.label}
        details={details}
        placeholder={placeholder || "name@example.com"}
        required={required}
        readOnly
        autocomplete="off"
      />
    );
  }

  if (type === "phone") {
    return (
      <s-text-field
        label={field.label}
        details={details}
        placeholder={placeholder || "+15555550100"}
        required={required}
        readOnly
        autocomplete="off"
      />
    );
  }

  if (type === "number") {
    return (
      <s-number-field
        label={field.label}
        details={details}
        placeholder={placeholder}
        required={required}
        readOnly
      />
    );
  }

  if (type === "password") {
    return (
      <s-password-field
        label={field.label}
        details={details}
        placeholder={placeholder}
        required={required}
        readOnly
        autocomplete="off"
      />
    );
  }

  if (type === "textarea") {
    return (
      <s-text-area
        label={field.label}
        details={details}
        placeholder={placeholder}
        required={required}
        readOnly
        rows={3}
      />
    );
  }

  if (type === "dropdown" || type === "country") {
    return (
      <s-select
        label={field.label}
        details={details}
        required={required}
        disabled
        value=""
      >
        <s-option value="">
          {placeholder || (type === "country" ? "Select country" : "Select…")}
        </s-option>
        {(type === "country" ? ["United States", "Canada", "United Kingdom"] : options).map(
          (opt) => (
            <s-option key={opt} value={opt}>
              {opt}
            </s-option>
          ),
        )}
      </s-select>
    );
  }

  if (type === "radio") {
    return (
      <s-choice-list label={field.label} details={details} name={`preview-${field.key}`} disabled>
        {options.map((opt) => (
          <s-choice key={opt} value={opt}>
            {opt}
          </s-choice>
        ))}
      </s-choice-list>
    );
  }

  if (type === "checkbox" || type === "newsletter") {
    return (
      <s-stack gap="small-200">
        <s-text type="strong">
          {field.label}
          {required ? " *" : ""}
        </s-text>
        {details ? <s-paragraph color="subdued">{details}</s-paragraph> : null}
        {options.map((opt) => (
          <s-checkbox key={opt} label={opt} disabled />
        ))}
      </s-stack>
    );
  }

  if (type === "file_upload") {
    return (
      <s-stack gap="small-200">
        <s-text type="strong">
          {field.label}
          {required ? " *" : ""}
        </s-text>
        {details ? <s-paragraph color="subdued">{details}</s-paragraph> : null}
        <s-button variant="secondary" disabled icon="upload">
          Upload files
        </s-button>
      </s-stack>
    );
  }

  if (type === "date") {
    return (
      <s-text-field
        label={field.label}
        details={details}
        placeholder={placeholder || "YYYY-MM-DD"}
        required={required}
        readOnly
        autocomplete="off"
      />
    );
  }

  return (
    <s-text-field
      label={field.label}
      details={details}
      placeholder={placeholder}
      required={required}
      readOnly
      autocomplete="off"
    />
  );
}

function renderOrderedFields(fields: TemplatePreviewField[]) {
  const nodes: ReactNode[] = [];
  let pendingHalf: TemplatePreviewField | null = null;

  const flushHalf = (field: TemplatePreviewField) => {
    nodes.push(<PreviewControl key={field.key} field={field} />);
  };

  for (const field of fields) {
    if (!isHalfWidth(field)) {
      if (pendingHalf) {
        flushHalf(pendingHalf);
        pendingHalf = null;
      }
      nodes.push(<PreviewControl key={field.key} field={field} />);
      continue;
    }
    if (!pendingHalf) {
      pendingHalf = field;
      continue;
    }
    nodes.push(
      <s-grid key={`${pendingHalf.key}-${field.key}`} gridTemplateColumns="1fr 1fr" gap="small">
        <PreviewControl field={pendingHalf} />
        <PreviewControl field={field} />
      </s-grid>,
    );
    pendingHalf = null;
  }

  if (pendingHalf) flushHalf(pendingHalf);
  return nodes;
}

function VisualTemplatePreview({
  fields,
  multiStep,
  stepLabel,
}: {
  fields: TemplatePreviewField[];
  multiStep: boolean;
  stepLabel: string;
}) {
  const steps = Array.from(new Set(fields.map((f) => f.step))).sort((a, b) => a - b);
  const showSteps = multiStep && steps.length > 1;

  return (
    <s-stack gap="base">
      {(showSteps ? steps : [steps[0] || 1]).map((step) => {
        const stepFields = fields.filter((f) => f.step === step);
        return (
          <s-stack key={`step-${step}`} gap="small">
            {showSteps ? <s-heading>{formatStepLabel(stepLabel, step)}</s-heading> : null}
            <s-stack gap="small">{renderOrderedFields(stepFields)}</s-stack>
          </s-stack>
        );
      })}
    </s-stack>
  );
}

export function RegistrationFormTemplateGallery({
  templates,
  previews,
  merchantPlan,
  adminLang,
  ui,
  basicBlocksNewForm,
  creating,
  active,
  selectedId,
  previewId,
  onSelect,
  onUpgrade,
}: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategoryId | "all">("all");

  useEffect(() => {
    if (!active) {
      setQuery("");
      setCategory("all");
    }
  }, [active]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (category !== "all" && t.category !== category) return false;
      if (!q) return true;
      const copy = localizeTemplateCopy(t.id, adminLang, {
        title: t.title,
        description: t.description,
      });
      return (
        copy.title.toLowerCase().includes(q) ||
        copy.description.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [templates, query, category, adminLang]);

  const previewTemplate = previewId
    ? templates.find((t) => t.id === previewId) || null
    : null;
  const previewFields = previewId ? previews[previewId]?.fields || [] : [];

  if (previewTemplate) {
    const copy = localizeTemplateCopy(previewTemplate.id, adminLang, {
      title: previewTemplate.title,
      description: previewTemplate.description,
    });
    const gate = evaluateTemplatePlanAccess(previewTemplate.id, merchantPlan);
    const locked = !gate.ok || basicBlocksNewForm;

    return (
      <s-stack gap="small">
        <s-stack gap="small-100">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-icon type={previewTemplate.icon} />
            <s-heading>{copy.title}</s-heading>
          </s-stack>
          <s-paragraph color="subdued">{copy.description}</s-paragraph>
        </s-stack>

        <s-stack direction="inline" gap="small-200">
          <s-badge>
            {formatTemplateCount(ui.fieldCountLabel, previewTemplate.fieldCount)}
          </s-badge>
          {previewTemplate.multiStep ? <s-badge tone="info">{ui.multiStepBadge}</s-badge> : null}
          {previewTemplate.requiresFileUpload ? (
            <s-badge tone="warning">{ui.previewPremiumNote}</s-badge>
          ) : null}
          {previewTemplate.requiresPlusB2b ? (
            <s-badge tone="warning">{ui.previewPlusNote}</s-badge>
          ) : null}
        </s-stack>

        <VisualTemplatePreview
          fields={previewFields}
          multiStep={previewTemplate.multiStep}
          stepLabel={ui.previewStepLabel}
        />

        <s-paragraph color="subdued">{ui.customizeAfterCreate}</s-paragraph>

        {locked && !basicBlocksNewForm && !gate.ok ? (
          <s-banner tone="warning">
            <s-paragraph>{gate.message}</s-paragraph>
            <s-button onClick={onUpgrade}>{ui.lockedPlanBadge}</s-button>
          </s-banner>
        ) : null}
      </s-stack>
    );
  }

  return (
    <s-stack gap="small">
      <s-paragraph color="subdued">{ui.galleryHeading}</s-paragraph>

      {merchantPlan === "basic" ? (
        <s-banner tone="info">
          <s-paragraph>{ui.upgradeForTemplates}</s-paragraph>
        </s-banner>
      ) : null}

      <s-query-container>
        <s-grid
          gridTemplateColumns="@container (inline-size > 420px) 1fr 11rem, 1fr"
          gap="small"
          alignItems="end"
        >
          <s-search-field
            label={ui.searchAria}
            labelAccessibilityVisibility="exclusive"
            placeholder={ui.searchPlaceholder}
            value={query}
            autocomplete="off"
            onInput={(e: Event) => setQuery(readFieldValue(e))}
          />
          <s-select
            label={ui.categoryLabel}
            name="templateCategory"
            value={category}
            onChange={(e: Event) => {
              const next = readFieldValue(e) as TemplateCategoryId | "all";
              setCategory(CATEGORIES.includes(next) ? next : "all");
            }}
          >
            {CATEGORIES.map((cat) => (
              <s-option key={cat} value={cat}>
                {localizeTemplateCategory(cat, ui)}
              </s-option>
            ))}
          </s-select>
        </s-grid>
      </s-query-container>

      {!filtered.length ? (
        <s-paragraph color="subdued">{ui.emptySearch}</s-paragraph>
      ) : (
        <s-query-container>
          <s-grid
            gridTemplateColumns="@container (inline-size > 540px) 1fr 1fr, 1fr"
            gap="small"
          >
            {filtered.map((template) => {
              const copy = localizeTemplateCopy(template.id, adminLang, {
                title: template.title,
                description: template.description,
              });
              const gate = evaluateTemplatePlanAccess(template.id, merchantPlan);
              const locked = !gate.ok;
              const selected = selectedId === template.id;
              return (
                <s-clickable
                  key={template.id}
                  padding="small"
                  borderRadius="base"
                  border="base"
                  borderColor={selected ? "strong" : undefined}
                  background={selected ? "subdued" : "transparent"}
                  blockSize="100%"
                  disabled={creating}
                  accessibilityLabel={`${copy.title}. ${copy.description}`}
                  onClick={() => onSelect(template.id)}
                >
                  <s-stack gap="small-100">
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-icon
                        type={template.icon}
                        tone={locked && !selected ? "neutral" : "info"}
                      />
                      <s-text type="strong">{copy.title}</s-text>
                    </s-stack>
                    <s-paragraph color="subdued">{copy.description}</s-paragraph>
                    <s-stack direction="inline" gap="small-200">
                      <s-badge>
                        {formatTemplateCount(ui.fieldCountLabel, template.fieldCount)}
                      </s-badge>
                      {template.multiStep ? (
                        <s-badge tone="info">{ui.multiStepBadge}</s-badge>
                      ) : null}
                      {template.id === "blank" && merchantPlan === "basic" ? (
                        <s-badge tone="success">{ui.blankAvailableOnBasic}</s-badge>
                      ) : null}
                      {locked ? (
                        <s-badge tone="warning">{ui.lockedPlanBadge}</s-badge>
                      ) : null}
                    </s-stack>
                  </s-stack>
                </s-clickable>
              );
            })}
          </s-grid>
        </s-query-container>
      )}
    </s-stack>
  );
}
