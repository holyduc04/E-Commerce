import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { Sparkles, TrendingUp } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { aiApi } from '../api/aiApi'
import { cartApi } from '../api/cartApi'
import { productApi } from '../api/productApi'
import { RecommendationSection } from '../components/ai/RecommendationSection'
import { CategoryFilter } from '../components/products/CategoryFilter'
import { ProductCard } from '../components/products/ProductCard'
import { ProductGrid } from '../components/products/ProductGrid'
import { SearchBar } from '../components/products/SearchBar'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { Toast } from '../components/ui/Toast'
import { useAuthStore } from '../store/authStore'
import { useCartStore } from '../store/cartStore'
import { Category, Product, Recommendation } from '../types'

const ITEMS_PER_PAGE = 20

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

export const HomePage: React.FC = () => {
  const navigate = useNavigate()
  const { isLoggedIn, user } = useAuthStore()
  const fetchCount = useCartStore((state) => state.fetchCount)
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [trendingProducts, setTrendingProducts] = useState<Recommendation[]>([])
  const [productsLoading, setProductsLoading] = useState(true)
  const [trendingLoading, setTrendingLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [count, setCount] = useState(0)
  const [hasNextPage, setHasNextPage] = useState(false)
  const [hasPreviousPage, setHasPreviousPage] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  useEffect(() => {
    void productApi
      .getCategories()
      .then((response) => {
        const data = response.data
        setCategories(Array.isArray(data) ? data : (data as { results?: Category[] }).results ?? [])
      })
      .catch(() => setCategories([]))

    void aiApi
      .getTrending()
      .then((response) => setTrendingProducts(response.data))
      .catch(() => setTrendingProducts([]))
      .finally(() => setTrendingLoading(false))
  }, [])

  useEffect(() => {
    let isMounted = true
    setProductsLoading(true)

    productApi
      .getProducts({
        search: search || undefined,
        category: selectedCategory || undefined,
        page,
      })
      .then((response) => {
        if (!isMounted) {
          return
        }
        setProducts(response.data.results)
        setCount(response.data.count)
        setHasNextPage(Boolean(response.data.next))
        setHasPreviousPage(Boolean(response.data.previous))
      })
      .catch(() => {
        if (!isMounted) {
          return
        }
        setProducts([])
        setCount(0)
        setHasNextPage(false)
        setHasPreviousPage(false)
      })
      .finally(() => {
        if (isMounted) {
          setProductsLoading(false)
        }
      })

    return () => {
      isMounted = false
    }
  }, [page, search, selectedCategory])

  const totalPages = useMemo(() => Math.max(1, Math.ceil(count / ITEMS_PER_PAGE)), [count])

  const handleSearchChange = useCallback((value: string) => {
    if (value.trim()) {
      navigate(`/products?search=${encodeURIComponent(value.trim())}`)
    }
  }, [navigate])

  const handleCategoryChange = (slug: string) => {
    setSelectedCategory(slug)
    setPage(1)
  }

  const handleAddToCart = async (productId: number) => {
    if (!isLoggedIn) {
      setToast({ message: 'Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.', type: 'error' })
      navigate('/login')
      return
    }

    try {
      await cartApi.addToCart(productId, 1)
      await fetchCount()
      setToast({ message: 'Đã thêm sản phẩm vào giỏ hàng.', type: 'success' })
    } catch (error) {
      setToast({
        message: getErrorMessage(error, 'Không thể thêm sản phẩm vào giỏ hàng.'),
        type: 'error',
      })
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-700 px-6 py-12 text-white shadow-xl sm:px-10">
        <div className="grid items-center gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1 text-sm font-medium ring-1 ring-white/20">
              <Sparkles size={16} className="text-amber-400" />
              Mua sắm thông minh cùng AI
            </p>
            <h1 className="max-w-2xl text-3xl font-bold leading-tight sm:text-5xl">
              Khám phá sản phẩm phù hợp nhất với bạn chỉ trong vài giây.
            </h1>
            <p className="mt-4 max-w-2xl text-sm text-slate-300 sm:text-base">
              Tìm kiếm nhanh, xem xu hướng bán chạy và nhận gợi ý cá nhân hoá từ hệ thống ShopAI.
            </p>
            <div className="mt-6 max-w-2xl">
              <SearchBar value={search} onChange={handleSearchChange} placeholder="Tìm điện thoại, sách, mỹ phẩm..." />
            </div>
          </div>
          <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10 backdrop-blur-sm">
            <p className="text-sm uppercase tracking-wide text-slate-400">Trải nghiệm nổi bật</p>
            <ul className="mt-4 space-y-3 text-sm text-slate-300">
              <li>• Tìm kiếm sản phẩm theo danh mục và từ khoá.</li>
              <li>• Gợi ý cá nhân hoá khi bạn đã đăng nhập.</li>
              <li>• Theo dõi xu hướng mua sắm và thêm nhanh vào giỏ hàng.</li>
            </ul>
            {user && <p className="mt-6 text-sm font-medium text-amber-300">Xin chào, {user.username}! 👋</p>}
          </div>
        </div>
      </section>

      {isLoggedIn && user?.id ? <RecommendationSection userId={user.id} /> : null}

      <section className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Danh sách sản phẩm</h2>
            <p className="mt-1 text-sm text-gray-500">{count.toLocaleString('vi-VN')} sản phẩm đang được hiển thị.</p>
          </div>
          <div className="w-full lg:w-auto lg:min-w-[26rem]">
            <CategoryFilter
              categories={categories}
              selected={selectedCategory}
              onSelect={handleCategoryChange}
            />
          </div>
        </div>

        <ProductGrid products={products} loading={productsLoading} onAddToCart={handleAddToCart} />

        <div className="mt-6 flex flex-col items-center justify-between gap-4 border-t border-gray-100 pt-6 sm:flex-row">
          <p className="text-sm text-gray-500">
            Trang {page} / {totalPages}
          </p>
          <div className="flex gap-3">
            <Button
              variant="secondary"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={!hasPreviousPage}
              type="button"
            >
              Trang trước
            </Button>
            <Button
              onClick={() => setPage((current) => current + 1)}
              disabled={!hasNextPage}
              type="button"
            >
              Trang sau
            </Button>
          </div>
        </div>
      </section>

      <section className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-2">
          <TrendingUp className="text-orange-500" size={22} />
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Sản phẩm bán chạy</h2>
            <p className="text-sm text-gray-500">Các sản phẩm được tương tác nhiều nhất thời điểm hiện tại.</p>
          </div>
        </div>

        {trendingLoading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : trendingProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-sm text-gray-500">
            Chưa có dữ liệu xu hướng để hiển thị.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {trendingProducts.slice(0, 10).map((product) => (
              <ProductCard key={product.product_id} product={product} onAddToCart={handleAddToCart} />
            ))}
          </div>
        )}
      </section>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
