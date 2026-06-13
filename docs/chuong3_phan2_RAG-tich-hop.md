# Chương 3: AI Service — Phần 2: RAG và Tích hợp Hệ thống

---

## 3.5 RAG (Retrieval-Augmented Generation)

### 3.5.1 Lý thuyết RAG

#### Tại sao cần RAG thay vì Pure LLM?

**Pure LLM** (Large Language Model không có retrieval) có những hạn chế nghiêm trọng trong ngữ cảnh e-commerce:

| Vấn đề | Biểu hiện trong E-Commerce | Hậu quả |
|--------|---------------------------|---------|
| **Hallucination** | LLM bịa đặt sản phẩm không tồn tại: "Laptop ASUS ZenBook 15 giá 12 triệu màn hình 4K" khi sản phẩm đó không có trong kho | Khách đặt hàng, không tìm thấy → mất niềm tin |
| **Knowledge Cutoff** | LLM không biết inventory real-time: "iPhone 15 còn hàng" nhưng thực tế đã hết | Customer journey bị phá vỡ |
| **No Grounding** | LLM tư vấn sản phẩm từ "kiến thức chung" không liên quan đến catalog của shop | Recommend đối thủ, tư vấn chéo sản phẩm |
| **Price Outdated** | LLM không biết giá sale, khuyến mãi hiện tại | Thông tin sai lệch về giá gây mất uy tín |
| **No Personalization** | LLM không biết user đã xem/mua gì | Gợi ý không cá nhân hoá, kém hiệu quả |

**RAG** (Lewis et al., 2020) giải quyết bằng cách **grounding** LLM vào một knowledge base được kiểm soát và cập nhật:

```
Pure LLM:  Query → [LLM trained knowledge] → Response (có thể hallucinate)

RAG:       Query → Retrieval (FAISS) → Relevant Context → [LLM + Context] → Grounded Response
```

Trong hệ thống này, **Context = danh sách sản phẩm thực tế từ product_catalog.csv**, được retrieve bởi FAISS semantic search. LLM (Gemini 1.5 Flash) chỉ được phép tư vấn **dựa trên context được cung cấp** — không bịa thêm sản phẩm ngoài danh sách.

---

#### Pipeline RAG tổng thể

```mermaid
flowchart LR
    subgraph OFFLINE["Offline (Build Index)"]
        P["product_catalog.csv\n500 san pham"]
        E["Encode\nparaphrase-multilingual\nMiniLM-L12-v2\n384-dim"]
        F[("FAISS Index\nIndexFlatIP\n500 vectors")]
        P --> E --> F
    end
    subgraph ONLINE["Online (Query)"]
        Q["User query\n'laptop gaming re'"]
        EQ["Encode query\ncung model MiniLM"]
        S["Similarity Search\ntop-k=5\nInner Product"]
        C["Build Context\nproduct details\nname + price + desc"]
        G["Gemini 1.5 Flash\nSystem Prompt + Context\n+ Chat History 6 turns"]
        R["Chatbot response\n+ product cards UI"]
        Q --> EQ --> S --> C --> G --> R
        F --> S
    end
```

---

### 3.5.2 FAISS Vector Database

#### Code Build FAISS Index (`training/build_faiss_index.py`)

```python
"""Build FAISS index from product_catalog.csv."""
import csv, json, logging, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import DATASET_DIR, MODEL_DIR

logger = logging.getLogger(__name__)


def build():
    import faiss
    from sentence_transformers import SentenceTransformer

    os.makedirs(MODEL_DIR, exist_ok=True)
    path = os.path.join(DATASET_DIR, "product_catalog.csv")
    if not os.path.exists(path):
        raise FileNotFoundError(f"Dataset not found: {path}")

    # ─── Bước 1: Đọc CSV, xây dựng text representation ───────────────
    texts, product_ids = [], []
    with open(path, encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            # Ghép name + category + description thành câu ngữ nghĩa đầy đủ
            # → giúp model encode đúng intent "laptop gaming" → Electronics
            text = (
                f"Sản phẩm: {row.get('name', '')}. "
                f"Danh mục: {row.get('category', '')}. "
                f"Mô tả: {row.get('description', '')}"
            )
            texts.append(text)
            product_ids.append(int(row["product_id"]))

    # ─── Bước 2: Encode 500 products → dense vectors ─────────────────
    logger.info(f"Encoding {len(texts)} products...")
    model = SentenceTransformer("paraphrase-multilingual-MiniLM-L12-v2")
    embeds = model.encode(
        texts,
        normalize_embeddings=True,   # L2-normalize → dot product = cosine similarity
        show_progress_bar=True,
        batch_size=64,               # 64 texts/batch, tối ưu CPU/GPU
    )
    embeds = np.asarray(embeds, dtype=np.float32)  # FAISS yêu cầu float32

    # ─── Bước 3: Tạo FAISS IndexFlatIP ───────────────────────────────
    dim = embeds.shape[1]            # dim = 384 (MiniLM output dimension)
    index = faiss.IndexFlatIP(dim)   # IP = Inner Product; với normalized vector = cosine sim
    index.add(embeds)                # Thêm 500 vectors vào index

    # ─── Bước 4: Lưu index và mapping product_id ra disk ─────────────
    faiss.write_index(index, os.path.join(MODEL_DIR, "faiss.index"))
    with open(os.path.join(MODEL_DIR, "faiss_product_ids.json"), "w", encoding="utf-8") as f:
        json.dump(product_ids, f)    # [1, 51, 101, 151, ..., 500]

    logger.info(f"FAISS index built: {index.ntotal} vectors, dim={dim}")
    # Output: "FAISS index built: 500 vectors, dim=384"


if __name__ == "__main__":
    build()
```

