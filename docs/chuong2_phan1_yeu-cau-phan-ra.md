# Chương 2: Phát triển Hệ thống E-Commerce Microservices

## 2.1 Phân tích yêu cầu

### 2.1.1 Functional Requirements (Yêu cầu chức năng)

Các yêu cầu chức năng dưới đây được trích xuất trực tiếp từ các API endpoint
trong `urls.py` và `views.py` của từng microservice.

| STT | Chức năng | Mô tả | Service phụ trách | Actor |
|-----|-----------|-------|-------------------|-------|
| FR01 | Đăng ký tài khoản | Tạo tài khoản mới, trả về JWT access + refresh token | user-service | Guest |
| FR02 | Đăng nhập | Xác thực username/password, trả về `{access, refresh, user}` | user-service | Guest |
| FR03 | Làm mới token | Đổi refresh token lấy access token mới (không cần đăng nhập lại) | user-service | Customer, Staff, Admin |
| FR04 | Đăng xuất | Blacklist refresh token, vô hiệu hoá session | user-service | Customer, Staff, Admin |
| FR05 | Xem danh sách người dùng | Lấy danh sách toàn bộ user trong hệ thống | user-service | Admin |
| FR06 | Xem & cập nhật hồ sơ | Xem thông tin cá nhân, cập nhật phone/address/avatar | user-service | Customer (chính mình), Admin |
| FR07 | Xem danh sách sản phẩm | Filter theo category, search, price range; sort theo rating/price/created_at | product-service | Tất cả |
| FR08 | Xem chi tiết sản phẩm | Hiển thị đầy đủ thông tin + domain fields (Book, Electronics, Fashion...) | product-service | Tất cả |
| FR09 | Tạo / Cập nhật sản phẩm | CRUD sản phẩm, kèm thông tin domain-specific theo category | product-service | Admin, Staff |
| FR10 | Xoá mềm sản phẩm | Đặt `is_active=False` thay vì xoá khỏi database | product-service | Admin |
| FR11 | Import sản phẩm hàng loạt | Nhận JSON array, tạo/cập nhật nhiều sản phẩm trong một request | product-service | Admin |
| FR12 | Xem sản phẩm tương tự | Trả về 5 sản phẩm cùng category, sort theo rating | product-service | Tất cả |
| FR13 | Quản lý danh mục | CRUD danh mục sản phẩm (10 categories) | product-service | Admin |
| FR14 | Xem giỏ hàng | Lấy toàn bộ items + tổng giá của user hiện tại từ JWT | cart-service | Customer |
| FR15 | Thêm vào giỏ hàng | Gọi product-service xác minh stock, snapshot price; nếu đã có thì cộng thêm quantity | cart-service | Customer |
| FR16 | Cập nhật số lượng | Sửa quantity của CartItem; nếu quantity=0 thì tự xoá | cart-service | Customer |
| FR17 | Xoá item khỏi giỏ | Xoá một CartItem cụ thể, log interaction `remove_from_cart` | cart-service | Customer |
| FR18 | Xoá toàn bộ giỏ hàng | Xoá tất cả items sau khi tạo đơn thành công | cart-service | Customer |
| FR19 | Đếm số item trong giỏ | Trả về `{count: n}` dùng cho badge trên navbar | cart-service | Customer |
| FR20 | Tạo đơn hàng | Lấy cart → tạo Order + OrderItems → thanh toán → giao hàng → xoá cart → log interactions | order-service | Customer |
| FR21 | Xem danh sách đơn hàng | Customer thấy đơn của mình; Admin thấy tất cả | order-service | Customer, Admin |
| FR22 | Xem chi tiết đơn hàng | Hiển thị Order + danh sách OrderItems + tổng tiền | order-service | Customer (chính mình), Admin |
| FR23 | Cập nhật trạng thái đơn | Đổi status: pending → confirmed → paid → shipping → delivered | order-service | Staff, Admin |
| FR24 | Huỷ đơn hàng | Customer huỷ đơn nếu status còn `pending` | order-service | Customer |
| FR25 | Xử lý thanh toán | Simulate payment gateway (95% thành công); idempotent retry | payment-service | System (order-service) |
| FR26 | Xem trạng thái thanh toán | Tra cứu payment theo order_id | payment-service | Customer, Admin |
| FR27 | Hoàn tiền | Đổi payment status → `refunded` | payment-service | Admin |
| FR28 | Tạo vận đơn | Sinh tracking_code, tạo ShipmentTracking entry đầu tiên | shipping-service | System (order-service) |
| FR29 | Xem trạng thái vận chuyển | Trả về Shipment + toàn bộ tracking_history | shipping-service | Customer, Staff, Admin |
| FR30 | Cập nhật trạng thái vận đơn | Thêm tracking entry mới; cascade ngược về order-service | shipping-service | Staff, Admin |
| FR31 | Ghi nhận hành vi người dùng | Log các action: view, click, search, add_to_cart, purchase... | interaction-service | System (các service khác) |
| FR32 | Xem tóm tắt hành vi user | Trả về UserBehaviorSummary với weight score theo từng sản phẩm | interaction-service | Admin |
| FR33 | Xem top sản phẩm tương tác | Top 20 sản phẩm được tương tác nhiều nhất | interaction-service | Admin, AI-service |
| FR34 | Export dữ liệu hành vi | Stream CSV toàn bộ interactions để dùng cho AI training | interaction-service | Admin |
| FR35 | Gợi ý sản phẩm cá nhân hoá | Hybrid recommendation: LSTM (40%) + GNN (35%) + Neo4j Graph (25%) | ai-service | Customer |
| FR36 | Gợi ý sản phẩm trending | Top 20 sản phẩm được tương tác nhiều nhất trong hệ thống | ai-service | Tất cả |
| FR37 | Gợi ý sản phẩm tương tự | Kết hợp semantic search (FAISS) + Neo4j SIMILAR_TO graph | ai-service | Tất cả |
| FR38 | Chatbot tư vấn mua sắm | RAG pipeline: FAISS search → build context → Gemini generate response | ai-service | Customer |

