import dotenv from "dotenv";
dotenv.config();

import { getPool } from "../database/pool.js";

const requiredSchema = {
  upgrades: ["id", "user", "times", "created_at", "updated_at"],
  userlogs: ["id", "user", "ip", "type", "created_at", "updated_at"],
  users: ["id", "name", "email", "username", "password", "status", "email_verified_at", "account_bal", "roi", "bonus", "ref_bonus", "ref_by", "currency", "s_currency", "cstatus", "mem_plan_id", "withdrawotp", "sendotpemail", "withdrawal_code", "user_withdrawalcode", "tradetype", "trade_mode", "trade", "progress", "created_at", "updated_at"],
  admins: ["id", "firstName", "lastName", "email", "password", "status", "enable_2fa", "token_2fa", "token_2fa_expiry", "pass_2fa"],
  settings: ["id", "site_name", "contact_email", "currency", "s_currency", "enable_verification", "enable_kyc", "deduction_option", "withdrawal_option", "deposit_bonus", "referral_commission", "referral_commission1", "referral_commission2", "referral_commission3", "referral_commission4", "referral_commission5", "s_s_k", "s_p_k", "pp_ci", "pp_cs", "deposit_option", "auto_merchant_option", "credit_card_provider", "mail_server", "emailfrom", "emailfromname", "smtp_host", "smtp_port", "smtp_encrypt", "smtp_user", "smtp_password", "monthlyfee", "quarterlyfee", "yearlyfee", "merchant_key", "modules", "timezone", "redirect_url", "welcome_message", "return_capital", "should_cancel_plan"],
  settings_conts: ["id", "use_crypto_feature", "fee", "btc", "eth", "ltc", "link", "bnb", "aave", "usdt", "bch", "xlm", "xrp", "ada", "currency_rate", "minamt", "use_transfer", "min_transfer", "transfer_charges", "purchase_code", "telegram_bot_api", "flw_public_key", "flw_secret_key", "flw_secret_hash", "bnc_api_key", "bnc_secret_key"],
  agents: ["id", "agent", "total_refered", "total_activated", "earnings"],
  tasks: ["id", "title", "status", "note", "designation", "start_date", "end_date", "priority"],
  activities: ["id", "user", "ip_address", "created_at", "device", "browser", "os"],
  kycs: ["id", "user_id", "first_name", "last_name", "email", "document_type", "frontimg", "backimg", "status"],
  loans: ["id", "user", "amount", "facility", "duration", "purpose", "active"],
  user_signals: ["id", "asset", "user", "signals", "order_type", "amount", "status", "leverage", "expiration"],
  investments: ["id", "plan", "user", "amount", "active", "inv_duration", "expire_date", "activated_at", "last_growth", "profit_earned", "created_at", "updated_at"],
  copytradings: ["id", "tag", "name", "photo", "rating", "followers", "equity", "total_profit", "status", "description", "win_rate", "total_trades", "total_profits", "button_name", "active_days", "price", "type", "created_at", "updated_at"],
  user_copytradings: ["id", "cptrading", "user", "price", "name", "tag", "active", "ratings", "type", "started_at", "last_profit", "total_profit", "current_balance", "total_trades", "winning_trades", "profit_percentage", "equity", "created_at", "updated_at"],
  trades: ["id", "user_id", "instrument_id", "side", "amount", "leverage", "entry_price", "exit_price", "pnl", "status", "stop_loss", "take_profit", "opened_at", "closed_at", "created_at", "updated_at"],
  crypto_records: ["id", "user_id", "source", "dest", "amount", "quantity", "created_at", "updated_at"],
  ipaddresses: ["id", "ipaddress", "created_at", "updated_at"],
  signals: ["id", "name", "price", "type", "increment_amount"],
  password_resets: ["email", "token", "created_at"],
  deposits: ["id", "txn_id", "user", "amount", "payment_mode", "plan", "status", "proof", "mem_plan_id", "signals", "created_at", "updated_at"],
  withdrawals: ["id", "txn_id", "user", "amount", "to_deduct", "status", "payment_mode", "paydetails"],
  wdmethods: ["id", "name", "minimum", "maximum", "charges_amount", "charges_type", "duration", "img_url", "bankname", "account_name", "account_number", "swift_code", "wallet_address", "barcode", "network", "methodtype", "type", "status", "defaultpay"],
  cp_transactions: ["id", "txn_id", "amount_paid", "user_id", "currency1", "currency2", "status", "status_text", "type", "cp_p_key", "cp_pv_key", "cp_m_id", "cp_ipn_secret", "cp_debug_email", "created_at", "updated_at"],
  tp__transactions: ["id", "user", "plan", "amount", "type", "leverage", "created_at", "updated_at"],
  notifications: ["id", "user_id", "admin_id", "title", "message", "type", "is_read", "source_id", "source_type", "created_at", "updated_at"],
  crypto_accounts: ["id", "user_id"],
  mem_plans: ["id", "name", "price", "duration", "status"],
  plans: ["id", "name", "price", "min_price", "max_price", "description", "slug", "min_return", "max_return", "duration", "duration_type", "payout_interval", "return_type", "profit_calculation", "allow_compounding", "compounding_percentage", "featured", "badge_text", "color_scheme", "sort_order", "active", "deleted_at"],
  user_plans: ["id", "user", "plan", "amount", "active", "assets", "symbol", "leverage", "type", "inv_duration", "expire_date", "activated_at", "last_growth", "profit_earned", "created_at", "updated_at", "user_id", "plan_id", "invested_amount", "current_value", "roi_percentage", "expected_return", "total_profit", "status", "expires_at", "compounding_enabled", "compounding_percentage", "payment_method", "payment_reference", "notes", "deleted_at"],
  plan_categories: ["id", "name", "description", "active", "sort_order"],
  plan_plan_category: ["plan_id", "plan_category_id"],
  plan_features: ["id", "plan_id", "feature", "included", "icon", "sort_order"],
  plan_payouts: ["id", "user_plan_id", "user_id", "amount", "roi_percentage", "type", "status", "processed_at"],
  mt4_details: ["id", "client_id", "mt4_id", "mt4_password", "account_type", "account_name", "currency", "leverage", "server", "duration", "status", "start_date", "end_date", "reminded_at"],
  paystacks: ["id", "paystack_public_key", "paystack_secret_key", "paystack_url", "paystack_email"],
  telegram_bot_sessions: ["chat_id", "telegram_user_id", "state", "data", "updated_at"],
  telegram_bot_updates: ["update_id", "received_at"]
};