#### Code RAGService (`services/rag_service.py`)

```python
import json, logging, os
import numpy as np
from config import MODEL_DIR

logger = logging.getLogger(__name__)


class RAGService:
    def __init__(self):
        self.index = None
        self.product_ids: list[int] = []
        self.model = None
        self._loaded = False

    def load(self):
        """Load FAISS index + MiniLM model vào RAM khi app khởi động."""
        try:
            import faiss
            from sentence_transformers import SentenceTransformer

            index_path = os.path.join(MODEL_DIR, "faiss.index")
            ids_path = os.path.join(MODEL_DIR, "faiss_product_ids.json")
            if not os.path.exists(index_path) or not os.path.exists(ids_path):
                logger.warning("FAISS index not found; RAG disabled")
                return

            self.index = faiss.read_index(index_path)          # Load ~0.73MB vào RAM
            with open(ids_path, encoding="utf-8-sig") as f:
                self.product_ids = json.load(f)                # [1, 51, 101, ...]
            self.model = SentenceTransformer("paraphrase-multilingual-MiniLM-L12-v2")
            self._loaded = True
            logger.info(f"FAISS index loaded: {self.index.ntotal} vectors")
        except Exception as e:
            logger.error(f"RAG load failed: {e}")

    def is_loaded(self) -> bool:
        return self._loaded

    def semantic_search(self, query: str, top_k: int = 5) -> list[int]:
        """Tìm top_k sản phẩm liên quan nhất theo nghĩa với query."""
        if not self._loaded:
            return []
        try:
            # Encode query bằng cùng model đã dùng để build index
            emb = self.model.encode([query], normalize_embeddings=True)  # (1, 384)

            # Tìm top_k vectors có cosine similarity cao nhất
            distances, indices = self.index.search(emb.astype(np.float32), top_k)
            # distances: cosine similarity [0.0 → 1.0] (cao hơn = liên quan hơn)
            # indices: vị trí trong FAISS index → map sang product_id

            return [
                self.product_ids[int(index)]
                for index in indices[0]
                if 0 <= int(index) < len(self.product_ids)
            ]
        except Exception as e:
            logger.error(f"Semantic search error: {e}")
            return []

    def build_context(self, product_ids: list[int], product_catalog: dict[int, dict]) -> str:
        """Xây dựng context text để đưa vào Gemini prompt."""
        lines = []
        for pid in product_ids:
            product = product_catalog.get(pid)
            if product:
                price = int(float(str(product.get("price", 0)).replace(",", "") or 0))
                lines.append(
                    f"- {product.get('name', '')} ({product.get('category', '')}): "
                    f"{price:,}đ — {product.get('description', '')}"
                )
        return "\n".join(lines) if lines else "Không có sản phẩm phù hợp."
```

---

#### Giải thích kỹ thuật FAISS IndexFlatIP

**Tại sao `IndexFlatIP` + normalized vectors = Cosine Similarity?**

```
IndexFlatL2:  score = Σ(a_i - b_i)²           (Euclidean, thấp hơn = tốt hơn)
IndexFlatIP:  score = Σ a_i × b_i             (Inner Product, cao hơn = tốt hơn)

Khi ||a|| = ||b|| = 1.0 (sau L2-normalize):
  a · b = ||a|| × ||b|| × cos(θ) = 1 × 1 × cos(θ) = cos(θ)

→ IndexFlatIP với normalized vectors = Cosine Similarity ✓
```

**Tại sao `paraphrase-multilingual-MiniLM-L12-v2` thay vì `all-MiniLM-L6-v2`?**

| Tiêu chí | `all-MiniLM-L6-v2` | `paraphrase-multilingual-MiniLM-L12-v2` |
|---------|-------------------|-----------------------------------------|
| **Ngôn ngữ hỗ trợ** | Chỉ tiếng Anh | **50+ ngôn ngữ (có tiếng Việt)** |
| **Số layers** | 6 | **12 (deeper = better quality)** |
| **Embedding dim** | 384 | **384 (giống nhau)** |
| **Model size** | ~22 MB | ~118 MB |
| **Tiếng Việt** | Kém (không được train) | **Tốt** |
| **Cross-lingual** | ❌ | ✅ "máy tính" ≈ "computer" |

Hệ thống chọn multilingual vì user queries và product descriptions đều bằng tiếng Việt. Model phải hiểu "laptop cho sinh viên" maps đến sản phẩm Electronics.

**Kích thước và Latency:**
```
Kích thước index: 500 × 384 × 4 bytes = ~0.73 MB
→ Hoàn toàn fit trong RAM (app.state), không cần disk I/O mỗi request
→ Search latency < 5ms cho mỗi query
```

---

#### So sánh FAISS vs ChromaDB vs Pinecone