---

### 2.1.2 Non-functional Requirements (Yêu cầu phi chức năng)

| STT | Yêu cầu | Mô tả | Cách thực hiện trong hệ thống |
|-----|---------|-------|-------------------------------|
| NFR01 | **Scalability** | Mỗi service có thể scale độc lập khi tải tăng | Kiến trúc Microservices; mỗi service container Docker riêng biệt; có thể scale horizontal bằng Docker Compose replicas |
| NFR02 | **Security — Authentication** | Xác thực danh tính người dùng cho mọi request cần bảo vệ | JWT (SimpleJWT): access token (1h) + refresh token (7 ngày); blacklist refresh token khi logout |
| NFR03 | **Security — Authorization** | Kiểm soát quyền truy cập theo vai trò | RBAC ba tầng: `IsAdminUser`, `IsAdminOrStaffOrReadOnly`, `IsAuthenticated`; token payload chứa `role` field |
| NFR04 | **Security — CORS** | Cho phép frontend React gọi API từ domain khác | `django-cors-headers` với `CORS_ALLOW_ALL_ORIGINS=True` (development); cấu hình whitelist trong production |
| NFR05 | **Availability** | Hệ thống hoạt động liên tục, phục hồi lỗi | Docker healthcheck cho database (MySQL, Neo4j); `depends_on: condition: service_healthy`; retry 3 lần với timeout |
| NFR06 | **Fault Tolerance** | Lỗi một service không làm sập toàn bộ hệ thống | Mọi inter-service call đều có `try/except` + timeout; trả về lỗi rõ ràng `{"error": "...", "message": "..."}` |
| NFR07 | **Maintainability** | Code dễ bảo trì, mở rộng | Domain-Driven Design: mỗi Bounded Context = 1 service; cấu trúc Django chuẩn (models/serializers/views/urls) |
| NFR08 | **Performance — Database** | Truy vấn nhanh trên dữ liệu lớn | Composite index trên `(user_id, timestamp)` và `(product_id, action)` trong interaction-service; `select_related` tránh N+1 query |
| NFR09 | **Performance — AI Inference** | Thời gian phản hồi recommendation chấp nhận được | Model LSTM/GNN load vào RAM một lần khi khởi động (app.state); FAISS IndexFlatIP cho cosine similarity O(log n) |
| NFR10 | **Data Isolation** | Mỗi service sở hữu riêng database, không service nào truy cập DB của service khác | Database per Service pattern: MySQL (user), PostgreSQL × 5 (product, cart, order, payment, shipping, interaction), Neo4j (graph), FAISS (vector) |
| NFR11 | **Observability — Logging** | Theo dõi hoạt động hệ thống | Python `logging` module, format: `[SERVICE_NAME] [TIMESTAMP] [LEVEL] message`; log ra stdout để Docker thu thập |
| NFR12 | **Portability** | Chạy được trên mọi môi trường | Toàn bộ hệ thống được containerise bằng Docker; `docker-compose up --build` khởi động tất cả services |

