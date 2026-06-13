-- MySQL 8.0 schema for order-service domain tables.

CREATE DATABASE IF NOT EXISTS `orderdb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `orderdb`;

CREATE TABLE IF NOT EXISTS `orders_order` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `total_price` DECIMAL(15, 0) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
  `shipping_address` LONGTEXT NOT NULL,
  `shipping_name` VARCHAR(255) NOT NULL,
  `shipping_phone` VARCHAR(15) NOT NULL,
  `note` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `orders_order_user_id_idx` (`user_id`),
  CONSTRAINT `orders_order_status_chk`
    CHECK (`status` IN ('pending', 'confirmed', 'paid', 'shipping', 'delivered', 'cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `orders_orderitem` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `order_id` BIGINT NOT NULL,
  `product_id` INT NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `product_image` VARCHAR(200) NOT NULL DEFAULT '',
  `quantity` INT NOT NULL,
  `unit_price` DECIMAL(15, 0) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `orders_orderitem_order_id_idx` (`order_id`),
  CONSTRAINT `orders_orderitem_order_id_fk`
    FOREIGN KEY (`order_id`) REFERENCES `orders_order` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
