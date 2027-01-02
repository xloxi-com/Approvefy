import { useRef, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { getFeaturePermissionsUiStrings } from "../lib/feature-permissions-ui-i18n";
import {
  requestFeatureScopes,
  type OptionalScopeFeature,
} from "../lib/optional-feature-scopes";

/** Explains a missing optional permission and lets the merchant grant it. */
export function GrantFeaturePermissions({
  feature,
  heading,
  body,
  missingScopes,
  language,
  disabled = false,
  onGranted,
}: {
  feature: OptionalScopeFeature;
  heading: string;
  body: string;
  missingScopes: string[];
  language: string;
  disabled?: boolean;
  onGranted: () => void;
}) {
  const shopify = useAppBridge();
  const ui = getFeaturePermissionsUiStrings(language);
  const inFlight = useRef(false);
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGrant = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRequesting(true);
    setNotice(null);
    try {
      const outcome = await requestFeatureScopes(shopify.scopes, feature, {
        shop: shopify.config?.shop,
        clientId: shopify.config?.apiKey,
      });
      if (outcome.status === "granted") {
        shopify.toast.show(ui.granted);
        onGranted();
      } else if (outcome.status === "redirect") {
        window.open(outcome.url, "_top");
      } else if (outcome.status === "declined") {
        setNotice(ui.declined);
      } else if (outcome.status === "unavailable") {
        setNotice(ui.unavailable);
      } else {
        setNotice(ui.failed);
      }
    } finally {
      inFlight.current = false;
      setRequesting(false);
    }
  };

  return (
    <s-banner tone="warning" heading={heading}>
      <s-stack gap="small">
        <s-paragraph>{body}</s-paragraph>
        <s-text color="subdued">{missingScopes.join(", ")}</s-text>
        {notice ? <s-paragraph>{notice}</s-paragraph> : null}
        <s-stack direction="inline">
          <s-button
            variant="primary"
            loading={requesting}
            disabled={disabled || requesting}
            onClick={handleGrant}
          >
            {ui.grantLabel}
          </s-button>
        </s-stack>
      </s-stack>
    </s-banner>
  );
}
