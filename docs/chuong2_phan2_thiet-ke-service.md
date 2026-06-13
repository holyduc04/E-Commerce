# Chương 2: Thiết kế Microservices — Phần 2: Chi tiết từng Service

---

## 2.3 Thiết kế User Service

### 2.3.1 Trách nhiệm (Bounded Context)

User Service là **Identity & Access Management** context của toàn hệ thống. Service này chịu trách nhiệm quản lý vòng đời tài khoản người dùng: đăng ký, xác thực, phân quyền và quản lý hồ sơ. Một điểm thiết kế quan trọng là JWT token được sinh ra với **custom claims** (`user_id`, `role`) để các microservice khác có thể xác minh danh tính và phân quyền mà **không cần gọi lại** user-service (stateless auth). Toàn bộ logic phân quyền RBAC (Admin / Staff / Customer) được thực hiện ở tầng này và nhúng vào token.

---

### 2.3.2 Class Diagram

```mermaid
classDiagram
    class User {
        +int id
        +string username
        +string email
        +string password
        +string first_name
        +string last_name
        +string role
        +string phone
        +string address
        +string avatar_url
        +bool is_active
        +bool is_staff
        +bool is_superuser
        +datetime last_login
        +datetime date_joined
        +datetime created_at
        +datetime updated_at
        +__str__() string
    }

    class RegisterSerializer {
        +string username
        +string email
        +string password
        +validate_username() string
        +validate_email() string
        +create() User
        +tokens dict
    }

    class LoginSerializer {
        +string username
        +string password
        +validate() dict
    }

    class UserSerializer {
        +validate() dict
        +create() User
        +update() User
    }

    class JWTToken {
        +int user_id
        +string role
        +string access
        +string refresh
    }

    User --> RegisterSerializer : serialized_by
    User --> LoginSerializer : authenticated_by
    User --> JWTToken : generates
```

---

### 2.3.3 Data Model (SQL Schema)

```sql
-- Database: MySQL 8.0 (userdb)
-- Lý do chọn MySQL: tương thích tốt với Django AbstractUser framework;
-- Django đã tối ưu migrate cho MySQL; user data có cấu trúc cố định,
-- không cần JSONField phức tạp như các service khác.

CREATE TABLE accounts_user (
    id            INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    password      VARCHAR(128)  NOT NULL,
    last_login    DATETIME(6)   NULL,
    is_superuser  TINYINT(1)    NOT NULL DEFAULT 0,
    username      VARCHAR(150)  NOT NULL UNIQUE,
    first_name    VARCHAR(150)  NOT NULL DEFAULT '',
    last_name     VARCHAR(150)  NOT NULL DEFAULT '',
    email         VARCHAR(254)  NOT NULL,
    is_staff      TINYINT(1)    NOT NULL DEFAULT 0,
    is_active     TINYINT(1)    NOT NULL DEFAULT 1,
    date_joined   DATETIME(6)   NOT NULL,
    role          VARCHAR(20)   NOT NULL DEFAULT 'customer',
    phone         VARCHAR(15)   NOT NULL DEFAULT '',
    address       LONGTEXT      NOT NULL DEFAULT '',
    avatar_url    VARCHAR(200)  NOT NULL DEFAULT '',
    created_at    DATETIME(6)   NOT NULL,
    updated_at    DATETIME(6)   NOT NULL,
    INDEX idx_role (role),
    INDEX idx_email (email)
);

-- JWT Blacklist (django-simplejwt built-in)
CREATE TABLE token_blacklist_outstandingtoken (
    id         BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
    token      LONGTEXT      NOT NULL,
    user_id    INT           NULL,
    jti        VARCHAR(255)  NOT NULL UNIQUE,
    created_at DATETIME(6)   NULL,
    expires_at DATETIME(6)   NOT NULL,
    FOREIGN KEY (user_id) REFERENCES accounts_user(id) ON DELETE CASCADE
);

CREATE TABLE token_blacklist_blacklistedtoken (
    id           BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    blacklisted_at DATETIME(6) NOT NULL,
    token_id     BIGINT      NOT NULL UNIQUE,
    FOREIGN KEY (token_id) REFERENCES token_blacklist_outstandingtoken(id)
);
```

---

### 2.3.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body | Response mẫu |
|--------|----------|-------|------|-------------|-------------|
| `POST` | `/auth/register/` | Đăng ký tài khoản mới | Không | `{username, email, password, phone?, address?}` | `{access, refresh, user:{id,email,role}}` |
| `POST` | `/auth/login/` | Đăng nhập (username hoặc email) | Không | `{username, password}` | `{access, refresh, user:{id,username,email,role,...}}` |
| `POST` | `/auth/token/refresh/` | Làm mới access token | Không | `{refresh}` | `{access}` |
| `POST` | `/auth/logout/` | Đăng xuất, blacklist refresh token | JWT | `{refresh}` | `{detail: "Logged out successfully."}` |
| `GET` | `/users/` | Danh sách tất cả users | Admin | — | `[{id,username,email,role,is_active,created_at},...]` |
| `GET` | `/users/<id>/` | Xem hồ sơ user | Admin hoặc chính mình | — | `{id,username,email,role,phone,address,...}` |
| `PUT` | `/users/<id>/` | Cập nhật hồ sơ | Admin hoặc chính mình | `{phone?,address?,avatar_url?,...}` | `{...updated user}` |
| `GET` | `/users/me/` | Thông tin user hiện tại từ JWT | JWT | — | `{id,username,email,role,...}` |

**Ví dụ Response Login:**
```json
{
  "access": "eyJhbGciOiJIUzI1NiIsInR5...",
  "refresh": "eyJhbGciOiJIUzI1NiIsInR5...",
  "user": {
    "id": 1,
    "username": "customer01",
    "email": "customer01@example.com",
    "role": "customer",
    "phone": "0901234567",
    "address": "123 Nguyễn Trãi, Hà Nội",
    "is_active": true,
    "created_at": "2025-01-15T10:30:00Z"
  }
}
```

---

### 2.3.5 Business Logic nổi bật

**Custom JWT Claims — nhúng `user_id` và `role` vào token:**

```python
# user-service/accounts/serializers.py
def generate_tokens_for_user(user: User) -> dict[str, str]:
    refresh = RefreshToken.for_user(user)

    # Nhúng custom claims để các microservice khác
    # có thể đọc mà không cần gọi lại user-service
    refresh['user_id'] = user.id          # dùng trong cart, order, interaction
    refresh['role'] = user.role           # dùng để kiểm tra quyền ở mỗi service
    refresh.access_token['user_id'] = user.id
    refresh.access_token['role'] = user.role

    return {
        'refresh': str(refresh),
        'access': str(refresh.access_token),
    }
```