| Tiêu chí | **FAISS** | ChromaDB | Pinecone |
|----------|:---------:|:--------:|:--------:|
| **Open source** | ✅ (Meta AI) | ✅ | ❌ (SaaS) |
| **Self-hosted** | ✅ | ✅ | ❌ (Cloud only) |
| **Metadata filter** | ❌ | ✅ `where={category:"Electronics"}` | ✅ |
| **Persistence** | ✅ (file-based) | ✅ (SQLite) | ✅ (cloud) |
| **Production ready** | ⚠️ (cần wrapper) | ✅ | ✅ |
| **Scalability** | ✅ (IVF = tỷ vectors) | ⚠️ (vài triệu) | ✅ (cloud scale) |
| **Search latency** | **< 5ms** | ~10ms | ~50ms (network) |
| **Cost** | **Free** | Free | $70+/month |
| **Docker** | ✅ | ✅ | N/A |
| **Lý do chọn** | **Tối ưu cho 500–10K sản phẩm: in-memory, zero cost, zero dependency, < 5ms** | Nên chọn khi cần filter theo category/price range | Quá đắt và phức tạp cho quy mô prototype này |

---

### 3.5.3 Gemini API Integration

#### Code đầy đủ `GeminiService` (`services/gemini_service.py`)

```python
import logging
from config import GEMINI_API_KEY

logger = logging.getLogger(__name__)

# ─── System Prompt: 7 quy tắc kiểm soát hành vi của AI ───────────────────────
SYSTEM_PROMPT = """Bạn là trợ lý mua sắm AI của ShopAI — thân thiện, thông minh và hữu ích.

Quy tắc quan trọng:
1. Nếu người dùng gửi lời chào (xin chào, hello, hi, chào bạn...) hoặc tin nhắn xã giao,
   hãy chào lại thân thiện và HỎI họ muốn tìm sản phẩm gì — KHÔNG tự ý giới thiệu sản phẩm khi chưa được hỏi.
2. Chỉ tư vấn và gợi ý sản phẩm khi người dùng hỏi về sản phẩm, nhu cầu mua sắm, hoặc yêu cầu gợi ý.
3. Khi tư vấn sản phẩm: dựa vào danh sách sản phẩm được cung cấp, đề xuất 2-3 sản phẩm phù hợp nhất.
4. Trả lời bằng tiếng Việt, thân thiện, ngắn gọn (2-4 câu).
5. Nếu không có sản phẩm phù hợp trong danh sách, hãy nói thật và đề nghị người dùng mô tả rõ hơn.
6. Không bịa đặt sản phẩm không có trong danh sách.
7. Nếu người dùng hỏi về giá, tính năng của một sản phẩm cụ thể — trả lời dựa trên thông tin được cung cấp."""


class GeminiService:
    def __init__(self):
        self.model = None
        self._ready = False

    def load(self):
        if not GEMINI_API_KEY:
            logger.warning("GEMINI_API_KEY not set; chatbot will use fallback")
            return
        try:
            import google.generativeai as genai
            genai.configure(api_key=GEMINI_API_KEY)
            # gemini-1.5-flash: nhanh hơn Pro ~3×, đủ chất lượng cho e-commerce chatbot
            self.model = genai.GenerativeModel("gemini-1.5-flash")
            self._ready = True
            logger.info("Gemini service loaded")
        except Exception as e:
            logger.error(f"Gemini load failed: {e}")

    def is_ready(self) -> bool:
        return self._ready

    async def generate_response(
        self,
        user_query: str,
        product_context: str,
        chat_history: list | None = None,
    ) -> str:
        if not self._ready:
            return self._fallback_response(user_query, product_context)
        try:
            history_text = self._format_history(chat_history or [])
            # Cấu trúc prompt: System + Context + History + Query
            prompt = (
                f"{SYSTEM_PROMPT}\n\n"
                f"Sản phẩm có sẵn trong kho:\n{product_context}\n\n"
                f"Lịch sử chat:\n{history_text}\n\n"
                f"Câu hỏi của khách: {user_query}\n\nTrả lời:"
            )
            response = self.model.generate_content(prompt)
            return response.text
        except Exception as e:
            logger.error(f"Gemini error: {e}")
            return self._fallback_response(user_query, product_context)

    def _format_history(self, history: list) -> str:
        # Chỉ lấy 6 turns gần nhất → tránh prompt quá dài, tránh tăng cost API
        return "\n".join([
            f"{'Khách' if item.get('role') == 'user' else 'Tư vấn'}: {item.get('content', '')}"
            for item in history[-6:]   # Window = 6 turns ≈ 600 tokens
        ])

    def _fallback_response(self, query: str, context: str) -> str:
        """Trả lời mặc định khi Gemini API không khả dụng (no API key / error)."""
        greetings = ['xin chào', 'hello', 'hi', 'chào', 'hey', 'alo', 'chào bạn']
        q_lower = query.lower().strip()
        if any(g in q_lower for g in greetings) or len(q_lower) < 15:
            return ("Xin chào! Tôi là trợ lý mua sắm AI của ShopAI. "
                    "Bạn đang tìm kiếm sản phẩm gì hôm nay? Tôi có thể giúp bạn tìm "
                    "đồ điện tử, thời trang, sách, mỹ phẩm và nhiều hơn nữa!")
        if context and context != "Không có sản phẩm phù hợp.":
            return (f"Dựa trên yêu cầu của bạn, tôi tìm thấy một số sản phẩm phù hợp:\n"
                    f"{context}\n\nBạn có thể xem thêm chi tiết trên trang sản phẩm.")
        return ("Xin lỗi, tôi không tìm thấy sản phẩm phù hợp với yêu cầu của bạn. "
                "Bạn có thể mô tả rõ hơn hoặc thử từ khoá khác không?")
```

