-- Keep the withdrawal email OTP and administrator Task Code in separate user columns.
ALTER TABLE users
  ADD COLUMN task_code CHAR(6) NULL,
  ADD COLUMN emailcode CHAR(6) NULL;