> **Tại sao quan trọng:** Nhờ custom claims, `cart-service` lấy `user_id` từ token mà không cần gọi HTTP sang `user-service`. Điều này tránh được circular dependency và giảm latency.

**Login hỗ trợ cả username lẫn email:**

```python
# Thử authenticate bằng username trước
user = authenticate(request=request, username=username, password=password)

# Nếu thất bại VÀ input có dấu '@' → thử lookup bằng email
if user is None and '@' in username:
    matched_user = User.objects.filter(email__iexact=username).first()
    if matched_user is not None:
        user = authenticate(request=request, username=matched_user.username, password=password)
```

---

## 2.4 Thiết kế Product Service

### 2.4.1 Trách nhiệm (Bounded Context)

Product Service quản lý toàn bộ catalogue sản phẩm và danh mục hàng hoá. Điểm đặc trưng của service này là áp dụng **Table-Per-Type (TPT) inheritance**: mỗi sản phẩm có thể có thêm thông tin domain-specific tuỳ theo category (Book có `author/isbn`, Electronics có `specs/warranty`, Fashion có `sizes/colors`...) thông qua OneToOneField. Tổng cộng có **12 model**: 1 Category + 1 Product base + 10 domain extension. Service cũng thực hiện soft-delete (`is_active=False`) thay vì xoá thật để bảo toàn lịch sử đơn hàng.

---

### 2.4.2 Class Diagram

```mermaid
classDiagram
    class Category {
        +int id
        +string name
        +string slug
        +string description
        +string icon_url
        +__str__() string
    }

    class Product {
        +int id
        +string name
        +string slug
        +Decimal price
        +Decimal original_price
        +int stock
        +int category_id
        +string description
        +string image_url
        +float rating
        +int review_count
        +bool is_active
        +datetime created_at
        +datetime updated_at
        +__str__() string
    }

    class Book {
        +int id
        +int product_id
        +string author
        +string publisher
        +string isbn
        +int pages
        +string language
        +string genre
    }

    class Electronics {
        +int id
        +int product_id
        +string brand
        +string model_number
        +int warranty_months
        +JSON specs
        +JSON color_options
    }

    class Fashion {
        +int id
        +int product_id
        +string brand
        +JSON sizes
        +JSON colors
        +string material
        +string gender
        +string season
    }

    class Food {
        +int id
        +int product_id
        +int weight_g
        +int expiry_days
        +string ingredients
        +bool is_organic
        +string origin
        +JSON nutrition
    }

    class Sports {
        +int id
        +int product_id
        +string brand
        +string sport_type
        +string material
        +string suitable_age
        +string dimensions
    }

    class Toys {
        +int id
        +int product_id
        +string brand
        +int age_min
        +int age_max
        +string safety_cert
        +string material
        +int num_pieces
    }

    class HomeAppliance {
        +int id
        +int product_id
        +string brand
        +int power_watt
        +int warranty_months
        +string dimensions
        +string energy_rating
    }

    class Beauty {
        +int id
        +int product_id
        +string brand
        +string skin_type
        +int volume_ml
        +string ingredients
        +int expiry_months
        +string origin
    }

    class Stationery {
        +int id
        +int product_id
        +string brand
        +int pack_quantity
        +string material
        +string color
        +string dimensions
    }

    class Automotive {
        +int id
        +int product_id
        +string brand
        +string compatibility
        +string material
        +string part_number
        +int warranty_months
    }

    Product --> Category : belongs_to
    Book "1" --* "1" Product : extends
    Electronics "1" --* "1" Product : extends
    Fashion "1" --* "1" Product : extends
    Food "1" --* "1" Product : extends
    Sports "1" --* "1" Product : extends
    Toys "1" --* "1" Product : extends
    HomeAppliance "1" --* "1" Product : extends
    Beauty "1" --* "1" Product : extends
    Stationery "1" --* "1" Product : extends
    Automotive "1" --* "1" Product : extends
```

---

### 2.4.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (productdb)
-- Lý do chọn PostgreSQL: hỗ trợ JSONB (Binary JSON) cho specs, sizes, nutrition
-- với indexing hiệu quả; full-text search cho tên/mô tả sản phẩm;
-- tốt hơn MySQL cho các truy vấn phức tạp với nhiều JOIN.

CREATE TABLE products_category (
    id          SERIAL        PRIMARY KEY,
    name        VARCHAR(100)  NOT NULL UNIQUE,
    slug        VARCHAR(50)   NOT NULL UNIQUE,
    description TEXT          NOT NULL DEFAULT '',
    icon_url    VARCHAR(200)  NOT NULL DEFAULT ''
);

CREATE TABLE products_product (
    id             SERIAL          PRIMARY KEY,
    name           VARCHAR(255)    NOT NULL,
    slug           VARCHAR(255)    NOT NULL UNIQUE,
    price          DECIMAL(15,0)   NOT NULL,
    original_price DECIMAL(15,0)   NULL,
    stock          INTEGER         NOT NULL DEFAULT 0,
    category_id    INTEGER         NOT NULL REFERENCES products_category(id) ON DELETE CASCADE,
    description    TEXT            NOT NULL,
    image_url      VARCHAR(200)    NOT NULL DEFAULT '',
    rating         DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    review_count   INTEGER         NOT NULL DEFAULT 0,
    is_active      BOOLEAN         NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    INDEX idx_product_category (category_id),
    INDEX idx_product_active (is_active),
    INDEX idx_product_rating (rating DESC)
);

CREATE TABLE products_book (
    id          SERIAL        PRIMARY KEY,
    product_id  INTEGER       NOT NULL UNIQUE REFERENCES products_product(id) ON DELETE CASCADE,
    author      VARCHAR(255)  NOT NULL,
    publisher   VARCHAR(255)  NOT NULL,
    isbn        VARCHAR(20)   NOT NULL UNIQUE,
    pages       INTEGER       NOT NULL,
    language    VARCHAR(50)   NOT NULL DEFAULT 'Tiếng Việt',
    genre       VARCHAR(100)  NOT NULL
);