---

#### Phân tích thiết kế System Prompt

**Tại sao cần System Prompt dài với 7 quy tắc tường minh?**

Không có System Prompt, Gemini hoạt động như chatbot tổng quát — có thể hallucinate, nói giá sai, recommend sản phẩm không có trong kho. Mỗi quy tắc giải quyết một failure mode cụ thể:

| Quy tắc | Failure mode ngăn chặn | Ví dụ minh hoạ |
|---------|------------------------|----------------|
| **Rule 1** — Chào → hỏi nhu cầu | Spam product khi user chỉ chào | User: "Hi" → AI: "Chào! Bạn cần tìm gì?" |
| **Rule 2** — Chỉ tư vấn khi được hỏi | Unsolicited recommendation | User: "Cảm ơn bạn" → AI chào và dừng |
| **Rule 3** — Dựa trên danh sách cung cấp | **Hallucination** sản phẩm | Chỉ recommend từ FAISS retrieved list |
| **Rule 4** — Tiếng Việt, 2-4 câu | UX kém (trả lời dài dòng) | Không viết paragraph 500 chữ |
| **Rule 5** — Nói thật nếu không có | Fake confidence → mất tin | "Chúng tôi chưa có sản phẩm đó" |
| **Rule 6** — Không bịa sản phẩm | **Critical anti-hallucination** | Không nói "có iPhone 16" nếu catalog không có |
| **Rule 7** — Dựa trên thông tin cung cấp | Thông tin giá sai | Không tự ý nói giá khác catalog |

**Kỹ thuật "Grounding":**

```
Mỗi request, Prompt được xây dựng theo stack:

┌────────────────────────────────────────────────────────────┐
│ SYSTEM_PROMPT — 7 quy tắc hành vi (cố định, mọi request)  │
├────────────────────────────────────────────────────────────┤
│ Product Context — sản phẩm được retrieve từ FAISS          │
│ "- Laptop ASUS VivoBook 15 OLED: 18,990,000đ — ..."        │
│ "- Laptop Dell Inspiron 15: 15,490,000đ — ..."             │
│ "- Laptop HP 15s: 14,990,000đ — ..."                       │
├────────────────────────────────────────────────────────────┤
│ Chat History — 6 turns gần nhất từ frontend (Zustand)      │
│ "Khách: Tôi muốn mua laptop sinh viên"                      │
│ "Tư vấn: Với yêu cầu đó, tôi gợi ý ASUS VivoBook..."       │
├────────────────────────────────────────────────────────────┤
│ User Query — câu hỏi hiện tại                              │
│ "Dell Inspiron có RAM bao nhiêu?"                           │
└────────────────────────────────────────────────────────────┘
         ↓ Gemini generate_content()
┌────────────────────────────────────────────────────────────┐
│ Grounded Response — chỉ dùng thông tin từ Context          │
│ "Dell Inspiron 15 3520 có RAM 8GB DDR4, SSD 512GB..."       │
└────────────────────────────────────────────────────────────┘
```

**Tại sao giới hạn Chat History = 6 turns?**

| Lý do | Chi tiết |
|-------|---------|
| **Token cost** | 6 turns ≈ 600 tokens; đủ context mà không tốn kém |
| **Relevance decay** | Turns thứ 7+ thường đã off-topic hoặc resolved |
| **Latency** | Prompt ngắn hơn → Gemini response nhanh hơn ~10-20% |
| **Context window** | 3 pairs User/AI đủ để Gemini maintain conversation flow |

---

#### Ví dụ tương tác thực tế (mock)

**Kịch bản:** User tìm laptop gaming với ngân sách 20 triệu.

**Bước 1 — FAISS Semantic Search:**
```
Query: "tôi cần laptop gaming dưới 20 triệu"
→ MiniLM encode → (1, 384) vector
→ IndexFlatIP.search(top_k=5)
→ Retrieved product IDs: [67, 52, 53, 55, 60]  (Electronics/Laptops)
```

**Bước 2 — Build Context:**
```
- Laptop ASUS TUF Gaming F15 FX507ZC4 i7 16GB 512GB (Electronics): 22,990,000đ — ...
- Laptop ASUS VivoBook 15 OLED A1505ZA i5 16GB 512GB (Electronics): 18,990,000đ — ...
- Laptop Dell Vostro 14 3430 i5 16GB 512GB (Electronics): 16,490,000đ — ...
- Laptop HP Victus 15 fa1089TX i5 RTX3050 16GB 512GB (Electronics): 19,990,000đ — ...
- Laptop Acer Aspire 7 A715 76G i5 RTX3050 16GB 512GB (Electronics): 18,490,000đ — ...
```

**Bước 3 — Gemini Response (với grounding):**

```
👤 Khách: "tôi cần laptop gaming dưới 20 triệu"

🤖 ShopAI:
Dựa trên ngân sách dưới 20 triệu của bạn, tôi có 2 gợi ý phù hợp nhất:

✅ HP Victus 15 (19,990,000đ) — trang bị RTX 3050 mạnh nhất trong tầm
giá, chiến được hầu hết game AAA ở cấu hình trung-cao.

✅ Acer Aspire 7 (18,490,000đ) — lựa chọn tiết kiệm hơn 1.5 triệu với
cùng chip RTX 3050, phù hợp game tầm trung và làm việc đồ hoạ nhẹ.

Bạn chủ yếu chơi thể loại game gì (FPS, MOBA, RPG) để tôi tư vấn thêm?

[📦 HP Victus 15]   [📦 Acer Aspire 7]   [📦 ASUS VivoBook 15]
```

