# Broker JavaScript

JavaScript migration target for ephraim246/broker-laravel.

## Status

Migration is in progress. The Laravel repository is the source of truth and is not modified by this project.

The initial Express application foundation is present: EJS, MySQL connection, sessions, shared settings middleware, and a public URL route map based on Laravel routes/web.php.

## Run locally

1. Install Node.js 20 or newer and MySQL.
2. Copy .env.example to .env and enter your database details.
3. Run npm install.
4. Run npm start.

Important: Laravel uses Eloquent, Blade, Sanctum/Jetstream, Fortify, Livewire and payment/trading integrations. These features still require explicit porting. This initial foundation is not a completed migration.

## Email verification

The Laravel email-verification workflow is implemented in the JavaScript application. When `settings.enable_verification` is `true`, new web and API registrations receive a signed verification link that expires after 60 minutes. Users cannot open the dashboard until their email is verified. The verification page supports resending the email, with a limit of six requests per minute per account/IP.

Configure these values in `.env` before enabling verification:

- `APP_URL`: the exact public base URL of the application.
- `EMAIL_VERIFICATION_SECRET`: a long, random secret used to sign verification links. Do not use the example placeholder or commit the real value.
- `SESSION_SECRET`: a separate long, random session secret.

Email delivery uses the administrator's **Settings → App Settings → Email Settings** configuration (Sendmail or SMTP). SMTP requires a host, port, encryption mode, username, password, and sender address. Environment variables `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` are supported as a fallback.

The original Laravel users table already contains the nullable `email_verified_at` column, so this workflow does not require a new user-table migration. Run `npm test` to execute the signed-link tests.

## User authenticator two-factor authentication

User accounts support authenticator-app TOTP codes and one-time recovery codes. Setup requires confirmation before 2FA is enabled; disabling it requires the current account password. Login challenges expire and limit verification attempts. Recovery codes are displayed once after setup, so users should store them securely.

To preserve authenticator secrets and recovery codes encrypted by the original Laravel application, set `APP_KEY` in the JavaScript environment to the exact original Laravel `APP_KEY` value. Do not generate a replacement key for an existing installation. Keep the key private and out of source control. If there are no existing Laravel-encrypted 2FA values, the JavaScript app can encrypt newly created values using its configured application/session secret.

Production deployments must set a unique `SESSION_SECRET` with at least 32 characters. The server now refuses to start in production with a missing, short, or known placeholder session secret.

## Registration CAPTCHA

The web registration form supports the original Google reCAPTCHA v2 checkbox flow. When the platform setting `captcha` is `true`, configure `NOCAPTCHA_SITEKEY` and `NOCAPTCHA_SECRET` in `.env`. The browser widget is displayed and the server verifies `g-recaptcha-response` with Google's siteverify endpoint before creating the account. Missing keys, invalid tokens, and verification-service failures are rejected. The Laravel API registration endpoint remains unchanged because the original API registration action did not require CAPTCHA.

## Paystack deposits

To enable Paystack checkout, set `APP_URL` to the public HTTPS URL of this application and set `PAYSTACK_SECRET_KEY` to the secret key from your Paystack dashboard. The callback endpoint is `/paystackcallback`. Keep the secret key on the server only; never expose it in browser code. The gateway verifies each transaction with Paystack before crediting the account, and uses the provider reference to prevent duplicate credits.

## Stripe card deposits

Stripe card deposits use server-created PaymentIntents and the Stripe Payment Element. The server verifies the PaymentIntent directly with Stripe before crediting the account; client-side success messages are never trusted. Deposit bonuses and referral commissions are credited in the same database transaction, and repeat confirmations do not credit the same deposit twice.

Configure the Stripe secret key, publishable key, currency, and provider in **Admin → Settings → Payment Settings** (`s_s_k`, `s_p_k`, `s_currency`, and `credit_card_provider=Stripe`). Set `STRIPE_WEBHOOK_SECRET` in `.env` to the signing secret for a Stripe webhook endpoint pointing to `https://YOUR-DOMAIN/stripe/webhook`. Subscribe to `payment_intent.succeeded`. The authenticated return route also verifies the PaymentIntent directly, while the webhook covers cases where the customer closes the page before returning.

Use Stripe test keys and test cards first. Do not enable live card deposits until the webhook is configured, the database schema is verified, and test deposits confirm that only successful Stripe payments credit balances.

## Settings schema compatibility

The Laravel base migrations do not define every settings field referenced by the newer admin settings pages. After backing up the database, check for existing custom columns and run `database/migrations/20261214_add_missing_settings_columns.sql` once after the original Laravel migrations. It adds the missing payment, KYC, social-login, transfer, and gateway settings fields, extends `settings_conts`, and creates the Paystack settings row/table used by the admin gateway form. Do not run it twice without checking the schema first.

## Withdrawal configuration

