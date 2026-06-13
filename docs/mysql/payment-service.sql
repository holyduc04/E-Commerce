-- MySQL 8.0 schema for payment-service domain tables.

CREATE DATABASE IF NOT EXISTS `paymentdb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `paymentdb`;

CREATE TABLE IF NOT EXISTS `payments_payment` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `order_id` INT NOT NULL,
  `amount` DECIMAL(15, 0) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
  `method` VARCHAR(20) NOT NULL,
  `transaction_id` VARCHAR(100) NOT NULL,
  `gateway_response` JSON NOT NULL DEFAULT (JSON_OBJECT()),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `payments_payment_order_id_uniq` (`order_id`),
  UNIQUE KEY `payments_payment_transaction_id_uniq` (`transaction_id`),
  CONSTRAINT `payments_payment_status_chk`
    CHECK (`status` IN ('pending', 'success', 'failed', 'refunded')),
  CONSTRAINT `payments_payment_method_chk`
    CHECK (`method` IN ('credit_card', 'cod', 'bank_transfer', 'e_wallet', 'momo', 'zalopay'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
