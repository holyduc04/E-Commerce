# Chương 4: Xây Dựng Hệ Thống Hoàn Chỉnh

---

## 4.1 Kiến trúc tổng thể

### 4.1.1 System Architecture Overview

Hệ thống được thiết kế theo mô hình **Microservices** với 4 tầng rõ ràng: Client Layer, API Gateway Layer, Business Services Layer và Data Layer. Mỗi tầng có trách nhiệm riêng biệt, giao tiếp qua HTTP REST.

```mermaid
graph TB
    subgraph CLIENT["Client Layer"]
        FE["React Frontend\nport 3000\nVite + TypeScript + Tailwind"]
    end

    subgraph GATEWAY["API Gateway Layer"]
        GW["Nginx 1.25\nport 80\nReverse Proxy + CORS + Routing"]
    end

    subgraph SERVICES["Business Services Layer (Django 4.2 + DRF)"]
        US["user-service\n:8000\nMySQL 8.0"]
        PS["product-service\n:8001\nPostgreSQL 15"]
        CS["cart-service\n:8002\nPostgreSQL 15"]
        OS["order-service\n:8003\nPostgreSQL 15"]
        PAY["payment-service\n:8004\nPostgreSQL 15"]
        SHP["shipping-service\n:8005\nPostgreSQL 15"]
        INT["interaction-service\n:8007\nPostgreSQL 15"]
    end

    subgraph AI_LAYER["AI Layer (FastAPI + PyTorch)"]
        AI["ai-service\n:8006\nFastAPI + Uvicorn"]
        NEO[("Neo4j 5.18\n:7687 Bolt\n:7474 Browser")]
        FAISS[("FAISS Index\nin-memory\n500 vectors x 384-dim")]
        GEM["Gemini 1.5 Flash\nExternal API"]
    end

    subgraph DB["Data Layer"]
        MYSQL[("MySQL 8.0\nuserdb")]
        PG1[("PostgreSQL 15\nproductdb")]
        PG2[("PostgreSQL 15\ncartdb / orderdb\npaymentdb / shippingdb\ninteractiondb")]
    end

    FE -->|"HTTP/WebSocket"| GW
    GW -->|"/api/users/*"| US
    GW -->|"/api/products/* /api/categories/*"| PS
    GW -->|"/api/cart/*"| CS
    GW -->|"/api/orders/*"| OS
    GW -->|"/api/payment/*"| PAY
    GW -->|"/api/shipping/*"| SHP
    GW -->|"/api/interactions/*"| INT
    GW -->|"/api/ai/*"| AI
    GW -->|"/* catch-all SPA"| FE

    US --> MYSQL
    PS --> PG1
    CS & OS & PAY & SHP & INT --> PG2

    AI --> NEO
    AI --> FAISS
    AI --> GEM
    AI -->|"GET /interactions/summary/"| INT
    OS -->|"HTTP REST"| CS & PAY & SHP & INT
    CS -->|"HTTP REST"| PS & INT
```

---

### 4.1.2 Bảng công nghệ sử dụng

| Layer | Công nghệ | Version | Mục đích |
|-------|-----------|---------|---------|
| **Backend** | Django | 4.2 | Business logic services (user, product, cart, order, payment, shipping, interaction) |
| **Backend** | Django REST Framework | 3.15 | REST API, serializers, viewsets, permission_classes |
| **Backend** | drf-spectacular | 0.27 | Auto-generate OpenAPI 3.0 schema |
| **Backend** | FastAPI | 0.110 | AI service — async, high-performance |
| **Backend** | Uvicorn | 0.29 | ASGI server cho FastAPI |
| **Frontend** | React | 18 | Single Page Application |
| **Frontend** | TypeScript | 5.x | Type safety, IDE support |
| **Frontend** | Tailwind CSS | 3.x | Utility-first styling |
| **Frontend** | Vite | 5.x | Build tool, dev server |
| **Frontend** | Zustand | — | Lightweight state management (chat history, cart state) |
| **AI/ML** | PyTorch | 2.2 | LSTM model, GNN model training và inference |
| **AI/ML** | sentence-transformers | 2.7 | Text encoding với MiniLM-L12-v2 (384-dim) |
| **AI/ML** | FAISS | 1.8 | Vector similarity search cho RAG |
| **AI/ML** | Google Generative AI | 0.5 | Gemini 1.5 Flash API client |
| **Graph DB** | Neo4j | 5.18 | Knowledge Graph: User-Product-Category relationships |
| **LLM** | Gemini 1.5 Flash | — | RAG chatbot response generation, tiếng Việt |
| **RDBMS** | MySQL | 8.0 | user-service data (Django AbstractUser) |
| **RDBMS** | PostgreSQL | 15 | Tất cả services còn lại (JSONB, MVCC, GIN index) |
| **Auth** | SimpleJWT | 5.3 | JWT access (1h) + refresh (7d) + blacklist |
| **Gateway** | Nginx | 1.25-alpine | Reverse proxy, path routing, CORS headers |
| **Container** | Docker | 24.x | Containerization mỗi service |
| **Orchestration** | Docker Compose | 2.x | Local multi-container deployment |
| **HTTP Client** | requests | 2.31 | Synchronous inter-service calls (Django services) |
| **HTTP Client** | httpx | 0.27 | Async inter-service calls (FastAPI ai-service) |

---

### 4.1.3 Design Principles áp dụng

#### 1. Loose Coupling — Giao tiếp qua HTTP, không import trực tiếp

Các services không bao giờ import code của nhau. Tất cả giao tiếp đều qua HTTP REST với URL được cấu hình qua environment variables.

**Ví dụ từ `order-service/orders/utils.py`:**

