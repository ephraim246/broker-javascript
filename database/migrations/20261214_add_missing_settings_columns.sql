-- Apply once after the original Laravel migrations.
-- Adds settings columns referenced by the JavaScript admin settings controller.
-- Back up the database and check for manually-added columns before running.

ALTER TABLE settings
  ADD COLUMN deposit_option VARCHAR(50) NULL,
  ADD COLUMN auto_merchant_option VARCHAR(50) NULL,
  ADD COLUMN deduction_option VARCHAR(50) NULL,
  ADD COLUMN credit_card_provider VARCHAR(50) NOT NULL DEFAULT 'Stripe',
  ADD COLUMN enable_kyc_registration VARCHAR(10) NOT NULL DEFAULT 'no',
  ADD COLUMN enable_social_login VARCHAR(10) NOT NULL DEFAULT 'no',
  ADD COLUMN social VARCHAR(10) NULL,
  ADD COLUMN redirect_url VARCHAR(500) NULL,
  ADD COLUMN should_cancel_plan VARCHAR(10) NULL,
  ADD COLUMN return_capital TINYINT(1) NOT NULL DEFAULT 0;

INSERT IGNORE INTO settings_conts (id, use_crypto_feature) VALUES (1, 1);

ALTER TABLE settings_conts
  ADD COLUMN minamt DECIMAL(18,8) NULL,
  ADD COLUMN flw_public_key TEXT NULL,
  ADD COLUMN flw_secret_key TEXT NULL,
  ADD COLUMN flw_secret_hash TEXT NULL,
  ADD COLUMN bnc_api_key TEXT NULL,
  ADD COLUMN bnc_secret_key TEXT NULL,
  ADD COLUMN purchase_code VARCHAR(255) NULL,
  ADD COLUMN use_transfer VARCHAR(10) NULL,
  ADD COLUMN min_transfer DECIMAL(18,8) NULL,
  ADD COLUMN transfer_charges DECIMAL(18,8) NULL,
  ADD COLUMN telegram_bot_api TEXT NULL;

CREATE TABLE IF NOT EXISTS paystacks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  paystack_public_key TEXT NULL,
  paystack_secret_key TEXT NULL,
  paystack_url VARCHAR(500) NULL,
  paystack_email VARCHAR(255) NULL,
  created_at TIMESTAMP NULL DEFAULT NULL,
  updated_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO paystacks (id) VALUES (1);

CREATE TABLE IF NOT EXISTS telegram_bot_sessions (
  chat_id BIGINT NOT NULL,
  telegram_user_id BIGINT NOT NULL,
  state VARCHAR(40) NOT NULL DEFAULT 'idle',
  data JSON NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chat_id),
  KEY idx_telegram_sessions_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- Prevent Telegram webhook retries from repeating signal publication or result updates.
CREATE TABLE IF NOT EXISTS telegram_bot_updates (
  update_id BIGINT UNSIGNED NOT NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (update_id),
  KEY idx_telegram_updates_received_at (received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
