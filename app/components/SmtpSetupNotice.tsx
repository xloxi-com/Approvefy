import { useState, type ReactNode } from "react";
import { useAdminUiLanguage, useAdminUiStrings } from "../lib/use-admin-ui";
import { getSmtpSetupUiStrings } from "../lib/smtp-setup-ui-i18n";

function SetupSteps({ steps }: { steps: ReactNode[] }) {
    return (
        <s-ordered-list>
            {steps.map((step, index) => (
                <s-list-item key={index}>{step}</s-list-item>
            ))}
        </s-ordered-list>
    );
}

function buildGmailSteps(smtpUi: ReturnType<typeof getSmtpSetupUiStrings>): ReactNode[] {
    return [
        <>{smtpUi.gmailStep1}</>,
        <>{smtpUi.gmailStep2}</>,
        <>
            {smtpUi.gmailStep3Prefix}{" "}
            <s-link href="https://support.google.com/accounts/answer/185833" target="_blank">
                {smtpUi.appPasswordLink}
            </s-link>
            . {smtpUi.gmailStep3Suffix}
        </>,
        <>{smtpUi.gmailStep4}</>,
        <>{smtpUi.gmailStep5}</>,
    ];
}

function buildWebmailSteps(smtpUi: ReturnType<typeof getSmtpSetupUiStrings>): ReactNode[] {
    return [
        <>{smtpUi.webmailStep1}</>,
        <>{smtpUi.webmailStep2}</>,
        <>{smtpUi.webmailStep3}</>,
        <>{smtpUi.webmailStep4}</>,
        <>{smtpUi.webmailStep5}</>,
        <>{smtpUi.webmailStep6}</>,
        <>{smtpUi.webmailStep7}</>,
    ];
}

export function SmtpSetupNotice() {
    const adminUi = useAdminUiStrings();
    const adminLang = useAdminUiLanguage();
    const smtpUi = getSmtpSetupUiStrings(adminLang);
    const gmailSteps = buildGmailSteps(smtpUi);
    const webmailSteps = buildWebmailSteps(smtpUi);
    const [open, setOpen] = useState(false);
    const [tabIndex, setTabIndex] = useState(0);

    return (
        <s-box border="small base solid" borderRadius="base" background="subdued">
            <s-box padding="small">
                <s-button
                    variant="tertiary"
                    icon={open ? "chevron-up" : "chevron-down"}
                    onClick={() => setOpen((value) => !value)}
                >
                    {adminUi.howToSetupSmtp}
                </s-button>
            </s-box>
            {open ? (
                <>
                    <s-divider />
                    <s-box padding="base">
                        <s-stack gap="base">
                            <s-stack direction="inline" gap="small-200">
                                <s-button
                                    variant={tabIndex === 0 ? "primary" : "secondary"}
                                    onClick={() => setTabIndex(0)}
                                >
                                    {adminUi.useGmail}
                                </s-button>
                                <s-button
                                    variant={tabIndex === 1 ? "primary" : "secondary"}
                                    onClick={() => setTabIndex(1)}
                                >
                                    {smtpUi.webmailTab}
                                </s-button>
                            </s-stack>
                            {tabIndex === 0 ? (
                                <SetupSteps steps={gmailSteps} />
                            ) : (
                                <SetupSteps steps={webmailSteps} />
                            )}
                        </s-stack>
                    </s-box>
                </>
            ) : null}
        </s-box>
    );
}
