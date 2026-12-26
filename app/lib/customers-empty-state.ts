export type CustomersListView =
  | "loading"
  | "error"
  | "onboarding"
  | "search-empty"
  | "filter-empty"
  | "table";

export type CustomersEmptyStateInput = {
  loading: boolean;
  loadError: boolean;
  analyticsFailed: boolean;
  registrationTotal: number;
  filteredTotal: number;
  pageResultCount: number;
  hasSearch: boolean;
  hasNonSearchFilters: boolean;
};

/**
 * Resolve the Customers list view from shop-wide totals and request state.
 * Paginated page length alone never decides the onboarding empty state.
 */
export function resolveCustomersListView(
  input: CustomersEmptyStateInput,
): CustomersListView {
  if (input.loadError || input.analyticsFailed) return "error";
  if (input.loading && input.registrationTotal === 0 && input.pageResultCount === 0) {
    return "loading";
  }
  if (input.registrationTotal <= 0) return "onboarding";
  if (input.filteredTotal <= 0 && input.hasSearch) return "search-empty";
  if (input.filteredTotal <= 0 && input.hasNonSearchFilters) return "filter-empty";
  if (input.pageResultCount <= 0 && input.filteredTotal <= 0) {
    return input.hasSearch ? "search-empty" : "filter-empty";
  }
  return "table";
}

export function customersExportEnabled(input: {
  loadError: boolean;
  analyticsFailed: boolean;
  registrationTotal: number;
}): boolean {
  return !input.loadError && !input.analyticsFailed && input.registrationTotal > 0;
}
