/**
 * Shared trusted customer-status contract for Price Visibility and Checkout Protection.
 *
 * Authentication, registration status, and policy eligibility stay separate.
 * Browser storage, query parameters, and client-supplied approval values are never trusted.
 */

import {
  parsePriceAccessPayload,
  type PriceAccessPayload,
  type PriceAccessState,
} from "./price-visibility";

export type CustomerAuthState = "guest" | "authenticated";

export type CustomerRegistrationState =
  | "unregistered"
  | "pending"
  | "processing"
  | "approved"
  | "rejected"
  | "revoked"
  | "unknown";

export type CheckoutModalKind =
  | "none"
  | "guest"
  | "unregistered"
  | "pending"
  | "rejected"
  | "unknown";

export type TrustedCustomerStatus = {
  auth: CustomerAuthState;
  registration: CustomerRegistrationState;
  shopifyB2b: boolean;
  checkoutEligible: boolean;
};

export function resolveRegistrationState(input: {
  loggedIn: boolean;
  access: PriceAccessPayload | null;
}): CustomerRegistrationState {
  if (!input.loggedIn) return "unknown";
  const access = input.access;
  if (!access || access.src !== "approvefy") return "unknown";
  const allowed: PriceAccessState[] = [
    "unregistered",
    "pending",
    "processing",
    "approved",
    "rejected",
    "revoked",
    "unknown",
  ];
  if (!allowed.includes(access.st)) return "unknown";
  if (access.st === "approved" && access.ok !== true) return "unknown";
  return access.st;
}

export function resolveTrustedCustomerStatus(input: {
  loggedIn: boolean;
  shopifyB2b?: boolean;
  accessRaw?: unknown;
  checkoutEligible?: boolean;
}): TrustedCustomerStatus {
  const loggedIn = input.loggedIn === true;
  const access = loggedIn ? parsePriceAccessPayload(input.accessRaw) : null;
  return {
    auth: loggedIn ? "authenticated" : "guest",
    registration: resolveRegistrationState({ loggedIn, access }),
    shopifyB2b: loggedIn && input.shopifyB2b === true,
    checkoutEligible: loggedIn && input.checkoutEligible === true,
  };
}

/**
 * Checkout modal selection. Eligibility still follows the existing approved-tag
 * checkout policy. Missing metafields never reclassify an authenticated customer as a guest.
 */
export function evaluateCheckoutModal(input: {
  checkoutProtectionEnabled: boolean;
  interceptGuests: boolean;
  interceptLoggedInWithoutApproval: boolean;
  status: TrustedCustomerStatus;
}): { intercept: boolean; kind: CheckoutModalKind } {
  if (!input.checkoutProtectionEnabled) {
    return { intercept: false, kind: "none" };
  }

  if (input.status.auth === "guest") {
    if (!input.interceptGuests) return { intercept: false, kind: "none" };
    return { intercept: true, kind: "guest" };
  }

  if (input.status.checkoutEligible) {
    return { intercept: false, kind: "none" };
  }

  if (!input.interceptLoggedInWithoutApproval) {
    return { intercept: false, kind: "none" };
  }

  const registration = input.status.registration;
  if (registration === "unregistered") return { intercept: true, kind: "unregistered" };
  if (registration === "pending" || registration === "processing") {
    return { intercept: true, kind: "pending" };
  }
  if (registration === "rejected" || registration === "revoked") {
    return { intercept: true, kind: "rejected" };
  }
  return { intercept: true, kind: "unknown" };
}
