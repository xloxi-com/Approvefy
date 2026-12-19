# Customer Registration Form - Theme Extension

This theme app extension adds a custom registration form with manual approval workflow to your Shopify store.

## Features

- **App Embed Block**: Enable/disable the custom registration system from the theme editor
- **Custom Form Fields**: Additional fields for company name, phone number, etc.
- **Pending Approval Messages**: Automatic notifications to customers after registration
- **Seamless Integration**: Works with existing Shopify customer registration

## Installation

The extension is automatically included with the B2B Customer Validation app.

## How to Enable

1. **Install the App**: Make sure the B2B Customer Validation app is installed on your store
2. **Go to Theme Editor**: 
   - Navigate to **Online Store > Themes**
   - Click **Customize** on your active theme
3. **Enable App Embed**:
   - Click on **App embeds** in the left sidebar (bottom section)
   - Find **"Approvefy"**
   - Toggle it **ON**
4. **Configure Settings**:
   - **Enable Custom Registration Form**: Toggle to enable/disable
   - **Show Pending Approval Message**: Display message after registration
   - **Pending Approval Message**: Customize the message text
5. **Save** your changes

## Usage

Once enabled:
- New customers registering will see additional custom fields
- After registration, they'll see a pending approval message
- Admin can approve/deny customers from the app dashboard
- Approved customers can log in normally

## Files Structure

```
extensions/registration-form/
├── shopify.extension.toml          # Extension configuration
├── blocks/
│   ├── app-embed.liquid             # App embed block with settings (loads storefront scripts)
│   └── registration-form.liquid     # Registration Form section block
├── snippets/
│   ├── registration-form-embed.liquid  # Storefront config + script loader
│   └── checkout-guard-early.liquid     # Early guest checkout guard
└── assets/
    ├── registration-form.js / .css     # Registration form runtime + styles
    └── guest-checkout-guard.js / .css  # Checkout guard runtime + styles
```

`registration-form.js` and `registration-form.css` load only where a form can render: `/account/register`,
`/pages/customer-registration`, the theme editor, and pages with a Registration Form block. The checkout
guard loads on every page while the app embed is on.

## Editing the storefront scripts

`assets/registration-form.js` and `assets/guest-checkout-guard.js` are minified build output. Edit the
readable sources in `extensions-src/registration-form/` (kept outside this folder because Shopify uploads
every extension file), then from the app root run:

```
npm run build:storefront   # regenerate the minified assets (also runs before npm run deploy)
npm run check:storefront   # fail if the assets are out of date with the sources
npm test                   # asset sync + per-page asset placement tests
npm run test:storefront:e2e  # browser checks of checkout guard, sign-in redirect and form (needs Microsoft Edge;
                             # the flag dropdown check also needs internet access to flagcdn.com)
```

## Customization

You can customize the form fields and styling by editing the files in the extension directory.

## Support

For issues or questions, contact the app developer.