```python
# order-service KHÔNG import bất kỳ module nào từ payment-service
# Chỉ gọi qua HTTP với URL từ settings
def process_payment(order_id: int, amount, method: str) -> dict | None:
    try:
        resp = requests.post(
            f"{settings.PAYMENT_SERVICE_URL}/payment/pay/",   # URL từ env var
            json={'order_id': order_id, 'amount': str(amount), 'method': method},
            timeout=10,
        )
        if resp.status_code in (200, 201):
            return resp.json()
    except Exception as e:
        logger.error(f"Payment service error: {e}")
        return None   # Graceful fallback — không crash toàn bộ order flow
```

Trong `docker-compose.yml`, URL được inject qua environment:
```yaml
order-service:
  environment:
    PAYMENT_SERVICE_URL: http://payment-service:8004   # Docker DNS
    CART_SERVICE_URL:    http://cart-service:8002
    SHIPPING_SERVICE_URL: http://shipping-service:8005
    INTERACTION_SERVICE_URL: http://interaction-service:8007
```

#### 2. High Cohesion — Mỗi service tập trung một domain

| Service | Domain duy nhất quản lý | KHÔNG quản lý |
|---------|------------------------|---------------|
| `user-service` | Authentication, User profile, RBAC | Không biết Cart hay Order tồn tại |
| `product-service` | Product catalog, Categories, Specs | Không biết ai đang mua gì |
| `cart-service` | Shopping cart lifecycle | Không tạo Order |
| `order-service` | Checkout orchestration | Không xử lý payment logic |
| `payment-service` | Payment simulation, Idempotency | Không biết shipping |
| `shipping-service` | Shipment tracking | Không biết payment status |
| `interaction-service` | Behavior event logging, Analytics | Không recommend |
| `ai-service` | Recommendations, Chatbot | Không lưu user data |

**Ví dụ High Cohesion — `interaction-service/interactions/models.py`:**
```python
class Interaction(models.Model):
    """Chỉ log behavioral events — không xử lý business logic nào khác."""
    user_id = models.IntegerField(db_index=True)
    product_id = models.IntegerField(null=True, blank=True, db_index=True)
    action = models.CharField(max_length=32, choices=ACTION_CHOICES)
    session_id = models.CharField(max_length=64)
    query = models.TextField(blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)
```

#### 3. Database per Service — 8 databases hoàn toàn riêng biệt

| Service | Database | Engine | Container | Volume |
|---------|----------|--------|-----------|--------|
| user-service | `userdb` | MySQL 8.0 | `ecom-mysql-user` | `mysql_user_data` |
| product-service | `productdb` | PostgreSQL 15 | `ecom-postgres-product` | `postgres_product_data` |
| cart-service | `cartdb` | PostgreSQL 15 | `ecom-postgres-cart` | `postgres_cart_data` |
| order-service | `orderdb` | PostgreSQL 15 | `ecom-postgres-order` | `postgres_order_data` |
| payment-service | `paymentdb` | PostgreSQL 15 | `ecom-postgres-payment` | `postgres_payment_data` |
| shipping-service | `shippingdb` | PostgreSQL 15 | `ecom-postgres-shipping` | `postgres_shipping_data` |
| interaction-service | `interactiondb` | PostgreSQL 15 | `ecom-postgres-interaction` | `postgres_interaction_data` |
| ai-service | — | Neo4j 5.18 | `ecom-neo4j` | `neo4j_data` + `ai_model_data` |

Không có shared database. Mỗi PostgreSQL instance được cấu hình với user riêng (`productservice`, `cartservice`...) — không có quyền cross-database. MySQL và PostgreSQL instances chỉ expose port **nội bộ trong Docker network** `ecom-net`, không publish ra host (ngoại trừ Neo4j publish `:7474` cho Browser UI).

#### 4. Single Responsibility — Mỗi service một lý do để thay đổi

- Cần thay đổi **logic định giá** → chỉ sửa `product-service`
- Cần thêm **payment gateway mới** → chỉ sửa `payment-service`
- Cần **improve recommendation** → chỉ sửa `ai-service`
- Cần **thêm tracking provider** → chỉ sửa `shipping-service`

Không có service nào phải sửa khi thay đổi một domain khác.

#### 5. Fail Fast — Timeout, Retry và Graceful Degradation

**Ví dụ từ `order-service/orders/utils.py`:**

```python
def get_cart(auth_header: str) -> dict | None:
    """
    Retry 3 lần với timeout=5s mỗi attempt.
    Nếu vẫn fail → trả None → CreateOrderView trả 503 (không crash).
    """
    for attempt in range(3):     # ← Retry 3 lần
        try:
            resp = requests.get(
                f"{settings.CART_SERVICE_URL}/cart/",
                headers={'Authorization': auth_header},
                timeout=5,       # ← Timeout 5 giây/attempt
            )
            if resp.status_code == 200:
                return resp.json()
            logger.warning(f"Cart service returned {resp.status_code} (attempt {attempt + 1})")
        except requests.RequestException as e:
            logger.error(f"Cart service error (attempt {attempt + 1}): {e}")
    return None   # ← Fail fast: trả None thay vì throw exception

# Ở views.py:
cart = get_cart(auth_header)
if not cart:
    return Response({'error': 'cart_service_unavailable'}, status=503)  # ← Rõ ràng
```

**Timeout matrix của các service calls:**

| Call | Timeout | Retry | Behavior nếu fail |
|------|---------|-------|-------------------|
| order → cart (get) | 5s | 3 | 503 Cart unavailable |
| order → payment | 10s | 1 | Order trạng thái `pending` |
| order → shipping | 5s | 1 | Log error, order vẫn hoàn thành |
| order → interaction | 2s | 0 (fire & forget) | Silent fail, log warning |
| ai → interaction | 10s | 0 | Empty history, fallback popular |
| chatbot → Gemini | — | 0 | Fallback response cố định |

---

## 4.2 API Gateway chi tiết