Withdrawal email delivery uses the SMTP settings in `.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and optionally `SMTP_FROM`.

Automatic CoinPayments withdrawals require either `COINPAYMENTS_PUBLIC_KEY` and `COINPAYMENTS_PRIVATE_KEY`, or the existing Laravel-compatible credentials row in `cp_transactions` (id 1, columns `cp_p_key` and `cp_pv_key`). The integration sends `auto_confirm=0`, matching the original Laravel trait and leaving CoinPayments email confirmation enabled. Gateway credentials must be valid and the merchant account must be funded.

Do not test automatic withdrawals with real funds until the CoinPayments account, supported currencies, wallet addresses, database schema, and withdrawal fees have been verified. Keep all secrets out of Git and use environment variables in deployment.

## Telegram signal bot

The Laravel BotMan conversation at `/get-started` is now handled by the JavaScript Telegram webhook. It supports posting a trading signal, looking up a signal by reference, and submitting its result. Conversation state is stored in MySQL and expires after 40 minutes.

1. Configure the Telegram bot token in the admin signal-provider settings (the `settings_conts.telegram_bot_api` field).
2. Set `TELEGRAM_ALLOWED_USER_IDS` to a comma-separated list of Telegram numeric user IDs allowed to operate the bot. Requests from all other users are ignored.
3. Set `TELEGRAM_WEBHOOK_SECRET` to a long random value (required), then register the webhook with Telegram using the same value as `secret_token`. The webhook URL is `https://YOUR-DOMAIN/get-started`.
4. The bot calls the signal provider using the merchant key stored in `settings.merchant_key`.

Do not expose the bot token or webhook secret in source control. The `/get-started` GET endpoint only reports that the webhook endpoint is available; Telegram sends updates using POST.

## MT4 managed-account credentials

MT4 account submissions now charge the server-configured monthly, quarterly, or yearly fee inside a database transaction. Investor passwords are encrypted with AES-256-GCM before storage and are never sent to the browser after submission. Admin processing decrypts the password only on the server when forwarding the pending account to the configured trading provider. Customer account deletion and renewal are scoped to the signed-in owner.

Set `MT4_CREDENTIALS_ENCRYPTION_KEY` in `.env` to a unique 32-byte key encoded as 64 hexadecimal characters. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Back it up securely: losing or changing this key makes previously encrypted investor passwords unrecoverable. Do not commit the real key.

After backing up the database and checking for existing custom columns, run `database/migrations/20261214_add_mt4_management_fields.sql` once. It adds the MT4 account-name and reminder fields and expands the password column to hold authenticated ciphertext. Existing legacy plaintext records remain readable by the admin processing code until they are replaced; new submissions require the encryption key.

## Automatic bot trading

The Laravel bot-trading profit engine is ported to `services/botTradingEngine.js`. It checks active bot investments, records simulated profit/loss trades, credits simulated profits to account balances, and returns remaining investment balances when an investment expires. It also writes the corresponding transaction and in-app notification records.

Set a long random `CRON_KEY` in `.env`, then configure your hosting scheduler to request:

```text
GET https://YOUR-DOMAIN/cron/bot-trading?key=YOUR_CRON_KEY
```

Run the endpoint only on a trusted scheduler and keep the key secret. The engine runs only when `settings.trade_mode` is `on`.

**Important:** this is a port of the original Laravel simulation. It generates synthetic trade outcomes and uses fixed example prices; it does not connect to a live exchange or execute real market orders. Do not treat its generated returns as real trading performance.


## Market data and scheduled tasks

Configure `FINNHUB_API_KEY` in `.env` for stock, forex, index, and commodity quotes. The crypto updater uses CoinGecko's public markets endpoint.

Protected cron endpoints use the same `CRON_KEY`:
- `GET /run-crypto-update?key=...` refreshes the top 50 CoinGecko crypto instruments.
- `GET /run-market-update?key=...` refreshes instruments from Finnhub.
- `GET /fetchMarket?key=...` runs both market-data updates.
- `GET /market/prices?key=...` collects one-minute historical price candles into `market_prices`.
- `GET /cron/notifications-cleanup?key=...` removes notifications older than 30 days by default; optional `days` and `read-only=true` parameters are supported.
- `GET /cron?key=...` runs investment ROI, trading, copy-trading, and bot-trading tasks.

The legacy Laravel scheduler runs the crypto and market updates every ten minutes. Configure your hosting scheduler to call `/fetchMarket` at that cadence. Configure `/cron` at the cadence appropriate for your trading and investment processing. Finnhub usage is rate-limited; large instrument lists can take several minutes. Verify API quotas and database schema before enabling frequent scheduled calls.

The historical price collector uses CoinGecko for crypto snapshots and Finnhub candles for other instruments. The notification cleanup endpoint defaults to all notifications older than 30 days, matching Laravel's cleanup command. Laravel schedules it weekly, so configure your hosting scheduler to call `/cron/notifications-cleanup?key=YOUR_CRON_KEY` once per week. Use `read-only=true` to restrict deletion to read notifications.


## API authentication

