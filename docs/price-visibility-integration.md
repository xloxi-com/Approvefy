# Price visibility — integration and rollback

Price visibility is a storefront UX feature. It hides prices in supported Online Store themes. It is not confidential B2B pricing.

Public Shopify product JSON (`/products/<handle>.js`), collection JSON, predictive search JSON, and the Storefront API can still expose catalog prices. True confidential pricing requires Shopify catalogs or price lists.

Price visibility never grants checkout authorization. Existing Checkout Protection and the Cart and Checkout Validation Function remain the server-side authority.

## Supported themes

Liquid-first hiding is supported when the **Approvefy** app embed is enabled on:

- Dawn
- Horizon
- Trade
- Xloxi price hosts such as `.xfc-price` when those selectors are present in the built-in list or saved as merchant custom price selectors

Verified status in Settings is based on the published theme name: Dawn, Horizon, or Trade. Liquid `theme.name` can be a merchant label such as `ECO-OI/main`, so a Horizon schema theme may still start as a generic adapter. Other themes stay Partial and use conservative generic selectors. Optional custom price, card, and purchase selectors can be saved for unsupported markup. Those custom price hosts stay visible and receive the first-paint replacement; Approvefy does not `display:none` them. Approvefy does not edit merchant theme files.

App embed JavaScript cannot rewrite arbitrary theme markup. Liquid evaluates trusted customer eligibility and emits critical CSS in the app embed before first paint. Built-in hosts and merchant custom price selectors stay visible as replacement slots: original amounts are hidden, and the status message is painted on that visible host. JavaScript then hydrates the same host with one semantic status link or message, using the same typography and box metrics as the first-paint copy, and removes the first-paint copy only after that CTA exists. Custom selectors must not `display:none` the replacement host. Client-side hiding is storefront UX, not confidential pricing.

## Merchant setup

1. Open **Approvefy → Settings → Store**.
2. In **Price visibility**, enable **Enable price restriction** and save.
3. Confirm the Approvefy app embed is on in the theme editor.
4. Keep **Checkout Protection** enabled if restricted customers must also be blocked from checkout.

The feature is off by default for existing merchants.

## Rollback

1. Turn **Enable price restriction** off and save.
2. Themes show prices normally.
3. Existing checkout protection, registration records, and approval workflows stay in place.
4. If needed, disable the Approvefy app embed. That also disables other Approvefy storefront features.

## Sync and revocation

Approved access requires both Approvefy registration provenance and the verified approval state stored in the app-owned customer metafield `$app:approvefy.price_access`.

If approval or revocation synchronization fails, storefront access fails closed for missing or unverified state. Missing `$app:approvefy.price_access` is treated as unresolved, not as an unregistered customer. Logged-in unregistered customers receive the registration CTA only after Approvefy writes `st=unregistered`. Revocation is not instant when Shopify metafield sync fails. A previously approved customer metafield can remain visible until the revoked state is written successfully.

Replacement messages stay inside the existing price host so empty-wrapper cleanup cannot hide the CTA. First-paint CSS replacements are hydrated in place rather than waiting for the registration bundle or `/config`.

## Remaining limitations

- Price hiding is Online Store UX. It is not confidential pricing.
- Unsupported or heavily customized themes may miss some price or purchase selectors. Custom selectors are optional and stay Partial until coverage is confirmed.
- Dawn and Trade cart line items also show a unit price in `.cart-item__details`. Variant option rows stay visible.
- Direct purchase attempts are blocked only when existing Checkout Protection / Cart and Checkout Validation is active.
- Approval shows prices only after `$app:approvefy.price_access` is written and verified. Missing or failed sync fails closed.
- Revocation hides prices only after the revoked metafield is written. Sync failure does not claim instant revocation.
- Theme editor preview leaves prices visible so merchants can still edit the theme.

## Local preview

1. Run the existing isolated Shopify dev command for this repo, for example `node scripts/staging/run-shopify-dev-isolated.cjs --store=<dev-store>.myshopify.com`.
2. Open **Settings → Store**, enable price restriction, and save.
3. Enable the Approvefy app embed on a Dawn, Horizon, or Trade theme.
4. Check guest, logged-in, pending, approved, rejected, and revoked customers on product, collection, search, cart, and cart drawer views.
5. Disable the setting and confirm prices return. Checkout Protection stays unchanged.