### 4.2.1 Nginx Configuration đầy đủ

**File `gateway/nginx.conf` (108 dòng, đọc từ code thực tế):**

```nginx
# ─── Upstream Definitions ─────────────────────────────────────────────────────
# Mỗi upstream map tên dịch vụ Docker → host:port nội bộ
# Docker Compose tự resolve "user-service" → IP container trong ecom-net
upstream user_service        { server user-service:8000; }
upstream product_service     { server product-service:8001; }
upstream cart_service        { server cart-service:8002; }
upstream order_service       { server order-service:8003; }
upstream payment_service     { server payment-service:8004; }
upstream shipping_service    { server shipping-service:8005; }
upstream ai_service          { server ai-service:8006; }
upstream interaction_service { server interaction-service:8007; }
upstream frontend_app        { server frontend:3000; }

server {
    listen 80;
    client_max_body_size 10M;   # Cho phép upload file tối đa 10MB

    # ─── Auth & Users ────────────────────────────────────────────────────────
    # /api/users/* → user-service:8000/users/*
    # Authorization header được forward để JWT verification
    location /api/users/ {
        proxy_pass         http://user_service/users/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   Authorization $http_authorization;   # ← JWT forwarding
    }

    # ─── Products & Categories ───────────────────────────────────────────────
    location /api/products/ {
        proxy_pass         http://product_service/products/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        # Không cần Authorization: product listing là public
    }
    location /api/categories/ {
        proxy_pass         http://product_service/categories/;
        proxy_set_header   Host $host;
    }

    # ─── Cart (cần JWT) ──────────────────────────────────────────────────────
    location /api/cart/ {
        proxy_pass         http://cart_service/cart/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   Authorization $http_authorization;
    }

    # ─── Orders (cần JWT) ────────────────────────────────────────────────────
    location /api/orders/ {
        proxy_pass         http://order_service/orders/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   Authorization $http_authorization;
    }

    # ─── Payment (cần JWT + forwarded IP cho audit) ──────────────────────────
    location /api/payment/ {
        proxy_pass         http://payment_service/payment/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   Authorization $http_authorization;
    }

    # ─── Shipping ────────────────────────────────────────────────────────────
    location /api/shipping/ {
        proxy_pass         http://shipping_service/shipping/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
    }

    # ─── Interactions ────────────────────────────────────────────────────────
    location /api/interactions/ {
        proxy_pass         http://interaction_service/interactions/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
    }

    # ─── AI Service (timeout dài hơn vì Gemini API latency) ─────────────────
    location /api/ai/ {
        proxy_pass         http://ai_service/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_read_timeout 120s;   # ← 120s thay vì default 60s (chờ Gemini + training)
    }

    # ─── Auth Endpoints (JWT issue/refresh/logout) ───────────────────────────
    location /api/auth/ {
        proxy_pass         http://user_service/auth/;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
    }

    # ─── Frontend — SPA catch-all ─────────────────────────────────────────────
    # Mọi path không match ở trên → React SPA (client-side routing)
    location / {
        proxy_pass         http://frontend_app;
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;       # WebSocket support
        proxy_set_header   Connection "upgrade";        # Vite HMR
    }

    # ─── CORS Headers (global) ────────────────────────────────────────────────
    add_header 'Access-Control-Allow-Origin'  '*' always;
    add_header 'Access-Control-Allow-Methods' 'GET,POST,PUT,DELETE,OPTIONS,PATCH' always;
    add_header 'Access-Control-Allow-Headers' 'Authorization,Content-Type,Accept' always;

    # OPTIONS preflight — trả ngay 204 No Content, không forward vào services
    if ($request_method = OPTIONS) {
        return 204;
    }
}
```

---

### 4.2.2 Routing Diagram

```mermaid
flowchart LR
    Client["Browser / Mobile\nhttp://localhost"] --> GW["Nginx Gateway\nport :80"]

    GW -->|"/api/auth/*\n/api/users/*"| US["user-service\n:8000"]
    GW -->|"/api/products/*\n/api/categories/*"| PS["product-service\n:8001"]
    GW -->|"/api/cart/*"| CS["cart-service\n:8002"]
    GW -->|"/api/orders/*"| OS["order-service\n:8003"]
    GW -->|"/api/payment/*"| PAY["payment-service\n:8004"]
    GW -->|"/api/shipping/*"| SHP["shipping-service\n:8005"]
    GW -->|"/api/ai/*\ntimeout=120s"| AI["ai-service\n:8006"]
    GW -->|"/api/interactions/*"| INT["interaction-service\n:8007"]
    GW -->|"/* catch-all SPA\nWebSocket upgrade"| FE["frontend\n:3000"]
```

**Giải thích path rewriting:**

| External URL | Nginx proxy_pass | Internal URL |
|-------------|-----------------|-------------|
| `GET /api/users/me/` | `http://user_service/users/` | `GET /users/me/` |
| `POST /api/auth/login/` | `http://user_service/auth/` | `POST /auth/login/` |
| `GET /api/products/?search=laptop` | `http://product_service/products/` | `GET /products/?search=laptop` |
| `POST /api/ai/chatbot` | `http://ai_service/` | `POST /chatbot` |
| `GET /api/ai/admin/model-status` | `http://ai_service/` | `GET /admin/model-status` |

---

## 4.3 Authentication & Security

### 4.3.1 SimpleJWT Configuration

**Từ `user-service/user_service/settings.py`:**

```python
from datetime import timedelta

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME':  timedelta(hours=1),      # Token hết hạn sau 1 giờ
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),        # Refresh token 7 ngày
    'ROTATE_REFRESH_TOKENS':  True,                    # Mỗi refresh → token mới
    'BLACKLIST_AFTER_ROTATION': True,                  # Token cũ bị blacklist
    'AUTH_HEADER_TYPES': ('Bearer',),                  # Authorization: Bearer <token>
    'USER_ID_CLAIM': 'user_id',                        # Claim chứa user ID
}

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',  # Mặc định: cần JWT
    ],
}
```

