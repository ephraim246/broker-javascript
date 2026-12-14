-- Adds the tag field used by the legacy plan editor.
-- Back up the database and verify the column does not already exist before running.
ALTER TABLE plans ADD COLUMN tag VARCHAR(100) NULL;
