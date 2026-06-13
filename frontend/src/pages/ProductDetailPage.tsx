import React, { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { Minus, Plus, ShoppingCart, Star } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { aiApi } from '../api/aiApi'
import { cartApi } from '../api/cartApi'
import { productApi } from '../api/productApi'
import { SimilarProducts } from '../components/ai/SimilarProducts'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { Toast } from '../components/ui/Toast'
import { useAuthStore } from '../store/authStore'
import { useCartStore } from '../store/cartStore'
import { Product } from '../types'

const getSessionId = () => {
  const key = 'shopai-session-id'
  const existing = sessionStorage.getItem(key)
  if (existing) {
    return existing
  }

  const generated = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}`
  sessionStorage.setItem(key, generated)
  return generated
}

const getErrorMessage = (error: unknown, fallback: string) => {
  if (isAxiosError(error)) {
    const data = error.response?.data
    if (data && typeof data === 'object') {
      if ('message' in data && typeof data.message === 'string') {
        return data.message
      }
      if ('detail' in data && typeof data.detail === 'string') {
        return data.detail
      }
    }
  }

  return fallback
}

type DetailItem = {
  label: string
  value: string | number | boolean
}

const detailValueToText = (value: string | number | boolean) => {
  if (typeof value === 'boolean') {
    return value ? 'Có' : 'Không'
  }
  return String(value)
}

const getProductDetails = (product: Product): DetailItem[] => {
  if (product.book) {
    return [
      { label: 'Tác giả', value: product.book.author },
      { label: 'Nhà xuất bản', value: product.book.publisher },
      { label: 'ISBN', value: product.book.isbn },
      { label: 'Số trang', value: product.book.pages },
      { label: 'Ngôn ngữ', value: product.book.language },
      { label: 'Thể loại', value: product.book.genre },
    ]
  }

  if (product.electronics) {
    return [
      { label: 'Thương hiệu', value: product.electronics.brand },
      { label: 'Model', value: product.electronics.model_number },
      { label: 'Bảo hành', value: `${product.electronics.warranty_months} tháng` },
      { label: 'Màu sắc', value: product.electronics.color_options.join(', ') || 'Đang cập nhật' },
      ...Object.entries(product.electronics.specs).map(([key, value]) => ({
        label: key,
        value,
      })),
    ]
  }

  if (product.fashion) {
    return [
      { label: 'Thương hiệu', value: product.fashion.brand },
      { label: 'Chất liệu', value: product.fashion.material },
      { label: 'Giới tính', value: product.fashion.gender },
      { label: 'Mùa', value: product.fashion.season },
      { label: 'Kích thước', value: product.fashion.sizes.join(', ') },
      { label: 'Màu sắc', value: product.fashion.colors.join(', ') },
    ]
  }

  if (product.food) {
    return [
      { label: 'Khối lượng', value: `${product.food.weight_g} g` },
      { label: 'Hạn sử dụng', value: `${product.food.expiry_days} ngày` },
      { label: 'Thành phần', value: product.food.ingredients },
      { label: 'Hữu cơ', value: product.food.is_organic },
      { label: 'Xuất xứ', value: product.food.origin },
    ]
  }

  if (product.sports) {
    return [
      { label: 'Thương hiệu', value: product.sports.brand },
      { label: 'Bộ môn', value: product.sports.sport_type },
      { label: 'Chất liệu', value: product.sports.material },
      { label: 'Độ tuổi phù hợp', value: product.sports.suitable_age },
    ]
  }

  if (product.toys) {
    return [
      { label: 'Thương hiệu', value: product.toys.brand },
      { label: 'Độ tuổi', value: `${product.toys.age_min} - ${product.toys.age_max} tuổi` },
      { label: 'Chất liệu', value: product.toys.material },
      { label: 'Số chi tiết', value: product.toys.num_pieces },
    ]
  }

  if (product.home_appliance) {
    return [
      { label: 'Thương hiệu', value: product.home_appliance.brand },
      { label: 'Công suất', value: `${product.home_appliance.power_watt}W` },
      { label: 'Bảo hành', value: `${product.home_appliance.warranty_months} tháng` },
      { label: 'Nhãn năng lượng', value: product.home_appliance.energy_rating },
    ]
  }

  if (product.beauty) {
    return [
      { label: 'Thương hiệu', value: product.beauty.brand },
      { label: 'Loại da', value: product.beauty.skin_type },
      { label: 'Dung tích', value: `${product.beauty.volume_ml} ml` },
      { label: 'Xuất xứ', value: product.beauty.origin },
      { label: 'Hạn dùng', value: `${product.beauty.expiry_months} tháng` },
    ]
  }

  if (product.stationery) {
    return [
      { label: 'Thương hiệu', value: product.stationery.brand },
      { label: 'Số lượng', value: product.stationery.pack_quantity },
      { label: 'Chất liệu', value: product.stationery.material },
      { label: 'Màu sắc', value: product.stationery.color },
    ]
  }

  if (product.automotive) {
    return [
      { label: 'Thương hiệu', value: product.automotive.brand },
      { label: 'Tương thích', value: product.automotive.compatibility },
      { label: 'Chất liệu', value: product.automotive.material },
      { label: 'Bảo hành', value: `${product.automotive.warranty_months} tháng` },
    ]
  }

  return []
}

export const ProductDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user, isLoggedIn } = useAuthStore()
  const fetchCount = useCartStore((state) => state.fetchCount)
  const [product, setProduct] = useState<Product | null>(null)
  const [loading, setLoading] = useState(true)
  const [quantity, setQuantity] = useState(1)
  const [addingToCart, setAddingToCart] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const productId = Number(id)

  useEffect(() => {
    if (!productId) {
      setLoading(false)
      return
    }

    let isMounted = true
    setLoading(true)

    productApi
      .getProduct(productId)
      .then((response) => {
        if (isMounted) {
          setProduct(response.data)
        }
      })
      .catch((error) => {
        if (isMounted) {
          setToast({
            message: getErrorMessage(error, 'Không thể tải thông tin sản phẩm.'),
            type: 'error',
          })
          setProduct(null)
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false)
        }
      })

    void aiApi.logInteraction({
      user_id: user?.id ?? 0,
      product_id: productId,
      action: 'view',
      session_id: getSessionId(),
      metadata: { source: 'product_detail' },
    })

    return () => {
      isMounted = false
    }
  }, [productId, user?.id])

  const detailItems = useMemo(() => (product ? getProductDetails(product) : []), [product])

  const handleAddToCart = async () => {
    if (!product) {
      return
    }

    if (!isLoggedIn) {
      setToast({ message: 'Vui lòng đăng nhập để thêm vào giỏ hàng.', type: 'error' })
      navigate('/login')
      return
    }

    setAddingToCart(true)
    try {
      await cartApi.addToCart(product.id, quantity)
      await fetchCount()
      setToast({ message: 'Đã thêm sản phẩm vào giỏ hàng.', type: 'success' })
    } catch (error) {
      setToast({
        message: getErrorMessage(error, 'Không thể thêm sản phẩm vào giỏ hàng.'),
        type: 'error',
      })
    } finally {
      setAddingToCart(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-gray-900">Không tìm thấy sản phẩm</h1>
        <p className="mt-3 text-gray-500">Sản phẩm có thể đã bị ẩn hoặc không còn tồn tại.</p>
        <Button className="mt-6" onClick={() => navigate('/')} type="button">
          Quay về trang chủ
        </Button>
        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      </div>
    )
  }

  const roundedRating = Math.round(product.rating)

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="grid gap-8 rounded-3xl bg-white p-6 shadow-sm lg:grid-cols-[1fr_1fr] lg:p-8">
        <div className="overflow-hidden rounded-2xl bg-gray-100">
          <img
            src={product.image_url || `https://picsum.photos/seed/${product.id}/800/800`}
            alt={product.name}
            className="h-full w-full object-cover"
          />
        </div>

        <div>
          <p className="text-sm font-medium text-slate-500">{product.category.name}</p>
          <h1 className="mt-2 text-3xl font-bold text-gray-900">{product.name}</h1>

          <div className="mt-4 flex items-center gap-2">
            <div className="flex items-center gap-1">
              {Array.from({ length: 5 }, (_, index) => (
                <Star
                  key={index}
                  size={18}
                  className={index < roundedRating ? 'text-amber-400' : 'text-gray-300'}
                  fill={index < roundedRating ? '#fbbf24' : 'none'}
                />
              ))}
            </div>
            <span className="text-sm text-gray-500">
              {product.rating.toFixed(1)} ({product.review_count} đánh giá)
            </span>
          </div>

          <div className="mt-6 flex items-end gap-3">
            <span className="text-3xl font-bold text-slate-800">{Number(product.price).toLocaleString('vi-VN')}đ</span>
            {product.original_price ? (
              <span className="text-lg text-gray-400 line-through">
                {Number(product.original_price).toLocaleString('vi-VN')}đ
              </span>
            ) : null}
          </div>

          <div className="mt-4 inline-flex rounded-full bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700">
            {product.stock > 0 ? `Còn hàng: ${product.stock}` : 'Tạm hết hàng'}
          </div>

          <p className="mt-6 whitespace-pre-line text-gray-600">{product.description}</p>

          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="inline-flex items-center rounded-xl border border-gray-200 bg-white p-1">
              <button
                onClick={() => setQuantity((current) => Math.max(1, current - 1))}
                className="rounded-lg p-2 transition-colors hover:bg-gray-100"
                type="button"
              >
                <Minus size={18} />
              </button>
              <span className="w-12 text-center font-semibold">{quantity}</span>
              <button
                onClick={() => setQuantity((current) => Math.min(product.stock || 1, current + 1))}
                className="rounded-lg p-2 transition-colors hover:bg-gray-100"
                type="button"
                disabled={product.stock === 0}
              >
                <Plus size={18} />
              </button>
            </div>

            <Button
              className="w-full justify-center sm:w-auto"
              onClick={handleAddToCart}
              loading={addingToCart}
              disabled={product.stock === 0}
              type="button"
            >
              <ShoppingCart size={18} className="mr-2" />
              Thêm vào giỏ hàng
            </Button>
          </div>
        </div>
      </div>

      {detailItems.length > 0 && (
        <section className="mt-8 rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-xl font-bold text-gray-900">Thông tin chi tiết</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {detailItems.map((item) => (
              <div key={item.label} className="rounded-2xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-sm text-gray-500">{item.label}</p>
                <p className="mt-1 font-medium text-gray-900">{detailValueToText(item.value)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <SimilarProducts productId={product.id} />

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
