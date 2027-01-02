/**
 * Register-link visibility is presentation only.
 * Authoritative hide requires verified approved experience states.
 * Login, tags, customer IDs, and browser cache never hide the link.
 */

export const APPROVED_REGISTER_HIDE_STATES = Object.freeze([
  "approved_wholesale",
  "approved_b2b_verified",
]);

export function isApprovedRegisterHideState(state) {
  return APPROVED_REGISTER_HIDE_STATES.includes(String(state || "").trim());
}

/**
 * @param {{
 *   loggedIn?: boolean,
 *   experienceState?: string,
 *   resolved?: boolean,
 *   verificationFailed?: boolean,
 *   destinationAvailable?: boolean,
 * }} input
 * @returns {"show" | "hide" | "unresolved" | "fallback"}
 */
export function resolveRegisterLinkVisibility(input = {}) {
  if (input.destinationAvailable === false) return "hide";
  if (input.loggedIn !== true) return "show";
  if (input.verificationFailed === true) return "fallback";
  if (input.resolved !== true) return "unresolved";
  const state = String(input.experienceState || "").trim();
  if (!state || state === "guest") return "fallback";
  if (isApprovedRegisterHideState(state)) return "hide";
  return "show";
}

export function shouldDisplayRegisterLink(mode) {
  return mode === "show" || mode === "fallback";
}