**Phân tích:**
- Gemini chỉ mention HP Victus và Acer (< 20 triệu) — không mention ASUS TUF (22.9 triệu, vượt ngân sách) dù FAISS có retrieve
- Gemini không bịa thêm "ASUS ROG" hay "MSI Katana" vì không có trong context
- Kết thúc bằng follow-up question → giữ user engagement

---

## 3.6 Hybrid Recommendation System

### 3.6.1 Kiến trúc Hybrid

#### Code đầy đủ `HybridRecommendationService` (`services/hybrid_service.py`)

```python
import logging
from services.gnn_service import GNNService
from services.graph_service import GraphService
from services.lstm_service import LSTMService
from services.rag_service import RAGService

logger = logging.getLogger(__name__)


class HybridRecommendationService:
    """
    Merges 3 recommendation sources:
      LSTM (sequential)  weight=0.40  — short-term interest, sequential patterns
      GNN  (graph-based) weight=0.35  — collaborative signals, long-term preference
      Neo4j Cypher       weight=0.25  — explicit relationships, product diversity
      RAG  (if query)    extra boost=0.30  — semantic match khi có text query
    """

    def __init__(
        self,
        lstm_service: LSTMService,
        gnn_service: GNNService,
        graph_service: GraphService,
        rag_service: RAGService,
    ):
        self.lstm = lstm_service
        self.gnn = gnn_service
        self.graph = graph_service
        self.rag = rag_service

    async def recommend(
        self,
        user_id: int,
        history: list[int],
        query: str | None = None,
        top_k: int = 10,
    ) -> dict:
        scores: dict[int, float] = {}

        # ─── Bước 1: Lấy top-20 từ mỗi source ────────────────────────
        lstm_recs  = self.lstm.get_recommendations(user_id, history, top_k * 2)
        gnn_recs   = self.gnn.get_recommendations(user_id, top_k * 2)
        graph_recs = self.graph.get_graph_recommendations(user_id, top_k * 2)

        # ─── Bước 2: Reciprocal Rank Fusion với weighted scores ───────
        def _add(recs: list[int], weight: float):
            n = max(len(recs), 1)
            for rank, pid in enumerate(recs):
                # score = weight × (1 - rank/n)
                # → rank=0 (top 1) nhận weight đầy đủ
                # → rank cuối nhận score gần 0
                scores[pid] = scores.get(pid, 0.0) + weight * (1.0 - rank / n)

        _add(lstm_recs,  0.40)   # LSTM: sequential patterns, weight cao nhất
        _add(gnn_recs,   0.35)   # GNN: collaborative filtering
        _add(graph_recs, 0.25)   # Neo4j: explicit SIMILAR_TO relationships

        # ─── Bước 3 (Optional): RAG semantic boost nếu có query ──────
        if query and self.rag.is_loaded():
            rag_recs = self.rag.semantic_search(query, top_k)
            _add(rag_recs, 0.30)  # Boost thêm 30% cho semantically relevant products

        # ─── Bước 4: Sort và trả về top_k ───────────────────────────
        sorted_pids = sorted(scores.items(), key=lambda item: -item[1])[:top_k]

        return {
            "recommendations": [
                {"product_id": pid, "score": round(score, 4)}
                for pid, score in sorted_pids
            ],
            "sources": {           # Debug info: từng model đóng góp gì
                "lstm": lstm_recs[:top_k],
                "gnn": gnn_recs[:top_k],
                "graph": graph_recs[:top_k],
            },
        }
```

---

#### Giải thích weight allocation

**Tại sao LSTM = 0.40 (cao nhất)?**

LSTM nắm bắt **short-term sequential interest**: trong một session browsing, sau khi xem 5 sản phẩm liên tiếp, LSTM dự đoán chính xác sản phẩm tiếp theo user sẽ quan tâm. Đây là signal có giá trị nhất trong real-time recommendation vì nó reflect **intent hiện tại** của user.

**Tại sao GNN = 0.35?**

GNN nắm bắt **collaborative signals**: user có hành vi mua hàng tương tự nhau thường quan tâm đến cùng loại sản phẩm. GNN học được embedding space phản ánh điều này qua BPR Loss. GNN bổ sung **long-term preference** mà LSTM không thấy (vì LSTM chỉ nhìn 10 events gần nhất).

**Tại sao Neo4j Graph = 0.25?**

Graph cung cấp **explicit product relationships** qua `SIMILAR_TO` edges — tường minh hơn cả LSTM và GNN. Tuy nhiên, Cypher recommendations có thể bị repetitive (cùng category), nên weight thấp nhất để **tăng diversity** mà không dominate kết quả.

**Công thức tính điểm Hybrid:**

```
Ví dụ product_id=55 (Laptop ASUS VivoBook):

LSTM rank=0 trong 20:  0.40 × (1 - 0/20) = 0.400
GNN  rank=2 trong 20:  0.35 × (1 - 2/20) = 0.315
Graph rank=4 trong 20: 0.25 × (1 - 4/20) = 0.200

Hybrid score = 0.400 + 0.315 + 0.200 = 0.915

Nếu user gửi query "laptop OLED":
  RAG rank=0 trong 10: 0.30 × (1 - 0/10) = 0.300

Final score = 0.915 + 0.300 = 1.215  ← rank cao nhất
```

