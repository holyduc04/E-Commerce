-- MySQL 8.0 schema for shipping-service domain tables.

CREATE DATABASE IF NOT EXISTS `shippingdb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `shippingdb`;

CREATE TABLE IF NOT EXISTS `shipping_shipment` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `order_id` INT NOT NULL,
  `address` LONGTEXT NOT NULL,
  `recipient_name` VARCHAR(255) NOT NULL,
  `recipient_phone` VARCHAR(15) NOT NULL,
  `tracking_code` VARCHAR(50) NOT NULL,
  `carrier` VARCHAR(100) NOT NULL DEFAULT 'GHN Express',
  `status` VARCHAR(30) NOT NULL DEFAULT 'processing',
  `estimated_days` INT NOT NULL DEFAULT 3,
  `shipped_at` DATETIME(6) NULL,
  `delivered_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `shipping_shipment_order_id_uniq` (`order_id`),
  UNIQUE KEY `shipping_shipment_tracking_code_uniq` (`tracking_code`),
  CONSTRAINT `shipping_shipment_status_chk`
    CHECK (`status` IN ('processing', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'failed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shipping_shipmenttracking` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `shipment_id` BIGINT NOT NULL,
  `status` VARCHAR(30) NOT NULL,
  `location` VARCHAR(255) NOT NULL,
  `note` LONGTEXT NOT NULL,
  `timestamp` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `shipping_shipmenttracking_shipment_id_idx` (`shipment_id`),
  KEY `shipping_shipmenttracking_timestamp_idx` (`timestamp`),
  CONSTRAINT `shipping_shipmenttracking_shipment_id_fk`
    FOREIGN KEY (`shipment_id`) REFERENCES `shipping_shipment` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
