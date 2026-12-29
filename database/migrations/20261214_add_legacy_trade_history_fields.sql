-- Additional legacy trade-history fields used by the original admin manual-trade workflow.
-- Apply once after the original Laravel migrations and after backing up the database.
-- Check for pre-existing custom columns before running this migration.

ALTER TABLE user_plans
  ADD COLUMN active VARCHAR(20) NULL,
  ADD COLUMN assets VARCHAR(100) NULL,
  ADD COLUMN leverage DECIMAL(10,2) NULL,
  ADD COLUMN type VARCHAR(20) NULL;

ALTER TABLE tp__transactions
  ADD COLUMN leverage DECIMAL(10,2) NULL;
