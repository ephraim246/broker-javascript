# Broker JavaScript

JavaScript migration target for `ephraim246/broker-laravel`. The Laravel repository remains unchanged and is the reference for database structure and feature behavior.

## Current status

The JavaScript application includes the main customer and administrator areas, authentication, account management, deposits, withdrawals, investment workflows, payment integrations, notifications, and trading-related modules. The migration is still being audited; passing automated tests does not yet prove full Laravel feature parity or live payment readiness.

## Run locally

**Important:** This application uses the existing Laravel MySQL schema. An empty database is not enough. For a local copy, create the schema from the original Laravel migrations or use a sanitized local database backup. Do not import an unredacted production dump into a development machine; it may contain real customer, transaction, contact, and access data. Then apply the JavaScript additive migrations listed below.

1. Install Node.js 20 or newer and MySQL.
2. Create an empty local MySQL database (for example, `broker`). Import `database/schema/laravel-base-schema.sql` into it. This is a schema-only bootstrap with 62 tables and no customer records. In MySQL Workbench, use **Server → Data Import → Import from Self-Contained File**, select that SQL file, choose your new schema as the target, and start the import. Do not import an unredacted production dump.
3. In this repository, copy `.env.example` to `.env` and set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` for that local database.
4. Set a private local `SESSION_SECRET` (at least 32 random characters). Keep the original Laravel `APP_KEY` if you need to read existing Laravel-encrypted 2FA values.
5. Apply `database/migrations/20261215_create_runtime_support_tables.sql` to create the Paystack settings and Telegram runtime tables; it is safe to run more than once. Then review the other SQL files in `database/migrations/` and apply only the columns/tables missing from your database. **For this 62-table schema-only bootstrap, do not run `20261214_add_missing_settings_columns.sql`**: its settings columns are already included here, and its `ALTER TABLE` statements would fail with duplicate-column errors. That file is for databases created from the original Laravel migrations, and only after checking which custom columns are absent. For modern investment plans, apply `20261214_add_modern_investment_plan_schema.sql` once; it adds the newer plan and payout columns/tables. The `mem_plans` creation migration is safe to run even if that table already exists.
6. Run `npm install`.
7. Run `npm run db:check` and fix any missing tables or columns it reports before starting the app.
8. Run `npm run seed:local` to add local-only site settings and manual Bank Transfer test methods. This command refuses to run when `NODE_ENV=production`.
9. If you imported the schema-only file into an empty database, set `LOCAL_ADMIN_FIRST_NAME`, `LOCAL_ADMIN_LAST_NAME`, `LOCAL_ADMIN_EMAIL`, and a strong `LOCAL_ADMIN_PASSWORD` in `.env`, then run `npm run admin:create`. Remove `LOCAL_ADMIN_PASSWORD` from `.env` after the account is created. Skip this step if your sanitized test database already contains an administrator.
10. Run `npm test`.
11. Run `npm start` and open `http://localhost:3000`.

For a fresh schema-only database, register a normal test user through the website. If you imported a sanitized backup, use only its test accounts. Configure SMTP and payment-provider test credentials only when testing those integrations. Never test deposits or withdrawals with real funds during local verification.

The repository's GitHub Actions workflow checks JavaScript syntax, route/controller imports, EJS templates, and automated tests. These checks do not replace testing against a real local MySQL database and test-mode payment accounts.

## Private identity and payment documents

New KYC identity documents and deposit proof images are stored under `storage/private/`, outside the public static-file directory. Administrators view them through authenticated routes. The application also blocks direct static access to legacy KYC and deposit proof files still stored under `public/uploads`. Keep `storage/private/` out of source control and include it in secure backups where required.

## Membership plan table for clean installs

The original database dump includes `mem_plans`, but the checked-in Laravel migrations do not create it. The JavaScript user dashboard reads this table, so clean installs that use Laravel migrations must apply `database/migrations/20261214_create_membership_plans.sql`. It uses `CREATE TABLE IF NOT EXISTS`, so it is safe to apply when the table already exists.

## Email verification

The Laravel email-verification workflow is implemented in the JavaScript application. New links use Laravel's SHA-1 email route hash and signed URL structure; older JavaScript SHA-256 links remain accepted until they expire. When `settings.enable_verification` is `true`, new web and API registrations receive a signed verification link that expires after 60 minutes. Users cannot open the dashboard until their email is verified. The verification page supports resending the email, with a limit of six requests per minute per account/IP.

