-- MySQL 8.0 schema for interaction-service domain tables.

CREATE DATABASE IF NOT EXISTS `interactiondb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `interactiondb`;

CREATE TABLE IF NOT EXISTS `interactions_interaction` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `product_id` INT NULL,
  `session_id` VARCHAR(100) NOT NULL,
  `action` VARCHAR(30) NOT NULL,
  `query` VARCHAR(500) NOT NULL DEFAULT '',
  `metadata` JSON NOT NULL DEFAULT (JSON_OBJECT()),
  `timestamp` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `interactions_interaction_user_id_idx` (`user_id`),
  KEY `interactions_interaction_product_id_idx` (`product_id`),
  KEY `interactions_interaction_session_id_idx` (`session_id`),
  KEY `interactions_interaction_timestamp_idx` (`timestamp`),
  KEY `interaction_user_time_idx` (`user_id`, `timestamp`),
  KEY `interaction_prod_act_idx` (`product_id`, `action`),
  CONSTRAINT `interactions_interaction_action_chk`
    CHECK (`action` IN ('view', 'search', 'click', 'add_to_cart', 'remove_from_cart', 'purchase', 'wishlist', 'review'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `interactions_userbehaviorsummary` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `view_count` INT NOT NULL DEFAULT 0,
  `click_count` INT NOT NULL DEFAULT 0,
  `cart_count` INT NOT NULL DEFAULT 0,
  `purchase_count` INT NOT NULL DEFAULT 0,
  `weight` DOUBLE NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `interactions_userbehaviorsummary_user_product_uniq` (`user_id`, `product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