The original `POST /api/create-account` and `GET /api/user` endpoints are mounted under `/api`. The user endpoint accepts a stateful browser session or a Sanctum personal access token in the standard `Authorization: Bearer ID|TOKEN` format and verifies its SHA-256 hash against `personal_access_tokens`. The API registration endpoint preserves the original controller behavior, including optional signed email verification when enabled.

After backing up the database, apply `database/migrations/20261214_create_personal_access_tokens.sql` once to create Sanctum-compatible token storage. Existing Laravel Sanctum tokens remain compatible. The original Laravel app's API token-management UI is not exposed as a separate JavaScript page; this migration restores the API authentication contract.

The Laravel-compatible `GET /api/user` endpoint accepts a Sanctum personal access token in the standard `Authorization: Bearer ID|TOKEN` format and verifies its SHA-256 hash against `personal_access_tokens`. It also accepts an authenticated web session, matching Sanctum's stateful browser authentication behavior. The API registration endpoint preserves Laravel's response and does not issue a token, matching the original controller.


### Flutterwave deposits

Set `FLW_SECRET_KEY` in the server environment. The deposit form can POST to `/payviaflutterwave`; Flutterwave returns to `/rave/callback`. The callback verifies the transaction directly with Flutterwave, checks the user, amount, and currency, and credits the deposit once inside a database transaction. Configure the Flutterwave dashboard redirect URL to your deployed `/rave/callback` URL. Test with Flutterwave test credentials before enabling live payments.


### Investment plan categories

Admin plan categories are available at `/admin/plans/categories`. Administrators can create, edit, and delete categories. Deleting a category removes its plan-category links first; it does not delete the plans themselves.


## Telegram signal bot

The Laravel `/get-started` BotMan workflow is now ported as a Telegram webhook. Authorized operators can start a conversation with `Hi`, post a trading signal through the external signal provider, or look up a signal and publish a result update. Conversation state is stored in `telegram_bot_sessions`.

Configure the Telegram bot token in **Admin → Signal Settings**. The token is stored in `settings_conts.telegram_bot_api`; the external signal provider uses `settings.merchant_key` and `settings_conts.purchase_code`. Set `TELEGRAM_ALLOWED_USER_IDS` to a comma-separated list of trusted Telegram numeric user IDs. If this allowlist is empty, the bot ignores all users. Optionally set `TELEGRAM_WEBHOOK_SECRET` and configure the same `secret_token` with Telegram.

Set the Telegram webhook URL to `https://YOUR-DOMAIN/get-started` and allow `message` and `callback_query` updates. The settings compatibility migration adds the required `telegram_bot_api`, `purchase_code`, and conversation-session schema. The bot uses the existing external signal provider; that provider's merchant key and license must be active before signal actions can succeed.


## Modern investment plans

The newer Laravel investment-plan workflow is now ported in JavaScript. Customer features include browsing and filtering active plans, plan details with expected-return examples, balance or external-payment purchases, optional compounding, payment-reference and proof-image submission, pending cancellation, investment history with pagination, individual investment details, payout history, and a printable account-specific agreement. Admin features include plan CRUD, category CRUD and activation, individual feature CRUD, user-plan review and approval/cancellation, and manual payouts.

The original Laravel URLs under `/plans` and the JavaScript dashboard URLs are both supported. The modern plan routes preserve the original email-verification and KYC access requirements.

**Required database preparation:** after backing up the database and checking the deployed schema for existing columns, run `database/migrations/20261214_add_modern_investment_plan_schema.sql` once after the original Laravel migrations. This additive migration keeps the legacy `user_plans` columns intact, adds the newer model fields, and creates `plan_features` and `plan_payouts`. Do not run it twice: its `ALTER TABLE` statements are intentionally one-time operations. Check for pre-existing columns/tables first if your database has already received manual schema changes.

The legacy trading-plan flow remains separate from the newer investment-plan flow. The original Laravel repository remains the source of truth and is not modified.

## Password reset

The user sign-in flow includes **Forgot Password**. Reset requests use the Laravel-compatible `password_resets` table, store only a SHA-256 hash of a random token, and send a single-use reset link that expires after 60 minutes. Configure `APP_URL` and the SMTP or Sendmail settings before testing email delivery. The reset updates the existing user's password hash and deletes the token after successful use.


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

## Migration verification status (14 December 2026)

A source-to-target repository audit found that the migration is **not yet complete**. The Laravel source currently contains 292 Blade view files, 61 Laravel migration files, and 57 Eloquent model files. The JavaScript target currently contains 230 EJS views and 5 SQL migration files. These are repository inventory counts, not a claim that each file maps one-to-one; some Laravel components are framework-generated or consolidated into JavaScript modules.

The remaining work must be verified against actual Laravel routes and behavior, not by copying files based only on names. In particular, review the unported Jetstream/Livewire profile and notification components, API token-management UI, email templates, error pages, and database schema/migration coverage. The JavaScript implementation should not be considered production-ready until route parity, database compatibility, payment callbacks, authentication/authorization, and automated tests have been checked against the Laravel source.