Configure these values in `.env` before enabling verification:

- `APP_URL`: the exact public base URL of the application.
- `APP_KEY`: when present, this Laravel-compatible application key is preferred for verification URL signatures. Otherwise, `EMAIL_VERIFICATION_SECRET` or a strong `SESSION_SECRET` is used.
- `EMAIL_VERIFICATION_SECRET`: a long, random fallback secret used to sign verification links. Do not use the example placeholder or commit the real value.
- `SESSION_SECRET`: a separate long, random session secret.

Email delivery uses the administrator's **Settings → App Settings → Email Settings** configuration (Sendmail or SMTP). SMTP requires a host, port, encryption mode, username, password, and sender address. Environment variables `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` are supported as a fallback.

The original Laravel users table already contains the nullable `email_verified_at` column, so this workflow does not require a new user-table migration. Run `npm test` to execute the signed-link tests.

## User authenticator two-factor authentication

User accounts support authenticator-app TOTP codes and one-time recovery codes. Setup requires confirmation before 2FA is enabled; disabling it requires the current account password. Login challenges expire and limit verification attempts. Recovery codes are displayed once after setup, so users should store them securely.

To preserve authenticator secrets and recovery codes encrypted by the original Laravel application, set `APP_KEY` in the JavaScript environment to the exact original Laravel `APP_KEY` value. Do not generate a replacement key for an existing installation. Keep the key private and out of source control. If there are no existing Laravel-encrypted 2FA values, the JavaScript app can encrypt newly created values using its configured application/session secret.

Production deployments must set a unique `SESSION_SECRET` with at least 32 characters. The server now refuses to start in production with a missing, short, or known placeholder session secret.

## Browser session management

Web sessions are stored persistently in MySQL instead of Express's temporary in-memory store. The application creates a separate `javascript_sessions` table automatically; it does not overwrite the Laravel `sessions` table or its serialized payloads. Session lifetime defaults to the Laravel value of 120 minutes and can be changed with `SESSION_LIFETIME` (minutes). The login form's **Remember me** option keeps the session for 30 days by default; configure `REMEMBER_ME_DAYS` to change that period. Account settings show recent signed-in browsers/devices, and users can revoke every other session after confirming their password. Account deletion also removes that user's stored sessions.

## Sign-in rate limits and remembered sessions

Sign-in attempts are limited to five failed attempts per minute for each email/username and IP combination, matching Fortify's configured login limiter. Authenticator challenges also allow at most five attempts per minute. The login form's **Remember me** option extends the persistent session lifetime using `REMEMBER_ME_DAYS`.

## Transaction notifications

Manual deposit-proof submissions and withdrawal requests create in-app notifications for the user and all admins; deposit proofs also send pending-review emails. Successful gateway deposits and admin-approved deposits send confirmation emails. Investment-plan and legacy trade purchases create user/admin notifications and send the admin purchase email. Copy-trading start/stop and bot investment/cancellation actions send account emails; automated copy-trading and investment ROI notifications are handled by their trading engines. Successful account transfers email the recipient.

## Password confirmation

The Laravel-compatible `/user/confirm-password` screen and POST endpoint are implemented. A successful confirmation records the confirmation time in the user's server-side session; incorrect passwords do not set the confirmation state.

## Registration CAPTCHA

The web registration form supports the original Google reCAPTCHA v2 checkbox flow. When the platform setting `captcha` is `true`, configure `NOCAPTCHA_SITEKEY` and `NOCAPTCHA_SECRET` in `.env`. The browser widget is displayed and the server verifies `g-recaptcha-response` with Google's siteverify endpoint before creating the account. Missing keys, invalid tokens, and verification-service failures are rejected. The Laravel API registration endpoint remains unchanged because the original API registration action did not require CAPTCHA.

## PayPal deposits

PayPal deposits now use server-created Orders v2 and a server-side capture. The old Laravel callback credited the requested amount without verifying the PayPal order; the JavaScript version does not trust that callback. It verifies the captured order ID, account reference, amount, currency, and completed capture status before crediting the deposit exactly once. Deposit bonuses and referral commissions are recorded transactionally.

