-- MySQL 8.0 schema for product-service domain tables.

CREATE DATABASE IF NOT EXISTS `productdb`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `productdb`;

CREATE TABLE IF NOT EXISTS `products_category` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(100) NOT NULL,
  `slug` VARCHAR(50) NOT NULL,
  `description` LONGTEXT NOT NULL,
  `icon_url` VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_category_name_uniq` (`name`),
  UNIQUE KEY `products_category_slug_uniq` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_product` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(255) NOT NULL,
  `slug` VARCHAR(50) NOT NULL,
  `price` DECIMAL(15, 0) NOT NULL,
  `original_price` DECIMAL(15, 0) NULL,
  `stock` INT NOT NULL DEFAULT 0,
  `category_id` BIGINT NOT NULL,
  `description` LONGTEXT NOT NULL,
  `image_url` VARCHAR(200) NOT NULL DEFAULT '',
  `rating` DOUBLE NOT NULL DEFAULT 0,
  `review_count` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_product_slug_uniq` (`slug`),
  KEY `products_product_category_id_idx` (`category_id`),
  CONSTRAINT `products_product_category_id_fk`
    FOREIGN KEY (`category_id`) REFERENCES `products_category` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_book` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `author` VARCHAR(255) NOT NULL,
  `publisher` VARCHAR(255) NOT NULL,
  `isbn` VARCHAR(20) NOT NULL,
  `pages` INT NOT NULL,
  `language` VARCHAR(50) NOT NULL DEFAULT 'Tieng Viet',
  `genre` VARCHAR(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_book_product_id_uniq` (`product_id`),
  UNIQUE KEY `products_book_isbn_uniq` (`isbn`),
  CONSTRAINT `products_book_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_electronics` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `model_number` VARCHAR(100) NOT NULL,
  `warranty_months` INT NOT NULL DEFAULT 12,
  `specs` JSON NOT NULL DEFAULT (JSON_OBJECT()),
  `color_options` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_electronics_product_id_uniq` (`product_id`),
  CONSTRAINT `products_electronics_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_fashion` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `sizes` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `colors` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `material` VARCHAR(100) NOT NULL,
  `gender` VARCHAR(20) NOT NULL,
  `season` VARCHAR(50) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_fashion_product_id_uniq` (`product_id`),
  CONSTRAINT `products_fashion_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `products_fashion_gender_chk`
    CHECK (`gender` IN ('male', 'female', 'unisex'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_food` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `weight_g` INT NOT NULL,
  `expiry_days` INT NOT NULL,
  `ingredients` LONGTEXT NOT NULL,
  `is_organic` TINYINT(1) NOT NULL DEFAULT 0,
  `origin` VARCHAR(100) NOT NULL,
  `nutrition` JSON NOT NULL DEFAULT (JSON_OBJECT()),
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_food_product_id_uniq` (`product_id`),
  CONSTRAINT `products_food_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_sports` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `sport_type` VARCHAR(100) NOT NULL,
  `material` VARCHAR(100) NOT NULL,
  `suitable_age` VARCHAR(50) NOT NULL,
  `dimensions` VARCHAR(100) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_sports_product_id_uniq` (`product_id`),
  CONSTRAINT `products_sports_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_toys` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `age_min` INT NOT NULL,
  `age_max` INT NOT NULL,
  `safety_cert` VARCHAR(100) NOT NULL DEFAULT '',
  `material` VARCHAR(100) NOT NULL,
  `num_pieces` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_toys_product_id_uniq` (`product_id`),
  CONSTRAINT `products_toys_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_homeappliance` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `power_watt` INT NOT NULL,
  `warranty_months` INT NOT NULL DEFAULT 12,
  `dimensions` VARCHAR(100) NOT NULL DEFAULT '',
  `energy_rating` VARCHAR(20) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_homeappliance_product_id_uniq` (`product_id`),
  CONSTRAINT `products_homeappliance_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_beauty` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `skin_type` VARCHAR(100) NOT NULL,
  `volume_ml` INT NOT NULL,
  `ingredients` LONGTEXT NOT NULL,
  `expiry_months` INT NOT NULL DEFAULT 24,
  `origin` VARCHAR(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_beauty_product_id_uniq` (`product_id`),
  CONSTRAINT `products_beauty_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_stationery` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `pack_quantity` INT NOT NULL DEFAULT 1,
  `material` VARCHAR(100) NOT NULL,
  `color` VARCHAR(50) NOT NULL,
  `dimensions` VARCHAR(100) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_stationery_product_id_uniq` (`product_id`),
  CONSTRAINT `products_stationery_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products_automotive` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` BIGINT NOT NULL,
  `brand` VARCHAR(100) NOT NULL,
  `compatibility` LONGTEXT NOT NULL,
  `material` VARCHAR(100) NOT NULL,
  `part_number` VARCHAR(100) NOT NULL DEFAULT '',
  `warranty_months` INT NOT NULL DEFAULT 6,
  PRIMARY KEY (`id`),
  UNIQUE KEY `products_automotive_product_id_uniq` (`product_id`),
  CONSTRAINT `products_automotive_product_id_fk`
    FOREIGN KEY (`product_id`) REFERENCES `products_product` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
