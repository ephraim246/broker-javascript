-- The original Laravel database dump contains mem_plans, but the checked-in
-- Laravel migrations do not create it. The JavaScript dashboard queries this
-- table during normal page rendering, so create it for clean migration-based installs.
CREATE TABLE IF NOT EXISTS mem_plans (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  price DECIMAL(15,2) NOT NULL,
  duration VARCHAR(300) NOT NULL COMMENT 'Duration in days',
  description TEXT NULL,
  status ENUM('enabled','disabled') DEFAULT 'enabled',
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  benefits TEXT NULL,
  card_image VARCHAR(255) NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
