/**
 * Company Tax Information editor — Shopify Polaris web components with modal editing.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { TEXT_FORMAT_OPTIONS } from "../lib/text-format";
import {
  COMPANY_TAX_FIELD_TYPE_OPTIONS,
  COMPANY_TAX_SHOPIFY_MAPPING_OPTIONS,
  COMPANY_TAX_UNIQUE_SHOPIFY_MAPPINGS,
  createEmptyCompanyTaxCustomField,
  deriveInternalKeyFromLabel,
  normalizeCountryCode,
  sanitizeCompanyTaxInformationConfig,
  sanitizeInternalKey,
  type CompanyTaxCountryConfig,
  type CompanyTaxCustomField,
  type CompanyTaxInformationConfig,
  type CompanyTaxShopifyMapping,
} from "../lib/company-tax-information";
import {
  readPolarisCheckboxChecked,
  readPolarisFieldValue,
} from "../lib/polaris-field-events";

type CountryOption = { label: string; value: string };

type OverlayModalElement = HTMLElement & {
  showOverlay?: () => void;
  hideOverlay?: () => void;
};

function SortableTaxFieldRow({
  fieldId,
  title,
  subtitle,
  isEditing,
  onEdit,
  onDelete,
  children,
}: {
  fieldId: string;
  title: string;
  subtitle?: string;
  isEditing: boolean;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: fieldId,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  return (
    <div ref={setNodeRef} style={style}>
      <s-box border="base" borderRadius="base" overflow="hidden">
        <s-box paddingInline="small" paddingBlock="small-200">
          <s-stack
            direction="inline"
            justifyContent="space-between"
            alignItems="center"
            gap="small-200"
          >
            <s-stack direction="inline" gap="small" alignItems="center">
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- drag handle from @dnd-kit */}
              <div
                {...attributes}
                {...listeners}
                aria-label="Drag to reorder field"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <s-icon type="drag-handle" color="subdued" />
              </div>
              <s-stack direction="inline" gap="small-200" alignItems="center">
                <s-text type="strong">{title}</s-text>
                {subtitle ? <s-badge tone="neutral">{subtitle}</s-badge> : null}
              </s-stack>
            </s-stack>
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-button
                variant="tertiary"
                icon={isEditing ? "check" : "edit"}
                onClick={onEdit}
                accessibilityLabel={isEditing ? `Done editing ${title}` : `Edit ${title}`}
              />
              <s-button
                variant="tertiary"
                tone="critical"
                icon="delete"
                onClick={onDelete}
                accessibilityLabel={`Delete ${title}`}
              />
            </s-stack>
          </s-stack>
        </s-box>
        {isEditing && children ? (
          <>
            <s-divider />
            <s-box padding="small" background="subdued">
              {children}
            </s-box>
          </>
        ) : null}
      </s-box>
    </div>
  );
}

