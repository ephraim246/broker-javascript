-- Adds the legacy user trading-progress field used by the admin dashboard.
-- Back up the database and verify the column does not already exist before running.
ALTER TABLE users ADD COLUMN progress DECIMAL(5,2) NOT NULL DEFAULT 0;
