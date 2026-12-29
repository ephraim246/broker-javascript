-- Per-user withdrawal controls and single-use administrator-issued Task Codes.
ALTER TABLE users ADD COLUMN withdrawal_enabled TINYINT(1) NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS withdrawal_task_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  withdrawal_id BIGINT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_withdrawal_task_codes_user (user_id),
  KEY idx_withdrawal_task_codes_expiry (expires_at),
  KEY idx_withdrawal_task_codes_withdrawal (withdrawal_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
