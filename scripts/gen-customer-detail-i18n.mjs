import path from "node:path";
import { emitAdminI18nTs } from "./lib/admin-i18n-gen-lib.mjs";
import { locales } from "./customer-detail-locales.mjs";

const root = path.resolve(import.meta.dirname, "..");

const en = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  company: "Company",
  emailReadonlyHelp:
    "Email cannot be changed from the admin. Ask the customer to update it in their Shopify account.",
  companyRequiredHelp: "Required to approve company registrations.",
  registrationDetails: "Registration details",
  additionalData: "Additional data",
  status: "Status",
  statusLabel: "Status",
  dateJoined: "Date joined",
  verifiedAt: "Verified at",
  reviewedAt: "Reviewed at",
  deleteCustomerAria: "Delete customer",
  revokeApproval: "Revoke approval",
  reject: "Reject",
  deleteCustomer: "Delete customer?",
  revokeModalHeading: "Revoke B2B approval?",
  rejectModalHeading: "Reject registration?",
  revokeModalBody:
    "This will revoke Approvefy-granted company ordering permissions and approval tags for this customer without deleting shared companies or unrelated merchant tags.",
  rejectModalBody:
    "This will mark the registration as rejected and remove any Approvefy-managed approval tags or permissions.",
  confirmRevocation: "Confirm revocation",
  confirmRejection: "Confirm rejection",
  reviewCompanyHeading: "Review company association",
  companyDestination: "Company destination",
  allowOneTimeAddress: "Allow customers to ship to any one-time address",
  orderSubmission: "Order submission",
  taxId: "Tax ID",
  taxSettings: "Tax settings",
  paymentTerms: "Payment terms",
  backToCustomers: "Back to customers",
  newsletter: "Newsletter",
  save: "Save",
  downloadFailed: "Download failed. Please try again.",
  statusUpdated: "Status updated.",
  detailsSaved: "Customer details saved.",
  customerNotFound: "Customer not found.",
  approve: "Approve",
  retryCheckoutGrant: "Retry checkout grant sync",
  retryApproval: "Retry approval",
  reviewCompanyAssociation: "Review company association",
  retryRevocation: "Retry revocation",
  refreshVerificationStatus: "Refresh verification status",
  resendRejectionEmail: "Resend rejection email",
  resendApprovalEmail: "Resend approval email",
  planResendNote:
    "Resending the approval email from this page unlocks after you upgrade (Settings → Pricing).",
  planResendBold: "Standard or Premium:",
  rejectionEmailSent: "Rejection email sent.",
  approvalEmailSent: "Approval email sent.",
  goToSmtpSetup: "Go to SMTP setup",
  permissionsRemainBanner:
    "Approvefy-managed permissions were removed, but independent Shopify company permissions still remain on this contact.",
  operationRunning:
    "An approval or revocation operation is currently running. Duplicate actions are disabled until it finishes.",
  b2bCompanySettings: "B2B company settings",
  cancel: "Cancel",
  delete: "Delete",
  deleteConfirmBody: "This cannot be undone.",
  download: "Download",
  viewFile: "View file",
  deleteChooseHow: "Choose how you want to delete this customer. This action cannot be undone.",
  deleteShopifyOnly: "Delete from Shopify only",
  deleteShopifyOnlyHelp: "Remove from Shopify customers and Companies. App records will remain.",
  deleteAppOnly: "Delete from App server only",
  deleteAppOnlyHelp: "Remove from app database. Shopify customers and Companies will remain.",
  deleteBoth: "Delete from Both",
  deleteBothHelp:
    "Remove from Shopify customers, Companies, and app database. This cannot be undone.",
  companyReviewBody:
    "Approvefy detected an existing or ambiguous Shopify company association. Choose which company should be linked before completing approval.",
  createSeparateCompany: "Create a new separate company for this registration",
  approveWithSelectedCompany: "Approve with selected company",
  errorPageTitle: "Customer",
  b2bSettingsHeading: "B2B company settings",
  saveChanges: "Save changes",
  discard: "Discard",
  saveAfterApprovalNote:
    "Saves after approval stay in the app only. Edit first, then approve, to sync to Shopify.",
};

const n = emitAdminI18nTs({
  root,
  outFile: "app/lib/customer-detail-admin-ui-i18n.ts",
  typeName: "CustomerDetailUiStrings",
  getterName: "getCustomerDetailUiStrings",
  cacheBaseName: "customer-detail-admin-ui-i18n",
  en,
  locales,
});
console.log("customer-detail keys:", n);