---

#### Mermaid Diagram — Hybrid Recommendation Flow

```mermaid
flowchart TD
    U["user_id=42\nhistory=[55, 127, 52, ...]"]

    subgraph MODELS["3 Recommendation Sources"]
        L["LSTM Service\nget_recommendations()\nSeq patterns\nweight=0.40"]
        G["GNN Service\nget_recommendations()\nCollaborative\nweight=0.35"]
        N["Neo4j Graph\nCypher: SIMILAR_TO\nExplicit relations\nweight=0.25"]
    end

    subgraph MERGER["Score Merger"]
        M["Reciprocal Rank Fusion\nscore(pid) += weight × (1 - rank/n)\nmerge tất cả sources"]
    end

    subgraph OUTPUT["Final Output"]
        R["Top-10 Recommendations\nsorted by hybrid score"]
        S["sources debug\n{lstm:[], gnn:[], graph:[]}"]
    end

    subgraph RAG_BOOST["Optional RAG Boost"]
        Q["query text (optional)\n'laptop gaming'"]
        F["FAISS Semantic Search\nsemantic_search(query, top_k)\nboost=+0.30"]
    end

    U --> L --> |"top-20 + rank scores"| M
    U --> G --> |"top-20 + rank scores"| M
    U --> N --> |"top-20 + rank scores"| M
    Q --> F --> |"semantic top-10 + boost"| M
    M --> R
    M --> S
```

---

### 3.6.2 Kết quả API thực tế (mock)

#### GET `/recommend?user_id=42&top_k=5`

```json
{
  "user_id": 42,
  "recommendations": [
    {
      "product_id": 67,
      "score": 0.8734,
      "name": "Laptop ASUS Zenbook 14 OLED UX3405MA Ultra 5 16GB 1TB",
      "price": "29990000",
      "category": "Electronics",
      "image_url": "https://picsum.photos/seed/67/400/400"
    },
    {
      "product_id": 234,
      "score": 0.7821,
      "name": "Tai nghe Sony WH-CH720N chống ồn",
      "price": "2390000",
      "category": "Electronics",
      "image_url": "https://picsum.photos/seed/234/400/400"
    },
    {
      "product_id": 89,
      "score": 0.7156,
      "name": "Chuột không dây Logitech Pebble 2 M350s",
      "price": "890000",
      "category": "Electronics",
      "image_url": "https://picsum.photos/seed/89/400/400"
    },
    {
      "product_id": 312,
      "score": 0.6923,
      "name": "Bàn phím cơ Logitech K835 TKL",
      "price": "1390000",
      "category": "Electronics",
      "image_url": "https://picsum.photos/seed/312/400/400"
    },
    {
      "product_id": 45,
      "score": 0.6234,
      "name": "Laptop MSI Modern 14 C13M i5 16GB 512GB",
      "price": "14990000",
      "category": "Electronics",
      "image_url": "https://picsum.photos/seed/45/400/400"
    }
  ],
  "sources": {
    "lstm": [67, 89, 312, 45, 198, 55, 52, 67, 200, 300],
    "gnn":  [67, 234, 89, 456, 178, 200, 127, 300, 55, 88],
    "graph": [234, 67, 312, 89, 567, 45, 198, 127, 300, 52]
  },
  "latency_ms": 187
}
```

#### POST `/chatbot`

**Request:**
```json
{
  "query": "tôi cần laptop gaming dưới 20 triệu",
  "user_id": 42,
  "session_id": "sess_42_20260529",
  "chat_history": [
    {"role": "user", "content": "Xin chào"},
    {"role": "assistant", "content": "Xin chào! Bạn cần tìm sản phẩm gì?"}
  ]
}
```

**Response:**
```json
{
  "response": "Dựa trên ngân sách dưới 20 triệu của bạn, tôi có 2 gợi ý phù hợp:\n\n✅ HP Victus 15 fa1089TX (19,990,000đ) — trang bị RTX 3050 mạnh, chiến được game AAA ở cấu hình trung-cao.\n\n✅ Acer Aspire 7 A715 (18,490,000đ) — tiết kiệm hơn 1.5 triệu với cùng dòng RTX 3050. Bạn thường chơi thể loại game gì để tôi tư vấn thêm?",
  "products": [
    {
      "id": 60,
      "name": "Laptop HP Victus 15 fa1089TX i5 RTX3050 16GB 512GB",
      "price": "19990000",
      "image_url": "https://picsum.photos/seed/60/400/400",
      "category": "Electronics"
    },
    {
      "id": 63,
      "name": "Laptop Acer Aspire 7 A715 76G i5 RTX3050 16GB 512GB",
      "price": "18490000",
      "image_url": "https://picsum.photos/seed/63/400/400",
      "category": "Electronics"
    }
  ],
  "session_id": "sess_42_20260529"
}
```

#### GET `/admin/model-status`

```json
{
  "lstm": "loaded",
  "gnn": "loaded",
  "faiss": "loaded",
  "neo4j": "connected"
}
```

#### GET `/health`

```json
{
  "status": "ok",
  "models": {
    "lstm": true,
    "gnn": true,
    "faiss": true,
    "neo4j": true
  }
}
```

---

## 3.7 Tích hợp vào hệ thống E-Commerce

### 3.7.1 Điểm tích hợp AI vào Frontend

