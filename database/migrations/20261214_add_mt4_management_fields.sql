-- Apply once after the original Laravel migrations.
-- MT4 investor passwords are stored as AES-256-GCM ciphertext in this app.
-- Back up the database and check for these columns before running.

ALTER TABLE mt4_details
  MODIFY COLUMN mt4_password TEXT NULL,
  ADD COLUMN account_name VARCHAR(255) NULL,
  ADD COLUMN reminded_at DATETIME NULL;
