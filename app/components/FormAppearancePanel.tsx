import {
    useMemo,
    memo,
    useState,
    type Dispatch,
    type SetStateAction,
} from "react";
import { SettingsCollapsibleSection } from "./SettingsCollapsibleSection";
import {
    APPEARANCE_TEMPLATES,
    getAppearanceTemplate,
    getAppearanceTemplateId,
    type AppearanceTemplateId,
} from "../lib/appearance-templates";
import {
    normalizeThemeSettings,
    THEME_DEFAULTS,
    type ThemeSettings,
    type TextAlignOption,
    type AppearanceMode,
    type SpacingDensity,
    type CardLayout,
    type CardShadowOption,
    type InputBorderStyle,
    type ButtonWidthOption,
    type ButtonStyleOption,
} from "../lib/theme-settings";
import {
    readPolarisFieldValue as readSelectValue,
    readPolarisCheckboxChecked as readCheckboxChecked,
} from "../lib/polaris-field-events";

export { readSelectValue, readCheckboxChecked };

const STOREFRONT_TEXT_ALIGN_OPTIONS: { label: string; value: TextAlignOption }[] = [
    { label: "Left", value: "left" },
    { label: "Center", value: "center" },
    { label: "Right", value: "right" },
];

const SYSTEM_FONT_VALUE =
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const FONT_FAMILY_OPTIONS: { label: string; value: string }[] = [
    { label: "System (Shopify default)", value: SYSTEM_FONT_VALUE },
    {
        label: "Arial",
        value: 'Arial, Helvetica, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Helvetica",
        value: 'Helvetica, Arial, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Verdana",
        value: 'Verdana, Geneva, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Tahoma",
        value: 'Tahoma, Geneva, Verdana, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Open Sans",
        value: '"Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Roboto",
        value: '"Roboto", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Lato",
        value: '"Lato", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Montserrat",
        value: '"Montserrat", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    {
        label: "Poppins",
        value: '"Poppins", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
];

function parseClampedPx(raw: string, min: number, max: number): string | null {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return null;
    return `${Math.min(max, Math.max(min, parsed))}px`;
}

function patchTheme<K extends keyof ThemeSettings>(
    setThemeSettings: Dispatch<SetStateAction<ThemeSettings>>,
    key: K,
    value: ThemeSettings[K],
) {
    setThemeSettings((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }));
}

function ColorPickerField({
    label,
    value,
    onChange,
    helpText,
    disabled,
}: {
    label: string;
    value: string;
    onChange: (val: string) => void;
    helpText?: string;
    disabled?: boolean;
}) {
    const handleValue = (e: Event) => {
        const next = readSelectValue(e);
        onChange(next);
    };

    return (
        <s-color-field
            label={label}
            value={value}
            details={helpText}
            disabled={disabled}
            autocomplete="off"
            onInput={handleValue}
            onChange={handleValue}
        />
    );
}

function PxNumberField({
    id,
    label,
    valuePx,
    min,
    max,
    disabled,
    onPx,
}: {
    id: string;
    label: string;
    valuePx: string;
    min: number;
    max: number;
    disabled?: boolean;
    onPx: (px: string) => void;
}) {
    return (
        <s-number-field
            id={id}
            label={label}
            min={min}
            max={max}
            step={1}
            suffix="px"
            inputMode="numeric"
            value={String(parseInt(valuePx || "0", 10))}
            disabled={disabled}
            onInput={(e) => {
                const raw = readSelectValue(e);
                const px = parseClampedPx(raw, min, max);
                if (px) onPx(px);
            }}
        />
    );
}

const APPEARANCE_GRID =
    "@container (inline-size > 520px) repeat(3, 1fr), @container (inline-size > 280px) 1fr 1fr, 1fr";
const APPEARANCE_GRID_2 =
    "@container (inline-size > 300px) 1fr 1fr, 1fr";
const APPEARANCE_GRID_PAIR =
    "@container (inline-size > 280px) 1fr 1fr, 1fr";
const APPEARANCE_FIELD_GAP = "base";

