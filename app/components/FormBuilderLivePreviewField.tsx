/**
 * Storefront-look Live Preview controls for Form Builder.
 * Dropdown / file / country / CTI are interactive so merchants can try them like the storefront.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  sanitizeCompanyTaxInformationConfig,
  type CompanyTaxInformationConfig,
  type CompanyTaxCustomField,
} from "../lib/company-tax-information";
import {
  isPostalCodeOptionalForCountry,
  validateInternationalPostalCode,
} from "../lib/international-address";
import { getTextFormatPlaceholder } from "../lib/text-format";
import {
  normalizeNewsletterChannelEnabled,
  normalizeNewsletterChannelOrder,
  resolveNewsletterLabelsByChannel,
  type MarketingChannel,
  type NewsletterChannelEnabled,
} from "../lib/marketing-consent";
import { readPolarisCheckboxChecked } from "../lib/polaris-field-events";

export type LivePreviewOption =
  | string
  | { id?: string; text?: string; label?: string; value?: string };

export type LivePreviewFormField = {
  label: string;
  type: string;
  required?: boolean;
  helpText?: string;
  placeholder?: string;
  placeholderEmpty?: boolean;
  width?: "30" | "50" | "100";
  phoneCountryCode?: string;
  showAllCountries?: boolean;
  addressAutocomplete?: boolean;
  options?: LivePreviewOption[];
  headingLevel?: "h2" | "h3" | "h4";
  dateFormat?: string;
  textFormat?: string;
  companyTaxInformation?: CompanyTaxInformationConfig;
  maxFileCount?: number;
  maxFileSizeMb?: number;
  newsletterChannels?: NewsletterChannelEnabled;
  newsletterChannelOrder?: MarketingChannel[];
  sortKey?: string;
  translationKey?: string;
  conditionalLogic?: unknown;
  step?: number;
};

function livePreviewOptionLabel(opt: LivePreviewOption): string {
  if (typeof opt === "string") return opt;
  return String(opt.label ?? opt.text ?? opt.value ?? "").trim();
}

function livePreviewOptionLabels(options?: LivePreviewOption[] | null): string[] {
  if (!Array.isArray(options) || options.length === 0) return [];
  return options.map(livePreviewOptionLabel).filter(Boolean);
}

export type LivePreviewTheme = {
  labelFontSize?: string;
  labelColor?: string;
  helpColor?: string;
  errorColor?: string;
  headingColor?: string;
  inputStyle?: CSSProperties;
  phoneWrapperStyle?: CSSProperties;
  phoneInputStyle?: CSSProperties;
};

type CountryOption = { label: string; value: string };

type Props = {
  field: LivePreviewFormField;
  index: number;
  shopCountryCode: string;
  countryOptions: CountryOption[];
  phoneDialByCode: Record<string, string>;
  phoneFlagCdn?: string;
  dateFormatPlaceholders?: Record<string, string>;
  theme: LivePreviewTheme;
  /** Preview-only value change — must not dirty form config. */
  previewValue?: string;
  onPreviewValueChange?: (fieldKey: string, value: string) => void;
  fieldKey?: string;
};

function IconFileUpload() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" width="28" height="28" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM6.293 6.707a1 1 0 010-1.414l3-3a1 1 0 011.414 0l3 3a1 1 0 01-1.414 1.414L11 5.414V13a1 1 0 11-2 0V5.414L7.707 6.707a1 1 0 01-1.414 0z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function FieldLabel({
  label,
  required,
  theme,
}: {
  label: string;
  required?: boolean;
  theme: LivePreviewTheme;
}) {
  return (
    <label
      style={{
        display: "block",
        marginBottom: "6px",
        fontSize: theme.labelFontSize,
        fontWeight: 600,
        color: theme.labelColor,
      }}
    >
      {label}
      {required ? (
        <span style={{ color: theme.errorColor, marginLeft: "2px" }}>
          *
        </span>
      ) : null}
    </label>
  );
}

