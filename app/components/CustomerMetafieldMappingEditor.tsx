/**
 * Compact Shopify metafield mapping editor for Form Builder Advanced settings.
 * Destinations: Approvefy-only (no sync), Customer, Company, Company Location.
 * Company / Location owners are shown only when the store supports B2B companies.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  canMapFieldType,
  isFieldTypeCompatibleWithMetafieldType,
  normalizeMetafieldMappingOwner,
  sanitizeCustomerMetafieldMapping,
  type CustomerMetafieldMapping,
  type CustomerMetafieldOverwritePolicy,
  type MetafieldMappingOwner,
} from "../lib/customer-metafield-mapping";
import {
  readPolarisFieldValue as readSelectValue,
  readPolarisFieldValue as readInputValue,
} from "../lib/polaris-field-events";
import { FieldSettingsInfo } from "./FieldSettingsAccordion";

type DefinitionRow = {
  id: string;
  name: string;
  namespace: string;
  key: string;
  type: string;
  eligible: boolean;
  ineligibleReason?: string;
};

type DestinationMode = "approvefy_only" | MetafieldMappingOwner;

type Props = {
  fieldType: string;
  value: unknown;
  onChange: (next: CustomerMetafieldMapping | undefined) => void;
  /** Other form fields' mappings for duplicate destination hints (client-side). */
  otherDestinations?: Array<{
    fieldKey: string;
    owner: MetafieldMappingOwner;
    namespace: string;
    key: string;
  }>;
  fieldKey?: string;
  /** When false, Company / Company Location destinations are hidden. */
  b2bCompaniesAccessible?: boolean;
  /** Prefer company destinations on company forms (still optional). */
  formType?: string;
  syncHeading?: string;
  syncHelp?: string;
  infoLabel?: string;
};

const OWNER_LABELS: Record<MetafieldMappingOwner, string> = {
  CUSTOMER: "Customer",
  COMPANY: "Company",
  COMPANY_LOCATION: "Company location",
};

