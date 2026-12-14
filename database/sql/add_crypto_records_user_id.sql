-- Run once against the application's MySQL/MariaDB database.
-- Existing exchange rows remain NULL because their original owner was not recorded.
-- New exchanges will store the authenticated user's ID and history is filtered by it.

ALTER TABLE crypto_records
  ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER id,
  ADD INDEX idx_crypto_records_user_id (user_id);