| Vị trí | Trigger | API gọi | Hiển thị |
|--------|---------|---------|---------|
| **HomePage** | Sau login / tải trang | `GET /api/ai/recommend?user_id=42` | Section "Gợi ý cho bạn" — 10 product cards |
| **ProductDetail** | Khi vào trang sản phẩm | `GET /api/ai/recommend/similar/{product_id}` | Row "Sản phẩm tương tự" — 6 cards |
| **SearchBar** | Sau khi user nhập từ khoá | `GET /api/ai/recommend?user_id=42&query=laptop` | Kết quả AI-enhanced kết hợp với keyword search |
| **CartPage** | Sau khi thêm vào giỏ | `GET /api/ai/recommend?user_id=42` | Section "Thường mua cùng" — 5 cards |
| **ChatbotPage** | User gửi tin nhắn | `POST /api/ai/chatbot` | Text response + product card carousel |

---

### 3.7.2 Mô tả giao diện (UI Layout)

#### HomePage — Section "Gợi ý cho bạn"

```
┌─────────────────────────────────────────────────────────────────────┐
│ 🤖 Gợi ý cho bạn  (dựa trên hành vi của bạn)          [Xem tất cả] │
├─────────────┬─────────────┬─────────────┬─────────────┬─────────────┤
│  [Img 67]   │  [Img 234]  │  [Img 89]   │  [Img 312]  │  [Img 45]   │
│  Laptop     │  Tai nghe   │  Chuột      │  Bàn phím   │  Laptop     │
│  ASUS       │  Sony       │  Logitech   │  Logitech   │  MSI        │
│  Zenbook 14 │  WH-CH720N  │  Pebble 2   │  K835 TKL   │  Modern 14  │
│  29,990,000 │   2,390,000 │     890,000 │   1,390,000 │  14,990,000 │
│  ⭐⭐⭐⭐⭐ │  ⭐⭐⭐⭐½  │  ⭐⭐⭐⭐⭐ │  ⭐⭐⭐⭐   │  ⭐⭐⭐⭐⭐ │
│  [+ Giỏ]   │  [+ Giỏ]   │  [+ Giỏ]   │  [+ Giỏ]   │  [+ Giỏ]   │
└─────────────┴─────────────┴─────────────┴─────────────┴─────────────┘
     ↑                                                        ↑
  score=0.87                                             score=0.62
  (LSTM+GNN+Graph)                                     (Graph chủ yếu)
```

#### ChatbotPage

```
┌──────────────────────────────────────────────────────────┐
│  🤖 Trợ lý mua sắm AI — ShopAI              [✕ Đóng]    │
├──────────────────────────────────────────────────────────┤
│                                                          │
│  ┌─────────────────────────────────────────────────┐    │
│  │ 🤖 Xin chào! Tôi là trợ lý mua sắm AI của      │    │
│  │    ShopAI. Bạn đang tìm kiếm sản phẩm gì?      │    │
│  └─────────────────────────────────────────────────┘    │
│                                                          │
│                  ┌──────────────────────────────────┐   │
│                  │ tôi cần laptop gaming dưới 20tr  │   │
│                  └──────────────────────────────────┘   │
│                                                          │
│  ┌─────────────────────────────────────────────────┐    │
│  │ 🤖 Dựa trên ngân sách dưới 20 triệu, tôi gợi ý │    │
│  │    2 lựa chọn phù hợp:                          │    │
│  │                                                  │    │
│  │  ✅ HP Victus 15 (19,990,000đ) — RTX 3050,      │    │
│  │     phù hợp game AAA ở cấu hình trung-cao.      │    │
│  │  ✅ Acer Aspire 7 (18,490,000đ) — tốt hơn về   │    │
│  │     giá, cùng dòng RTX 3050.                    │    │
│  │                                                  │    │
│  │  ┌────────────┐  ┌────────────┐                 │    │
│  │  │ [Img HP]   │  │[Img Acer]  │                 │    │
│  │  │ HP Victus  │  │ Acer Asp 7 │                 │    │
│  │  │ 19,990,000 │  │ 18,490,000 │                 │    │
│  │  │  [Xem]     │  │  [Xem]     │                 │    │
│  │  └────────────┘  └────────────┘                 │    │
│  │                                                  │    │
│  │  Bạn thường chơi game thể loại gì ạ?            │    │
│  └─────────────────────────────────────────────────┘    │
│                                                          │
│  ┌─────────────────────────────────────────────────┐    │
│  │  FAISS retrieved 5 sản phẩm                     │    │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌───────┐ │    │
│  │  │HP Victus│ │Acer Asp7│ │ASUS TUF │ │Lenovo │ │    │
│  │  │19.9tr   │ │18.5tr   │ │22.9tr   │ │16.9tr │ │    │
│  │  └─────────┘ └─────────┘ └─────────┘ └───────┘ │    │
│  └─────────────────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────┤
│  [🎤] [ Nhập câu hỏi của bạn...              ] [Gửi ▶]  │
└──────────────────────────────────────────────────────────┘
```

#### ProductDetail Page — "Sản phẩm tương tự"