CREATE TABLE products_electronics (
    id              SERIAL        PRIMARY KEY,
    product_id      INTEGER       NOT NULL UNIQUE REFERENCES products_product(id) ON DELETE CASCADE,
    brand           VARCHAR(100)  NOT NULL,
    model_number    VARCHAR(100)  NOT NULL,
    warranty_months INTEGER       NOT NULL DEFAULT 12,
    specs           JSONB         NOT NULL DEFAULT '{}',  -- {"RAM":"8GB","CPU":"i5"}
    color_options   JSONB         NOT NULL DEFAULT '[]'
);

CREATE TABLE products_fashion (
    id         SERIAL        PRIMARY KEY,
    product_id INTEGER       NOT NULL UNIQUE REFERENCES products_product(id) ON DELETE CASCADE,
    brand      VARCHAR(100)  NOT NULL,
    sizes      JSONB         NOT NULL DEFAULT '[]',  -- ["S","M","L","XL"]
    colors     JSONB         NOT NULL DEFAULT '[]',
    material   VARCHAR(100)  NOT NULL,
    gender     VARCHAR(20)   NOT NULL,
    season     VARCHAR(50)   NOT NULL DEFAULT ''
);

-- (Tương tự cho Food, Sports, Toys, HomeAppliance, Beauty, Stationery, Automotive)
```

---

### 2.4.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body / Params | Response mẫu |
|--------|----------|-------|------|----------------------|-------------|
| `GET` | `/products/` | Danh sách sản phẩm (có filter/search/sort) | Không | `?category=&search=&min_price=&max_price=&ordering=` | `{count, results:[{id,name,price,stock,category,...}]}` |
| `POST` | `/products/` | Tạo sản phẩm mới | Admin/Staff | `{name, price, stock, category, book:{author,...}}` | Product detail object |
| `GET` | `/products/<id>/` | Chi tiết sản phẩm + domain fields | Không | — | `{id,name,price,...,book:{author,isbn,...}}` |
| `PUT` | `/products/<id>/` | Cập nhật sản phẩm | Admin/Staff | Partial update fields | Product detail object |
| `DELETE` | `/products/<id>/` | Soft-delete (`is_active=False`) | Admin | — | `204 No Content` |
| `GET` | `/products/<id>/similar/` | 5 sản phẩm cùng category | Không | — | `[{id,name,price,rating,...}]` |
| `POST` | `/products/bulk-import/` | Import nhiều sản phẩm | Admin | `[{...},{...}]` | `{created:N, updated:M, products:[...]}` |
| `GET` | `/categories/` | Tất cả danh mục | Không | — | `[{id,name,slug,description,icon_url}]` |
| `POST` | `/categories/` | Tạo danh mục | Admin | `{name, slug, description}` | Category object |

**Ví dụ Response chi tiết sản phẩm Electronics:**
```json
{
  "id": 55,
  "name": "Laptop ASUS VivoBook 15",
  "slug": "laptop-asus-vivobook-15",
  "price": "18990000",
  "original_price": "22000000",
  "stock": 45,
  "category": {"id": 2, "name": "Electronics", "slug": "electronics"},
  "rating": 4.3,
  "electronics": {
    "brand": "ASUS",
    "model_number": "X515EA-BQ1198W",
    "warranty_months": 24,
    "specs": {"RAM": "8GB", "CPU": "Intel i5-1135G7", "Screen": "15.6 FHD"},
    "color_options": ["Silver", "Transparent Silver"]
  }
}
```

---

### 2.4.5 Business Logic nổi bật

**Soft-delete thay vì xoá thật:**

```python
# product-service/products/views.py — ProductDetailView
def destroy(self, request, *args, **kwargs):
    instance = self.get_object()
    # Chỉ đặt is_active=False, không xoá khỏi DB
    # → bảo toàn lịch sử OrderItem (product_name snapshot)
    # → admin có thể restore lại nếu cần
    instance.is_active = False
    instance.save(update_fields=['is_active', 'updated_at'])
    return Response(status=status.HTTP_204_NO_CONTENT)
```

**Domain extension tự động theo category (trong serializer):**

```python
# product-service/products/serializers.py — ProductCreateUpdateSerializer
@transaction.atomic
def create(self, validated_data):
    # 1. Tách phần domain extension ra khỏi product data
    extension_payload = self._extract_extension_payload(validated_data)

    # 2. Tự sinh slug unique nếu không có
    if not validated_data.get('slug'):
        validated_data['slug'] = self._generate_unique_slug(validated_data['name'])

    # 3. Tạo Product base record
    product = Product.objects.create(**validated_data)

    # 4. Tạo domain extension tương ứng với category
    #    Ví dụ: category='book' → tạo Book(product=product, author=..., isbn=...)
    self._save_domain_extension(product, extension_payload)
    return product
```

---

## 2.5 Thiết kế Cart Service

### 2.5.1 Trách nhiệm (Bounded Context)

Cart Service quản lý giỏ hàng của từng người dùng trong phiên mua sắm. Service này áp dụng pattern **snapshot**: khi thêm sản phẩm vào giỏ, nó lưu lại `product_name`, `product_image` và `unit_price` tại thời điểm thêm — điều này đảm bảo giá hiển thị trong giỏ không thay đổi dù admin cập nhật giá sau đó. Service gọi product-service để xác minh stock và lấy giá hiện tại, đồng thời fire-and-forget tới interaction-service để log hành vi.

---

### 2.5.2 Class Diagram

```mermaid
classDiagram
    class Cart {
        +int id
        +int user_id
        +datetime created_at
        +datetime updated_at
        +total_price() Decimal
        +total_items() int
        +__str__() string
    }

    class CartItem {
        +int id
        +int cart_id
        +int product_id
        +string product_name
        +string product_image
        +int quantity
        +Decimal unit_price
        +datetime added_at
        +subtotal() Decimal
        +__str__() string
    }

    class CartSerializer {
        +id int
        +user_id int
        +items CartItemSerializer[]
        +total_price Decimal
        +total_items int
    }

    class CartItemSerializer {
        +id int
        +product_id int
        +product_name string
        +product_image string
        +quantity int
        +unit_price Decimal
        +subtotal Decimal
        +added_at datetime
    }

    Cart "1" --> "0..*" CartItem : has_items
    Cart --> CartSerializer : serialized_by
    CartItem --> CartItemSerializer : serialized_by
