/**
 * Compact country-requirements editor for Form Builder Advanced settings.
 * Compiles to Phase 05 conditionalLogic on save — no second storefront engine.
 */

import { useMemo } from "react";
import {
  COUNTRY_REQUIREMENT_PRESETS,
  emptyCountryRequirements,
  normalizeIsoCountryCode,
  sanitizeCountryRequirements,
  type CountryRequirementsConfig,
} from "../lib/country-requirements";
import { resolveCountryCode } from "../lib/country-code";
import {
  readPolarisFieldValue as readSelectValue,
  readPolarisCheckboxChecked as readChecked,
} from "../lib/polaris-field-events";

type CountryOption = { code: string; name: string };

type Props = {
  value: unknown;
  countrySourceOptions: Array<{ key: string; label: string }>;
  countryCatalog: CountryOption[];
  canUse: boolean;
  onChange: (next: CountryRequirementsConfig | undefined) => void;
  onApplyPreset?: (presetId: string) => void;
};

export function CountryRequirementsEditor({
  value,
  countrySourceOptions,
  countryCatalog,
  canUse,
  onChange,
  onApplyPreset,
}: Props) {
  const config = useMemo(() => {
    return sanitizeCountryRequirements(value) ?? emptyCountryRequirements();
  }, [value]);

  const selected = useMemo(() => new Set(config.countries), [config.countries]);

  const emit = (next: CountryRequirementsConfig) => {
    if (!next.enabled && next.countries.length === 0) {
      onChange(undefined);
      return;
    }
    onChange(next);
  };

  if (!canUse) {
    return (
      <s-banner tone="info">
        <s-paragraph>
          Country requirements cannot target protected fields (email, name, password) or the
          country field itself. Use a custom text, tax ID, or company ID field.
        </s-paragraph>
      </s-banner>
    );
  }

  if (countrySourceOptions.length === 0) {
    return (
      <s-banner tone="warning">
        <s-paragraph>
          Add an enabled Country field to this form before configuring country-based requirements.
          Business country is never inferred from phone dial code, IP, or browser locale.
        </s-paragraph>
      </s-banner>
    );
  }

  return (
    <s-stack gap="base">
      <s-checkbox
        label="Show this field only for selected countries"
        checked={config.enabled}
        details="Compiles to conditional logic using the form Country field (ISO codes). Format validation is not official government verification."
        onChange={(e) => {
          const enabled = readChecked(e);
          emit({
            ...config,
            enabled,
            hideWhenUnmatched: true,
            countries:
              enabled && config.countries.length === 0 ? ["FR"] : config.countries,
          });
        }}
      />

      {config.enabled ? (
        <s-stack gap="base">
          <s-banner tone="warning">
            <s-paragraph>
              Matching a country does not prove legal eligibility. Identifier checks are
              format-only unless you add separate verification outside Approvefy.
            </s-paragraph>
          </s-banner>

          <s-select
            label="Country source field"
            value={config.countrySourceFieldKey || countrySourceOptions[0]?.key || ""}
            details="Authoritative registration country for these rules."
            onChange={(e) => {
              emit({
                ...config,
                countrySourceFieldKey: readSelectValue(e),
              });
            }}
          >
            {countrySourceOptions.map((o) => (
              <s-option key={o.key} value={o.key}>
                {o.label}
              </s-option>
            ))}
          </s-select>

          <s-select
            label="Add country (ISO)"
            value=""
            details="Search by selecting from the list. Values are stored as ISO 3166-1 alpha-2."
            onChange={(e) => {
              const code = normalizeIsoCountryCode(readSelectValue(e));
              if (!code || selected.has(code)) return;
              if (config.countries.length >= 40) return;
              emit({ ...config, countries: [...config.countries, code] });
            }}
          >
            <s-option value="">Select a country to add</s-option>
            {countryCatalog.map((c) => (
              <s-option key={c.code} value={c.code} disabled={selected.has(c.code)}>
                {c.name} ({c.code})
              </s-option>
            ))}
          </s-select>

          {config.countries.length === 0 ? (
            <s-banner tone="critical">
              <s-paragraph>Select at least one country, or disable country requirements.</s-paragraph>
            </s-banner>
          ) : (
            <s-stack gap="small">
              <s-text type="strong">Selected countries</s-text>
              {config.countries.map((code) => {
                const name =
                  countryCatalog.find((c) => c.code === code)?.name ||
                  resolveCountryCode(code) ||
                  code;
                return (
                  <s-stack
                    key={code}
                    direction="inline"
                    gap="base"
                    alignItems="center"
                    justifyContent="space-between"
                  >
                    <s-text>
                      {name} ({code})
                    </s-text>
                    <s-button
                      type="button"
                      variant="tertiary"
                      tone="critical"
                      onClick={() => {
                        emit({
                          ...config,
                          countries: config.countries.filter((c) => c !== code),
                        });
                      }}
                    >
                      Remove
                    </s-button>
                  </s-stack>
                );
              })}
            </s-stack>
          )}

          <s-checkbox
            label="Require this field when country matches"
            checked={config.requiredWhenMatched}
            details="When unchecked, the field is optional but still only shown for selected countries."
            onChange={(e) => {
              emit({ ...config, requiredWhenMatched: readChecked(e) });
            }}
          />

          {onApplyPreset ? (
            <s-stack gap="small">
              <s-text type="strong">Optional format presets</s-text>
              <s-paragraph color="subdued">
                Presets suggest labels and format-only validation. They do not automatically add
                fields or claim official verification.
              </s-paragraph>
              <s-select
                label="Apply preset suggestion to this field"
                value=""
                onChange={(e) => {
                  const id = readSelectValue(e);
                  if (id) onApplyPreset(id);
                }}
              >
                <s-option value="">Choose a preset…</s-option>
                {COUNTRY_REQUIREMENT_PRESETS.map((p) => (
                  <s-option key={p.id} value={p.id}>
                    {p.label} ({p.countries.join(", ")})
                  </s-option>
                ))}
              </s-select>
            </s-stack>
          ) : null}
        </s-stack>
      ) : null}
    </s-stack>
  );
}