function HelpText({ text, theme }: { text?: string; theme: LivePreviewTheme }) {
  if (!text?.trim()) return null;
  return (
    <p className="custom-help-text" style={{ color: theme.helpColor }}>
      {text}
    </p>
  );
}

function PreviewDropdown({
  options,
  placeholder,
  onValueChange,
}: {
  options: string[];
  placeholder: string;
  onValueChange?: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div
      className={`custom-select-dropdown${open ? " is-open" : ""}`}
      ref={rootRef}
    >
      <button
        type="button"
        className="custom-select-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`custom-select-trigger-text${value ? "" : " placeholder"}`}>
          {value || placeholder}
        </span>
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path fill="currentColor" d="M6 8L1 3h10z" />
        </svg>
      </button>
      {open ? (
        <div className="custom-select-list" role="listbox">
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              className={`custom-select-item${value === opt ? " is-selected" : ""}`}
              role="option"
              aria-selected={value === opt}
              onClick={() => {
                setValue(opt);
                onValueChange?.(opt);
                setOpen(false);
              }}
            >
              {opt}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PreviewFileUpload({
  maxCount,
  maxMb,
}: {
  maxCount: number;
  maxMb: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  const [error, setError] = useState("");

  const onPick = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const maxBytes = maxMb * 1024 * 1024;
    if (list.length > maxCount) {
      setError(`Max ${maxCount} file${maxCount > 1 ? "s" : ""}`);
      return;
    }
    const tooBig = list.find((f) => f.size > maxBytes);
    if (tooBig) {
      setError(`"${tooBig.name}" exceeds ${maxMb} MB`);
      return;
    }
    setError("");
    setNames(list.map((f) => f.name));
  };

  return (
    <div className="custom-file-upload-zone is-interactive">
      <input
        ref={inputRef}
        type="file"
        multiple={maxCount > 1}
        className="custom-file-upload-input"
        onChange={(e) => onPick(e.target.files)}
      />
      <button
        type="button"
        className="custom-file-upload-hit"
        onClick={() => inputRef.current?.click()}
      >
        <IconFileUpload />
        <span className="custom-file-upload-text">
          {names.length ? "Change files" : "Click or drag to upload"}
        </span>
        <span className="custom-file-upload-hint">
          JPG, PNG, PDF — Max {maxMb} MB
          {maxCount > 1 ? ` · Max ${maxCount} files` : ""}
        </span>
      </button>
      {names.length > 0 ? (
        <ul className="custom-file-upload-list">
          {names.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {error ? <div className="custom-file-upload-error">{error}</div> : null}
    </div>
  );
}

/**
 * Layout for the phone country selector in the admin preview. The storefront
 * stylesheet (extensions/registration-form/assets/registration-form.css) is not
 * loaded here, so these rules mirror its phone-country rules and are scoped to
 * `.approvefy-preview-phone` so they cannot leak into the admin UI.
 */
export const PREVIEW_PHONE_CSS = `
.approvefy-preview-phone { display: block; width: 100%; min-width: 0; }
.approvefy-preview-phone { position: relative; }
.approvefy-preview-phone .custom-phone-wrapper { display: flex; flex-wrap: nowrap; align-items: stretch; width: 100%; min-width: 0; height: var(--approvefy-control-height, var(--approvefy-input-height, 44px)); min-height: var(--approvefy-control-height, var(--approvefy-input-height, 44px)); border: 1px solid #e2e8f0; border-radius: 8px; background: #ffffff; overflow: hidden; box-sizing: border-box; }
.approvefy-preview-phone.is-open .custom-phone-wrapper { overflow: visible; }
.approvefy-preview-phone .custom-phone-wrapper:focus-within { border-color: #0f172a; box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.08); }
.approvefy-preview-phone .custom-phone-country { position: relative; flex: 0 0 auto; flex-shrink: 0; display: flex; align-items: stretch; min-width: fit-content; }
.approvefy-preview-phone .custom-phone-country-face { display: inline-flex; align-items: center; gap: 6px; height: 100%; min-height: var(--approvefy-control-height, var(--approvefy-input-height, 44px)); padding: 0 10px 0 12px; border-right: 1px solid #e2e8f0; background: #f8fafc; color: #0f172a; pointer-events: none; box-sizing: border-box; min-width: fit-content; max-width: none; }
.approvefy-preview-phone .custom-phone-country-flag { width: 20px; height: 15px; overflow: hidden; border-radius: 2px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
.approvefy-preview-phone .custom-phone-country-flag img { width: 20px; height: 15px; object-fit: cover; display: block; border-radius: 2px; }
.approvefy-preview-phone .custom-phone-country-dial { flex: 0 0 auto; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: visible; text-overflow: clip; max-width: none; min-width: max-content; }
.approvefy-preview-phone .custom-phone-country-chevron { width: 14px; height: 14px; flex-shrink: 0; color: #64748b; opacity: 0.7; }
.approvefy-preview-phone .custom-phone-country-select { position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; margin: 0; padding: 0; min-width: 0; min-height: 0; max-width: none; border: none; background: transparent; color: transparent; opacity: 0; cursor: pointer; appearance: none; -webkit-appearance: none; font: inherit; box-sizing: border-box; box-shadow: none; outline: none; }
.approvefy-preview-phone .custom-phone-wrapper input[type="tel"] { flex: 1 1 auto; min-width: 0; height: var(--approvefy-control-height, var(--approvefy-input-height, 44px)); min-height: var(--approvefy-control-height, var(--approvefy-input-height, 44px)); margin: 0; padding: 0 12px; border: none; outline: none; box-shadow: none; background: transparent; font: inherit; box-sizing: border-box; }
.approvefy-preview-phone .custom-phone-country-list { display: none; position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 40; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.12); }
.approvefy-preview-phone.is-open .custom-phone-country-list { display: block; }
.approvefy-preview-phone .custom-dropdown-list-inner { max-height: 240px; overflow-y: auto; padding: 8px; }
.approvefy-preview-phone .custom-country-select-item { display: flex; align-items: center; gap: 10px; width: 100%; margin: 0; padding: 10px 12px; border: 0; border-radius: 8px; background: transparent; font: inherit; font-size: 13.5px; line-height: 1.4; color: #0f172a; text-align: left; cursor: pointer; box-sizing: border-box; }
.approvefy-preview-phone .custom-country-select-item:hover, .approvefy-preview-phone .custom-country-select-item.active { background: #f1f5f9; }
.approvefy-preview-phone .custom-country-select-flag { width: 20px; height: 15px; object-fit: cover; border-radius: 2px; display: block; }
.approvefy-preview-phone .custom-country-select-item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

function PreviewPhone({
  phoneCountryCode,
  shopCountryCode,
  phoneDialByCode,
  phoneFlagCdn = "https://flagcdn.com/24x18/",
  placeholder,
  phoneWrapperStyle,
  phoneInputStyle,
  countryOptions,
  countrySelectAriaLabel = "Select country",
  phoneInputAriaLabel = "Phone number",
}: {
  phoneCountryCode?: string;
  shopCountryCode: string;
  phoneDialByCode: Record<string, string>;
  phoneFlagCdn?: string;
  placeholder: string;
  phoneWrapperStyle?: CSSProperties;
  phoneInputStyle?: CSSProperties;
  countryOptions: CountryOption[];
  countrySelectAriaLabel?: string;
  phoneInputAriaLabel?: string;
}) {
  const initial = (phoneCountryCode || shopCountryCode || "US").toUpperCase();
  const [code, setCode] = useState(initial);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dial = phoneDialByCode[code] ?? "+1";

  useEffect(() => {
    setCode((phoneCountryCode || shopCountryCode || "US").toUpperCase());
  }, [phoneCountryCode, shopCountryCode]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const phoneCountries = useMemo(() => {
    const byLabel = (a: { label: string }, b: { label: string }) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    const fromDial = Object.keys(phoneDialByCode).map((cc) => {
      const dial = phoneDialByCode[cc] ?? "";
      const name =
        countryOptions.find((c) => c.value === cc)?.label || cc;
      return { value: cc, label: `${name} (${dial})` };
    });
    if (fromDial.length) return fromDial.sort(byLabel);
    return countryOptions
      .map((c) => ({
        value: c.value,
        label: `${c.label || c.value} (${phoneDialByCode[c.value] ?? ""})`,
      }))
      .sort(byLabel);
  }, [phoneDialByCode, countryOptions]);

  return (
    <div
      ref={rootRef}
      className={`custom-phone-field approvefy-preview-phone${open ? " is-open" : ""}`}
    >
      <style dangerouslySetInnerHTML={{ __html: PREVIEW_PHONE_CSS }} />
      <div className="custom-phone-wrapper" style={phoneWrapperStyle}>
        <div className="custom-phone-country">
          <div className="custom-phone-country-face" aria-hidden="true">
            <span className="custom-phone-country-flag">
              <img src={`${phoneFlagCdn}${code.toLowerCase()}.png`} alt="" />
            </span>
            <span className="custom-phone-country-dial">{dial}</span>
            <svg className="custom-phone-country-chevron" viewBox="0 0 20 20" aria-hidden="true">
              <path
                fill="currentColor"
                d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"
              />
            </svg>
          </div>
          <select
            className="custom-phone-country-select"
            aria-label={countrySelectAriaLabel}
            aria-expanded={open}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onMouseDown={(e) => {
              e.preventDefault();
              setOpen((v) => !v);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
              }
            }}
          >
            {phoneCountries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          aria-label={phoneInputAriaLabel}
          placeholder={placeholder}
          style={phoneInputStyle}
        />
      </div>
      {open ? (
        <div className="custom-phone-country-list" role="listbox">
          <div className="custom-dropdown-list-inner">
            {phoneCountries.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`custom-country-select-item${c.value === code ? " active" : ""}`}
                role="option"
                aria-selected={c.value === code}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setCode(c.value);
                  setOpen(false);
                }}
              >
                <img
                  className="custom-country-select-flag"
                  src={`${phoneFlagCdn}${c.value.toLowerCase()}.png`}
                  alt=""
                />
                <span className="custom-country-select-item-name">{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PreviewCtiDynamicField({
  field,
  theme,
}: {
  field: CompanyTaxCustomField;
  theme: LivePreviewTheme;
}) {
  const label = field.label || "Field";
  const ph =
    field.placeholder === ""
      ? ""
      : field.placeholder?.trim() || label;
  return (
    <div className="custom-form-field field-w-100" data-cti-field="true">
      <FieldLabel label={label} required={field.required} theme={theme} />
      <HelpText text={field.helpText} theme={theme} />
      {field.type === "textarea" ? (
        <textarea rows={3} placeholder={ph} style={theme.inputStyle} />
      ) : (
        <input
          type={field.type === "number" ? "number" : "text"}
          placeholder={ph}
          style={theme.inputStyle}
        />
      )}
    </div>
  );
}

function PreviewCtiTextField({
  label,
  required,
  placeholder,
  theme,
  className,
}: {
  label: string;
  required?: boolean;
  placeholder: string;
  theme: LivePreviewTheme;
  className: string;
}) {
  return (
    <div className={className}>
      <FieldLabel label={label} required={required} theme={theme} />
      <input type="text" placeholder={placeholder} style={theme.inputStyle} />
    </div>
  );
}

function PreviewCompanyTaxInformation({
  field,
  shopCountryCode,
  countryOptions,
  theme,
}: {
  field: LivePreviewFormField;
  shopCountryCode: string;
  countryOptions: CountryOption[];
  theme: LivePreviewTheme;
}) {
  const cfg = useMemo(
    () =>
      sanitizeCompanyTaxInformationConfig(
        field.companyTaxInformation ?? { address: {}, showCompany: true, countries: [] },
      ),
    [field.companyTaxInformation],
  );

  const configuredCodes = useMemo(
    () =>
      cfg.countries
        .map((c) => String(c.countryCode || "").toUpperCase())
        .filter(Boolean),
    [cfg.countries],
  );

  const selectOptions = useMemo(() => {
    if (cfg.address.showAllCountries) return countryOptions;
    if (configuredCodes.length === 0) return countryOptions;
    const set = new Set(configuredCodes);
    const filtered = countryOptions.filter((o) => set.has(o.value));
    return filtered.length ? filtered : countryOptions;
  }, [cfg.address.showAllCountries, configuredCodes, countryOptions]);

  const defaultCountry =
    configuredCodes[0] ||
    (shopCountryCode && selectOptions.some((o) => o.value === shopCountryCode.toUpperCase())
      ? shopCountryCode.toUpperCase()
      : selectOptions[0]?.value) ||
    "";

  const [country, setCountry] = useState(defaultCountry);

  useEffect(() => {
    setCountry((prev) => {
      if (prev && selectOptions.some((o) => o.value === prev)) return prev;
      return defaultCountry;
    });
  }, [defaultCountry, selectOptions]);

  const matchFields = useMemo(() => {
    const match = cfg.countries.find(
      (c) => String(c.countryCode || "").toUpperCase() === country.toUpperCase(),
    );
    return match?.fields ?? [];
  }, [cfg.countries, country]);

  return (
    <div
      className="custom-form-field field-w-100 company-tax-information-block"
      data-field-type="company_tax_information"
      data-cti-address-enabled={cfg.address.enabled ? "true" : "false"}
      data-cti-country-source={cfg.address.countrySource}
      data-cti-show-company={cfg.showCompany ? "true" : "false"}
    >
      <HelpText text={field.helpText} theme={theme} />

      {cfg.showCompany ? (
        <PreviewCtiTextField
          className="custom-form-field field-w-100 company-tax-company-field"
          label="Company"
          required
          placeholder="Company"
          theme={theme}
        />
      ) : null}

      {cfg.address.enabled ? (
        <div className="company-tax-address-fields form-fields-grid">
          <PreviewCtiTextField
            className="custom-form-field field-w-100"
            label="Address Line 1"
            required
            placeholder="Address Line 1"
            theme={theme}
          />
          <PreviewCtiTextField
            className="custom-form-field field-w-100"
            label="Address Line 2"
            placeholder="Address Line 2"
            theme={theme}
          />
          <PreviewCtiTextField
            className="custom-form-field field-w-50"
            label="City"
            required
            placeholder="City"
            theme={theme}
          />
          <PreviewCtiTextField
            className="custom-form-field field-w-50"
            label="Postal Code"
            required={!isPostalCodeOptionalForCountry(country, { compositeBlock: true })}
            placeholder="Postal Code"
            theme={theme}
          />
        </div>
      ) : null}

      <div className="company-tax-country-field">
        <div className="custom-form-field field-w-100">
          <FieldLabel label="Country" required theme={theme} />
          <select
            className="custom-country-select"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            style={theme.inputStyle}
          >
            <option value="">Select country</option>
            {selectOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {country && matchFields.length > 0 ? (
        <div className="company-tax-dynamic-fields" data-cti-dynamic="true">
          {matchFields.map((f) => (
            <PreviewCtiDynamicField key={f.id || f.key || f.label} field={f} theme={theme} />
          ))}
        </div>
      ) : country && configuredCodes.length > 0 ? (
        <p className="custom-help-text">No tax fields configured for this country.</p>
      ) : null}
    </div>
  );
}

function getInputType(fieldType: string) {
  const map: Record<string, string> = {
    first_name: "text",
    last_name: "text",
    text: "text",
    email: "email",
    password: "password",
    phone: "tel",
    number: "number",
    url: "url",
    company: "text",
    company_id: "text",
    tax_id: "text",
    date: "date",
    textarea: "text",
    file_upload: "file",
    address: "text",
    address1: "text",
    zip_code: "text",
    city: "text",
    state: "text",
    country: "text",
  };
  return map[fieldType] || "text";
}

function getPreviewTextPlaceholder(field: LivePreviewFormField) {
  if (field.placeholderEmpty === true || field.placeholder === "") return "";
  if (field.placeholder?.trim()) return field.placeholder.trim();
  const formatPh = getTextFormatPlaceholder(field.textFormat ?? "text");
  const type = (field.type || "").toLowerCase();
  if (formatPh && (type === "text" || type === "textarea")) return formatPh;
  if (type === "address" || type === "address1") return "Enter Address";
  return field.label ? `Enter ${field.label}` : "";
}

export function FormBuilderLivePreviewField({
  field,
  index,
  shopCountryCode,
  countryOptions = [],
  phoneDialByCode = {},
  phoneFlagCdn = "https://flagcdn.com/24x18/",
  dateFormatPlaceholders = {},
  theme,
  previewValue,
  fieldKey,
  onPreviewValueChange,
}: Props) {
  const rawType = (field.type || "").toLowerCase();
  const type = rawType === "address1" || rawType === "address_1" ? "address" : rawType;
  const widthClass = `field-w-${field.width ?? "100"}`;
  const emitPreview = (value: string) => {
    if (fieldKey && onPreviewValueChange) onPreviewValueChange(fieldKey, value);
  };
  const preferredCountry = useMemo(() => {
    const preferred = String(field.phoneCountryCode || shopCountryCode || "")
      .trim()
      .toUpperCase();
    return countryOptions.some((o) => o.value === preferred) ? preferred : "";
  }, [field.phoneCountryCode, shopCountryCode, countryOptions]);

  useEffect(() => {
    if (type === "country" && previewValue === undefined && preferredCountry) {
      if (fieldKey && onPreviewValueChange) onPreviewValueChange(fieldKey, preferredCountry);
    }
  }, [type, previewValue, preferredCountry, fieldKey, onPreviewValueChange]);

  const selectedCheckboxValues = useMemo(() => {
    if (!previewValue || !previewValue.trim()) return [];
    const trimmed = previewValue.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x ?? "").trim()).filter(Boolean);
        }
      } catch {
        // ignore invalid JSON
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [previewValue]);

  if (type === "heading") {
    return (
      <div className={`custom-form-field custom-form-heading ${widthClass}`}>
        <div
          className={
            field.headingLevel === "h2"
              ? "custom-heading-h2"
              : field.headingLevel === "h4"
                ? "custom-heading-h4"
                : "custom-heading-h3"
          }
          style={{ color: theme.headingColor }}
        >
          {field.label || "Heading"}
        </div>
        <HelpText text={field.helpText} theme={theme} />
      </div>
    );
  }

  if (type === "company_tax_information") {
    return (
      <PreviewCompanyTaxInformation
        field={field}
        shopCountryCode={shopCountryCode}
        countryOptions={countryOptions}
        theme={theme}
      />
    );
  }

  return (
    <div className={`custom-form-field ${widthClass}`}>
      <FieldLabel label={field.label} required={field.required} theme={theme} />
      <HelpText text={field.helpText} theme={theme} />

      {type === "phone" ? (
        <PreviewPhone
          phoneCountryCode={field.phoneCountryCode}
          shopCountryCode={shopCountryCode}
          phoneDialByCode={phoneDialByCode}
          phoneFlagCdn={phoneFlagCdn}
          placeholder={
            field.placeholderEmpty === true || field.placeholder === ""
              ? ""
              : field.placeholder || "Phone number"
          }
          phoneWrapperStyle={theme.phoneWrapperStyle}
          phoneInputStyle={theme.phoneInputStyle}
          countryOptions={countryOptions}
        />
      ) : type === "file_upload" ? (
        <PreviewFileUpload
          maxCount={field.maxFileCount ?? 1}
          maxMb={field.maxFileSizeMb ?? 5}
        />
      ) : type === "dropdown" ? (
        <PreviewDropdown
          options={
            livePreviewOptionLabels(field.options).length
              ? livePreviewOptionLabels(field.options)
              : ["Option 1", "Option 2"]
          }
          placeholder={field.placeholder || "Select..."}
          onValueChange={emitPreview}
        />
      ) : type === "country" ? (
        <select
          className="custom-country-select"
          key={`preview-country-${fieldKey || index}-${field.phoneCountryCode || shopCountryCode || "none"}`}
          value={previewValue !== undefined ? previewValue : preferredCountry}
          style={theme.inputStyle}
          onChange={(e) => emitPreview(e.target.value)}
        >
          <option value="">Select country</option>
          {countryOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : type === "radio" ? (
        <div className="custom-options-group">
          {(livePreviewOptionLabels(field.options).length
            ? livePreviewOptionLabels(field.options)
            : ["Option 1", "Option 2"]
          ).map((opt, j) => (
            <label key={j} className="custom-radio-item">
              <input
                type="radio"
                name={`preview-r-${fieldKey || index}`}
                value={opt}
                {...(previewValue !== undefined ? { checked: previewValue === opt } : {})}
                onChange={() => emitPreview(opt)}
              />
              <span className="custom-option-label-text">{opt}</span>
            </label>
          ))}
        </div>
      ) : type === "checkbox" ? (
        <s-stack gap="small-200">
          {(livePreviewOptionLabels(field.options).length
            ? livePreviewOptionLabels(field.options)
            : ["Option 1", "Option 2"]
          ).map((opt, j) => {
            const isChecked = selectedCheckboxValues.includes(opt);
            return (
              <s-checkbox
                key={j}
                label={opt}
                checked={isChecked}
                onChange={(e: Event) => {
                  const nextChecked = readPolarisCheckboxChecked(e);
                  const next = nextChecked
                    ? [...selectedCheckboxValues.filter((x) => x !== opt), opt]
                    : selectedCheckboxValues.filter((x) => x !== opt);
                  emitPreview(next.length ? JSON.stringify(next) : "");
                }}
              />
            );
          })}
        </s-stack>
      ) : type === "newsletter" ? (
        <s-stack gap="small-200">
          {normalizeNewsletterChannelOrder(field.newsletterChannelOrder).map((channel) => {
            const channels = normalizeNewsletterChannelEnabled(field.newsletterChannels);
            if (!channels[channel]) return null;
            const labelsByChannel = resolveNewsletterLabelsByChannel(
              normalizeNewsletterChannelOrder(field.newsletterChannelOrder),
              livePreviewOptionLabels(field.options),
            );
            return <s-checkbox key={channel} label={labelsByChannel[channel]} />;
          })}
        </s-stack>
      ) : type === "textarea" ? (
        <textarea
          rows={4}
          placeholder={getPreviewTextPlaceholder(field)}
          style={theme.inputStyle}
          onChange={(e) => emitPreview(e.target.value)}
        />
      ) : type === "password" ? (
        <input
          type="password"
          autoComplete="new-password"
          placeholder={
            field.placeholderEmpty === true || field.placeholder === ""
              ? ""
              : field.placeholder || `Enter ${field.label}`
          }
          style={theme.inputStyle}
        />
      ) : type === "date" && field.dateFormat ? (
        <input
          type="text"
          placeholder={
            field.placeholderEmpty === true || field.placeholder === ""
              ? ""
              : field.placeholder ||
                dateFormatPlaceholders[field.dateFormat] ||
                "YYYY-MM-DD"
          }
          style={theme.inputStyle}
          onChange={(e) => emitPreview(e.target.value)}
        />
      ) : (
        <input
          type={getInputType(field.type)}
          placeholder={getPreviewTextPlaceholder(field)}
          style={theme.inputStyle}
          onChange={(e) => emitPreview(e.target.value)}
          onBlur={(e) => {
            if (type !== "zip_code") return;
            const zipCheck = validateInternationalPostalCode(
              e.currentTarget.value,
              shopCountryCode,
            );
            e.currentTarget.setCustomValidity(zipCheck.ok ? "" : zipCheck.message);
          }}
        />
      )}
      {type === "address" && field.addressAutocomplete === true ? (
        <p className="custom-help-text">
          Address suggestions appear on the storefront. Manual entry stays available.
        </p>
      ) : null}
    </div>
  );
}