Configure the PayPal client ID and secret in **Admin → Settings → Payment Settings**, or set `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` in the server environment. `PAYPAL_MODE=sandbox` is the default; set it to `live` only when using live PayPal credentials and after sandbox tests pass. Never put the client secret in browser code. The admin gateway page does not display saved provider secrets; leave a secret field blank to keep its current value.

## Paystack deposits

To enable Paystack checkout, set `APP_URL` to the public HTTPS URL of this application and configure the Paystack secret key either in **Admin → Settings → Payment Settings** or with `PAYSTACK_SECRET_KEY`. The callback endpoint is `/paystackcallback`. Keep the secret key on the server only; never expose it in browser code. The gateway verifies each transaction with Paystack before crediting the account, and uses the provider reference to prevent duplicate credits.

## Stripe card deposits

Stripe card deposits use server-created PaymentIntents and the Stripe Payment Element. The server verifies the PaymentIntent directly with Stripe before crediting the account; client-side success messages are never trusted. Deposit bonuses and referral commissions are credited in the same database transaction, and repeat confirmations do not credit the same deposit twice.

Configure the Stripe secret key, publishable key, currency, and provider in **Admin → Settings → Payment Settings** (`s_s_k`, `s_p_k`, `s_currency`, and `credit_card_provider=Stripe`). Set `STRIPE_WEBHOOK_SECRET` in `.env` to the signing secret for a Stripe webhook endpoint pointing to `https://YOUR-DOMAIN/stripe/webhook`. Subscribe to `payment_intent.succeeded`. The authenticated return route also verifies the PaymentIntent directly, while the webhook covers cases where the customer closes the page before returning.

Use Stripe test keys and test cards first. Do not enable live card deposits until the webhook is configured, the database schema is verified, and test deposits confirm that only successful Stripe payments credit balances.

## Legacy manual trade schema compatibility

The admin manual-trade workflow writes legacy trade attributes to `user_plans` and leverage to `tp__transactions`. After backing up the database and checking for existing custom columns, run `database/migrations/20261214_add_legacy_trade_history_fields.sql` once after the original Laravel migrations. This keeps the original `activate` field and adds the separate `active`, asset, leverage, and trade-side fields used by the legacy trade-history screen. Do not run it twice without checking the schema first.

## Legacy user trading-progress schema compatibility

The admin trading-progress control updates `users.progress`, a field referenced by the original controller but absent from the checked-in Laravel users-table migration. Back up the database, check for an existing custom `progress` column, then run `database/migrations/20261214_add_user_trading_progress.sql` once before using this control.

## Legacy plan catalog schema compatibility

The legacy admin plan form stores a display tag in the original `plans` table, but the checked-in Laravel base migration does not declare that column. Back up the database, check for an existing custom `tag` column, then run `database/migrations/20261214_add_legacy_plan_tag.sql` once before using the legacy plan editor.

## Settings schema compatibility

The Laravel base migrations do not define every settings field referenced by the newer admin settings pages. For a database created from the original Laravel migrations, back it up, check for existing custom columns, and run `database/migrations/20261214_add_missing_settings_columns.sql` only for columns that are absent; its `ALTER TABLE` statements are one-time operations. For the repository's 62-table schema-only bootstrap, those settings columns are already present, so skip that file and run `database/migrations/20261215_create_runtime_support_tables.sql` instead. The support-table migration creates the Paystack settings table and Telegram runtime tables with `IF NOT EXISTS`, and can safely be rerun.

## Withdrawal configuration

