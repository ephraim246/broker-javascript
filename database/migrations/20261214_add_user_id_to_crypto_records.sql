-- Run once against the application's MySQL database before enabling crypto exchange history.
-- Legacy rows remain unassigned because the old table did not record their owner.
ALTER TABLE crypto_records
  ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER id,
  ADD INDEX idx_crypto_records_user_id_id (user_id, id);
