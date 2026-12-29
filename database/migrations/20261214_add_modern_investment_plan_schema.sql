-- Modern investment-plan schema compatibility.
-- The original application also uses user_plans for legacy trading records.
-- These additive columns preserve those records while supporting the newer UserPlan model.
-- Run once after the original Laravel database migrations and before enabling modern plan routes.

ALTER TABLE plans
  ADD COLUMN description TEXT NULL,
  ADD COLUMN slug VARCHAR(191) NULL,
  ADD COLUMN min_return DECIMAL(10,2) NULL,
  ADD COLUMN max_return DECIMAL(10,2) NULL,
  ADD COLUMN duration INT UNSIGNED NULL,
  ADD COLUMN duration_type VARCHAR(20) NULL,
  ADD COLUMN payout_interval VARCHAR(30) NULL,
  ADD COLUMN return_type VARCHAR(30) NULL,
  ADD COLUMN profit_calculation VARCHAR(30) NULL,
  ADD COLUMN allow_compounding TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN compounding_percentage DECIMAL(10,2) NULL,
  ADD COLUMN featured TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN badge_text VARCHAR(100) NULL,
  ADD COLUMN color_scheme VARCHAR(50) NULL,
  ADD COLUMN sort_order INT NOT NULL DEFAULT 0;

ALTER TABLE user_plans
  ADD COLUMN user_id BIGINT UNSIGNED NULL,
  ADD COLUMN plan_id BIGINT UNSIGNED NULL,
  ADD COLUMN invested_amount DECIMAL(20,8) NULL,
  ADD COLUMN current_value DECIMAL(20,8) NULL,
  ADD COLUMN roi_percentage DECIMAL(10,2) NULL,
  ADD COLUMN expected_return DECIMAL(20,8) NULL,
  ADD COLUMN total_profit DECIMAL(20,8) NOT NULL DEFAULT 0,
  ADD COLUMN status VARCHAR(20) NULL,
  ADD COLUMN expires_at DATETIME NULL,
  ADD COLUMN last_payout_at DATETIME NULL,
  ADD COLUMN compounding_enabled TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN compounding_percentage DECIMAL(10,2) NULL,
  ADD COLUMN payment_method VARCHAR(40) NULL,
  ADD COLUMN payment_reference VARCHAR(255) NULL,
  ADD COLUMN notes TEXT NULL,
  ADD COLUMN deleted_at TIMESTAMP NULL,
  ADD INDEX idx_user_plans_user_id_created (user_id, created_at),
  ADD INDEX idx_user_plans_plan_id (plan_id),
  ADD INDEX idx_user_plans_status (status);

CREATE TABLE plan_features (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id BIGINT UNSIGNED NOT NULL,
  feature VARCHAR(255) NOT NULL,
  included TINYINT(1) NOT NULL DEFAULT 1,
  icon VARCHAR(100) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NULL DEFAULT NULL,
  updated_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_plan_features_plan_order (plan_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE plan_payouts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_plan_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(20,8) NOT NULL,
  roi_percentage DECIMAL(10,2) NULL,
  type VARCHAR(30) NOT NULL DEFAULT 'roi',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  processed_at DATETIME NULL,
  remarks TEXT NULL,
  created_at TIMESTAMP NULL DEFAULT NULL,
  updated_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_plan_payouts_user_plan (user_plan_id, status, processed_at),
  KEY idx_plan_payouts_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Backfill modern aliases from the legacy columns where the data is unambiguous.
UPDATE user_plans
SET user_id = user, plan_id = plan,
    invested_amount = CASE WHEN amount REGEXP '^[0-9]+([.][0-9]+)?$' THEN CAST(amount AS DECIMAL(20,8)) ELSE NULL END,
    current_value = CASE WHEN amount REGEXP '^[0-9]+([.][0-9]+)?$' THEN CAST(amount AS DECIMAL(20,8)) ELSE NULL END
WHERE user_id IS NULL AND plan_id IS NULL;