Withdrawal email delivery uses the SMTP settings in `.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and optionally `SMTP_FROM`.

Automatic CoinPayments withdrawals require either `COINPAYMENTS_PUBLIC_KEY` and `COINPAYMENTS_PRIVATE_KEY`, or the existing Laravel-compatible credentials row in `cp_transactions` (id 1, columns `cp_p_key` and `cp_pv_key`). The integration sends `auto_confirm=0`, matching the original Laravel trait and leaving CoinPayments email confirmation enabled. Gateway credentials must be valid and the merchant account must be funded.

Do not test automatic withdrawals with real funds until the CoinPayments account, supported currencies, wallet addresses, database schema, and withdrawal fees have been verified. Keep all secrets out of Git and use environment variables in deployment.

## CoinPayments integration

The JavaScript service supports CoinPayments deposits and withdrawals using server-side HMAC-authenticated API requests. Configure the public/private API keys and merchant ID/IPN secret in **Admin → Settings → Payment Settings**, or provide `COINPAYMENTS_PUBLIC_KEY`, `COINPAYMENTS_PRIVATE_KEY`, `COINPAYMENTS_MERCHANT_ID`, and `COINPAYMENTS_IPN_SECRET` in the server environment. The public callback URL is `APP_URL/coinpayments/ipn`; it must be reachable over HTTPS in production. The signed IPN is checked against the saved merchant ID and IPN secret, then the transaction is independently queried through the authenticated CoinPayments API. The server checks the transaction ID, currency, expected amount, and final provider status before crediting a deposit. Deposit bonuses and referral commissions are recorded in the same database transaction, and duplicate notifications do not credit the same deposit twice. The Laravel-compatible `cp_transactions` row with id 1 stores gateway configuration.

The Laravel repository also contains an old `new_p` callback branch that credits a balance from request-supplied user and amount values without authenticating a completed provider transaction. That unsafe behavior is deliberately disabled in the JavaScript compatibility route: only the initial `new` action can start a payment, and any legacy `new_p` request is rejected. Do not manually credit accounts from callback query parameters.

## Telegram signal bot

The Laravel BotMan workflow at `/get-started` is handled by the JavaScript Telegram webhook. Authorized operators can start a conversation, post a trading signal through the external signal provider, look up a signal by reference, and publish a result update. Conversation state is stored in MySQL and expires after 40 minutes.

1. Configure the Telegram bot token in **Admin → Signal Settings** (`settings_conts.telegram_bot_api`).
2. Configure the signal provider merchant key in `settings.merchant_key` and its license/purchase code in `settings_conts.purchase_code`.
3. Set `TELEGRAM_ALLOWED_USER_IDS` to a comma-separated list of trusted Telegram numeric user IDs. If the allowlist is empty, the bot ignores all users.
4. Set `TELEGRAM_WEBHOOK_SECRET` to a long random secret, then register the webhook with Telegram using the same `secret_token`. This secret is required; requests without a valid Telegram secret header are rejected.
5. Set the webhook URL to `https://YOUR-DOMAIN/get-started` and allow `message` and `callback_query` updates.

Telegram update IDs are recorded to prevent duplicate processing. If processing fails after an update is claimed, the claim is released and an error response allows Telegram to retry. Do not expose the bot token or webhook secret in source control. The GET endpoint only reports availability; Telegram sends updates using POST.

## Modern investment plans

The newer Laravel investment-plan workflow is now ported in JavaScript. Customer features include browsing and filtering active plans, plan details with expected-return examples, balance or external-payment purchases, optional compounding, payment-reference and proof-image submission, pending cancellation, investment history with pagination, individual investment details, payout history, and a printable account-specific agreement. Admin features include plan CRUD, category CRUD and activation, individual feature CRUD, user-plan review and approval/cancellation, and manual payouts.

The original Laravel URLs under `/plans` and the JavaScript dashboard URLs are both supported. The modern plan routes preserve the original email-verification and KYC access requirements.

**Required database preparation:** after backing up the database and checking the deployed schema for existing columns, run `database/migrations/20261214_add_modern_investment_plan_schema.sql` once after the original Laravel migrations. This additive migration keeps the legacy `user_plans` columns intact, adds the newer model fields, and creates `plan_features` and `plan_payouts`. Do not run it twice: its `ALTER TABLE` statements are intentionally one-time operations. Check for pre-existing columns/tables first if your database has already received manual schema changes.

The legacy trading-plan flow remains separate from the newer investment-plan flow. The original Laravel repository remains the source of truth and is not modified.

## Password reset

The user sign-in flow includes **Forgot Password**. Reset requests use the Laravel-compatible `password_resets` table, store new random tokens as bcrypt hashes (matching Laravel), and continue accepting older JavaScript SHA-256 token hashes. Requests are throttled to one per email every 60 seconds. Reset links expire after 60 minutes. Configure `APP_URL` and the SMTP or Sendmail settings before testing email delivery. Reset links use Laravel's `/reset-password/{token}?email=...` URL shape. The reset updates the existing user's password hash and deletes the token after successful use.