export type FormAppearancePanelProps = {
    themeSettings: ThemeSettings;
    setThemeSettings: React.Dispatch<React.SetStateAction<ThemeSettings>>;
    customCss: string;
    setCustomCss: (v: string) => void;
    appearanceTemplateId: AppearanceTemplateId;
    setAppearanceTemplateId: Dispatch<SetStateAction<AppearanceTemplateId>>;
    disabled?: boolean;
    saveActionLabel: string;
};

export const FormAppearancePanel = memo(function FormAppearancePanel({
    themeSettings,
    setThemeSettings,
    customCss,
    setCustomCss,
    appearanceTemplateId,
    setAppearanceTemplateId,
    disabled = false,
    saveActionLabel,
}: FormAppearancePanelProps) {
    const [sectionsOpen, setSectionsOpen] = useState({
        appearance: false,
        dimensions: false,
        colours: false,
        typography: false,
        fields: false,
        buttons: false,
        advanced: false,
    });
    const toggleSection = (key: keyof typeof sectionsOpen) => {
        setSectionsOpen((prev) => ({ ...prev, [key]: !prev[key] }));
    };
    const previewTheme = useMemo(() => normalizeThemeSettings(themeSettings), [themeSettings]);
    const isCustom = previewTheme.appearanceMode === "custom";
    const layoutLimited = !isCustom;

    const onAppearanceModeChange = (mode: AppearanceMode) => {
        setThemeSettings((prev) => ({
            ...prev,
            appearanceMode: mode,
            inheritThemeFont: mode === "theme_inherit" ? true : prev.inheritThemeFont,
        }));
        if (mode === "theme_inherit") {
            setCustomCss("");
        }
    };

    const onTemplateSelect = (val: string) => {
        const id = getAppearanceTemplateId(val);
        const tpl = getAppearanceTemplate(id);
        setAppearanceTemplateId(id);
        setThemeSettings({
            ...tpl.theme,
            appearanceMode: "custom",
            inheritThemeFont: false,
        });
        setCustomCss("");
    };

    const resetToThemeDefaults = () => {
        if (
            !window.confirm(
                "Reset appearance to Shopify theme defaults? This clears custom colors and generated CSS until you save.",
            )
        ) {
            return;
        }
        setThemeSettings(THEME_DEFAULTS);
        setCustomCss("");
        setAppearanceTemplateId(getAppearanceTemplateId(undefined));
    };

    const currentFontFamily =
        themeSettings.fontFamily === SYSTEM_FONT_VALUE
            ? SYSTEM_FONT_VALUE
            : themeSettings.fontFamily;

    const colorsDisabled = disabled || !isCustom;
    const cardLayoutDisabled = disabled || layoutLimited;

    return (
        <s-stack gap="base">
            <SettingsCollapsibleSection
                id="fb-appearance-mode-section"
                heading="Appearance"
                subheading={`Controls how the registration form looks on your storefront. Click ${saveActionLabel} to publish.`}
                open={sectionsOpen.appearance}
                onToggle={() => toggleSection("appearance")}
                accessory={
                    <s-button
                        type="button"
                        variant="secondary"
                        disabled={disabled}
                        onClick={resetToThemeDefaults}
                    >
                        Reset to theme defaults
                    </s-button>
                }
            >
                <s-select
                    id="fb-appearance-mode"
                    label="Appearance mode"
                    value={previewTheme.appearanceMode}
                    disabled={disabled}
                    onChange={(e) => {
                        const mode = readSelectValue(e) as AppearanceMode;
                        if (!mode) return;
                        onAppearanceModeChange(mode);
                    }}
                >
                    <s-option value="theme_inherit">Use Shopify theme appearance</s-option>
                    <s-option value="custom">Custom appearance</s-option>
                </s-select>
            </SettingsCollapsibleSection>

            <SettingsCollapsibleSection
                id="fb-appearance-dimensions"
                heading="Form dimensions"
                open={sectionsOpen.dimensions}
                onToggle={() => toggleSection("dimensions")}
            >
                <s-query-container>
                    <s-grid gridTemplateColumns={APPEARANCE_GRID} gap={APPEARANCE_FIELD_GAP}>
                        <PxNumberField
                            id="fb-appearance-container-max-width"
                            label="Max width"
                            valuePx={previewTheme.containerMaxWidth}
                            min={320}
                            max={1500}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "containerMaxWidth", px)}
                        />
                        <s-select
                            label="Field spacing"
                            value={previewTheme.spacingDensity}
                            disabled={disabled}
                            onChange={(e) => {
                                const spacingDensity = readSelectValue(e) as SpacingDensity;
                                if (!spacingDensity) return;
                                patchTheme(setThemeSettings, "spacingDensity", spacingDensity);
                            }}
                        >
                            <s-option value="comfortable">Comfortable</s-option>
                            <s-option value="compact">Compact</s-option>
                        </s-select>
                        <s-select
                            label="Card layout"
                            value={previewTheme.cardLayout}
                            disabled={cardLayoutDisabled}
                            onChange={(e) => {
                                const cardLayout = readSelectValue(e) as CardLayout;
                                if (!cardLayout) return;
                                /* Preserve cardShadow / cardRadius in state so switching back restores them. */
                                patchTheme(setThemeSettings, "cardLayout", cardLayout);
                            }}
                        >
                            <s-option value="card">Card</s-option>
                            <s-option value="borderless">Borderless</s-option>
                        </s-select>
                        {previewTheme.cardLayout === "card" ? (
                            <>
                                <s-select
                                    label="Card shadow"
                                    value={previewTheme.cardShadow}
                                    disabled={cardLayoutDisabled}
                                    onChange={(e) => {
                                        const cardShadow = readSelectValue(e) as CardShadowOption;
                                        if (!cardShadow) return;
                                        patchTheme(setThemeSettings, "cardShadow", cardShadow);
                                    }}
                                >
                                    <s-option value="none">None</s-option>
                                    <s-option value="soft">Soft</s-option>
                                    <s-option value="medium">Medium</s-option>
                                </s-select>
                                <PxNumberField
                                    id="fb-appearance-card-radius"
                                    label="Card radius"
                                    valuePx={previewTheme.cardRadius}
                                    min={0}
                                    max={32}
                                    disabled={cardLayoutDisabled}
                                    onPx={(px) => patchTheme(setThemeSettings, "cardRadius", px)}
                                />
                            </>
                        ) : null}
                        <PxNumberField
                            id="fb-appearance-card-padding"
                            label="Card padding"
                            valuePx={previewTheme.cardPadding}
                            min={12}
                            max={64}
                            disabled={cardLayoutDisabled}
                            onPx={(px) => patchTheme(setThemeSettings, "cardPadding", px)}
                        />
                    </s-grid>
                </s-query-container>
            </SettingsCollapsibleSection>

            {isCustom ? (
                <SettingsCollapsibleSection
                    id="fb-appearance-colours"
                    heading="Colours"
                    open={sectionsOpen.colours}
                    onToggle={() => toggleSection("colours")}
                >
                    <s-query-container>
                        <s-grid gridTemplateColumns={APPEARANCE_GRID_2} gap={APPEARANCE_FIELD_GAP}>
                            <ColorPickerField
                                label="Card background"
                                value={themeSettings.cardBg}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, cardBg: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Card border"
                                value={themeSettings.cardBorder}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, cardBorder: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Card text"
                                value={themeSettings.cardText}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, cardText: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Heading"
                                value={themeSettings.headingColor}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, headingColor: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Description"
                                value={themeSettings.formDescriptionColor}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, formDescriptionColor: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Labels"
                                value={themeSettings.labelColor}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, labelColor: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Input background"
                                value={themeSettings.inputBg}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, inputBg: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Input text"
                                value={themeSettings.inputText}
                                onChange={(val) => setThemeSettings((prev) => ({ ...prev, inputText: val }))}
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Input border"
                                value={themeSettings.inputBorder}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, inputBorder: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Accent"
                                value={themeSettings.accentColor}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, accentColor: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Button background"
                                value={themeSettings.primaryButtonBg}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, primaryButtonBg: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Button text"
                                value={themeSettings.primaryButtonText}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, primaryButtonText: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Error"
                                value={themeSettings.errorColor}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, errorColor: val }))
                                }
                                disabled={colorsDisabled}
                            />
                            <ColorPickerField
                                label="Success"
                                value={themeSettings.successColor}
                                onChange={(val) =>
                                    setThemeSettings((prev) => ({ ...prev, successColor: val }))
                                }
                                disabled={colorsDisabled}
                            />
                        </s-grid>
                    </s-query-container>
                </SettingsCollapsibleSection>
            ) : (
                <s-banner tone="info">
                    <s-paragraph>
                        Color controls are hidden while using Shopify theme appearance. Switch to custom
                        appearance to override palette values.
                    </s-paragraph>
                </s-banner>
            )}

            <SettingsCollapsibleSection
                id="fb-appearance-typography"
                heading="Typography"
                open={sectionsOpen.typography}
                onToggle={() => toggleSection("typography")}
            >
                <s-stack gap="base">
                    <s-checkbox
                        label="Inherit font from Shopify theme"
                        checked={previewTheme.inheritThemeFont}
                        disabled={disabled || previewTheme.appearanceMode === "theme_inherit"}
                        onChange={(e) => {
                            const inheritThemeFont = readCheckboxChecked(e);
                            patchTheme(setThemeSettings, "inheritThemeFont", inheritThemeFont);
                        }}
                    />
                    {!previewTheme.inheritThemeFont || isCustom ? (
                        <s-select
                            id="fb-appearance-font-family"
                            label="Font family"
                            disabled={disabled || previewTheme.inheritThemeFont}
                            value={currentFontFamily}
                            onChange={(e) => {
                                const fontFamily = readSelectValue(e);
                                if (!fontFamily) return;
                                patchTheme(setThemeSettings, "fontFamily", fontFamily);
                            }}
                        >
                            {FONT_FAMILY_OPTIONS.map((opt) => (
                                <s-option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </s-option>
                            ))}
                        </s-select>
                    ) : null}
                    <s-query-container>
                        <s-grid gridTemplateColumns={APPEARANCE_GRID} gap={APPEARANCE_FIELD_GAP}>
                            <PxNumberField
                                id="fb-appearance-form-title-size"
                                label="Heading size"
                                valuePx={previewTheme.formTitleFontSize}
                                min={14}
                                max={48}
                                disabled={disabled}
                                onPx={(px) =>
                                    setThemeSettings((prev) => ({ ...prev, formTitleFontSize: px }))
                                }
                            />
                            <PxNumberField
                                id="fb-appearance-form-description-size"
                                label="Description size"
                                valuePx={previewTheme.formDescriptionFontSize}
                                min={12}
                                max={24}
                                disabled={disabled}
                                onPx={(px) =>
                                    setThemeSettings((prev) => ({
                                        ...prev,
                                        formDescriptionFontSize: px,
                                    }))
                                }
                            />
                            <PxNumberField
                                id="fb-appearance-label-size"
                                label="Label size"
                                valuePx={previewTheme.labelFontSize}
                                min={11}
                                max={20}
                                disabled={disabled}
                                onPx={(px) => setThemeSettings((prev) => ({ ...prev, labelFontSize: px }))}
                            />
                            <PxNumberField
                                id="fb-appearance-input-size"
                                label="Input size"
                                valuePx={previewTheme.inputFontSize}
                                min={10}
                                max={24}
                                disabled={disabled}
                                onPx={(px) => setThemeSettings((prev) => ({ ...prev, inputFontSize: px }))}
                            />
                            <PxNumberField
                                id="fb-appearance-button-font-size"
                                label="Button size"
                                valuePx={previewTheme.buttonFontSize}
                                min={10}
                                max={24}
                                disabled={disabled}
                                onPx={(px) =>
                                    setThemeSettings((prev) => ({ ...prev, buttonFontSize: px }))
                                }
                            />
                        </s-grid>
                    </s-query-container>
                    <s-text type="strong">Desktop alignment</s-text>
                    <s-query-container>
                        <s-grid gridTemplateColumns={APPEARANCE_GRID_PAIR} gap={APPEARANCE_FIELD_GAP}>
                            <s-select
                                label="Heading"
                                value={themeSettings.formTitleTextAlign}
                                disabled={disabled}
                                onChange={(e) => {
                                    const formTitleTextAlign = readSelectValue(e) as TextAlignOption;
                                    if (!formTitleTextAlign) return;
                                    patchTheme(setThemeSettings, "formTitleTextAlign", formTitleTextAlign);
                                }}
                            >
                                {STOREFRONT_TEXT_ALIGN_OPTIONS.map((opt) => (
                                    <s-option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </s-option>
                                ))}
                            </s-select>
                            <s-select
                                label="Description"
                                value={themeSettings.formDescriptionTextAlign}
                                disabled={disabled}
                                onChange={(e) => {
                                    const formDescriptionTextAlign =
                                        readSelectValue(e) as TextAlignOption;
                                    if (!formDescriptionTextAlign) return;
                                    patchTheme(
                                        setThemeSettings,
                                        "formDescriptionTextAlign",
                                        formDescriptionTextAlign,
                                    );
                                }}
                            >
                                {STOREFRONT_TEXT_ALIGN_OPTIONS.map((opt) => (
                                    <s-option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </s-option>
                                ))}
                            </s-select>
                        </s-grid>
                    </s-query-container>
                    <s-text type="strong">Mobile alignment</s-text>
                    <s-query-container>
                        <s-grid gridTemplateColumns={APPEARANCE_GRID_PAIR} gap={APPEARANCE_FIELD_GAP}>
                            <s-select
                                label="Heading"
                                value={themeSettings.formTitleTextAlignMobile}
                                disabled={disabled}
                                onChange={(e) => {
                                    const formTitleTextAlignMobile =
                                        readSelectValue(e) as TextAlignOption;
                                    if (!formTitleTextAlignMobile) return;
                                    patchTheme(
                                        setThemeSettings,
                                        "formTitleTextAlignMobile",
                                        formTitleTextAlignMobile,
                                    );
                                }}
                            >
                                {STOREFRONT_TEXT_ALIGN_OPTIONS.map((opt) => (
                                    <s-option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </s-option>
                                ))}
                            </s-select>
                            <s-select
                                label="Description"
                                value={themeSettings.formDescriptionTextAlignMobile}
                                disabled={disabled}
                                onChange={(e) => {
                                    const formDescriptionTextAlignMobile =
                                        readSelectValue(e) as TextAlignOption;
                                    if (!formDescriptionTextAlignMobile) return;
                                    patchTheme(
                                        setThemeSettings,
                                        "formDescriptionTextAlignMobile",
                                        formDescriptionTextAlignMobile,
                                    );
                                }}
                            >
                                {STOREFRONT_TEXT_ALIGN_OPTIONS.map((opt) => (
                                    <s-option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </s-option>
                                ))}
                            </s-select>
                        </s-grid>
                    </s-query-container>
                </s-stack>
            </SettingsCollapsibleSection>

            <SettingsCollapsibleSection
                id="fb-appearance-fields"
                heading="Fields"
                open={sectionsOpen.fields}
                onToggle={() => toggleSection("fields")}
            >
                <s-query-container>
                    <s-grid gridTemplateColumns={APPEARANCE_GRID} gap={APPEARANCE_FIELD_GAP}>
                        <PxNumberField
                            id="fb-appearance-input-height"
                            label="Input height"
                            valuePx={previewTheme.inputHeight}
                            min={32}
                            max={56}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "inputHeight", px)}
                        />
                        <PxNumberField
                            id="fb-appearance-input-radius"
                            label="Input radius"
                            valuePx={previewTheme.inputRadius}
                            min={0}
                            max={24}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "inputRadius", px)}
                        />
                        <PxNumberField
                            id="fb-appearance-input-border-width"
                            label="Border width"
                            valuePx={previewTheme.inputBorderWidth}
                            min={0}
                            max={4}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "inputBorderWidth", px)}
                        />
                        <s-select
                            label="Border style"
                            value={previewTheme.inputBorderStyle}
                            disabled={disabled}
                            onChange={(e) => {
                                const inputBorderStyle = readSelectValue(e) as InputBorderStyle;
                                if (!inputBorderStyle) return;
                                patchTheme(setThemeSettings, "inputBorderStyle", inputBorderStyle);
                            }}
                        >
                            <s-option value="solid">Solid</s-option>
                            <s-option value="underline">Underline</s-option>
                        </s-select>
                    </s-grid>
                </s-query-container>
            </SettingsCollapsibleSection>

            <SettingsCollapsibleSection
                id="fb-appearance-buttons"
                heading="Buttons"
                open={sectionsOpen.buttons}
                onToggle={() => toggleSection("buttons")}
            >
                <s-query-container>
                    <s-grid gridTemplateColumns={APPEARANCE_GRID} gap={APPEARANCE_FIELD_GAP}>
                        <s-select
                            label="Button style"
                            value={previewTheme.buttonStyle}
                            disabled={disabled}
                            onChange={(e) => {
                                const buttonStyle = readSelectValue(e) as ButtonStyleOption;
                                if (!buttonStyle) return;
                                patchTheme(setThemeSettings, "buttonStyle", buttonStyle);
                            }}
                        >
                            <s-option value="solid">Solid</s-option>
                            <s-option value="outline">Outline</s-option>
                        </s-select>
                        <PxNumberField
                            id="fb-appearance-button-height"
                            label="Button height"
                            valuePx={previewTheme.buttonHeight}
                            min={32}
                            max={56}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "buttonHeight", px)}
                        />
                        <PxNumberField
                            id="fb-appearance-button-radius"
                            label="Button radius"
                            valuePx={previewTheme.buttonRadius}
                            min={0}
                            max={40}
                            disabled={disabled}
                            onPx={(px) => patchTheme(setThemeSettings, "buttonRadius", px)}
                        />
                        <s-select
                            label="Button width"
                            value={previewTheme.buttonWidth}
                            disabled={disabled}
                            onChange={(e) => {
                                const buttonWidth = readSelectValue(e) as ButtonWidthOption;
                                if (!buttonWidth) return;
                                patchTheme(setThemeSettings, "buttonWidth", buttonWidth);
                            }}
                        >
                            <s-option value="full">Full width</s-option>
                            <s-option value="auto">Auto</s-option>
                        </s-select>
                    </s-grid>
                </s-query-container>
            </SettingsCollapsibleSection>

            <SettingsCollapsibleSection
                id="fb-appearance-advanced"
                heading="Advanced"
                subheading="Templates and raw CSS"
                open={sectionsOpen.advanced}
                onToggle={() => toggleSection("advanced")}
            >
                {isCustom ? (
                    <s-select
                        id="fb-appearance-template"
                        label="Template"
                        value={getAppearanceTemplateId(appearanceTemplateId)}
                        disabled={disabled}
                        onChange={(e) => {
                            const val = readSelectValue(e);
                            if (!val) return;
                            onTemplateSelect(val);
                        }}
                    >
                        {APPEARANCE_TEMPLATES.map((tpl) => (
                            <s-option key={tpl.id} value={tpl.id}>
                                {tpl.label}
                            </s-option>
                        ))}
                    </s-select>
                ) : (
                    <s-paragraph color="subdued">
                        Appearance templates apply custom palettes. Switch to custom appearance to
                        use templates.
                    </s-paragraph>
                )}
                <s-text-area
                    label="Custom CSS"
                    labelAccessibilityVisibility="exclusive"
                    value={customCss}
                    rows={6}
                    autocomplete="off"
                    disabled={disabled}
                    details="Leave empty to use auto-generated CSS from the controls above. Non-empty text is saved as-is."
                    onInput={(e) => {
                        const next = readSelectValue(e);
                        setCustomCss(next);
                    }}
                />
            </SettingsCollapsibleSection>
        </s-stack>
    );
});
