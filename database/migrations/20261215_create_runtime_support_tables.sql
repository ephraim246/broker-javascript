-- Runtime support tables required by the JavaScript app.
-- Safe for both the schema-only bootstrap and a Laravel-derived local database.
-- This migration intentionally creates only tables, not columns already present
-- in the 62-table schema-only bootstrap.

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
INSERT IGNORE INTO settings_conts (id, use_crypto_feature) VALUES (1, 'true');

CREATE TABLE IF NOT EXISTS telegram_bot_sessions (
  chat_id BIGINT NOT NULL,
  telegram_user_id BIGINT NOT NULL,
  state VARCHAR(40) NOT NULL DEFAULT 'idle',
  data JSON NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chat_id),
  KEY idx_telegram_sessions_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS telegram_bot_updates (
  update_id BIGINT UNSIGNED NOT NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (update_id),
  KEY idx_telegram_updates_received_at (received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