## Admin password recovery

The admin sign-in page includes a recovery flow. It sends a six-digit code to the active admin email address; the code expires after 15 minutes and is stored only as a SHA-256 hash. Requests are rate-limited, incorrect code attempts are limited, and a successful reset deletes the code. Admin recovery records use an `admin:` email prefix in the existing Laravel-compatible `password_resets` table so they do not collide with user password-reset records. Configure the Admin Email Settings or SMTP environment variables before testing delivery.


## Social sign-in

Google and Facebook OAuth sign-in are supported through the authorization-code flow with session-bound, short-lived state validation. Configure each provider's client ID, client secret, and exact callback URL in `.env`; callback URLs must also be registered in the provider developer console. Google sign-in requires a verified email address. Facebook sign-in additionally requires a supported `FACEBOOK_GRAPH_VERSION`. Other Laravel Socialite provider routes are not enabled because the checked-in Laravel services configuration only defines Google and Facebook credentials.


## Crypto exchange history ownership

Before using cryptocurrency exchanges on an existing database, run
`database/migrations/20261214_add_user_id_to_crypto_records.sql` once. The legacy
`crypto_records` table did not store a user ID, so old records are left unassigned
rather than exposed to every account. New exchanges are saved with the authenticated
user ID, and the history page displays only that user's records. Back up the database
before applying the SQL migration.

## Scheduled tasks and external cron

Laravel's checked-in scheduler runs the crypto-price update and market-instrument update every 10 minutes, and notification cleanup weekly. The market-price-history task and the newer plan-ROI schedule are commented out in the Laravel scheduler, so they are not treated as required automatic Laravel jobs.

The JavaScript app exposes authenticated cron endpoints; configure your hosting provider's scheduler (or system cron) to call them with the CRON_KEY query parameter. Match the source scheduler cadence for the migrated tasks:

- Every 10 minutes: `/run-crypto-update` and `/run-market-update` (or the combined `/fetchMarket` endpoint, but do not call both combined and individual endpoints in the same interval).
- Weekly: `/cron/notifications-cleanup`.
- The combined `/cron` endpoint runs investment ROI, automatic trading, copy trading, and bot trading. These are JavaScript automation workflows beyond the active Laravel scheduler entries; enable them only after choosing and documenting an operational cadence appropriate to the trading strategy and verifying that duplicate concurrent runs are prevented.
- `/market/prices` collects market-price history. The corresponding Laravel scheduler entry is commented out; do not schedule it unless this feature is intentionally enabled.

All endpoints reject requests unless `CRON_KEY` is configured and matches. Keep the key private, use HTTPS, and configure the scheduler to avoid overlapping executions. The application does not start a background scheduler automatically.

## Migration verification status (15 December 2026)

A source-to-target repository inventory found 374 Laravel Blade view files, 61 Laravel migration files, and 57 Eloquent model files. The JavaScript target contains 240 EJS views and 10 SQL migration files. These are inventory counts, not a claim that every source file maps one-to-one; framework-generated and duplicated theme views may be consolidated in JavaScript.

The JavaScript target now includes account profile settings, two-factor authentication, browser-session management, notification pages, and Sanctum-compatible API token creation and revocation. The admin pages also have local fallback states when optional signal, trading-account, or course-provider credentials are not configured.

The migration is **still not certified complete or production-ready**. Remaining verification includes a full route/controller behavior comparison, complete database schema and migration parity (including upgrades from existing Laravel databases), payment-provider end-to-end testing with real sandbox credentials, notification/email-template parity, all Laravel error-page behavior, and end-to-end tests for user and admin workflows. External integrations cannot be fully verified until valid provider credentials and sandbox accounts are supplied. CoinPayments IPN signature/accounting checks and PayPal order/capture handling have automated tests, but live sandbox deposits still need to be completed for PayPal, CoinPayments, Stripe, Paystack, and Flutterwave. The latest dependency audit reported zero vulnerabilities; continue checking it as packages change. The Laravel wallet-connect mnemonic submission endpoint is intentionally not reproduced: collecting wallet recovery phrases would put users' funds at risk.
