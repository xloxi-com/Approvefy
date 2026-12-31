import { getB2bCatalogUiStrings } from "../lib/b2b-catalog-ui-i18n";
import type {
  CatalogAssignmentMethod,
  CatalogAssignmentRecord,
  CatalogSyncStatus,
} from "../lib/b2b-catalog-assignment";

type Option = { id: string; title?: string; name?: string; catalogs?: Array<{ title: string }> };

export function B2bCatalogMarketSection({
  language,
  planDisplayName,
  b2bAvailable,
  directCatalogsSupported,
  method,
  marketId,
  catalogId,
  useAsDefault,
  record,
  markets,
  catalogs,
  optionsLoading,
  optionsError,
  canRetry,
  retrying,
  onMethodChange,
  onMarketChange,
  onCatalogChange,
  onUseAsDefaultChange,
  onRetry,
}: {
  language: string;
  planDisplayName: string | null;
  b2bAvailable: boolean;
  directCatalogsSupported: boolean;
  method: CatalogAssignmentMethod;
  marketId: string;
  catalogId: string;
  useAsDefault: boolean;
  record: CatalogAssignmentRecord;
  markets: Option[];
  catalogs: Option[];
  optionsLoading: boolean;
  optionsError: string | null;
  canRetry: boolean;
  retrying: boolean;
  onMethodChange: (method: CatalogAssignmentMethod) => void;
  onMarketChange: (id: string) => void;
  onCatalogChange: (id: string) => void;
  onUseAsDefaultChange: (value: boolean) => void;
  onRetry: () => void;
}) {
  const ui = getB2bCatalogUiStrings(language);
  const selectedMarket = markets.find((market) => market.id === marketId);
  const inherited =
    selectedMarket?.catalogs?.map((catalog) => catalog.title).filter(Boolean) ??
    record.inheritedCatalogTitles;
  const statusLabel = statusText(ui, record.syncStatus);
  const statusTone =
    record.syncStatus === "synchronized" || record.syncStatus === "skipped"
      ? "success"
      : record.syncStatus === "failed"
        ? "critical"
        : record.syncStatus === "manual_setup_required"
          ? "warning"
          : "neutral";

  return (
    <s-section>
      <s-stack gap="base">
        <s-heading>{ui.heading}</s-heading>
        <s-stack gap="small-200">
          <s-text color="subdued">
            {ui.planLabel}: {planDisplayName || "—"}
          </s-text>
          <s-text color="subdued">
            {ui.b2bCapabilityLabel}: {b2bAvailable ? ui.b2bAvailable : ui.b2bUnavailable}
          </s-text>
        </s-stack>

        {!b2bAvailable ? (
          <s-banner tone="warning">
            <s-paragraph>{ui.b2bUnavailable}</s-paragraph>
          </s-banner>
        ) : null}

        <s-select
          label={ui.assignmentMethod}
          value={method}
          onChange={(e) => onMethodChange(readSelect(e) as CatalogAssignmentMethod)}
        >
          <s-option value="none">{ui.methodNone}</s-option>
          <s-option value="market">{ui.methodMarket}</s-option>
          {directCatalogsSupported ? (
            <s-option value="direct">{ui.methodDirect}</s-option>
          ) : null}
        </s-select>
        <input type="hidden" name="b2bCatalogMethod" value={method} />

        {method === "market" ? (
          <s-stack gap="small">
            <s-select
              label={ui.marketSelector}
              value={marketId}
              onChange={(e) => onMarketChange(readSelect(e))}
            >
              <s-option value="">{ui.missingMarket}</s-option>
              {markets.map((market) => (
                <s-option key={market.id} value={market.id}>
                  {market.name || market.title || market.id}
                </s-option>
              ))}
            </s-select>
            <input type="hidden" name="b2bCatalogMarketId" value={marketId} />
            <s-text color="subdued">{ui.inheritedCatalogs}</s-text>
            <s-paragraph>
              {inherited.length > 0 ? inherited.join(", ") : ui.noInheritedCatalogs}
            </s-paragraph>
          </s-stack>
        ) : (
          <input type="hidden" name="b2bCatalogMarketId" value="" />
        )}

        {method === "direct" && directCatalogsSupported ? (
          <s-stack gap="small">
            <s-select
              label={ui.catalogSelector}
              value={catalogId}
              onChange={(e) => onCatalogChange(readSelect(e))}
            >
              <s-option value="">{ui.missingCatalog}</s-option>
              {catalogs.map((catalog) => (
                <s-option key={catalog.id} value={catalog.id}>
                  {catalog.title || catalog.name || catalog.id}
                </s-option>
              ))}
            </s-select>
            <input type="hidden" name="b2bCatalogId" value={catalogId} />
          </s-stack>
        ) : (
          <input type="hidden" name="b2bCatalogId" value="" />
        )}

        {method === "direct" && !directCatalogsSupported ? (
          <s-banner tone="info">
            <s-paragraph>{ui.directUnsupported}</s-paragraph>
          </s-banner>
        ) : null}

        <s-checkbox
          label={ui.useAsDefault}
          checked={useAsDefault}
          onChange={(e) => onUseAsDefaultChange(readChecked(e))}
        />
        <input type="hidden" name="b2bCatalogUseAsDefault" value={useAsDefault ? "true" : "false"} />

        <s-stack direction="inline" gap="small" alignItems="center">
          <s-text color="subdued">{ui.syncStatus}</s-text>
          <s-badge tone={statusTone}>{statusLabel}</s-badge>
        </s-stack>
        {record.lastError ? (
          <s-banner tone={record.syncStatus === "manual_setup_required" ? "warning" : "critical"}>
            <s-paragraph>{record.lastError}</s-paragraph>
          </s-banner>
        ) : null}
        {record.syncStatus === "manual_setup_required" ? (
          <s-banner tone="warning">
            <s-paragraph>{ui.manualSetup}</s-paragraph>
          </s-banner>
        ) : null}
        {record.addressWarning ? (
          <s-banner tone="warning">
            <s-paragraph>{ui.addressWarning}</s-paragraph>
          </s-banner>
        ) : null}
        {optionsLoading ? <s-paragraph color="subdued">{ui.loadingOptions}</s-paragraph> : null}
        {optionsError ? (
          <s-banner tone="warning">
            <s-paragraph>{optionsError || ui.optionsFailed}</s-paragraph>
          </s-banner>
        ) : null}
        <s-paragraph color="subdued">{ui.nativePricingNote}</s-paragraph>
        <s-paragraph color="subdued">{ui.volumePricingNote}</s-paragraph>
        {canRetry ? (
          <s-button disabled={retrying} onClick={onRetry}>
            {ui.retrySync}
          </s-button>
        ) : null}
      </s-stack>
    </s-section>
  );
}

function statusText(
  ui: ReturnType<typeof getB2bCatalogUiStrings>,
  status: CatalogSyncStatus,
): string {
  if (status === "pending") return ui.statusPending;
  if (status === "synchronized") return ui.statusSynchronized;
  if (status === "failed") return ui.statusFailed;
  if (status === "manual_setup_required") return ui.statusManual;
  if (status === "skipped") return ui.statusSkipped;
  return ui.statusNotConfigured;
}

function readSelect(event: { currentTarget: { value: string } }): string {
  return String(event.currentTarget.value ?? "");
}

function readChecked(event: { currentTarget: { checked: boolean } }): boolean {
  return event.currentTarget.checked === true;
}