export function CustomerMetafieldMappingEditor({
  fieldType,
  value,
  onChange,
  otherDestinations = [],
  fieldKey = "",
  b2bCompaniesAccessible = false,
  formType = "wholesale",
  syncHeading = "Optional metafield synchronization",
  syncHelp = "Optional. Values sync after approval only when a Shopify metafield is selected. Choosing Approvefy only disables metafield sync and does not change native Shopify field mapping.",
  infoLabel = "Metafield synchronization help",
}: Props) {
  const eligible = canMapFieldType(fieldType);
  const mapping = useMemo(() => sanitizeCustomerMetafieldMapping(value), [value]);

  const [draftEnabled, setDraftEnabled] = useState(false);
  const [owner, setOwner] = useState<MetafieldMappingOwner>(
    () => mapping?.owner || (formType === "company" && b2bCompaniesAccessible ? "COMPANY" : "CUSTOMER"),
  );
  const [overwritePolicy, setOverwritePolicy] =
    useState<CustomerMetafieldOverwritePolicy>("only_if_empty");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [defs, setDefs] = useState<DefinitionRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [createHint, setCreateHint] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const enabled = mapping?.enabled === true || draftEnabled;
  const destinationMode: DestinationMode = enabled ? owner : "approvefy_only";

  useEffect(() => {
    if (mapping?.enabled) {
      setDraftEnabled(true);
      setOverwritePolicy(mapping.overwritePolicy);
      setOwner(normalizeMetafieldMappingOwner(mapping.owner));
    }
  }, [mapping?.enabled, mapping?.overwritePolicy, mapping?.owner]);

  const loadDefs = useCallback(
    async (q: string, ownerType: MetafieldMappingOwner, refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (q.trim()) params.set("q", q.trim());
        if (refresh) params.set("refresh", "1");
        params.set("first", "25");
        params.set("ownerType", ownerType);
        const res = await fetch(`/app/api/customer-metafield-definitions?${params.toString()}`, {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        });
        const data = (await res.json()) as {
          definitions?: DefinitionRow[];
          error?: { message?: string } | null;
          createHint?: string;
        };
        if (data.error?.message) {
          setError(data.error.message);
          setDefs([]);
        } else {
          setDefs(Array.isArray(data.definitions) ? data.definitions : []);
        }
        if (data.createHint) setCreateHint(data.createHint);
        setLoadedOnce(true);
      } catch {
        setError("Could not load metafield definitions.");
        setDefs([]);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!eligible || !enabled || loadedOnce) return;
    void loadDefs(search, owner);
  }, [eligible, enabled, loadedOnce, loadDefs, search, owner]);

  const duplicateHint = useMemo(() => {
    if (!mapping?.enabled) return null;
    const hit = otherDestinations.find(
      (d) =>
        d.owner === mapping.owner &&
        d.namespace === mapping.namespace &&
        d.key === mapping.key &&
        d.fieldKey !== fieldKey,
    );
    return hit
      ? `Another field already maps to ${OWNER_LABELS[mapping.owner]} ${mapping.namespace}.${mapping.key}. Save will be blocked until one mapping is removed.`
      : null;
  }, [mapping, otherDestinations, fieldKey]);

  const compat = useMemo(() => {
    if (!mapping?.enabled) return null;
    return isFieldTypeCompatibleWithMetafieldType(fieldType, mapping.type);
  }, [mapping, fieldType]);

  if (!eligible) {
    return (
      <s-banner tone="info">
        <s-paragraph>
          This field type cannot be mapped to a Shopify metafield (security or unsupported type).
          Values stay in Approvefy only.
        </s-paragraph>
      </s-banner>
    );
  }

  const clearMapping = () => {
    setDraftEnabled(false);
    setLoadedOnce(false);
    setDefs([]);
    onChange(undefined);
  };

  const changeOwner = (nextOwner: MetafieldMappingOwner) => {
    setOwner(nextOwner);
    setLoadedOnce(false);
    setDefs([]);
    setDraftEnabled(true);
    // Clear previous definition when owner changes — definitions are owner-scoped.
    onChange(undefined);
    void loadDefs(search, nextOwner);
  };

  const selectDefinition = (id: string) => {
    const def = defs.find((d) => d.id === id);
    if (!def) return;
    const next = sanitizeCustomerMetafieldMapping({
      enabled: true,
      owner,
      definitionId: def.id,
      namespace: def.namespace,
      key: def.key,
      type: def.type,
      definitionName: def.name,
      syncTiming: "on_approval",
      overwritePolicy,
    });
    if (next) onChange(next);
  };

  const changeOverwrite = (policy: CustomerMetafieldOverwritePolicy) => {
    setOverwritePolicy(policy);
    if (!mapping?.enabled) return;
    const next = sanitizeCustomerMetafieldMapping({
      ...mapping,
      owner,
      overwritePolicy: policy,
    });
    if (next) onChange(next);
  };

  const showB2bOwners = b2bCompaniesAccessible === true;

  return (
    <s-stack gap="small-300">
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-text type="strong">{syncHeading}</s-text>
        <FieldSettingsInfo
          id={`metafield-sync-help-${fieldKey || fieldType}`}
          label={infoLabel}
        >
          <s-paragraph>{syncHelp}</s-paragraph>
        </FieldSettingsInfo>
      </s-stack>
      <s-select
        label="Shopify sync destination"
        value={destinationMode}
        onChange={(e: Event) => {
          const v = readSelectValue(e) as DestinationMode;
          if (v === "approvefy_only") {
            clearMapping();
            return;
          }
          changeOwner(v);
        }}
      >
        <s-option value="approvefy_only">Approvefy only (do not sync to Shopify)</s-option>
        <s-option value="CUSTOMER">Customer metafield</s-option>
        {showB2bOwners && <s-option value="COMPANY">Company metafield</s-option>}
        {showB2bOwners && (
          <s-option value="COMPANY_LOCATION">Company location metafield</s-option>
        )}
      </s-select>

      {!showB2bOwners && (
        <s-paragraph color="subdued">
          Company and company location destinations appear when this store has B2B company access.
        </s-paragraph>
      )}

      {enabled && (
        <>
          <s-text color="subdued">
            Syncs after approval. Empty answers are never written.
          </s-text>

          <s-stack direction="inline" gap="small-200" alignItems="end">
            <s-text-field
              label="Search definitions"
              value={search}
              onInput={(e: Event) => setSearch(readInputValue(e))}
              autocomplete="off"
            />
            <s-button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => void loadDefs(search, owner)}
            >
              Search
            </s-button>
            <s-button
              type="button"
              variant="tertiary"
              disabled={loading}
              onClick={() => void loadDefs(search, owner, true)}
            >
              Refresh
            </s-button>
          </s-stack>

          {loading && <s-text color="subdued">Loading definitions…</s-text>}
          {error && (
            <s-banner tone="critical">
              <s-paragraph>{error}</s-paragraph>
            </s-banner>
          )}
          {!loading && loadedOnce && defs.length === 0 && !error && (
            <s-banner tone="info">
              <s-paragraph>
                No eligible {OWNER_LABELS[owner].toLowerCase()} metafield definitions found.{" "}
                {createHint ||
                  "Create one in Shopify Admin → Settings → Custom data."}
              </s-paragraph>
            </s-banner>
          )}

          {defs.length > 0 && (
            <s-select
              label={`${OWNER_LABELS[owner]} metafield definition`}
              value={mapping?.definitionId || ""}
              onChange={(e: Event) => selectDefinition(readSelectValue(e))}
            >
              <s-option value="">Select a definition…</s-option>
              {defs.map((d) => {
                const c = isFieldTypeCompatibleWithMetafieldType(fieldType, d.type);
                const label = `${d.name} (${d.namespace}.${d.key}) · ${d.type}${
                  c.ok ? "" : " — incompatible"
                }`;
                return (
                  <s-option key={d.id} value={d.id} disabled={!c.ok}>
                    {label}
                  </s-option>
                );
              })}
            </s-select>
          )}

          {mapping?.enabled && (
            <s-box padding="small-200" background="subdued" borderRadius="base">
              <s-stack gap="small-100">
                <s-text type="strong">{mapping.definitionName || "Mapped definition"}</s-text>
                <s-text color="subdued">
                  {OWNER_LABELS[mapping.owner]} · {mapping.namespace}.{mapping.key}
                </s-text>
                <s-text color="subdued">Type: {mapping.type}</s-text>
                {compat && !compat.ok && (
                  <s-banner tone="warning">
                    <s-paragraph>{compat.reason}</s-paragraph>
                  </s-banner>
                )}
                {compat?.ok && <s-badge tone="success">Compatible</s-badge>}
              </s-stack>
            </s-box>
          )}

          <s-select
            label="Overwrite policy"
            value={overwritePolicy}
            onChange={(e: Event) =>
              changeOverwrite(readSelectValue(e) as CustomerMetafieldOverwritePolicy)
            }
          >
            <s-option value="only_if_empty">Only if empty (default)</s-option>
            <s-option value="overwrite">Overwrite existing value</s-option>
          </s-select>

          <s-text color="subdued">Sync timing: after successful registration approval</s-text>

          {duplicateHint && (
            <s-banner tone="warning">
              <s-paragraph>{duplicateHint}</s-paragraph>
            </s-banner>
          )}

          <s-button type="button" variant="tertiary" tone="critical" onClick={clearMapping}>
            Use Approvefy only
          </s-button>

          {createHint && <s-paragraph color="subdued">{createHint}</s-paragraph>}
        </>
      )}
    </s-stack>
  );
}