---

### 2.1.3 Use Case Diagram

Use Case Diagram dưới đây mô tả toàn bộ chức năng của hệ thống với 3 Actor chính: **Admin**, **Staff** và **Customer**. Các Use Case được trích từ API endpoints thực tế.

```mermaid
graph LR
    Admin(["👤 Admin"])
    Staff(["👤 Staff"])
    Customer(["👤 Customer"])
    Guest(["👤 Guest"])

    subgraph US ["🔐 user-service"]
        UC01["Đăng ký tài khoản"]
        UC02["Đăng nhập"]
        UC03["Đăng xuất"]
        UC04["Xem danh sách Users"]
        UC05["Cập nhật hồ sơ"]
    end

    subgraph PS ["📦 product-service"]
        UC06["Xem danh sách sản phẩm"]
        UC07["Xem chi tiết sản phẩm"]
        UC08["Tạo / Cập nhật sản phẩm"]
        UC09["Xoá mềm sản phẩm"]
        UC10["Import sản phẩm hàng loạt"]
        UC11["Quản lý danh mục"]
    end

    subgraph CS ["🛒 cart-service"]
        UC12["Xem giỏ hàng"]
        UC13["Thêm sản phẩm vào giỏ"]
        UC14["Cập nhật số lượng"]
        UC15["Xoá item khỏi giỏ"]
    end

    subgraph OS ["📋 order-service"]
        UC16["Tạo đơn hàng"]
        UC17["Xem danh sách đơn hàng"]
        UC18["Cập nhật trạng thái đơn"]
        UC19["Huỷ đơn hàng"]
    end

    subgraph PAY ["💳 payment-service"]
        UC20["Xem trạng thái thanh toán"]
        UC21["Hoàn tiền"]
    end

    subgraph SHP ["🚚 shipping-service"]
        UC22["Xem trạng thái vận chuyển"]
        UC23["Cập nhật trạng thái vận đơn"]
    end

    subgraph AI ["🤖 ai-service"]
        UC24["Nhận gợi ý sản phẩm"]
        UC25["Xem sản phẩm trending"]
        UC26["Xem sản phẩm tương tự"]
        UC27["Chat tư vấn với AI"]
    end

    %% Guest
    Guest --- UC01
    Guest --- UC02
    Guest --- UC06
    Guest --- UC07

    %% Customer
    Customer --- UC02
    Customer --- UC03
    Customer --- UC05
    Customer --- UC06
    Customer --- UC07
    Customer --- UC12
    Customer --- UC13
    Customer --- UC14
    Customer --- UC15
    Customer --- UC16
    Customer --- UC17
    Customer --- UC19
    Customer --- UC20
    Customer --- UC22
    Customer --- UC24
    Customer --- UC25
    Customer --- UC26
    Customer --- UC27

    %% Staff
    Staff --- UC02
    Staff --- UC03
    Staff --- UC06
    Staff --- UC07
    Staff --- UC08
    Staff --- UC18
    Staff --- UC22
    Staff --- UC23

    %% Admin
    Admin --- UC02
    Admin --- UC03
    Admin --- UC04
    Admin --- UC05
    Admin --- UC08
    Admin --- UC09
    Admin --- UC10
    Admin --- UC11
    Admin --- UC17
    Admin --- UC18
    Admin --- UC20
    Admin --- UC21
    Admin --- UC23
```

---

### 2.1.4 Bảng phân quyền RBAC

Bảng dưới đây trích từ `permission_classes` trong `views.py` của từng service.