```

---

### 2.5.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (cartdb)
-- Lý do: UNIQUE constraint trên (cart_id, product_id) ngăn duplicate;
-- ACID transaction khi update quantity; tương thích tốt với Django ORM.

CREATE TABLE cart_cart (
    id         SERIAL      PRIMARY KEY,
    user_id    INTEGER     NOT NULL UNIQUE,  -- 1 user chỉ có 1 cart active
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cart_cartitem (
    id            SERIAL          PRIMARY KEY,
    cart_id       INTEGER         NOT NULL REFERENCES cart_cart(id) ON DELETE CASCADE,
    product_id    INTEGER         NOT NULL,
    product_name  VARCHAR(255)    NOT NULL,   -- snapshot tại thời điểm thêm vào giỏ
    product_image VARCHAR(200)    NOT NULL DEFAULT '',
    quantity      INTEGER         NOT NULL DEFAULT 1,
    unit_price    DECIMAL(15,0)   NOT NULL,   -- snapshot giá tại thời điểm thêm
    added_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    UNIQUE (cart_id, product_id)              -- mỗi sản phẩm chỉ xuất hiện 1 lần trong giỏ
);

CREATE INDEX idx_cartitem_cart ON cart_cartitem(cart_id);
```

---

### 2.5.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body | Response mẫu |
|--------|----------|-------|------|-------------|-------------|
| `GET` | `/cart/` | Xem giỏ hàng hiện tại | JWT | — | `{id, user_id, items:[...], total_price, total_items}` |
| `POST` | `/cart/add/` | Thêm sản phẩm vào giỏ | JWT | `{product_id, quantity}` | Updated cart object |
| `PUT` | `/cart/update/` | Cập nhật số lượng item | JWT | `{item_id, quantity}` | Updated cart object |
| `DELETE` | `/cart/remove/<item_id>/` | Xoá một item | JWT | — | Updated cart object |
| `DELETE` | `/cart/clear/` | Xoá toàn bộ giỏ hàng | JWT | — | `{message: "Cart cleared"}` |
| `GET` | `/cart/count/` | Số item trong giỏ (cho navbar badge) | JWT | — | `{count: 3}` |

---

### 2.5.5 Business Logic nổi bật

**Thêm vào giỏ với xác minh stock + snapshot price:**

```python
# cart-service/cart/views.py — AddToCartView.post()

# Bước 1: Gọi product-service để xác minh stock và lấy giá hiện tại
product = get_product_info(product_id)
if not product:
    return Response({'error': 'product_not_found'}, status=404)

# Bước 2: Kiểm tra tồn kho
if product.get('stock', 0) <= 0:
    return Response({'error': 'out_of_stock'}, status=400)

# Bước 3: get_or_create cart cho user
cart, _ = Cart.objects.get_or_create(user_id=user_id)

# Bước 4: Nếu sản phẩm đã trong giỏ → cộng thêm quantity
#          Nếu chưa → tạo CartItem mới với snapshot price
item, created = cart.items.get_or_create(
    product_id=product_id,
    defaults={
        'product_name': product.get('name', ''),      # snapshot tên
        'product_image': product.get('image_url', ''), # snapshot ảnh
        'quantity': quantity,
        'unit_price': product.get('price', 0),         # snapshot giá
    },
)

if not created:  # Sản phẩm đã tồn tại trong giỏ
    item.quantity += quantity
    item.unit_price = product.get('price', item.unit_price)  # cập nhật giá mới nhất
    item.save(update_fields=['quantity', 'unit_price', ...])

# Bước 5: Fire-and-forget log interaction (không chờ kết quả)
log_interaction(user_id, product_id, 'add_to_cart')
```

---

## 2.6 Thiết kế Order Service

### 2.6.1 Trách nhiệm (Bounded Context)

Order Service là **Orchestrator** của luồng mua hàng — service quan trọng nhất trong hệ thống. Nó điều phối lần lượt: lấy giỏ hàng → tạo đơn → thanh toán → tạo vận đơn → xoá giỏ → log hành vi. Service áp dụng **Saga-like pattern**: nếu thanh toán thất bại, đơn hàng tự động bị huỷ; nếu shipping service down, đơn vẫn ở trạng thái `paid`. Toàn bộ lỗi external service được bắt và trả về thông điệp rõ ràng cho client.

---

### 2.6.2 Class Diagram

```mermaid
classDiagram
    class Order {
        +int id
        +int user_id
        +Decimal total_price
        +string status
        +string shipping_address
        +string shipping_name
        +string shipping_phone
        +string note
        +datetime created_at
        +datetime updated_at
        +__str__() string
    }

    class OrderItem {
        +int id
        +int order_id
        +int product_id
        +string product_name
        +string product_image
        +int quantity
        +Decimal unit_price
        +subtotal() Decimal
        +__str__() string
    }

    class OrderStatus {
        <<enumeration>>
        pending
        confirmed
        paid
        shipping
        delivered
        cancelled
    }

    class OrderSerializer {
        +id int
        +user_id int
        +total_price Decimal
        +status string
        +items OrderItemSerializer[]
    }

    class OrderCreateSerializer {
        +shipping_address string
        +shipping_name string
        +shipping_phone string
        +payment_method string
        +note string
    }

    Order "1" --> "1..*" OrderItem : contains
    Order --> OrderStatus : has_status
    Order --> OrderSerializer : serialized_by
```

---

### 2.6.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (orderdb)
-- Lý do: cần transaction ACID khi tạo Order + OrderItems cùng lúc;
-- bulk_create cho OrderItems hiệu quả; hỗ trợ prefetch_related cho nested query.

CREATE TABLE orders_order (
    id               SERIAL          PRIMARY KEY,
    user_id          INTEGER         NOT NULL,
    total_price      DECIMAL(15,0)   NOT NULL,
    status           VARCHAR(20)     NOT NULL DEFAULT 'pending',
    shipping_address TEXT            NOT NULL,
    shipping_name    VARCHAR(255)    NOT NULL,
    shipping_phone   VARCHAR(15)     NOT NULL,
    note             TEXT            NOT NULL DEFAULT '',
    created_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    INDEX idx_order_user (user_id),
    INDEX idx_order_status (status),
    INDEX idx_order_created (created_at DESC)
);

CREATE TABLE orders_orderitem (
    id            SERIAL          PRIMARY KEY,
    order_id      INTEGER         NOT NULL REFERENCES orders_order(id) ON DELETE CASCADE,
    product_id    INTEGER         NOT NULL,
    product_name  VARCHAR(255)    NOT NULL,   -- snapshot tên tại thời điểm mua
    product_image VARCHAR(200)    NOT NULL DEFAULT '',
    quantity      INTEGER         NOT NULL,
    unit_price    DECIMAL(15,0)   NOT NULL,   -- snapshot giá tại thời điểm mua
    INDEX idx_orderitem_order (order_id)
);

