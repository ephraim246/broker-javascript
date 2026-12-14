-- The original Laravel migration already adds these two fields. This migration is for JS installations whose imported users table does not yet contain them.
-- Check INFORMATION_SCHEMA before applying; skip this migration when both columns already exist.
ALTER TABLE users ADD COLUMN two_factor_secret TEXT NULL;
ALTER TABLE users ADD COLUMN two_factor_recovery_codes TEXT NULL;