| Chức năng | API Endpoint | Admin | Staff | Customer |
|-----------|-------------|-------|-------|---------|
| **user-service** | | | | |
| Đăng ký | `POST /auth/register/` | ✅ | ✅ | ✅ |
| Đăng nhập | `POST /auth/login/` | ✅ | ✅ | ✅ |
| Đăng xuất | `POST /auth/logout/` | ✅ | ✅ | ✅ |
| Xem danh sách users | `GET /users/` | ✅ | ❌ | ❌ |
| Xem / Sửa hồ sơ | `GET/PUT /users/<id>/` | ✅ | ✅ (chính mình) | ✅ (chính mình) |
| Xem thông tin bản thân | `GET /users/me/` | ✅ | ✅ | ✅ |
| **product-service** | | | | |
| Xem sản phẩm | `GET /products/` | ✅ | ✅ | ✅ |
| Tạo sản phẩm | `POST /products/` | ✅ | ✅ | ❌ |
| Cập nhật sản phẩm | `PUT /products/<id>/` | ✅ | ✅ | ❌ |
| Xoá mềm sản phẩm | `DELETE /products/<id>/` | ✅ | ❌ | ❌ |
| Import hàng loạt | `POST /products/bulk-import/` | ✅ | ❌ | ❌ |
| Xem categories | `GET /categories/` | ✅ | ✅ | ✅ |
| Tạo category | `POST /categories/` | ✅ | ❌ | ❌ |
| **cart-service** | | | | |
| Xem / Thêm / Sửa / Xoá giỏ hàng | `GET/POST/PUT/DELETE /cart/` | ❌ | ❌ | ✅ (chính mình) |
| **order-service** | | | | |
| Tạo đơn hàng | `POST /orders/create/` | ❌ | ❌ | ✅ |
| Xem đơn hàng | `GET /orders/` | ✅ (tất cả) | ❌ | ✅ (chính mình) |
| Cập nhật trạng thái đơn | `PUT /orders/<id>/status/` | ✅ | ✅ | ❌ |
| Huỷ đơn hàng | `POST /orders/<id>/cancel/` | ❌ | ❌ | ✅ (pending only) |
| **payment-service** | | | | |
| Xem trạng thái thanh toán | `GET /payment/status/<id>/` | ✅ | ✅ | ✅ |
| Hoàn tiền | `POST /payment/refund/<id>/` | ✅ | ❌ | ❌ |
| **shipping-service** | | | | |
| Xem trạng thái vận chuyển | `GET /shipping/status/<id>/` | ✅ | ✅ | ✅ |
| Cập nhật trạng thái vận đơn | `PUT /shipping/<id>/update/` | ✅ | ✅ | ❌ |
| Xem danh sách vận đơn | `GET /shipping/` | ✅ | ✅ | ❌ |
| **interaction-service** | | | | |
| Ghi nhận interaction | `POST /interactions/` | ✅ | ✅ | ✅ |
| Xem interactions | `GET /interactions/` | ✅ | ❌ | ❌ |
| Xem behavior summary | `GET /interactions/summary/<id>/` | ✅ | ❌ | ❌ |
| Export CSV | `GET /interactions/export/` | ✅ | ❌ | ❌ |
| **ai-service** | | | | |
| Nhận gợi ý cá nhân hoá | `GET /recommend` | ✅ | ✅ | ✅ |
| Xem trending | `GET /recommend/trending` | ✅ | ✅ | ✅ |
| Xem sản phẩm tương tự | `GET /recommend/similar/<id>` | ✅ | ✅ | ✅ |
| Chat AI | `POST /chatbot` | ✅ | ✅ | ✅ |

---

## 2.2 Phân rã hệ thống theo Domain-Driven Design (DDD)

### 2.2.1 Xác định Domain và Bounded Context

#### Lý do phân chia theo Domain, không theo Technical Layer

Cách tiếp cận truyền thống thường chia hệ thống thành các tầng kỹ thuật (Presentation → Business Logic → Data Access). Tuy nhiên, cách tiếp cận này có nhược điểm là khi một domain thay đổi, mọi tầng đều bị ảnh hưởng, gây khó khăn cho việc triển khai độc lập.

Hệ thống này áp dụng **Domain-Driven Design (DDD)**: mỗi **Bounded Context** là một vùng nghiệp vụ độc lập với ngôn ngữ riêng (Ubiquitous Language), model riêng và database riêng. Điều này đảm bảo:
- Một team có thể phát triển cart-service mà không cần biết order-service hoạt động thế nào
- Database schema của product-service thay đổi không ảnh hưởng cart-service
- Mỗi service có thể được deploy, scale và restart độc lập