-- Ràng buộc business: status chỉ tiến về phía trước
-- CONSTRAINT chk_valid_status CHECK (status IN ('pending','confirmed','paid','shipping','delivered','cancelled'))
```

---

### 2.6.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body | Response mẫu |
|--------|----------|-------|------|-------------|-------------|
| `POST` | `/orders/create/` | Tạo đơn hàng từ giỏ hàng | JWT | `{shipping_address, shipping_name, shipping_phone, payment_method, note?}` | `{order:{...}, transaction_id, tracking_code}` |
| `GET` | `/orders/` | Danh sách đơn hàng | JWT | — | `[{id,status,total_price,created_at,items:[...]}]` |
| `GET` | `/orders/<id>/` | Chi tiết đơn hàng | JWT | — | `{id,status,items:[{product_name,quantity,unit_price,subtotal}]}` |
| `PUT` | `/orders/<id>/status/` | Cập nhật trạng thái | Admin/Staff | `{status}` | Updated order object |
| `POST` | `/orders/<id>/cancel/` | Huỷ đơn (chỉ khi pending) | JWT | — | Updated order object |

---

### 2.6.5 Business Logic nổi bật

**Luồng tạo đơn hàng — Orchestration Pattern:**

```python
# order-service/orders/views.py — CreateOrderView.post()
# Đây là business logic phức tạp nhất trong toàn hệ thống

# Bước 1: Lấy giỏ hàng từ cart-service (timeout 5s, retry logic trong utils)
cart = get_cart(auth_header)
if not cart or not cart.get('items'):
    return Response({'error': 'empty_cart'}, status=400)

# Bước 2: Tạo Order + bulk_create OrderItems trong 1 transaction
order = Order.objects.create(user_id=user_id, total_price=total_price,
                              status='pending', ...)
OrderItem.objects.bulk_create([...])

# Bước 3: Gọi payment-service
payment_result = process_payment(order.id, total_price, data['payment_method'])
if not payment_result or payment_result.get('status') != 'success':
    order.status = 'cancelled'  # Thanh toán thất bại → huỷ đơn
    order.save()
    return Response({'error': 'payment_failed', 'order_id': order.id}, status=402)

# Bước 4: Thanh toán thành công → tạo vận đơn
order.status = 'paid'
shipment = create_shipment(order.id, address, name, phone)
if shipment:
    order.status = 'shipping'  # Vận đơn tạo thành công
order.save()

# Bước 5: Xoá giỏ hàng sau khi đặt hàng thành công
clear_cart(auth_header)

# Bước 6: Log interaction purchase cho mỗi sản phẩm (fire-and-forget)
for item in cart['items']:
    log_interaction(user_id, item['product_id'], 'purchase')
```

---

## 2.7 Thiết kế Payment Service

### 2.7.1 Trách nhiệm (Bounded Context)

Payment Service xử lý và lưu trữ thông tin thanh toán cho từng đơn hàng. Trong phiên bản hiện tại, service **simulate** payment gateway với tỷ lệ thành công 95% (COD luôn thành công). Service đảm bảo tính **idempotency**: nếu order_id đã được thanh toán thành công, gọi lại endpoint sẽ trả về kết quả cũ thay vì tạo thanh toán mới. Hỗ trợ 6 phương thức thanh toán phổ biến tại Việt Nam.

---

### 2.7.2 Class Diagram

```mermaid
classDiagram
    class Payment {
        +int id
        +int order_id
        +Decimal amount
        +string status
        +string method
        +string transaction_id
        +JSON gateway_response
        +datetime created_at
        +datetime updated_at
        +__str__() string
    }

    class PaymentStatus {
        <<enumeration>>
        pending
        success
        failed
        refunded
    }

    class PaymentMethod {
        <<enumeration>>
        credit_card
        cod
        bank_transfer
        e_wallet
        momo
        zalopay
    }

    Payment --> PaymentStatus : has_status
    Payment --> PaymentMethod : uses_method
```

---

### 2.7.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (paymentdb)
-- Lý do: UNIQUE (order_id) + UNIQUE (transaction_id) đảm bảo idempotency;
-- JSONB cho gateway_response linh hoạt lưu raw response từ gateway;
-- transaction-level locking cho concurrency control.

CREATE TABLE payments_payment (
    id               SERIAL          PRIMARY KEY,
    order_id         INTEGER         NOT NULL UNIQUE,   -- mỗi order chỉ có 1 payment
    amount           DECIMAL(15,0)   NOT NULL,
    status           VARCHAR(20)     NOT NULL DEFAULT 'pending',
    method           VARCHAR(20)     NOT NULL,
    transaction_id   VARCHAR(100)    NOT NULL UNIQUE,   -- format: TXN-XXXXXXXXXXXXXXXX
    gateway_response JSONB           NOT NULL DEFAULT '{}',
    created_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    INDEX idx_payment_order (order_id),
    INDEX idx_payment_status (status)
);
```

---

### 2.7.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body | Response mẫu |
|--------|----------|-------|------|-------------|-------------|
| `POST` | `/payment/pay/` | Xử lý thanh toán cho đơn hàng | Internal | `{order_id, amount, method}` | `{transaction_id, status, message, order_id, amount}` |
| `GET` | `/payment/status/<order_id>/` | Tra cứu trạng thái thanh toán | JWT | — | `{id, order_id, amount, status, method, transaction_id, created_at}` |
| `POST` | `/payment/refund/<order_id>/` | Hoàn tiền đơn hàng | Admin | — | Updated payment object |

**Ví dụ Response thành công:**
```json
{
  "transaction_id": "TXN-A3F7B2C1D4E5F6A7",
  "status": "success",
  "message": "Thanh toán thành công",
  "order_id": 42,
  "amount": "18990000"
}
```

---

### 2.7.5 Business Logic nổi bật

**Idempotent payment với simulate gateway:**

