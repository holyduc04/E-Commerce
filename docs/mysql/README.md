# MySQL schema scripts

Bo script nay tao cac bang nghiep vu cho tung service trong du an.

Chay toan bo tu MySQL client:

```sql
SOURCE all-services-schema.sql;
```

Hoac chay rieng tung service:

```sql
SOURCE user-service.sql;
SOURCE product-service.sql;
SOURCE cart-service.sql;
SOURCE order-service.sql;
SOURCE payment-service.sql;
SOURCE shipping-service.sql;
SOURCE interaction-service.sql;
```

Luu y:

- Cac bang he thong cua Django nhu `django_content_type`, `auth_permission`, `auth_group`, `django_migrations`, token blacklist nen duoc tao bang `python manage.py migrate`.
- Cac id lien service nhu `user_id`, `product_id`, `order_id` duoc giu la cot integer va khong tao foreign key cheo database, dung voi kien truc microservice hien tai.
- Script dung MySQL 8.0, charset `utf8mb4`.
- Hien tai `docker-compose.yml` va settings chi dung MySQL cho `user-service`; cac service con lai dang cau hinh PostgreSQL. Neu muon chuyen toan bo sang MySQL, can sua them DB engine, dependency va image database trong compose.