#### Bảng Bounded Context

| Bounded Context | Microservice | Database | Port | Trách nhiệm chính |
|-----------------|-------------|----------|------|-------------------|
| **User Context** | `user-service` | MySQL 8.0 (`userdb`) | 8000 | Quản lý danh tính: đăng ký, đăng nhập, JWT, phân quyền RBAC (admin/staff/customer) |
| **Product Context** | `product-service` | PostgreSQL 15 (`productdb`) | 8001 | Quản lý danh mục và sản phẩm; hỗ trợ 10 domain model: Book, Electronics, Fashion, Food, Sports, Toys, HomeAppliance, Beauty, Stationery, Automotive |
| **Cart Context** | `cart-service` | PostgreSQL 15 (`cartdb`) | 8002 | Quản lý giỏ hàng theo từng user; snapshot price/name từ product-service; log interaction |
| **Order Context** | `order-service` | PostgreSQL 15 (`orderdb`) | 8003 | Điều phối luồng đặt hàng: lấy cart → tạo Order → gọi payment → gọi shipping → xoá cart |
| **Payment Context** | `payment-service` | PostgreSQL 15 (`paymentdb`) | 8004 | Xử lý thanh toán (simulate gateway); hỗ trợ 6 phương thức: COD, Credit Card, Bank Transfer, E-Wallet, MoMo, ZaloPay |
| **Shipping Context** | `shipping-service` | PostgreSQL 15 (`shippingdb`) | 8005 | Quản lý vận đơn và tracking lịch sử; tự sinh tracking_code (GHN-XXXXXXXX); cascade status → order-service |
| **Interaction Context** | `interaction-service` | PostgreSQL 15 (`interactiondb`) | 8007 | Thu thập hành vi người dùng (8 loại action); tính weight score cho AI; export CSV cho training |
| **AI Context** | `ai-service` | Neo4j 5.18 + FAISS | 8006 | LSTM sequential recommendation + GNN graph-based recommendation + RAG chatbot (FAISS + Gemini) |

---

### 2.2.2 Context Map

Sơ đồ dưới đây thể hiện các mối quan hệ và hướng giao tiếp giữa các services trong hệ thống. Tất cả giao tiếp đều qua **REST HTTP** (synchronous) hoặc **fire-and-forget HTTP call**.

```mermaid
graph TD
    FE["🖥️ Frontend\n(React / port 3000)"]
    GW["🔀 API Gateway\n(nginx / port 80)"]

    US["🔐 user-service\n(port 8000 / MySQL)"]
    PS["📦 product-service\n(port 8001 / PostgreSQL)"]
    CS["🛒 cart-service\n(port 8002 / PostgreSQL)"]
    OS["📋 order-service\n(port 8003 / PostgreSQL)"]
    PAY["💳 payment-service\n(port 8004 / PostgreSQL)"]
    SHP["🚚 shipping-service\n(port 8005 / PostgreSQL)"]
    AI["🤖 ai-service\n(port 8006 / Neo4j + FAISS)"]
    IS["📊 interaction-service\n(port 8007 / PostgreSQL)"]

    FE -->|"Tất cả request"| GW

    GW -->|"/api/users/"| US
    GW -->|"/api/products/"| PS
    GW -->|"/api/cart/"| CS
    GW -->|"/api/orders/"| OS
    GW -->|"/api/payment/"| PAY
    GW -->|"/api/shipping/"| SHP
    GW -->|"/api/ai/"| AI
    GW -->|"/api/interactions/"| IS

    CS -->|"GET /products/<id>/\nxác minh stock + lấy price"| PS
    CS -->|"POST /interactions/\naction=add_to_cart"| IS

    OS -->|"GET /cart/\nlấy cart items"| CS
    OS -->|"POST /payment/pay/\nxử lý thanh toán"| PAY
    OS -->|"POST /shipping/create/\ntạo vận đơn"| SHP
    OS -->|"DELETE /cart/clear/\nxoá cart sau mua"| CS
    OS -->|"POST /interactions/\naction=purchase"| IS

    SHP -->|"POST /orders/internal/update-status/\ncascade status ngược"| OS

    AI -->|"GET /interactions/top-products/\nlấy trending"| IS
    AI -->|"POST /interactions/\nlog search query"| IS

    FE -->|"POST /interactions/\naction=view"| IS

    style GW fill:#f59e0b,color:#000
    style AI fill:#8b5cf6,color:#fff
    style IS fill:#06b6d4,color:#fff
```