```python
# payment-service/payments/views.py — PayView.post()

# Bước 1: Kiểm tra payment đã tồn tại chưa (idempotency)
existing = Payment.objects.filter(order_id=order_id).first()
if existing:
    if existing.status == 'success':
        # Đã thanh toán thành công → trả về kết quả cũ, không xử lý lại
        return Response({...existing data...}, status=201)
    # Thanh toán trước đó thất bại → xoá để cho phép retry
    existing.delete()

# Bước 2: Sinh transaction_id unique
transaction_id = f"TXN-{uuid4().hex[:16].upper()}"

# Bước 3: Simulate payment gateway
# COD: luôn thành công (không có rủi ro thanh toán ảo)
# Các phương thức khác: 95% thành công (simulate lỗi mạng, hết tiền...)
if method == 'cod':
    is_success = True
else:
    is_success = random.random() < 0.95

# Bước 4: Lưu kết quả cùng raw gateway_response
payment = Payment.objects.create(
    order_id=order_id, amount=amount, method=method,
    transaction_id=transaction_id,
    status='success' if is_success else 'failed',
    gateway_response={
        'simulated': True,
        'timestamp': datetime.now().isoformat(),
        'method': method,
    },
)
```

---

## 2.8 Thiết kế Shipping Service

### 2.8.1 Trách nhiệm (Bounded Context)

Shipping Service quản lý vận đơn và lịch sử tracking của từng lô hàng. Một điểm thiết kế đặc biệt là **bidirectional sync**: khi Staff cập nhật trạng thái vận đơn trên Shipping Service, service này sẽ tự động gọi ngược lại Order Service để cập nhật trạng thái đơn hàng (`shipped → shipping`, `delivered → delivered`). Điều này đảm bảo Customer nhìn thấy trạng thái chính xác khi xem lịch sử đơn hàng.

---

### 2.8.2 Class Diagram

```mermaid
classDiagram
    class Shipment {
        +int id
        +int order_id
        +string address
        +string recipient_name
        +string recipient_phone
        +string tracking_code
        +string carrier
        +string status
        +int estimated_days
        +datetime shipped_at
        +datetime delivered_at
        +datetime created_at
        +__str__() string
    }

    class ShipmentTracking {
        +int id
        +int shipment_id
        +string status
        +string location
        +string note
        +datetime timestamp
        +__str__() string
    }

    class ShipmentStatus {
        <<enumeration>>
        processing
        picked_up
        in_transit
        out_for_delivery
        delivered
        failed
    }

    Shipment "1" --> "1..*" ShipmentTracking : has_history
    Shipment --> ShipmentStatus : has_status
```

---

### 2.8.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (shippingdb)
-- Lý do: tracking_history cần được lưu theo thứ tự thời gian chính xác;
-- PostgreSQL ordering theo TIMESTAMPTZ đảm bảo không bị timezone bug.

CREATE TABLE shipping_shipment (
    id              SERIAL        PRIMARY KEY,
    order_id        INTEGER       NOT NULL UNIQUE,
    address         TEXT          NOT NULL,
    recipient_name  VARCHAR(255)  NOT NULL,
    recipient_phone VARCHAR(15)   NOT NULL,
    tracking_code   VARCHAR(50)   NOT NULL UNIQUE,  -- format: GHN-XXXXXXXXXX
    carrier         VARCHAR(100)  NOT NULL DEFAULT 'GHN Express',
    status          VARCHAR(30)   NOT NULL DEFAULT 'processing',
    estimated_days  INTEGER       NOT NULL DEFAULT 3,
    shipped_at      TIMESTAMPTZ   NULL,      -- điền khi status = picked_up
    delivered_at    TIMESTAMPTZ   NULL,      -- điền khi status = delivered
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    INDEX idx_shipment_order (order_id),
    INDEX idx_shipment_tracking (tracking_code)
);

CREATE TABLE shipping_shipmenttracking (
    id          SERIAL        PRIMARY KEY,
    shipment_id INTEGER       NOT NULL REFERENCES shipping_shipment(id) ON DELETE CASCADE,
    status      VARCHAR(30)   NOT NULL,
    location    VARCHAR(255)  NOT NULL DEFAULT '',
    note        TEXT          NOT NULL DEFAULT '',
    timestamp   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
    -- Meta ordering = ['timestamp'] — hiển thị timeline đúng thứ tự
);
```

---

### 2.8.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body | Response mẫu |
|--------|----------|-------|------|-------------|-------------|
| `POST` | `/shipping/create/` | Tạo vận đơn mới | Internal | `{order_id, address, recipient_name, recipient_phone}` | Shipment object + initial tracking |
| `GET` | `/shipping/status/<order_id>/` | Xem trạng thái + tracking history | JWT | — | `{id, tracking_code, status, estimated_days, tracking_history:[...]}` |
| `PUT` | `/shipping/<id>/update/` | Cập nhật trạng thái vận đơn | Admin/Staff | `{status, location, note}` | Updated shipment object |
| `GET` | `/shipping/` | Danh sách tất cả vận đơn | Admin/Staff | — | `[{id, tracking_code, order_id, status,...}]` |

---

### 2.8.5 Business Logic nổi bật

**Cập nhật trạng thái + cascade về Order Service:**

```python
# shipping-service/shipping/views.py — UpdateShipmentView.put()

# Bước 1: Cập nhật status và timestamp liên quan
shipment.status = new_status
if new_status in ('picked_up', 'in_transit') and not shipment.shipped_at:
    shipment.shipped_at = datetime.now(timezone.utc)  # ghi thời điểm lấy hàng
if new_status == 'delivered':
    shipment.delivered_at = datetime.now(timezone.utc)  # ghi thời điểm giao
shipment.save()

# Bước 2: Thêm tracking entry mới vào history
ShipmentTracking.objects.create(
    shipment=shipment, status=new_status,
    location=location, note=note,
)

# Bước 3: Tự động sync ngược về order-service
#          shipping: picked_up → order: shipping
#          shipping: delivered → order: delivered
def _sync_order_status(self, order_id: int, shipment_status: str):
    requests.post(
        f"{ORDER_SERVICE_URL}/orders/internal/update-status/",
        json={'order_id': order_id, 'shipment_status': shipment_status},
        timeout=5,
    )
```

---

## 2.9 Thiết kế Interaction Service

### 2.9.1 Trách nhiệm (Bounded Context)

Interaction Service là **Event Collector** — thu thập và tổng hợp toàn bộ hành vi của người dùng trên hệ thống. Đây là service cung cấp data cho AI Service. Service ghi nhận 8 loại hành vi (view, click, search, add_to_cart, remove_from_cart, purchase, wishlist, review) và tự động tính **weight score** theo công thức: `w = 0.1×views + 0.3×clicks + 0.5×carts + 1.0×purchases`. Score này phản ánh mức độ quan tâm của user với từng sản phẩm, được dùng làm input cho LSTM và GNN.

---

### 2.9.2 Class Diagram

```mermaid
classDiagram
    class Interaction {
        +int id
        +int user_id
        +int product_id
        +string session_id
        +string action
        +string query
        +JSON metadata
        +datetime timestamp
        +__str__() string
    }

    class UserBehaviorSummary {
        +int id
        +int user_id
        +int product_id
        +int view_count
        +int click_count
        +int cart_count
        +int purchase_count
        +float weight
        +recalculate_weight()
        +__str__() string
    }

    class ActionType {
        <<enumeration>>
        view
        search
        click
        add_to_cart
        remove_from_cart
        purchase
        wishlist
        review
    }

    class InteractionSignal {
        <<signal>>
        post_save_interaction()
        update_behavior_summary()
    }

    Interaction --> ActionType : has_action
    Interaction --> InteractionSignal : triggers
    InteractionSignal --> UserBehaviorSummary : updates
    UserBehaviorSummary -- Interaction : aggregates
