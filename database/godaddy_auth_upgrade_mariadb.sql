-- ============================================================================
-- RideMitra — Idempotent MariaDB / MySQL Auth Upgrade for GoDaddy phpMyAdmin
-- Safe to run on an existing GoDaddy MariaDB/MySQL database imported from
-- database/ridemitra_mariadb_phpmyadmin.sql. Preserves all existing records.
--
-- COLLATION NOTE: this file stays MariaDB-compatible
-- (utf8mb4_unicode_ci; MariaDB has no utf8mb4_0900_ai_ci). GoDaddy
-- Hosted MySQL 8 defaults to utf8mb4_0900_ai_ci, and mixing the two
-- breaks the session join with "Illegal mix of collations". The app
-- self-heals on startup (src/lib/customAuth.ts ensureCustomAuthSchema):
-- it aligns user_sessions/password_resets to the collation of
-- profiles.id. On hosted MySQL 8 you may instead change the COLLATE
-- below to utf8mb4_0900_ai_ci before running, or run afterwards:
--   ALTER TABLE user_sessions CONVERT TO CHARACTER SET utf8mb4
--     COLLATE utf8mb4_0900_ai_ci;
--   ALTER TABLE password_resets CONVERT TO CHARACTER SET utf8mb4
--     COLLATE utf8mb4_0900_ai_ci;
-- ============================================================================

-- 1. Add password_hash column to profiles (MariaDB 10.2+ supports IF NOT EXISTS)
ALTER TABLE `profiles`
  ADD COLUMN IF NOT EXISTS `password_hash` TEXT NULL AFTER `email`;

-- 2. Server-side session tokens (SHA-256 hashed opaque tokens only)
CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `remember_me` TINYINT(1) NOT NULL DEFAULT 0,
  `ip_address` VARCHAR(120) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(400) NOT NULL DEFAULT '',
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_sessions_token_hash_uidx` (`token_hash`),
  KEY `user_sessions_profile_idx` (`profile_id`),
  KEY `user_sessions_expires_idx` (`expires_at`),
  CONSTRAINT `fk_user_sessions_profile`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Single-use time-limited password reset tokens (SHA-256 hashed only)
CREATE TABLE IF NOT EXISTS `password_resets` (
  `id` CHAR(36) NOT NULL,
  `profile_id` CHAR(36) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `password_resets_token_hash_uidx` (`token_hash`),
  KEY `password_resets_profile_idx` (`profile_id`),
  CONSTRAINT `fk_password_resets_profile`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