**Quan hệ Customer–Supplier:**
- `cart-service` **depends on** `product-service` (lấy thông tin sản phẩm khi thêm vào giỏ)
- `order-service` **depends on** `cart-service`, `payment-service`, `shipping-service`
- `ai-service` **depends on** `interaction-service` (lấy behavior data để recommend)

**Quan hệ Open Host Service:**
- `interaction-service` là service nhận log từ nhiều service khác (cart, order, frontend)
- `product-service` cung cấp thông tin sản phẩm cho cart-service (open REST API)

---

### 2.2.3 Nguyên tắc phân rã

#### 1. Single Responsibility Principle (SRP)

Mỗi service chỉ có một lý do để thay đổi, giải quyết đúng một Bounded Context:

- **user-service** chỉ quan tâm đến danh tính và phân quyền. Không hề biết sản phẩm hay đơn hàng là gì.
- **cart-service** chỉ quản lý giỏ hàng. Khi cần thông tin sản phẩm, nó **gọi** product-service thay vì truy cập DB của service đó.
- **interaction-service** chỉ thu thập và tổng hợp hành vi. Các service khác gọi nó bằng fire-and-forget (không chờ kết quả).

#### 2. Loose Coupling (Liên kết lỏng lẻo)

Các service giao tiếp qua **REST HTTP** thuần túy, không chia sẻ code hay database:

```
# cart-service/cart/utils.py — gọi product-service qua HTTP
def get_product_info(product_id: int) -> dict | None:
    resp = requests.get(
        f"{PRODUCT_SERVICE_URL}/products/{product_id}/",
        timeout=5
    )
    return resp.json() if resp.status_code == 200 else None
```

Nếu product-service down, cart-service trả về lỗi rõ ràng `{"error": "product_not_found"}` thay vì crash. Hai service có thể deploy, update và restart hoàn toàn độc lập.

#### 3. High Cohesion (Độ kết dính cao)

Mỗi service chứa toàn bộ stack liên quan đến domain của nó:

| Service | Chứa gì |
|---------|---------|
| `product-service` | `Category`, `Product`, `Book`, `Electronics`, `Fashion`, `Food`, `Sports`, `Toys`, `HomeAppliance`, `Beauty`, `Stationery`, `Automotive` — tất cả entity liên quan đến sản phẩm |
| `order-service` | `Order`, `OrderItem` + toàn bộ workflow điều phối: gọi cart → payment → shipping → interaction |
| `shipping-service` | `Shipment`, `ShipmentTracking` — lưu lịch sử vận chuyển từng bước |
| `interaction-service` | `Interaction`, `UserBehaviorSummary` + signal tự động cập nhật weight sau mỗi interaction mới |

#### 4. Database per Service

Mỗi service có database riêng, không service nào truy cập database của service khác:

| Service | Database | Lý do chọn |
|---------|----------|-----------|
| `user-service` | **MySQL 8.0** | Phù hợp với Django Auth framework; quan hệ user-role đơn giản |
| `product-service` | **PostgreSQL 15** | Hỗ trợ `JSONField` hiệu quả (specs, sizes, nutrition); full-text search |
| `cart-service` | **PostgreSQL 15** | ACID transaction khi cập nhật quantity; unique_together constraint |
| `order-service` | **PostgreSQL 15** | Quan hệ Order → OrderItems; cần transaction khi tạo đơn hàng |
| `payment-service` | **PostgreSQL 15** | `unique(order_id)` + `unique(transaction_id)` đảm bảo idempotency |
| `shipping-service` | **PostgreSQL 15** | Lưu tracking history theo thứ tự thời gian |
| `interaction-service` | **PostgreSQL 15** | Composite index `(user_id, timestamp)` và `(product_id, action)` cho query nhanh |
| `ai-service` (graph) | **Neo4j 5.18** | Graph database phù hợp với heterogeneous graph: User–Product–Category–Query |
| `ai-service` (vector) | **FAISS IndexFlatIP** | Vector similarity search O(n) với inner product = cosine similarity |

---

