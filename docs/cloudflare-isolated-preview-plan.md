# Isolated Cloudflare preview plan

This document prepares an isolated Workers preview. It is not approval to deploy, change Shopify URLs, or cut over from Vercel.

## Current production invariant

- Merchants continue to use `https://approvefy.vercel.app`.
- Shopify application URL, redirect URLs, webhook URI, and app proxy URL stay unchanged.
- Vercel remains the live runtime until a later explicit cutover.
- Production Shopify TOML files stay unchanged.
- `shopify.app.staging-dev.toml` still uses the production `client_id` and must not be used for Cloudflare preview OAuth.

## Isolated preview target

- Worker name: `approvefy-preview` (does not exist yet; do not reuse the existing `approvefy` placeholder Worker).
- `workers_dev`: false until the owner enables an access-controlled preview URL.
- `preview_urls`: false until the owner enables Access.
- Hyperdrive: a new isolated config named for Approvefy preview only. Do not reuse `offrefy-supabase`, `offrefy-supabase-v2`, `xloxi-smart-mailer-db`, or any other application's Hyperdrive ID.
- Database: a separate hosted non-production PostgreSQL database with synthetic test data only. Never production Supabase data, credentials, backups, or schema changes.
- Local Wrangler: isolated staging Postgres on `127.0.0.1:55433` / `approvefy_v2_staging`.
- Storage: dedicated non-production private Storage credentials. Do not copy production `SUPABASE_SECRET_KEY`. Do not set `APPROVEFY_LOCAL_STORAGE_DIR` on the preview Worker.
- Secrets: Wrangler secrets on `approvefy-preview` only. Never commit `.dev.vars` or production values in git.
- Shopify auth testing: a separate development Shopify app from `shopify.app.dev.example.toml`. Do not change the production app URLs.

## Hosted non-production database and Hyperdrive plan

Do not create these resources until the owner explicitly approves.

1. Create a new hosted PostgreSQL database used only for Approvefy preview.
2. Use the direct Postgres port `5432`. Do not use a transaction pooler on `6543`.
3. Load schema and synthetic fixtures only. Do not restore production backups.
4. After approval, create Hyperdrive with Wrangler:

```bash
npx wrangler hyperdrive create approvefy-preview-db --connection-string="postgresql://USER:PASSWORD@HOST:5432/approvefy_preview"
```

5. Put the new Hyperdrive ID into `wrangler.jsonc`. Never paste another application's ID.
6. Confirm with `npx wrangler hyperdrive list` that the new name is `approvefy-preview-db`.

## Preview-only secrets

After the Worker exists, set preview-only secrets with `npx wrangler secret put <NAME> --name approvefy-preview`:

- `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET` from the dedicated development Shopify app
- `SCOPES`
- `APPROVEFY_ENCRYPTION_KEY` generated for preview only
- `APPROVEFY_REGISTRATION_PASSWORD_KEY` generated for Hosted Preview only; never reuse Local Preview or production values. Keep `APPROVEFY_LEGACY_PASSWORD_WORKFLOW` unset until Classic accounts and `unauthenticated_write_customers` are verified.
- `SUPABASE_URL` and `SUPABASE_SECRET_KEY` for isolated preview Storage
- Optional: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEEPL_AUTH_KEY`, `CRON_SECRET`
- First preview should also set `APPROVEFY_DISABLE_OUTBOUND_EMAIL=1` until SMTP is live-verified on Workers
- Preview Worker must set `APPROVEFY_PREVIEW_ALLOWED_SHOP=test-kqnmlfaz.myshopify.com`
- Preview Worker must set `APPROVEFY_DURABLE_RATE_LIMIT=1` and a preview-only `APPROVEFY_RATE_LIMIT_PEPPER` (≥32 chars)
- Do not put Worker-wide Cloudflare Access in front of the preview hostname; Shopify OAuth, webhooks, and app proxy must remain reachable. Isolate the preview with the shop allowlist instead.

Do not print secret values. Do not rotate production credentials.

## Access-controlled preview endpoint

Keep `workers_dev` and `preview_urls` false until all of the following are approved:

1. Enable Cloudflare Zero Trust / Access.
2. Protect only `approvefy-preview` (Worker-level Access, all traffic).
3. Allow only the owner Cloudflare account or a named email.
4. Then enable a preview hostname for that Worker.
5. Point the dedicated development Shopify app URLs at that hostname.
6. Leave production Shopify URLs on `https://approvefy.vercel.app`.

Shopify OAuth, webhooks, and the app proxy cannot complete while the preview hostname stays unreachable. Access service tokens can be used later for automated checks.

## Owner actions required before preview deploy

1. Confirm the Cloudflare account is on Workers Paid if preview SSR exceeds the Free 10 ms CPU limit.
2. Create a **user-owned** Cloudflare API token if Builds API inspection is needed:
   - Account permission **Workers Builds Configuration: Edit**
   - Account permission **Workers Scripts: Read**
   - Account-owned tokens are rejected by the Builds API
3. Create the isolated hosted preview database with synthetic data.
4. Create Hyperdrive `approvefy-preview-db` and replace `REPLACE_WITH_ISOLATED_APPROVEFY_HYPERDRIVE_ID`.
5. Create a dedicated development Shopify app and a non-production TOML copied from `shopify.app.dev.example.toml`.
6. Put preview secrets on `approvefy-preview` only.
7. Enable Zero Trust Access for the preview Worker.
8. Explicitly approve an isolated preview deploy. Do not run `wrangler deploy` against production or the existing `approvefy` Worker.

## Suggested preview sequence after approval

1. `npm run build:cloudflare`
2. `npx wrangler deploy --dry-run` to validate the Worker bundle
3. Owner-approved `npx wrangler deploy` for `approvefy-preview` only
4. Exercise OAuth, sessions, webhooks, app proxy, Flow, registration, approvals, emails, and translations against isolated data
5. Keep Shopify production URLs on Vercel during this preview

## Rollback

1. Leave Shopify production URLs on `approvefy.vercel.app`. No Shopify production rollback is required if those URLs were never changed.
2. Disable or delete only the `approvefy-preview` Worker.
3. Delete only the isolated preview Hyperdrive config created for this app.
4. Revoke preview-only Worker secrets.
5. Confirm Vercel production still serves merchant traffic.
6. Do not restore production backups and do not modify production Supabase.

## Builds API 403

Wrangler OAuth currently lacks Builds scope. Minimum user-owned token permissions:

- Workers Builds Configuration Edit
- Workers Scripts Read

## Costs (not purchased)

- Workers Free: $0, 100,000 requests/day, 10 ms CPU per request
- Workers Paid: $5 USD/month minimum, 10 million requests and 30 million CPU-ms included
- Hyperdrive: included on Free (100,000 queries/day) and Paid (unlimited queries)
- Cloudflare Access / Zero Trust Free: $0 for up to 50 users
- Hosted preview Postgres: provider-dependent; not created in this step