```

---

### 2.9.3 Data Model (SQL Schema)

```sql
-- Database: PostgreSQL 15 (interactiondb)
-- Lý do: Composite index (user_id, timestamp) và (product_id, action)
-- tối ưu cho các truy vấn filter theo thời gian và loại action;
-- JSONB cho metadata linh hoạt lưu context (page, position, duration_ms).

CREATE TABLE interactions_interaction (
    id         BIGSERIAL     PRIMARY KEY,   -- dùng BIGSERIAL vì volume lớn (>10K rows/ngày)
    user_id    INTEGER       NOT NULL,
    product_id INTEGER       NULL,          -- NULL khi action='search'
    session_id VARCHAR(100)  NOT NULL,
    action     VARCHAR(30)   NOT NULL,
    query      VARCHAR(500)  NOT NULL DEFAULT '',  -- từ khoá tìm kiếm
    metadata   JSONB         NOT NULL DEFAULT '{}', -- {"page":"home","position":3}
    timestamp  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    INDEX idx_interaction_user_time (user_id, timestamp),  -- Composite index
    INDEX idx_interaction_prod_act (product_id, action),   -- Composite index
    INDEX idx_interaction_session (session_id),
    INDEX idx_interaction_timestamp (timestamp DESC)
);

CREATE TABLE interactions_userbehaviorsummary (
    id             SERIAL          PRIMARY KEY,
    user_id        INTEGER         NOT NULL,
    product_id     INTEGER         NOT NULL,
    view_count     INTEGER         NOT NULL DEFAULT 0,
    click_count    INTEGER         NOT NULL DEFAULT 0,
    cart_count     INTEGER         NOT NULL DEFAULT 0,
    purchase_count INTEGER         NOT NULL DEFAULT 0,
    weight         DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    -- weight = 0.1*views + 0.3*clicks + 0.5*carts + 1.0*purchases
    UNIQUE (user_id, product_id)
);

CREATE INDEX idx_summary_weight ON interactions_userbehaviorsummary(weight DESC);
```

---

### 2.9.4 API Endpoints

| Method | Endpoint | Mô tả | Auth | Request Body / Params | Response mẫu |
|--------|----------|-------|------|----------------------|-------------|
| `POST` | `/interactions/` | Ghi nhận 1 interaction | Không (fire-and-forget) | `{user_id, product_id?, session_id, action, query?, metadata?}` | Interaction object |
| `GET` | `/interactions/` | Lấy danh sách (có filter) | Không | `?user_id=&action=&from=&to=` | `[{id, user_id, product_id, action, timestamp,...}]` |
| `GET` | `/interactions/summary/<user_id>/` | Behavior summary của 1 user | Không | — | `[{product_id, view_count, cart_count, weight,...}]` |
| `GET` | `/interactions/top-products/` | Top 20 sản phẩm tương tác nhiều | Không | — | `[{product_id, total:245},...]` |
| `GET` | `/interactions/export/` | Stream CSV toàn bộ data | Không | — | `text/csv streaming response` |

---

### 2.9.5 Business Logic nổi bật

**Django Signal tự động cập nhật UserBehaviorSummary:**

```python
# interaction-service/interactions/signals.py
from django.db.models.signals import post_save
from django.dispatch import receiver

@receiver(post_save, sender=Interaction)
def update_behavior_summary(sender, instance, created, **kwargs):
    if not created or not instance.product_id:
        return  # Chỉ xử lý interaction mới + có product_id

    # get_or_create summary record cho (user, product)
    summary, _ = UserBehaviorSummary.objects.get_or_create(
        user_id=instance.user_id,
        product_id=instance.product_id
    )

    # Tăng counter tương ứng với action
    action = instance.action
    if action == 'view':
        summary.view_count += 1
    elif action == 'click':
        summary.click_count += 1
    elif action == 'add_to_cart':
        summary.cart_count += 1
    elif action == 'purchase':
        summary.purchase_count += 1

    # Tính lại weight score
    # Trọng số: purchase quan trọng hơn view 10 lần
    summary.weight = (
        0.1 * summary.view_count
        + 0.3 * summary.click_count
        + 0.5 * summary.cart_count
        + 1.0 * summary.purchase_count
    )
    summary.save()