**Custom JWT Claims — role-aware token:**

```python
# user-service/accounts/views.py (CustomTokenObtainPairSerializer)
class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        # Thêm custom claims vào JWT payload
        token['user_id'] = user.id       # ← Stateless user_id extraction
        token['role'] = user.role         # ← 'admin' | 'staff' | 'customer'
        token['email'] = user.email
        return token
```

**JWT Payload (decoded):**
```json
{
  "token_type": "access",
  "exp": 1716987600,
  "iat": 1716984000,
  "jti": "abc123...",
  "user_id": 42,
  "role": "customer",
  "email": "customer01@example.com"
}
```

Ưu điểm: services **không cần gọi user-service** để xác minh user — chỉ cần verify JWT signature bằng chung `SECRET_KEY`.

---

### 4.3.2 JWT Authentication Flow

```mermaid
sequenceDiagram
    participant C as Client Browser
    participant GW as Nginx Gateway
    participant US as user-service :8000
    participant PS as product-service :8001
    participant OS as order-service :8003

    Note over C,OS: Bước 1 - Đăng nhập, lấy tokens
    C->>GW: POST /api/auth/login/\n{username:"customer01", password:"customer123"}
    GW->>US: POST /auth/login/ (forward)
    US->>US: Verify password (AbstractUser.check_password)\nGenerate JWT với claims {user_id:42, role:"customer"}
    US-->>C: {access:"eyJ...", refresh:"eyJ...", user:{id:42, role:"customer"}}

    Note over C,OS: Bước 2 - Gọi API cần auth
    C->>GW: GET /api/products/\nAuthorization: Bearer eyJ...
    GW->>PS: GET /products/ + Authorization header (forwarded)
    PS->>PS: JWTAuthentication.verify(token)\nExtract: user_id=42, role="customer"
    PS-->>C: {count:500, results:[{id:1, name:"Laptop ASUS..."},...]}

    Note over C,OS: Bước 3 - Tạo order (cần auth + user_id từ token)
    C->>GW: POST /api/orders/create/\nAuthorization: Bearer eyJ...
    GW->>OS: POST /orders/create/ + header
    OS->>OS: get_user_id(request) = request.auth["user_id"] = 42\nKhông cần gọi user-service!
    OS->>OS: get_cart(auth_header) → call cart-service với token
    OS-->>C: {order_id:789, status:"pending", total:18990000}

    Note over C,US: Bước 4 - Refresh token (sau 1 giờ)
    C->>GW: POST /api/auth/token/refresh/\n{refresh:"eyJ..."}
    GW->>US: POST /auth/token/refresh/
    US->>US: Verify refresh token, blacklist old\nIssue new access + refresh pair
    US-->>C: {access:"eyJ...(new)", refresh:"eyJ...(new)"}
```

---

### 4.3.3 RBAC — Role-Based Access Control

**Permission Classes được dùng trong các views:**

```python
# user-service/accounts/views.py
class IsAdminUser(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.auth and request.auth.get('role') == 'admin'
        )

class IsAdminOrStaff(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.auth and request.auth.get('role') in ('admin', 'staff')
        )

# Trong views:
class ProductCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOrStaff]  # ← Chỉ admin/staff

class UserListView(ListAPIView):
    permission_classes = [IsAuthenticated, IsAdminUser]     # ← Chỉ admin
```

**RBAC Matrix:**

| Capability | Admin | Staff | Customer |
|-----------|:-----:|:-----:|:--------:|
| Đăng ký / đăng nhập / refresh | ✅ | ✅ | ✅ |
| Xem & sửa profile bản thân | ✅ | ✅ | ✅ |
| Liệt kê tất cả users | ✅ | ❌ | ❌ |
| Browse sản phẩm & danh mục | ✅ | ✅ | ✅ |
| Tạo / cập nhật sản phẩm | ✅ | ✅ | ❌ |
| Xoá sản phẩm (soft-delete) | ✅ | ❌ | ❌ |
| Bulk import sản phẩm | ✅ | ❌ | ❌ |
| Quản lý giỏ hàng bản thân | ✅ | ✅ | ✅ |
| Tạo đơn hàng từ giỏ | ✅ | ✅ | ✅ |
| Xem tất cả đơn hàng | ✅ | ❌ | ❌ |
| Cập nhật trạng thái đơn | ✅ | ✅ | ❌ |
| Huỷ đơn hàng pending | ✅ | ✅ (bản thân) | ✅ (bản thân) |
| AI recommendations & chatbot | ✅ | ✅ | ✅ |

---

## 4.4 Service Communication Patterns

### 4.4.1 Synchronous HTTP REST — Inter-Service Calls

**Code thực tế `order-service/orders/utils.py` — đầy đủ 4 service calls:**