function findMissingSchema(rows) {
  const actual = new Map();
  for (const row of rows) {
    const table = String(row.TABLE_NAME).toLowerCase();
    if (!actual.has(table)) actual.set(table, new Set());
    actual.get(table).add(String(row.COLUMN_NAME).toLowerCase());
  }
  const missing = [];
  for (const [table, columns] of Object.entries(requiredSchema)) {
    const present = actual.get(table.toLowerCase()) || new Set();
    const missingColumns = columns.filter(function (column) {
      return !present.has(column.toLowerCase());
    });
    if (!actual.has(table.toLowerCase())) missing.push({ table, missingColumns: ["<table missing>"] });
    else if (missingColumns.length) missing.push({ table, missingColumns });
  }
  return missing;
}

async function main() {
  const pool = getPool();
  try {
    const [rows] = await pool.query(
      "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()"
    );
    const missing = findMissingSchema(rows);
    if (missing.length) {
      console.error("Database schema is missing required items:");
      for (const item of missing) console.error("- " + item.table + ": " + item.missingColumns.join(", "));
      process.exitCode = 1;
      return;
    }
    console.log("Database schema check passed. Core Broker tables and columns are present.");
  } catch (error) {
    console.error("Could not check the database. Verify MySQL is running and DB_* values in .env are correct.");
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