```

---

## 2.10 Sequence Diagram — Luồng Mua Hàng End-to-End

```mermaid
sequenceDiagram
    actor User
    participant GW as API Gateway (nginx)
    participant US as user-service
    participant PS as product-service
    participant CS as cart-service
    participant OS as order-service
    participant PAY as payment-service
    participant SHP as shipping-service
    participant INT as interaction-service

    Note over User,INT: ═══ BƯỚC 1: ĐĂNG NHẬP ═══
    User->>GW: POST /api/users/auth/login/ {username, password}
    GW->>US: forward request
    US->>US: authenticate() + generate_tokens_for_user()
    US-->>GW: {access, refresh, user:{id,role}}
    GW-->>User: JWT tokens (lưu vào localStorage)

    Note over User,INT: ═══ BƯỚC 2: XEM SẢN PHẨM ═══
    User->>GW: GET /api/products/?category=Electronics
    GW->>PS: forward (no auth required)
    PS-->>User: {count:50, results:[{id,name,price,rating,...}]}

    User->>GW: GET /api/products/55/ (xem chi tiết)
    GW->>PS: forward
    PS-->>User: {id:55, name:"Laptop ASUS", electronics:{specs,...}}
    User--)INT: POST /api/interactions/ {action:"view", product_id:55}
    Note right of INT: Fire-and-forget, không chờ response

    Note over User,INT: ═══ BƯỚC 3: THÊM VÀO GIỎ ═══
    User->>GW: POST /api/cart/add/ {product_id:55, quantity:1} [JWT]
    GW->>CS: forward + JWT
    CS->>PS: GET /products/55/ (xác minh stock + lấy giá)
    PS-->>CS: {price:18990000, stock:45, name:"Laptop ASUS",...}
    CS->>CS: get_or_create Cart, create CartItem (snapshot price)
    CS--)INT: POST /interactions/ {action:"add_to_cart", product_id:55}
    CS-->>User: {cart:{id, user_id, items:[{product_name, quantity, unit_price, subtotal}], total_price}}

    Note over User,INT: ═══ BƯỚC 4: TẠO ĐƠN HÀNG ═══
    User->>GW: POST /api/orders/create/ {shipping_address, payment_method:"cod"} [JWT]
    GW->>OS: forward + JWT

    OS->>CS: GET /cart/ (lấy cart items)
    CS-->>OS: {items:[{product_id:55, quantity:1, unit_price:18990000}], total_price:18990000}

    OS->>OS: Create Order(status=pending) + bulk_create OrderItems

    Note over PAY: ═══ BƯỚC 5: THANH TOÁN ═══
    OS->>PAY: POST /payment/pay/ {order_id:42, amount:18990000, method:"cod"}
    PAY->>PAY: COD → is_success=True, transaction_id="TXN-A3F7..."
    PAY-->>OS: {transaction_id:"TXN-A3F7...", status:"success"}

    OS->>OS: order.status = "paid"

    Note over SHP: ═══ BƯỚC 6: TẠO VẬN ĐƠN ═══
    OS->>SHP: POST /shipping/create/ {order_id:42, address, recipient_name,...}
    SHP->>SHP: tracking_code="GHN-A3B4C5D6E7", estimated_days=3
    SHP->>SHP: Create ShipmentTracking(status=processing, location="Kho Hà Nội")
    SHP-->>OS: {tracking_code:"GHN-A3B4C5D6E7", status:"processing"}

    OS->>OS: order.status = "shipping"
    OS->>CS: DELETE /cart/clear/ (xoá giỏ hàng)
    CS-->>OS: {message:"Cart cleared"}

    OS--)INT: POST /interactions/ {action:"purchase", product_id:55}
    Note right of INT: Fire-and-forget

    OS-->>User: {order:{id:42, status:"shipping"}, transaction_id:"TXN-A3F7...", tracking_code:"GHN-A3B4..."}

    Note over User,INT: ═══ BƯỚC 7: THEO DÕI VẬN CHUYỂN ═══
    User->>GW: GET /api/shipping/status/42/ [JWT]
    GW->>SHP: forward
    SHP-->>User: {tracking_code:"GHN-A3B4...", status:"processing", estimated_days:3,\n tracking_history:[{status:"processing",location:"Kho Hà Nội",timestamp:"..."}]}

    Note over User,INT: ═══ BƯỚC 8: STAFF CẬP NHẬT TRẠNG THÁI ═══
    User->>GW: PUT /api/shipping/1/update/ {status:"delivered", location:"Nhà khách"} [Staff JWT]
    GW->>SHP: forward
    SHP->>SHP: shipment.status="delivered", delivered_at=now()
    SHP->>SHP: Create ShipmentTracking(status=delivered, location="Nhà khách")
    SHP->>OS: POST /orders/internal/update-status/ {order_id:42, shipment_status:"delivered"}
    OS->>OS: order.status = "delivered"
    OS-->>SHP: {ok:true, order_status:"delivered"}
    SHP-->>User: Updated shipment with full tracking_history
```

---

## 2.11 So sánh công nghệ Database

| Tiêu chí | MySQL 8.0 | PostgreSQL 15 | Service sử dụng |
|----------|-----------|---------------|-----------------|
| **JSON Support** | JSON type (text-based, ít efficient) | **JSONB** (binary, indexed, operators `@>`, `?`, `#>>`) | PostgreSQL cho product specs, payment gateway_response, interaction metadata |
| **Full-text Search** | `MATCH AGAINST` (hạn chế) | `tsvector`, `tsquery`, GIN index, nhiều ngôn ngữ | PostgreSQL trong product-service (`search_fields`) |
| **Array Type** | Không có native array | `ARRAY[]` type + GIN index | PostgreSQL cho sizes, colors (Fashion model dùng JSONB) |
| **ACID Compliance** | Đầy đủ (InnoDB engine) | Đầy đủ + serializable isolation level mạnh hơn | Cả hai đều ACID; PostgreSQL có MVCC tốt hơn |
| **Performance (Read)** | Nhanh cho simple queries | Tốt hơn với complex queries + JOIN nhiều bảng | PostgreSQL phù hợp order/product với nhiều JOIN |
| **Performance (Write)** | Insert nhanh hơn cho bulk | Tốt cho concurrent write (MVCC) | MySQL tốt hơn cho user-service (ít concurrent write) |
| **Replication** | Master-Slave đơn giản | Streaming replication, logical replication linh hoạt | — |
| **Django Integration** | Cần `mysqlclient` riêng | `psycopg2-binary` là default | Cả hai đều được Django hỗ trợ tốt |
| **JSONField Operators** | Hạn chế | `->>`, `->`, `@>`, `#>` phong phú | product-service dùng `specs__RAM` lookup |
| **Index Types** | B-tree, Full-text | B-tree, Hash, GIN, GiST, BRIN | product-service dùng GIN index cho JSONB |
| **Concurrency Control** | Row-level lock | MVCC (Multi-Version Concurrency Control) | PostgreSQL tránh deadlock tốt hơn trong order creation |

### Lý do phân chia Database Technology

**user-service → MySQL 8.0:**
- Django `AbstractUser` được thiết kế và test kỹ trên MySQL
- User data có schema cố định, không cần JSONB hay Array types
- `mysqlclient` kết nối nhanh và ổn định với Django Auth
- Dữ liệu user ít thay đổi schema, MySQL migration nhanh hơn

**Tất cả services còn lại → PostgreSQL 15:**
- **product-service**: JSONB cho `specs`, `sizes`, `nutrition`, `color_options` với full operator support (`@>`, `?`)
- **cart-service / order-service**: MVCC tránh deadlock khi nhiều user thêm giỏ hàng cùng lúc
- **payment-service**: `UNIQUE` constraint với serializable isolation đảm bảo không tạo duplicate payment
- **shipping-service**: Timestamp ordering chính xác với `TIMESTAMPTZ` + timezone support
- **interaction-service**: Composite GIN index trên JSONB metadata; BIGSERIAL cho volume lớn
