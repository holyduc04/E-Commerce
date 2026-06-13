-- MySQL 8.0 schema for user-service domain tables.

CREATE DATABASE IF NOT EXISTS `userdb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `userdb`;

CREATE TABLE IF NOT EXISTS `accounts_user` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `password` VARCHAR(128) NOT NULL,
  `last_login` DATETIME(6) NULL,
  `is_superuser` TINYINT(1) NOT NULL DEFAULT 0,
  `username` VARCHAR(150) NOT NULL,
  `first_name` VARCHAR(150) NOT NULL DEFAULT '',
  `last_name` VARCHAR(150) NOT NULL DEFAULT '',
  `email` VARCHAR(254) NOT NULL DEFAULT '',
  `is_staff` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `date_joined` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `role` VARCHAR(20) NOT NULL DEFAULT 'customer',
  `phone` VARCHAR(15) NOT NULL DEFAULT '',
  `address` LONGTEXT NOT NULL,
  `avatar_url` VARCHAR(200) NOT NULL DEFAULT '',
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `accounts_user_username_uniq` (`username`),
  CONSTRAINT `accounts_user_role_chk`
    CHECK (`role` IN ('admin', 'staff', 'customer'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
