-- Run this file from the docs/mysql directory with the MySQL client.
-- It delegates to each service schema so the files can also be run independently.

SOURCE user-service.sql;
SOURCE product-service.sql;
SOURCE cart-service.sql;
SOURCE order-service.sql;
SOURCE payment-service.sql;
SOURCE shipping-service.sql;
SOURCE interaction-service.sql;
