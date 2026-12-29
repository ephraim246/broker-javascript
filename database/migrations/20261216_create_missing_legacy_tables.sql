-- Restore two legacy Laravel tables required by the schema checker.
-- IF NOT EXISTS preserves any existing table and its records.

CREATE TABLE IF NOT EXISTS `upgrades` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user` INT NULL,
  `times` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `userlogs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user` INT NULL,
  `ip` VARCHAR(255) NULL,
  `type` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
