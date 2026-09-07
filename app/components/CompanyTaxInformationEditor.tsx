/**
 * Company Tax Information editor — Shopify Polaris disclosure rows.
 */

import { useMemo, useState, type ReactNode } from "react";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Checkbox,
  Collapsible,
  Divider,
  FormLayout,
  InlineStack,
  Select,
  TextField,
} from "@shopify/polaris";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  DeleteIcon,
  PlusCircleIcon,
} from "@shopify/polaris-icons";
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

type CountryOption = { label: string; value: string };

function DisclosureRow({
  id,
  open,
  title,
  badge,
  onToggle,
  actions,
  children,
}: {
  id: string;
  open: boolean;
  title: string;
  badge?: string;
  onToggle: () => void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Box borderWidth="025" borderColor="border" borderRadius="200" overflowX="hidden" overflowY="hidden">
      <Box paddingInline="200" paddingBlock="100">
        <InlineStack align="space-between" blockAlign="center" wrap={false} gap="200">
          <InlineStack gap="200" blockAlign="center" wrap={false}>
            <Button
              variant="plain"
              onClick={onToggle}
              textAlign="start"
              disclosure={open ? "up" : "down"}
              accessibilityLabel={open ? `Collapse ${title}` : `Expand ${title}`}
            >
              {title}
            </Button>
            {badge ? <Badge size="small">{badge}</Badge> : null}
          </InlineStack>
          {actions ? (
            <InlineStack gap="0" blockAlign="center" wrap={false}>
              {actions}
            </InlineStack>
          ) : null}
        </InlineStack>
      </Box>
      <Collapsible open={open} id={id}>
        {children ? (
          <Box padding="300" borderBlockStartWidth="025" borderColor="border" background="bg-surface-secondary">
            {children}
          </Box>
        ) : null}
      </Collapsible>
    </Box>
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
  const [openCountry, setOpenCountry] = useState<string | null>(
    () => safe.countries[0]?.countryCode ?? null,
  );
  const [openFieldId, setOpenFieldId] = useState<string | null>(null);

  const configuredCodes = useMemo(
    () => new Set(safe.countries.map((c) => c.countryCode)),
    [safe.countries],
  );

  const addCountryOptions = useMemo(
    () => [
      { label: "Add country…", value: "" },
      ...countryOptions.filter((o) => o.value && !configuredCodes.has(o.value)),
    ],
    [countryOptions, configuredCodes],
  );

  const update = (partial: Partial<CompanyTaxInformationConfig>) => {
    onChange(sanitizeCompanyTaxInformationConfig({ ...safe, ...partial }));
  };

  const updateAddress = (partial: Partial<CompanyTaxInformationConfig["address"]>) => {
    const nextAddress = { ...safe.address, ...partial };
    // Country always lives in this element; Show Address only toggles street fields.
    nextAddress.countrySource = "internal";
    update({ address: nextAddress });
  };

  const setCountries = (countries: CompanyTaxCountryConfig[]) => update({ countries });

  const addCountry = (code: string) => {
    const countryCode = normalizeCountryCode(code);
    if (!countryCode || configuredCodes.has(countryCode)) return;
    setCountries([...safe.countries, { countryCode, fields: [] }]);
    setOpenCountry(countryCode);
    setOpenFieldId(null);
  };

  const removeCountry = (countryCode: string) => {
    setCountries(safe.countries.filter((c) => c.countryCode !== countryCode));
    if (openCountry === countryCode) {
      setOpenCountry(null);
      setOpenFieldId(null);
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
    setOpenCountry(countryCode);
    setOpenFieldId(next.id);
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
          // Keep metafield key aligned when it was empty or still matched the old key.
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
    if (openFieldId === fieldId) setOpenFieldId(null);
  };

  const moveField = (countryCode: string, fieldId: string, dir: -1 | 1) => {
    const country = safe.countries.find((c) => c.countryCode === countryCode);
    if (!country) return;
    const idx = country.fields.findIndex((f) => f.id === fieldId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= country.fields.length) return;
    const fields = [...country.fields];
    const [row] = fields.splice(idx, 1);
    fields.splice(nextIdx, 0, row);
    updateCountryFields(countryCode, fields);
  };

  const countryLabel = (code: string) => {
    const label = countryOptions.find((o) => o.value === code)?.label || code;
    // Options may already be "Netherlands (NL)" — avoid "Netherlands (NL) (NL)".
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
    <BlockStack gap="300">
      <Checkbox
        label="Show Company"
        checked={safe.showCompany !== false}
        onChange={(val) => update({ showCompany: val })}
        helpText="Company name (needed to approve)"
      />
      <Checkbox
        label="Show Address"
        checked={safe.address.enabled}
        onChange={(val) => updateAddress({ enabled: val })}
        helpText={
          safe.address.enabled
            ? "ON: Address + Country"
            : "OFF: Country only"
        }
      />
      <Checkbox
        label="Show all countries"
        checked={safe.address.showAllCountries === true}
        onChange={(val) => updateAddress({ showAllCountries: val })}
        helpText="OFF = Markets only · ON = worldwide"
      />

      <Divider />

      <Select
        label={`Countries (${safe.countries.length})`}
        options={addCountryOptions}
        value=""
        onChange={(val) => {
          if (val) addCountry(val);
        }}
      />

      <BlockStack gap="200">
        {safe.countries.map((country) => {
          const countryOpen = openCountry === country.countryCode;
          return (
            <DisclosureRow
              key={country.countryCode}
              id={`cti-country-${country.countryCode}`}
              open={countryOpen}
              title={countryLabel(country.countryCode)}
              badge={String(country.fields.length)}
              onToggle={() => {
                setOpenCountry((prev) =>
                  prev === country.countryCode ? null : country.countryCode,
                );
                setOpenFieldId(null);
              }}
              actions={
                <Button
                  variant="plain"
                  tone="critical"
                  icon={DeleteIcon}
                  onClick={() => removeCountry(country.countryCode)}
                  accessibilityLabel={`Remove ${country.countryCode}`}
                />
              }
            >
              <BlockStack gap="200">
                {country.fields.map((field, fieldIndex) => {
                  const fieldOpen = openFieldId === field.id;
                  return (
                    <DisclosureRow
                      key={field.id}
                      id={`cti-field-${field.id}`}
                      open={fieldOpen}
                      title={`${field.label || `Field ${fieldIndex + 1}`}${field.required ? " *" : ""}`}
                      onToggle={() =>
                        setOpenFieldId((prev) => (prev === field.id ? null : field.id))
                      }
                      actions={
                        <>
                          <Button
                            variant="plain"
                            icon={ArrowUpIcon}
                            disabled={fieldIndex === 0}
                            onClick={() => moveField(country.countryCode, field.id, -1)}
                            accessibilityLabel="Move up"
                          />
                          <Button
                            variant="plain"
                            icon={ArrowDownIcon}
                            disabled={fieldIndex === country.fields.length - 1}
                            onClick={() => moveField(country.countryCode, field.id, 1)}
                            accessibilityLabel="Move down"
                          />
                          <Button
                            variant="plain"
                            tone="critical"
                            icon={DeleteIcon}
                            onClick={() => removeField(country.countryCode, field.id)}
                            accessibilityLabel="Delete field"
                          />
                        </>
                      }
                    >
                      <FormLayout>
                        <TextField
                          label="Label"
                          value={field.label}
                          onChange={(val) =>
                            updateField(country.countryCode, field.id, { label: val })
                          }
                          autoComplete="off"
                        />
                        <FormLayout.Group>
                          <Select
                            label="Type"
                            options={COMPANY_TAX_FIELD_TYPE_OPTIONS}
                            value={field.type}
                            onChange={(val) =>
                              updateField(country.countryCode, field.id, {
                                type: val as CompanyTaxCustomField["type"],
                              })
                            }
                          />
                          <Select
                            label="Validation"
                            options={TEXT_FORMAT_OPTIONS}
                            value={field.textFormat ?? "text"}
                            onChange={(val) =>
                              updateField(country.countryCode, field.id, {
                                textFormat: val,
                              })
                            }
                            disabled={field.type === "number"}
                          />
                        </FormLayout.Group>
                        <Select
                          label="Shopify"
                          options={shopifyMappingOptionsForField(
                            country,
                            field.id,
                            field.shopifyMapping,
                          )}
                          value={field.shopifyMapping}
                          onChange={(val) =>
                            updateField(country.countryCode, field.id, {
                              shopifyMapping:
                                val as CompanyTaxCustomField["shopifyMapping"],
                            })
                          }
                        />
                        {field.shopifyMapping === "company_metafield" ? (
                          <FormLayout.Group>
                            <TextField
                              label="Namespace"
                              value={field.metafieldNamespace ?? "custom"}
                              onChange={(val) =>
                                updateField(country.countryCode, field.id, {
                                  metafieldNamespace: val,
                                })
                              }
                              autoComplete="off"
                            />
                            <TextField
                              label="Metafield key"
                              value={field.metafieldKey ?? field.key}
                              onChange={(val) =>
                                updateField(country.countryCode, field.id, {
                                  metafieldKey: sanitizeInternalKey(val),
                                })
                              }
                              autoComplete="off"
                            />
                          </FormLayout.Group>
                        ) : null}
                        <Checkbox
                          label="Required"
                          checked={field.required}
                          onChange={(val) =>
                            updateField(country.countryCode, field.id, {
                              required: val,
                            })
                          }
                        />
                      </FormLayout>
                    </DisclosureRow>
                  );
                })}

                <Button icon={PlusCircleIcon} onClick={() => addField(country.countryCode)}>
                  Add field
                </Button>
              </BlockStack>
            </DisclosureRow>
          );
        })}
      </BlockStack>
    </BlockStack>
  );
}
