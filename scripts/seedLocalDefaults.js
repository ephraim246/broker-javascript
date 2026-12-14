import dotenv from "dotenv";
dotenv.config();

import { getPool } from "../database/pool.js";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Local demo defaults are disabled in production.");
  }
  const pool = getPool();
  try {
    await pool.query(
      "INSERT IGNORE INTO settings (id, site_name, site_title, site_address, description, currency, s_currency, contact_email, enable_verification, enable_kyc, withdrawal_option, deduction_option, deposit_option, auto_merchant_option, credit_card_provider, signup_bonus, deposit_bonus, referral_commission, created_at, updated_at) VALUES (1, 'Broker Local', 'Broker Local Development', ?, 'Local development environment', '$', 'USD', ?, 'false', 'no', 'manual', 'userRequest', 'manual', 'Manual', 'Stripe', '0', 0, '0', NOW(), NOW())",
      [process.env.APP_URL || "http://localhost:3000", process.env.LOCAL_ADMIN_EMAIL || "admin@localhost.test"]
    );
    await pool.query(
      "INSERT IGNORE INTO settings_conts (id, use_crypto_feature, fee, btc, eth, ltc, link, bnb, aave, usdt, bch, xlm, xrp, ada, use_transfer, min_transfer, transfer_charges, purchase_code) VALUES (1, 'false', 0, 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 1, 1, 0, 'LOCAL-DEVELOPMENT')"
    );

    const [[depositMethod]] = await pool.query(
      "SELECT id FROM wdmethods WHERE name = 'Bank Transfer' AND type IN ('deposit','both') LIMIT 1"
    );
    if (!depositMethod) {
      await pool.query(
        "INSERT INTO wdmethods (name, minimum, maximum, charges_amount, charges_type, duration, bankname, account_name, account_number, methodtype, type, status, defaultpay, created_at, updated_at) VALUES ('Bank Transfer', '1', '1000000', '0', 'fixed', 'Manual review', 'Local Test Bank', 'Broker Local', '0000000000', 'bank', 'deposit', 'enabled', 'yes', NOW(), NOW())"
      );
    }
    const [[testPlan]] = await pool.query(
      "SELECT id FROM plans WHERE slug = 'local-test-plan' LIMIT 1"
    );
    if (!testPlan) {
      await pool.query(
        "INSERT INTO plans (name, price, min_price, max_price, minr, maxr, gift, expiration, active, description, slug, min_return, max_return, duration, duration_type, payout_interval, return_type, profit_calculation, allow_compounding, featured, badge_text, color_scheme, sort_order, created_at, updated_at) VALUES ('Local Test Plan', '10', '10', '1000', '1', '2', '0', '30 days', 1, 'Local-only test investment plan. Do not use real funds.', 'local-test-plan', 1, 2, 30, 'days', 'daily', 'percentage', 'simple', 0, 1, 'LOCAL TEST', 'blue', 0, NOW(), NOW())"
      );
    }

    const [[withdrawalMethod]] = await pool.query(
      "SELECT id FROM wdmethods WHERE name = 'Bank Transfer' AND type IN ('withdrawal','both') LIMIT 1"
    );
    if (!withdrawalMethod) {
      await pool.query(
        "INSERT INTO wdmethods (name, minimum, maximum, charges_amount, charges_type, duration, methodtype, type, status, defaultpay, created_at, updated_at) VALUES ('Bank Transfer', '1', '1000000', '0', 'fixed', 'Manual review', 'bank', 'withdrawal', 'enabled', 'yes', NOW(), NOW())"
      );
    }
    console.log("Local defaults are ready: settings and manual Bank Transfer test methods are available.");
    console.log("These are test placeholders only. Replace them in admin settings before any real deployment.");
  } finally {
    await pool.end();
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});
