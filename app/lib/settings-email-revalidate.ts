/**
 * Parent Settings route shares Single Fetch responses with nested
 * `settings/email/:kind`. Returning true while opening the customizer used to
 * request `routes/app.settings` against a child URL when the customizer was a
 * sibling escape route — React Router then threw:
 *   No result found for routeId "routes/app.settings"
 */
export function shouldRevalidateSettingsNavigation({
  currentPathname,
  nextPathname,
  currentSearch = "",
  nextSearch = "",
  formMethod,
  defaultShouldRevalidate,
}: {
  currentPathname: string;
  nextPathname: string;
  currentSearch?: string;
  nextSearch?: string;
  formMethod?: string;
  defaultShouldRevalidate: boolean;
}): boolean {
  if (formMethod && formMethod.toUpperCase() !== "GET") return true;

  const normalize = (pathname: string) => pathname.replace(/\/+$/, "") || "/";
  const cur = normalize(currentPathname);
  const next = normalize(nextPathname);
  const settingsBase = "/app/settings";
  const isEmailCustomizer = (pathname: string) =>
    pathname.startsWith(`${settingsBase}/email/`);
  const isSettingsIndex = (pathname: string) => pathname === settingsBase;

  if (isSettingsIndex(cur) && isEmailCustomizer(next)) return false;
  if (isEmailCustomizer(cur) && isEmailCustomizer(next)) return false;
  if (isEmailCustomizer(cur) && isSettingsIndex(next)) return true;
  if (cur === next && currentSearch === nextSearch) return false;
  if (isSettingsIndex(cur) && isSettingsIndex(next) && sectionOnlySearchChange(currentSearch, nextSearch)) {
    return false;
  }
  return defaultShouldRevalidate;
}

function sectionOnlySearchChange(currentSearch: string, nextSearch: string): boolean {
  const strip = (search: string) => {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    params.delete("section");
    params.delete("sub");
    params.delete("tf");
    return params.toString();
  };
  return strip(currentSearch) === strip(nextSearch);
}