```
┌─────────────────────────────────────────────────────────┐
│  LAPTOP ASUS VIVOBOOK 15 OLED A1505ZA                   │
│  ══════════════════════════════════════                  │
│  [Product Image 400×400]   Giá: 18,990,000đ             │
│                            ⭐⭐⭐⭐½ (142 đánh giá)      │
│                            [+ Thêm giỏ hàng]            │
│                            [Mua ngay]                    │
│─────────────────────────────────────────────────────────│
│  🤖 Sản phẩm tương tự (AI gợi ý)           [Xem thêm]  │
├─────────────┬─────────────┬─────────────┬───────────────┤
│  [Img 52]   │  [Img 67]   │  [Img 53]   │   [Img 60]    │
│  Dell       │  ASUS       │  Dell       │   HP Victus   │
│  Inspiron   │  Zenbook    │  Vostro     │   15 RTX3050  │
│  15,490,000 │  29,990,000 │  16,490,000 │   19,990,000  │
│  [Xem]      │  [Xem]      │  [Xem]      │   [Xem]       │
└─────────────┴─────────────┴─────────────┴───────────────┘
  ↑ FAISS semantic search + Neo4j SIMILAR_TO relationships
```

---

### 3.7.3 Sequence Diagram — Tích hợp End-to-End

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend React + Zustand
    participant GW as nginx port 80
    participant IS as interaction-service port 8007
    participant AI as ai-service port 8006
    participant NEO as Neo4j port 7687
    participant FAISS as FAISS in RAM
    participant GEM as Gemini API

    Note over User,GEM: Phase 1 - User duyet san pham (personalized feed)
    User->>FE: Mo trang chu sau login
    FE->>GW: GET /api/ai/recommend?user_id=42
    GW->>AI: forward request
    AI->>IS: GET /interactions/summary/42/
    IS-->>AI: [{product_id:55, weight:2.9}, {product_id:127, weight:1.8}, ...]
    AI->>NEO: Cypher MATCH (u:User)-[]->(p)-SIMILAR_TO->(rec)
    NEO-->>AI: [52, 60, 53, 67, 88]
    AI->>AI: LSTM.get_recommendations(42, [55,127,...], 20)
    AI->>AI: GNN.get_recommendations(42, 20)
    AI->>AI: Hybrid merge LSTM×0.4 + GNN×0.35 + Graph×0.25
    AI-->>FE: {recommendations:[{id:67,score:0.87,...},...], sources:{...}}
    FE-->>User: 10 product cards personalised

    Note over User,GEM: Phase 2 - User xem va click san pham
    User->>FE: Click san pham ID=67
    FE->>IS: POST /interactions/ {action:click, product_id:67, user_id:42}
    IS->>IS: Create Interaction record
    IS->>IS: UserBehaviorSummary(42,67) click_count+=1, recalculate_weight()
    Note right of IS: w = 0.1×view + 0.3×click + 0.5×cart + 1.0×purchase

    Note over User,GEM: Phase 3 - User hoi chatbot
    User->>FE: Chat: "laptop nay co phu hop lap trinh khong?"
    FE->>GW: POST /api/ai/chatbot {query, user_id:42, session_id, chat_history:[2 turns]}
    GW->>AI: forward
    AI->>AI: is_conversational("laptop nay...") = False
    AI->>FAISS: semantic_search("laptop lap trinh", top_k=5)
    FAISS-->>AI: [67, 52, 55, 53, 60]
    AI->>AI: build_context([67, 52, 55, 53, 60], product_catalog)
    AI->>GEM: system_prompt + product_context + chat_history + query
    GEM-->>AI: "ASUS Zenbook 14 OLED rat phu hop cho lap trinh..."
    AI--)IS: POST /interactions/ {action:search, query:"laptop lap trinh"} async
    AI-->>FE: {response, products:[{id:67,...},...], session_id}
    FE-->>User: Text response + product cards
```

---

### 3.7.4 Toàn bộ API Endpoints AI Service

| Method | Endpoint | Mô tả | Auth | Response |
|--------|----------|-------|------|---------|
| `GET` | `/recommend` | Hybrid recommendation cá nhân hoá | Không | `{user_id, recommendations:[{id,score,name,price}], sources}` |
| `GET` | `/recommend/trending` | Top-20 sản phẩm trending (by interaction count) | Không | `[{product_id, name, price, image_url, interaction_count}]` |
| `GET` | `/recommend/similar/{product_id}` | Sản phẩm tương tự (FAISS + Neo4j) | Không | `[{product_id, name, price, image_url, score}]` |
| `POST` | `/chatbot` | RAG Chatbot — query + response + product cards | Không | `{response, products:[{id,name,price,image_url,category}], session_id}` |
| `GET` | `/health` | Health check tất cả models | Không | `{status:"ok", models:{lstm,gnn,faiss,neo4j}}` |
| `POST` | `/admin/seed-graph` | Seed 3 CSV files vào Neo4j | Admin | `{status:"ok", message}` |
| `POST` | `/admin/train-lstm` | Trigger training + hot-reload | Admin | `{status:"ok", output:"Epoch 30/30..."}` |
| `POST` | `/admin/train-gnn` | Trigger training + hot-reload | Admin | `{status:"ok", output:"GNN training complete..."}` |
| `POST` | `/admin/build-index` | Rebuild FAISS index + reload | Admin | `{status:"ok", output:"FAISS index built: 500 vectors..."}` |
| `POST` | `/admin/sync-interactions` | Đồng bộ interaction-service → Neo4j | Admin | `{status:"ok", synced:10000}` |
| `GET` | `/admin/model-status` | Trạng thái chi tiết từng model | Admin | `{lstm:"loaded", gnn:"loaded", faiss:"loaded", neo4j:"connected"}` |
