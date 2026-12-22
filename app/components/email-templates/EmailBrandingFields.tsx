import { useMemo } from "react";
import { useAdminUiLanguage } from "../../lib/use-admin-ui";
import { getEmailManagementUiStrings } from "../../lib/email-management-ui-i18n";
import { isValidHexColor } from "../../lib/email-template-ui";
import {
  brandingFromLayout,
  brandingUsesSavedColors,
  resolveEmailBranding,
  type EmailBranding,
} from "../../lib/email-v2/branding";
import { EMAIL_LAYOUTS, isEmailLayoutId, type EmailLayoutId } from "../../lib/email-v2/layouts";
import { readPolarisFieldValue } from "../../lib/polaris-field-events";

type Props = {
  disabled?: boolean;
  casDraft: Record<string, unknown>;
  shopDisplayName: string;
  onChange: (next: EmailBranding) => void;
  onRequestReset: () => void;
};

const LAYOUT_NAME: Record<EmailLayoutId, keyof ReturnType<typeof getEmailManagementUiStrings>> = {
  minimal: "layoutMinimal",
  modern: "layoutModern",
  corporate: "layoutCorporate",
  elegant: "layoutElegant",
  bold: "layoutBold",
};

/**
 * Shared global branding controls (no full-size preview). Used inside the notification workspace Branding tab.
 */
export function EmailBrandingFields({
  disabled = false,
  casDraft,
  shopDisplayName,
  onChange,
  onRequestReset,
}: Props) {
  const language = useAdminUiLanguage();
  const copy = useMemo(() => getEmailManagementUiStrings(language), [language]);
  const branding = resolveEmailBranding(casDraft, { shopName: shopDisplayName });

  const selectLayout = (layoutId: EmailLayoutId) => {
    if (disabled) return;
    const customized = brandingUsesSavedColors(casDraft);
    if (!customized) {
      const fresh = brandingFromLayout(layoutId, {
        shopName: branding.brandName || shopDisplayName,
        logoUrl: branding.logoUrl,
      });
      onChange({ ...fresh, footerText: branding.footerText });
      return;
    }
    onChange({ ...branding, layoutId });
  };

  const patch = (partial: Partial<EmailBranding>) => onChange({ ...branding, ...partial });

  const patchColor = (
    key: "primaryColor" | "backgroundColor" | "textColor" | "buttonColor" | "buttonTextColor",
    event: Event,
  ) => {
    const value = readPolarisFieldValue(event);
    if (isValidHexColor(value)) patch({ [key]: value });
  };

  return (
    <s-stack gap="small">
      <s-banner tone="info">{copy.brandingSharedNotice}</s-banner>

      <s-select
        label={copy.layoutHeading}
        name="emailLayout"
        value={branding.layoutId}
        disabled={disabled}
        onChange={(event) => {
          const next = readPolarisFieldValue(event);
          if (isEmailLayoutId(next)) selectLayout(next);
        }}
      >
        {EMAIL_LAYOUTS.map((layout) => (
          <s-option key={layout.id} value={layout.id}>
            {copy[LAYOUT_NAME[layout.id]]}
          </s-option>
        ))}
      </s-select>

      <s-text-field
        label={copy.brandName}
        value={branding.brandName}
        disabled={disabled}
        onInput={(event) => patch({ brandName: readPolarisFieldValue(event) })}
      />

      <details open>
        <summary>
          <s-text type="strong">{copy.brandingColorsHeading}</s-text>
        </summary>
        <s-box paddingBlockStart="small">
          <s-query-container>
            <s-grid gridTemplateColumns="@container (inline-size > 360px) 1fr 1fr, 1fr" gap="small">
              <s-color-field
                label={copy.primaryColor}
                value={branding.primaryColor}
                disabled={disabled}
                onChange={(event) => patchColor("primaryColor", event)}
              />
              <s-color-field
                label={copy.backgroundColor}
                value={branding.backgroundColor}
                disabled={disabled}
                onChange={(event) => patchColor("backgroundColor", event)}
              />
              <s-color-field
                label={copy.textColor}
                value={branding.textColor}
                disabled={disabled}
                onChange={(event) => patchColor("textColor", event)}
              />
              <s-color-field
                label={copy.buttonColor}
                value={branding.buttonColor}
                disabled={disabled}
                onChange={(event) => patchColor("buttonColor", event)}
              />
              <s-color-field
                label={copy.buttonTextColor}
                value={branding.buttonTextColor}
                disabled={disabled}
                onChange={(event) => patchColor("buttonTextColor", event)}
              />
            </s-grid>
          </s-query-container>
        </s-box>
      </details>

      <s-text-area
        label={copy.footerText}
        value={branding.footerText}
        disabled={disabled}
        rows={1}
        onInput={(event) => patch({ footerText: readPolarisFieldValue(event) })}
      />

      <s-button type="button" variant="tertiary" disabled={disabled} onClick={onRequestReset}>
        {copy.resetBranding}
      </s-button>
    </s-stack>
  );
}

export function resetEmailBrandingDraft(
  cas: Record<string, unknown>,
  shopDisplayName: string,
): EmailBranding {
  const current = resolveEmailBranding(cas, { shopName: shopDisplayName });
  return {
    ...brandingFromLayout("minimal", {
      shopName: shopDisplayName,
      logoUrl: current.logoUrl,
    }),
    brandName: shopDisplayName,
    footerText: "",
  };
}