```python
import logging
import requests
from django.conf import settings

logger = logging.getLogger(__name__)


def get_cart(auth_header: str) -> dict | None:
    """Lấy giỏ hàng hiện tại từ cart-service. Retry 3 lần."""
    for attempt in range(3):
        try:
            resp = requests.get(
                f"{settings.CART_SERVICE_URL}/cart/",
                headers={'Authorization': auth_header},
                timeout=5,          # Timeout 5s mỗi attempt
            )
            if resp.status_code == 200:
                return resp.json()
            logger.warning(f"Cart service returned {resp.status_code} (attempt {attempt + 1})")
        except requests.RequestException as e:
            logger.error(f"Cart service error (attempt {attempt + 1}): {e}")
    return None   # Sau 3 lần vẫn fail → caller xử lý


def process_payment(order_id: int, amount, method: str) -> dict | None:
    """Gửi thanh toán đến payment-service. Timeout 10s (gateway latency)."""
    try:
        resp = requests.post(
            f"{settings.PAYMENT_SERVICE_URL}/payment/pay/",
            json={'order_id': order_id, 'amount': str(amount), 'method': method},
            timeout=10,             # 10s cho payment processing
        )
        if resp.status_code in (200, 201):
            return resp.json()
        logger.error(f"Payment service returned {resp.status_code}: {resp.text}")
        return None
    except Exception as e:
        logger.error(f"Payment service error: {e}")
        return None


def create_shipment(order_id: int, address: str, name: str, phone: str) -> dict | None:
    """Tạo shipment tại shipping-service. Non-blocking — order vẫn hoàn thành dù fail."""
    try:
        resp = requests.post(
            f"{settings.SHIPPING_SERVICE_URL}/shipping/create/",
            json={'order_id': order_id, 'address': address,
                  'recipient_name': name, 'recipient_phone': phone},
            timeout=5,
        )
        if resp.status_code in (200, 201):
            return resp.json()
        return None
    except Exception as e:
        logger.error(f"Shipping service error: {e}")
        return None


def log_interaction(user_id: int, product_id: int, action: str):
    """Fire-and-forget — log hành vi mua hàng. Timeout 2s, không retry."""
    try:
        requests.post(
            f"{settings.INTERACTION_SERVICE_URL}/interactions/",
            json={
                'user_id': user_id,
                'product_id': product_id,
                'action': action,
                'session_id': 'order-service',
                'metadata': {'source': 'order-service'},
            },
            timeout=2,              # Ngắn nhất — fire & forget
        )
    except Exception as e:
        logger.warning(f"Failed to log interaction: {e}")  # Warning, không error
```

**Bảng các Service Calls trong toàn hệ thống:**

| From | To | Endpoint | Trigger | Timeout | Fallback |
|------|----|----------|---------|---------|---------|
| cart-service | product-service | `GET /products/{id}/` | Add to cart — verify product | 5s | Return 404 error |
| cart-service | interaction-service | `POST /interactions/` | Add to cart — log event | 2s | Silent fail |
| order-service | cart-service | `GET /cart/` | Checkout — fetch cart items | 5s (retry×3) | 503 Cart unavailable |
| order-service | cart-service | `DELETE /cart/clear/` | After order created | 5s | Log, continue |
| order-service | payment-service | `POST /payment/pay/` | After order created | 10s | Order stays `pending` |
| order-service | shipping-service | `POST /shipping/create/` | After payment success | 5s | Log error, order complete |
| order-service | interaction-service | `POST /interactions/` | After purchase — log | 2s | Fire & forget |
| ai-service | interaction-service | `GET /interactions/summary/{uid}/` | Load user history | 10s | Empty history → popular |
| ai-service | interaction-service | `GET /interactions/top-products/` | Trending feed | 5s | Empty list |
| ai-service | interaction-service | `POST /interactions/` | Log chatbot search | 2s | Fire & forget |

---

### 4.4.2 Docker Networking — Service Discovery

**File đầy đủ `infrastructure/docker-compose.yml`:**

