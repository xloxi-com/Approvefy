use crate::json_parse::{parse_json, JsonVal};
use crate::schema;
use shopify_function::prelude::*;
use shopify_function::Result;

pub const SUPPORTED_CONFIG_SCHEMA_VERSION: i64 = 1;
pub const SUPPORTED_GRANTS_SCHEMA_VERSION: i64 = 1;
pub const DEFAULT_TARGET: &str = "$.cart";

const DEFAULT_GUEST_MESSAGE: &str =
    "Please sign in with an approved customer account before checking out.";
const DEFAULT_UNAPPROVED_MESSAGE: &str =
    "Your account must be approved before you can complete checkout.";
const DEFAULT_STRICT_B2B_MESSAGE: &str =
    "B2B checkout requires an approved company account and verified purchasing location.";
const DEFAULT_CONFIG_ERROR_MESSAGE: &str =
    "Checkout validation configuration is unavailable. Please contact the store owner.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProtectionMode {
    Off,
    LegacyTag,
    StrictB2b,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationConfig {
    pub schema_version: i64,
    pub mode: ProtectionMode,
    pub require_authentication: bool,
    pub approved_tags: Vec<String>,
    pub require_company_approval: bool,
    pub require_company_contact: bool,
    pub blocked_guest_message: String,
    pub blocked_unapproved_message: String,
    pub blocked_strict_b2b_message: String,
    pub enabled: bool,
    pub config_revision: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalGrant {
    pub customer_id: String,
    pub company_id: String,
    pub location_id: String,
    pub contact_id: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuyerContext {
    pub is_authenticated: bool,
    pub customer_id: Option<String>,
    pub has_any_approved_tag: bool,
    pub approval_grants_raw: Option<String>,
    pub company_id: Option<String>,
    pub contact_id: Option<String>,
    pub location_id: Option<String>,
}

fn non_empty_string(val: Option<&JsonVal>) -> Option<String> {
    let s = val?.as_str()?.trim();
    if s.is_empty() {
        None
    } else {
        Some(s.to_string())
    }
}

pub fn parse_validation_config(raw: Option<&str>) -> std::result::Result<ValidationConfig, &'static str> {
    let text = match raw {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => return Err("missing_config"),
    };
    let root = parse_json(text).map_err(|_| "malformed_config")?;
    if root.as_object().is_none() {
        return Err("malformed_config");
    }

    let schema_version = root
        .get("schemaVersion")
        .and_then(JsonVal::as_i64)
        .ok_or("missing_schema_version")?;
    if schema_version != SUPPORTED_CONFIG_SCHEMA_VERSION {
        return Err("unsupported_schema_version");
    }

    let mode_str = root
        .get("mode")
        .and_then(JsonVal::as_str)
        .map(|s| s.trim())
        .ok_or("missing_mode")?;

    let mode = match mode_str {
        "off" => ProtectionMode::Off,
        "legacy_tag" => ProtectionMode::LegacyTag,
        "strict_b2b" => ProtectionMode::StrictB2b,
        _ => return Err("unknown_mode"),
    };

    let require_authentication = root
        .get("requireAuthentication")
        .and_then(JsonVal::as_bool)
        .unwrap_or(true);

    let mut approved_tags = Vec::new();
    if let Some(arr) = root.get("approvedTags").and_then(JsonVal::as_array) {
        for item in arr {
            if let Some(tag) = item.as_str() {
                let t = tag.trim();
                if !t.is_empty() {
                    approved_tags.push(t.to_string());
                }
            }
        }
    }

    let require_company_approval = root
        .get("requireCompanyApproval")
        .and_then(JsonVal::as_bool)
        .unwrap_or(true);

    let require_company_contact = root
        .get("requireCompanyContact")
        .and_then(JsonVal::as_bool)
        .unwrap_or(true);

    let enabled = root
        .get("enabled")
        .and_then(JsonVal::as_bool)
        .unwrap_or(mode != ProtectionMode::Off);

    let config_revision = root
        .get("configRevision")
        .and_then(JsonVal::as_i64)
        .unwrap_or(0);

    let blocked_guest_message = non_empty_string(root.get("blockedGuestMessage"))
        .unwrap_or_else(|| DEFAULT_GUEST_MESSAGE.to_string());
    let blocked_unapproved_message = non_empty_string(root.get("blockedUnapprovedMessage"))
        .unwrap_or_else(|| DEFAULT_UNAPPROVED_MESSAGE.to_string());
    let blocked_strict_b2b_message = non_empty_string(root.get("blockedStrictB2bMessage"))
        .unwrap_or_else(|| DEFAULT_STRICT_B2B_MESSAGE.to_string());

    Ok(ValidationConfig {
        schema_version,
        mode,
        require_authentication,
        approved_tags,
        require_company_approval,
        require_company_contact,
        blocked_guest_message,
        blocked_unapproved_message,
        blocked_strict_b2b_message,
        enabled,
        config_revision,
    })
}

pub fn parse_approval_grants(raw: Option<&str>) -> std::result::Result<Vec<ApprovalGrant>, &'static str> {
    let text = match raw {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => return Ok(Vec::new()),
    };
    let root = parse_json(text).map_err(|_| "malformed_grants")?;
    let version = root
        .get("v")
        .and_then(JsonVal::as_i64)
        .ok_or("missing_grants_version")?;
    if version != SUPPORTED_GRANTS_SCHEMA_VERSION {
        return Err("unsupported_grants_version");
    }
    let arr = root
        .get("grants")
        .and_then(JsonVal::as_array)
        .ok_or("missing_grants_array")?;

    let mut grants = Vec::with_capacity(arr.len());
    for entry in arr {
        let Some(customer_id) = non_empty_string(entry.get("cust")) else {
            continue;
        };
        let Some(company_id) = non_empty_string(entry.get("c")) else {
            continue;
        };
        let Some(location_id) = non_empty_string(entry.get("l")) else {
            continue;
        };
        let Some(status) = non_empty_string(entry.get("s")) else {
            continue;
        };
        let contact_id = non_empty_string(entry.get("ct"));
        grants.push(ApprovalGrant {
            customer_id,
            company_id,
            location_id,
            contact_id,
            status,
        });
    }
    Ok(grants)
}