export function CompanyTaxInformationEditor({
  config,
  countryOptions,
  onChange,
}: {
  config: CompanyTaxInformationConfig;
  countryOptions: CountryOption[];
  /** @deprecated Country always lives in this element; kept for call-site compat. */
  hasExistingAddressOnForm?: boolean;
  onChange: (next: CompanyTaxInformationConfig) => void;
}) {
  const safe = useMemo(() => sanitizeCompanyTaxInformationConfig(config), [config]);
  const [editingCountryCode, setEditingCountryCode] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const modalRef = useRef<OverlayModalElement | null>(null);

  const editingCountry = useMemo(
    () => safe.countries.find((c) => c.countryCode === editingCountryCode) ?? null,
    [safe.countries, editingCountryCode],
  );

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    if (editingCountry) el.showOverlay?.();
    else el.hideOverlay?.();
  }, [editingCountry]);

  const configuredCodes = useMemo(
    () => new Set(safe.countries.map((c) => c.countryCode)),
    [safe.countries],
  );

  const addCountryOptions = useMemo(() => {
    const rest = countryOptions.filter((o) => !configuredCodes.has(normalizeCountryCode(o.value)));
    return [{ label: "Add country…", value: "" }, ...rest];
  }, [countryOptions, configuredCodes]);

  const update = (patch: Partial<CompanyTaxInformationConfig>) => {
    onChange(sanitizeCompanyTaxInformationConfig({ ...safe, ...patch }));
  };

  const updateAddress = (patch: Partial<CompanyTaxInformationConfig["address"]>) => {
    update({ address: { ...safe.address, ...patch } });
  };

  const setCountries = (countries: CompanyTaxCountryConfig[]) => {
    update({ countries });
  };

  const addCountry = (rawCode: string) => {
    const countryCode = normalizeCountryCode(rawCode);
    if (!countryCode || configuredCodes.has(countryCode)) return;
    setCountries([...safe.countries, { countryCode, fields: [] }]);
    setEditingCountryCode(countryCode);
    setEditingFieldId(null);
  };

  const removeCountry = (countryCode: string) => {
    setCountries(safe.countries.filter((c) => c.countryCode !== countryCode));
    if (editingCountryCode === countryCode) {
      setEditingCountryCode(null);
      setEditingFieldId(null);
    }
  };

  const updateCountryFields = (countryCode: string, fields: CompanyTaxCustomField[]) => {
    setCountries(
      safe.countries.map((c) => (c.countryCode === countryCode ? { ...c, fields } : c)),
    );
  };

  const addField = (countryCode: string) => {
    const country = safe.countries.find((c) => c.countryCode === countryCode);
    if (!country) return;
    const next = createEmptyCompanyTaxCustomField();
    updateCountryFields(countryCode, [...country.fields, next]);
    setEditingFieldId(next.id);
  };

  const updateField = (
    countryCode: string,
    fieldId: string,
    patch: Partial<CompanyTaxCustomField>,
  ) => {
    const country = safe.countries.find((c) => c.countryCode === countryCode);
    if (!country) return;
    updateCountryFields(
      countryCode,
      country.fields.map((f) => {
        if (f.id !== fieldId) return f;
        const next = { ...f, ...patch };
        if (patch.label !== undefined) {
          next.key = deriveInternalKeyFromLabel(patch.label);
          if (
            !sanitizeInternalKey(f.metafieldKey) ||
            sanitizeInternalKey(f.metafieldKey) === sanitizeInternalKey(f.key)
          ) {
            next.metafieldKey = next.key;
          }
        }
        if (
          patch.shopifyMapping === "company_metafield" &&
          !sanitizeInternalKey(next.metafieldKey)
        ) {
          next.metafieldKey = next.key;
        }
        return next;
      }),
    );
  };

  const removeField = (countryCode: string, fieldId: string) => {
    const country = safe.countries.find((c) => c.countryCode === countryCode);
    if (!country) return;
    updateCountryFields(
      countryCode,
      country.fields.filter((f) => f.id !== fieldId),
    );
    if (editingFieldId === fieldId) setEditingFieldId(null);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
  );

  const handleFieldDragEnd = (countryCode: string, event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const country = safe.countries.find((c) => c.countryCode === countryCode);
    if (!country) return;
    const oldIndex = country.fields.findIndex((f) => f.id === active.id);
    const newIndex = country.fields.findIndex((f) => f.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    updateCountryFields(countryCode, arrayMove(country.fields, oldIndex, newIndex));
  };

  const countryLabel = (code: string) => {
    const label = countryOptions.find((o) => o.value === code)?.label || code;
    return label.includes(`(${code})`) ? label : `${label} (${code})`;
  };

  const shopifyMappingOptionsForField = (
    country: CompanyTaxCountryConfig,
    fieldId: string,
    currentMapping: CompanyTaxShopifyMapping,
  ) => {
    const taken = new Set(
      country.fields
        .filter(
          (f) =>
            f.id !== fieldId && COMPANY_TAX_UNIQUE_SHOPIFY_MAPPINGS.has(f.shopifyMapping),
        )
        .map((f) => f.shopifyMapping),
    );
    return COMPANY_TAX_SHOPIFY_MAPPING_OPTIONS.map((opt) => ({
      ...opt,
      disabled:
        COMPANY_TAX_UNIQUE_SHOPIFY_MAPPINGS.has(opt.value) &&
        taken.has(opt.value) &&
        opt.value !== currentMapping,
    }));
  };

  return (
    <s-query-container>
      <s-stack direction="block" gap="small">
        <s-stack direction="inline" gap="base" alignItems="center">
          <s-checkbox
            label="Show Company"
            checked={safe.showCompany !== false}
            onChange={(e) =>
              update({
                showCompany: readPolarisCheckboxChecked(e),
              })
            }
          />
          <s-checkbox
            label="Show Address"
            checked={safe.address.enabled}
            onChange={(e) =>
              updateAddress({
                enabled: readPolarisCheckboxChecked(e),
              })
            }
          />
          <s-checkbox
            label="All countries"
            checked={safe.address.showAllCountries === true}
            onChange={(e) =>
              updateAddress({
                showAllCountries: readPolarisCheckboxChecked(e),
              })
            }
          />
        </s-stack>

        <s-divider />

        <s-select
          label={`Countries (${safe.countries.length})`}
          value=""
          onChange={(e) => {
            const val = readPolarisFieldValue(e);
            if (val) {
              addCountry(val);
              const target = e.currentTarget as unknown as { value?: string } | null;
              if (target) target.value = "";
            }
          }}
        >
          {addCountryOptions.map((opt) => (
            <s-option key={opt.value} value={opt.value}>
              {opt.label}
            </s-option>
          ))}
        </s-select>

        {safe.countries.length > 0 && (
          <s-stack direction="block" gap="small-200">
            {safe.countries.map((country) => (
              <s-box
                key={country.countryCode}
                border="base"
                borderRadius="base"
                paddingInline="small"
                paddingBlock="small-200"
              >
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                  gap="small-200"
                >
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-text type="strong">{countryLabel(country.countryCode)}</s-text>
                    <s-badge tone="neutral">{country.fields.length}</s-badge>
                  </s-stack>
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-button
                      variant="tertiary"
                      icon="edit"
                      onClick={() => {
                        setEditingCountryCode(country.countryCode);
                        setEditingFieldId(null);
                      }}
                      accessibilityLabel={`Edit ${countryLabel(country.countryCode)}`}
                    />
                    <s-button
                      variant="tertiary"
                      tone="critical"
                      icon="delete"
                      onClick={() => removeCountry(country.countryCode)}
                      accessibilityLabel={`Remove ${country.countryCode}`}
                    />
                  </s-stack>
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-stack>

      <s-modal
        id="cti-country-edit-modal"
        ref={(el) => {
          modalRef.current = el as OverlayModalElement | null;
        }}
        heading={editingCountry ? countryLabel(editingCountry.countryCode) : "Tax fields"}
        onHide={() => {
          setEditingCountryCode(null);
          setEditingFieldId(null);
        }}
      >
        {editingCountry ? (
          <s-query-container>
            <s-stack direction="block" gap="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-text color="subdued">
                  Drag to reorder fields or click edit to configure.
                </s-text>
                <s-button
                  variant="secondary"
                  icon="plus"
                  onClick={() => addField(editingCountry.countryCode)}
                >
                  Add field
                </s-button>
              </s-stack>

              {editingCountry.fields.length === 0 ? (
                <s-paragraph color="subdued">
                  No tax fields yet. Click Add field to create one.
                </s-paragraph>
              ) : (
                <s-stack direction="block" gap="small-200">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={(event) => handleFieldDragEnd(editingCountry.countryCode, event)}
                  >
                    <SortableContext
                      items={editingCountry.fields.map((f) => f.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {editingCountry.fields.map((field, fieldIndex) => (
                        <SortableTaxFieldRow
                          key={field.id}
                          fieldId={field.id}
                          title={`${field.label || `Field ${fieldIndex + 1}`}${field.required ? " *" : ""}`}
                          subtitle={field.type}
                          isEditing={editingFieldId === field.id}
                          onEdit={() =>
                            setEditingFieldId((prev) => (prev === field.id ? null : field.id))
                          }
                          onDelete={() => removeField(editingCountry.countryCode, field.id)}
                        >
                          <s-stack direction="block" gap="small">
                            <s-grid
                              gridTemplateColumns="@container (inline-size > 360px) 1fr 1fr, 1fr"
                              gap="small"
                            >
                              <s-text-field
                                label="Label"
                                value={field.label}
                                onInput={(e) => {
                                  const label = readPolarisFieldValue(e);
                                  updateField(editingCountry.countryCode, field.id, { label });
                                }}
                                autocomplete="off"
                              />
                              <s-select
                                label="Type"
                                value={field.type}
                                onChange={(e) => {
                                  const type = readPolarisFieldValue(
                                    e,
                                  ) as CompanyTaxCustomField["type"];
                                  if (!type) return;
                                  updateField(editingCountry.countryCode, field.id, { type });
                                }}
                              >
                                {COMPANY_TAX_FIELD_TYPE_OPTIONS.map((opt) => (
                                  <s-option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </s-option>
                                ))}
                              </s-select>
                            </s-grid>
                            <s-grid
                              gridTemplateColumns="@container (inline-size > 360px) 1fr 1fr, 1fr"
                              gap="small"
                            >
                              <s-select
                                label="Validation"
                                value={field.textFormat ?? "text"}
                                onChange={(e) => {
                                  const textFormat = readPolarisFieldValue(e);
                                  if (!textFormat) return;
                                  updateField(editingCountry.countryCode, field.id, {
                                    textFormat,
                                  });
                                }}
                                disabled={field.type === "number"}
                              >
                                {TEXT_FORMAT_OPTIONS.map((opt) => (
                                  <s-option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </s-option>
                                ))}
                              </s-select>
                              <s-select
                                label="Shopify"
                                value={field.shopifyMapping}
                                onChange={(e) => {
                                  const shopifyMapping = readPolarisFieldValue(
                                    e,
                                  ) as CompanyTaxCustomField["shopifyMapping"];
                                  if (!shopifyMapping) return;
                                  updateField(editingCountry.countryCode, field.id, {
                                    shopifyMapping,
                                  });
                                }}
                              >
                                {shopifyMappingOptionsForField(
                                  editingCountry,
                                  field.id,
                                  field.shopifyMapping,
                                ).map((opt) => (
                                  <s-option
                                    key={opt.value}
                                    value={opt.value}
                                    disabled={opt.disabled}
                                  >
                                    {opt.label}
                                  </s-option>
                                ))}
                              </s-select>
                            </s-grid>
                            {field.shopifyMapping === "company_metafield" ? (
                              <s-grid
                                gridTemplateColumns="@container (inline-size > 360px) 1fr 1fr, 1fr"
                                gap="small"
                              >
                                <s-text-field
                                  label="Namespace"
                                  value={field.metafieldNamespace ?? "custom"}
                                  onInput={(e) => {
                                    const metafieldNamespace = readPolarisFieldValue(e);
                                    updateField(editingCountry.countryCode, field.id, {
                                      metafieldNamespace,
                                    });
                                  }}
                                  autocomplete="off"
                                />
                                <s-text-field
                                  label="Metafield key"
                                  value={field.metafieldKey ?? field.key}
                                  onInput={(e) => {
                                    const metafieldKey = sanitizeInternalKey(
                                      readPolarisFieldValue(e),
                                    );
                                    updateField(editingCountry.countryCode, field.id, {
                                      metafieldKey,
                                    });
                                  }}
                                  autocomplete="off"
                                />
                              </s-grid>
                            ) : null}
                            <s-checkbox
                              label="Required"
                              checked={field.required}
                              onChange={(e) => {
                                const required = readPolarisCheckboxChecked(e);
                                updateField(editingCountry.countryCode, field.id, { required });
                              }}
                            />
                          </s-stack>
                        </SortableTaxFieldRow>
                      ))}
                    </SortableContext>
                  </DndContext>
                </s-stack>
              )}
            </s-stack>
          </s-query-container>
        ) : null}
        <s-button
          slot="primary-action"
          variant="primary"
          commandFor="cti-country-edit-modal"
          command="--hide"
          onClick={() => {
            setEditingCountryCode(null);
            setEditingFieldId(null);
          }}
        >
          Done
        </s-button>
      </s-modal>
    </s-query-container>
  );
}