```yaml
version: '3.8'

services:
  # ─── Databases ────────────────────────────────────────────────────────────
  mysql-user:
    image: mysql:8.0
    container_name: ecom-mysql-user
    environment:
      MYSQL_DATABASE: userdb
      MYSQL_ROOT_PASSWORD: rootpass
      MYSQL_USER: userservice
      MYSQL_PASSWORD: userpass
    volumes:
      - mysql_user_data:/var/lib/mysql     # Named volume — persist qua container restart
    healthcheck:                           # Service chỉ ready khi DB accept connections
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-uroot", "-prootpass"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - ecom-net                           # Chỉ nội bộ — không publish port ra host

  postgres-product:
    image: postgres:15-alpine              # Alpine: nhỏ hơn ~50MB
    container_name: ecom-postgres-product
    environment:
      POSTGRES_DB: productdb
      POSTGRES_USER: productservice
      POSTGRES_PASSWORD: productpass
    volumes:
      - postgres_product_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U productservice -d productdb"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - ecom-net
  # ... (postgres-cart, postgres-order, postgres-payment,
  #      postgres-shipping, postgres-interaction tương tự)

  neo4j:
    image: neo4j:5.18
    container_name: ecom-neo4j
    environment:
      NEO4J_AUTH: neo4j/password
      NEO4J_PLUGINS: '["apoc"]'           # APOC plugin cho Cypher procedures
      NEO4J_server_memory_heap_initial__size: 512m
      NEO4J_server_memory_heap_max__size: 1G
    ports:
      - "7474:7474"                        # Neo4j Browser UI (publish ra host)
      - "7687:7687"                        # Bolt protocol (publish cho debug)
    volumes:
      - neo4j_data:/data
    healthcheck:
      test: ["CMD-SHELL", "wget -q --spider http://localhost:7474 || exit 1"]
      interval: 15s
      timeout: 10s
      retries: 5
    networks:
      - ecom-net

  # ─── Application Services ─────────────────────────────────────────────────
  user-service:
    build:
      context: ../user-service
      dockerfile: Dockerfile
    container_name: ecom-user-service
    ports:
      - "8000:8000"                        # Publish cho dev access trực tiếp
    depends_on:
      mysql-user:
        condition: service_healthy         # Chờ DB healthy trước khi start
    environment:
      DB_HOST: mysql-user                  # Docker DNS: resolve container name
      DB_NAME: userdb
      DB_USER: userservice
      DB_PASSWORD: userpass
      DB_PORT: "3306"
      SECRET_KEY: ${SECRET_KEY:-django-dev-secret-key-change-in-production}
      DEBUG: "True"
    networks:
      - ecom-net
    restart: on-failure                    # Tự restart nếu crash

  order-service:
    build:
      context: ../order-service
      dockerfile: Dockerfile
    container_name: ecom-order-service
    ports:
      - "8003:8003"
    depends_on:
      postgres-order:
        condition: service_healthy
    environment:
      DB_HOST: postgres-order
      DB_NAME: orderdb
      DB_USER: orderservice
      DB_PASSWORD: orderpass
      DB_PORT: "5432"
      SECRET_KEY: ${SECRET_KEY:-django-dev-secret-key-change-in-production}
      DEBUG: "True"
      CART_SERVICE_URL:        http://cart-service:8002      # Docker DNS
      PAYMENT_SERVICE_URL:     http://payment-service:8004
      SHIPPING_SERVICE_URL:    http://shipping-service:8005
      INTERACTION_SERVICE_URL: http://interaction-service:8007
    networks:
      - ecom-net
    restart: on-failure

  ai-service:
    build:
      context: ../ai-service
      dockerfile: Dockerfile
    container_name: ecom-ai-service
    ports:
      - "8006:8006"
    depends_on:
      neo4j:
        condition: service_healthy
    environment:
      NEO4J_URI:               bolt://neo4j:7687
      NEO4J_USER:              neo4j
      NEO4J_PASSWORD:          password
      GEMINI_API_KEY:          ${GEMINI_API_KEY:-}           # Từ .env file
      INTERACTION_SERVICE_URL: http://interaction-service:8007
      PRODUCT_SERVICE_URL:     http://product-service:8001
      MODEL_DIR:               /var/lib/ai_models
      DATASET_DIR:             /app/datasets
    volumes:
      - ../datasets:/app/datasets:ro       # Mount read-only datasets
      - ai_model_data:/var/lib/ai_models   # Persist trained models
    networks:
      - ecom-net
    restart: on-failure

  frontend:
    build:
      context: ../frontend
      dockerfile: Dockerfile
    container_name: ecom-frontend
    ports:
      - "3000:3000"
    environment:
      VITE_API_BASE: http://localhost/api   # Frontend gọi qua Nginx Gateway
    networks:
      - ecom-net
    restart: on-failure

  gateway:
    image: nginx:1.25-alpine              # Không build image mới — dùng official
    container_name: ecom-gateway
    ports:
      - "80:80"                            # Entry point duy nhất cho external traffic
    volumes:
      - ../gateway/nginx.conf:/etc/nginx/conf.d/default.conf:ro  # Mount config read-only
    depends_on:
      - user-service
      - product-service
      - cart-service
      - order-service
      - payment-service
      - shipping-service
      - ai-service
      - interaction-service
      - frontend
    networks:
      - ecom-net
    restart: on-failure

# ─── Named Volumes — persist data qua container restarts ──────────────────────
volumes:
  mysql_user_data:
  postgres_product_data:
  postgres_cart_data:
  postgres_order_data:
  postgres_payment_data:
  postgres_shipping_data:
  postgres_interaction_data:
  neo4j_data:
  ai_model_data:               # Persist LSTM/GNN weights + FAISS index

# ─── Single Bridge Network — tất cả containers trong cùng network ─────────────
networks:
  ecom-net:
    driver: bridge             # Default Docker bridge networking
```

**Giải thích Docker Networking:**

| Cơ chế | Giải thích |
|--------|-----------|
| **Service Discovery** | Trong `ecom-net`, container `order-service` resolve `cart-service` → IP thực của container `cart-service` qua Docker DNS |
| **Port Publishing** | Chỉ Gateway (:80), Neo4j (:7474, :7687) và app services (:8000-:8007) được publish ra host. MySQL/PostgreSQL chỉ nội bộ |
| **Health Check** | App services dùng `depends_on: condition: service_healthy` — chờ DB healthy trước khi start, tránh "DB not ready" error |
| **Named Volumes** | `mysql_user_data`, `postgres_*_data`, `neo4j_data`, `ai_model_data` — data persist khi `docker-compose down` (chỉ mất khi `docker-compose down -v`) |
| **restart: on-failure** | Tự restart nếu process crash do DB chưa ready hoặc transient error |

---

## 4.5 Docker hoá chi tiết

### 4.5.1 Dockerfile các services

#### Django Services (`user-service/Dockerfile`)

```dockerfile
FROM python:3.10-slim
# python:3.10-slim: Debian-based, chứa đủ glibc cho mysqlclient
# Nhỏ hơn full python:3.10 ~400MB vs ~1GB

WORKDIR /app

# Cài system dependencies TRƯỚC khi copy code
# Layer caching: nếu requirements.txt không đổi, layer này được reuse
RUN apt-get update && apt-get install -y \
    default-libmysqlclient-dev \   # mysqlclient header files
    pkg-config \                   # Required để build mysqlclient
    gcc \                          # C compiler cho native extensions
    && rm -rf /var/lib/apt/lists/* # Xoá cache apt để giảm image size

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# --no-cache-dir: không cache pip downloads, giảm image size

COPY . .
EXPOSE 8000

# migrate trước khi runserver: tự động apply DB migrations khi container start
CMD ["sh", "-c", "python manage.py migrate && python manage.py runserver 0.0.0.0:8000"]
```

**Tại sao `python:3.10-slim`?**
- `slim` = Debian base, có `glibc` — cần thiết cho `mysqlclient` và `psycopg2`
- Nhỏ hơn `python:3.10` (~100MB vs ~350MB) sau khi cài deps

#### AI Service (`ai-service/Dockerfile`)

```dockerfile
FROM python:3.10-slim
# build-essential: cần để compile PyTorch extensions, FAISS C++ bindings
RUN apt-get update && apt-get install -y build-essential && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# AI dependencies nặng (~2GB: PyTorch, sentence-transformers, FAISS)
# → Layer cache cực kỳ quan trọng: chỉ rebuild khi requirements.txt thay đổi
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
EXPOSE 8006

# Uvicorn ASGI server: async, hiệu suất cao cho FastAPI
# --reload: hot-reload khi code thay đổi (dev mode)
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8006", "--reload"]
```

