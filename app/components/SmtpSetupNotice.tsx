import { useState, type ReactNode } from "react";
import {
    BlockStack,
    Box,
    Button,
    Collapsible,
    Divider,
    InlineStack,
    Link,
    Tabs,
    Text,
} from "@shopify/polaris";

function SetupSteps({ steps }: { steps: ReactNode[] }) {
    return (
        <BlockStack as="ol" gap="200">
            {steps.map((step, index) => (
                <InlineStack key={index} gap="200" blockAlign="start" wrap={false}>
                    <Text as="span" variant="bodyMd" fontWeight="semibold">
                        {index + 1}.
                    </Text>
                    <Text as="li" variant="bodyMd">
                        {step}
                    </Text>
                </InlineStack>
            ))}
        </BlockStack>
    );
}

const GMAIL_STEPS: ReactNode[] = [
    <>Click <strong>Use Gmail</strong> above — host, port 587, and TLS fill automatically.</>,
    <>Enter your full Gmail in <strong>From email</strong> and <strong>Username</strong> (e.g. you@gmail.com).</>,
    <>
        Turn on 2-Step Verification in your Google Account, then create an{" "}
        <Link url="https://support.google.com/accounts/answer/185833" target="_blank">
            App Password
        </Link>
        . Use that password here — not your normal Gmail password.
    </>,
    <>Paste the App Password in the <strong>Password</strong> field.</>,
    <>Click <strong>Save</strong> at the top of this page.</>,
];

const WEBMAIL_STEPS: ReactNode[] = [
    <>Get SMTP details from your email or hosting provider (Hostinger, GoDaddy, cPanel, etc.).</>,
    <>
        Enter the <strong>SMTP host</strong> they give you (e.g. smtp.hostinger.com, mail.yourdomain.com).
    </>,
    <>
        Set <strong>Port</strong> to <strong>587</strong> with <strong>TLS</strong> on, or <strong>465</strong> if your
        provider says SSL only — check their docs.
    </>,
    <>
        <strong>From email</strong> and <strong>Username</strong>: your full address (e.g. info@yourstore.com).
    </>,
    <><strong>Password</strong>: the mailbox password from your provider.</>,
    <><strong>From name</strong>: how customers see the sender (e.g. Your Store).</>,
    <>Click <strong>Save</strong> at the top of this page.</>,
];

export function SmtpSetupNotice() {
    const [open, setOpen] = useState(false);
    const [tabIndex, setTabIndex] = useState(0);

    return (
        <Box borderColor="border" borderWidth="025" borderRadius="200" background="bg-surface-secondary">
            <Box padding="300">
                <Button
                    variant="plain"
                    onClick={() => setOpen((value) => !value)}
                    textAlign="start"
                    disclosure={open ? "up" : "down"}
                >
                    How to set up SMTP
                </Button>
            </Box>
            <Collapsible open={open} id="smtp-setup-notice" expandOnPrint>
                <Divider />
                <Box padding="400">
                    <BlockStack gap="400">
                        <Tabs
                            tabs={[
                                { id: "gmail", content: "Gmail" },
                                { id: "webmail", content: "Webmail / custom domain" },
                            ]}
                            selected={tabIndex}
                            onSelect={setTabIndex}
                        >
                            <Box paddingBlockStart="400">
                                {tabIndex === 0 ? (
                                    <SetupSteps steps={GMAIL_STEPS} />
                                ) : (
                                    <SetupSteps steps={WEBMAIL_STEPS} />
                                )}
                            </Box>
                        </Tabs>
                    </BlockStack>
                </Box>
            </Collapsible>
        </Box>
    );
}