fn push_error(errors: &mut Vec<schema::ValidationError>, message: &str) {
    errors.push(schema::ValidationError {
        message: message.to_string(),
        target: DEFAULT_TARGET.to_string(),
    });
}

/// Core deterministic checkout policy evaluator.
/// Never trusts cart attributes or customer-editable values.
/// Never silently downgrades Strict B2B mode to legacy tag mode.
pub fn evaluate_checkout_policy(
    config_raw: Option<&str>,
    buyer: &BuyerContext,
) -> Vec<schema::ValidationError> {
    let mut errors = Vec::new();

    // Fail-closed on missing, malformed, or unsupported configuration so an active
    // validation instance can never silently bypass protection.
    let config = match parse_validation_config(config_raw) {
        Ok(cfg) => cfg,
        Err(_) => {
            push_error(&mut errors, DEFAULT_CONFIG_ERROR_MESSAGE);
            return errors;
        }
    };

    // Mode A — Off (or explicitly disabled while in Off mode)
    if config.mode == ProtectionMode::Off || !config.enabled {
        return errors;
    }

    // Mode B — Legacy Tag Protection (non-B2B wholesale compatibility)
    if config.mode == ProtectionMode::LegacyTag {
        if config.require_authentication {
            if !buyer.is_authenticated || buyer.customer_id.is_none() {
                push_error(&mut errors, &config.blocked_guest_message);
                return errors;
            }
        }
        if !config.approved_tags.is_empty() {
            if buyer.customer_id.is_none() || !buyer.has_any_approved_tag {
                push_error(&mut errors, &config.blocked_unapproved_message);
                return errors;
            }
        }
        return errors;
    }

    // Mode C — Strict B2B
    // 1. Must be an authenticated Shopify customer
    if !buyer.is_authenticated {
        push_error(&mut errors, &config.blocked_guest_message);
        return errors;
    }
    let Some(customer_id) = buyer.customer_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        push_error(&mut errors, &config.blocked_guest_message);
        return errors;
    };

    // 2. Must have a valid purchasingCompany context (company + location + contact where required)
    // NOTE: An approved customer tag alone NEVER satisfies Strict B2B!
    let Some(company_id) = buyer.company_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        push_error(&mut errors, &config.blocked_strict_b2b_message);
        return errors;
    };
    let Some(location_id) = buyer.location_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        push_error(&mut errors, &config.blocked_strict_b2b_message);
        return errors;
    };
    let contact_id = buyer.contact_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if config.require_company_contact && contact_id.is_none() {
        push_error(&mut errors, &config.blocked_strict_b2b_message);
        return errors;
    }

    // 3. Require Approvefy-verified app-owned approval evidence for the EXACT
    // (customer, company, contact, location) tuple.
    if config.require_company_approval {
        let grants = match parse_approval_grants(buyer.approval_grants_raw.as_deref()) {
            Ok(g) => g,
            Err(_) => {
                push_error(&mut errors, &config.blocked_strict_b2b_message);
                return errors;
            }
        };

        let matched = grants.iter().any(|g| {
            g.status == "approved"
                && g.customer_id == customer_id
                && g.company_id == company_id
                && g.location_id == location_id
                && match contact_id {
                    Some(cid) => g.contact_id.as_deref() == Some(cid),
                    None => !config.require_company_contact,
                }
        });

        if !matched {
            push_error(&mut errors, &config.blocked_strict_b2b_message);
            return errors;
        }
    }

    errors
}