#### Frontend (`frontend/Dockerfile`) — Multi-stage Build

```dockerfile
# ─── Stage 1: Builder ─────────────────────────────────────────────────────────
FROM node:20-alpine AS builder
# node:20-alpine: nhỏ (~120MB), đủ cho npm + Vite build

WORKDIR /app
COPY package*.json ./
RUN npm ci                   # ci = clean install, giống npm install nhưng reproducible
COPY . .

ARG VITE_API_BASE=/api       # Build arg — được inject tại build time
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build             # Vite build → /app/dist/ (static HTML/JS/CSS)

# ─── Stage 2: Production (only static files) ─────────────────────────────────
FROM nginx:alpine
# Chỉ copy dist/ từ stage 1 — KHÔNG copy node_modules (~300MB) hay source code
COPY --from=builder /app/dist /usr/share/nginx/html
# Custom nginx config để serve SPA (redirect 404 → index.html)
COPY nginx-frontend.conf /etc/nginx/conf.d/default.conf

EXPOSE 3000
# CMD mặc định của nginx:alpine là nginx -g 'daemon off;'
```

**Ưu điểm Multi-stage Build:**
- Stage 1 (builder): ~800MB (node_modules + source)
- Stage 2 (final): ~25MB (chỉ nginx + dist/)
- **Reduction: ~97%** so với single-stage build

**So sánh Dockerfile 3 loại service:**

| Đặc điểm | Django (user/product/...) | FastAPI (ai-service) | React (frontend) |
|----------|--------------------------|---------------------|-----------------|
| **Base image** | `python:3.10-slim` | `python:3.10-slim` | `node:20-alpine` → `nginx:alpine` |
| **Build tool** | pip | pip | npm ci + Vite |
| **System deps** | `libmysqlclient-dev` (user-service) | `build-essential` | Node.js built-in |
| **Runtime** | Django runserver | Uvicorn ASGI | Nginx static serve |
| **Multi-stage** | ❌ | ❌ | ✅ (~97% size reduction) |
| **Image size (approx)** | ~300MB | ~2GB (PyTorch) | ~25MB |
| **Auto-migrate** | ✅ `migrate` in CMD | ❌ | ❌ |

---

### 4.5.2 Environment Variables — `.env.example`

```bash
# .env.example — Copy thành .env trước khi chạy
SECRET_KEY=django-dev-secret-key-change-in-production   # JWT signing key
GEMINI_API_KEY=AIzaSyB0xzOouoIvl40mYK9IL39XZ9l6KZjivzE # Google AI Studio key
NEO4J_AUTH=neo4j/password                               # Format: username/password
DB_ROOT_PASSWORD=rootpass                               # MySQL root password
```

**Bảng tất cả environment variables:**

| Biến | Service dùng | Giá trị default | Mục đích |
|------|-------------|-----------------|---------|
| `SECRET_KEY` | user, product, cart, order, payment | `django-dev-secret-key` | JWT signing + Django secret |
| `GEMINI_API_KEY` | ai-service | empty string | Gemini 1.5 Flash API |
| `NEO4J_AUTH` | neo4j container | `neo4j/password` | Neo4j bootstrap credentials |
| `DB_ROOT_PASSWORD` | mysql-user | `rootpass` | MySQL root password |
| `DB_HOST` | tất cả Django | service-specific | Hostname database |
| `DB_NAME` | tất cả Django | `userdb`/`productdb`/... | Tên database |
| `DB_USER` | tất cả Django | `userservice`/... | DB username |
| `DB_PASSWORD` | tất cả Django | `userpass`/... | DB password |
| `DEBUG` | tất cả Django | `True` | Dev mode |
| `CART_SERVICE_URL` | order | `http://cart-service:8002` | Inter-service URL |
| `PAYMENT_SERVICE_URL` | order | `http://payment-service:8004` | Inter-service URL |
| `SHIPPING_SERVICE_URL` | order | `http://shipping-service:8005` | Inter-service URL |
| `INTERACTION_SERVICE_URL` | order, cart, ai | `http://interaction-service:8007` | Inter-service URL |
| `PRODUCT_SERVICE_URL` | cart, ai | `http://product-service:8001` | Inter-service URL |
| `NEO4J_URI` | ai-service | `bolt://neo4j:7687` | Neo4j Bolt endpoint |
| `NEO4J_USER` | ai-service | `neo4j` | Neo4j username |
| `NEO4J_PASSWORD` | ai-service | `password` | Neo4j password |
| `MODEL_DIR` | ai-service | `/var/lib/ai_models` | Thư mục lưu models |
| `DATASET_DIR` | ai-service | `/app/datasets` | Thư mục datasets |
| `VITE_API_BASE` | frontend | `http://localhost/api` | API gateway URL |

---

### 4.5.3 Hướng dẫn triển khai Step-by-Step