### 2.2.4 Luồng tổng thể hệ thống — Activity Diagram

#### Luồng mua hàng end-to-end

```mermaid
flowchart TD
    A([🟢 User mở ứng dụng]) --> B["Xem trang sản phẩm\nGET /products/"]
    B --> C{Đã đăng nhập?}
    
    C -->|Chưa| D["Đăng nhập\nPOST /auth/login/"]
    D --> E{Xác thực\nthành công?}
    E -->|Thất bại| D
    E -->|Thành công| F["Lưu JWT token\n(localStorage + Zustand store)"]
    F --> G

    C -->|Rồi| G["Trang Home hiển thị\n• Gợi ý cá nhân hoá\n• Sản phẩm trending\n• Danh sách sản phẩm"]

    G --> H["Xem chi tiết sản phẩm\nGET /products/<id>/\n→ Log: POST /interactions/ action=view"]
    H --> I["Thêm vào giỏ hàng\nPOST /cart/add/\n→ cart-service gọi product-service\n→ Log: interaction action=add_to_cart"]
    
    I --> J{Đủ tồn kho?}
    J -->|Không| K["Hiển thị\nthông báo hết hàng"]
    K --> H
    J -->|Có| L["CartItem được tạo\nSnapshot: name, price, image"]

    L --> M["Xem giỏ hàng\nGET /cart/\nHiển thị tổng tiền"]
    M --> N["Nhập thông tin giao hàng\n& chọn phương thức thanh toán"]
    N --> O["Tạo đơn hàng\nPOST /orders/create/"]
    
    O --> O1["order-service lấy cart\nGET /cart/"]
    O1 --> O2["Tạo Order + OrderItems\nstatus = pending"]
    O2 --> O3["Gọi payment-service\nPOST /payment/pay/"]
    
    O3 --> P{Thanh toán\nthành công?}
    P -->|Thất bại| Q["Order status = cancelled\nThông báo lỗi thanh toán"]
    
    P -->|Thành công| R["Order status = paid\nGọi shipping-service\nPOST /shipping/create/"]
    R --> S["Sinh tracking_code\nGHN-XXXXXXXXXX\nstatus = processing"]
    S --> T["Order status = shipping\nXoá cart\nDELETE /cart/clear/"]
    T --> U["Log interactions\nPOST /interactions/\naction=purchase (mỗi product)"]
    U --> V["Hiển thị kết quả\n• Order ID\n• Transaction ID\n• Tracking Code"]

    V --> W["Xem lịch sử đơn hàng\nGET /orders/"]
    W --> X["Theo dõi vận chuyển\nGET /shipping/status/<order_id>/\nTimeline: processing → picked_up → in_transit → delivered"]
    X --> Y([🔴 Kết thúc])
```

#### Luồng AI Recommendation

```mermaid
flowchart LR
    subgraph FE["Frontend"]
        A1["User vào trang Home"]
        A2["User chat với AI"]
    end

    subgraph AI["ai-service"]
        B1["LSTM Service\n(Sequential pattern)"]
        B2["GNN Service\n(Graph embedding)"]
        B3["Neo4j Graph Service\n(Collaborative filtering)"]
        B4["RAG Service\n(FAISS semantic search)"]
        B5["Gemini Service\n(LLM response)"]
        B6["Hybrid Service\nMerge: LSTM×0.4 + GNN×0.35 + Graph×0.25"]
    end

    subgraph IS["interaction-service"]
        C1["UserBehaviorSummary\n(weight per user-product)"]
        C2["Top Products\n(interaction counts)"]
    end

    subgraph NEO["Neo4j Graph DB"]
        D1["User→VIEWED→Product\nUser→PURCHASED→Product\nProduct→SIMILAR_TO→Product"]
    end

    A1 -->|"GET /recommend?user_id=1"| B6
    B6 --> B1
    B6 --> B2
    B6 --> B3
    B3 --> NEO
    B6 -->|"Kết hợp scores\nSort top_k"| A1

    A2 -->|"POST /chatbot\n{query, chat_history}"| B4
    B4 -->|"Tìm 5 sản phẩm\nliên quan nhất (FAISS)"| B5
    B5 -->|"Gemini generates\nVietnamese response"| A2

    IS --> B1
    IS --> B2
    C2 -->|"GET /interactions/top-products/"| AI
```
