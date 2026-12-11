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

## Paystack deposits

To enable Paystack checkout, set `APP_URL` to the public HTTPS URL of this application and set `PAYSTACK_SECRET_KEY` to the secret key from your Paystack dashboard. The callback endpoint is `/paystackcallback`. Keep the secret key on the server only; never expose it in browser code. The gateway verifies each transaction with Paystack before crediting the account, and uses the provider reference to prevent duplicate credits.