```bash
# ═══ BƯỚC 0: Prerequisites ════════════════════════════════════════════════════
# Yêu cầu: Docker Engine 24+, Docker Compose v2+, Python 3.10+, Node.js 20+

# ═══ BƯỚC 1: Clone và chuẩn bị môi trường ════════════════════════════════════
git clone <repository-url> ecom-microservices
cd ecom-microservices

# Copy .env.example → .env
cp .env.example .env
# ⚠️ QUAN TRỌNG: Mở .env và điền GEMINI_API_KEY từ Google AI Studio
# https://aistudio.google.com/app/apikey

# ═══ BƯỚC 2: Generate datasets (nếu chưa có) ═════════════════════════════════
cd datasets
pip install pandas faker numpy
python generate_datasets.py
# Output: user_behavior.csv (10K rows), product_catalog.csv (500), product_similarity.csv (~2500)
cd ..

# ═══ BƯỚC 3: Build và khởi chạy toàn bộ stack ═══════════════════════════════
docker compose -f infrastructure/docker-compose.yml up --build -d
# --build: build lại Docker images
# -d: detached mode (chạy background)
# Lần đầu build mất ~10-15 phút (download base images + install AI dependencies)

# ═══ BƯỚC 4: Verify tất cả containers healthy ════════════════════════════════
docker compose -f infrastructure/docker-compose.yml ps
# Expected: tất cả status = "running (healthy)" hoặc "running"

# Kiểm tra health từng service
curl http://localhost/api/ai/health
# Expected: {"status":"ok","models":{"lstm":false,"gnn":false,"faiss":false,"neo4j":true}}
# (models chưa trained, neo4j đã connected)

# ═══ BƯỚC 5: Seed dữ liệu khởi tạo ══════════════════════════════════════════
# 5a. Seed users (admin, staff1, staff2, customer01-customer10)
docker compose -f infrastructure/docker-compose.yml exec user-service \
    python manage.py seed_data

# 5b. Seed product catalog + categories
docker compose -f infrastructure/docker-compose.yml exec product-service \
    python manage.py seed_data

# ═══ BƯỚC 6: Khởi tạo AI Models ══════════════════════════════════════════════
# 6a. Seed Neo4j Knowledge Graph từ CSV datasets
curl -X POST http://localhost/api/ai/admin/seed-graph
# Chờ ~30s (500 products + 10K interactions)

# 6b. Build FAISS semantic index
curl -X POST http://localhost/api/ai/admin/build-index
# Chờ ~60s (encode 500 products bằng MiniLM)

# 6c. Train LSTM recommender
curl -X POST http://localhost/api/ai/admin/train-lstm
# Chờ ~5-10 phút (30 epochs × 10K sequences)

# 6d. Train GNN recommender
curl -X POST http://localhost/api/ai/admin/train-gnn
# Chờ ~2-3 phút (50 epochs BPR loss)

# 6e. Verify tất cả models loaded
curl http://localhost/api/ai/admin/model-status
# Expected: {"lstm":"loaded","gnn":"loaded","faiss":"loaded","neo4j":"connected"}

# ═══ BƯỚC 7: Smoke Tests ═════════════════════════════════════════════════════
# Test Gateway routing
curl http://localhost/api/products/
# Expected: paginated product list

# Test Authentication
curl -X POST http://localhost/api/auth/login/ \
  -H "Content-Type: application/json" \
  -d '{"username":"customer01","password":"customer123"}'
# Expected: {"access":"eyJ...","refresh":"eyJ...","user":{...}}

# Test AI Recommendations
curl "http://localhost/api/ai/recommend?user_id=1&top_k=5"
# Expected: {user_id:1, recommendations:[...], sources:{lstm,gnn,graph}}

# Test Chatbot
curl -X POST http://localhost/api/ai/chatbot \
  -H "Content-Type: application/json" \
  -d '{"query":"Tôi cần laptop gaming dưới 20 triệu","user_id":1,"session_id":"test-001","chat_history":[]}'
# Expected: {response:"...", products:[...], session_id:"test-001"}

# Test Neo4j Browser
# Mở trình duyệt: http://localhost:7474
# Login: neo4j / password
# Query: MATCH (n) RETURN count(n) → trả về số nodes đã seed

# ═══ BƯỚC 8: (Optional) Sync interactions sau khi users browse ═══════════════
# Sau khi có real user interactions trong DB, sync vào Neo4j để improve recommendations
curl -X POST http://localhost/api/ai/admin/sync-interactions
# Expected: {"status":"ok","synced":N}
```

---

### 4.5.4 Verification Checklist

| # | Kiểm tra | Command | Expected |
|---|---------|---------|---------|
| 1 | Docker config valid | `docker compose -f infrastructure/docker-compose.yml config` | Không có lỗi YAML |
| 2 | Tất cả containers running | `docker compose ... ps` | All "running" |
| 3 | AI health | `curl http://localhost/api/ai/health` | `{"status":"ok"}` |
| 4 | User service migrations | `exec user-service python manage.py showmigrations` | `[X]` tất cả |
| 5 | Seed users OK | `curl .../api/auth/login/ {customer01,customer123}` | JWT tokens |
| 6 | Products seeded | `curl http://localhost/api/products/` | `count: 500` |
| 7 | Add to cart (auth) | `POST /api/cart/add/ {product_id:1,quantity:1}` | Cart với items |
| 8 | Create order | `POST /api/orders/create/ {shipping_address,...}` | Order created |
| 9 | Neo4j seeded | `http://localhost:7474` → `MATCH (n) RETURN count(n)` | > 0 nodes |
| 10 | FAISS built | `GET /api/ai/admin/model-status` | `"faiss":"loaded"` |
| 11 | LSTM trained | `GET /api/ai/admin/model-status` | `"lstm":"loaded"` |
| 12 | GNN trained | `GET /api/ai/admin/model-status` | `"gnn":"loaded"` |
| 13 | Recommendations | `GET /api/ai/recommend?user_id=1` | Danh sách products |
| 14 | Chatbot | `POST /api/ai/chatbot {query:"laptop"}` | Response + products |
| 15 | Trending | `GET /api/ai/recommend/trending` | Top-20 products |

---

### 4.5.5 Tài khoản mặc định sau seed_data

| Username | Password | Role | Mục đích |
|----------|----------|------|---------|
| `admin` | `admin123` | admin | Quản trị toàn hệ thống |
| `staff1` | `staff123` | staff | Quản lý sản phẩm/đơn hàng |
| `staff2` | `staff123` | staff | Quản lý sản phẩm/đơn hàng |
| `customer01` → `customer10` | `customer123` | customer | Test user flows |
