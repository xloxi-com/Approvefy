import { useMemo } from "react";
import { useNavigate } from "react-router";
import { useAdminUiLanguage } from "../../lib/use-admin-ui";
import { getEmailManagementUiStrings } from "../../lib/email-management-ui-i18n";
import { EMAIL_NOTIFICATIONS } from "../../lib/email-v2";
import { readPolarisCheckboxChecked } from "../../lib/polaris-field-events";
import type { CustomerApprovalSettings } from "../../routes/app.settings";

type Props = {
  disabled?: boolean;
  settings: CustomerApprovalSettings;
  setSettings: React.Dispatch<React.SetStateAction<CustomerApprovalSettings>>;
  shopDisplayName?: string;
};

export function EmailNotificationCards({ disabled = false, settings, setSettings }: Props) {
  const navigate = useNavigate();
  const language = useAdminUiLanguage();
  const copy = useMemo(() => getEmailManagementUiStrings(language), [language]);

  return (
    <s-stack gap="base">
      <s-paragraph color="subdued">{copy.notificationsIntro}</s-paragraph>
      {EMAIL_NOTIFICATIONS.map((notification) => {
        const enabled = settings[notification.enabledKey] === true;
        const name = notification.kind === "approval" ? copy.approvalName : copy.rejectionName;
        const description =
          notification.kind === "approval" ? copy.approvalDescription : copy.rejectionDescription;
        const customizePath =
          notification.kind === "approval"
            ? "/app/settings/email/approval?section=email&sub=notifications"
            : "/app/settings/email/rejection?section=email&sub=notifications";
        return (
          <s-box key={notification.kind} padding="base" borderWidth="base" borderRadius="base" background="base">
            <s-stack gap="small">
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-heading>{name}</s-heading>
                <s-badge>{copy.customerBadge}</s-badge>
                <s-badge tone={enabled ? "success" : undefined}>{enabled ? copy.enabled : copy.disabled}</s-badge>
              </s-stack>
              <s-paragraph color="subdued">{description}</s-paragraph>
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-switch
                  label={copy.enableNotification}
                  checked={enabled}
                  disabled={disabled}
                  onChange={(event) => {
                    const next = readPolarisCheckboxChecked(event);
                    setSettings((prev) => {
                      if (prev[notification.enabledKey] === next) return prev;
                      return { ...prev, [notification.enabledKey]: next };
                    });
                  }}
                />
                <s-button type="button" variant="secondary" onClick={() => navigate(customizePath)}>
                  {copy.edit}
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        );
      })}
    </s-stack>
  );
}
