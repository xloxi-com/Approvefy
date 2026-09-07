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
import { getTextFormatPlaceholder } from "../lib/text-format";
import {
  normalizeNewsletterChannelEnabled,
  normalizeNewsletterChannelOrder,
  resolveNewsletterLabelsByChannel,
  type MarketingChannel,
  type NewsletterChannelEnabled,
} from "../lib/marketing-consent";

export type LivePreviewFormField = {
  label: string;
  type: string;
  required?: boolean;
  helpText?: string;
  placeholder?: string;
  width?: "30" | "50" | "100";
  phoneCountryCode?: string;
  showAllCountries?: boolean;
  options?: string[];
  headingLevel?: "h2" | "h3" | "h4";
  dateFormat?: string;
  textFormat?: string;
  companyTaxInformation?: CompanyTaxInformationConfig;
  maxFileCount?: number;
  maxFileSizeMb?: number;
  newsletterChannels?: NewsletterChannelEnabled;
  newsletterChannelOrder?: MarketingChannel[];
};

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
    <label style={{ fontSize: theme.labelFontSize, color: theme.labelColor }}>
      {label}
      {required ? (
        <span className="required" style={{ color: theme.errorColor }}>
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
}: {
  options: string[];
  placeholder: string;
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

function PreviewPhone({
  phoneCountryCode,
  shopCountryCode,
  phoneDialByCode,
  phoneFlagCdn,
  placeholder,
  phoneWrapperStyle,
  phoneInputStyle,
  countryOptions,
}: {
  phoneCountryCode?: string;
  shopCountryCode: string;
  phoneDialByCode: Record<string, string>;
  phoneFlagCdn: string;
  placeholder: string;
  phoneWrapperStyle?: CSSProperties;
  phoneInputStyle?: CSSProperties;
  countryOptions: CountryOption[];
}) {
  const initial = (phoneCountryCode || shopCountryCode || "US").toUpperCase();
  const [code, setCode] = useState(initial);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dial = phoneDialByCode[code] ?? "+1";

  useEffect(() => {
    setCode((phoneCountryCode || shopCountryCode || "US").toUpperCase());
  }, [phoneCountryCode, shopCountryCode]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const phoneCountries = useMemo(() => {
    const fromDial = Object.keys(phoneDialByCode)
      .sort()
      .map((cc) => ({
        value: cc,
        label: `${phoneDialByCode[cc]} ${cc}`,
      }));
    return fromDial.length ? fromDial : countryOptions;
  }, [phoneDialByCode, countryOptions]);

  return (
    <div className="custom-phone-wrapper" style={phoneWrapperStyle} ref={rootRef}>
      <div className={`custom-phone-country-dropdown${open ? " is-open" : ""}`}>
        <button
          type="button"
          className="custom-phone-country-trigger"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="custom-phone-country-trigger-flag">
            <img src={`${phoneFlagCdn}${code.toLowerCase()}.png`} alt="" />
          </span>
          <span className="custom-phone-country-trigger-text">
            {dial} {code}
          </span>
          <svg className="custom-dropdown-chevron" viewBox="0 0 20 20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M10 13a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4A1 1 0 0 1 10 13z"
            />
          </svg>
        </button>
        {open ? (
          <div className="custom-phone-country-list" role="listbox">
            {phoneCountries.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`custom-phone-country-item${code === c.value ? " is-selected" : ""}`}
                onClick={() => {
                  setCode(c.value);
                  setOpen(false);
                }}
              >
                <span className="custom-phone-country-trigger-flag">
                  <img src={`${phoneFlagCdn}${c.value.toLowerCase()}.png`} alt="" />
                </span>
                <span>{phoneDialByCode[c.value] ?? ""} {c.value}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <input type="tel" placeholder={placeholder} style={phoneInputStyle} />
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
  const ph = field.placeholder?.trim() || label;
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

  const headingClass =
    field.headingLevel === "h2"
      ? "custom-heading-h2"
      : field.headingLevel === "h4"
        ? "custom-heading-h4"
        : "custom-heading-h3";

  return (
    <div
      className="custom-form-field field-w-100 company-tax-information-block"
      data-field-type="company_tax_information"
    >
      <div className={headingClass} style={{ color: theme.headingColor }}>
        {field.label || "Company Tax Information"}
      </div>
      <HelpText text={field.helpText} theme={theme} />

      {cfg.showCompany ? (
        <div className="custom-form-field field-w-100 company-tax-company-field">
          <FieldLabel label="Company" required theme={theme} />
          <input type="text" placeholder="Company" style={theme.inputStyle} />
        </div>
      ) : null}

      {cfg.address.enabled ? (
        <div className="company-tax-address-fields form-fields-grid">
          <div className="custom-form-field field-w-100">
            <FieldLabel label="Address Line 1" required theme={theme} />
            <input type="text" placeholder="Address Line 1" style={theme.inputStyle} />
          </div>
          <div className="custom-form-field field-w-100">
            <FieldLabel label="Address Line 2" theme={theme} />
            <input type="text" placeholder="Address Line 2" style={theme.inputStyle} />
          </div>
          <div className="custom-form-field field-w-50">
            <FieldLabel label="City" required theme={theme} />
            <input type="text" placeholder="City" style={theme.inputStyle} />
          </div>
          <div className="custom-form-field field-w-50">
            <FieldLabel label="Postal Code" required theme={theme} />
            <input type="text" placeholder="Postal Code" style={theme.inputStyle} />
          </div>
        </div>
      ) : null}

      <div className="company-tax-country-field custom-form-field field-w-100">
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

      <div className="company-tax-dynamic-fields" data-cti-dynamic="true">
        {country && matchFields.length > 0 ? (
          <>
            <div className="custom-heading-h4" style={{ color: theme.headingColor }}>
              {field.label || "Company Tax Information"}
            </div>
            {matchFields.map((f) => (
              <PreviewCtiDynamicField key={f.id || f.key || f.label} field={f} theme={theme} />
            ))}
          </>
        ) : country && configuredCodes.length > 0 ? (
          <p className="custom-help-text" style={{ color: theme.helpColor, margin: 0 }}>
            No tax fields configured for this country.
          </p>
        ) : null}
      </div>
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
    company: "text",
    company_id: "text",
    tax_id: "text",
    date: "date",
    textarea: "text",
    file_upload: "file",
    address: "text",
    zip_code: "text",
    city: "text",
    state: "text",
    country: "text",
  };
  return map[fieldType] || "text";
}

function getPreviewTextPlaceholder(field: LivePreviewFormField) {
  if (field.placeholder?.trim()) return field.placeholder.trim();
  const formatPh = getTextFormatPlaceholder(field.textFormat ?? "text");
  const type = (field.type || "").toLowerCase();
  if (formatPh && (type === "text" || type === "textarea")) return formatPh;
  if (type === "address") return "Enter Address";
  return `Enter ${field.label}`;
}

export function FormBuilderLivePreviewField({
  field,
  index,
  shopCountryCode,
  countryOptions,
  phoneDialByCode,
  phoneFlagCdn = "https://flagcdn.com/24x18/",
  dateFormatPlaceholders = {},
  theme,
}: Props) {
  const type = (field.type || "").toLowerCase();
  const widthClass = `field-w-${field.width ?? "100"}`;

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
          placeholder={field.placeholder || "Phone number"}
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
          options={field.options?.length ? field.options : ["Option 1", "Option 2"]}
          placeholder={field.placeholder || "Select..."}
        />
      ) : type === "country" ? (
        <select className="custom-country-select" defaultValue="" style={theme.inputStyle}>
          <option value="">Select country</option>
          {countryOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : type === "radio" ? (
        <div className="custom-options-group">
          {(field.options || ["Option 1", "Option 2"]).map((opt, j) => (
            <label key={j} className="custom-radio-item">
              <input type="radio" name={`preview-r-${index}`} />
              <span className="custom-option-label-text">{opt}</span>
            </label>
          ))}
        </div>
      ) : type === "checkbox" ? (
        <div className="custom-options-group">
          {(field.options || ["Option 1", "Option 2"]).map((opt, j) => (
            <label key={j} className="custom-checkbox-item">
              <input type="checkbox" />
              <span className="custom-option-label-text">{opt}</span>
            </label>
          ))}
        </div>
      ) : type === "newsletter" ? (
        <div className="custom-options-group">
          {normalizeNewsletterChannelOrder(field.newsletterChannelOrder).map((channel) => {
            const channels = normalizeNewsletterChannelEnabled(field.newsletterChannels);
            if (!channels[channel]) return null;
            const labelsByChannel = resolveNewsletterLabelsByChannel(
              normalizeNewsletterChannelOrder(field.newsletterChannelOrder),
              field.options,
            );
            return (
              <label key={channel} className="custom-checkbox-item">
                <input type="checkbox" />
                <span className="custom-option-label-text">{labelsByChannel[channel]}</span>
              </label>
            );
          })}
        </div>
      ) : type === "textarea" ? (
        <textarea rows={4} placeholder={getPreviewTextPlaceholder(field)} style={theme.inputStyle} />
      ) : type === "password" ? (
        <input
          type="password"
          autoComplete="new-password"
          placeholder={field.placeholder || `Enter ${field.label}`}
          style={theme.inputStyle}
        />
      ) : type === "date" && field.dateFormat ? (
        <input
          type="text"
          placeholder={
            field.placeholder ||
            dateFormatPlaceholders[field.dateFormat] ||
            "YYYY-MM-DD"
          }
          style={theme.inputStyle}
        />
      ) : (
        <input
          type={getInputType(field.type)}
          placeholder={getPreviewTextPlaceholder(field)}
          style={theme.inputStyle}
        />
      )}
    </div>
  );
}