/// Guest/approval checkout rules must not run during cart-only interactions.
/// Shopify revalidates the cart on `{% form 'localization' %}` language/country
/// changes (`CART_INTERACTION`). Returning `$.cart` errors there surfaces a
/// "Cart Error" page and blocks native language switching.
fn should_enforce_checkout_policy(step: Option<&schema::BuyerJourneyStep>) -> bool {
    matches!(
        step,
        Some(schema::BuyerJourneyStep::CheckoutInteraction)
            | Some(schema::BuyerJourneyStep::CheckoutCompletion)
    )
}

#[shopify_function]
fn cart_validations_generate_run(
    input: schema::run::Input,
) -> Result<schema::CartValidationsGenerateRunResult> {
    // Official Shopify guidance: gate checkout policy on buyerJourney.step so
    // localization / market / cart-building interactions are not blocked.
    if !should_enforce_checkout_policy(input.buyer_journey().step()) {
        return Ok(schema::CartValidationsGenerateRunResult {
            operations: vec![schema::Operation::ValidationAdd(
                schema::ValidationAddOperation { errors: vec![] },
            )],
        });
    }

    let config_raw = input
        .validation()
        .config()
        .map(|m| m.value().as_str());

    let buyer_identity = input.cart().buyer_identity();

    let is_authenticated = buyer_identity
        .map(|bi| *bi.is_authenticated())
        .unwrap_or(false);

    let customer = buyer_identity.and_then(|bi| bi.customer());
    let customer_id = customer.map(|c| c.id().to_string());
    let has_any_approved_tag = customer.map(|c| *c.has_any_tag()).unwrap_or(false);
    let approval_grants_raw = customer
        .and_then(|c| c.approval_grants())
        .map(|m| m.value().to_string());

    let purchasing_company = buyer_identity.and_then(|bi| bi.purchasing_company());
    let company_id = purchasing_company.map(|pc| pc.company().id().to_string());
    let contact_id = purchasing_company
        .and_then(|pc| pc.contact())
        .map(|ct| ct.id().to_string());
    let location_id = purchasing_company.map(|pc| pc.location().id().to_string());

    let buyer_ctx = BuyerContext {
        is_authenticated,
        customer_id,
        has_any_approved_tag,
        approval_grants_raw,
        company_id,
        contact_id,
        location_id,
    };

    let errors = evaluate_checkout_policy(config_raw, &buyer_ctx);

    Ok(schema::CartValidationsGenerateRunResult {
        operations: vec![schema::Operation::ValidationAdd(
            schema::ValidationAddOperation { errors },
        )],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn off_config() -> &'static str {
        r#"{"schemaVersion":1,"mode":"off","requireAuthentication":true,"approvedTags":["status:approved"],"requireCompanyApproval":true,"requireCompanyContact":true,"enabled":false,"configRevision":1}"#
    }

    fn legacy_config() -> &'static str {
        r#"{"schemaVersion":1,"mode":"legacy_tag","requireAuthentication":true,"approvedTags":["status:approved"],"requireCompanyApproval":false,"requireCompanyContact":false,"blockedGuestMessage":"Guest blocked","blockedUnapprovedMessage":"Tag required","enabled":true,"configRevision":2}"#
    }

    fn strict_config() -> &'static str {
        r#"{"schemaVersion":1,"mode":"strict_b2b","requireAuthentication":true,"approvedTags":["status:approved"],"requireCompanyApproval":true,"requireCompanyContact":true,"blockedGuestMessage":"Sign in required","blockedStrictB2bMessage":"Verified B2B company approval required","enabled":true,"configRevision":3}"#
    }

    fn valid_grant_json() -> String {
        r#"{"v":1,"grants":[{"cust":"gid://shopify/Customer/100","c":"gid://shopify/Company/200","l":"gid://shopify/CompanyLocation/300","ct":"gid://shopify/CompanyContact/400","s":"approved","rev":1}]}"#.to_string()
    }

    fn base_guest() -> BuyerContext {
        BuyerContext {
            is_authenticated: false,
            customer_id: None,
            has_any_approved_tag: false,
            approval_grants_raw: None,
            company_id: None,
            contact_id: None,
            location_id: None,
        }
    }

    #[test]
    fn mode_off_allows_everyone() {
        let errs = evaluate_checkout_policy(Some(off_config()), &base_guest());
        assert!(errs.is_empty());
    }

    #[test]
    fn cart_interaction_is_not_enforced_checkout_step() {
        // Localization / market switches run as CART_INTERACTION — must not enforce.
        assert!(!should_enforce_checkout_policy(Some(
            &schema::BuyerJourneyStep::CartInteraction
        )));
        assert!(should_enforce_checkout_policy(Some(
            &schema::BuyerJourneyStep::CheckoutInteraction
        )));
        assert!(should_enforce_checkout_policy(Some(
            &schema::BuyerJourneyStep::CheckoutCompletion
        )));
        assert!(!should_enforce_checkout_policy(None));
    }

    #[test]
    fn legacy_mode_blocks_guest_and_unapproved_allows_tagged_customer() {
        let guest_errs = evaluate_checkout_policy(Some(legacy_config()), &base_guest());
        assert_eq!(guest_errs.len(), 1);
        assert_eq!(guest_errs[0].message, "Guest blocked");

        let unapproved = BuyerContext {
            is_authenticated: true,
            customer_id: Some("gid://shopify/Customer/100".into()),
            has_any_approved_tag: false,
            ..base_guest()
        };
        let unapproved_errs = evaluate_checkout_policy(Some(legacy_config()), &unapproved);
        assert_eq!(unapproved_errs.len(), 1);
        assert_eq!(unapproved_errs[0].message, "Tag required");

        let approved = BuyerContext {
            has_any_approved_tag: true,
            ..unapproved
        };
        let ok_errs = evaluate_checkout_policy(Some(legacy_config()), &approved);
        assert!(ok_errs.is_empty());
    }

    #[test]
    fn strict_b2b_rejects_approved_tag_without_purchasing_company() {
        let buyer = BuyerContext {
            is_authenticated: true,
            customer_id: Some("gid://shopify/Customer/100".into()),
            has_any_approved_tag: true,
            approval_grants_raw: Some(valid_grant_json()),
            company_id: None,
            contact_id: None,
            location_id: None,
        };
        let errs = evaluate_checkout_policy(Some(strict_config()), &buyer);
        assert_eq!(errs.len(), 1);
        assert_eq!(errs[0].message, "Verified B2B company approval required");
    }

    #[test]
    fn strict_b2b_accepts_matching_verified_tuple() {
        let buyer = BuyerContext {
            is_authenticated: true,
            customer_id: Some("gid://shopify/Customer/100".into()),
            has_any_approved_tag: false, // Tag not required when verified B2B grant matches!
            approval_grants_raw: Some(valid_grant_json()),
            company_id: Some("gid://shopify/Company/200".into()),
            contact_id: Some("gid://shopify/CompanyContact/400".into()),
            location_id: Some("gid://shopify/CompanyLocation/300".into()),
        };
        let errs = evaluate_checkout_policy(Some(strict_config()), &buyer);
        assert!(errs.is_empty());
    }

    #[test]
    fn strict_b2b_rejects_wrong_company_location_contact_or_revoked_grant() {
        let base_ok = BuyerContext {
            is_authenticated: true,
            customer_id: Some("gid://shopify/Customer/100".into()),
            has_any_approved_tag: true,
            approval_grants_raw: Some(valid_grant_json()),
            company_id: Some("gid://shopify/Company/200".into()),
            contact_id: Some("gid://shopify/CompanyContact/400".into()),
            location_id: Some("gid://shopify/CompanyLocation/300".into()),
        };

        // Different company
        let wrong_company = BuyerContext {
            company_id: Some("gid://shopify/Company/999".into()),
            ..base_ok.clone()
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &wrong_company).len(), 1);

        // Different location
        let wrong_location = BuyerContext {
            location_id: Some("gid://shopify/CompanyLocation/999".into()),
            ..base_ok.clone()
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &wrong_location).len(), 1);

        // Wrong contact
        let wrong_contact = BuyerContext {
            contact_id: Some("gid://shopify/CompanyContact/999".into()),
            ..base_ok.clone()
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &wrong_contact).len(), 1);

        // Missing contact when required
        let missing_contact = BuyerContext {
            contact_id: None,
            ..base_ok.clone()
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &missing_contact).len(), 1);

        // Independent Shopify company membership without Approvefy grant
        let no_grant = BuyerContext {
            approval_grants_raw: None,
            ..base_ok.clone()
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &no_grant).len(), 1);

        // Revoked grant
        let revoked = BuyerContext {
            approval_grants_raw: Some(
                r#"{"v":1,"grants":[{"cust":"gid://shopify/Customer/100","c":"gid://shopify/Company/200","l":"gid://shopify/CompanyLocation/300","ct":"gid://shopify/CompanyContact/400","s":"revoked","rev":2}]}"#
                    .into(),
            ),
            ..base_ok
        };
        assert_eq!(evaluate_checkout_policy(Some(strict_config()), &revoked).len(), 1);
    }

    #[test]
    fn missing_malformed_or_unsupported_config_fails_closed() {
        let buyer = BuyerContext {
            is_authenticated: true,
            customer_id: Some("gid://shopify/Customer/100".into()),
            has_any_approved_tag: true,
            approval_grants_raw: Some(valid_grant_json()),
            company_id: Some("gid://shopify/Company/200".into()),
            contact_id: Some("gid://shopify/CompanyContact/400".into()),
            location_id: Some("gid://shopify/CompanyLocation/300".into()),
        };

        assert_eq!(evaluate_checkout_policy(None, &buyer).len(), 1);
        assert_eq!(evaluate_checkout_policy(Some("{corrupt json"), &buyer).len(), 1);
        assert_eq!(
            evaluate_checkout_policy(
                Some(r#"{"schemaVersion":99,"mode":"off","enabled":false}"#),
                &buyer
            )
            .len(),
            1
        );
        assert_eq!(
            evaluate_checkout_policy(
                Some(r#"{"schemaVersion":1,"mode":"unknown_mode","enabled":true}"#),
                &buyer
            )
            .len(),
            1
        );
    }
}
